import * as THREE from 'three';
import { groundHeightAt } from '../simulation/terrain';
import { TargetInfo } from '../simulation/types';

export interface FiringPositionTextures {
  pitEarthMap: THREE.CanvasTexture;
  pitEarthBump: THREE.CanvasTexture;
  sandbagMap: THREE.CanvasTexture;
  sandbagBump: THREE.CanvasTexture;
  woodPlankMap: THREE.CanvasTexture;
  ammoCrateMap: THREE.CanvasTexture;
  shellBodyMap: THREE.CanvasTexture;
  camoNetMap: THREE.CanvasTexture;
  stakeTexture: THREE.CanvasTexture;
  contactShadowTex: THREE.CanvasTexture;
}

/**
 * Builds the continuous 6400m x 6400m rolling steppe terrain mesh centered over the firing corridor.
 */
export function createTerrainMesh(
  terrainMap: THREE.CanvasTexture,
  bumpMap: THREE.CanvasTexture
): { mesh: THREE.Mesh; material: THREE.MeshStandardMaterial } {
  const width = 6400;
  const depth = 6400;
  const segs = 144;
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

  const material = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: terrainMap,
    bumpMap,
    bumpScale: 0.45,
    roughness: 0.92,
    metalness: 0.02,
  });

  const mesh = new THREE.Mesh(geo, material);
  mesh.receiveShadow = true;
  mesh.name = 'SteppeTerrain';
  return { mesh, material };
}

/**
 * Builds an authentic, high-detail 120mm ОФ-843Б fin-stabilized mortar shell:
 * - Cast-iron teardrop warhead with yellow HE band, stencil ring, and bourrelet grooves
 * - Machined M-12 / ГВМЗ-7 stepped aluminum & brass nose fuze
 * - Perforated steel tail boom with primer base
 * - 3 stacked annular propellant charge increments
 * - 8 swept trapezoidal stamped-steel stabilizer fins
 */
export function create120mmShellMesh(
  shellBodyMap: THREE.CanvasTexture,
  scaleMul = 1.0,
  visible = false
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

  // 1. Primary ignition primer cap at base of tail boom
  const primerBase = new THREE.Mesh(
    new THREE.CylinderGeometry(0.02, 0.02, 0.022, 14),
    brassMat
  );
  primerBase.position.y = 0.011;
  primerBase.castShadow = true;
  shell.add(primerBase);

  // 2. Perforated steel tail boom tube (y = 0.02 .. 0.23)
  const tailTube = new THREE.Mesh(
    new THREE.CylinderGeometry(0.017, 0.0185, 0.21, 14),
    gunmetalMat
  );
  tailTube.position.y = 0.125;
  tailTube.castShadow = true;
  shell.add(tailTube);

  // Gas vent hole rings along tail boom
  for (const vy of [0.145, 0.175, 0.205]) {
    const ventCollar = new THREE.Mesh(
      new THREE.TorusGeometry(0.018, 0.0022, 6, 14),
      gunmetalMat
    );
    ventCollar.rotation.x = Math.PI / 2;
    ventCollar.position.y = vy;
    shell.add(ventCollar);
  }

  // 3. 3 Stacked annular propellant charge increment bags (порохові заряди)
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

  // 4. 8 Swept trapezoidal stamped-steel stabilizer fins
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

  // 5. Cast-iron streamlined 120mm ОФ-843Б warhead (11 evenly indexed points -> UV v=0..1)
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

  // 6. Precision-machined bourrelet steel edges
  for (const by of [0.39, 0.445]) {
    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(0.0604, 0.002, 6, 20),
      steelMat
    );
    ring.rotation.x = Math.PI / 2;
    ring.position.y = by;
    shell.add(ring);
  }

  // 7. Brass threaded fuze adapter collar
  const fuzeCollar = new THREE.Mesh(
    new THREE.CylinderGeometry(0.024, 0.0265, 0.024, 16),
    brassMat
  );
  fuzeCollar.position.y = 0.63;
  fuzeCollar.castShadow = true;
  shell.add(fuzeCollar);

  // 8. M-12 / ГВМЗ-7 stepped nose fuze & striker tip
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
 * Builds the prepared 120mm Mortar Firing Position (ОГП):
 * - Dug-out pit floor & sculpted U-shaped earthen berm parapet
 * - Timber duckboard crew planks around baseplate
 * - 3 staggered courses of rounded burlap sandbags
 * - Opened & closed 120mm ОФ-843Б ammo crates with 1:1 realistic shells inside
 * - Ready-to-fire upright shell rack right beside the loader
 * - Overhead flank camouflage net canopy on timber posts
 * - PAB-2M aiming circle (Бусоль) on tripod, entrenching shovel, & 2 aiming stakes
 */
