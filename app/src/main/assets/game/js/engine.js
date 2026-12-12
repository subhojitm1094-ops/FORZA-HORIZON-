import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { CAMERA_MODES, DEFAULT_GRAPHICS_CONFIG } from './config.js';
import { EnvironmentController } from './environment.js';
import { PostProcessingPipeline } from './postProcessing.js';
import { HorizonAssetLoader } from './assetLoader.js';
import { upgradeCarMaterials, setCarClearcoatEnabled, updateCarLights } from './carMaterials.js';
import { seatRiggedDriverInCockpit, animateDriverInCockpit, applyDriverSeatOffset } from './driverRig.js';
import { buildProceduralForestWorld, buildProceduralHeroCar, buildProceduralDriver } from './proceduralFallback.js';
import { VehiclePhysics } from './physics.js';

function notifyAndroid(method, payload) {
  try {
    if (window.AndroidBridge && typeof window.AndroidBridge[method] === 'function') {
      window.AndroidBridge[method](typeof payload === 'string' ? payload : JSON.stringify(payload));
    }
  } catch (err) {
    console.warn('[AndroidBridge] call failed:', method, err);
  }
}

class HorizonForestEngine {
  constructor() {
    this.container = document.getElementById('viewport');
    this.scene = new THREE.Scene();

    this.camera = new THREE.PerspectiveCamera(
      62,
      window.innerWidth / Math.max(1, window.innerHeight),
      0.15,
      900
    );

    this.renderer = new THREE.WebGLRenderer({
      antialias: false, // Handled cleanly by EffectComposer FXAA/SMAA
      powerPreference: 'high-performance',
      stencil: false,
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.75));
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.12;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.container.appendChild(this.renderer.domElement);

    this.environment = new EnvironmentController(this.renderer, this.scene);
    this.postProcessing = new PostProcessingPipeline(this.renderer, this.scene, this.camera);
    this.assetLoader = new HorizonAssetLoader();
    this.physics = new VehiclePhysics();

    // Smooth OrbitControls for ORBIT Showroom camera mode
    this.orbitControls = new OrbitControls(this.camera, this.renderer.domElement);
    this.orbitControls.enableDamping = true;
    this.orbitControls.dampingFactor = 0.06;
    this.orbitControls.maxPolarAngle = Math.PI * 0.49;
    this.orbitControls.minDistance = 2.6;
    this.orbitControls.maxDistance = 14.0;
    this.orbitControls.enabled = false;

    this.graphicsConfig = { ...DEFAULT_GRAPHICS_CONFIG };
    this.cameraModeIndex = 0; // CHASE
    this.headlightsOn = true;
    this.assetModes = { map: 'procedural', car: 'procedural', driver: 'procedural', sky: 'procedural' };

    this.worldContainer = new THREE.Group();
    this.carContainer = new THREE.Group();
    this.scene.add(this.worldContainer, this.carContainer);

    this.carRoot = null;
    this.carHandles = null;
    this.driverRig = null;
    this.proceduralCarMeta = null;
    this.fireflies = null;
    this.headlightSpots = [];
    this.tailGlowLight = null;

    this.controls = {
      throttle: 0,
      brake: 0,
      steer: 0,
      handbrake: false,
      nitro: false,
    };
    this.keyState = {};

    // Pre-allocated camera scratch vectors
    this._camPos = new THREE.Vector3();
    this._camLook = new THREE.Vector3();
    this._desiredPos = new THREE.Vector3();
    this._desiredLook = new THREE.Vector3();
    this._localOffset = new THREE.Vector3();
    this._worldQuat = new THREE.Quaternion();

    this._lastTime = performance.now();
    this._telemetryAccum = 0;
    this._fpsFrames = 0;
    this._fpsAccum = 0;
    this._fpsValue = 60;
    this._running = false;

    this._bindEvents();
    this._exposeGlobalApi();
  }

  async init() {
    await this.loadSceneAssets();
    this._running = true;
    this._lastTime = performance.now();
    requestAnimationFrame((t) => this._loop(t));
  }

