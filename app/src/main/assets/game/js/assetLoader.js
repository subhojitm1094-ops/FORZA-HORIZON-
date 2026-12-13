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
 * 3. Direct GitHub Release V1.0.0 streaming URL (unless safeModeProcedural is active)
 * 4. Procedural fallback (only if a URL fails, is offline, or skipped)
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

  // Priority 3: Direct official GitHub Release V1.0.0 URL (on-device cache + streaming handled natively)
  if (allowRemoteRelease) {
    const remoteUrl = ASSET_MANIFEST.remoteReleaseEndpoints[slot];
    if (remoteUrl) {
      return {
        exists: true,
        source: 'github-release',
        url: remoteUrl,
        bytes: 0,
        contentType: 'model/gltf-binary',
        cached: false,
      };
    }
  }

  // Priority 4: Safe-Mode procedural fallback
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
      try {
        await MeshoptDecoder.ready;
        this.gltfLoader.setMeshoptDecoder(MeshoptDecoder);
        this._meshoptReady = true;
      } catch (err) {
        console.warn('[HorizonAssetLoader] MeshoptDecoder init warning:', err?.message || err);
      }
    }
  }

  /**
   * Streams a GLB via fetch + ReadableStream with single-buffer pre-allocation (halving peak
   * mobile RAM for 120–150MB GLBs), stall watchdog, GLB magic-header check, and clear error reporting.
   */
  async loadGLB(url, expectedBytes, onProgress) {
    const controller = new AbortController();
    let stallTimedOut = false;
    let stallTimer = null;
    const resetStallWatchdog = (ms = 45000) => {
      if (stallTimer) clearTimeout(stallTimer);
      stallTimer = setTimeout(() => {
        stallTimedOut = true;
        controller.abort();
      }, ms);
    };

    resetStallWatchdog(45000);
    try {
      const response = await fetch(url, { signal: controller.signal });
      if (!response.ok) {
        const nativeErr = response.headers.get('x-horizon-error');
        let bodyErr = '';
        if (!nativeErr) {
          try {
            bodyErr = (await response.text()).trim().slice(0, 120);
          } catch (_) {
            bodyErr = '';
          }
        }
        const reason = nativeErr && nativeErr.trim().length > 0
          ? nativeErr.trim()
          : (bodyErr || `HTTP ${response.status} ${response.statusText || 'Error'}`.trim());
        throw new Error(reason);
      }

      const sourceHeader = response.headers.get('x-horizon-source') || '';
      const headerLength = parseInt(response.headers.get('content-length') || '0', 10) || 0;
      const contentLength = headerLength || expectedBytes || 0;
      let buffer;

      if (response.body && typeof response.body.getReader === 'function') {
        const reader = response.body.getReader();
        // Pre-allocate exact buffer when Content-Length is known to avoid 2x RAM spike during chunk merge
        let directBuffer = headerLength > 0 ? new Uint8Array(headerLength) : null;
        let chunks = directBuffer ? null : [];
        let received = 0;

        while (true) {
          if (this._skipRequested) {
            controller.abort();
            throw new Error('SKIPPED_BY_USER');
          }
          const { done, value } = await reader.read();
          if (done) break;
          resetStallWatchdog(35000);

          if (directBuffer) {
            if (received + value.byteLength <= directBuffer.byteLength) {
              directBuffer.set(value, received);
              received += value.byteLength;
            } else {
              // Server sent more bytes than Content-Length — seamlessly switch to chunked growth
              chunks = [directBuffer.subarray(0, received), value];
              directBuffer = null;
              received += value.byteLength;
            }
          } else {
            chunks.push(value);
            received += value.byteLength;
          }

          if (onProgress) {
            const ratio = contentLength > 0
              ? Math.min(1, received / contentLength)
              : Math.min(0.95, 1 - Math.exp(-received / (45 * 1024 * 1024)));
            onProgress(ratio, received, contentLength, sourceHeader);
          }
        }

        if (directBuffer) {
          buffer = received === directBuffer.byteLength
            ? directBuffer.buffer
            : directBuffer.buffer.slice(0, received);
          directBuffer = null;
        } else {
          const merged = new Uint8Array(received);
          let offset = 0;
          for (let i = 0; i < chunks.length; i++) {
            merged.set(chunks[i], offset);
            offset += chunks[i].byteLength;
            chunks[i] = null;
          }
          buffer = merged.buffer;
        }
      } else {
        buffer = await response.arrayBuffer();
        if (onProgress) onProgress(1, buffer.byteLength, buffer.byteLength, sourceHeader);
      }

      if (stallTimer) clearTimeout(stallTimer);

      // Verify GLB binary magic header ('glTF' = 0x46546C67 little-endian) before Three.js parse
      if (!buffer || buffer.byteLength < 12) {
        throw new Error('Downloaded file is empty or truncated');
      }
      const magic = new DataView(buffer, 0, 4).getUint32(0, true);
      if (magic !== 0x46546C67) {
        throw new Error('Invalid GLB file header (expected binary glTF)');
      }

      const byteLength = buffer.byteLength;
      const gltf = await new Promise((resolve, reject) => {
        try {
          this.gltfLoader.parse(buffer, '', resolve, (parseErr) => {
            const msg = parseErr?.message || String(parseErr || 'Invalid GLB data');
            reject(new Error(`GLB parse failed: ${msg}`));
          });
        } catch (syncErr) {
          const msg = syncErr?.message || String(syncErr || 'Parser exception');
          reject(new Error(`GLB parse failed: ${msg}`));
        }
      });

      return {
        gltf,
        sourceHeader,
        byteLength,
      };
    } catch (err) {
      if (stallTimer) clearTimeout(stallTimer);
      if (err?.message === 'SKIPPED_BY_USER') {
        throw err;
      }
      if (stallTimedOut || err?.name === 'AbortError') {
        throw new Error('Download timed out (connection stalled)');
      }
      if (err?.name === 'TypeError') {
        throw new Error('Offline or network unreachable');
      }
      throw err;
    }
  }

  /**
   * Sequentially streams the direct GitHub Release V1.0.0 GLB models (or local overrides)
   * with on-device caching and mobile GPU texture downscaling, falling back cleanly to
   * procedural meshes only if a URL fails, is offline, or is skipped — while recording clear
   * per-model status and failure messages for the UI.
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
        ? 'Connecting directly to GitHub Release V1.0.0 & on-device cache...'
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
      statuses: {
        map: {
          mode: mapSrc.source,
          message: mapSrc.exists ? 'Queued GitHub Release V1.0.0' : 'Procedural forest active',
          error: null,
        },
        car: {
          mode: carSrc.source,
          message: carSrc.exists ? 'Queued GitHub Release V1.0.0' : 'Procedural hero car active',
          error: null,
        },
        driver: {
          mode: driverSrc.source,
          message: driverSrc.exists ? 'Queued GitHub Release V1.0.0' : 'Procedural driver active',
          error: null,
        },
        sky: {
          mode: skySrc.source,
          message: skySrc.exists ? 'Custom HDRI / Sky queued' : 'Procedural twilight HDRI sky',
          error: null,
        },
      },
      warnings: [],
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
        assetModes: result.modes,
        assetStatuses: result.statuses,
        warnings: result.warnings,
      });
      return result;
    }

    const totalWeight = loadQueue.reduce((acc, item) => acc + item.weight, 0);
    let completedWeight = 0;

    for (const item of loadQueue) {
      if (this._skipRequested) {
        result.modes[item.slot] = 'procedural';
        result.statuses[item.slot] = {
          mode: 'procedural',
          message: 'Skipped by user — procedural fallback active',
          error: null,
        };
        continue;
      }

      const startPct = 10 + (completedWeight / totalWeight) * 74;
      const spanPct = (item.weight / totalWeight) * 74;
      try {
        onStageProgress({
          percent: Math.round(startPct),
          stage: 'STREAMING',
          detail: `Loading ${item.label} from GitHub V1.0.0...`,
          assetModes: result.modes,
          assetStatuses: result.statuses,
          warnings: result.warnings,
        });

        const { gltf, sourceHeader, byteLength } = await this.loadGLB(
          item.src.url,
          item.src.bytes,
          (ratio, loaded, total, headerSource) => {
            const mbLoaded = (loaded / (1024 * 1024)).toFixed(1);
            const mbTotal = total > 0 ? ` / ${(total / (1024 * 1024)).toFixed(1)} MB` : ' MB';
            const prefix = headerSource === 'disk-cache' ? 'Cached' : 'Downloading';
            onStageProgress({
              percent: Math.round(startPct + ratio * spanPct),
              stage: 'STREAMING',
              detail: `${prefix} ${item.label}: ${mbLoaded}${mbTotal}`,
              assetModes: result.modes,
              assetStatuses: result.statuses,
              warnings: result.warnings,
            });
          }
        );

        const resolvedMode = item.src.source === 'github-release' && sourceHeader === 'disk-cache'
          ? 'cached-release'
          : item.src.source;
        const sizeMb = (byteLength / (1024 * 1024)).toFixed(1);
        result.modes[item.slot] = resolvedMode;
        result.statuses[item.slot] = {
          mode: resolvedMode,
          message: resolvedMode === 'cached-release'
            ? `Loaded from on-device cache (${sizeMb} MB)`
            : resolvedMode === 'github-release'
              ? `Streamed & cached from GitHub V1.0.0 (${sizeMb} MB)`
              : resolvedMode === 'user'
                ? `Loaded local file (${sizeMb} MB)`
                : `Loaded bundled GLB (${sizeMb} MB)`,
          error: null,
        };

        onStageProgress({
          percent: Math.round(startPct + spanPct),
          stage: 'OPTIMIZING',
          detail: `Optimizing ${item.label} textures for mobile GPU...`,
          assetModes: result.modes,
          assetStatuses: result.statuses,
          warnings: result.warnings,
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
        if (err?.message === 'SKIPPED_BY_USER') {
          result.modes[item.slot] = 'procedural';
          result.statuses[item.slot] = {
            mode: 'procedural',
            message: 'Skipped by user — procedural fallback active',
            error: null,
          };
        } else {
          const reason = err?.message || 'Unknown load error';
          console.warn(`[HorizonAssetLoader] Fallback to procedural for ${item.slot}:`, reason);
          result.modes[item.slot] = 'procedural';
          result.statuses[item.slot] = {
            mode: 'procedural',
            message: 'Using procedural fallback',
            error: `Failed: ${reason}`,
          };
          result.warnings.push(`${item.label} failed (${reason}) — procedural fallback active`);
          onStageProgress({
            percent: Math.round(startPct + spanPct),
            stage: 'FALLBACK',
            detail: `${item.label} failed (${reason}) — using procedural fallback`,
            assetModes: result.modes,
            assetStatuses: result.statuses,
            warnings: result.warnings,
          });
          await new Promise((r) => setTimeout(r, 350));
        }
      }
      completedWeight += item.weight;
    }

    return result;
  }

  dispose() {
    this.dracoLoader.dispose();
  }
}
