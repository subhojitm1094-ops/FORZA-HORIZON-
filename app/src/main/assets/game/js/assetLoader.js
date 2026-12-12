import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { MeshoptDecoder } from 'meshopt-decoder';
import { ASSET_MANIFEST } from './config.js';

/**
 * Probes an asset URL via lightweight HEAD request with timeout so offline devices
 * immediately activate procedural fallback without hanging.
 */
async function probeUrl(url, timeoutMs = 8000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { method: 'HEAD', cache: 'no-store', signal: controller.signal });
    clearTimeout(timer);
    if (res.ok) {
      const lengthHeader = res.headers.get('content-length');
      const sourceHeader = res.headers.get('x-horizon-source') || '';
      return {
        exists: true,
        url,
        bytes: lengthHeader ? parseInt(lengthHeader, 10) : 0,
        contentType: res.headers.get('content-type') || '',
        cached: sourceHeader === 'disk-cache',
      };
    }
  } catch (_) {
    clearTimeout(timer);
  }
  return { exists: false, url, bytes: 0, contentType: '', cached: false };
}

/**
 * Resolves asset priority order:
 * 1. User-imported local file (/user-assets/{slot})
 * 2. Bundled APK asset (/assets/...)
 * 3. Official GitHub Release V1.0.0 streaming URL (unless safeModeProcedural is active)
 * 4. Offline procedural fallback
 */
async function resolveAssetSource(slot, allowRemoteRelease = true) {
  // Priority 1: User-selected override from Android SAF
  const userUrl = ASSET_MANIFEST.userEndpoints[slot];
  const userProbe = await probeUrl(userUrl, 2500);
  if (userProbe.exists) {
    return { source: 'user', ...userProbe };
  }

  // Priority 2: Bundled local asset
  if (slot === 'sky') {
    for (const candidate of ASSET_MANIFEST.bundledEndpoints.skyCandidates) {
      const probe = await probeUrl(candidate, 1500);
      if (probe.exists) return { source: 'bundled', ...probe };
    }
    return { exists: false, source: 'procedural', url: null, bytes: 0 };
  }

  const bundledUrl = ASSET_MANIFEST.bundledEndpoints[slot];
  const bundledProbe = await probeUrl(encodeURI(bundledUrl), 1500);
  if (bundledProbe.exists) {
    return { source: 'bundled', ...bundledProbe };
  }

  // Priority 3: Official GitHub Release streaming URL
  if (allowRemoteRelease) {
    const remoteUrl = ASSET_MANIFEST.remoteReleaseEndpoints[slot];
    if (remoteUrl) {
      const remoteProbe = await probeUrl(remoteUrl, 10000);
      if (remoteProbe.exists) {
        return {
          source: remoteProbe.cached ? 'cached-release' : 'github-release',
          ...remoteProbe,
        };
      }
    }
  }

  // Priority 4: Offline / Safe-Mode procedural fallback
  return { exists: false, source: 'procedural', url: null, bytes: 0 };
}

/**
 * Downscales oversized embedded GLB textures (e.g. 4K/8K maps inside 100MB+ GLBs)
 * to mobile-optimal dimensions and releases native ImageBitmaps to prevent WebView OOM.
 */
