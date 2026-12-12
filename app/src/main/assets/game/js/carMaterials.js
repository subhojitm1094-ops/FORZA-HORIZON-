import * as THREE from 'three';

let cachedFlakeNormalMap = null;
let cachedFlakeRoughnessMap = null;
let cachedTireBumpMap = null;

/**
 * Generates high-frequency metallic flake normal map so clearcoat paint sparkles
 * realistically under directional sunlight and neon reflections.
 */
function createMetallicFlakeTextures() {
  if (cachedFlakeNormalMap && cachedFlakeRoughnessMap) {
    return { normalMap: cachedFlakeNormalMap, roughnessMap: cachedFlakeRoughnessMap };
  }
  const size = 256;

  const nCanvas = document.createElement('canvas');
  nCanvas.width = size;
  nCanvas.height = size;
  const nCtx = nCanvas.getContext('2d');
  const nImg = nCtx.createImageData(size, size);

  const rCanvas = document.createElement('canvas');
  rCanvas.width = size;
  rCanvas.height = size;
  const rCtx = rCanvas.getContext('2d');
  const rImg = rCtx.createImageData(size, size);

  let seed = 1337;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };

  for (let i = 0; i < size * size; i++) {
    const idx = i * 4;
    const isFlake = rand() > 0.72;
    const nx = isFlake ? (rand() - 0.5) * 0.42 : (rand() - 0.5) * 0.06;
    const ny = isFlake ? (rand() - 0.5) * 0.42 : (rand() - 0.5) * 0.06;
    const nz = Math.sqrt(Math.max(0.01, 1.0 - nx * nx - ny * ny));

    nImg.data[idx] = Math.round((nx * 0.5 + 0.5) * 255);
    nImg.data[idx + 1] = Math.round((ny * 0.5 + 0.5) * 255);
    nImg.data[idx + 2] = Math.round((nz * 0.5 + 0.5) * 255);
    nImg.data[idx + 3] = 255;

    const roughVal = isFlake ? 32 + Math.floor(rand() * 28) : 58 + Math.floor(rand() * 18);
    rImg.data[idx] = roughVal;
    rImg.data[idx + 1] = roughVal;
    rImg.data[idx + 2] = roughVal;
    rImg.data[idx + 3] = 255;
  }
  nCtx.putImageData(nImg, 0, 0);
  rCtx.putImageData(rImg, 0, 0);

  cachedFlakeNormalMap = new THREE.CanvasTexture(nCanvas);
  cachedFlakeNormalMap.wrapS = THREE.RepeatWrapping;
  cachedFlakeNormalMap.wrapT = THREE.RepeatWrapping;
  cachedFlakeNormalMap.repeat.set(16, 16);

  cachedFlakeRoughnessMap = new THREE.CanvasTexture(rCanvas);
  cachedFlakeRoughnessMap.wrapS = THREE.RepeatWrapping;
  cachedFlakeRoughnessMap.wrapT = THREE.RepeatWrapping;
  cachedFlakeRoughnessMap.repeat.set(16, 16);

  return { normalMap: cachedFlakeNormalMap, roughnessMap: cachedFlakeRoughnessMap };
}

function createTireTreadMap() {
  if (cachedTireBumpMap) return cachedTireBumpMap;
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#383838';
  ctx.fillRect(0, 0, 128, 128);
  ctx.strokeStyle = '#909090';
  ctx.lineWidth = 6;
  for (let y = 0; y < 128; y += 16) {
    ctx.beginPath();
    ctx.moveTo(8, y);
    ctx.lineTo(54, y + 10);
    ctx.lineTo(120, y);
    ctx.stroke();
  }
  cachedTireBumpMap = new THREE.CanvasTexture(canvas);
  cachedTireBumpMap.wrapS = THREE.RepeatWrapping;
  cachedTireBumpMap.wrapT = THREE.RepeatWrapping;
  cachedTireBumpMap.repeat.set(1, 6);
  return cachedTireBumpMap;
}

/**
 * Classifies wheel nodes inside any custom car.glb into FL/FR/RL/RR quadrants
 * and wraps each wheel mesh in a clean axle-centered pivot so suspension travel,
 * front steering angle, wheel rotation, and antigravity wheel cant work cleanly.
 */
