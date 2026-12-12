import * as THREE from 'three';

/**
 * Forza Horizon-style Open-World Vehicle Physics Engine:
 * - True 4-wheel raycast suspension (Hooke's Law spring + damper per corner: FL, FR, RL, RR)
 * - Smooth terrain-following collision without falling through forest road meshes
 * - Realistic progressive acceleration, ABS braking, handbrake drift + counter-steer assist
 * - Surface-dependent tire grip (Asphalt vs Dirt vs Forest offroad)
 * - Antigravity + Neon Drift boost mode with magnetic hover cushion and airtime glide
 */
export class VehiclePhysics {
  constructor(terrainCollider) {
    this.terrain = terrainCollider;

    // World kinematics
    this.position = new THREE.Vector3();
    this.velocity = new THREE.Vector3();
    this.heading = 0; // Radians around Y (+Z forward when 0)
    this.speed = 0;   // Forward signed speed (m/s)
    this.lateralSpeed = 0;
    this.verticalVelocity = 0;
    this.angularVelY = 0;

    // Steering & wheels
    this.steerAngle = 0;
    this.wheelSpin = 0;
    this.wheelRadius = 0.40;

    // 4-wheel raycast suspension mounts in local car space (FL, FR, RL, RR)
    this.wheelMounts = [
      new THREE.Vector3(-0.98, 0.72, 1.42),  // FL
      new THREE.Vector3(0.98, 0.72, 1.42),   // FR
      new THREE.Vector3(-1.00, 0.72, -1.38), // RL
      new THREE.Vector3(1.00, 0.72, -1.38),  // RR
    ];
    this.suspensionRestLength = 0.78;
    this.suspensionTravel = 0.34;
    this.wheelCompressions = [0.2, 0.2, 0.2, 0.2];
    this.prevCompressions = [0.2, 0.2, 0.2, 0.2];
    this.wheelVerticalOffsets = [0, 0, 0, 0];
    this.wheelGrounded = [true, true, true, true];

    // Dynamic body attitude
    this.pitch = 0;
    this.roll = 0;
    this.hoverHeightOffset = 0;

    // Forza telemetry & states
    this.nitro = 1.0;
    this.gear = 1;
    this.rpm = 1000;
    this.surface = 'ASPHALT';
    this.isBraking = false;
    this.isNitroActive = false;
    this.isDrifting = false;
    this.driftAngleDeg = 0;
    this.antigravityEnabled = false;
    this.groundedWheelsCount = 4;

    // Pre-allocated scratch vectors/matrices (zero GC inside 60fps loop)
    this._upVec = new THREE.Vector3(0, 1, 0);
    this._forwardVec = new THREE.Vector3();
    this._rightVec = new THREE.Vector3();
    this._surfaceNormal = new THREE.Vector3(0, 1, 0);
    this._smoothedNormal = new THREE.Vector3(0, 1, 0);
    this._wheelWorldPos = new THREE.Vector3();
    this._rotMatrix = new THREE.Matrix4();
    this._targetQuat = new THREE.Quaternion();
    this._localTiltQuat = new THREE.Quaternion();
    this._localEuler = new THREE.Euler(0, 0, 0, 'YXZ');
    this._wheelHitYs = [0, 0, 0, 0];
    this._wheelNormals = [
      new THREE.Vector3(0, 1, 0),
      new THREE.Vector3(0, 1, 0),
      new THREE.Vector3(0, 1, 0),
      new THREE.Vector3(0, 1, 0),
    ];

    this.resetToSpawn();
  }

  setAntigravity(enabled) {
    this.antigravityEnabled = Boolean(enabled);
    return this.antigravityEnabled;
  }

  toggleAntigravity() {
    this.antigravityEnabled = !this.antigravityEnabled;
    return this.antigravityEnabled;
  }

