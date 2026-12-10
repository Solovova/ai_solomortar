import * as THREE from 'three';

export interface MortarRig {
  root: THREE.Group;
  turntable: THREE.Group; // Rotates for azimuth around Y
  barrelPivot: THREE.Group; // Elevates barrel around X
  barrelRecoilGroup: THREE.Group; // Slides along barrel axis during recoil
  bipodGroup: THREE.Group; // Follows barrel elevation proportionally
  sightHousing: THREE.Group; // MPM-44M panoramic sight body (stays vertical)
  sightPanoramaHead: THREE.Group; // Rotating panoramic objective head driven by goniometer
  muzzlePoint: THREE.Object3D;
  updatePose: (
    elevationRad: number,
    azimuthRad: number,
    recoilMeters: number,
    goniometerRad?: number
  ) => void;
}

/**
 * Builds a 12-part procedural 120mm Mortar (2B11 / M120 style) with articulated
 * baseplate, turntable, barrel with cooling ribs, shock absorbers, bipod legs,
 * elevating/traversing screws, and MPM-44M optical sight.
 *
 * Coordinate convention:
 * - At azimuthRad = 0, mortar faces North (-Z).
 * - Rotating turntable.rotation.y = -azimuthRad turns clockwise toward East (+X).
 * - Barrel points forward (-Z) & upward (+Y) at elevationRad above horizontal.
 */
