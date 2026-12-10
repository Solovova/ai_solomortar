import * as THREE from 'three';
import { groundHeightAt } from '../simulation/terrain';
import { TargetInfo } from '../simulation/types';

export interface FiringPositionTextures {
  pitEarthMap: THREE.CanvasTexture;
  pitEarthBump: THREE.CanvasTexture;
  sandbagMap: THREE.CanvasTexture;
  sandbagBump: THREE.CanvasTexture;
  woodPlankMap: THREE.CanvasTexture;
  logMap: THREE.CanvasTexture;
  logBump: THREE.CanvasTexture;
  tarpMap: THREE.CanvasTexture;
  ammoCrateMap: THREE.CanvasTexture;
  shellBodyMap: THREE.CanvasTexture;
  camoNetMap: THREE.CanvasTexture;
  stakeTexture: THREE.CanvasTexture;
  contactShadowTex: THREE.CanvasTexture;
}

function createRng(seedInit: number) {
  let seed = seedInit;
  return () => {
    seed = (seed * 1664525 + 1013904223) % 4294967296;
    return seed / 4294967296;
  };
}

/**
 * Builds the continuous 6400m x 6400m rolling steppe terrain mesh with biome vertex shading.
 */
export function createTerrainMesh(
  terrainMap: THREE.CanvasTexture,
  bumpMap: THREE.CanvasTexture
): { mesh: THREE.Mesh; material: THREE.MeshStandardMaterial } {
  const width = 6400;
  const depth = 6400;
  const segs = 200;
  const geo = new THREE.PlaneGeometry(width, depth, segs, segs);
  geo.rotateX(-Math.PI / 2);
  geo.translate(0, 0, -1400);

  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const z = pos.getZ(i);
    pos.setY(i, groundHeightAt(x, z));
  }
  geo.computeVertexNormals();

  // Biome vertex color tinting (soil near pit/track, lush valley olive, ochre hilltop ridges)
  const norm = geo.attributes.normal;
  const colors = new Float32Array(pos.count * 3);
  const col = new THREE.Color();
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const ny = norm.getY(i);
    const dist = Math.hypot(x, z);

    // Base neutral white multiplier for map texture
    col.setRGB(0.96, 0.98, 0.92);

    // Sun-warmed dry steppe grass on higher elevations & steep ridges
    const ridgeFactor = THREE.MathUtils.clamp((y - 122) / 26, 0, 1);
    const slopeFactor = THREE.MathUtils.clamp((0.975 - ny) * 14, 0, 1);
    col.lerp(new THREE.Color(0xb6a97c), Math.max(ridgeFactor * 0.45, slopeFactor * 0.55));

    // Cooler deeper olive-green in low valleys
    const valleyFactor = THREE.MathUtils.clamp((116 - y) / 20, 0, 1);
    col.lerp(new THREE.Color(0x7c8f5c), valleyFactor * 0.42);

    // Compacted earth apron immediately around firing pit
    if (dist < 16) {
      const pitBlend = 1 - THREE.MathUtils.smoothstep(dist, 5, 16);
      col.lerp(new THREE.Color(0x9b8f74), pitBlend * 0.55);
    }

    colors[i * 3] = col.r;
    colors[i * 3 + 1] = col.g;
    colors[i * 3 + 2] = col.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));

  const material = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: terrainMap,
    bumpMap,
    bumpScale: 0.65,
    vertexColors: true,
    roughness: 0.93,
    metalness: 0.02,
  });

  const mesh = new THREE.Mesh(geo, material);
  mesh.receiveShadow = true;
  mesh.name = 'SteppeTerrain';
  return { mesh, material };
}

/**
 * Builds an authentic, high-detail 120mm ОФ-843Б fin-stabilized mortar shell.
 */
