import * as THREE from 'three';
import { sampleProceduralHeight, sampleRoadInfo, getAsphaltPoint } from './proceduralFallback.js';

/**
 * Spatial-grid accelerated terrain collider for huge open-world GLB maps
 * (like the 123MB forest.dirt.map.with.road.glb) plus analytical procedural fallback.
 * Prevents falling through roads, ignores overhead tree foliage canopies, and classifies
 * Asphalt vs Dirt vs Offroad surface grip in real time.
 */
export class TerrainCollider {
  constructor() {
    this.isCustomTerrain = false;
    this.cellSize = 24;
    this.grid = new Map();
    this.groundMeshes = [];
    this.roadMeshes = [];
    this.worldBounds = new THREE.Box3();
    this.spawnPoint = new THREE.Vector3(0, 1, 0);
    this.spawnHeading = 0;

    // Pre-allocated scratch objects for zero-GC 60fps wheel raycasts
    this._raycaster = new THREE.Raycaster();
    this._rayOrigin = new THREE.Vector3();
    this._rayDown = new THREE.Vector3(0, -1, 0);
    this._scratchNormal = new THREE.Vector3(0, 1, 0);
    this._scratchCandidates = [];
    this._seenSet = new Set();
  }

  /**
   * Indexes a loaded forest road GLB into a 2D XZ spatial grid for fast 4-wheel raycasts
   * and locates a flat, unobstructed road spawn point.
   */
  buildFromCustomMap(mapRoot) {
    this.clear();
    if (!mapRoot) return;

    mapRoot.updateMatrixWorld(true);
    this.worldBounds.setFromObject(mapRoot);

    const allMeshes = [];
    const filteredGround = [];
    const detectedRoads = [];

    const foliageRegex = /(leaf|leaves|foliage|branch|canopy|needle|bush|fern|grass|weed|trunk|bark|pine|tree|cloud|sky|bird)/i;
    const roadRegex = /(road|asphalt|highway|street|track|lane|pavement|tarmac|path|dirt|trail|gravel|ground|terrain|landscape|floor|plane|earth|soil|mud)/i;

    mapRoot.traverse((obj) => {
      if (!obj.isMesh || !obj.geometry) return;
      const matName = Array.isArray(obj.material)
        ? obj.material.map((m) => m?.name || '').join(' ')
        : (obj.material?.name || '');
      const fullName = `${obj.name || ''} ${matName}`;

      const box = new THREE.Box3().setFromObject(obj);
      const size = new THREE.Vector3();
      box.getSize(size);
      const footprint = size.x * size.z;

      allMeshes.push({ mesh: obj, box, size, footprint, fullName });

      if (foliageRegex.test(fullName)) {
        return; // Skip tree canopies so wheel rays never snap onto treetops
      }

      const isExplicitRoadOrGround = roadRegex.test(fullName);
      const isLargeHorizontalSurface = footprint > 18 && size.y < Math.max(size.x, size.z) * 1.4;

      if (isExplicitRoadOrGround || isLargeHorizontalSurface) {
        filteredGround.push({ mesh: obj, box, fullName });
        if (/(road|asphalt|highway|tarmac|pavement|street|track|dirt|trail|path)/i.test(fullName)) {
          detectedRoads.push({ mesh: obj, box, fullName });
        }
      }
    });

    // Fallback: if mesh naming was generic and filter was too strict, index all meshes
    const selected = filteredGround.length > 0
      ? filteredGround
      : allMeshes.map((e) => ({ mesh: e.mesh, box: e.box, fullName: e.fullName }));

    this.groundMeshes = selected.map((e) => e.mesh);
    this.roadMeshes = detectedRoads.map((e) => e.mesh);

    // Populate 2D XZ spatial grid
    for (const entry of selected) {
      const minCX = Math.floor(entry.box.min.x / this.cellSize);
      const maxCX = Math.floor(entry.box.max.x / this.cellSize);
      const minCZ = Math.floor(entry.box.min.z / this.cellSize);
      const maxCZ = Math.floor(entry.box.max.z / this.cellSize);

      // Guard against overly gigantic single-mesh bounds generating huge key loops
      const spanX = maxCX - minCX;
      const spanZ = maxCZ - minCZ;
      const gridEntry = { mesh: entry.mesh, box: entry.box };
      if (spanX * spanZ > 2500) {
        this._addToCell('__GLOBAL__', gridEntry);
      } else {
        for (let cx = minCX; cx <= maxCX; cx++) {
          for (let cz = minCZ; cz <= maxCZ; cz++) {
            this._addToCell(`${cx},${cz}`, gridEntry);
          }
        }
      }
    }

    this.isCustomTerrain = this.groundMeshes.length > 0;
    this._computeSafeSpawnPoint();
  }

