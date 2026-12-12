import * as THREE from 'three';
import { RGBELoader } from 'three/addons/loaders/RGBELoader.js';
import { ATMOSPHERE_PRESETS, PERFORMANCE_PRESETS } from './config.js';

/**
 * Generates a lightweight procedural twilight forest equirectangular sky texture (512x256)
 * baked ONCE per preset through PMREMGenerator for crisp clearcoat reflections with minimal VRAM.
 */
function buildProceduralSkyTexture(preset) {
  const width = 512;
  const height = 256;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');

  const grad = ctx.createLinearGradient(0, 0, 0, height);
  grad.addColorStop(0.0, preset.skyZenith);
  grad.addColorStop(0.32, preset.skyMid);
  grad.addColorStop(0.49, preset.skyHorizon);
  grad.addColorStop(0.54, '#132422');
  grad.addColorStop(0.75, '#0A1514');
  grad.addColorStop(1.0, '#05090B');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, width, height);

  const sunU = ((preset.sunAzimuthDeg % 360) / 360) * width;
  const sunV = (0.5 - (preset.sunElevationDeg / 180)) * height;

  const halo = ctx.createRadialGradient(sunU, sunV, 2, sunU, sunV, 96);
  halo.addColorStop(0.0, '#FFFFFF');
  halo.addColorStop(0.14, preset.sunColor);
  halo.addColorStop(0.42, 'rgba(255, 160, 92, 0.34)');
  halo.addColorStop(1.0, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = halo;
  ctx.fillRect(0, 0, width, height);

  const neonU = (sunU + width * 0.5) % width;
  const neonGlow = ctx.createRadialGradient(neonU, height * 0.48, 4, neonU, height * 0.48, 110);
  neonGlow.addColorStop(0.0, 'rgba(0, 240, 255, 0.30)');
  neonGlow.addColorStop(0.5, 'rgba(0, 140, 195, 0.14)');
  neonGlow.addColorStop(1.0, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = neonGlow;
  ctx.fillRect(0, 0, width, height);

  ctx.save();
  for (let i = 0; i < 24; i++) {
    const cx = (i * 53) % width;
    const cy = 32 + ((i * 23) % 74);
    const rx = 28 + (i % 5) * 14;
    const ry = 4 + (i % 4) * 3;
    const cloudGrad = ctx.createRadialGradient(cx, cy, 1, cx, cy, rx);
    cloudGrad.addColorStop(0, 'rgba(255, 224, 194, 0.22)');
    cloudGrad.addColorStop(1, 'rgba(255, 224, 194, 0)');
    ctx.fillStyle = cloudGrad;
    ctx.beginPath();
    ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();

  ctx.fillStyle = '#091516';
  ctx.beginPath();
  ctx.moveTo(0, height * 0.52);
  for (let x = 0; x <= width; x += 6) {
    const ridge = Math.sin(x * 0.04) * 5 + Math.cos(x * 0.14) * 3;
    ctx.lineTo(x, height * 0.515 - Math.abs(ridge));
  }
  ctx.lineTo(width, height * 0.56);
  ctx.lineTo(0, height * 0.56);
  ctx.closePath();
  ctx.fill();

  const texture = new THREE.CanvasTexture(canvas);
  texture.mapping = THREE.EquirectangularReflectionMapping;
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.needsUpdate = true;
  return texture;
}

export class EnvironmentController {
  constructor(renderer, scene) {
    this.renderer = renderer;
    this.scene = scene;
    this.pmrem = new THREE.PMREMGenerator(renderer);
    this.pmrem.compileEquirectangularShader();

    this.currentPreset = ATMOSPHERE_PRESETS.NEON_DUSK;
    this.customSkyTexture = null;
    this.customEnvRT = null;
    // Cache baked PMREM targets per preset so PMREM is NEVER re-baked per frame or on repeat toggles
    this._presetCache = new Map();
    this.shadowsEnabled = true;
    this.fogEnabled = true;
    this.shadowUpdateDistSq = 0.85 * 0.85;

    // Clamped 1024x1024 soft PCF directional sunlight with distance-throttled shadow updates
    this.sunLight = new THREE.DirectionalLight('#FFB370', 3.1);
    this.sunLight.castShadow = true;
    this.sunLight.shadow.mapSize.set(1024, 1024);
    this.sunLight.shadow.camera.near = 2;
    this.sunLight.shadow.camera.far = 130;
    const d = 28;
    this.sunLight.shadow.camera.left = -d;
    this.sunLight.shadow.camera.right = d;
    this.sunLight.shadow.camera.top = d;
    this.sunLight.shadow.camera.bottom = -d;
    this.sunLight.shadow.bias = -0.0005;
    this.sunLight.shadow.normalBias = 0.032;
    this.sunLight.shadow.radius = 2.0;
    scene.add(this.sunLight);
    scene.add(this.sunLight.target);

    // On-demand shadow map updates save ~40% GPU time on mobile GPUs
    this.renderer.shadowMap.autoUpdate = false;
    this.renderer.shadowMap.needsUpdate = true;

    this.hemiLight = new THREE.HemisphereLight('#5EA2CC', '#101D17', 0.95);
    scene.add(this.hemiLight);

    this.rimLight = new THREE.DirectionalLight('#00D8FF', 0.52);
    this.rimLight.position.set(-28, 16, -24);
    scene.add(this.rimLight);

    this._sunDir = new THREE.Vector3();
    this._lastShadowAnchor = new THREE.Vector3(Infinity, Infinity, Infinity);
    this._shadowFrameSkip = 0;

    this.applyPreset('NEON_DUSK');
  }

  /**
   * Configures shadow resolution & frustum size for the active mobile GPU quality preset.
   */
  applyPerformancePreset(presetId) {
    const perf = PERFORMANCE_PRESETS[presetId] || PERFORMANCE_PRESETS.BALANCED;
    this.shadowUpdateDistSq = perf.shadowUpdateDistance * perf.shadowUpdateDistance;

    const d = perf.shadowFrustumHalf;
    this.sunLight.shadow.camera.left = -d;
    this.sunLight.shadow.camera.right = d;
    this.sunLight.shadow.camera.top = d;
    this.sunLight.shadow.camera.bottom = -d;
    this.sunLight.shadow.camera.updateProjectionMatrix();

    if (this.sunLight.shadow.mapSize.x !== perf.shadowMapSize) {
      this.sunLight.shadow.mapSize.set(perf.shadowMapSize, perf.shadowMapSize);
      if (this.sunLight.shadow.map) {
        this.sunLight.shadow.map.dispose();
        this.sunLight.shadow.map = null;
      }
    }
    this.requestShadowRefresh();
  }

  requestShadowRefresh() {
    if (this.shadowsEnabled) {
      this.renderer.shadowMap.needsUpdate = true;
    }
  }

  /**
   * Loads a custom .hdr or equirectangular sky image ONCE and bakes its PMREM envMap.
   */
  async loadCustomSky(url, onProgress) {
    const lower = url.toLowerCase();
    const isHdr = lower.endsWith('.hdr') || lower.includes('type=hdr');

    const texture = await new Promise((resolve, reject) => {
      if (isHdr) {
        const rgbeLoader = new RGBELoader();
        rgbeLoader.load(
          url,
          (tex) => {
            tex.mapping = THREE.EquirectangularReflectionMapping;
            resolve(tex);
          },
          (xhr) => {
            if (onProgress && xhr.total > 0) onProgress(xhr.loaded / xhr.total);
          },
          reject
        );
      } else {
        const texLoader = new THREE.TextureLoader();
        texLoader.load(
          url,
          (tex) => {
            tex.mapping = THREE.EquirectangularReflectionMapping;
            tex.colorSpace = THREE.SRGBColorSpace;
            resolve(tex);
          },
          undefined,
          reject
        );
      }
    });

    if (this.customSkyTexture) this.customSkyTexture.dispose();
    if (this.customEnvRT) this.customEnvRT.dispose();

    this.customSkyTexture = texture;
    this.customEnvRT = this.pmrem.fromEquirectangular(texture);
    this.scene.environment = this.customEnvRT.texture;
    this.scene.background = texture;
    this.scene.backgroundBlurriness = 0.04;
    this.scene.backgroundIntensity = 1.05;
  }

  clearCustomSky() {
    if (this.customSkyTexture) {
      this.customSkyTexture.dispose();
      this.customSkyTexture = null;
    }
    if (this.customEnvRT) {
      this.customEnvRT.dispose();
      this.customEnvRT = null;
    }
    this.applyPreset(this.currentPreset.id);
  }

  applyPreset(presetId) {
    const preset = ATMOSPHERE_PRESETS[presetId] || ATMOSPHERE_PRESETS.NEON_DUSK;
    this.currentPreset = preset;

    this.sunLight.color.set(preset.sunColor);
    this.sunLight.intensity = preset.sunIntensity;

    const phi = THREE.MathUtils.degToRad(90 - preset.sunElevationDeg);
    const theta = THREE.MathUtils.degToRad(preset.sunAzimuthDeg);
    this._sunDir.setFromSphericalCoords(1, phi, theta).normalize();

    this.hemiLight.color.set(preset.hemiSky);
    this.hemiLight.groundColor.set(preset.hemiGround);
    this.hemiLight.intensity = preset.hemiIntensity;

    this.renderer.toneMappingExposure = preset.exposure;

    if (this.fogEnabled) {
      this.scene.fog = new THREE.FogExp2(preset.fogColor, preset.fogDensity);
    } else {
      this.scene.fog = null;
    }

    if (!this.customSkyTexture) {
      let cached = this._presetCache.get(preset.id);
      if (!cached) {
        const bgTex = buildProceduralSkyTexture(preset);
        const envRT = this.pmrem.fromEquirectangular(bgTex);
        cached = { bgTex, envRT };
        this._presetCache.set(preset.id, cached);
      }
      this.scene.environment = cached.envRT.texture;
      this.scene.background = cached.bgTex;
      this.scene.backgroundBlurriness = 0.04;
      this.scene.backgroundIntensity = 1.05;
    }

    this._lastShadowAnchor.set(Infinity, Infinity, Infinity);
    this.requestShadowRefresh();
  }

  setFogEnabled(enabled) {
    this.fogEnabled = enabled;
    if (enabled) {
      this.scene.fog = new THREE.FogExp2(this.currentPreset.fogColor, this.currentPreset.fogDensity);
    } else {
      this.scene.fog = null;
    }
  }

  setShadowsEnabled(enabled) {
    this.shadowsEnabled = enabled;
    this.sunLight.castShadow = enabled;
    this.renderer.shadowMap.enabled = enabled;
    if (enabled) {
      this._lastShadowAnchor.set(Infinity, Infinity, Infinity);
      this.requestShadowRefresh();
    }
  }

  /**
   * Moves the clamped directional shadow frustum with the hero car and triggers a shadow
   * map re-render ONLY when the vehicle moves past the threshold distance (or every few frames while driving).
   */
  updateShadowAnchor(carPos, isMoving = true) {
    if (!this.shadowsEnabled) return;

    const dx = carPos.x - this._lastShadowAnchor.x;
    const dy = carPos.y - this._lastShadowAnchor.y;
    const dz = carPos.z - this._lastShadowAnchor.z;
    const distSq = dx * dx + dy * dy + dz * dz;

    if (distSq < this.shadowUpdateDistSq) {
      // Refresh shadows periodically while car rotates in place, otherwise stay zero-cost
      if (isMoving && (++this._shadowFrameSkip % 4 === 0)) {
        this.renderer.shadowMap.needsUpdate = true;
      }
      return;
    }

    this._shadowFrameSkip = 0;
    const snap = 0.5;
    const sx = Math.round(carPos.x / snap) * snap;
    const sy = Math.round(carPos.y / snap) * snap;
    const sz = Math.round(carPos.z / snap) * snap;

    this._lastShadowAnchor.set(sx, sy, sz);
    this.sunLight.target.position.set(sx, sy, sz);
    this.sunLight.position.set(
      sx + this._sunDir.x * 54,
      sy + this._sunDir.y * 54,
      sz + this._sunDir.z * 54
    );
    this.sunLight.target.updateMatrixWorld();
    this.renderer.shadowMap.needsUpdate = true;
  }

  dispose() {
    for (const entry of this._presetCache.values()) {
      entry.bgTex.dispose();
      entry.envRT.dispose();
    }
    this._presetCache.clear();
    if (this.customSkyTexture) this.customSkyTexture.dispose();
    if (this.customEnvRT) this.customEnvRT.dispose();
    this.pmrem.dispose();
  }
}
