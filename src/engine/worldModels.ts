import * as THREE from 'three';
import { groundHeightAt } from '../simulation/terrain';
import { TargetInfo } from '../simulation/types';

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
  // Shift toward North (-Z) so firing position (0,0) has ~4600m downrange North and ~1800m South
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
 * Builds the 120mm Mortar Firing Position (ОГП): earth berm ring, sandbags,
 * wooden 120mm ammo crates, and 2 red-white striped aiming stakes (Віхи).
 */
export function createFiringPositionProps(
  stakeTexture: THREE.CanvasTexture,
  contactShadowTex: THREE.CanvasTexture
): THREE.Group {
  const group = new THREE.Group();
  const baseY = groundHeightAt(0, 0);
  group.position.set(0, baseY, 0);

  // Compacted earth firing pit floor
  const pitFloor = new THREE.Mesh(
    new THREE.CircleGeometry(6.5, 32),
    new THREE.MeshStandardMaterial({
      color: 0x5c5340,
      roughness: 0.96,
      metalness: 0.0,
    })
  );
  pitFloor.rotation.x = -Math.PI / 2;
  pitFloor.position.y = 0.025;
  pitFloor.receiveShadow = true;
  group.add(pitFloor);

  // Soft contact shadow directly under mortar baseplate
  const shadowDisc = new THREE.Mesh(
    new THREE.PlaneGeometry(2.6, 2.6),
    new THREE.MeshBasicMaterial({
      map: contactShadowTex,
      transparent: true,
      opacity: 0.48,
      depthWrite: false,
    })
  );
  shadowDisc.rotation.x = -Math.PI / 2;
  shadowDisc.position.y = 0.04;
  group.add(shadowDisc);

  // Low circular sandbag revetment (InstancedMesh for crisp low draw-call wall)
  const bagGeo = new THREE.BoxGeometry(0.62, 0.22, 0.34);
  const bagMat = new THREE.MeshStandardMaterial({
    color: 0x8a7d60,
    roughness: 0.95,
    metalness: 0.0,
  });

  const bagCount = 44;
  const bags = new THREE.InstancedMesh(bagGeo, bagMat, bagCount);
  bags.castShadow = true;
  bags.receiveShadow = true;
  const dummy = new THREE.Object3D();
  let idx = 0;
  for (let layer = 0; layer < 2; layer++) {
    const countInLayer = 22;
    for (let i = 0; i < countInLayer; i++) {
      // Leave an entry gap at the rear (+Z)
      const angle = (i / countInLayer) * Math.PI * 1.68 + Math.PI * 0.66;
      const radius = 3.15 + (layer % 2) * 0.08;
      dummy.position.set(
        Math.cos(angle) * radius,
        0.11 + layer * 0.21,
        Math.sin(angle) * radius
      );
      dummy.rotation.set(0, -angle + Math.PI / 2, (Math.random() - 0.5) * 0.04);
      const s = 0.94 + Math.random() * 0.14;
      dummy.scale.set(s, 0.95 + Math.random() * 0.1, s);
      dummy.updateMatrix();
      bags.setMatrixAt(idx++, dummy.matrix);
    }
  }
  bags.computeBoundingSphere();
  group.add(bags);

  // Wooden 120mm HE ammunition crates + stacked mortar shells
  const crateMat = new THREE.MeshStandardMaterial({
    color: 0x4b5332,
    roughness: 0.85,
    metalness: 0.05,
  });
  const crateTrimMat = new THREE.MeshStandardMaterial({
    color: 0x262922,
    roughness: 0.5,
    metalness: 0.6,
  });

  for (let c = 0; c < 3; c++) {
    const crate = new THREE.Group();
    const box = new THREE.Mesh(new THREE.BoxGeometry(0.92, 0.34, 0.44), crateMat);
    box.position.y = 0.17;
    box.castShadow = true;
    box.receiveShadow = true;
    crate.add(box);

    const strapL = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.35, 0.45), crateTrimMat);
    strapL.position.set(-0.32, 0.175, 0);
    const strapR = strapL.clone();
    strapR.position.x = 0.32;
    crate.add(strapL, strapR);

    crate.position.set(1.85 + (c % 2) * 0.18, c === 2 ? 0.34 : 0, 0.65 + (c === 1 ? 0.52 : 0));
    crate.rotation.y = -0.35 + c * 0.12;
    group.add(crate);
  }

  // Two Red-White Aiming Stakes (Віхи) planted ~8m and ~16m along North-West aiming line
  const stakeGeo = new THREE.CylinderGeometry(0.025, 0.025, 1.5, 10);
  const stakeMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: stakeTexture,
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
      // Composite 8-wheel armored personnel carrier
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

      // 8 wheels (4 per side)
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
      // Concrete pillbox + timber roof + sandbag trench parapet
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

      // Flanking trench berms
      for (const side of [-1, 1]) {
        const berm = new THREE.Mesh(new THREE.BoxGeometry(6.5, 1.1, 1.6), woodMat);
        berm.position.set(side * 6.2, 0.5, -0.8);
        berm.rotation.y = side * 0.25;
        tGroup.add(berm);
      }
    } else if (t.kind === 'truck') {
      // Military supply truck (cab + cargo bed + canvas canopy + 6 wheels)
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
      // Enemy mortar pit with two tubes + ammo stacks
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

    // Subtle ground target ring (visible only closely, realistic chalk/dirt disturbance)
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

  // Deterministic pseudo-random scatter so layout is consistent
  let seed = 4217;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) % 4294967296;
    return seed / 4294967296;
  };

  for (let i = 0; i < count; i++) {
    let x = (rand() - 0.5) * 4400;
    let z = -3800 + rand() * 4400;
    // Keep firing pad and direct target pads clear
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

/**
 * Creates a composite 120mm fin-stabilized mortar shell mesh.
 */
export function create120mmShellMesh(): THREE.Group {
  const shell = new THREE.Group();

  const bodyMat = new THREE.MeshStandardMaterial({
    color: 0x3b4430,
    roughness: 0.4,
    metalness: 0.55,
  });
  const fuseMat = new THREE.MeshStandardMaterial({
    color: 0xc5c8cc,
    roughness: 0.22,
    metalness: 0.85,
  });

  // Teardrop warhead profile along +Y
  const pts = [
    new THREE.Vector2(0.0, 0.0),
    new THREE.Vector2(0.03, 0.14),
    new THREE.Vector2(0.11, 0.26),
    new THREE.Vector2(0.12, 0.42),
    new THREE.Vector2(0.08, 0.56),
    new THREE.Vector2(0.03, 0.65),
    new THREE.Vector2(0.0, 0.67),
  ];
  const body = new THREE.Mesh(new THREE.LatheGeometry(pts, 14), bodyMat);
  shell.add(body);

  // Nose fuze
  const fuze = new THREE.Mesh(new THREE.ConeGeometry(0.036, 0.09, 10), fuseMat);
  fuze.position.y = 0.68;
  shell.add(fuze);

  // 4 tail fins
  const finGeo = new THREE.BoxGeometry(0.18, 0.12, 0.014);
  for (let i = 0; i < 2; i++) {
    const fin = new THREE.Mesh(finGeo, fuseMat);
    fin.position.y = 0.07;
    fin.rotation.y = (i * Math.PI) / 2;
    shell.add(fin);
  }

  // Scale up slightly (2.2x) so shell remains readable against sky/drone view
  shell.scale.setScalar(2.2);
  shell.visible = false;
  return shell;
}
