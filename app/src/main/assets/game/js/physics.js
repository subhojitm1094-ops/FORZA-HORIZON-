import * as THREE from 'three';
import { sampleProceduralHeight, sampleRoadInfo, getAsphaltPoint } from './proceduralFallback.js';

export class VehiclePhysics {
  constructor() {
    this.position = new THREE.Vector3();
    this.heading = 0; // Radians around Y axis (+Z forward when 0)
    this.speed = 0;   // m/s (forward positive, reverse negative)
    this.lateralVelocity = 0;
    this.steerAngle = 0;
    this.wheelSpin = 0;

    this.pitch = 0;
    this.roll = 0;
    this.nitro = 1.0; // 0..1
    this.gear = 1;
    this.rpm = 1100;
    this.surface = 'ASPHALT';
    this.isBraking = false;
    this.isNitroActive = false;

    this.customTerrainMeshes = [];
    this.useCustomTerrain = false;

    // Pre-allocated scratch objects to eliminate GC allocations inside 60fps loop
    this._raycaster = new THREE.Raycaster();
    this._rayOrigin = new THREE.Vector3();
    this._rayDown = new THREE.Vector3(0, -1, 0);
    this._upVec = new THREE.Vector3(0, 1, 0);
    this._surfaceNormal = new THREE.Vector3(0, 1, 0);
    this._smoothedNormal = new THREE.Vector3(0, 1, 0);
    this._forwardVec = new THREE.Vector3();
    this._rightVec = new THREE.Vector3();
    this._rotMatrix = new THREE.Matrix4();
    this._targetQuat = new THREE.Quaternion();
    this._localTiltQuat = new THREE.Quaternion();
    this._localEuler = new THREE.Euler(0, 0, 0, 'YXZ');

    this.resetToSpawn(false);
  }

  setCustomTerrainRoot(mapRoot) {
    this.customTerrainMeshes = [];
    if (mapRoot) {
      mapRoot.traverse((obj) => {
        if (obj.isMesh) this.customTerrainMeshes.push(obj);
      });
    }
    this.useCustomTerrain = this.customTerrainMeshes.length > 0;
    this.resetToSpawn(this.useCustomTerrain);
  }

  resetToSpawn(isCustomMap = this.useCustomTerrain) {
    this.speed = 0;
    this.lateralVelocity = 0;
    this.steerAngle = 0;
    this.pitch = 0;
    this.roll = 0;
    this.nitro = 1.0;

    if (isCustomMap) {
      // Spawn near origin above custom GLB terrain and raycast down onto the road
      const hit = this._probeCustomGround(0, 0, 120);
      this.position.set(0, hit ? hit.y : 0.2, 0);
      this.heading = 0;
    } else {
      // Spawn cleanly on the wet asphalt highway heading into a scenic redwood bend
      const p0 = getAsphaltPoint(0.0);
      const p1 = getAsphaltPoint(0.005);
      const y = sampleProceduralHeight(p0.x, p0.z) + 0.08;
      this.position.set(p0.x, y, p0.z);
      this.heading = Math.atan2(p1.x - p0.x, p1.z - p0.z);
    }
    this._smoothedNormal.set(0, 1, 0);
  }

  _probeCustomGround(x, z, startY = this.position.y + 8) {
    if (!this.useCustomTerrain || this.customTerrainMeshes.length === 0) return null;
    this._rayOrigin.set(x, startY, z);
    this._raycaster.set(this._rayOrigin, this._rayDown);
    this._raycaster.far = 260;
    const hits = this._raycaster.intersectObjects(this.customTerrainMeshes, false);
    if (hits.length > 0) {
      const hit = hits[0];
      const n = hit.face ? hit.face.normal.clone().transformDirection(hit.object.matrixWorld).normalize() : this._upVec;
      const matName = (hit.object.name || '').toLowerCase();
      const surface = matName.includes('dirt') || matName.includes('gravel')
        ? 'DIRT'
        : matName.includes('road') || matName.includes('asphalt')
          ? 'ASPHALT'
          : 'FOREST';
      return { y: hit.point.y, normal: n, surface };
    }
    return null;
  }