  async loadSceneAssets() {
    this._clearSceneObjects();

    const loaded = await this.assetLoader.loadAllAvailableAssets((progress) => {
      notifyAndroid('onLoadProgress', progress);
    });
    this.assetModes = loaded.modes;

    // 1. Sky / HDRI Environment -> PMREM
    if (loaded.skyUrl) {
      notifyAndroid('onLoadProgress', {
        percent: 84,
        stage: 'ENVIRONMENT',
        detail: 'Baking PMREM sky reflections...',
      });
      try {
        await this.environment.loadCustomSky(loaded.skyUrl);
      } catch (err) {
        console.warn('[HorizonEngine] Custom sky failed, using procedural twilight sky:', err);
        this.assetModes.sky = 'procedural';
        this.environment.clearCustomSky();
      }
    } else {
      this.environment.clearCustomSky();
    }

    // 2. Open-World Forest Map (Custom GLB or Procedural Fallback)
    if (loaded.mapGltf) {
      const mapRoot = loaded.mapGltf.scene;
      mapRoot.traverse((obj) => {
        if (obj.isMesh) {
          obj.receiveShadow = true;
          obj.castShadow = true;
        }
      });
      this.worldContainer.add(mapRoot);
      this.physics.setCustomTerrainRoot(mapRoot);
      this.fireflies = null;
    } else {
      const { worldGroup, fireflies } = buildProceduralForestWorld();
      this.worldContainer.add(worldGroup);
      this.fireflies = fireflies;
      this.physics.setCustomTerrainRoot(null);
    }

    // 3. Hero Vehicle (Custom car.glb or Composite Procedural GT-R) + Automatic PBR Upgrade
    notifyAndroid('onLoadProgress', {
      percent: 89,
      stage: 'MATERIALS',
      detail: 'Upgrading Clearcoat 1.0, metallic flakes & glass transmission...',
    });

    let seatAnchor = null;
    if (loaded.carGltf) {
      this.carRoot = loaded.carGltf.scene;
      this.proceduralCarMeta = null;
      // Normalize custom car scale to ~4.65m sports car length and ground wheels at y=0
      const box = new THREE.Box3().setFromObject(this.carRoot);
      const size = new THREE.Vector3();
      const center = new THREE.Vector3();
      box.getSize(size);
      box.getCenter(center);
      const maxHorizontal = Math.max(size.x, size.z, 0.001);
      if (maxHorizontal > 8.5 || maxHorizontal < 2.2) {
        const norm = 4.65 / maxHorizontal;
        this.carRoot.scale.multiplyScalar(norm);
        this.carRoot.updateMatrixWorld(true);
        box.setFromObject(this.carRoot);
        box.getCenter(center);
      }
      this.carRoot.position.set(-center.x, -box.min.y, -center.z);

      const wrapper = new THREE.Group();
      wrapper.add(this.carRoot);
      this.carRoot = wrapper;
    } else {
      const built = buildProceduralHeroCar();
      this.carRoot = built.carRoot;
      this.proceduralCarMeta = built;
      seatAnchor = built.driverSeatAnchor;
    }

    this.carHandles = upgradeCarMaterials(this.carRoot, {
      clearcoatEnabled: this.graphicsConfig.clearcoatEnabled,
    });
    this._attachVehicleLights(this.carRoot);
    this.carContainer.add(this.carRoot);

    // 4. Seat Rigged Driver Character Inside Cockpit
    notifyAndroid('onLoadProgress', {
      percent: 93,
      stage: 'RIGGING',
      detail: 'Seating rigged driver in cockpit & aligning steering hands...',
    });

    if (loaded.driverGltf) {
      this.driverRig = seatRiggedDriverInCockpit(loaded.driverGltf.scene, this.carRoot, seatAnchor);
    } else {
      const anchor = seatAnchor || new THREE.Vector3(-0.38, 0.62, -0.22);
      this.driverRig = buildProceduralDriver(this.carRoot, anchor);
    }

    // Place vehicle at spawn point and snap camera behind car
    this.physics.step(0.016, this.controls, this.carContainer);
    this._snapCameraImmediate();

    // 5. GPU Shader Warmup & PMREM Compilation
    notifyAndroid('onLoadProgress', {
      percent: 97,
      stage: 'GPU_INIT',
      detail: 'Compiling PBR shaders & warming GPU pipeline...',
    });
    try {
      if (typeof this.renderer.compileAsync === 'function') {
        await this.renderer.compileAsync(this.scene, this.camera);
      } else {
        this.renderer.compile(this.scene, this.camera);
      }
    } catch (e) {
      console.warn('[HorizonEngine] compileAsync warning:', e);
    }

    notifyAndroid('onLoadProgress', {
      percent: 100,
      stage: 'READY',
      detail: 'Horizon Forest: Neon Overdrive Ready',
      assetModes: this.assetModes,
    });
  }

