import * as THREE from 'three';

/**
 * Manages Antigravity plasma underglow, Neon Drift speed ribbon trails behind rear wheels/tail,
 * and pooled rear tire drift sparks / dirt plumes with zero per-frame allocations.
 */
export class NeonOverdriveEffects {
  constructor(scene) {
    this.scene = scene;
    this.trailLength = 26;

    // 1. Dynamic Neon Underglow PointLight + Radial Hover Halo attached to car
    this.underglowLight = new THREE.PointLight('#00F0FF', 3.5, 11.5, 1.6);
    this.underglowLight.position.set(0, 0.32, 0);

    const haloCanvas = document.createElement('canvas');
    haloCanvas.width = 128;
    haloCanvas.height = 128;
    const hCtx = haloCanvas.getContext('2d');
    const grad = hCtx.createRadialGradient(64, 64, 8, 64, 64, 62);
    grad.addColorStop(0.0, 'rgba(255,255,255,0.95)');
    grad.addColorStop(0.35, 'rgba(0,240,255,0.58)');
    grad.addColorStop(0.7, 'rgba(0,180,255,0.18)');
    grad.addColorStop(1.0, 'rgba(0,0,0,0.0)');
    hCtx.fillStyle = grad;
    hCtx.fillRect(0, 0, 128, 128);

    this.haloTex = new THREE.CanvasTexture(haloCanvas);
    this.underglowMat = new THREE.MeshBasicMaterial({
      map: this.haloTex,
      color: new THREE.Color('#00F0FF'),
      transparent: true,
      opacity: 0.55,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
      toneMapped: false,
    });
    this.underglowPlane = new THREE.Mesh(new THREE.PlaneGeometry(3.5, 6.2), this.underglowMat);
    this.underglowPlane.rotation.x = -Math.PI / 2;
    this.underglowPlane.position.set(0, 0.08, 0);

    this.carGlowGroup = new THREE.Group();
    this.carGlowGroup.add(this.underglowLight, this.underglowPlane);

    // 2. Dual 3D Speed / Neon Drift Ribbon Trails in World Space
    this.trails = [
      this._createRibbonTrail('#00F0FF'),
      this._createRibbonTrail('#00F0FF'),
    ];
    for (const t of this.trails) {
      scene.add(t.mesh);
    }

    // 3. Lightweight Pooled Tire Drift Sparks / Dirt Plume Particle System
    this.particleCount = 110;
    this.pPos = new Float32Array(this.particleCount * 3);
    this.pCol = new Float32Array(this.particleCount * 3);
    this.pVel = Array.from({ length: this.particleCount }, () => new THREE.Vector3());
    this.pLife = new Float32Array(this.particleCount);
    this.pCursor = 0;

    const pGeo = new THREE.BufferGeometry();
    pGeo.setAttribute('position', new THREE.BufferAttribute(this.pPos, 3));
    pGeo.setAttribute('color', new THREE.BufferAttribute(this.pCol, 3));
    const pMat = new THREE.PointsMaterial({
      size: 0.36,
      vertexColors: true,
      transparent: true,
      opacity: 0.82,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    });
    this.particles = new THREE.Points(pGeo, pMat);
    this.particles.frustumCulled = false;
    scene.add(this.particles);

    // Scratch objects
    this._leftWorld = new THREE.Vector3();
    this._rightWorld = new THREE.Vector3();
    this._sideVec = new THREE.Vector3();
    this._colCyan = new THREE.Color('#00F0FF');
    this._colAmber = new THREE.Color('#FF5E1A');
    this._colMagenta = new THREE.Color('#C84BFF');
    this._colDirt = new THREE.Color('#B58A5B');
    this._targetCol = new THREE.Color('#00F0FF');
  }

  attachToCar(carContainer) {
    if (this.carGlowGroup.parent) {
      this.carGlowGroup.parent.remove(this.carGlowGroup);
    }
    carContainer.add(this.carGlowGroup);
    this.resetTrails(carContainer.position);
  }

