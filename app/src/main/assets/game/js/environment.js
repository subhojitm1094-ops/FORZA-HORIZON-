import * as THREE from 'three';
import { RGBELoader } from 'three/addons/loaders/RGBELoader.js';
import { ATMOSPHERE_PRESETS } from './config.js';

/**
 * Creates a procedural high-dynamic-range equirectangular twilight forest sky texture
 * and processes it through PMREMGenerator for crisp clearcoat car reflections.
 */
function buildProceduralSkyTexture(preset) {
  const width = 1024;
  const height = 512;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');

  // Vertical sky-to-forest-bounce gradient
  const grad = ctx.createLinearGradient(0, 0, 0, height);
  grad.addColorStop(0.0, preset.skyZenith);
  grad.addColorStop(0.32, preset.skyMid);
  grad.addColorStop(0.49, preset.skyHorizon);
  grad.addColorStop(0.54, '#132422');
  grad.addColorStop(0.75, '#0A1514');
  grad.addColorStop(1.0, '#05090B');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, width, height);

  // Volumetric horizon glow sun disc & scatter
  const sunU = ((preset.sunAzimuthDeg % 360) / 360) * width;
  const sunV = (0.5 - (preset.sunElevationDeg / 180)) * height;

  const halo = ctx.createRadialGradient(sunU, sunV, 4, sunU, sunV, 190);
  halo.addColorStop(0.0, '#FFFFFF');
  halo.addColorStop(0.12, preset.sunColor);
  halo.addColorStop(0.38, 'rgba(255, 160, 92, 0.35)');
  halo.addColorStop(1.0, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = halo;
  ctx.fillRect(0, 0, width, height);

  // Subtle neon cyan atmospheric horizon band on opposite azimuth for reflections
  const neonU = (sunU + width * 0.5) % width;
  const neonGlow = ctx.createRadialGradient(neonU, height * 0.48, 8, neonU, height * 0.48, 220);
  neonGlow.addColorStop(0.0, 'rgba(0, 240, 255, 0.32)');
  neonGlow.addColorStop(0.5, 'rgba(0, 140, 195, 0.14)');
  neonGlow.addColorStop(1.0, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = neonGlow;
  ctx.fillRect(0, 0, width, height);

  // High-altitude wispy clouds for rich reflections across curved car panels
  ctx.save();
  for (let i = 0; i < 42; i++) {
    const cx = ((i * 97) % width);
    const cy = 65 + ((i * 43) % 150);
    const rx = 50 + (i % 5) * 28;
    const ry = 8 + (i % 4) * 5;
    const cloudGrad = ctx.createRadialGradient(cx, cy, 2, cx, cy, rx);
    cloudGrad.addColorStop(0, 'rgba(255, 224, 194, 0.22)');
    cloudGrad.addColorStop(1, 'rgba(255, 224, 194, 0)');
    ctx.fillStyle = cloudGrad;
    ctx.beginPath();
    ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();

  // Distant dark redwood silhouette ridge along horizon
  ctx.fillStyle = '#091516';
  ctx.beginPath();
  ctx.moveTo(0, height * 0.52);
  for (let x = 0; x <= width; x += 8) {
    const ridge = Math.sin(x * 0.02) * 9 + Math.cos(x * 0.07) * 5 + Math.sin(x * 0.19) * 3;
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
    this.currentEnvRT = null;
    this.currentBgTexture = null;
    this.shadowsEnabled = true;
    this.fogEnabled = true;

    // Directional Sunlight with high-res shadow frustum tracking the hero vehicle
    this.sunLight = new THREE.DirectionalLight('#FFB370', 3.1);
    this.sunLight.castShadow = true;
    this.sunLight.shadow.mapSize.set(2048, 2048);
    this.sunLight.shadow.camera.near = 2;
    this.sunLight.shadow.camera.far = 160;
    const d = 34;
    this.sunLight.shadow.camera.left = -d;
    this.sunLight.shadow.camera.right = d;
    this.sunLight.shadow.camera.top = d;
    this.sunLight.shadow.camera.bottom = -d;
    this.sunLight.shadow.bias = -0.00045;
    this.sunLight.shadow.normalBias = 0.03;
    this.sunLight.shadow.radius = 2.5;
    scene.add(this.sunLight);
    scene.add(this.sunLight.target);

    // Cool sky / mossy forest bounce hemisphere fill
    this.hemiLight = new THREE.HemisphereLight('#5EA2CC', '#101D17', 0.95);
    scene.add(this.hemiLight);

    // Subtle rim backlight for silhouette pop in dense forest shadows
    this.rimLight = new THREE.DirectionalLight('#00D8FF', 0.55);
    this.rimLight.position.set(-28, 16, -24);
    scene.add(this.rimLight);

    this._sunDir = new THREE.Vector3();
    this.applyPreset('NEON_DUSK');
  }

  /**
   * Loads a custom .hdr or equirectangular sky image into PMREMGenerator.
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

    this.customSkyTexture = texture;
    this._rebuildPMREM(texture);
  }

  clearCustomSky() {
    if (this.customSkyTexture) {
      this.customSkyTexture.dispose();
      this.customSkyTexture = null;
    }
    this.applyPreset(this.currentPreset.id);
  }

  _rebuildPMREM(sourceEquirect) {
    const newEnvRT = this.pmrem.fromEquirectangular(sourceEquirect);
    if (this.currentEnvRT) {
      this.currentEnvRT.dispose();
    }
    this.currentEnvRT = newEnvRT;
    this.scene.environment = newEnvRT.texture;
    this.scene.background = sourceEquirect;
    this.scene.backgroundBlurriness = 0.04;
    this.scene.backgroundIntensity = 1.05;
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
      const oldBg = this.currentBgTexture;
      const skyTex = buildProceduralSkyTexture(preset);
      this.currentBgTexture = skyTex;
      this._rebuildPMREM(skyTex);
      if (oldBg) oldBg.dispose();
    }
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
  }

  /**
   * Moves the high-resolution directional shadow frustum smoothly with the hero car,
   * snapping to world texel grid to prevent shadow edge shimmer.
   */
  updateShadowAnchor(carPos) {
    const snap = 0.5;
    const sx = Math.round(carPos.x / snap) * snap;
    const sy = Math.round(carPos.y / snap) * snap;
    const sz = Math.round(carPos.z / snap) * snap;

    this.sunLight.target.position.set(sx, sy, sz);
    this.sunLight.position.set(
      sx + this._sunDir.x * 64,
      sy + this._sunDir.y * 64,
      sz + this._sunDir.z * 64
    );
    this.sunLight.target.updateMatrixWorld();
  }

  dispose() {
    if (this.currentEnvRT) this.currentEnvRT.dispose();
    if (this.currentBgTexture) this.currentBgTexture.dispose();
    if (this.customSkyTexture) this.customSkyTexture.dispose();
    this.pmrem.dispose();
  }
}