export function optimizeLoadedModelForMobile(root, renderer, { maxDiffuseSize = 512, maxAuxSize = 256 } = {}) {
  const gpuMaxTex = renderer ? (renderer.capabilities.maxTextureSize || 2048) : 2048;
  const clampedDiffuse = Math.min(maxDiffuseSize, gpuMaxTex);
  const clampedAux = Math.min(maxAuxSize, gpuMaxTex);
  const maxAniso = renderer ? Math.min(2, renderer.capabilities.getMaxAnisotropy()) : 1;
  const processedTextures = new Set();

  const downscaleTexture = (tex, maxDim) => {
    if (!tex || !tex.image || processedTextures.has(tex)) return;
    processedTextures.add(tex);

    tex.anisotropy = maxAniso;
    tex.generateMipmaps = true;
    tex.minFilter = THREE.LinearMipmapLinearFilter;

    const img = tex.image;
    const w = img.width || img.naturalWidth || 0;
    const h = img.height || img.naturalHeight || 0;
    if (w <= maxDim && h <= maxDim) return;

    const scale = maxDim / Math.max(w, h);
    const nw = Math.max(64, Math.round(w * scale));
    const nh = Math.max(64, Math.round(h * scale));

    try {
      const canvas = document.createElement('canvas');
      canvas.width = nw;
      canvas.height = nh;
      const ctx = canvas.getContext('2d');
      ctx.drawImage(img, 0, 0, nw, nh);
      if (typeof img.close === 'function') {
        img.close();
      }
      tex.image = canvas;
      tex.needsUpdate = true;
    } catch (_) {
      // Safe fallback: leave original texture untouched if canvas draw fails
    }
  };

  root.traverse((obj) => {
    if (!obj.isMesh) return;
    // Ensure Three.js frustum culling is active with valid bounds on every GLB mesh
    obj.frustumCulled = !obj.isSkinnedMesh;
    if (obj.geometry) {
      if (!obj.geometry.boundingSphere) obj.geometry.computeBoundingSphere();
      if (!obj.geometry.boundingBox) obj.geometry.computeBoundingBox();
    }

    const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
    for (const mat of mats) {
      if (!mat) continue;
      downscaleTexture(mat.map, clampedDiffuse);
      downscaleTexture(mat.emissiveMap, clampedAux);
      downscaleTexture(mat.normalMap, clampedAux);
      downscaleTexture(mat.roughnessMap, clampedAux);
      downscaleTexture(mat.metalnessMap, clampedAux);
      downscaleTexture(mat.aoMap, clampedAux);
    }
  });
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
    this._skipRequested = false;
  }

  requestSkipRemote() {
    this._skipRequested = true;
  }

  async ensureDecodersReady() {
    if (!this._meshoptReady) {
      await MeshoptDecoder.ready;
      this.gltfLoader.setMeshoptDecoder(MeshoptDecoder);
      this._meshoptReady = true;
    }
  }

  /**
   * Streams a GLB via fetch + ReadableStream with stall watchdog and instant user-cancel support,
   * then parses the ArrayBuffer directly through GLTFLoader.parse (with Draco + Meshopt).
   */
  async loadGLB(url, expectedBytes, onProgress) {
    const controller = new AbortController();
    let stallTimer = null;
    const resetStallWatchdog = () => {
      if (stallTimer) clearTimeout(stallTimer);
      stallTimer = setTimeout(() => controller.abort(), 30000);
    };

    resetStallWatchdog();
    try {
      const response = await fetch(url, { signal: controller.signal });
      if (!response.ok) {
        throw new Error(`HTTP ${response.status}`);
      }

      const contentLength = parseInt(response.headers.get('content-length') || '0', 10) || expectedBytes || 0;
      let buffer;

      if (response.body && typeof response.body.getReader === 'function') {
        const reader = response.body.getReader();
        const chunks = [];
        let received = 0;

        while (true) {
          if (this._skipRequested) {
            controller.abort();
            throw new Error('SKIPPED_BY_USER');
          }
          const { done, value } = await reader.read();
          if (done) break;
          resetStallWatchdog();
          chunks.push(value);
          received += value.byteLength;
          if (onProgress) {
            const ratio = contentLength > 0
              ? Math.min(1, received / contentLength)
              : Math.min(0.95, 1 - Math.exp(-received / (45 * 1024 * 1024)));
            onProgress(ratio, received, contentLength);
          }
        }

        // Assemble contiguous buffer and immediately drop chunk references for GC
        const merged = new Uint8Array(received);
        let offset = 0;
        for (let i = 0; i < chunks.length; i++) {
          merged.set(chunks[i], offset);
          offset += chunks[i].byteLength;
          chunks[i] = null;
        }
        buffer = merged.buffer;
      } else {
        buffer = await response.arrayBuffer();
        if (onProgress) onProgress(1, buffer.byteLength, buffer.byteLength);
      }

      if (stallTimer) clearTimeout(stallTimer);

      return await new Promise((resolve, reject) => {
        this.gltfLoader.parse(buffer, '', resolve, reject);
      });
    } catch (err) {
      if (stallTimer) clearTimeout(stallTimer);
      throw err;
    }
  }

  /**
   * Sequentially streams the real GitHub Release GLB models (or local overrides)
   * with mobile GPU texture downscaling, falling back cleanly to procedural meshes when offline or skipped.
   */
  async loadAllAvailableAssets(renderer, onStageProgress, { allowRemoteRelease = true } = {}) {
    this._skipRequested = false;

    onStageProgress({
      percent: 4,
      stage: 'DECODERS',
      detail: 'Initializing Draco WASM & Meshopt decoders...',
    });
    await this.ensureDecodersReady();

    onStageProgress({
      percent: 8,
      stage: 'CONNECTING',
      detail: allowRemoteRelease
        ? 'Connecting to GitHub Release V1.0.0 & local cache...'
        : 'Preparing fast procedural mode...',
    });

    const [mapSrc, carSrc, driverSrc, skySrc] = await Promise.all([
      resolveAssetSource('map', allowRemoteRelease),
      resolveAssetSource('car', allowRemoteRelease),
      resolveAssetSource('driver', allowRemoteRelease),
      resolveAssetSource('sky', allowRemoteRelease),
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
    if (mapSrc.exists) {
      loadQueue.push({ slot: 'map', label: 'Forest Road Terrain', src: mapSrc, weight: 0.36, maxDiffuse: 512, maxAux: 256 });
    }
    if (carSrc.exists) {
      loadQueue.push({ slot: 'car', label: 'Hero Car GLB', src: carSrc, weight: 0.38, maxDiffuse: 1024, maxAux: 512 });
    }
    if (driverSrc.exists) {
      loadQueue.push({ slot: 'driver', label: 'Rigged Driver GLB', src: driverSrc, weight: 0.26, maxDiffuse: 512, maxAux: 256 });
    }

    if (loadQueue.length === 0 || this._skipRequested) {
      onStageProgress({
        percent: 58,
        stage: allowRemoteRelease ? 'OFFLINE' : 'PROCEDURAL',
        detail: 'Activating high-craft procedural Horizon Forest...',
      });
      return result;
    }

    const totalWeight = loadQueue.reduce((acc, item) => acc + item.weight, 0);
    let completedWeight = 0;

    for (const item of loadQueue) {
      if (this._skipRequested) {
        result.modes[item.slot] = 'procedural';
        continue;
      }

      const startPct = 10 + (completedWeight / totalWeight) * 74;
      const spanPct = (item.weight / totalWeight) * 74;
      try {
        const sourceTag = item.src.source === 'cached-release' ? 'Cached' : 'Streaming';
        onStageProgress({
          percent: Math.round(startPct),
          stage: 'STREAMING',
          detail: `${sourceTag} ${item.label}...`,
        });

        const gltf = await this.loadGLB(item.src.url, item.src.bytes, (ratio, loaded, total) => {
          const mbLoaded = (loaded / (1024 * 1024)).toFixed(1);
          const mbTotal = total > 0 ? ` / ${(total / (1024 * 1024)).toFixed(1)} MB` : ' MB';
          onStageProgress({
            percent: Math.round(startPct + ratio * spanPct),
            stage: 'STREAMING',
            detail: `${item.label}: ${mbLoaded}${mbTotal}`,
          });
        });

        onStageProgress({
          percent: Math.round(startPct + spanPct),
          stage: 'OPTIMIZING',
          detail: `Optimizing ${item.label} textures for mobile GPU...`,
        });
        optimizeLoadedModelForMobile(gltf.scene, renderer, {
          maxDiffuseSize: item.maxDiffuse,
          maxAuxSize: item.maxAux,
        });
        if (renderer && renderer.renderLists) {
          renderer.renderLists.dispose();
        }
        // Yield briefly to keep Android UI & loading bar smooth between heavy GLB parses
        await new Promise((r) => setTimeout(r, 16));

        if (item.slot === 'map') result.mapGltf = gltf;
        if (item.slot === 'car') result.carGltf = gltf;
        if (item.slot === 'driver') result.driverGltf = gltf;
      } catch (err) {
        console.warn(`[HorizonAssetLoader] Fallback to procedural for ${item.slot}:`, err?.message || err);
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