  _attachVehicleLights(carRoot) {
    this.headlightSpots = [];
    for (const side of [-1, 1]) {
      const spot = new THREE.SpotLight('#D2FAFF', 22, 68, Math.PI * 0.25, 0.55, 1.35);
      spot.position.set(side * 0.72, 0.74, 2.35);
      const target = new THREE.Object3D();
      target.position.set(side * 1.1, 0.0, 26);
      carRoot.add(target);
      spot.target = target;
      carRoot.add(spot);
      this.headlightSpots.push(spot);
    }

    this.tailGlowLight = new THREE.PointLight('#FF1A2B', 3.2, 8.5, 1.8);
    this.tailGlowLight.position.set(0, 0.72, -2.55);
    carRoot.add(this.tailGlowLight);
  }

  _clearSceneObjects() {
    while (this.worldContainer.children.length > 0) {
      this.worldContainer.remove(this.worldContainer.children[0]);
    }
    while (this.carContainer.children.length > 0) {
      this.carContainer.remove(this.carContainer.children[0]);
    }
    this.carRoot = null;
    this.carHandles = null;
    this.driverRig = null;
    this.headlightSpots = [];
    this.tailGlowLight = null;
  }

  _snapCameraImmediate() {
    this.carContainer.updateMatrixWorld(true);
    this._localOffset.set(0, 2.75, -6.8).applyQuaternion(this.carContainer.quaternion);
    this._camPos.copy(this.carContainer.position).add(this._localOffset);
    this._camLook.copy(this.carContainer.position).add(new THREE.Vector3(0, 1.15, 0));
    this.camera.position.copy(this._camPos);
    this.camera.lookAt(this._camLook);
  }

  _updateCamera(dt) {
    const mode = CAMERA_MODES[this.cameraModeIndex];
    const speedRatio = Math.min(1, Math.abs(this.physics.speed) / 55);

    // Dynamic FOV kick during acceleration & Neon Overdrive boost
    const targetFov = mode === 'COCKPIT'
      ? 68 + speedRatio * 7
      : mode === 'ORBIT'
        ? 50
        : 60 + speedRatio * 12 + (this.physics.isNitroActive ? 8 : 0);
    if (Math.abs(this.camera.fov - targetFov) > 0.05) {
      this.camera.fov += (targetFov - this.camera.fov) * (1 - Math.exp(-6 * dt));
      this.camera.updateProjectionMatrix();
    }

    if (mode === 'ORBIT') {
      this.orbitControls.enabled = true;
      this.orbitControls.target.lerp(
        this._desiredLook.set(
          this.carContainer.position.x,
          this.carContainer.position.y + 0.95,
          this.carContainer.position.z
        ),
        1 - Math.exp(-10 * dt)
      );
      this.orbitControls.update();
      return;
    }

    this.orbitControls.enabled = false;
    this._worldQuat.copy(this.carContainer.quaternion);

    if (mode === 'COCKPIT') {
      // Eye-level inside driver helmet looking over steering wheel & hood
      this._localOffset.set(-0.38, 1.18, -0.14).applyQuaternion(this._worldQuat);
      this._desiredPos.copy(this.carContainer.position).add(this._localOffset);

      this._localOffset.set(-0.38 + this.physics.steerAngle * 0.65, 1.08, 12.0).applyQuaternion(this._worldQuat);
      this._desiredLook.copy(this.carContainer.position).add(this._localOffset);

      this.camera.position.copy(this._desiredPos);
      this.camera.lookAt(this._desiredLook);
      return;
    }

    if (mode === 'HOOD') {
      this._localOffset.set(0, 1.32, 0.85).applyQuaternion(this._worldQuat);
      this._desiredPos.copy(this.carContainer.position).add(this._localOffset);

      this._localOffset.set(this.physics.steerAngle * 1.4, 1.12, 16.0).applyQuaternion(this._worldQuat);
      this._desiredLook.copy(this.carContainer.position).add(this._localOffset);

      this._camPos.lerp(this._desiredPos, 1 - Math.exp(-20 * dt));
      this._camLook.lerp(this._desiredLook, 1 - Math.exp(-16 * dt));
      this.camera.position.copy(this._camPos);
      this.camera.lookAt(this._camLook);
      return;
    }

    // Default CHASE camera with smooth Unreal-style spring damping
    const pullBack = -6.4 - speedRatio * 1.6 - (this.physics.isNitroActive ? 0.8 : 0);
    const height = 2.55 + speedRatio * 0.28;
    const lateralSwing = -this.physics.steerAngle * 1.35;

    this._localOffset.set(lateralSwing, height, pullBack).applyQuaternion(this._worldQuat);
    this._desiredPos.copy(this.carContainer.position).add(this._localOffset);

    this._localOffset.set(0, 1.18, 4.2).applyQuaternion(this._worldQuat);
    this._desiredLook.copy(this.carContainer.position).add(this._localOffset);

    const posAlpha = 1 - Math.exp(-7.5 * dt);
    const lookAlpha = 1 - Math.exp(-11.0 * dt);
    this._camPos.lerp(this._desiredPos, posAlpha);
    this._camLook.lerp(this._desiredLook, lookAlpha);

    this.camera.position.copy(this._camPos);
    this.camera.lookAt(this._camLook);
  }