export function create120mmShellMesh(
  shellBodyMap: THREE.CanvasTexture,
  scaleMul = 1.0,
  visible = false,
  includeChargeRings = true
): THREE.Group {
  const shell = new THREE.Group();
  shell.name = 'MortarShell120mm';

  const bodyMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: shellBodyMap,
    roughness: 0.42,
    metalness: 0.48,
  });
  const gunmetalMat = new THREE.MeshStandardMaterial({
    color: 0x2a2f30,
    roughness: 0.34,
    metalness: 0.82,
  });
  const steelMat = new THREE.MeshStandardMaterial({
    color: 0xb7bdc0,
    roughness: 0.24,
    metalness: 0.9,
  });
  const brassMat = new THREE.MeshStandardMaterial({
    color: 0xc2933b,
    roughness: 0.28,
    metalness: 0.88,
  });
  const chargeBagMat = new THREE.MeshStandardMaterial({
    color: 0xe6dec8,
    roughness: 0.88,
    metalness: 0.02,
  });

  const primerBase = new THREE.Mesh(
    new THREE.CylinderGeometry(0.02, 0.02, 0.022, 14),
    brassMat
  );
  primerBase.position.y = 0.011;
  primerBase.castShadow = true;
  shell.add(primerBase);

  const tailTube = new THREE.Mesh(
    new THREE.CylinderGeometry(0.017, 0.0185, 0.21, 14),
    gunmetalMat
  );
  tailTube.position.y = 0.125;
  tailTube.castShadow = true;
  shell.add(tailTube);

  for (const vy of [0.145, 0.175, 0.205]) {
    const ventCollar = new THREE.Mesh(
      new THREE.TorusGeometry(0.018, 0.0022, 6, 14),
      gunmetalMat
    );
    ventCollar.rotation.x = Math.PI / 2;
    ventCollar.position.y = vy;
    shell.add(ventCollar);
  }

  if (includeChargeRings) {
    for (let c = 0; c < 3; c++) {
      const bag = new THREE.Mesh(
        new THREE.TorusGeometry(0.028, 0.0095, 8, 16),
        chargeBagMat
      );
      bag.rotation.x = Math.PI / 2;
      bag.position.y = 0.145 + c * 0.024;
      bag.castShadow = true;
      shell.add(bag);
    }
  }

  const finShape = new THREE.Shape();
  finShape.moveTo(0.016, 0.01);
  finShape.lineTo(0.059, 0.025);
  finShape.lineTo(0.059, 0.105);
  finShape.lineTo(0.017, 0.132);
  finShape.closePath();

  const finGeo = new THREE.ExtrudeGeometry(finShape, {
    depth: 0.004,
    bevelEnabled: true,
    bevelThickness: 0.001,
    bevelSize: 0.001,
    bevelSegments: 1,
  });
  finGeo.translate(0, 0, -0.002);

  for (let i = 0; i < 8; i++) {
    const fin = new THREE.Mesh(finGeo, gunmetalMat);
    fin.rotation.y = (i * Math.PI) / 4;
    fin.castShadow = true;
    shell.add(fin);
  }

  const pts = [
    new THREE.Vector2(0.0185, 0.22),
    new THREE.Vector2(0.036, 0.26),
    new THREE.Vector2(0.05, 0.30),
    new THREE.Vector2(0.058, 0.34),
    new THREE.Vector2(0.06, 0.38),
    new THREE.Vector2(0.06, 0.42),
    new THREE.Vector2(0.0595, 0.46),
    new THREE.Vector2(0.055, 0.50),
    new THREE.Vector2(0.046, 0.54),
    new THREE.Vector2(0.035, 0.58),
    new THREE.Vector2(0.025, 0.62),
  ];
  const warheadGeo = new THREE.LatheGeometry(pts, 20);
  const warhead = new THREE.Mesh(warheadGeo, bodyMat);
  warhead.castShadow = true;
  warhead.receiveShadow = true;
  shell.add(warhead);

  for (const by of [0.39, 0.445]) {
    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(0.0604, 0.002, 6, 20),
      steelMat
    );
    ring.rotation.x = Math.PI / 2;
    ring.position.y = by;
    shell.add(ring);
  }

  const fuzeCollar = new THREE.Mesh(
    new THREE.CylinderGeometry(0.024, 0.0265, 0.024, 16),
    brassMat
  );
  fuzeCollar.position.y = 0.63;
  fuzeCollar.castShadow = true;
  shell.add(fuzeCollar);

  const fuzeBody = new THREE.Mesh(
    new THREE.CylinderGeometry(0.013, 0.023, 0.052, 16),
    steelMat
  );
  fuzeBody.position.y = 0.666;
  fuzeBody.castShadow = true;
  shell.add(fuzeBody);

  const fuzeTip = new THREE.Mesh(
    new THREE.CylinderGeometry(0.005, 0.012, 0.024, 12),
    brassMat
  );
  fuzeTip.position.y = 0.703;
  shell.add(fuzeTip);

  shell.scale.setScalar(scaleMul);
  shell.visible = visible;
  return shell;
}

/**
 * Sculpted pinched-corner pillow geometry for realistic stacked burlap sandbags.
 */
function createPinchedSandbagGeometry(): THREE.BufferGeometry {
  const geo = new THREE.BoxGeometry(0.64, 0.19, 0.34, 8, 4, 5);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    let x = pos.getX(i);
    let y = pos.getY(i);
    let z = pos.getZ(i);

    const nx = x / 0.32; // -1..1
    const ny = y / 0.095; // -1..1
    const nz = z / 0.17; // -1..1

    // Round off pillow crown & bottom bulge
    const dome = Math.max(0, 1 - nx * nx * 0.45 - nz * nz * 0.35);
    if (ny > 0) {
      y *= 0.65 + 0.5 * dome;
    } else {
      y *= 0.85 + 0.15 * dome;
    }

    // Pinch stitched ends (nx -> ±1) & gather cloth corners slightly
    const endPinch = Math.pow(Math.abs(nx), 2.4);
    y *= 1 - endPinch * 0.45;
    z *= 1 - endPinch * 0.24;
    // Slight middle sag
    x *= 1 + (1 - Math.abs(nx)) * 0.04;

    pos.setXYZ(i, x, y, z);
  }
  geo.computeVertexNormals();
  return geo;
}

/**
 * Builds an organic U-shaped earthen berm parapet with vertex-colored soil-to-sod transition.
 */
