import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { CAMERA_MODES, DEFAULT_GRAPHICS_CONFIG, PERFORMANCE_PRESETS } from './config.js';
import { EnvironmentController } from './environment.js';
import { PostProcessingPipeline } from './postProcessing.js';
import { HorizonAssetLoader } from './assetLoader.js';
import { upgradeCarMaterials, setCarClearcoatEnabled, updateCarLights } from './carMaterials.js';
import { seatRiggedDriverInCockpit, animateDriverInCockpit, applyDriverSeatOffset } from './driverRig.js';
import { buildProceduralForestWorld, buildProceduralHeroCar, buildProceduralDriver } from './proceduralFallback.js';
import { TerrainCollider } from './terrainCollider.js';
import { VehiclePhysics } from './physics.js';
import { NeonOverdriveEffects } from './effects.js';

const FIXED_PHYSICS_DT = 1 / 60;
const MAX_FRAME_DT = 0.05;
const MAX_PHYSICS_SUBSTEPS = 3;

function notifyAndroid(method, payload) {
  try {
    if (window.AndroidBridge && typeof window.AndroidBridge[method] === 'function') {
      window.AndroidBridge[method](typeof payload === 'string' ? payload : JSON.stringify(payload));
    }
  } catch (err) {
    console.warn('[AndroidBridge] call failed:', method, err);
  }
}

/**
 * Recursively disposes geometries, materials, and textures on reload to prevent
 * mobile WebView GPU memory leaks across 100MB+ GLB asset swaps.
 */
function disposeObject3D(root) {
  if (!root) return;
  const textures = new Set();
  const materials = new Set();
  const geometries = new Set();

  root.traverse((obj) => {
    if (obj.geometry) geometries.add(obj.geometry);
    if (obj.material) {
      const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
      for (const m of mats) {
        if (!m) continue;
        materials.add(m);
        for (const key of Object.keys(m)) {
          const val = m[key];
          if (val && val.isTexture) textures.add(val);
        }
      }
    }
  });

  for (const t of textures) t.dispose();
  for (const m of materials) m.dispose();
  for (const g of geometries) g.dispose();
}