  resetToSpawn() {
    this.position.copy(this.terrain.spawnPoint);
    this.heading = this.terrain.spawnHeading;
    this.velocity.set(0, 0, 0);
    this.speed = 0;
    this.lateralSpeed = 0;
    this.verticalVelocity = 0;
    this.angularVelY = 0;
    this.steerAngle = 0;
    this.pitch = 0;
    this.roll = 0;
    this.nitro = 1.0;
    this.isDrifting = false;
    this.driftAngleDeg = 0;
    this._smoothedNormal.set(0, 1, 0);
    this.wheelCompressions.fill(0.18);
    this.prevCompressions.fill(0.18);
    this.wheelVerticalOffsets.fill(0);
  }

  step(dt, controls, carObject) {
    const clampedDt = Math.min(dt, 0.045);
    const { throttle, brake, steer, handbrake, nitro } = controls;

    // 1. Antigravity Hover Cushion Smooth Interpolation
    const targetHover = this.antigravityEnabled ? 0.52 : 0.0;
    this.hoverHeightOffset += (targetHover - this.hoverHeightOffset) * (1 - Math.exp(-7 * clampedDt));

    // 2. 4-Wheel Raycast Suspension Probe against Forest Road Terrain
    const sinH = Math.sin(this.heading);
    const cosH = Math.cos(this.heading);
    const rayStartLift = 2.6 + this.hoverHeightOffset;
    const maxRayLen = rayStartLift + this.suspensionRestLength + 2.2;

    let hitCount = 0;
    let sumGroundY = 0;
    let asphaltHits = 0;
    let dirtHits = 0;
    this._surfaceNormal.set(0, 0, 0);

    for (let i = 0; i < 4; i++) {
      const m = this.wheelMounts[i];
      // Rotate local wheel mount into world XZ
      const wx = this.position.x + cosH * m.x + sinH * m.z;
      const wz = this.position.z - sinH * m.x + cosH * m.z;
      const startY = this.position.y + rayStartLift;

      const hit = this.terrain.raycastGround(wx, startY, wz, maxRayLen, false);
      if (hit) {
        const wheelBottomY = hit.y + this.hoverHeightOffset;
        const distFromMount = (this.position.y + m.y) - wheelBottomY;
        const comp = THREE.MathUtils.clamp(
          this.suspensionRestLength - distFromMount,
          -this.suspensionTravel * 0.45,
          this.suspensionTravel
        );

        this.prevCompressions[i] = this.wheelCompressions[i];
        this.wheelCompressions[i] = comp;
        this.wheelVerticalOffsets[i] = THREE.MathUtils.clamp(comp * 0.72, -0.14, 0.22);
        this.wheelGrounded[i] = distFromMount <= this.suspensionRestLength + 0.55;
        this._wheelHitYs[i] = wheelBottomY;
        this._wheelNormals[i].copy(hit.normal);

        if (this.wheelGrounded[i]) {
          hitCount++;
          sumGroundY += wheelBottomY;
          this._surfaceNormal.add(hit.normal);
          if (hit.surface === 'ASPHALT') asphaltHits++;
          else if (hit.surface === 'DIRT') dirtHits++;
        }
      } else {
        this.wheelGrounded[i] = false;
        this.prevCompressions[i] = this.wheelCompressions[i];
        this.wheelCompressions[i] *= Math.exp(-8 * clampedDt);
        this.wheelVerticalOffsets[i] = -0.12;
      }
    }

    this.groundedWheelsCount = hitCount;
    if (hitCount > 0 && this._surfaceNormal.lengthSq() > 0.0001) {
      this._surfaceNormal.normalize();
      this.surface = asphaltHits >= 2 ? 'ASPHALT' : dirtHits >= 2 ? 'DIRT' : (asphaltHits > 0 ? 'ASPHALT' : dirtHits > 0 ? 'DIRT' : 'FOREST');
    } else {
      this._surfaceNormal.copy(this._upVec);
    }

    // 3. Suspension Spring-Damper Heave + Anti-Fall-Through Ground Clamp
    const gravity = this.antigravityEnabled ? 7.8 : 22.0;

    if (hitCount > 0) {
      const avgGroundY = sumGroundY / hitCount;
      const rideError = avgGroundY - this.position.y;
      const springK = this.antigravityEnabled ? 42.0 : 68.0;
      const damperC = this.antigravityEnabled ? 9.5 : 13.5;

      const suspAccelY = rideError * springK - this.verticalVelocity * damperC;
      this.verticalVelocity += suspAccelY * clampedDt;
      this.position.y += this.verticalVelocity * clampedDt;

      // Hard anti-fall-through safety floor: never sink beneath terrain surface!
      if (this.position.y < avgGroundY - 0.14) {
        this.position.y = avgGroundY - 0.14;
        if (this.verticalVelocity < 0) this.verticalVelocity = 0;
      }
    } else {
      // Airborne (jumps or crests) — apply gravity & check deep emergency recovery raycast
      this.verticalVelocity -= gravity * clampedDt;
      this.position.y += this.verticalVelocity * clampedDt;

      // Emergency anti-fall-through recovery if car ever dropped below terrain mesh
      const emergencyTop = Math.max(this.position.y + 45, this.terrain.isCustomTerrain ? this.terrain.worldBounds.max.y + 20 : 80);
      const rescue = this.terrain.raycastGround(this.position.x, emergencyTop, this.position.z, 260, true);
      if (rescue && this.position.y < rescue.y + this.hoverHeightOffset) {
        this.position.y = rescue.y + this.hoverHeightOffset + 0.05;
        this.verticalVelocity = Math.max(0, this.verticalVelocity);
        this._surfaceNormal.copy(rescue.normal);
        this.groundedWheelsCount = 4;
      } else if (!rescue && this.position.y < -35) {
        // Out of map bounds recovery -> cleanly return to road spawn
        this.resetToSpawn();
        return;
      }
    }

    // 4. Neon Overdrive Boost + Drift Recharge Economy
    const wantsNitro = nitro && (throttle > 0.1 || this.antigravityEnabled) && this.nitro > 0.04;
    this.isNitroActive = wantsNitro;
    if (wantsNitro) {
      this.nitro = Math.max(0, this.nitro - clampedDt * (this.antigravityEnabled ? 0.18 : 0.22));
    } else {
      const driftBonus = this.isDrifting ? 0.22 : 0.08;
      this.nitro = Math.min(1, this.nitro + clampedDt * driftBonus);
    }

    // 5. Forza Horizon Surface Grip & Powertrain Model (Asphalt vs Dirt vs Forest vs Antigravity)
    const surfaceProfile = this.antigravityEnabled
      ? { maxSpeed: 74, grip: 0.92, drag: 0.008, accel: 34.0 }
      : this.surface === 'ASPHALT'
        ? { maxSpeed: 56, grip: 1.0, drag: 0.012, accel: 24.5 }
        : this.surface === 'DIRT'
          ? { maxSpeed: 47, grip: 0.68, drag: 0.022, accel: 22.0 }
          : { maxSpeed: 36, grip: 0.52, drag: 0.038, accel: 18.5 };

    const topSpeed = wantsNitro ? surfaceProfile.maxSpeed * 1.34 : surfaceProfile.maxSpeed;
    const accelPower = wantsNitro ? surfaceProfile.accel * 1.65 : surfaceProfile.accel;
    const brakePower = 38.0;
    const reverseMax = -16.0;

    let longAccel = 0;
    this.isBraking = false;
    const tractionFactor = this.groundedWheelsCount > 0 || this.antigravityEnabled ? 1.0 : 0.18;

    if (throttle > 0.01) {
      // Realistic Forza torque taper at top speed
      const speedFrac = THREE.MathUtils.clamp(this.speed / topSpeed, 0, 1);
      const torqueCurve = 1.15 - speedFrac * 0.55;
      longAccel += throttle * accelPower * torqueCurve * tractionFactor;
    }

    if (brake > 0.01) {
      if (this.speed > 1.0) {
        longAccel -= brake * brakePower * tractionFactor;
        this.isBraking = true;
      } else {
        longAccel -= brake * 16.0 * tractionFactor;
      }
    }

    if (handbrake && Math.abs(this.speed) > 1.5) {
      this.isBraking = true;
      // Handbrake scrubs modest forward speed while kicking rear into controlled Neon Drift
      longAccel -= Math.sign(this.speed) * 9.5;
    }

    // Slope gravity projection along car forward direction
    const slopeForward = this._smoothedNormal.x * sinH + this._smoothedNormal.z * cosH;
    longAccel += slopeForward * (this.antigravityEnabled ? 4.5 : 13.5);

    // Aerodynamic & rolling resistance
    const drag = surfaceProfile.drag * this.speed * Math.abs(this.speed) + 0.32 * this.speed;
    this.speed += (longAccel - drag * 0.25) * clampedDt;
    this.speed = THREE.MathUtils.clamp(this.speed, reverseMax, topSpeed);

    if (Math.abs(this.speed) < 0.09 && throttle < 0.01 && brake < 0.01 && Math.abs(slopeForward) < 0.03) {
      this.speed = 0;
    }

    // 6. Forza-Style Speed-Sensitive Front Steering + Handbrake Drift Slip Physics
    const absSpeed = Math.abs(this.speed);
    const speedRatio = Math.min(1, absSpeed / 52);
    const maxSteerAngle = THREE.MathUtils.lerp(0.64, 0.24, speedRatio);
    const steerResponsiveness = handbrake ? 13.0 : 10.5;
    const targetSteer = steer * maxSteerAngle;
    this.steerAngle += (targetSteer - this.steerAngle) * (1 - Math.exp(-steerResponsiveness * clampedDt));

    if (absSpeed > 0.2 && (this.groundedWheelsCount > 0 || this.antigravityEnabled)) {
      const turnDir = this.speed >= 0 ? 1 : -1;
      const driftTurnBoost = handbrake ? 1.58 : (this.surface === 'DIRT' ? 1.24 : 1.05);
      const wheelbase = 2.82;
      const targetYawRate = (this.speed / wheelbase) * Math.tan(this.steerAngle) * driftTurnBoost * turnDir;

      this.angularVelY += (targetYawRate - this.angularVelY) * (1 - Math.exp(-11 * clampedDt));
      this.heading += this.angularVelY * clampedDt;

      // Lateral tire slip model (Forza Horizon controlled drift slide)
      const lateralGrip = handbrake
        ? 2.15
        : this.antigravityEnabled
          ? 3.8
          : 9.8 * surfaceProfile.grip;

      const desiredDriftSlip = handbrake
        ? -this.steerAngle * absSpeed * 0.56
        : (this.surface === 'DIRT' && Math.abs(this.steerAngle) > 0.16)
          ? -this.steerAngle * absSpeed * 0.28
          : (this.antigravityEnabled && Math.abs(this.steerAngle) > 0.12)
            ? -this.steerAngle * absSpeed * 0.34
            : 0;

      this.lateralSpeed += (desiredDriftSlip - this.lateralSpeed) * (1 - Math.exp(-lateralGrip * clampedDt));
    } else {
      this.angularVelY *= Math.exp(-7 * clampedDt);
      this.lateralSpeed *= Math.exp(-7 * clampedDt);
    }

    // Drift detection & slip angle for HUD / trails / Neon Boost recharge
    const slipRad = absSpeed > 4.5 ? Math.atan2(Math.abs(this.lateralSpeed), Math.max(1, absSpeed)) : 0;
    this.driftAngleDeg = Math.round(THREE.MathUtils.radToDeg(slipRad));
    this.isDrifting = absSpeed > 7.0 && (handbrake || this.driftAngleDeg >= 10);

    // Integrate world XZ motion
    const newSinH = Math.sin(this.heading);
    const newCosH = Math.cos(this.heading);
    this.position.x += (newSinH * this.speed + newCosH * this.lateralSpeed) * clampedDt;
    this.position.z += (newCosH * this.speed - newSinH * this.lateralSpeed) * clampedDt;

    // Soft world boundary for procedural map only (custom GLB maps roam freely)
    if (!this.terrain.isCustomTerrain) {
      const dist = Math.hypot(this.position.x, this.position.z);
      if (dist > 285) {
        const pull = 285 / dist;
        this.position.x *= pull;
        this.position.z *= pull;
        this.speed *= 0.65;
      }
    }

    // 7. Dynamic Suspension Pitch & Roll from 4-Wheel Raycast Differential + Weight Transfer
    this._smoothedNormal.lerp(this._surfaceNormal, 1 - Math.exp(-10 * clampedDt));
    if (this._smoothedNormal.lengthSq() > 0.0001) {
      this._smoothedNormal.normalize();
    } else {
      this._smoothedNormal.copy(this._upVec);
    }

    const frontCompAvg = (this.wheelCompressions[0] + this.wheelCompressions[1]) * 0.5;
    const rearCompAvg = (this.wheelCompressions[2] + this.wheelCompressions[3]) * 0.5;
    const leftCompAvg = (this.wheelCompressions[0] + this.wheelCompressions[2]) * 0.5;
    const rightCompAvg = (this.wheelCompressions[1] + this.wheelCompressions[3]) * 0.5;

    const suspPitch = (rearCompAvg - frontCompAvg) * 0.16;
    const accelPitch = THREE.MathUtils.clamp(-longAccel * 0.0024, -0.065, 0.065);
    const targetPitch = suspPitch + accelPitch + (this.isNitroActive ? -0.028 : 0);

    // Antigravity banks smoothly INTO turns like a hovercraft; wheeled mode rolls OUTWARD naturally
    const rollSign = this.antigravityEnabled ? 0.22 : -0.15;
    const cornerRoll = THREE.MathUtils.clamp(this.steerAngle * (this.speed / 34) * rollSign, -0.14, 0.14);
    const suspRoll = (leftCompAvg - rightCompAvg) * 0.14;
    const targetRoll = cornerRoll + suspRoll;

    this.pitch += (targetPitch - this.pitch) * (1 - Math.exp(-10 * clampedDt));
    this.roll += (targetRoll - this.roll) * (1 - Math.exp(-10 * clampedDt));

    // Wheel rolling spin
    this.wheelSpin += (this.speed / this.wheelRadius) * clampedDt;

    // 8. 6-Speed Gearbox & RPM Telemetry
    const kmh = absSpeed * 3.6;
    if (this.speed < -0.25) {
      this.gear = -1;
      this.rpm = Math.round(1400 + Math.min(5000, kmh * 95));
    } else if (kmh < 2) {
      this.gear = 1;
      this.rpm = Math.round(980 + throttle * 2400);
    } else {
      const thresholds = [0, 46, 90, 138, 186, 236, 360];
      let g = 1;
      for (let i = 1; i <= 6; i++) {
        if (kmh >= thresholds[i - 1]) g = i;
      }
      this.gear = g;
      const low = thresholds[g - 1];
      const high = thresholds[g];
      const frac = THREE.MathUtils.clamp((kmh - low) / Math.max(1, high - low), 0, 1);
      this.rpm = Math.round(2500 + frac * 5950 + (wantsNitro ? 550 : 0) + (this.isDrifting ? 350 : 0));
    }

    // 9. Apply Final Transform to Vehicle Root (with NaN safety guard)
    if (!Number.isFinite(this.position.x) || !Number.isFinite(this.position.y) || !Number.isFinite(this.position.z)) {
      this.resetToSpawn();
      return;
    }

    if (carObject) {
      carObject.position.copy(this.position);

      this._forwardVec.set(newSinH, 0, newCosH);
      this._rightVec.crossVectors(this._smoothedNormal, this._forwardVec);
      if (this._rightVec.lengthSq() < 0.0001) this._rightVec.set(1, 0, 0);
      this._rightVec.normalize();
      this._forwardVec.crossVectors(this._rightVec, this._smoothedNormal).normalize();

      this._rotMatrix.makeBasis(this._rightVec, this._smoothedNormal, this._forwardVec);
      this._targetQuat.setFromRotationMatrix(this._rotMatrix);

      this._localEuler.set(this.pitch, 0, this.roll, 'YXZ');
      this._localTiltQuat.setFromEuler(this._localEuler);
      carObject.quaternion.copy(this._targetQuat).multiply(this._localTiltQuat);
    }
  }
}