function createOrganicBermMesh(
  pitEarthBump: THREE.CanvasTexture
): THREE.Mesh {
  // Angular span leaves South (+Z, angle = PI/2 in atan2(z, x) / Lathe) open as crew entrance
  // Let's build explicit polar grid so we get crisp vertex colors & organic displacement
  const angularSteps = 56;
  const profilePts: [number, number][] = [
    [2.68, 0.0],
    [2.82, 0.46],
    [3.12, 0.56],
    [3.58, 0.62],
    [4.18, 0.44],
    [4.85, 0.18],
    [5.65, 0.0],
  ];
  const radialSteps = profilePts.length;
  const startAng = Math.PI * 0.69; // South-West edge of entrance
  const sweepAng = Math.PI * 1.62; // wraps West -> North -> East -> South-East

  const positions: number[] = [];
  const uvs: number[] = [];
  const colors: number[] = [];
  const indices: number[] = [];

  const soilCol = new THREE.Color(0x5b4d38);
  const crestCol = new THREE.Color(0x63553e);
  const sodCol = new THREE.Color(0x4d5837);
  const c = new THREE.Color();

  for (let a = 0; a <= angularSteps; a++) {
    const u = a / angularSteps;
    const theta = startAng + u * sweepAng;
    // Taper berm smoothly down to ground level at the two South entrance ends
    const endTaper = Math.sin(Math.min(1, Math.min(u, 1 - u) * 7.5) * (Math.PI / 2));

    for (let p = 0; p < radialSteps; p++) {
      const [baseR, baseH] = profilePts[p];
      const noise =
        Math.sin(theta * 7 + p * 1.3) * 0.06 +
        Math.cos(theta * 13 - p * 0.8) * 0.035;
      const r = baseR + (p === 0 || p === radialSteps - 1 ? 0 : noise * 0.7);
      const h =
        baseH === 0
          ? 0
          : Math.max(0.02, (baseH + noise * 0.45) * endTaper);

      const x = Math.cos(theta) * r;
      const z = Math.sin(theta) * r;
      positions.push(x, h, z);
      uvs.push(u * 8, p / (radialSteps - 1));

      if (p <= 2) {
        c.copy(soilCol).lerp(crestCol, p / 2);
      } else {
        c.copy(crestCol).lerp(sodCol, (p - 2) / (radialSteps - 3));
      }
      colors.push(c.r, c.g, c.b);
    }
  }

  for (let a = 0; a < angularSteps; a++) {
    for (let p = 0; p < radialSteps - 1; p++) {
      const i0 = a * radialSteps + p;
      const i1 = (a + 1) * radialSteps + p;
      const i2 = i0 + 1;
      const i3 = i1 + 1;
      indices.push(i0, i2, i1);
      indices.push(i1, i2, i3);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();

  const mat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    vertexColors: true,
    bumpMap: pitEarthBump,
    bumpScale: 0.16,
    roughness: 0.96,
    metalness: 0.0,
    side: THREE.DoubleSide,
  });

  const mesh = new THREE.Mesh(geo, mat);
  mesh.receiveShadow = true;
  mesh.castShadow = true;
  return mesh;
}

/**
 * Builds the fortified 120mm Mortar Firing Position (ОГП):
 * - Compacted dugout dirt floor with South entry path & wheel/boot tracks
 * - Organic sculpted U-shaped earthen berm with soil-to-sod transition
 * - Timber log & vertical-stake trench revetment walls lining the pit interior
 * - 3 staggered courses of pinched burlap sandbags on parapet crest
 * - Dug-in covered ammunition bunker niche with roof logs, tarp, sandbags & crates
 * - Crew duckboards, open/closed 120mm ОФ-843Б crates, ready rack, charge canisters, bore ramrod, field phone
 * - Guy-roped woodland camouflage net canopy on rough-bark poles
 * - PAB-2M aiming circle (Бусоль) on tripod + carrying case + 2 aiming stakes
 */