  step(dt, controls, carObject) {
    const clampedDt = Math.min(dt, 0.05);
    const { throttle, brake, steer, handbrake, nitro } = controls;

    // Nitro Overdrive recharge & drain
    const wantsNitro = nitro && throttle > 0.1 && this.nitro > 0.05;
    this.isNitroActive = wantsNitro;
    if (wantsNitro) {
      this.nitro = Math.max(0, this.nitro - clampedDt * 0.24);
    } else {
      this.nitro = Math.min(1, this.nitro + clampedDt * 0.09);
    }

    // Surface grip & drag tuning
    const isOffroad = this.surface === 'FOREST';
    const isDirt = this.surface === 'DIRT';
    const maxSpeed = (wantsNitro ? 68 : 50) * (isOffroad ? 0.62 : isDirt ? 0.84 : 1.0); // ~180–245 km/h
    const accelPower = wantsNitro ? 34.0 : 21.5;
    const brakePower = 34.0;
    const reverseMax = -14.0;

    let longAccel = 0;
    this.isBraking = false;

    if (throttle > 0.01) {
      longAccel += throttle * accelPower;
    }
    if (brake > 0.01) {
      if (this.speed > 0.8) {
        longAccel -= brake * brakePower;
        this.isBraking = true;
      } else {
        longAccel -= brake * 14.0; // Reverse gear
      }
    }
    if (handbrake) {
      this.isBraking = true;
      longAccel -= Math.sign(this.speed) * 18.0;
    }

    // Aerodynamic + rolling drag
    const drag = (isOffroad ? 0.045 : isDirt ? 0.024 : 0.014) * this.speed * Math.abs(this.speed) + 0.35 * this.speed;
    this.speed += (longAccel - drag * 0.25) * clampedDt;
    this.speed = THREE.MathUtils.clamp(this.speed, reverseMax, maxSpeed);

    if (Math.abs(this.speed) < 0.08 && throttle < 0.01 && brake < 0.01) {
      this.speed = 0;
    }

    // Smooth speed-sensitive steering
    const speedRatio = Math.min(1, Math.abs(this.speed) / 48);
    const maxSteer = THREE.MathUtils.lerp(0.62, 0.24, speedRatio);
    const targetSteer = steer * maxSteer;
    this.steerAngle += (targetSteer - this.steerAngle) * (1 - Math.exp(-10 * clampedDt));

    // Heading & drift slip angle
    if (Math.abs(this.speed) > 0.15) {
      const turnDir = this.speed >= 0 ? 1 : -1;
      const driftBoost = handbrake ? 1.55 : isDirt ? 1.22 : 1.0;
      const yawRate = (this.speed / 3.1) * Math.tan(this.steerAngle) * driftBoost;
      this.heading += yawRate * clampedDt * turnDir;

      // Subtle tail drift slide during handbrake or dirt cornering
      const grip = handbrake ? 2.4 : isDirt ? 5.2 : 9.5;
      const targetSlip = handbrake ? -this.steerAngle * Math.abs(this.speed) * 0.42 : 0;
      this.lateralVelocity += (targetSlip - this.lateralVelocity) * (1 - Math.exp(-grip * clampedDt));
    } else {
      this.lateralVelocity *= Math.exp(-8 * clampedDt);
    }

    // Integrate world XZ displacement
    const sinH = Math.sin(this.heading);
    const cosH = Math.cos(this.heading);
    this.position.x += (sinH * this.speed + cosH * this.lateralVelocity) * clampedDt;
    this.position.z += (cosH * this.speed - sinH * this.lateralVelocity) * clampedDt;

    // Keep within procedural map boundary if procedural
    if (!this.useCustomTerrain) {
      const dist = Math.hypot(this.position.x, this.position.z);
      if (dist > 285) {
        const pull = 285 / dist;
        this.position.x *= pull;
        this.position.z *= pull;
        this.speed *= 0.6;
      }
    }

    // Terrain height & surface normal alignment
    if (this.useCustomTerrain) {
      const hit = this._probeCustomGround(this.position.x, this.position.z);
      if (hit) {
        this.position.y += (hit.y - this.position.y) * (1 - Math.exp(-18 * clampedDt));
        this._surfaceNormal.copy(hit.normal);
        this.surface = hit.surface;
      }
    } else {
      const x = this.position.x;
      const z = this.position.z;
      const roadInfo = sampleRoadInfo(x, z);
      this.surface = roadInfo.surface;
      const roadLift = roadInfo.surface === 'ASPHALT' ? 0.08 : 0.0;
      const groundY = sampleProceduralHeight(x, z) + roadLift;
      this.position.y = groundY;

      // Finite-difference terrain normal
      const eps = 0.8;
      const hL = sampleProceduralHeight(x - eps, z);
      const hR = sampleProceduralHeight(x + eps, z);
      const hD = sampleProceduralHeight(x, z - eps);
      const hU = sampleProceduralHeight(x, z + eps);
      this._surfaceNormal.set(hL - hR, 2 * eps, hD - hU).normalize();
    }

    this._smoothedNormal.lerp(this._surfaceNormal, 1 - Math.exp(-10 * clampedDt)).normalize();

    // Dynamic chassis pitch (squat/dive) & cornering body roll
    const targetPitch = THREE.MathUtils.clamp(-longAccel * 0.0022, -0.055, 0.055);
    const targetRoll = THREE.MathUtils.clamp(-this.steerAngle * (this.speed / 36) * 0.14, -0.09, 0.09);
    this.pitch += (targetPitch - this.pitch) * (1 - Math.exp(-9 * clampedDt));
    this.roll += (targetRoll - this.roll) * (1 - Math.exp(-9 * clampedDt));

    // Wheel rotation
    this.wheelSpin += (this.speed / 0.4) * clampedDt;

    // Simulate realistic 6-speed gearbox + RPM telemetry
    const kmh = Math.abs(this.speed) * 3.6;
    if (this.speed < -0.2) {
      this.gear = -1; // Reverse
      this.rpm = 1400 + Math.min(4800, kmh * 90);
    } else if (kmh < 2) {
      this.gear = 1;
      this.rpm = 950 + throttle * 2200;
    } else {
      const thresholds = [0, 42, 82, 124, 168, 212, 320];
      let g = 1;
      for (let i = 1; i <= 6; i++) {
        if (kmh >= thresholds[i - 1]) g = i;
      }
      this.gear = g;
      const low = thresholds[g - 1];
      const high = thresholds[g];
      const frac = THREE.MathUtils.clamp((kmh - low) / Math.max(1, high - low), 0, 1);
      this.rpm = Math.round(2400 + frac * 5900 + (wantsNitro ? 450 : 0));
    }

    // Apply transform onto carRoot
    if (carObject) {
      carObject.position.copy(this.position);

      // Align chassis frame to terrain normal & heading
      this._forwardVec.set(sinH, 0, cosH);
      this._rightVec.crossVectors(this._smoothedNormal, this._forwardVec).normalize();
      this._forwardVec.crossVectors(this._rightVec, this._smoothedNormal).normalize();

      this._rotMatrix.makeBasis(this._rightVec, this._smoothedNormal, this._forwardVec);
      this._targetQuat.setFromRotationMatrix(this._rotMatrix);

      this._localEuler.set(this.pitch, 0, this.roll, 'YXZ');
      this._localTiltQuat.setFromEuler(this._localEuler);
      carObject.quaternion.copy(this._targetQuat).multiply(this._localTiltQuat);
    }
  }
}