class HorizonForestEngine {
  constructor() {
    this.container = document.getElementById('viewport');
    this.scene = new THREE.Scene();

    const initialPerf = PERFORMANCE_PRESETS.BALANCED;
    this.maxPixelRatio = initialPerf.maxPixelRatio;

    this.camera = new THREE.PerspectiveCamera(
      62,
      window.innerWidth / Math.max(1, window.innerHeight),
      0.18,
      initialPerf.cameraFar
    );

    this.renderer = new THREE.WebGLRenderer({
      antialias: false, // Handled cleanly by EffectComposer FXAA/SMAA when enabled
      powerPreference: 'high-performance',
      stencil: false,
    });
    // Clamp default pixelRatio to 1.25 for smooth mobile landscape GPU performance
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, this.maxPixelRatio));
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
    this.terrainCollider = new TerrainCollider();
    this.physics = new VehiclePhysics(this.terrainCollider);
    this.neonEffects = new NeonOverdriveEffects(this.scene);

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
    this.assetStatuses = {
      map: { mode: 'procedural', message: 'Built-in procedural forest', error: null },
      car: { mode: 'procedural', message: 'Built-in procedural hero car', error: null },
      driver: { mode: 'procedural', message: 'Built-in procedural driver', error: null },
      sky: { mode: 'procedural', message: 'Procedural twilight HDRI sky', error: null },
    };
    this.assetWarnings = [];

    this.worldContainer = new THREE.Group();
    this.carContainer = new THREE.Group();
    this.scene.add(this.worldContainer, this.carContainer);

    this.carRoot = null;
    this.carHandles = null;
    this.driverRig = null;
    this.proceduralCarMeta = null;
    this.proceduralWheelBaseY = [0.39, 0.39, 0.41, 0.41];
    this.fireflies = null;
    this.headlightSpots = [];
    this.tailGlowLight = null;
    this._wheelCantAngle = 0;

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
    this._physicsAccum = 0;
    this._telemetryAccum = 0;
    this._fpsFrames = 0;
    this._fpsAccum = 0;
    this._fpsValue = 60;
    this._lowFpsDuration = 0;
    this._highFpsDuration = 0;
    this._running = false;

    this._bindEvents();
    this._exposeGlobalApi();
  }

  async init() {
    const params = new URLSearchParams(window.location.search);
    const safeMode = params.get('safeMode') === '1';
    await this.loadSceneAssets({ allowRemoteRelease: !safeMode });
    this._running = true;
    this._lastTime = performance.now();
    requestAnimationFrame((t) => this._loop(t));
  }

  async loadSceneAssets({ allowRemoteRelease = true } = {}) {
    this._clearSceneObjects();

    const loaded = await this.assetLoader.loadAllAvailableAssets(
      this.renderer,
      (progress) => {
        notifyAndroid('onLoadProgress', progress);
      },
      { allowRemoteRelease }
    );
    this.assetModes = loaded.modes;
    this.assetStatuses = loaded.statuses || this.assetStatuses;
    this.assetWarnings = Array.isArray(loaded.warnings) ? [...loaded.warnings] : [];

    // 1. Sky / HDRI Environment -> PMREM
    if (loaded.skyUrl) {
      notifyAndroid('onLoadProgress', {
        percent: 85,
        stage: 'ENVIRONMENT',
        detail: 'Baking PMREM sky reflections...',
        assetModes: this.assetModes,
        assetStatuses: this.assetStatuses,
        warnings: this.assetWarnings,
      });
      try {
        await this.environment.loadCustomSky(loaded.skyUrl);
        this.assetStatuses.sky = {
          mode: this.assetModes.sky,
          message: 'Loaded custom HDRI / Sky environment',
          error: null,
        };
      } catch (err) {
        const reason = err?.message || 'Unsupported sky asset';
        console.warn('[HorizonEngine] Custom sky failed, using procedural twilight sky:', err);
        this.assetModes.sky = 'procedural';
        this.assetStatuses.sky = {
          mode: 'procedural',
          message: 'Using procedural twilight sky',
          error: `Sky load failed: ${reason}`,
        };
        this.assetWarnings.push(`Sky / HDRI failed (${reason}) — using procedural sky`);
        this.environment.clearCustomSky();
      }
    } else {
      this.environment.clearCustomSky();
    }

    // 2. Open-World Forest Road Terrain (GitHub Release GLB or Offline Procedural Fallback)
    if (loaded.mapGltf) {
      notifyAndroid('onLoadProgress', {
        percent: 87,
        stage: 'COLLISION',
        detail: 'Building spatial road collider for forest terrain...',
      });
      const mapRoot = loaded.mapGltf.scene;
      mapRoot.traverse((obj) => {
        if (obj.isMesh) {
          obj.frustumCulled = true;
          obj.receiveShadow = true;
          const name = (obj.name || '').toLowerCase();
          obj.castShadow = name.includes('tree') || name.includes('trunk') || name.includes('rock') || name.includes('post');
        }
      });
      this.worldContainer.add(mapRoot);
      this.terrainCollider.buildFromCustomMap(mapRoot);
      this.fireflies = null;
    } else {
      const { worldGroup, fireflies } = buildProceduralForestWorld();
      this.worldContainer.add(worldGroup);
      this.fireflies = fireflies;
      this.terrainCollider.clear();
    }

    // 3. Hero Vehicle (GitHub Release car.glb or Offline Procedural GT-R) + Automatic PBR Upgrade
    notifyAndroid('onLoadProgress', {
      percent: 90,
      stage: 'MATERIALS',
      detail: 'Upgrading Clearcoat 1.0, metallic flakes & 4-wheel rigs...',
    });

    let seatAnchor = null;
    let isProceduralCar = false;
    if (loaded.carGltf) {
      this.carRoot = loaded.carGltf.scene;
      this.proceduralCarMeta = null;

      // Normalize custom car scale to ~4.65m realistic sports car length and ground wheels cleanly at y=0
      this.carRoot.updateMatrixWorld(true);
      const box = new THREE.Box3().setFromObject(this.carRoot);
      const size = new THREE.Vector3();
      const center = new THREE.Vector3();
      box.getSize(size);
      box.getCenter(center);

      const maxHorizontal = Math.max(size.x, size.z, 0.001);
      if (maxHorizontal > 8.0 || maxHorizontal < 2.2) {
        const norm = 4.65 / maxHorizontal;
        this.carRoot.scale.multiplyScalar(norm);
        this.carRoot.updateMatrixWorld(true);
        box.setFromObject(this.carRoot);
        box.getSize(size);
        box.getCenter(center);
      }

      // If car.glb was authored along X axis instead of +Z forward, rotate smoothly so front faces +Z
      if (size.x > size.z * 1.25) {
        this.carRoot.rotation.y = Math.PI / 2;
        this.carRoot.updateMatrixWorld(true);
        box.setFromObject(this.carRoot);
        box.getCenter(center);
      }

      this.carRoot.position.set(-center.x, -box.min.y, -center.z);

      const wrapper = new THREE.Group();
      wrapper.name = 'CustomHeroCarWrapper';
      wrapper.add(this.carRoot);
      this.carRoot = wrapper;
    } else {
      isProceduralCar = true;
      const built = buildProceduralHeroCar();
      this.carRoot = built.carRoot;
      this.proceduralCarMeta = built;
      seatAnchor = built.driverSeatAnchor;
    }

    this.carHandles = upgradeCarMaterials(this.carRoot, {
      clearcoatEnabled: this.graphicsConfig.clearcoatEnabled,
      isProcedural: isProceduralCar,
    });
    this._attachVehicleLights(this.carRoot);
    this.carContainer.add(this.carRoot);

    // 4. Seat Rigged Driver Character Inside Cockpit
    notifyAndroid('onLoadProgress', {
      percent: 94,
      stage: 'RIGGING',
      detail: 'Seating rigged driver in cockpit & aligning steering hands...',
    });

    if (loaded.driverGltf) {
      this.driverRig = seatRiggedDriverInCockpit(loaded.driverGltf.scene, this.carRoot, seatAnchor);
    } else {
      const anchor = seatAnchor || new THREE.Vector3(-0.38, 0.62, -0.22);
      this.driverRig = buildProceduralDriver(this.carRoot, anchor);
    }

    // Spawn cleanly onto road surface & attach Neon Underglow + Speed Trails
    this.physics.resetToSpawn();
    this.physics.step(0.016, this.controls, this.carContainer);
    this.neonEffects.attachToCar(this.carContainer);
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
      detail: this.assetWarnings.length > 0
        ? `Ready (${this.assetWarnings.length} fallback notice)`
        : 'Horizon Forest: Neon Overdrive Ready',
      assetModes: this.assetModes,
      assetStatuses: this.assetStatuses,
      warnings: this.assetWarnings,
    });
  }

  _attachVehicleLights(carRoot) {
    this.headlightSpots = [];
    for (const side of [-1, 1]) {
      const spot = new THREE.SpotLight('#D2FAFF', 24, 72, Math.PI * 0.26, 0.55, 1.35);
      spot.position.set(side * 0.72, 0.74, 2.35);
      const target = new THREE.Object3D();
      target.position.set(side * 1.1, 0.0, 28);
      carRoot.add(target);
      spot.target = target;
      carRoot.add(spot);
      this.headlightSpots.push(spot);
    }

    this.tailGlowLight = new THREE.PointLight('#FF1A2B', 3.4, 9.0, 1.8);
    this.tailGlowLight.position.set(0, 0.72, -2.55);
    carRoot.add(this.tailGlowLight);
  }

  _clearSceneObjects() {
    while (this.worldContainer.children.length > 0) {
      const child = this.worldContainer.children[0];
      this.worldContainer.remove(child);
      disposeObject3D(child);
    }
    while (this.carContainer.children.length > 0) {
      const child = this.carContainer.children[0];
      this.carContainer.remove(child);
      if (child !== this.neonEffects.carGlowGroup) {
        disposeObject3D(child);
      }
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
    const speedRatio = Math.min(1, Math.abs(this.physics.speed) / 58);

    // Dynamic FOV kick during acceleration, Neon Drift Boost, & Antigravity hover
    const targetFov = mode === 'COCKPIT'
      ? 68 + speedRatio * 7
      : mode === 'ORBIT'
        ? 50
        : 60 + speedRatio * 13 + (this.physics.isNitroActive ? 9 : 0) + (this.physics.antigravityEnabled ? 4 : 0);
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

    // Forza Horizon-style spring-damped chase camera with drift swing-out
    const pullBack = -6.3 - speedRatio * 1.75 - (this.physics.isNitroActive ? 0.9 : 0);
    const height = 2.48 + speedRatio * 0.30 + (this.physics.antigravityEnabled ? 0.25 : 0);
    const driftSwing = -this.physics.steerAngle * 1.35 - (this.physics.lateralSpeed * 0.085);

    this._localOffset.set(driftSwing, height, pullBack).applyQuaternion(this._worldQuat);
    this._desiredPos.copy(this.carContainer.position).add(this._localOffset);

    this._localOffset.set(0, 1.15, 4.4).applyQuaternion(this._worldQuat);
    this._desiredLook.copy(this.carContainer.position).add(this._localOffset);

    const posAlpha = 1 - Math.exp(-7.8 * dt);
    const lookAlpha = 1 - Math.exp(-11.5 * dt);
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

  _animateWheelsAndSuspension(dt) {
    // Futuristic hover wheel cant angle when Antigravity mode is engaged
    const targetCant = this.physics.antigravityEnabled ? 0.85 : 0.0;
    this._wheelCantAngle += (targetCant - this._wheelCantAngle) * (1 - Math.exp(-9 * dt));

    if (this.proceduralCarMeta) {
      const { frontPivots, spinGroups, steeringWheel } = this.proceduralCarMeta;
      // Front wheels steer
      for (let i = 0; i < frontPivots.length; i++) {
        frontPivots[i].rotation.y = this.physics.steerAngle;
      }
      // All 4 wheels spin, move along 4-wheel raycast suspension travel, and cant in Antigravity mode
      for (let i = 0; i < spinGroups.length; i++) {
        const pivot = spinGroups[i].parent;
        if (pivot) {
          pivot.position.y = this.proceduralWheelBaseY[i] + this.physics.wheelVerticalOffsets[i];
          const isLeft = i % 2 === 0;
          pivot.rotation.z = isLeft ? this._wheelCantAngle : -this._wheelCantAngle;
        }
        spinGroups[i].rotation.x = this.physics.wheelSpin;
      }
      if (steeringWheel) {
        steeringWheel.rotation.z = -this.physics.steerAngle * 2.2;
      }
    } else if (this.carHandles) {
      // Custom GitHub Release car.glb extracted 4-wheel rigs
      const rigs = this.carHandles.wheelRigs;
      if (rigs && rigs.length > 0) {
        for (const rig of rigs) {
          const offset = this.physics.wheelVerticalOffsets[rig.index] || 0;
          rig.suspPivot.position.y = rig.baseY + offset;
          rig.suspPivot.rotation.y = rig.isFront ? this.physics.steerAngle : 0;
          rig.cantGroup.rotation.z = rig.isLeft ? this._wheelCantAngle : -this._wheelCantAngle;
          rig.spinGroup.rotation.x = this.physics.wheelSpin;
        }
      } else {
        for (const w of this.carHandles.wheelMeshes) {
          w.rotation.x = this.physics.wheelSpin;
        }
      }
      if (this.carHandles.steeringWheel) {
        this.carHandles.steeringWheel.rotation.z = -this.physics.steerAngle * 2.2;
      }
    }
  }

  _loop(now) {
    if (!this._running) return;
    requestAnimationFrame((t) => this._loop(t));

    // Clamp delta time strictly to 0.05s so frame drops never explode physics or tunnel terrain
    const frameDt = Math.min(Math.max((now - this._lastTime) / 1000, 0.001), MAX_FRAME_DT);
    this._lastTime = now;

    // 1. Fixed-timestep Forza 4-wheel raycast suspension & drift physics integration
    const activeControls = this._mergeKeyboardControls();
    this._physicsAccum = Math.min(this._physicsAccum + frameDt, FIXED_PHYSICS_DT * MAX_PHYSICS_SUBSTEPS);
    let substeps = 0;
    while (this._physicsAccum >= FIXED_PHYSICS_DT && substeps < MAX_PHYSICS_SUBSTEPS) {
      this.physics.step(FIXED_PHYSICS_DT, activeControls, this.carContainer);
      this._physicsAccum -= FIXED_PHYSICS_DT;
      substeps++;
    }
    if (substeps === 0) {
      this.physics.step(frameDt, activeControls, this.carContainer);
    }

    // 2. Animate 4-wheel suspension travel, steering angle, spin, lights, driver IK, & Neon FX
    this._animateWheelsAndSuspension(frameDt);

    updateCarLights(this.carHandles, {
      headlightsOn: this.headlightsOn,
      braking: this.physics.isBraking,
      nitroActive: this.physics.isNitroActive,
      antigravityEnabled: this.physics.antigravityEnabled,
    });
    for (const spot of this.headlightSpots) {
      spot.intensity = this.headlightsOn ? (this.physics.isNitroActive ? 36 : 24) : 0;
    }
    if (this.tailGlowLight) {
      this.tailGlowLight.intensity = this.physics.isBraking ? 9.5 : (this.headlightsOn ? 3.4 : 0.4);
    }

    animateDriverInCockpit(
      this.driverRig,
      this.physics.steerAngle / 0.55,
      Math.min(1, Math.abs(this.physics.speed) / 48),
      now * 0.001
    );

    this.neonEffects.update(frameDt, this.carContainer, this.physics);

    // 3. Subtle atmospheric drift on procedural forest fireflies
    if (this.fireflies) {
      this.fireflies.position.y = Math.sin(now * 0.0007) * 0.45;
    }

    // 4. Distance-throttled shadow frustum update & damped camera
    const isMoving = Math.abs(this.physics.speed) > 0.15 || Math.abs(this.physics.angularVelY) > 0.04;
    this.environment.updateShadowAnchor(this.carContainer.position, isMoving);
    this._updateCamera(frameDt);

    // 5. Render Unreal Post-Processing Pipeline (auto-bypasses composer when off / low-FPS)
    this.postProcessing.render();

    // 6. Track FPS, run adaptive low-FPS post-processing guard, & emit throttled 20Hz telemetry
    this._fpsFrames++;
    this._fpsAccum += frameDt;
    if (this._fpsAccum >= 0.5) {
      this._fpsValue = Math.round(this._fpsFrames / this._fpsAccum);
      if (this._fpsValue < 26 && this.graphicsConfig.performancePreset !== 'ULTRA') {
        this._lowFpsDuration += this._fpsAccum;
        this._highFpsDuration = 0;
        if (this._lowFpsDuration >= 2.5) {
          this.postProcessing.setAdaptiveBypass(true);
        }
      } else if (this._fpsValue >= 42) {
        this._highFpsDuration += this._fpsAccum;
        this._lowFpsDuration = 0;
        if (this._highFpsDuration >= 3.0) {
          this.postProcessing.setAdaptiveBypass(false);
        }
      }
      this._fpsFrames = 0;
      this._fpsAccum = 0;
    }

    this._telemetryAccum += frameDt;
    if (this._telemetryAccum >= 0.05) {
      this._telemetryAccum = 0;
      const perf = PERFORMANCE_PRESETS[this.graphicsConfig.performancePreset] || PERFORMANCE_PRESETS.BALANCED;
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
        isDrifting: this.physics.isDrifting,
        driftAngleDeg: this.physics.driftAngleDeg,
        antigravityEnabled: this.physics.antigravityEnabled,
        qualityPreset: this.postProcessing.adaptiveLowFpsBypass ? 'AUTO-PERF' : perf.shortTag,
      });
    }
  }

  _bindEvents() {
    window.addEventListener('resize', () => {
      const w = window.innerWidth;
      const h = Math.max(1, window.innerHeight);
      const pr = Math.min(window.devicePixelRatio || 1, this.maxPixelRatio);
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
      if (e.code === 'KeyG') this.physics.toggleAntigravity();
      if (e.code === 'KeyR') {
        this.physics.resetToSpawn();
        this.neonEffects.resetTrails(this.carContainer.position);
      }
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
    const prevPreset = this.graphicsConfig.performancePreset;
    const prevAtmosphere = this.graphicsConfig.atmosphere;
    this.graphicsConfig = { ...this.graphicsConfig, ...cfg };

    // Apply pixelRatio, far draw clip, shadow map size, and bloom resolution when preset changes
    if (cfg.performancePreset && cfg.performancePreset !== prevPreset) {
      const perf = PERFORMANCE_PRESETS[cfg.performancePreset] || PERFORMANCE_PRESETS.BALANCED;
      this.maxPixelRatio = perf.maxPixelRatio;
      const w = window.innerWidth;
      const h = Math.max(1, window.innerHeight);
      const pr = Math.min(window.devicePixelRatio || 1, this.maxPixelRatio);
      this.camera.far = perf.cameraFar;
      this.camera.updateProjectionMatrix();
      this.renderer.setPixelRatio(pr);
      this.renderer.setSize(w, h);
      this.environment.applyPerformancePreset(perf.id);
      this.postProcessing.applyPerformancePreset(perf.id, w, h, pr);
      this._lowFpsDuration = 0;
    }

    this.postProcessing.setBloomEnabled(this.graphicsConfig.bloomEnabled);
    this.postProcessing.setAAMode(this.graphicsConfig.aaMode);
    this.environment.setFogEnabled(this.graphicsConfig.fogEnabled);
    this.environment.setShadowsEnabled(this.graphicsConfig.shadowsEnabled);
    setCarClearcoatEnabled(this.carHandles, this.graphicsConfig.clearcoatEnabled);
    if (cfg.atmosphere && cfg.atmosphere !== prevAtmosphere) {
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
        if (idx >= 0) this.cameraModeIndex = idx;
      },
      toggleHeadlights: () => this.toggleHeadlights(),
      toggleAntigravity: () => this.physics.toggleAntigravity(),
      setAntigravity: (enabled) => this.physics.setAntigravity(enabled),
      resetVehicle: () => {
        this.physics.resetToSpawn();
        this.neonEffects.resetTrails(this.carContainer.position);
      },
      updateGraphicsConfig: (cfg) => this.applyGraphicsConfig(cfg),
      setDriverSeatOffset: (dx, dy, dz) => applyDriverSeatOffset(this.driverRig, dx, dy, dz),
      reloadAssets: () => this.loadSceneAssets({ allowRemoteRelease: true }),
      skipRemoteLoading: () => {
        this.assetLoader.requestSkipRemote();
      },
    };
  }
}

export async function bootHorizonEngine() {
  const engine = new HorizonForestEngine();
  await engine.init();
}
