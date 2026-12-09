import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { groundHeightAt } from '../simulation/terrain';
import { TargetInfo } from '../simulation/types';
import { milsToRad } from '../simulation/units';

export interface VegetationHandle {
  group: THREE.Group;
  updateWind: (elapsedSec: number, windSpeedMs: number, windDirMils: number) => void;
  setFlirMode: (enabled: boolean) => void;
  dispose: () => void;
}

function createRng(seedInit: number) {
  let seed = seedInit;
  return () => {
    seed = (seed * 1664525 + 1013904223) % 4294967296;
    return seed / 4294967296;
  };
}

/**
 * Computes berm elevation outside the pit rim so grass & scrub hug the outer berm slope naturally.
 */
function terrainOrBermOuterY(x: number, z: number): number {
  const gY = groundHeightAt(x, z);
  const r = Math.hypot(x, z);
  if (r > 4.4 && r < 5.65) {
    const ang = Math.atan2(x, z);
    if (Math.abs(ang) > 0.62) {
      const t = (r - 3.65) / (5.65 - 3.65);
      const lift = Math.max(0, 0.56 * Math.cos((t * Math.PI) / 2));
      return gY + lift * 0.92;
    }
  }
  return gY;
}

/**
 * Builds a 9-blade curved, tapered grass tuft geometry with dark-root to sunlit-tip vertex colors.
 */
function buildGrassTuftGeometry(): THREE.BufferGeometry {
  const blades = 9;
  const segments = 3;
  const positions: number[] = [];
  const normals: number[] = [];
  const colors: number[] = [];
  const indices: number[] = [];

  const rand = createRng(1337);
  let vertOffset = 0;

  for (let b = 0; b < blades; b++) {
    const angle = (b / blades) * Math.PI * 2 + (rand() - 0.5) * 0.45;
    const radialOffset = 0.04 + rand() * 0.16;
    const ox = Math.cos(angle) * radialOffset;
    const oz = Math.sin(angle) * radialOffset;
    const bladeH = 0.34 + rand() * 0.32;
    const baseW = 0.048 + rand() * 0.022;
    const lean = 0.1 + rand() * 0.18;

    const dirX = Math.cos(angle);
    const dirZ = Math.sin(angle);
    // Blade tangent perpendicular to lean
    const tanX = -dirZ;
    const tanZ = dirX;

    for (let s = 0; s <= segments; s++) {
      const t = s / segments;
      const w = baseW * (1 - t * 0.94);
      const bend = t * t * lean;
      const cx = ox + dirX * bend;
      const cz = oz + dirZ * bend;
      const cy = t * bladeH;

      // Root darker, tip brighter for baked ambient occlusion
      const shade = 0.36 + 0.64 * Math.pow(t, 0.8);
      const rCol = shade * 0.94;
      const gCol = shade * 1.04;
      const bCol = shade * 0.78;

      if (s === segments) {
        // Pointed tip vertex
        positions.push(cx, cy, cz);
        normals.push(dirX * 0.25, 0.95, dirZ * 0.25);
        colors.push(rCol, gCol, bCol);
      } else {
        positions.push(cx - tanX * w, cy, cz - tanZ * w);
        normals.push(dirX * 0.35, 0.9, dirZ * 0.35);
        colors.push(rCol, gCol, bCol);

        positions.push(cx + tanX * w, cy, cz + tanZ * w);
        normals.push(dirX * 0.35, 0.9, dirZ * 0.35);
        colors.push(rCol, gCol, bCol);
      }
    }

    for (let s = 0; s < segments - 1; s++) {
      const row0 = vertOffset + s * 2;
      const row1 = vertOffset + (s + 1) * 2;
      indices.push(row0, row0 + 1, row1);
      indices.push(row0 + 1, row1 + 1, row1);
    }
    const lastRow = vertOffset + (segments - 1) * 2;
    const tip = vertOffset + segments * 2;
    indices.push(lastRow, lastRow + 1, tip);

    vertOffset += segments * 2 + 1;
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geo.setIndex(indices);
  return geo;
}

/**
 * Builds taller dry golden steppe stalks / wild meadow weeds.
 */
function buildDryStalkClusterGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const rand = createRng(9042);

  for (let i = 0; i < 5; i++) {
    const angle = (i / 5) * Math.PI * 2 + rand() * 0.5;
    const h = 0.48 + rand() * 0.36;
    const lean = 0.08 + rand() * 0.14;
    const stalk = new THREE.CylinderGeometry(0.005, 0.012, h, 4);
    stalk.translate(0, h * 0.5, 0);
    stalk.rotateZ(lean);
    stalk.rotateY(angle);
    stalk.translate(Math.cos(angle) * 0.04, 0, Math.sin(angle) * 0.04);
    parts.push(stalk);

    const head = new THREE.ConeGeometry(0.018, 0.11, 5);
    head.translate(0, h + 0.04, 0);
    head.rotateZ(lean * 1.15);
    head.rotateY(angle);
    head.translate(Math.cos(angle) * 0.04, 0, Math.sin(angle) * 0.04);
    parts.push(head);
  }

  const merged = mergeGeometries(parts, false);
  parts.forEach((p) => p.dispose());
  return merged;
}

