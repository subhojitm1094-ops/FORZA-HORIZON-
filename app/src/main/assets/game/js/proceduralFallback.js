import * as THREE from 'three';

/**
 * Analytical closed-loop road centerline in XZ plane (sweeping mountain forest loop).
 * Radius ~ 165m with organic S-bends so drivers have thrilling hairpins and straights.
 */
export function getAsphaltPoint(t) {
  const angle = t * Math.PI * 2;
  const r = 162 + Math.sin(angle * 2) * 32 + Math.cos(angle * 3) * 18;
  const x = Math.cos(angle) * r;
  const z = Math.sin(angle) * r * 0.86;
  return { x, z };
}

/**
 * Analytical elevation function for the procedural Pacific Northwest forest terrain.
 */
export function sampleProceduralHeight(x, z) {
  const gentleRoll =
    Math.sin(x * 0.011) * 4.8 +
    Math.cos(z * 0.013) * 4.2 +
    Math.sin((x + z) * 0.0065) * 3.6;

  // Higher mountain ridge around the outer forest perimeter
  const distFromCenter = Math.hypot(x, z);
  const rimLift = Math.max(0, (distFromCenter - 215) * 0.14);
  const micro = Math.sin(x * 0.055) * Math.cos(z * 0.055) * 0.35;
  return gentleRoll + rimLift + micro;
}

/**
 * Returns minimum distance from (x, z) to the asphalt highway loop and dirt rally loop.
 */
export function sampleRoadInfo(x, z) {
  const angle = Math.atan2(z / 0.86, x);
  const t = ((angle / (Math.PI * 2)) + 1) % 1;
  const pt = getAsphaltPoint(t);
  const asphaltDist = Math.hypot(x - pt.x, z - pt.z);

  // Inner dirt rally cross-trail cutting through the misty pine valley
  const dirtZ = Math.sin(x * 0.019) * 38;
  const dirtDist = Math.abs(x) < 165 ? Math.abs(z - dirtZ) : 999;

  if (asphaltDist < 7.8) {
    return { surface: 'ASPHALT', dist: asphaltDist };
  }
  if (dirtDist < 5.6) {
    return { surface: 'DIRT', dist: dirtDist };
  }
  return { surface: 'FOREST', dist: Math.min(asphaltDist, dirtDist) };
}

function createAsphaltTextures() {
  const w = 512;
  const h = 512;
  const colorCanvas = document.createElement('canvas');
  colorCanvas.width = w;
  colorCanvas.height = h;
  const ctx = colorCanvas.getContext('2d');

  // Wet dark charcoal asphalt base
  ctx.fillStyle = '#181E24';
  ctx.fillRect(0, 0, w, h);

  // Fine mineral grain
  for (let i = 0; i < 16000; i++) {
    const px = Math.random() * w;
    const py = Math.random() * h;
    const shade = 20 + Math.floor(Math.random() * 24);
    ctx.fillStyle = `rgb(${shade},${shade + 4},${shade + 7})`;
    ctx.fillRect(px, py, 2, 2);
  }

  // Crisp white shoulder lines
  ctx.fillStyle = '#D9E8EE';
  ctx.fillRect(26, 0, 10, h);
  ctx.fillRect(w - 36, 0, 10, h);

  // Double glowing amber-gold centerline
  ctx.fillStyle = '#F29F38';
  ctx.fillRect(w / 2 - 12, 0, 7, h);
  ctx.fillRect(w / 2 + 5, 0, 7, h);

  // Wet reflection roughness variation (puddles & tire tracks)
  const roughCanvas = document.createElement('canvas');
  roughCanvas.width = w;
  roughCanvas.height = h;
  const rCtx = roughCanvas.getContext('2d');
  rCtx.fillStyle = '#555555';
  rCtx.fillRect(0, 0, w, h);

  // Glossy wet wheel-track bands
  const trackGrad = rCtx.createLinearGradient(0, 0, w, 0);
  trackGrad.addColorStop(0.0, '#787878');
  trackGrad.addColorStop(0.24, '#242424');
  trackGrad.addColorStop(0.45, '#585858');
  trackGrad.addColorStop(0.76, '#242424');
  trackGrad.addColorStop(1.0, '#787878');
  rCtx.fillStyle = trackGrad;
  rCtx.fillRect(0, 0, w, h);

  const map = new THREE.CanvasTexture(colorCanvas);
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 8;

  const roughnessMap = new THREE.CanvasTexture(roughCanvas);
  roughnessMap.wrapS = THREE.RepeatWrapping;
  roughnessMap.wrapT = THREE.RepeatWrapping;
  roughnessMap.anisotropy = 8;

  return { map, roughnessMap };
}