  clear() {
    this.isCustomTerrain = false;
    this.grid.clear();
    this.groundMeshes = [];
    this.roadMeshes = [];
    this.worldBounds.makeEmpty();
    const p0 = getAsphaltPoint(0.0);
    const p1 = getAsphaltPoint(0.005);
    this.spawnPoint.set(p0.x, sampleProceduralHeight(p0.x, p0.z) + 0.12, p0.z);
    this.spawnHeading = Math.atan2(p1.x - p0.x, p1.z - p0.z);
  }

  _addToCell(key, mesh) {
    let list = this.grid.get(key);
    if (!list) {
      list = [];
      this.grid.set(key, list);
    }
    list.push(mesh);
  }

  _getCandidates(x, z) {
    const cx = Math.floor(x / this.cellSize);
    const cz = Math.floor(z / this.cellSize);
    this._scratchCandidates.length = 0;
    this._seenSet.clear();

    const globals = this.grid.get('__GLOBAL__');
    if (globals) {
      for (let i = 0; i < globals.length; i++) {
        const item = globals[i];
        const b = item.box;
        if (x >= b.min.x - 1 && x <= b.max.x + 1 && z >= b.min.z - 1 && z <= b.max.z + 1) {
          this._seenSet.add(item.mesh);
          this._scratchCandidates.push(item.mesh);
        }
      }
    }

    for (let dx = -1; dx <= 1; dx++) {
      for (let dz = -1; dz <= 1; dz++) {
        const cell = this.grid.get(`${cx + dx},${cz + dz}`);
        if (!cell) continue;
        for (let i = 0; i < cell.length; i++) {
          const item = cell[i];
          if (this._seenSet.has(item.mesh)) continue;
          const b = item.box;
          if (x >= b.min.x - 1 && x <= b.max.x + 1 && z >= b.min.z - 1 && z <= b.max.z + 1) {
            this._seenSet.add(item.mesh);
            this._scratchCandidates.push(item.mesh);
          }
        }
      }
    }

    return this._scratchCandidates.length > 0 ? this._scratchCandidates : this.groundMeshes;
  }

  _classifyHitSurface(hit) {
    const obj = hit.object;
    const matName = Array.isArray(obj.material)
      ? obj.material.map((m) => m?.name || '').join(' ')
      : (obj.material?.name || '');
    const tag = `${obj.name || ''} ${matName}`.toLowerCase();

    if (tag.includes('asphalt') || tag.includes('tarmac') || tag.includes('road') || tag.includes('highway') || tag.includes('pavement')) {
      return 'ASPHALT';
    }
    if (tag.includes('dirt') || tag.includes('gravel') || tag.includes('trail') || tag.includes('mud') || tag.includes('sand') || tag.includes('path')) {
      return 'DIRT';
    }
    return 'FOREST';
  }