export function createFiringPositionProps(tex: FiringPositionTextures): THREE.Group {
  const group = new THREE.Group();
  const baseY = groundHeightAt(0, 0);
  group.position.set(0, baseY, 0);
  const rand = createRng(773);

  // 1. Compacted dug-out pit floor + South crew trail
  const pitFloor = new THREE.Mesh(
    new THREE.CircleGeometry(6.8, 48),
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: tex.pitEarthMap,
      bumpMap: tex.pitEarthBump,
      bumpScale: 0.1,
      roughness: 0.96,
      metalness: 0.0,
    })
  );
  pitFloor.rotation.x = -Math.PI / 2;
  pitFloor.position.y = 0.025;
  pitFloor.receiveShadow = true;
  group.add(pitFloor);

  // Subtle compacted dirt path extending South (+Z) from entrance
  const entryPath = new THREE.Mesh(
    new THREE.PlaneGeometry(2.4, 9.5),
    new THREE.MeshStandardMaterial({
      color: 0x62563f,
      bumpMap: tex.pitEarthBump,
      bumpScale: 0.06,
      transparent: true,
      opacity: 0.65,
      roughness: 0.96,
    })
  );
  entryPath.rotation.x = -Math.PI / 2;
  entryPath.position.set(0, 0.022, 8.2);
  entryPath.receiveShadow = true;
  group.add(entryPath);

  // 2. Sculpted Organic Earthen Berm Parapet
  group.add(createOrganicBermMesh(tex.pitEarthBump));

  // 3. Timber Log Trench Revetment Walls (Обшивка окопу) & Vertical Stakes
  const logMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: tex.logMap,
    bumpMap: tex.logBump,
    bumpScale: 0.06,
    roughness: 0.92,
    metalness: 0.02,
  });
  const woodMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: tex.woodPlankMap,
    roughness: 0.88,
    metalness: 0.03,
  });
  const ironMat = new THREE.MeshStandardMaterial({
    color: 0x262925,
    roughness: 0.45,
    metalness: 0.72,
  });

  const segCount = 16;
  const startRevAng = Math.PI * 0.72;
  const sweepRevAng = Math.PI * 1.38;
  const revRadius = 2.75;
  const postGeo = new THREE.CylinderGeometry(0.042, 0.05, 0.64, 8);
  const stakePosts = new THREE.InstancedMesh(postGeo, logMat, segCount + 1);
  stakePosts.castShadow = true;
  stakePosts.receiveShadow = true;

  const beamGeo = new THREE.CylinderGeometry(0.062, 0.068, 0.92, 8);
  beamGeo.rotateZ(Math.PI / 2);
  const logRows = 3;
  const wallLogs = new THREE.InstancedMesh(beamGeo, logMat, segCount * logRows);
  wallLogs.castShadow = true;
  wallLogs.receiveShadow = true;

  const dummy = new THREE.Object3D();
  const logTint = new THREE.Color();
  for (let i = 0; i <= segCount; i++) {
    const a = startRevAng + (i / segCount) * sweepRevAng;
    dummy.position.set(Math.cos(a) * (revRadius - 0.06), 0.31, Math.sin(a) * (revRadius - 0.06));
    dummy.rotation.set((rand() - 0.5) * 0.04, -a, (rand() - 0.5) * 0.04);
    dummy.scale.set(1, 0.92 + rand() * 0.14, 1);
    dummy.updateMatrix();
    stakePosts.setMatrixAt(i, dummy.matrix);
    const tShade = 0.82 + rand() * 0.28;
    logTint.setRGB(tShade, tShade * 0.98, tShade * 0.94);
    stakePosts.setColorAt(i, logTint);
  }
  stakePosts.computeBoundingSphere();
  group.add(stakePosts);

  let li = 0;
  for (let row = 0; row < logRows; row++) {
    for (let i = 0; i < segCount; i++) {
      const a0 = startRevAng + (i / segCount) * sweepRevAng;
      const a1 = startRevAng + ((i + 1) / segCount) * sweepRevAng;
      const am = (a0 + a1) * 0.5;
      const chordLen = 2 * revRadius * Math.sin((a1 - a0) * 0.5) + 0.06;
      dummy.position.set(Math.cos(am) * revRadius, 0.11 + row * 0.135, Math.sin(am) * revRadius);
      dummy.rotation.set(0, -am + Math.PI / 2, (rand() - 0.5) * 0.025);
      dummy.scale.set(chordLen / 0.92, 0.95 + rand() * 0.1, 0.95 + rand() * 0.1);
      dummy.updateMatrix();
      wallLogs.setMatrixAt(li, dummy.matrix);
      const tShade = 0.78 + rand() * 0.32;
      logTint.setRGB(tShade, tShade * 0.97, tShade * 0.92);
      wallLogs.setColorAt(li, logTint);
      li++;
    }
  }
  wallLogs.computeBoundingSphere();
  group.add(wallLogs);

  // 4. Timber Duckboard Crew Floor Planks with Cross-Battens (Трапи)
  for (const [dx, dz, rotY] of [
    [-1.16, 0.55, 0.1],
    [1.14, 0.58, -0.12],
    [0.0, 1.48, Math.PI / 2],
    [0.0, 2.75, Math.PI / 2],
  ] as [number, number, number][]) {
    const board = new THREE.Mesh(new THREE.BoxGeometry(0.86, 0.045, 1.45), woodMat);
    board.position.set(dx, 0.046, dz);
    board.rotation.y = rotY;
    board.receiveShadow = true;
    board.castShadow = true;
    group.add(board);
  }

  // Helper for soft ambient contact shadows under grounded equipment
  const addContactShadow = (sx: number, sz: number, w: number, d: number, y = 0.036, op = 0.55) => {
    const disc = new THREE.Mesh(
      new THREE.PlaneGeometry(w, d),
      new THREE.MeshBasicMaterial({
        map: tex.contactShadowTex,
        transparent: true,
        opacity: op,
        depthWrite: false,
      })
    );
    disc.rotation.x = -Math.PI / 2;
    disc.position.set(sx, y, sz);
    group.add(disc);
  };
  addContactShadow(0, 0, 2.7, 2.7, 0.042, 0.58);
  addContactShadow(1.22, 1.15, 1.35, 0.95, 0.038, 0.5);
  addContactShadow(-1.18, 1.85, 0.95, 0.75, 0.038, 0.5);
  addContactShadow(2.26, -0.78, 2.1, 2.2, 0.038, 0.58);

  // 5. 3-Course Pinched Woven Burlap Sandbag Parapet (InstancedMesh)
  const bagGeo = createPinchedSandbagGeometry();
  const bagMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: tex.sandbagMap,
    bumpMap: tex.sandbagBump,
    bumpScale: 0.055,
    roughness: 0.95,
    metalness: 0.0,
  });

  const layers = 3;
  const countInLayer = 22;
  const nicheExtraBags = 12;
  const bagCount = layers * countInLayer + nicheExtraBags;
  const bags = new THREE.InstancedMesh(bagGeo, bagMat, bagCount);
  bags.castShadow = true;
  bags.receiveShadow = true;

  const bagColor = new THREE.Color();
  let idx = 0;
  for (let layer = 0; layer < layers; layer++) {
    const stagger = (layer % 2) * 0.036;
    for (let i = 0; i < countInLayer; i++) {
      const angle = (i / countInLayer) * Math.PI * 1.36 + Math.PI * 0.73 + stagger;
      const radius = 3.08 + (layer % 2) * 0.07;
      dummy.position.set(
        Math.cos(angle) * radius,
        0.54 + layer * 0.155,
        Math.sin(angle) * radius
      );
      dummy.rotation.set(
        (rand() - 0.5) * 0.05,
        -angle + Math.PI / 2,
        (rand() - 0.5) * 0.05
      );
      const s = 0.94 + rand() * 0.13;
      dummy.scale.set(s, 0.92 + rand() * 0.12, s);
      dummy.updateMatrix();
      bags.setMatrixAt(idx, dummy.matrix);

      bagColor.setRGB(0.88 + rand() * 0.14, 0.86 + rand() * 0.12, 0.82 + rand() * 0.12);
      bags.setColorAt(idx, bagColor);
      idx++;
    }
  }

  // Protective roof sandbags aligned cleanly over the dug-in ammunition niche
  const nicheCos = Math.cos(-0.35);
  const nicheSin = Math.sin(-0.35);
  for (let nb = 0; nb < nicheExtraBags; nb++) {
    const row = Math.floor(nb / 4); // 0..2
    const colIdx = nb % 4; // 0..3
    const lx = (row - 1) * 0.42;
    const lz = (colIdx - 1.5) * 0.38;
    const wx = 2.26 + lx * nicheCos + lz * nicheSin;
    const wz = -0.78 - lx * nicheSin + lz * nicheCos;
    dummy.position.set(wx, 1.31 + (colIdx % 2) * 0.02, wz);
    dummy.rotation.set(0, -0.35 + (rand() - 0.5) * 0.06, 0);
    dummy.scale.set(0.95, 0.95, 0.98);
    dummy.updateMatrix();
    bags.setMatrixAt(idx, dummy.matrix);
    bagColor.setRGB(0.85 + rand() * 0.12, 0.83 + rand() * 0.1, 0.79 + rand() * 0.1);
    bags.setColorAt(idx, bagColor);
    idx++;
  }
  bags.computeBoundingSphere();
  group.add(bags);

  // 6. Covered Dug-in Ammunition Niche / Shelter (Ніша для боєприпасів)
  const niche = new THREE.Group();
  niche.position.set(2.26, 0.02, -0.78);
  niche.rotation.y = -0.35;

  for (const [px, pz] of [
    [-0.68, -0.78],
    [0.68, -0.78],
    [-0.68, 0.78],
    [0.68, 0.78],
  ]) {
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.07, 1.18, 8), logMat);
    post.position.set(px, 0.59, pz);
    post.castShadow = true;
    niche.add(post);
  }
  // Timber roof cross-beams
  for (let b = -3; b <= 3; b++) {
    const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.06, 1.55, 8), logMat);
    beam.rotation.z = Math.PI / 2;
    beam.position.set(0, 1.16, b * 0.24);
    beam.castShadow = true;
    niche.add(beam);
  }
  // Waterproof tarpaulin overhang
  const tarp = new THREE.Mesh(
    new THREE.BoxGeometry(1.56, 0.03, 1.72),
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: tex.tarpMap,
      roughness: 0.78,
      metalness: 0.04,
    })
  );
  tarp.position.set(0, 1.21, 0);
  tarp.castShadow = true;
  niche.add(tarp);

  // Ammo crates stacked neatly inside the covered shelter
  const crateMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: tex.ammoCrateMap,
    roughness: 0.82,
    metalness: 0.06,
  });
  for (let c = 0; c < 2; c++) {
    const box = new THREE.Mesh(new THREE.BoxGeometry(0.92, 0.32, 0.44), crateMat);
    box.position.set(0.08, 0.16 + c * 0.32, -0.25);
    box.castShadow = true;
    box.receiveShadow = true;
    niche.add(box);
    for (const sx of [-0.34, 0.34]) {
      const strap = new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.33, 0.45), ironMat);
      strap.position.set(0.08 + sx, 0.16 + c * 0.32, -0.25);
      niche.add(strap);
    }
  }
  // Cylindrical bakelite/cardboard propellant canisters stacked next to crates
  const tubeMat = new THREE.MeshStandardMaterial({
    color: 0x3a3228,
    roughness: 0.65,
    metalness: 0.1,
  });
  for (let t = 0; t < 4; t++) {
    const tube = new THREE.Mesh(new THREE.CylinderGeometry(0.068, 0.068, 0.72, 12), tubeMat);
    tube.rotation.z = Math.PI / 2;
    tube.position.set(0.05, 0.07 + Math.floor(t / 2) * 0.135, 0.34 + (t % 2) * 0.145);
    tube.castShadow = true;
    niche.add(tube);
  }
  group.add(niche);

  // 7. Open Ammo Crate in Loader Foreground with 2 Horizontal 120mm Shells + Propellant Tubes
  const openCrate = new THREE.Group();
  openCrate.position.set(1.22, 0.02, 1.15);
  openCrate.rotation.y = -0.42;

  const crateBase = new THREE.Mesh(new THREE.BoxGeometry(0.92, 0.04, 0.46), crateMat);
  crateBase.position.y = 0.02;
  crateBase.castShadow = true;
  openCrate.add(crateBase);

  for (const fz of [-0.21, 0.21]) {
    const wall = new THREE.Mesh(new THREE.BoxGeometry(0.92, 0.22, 0.04), crateMat);
    wall.position.set(0, 0.13, fz);
    wall.castShadow = true;
    openCrate.add(wall);
  }
  for (const fx of [-0.44, 0.44]) {
    const wall = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.22, 0.42), crateMat);
    wall.position.set(fx, 0.13, 0);
    wall.castShadow = true;
    openCrate.add(wall);
  }
  const lid = new THREE.Mesh(new THREE.BoxGeometry(0.92, 0.035, 0.46), crateMat);
  lid.position.set(0, 0.36, -0.32);
  lid.rotation.x = -1.12;
  lid.castShadow = true;
  openCrate.add(lid);

  for (const dx of [-0.18, 0.14]) {
    const cradle = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.08, 0.38), woodMat);
    cradle.position.set(dx, 0.08, 0);
    openCrate.add(cradle);
  }

  for (const sz of [-0.105, 0.105]) {
    const round = create120mmShellMesh(tex.shellBodyMap, 1.0, true);
    round.rotation.z = -Math.PI / 2;
    round.position.set(-0.35, 0.145, sz);
    openCrate.add(round);
  }
  group.add(openCrate);

  // Ready-use upright wooden cradle beside the loader holding 2 upright 120mm rounds
  const readyRack = new THREE.Group();
  readyRack.position.set(0.92, 0.06, 0.56);
  readyRack.rotation.y = -0.35;
  const rackBase = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.06, 0.24), woodMat);
  rackBase.position.y = 0.03;
  rackBase.castShadow = true;
  readyRack.add(rackBase);

  const rackFrame = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.36, 0.04), woodMat);
  rackFrame.position.set(0, 0.22, -0.07);
  readyRack.add(rackFrame);

  for (const rx of [-0.1, 0.1]) {
    const readyShell = create120mmShellMesh(tex.shellBodyMap, 1.0, true);
    readyShell.position.set(rx, 0.06, 0.02);
    readyShell.rotation.x = -0.06;
    readyRack.add(readyShell);
  }
  group.add(readyRack);

  // Tactical Field Phone / Tablet Case resting on closed side crate
  const commCrate = new THREE.Group();
  commCrate.position.set(-1.18, 0.02, 1.85);
  commCrate.rotation.y = 0.42;
  const smallBox = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.28, 0.38), crateMat);
  smallBox.position.y = 0.14;
  smallBox.castShadow = true;
  smallBox.receiveShadow = true;
  commCrate.add(smallBox);
  const radioCase = new THREE.Mesh(
    new THREE.BoxGeometry(0.24, 0.09, 0.18),
    new THREE.MeshStandardMaterial({ color: 0x2a2e28, roughness: 0.55, metalness: 0.2 })
  );
  radioCase.position.set(0, 0.32, 0);
  radioCase.rotation.y = 0.2;
  commCrate.add(radioCase);
  const antenna = new THREE.Mesh(new THREE.CylinderGeometry(0.004, 0.006, 0.52, 6), ironMat);
  antenna.position.set(-0.08, 0.58, -0.04);
  commCrate.add(antenna);
  group.add(commCrate);

  // 8. Flank Camouflage Net Canopy with Angled Guy-Ropes & Ground Pegs
  const camoCanopy = new THREE.Group();
  camoCanopy.position.set(-2.35, 0, 0.18);
  camoCanopy.rotation.y = 0.22;
  const canopyW = 2.45;
  const canopyD = 3.25;
  const canopyH = 2.02;
  const corners: [number, number, number][] = [
    [-canopyW * 0.5, -canopyD * 0.5, canopyH],
    [canopyW * 0.5, -canopyD * 0.5, canopyH + 0.08],
    [-canopyW * 0.5, canopyD * 0.5, canopyH - 0.06],
    [canopyW * 0.5, canopyD * 0.5, canopyH + 0.04],
  ];
  const ropeMat = new THREE.MeshStandardMaterial({ color: 0x5c533c, roughness: 0.92 });
  for (const [px, pz, ph] of corners) {
    const pole = new THREE.Mesh(
      new THREE.CylinderGeometry(0.036, 0.048, ph, 8),
      logMat
    );
    pole.position.set(px, ph * 0.5, pz);
    pole.castShadow = true;
    camoCanopy.add(pole);

    // Guy-rope staked outward from outer poles
    if (px < 0) {
      const pegX = px - 0.85;
      const pegZ = pz + (pz < 0 ? -0.45 : 0.45);
      const start = new THREE.Vector3(px, ph - 0.06, pz);
      const end = new THREE.Vector3(pegX, 0.12, pegZ);
      const len = start.distanceTo(end);
      const rope = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, len, 5), ropeMat);
      rope.position.copy(start).lerp(end, 0.5);
      rope.quaternion.setFromUnitVectors(
        new THREE.Vector3(0, 1, 0),
        end.clone().sub(start).normalize()
      );
      camoCanopy.add(rope);

      const peg = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.01, 0.26, 6), woodMat);
      peg.position.set(pegX, 0.1, pegZ);
      peg.rotation.z = -0.3;
      camoCanopy.add(peg);
    }
  }

  const netGeo = new THREE.PlaneGeometry(canopyW, canopyD, 12, 12);
  netGeo.rotateX(-Math.PI / 2);
  const netPos = netGeo.attributes.position;
  for (let i = 0; i < netPos.count; i++) {
    const nx = netPos.getX(i);
    const nz = netPos.getZ(i);
    const sag = 0.18 * (1 - (nx * nx) / 1.6) * (1 - (nz * nz) / 2.8);
    netPos.setY(i, -Math.max(0, sag));
  }
  netGeo.computeVertexNormals();
  const netMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: tex.camoNetMap,
    alphaTest: 0.4,
    side: THREE.DoubleSide,
    roughness: 0.92,
    metalness: 0.02,
  });
  const netMesh = new THREE.Mesh(netGeo, netMat);
  netMesh.position.set(0, canopyH, 0);
  netMesh.castShadow = true;
  camoCanopy.add(netMesh);

  // Draped outer West camo side skirt hanging down along the flank poles
  const sideSkirt = new THREE.Mesh(new THREE.PlaneGeometry(canopyD, 1.15), netMat);
  sideSkirt.position.set(-canopyW * 0.5 - 0.24, canopyH - 0.52, 0);
  sideSkirt.rotation.y = Math.PI / 2;
  sideSkirt.rotation.x = 0.42;
  sideSkirt.castShadow = true;
  camoCanopy.add(sideSkirt);
  group.add(camoCanopy);

  // 9. PAB-2M Aiming Circle (Бусоль) on Tripod + Carrying Case
  const bussole = new THREE.Group();
  bussole.position.set(-1.72, 0.02, 1.38);
  for (let i = 0; i < 3; i++) {
    const a = (i * Math.PI * 2) / 3 + 0.3;
    const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.012, 1.28, 7), woodMat);
    leg.position.set(Math.cos(a) * 0.24, 0.6, Math.sin(a) * 0.24);
    leg.rotation.z = Math.cos(a) * 0.36;
    leg.rotation.x = -Math.sin(a) * 0.36;
    leg.castShadow = true;
    bussole.add(leg);
  }
  const tripodHead = new THREE.Mesh(new THREE.CylinderGeometry(0.072, 0.082, 0.06, 12), ironMat);
  tripodHead.position.y = 1.18;
  bussole.add(tripodHead);
  const periscope = new THREE.Mesh(
    new THREE.CylinderGeometry(0.036, 0.044, 0.24, 12),
    new THREE.MeshStandardMaterial({ color: 0x3b4832, roughness: 0.52, metalness: 0.38 })
  );
  periscope.position.y = 1.32;
  periscope.castShadow = true;
  bussole.add(periscope);

  const bussoleBox = new THREE.Mesh(
    new THREE.BoxGeometry(0.24, 0.26, 0.2),
    new THREE.MeshStandardMaterial({ color: 0x454f34, roughness: 0.78, metalness: 0.1 })
  );
  bussoleBox.position.set(0.22, 0.13, 0.18);
  bussoleBox.rotation.y = 0.45;
  bussoleBox.castShadow = true;
  bussole.add(bussoleBox);
  group.add(bussole);

  // 10. Entrenching Shovel & 120mm Bore Cleaning Ramrod (Банник) leaning against parapet
  const shovel = new THREE.Group();
  shovel.position.set(2.44, 0.34, -1.35);
  shovel.rotation.set(0.32, -0.5, -0.2);
  const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.95, 8), woodMat);
  handle.position.y = 0.25;
  shovel.add(handle);
  const spade = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.24, 0.015), ironMat);
  spade.position.y = -0.28;
  shovel.add(spade);
  group.add(shovel);

  const ramrod = new THREE.Group();
  ramrod.position.set(-1.32, 0.72, -2.28);
  ramrod.rotation.set(-0.34, 0.15, 0.24);
  const rodShaft = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, 1.85, 8), woodMat);
  ramrod.add(rodShaft);
  const brushHead = new THREE.Mesh(
    new THREE.CylinderGeometry(0.055, 0.055, 0.22, 10),
    new THREE.MeshStandardMaterial({ color: 0x3b3124, roughness: 0.95 })
  );
  brushHead.position.y = 0.85;
  ramrod.add(brushHead);
  group.add(ramrod);

  // 11. Two Red-White Aiming Stakes (Віхи) planted along NW aiming line
  const stakeGeo = new THREE.CylinderGeometry(0.025, 0.025, 1.5, 10);
  const stakeMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: tex.stakeTexture,
    roughness: 0.55,
    metalness: 0.05,
  });
  for (const [sx, sz] of [
    [-4.8, -6.5],
    [-9.6, -13.0],
  ]) {
    const stake = new THREE.Mesh(stakeGeo, stakeMat);
    const localY = groundHeightAt(sx, sz) - baseY;
    stake.position.set(sx, localY + 0.72, sz);
    stake.castShadow = true;
    group.add(stake);
  }

  return group;
}