function createForestGroundTexture() {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#182419';
  ctx.fillRect(0, 0, size, size);

  for (let i = 0; i < 18000; i++) {
    const x = Math.random() * size;
    const y = Math.random() * size;
    const pick = Math.random();
    if (pick > 0.65) ctx.fillStyle = '#253520';
    else if (pick > 0.3) ctx.fillStyle = '#2D261C';
    else ctx.fillStyle = '#121B14';
    ctx.fillRect(x, y, 3, 3);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(36, 36);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Builds the procedural Pacific Northwest forest terrain, wet asphalt loop, dirt rally trail,
 * instanced 3-part composite redwood/pine trees, boulders, neon roadside guide bollards,
 * and drifting atmospheric forest fireflies.
 */
export function buildProceduralForestWorld() {
  const worldGroup = new THREE.Group();
  worldGroup.name = 'ProceduralHorizonForest';

  // 1. Undulating Forest Terrain Mesh with vertex color blending (forest floor vs dirt rally trail)
  const terrainSize = 620;
  const segs = 140;
  const terrainGeo = new THREE.PlaneGeometry(terrainSize, terrainSize, segs, segs);
  terrainGeo.rotateX(-Math.PI / 2);

  const posAttr = terrainGeo.attributes.position;
  const colors = new Float32Array(posAttr.count * 3);
  const forestCol = new THREE.Color('#233422');
  const dirtCol = new THREE.Color('#5A4330');
  const shoulderCol = new THREE.Color('#2E302C');
  const tmpCol = new THREE.Color();

  for (let i = 0; i < posAttr.count; i++) {
    const x = posAttr.getX(i);
    const z = posAttr.getZ(i);
    const y = sampleProceduralHeight(x, z);
    posAttr.setY(i, y);

    const road = sampleRoadInfo(x, z);
    if (road.surface === 'DIRT') {
      const blend = THREE.MathUtils.clamp(1 - road.dist / 5.6, 0, 1);
      tmpCol.copy(forestCol).lerp(dirtCol, 0.35 + blend * 0.65);
    } else if (road.surface === 'ASPHALT') {
      tmpCol.copy(shoulderCol);
    } else {
      const mossVar = (Math.sin(x * 0.04) * Math.cos(z * 0.04)) * 0.06;
      tmpCol.copy(forestCol).offsetHSL(0, 0, mossVar);
    }
    colors[i * 3] = tmpCol.r;
    colors[i * 3 + 1] = tmpCol.g;
    colors[i * 3 + 2] = tmpCol.b;
  }
  terrainGeo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  terrainGeo.computeVertexNormals();

  const groundTex = createForestGroundTexture();
  const terrainMat = new THREE.MeshStandardMaterial({
    map: groundTex,
    vertexColors: true,
    roughness: 0.92,
    metalness: 0.03,
  });
  const terrainMesh = new THREE.Mesh(terrainGeo, terrainMat);
  terrainMesh.receiveShadow = true;
  worldGroup.add(terrainMesh);

  // 2. Continuous Wet Asphalt Highway Ribbon conforming to heightfield
  const roadSteps = 320;
  const halfWidth = 7.4;
  const roadVerts = [];
  const roadUvs = [];
  const roadIndices = [];
  let accumLen = 0;
  let prevPt = getAsphaltPoint(0);

  for (let i = 0; i <= roadSteps; i++) {
    const t = i / roadSteps;
    const tNext = ((i + 1) % roadSteps) / roadSteps;
    const p = getAsphaltPoint(t);
    const pNext = getAsphaltPoint(tNext);

    if (i > 0) {
      accumLen += Math.hypot(p.x - prevPt.x, p.z - prevPt.z);
    }
    prevPt = p;

    const tx = pNext.x - p.x;
    const tz = pNext.z - p.z;
    const tLen = Math.hypot(tx, tz) || 1;
    const nx = -tz / tLen;
    const nz = tx / tLen;

    const lx = p.x + nx * halfWidth;
    const lz = p.z + nz * halfWidth;
    const rx = p.x - nx * halfWidth;
    const rz = p.z - nz * halfWidth;

    const ly = sampleProceduralHeight(lx, lz) + 0.08;
    const ry = sampleProceduralHeight(rx, rz) + 0.08;

    roadVerts.push(lx, ly, lz, rx, ry, rz);
    roadUvs.push(0, accumLen * 0.09, 1, accumLen * 0.09);

    if (i < roadSteps) {
      const a = i * 2;
      const b = a + 1;
      const c = a + 2;
      const d = a + 3;
      roadIndices.push(a, c, b, b, c, d);
    }
  }

  const roadGeo = new THREE.BufferGeometry();
  roadGeo.setAttribute('position', new THREE.Float32BufferAttribute(roadVerts, 3));
  roadGeo.setAttribute('uv', new THREE.Float32BufferAttribute(roadUvs, 2));
  roadGeo.setIndex(roadIndices);
  roadGeo.computeVertexNormals();

  const asphaltTex = createAsphaltTextures();
  const roadMat = new THREE.MeshPhysicalMaterial({
    map: asphaltTex.map,
    roughnessMap: asphaltTex.roughnessMap,
    roughness: 0.42,
    metalness: 0.08,
    clearcoat: 0.35, // Wet rain-kissed sheen reflecting headlights & sunset
    clearcoatRoughness: 0.25,
  });
  const roadMesh = new THREE.Mesh(roadGeo, roadMat);
  roadMesh.receiveShadow = true;
  worldGroup.add(roadMesh);

  // 3. Glowing Neon Overdrive Roadside Guide Bollards along the highway bends
  const bollardCount = 96;
  const postGeo = new THREE.CylinderGeometry(0.08, 0.11, 1.15, 8);
  postGeo.translate(0, 0.575, 0);
  const postMat = new THREE.MeshStandardMaterial({ color: '#1B252E', roughness: 0.45, metalness: 0.7 });

  const capGeo = new THREE.CylinderGeometry(0.11, 0.11, 0.22, 8);
  capGeo.translate(0, 1.18, 0);
  const cyanCapMat = new THREE.MeshStandardMaterial({
    color: '#A2F9FF',
    emissive: '#00F0FF',
    emissiveIntensity: 3.8,
    toneMapped: false,
  });
  const amberCapMat = new THREE.MeshStandardMaterial({
    color: '#FFD0A0',
    emissive: '#FF5E1A',
    emissiveIntensity: 3.6,
    toneMapped: false,
  });

  const postInstances = new THREE.InstancedMesh(postGeo, postMat, bollardCount * 2);
  const cyanCaps = new THREE.InstancedMesh(capGeo, cyanCapMat, bollardCount);
  const amberCaps = new THREE.InstancedMesh(capGeo, amberCapMat, bollardCount);
  const dummy = new THREE.Object3D();

  for (let i = 0; i < bollardCount; i++) {
    const t = i / bollardCount;
    const tNext = (i + 0.25) / bollardCount;
    const p = getAsphaltPoint(t);
    const pNext = getAsphaltPoint(tNext);
    const tx = pNext.x - p.x;
    const tz = pNext.z - p.z;
    const len = Math.hypot(tx, tz) || 1;
    const nx = -tz / len;
    const nz = tx / len;

    // Outer shoulder (Cyan neon marker)
    const ox = p.x + nx * (halfWidth + 1.1);
    const oz = p.z + nz * (halfWidth + 1.1);
    dummy.position.set(ox, sampleProceduralHeight(ox, oz), oz);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    postInstances.setMatrixAt(i * 2, dummy.matrix);
    cyanCaps.setMatrixAt(i, dummy.matrix);

    // Inner shoulder (Amber neon marker)
    const ix = p.x - nx * (halfWidth + 1.1);
    const iz = p.z - nz * (halfWidth + 1.1);
    dummy.position.set(ix, sampleProceduralHeight(ix, iz), iz);
    dummy.updateMatrix();
    postInstances.setMatrixAt(i * 2 + 1, dummy.matrix);
    amberCaps.setMatrixAt(i, dummy.matrix);
  }
  postInstances.castShadow = true;
  worldGroup.add(postInstances, cyanCaps, amberCaps);

  // 4. Composite 4-Part Instanced Redwood / Pine Trees (Trunk + 3 layered bough tiers)
  const treePositions = [];
  let seed = 4242;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };

  for (let attempt = 0; attempt < 1150 && treePositions.length < 520; attempt++) {
    const x = (rand() - 0.5) * 520;
    const z = (rand() - 0.5) * 520;
    const info = sampleRoadInfo(x, z);
    if (info.surface !== 'FOREST' || info.dist < 11.5) continue;
    const y = sampleProceduralHeight(x, z);
    const scale = 0.85 + rand() * 1.15;
    treePositions.push({ x, y, z, scale, rotY: rand() * Math.PI * 2 });
  }

  const count = treePositions.length;
  const trunkGeo = new THREE.CylinderGeometry(0.28, 0.62, 11.5, 7);
  trunkGeo.translate(0, 5.75, 0);
  const trunkMat = new THREE.MeshStandardMaterial({ color: '#38261B', roughness: 0.94, metalness: 0.02 });

  const tier1Geo = new THREE.ConeGeometry(4.2, 8.2, 7);
  tier1Geo.translate(0, 9.2, 0);
  const tier2Geo = new THREE.ConeGeometry(3.2, 7.2, 7);
  tier2Geo.translate(0, 14.0, 0);
  const tier3Geo = new THREE.ConeGeometry(2.0, 5.8, 7);
  tier3Geo.translate(0, 18.2, 0);

  const foliageDarkMat = new THREE.MeshStandardMaterial({ color: '#142B1E', roughness: 0.88, metalness: 0.02 });
  const foliageMidMat = new THREE.MeshStandardMaterial({ color: '#1B3A26', roughness: 0.85, metalness: 0.02 });

  const trunks = new THREE.InstancedMesh(trunkGeo, trunkMat, count);
  const tiers1 = new THREE.InstancedMesh(tier1Geo, foliageDarkMat, count);
  const tiers2 = new THREE.InstancedMesh(tier2Geo, foliageMidMat, count);
  const tiers3 = new THREE.InstancedMesh(tier3Geo, foliageDarkMat, count);
  trunks.castShadow = true;
  tiers1.castShadow = true;
  tiers2.castShadow = true;

  for (let i = 0; i < count; i++) {
    const tp = treePositions[i];
    dummy.position.set(tp.x, tp.y - 0.3, tp.z);
    dummy.rotation.set(0, tp.rotY, 0);
    dummy.scale.set(tp.scale, tp.scale * (0.95 + (i % 5) * 0.07), tp.scale);
    dummy.updateMatrix();
    trunks.setMatrixAt(i, dummy.matrix);
    tiers1.setMatrixAt(i, dummy.matrix);
    tiers2.setMatrixAt(i, dummy.matrix);
    tiers3.setMatrixAt(i, dummy.matrix);
  }
  worldGroup.add(trunks, tiers1, tiers2, tiers3);

  // 5. Instanced Mossy Forest Boulders
  const rockCount = 120;
  const rockGeo = new THREE.DodecahedronGeometry(1.4, 1);
  const rockMat = new THREE.MeshStandardMaterial({ color: '#394341', roughness: 0.9, metalness: 0.08 });
  const rocks = new THREE.InstancedMesh(rockGeo, rockMat, rockCount);
  let rPlaced = 0;
  for (let a = 0; a < 400 && rPlaced < rockCount; a++) {
    const x = (rand() - 0.5) * 440;
    const z = (rand() - 0.5) * 440;
    const info = sampleRoadInfo(x, z);
    if (info.surface !== 'FOREST' || info.dist < 10.5) continue;
    dummy.position.set(x, sampleProceduralHeight(x, z) + 0.25, z);
    dummy.rotation.set(rand() * 3, rand() * 3, rand() * 3);
    dummy.scale.set(0.7 + rand() * 1.6, 0.45 + rand() * 0.9, 0.7 + rand() * 1.4);
    dummy.updateMatrix();
    rocks.setMatrixAt(rPlaced++, dummy.matrix);
  }
  rocks.count = rPlaced;
  rocks.castShadow = true;
  rocks.receiveShadow = true;
  worldGroup.add(rocks);

  // 6. Drifting Atmospheric Forest Fireflies / Neon Dust Motes
  const particleCount = 420;
  const pPositions = new Float32Array(particleCount * 3);
  const pColors = new Float32Array(particleCount * 3);
  const c1 = new THREE.Color('#00F0FF');
  const c2 = new THREE.Color('#FFB25C');
  for (let i = 0; i < particleCount; i++) {
    const x = (rand() - 0.5) * 340;
    const z = (rand() - 0.5) * 340;
    pPositions[i * 3] = x;
    pPositions[i * 3 + 1] = sampleProceduralHeight(x, z) + 1.2 + rand() * 9.0;
    pPositions[i * 3 + 2] = z;
    const col = i % 2 === 0 ? c1 : c2;
    pColors[i * 3] = col.r;
    pColors[i * 3 + 1] = col.g;
    pColors[i * 3 + 2] = col.b;
  }
  const pGeo = new THREE.BufferGeometry();
  pGeo.setAttribute('position', new THREE.BufferAttribute(pPositions, 3));
  pGeo.setAttribute('color', new THREE.BufferAttribute(pColors, 3));
  const pMat = new THREE.PointsMaterial({
    size: 0.42,
    vertexColors: true,
    transparent: true,
    opacity: 0.75,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const fireflies = new THREE.Points(pGeo, pMat);
  worldGroup.add(fireflies);

  return { worldGroup, fireflies };
}

/**
 * Builds a sleek 12+ part composite procedural hero sports coupe ("Horizon GT-R Overdrive")
 * with sculpted lower body, aerodynamic cabin canopy, recessed cockpit with bucket seats & steering wheel,
 * front splitter, rear diffuser, GT wing spoiler, glowing LED headlights/taillights, underglow strips,
 * and 4 multi-spoke alloy wheels.
 */
export function buildProceduralHeroCar() {
  const carRoot = new THREE.Group();
  carRoot.name = 'HorizonGTROverdrive';

  // Primary paint placeholder (upgraded automatically by upgradeCarMaterials!)
  const bodyPaint = new THREE.MeshStandardMaterial({ name: 'body_paint_metallic', color: '#0A5E6E', metalness: 0.85, roughness: 0.22 });
  const carbonMat = new THREE.MeshStandardMaterial({ name: 'carbon_aero', color: '#14191F', roughness: 0.38, metalness: 0.45 });
  const glassMat = new THREE.MeshPhysicalMaterial({ name: 'windshield_glass', color: '#142630', transparent: true, opacity: 0.45 });
  const headlightMat = new THREE.MeshStandardMaterial({ name: 'headlight_led', color: '#E8FEFF' });
  const brakeMat = new THREE.MeshStandardMaterial({ name: 'brakelight_bar', color: '#FF1A2B' });
  const neonMat = new THREE.MeshStandardMaterial({ name: 'neon_underglow', color: '#00F0FF', emissive: '#00F0FF' });
  const interiorMat = new THREE.MeshStandardMaterial({ name: 'cockpit_interior', color: '#161B21', roughness: 0.78 });
  const seatAccentMat = new THREE.MeshStandardMaterial({ name: 'seat_alcantara', color: '#1C2A32', roughness: 0.82 });
  const tireMat = new THREE.MeshStandardMaterial({ name: 'tire_rubber', color: '#15171A' });
  const rimMat = new THREE.MeshStandardMaterial({ name: 'alloy_rim', color: '#CBD6DF', metalness: 0.95, roughness: 0.18 });
  const caliperMat = new THREE.MeshStandardMaterial({ name: 'brake_caliper', color: '#FF5E1A', metalness: 0.6, roughness: 0.3 });

  // 1. Sculpted Aerodynamic Lower Chassis Profile (ExtrudeGeometry)
  const sideShape = new THREE.Shape();
  sideShape.moveTo(-2.32, 0.34); // Rear bumper bottom
  sideShape.lineTo(2.38, 0.30);  // Front splitter nose
  sideShape.quadraticCurveTo(2.48, 0.56, 2.22, 0.68); // Low nose hood tip
  sideShape.lineTo(1.25, 0.84);  // Swept hood cowl
  sideShape.lineTo(0.88, 0.88);  // Base of windshield
  sideShape.lineTo(-1.35, 0.90); // Shoulder beltline
  sideShape.lineTo(-2.22, 0.86); // Rear decklid
  sideShape.quadraticCurveTo(-2.42, 0.65, -2.32, 0.34);

  const lowerGeo = new THREE.ExtrudeGeometry(sideShape, {
    depth: 1.88,
    bevelEnabled: true,
    bevelThickness: 0.12,
    bevelSize: 0.08,
    bevelSegments: 4,
  });
  lowerGeo.center();
  lowerGeo.rotateY(Math.PI / 2); // Align +Z as forward
  const lowerBody = new THREE.Mesh(lowerGeo, bodyPaint);
  lowerBody.name = 'car_body_lower';
  lowerBody.position.set(0, 0.64, 0);
  carRoot.add(lowerBody);

  // 2. Sculpted Fender Flared Haunches (Front & Rear)
  const fenderGeo = new THREE.BoxGeometry(2.14, 0.34, 1.05);
  const frontFender = new THREE.Mesh(fenderGeo, bodyPaint);
  frontFender.name = 'body_front_fenders';
  frontFender.position.set(0, 0.62, 1.38);
  const rearFender = new THREE.Mesh(new THREE.BoxGeometry(2.22, 0.38, 1.2), bodyPaint);
  rearFender.name = 'body_rear_fenders';
  rearFender.position.set(0, 0.68, -1.32);
  carRoot.add(frontFender, rearFender);

  // 3. Recessed Cockpit Interior Tub + Dashboard + Bucket Seats
  const tub = new THREE.Mesh(new THREE.BoxGeometry(1.56, 0.44, 1.75), interiorMat);
  tub.name = 'cockpit_tub';
  tub.position.set(0, 0.72, -0.1);
  carRoot.add(tub);

  const dash = new THREE.Mesh(new THREE.BoxGeometry(1.52, 0.28, 0.48), interiorMat);
  dash.name = 'cockpit_dash';
  dash.position.set(0, 0.96, 0.62);
  carRoot.add(dash);

  // Glowing digital cockpit telemetry screen
  const screenMat = new THREE.MeshStandardMaterial({
    name: 'neon_dash_screen',
    color: '#00F0FF',
    emissive: '#00D8FF',
    emissiveIntensity: 2.2,
    toneMapped: false,
  });
  const dashScreen = new THREE.Mesh(new THREE.PlaneGeometry(0.42, 0.13), screenMat);
  dashScreen.position.set(-0.38, 1.01, 0.375);
  dashScreen.rotation.y = Math.PI;
  carRoot.add(dashScreen);

  // Bucket seats (Driver Left & Passenger Right)
  for (const sx of [-0.38, 0.38]) {
    const cushion = new THREE.Mesh(new THREE.BoxGeometry(0.48, 0.14, 0.52), seatAccentMat);
    cushion.name = 'cockpit_seat_cushion';
    cushion.position.set(sx, 0.56, -0.22);
    const backrest = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.64, 0.12), seatAccentMat);
    backrest.name = 'cockpit_seat_back';
    backrest.position.set(sx, 0.88, -0.48);
    backrest.rotation.x = -0.22;
    carRoot.add(cushion, backrest);
  }

  // Steering Column + Sport Steering Wheel (Left-hand drive)
  const steeringWheel = new THREE.Group();
  steeringWheel.name = 'steering_wheel';
  steeringWheel.position.set(-0.38, 0.96, 0.34);
  steeringWheel.rotation.x = 0.32;
  const wheelRing = new THREE.Mesh(new THREE.TorusGeometry(0.165, 0.022, 10, 24), carbonMat);
  wheelRing.name = 'steering_wheel_rim';
  const wheelHub = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 0.04, 14), carbonMat);
  wheelHub.rotation.x = Math.PI / 2;
  const wheelSpoke = new THREE.Mesh(new THREE.BoxGeometry(0.31, 0.032, 0.022), neonMat);
  steeringWheel.add(wheelRing, wheelHub, wheelSpoke);
  carRoot.add(steeringWheel);

  // 4. Sleek Teardrop Glass Canopy & Roof Pillars (transmissive glass shows seated driver!)
  const roofPanel = new THREE.Mesh(new THREE.BoxGeometry(1.38, 0.06, 1.24), bodyPaint);
  roofPanel.name = 'body_roof';
  roofPanel.position.set(0, 1.38, -0.22);
  carRoot.add(roofPanel);

  // Raked Front Windshield
  const windshield = new THREE.Mesh(new THREE.PlaneGeometry(1.44, 0.92), glassMat);
  windshield.name = 'windshield_front_glass';
  windshield.position.set(0, 1.15, 0.72);
  windshield.rotation.x = -0.98;
  carRoot.add(windshield);

  // Rear Fastback Glass
  const rearGlass = new THREE.Mesh(new THREE.PlaneGeometry(1.38, 0.95), glassMat);
  rearGlass.name = 'window_rear_glass';
  rearGlass.position.set(0, 1.16, -1.18);
  rearGlass.rotation.x = 1.05;
  rearGlass.rotation.y = Math.PI;
  carRoot.add(rearGlass);

  // Left & Right Side Windows (lightly angled inward)
  for (const side of [-1, 1]) {
    const sideWin = new THREE.Mesh(new THREE.PlaneGeometry(1.48, 0.44), glassMat);
    sideWin.name = 'window_side_glass';
    sideWin.position.set(side * 0.78, 1.14, -0.14);
    sideWin.rotation.y = side > 0 ? Math.PI / 2 : -Math.PI / 2;
    sideWin.rotation.z = side * 0.04;
    carRoot.add(sideWin);

    // A-pillar & C-pillar frames
    const aPillar = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.07, 0.92), carbonMat);
    aPillar.position.set(side * 0.72, 1.16, 0.70);
    aPillar.rotation.x = 0.56;
    carRoot.add(aPillar);

    // Side Mirror
    const mirror = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.10, 0.14), bodyPaint);
    mirror.name = 'body_mirror';
    mirror.position.set(side * 1.06, 0.96, 0.58);
    carRoot.add(mirror);
  }

  // 5. Carbon Front Splitter, Side Skirts, Rear Diffuser & GT Wing Spoiler
  const splitter = new THREE.Mesh(new THREE.BoxGeometry(2.14, 0.06, 0.42), carbonMat);
  splitter.name = 'carbon_splitter';
  splitter.position.set(0, 0.28, 2.34);
  const diffuser = new THREE.Mesh(new THREE.BoxGeometry(2.04, 0.22, 0.36), carbonMat);
  diffuser.name = 'carbon_diffuser';
  diffuser.position.set(0, 0.34, -2.28);

  const wingBlade = new THREE.Mesh(new THREE.BoxGeometry(2.06, 0.05, 0.34), carbonMat);
  wingBlade.name = 'carbon_spoiler_wing';
  wingBlade.position.set(0, 1.24, -2.18);
  wingBlade.rotation.x = 0.12;
  const wingStrutL = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.34, 0.24), carbonMat);
  wingStrutL.position.set(-0.62, 1.06, -2.14);
  const wingStrutR = wingStrutL.clone();
  wingStrutR.position.x = 0.62;
  carRoot.add(splitter, diffuser, wingBlade, wingStrutL, wingStrutR);

  // 6. Emissive Matrix LED Headlights, Full-Width Crimson Tail Bar, & Side Neon Underglow
  for (const side of [-1, 1]) {
    const hl = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.10, 0.18), headlightMat);
    hl.name = 'headlight_cluster';
    hl.position.set(side * 0.72, 0.68, 2.34);
    hl.rotation.y = side * -0.18;
    carRoot.add(hl);

    const underglow = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.04, 2.65), neonMat);
    underglow.name = 'neon_skirt_strip';
    underglow.position.set(side * 0.98, 0.25, 0);
    carRoot.add(underglow);
  }

  const tailBar = new THREE.Mesh(new THREE.BoxGeometry(1.94, 0.09, 0.10), brakeMat);
  tailBar.name = 'brakelight_bar';
  tailBar.position.set(0, 0.76, -2.35);
  carRoot.add(tailBar);

  // 7. Four Spinning Multi-Spoke Forged Alloy Wheels + Tires + Amber Brake Calipers
  const wheelCoords = [
    { name: 'wheel_fl', x: -1.04, y: 0.39, z: 1.44, front: true },
    { name: 'wheel_fr', x: 1.04, y: 0.39, z: 1.44, front: true },
    { name: 'wheel_rl', x: -1.06, y: 0.41, z: -1.38, front: false },
    { name: 'wheel_rr', x: 1.06, y: 0.41, z: -1.38, front: false },
  ];

  const frontPivots = [];
  const spinGroups = [];

  for (const wc of wheelCoords) {
    const steerPivot = new THREE.Group();
    steerPivot.position.set(wc.x, wc.y, wc.z);

    const spinGroup = new THREE.Group();
    spinGroup.name = wc.name;

    const r = wc.front ? 0.39 : 0.41;
    const width = wc.front ? 0.30 : 0.34;
    const tireGeo = new THREE.CylinderGeometry(r, r, width, 24);
    tireGeo.rotateZ(Math.PI / 2);
    const tire = new THREE.Mesh(tireGeo, tireMat);
    tire.name = `${wc.name}_tire`;

    const rimGeo = new THREE.CylinderGeometry(r * 0.68, r * 0.68, width + 0.02, 16);
    rimGeo.rotateZ(Math.PI / 2);
    const rim = new THREE.Mesh(rimGeo, rimMat);
    rim.name = `${wc.name}_rim`;

    // 5-Spoke forged star detail
    for (let s = 0; s < 5; s++) {
      const spoke = new THREE.Mesh(new THREE.BoxGeometry(width + 0.04, r * 1.24, 0.055), rimMat);
      spoke.name = `${wc.name}_rim_spoke`;
      spoke.rotation.x = (s * Math.PI) / 5;
      spinGroup.add(spoke);
    }

    const caliper = new THREE.Mesh(new THREE.BoxGeometry(0.10, 0.20, 0.14), caliperMat);
    caliper.position.set(wc.x < 0 ? 0.04 : -0.04, 0.05, -0.14);

    spinGroup.add(tire, rim);
    steerPivot.add(spinGroup, caliper);
    carRoot.add(steerPivot);

    spinGroups.push(spinGroup);
    if (wc.front) frontPivots.push(steerPivot);
  }

  // 8. Soft Radial Contact Shadow Plane underneath chassis
  const shadowCanvas = document.createElement('canvas');
  shadowCanvas.width = 128;
  shadowCanvas.height = 128;
  const sCtx = shadowCanvas.getContext('2d');
  const rad = sCtx.createRadialGradient(64, 64, 14, 64, 64, 60);
  rad.addColorStop(0, 'rgba(0,0,0,0.88)');
  rad.addColorStop(0.65, 'rgba(0,0,0,0.45)');
  rad.addColorStop(1, 'rgba(0,0,0,0)');
  sCtx.fillStyle = rad;
  sCtx.fillRect(0, 0, 128, 128);
  const contactTex = new THREE.CanvasTexture(shadowCanvas);
  const contactPlane = new THREE.Mesh(
    new THREE.PlaneGeometry(2.85, 5.45),
    new THREE.MeshBasicMaterial({ map: contactTex, transparent: true, depthWrite: false })
  );
  contactPlane.rotation.x = -Math.PI / 2;
  contactPlane.position.y = 0.04;
  carRoot.add(contactPlane);

  // Driver seat anchor inside left bucket seat
  const driverSeatAnchor = new THREE.Vector3(-0.38, 0.62, -0.22);

  return {
    carRoot,
    driverSeatAnchor,
    steeringWheel,
    frontPivots,
    spinGroups,
  };
}