function buildCustomWheelRigs(carRoot, rawWheelMeshes) {
  if (!rawWheelMeshes || rawWheelMeshes.length === 0) return [];

  try {
    carRoot.updateMatrixWorld(true);
    const carBox = new THREE.Box3().setFromObject(carRoot);
    if (carBox.isEmpty()) return [];
    const carCenter = new THREE.Vector3();
    carBox.getCenter(carCenter);

    // Exclude SkinnedMeshes and child meshes whose ancestor is already in rawWheelMeshes
    const rawSet = new Set(rawWheelMeshes);
    const topLevelWheels = rawWheelMeshes.filter((m) => {
      if (m.isSkinnedMesh) return false;
      let p = m.parent;
      while (p) {
        if (rawSet.has(p)) return false;
        p = p.parent;
      }
      return true;
    });
    if (topLevelWheels.length === 0) return [];

    const buckets = { FL: [], FR: [], RL: [], RR: [] };
    const meshBox = new THREE.Box3();
    const meshCenter = new THREE.Vector3();

    for (const mesh of topLevelWheels) {
      meshBox.setFromObject(mesh);
      if (meshBox.isEmpty()) continue;
      meshBox.getCenter(meshCenter);
      const localCenter = carRoot.worldToLocal(meshCenter.clone());
      const localCarCenter = carRoot.worldToLocal(carCenter.clone());

      const isFront = localCenter.z >= localCarCenter.z;
      const isLeft = localCenter.x < localCarCenter.x;
      const key = `${isFront ? 'F' : 'R'}${isLeft ? 'L' : 'R'}`;
      buckets[key].push(mesh);
    }

    const rigs = [];
    const order = ['FL', 'FR', 'RL', 'RR'];

    for (let idx = 0; idx < order.length; idx++) {
      const key = order[idx];
      const meshes = buckets[key];
      if (meshes.length === 0) continue;

      const clusterBox = new THREE.Box3();
      for (const m of meshes) clusterBox.expandByObject(m);
      if (clusterBox.isEmpty()) continue;
      const worldCenter = new THREE.Vector3();
      clusterBox.getCenter(worldCenter);

      const localPivotPos = carRoot.worldToLocal(worldCenter.clone());
      const suspPivot = new THREE.Group();
      suspPivot.name = `wheel_rig_${key}`;
      suspPivot.position.copy(localPivotPos);

      const cantGroup = new THREE.Group();
      const spinGroup = new THREE.Group();
      cantGroup.add(spinGroup);
      suspPivot.add(cantGroup);
      carRoot.add(suspPivot);
      carRoot.updateMatrixWorld(true);

      for (const m of meshes) {
        spinGroup.attach(m);
      }

      rigs.push({
        slot: key,
        index: idx,
        isFront: key.startsWith('F'),
        isLeft: key.endsWith('L'),
        baseY: localPivotPos.y,
        suspPivot,
        cantGroup,
        spinGroup,
      });
    }

    return rigs;
  } catch (err) {
    console.warn('[carMaterials] Skipping custom wheel rig extraction:', err);
    return [];
  }
}

/**
 * Classifies a mesh/material inside any GLB or procedural vehicle and upgrades it
 * to Unreal-grade MeshPhysicalMaterial (clearcoat 1.0, clearcoatRoughness 0.05,
 * metallic flakes, transmissive automotive glass, emissive headlights & brake lights).
 */
