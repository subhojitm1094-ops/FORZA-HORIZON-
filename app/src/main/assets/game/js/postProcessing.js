import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { FXAAShader } from 'three/addons/shaders/FXAAShader.js';
import { SMAAPass } from 'three/addons/postprocessing/SMAAPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { ATMOSPHERE_PRESETS, PERFORMANCE_PRESETS } from './config.js';

export class PostProcessingPipeline {
  constructor(renderer, scene, camera) {
    this.renderer = renderer;
    this.scene = scene;
    this.camera = camera;

    const size = new THREE.Vector2();
    renderer.getSize(size);
    const pr = renderer.getPixelRatio();
    this.bloomScale = PERFORMANCE_PRESETS.BALANCED.bloomScale;

    const supportsHalfFloatFbo =
      renderer.extensions.has('EXT_color_buffer_half_float') ||
      renderer.extensions.has('EXT_color_buffer_float');

    const renderTarget = new THREE.WebGLRenderTarget(
      Math.max(1, Math.floor(size.x * pr)),
      Math.max(1, Math.floor(size.y * pr)),
      {
        type: supportsHalfFloatFbo ? THREE.HalfFloatType : THREE.UnsignedByteType,
        samples: 0,
      }
    );

    this.composer = new EffectComposer(renderer, renderTarget);
    this.composer.setPixelRatio(pr);
    this.composer.setSize(size.x, size.y);

    this.renderPass = new RenderPass(scene, camera);
    this.composer.addPass(this.renderPass);

    // Half-resolution UnrealBloomPass cuts mobile fragment fillrate by ~75%
    const preset = ATMOSPHERE_PRESETS.NEON_DUSK;
    this.bloomPass = new UnrealBloomPass(
      new THREE.Vector2(
        Math.max(1, Math.floor(size.x * this.bloomScale)),
        Math.max(1, Math.floor(size.y * this.bloomScale))
      ),
      preset.bloomStrength,
      preset.bloomRadius,
      preset.bloomThreshold
    );
    this.composer.addPass(this.bloomPass);

    this.outputPass = new OutputPass();
    this.composer.addPass(this.outputPass);

    this.fxaaPass = new ShaderPass(FXAAShader);
    this.fxaaPass.material.uniforms['resolution'].value.set(
      1 / Math.max(1, size.x * pr),
      1 / Math.max(1, size.y * pr)
    );
    this.composer.addPass(this.fxaaPass);

    this.smaaPass = new SMAAPass(
      Math.max(1, Math.floor(size.x * pr)),
      Math.max(1, Math.floor(size.y * pr))
    );
    this.smaaPass.enabled = false;
    this.composer.addPass(this.smaaPass);

    this.bloomEnabled = true;
    this.aaMode = 'FXAA';
    this.adaptiveLowFpsBypass = false;
  }

  applyAtmospherePreset(presetId) {
    const preset = ATMOSPHERE_PRESETS[presetId] || ATMOSPHERE_PRESETS.NEON_DUSK;
    this.bloomPass.strength = preset.bloomStrength;
    this.bloomPass.radius = preset.bloomRadius;
    this.bloomPass.threshold = preset.bloomThreshold;
  }

  applyPerformancePreset(presetId, width, height, pixelRatio) {
    const perf = PERFORMANCE_PRESETS[presetId] || PERFORMANCE_PRESETS.BALANCED;
    this.bloomScale = perf.bloomScale;
    this.adaptiveLowFpsBypass = false;
    this.resize(width, height, pixelRatio);
  }

  setBloomEnabled(enabled) {
    this.bloomEnabled = enabled;
    this.bloomPass.enabled = enabled && !this.adaptiveLowFpsBypass;
  }

  setAAMode(mode) {
    this.aaMode = mode;
    this.fxaaPass.enabled = mode === 'FXAA' && !this.adaptiveLowFpsBypass;
    this.smaaPass.enabled = mode === 'SMAA' && !this.adaptiveLowFpsBypass;
  }

  /**
   * Automatically skips heavy multi-pass post-processing if sustained mobile FPS drops too low.
   */
  setAdaptiveBypass(bypass) {
    if (this.adaptiveLowFpsBypass === bypass) return;
    this.adaptiveLowFpsBypass = bypass;
    this.bloomPass.enabled = this.bloomEnabled && !bypass;
    this.fxaaPass.enabled = this.aaMode === 'FXAA' && !bypass;
    this.smaaPass.enabled = this.aaMode === 'SMAA' && !bypass;
  }

  resize(width, height, pixelRatio) {
    this.composer.setPixelRatio(pixelRatio);
    this.composer.setSize(width, height);
    this.bloomPass.resolution.set(
      Math.max(1, Math.floor(width * this.bloomScale)),
      Math.max(1, Math.floor(height * this.bloomScale))
    );
    this.fxaaPass.material.uniforms['resolution'].value.set(
      1 / Math.max(1, width * pixelRatio),
      1 / Math.max(1, height * pixelRatio)
    );
    this.smaaPass.setSize(
      Math.max(1, Math.floor(width * pixelRatio)),
      Math.max(1, Math.floor(height * pixelRatio))
    );
  }

  render() {
    // Direct single-pass render when post-processing is off or adaptive bypass is active (zero extra fillrate!)
    if (this.adaptiveLowFpsBypass || (!this.bloomEnabled && this.aaMode === 'OFF')) {
      this.renderer.render(this.scene, this.camera);
    } else {
      this.composer.render();
    }
  }

  dispose() {
    this.composer.dispose();
  }
}