  /**
   * Probes a grid around the road/terrain center to find a flat, valid asphalt or dirt road spot.
   */
  _computeSafeSpawnPoint() {
    const center = new THREE.Vector3();
    this.worldBounds.getCenter(center);
    const topY = this.worldBounds.max.y + 40;

    // Prefer road mesh bounding box center if explicit road meshes exist
    if (this.roadMeshes.length > 0) {
      const roadBox = new THREE.Box3();
      for (const rm of this.roadMeshes) roadBox.expandByObject(rm);
      roadBox.getCenter(center);
    }

    let bestHit = null;
    let bestScore = -Infinity;

    const searchRadii = [0, 6, 14, 24, 38, 56];
    for (const r of searchRadii) {
      const steps = r === 0 ? 1 : 8;
      for (let i = 0; i < steps; i++) {
        const a = (i / steps) * Math.PI * 2;
        const px = center.x + Math.cos(a) * r;
        const pz = center.z + Math.sin(a) * r;
        const sample = this.raycastGround(px, topY, pz, topY - this.worldBounds.min.y + 60, true);
        if (!sample) continue;

        // Score favors asphalt > dirt > forest, flat normal, and proximity to center
        const surfBonus = sample.surface === 'ASPHALT' ? 120 : sample.surface === 'DIRT' ? 80 : 20;
        const flatBonus = sample.normal.y * 50;
        const score = surfBonus + flatBonus - r * 0.4;
        if (score > bestScore) {
          bestScore = score;
          bestHit = { x: px, y: sample.y, z: pz };
        }
      }
      if (bestScore > 140) break;
    }

    if (bestHit) {
      this.spawnPoint.set(bestHit.x, bestHit.y + 0.35, bestHit.z);
    } else {
      this.spawnPoint.set(center.x, this.worldBounds.min.y + 2.0, center.z);
    }
    this.spawnHeading = 0;
  }

  /**
   * Casts a downward ray for a single wheel or recovery probe.
   * Returns { y, distance, normal, surface } or null if no ground within maxDist.
   */
  raycastGround(x, startY, z, maxDist = 6.0, preferLowest = false) {
    if (!this.isCustomTerrain) {
      const roadInfo = sampleRoadInfo(x, z);
      const lift = roadInfo.surface === 'ASPHALT' ? 0.08 : 0.0;
      const groundY = sampleProceduralHeight(x, z) + lift;
      const dist = startY - groundY;
      if (dist < -1.5 || dist > maxDist) return null;

      const eps = 0.65;
      const hL = sampleProceduralHeight(x - eps, z);
      const hR = sampleProceduralHeight(x + eps, z);
      const hD = sampleProceduralHeight(x, z - eps);
      const hU = sampleProceduralHeight(x, z + eps);
      this._scratchNormal.set(hL - hR, 2 * eps, hD - hU).normalize();

      return {
        y: groundY,
        distance: Math.max(0, dist),
        normal: this._scratchNormal.clone(),
        surface: roadInfo.surface,
      };
    }

    const candidates = this._getCandidates(x, z);
    if (candidates.length === 0) return null;

    this._rayOrigin.set(x, startY, z);
    this._raycaster.set(this._rayOrigin, this._rayDown);
    this._raycaster.near = 0.0;
    this._raycaster.far = maxDist;

    const hits = this._raycaster.intersectObjects(candidates, false);
    if (hits.length === 0) return null;

    // Filter to upward-facing driveable faces (dot(normal, up) > 0.35)
    let chosen = null;
    for (let i = 0; i < hits.length; i++) {
      const h = hits[i];
      const n = h.face
        ? h.face.normal.clone().transformDirection(h.object.matrixWorld).normalize()
        : new THREE.Vector3(0, 1, 0);
      if (n.y < 0.35) continue;

      if (!chosen) {
        chosen = { hit: h, normal: n };
        if (!preferLowest) break;
      } else if (preferLowest && h.point.y < chosen.hit.point.y + 1.0) {
        // When spawning from above, prefer lower road deck underneath overhead tree limbs
        chosen = { hit: h, normal: n };
      }
    }

    if (!chosen) {
      const h = hits[0];
      chosen = { hit: h, normal: new THREE.Vector3(0, 1, 0) };
    }

    return {
      y: chosen.hit.point.y,
      distance: chosen.hit.distance,
      normal: chosen.normal,
      surface: this._classifyHitSurface(chosen.hit),
    };
  }
}
