import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { MeshoptDecoder } from 'meshopt-decoder';
import { ASSET_MANIFEST } from './config.js';

/**
 * Checks whether an asset URL exists via lightweight HEAD probe so missing
 * optional GLB/HDR files seamlessly activate the procedural fallback.
 */
async function probeUrl(url) {
  try {
    const res = await fetch(url, { method: 'HEAD', cache: 'no-store' });
    if (res.ok) {
      const lengthHeader = res.headers.get('content-length');
      return {
        exists: true,
        url,
        bytes: lengthHeader ? parseInt(lengthHeader, 10) : 0,
        contentType: res.headers.get('content-type') || '',
      };
    }
  } catch (_) {
    // Expected when optional file is not yet provided
  }
  return { exists: false, url, bytes: 0, contentType: '' };
}

/**
 * Resolves the highest-priority available asset URL (user-imported first, then bundled /assets/).
 */
async function resolveAssetSource(slot) {
  const userUrl = ASSET_MANIFEST.userEndpoints[slot];
  const userProbe = await probeUrl(userUrl);
  if (userProbe.exists) {
    return { source: 'user', ...userProbe };
  }

  if (slot === 'sky') {
    for (const candidate of ASSET_MANIFEST.bundledEndpoints.skyCandidates) {
      const probe = await probeUrl(candidate);
      if (probe.exists) return { source: 'bundled', ...probe };
    }
    return { exists: false, source: 'procedural', url: null, bytes: 0 };
  }

  const bundledUrl = ASSET_MANIFEST.bundledEndpoints[slot];
  const bundledProbe = await probeUrl(encodeURI(bundledUrl));
  if (bundledProbe.exists) {
    return { source: 'bundled', ...bundledProbe };
  }

  return { exists: false, source: 'procedural', url: null, bytes: 0 };
}

export class HorizonAssetLoader {
  constructor() {
    this.gltfLoader = new GLTFLoader();
    this.dracoLoader = new DRACOLoader();
    this.dracoLoader.setDecoderPath(ASSET_MANIFEST.dracoDecoderPath);
    this.dracoLoader.setDecoderConfig({ type: 'wasm' });
    this.dracoLoader.preload();
    this.gltfLoader.setDRACOLoader(this.dracoLoader);
    this._meshoptReady = false;
  }

  async ensureDecodersReady() {
    if (!this._meshoptReady) {
      await MeshoptDecoder.ready;
      this.gltfLoader.setMeshoptDecoder(MeshoptDecoder);
      this._meshoptReady = true;
    }
  }

  loadGLB(url, onProgress) {
    return new Promise((resolve, reject) => {
      this.gltfLoader.load(
        url,
        (gltf) => resolve(gltf),
        (xhr) => {
          if (onProgress && xhr.total > 0) {
            onProgress(Math.min(1, xhr.loaded / xhr.total), xhr.loaded, xhr.total);
          } else if (onProgress && xhr.loaded > 0) {
            // Indeterminate fallback progression
            onProgress(Math.min(0.95, 1 - Math.exp(-xhr.loaded / (40 * 1024 * 1024))), xhr.loaded, 0);
          }
        },
        (err) => reject(err)
      );
    });
  }

  /**
   * Probes all 4 asset slots and streams available GLB/HDR assets with unified percentage tracking.
   */
  async loadAllAvailableAssets(onStageProgress) {
    onStageProgress({
      percent: 4,
      stage: 'DECODERS',
      detail: 'Initializing Draco WASM & Meshopt decoders...',
    });
    await this.ensureDecodersReady();

    onStageProgress({
      percent: 10,
      stage: 'SCANNING',
      detail: 'Scanning /assets/ & imported local streams...',
    });

    const [mapSrc, carSrc, driverSrc, skySrc] = await Promise.all([
      resolveAssetSource('map'),
      resolveAssetSource('car'),
      resolveAssetSource('driver'),
      resolveAssetSource('sky'),
    ]);

    const skyUrl = skySrc.exists
      ? (skySrc.contentType.toLowerCase().includes('radiance') || skySrc.contentType.toLowerCase().includes('hdr')
          ? `${skySrc.url}?type=hdr`
          : skySrc.url)
      : null;

    const result = {
      mapGltf: null,
      carGltf: null,
      driverGltf: null,
      skyUrl,
      modes: {
        map: mapSrc.source,
        car: carSrc.source,
        driver: driverSrc.source,
        sky: skySrc.source,
      },
    };

    const loadQueue = [];
    if (mapSrc.exists) loadQueue.push({ slot: 'map', label: 'Forest Terrain & Road', src: mapSrc, weight: 0.38 });
    if (carSrc.exists) loadQueue.push({ slot: 'car', label: 'Hero Vehicle GLB', src: carSrc, weight: 0.36 });
    if (driverSrc.exists) loadQueue.push({ slot: 'driver', label: 'Rigged Driver GLB', src: driverSrc, weight: 0.26 });

    if (loadQueue.length === 0) {
      onStageProgress({
        percent: 58,
        stage: 'PROCEDURAL',
        detail: 'Synthesizing Pacific Northwest Forest & Horizon GT-R...',
      });
      return result;
    }

    const totalWeight = loadQueue.reduce((acc, item) => acc + item.weight, 0);
    let completedWeight = 0;

    for (const item of loadQueue) {
      const startPct = 12 + (completedWeight / totalWeight) * 72;
      const spanPct = (item.weight / totalWeight) * 72;
      try {
        onStageProgress({
          percent: Math.round(startPct),
          stage: 'STREAMING',
          detail: `Streaming ${item.label}...`,
        });

        const gltf = await this.loadGLB(item.src.url, (ratio, loaded, total) => {
          const mbLoaded = (loaded / (1024 * 1024)).toFixed(1);
          const mbTotal = total > 0 ? ` / ${(total / (1024 * 1024)).toFixed(1)} MB` : ' MB';
          onStageProgress({
            percent: Math.round(startPct + ratio * spanPct),
            stage: 'STREAMING',
            detail: `${item.label}: ${mbLoaded}${mbTotal}`,
          });
        });

        if (item.slot === 'map') result.mapGltf = gltf;
        if (item.slot === 'car') result.carGltf = gltf;
        if (item.slot === 'driver') result.driverGltf = gltf;
      } catch (err) {
        console.warn(`[HorizonAssetLoader] Failed to load ${item.slot}, falling back to procedural:`, err);
        result.modes[item.slot] = 'procedural';
      }
      completedWeight += item.weight;
    }

    return result;
  }

  dispose() {
    this.dracoLoader.dispose();
  }
}