export function upgradeCarMaterials(carRoot, { clearcoatEnabled = true, isProcedural = false } = {}) {
  const { normalMap: flakeNormal, roughnessMap: flakeRoughness } = createMetallicFlakeTextures();
  const tireBump = createTireTreadMap();

  const handles = {
    bodyMaterials: [],
    headlightMaterials: [],
    brakeLightMaterials: [],
    neonTrimMaterials: [],
    glassMaterials: [],
    wheelMeshes: [],
    wheelRigs: [],
    steeringWheel: null,
  };

  const oldMaterialsToDispose = new Set();

  carRoot.traverse((obj) => {
    if (!obj.isMesh) return;

    const name = `${obj.name || ''} ${(obj.material && obj.material.name) || ''}`.toLowerCase();
    obj.castShadow = true;
    obj.receiveShadow = true;

    if (name.includes('steer') && !handles.steeringWheel) {
      handles.steeringWheel = obj;
    }

    if (
      (name.includes('wheel') ||
        name.includes('tire') ||
        name.includes('tyre') ||
        name.includes('rim') ||
        name.includes('hub')) &&
      !name.includes('steer') &&
      !name.includes('well') &&
      !name.includes('arch')
    ) {
      handles.wheelMeshes.push(obj);
    }

    const materials = Array.isArray(obj.material) ? obj.material : [obj.material];
    const upgraded = materials.map((mat) => {
      if (!mat) return mat;
      oldMaterialsToDispose.add(mat);

      const matName = `${obj.name || ''} ${mat.name || ''}`.toLowerCase();
      const baseColor = mat.color ? mat.color.clone() : new THREE.Color('#0E4E5A');

      // 1. Headlights / DRL
      if (
        matName.includes('headlight') ||
        matName.includes('front_light') ||
        matName.includes('drl') ||
        matName.includes('lamp_f') ||
        matName.includes('beam')
      ) {
        const hlMat = new THREE.MeshStandardMaterial({
          name: mat.name || 'headlight_emissive',
          color: new THREE.Color('#E8FEFF'),
          emissive: new THREE.Color('#9BF6FF'),
          emissiveIntensity: 4.2,
          roughness: 0.1,
          metalness: 0.1,
          toneMapped: false,
        });
        handles.headlightMaterials.push(hlMat);
        return hlMat;
      }

      // 2. Brake Lights / Taillights
      if (
        matName.includes('brake') ||
        matName.includes('tail') ||
        matName.includes('rear_light') ||
        matName.includes('lamp_r')
      ) {
        const blMat = new THREE.MeshStandardMaterial({
          name: mat.name || 'brakelight_emissive',
          color: new THREE.Color('#FF2838'),
          emissive: new THREE.Color('#FF1428'),
          emissiveIntensity: 2.2,
          roughness: 0.12,
          metalness: 0.1,
          toneMapped: false,
        });
        handles.brakeLightMaterials.push(blMat);
        return blMat;
      }

      // 3. Neon Accent / Underglow / Cockpit LEDs
      if (matName.includes('neon') || matName.includes('underglow') || matName.includes('emissive')) {
        const neonMat = new THREE.MeshStandardMaterial({
          name: mat.name || 'neon_trim',
          color: baseColor,
          emissive: mat.emissive && mat.emissive.getHex() !== 0 ? mat.emissive.clone() : new THREE.Color('#00F0FF'),
          emissiveIntensity: 3.4,
          roughness: 0.2,
          metalness: 0.2,
          toneMapped: false,
        });
        handles.neonTrimMaterials.push(neonMat);
        return neonMat;
      }

      // 4. Automotive Glass / Windshield / Windows (MeshPhysicalMaterial transmission)
      if (
        matName.includes('glass') ||
        matName.includes('window') ||
        matName.includes('windshield') ||
        matName.includes('windscreen') ||
        matName.includes('visor') ||
        (mat.transparent && mat.opacity < 0.75)
      ) {
        const glassMat = new THREE.MeshPhysicalMaterial({
          name: mat.name || 'automotive_glass',
          color: new THREE.Color('#13242E'),
          metalness: 0.05,
          roughness: 0.04,
          transmission: 0.88,
          transparent: true,
          opacity: 0.92,
          ior: 1.52,
          thickness: 0.22,
          clearcoat: 1.0,
          clearcoatRoughness: 0.03,
          reflectivity: 0.95,
          envMapIntensity: 2.2,
          side: THREE.DoubleSide,
          depthWrite: false,
        });
        handles.glassMaterials.push(glassMat);
        obj.castShadow = false;
        return glassMat;
      }

      // 5. Rubber Tires
      if (matName.includes('tire') || matName.includes('tyre') || matName.includes('rubber')) {
        return new THREE.MeshStandardMaterial({
          name: mat.name || 'tire_rubber',
          color: new THREE.Color('#17191C'),
          map: mat.map || null,
          bumpMap: mat.bumpMap || tireBump,
          bumpScale: 0.015,
          roughness: 0.86,
          metalness: 0.04,
          envMapIntensity: 0.7,
        });
      }

      // 6. Metallic Rims / Chrome / Exhaust
      if (
        matName.includes('rim') ||
        matName.includes('alloy') ||
        matName.includes('chrome') ||
        matName.includes('exhaust') ||
        matName.includes('metal')
      ) {
        return new THREE.MeshPhysicalMaterial({
          name: mat.name || 'forged_alloy',
          color: baseColor.getHSL({}).l < 0.25 ? new THREE.Color('#C8D4DE') : baseColor,
          map: mat.map || null,
          metalness: 0.95,
          roughness: 0.18,
          clearcoat: 0.6,
          clearcoatRoughness: 0.08,
          envMapIntensity: 2.0,
        });
      }

      // 7. Interior / Seat / Dash / Carbon / Trim
      if (
        matName.includes('interior') ||
        matName.includes('seat') ||
        matName.includes('dash') ||
        matName.includes('cockpit') ||
        matName.includes('steer') ||
        matName.includes('carbon') ||
        matName.includes('plastic') ||
        matName.includes('grill') ||
        matName.includes('diffuser') ||
        matName.includes('splitter') ||
        matName.includes('chassis') ||
        matName.includes('underbody')
      ) {
        return new THREE.MeshStandardMaterial({
          name: mat.name || 'cockpit_trim',
          color: baseColor,
          map: mat.map || null,
          normalMap: mat.normalMap || null,
          roughness: matName.includes('carbon') ? 0.35 : 0.72,
          metalness: matName.includes('carbon') ? 0.45 : 0.15,
          envMapIntensity: 1.0,
        });
      }

      // 8. Primary Car Paint / Body Panels -> MeshPhysicalMaterial Clearcoat 1.0 + Flakes
      const paintMat = new THREE.MeshPhysicalMaterial({
        name: mat.name || 'clearcoat_body_paint',
        color: baseColor,
        map: mat.map || null,
        normalMap: mat.normalMap || flakeNormal,
        normalScale: new THREE.Vector2(0.08, 0.08),
        roughnessMap: mat.roughnessMap || flakeRoughness,
        metalness: Math.max(mat.metalness ?? 0.82, 0.78),
        roughness: 0.22,
        clearcoat: clearcoatEnabled ? 1.0 : 0.0,
        clearcoatRoughness: 0.05,
        reflectivity: 1.0,
        iridescence: 0.18,
        iridescenceIOR: 1.35,
        envMapIntensity: 1.9,
      });
      handles.bodyMaterials.push(paintMat);
      return paintMat;
    });

    obj.material = Array.isArray(obj.material) ? upgraded : upgraded[0];
  });

  // Dispose replaced source materials cleanly to free mobile GPU memory
  for (const oldMat of oldMaterialsToDispose) {
    if (oldMat && typeof oldMat.dispose === 'function') {
      oldMat.dispose();
    }
  }

  // Build re-centered axle/steering wheel rigs for custom GLB vehicles
  if (!isProcedural && handles.wheelMeshes.length > 0) {
    handles.wheelRigs = buildCustomWheelRigs(carRoot, handles.wheelMeshes);
  }

  return handles;
}