/**
 * Perturbs vertices deterministically to make organic foliage lobes and boulders.
 */
function perturbGeometry(
  geo: THREE.BufferGeometry,
  amount: number,
  seedInit: number
): THREE.BufferGeometry {
  const rand = createRng(seedInit);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const n = 1 + (rand() - 0.5) * amount;
    pos.setXYZ(i, x * n, y * (1 + (rand() - 0.5) * amount * 0.7), z * n);
  }
  geo.computeVertexNormals();
  return geo;
}

function buildPineTrunkGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];

  // Tapered main trunk with subtle flare
  const main = new THREE.CylinderGeometry(0.11, 0.32, 6.2, 8);
  main.translate(0, 3.1, 0);
  parts.push(main);

  // 3 upper diverging branches
  const branchSpecs = [
    { y: 3.6, rx: 0.55, ry: 0.4, len: 1.5 },
    { y: 4.3, rx: 0.62, ry: 2.5, len: 1.35 },
    { y: 4.9, rx: 0.5, ry: 4.6, len: 1.15 },
  ];
  for (const b of branchSpecs) {
    const br = new THREE.CylinderGeometry(0.035, 0.075, b.len, 6);
    br.translate(0, b.len * 0.5, 0);
    br.rotateX(b.rx);
    br.rotateY(b.ry);
    br.translate(0, b.y, 0);
    parts.push(br);
  }

  const merged = mergeGeometries(parts, false);
  parts.forEach((p) => p.dispose());
  return merged;
}

function buildPineCrownGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const tiers = [
    { x: 0.25, y: 4.2, z: -0.15, rx: 2.15, ry: 1.05, rz: 2.05, seed: 101 },
    { x: -0.22, y: 5.3, z: 0.22, rx: 1.8, ry: 1.0, rz: 1.75, seed: 202 },
    { x: 0.12, y: 6.35, z: 0.08, rx: 1.38, ry: 0.94, rz: 1.35, seed: 303 },
    { x: 0.0, y: 7.35, z: 0.0, rx: 0.88, ry: 0.88, rz: 0.88, seed: 404 },
  ];
  for (const t of tiers) {
    const lobe = perturbGeometry(new THREE.IcosahedronGeometry(1, 2), 0.18, t.seed);
    lobe.scale(t.rx, t.ry, t.rz);
    lobe.translate(t.x, t.y, t.z);
    parts.push(lobe);
  }
  const merged = mergeGeometries(parts, false);
  parts.forEach((p) => p.dispose());
  return merged;
}

function buildOakTrunkGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];

  const lower = new THREE.CylinderGeometry(0.24, 0.42, 2.7, 8);
  lower.translate(0, 1.35, 0);
  parts.push(lower);

  // Forked limbs
  const limbs = [
    { rx: 0.48, ry: 0.3, len: 2.3, y: 2.35 },
    { rx: 0.56, ry: 2.1, len: 2.15, y: 2.4 },
    { rx: 0.5, ry: 4.0, len: 2.25, y: 2.3 },
    { rx: 0.38, ry: 5.5, len: 1.9, y: 2.55 },
  ];
  for (const l of limbs) {
    const limb = new THREE.CylinderGeometry(0.07, 0.16, l.len, 6);
    limb.translate(0, l.len * 0.5, 0);
    limb.rotateX(l.rx);
    limb.rotateY(l.ry);
    limb.translate(0, l.y, 0);
    parts.push(limb);
  }

  const merged = mergeGeometries(parts, false);
  parts.forEach((p) => p.dispose());
  return merged;
}

function buildOakCrownGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const lobes = [
    { x: 0.0, y: 4.9, z: 0.0, rx: 2.25, ry: 1.75, rz: 2.2, seed: 511 },
    { x: 1.45, y: 4.2, z: 0.75, rx: 1.65, ry: 1.35, rz: 1.6, seed: 522 },
    { x: -1.35, y: 4.3, z: -0.65, rx: 1.7, ry: 1.4, rz: 1.65, seed: 533 },
    { x: -0.5, y: 4.4, z: 1.45, rx: 1.55, ry: 1.25, rz: 1.5, seed: 544 },
    { x: 0.45, y: 5.7, z: -0.4, rx: 1.45, ry: 1.25, rz: 1.45, seed: 555 },
  ];
  for (const l of lobes) {
    const geo = perturbGeometry(new THREE.IcosahedronGeometry(1, 2), 0.16, l.seed);
    geo.scale(l.rx, l.ry, l.rz);
    geo.translate(l.x, l.y, l.z);
    parts.push(geo);
  }
  const merged = mergeGeometries(parts, false);
  parts.forEach((p) => p.dispose());
  return merged;
}

function buildBushGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const specs = [
    { x: 0, y: 0.46, z: 0, rx: 0.85, ry: 0.56, rz: 0.82, s: 601 },
    { x: 0.52, y: 0.36, z: 0.32, rx: 0.58, ry: 0.44, rz: 0.56, s: 602 },
    { x: -0.46, y: 0.38, z: -0.25, rx: 0.62, ry: 0.46, rz: 0.6, s: 603 },
    { x: -0.15, y: 0.66, z: 0.25, rx: 0.5, ry: 0.42, rz: 0.48, s: 604 },
  ];
  for (const sp of specs) {
    const g = perturbGeometry(new THREE.IcosahedronGeometry(1, 2), 0.2, sp.s);
    g.scale(sp.rx, sp.ry, sp.rz);
    g.translate(sp.x, sp.y, sp.z);
    parts.push(g);
  }
  const merged = mergeGeometries(parts, false);
  parts.forEach((p) => p.dispose());
  return merged;
}

function isClearOfPitAndTargets(
  x: number,
  z: number,
  minPitRadius: number,
  targets: TargetInfo[],
  allowAimCorridor = false
): boolean {
  const r = Math.hypot(x, z);
  if (r < minPitRadius) return false;
  // Keep South crew entry track clear
  if (z > 0 && z < 19 && Math.abs(x) < 1.65) return false;
  // Keep sightline to red-white aiming stakes (-4.8,-6.5) and (-9.6,-13.0) clear for tall trees/bushes
  if (!allowAimCorridor && z < 0 && z > -26 && x < 0 && x > -16) {
    const distToLine = Math.abs(-13 * x + 9.6 * z) / Math.hypot(13, 9.6);
    if (distToLine < 3.6) return false;
  }
  for (const t of targets) {
    if (Math.hypot(x - t.position.x, z - t.position.z) < 6.8) {
      return false;
    }
  }
  return true;
}

/**
 * Builds instanced wind-animated steppe grass, wild stalks, composite pines,
 * broadleaf windbreak oaks/poplars, undergrowth shrubs, and weathered boulders.
 */