/**
 * Builds composite 4–9 part 3D models for all tactical targets, grounded flush at groundHeightAt.
 */
export function createTargetModels(targets: TargetInfo[]): {
  group: THREE.Group;
  heatMeshes: THREE.Mesh[];
  targetMarkers: Map<string, THREE.Group>;
} {
  const group = new THREE.Group();
  const heatMeshes: THREE.Mesh[] = [];
  const targetMarkers = new Map<string, THREE.Group>();

  const armorMat = new THREE.MeshStandardMaterial({
    color: 0x464f3b,
    roughness: 0.68,
    metalness: 0.25,
  });
  const darkMetalMat = new THREE.MeshStandardMaterial({
    color: 0x222524,
    roughness: 0.38,
    metalness: 0.75,
  });
  const concreteMat = new THREE.MeshStandardMaterial({
    color: 0x76746a,
    roughness: 0.94,
    metalness: 0.02,
  });
  const woodMat = new THREE.MeshStandardMaterial({
    color: 0x5c4732,
    roughness: 0.9,
    metalness: 0.02,
  });

  for (const t of targets) {
    const tGroup = new THREE.Group();
    tGroup.position.set(t.position.x, t.position.y, t.position.z);
    tGroup.name = `Target_${t.id}`;

    if (t.kind === 'btr') {
      const hullMat = armorMat.clone();
      const hull = new THREE.Mesh(new THREE.BoxGeometry(2.8, 1.35, 6.8), hullMat);
      hull.position.y = 1.15;
      hull.castShadow = true;
      tGroup.add(hull);
      heatMeshes.push(hull);

      const upperSlope = new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.55, 5.2), hullMat);
      upperSlope.position.set(0, 1.95, -0.3);
      tGroup.add(upperSlope);

      const turret = new THREE.Mesh(new THREE.CylinderGeometry(0.62, 0.76, 0.6, 12), hullMat);
      turret.position.set(0, 2.45, 0.4);
      tGroup.add(turret);
      heatMeshes.push(turret);

      const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.06, 2.1, 8), darkMetalMat);
      barrel.rotation.x = Math.PI / 2;
      barrel.position.set(0, 2.48, 1.6);
      tGroup.add(barrel);

      const wheelGeo = new THREE.CylinderGeometry(0.55, 0.55, 0.38, 14);
      wheelGeo.rotateZ(Math.PI / 2);
      for (const side of [-1, 1]) {
        for (const wz of [-2.3, -0.8, 0.8, 2.3]) {
          const w = new THREE.Mesh(wheelGeo, darkMetalMat);
          w.position.set(side * 1.45, 0.55, wz);
          tGroup.add(w);
        }
      }
      tGroup.rotation.y = 0.65;
    } else if (t.kind === 'bunker') {
      const base = new THREE.Mesh(new THREE.CylinderGeometry(3.8, 4.4, 1.8, 8), concreteMat.clone());
      base.position.y = 0.9;
      tGroup.add(base);
      heatMeshes.push(base);

      const roof = new THREE.Mesh(new THREE.CylinderGeometry(4.2, 4.2, 0.45, 8), woodMat);
      roof.position.y = 1.95;
      tGroup.add(roof);

      const embrasure = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.4, 0.6), darkMetalMat);
      embrasure.position.set(0, 1.2, 3.6);
      tGroup.add(embrasure);

      for (const side of [-1, 1]) {
        const berm = new THREE.Mesh(new THREE.BoxGeometry(6.5, 1.1, 1.6), woodMat);
        berm.position.set(side * 6.2, 0.5, -0.8);
        berm.rotation.y = side * 0.25;
        tGroup.add(berm);
      }
    } else if (t.kind === 'truck') {
      const cabMat = armorMat.clone();
      const cab = new THREE.Mesh(new THREE.BoxGeometry(2.3, 1.7, 2.0), cabMat);
      cab.position.set(0, 1.55, 2.1);
      tGroup.add(cab);
      heatMeshes.push(cab);

      const bed = new THREE.Mesh(new THREE.BoxGeometry(2.45, 1.8, 4.6), cabMat);
      bed.position.set(0, 1.75, -1.4);
      tGroup.add(bed);
      heatMeshes.push(bed);

      const chassis = new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.4, 6.8), darkMetalMat);
      chassis.position.set(0, 0.75, 0.1);
      tGroup.add(chassis);

      const wheelGeo = new THREE.CylinderGeometry(0.52, 0.52, 0.36, 12);
      wheelGeo.rotateZ(Math.PI / 2);
      for (const side of [-1, 1]) {
        for (const wz of [-2.4, -1.1, 2.1]) {
          const w = new THREE.Mesh(wheelGeo, darkMetalMat);
          w.position.set(side * 1.15, 0.52, wz);
          tGroup.add(w);
        }
      }
      tGroup.rotation.y = -0.45;
    } else {
      const pitWall = new THREE.Mesh(
        new THREE.TorusGeometry(3.4, 0.65, 8, 18),
        woodMat
      );
      pitWall.rotation.x = Math.PI / 2;
      pitWall.position.y = 0.45;
      tGroup.add(pitWall);

      for (const offset of [-1.2, 1.2]) {
        const tube = new THREE.Mesh(
          new THREE.CylinderGeometry(0.11, 0.13, 1.9, 12),
          darkMetalMat.clone()
        );
        tube.position.set(offset, 1.0, 0);
        tube.rotation.x = 0.35;
        tGroup.add(tube);
        heatMeshes.push(tube);
      }

      const crate = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.7, 0.9), armorMat.clone());
      crate.position.set(0, 0.35, -1.6);
      tGroup.add(crate);
    }

    const ring = new THREE.Mesh(
      new THREE.RingGeometry(t.lethalRadius * 0.96, t.lethalRadius, 36),
      new THREE.MeshBasicMaterial({
        color: 0xd99b26,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.22,
        depthWrite: false,
      })
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.18;
    tGroup.add(ring);

    targetMarkers.set(t.id, tGroup);
    group.add(tGroup);
  }

  return { group, heatMeshes, targetMarkers };
}