  _createRibbonTrail(hexColor) {
    const N = this.trailLength;
    const positions = new Float32Array(N * 2 * 3);
    const colors = new Float32Array(N * 2 * 3);
    const indices = [];
    for (let i = 0; i < N - 1; i++) {
      const a = i * 2;
      const b = a + 1;
      const c = a + 2;
      const d = a + 3;
      indices.push(a, b, c, b, d, c);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    geo.setIndex(indices);

    const mat = new THREE.MeshBasicMaterial({
      vertexColors: true,
      transparent: true,
      opacity: 0.78,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
      toneMapped: false,
    });

    const mesh = new THREE.Mesh(geo, mat);
    mesh.frustumCulled = false;

    const history = Array.from({ length: N }, () => ({
      pos: new THREE.Vector3(),
      right: new THREE.Vector3(1, 0, 0),
      intensity: 0,
    }));

    return { mesh, geo, mat, positions, colors, history, baseColor: new THREE.Color(hexColor) };
  }

  resetTrails(originPos) {
    for (const trail of this.trails) {
      for (let i = 0; i < trail.history.length; i++) {
        trail.history[i].pos.copy(originPos);
        trail.history[i].intensity = 0;
      }
      trail.positions.fill(0);
      trail.colors.fill(0);
      trail.geo.attributes.position.needsUpdate = true;
      trail.geo.attributes.color.needsUpdate = true;
    }
    this.pLife.fill(0);
  }

  _spawnParticle(worldPos, vx, vy, vz, color) {
    const idx = this.pCursor;
    this.pCursor = (this.pCursor + 1) % this.particleCount;
    this.pPos[idx * 3] = worldPos.x;
    this.pPos[idx * 3 + 1] = worldPos.y;
    this.pPos[idx * 3 + 2] = worldPos.z;
    this.pVel[idx].set(vx, vy, vz);
    this.pLife[idx] = 0.55 + Math.random() * 0.35;
    this.pCol[idx * 3] = color.r;
    this.pCol[idx * 3 + 1] = color.g;
    this.pCol[idx * 3 + 2] = color.b;
  }

  update(dt, carContainer, physicsState) {
    const {
      speed,
      isDrifting,
      isNitroActive,
      antigravityEnabled,
      surface,
      hoverHeightOffset,
    } = physicsState;

    const absSpeed = Math.abs(speed);

    // 1. Dynamic Neon Underglow Color & Intensity
    if (antigravityEnabled && isNitroActive) {
      this._targetCol.copy(this._colMagenta);
    } else if (isNitroActive) {
      this._targetCol.copy(this._colAmber);
    } else if (antigravityEnabled) {
      this._targetCol.copy(this._colMagenta).lerp(this._colCyan, 0.55);
    } else if (isDrifting) {
      this._targetCol.copy(this._colAmber).lerp(this._colCyan, 0.35);
    } else {
      this._targetCol.copy(this._colCyan);
    }

    this.underglowLight.color.lerp(this._targetCol, 1 - Math.exp(-10 * dt));
    this.underglowMat.color.copy(this.underglowLight.color);

    const pulse = 0.92 + Math.sin(performance.now() * 0.012) * 0.08;
    const baseIntensity = antigravityEnabled ? 9.5 : isNitroActive ? 8.2 : isDrifting ? 6.2 : 3.4;
    this.underglowLight.intensity = baseIntensity * pulse;
    this.underglowMat.opacity = antigravityEnabled ? 0.85 : isNitroActive ? 0.78 : isDrifting ? 0.68 : 0.42;
    this.underglowPlane.position.y = Math.max(0.06, 0.1 - hoverHeightOffset * 0.65);

    // 2. Update Dual Rear Neon Speed Ribbon Trails
    carContainer.updateMatrixWorld(true);
    this._leftWorld.set(-0.92, antigravityEnabled ? 0.52 : 0.62, -2.25).applyMatrix4(carContainer.matrixWorld);
    this._rightWorld.set(0.92, antigravityEnabled ? 0.52 : 0.62, -2.25).applyMatrix4(carContainer.matrixWorld);
    this._sideVec.set(1, 0, 0).applyQuaternion(carContainer.quaternion).normalize();

    const trailIntensity = (isNitroActive || antigravityEnabled)
      ? 1.0
      : isDrifting && absSpeed > 8
        ? 0.85
        : absSpeed > 26
          ? THREE.MathUtils.clamp((absSpeed - 26) / 26, 0, 0.65)
          : 0.0;

    const emitters = [this._leftWorld, this._rightWorld];
    const ribbonHalfWidth = isNitroActive ? 0.24 : antigravityEnabled ? 0.20 : 0.13;

    for (let tIdx = 0; tIdx < 2; tIdx++) {
      const trail = this.trails[tIdx];
      const hist = trail.history;

      // Shift history backwards
      for (let i = hist.length - 1; i > 0; i--) {
        hist[i].pos.copy(hist[i - 1].pos);
        hist[i].right.copy(hist[i - 1].right);
        hist[i].intensity = hist[i - 1].intensity * 0.92;
      }
      hist[0].pos.copy(emitters[tIdx]);
      hist[0].right.copy(this._sideVec);
      hist[0].intensity = trailIntensity;

      const posArr = trail.positions;
      const colArr = trail.colors;
      const rCol = this.underglowLight.color;

      for (let i = 0; i < hist.length; i++) {
        const frac = 1 - i / (hist.length - 1);
        const w = ribbonHalfWidth * frac * (0.35 + hist[i].intensity * 0.65);
        const p = hist[i].pos;
        const rv = hist[i].right;

        const v0 = i * 6;
        posArr[v0] = p.x - rv.x * w;
        posArr[v0 + 1] = p.y - rv.y * w;
        posArr[v0 + 2] = p.z - rv.z * w;
        posArr[v0 + 3] = p.x + rv.x * w;
        posArr[v0 + 4] = p.y + rv.y * w;
        posArr[v0 + 5] = p.z + rv.z * w;

        const glow = frac * frac * hist[i].intensity * 2.2;
        colArr[v0] = rCol.r * glow;
        colArr[v0 + 1] = rCol.g * glow;
        colArr[v0 + 2] = rCol.b * glow;
        colArr[v0 + 3] = rCol.r * glow;
        colArr[v0 + 4] = rCol.g * glow;
        colArr[v0 + 5] = rCol.b * glow;
      }
      trail.geo.attributes.position.needsUpdate = true;
      trail.geo.attributes.color.needsUpdate = true;
    }

    // 3. Emit Drift Sparks / Dirt Plumes / Antigrav Plasma Motes
    const shouldEmit = (isDrifting && absSpeed > 6) || isNitroActive || (surface === 'DIRT' && absSpeed > 14) || antigravityEnabled;
    if (shouldEmit) {
      const pColor = antigravityEnabled
        ? this._colMagenta
        : isNitroActive
          ? this._colAmber
          : surface === 'DIRT'
            ? this._colDirt
            : this._colCyan;

      const emitCount = isNitroActive || isDrifting ? 3 : 1;
      for (let e = 0; e < emitCount; e++) {
        const emitter = e % 2 === 0 ? this._leftWorld : this._rightWorld;
        this._spawnParticle(
          emitter,
          (Math.random() - 0.5) * 3.5,
          0.9 + Math.random() * 2.2,
          (Math.random() - 0.5) * 3.5,
          pColor
        );
      }
    }

    // Integrate particles
    for (let i = 0; i < this.particleCount; i++) {
      if (this.pLife[i] <= 0) {
        this.pPos[i * 3 + 1] = -9999;
        continue;
      }
      this.pLife[i] -= dt;
      this.pPos[i * 3] += this.pVel[i].x * dt;
      this.pPos[i * 3 + 1] += this.pVel[i].y * dt;
      this.pPos[i * 3 + 2] += this.pVel[i].z * dt;
      this.pVel[i].y -= (antigravityEnabled ? 0.8 : 4.2) * dt;
    }
    this.particles.geometry.attributes.position.needsUpdate = true;
    this.particles.geometry.attributes.color.needsUpdate = true;
  }

  dispose() {
    this.haloTex.dispose();
    this.underglowMat.dispose();
    for (const t of this.trails) {
      t.geo.dispose();
      t.mat.dispose();
      this.scene.remove(t.mesh);
    }
    this.particles.geometry.dispose();
    this.particles.material.dispose();
    this.scene.remove(this.particles);
  }
}