  _mergeKeyboardControls() {
    const k = this.keyState;
    const merged = { ...this.controls };
    if (k['KeyW'] || k['ArrowUp']) merged.throttle = 1;
    if (k['KeyS'] || k['ArrowDown']) merged.brake = 1;
    if (k['KeyA'] || k['ArrowLeft']) merged.steer = Math.min(1, merged.steer + 1);
    if (k['KeyD'] || k['ArrowRight']) merged.steer = Math.max(-1, merged.steer - 1);
    if (k['Space']) merged.handbrake = true;
    if (k['ShiftLeft'] || k['ShiftRight']) merged.nitro = true;
    return merged;
  }

  _loop(now) {
    if (!this._running) return;
    requestAnimationFrame((t) => this._loop(t));

    const dt = Math.min((now - this._lastTime) / 1000, 0.05);
    this._lastTime = now;

    // 1. Physics integration
    const activeControls = this._mergeKeyboardControls();
    this.physics.step(dt, activeControls, this.carContainer);

    // 2. Animate wheels, steering wheel, emissive brake/headlights, and seated driver IK
    if (this.proceduralCarMeta) {
      for (const pivot of this.proceduralCarMeta.frontPivots) {
        pivot.rotation.y = this.physics.steerAngle;
      }
      for (const wheel of this.proceduralCarMeta.spinGroups) {
        wheel.rotation.x = this.physics.wheelSpin;
      }
      if (this.proceduralCarMeta.steeringWheel) {
        this.proceduralCarMeta.steeringWheel.rotation.z = -this.physics.steerAngle * 2.2;
      }
    } else if (this.carHandles) {
      for (const w of this.carHandles.wheelMeshes) {
        w.rotation.x = this.physics.wheelSpin;
      }
      if (this.carHandles.steeringWheel) {
        this.carHandles.steeringWheel.rotation.z = -this.physics.steerAngle * 2.2;
      }
    }

    updateCarLights(this.carHandles, {
      headlightsOn: this.headlightsOn,
      braking: this.physics.isBraking,
      nitroActive: this.physics.isNitroActive,
    });
    for (const spot of this.headlightSpots) {
      spot.intensity = this.headlightsOn ? (this.physics.isNitroActive ? 34 : 22) : 0;
    }
    if (this.tailGlowLight) {
      this.tailGlowLight.intensity = this.physics.isBraking ? 9.5 : (this.headlightsOn ? 3.2 : 0.4);
    }

    animateDriverInCockpit(
      this.driverRig,
      this.physics.steerAngle / 0.55,
      Math.min(1, Math.abs(this.physics.speed) / 45),
      now * 0.001
    );

    // 3. Subtle atmospheric drift on forest fireflies
    if (this.fireflies) {
      this.fireflies.position.y = Math.sin(now * 0.0007) * 0.45;
    }

    // 4. Track directional shadow cascade frustum around vehicle & update camera
    this.environment.updateShadowAnchor(this.carContainer.position);
    this._updateCamera(dt);

    // 5. Render Unreal Post-Processing Pipeline
    this.postProcessing.render();

    // 6. Track FPS & emit throttled telemetry (20Hz) to native Android HUD
    this._fpsFrames++;
    this._fpsAccum += dt;
    if (this._fpsAccum >= 0.5) {
      this._fpsValue = Math.round(this._fpsFrames / this._fpsAccum);
      this._fpsFrames = 0;
      this._fpsAccum = 0;
    }

    this._telemetryAccum += dt;
    if (this._telemetryAccum >= 0.05) {
      this._telemetryAccum = 0;
      notifyAndroid('onTelemetry', {
        speedKmh: Math.round(Math.abs(this.physics.speed) * 3.6),
        rpm: this.physics.rpm,
        gear: this.physics.gear,
        nitro: Number(this.physics.nitro.toFixed(3)),
        surface: this.physics.surface,
        fps: this._fpsValue,
        cameraMode: CAMERA_MODES[this.cameraModeIndex],
        headlightsOn: this.headlightsOn,
        isNitroActive: this.physics.isNitroActive,
      });
    }
  }

