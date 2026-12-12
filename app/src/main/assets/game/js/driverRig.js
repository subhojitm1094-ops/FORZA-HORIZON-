import * as THREE from 'three';

/**
 * Finds a bone by partial case-insensitive keywords across Mixamo, Rigify, Blender, and RPM rigs.
 */
function findBone(bones, patterns) {
  for (const pat of patterns) {
    const lower = pat.toLowerCase();
    const match = bones.find((b) => b.name.toLowerCase().includes(lower));
    if (match) return match;
  }
  return null;
}

/**
 * Aligns and poses a rigged GLB driver character inside the car cockpit,
 * anchoring the hips to the driver bucket seat and placing hands on the steering wheel.
 */
export function seatRiggedDriverInCockpit(driverRoot, carRoot, seatAnchor = null) {
  const container = new THREE.Group();
  container.name = 'DriverCockpitContainer';

  // Compute car bounding box to infer standard left-hand driver seat if anchor not supplied
  const carBox = new THREE.Box3().setFromObject(carRoot);
  const carSize = new THREE.Vector3();
  const carCenter = new THREE.Vector3();
  carBox.getSize(carSize);
  carBox.getCenter(carCenter);

  const targetSeatPos = seatAnchor
    ? seatAnchor.clone()
    : new THREE.Vector3(
        carCenter.x - carSize.x * 0.21, // Left-hand drive seat offset
        carBox.min.y + carSize.y * 0.34, // Seat cushion height
        carCenter.z - carSize.z * 0.04   // Slightly behind cabin center
      );

  // Measure raw driver bounds and normalize scale to ~1.68m human stature
  driverRoot.updateMatrixWorld(true);
  const rawBox = new THREE.Box3().setFromObject(driverRoot);
  const rawSize = new THREE.Vector3();
  if (!rawBox.isEmpty()) {
    rawBox.getSize(rawSize);
  }
  const rawHeight = Number.isFinite(rawSize.y) && rawSize.y > 0.05 ? rawSize.y : 1.68;
  const desiredHeight = 1.68;
  const scaleFactor = THREE.MathUtils.clamp(desiredHeight / rawHeight, 0.01, 20.0);
  driverRoot.scale.multiplyScalar(scaleFactor);

  // Re-measure after scaling and align pelvis/seat center
  driverRoot.updateMatrixWorld(true);
  const scaledBox = new THREE.Box3().setFromObject(driverRoot);
  const scaledCenter = new THREE.Vector3();
  if (!scaledBox.isEmpty()) {
    scaledBox.getCenter(scaledCenter);
    driverRoot.position.set(
      -scaledCenter.x,
      -scaledBox.min.y - 0.54,
      -scaledCenter.z
    );
  }

  // Collect skeleton bones across all skinned meshes
  const bones = [];
  driverRoot.traverse((obj) => {
    if (obj.isMesh) {
      obj.castShadow = true;
      obj.receiveShadow = true;
      obj.frustumCulled = false; // Prevent cockpit clipping culling on skinned meshes
    }
    if (obj.isBone) {
      bones.push(obj);
    }
  });

  const rig = {
    container,
    driverRoot,
    baseSeatPos: targetSeatPos.clone(),
    userOffset: new THREE.Vector3(0, 0, 0),
    isProcedural: false,
    bones: {
      hips: findBone(bones, ['hips', 'pelvis', 'root_bone']),
      spine: findBone(bones, ['spine1', 'spine', 'chest']),
      neck: findBone(bones, ['neck']),
      head: findBone(bones, ['head']),
      leftUpLeg: findBone(bones, ['leftupleg', 'thigh_l', 'thigh.l', 'l_thigh', 'upperleg_l']),
      rightUpLeg: findBone(bones, ['rightupleg', 'thigh_r', 'thigh.r', 'r_thigh', 'upperleg_r']),
      leftLeg: findBone(bones, ['leftleg', 'shin_l', 'calf_l', 'shin.l', 'l_calf', 'lowerleg_l']),
      rightLeg: findBone(bones, ['rightleg', 'shin_r', 'calf_r', 'shin.r', 'r_calf', 'lowerleg_r']),
      leftArm: findBone(bones, ['leftarm', 'upperarm_l', 'upper_arm.l', 'l_upperarm', 'shoulder_l']),
      rightArm: findBone(bones, ['rightarm', 'upperarm_r', 'upper_arm.r', 'r_upperarm', 'shoulder_r']),
      leftForeArm: findBone(bones, ['leftforearm', 'forearm_l', 'forearm.l', 'l_forearm', 'lowerarm_l']),
      rightForeArm: findBone(bones, ['rightforearm', 'forearm_r', 'forearm.r', 'r_forearm', 'lowerarm_r']),
    },
    baseRotations: {},
  };

  // Apply realistic seated cockpit driving pose to standard humanoid skeletons
  const b = rig.bones;
  if (b.leftUpLeg) b.leftUpLeg.rotation.x = -1.32;
  if (b.rightUpLeg) b.rightUpLeg.rotation.x = -1.32;
  if (b.leftLeg) b.leftLeg.rotation.x = 1.25;
  if (b.rightLeg) b.rightLeg.rotation.x = 1.25;
  if (b.spine) b.spine.rotation.x = -0.18; // Slight bucket seat recline
  if (b.leftArm) {
    b.leftArm.rotation.x = -0.95;
    b.leftArm.rotation.z = 0.28;
  }
  if (b.rightArm) {
    b.rightArm.rotation.x = -0.95;
    b.rightArm.rotation.z = -0.28;
  }
  if (b.leftForeArm) {
    b.leftForeArm.rotation.x = -0.45;
    b.leftForeArm.rotation.y = -0.25;
  }
  if (b.rightForeArm) {
    b.rightForeArm.rotation.x = -0.45;
    b.rightForeArm.rotation.y = 0.25;
  }

  // Snapshot base seated rotations for dynamic steering animation
  for (const [key, bone] of Object.entries(b)) {
    if (bone) {
      rig.baseRotations[key] = bone.rotation.clone();
    }
  }

  container.add(driverRoot);
  container.position.copy(targetSeatPos);
  carRoot.add(container);

  return rig;
}