export function createFiringPositionProps(tex: FiringPositionTextures): THREE.Group {
  const group = new THREE.Group();
  const baseY = groundHeightAt(0, 0);
  group.position.set(0, baseY, 0);

  // 1. Compacted dug-out pit floor
  const pitFloor = new THREE.Mesh(
    new THREE.CircleGeometry(6.6, 40),
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: tex.pitEarthMap,
      bumpMap: tex.pitEarthBump,
      bumpScale: 0.08,
      roughness: 0.96,
      metalness: 0.0,
    })
  );
  pitFloor.rotation.x = -Math.PI / 2;
  pitFloor.position.y = 0.025;
  pitFloor.receiveShadow = true;
  group.add(pitFloor);

  // 2. Sculpted U-shaped outer earthen berm parapet (breech entrance open at South +Z)
  const bermProfile = [
    new THREE.Vector2(2.85, 0.0),
    new THREE.Vector2(3.15, 0.34),
    new THREE.Vector2(3.65, 0.56),
    new THREE.Vector2(4.35, 0.42),
    new THREE.Vector2(5.45, 0.0),
  ];
  const bermGeo = new THREE.LatheGeometry(bermProfile, 36, Math.PI * 0.68, Math.PI * 1.64);
  const bermMat = new THREE.MeshStandardMaterial({
    color: 0x61553d,
    bumpMap: tex.pitEarthBump,
    bumpScale: 0.14,
    roughness: 0.97,
    metalness: 0.0,
  });
  const berm = new THREE.Mesh(bermGeo, bermMat);
  berm.receiveShadow = true;
  berm.castShadow = true;
  group.add(berm);

  // 3. Timber Duckboard Crew Floor Planks flanking the mortar baseplate
  const woodMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: tex.woodPlankMap,
    roughness: 0.88,
    metalness: 0.03,
  });
  for (const [dx, dz, rotY] of [
    [-1.18, 0.55, 0.12],
    [1.15, 0.58, -0.14],
    [0.0, 1.38, Math.PI / 2],
  ] as [number, number, number][]) {
    const board = new THREE.Mesh(new THREE.BoxGeometry(0.85, 0.045, 1.45), woodMat);
    board.position.set(dx, 0.045, dz);
    board.rotation.y = rotY;
    board.receiveShadow = true;
    board.castShadow = true;
    group.add(board);
  }

  // Soft contact shadow directly under mortar baseplate
  const shadowDisc = new THREE.Mesh(
    new THREE.PlaneGeometry(2.6, 2.6),
    new THREE.MeshBasicMaterial({
      map: tex.contactShadowTex,
      transparent: true,
      opacity: 0.52,
      depthWrite: false,
    })
  );
  shadowDisc.rotation.x = -Math.PI / 2;
  shadowDisc.position.y = 0.042;
  group.add(shadowDisc);

  // 4. 3-Course Rounded Burlap Sandbag Revetment (InstancedMesh)
  const bagGeo = new THREE.SphereGeometry(0.5, 10, 8);
  bagGeo.scale(0.66, 0.23, 0.38);
  const bagMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: tex.sandbagMap,
    bumpMap: tex.sandbagBump,
    bumpScale: 0.04,
    roughness: 0.95,
    metalness: 0.0,
  });

  const layers = 3;
  const countInLayer = 22;
  const bagCount = layers * countInLayer;
  const bags = new THREE.InstancedMesh(bagGeo, bagMat, bagCount);
  bags.castShadow = true;
  bags.receiveShadow = true;

  const dummy = new THREE.Object3D();
  const bagColor = new THREE.Color();
  let seed = 773;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) % 4294967296;
    return seed / 4294967296;
  };

  let idx = 0;
  for (let layer = 0; layer < layers; layer++) {
    const stagger = (layer % 2) * 0.038;
    for (let i = 0; i < countInLayer; i++) {
      const angle = (i / countInLayer) * Math.PI * 1.62 + Math.PI * 0.69 + stagger;
      const radius = 3.04 + (layer % 2) * 0.06;
      dummy.position.set(
        Math.cos(angle) * radius,
        0.11 + layer * 0.19,
        Math.sin(angle) * radius
      );
      dummy.rotation.set(
        (rand() - 0.5) * 0.05,
        -angle + Math.PI / 2,
        (rand() - 0.5) * 0.06
      );
      const s = 0.94 + rand() * 0.14;
      dummy.scale.set(s, 0.92 + rand() * 0.12, s);
      dummy.updateMatrix();
      bags.setMatrixAt(idx, dummy.matrix);

      bagColor.setRGB(0.9 + rand() * 0.12, 0.88 + rand() * 0.1, 0.85 + rand() * 0.1);
      bags.setColorAt(idx, bagColor);
      idx++;
    }
  }
  bags.computeBoundingSphere();
  group.add(bags);

  // 5. Military 120mm Stenciled Ammo Crates + Open Crate with Realistic Shells Inside
  const crateMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: tex.ammoCrateMap,
    roughness: 0.82,
    metalness: 0.06,
  });
  const ironMat = new THREE.MeshStandardMaterial({
    color: 0x262925,
    roughness: 0.45,
    metalness: 0.72,
  });

  // Closed stacked crates on right side
  for (let c = 0; c < 2; c++) {
    const crate = new THREE.Group();
    const box = new THREE.Mesh(new THREE.BoxGeometry(0.92, 0.32, 0.44), crateMat);
    box.position.y = 0.16;
    box.castShadow = true;
    box.receiveShadow = true;
    crate.add(box);

    for (const sx of [-0.34, 0.34]) {
      const strap = new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.33, 0.45), ironMat);
      strap.position.set(sx, 0.16, 0);
      crate.add(strap);
    }
    crate.position.set(2.05, c * 0.32, -0.45);
    crate.rotation.y = -0.38 + c * 0.08;
    group.add(crate);
  }

  // Open Ammo Crate right in loader foreground showing 2 horizontal 120mm shells
  const openCrate = new THREE.Group();
  openCrate.position.set(1.62, 0.02, 0.92);
  openCrate.rotation.y = -0.58;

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
  // Open hinged lid propped back (-z) away from camera view
  const lid = new THREE.Mesh(new THREE.BoxGeometry(0.92, 0.035, 0.46), crateMat);
  lid.position.set(0, 0.36, -0.32);
  lid.rotation.x = -1.12;
  lid.castShadow = true;
  openCrate.add(lid);

  // Wooden notched dividers inside open crate
  for (const dx of [-0.18, 0.14]) {
    const cradle = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.08, 0.38), woodMat);
    cradle.position.set(dx, 0.08, 0);
    openCrate.add(cradle);
  }

  // 2 Realistic 120mm ОФ-843Б rounds cradled horizontally inside the open crate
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

  // 6. Flank Camouflage Net Canopy (poles aligned cleanly to all 4 net corners)
  const camoCanopy = new THREE.Group();
  camoCanopy.position.set(-2.22, 0, 0.22);
  camoCanopy.rotation.y = 0.22;
  const postMat = woodMat;
  const canopyW = 2.35;
  const canopyD = 3.1;
  const canopyH = 1.98;
  for (const [px, pz, ph] of [
    [-canopyW * 0.5, -canopyD * 0.5, canopyH],
    [canopyW * 0.5, -canopyD * 0.5, canopyH + 0.08],
    [-canopyW * 0.5, canopyD * 0.5, canopyH - 0.06],
    [canopyW * 0.5, canopyD * 0.5, canopyH + 0.04],
  ] as [number, number, number][]) {
    const pole = new THREE.Mesh(
      new THREE.CylinderGeometry(0.035, 0.045, ph, 8),
      postMat
    );
    pole.position.set(px, ph * 0.5, pz);
    pole.castShadow = true;
    camoCanopy.add(pole);
  }

  const netGeo = new THREE.PlaneGeometry(canopyW, canopyD, 10, 10);
  netGeo.rotateX(-Math.PI / 2);
  const netPos = netGeo.attributes.position;
  for (let i = 0; i < netPos.count; i++) {
    const nx = netPos.getX(i);
    const nz = netPos.getZ(i);
    const sag = 0.16 * (1 - (nx * nx) / 1.44) * (1 - (nz * nz) / 2.56);
    netPos.setY(i, -Math.max(0, sag));
  }
  netGeo.computeVertexNormals();
  const netMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: tex.camoNetMap,
    alphaTest: 0.42,
    side: THREE.DoubleSide,
    roughness: 0.92,
    metalness: 0.02,
  });
  const netMesh = new THREE.Mesh(netGeo, netMat);
  netMesh.position.set(0, canopyH, 0);
  netMesh.castShadow = true;
  camoCanopy.add(netMesh);
  group.add(camoCanopy);

  // 7. PAB-2M Aiming Circle (Бусоль) on Wooden Tripod at rear-left of pit
  const bussole = new THREE.Group();
  bussole.position.set(-1.68, 0.02, 1.48);
  for (let i = 0; i < 3; i++) {
    const a = (i * Math.PI * 2) / 3 + 0.3;
    const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.014, 1.28, 7), woodMat);
    leg.position.set(Math.cos(a) * 0.24, 0.6, Math.sin(a) * 0.24);
    leg.rotation.z = Math.cos(a) * 0.36;
    leg.rotation.x = -Math.sin(a) * 0.36;
    leg.castShadow = true;
    bussole.add(leg);
  }
  const tripodHead = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.08, 0.06, 12), ironMat);
  tripodHead.position.y = 1.18;
  bussole.add(tripodHead);
  const periscope = new THREE.Mesh(
    new THREE.CylinderGeometry(0.036, 0.042, 0.22, 12),
    new THREE.MeshStandardMaterial({ color: 0x3b4832, roughness: 0.55, metalness: 0.35 })
  );
  periscope.position.y = 1.31;
  periscope.castShadow = true;
  bussole.add(periscope);
  group.add(bussole);

  // 8. Entrenching Shovel leaning against front-right sandbag parapet
  const shovel = new THREE.Group();
  shovel.position.set(2.48, 0.32, -1.35);
  shovel.rotation.set(0.32, -0.5, -0.2);
  const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.95, 8), woodMat);
  handle.position.y = 0.25;
  shovel.add(handle);
  const spade = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.24, 0.015), ironMat);
  spade.position.y = -0.28;
  shovel.add(spade);
  group.add(shovel);

  // 9. Two Red-White Aiming Stakes (Віхи) planted along NW aiming line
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