export function createVegetationSystem(
  barkTex: THREE.CanvasTexture,
  barkBump: THREE.CanvasTexture,
  foliageTex: THREE.CanvasTexture,
  pineNeedleTex: THREE.CanvasTexture,
  targets: TargetInfo[]
): VegetationHandle {
  const group = new THREE.Group();
  group.name = 'SteppeVegetation';

  const windUniforms = {
    uTime: { value: 1.2 },
    uWindX: { value: 0.7 },
    uWindZ: { value: -0.7 },
    uWindStrength: { value: 0.45 },
  };

  // 1. Lush Wind-Animated Steppe Grass Tufts (8,800 instanced 9-blade clumps)
  const grassGeo = buildGrassTuftGeometry();
  const grassMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    vertexColors: true,
    roughness: 0.82,
    metalness: 0.02,
    side: THREE.DoubleSide,
  });
  grassMat.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = windUniforms.uTime;
    shader.uniforms.uWindX = windUniforms.uWindX;
    shader.uniforms.uWindZ = windUniforms.uWindZ;
    shader.uniforms.uWindStrength = windUniforms.uWindStrength;
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
         uniform float uTime;
         uniform float uWindX;
         uniform float uWindZ;
         uniform float uWindStrength;`
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
         float instPhase = instanceMatrix[3][0] * 0.43 + instanceMatrix[3][2] * 0.37;
         float bendFactor = clamp(position.y * 1.9, 0.0, 1.0);
         float gust = sin(uTime * 2.2 + instPhase) * 0.55 + sin(uTime * 4.1 + instPhase * 1.7) * 0.25 + 0.35;
         float sway = bendFactor * bendFactor * uWindStrength * gust;
         transformed.x += uWindX * sway * 0.16;
         transformed.z += uWindZ * sway * 0.16;
         transformed.y -= abs(sway) * 0.03;`
      );
  };

  const grassCount = 8800;
  const grassMesh = new THREE.InstancedMesh(grassGeo, grassMat, grassCount);
  grassMesh.receiveShadow = true;
  grassMesh.castShadow = false;

  const randGrass = createRng(20261);
  const dummy = new THREE.Object3D();
  const col = new THREE.Color();

  let gi = 0;
  // A) Lush meadow & outer berm grass around firing position (7,200 clumps)
  while (gi < 7200) {
    const a = randGrass() * Math.PI * 2;
    const isBermEdge = gi < 1800;
    const r = isBermEdge
      ? 4.65 + randGrass() * 7.5
      : 7.5 + Math.pow(randGrass(), 0.72) * 82;
    const x = Math.cos(a) * r;
    const z = Math.sin(a) * r;
    if (!isClearOfPitAndTargets(x, z, 4.65, targets, true)) continue;

    const y = terrainOrBermOuterY(x, z) - 0.03;
    const s = 0.85 + randGrass() * 0.9;
    dummy.position.set(x, y, z);
    dummy.rotation.set((randGrass() - 0.5) * 0.12, randGrass() * Math.PI * 2, (randGrass() - 0.5) * 0.12);
    dummy.scale.set(s * (0.88 + randGrass() * 0.38), s * (0.82 + randGrass() * 0.55), s * (0.88 + randGrass() * 0.38));
    dummy.updateMatrix();
    grassMesh.setMatrixAt(gi, dummy.matrix);

    const dryShift = randGrass();
    col.setHSL(0.22 + (dryShift - 0.45) * 0.08, 0.36 + randGrass() * 0.14, 0.28 + randGrass() * 0.14);
    grassMesh.setColorAt(gi, col);
    gi++;
  }

  // B) Grass clusters surrounding the 4 tactical targets (1,600 clumps)
  while (gi < grassCount) {
    const target = targets[gi % targets.length];
    const a = randGrass() * Math.PI * 2;
    const r = 5.2 + Math.pow(randGrass(), 0.75) * 58;
    const x = target.position.x + Math.cos(a) * r;
    const z = target.position.z + Math.sin(a) * r;
    const y = groundHeightAt(x, z) - 0.03;
    const s = 0.95 + randGrass() * 0.95;
    dummy.position.set(x, y, z);
    dummy.rotation.set(0, randGrass() * Math.PI * 2, 0);
    dummy.scale.set(s, s * (0.85 + randGrass() * 0.5), s);
    dummy.updateMatrix();
    grassMesh.setMatrixAt(gi, dummy.matrix);
    col.setHSL(0.21 + (randGrass() - 0.5) * 0.08, 0.34, 0.27 + randGrass() * 0.13);
    grassMesh.setColorAt(gi, col);
    gi++;
  }
  grassMesh.computeBoundingSphere();
  group.add(grassMesh);

  // 2. Tall Dry Steppe Stalks & Wild Reeds (680 clusters)
  const stalkGeo = buildDryStalkClusterGeometry();
  const stalkMat = new THREE.MeshStandardMaterial({
    color: 0xb09f68,
    roughness: 0.9,
    metalness: 0.01,
  });
  stalkMat.onBeforeCompile = grassMat.onBeforeCompile;
  const stalkCount = 680;
  const stalkMesh = new THREE.InstancedMesh(stalkGeo, stalkMat, stalkCount);
  stalkMesh.receiveShadow = true;

  const randStalk = createRng(4112);
  let si = 0;
  while (si < stalkCount) {
    const nearPos = si < 520;
    const t = targets[si % targets.length];
    const cx = nearPos ? 0 : t.position.x;
    const cz = nearPos ? 0 : t.position.z;
    const r = (nearPos ? 4.9 : 6.2) + Math.pow(randStalk(), 0.8) * (nearPos ? 62 : 46);
    const a = randStalk() * Math.PI * 2;
    const x = cx + Math.cos(a) * r;
    const z = cz + Math.sin(a) * r;
    if (nearPos && !isClearOfPitAndTargets(x, z, 4.9, targets, true)) continue;

    const y = (nearPos ? terrainOrBermOuterY(x, z) : groundHeightAt(x, z)) - 0.04;
    const s = 0.88 + randStalk() * 0.78;
    dummy.position.set(x, y, z);
    dummy.rotation.set(0, randStalk() * Math.PI * 2, 0);
    dummy.scale.set(s, s * (0.8 + randStalk() * 0.45), s);
    dummy.updateMatrix();
    stalkMesh.setMatrixAt(si, dummy.matrix);
    col.setHSL(0.11 + randStalk() * 0.04, 0.28 + randStalk() * 0.12, 0.42 + randStalk() * 0.14);
    stalkMesh.setColorAt(si, col);
    si++;
  }
  stalkMesh.computeBoundingSphere();
  group.add(stalkMesh);

  // Shared Bark & Canopy Materials
  const barkMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: barkTex,
    bumpMap: barkBump,
    bumpScale: 0.08,
    roughness: 0.94,
    metalness: 0.02,
  });

  const pineCanopyMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: pineNeedleTex,
    roughness: 0.88,
    metalness: 0.01,
  });

  const oakCanopyMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: foliageTex,
    roughness: 0.84,
    metalness: 0.02,
  });

  const bushMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: foliageTex,
    roughness: 0.9,
    metalness: 0.01,
  });

  // 3. Composite Multi-Part Scots Pines (280 trees: windbreak belts + hillside groves)
  const pineTrunkGeo = buildPineTrunkGeometry();
  const pineCrownGeo = buildPineCrownGeometry();
  const pineCount = 280;
  const pineTrunks = new THREE.InstancedMesh(pineTrunkGeo, barkMat, pineCount);
  const pineCrowns = new THREE.InstancedMesh(pineCrownGeo, pineCanopyMat, pineCount);
  pineTrunks.castShadow = true;
  pineTrunks.receiveShadow = true;
  pineCrowns.castShadow = true;
  pineCrowns.receiveShadow = true;

  const randPine = createRng(7719);
  let pi = 0;
  while (pi < pineCount) {
    let x = 0;
    let z = 0;
    if (pi < 56) {
      // Visible perimeter grove & left-flank / rear-ridge treeline around firing position (r = 25..120m)
      const a = randPine() * Math.PI * 2;
      const r = 25 + randPine() * 92;
      x = Math.cos(a) * r;
      z = Math.sin(a) * r;
    } else if (pi < 120) {
      // Windbreak hedgerow belts framing the valley flanks
      const beltSide = pi % 2 === 0 ? -1 : 1;
      const along = -650 + randPine() * 780;
      x = beltSide * (48 + Math.sin(along * 0.008) * 18) + (randPine() - 0.5) * 16;
      z = along;
    } else if (pi < 175) {
      // Groves flanking the 4 tactical targets (visible in UAV drone viewport)
      const tgt = targets[pi % targets.length];
      const a = randPine() * Math.PI * 2;
      const r = 18 + randPine() * 78;
      x = tgt.position.x + Math.cos(a) * r;
      z = tgt.position.z + Math.sin(a) * r;
    } else {
      // Distant steppe horizon tree belts
      x = (randPine() - 0.5) * 3200;
      z = -2800 + randPine() * 3200;
    }
    if (!isClearOfPitAndTargets(x, z, 22, targets, false)) continue;

    const y = groundHeightAt(x, z) - 0.14;
    const s = 0.85 + randPine() * 0.72;
    dummy.position.set(x, y, z);
    dummy.rotation.set((randPine() - 0.5) * 0.05, randPine() * Math.PI * 2, (randPine() - 0.5) * 0.05);
    dummy.scale.set(s * (0.9 + randPine() * 0.2), s * (0.88 + randPine() * 0.34), s * (0.9 + randPine() * 0.2));
    dummy.updateMatrix();

    pineTrunks.setMatrixAt(pi, dummy.matrix);
    pineCrowns.setMatrixAt(pi, dummy.matrix);
    col.setHSL(0.26 + (randPine() - 0.5) * 0.05, 0.32 + randPine() * 0.12, 0.34 + randPine() * 0.12);
    pineCrowns.setColorAt(pi, col);
    pi++;
  }
  pineTrunks.computeBoundingSphere();
  pineCrowns.computeBoundingSphere();
  group.add(pineTrunks, pineCrowns);

  // 4. Composite Multi-Part Broadleaf Steppe Oaks / Hedgerow Trees (190 trees)
  const oakTrunkGeo = buildOakTrunkGeometry();
  const oakCrownGeo = buildOakCrownGeometry();
  const oakCount = 190;
  const oakTrunks = new THREE.InstancedMesh(oakTrunkGeo, barkMat, oakCount);
  const oakCrowns = new THREE.InstancedMesh(oakCrownGeo, oakCanopyMat, oakCount);
  oakTrunks.castShadow = true;
  oakTrunks.receiveShadow = true;
  oakCrowns.castShadow = true;
  oakCrowns.receiveShadow = true;

  const randOak = createRng(9931);
  let oi = 0;
  while (oi < oakCount) {
    let x = 0;
    let z = 0;
    if (oi < 46) {
      // Framing windbreak around firing position (r = 28..135m)
      const a = randOak() * Math.PI * 2;
      const r = 28 + randOak() * 105;
      x = Math.cos(a) * r;
      z = Math.sin(a) * r;
    } else if (oi < 105) {
      // Field windbreak belts (лісосмуги) running NW-NE across ridges
      const beltSide = oi % 2 === 0 ? -1 : 1;
      const along = -550 + randOak() * 680;
      x = beltSide * (56 + Math.sin(along * 0.008) * 18) + (randOak() - 0.5) * 18;
      z = along;
    } else if (oi < 145) {
      const tgt = targets[oi % targets.length];
      const a = randOak() * Math.PI * 2;
      const r = 22 + randOak() * 82;
      x = tgt.position.x + Math.cos(a) * r;
      z = tgt.position.z + Math.sin(a) * r;
    } else {
      x = (randOak() - 0.5) * 2800;
      z = -2600 + randOak() * 2900;
    }
    if (!isClearOfPitAndTargets(x, z, 24, targets, false)) continue;

    const y = groundHeightAt(x, z) - 0.14;
    const s = 0.8 + randOak() * 0.68;
    dummy.position.set(x, y, z);
    dummy.rotation.set((randOak() - 0.5) * 0.04, randOak() * Math.PI * 2, (randOak() - 0.5) * 0.04);
    dummy.scale.set(s * (0.9 + randOak() * 0.25), s * (0.85 + randOak() * 0.28), s * (0.9 + randOak() * 0.25));
    dummy.updateMatrix();

    oakTrunks.setMatrixAt(oi, dummy.matrix);
    oakCrowns.setMatrixAt(oi, dummy.matrix);
    const seasonal = randOak();
    col.setHSL(
      seasonal > 0.78 ? 0.14 + randOak() * 0.04 : 0.23 + (randOak() - 0.5) * 0.05,
      0.32 + randOak() * 0.12,
      0.34 + randOak() * 0.14
    );
    oakCrowns.setColorAt(oi, col);
    oi++;
  }
  oakTrunks.computeBoundingSphere();
  oakCrowns.computeBoundingSphere();
  group.add(oakTrunks, oakCrowns);

  // 5. Undergrowth Steppe Bushes & Hawthorn Scrub (340 instances)
  const bushGeo = buildBushGeometry();
  const bushCount = 340;
  const bushes = new THREE.InstancedMesh(bushGeo, bushMat, bushCount);
  bushes.castShadow = true;
  bushes.receiveShadow = true;

  const randBush = createRng(5188);
  let bi = 0;
  while (bi < bushCount) {
    const nearPit = bi < 190;
    const tgt = targets[bi % targets.length];
    const cx = nearPit ? 0 : tgt.position.x;
    const cz = nearPit ? 0 : tgt.position.z;
    const r = (nearPit ? 7.5 : 8.5) + Math.pow(randBush(), 0.75) * (nearPit ? 85 : 65);
    const a = randBush() * Math.PI * 2;
    const x = cx + Math.cos(a) * r;
    const z = cz + Math.sin(a) * r;
    if (nearPit && !isClearOfPitAndTargets(x, z, 7.2, targets, false)) continue;

    const y = groundHeightAt(x, z) - 0.08;
    const s = 0.65 + randBush() * 0.95;
    dummy.position.set(x, y, z);
    dummy.rotation.set(0, randBush() * Math.PI * 2, 0);
    dummy.scale.set(s * (0.9 + randBush() * 0.3), s * (0.75 + randBush() * 0.35), s * (0.9 + randBush() * 0.3));
    dummy.updateMatrix();
    bushes.setMatrixAt(bi, dummy.matrix);

    col.setHSL(0.22 + (randBush() - 0.5) * 0.07, 0.3 + randBush() * 0.12, 0.32 + randBush() * 0.14);
    bushes.setColorAt(bi, col);
    bi++;
  }
  bushes.computeBoundingSphere();
  group.add(bushes);

  // 6. Weathered Field Boulders & Rocks (150 instances)
  const rockGeo = perturbGeometry(new THREE.DodecahedronGeometry(0.45, 1), 0.38, 8080);
  const rockMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.92,
    metalness: 0.04,
  });
  const rockCount = 150;
  const rocks = new THREE.InstancedMesh(rockGeo, rockMat, rockCount);
  rocks.castShadow = true;
  rocks.receiveShadow = true;

  const randRock = createRng(6333);
  let ri = 0;
  while (ri < rockCount) {
    const nearPit = ri < 95;
    const tgt = targets[ri % targets.length];
    const cx = nearPit ? 0 : tgt.position.x;
    const cz = nearPit ? 0 : tgt.position.z;
    const r = (nearPit ? 4.9 : 6.0) + Math.pow(randRock(), 0.78) * (nearPit ? 68 : 55);
    const a = randRock() * Math.PI * 2;
    const x = cx + Math.cos(a) * r;
    const z = cz + Math.sin(a) * r;
    if (nearPit && !isClearOfPitAndTargets(x, z, 4.9, targets, true)) continue;

    const y = (nearPit ? terrainOrBermOuterY(x, z) : groundHeightAt(x, z)) - 0.12;
    const s = 0.55 + randRock() * 1.15;
    dummy.position.set(x, y, z);
    dummy.rotation.set(randRock() * Math.PI, randRock() * Math.PI, randRock() * Math.PI);
    dummy.scale.set(s * (0.8 + randRock() * 0.6), s * (0.5 + randRock() * 0.45), s * (0.8 + randRock() * 0.6));
    dummy.updateMatrix();
    rocks.setMatrixAt(ri, dummy.matrix);
    const tone = 0.24 + randRock() * 0.14;
    col.setRGB(tone * 1.0, tone * 1.02, tone * 0.94);
    rocks.setColorAt(ri, col);
    ri++;
  }
  rocks.computeBoundingSphere();
  group.add(rocks);

  const flirMats = [grassMat, stalkMat, pineCanopyMat, oakCanopyMat, bushMat, barkMat];
  const savedColors = flirMats.map((m) => m.color.getHex());

  return {
    group,
    updateWind: (elapsedSec: number, windSpeedMs: number, windDirMils: number) => {
      windUniforms.uTime.value = 1.2 + elapsedSec;
      const rad = milsToRad(windDirMils);
      windUniforms.uWindX.value = Math.sin(rad);
      windUniforms.uWindZ.value = -Math.cos(rad);
      windUniforms.uWindStrength.value = THREE.MathUtils.clamp(0.25 + windSpeedMs * 0.085, 0.2, 1.5);
    },
    setFlirMode: (enabled: boolean) => {
      if (enabled) {
        grassMat.color.setHex(0x4c5452);
        stalkMat.color.setHex(0x525855);
        pineCanopyMat.color.setHex(0x3a4240);
        oakCanopyMat.color.setHex(0x3e4644);
        bushMat.color.setHex(0x424a48);
        barkMat.color.setHex(0x555b58);
      } else {
        flirMats.forEach((m, idx) => m.color.setHex(savedColors[idx]));
      }
    },
    dispose: () => {
      grassGeo.dispose();
      stalkGeo.dispose();
      pineTrunkGeo.dispose();
      pineCrownGeo.dispose();
      oakTrunkGeo.dispose();
      oakCrownGeo.dispose();
      bushGeo.dispose();
      rockGeo.dispose();
      grassMat.dispose();
      stalkMat.dispose();
      barkMat.dispose();
      pineCanopyMat.dispose();
      oakCanopyMat.dispose();
      bushMat.dispose();
      rockMat.dispose();
    },
  };
}