/**
 * Updates driver steering arms and head-look into turns each frame.
 */
export function animateDriverInCockpit(rig, steerAngle, speedNormalized, timeSec) {
  if (!rig) return;
  const steer = THREE.MathUtils.clamp(steerAngle, -1, 1);

  if (rig.isProcedural && rig.parts) {
    // Animate procedural articulated driver
    const { headGroup, leftArmPivot, rightArmPivot, torsoGroup } = rig.parts;
    if (headGroup) {
      headGroup.rotation.y = steer * 0.34;
      headGroup.rotation.z = -steer * 0.08;
      headGroup.rotation.x = Math.sin(timeSec * 2.1) * 0.015;
    }
    if (leftArmPivot) {
      leftArmPivot.rotation.x = -0.82 - steer * 0.16;
      leftArmPivot.rotation.z = 0.18 - steer * 0.14;
    }
    if (rightArmPivot) {
      rightArmPivot.rotation.x = -0.82 + steer * 0.16;
      rightArmPivot.rotation.z = -0.18 - steer * 0.14;
    }
    if (torsoGroup) {
      torsoGroup.rotation.z = -steer * 0.05 * speedNormalized;
    }
    return;
  }

  const { bones, baseRotations } = rig;
  if (bones.head && baseRotations.head) {
    bones.head.rotation.y = baseRotations.head.y + steer * 0.32;
    bones.head.rotation.z = baseRotations.head.z - steer * 0.06;
  }
  if (bones.leftArm && baseRotations.leftArm) {
    bones.leftArm.rotation.x = baseRotations.leftArm.x - steer * 0.18;
    bones.leftArm.rotation.z = baseRotations.leftArm.z - steer * 0.12;
  }
  if (bones.rightArm && baseRotations.rightArm) {
    bones.rightArm.rotation.x = baseRotations.rightArm.x + steer * 0.18;
    bones.rightArm.rotation.z = baseRotations.rightArm.z - steer * 0.12;
  }
  if (bones.spine && baseRotations.spine) {
    bones.spine.rotation.z = baseRotations.spine.z - steer * 0.04 * speedNormalized;
  }
}

export function applyDriverSeatOffset(rig, dx, dy, dz) {
  if (!rig) return;
  rig.userOffset.set(dx, dy, dz);
  rig.container.position.copy(rig.baseSeatPos).add(rig.userOffset);
}