/**
 * Instanced trees & boulders scattered outside the firing pad for natural horizon depth.
 */
export function createEnvironmentFoliage(): THREE.Group {
  const group = new THREE.Group();

  const trunkGeo = new THREE.CylinderGeometry(0.18, 0.32, 3.6, 7);
  trunkGeo.translate(0, 1.8, 0);
  const trunkMat = new THREE.MeshStandardMaterial({
    color: 0x463829,
    roughness: 0.95,
  });

  const canopyGeo = new THREE.ConeGeometry(1.85, 5.4, 7);
  canopyGeo.translate(0, 5.2, 0);
  const canopyMat = new THREE.MeshStandardMaterial({
    color: 0x2f4329,
    roughness: 0.88,
  });

  const count = 260;
  const trunks = new THREE.InstancedMesh(trunkGeo, trunkMat, count);
  const canopies = new THREE.InstancedMesh(canopyGeo, canopyMat, count);
  const dummy = new THREE.Object3D();
  const color = new THREE.Color();

  let seed = 4217;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) % 4294967296;
    return seed / 4294967296;
  };

  for (let i = 0; i < count; i++) {
    let x = (rand() - 0.5) * 4400;
    let z = -3800 + rand() * 4400;
    if (Math.hypot(x, z) < 55) {
      x += 90;
    }
    const y = groundHeightAt(x, z);
    const scale = 0.75 + rand() * 0.75;
    dummy.position.set(x, y - 0.1, z);
    dummy.rotation.set(0, rand() * Math.PI * 2, 0);
    dummy.scale.set(scale, scale * (0.85 + rand() * 0.3), scale);
    dummy.updateMatrix();
    trunks.setMatrixAt(i, dummy.matrix);
    canopies.setMatrixAt(i, dummy.matrix);

    color.setHSL(0.27 + (rand() - 0.5) * 0.05, 0.28, 0.2 + rand() * 0.1);
    canopies.setColorAt(i, color);
  }

  trunks.computeBoundingSphere();
  canopies.computeBoundingSphere();
  group.add(trunks, canopies);
  return group;
}