export function setCarClearcoatEnabled(handles, enabled) {
  if (!handles || !handles.bodyMaterials) return;
  for (const mat of handles.bodyMaterials) {
    mat.clearcoat = enabled ? 1.0 : 0.0;
    mat.clearcoatRoughness = 0.05;
    mat.normalScale.set(enabled ? 0.08 : 0.0, enabled ? 0.08 : 0.0);
    mat.needsUpdate = true;
  }
}

export function updateCarLights(handles, { headlightsOn, braking, nitroActive, antigravityEnabled = false }) {
  if (!handles) return;
  const hlIntensity = headlightsOn ? (nitroActive || antigravityEnabled ? 6.4 : 4.5) : 0.35;
  for (const mat of handles.headlightMaterials) {
    mat.emissiveIntensity = hlIntensity;
  }
  const brakeIntensity = braking ? 7.4 : (headlightsOn ? 2.1 : 0.6);
  for (const mat of handles.brakeLightMaterials) {
    mat.emissiveIntensity = brakeIntensity;
  }
  const neonIntensity = antigravityEnabled ? 7.5 : (nitroActive ? 6.8 : (headlightsOn ? 3.2 : 1.1));
  for (const mat of handles.neonTrimMaterials) {
    mat.emissiveIntensity = neonIntensity;
  }
}