export function create120mmMortarRig(metalBump: THREE.CanvasTexture): MortarRig {
  const root = new THREE.Group();
  root.name = 'Mortar120mm';

  // Calibrated PBR materials with >= 0.25 roughness contrast
  const oliveArmorMat = new THREE.MeshStandardMaterial({
    color: 0x3f4a36,
    roughness: 0.62,
    metalness: 0.28,
    bumpMap: metalBump,
    bumpScale: 0.008,
  });

  const gunmetalSteelMat = new THREE.MeshStandardMaterial({
    color: 0x262b2a,
    roughness: 0.32,
    metalness: 0.82,
    bumpMap: metalBump,
    bumpScale: 0.005,
  });

  const chromePistonMat = new THREE.MeshStandardMaterial({
    color: 0xc2c7c9,
    roughness: 0.16,
    metalness: 0.94,
  });

  const brassDialMat = new THREE.MeshStandardMaterial({
    color: 0xb88b3a,
    roughness: 0.28,
    metalness: 0.88,
  });

  const opticGlassMat = new THREE.MeshStandardMaterial({
    color: 0x267e82,
    roughness: 0.08,
    metalness: 0.45,
  });

  // 1. Heavy Circular Corrugated Baseplate (Опорна плита) - anchored at y = 0
  const baseplateGroup = new THREE.Group();
  const baseDisc = new THREE.Mesh(
    new THREE.CylinderGeometry(0.56, 0.62, 0.09, 24),
    oliveArmorMat
  );
  baseDisc.position.y = 0.045;
  baseDisc.castShadow = true;
  baseDisc.receiveShadow = true;
  baseplateGroup.add(baseDisc);

  // Radial stiffening ribs on baseplate
  for (let i = 0; i < 6; i++) {
    const rib = new THREE.Mesh(
      new THREE.BoxGeometry(0.055, 0.07, 0.98),
      oliveArmorMat
    );
    rib.position.y = 0.095;
    rib.rotation.y = (i * Math.PI) / 6;
    rib.castShadow = true;
    baseplateGroup.add(rib);
  }

  // Ball socket cup at center of baseplate
  const socketCup = new THREE.Mesh(
    new THREE.CylinderGeometry(0.16, 0.22, 0.16, 16),
    gunmetalSteelMat
  );
  socketCup.position.y = 0.14;
  socketCup.castShadow = true;
  baseplateGroup.add(socketCup);
  root.add(baseplateGroup);

  // 2. Turntable (rotates with Azimuth around Y)
  const turntable = new THREE.Group();
  turntable.position.set(0, 0, 0);
  root.add(turntable);

  // 3. Barrel Pivot at ball-socket center (y = 0.18)
  const barrelPivot = new THREE.Group();
  barrelPivot.position.set(0, 0.18, 0);
  turntable.add(barrelPivot);

  // Recoil group moves along local barrel axis (+Y in barrel space before tilting, or let's build barrel along -Z/+Y!)
  // Let's build the barrel along +Y in barrelPivot local space, and then pitch barrelPivot.rotation.x = -(Math.PI/2 - elevationRad)
  // Wait: Check Three.js right-hand rotation around +X:
  // If barrel initially points straight UP (+Y: (0, 1, 0)):
  // Rotating around +X by angle phi: y' = y*cos(phi) - z*sin(phi), z' = y*sin(phi) + z*cos(phi).
  // For phi < 0 (negative rotation.x), z' = sin(phi) < 0 -> tilts toward -Z (North)!
  // Specifically, if elevation from horizon is E (e.g. 45°..85°), angle from +Y toward -Z is (PI/2 - E).
  // So rotation.x = -(Math.PI / 2 - elevationRad)!
  // Let's verify: E = 90° (PI/2) -> rotation.x = 0 -> points straight up (+Y).
  // E = 45° (PI/4) -> rotation.x = -PI/4 -> points forward (-Z) and up (+Y) at 45°!
  // E = 0° -> rotation.x = -PI/2 -> points straight North (-Z)!
  // That is super clean and unambiguous!

  const barrelRecoilGroup = new THREE.Group();
  barrelPivot.add(barrelRecoilGroup);

  // 4. Breech cap & ball stud
  const breechBall = new THREE.Mesh(
    new THREE.SphereGeometry(0.095, 16, 12),
    gunmetalSteelMat
  );
  breechBall.position.y = 0;
  barrelRecoilGroup.add(breechBall);

  const breechCap = new THREE.Mesh(
    new THREE.CylinderGeometry(0.092, 0.088, 0.22, 20),
    gunmetalSteelMat
  );
  breechCap.position.y = 0.14;
  breechCap.castShadow = true;
  barrelRecoilGroup.add(breechCap);

  // 5. Main 120mm Mortar Tube (1.76m length, stepped LatheGeometry profile)
  const barrelProfile = [
    new THREE.Vector2(0.0, 0.22),
    new THREE.Vector2(0.09, 0.22),
    new THREE.Vector2(0.09, 0.52),
    new THREE.Vector2(0.078, 0.56),
    new THREE.Vector2(0.078, 1.58),
    new THREE.Vector2(0.088, 1.62), // reinforced muzzle collar
    new THREE.Vector2(0.088, 1.78),
    new THREE.Vector2(0.062, 1.78), // bore rim
    new THREE.Vector2(0.06, 0.4), // inner bore wall
  ];
  const barrelGeo = new THREE.LatheGeometry(barrelProfile, 24);
  const barrelMesh = new THREE.Mesh(barrelGeo, oliveArmorMat);
  barrelMesh.castShadow = true;
  barrelMesh.receiveShadow = true;
  barrelRecoilGroup.add(barrelMesh);

  // Cooling fins / reinforcing rings near breech
  for (let i = 0; i < 4; i++) {
    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(0.086, 0.008, 8, 24),
      gunmetalSteelMat
    );
    ring.rotation.x = Math.PI / 2;
    ring.position.y = 0.34 + i * 0.06;
    barrelRecoilGroup.add(ring);
  }

  // Clamp collar where shock absorbers & bipod attach (~1.05m up barrel)
  const collar = new THREE.Mesh(
    new THREE.CylinderGeometry(0.105, 0.105, 0.18, 20),
    gunmetalSteelMat
  );
  collar.position.y = 1.05;
  collar.castShadow = true;
  barrelRecoilGroup.add(collar);

  // Dual Hydraulic Shock Absorbers flanking the barrel collar
  for (const side of [-1, 1]) {
    const cyl = new THREE.Mesh(
      new THREE.CylinderGeometry(0.028, 0.028, 0.36, 12),
      oliveArmorMat
    );
    cyl.position.set(side * 0.12, 0.96, 0.04);
    cyl.castShadow = true;
    barrelRecoilGroup.add(cyl);

    const piston = new THREE.Mesh(
      new THREE.CylinderGeometry(0.016, 0.016, 0.24, 10),
      chromePistonMat
    );
    piston.position.set(side * 0.12, 1.18, 0.04);
    barrelRecoilGroup.add(piston);
  }

  // Muzzle helper point for shell spawn & muzzle flash
  const muzzlePoint = new THREE.Object3D();
  muzzlePoint.position.set(0, 1.82, 0);
  barrelRecoilGroup.add(muzzlePoint);

  // 6. MPM-44M Panoramic Optical Mortar Sight mounted on left of collar
  const sightHousing = new THREE.Group();
  sightHousing.position.set(-0.18, 1.08, -0.02);
  barrelPivot.add(sightHousing);

  const sightBracket = new THREE.Mesh(
    new THREE.BoxGeometry(0.11, 0.05, 0.06),
    gunmetalSteelMat
  );
  sightBracket.position.set(0.05, 0, 0);
  sightHousing.add(sightBracket);

  const sightBody = new THREE.Mesh(
    new THREE.CylinderGeometry(0.034, 0.04, 0.15, 16),
    oliveArmorMat
  );
  sightBody.position.set(-0.02, 0.055, 0);
  sightHousing.add(sightBody);

  const elevationDrum = new THREE.Mesh(
    new THREE.CylinderGeometry(0.028, 0.028, 0.032, 16),
    brassDialMat
  );
  elevationDrum.rotation.z = Math.PI / 2;
  elevationDrum.position.set(-0.068, 0.03, 0);
  sightHousing.add(elevationDrum);

  // Fixed gunner eyepiece on lower rear of sight body
  const eyepieceTube = new THREE.Mesh(
    new THREE.CylinderGeometry(0.015, 0.018, 0.048, 12),
    gunmetalSteelMat
  );
  eyepieceTube.rotation.x = Math.PI / 2;
  eyepieceTube.position.set(-0.02, 0.035, 0.042);
  sightHousing.add(eyepieceTube);

  // Rotating MPM-44M Panoramic Objective Head (rotates horizontally by goniometerMils relative to barrel)
  const sightPanoramaHead = new THREE.Group();
  sightPanoramaHead.position.set(-0.02, 0.145, 0);
  sightHousing.add(sightPanoramaHead);

  const goniometerRing = new THREE.Mesh(
    new THREE.CylinderGeometry(0.039, 0.039, 0.022, 18),
    brassDialMat
  );
  goniometerRing.position.set(0, -0.005, 0);
  sightPanoramaHead.add(goniometerRing);

  const panoramaTurret = new THREE.Mesh(
    new THREE.BoxGeometry(0.054, 0.052, 0.058),
    oliveArmorMat
  );
  panoramaTurret.position.set(0, 0.028, 0);
  panoramaTurret.castShadow = true;
  sightPanoramaHead.add(panoramaTurret);

  // Forward-pointing objective barrel & optical glass along -Z in sightPanoramaHead local space
  const objectiveHood = new THREE.Mesh(
    new THREE.CylinderGeometry(0.023, 0.026, 0.06, 14),
    gunmetalSteelMat
  );
  objectiveHood.rotation.x = Math.PI / 2;
  objectiveHood.position.set(0, 0.03, -0.044);
  sightPanoramaHead.add(objectiveHood);

  const sightLens = new THREE.Mesh(
    new THREE.CylinderGeometry(0.018, 0.018, 0.012, 14),
    opticGlassMat
  );
  sightLens.rotation.x = Math.PI / 2;
  sightLens.position.set(0, 0.03, -0.072);
  sightPanoramaHead.add(sightLens);

  // Brass collimator aiming rib on top of panoramic head showing objective look direction
  const visorIndex = new THREE.Mesh(
    new THREE.BoxGeometry(0.009, 0.011, 0.046),
    brassDialMat
  );
  visorIndex.position.set(0, 0.058, -0.016);
  sightPanoramaHead.add(visorIndex);

  // 7. Articulated Bipod Assembly (Двонога-лафет) planted forward (-Z) on ground
  const bipodGroup = new THREE.Group();
  turntable.add(bipodGroup);

  const elevatingGearTube = new THREE.Mesh(
    new THREE.CylinderGeometry(0.035, 0.042, 0.72, 12),
    gunmetalSteelMat
  );
  elevatingGearTube.position.set(0, 0.72, -0.58);
  elevatingGearTube.rotation.x = 0.18;
  elevatingGearTube.castShadow = true;
  bipodGroup.add(elevatingGearTube);

  const elevScrew = new THREE.Mesh(
    new THREE.CylinderGeometry(0.018, 0.018, 0.36, 10),
    chromePistonMat
  );
  elevScrew.position.set(0, 1.05, -0.51);
  elevScrew.rotation.x = 0.18;
  bipodGroup.add(elevScrew);

  // Traversing handwheel & cross-beam
  const crossBeam = new THREE.Mesh(
    new THREE.CylinderGeometry(0.026, 0.026, 0.44, 12),
    oliveArmorMat
  );
  crossBeam.rotation.z = Math.PI / 2;
  crossBeam.position.set(0, 1.08, -0.44);
  bipodGroup.add(crossBeam);

  const handwheel = new THREE.Mesh(
    new THREE.TorusGeometry(0.065, 0.01, 8, 16),
    brassDialMat
  );
  handwheel.rotation.y = Math.PI / 2;
  handwheel.position.set(0.24, 1.08, -0.44);
  bipodGroup.add(handwheel);

  // Two splayed bipod legs with spiked feet touching ground (y = 0)
  for (const side of [-1, 1]) {
    const legCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0, 0.88, -0.56),
      new THREE.Vector3(side * 0.28, 0.46, -0.68),
      new THREE.Vector3(side * 0.52, 0.03, -0.82),
    ]);
    const legGeo = new THREE.TubeGeometry(legCurve, 10, 0.026, 8, false);
    const legMesh = new THREE.Mesh(legGeo, oliveArmorMat);
    legMesh.castShadow = true;
    bipodGroup.add(legMesh);

    const footPad = new THREE.Mesh(
      new THREE.BoxGeometry(0.11, 0.04, 0.14),
      gunmetalSteelMat
    );
    footPad.position.set(side * 0.52, 0.02, -0.82);
    footPad.castShadow = true;
    bipodGroup.add(footPad);
  }

  // Articulation updater
  const updatePose = (
    elevationRad: number,
    azimuthRad: number,
    recoilMeters: number,
    goniometerRad = Math.PI
  ) => {
    turntable.rotation.y = -azimuthRad;
    barrelPivot.rotation.x = -(Math.PI / 2 - elevationRad);
    barrelRecoilGroup.position.y = -recoilMeters;
    // Keep sight housing upright vertically relative to world horizon
    sightHousing.rotation.x = Math.PI / 2 - elevationRad;
    // MPM-44M goniometer: 30-00 (PI rad) points opposite the barrel (+Z),
    // 00-00 points forward along barrel (-Z), and increasing goniometer turns CCW
    // (30-00 -> 45-00 turns CCW toward +X right; 30-00 -> 15-00 turns CW toward -X left).
    sightPanoramaHead.rotation.y = goniometerRad;
    // Subtle bipod pitch follow to stay aligned with collar height
    const pitchDelta = (elevationRad - THREE.MathUtils.degToRad(60)) * 0.22;
    bipodGroup.position.z = pitchDelta * 0.35;
  };

  // Initialize default pose (60° elevation, North, 30-00 opposite barrel)
  updatePose(THREE.MathUtils.degToRad(60), 0, 0, Math.PI);

  return {
    root,
    turntable,
    barrelPivot,
    barrelRecoilGroup,
    bipodGroup,
    sightHousing,
    sightPanoramaHead,
    muzzlePoint,
    updatePose,
  };
}