/**
 * Builds an articulated multi-part procedural racing driver seated in the cockpit
 * with carbon helmet, cyan visor, racing suit torso, articulated arms gripping steering wheel, and legs.
 */
export function buildProceduralDriver(carRoot, seatAnchor) {
  const container = new THREE.Group();
  container.name = 'ProceduralCockpitDriver';

  const suitMat = new THREE.MeshStandardMaterial({ color: '#16212B', roughness: 0.72, metalness: 0.12 });
  const stripeMat = new THREE.MeshStandardMaterial({ color: '#00F0FF', emissive: '#00A8C8', emissiveIntensity: 0.85, roughness: 0.35 });
  const helmetMat = new THREE.MeshPhysicalMaterial({ color: '#101820', metalness: 0.7, roughness: 0.18, clearcoat: 1.0, clearcoatRoughness: 0.06 });
  const visorMat = new THREE.MeshPhysicalMaterial({ color: '#00E5FF', metalness: 0.9, roughness: 0.06, clearcoat: 1.0 });
  const gloveMat = new THREE.MeshStandardMaterial({ color: '#FF5E1A', roughness: 0.65 });

  // Torso group
  const torsoGroup = new THREE.Group();
  torsoGroup.position.set(0, 0.06, -0.06);
  torsoGroup.rotation.x = -0.18;

  const chest = new THREE.Mesh(new THREE.CapsuleGeometry(0.15, 0.24, 6, 12), suitMat);
  chest.position.set(0, 0.24, 0);
  const chestStripe = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.30, 0.29), stripeMat);
  chestStripe.position.set(0, 0.24, 0.01);
  torsoGroup.add(chest, chestStripe);

  // Head & Helmet Group
  const headGroup = new THREE.Group();
  headGroup.position.set(0, 0.50, 0.02);
  const helmet = new THREE.Mesh(new THREE.SphereGeometry(0.135, 18, 16), helmetMat);
  helmet.scale.set(0.95, 1.02, 1.08);
  const visor = new THREE.Mesh(new THREE.SphereGeometry(0.132, 16, 12, -Math.PI * 0.38, Math.PI * 0.76, Math.PI * 0.34, Math.PI * 0.28), visorMat);
  visor.rotation.y = Math.PI * 0.5; // Face forward (+Z)
  visor.position.z = 0.012;
  headGroup.add(helmet, visor);
  torsoGroup.add(headGroup);

  // Articulated Left & Right Arms reaching forward to steering wheel
  const buildArm = (side) => {
    const pivot = new THREE.Group();
    pivot.position.set(side * 0.19, 0.36, 0.02);
    pivot.rotation.x = -0.82;
    pivot.rotation.z = side * -0.18;
    const upper = new THREE.Mesh(new THREE.CapsuleGeometry(0.048, 0.22, 5, 10), suitMat);
    upper.position.set(0, -0.14, 0);
    const forearm = new THREE.Mesh(new THREE.CapsuleGeometry(0.042, 0.22, 5, 10), suitMat);
    forearm.position.set(0, -0.34, 0.08);
    forearm.rotation.x = -0.52;
    const glove = new THREE.Mesh(new THREE.SphereGeometry(0.048, 10, 10), gloveMat);
    glove.position.set(0, -0.44, 0.16);
    pivot.add(upper, forearm, glove);
    return pivot;
  };
  const leftArmPivot = buildArm(-1);
  const rightArmPivot = buildArm(1);
  torsoGroup.add(leftArmPivot, rightArmPivot);

  // Legs angled toward pedals
  for (const side of [-1, 1]) {
    const thigh = new THREE.Mesh(new THREE.CapsuleGeometry(0.068, 0.28, 5, 10), suitMat);
    thigh.position.set(side * 0.095, 0.02, 0.22);
    thigh.rotation.x = Math.PI * 0.48;
    container.add(thigh);
  }

  container.add(torsoGroup);
  container.position.copy(seatAnchor);
  carRoot.add(container);

  return {
    container,
    baseSeatPos: seatAnchor.clone(),
    userOffset: new THREE.Vector3(),
    isProcedural: true,
    parts: { headGroup, leftArmPivot, rightArmPivot, torsoGroup },
  };
}