  _bindEvents() {
    window.addEventListener('resize', () => {
      const w = window.innerWidth;
      const h = Math.max(1, window.innerHeight);
      const pr = Math.min(window.devicePixelRatio || 1, 1.75);
      this.camera.aspect = w / h;
      this.camera.updateProjectionMatrix();
      this.renderer.setPixelRatio(pr);
      this.renderer.setSize(w, h);
      this.postProcessing.resize(w, h, pr);
    });

    window.addEventListener('keydown', (e) => {
      this.keyState[e.code] = true;
      if (e.code === 'KeyC') this.cycleCamera();
      if (e.code === 'KeyL') this.toggleHeadlights();
      if (e.code === 'KeyR') this.physics.resetToSpawn();
    });

    window.addEventListener('keyup', (e) => {
      this.keyState[e.code] = false;
    });

    this.renderer.domElement.addEventListener('webglcontextlost', (e) => {
      e.preventDefault();
      this._running = false;
      notifyAndroid('onEngineError', 'WebGL context lost — tap Reload Scene to restore.');
    });
  }

  cycleCamera() {
    this.cameraModeIndex = (this.cameraModeIndex + 1) % CAMERA_MODES.length;
    if (CAMERA_MODES[this.cameraModeIndex] === 'ORBIT') {
      this.camera.position.set(
        this.carContainer.position.x + 4.4,
        this.carContainer.position.y + 1.8,
        this.carContainer.position.z + 4.2
      );
      this.orbitControls.target.set(
        this.carContainer.position.x,
        this.carContainer.position.y + 0.95,
        this.carContainer.position.z
      );
      this.orbitControls.update();
    }
    return CAMERA_MODES[this.cameraModeIndex];
  }

  toggleHeadlights() {
    this.headlightsOn = !this.headlightsOn;
    return this.headlightsOn;
  }

  applyGraphicsConfig(cfg) {
    this.graphicsConfig = { ...this.graphicsConfig, ...cfg };
    this.postProcessing.setBloomEnabled(this.graphicsConfig.bloomEnabled);
    this.postProcessing.setAAMode(this.graphicsConfig.aaMode);
    this.environment.setFogEnabled(this.graphicsConfig.fogEnabled);
    this.environment.setShadowsEnabled(this.graphicsConfig.shadowsEnabled);
    setCarClearcoatEnabled(this.carHandles, this.graphicsConfig.clearcoatEnabled);
    if (cfg.atmosphere) {
      this.environment.applyPreset(cfg.atmosphere);
      this.postProcessing.applyAtmospherePreset(cfg.atmosphere);
    }
  }

  _exposeGlobalApi() {
    window.HorizonEngine = {
      setControls: (partial) => {
        Object.assign(this.controls, partial);
      },
      cycleCamera: () => this.cycleCamera(),
      setCameraMode: (mode) => {
        const idx = CAMERA_MODES.indexOf(mode);
        if (idx >= 0) {
          this.cameraModeIndex = idx;
        }
      },
      toggleHeadlights: () => this.toggleHeadlights(),
      resetVehicle: () => this.physics.resetToSpawn(),
      updateGraphicsConfig: (cfg) => this.applyGraphicsConfig(cfg),
      setDriverSeatOffset: (dx, dy, dz) => applyDriverSeatOffset(this.driverRig, dx, dy, dz),
      reloadAssets: () => this.loadSceneAssets(),
    };
  }
}

export async function bootHorizonEngine() {
  const engine = new HorizonForestEngine();
  await engine.init();
}
