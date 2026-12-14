import * as THREE from 'three';

export interface MortarRig {
  root: THREE.Group;
  turntable: THREE.Group; // Rotates for azimuth around Y
  barrelPivot: THREE.Group; // Elevates barrel around X
  barrelRecoilGroup: THREE.Group; // Slides along barrel axis during recoil
  bipodGroup: THREE.Group; // Articulated bipod tracking barrel collar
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
 * Builds a high-detail composite 120mm Mortar (2B11 / M120 style) with:
 * - Corrugated stamped steel baseplate with radial ribs, earth spades, gussets, and carry handles
 * - Stepped LatheGeometry 120mm barrel with cooling rings, muzzle safety collar, bore inner chamfer, and dual hydraulic shock absorbers
 * - Articulated bipod-carriage with dynamic collar tracking, Acme elevating screw, spoked traversing/elevating handwheels, and shock struts
 * - Precision MPM-44M panoramic sight with engraved mil-scale drum & goniometer ring, spirit level vials, collimator rib, and AR-coated optical lens
 *
 * Coordinate convention:
 * - At azimuthRad = 0, mortar faces North (-Z).
 * - Rotating turntable.rotation.y = -azimuthRad turns clockwise toward East (+X).
 * - Barrel points forward (-Z) & upward (+Y) at elevationRad above horizontal.
 */
export function create120mmMortarRig(
  metalBump: THREE.CanvasTexture,
  sightScaleTex: THREE.CanvasTexture,
  isSoftwareGl = false
): MortarRig {
  const root = new THREE.Group();
  root.name = 'Mortar120mm';

  // Calibrated PBR materials with strong roughness & metalness contrast
  const oliveArmorMat = new THREE.MeshPhysicalMaterial({
    color: 0x414d37,
    roughness: 0.56,
    metalness: 0.30,
    clearcoat: 0.16,
    clearcoatRoughness: 0.65,
    bumpMap: metalBump,
    bumpScale: 0.009,
  });

  const gunmetalSteelMat = new THREE.MeshPhysicalMaterial({
    color: 0x252a29,
    roughness: 0.30,
    metalness: 0.86,
    anisotropy: 0.45,
    bumpMap: metalBump,
    bumpScale: 0.006,
  });

  const darkBoreMat = new THREE.MeshStandardMaterial({
    color: 0x141716,
    roughness: 0.38,
    metalness: 0.90,
  });

  const chromePistonMat = new THREE.MeshPhysicalMaterial({
    color: 0xc9cfd1,
    roughness: 0.14,
    metalness: 0.96,
    anisotropy: 0.72,
    clearcoat: 0.25,
  });

  const brassDialMat = new THREE.MeshPhysicalMaterial({
    color: 0xc2933f,
    roughness: 0.24,
    metalness: 0.90,
    anisotropy: 0.55,
  });

  const sightScaleMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: sightScaleTex,
    roughness: 0.34,
    metalness: 0.65,
  });

  const rubberMat = new THREE.MeshStandardMaterial({
    color: 0x1a1c1b,
    roughness: 0.90,
    metalness: 0.04,
  });

  const spiritLevelMat = new THREE.MeshStandardMaterial({
    color: 0x9cf068,
    emissive: 0x3b8a24,
    emissiveIntensity: 0.55,
    roughness: 0.12,
    metalness: 0.1,
  });

  const opticGlassMat = new THREE.MeshPhysicalMaterial({
    color: 0x1b7c84,
    roughness: 0.06,
    metalness: 0.28,
    ior: 1.56,
    clearcoat: 1.0,
    clearcoatRoughness: 0.06,
    reflectivity: 0.95,
    transmission: isSoftwareGl ? 0 : 0.35,
    thickness: 0.04,
  });

  // 1. Heavy Circular Stamped Baseplate (Опорна плита 2Б11) - anchored at y = 0
  const baseplateGroup = new THREE.Group();
  const baseProfile = [
    new THREE.Vector2(0.0, 0.02),
    new THREE.Vector2(0.64, 0.02),
    new THREE.Vector2(0.64, 0.055),
    new THREE.Vector2(0.58, 0.095),
    new THREE.Vector2(0.24, 0.105),
    new THREE.Vector2(0.20, 0.14),
    new THREE.Vector2(0.0, 0.14),
  ];
  const baseDiscGeo = new THREE.LatheGeometry(baseProfile, 28);
  const baseDisc = new THREE.Mesh(baseDiscGeo, oliveArmorMat);
  baseDisc.castShadow = true;
  baseDisc.receiveShadow = true;
  baseplateGroup.add(baseDisc);

  // Outer perimeter welded rim ring
  const rimRing = new THREE.Mesh(
    new THREE.TorusGeometry(0.60, 0.024, 8, 32),
    gunmetalSteelMat
  );
  rimRing.rotation.x = Math.PI / 2;
  rimRing.position.y = 0.068;
  rimRing.castShadow = true;
  baseplateGroup.add(rimRing);

  // 6 Radial stiffening ribs + earth anchor cleats + bolt heads
  for (let i = 0; i < 6; i++) {
    const ang = (i * Math.PI) / 6;
    const rib = new THREE.Mesh(
      new THREE.BoxGeometry(0.054, 0.065, 1.08),
      oliveArmorMat
    );
    rib.position.y = 0.098;
    rib.rotation.y = ang;
    rib.castShadow = true;
    rib.receiveShadow = true;
    baseplateGroup.add(rib);

    for (const dir of [-1, 1]) {
      const bolt = new THREE.Mesh(
        new THREE.CylinderGeometry(0.016, 0.016, 0.024, 6),
        gunmetalSteelMat
      );
      bolt.position.set(
        Math.sin(ang) * 0.48 * dir,
        0.132,
        Math.cos(ang) * 0.48 * dir
      );
      baseplateGroup.add(bolt);
    }
  }

  // Two side carrying handles welded to baseplate
  for (const side of [-1, 1]) {
    const handleCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(side * 0.56, 0.08, -0.14),
      new THREE.Vector3(side * 0.66, 0.11, -0.10),
      new THREE.Vector3(side * 0.66, 0.11, 0.10),
      new THREE.Vector3(side * 0.56, 0.08, 0.14),
    ]);
    const handle = new THREE.Mesh(
      new THREE.TubeGeometry(handleCurve, 12, 0.013, 8, false),
      gunmetalSteelMat
    );
    handle.castShadow = true;
    baseplateGroup.add(handle);
  }

  // Central ball socket cup with locking clamp ring
  const socketCup = new THREE.Mesh(
    new THREE.CylinderGeometry(0.165, 0.225, 0.16, 20),
    gunmetalSteelMat
  );
  socketCup.position.y = 0.145;
  socketCup.castShadow = true;
  baseplateGroup.add(socketCup);

  const socketFlange = new THREE.Mesh(
    new THREE.TorusGeometry(0.155, 0.018, 8, 24),
    brassDialMat
  );
  socketFlange.rotation.x = Math.PI / 2;
  socketFlange.position.y = 0.215;
  baseplateGroup.add(socketFlange);
  root.add(baseplateGroup);

  // 2. Turntable (rotates with Azimuth around Y)
  const turntable = new THREE.Group();
  root.add(turntable);

  // 3. Barrel Pivot at ball-socket center (y = 0.18)
  const barrelPivot = new THREE.Group();
  barrelPivot.position.set(0, 0.18, 0);
  turntable.add(barrelPivot);

  const barrelRecoilGroup = new THREE.Group();
  barrelPivot.add(barrelRecoilGroup);

  // 4. Breech ball stud, firing mechanism housing & safety lever
  const breechBall = new THREE.Mesh(
    new THREE.SphereGeometry(0.098, 20, 14),
    gunmetalSteelMat
  );
  barrelRecoilGroup.add(breechBall);

  const breechCap = new THREE.Mesh(
    new THREE.CylinderGeometry(0.094, 0.088, 0.24, 24),
    gunmetalSteelMat
  );
  breechCap.position.y = 0.14;
  breechCap.castShadow = true;
  barrelRecoilGroup.add(breechCap);

  // 5. Main 120mm Mortar Tube (1.80m length, high-precision stepped LatheGeometry)
  const barrelProfile = [
    new THREE.Vector2(0.0, 0.22),
    new THREE.Vector2(0.092, 0.22),
    new THREE.Vector2(0.092, 0.54),
    new THREE.Vector2(0.080, 0.58),
    new THREE.Vector2(0.079, 1.56),
    new THREE.Vector2(0.090, 1.60), // reinforced muzzle swell
    new THREE.Vector2(0.091, 1.76),
    new THREE.Vector2(0.098, 1.78), // muzzle anti-double-load safety lip
    new THREE.Vector2(0.098, 1.805),
    new THREE.Vector2(0.066, 1.805), // chamfered bore crown
    new THREE.Vector2(0.060, 1.78),
    new THREE.Vector2(0.060, 0.40), // deep bore interior
  ];
  const barrelGeo = new THREE.LatheGeometry(barrelProfile, 32);
  const barrelMesh = new THREE.Mesh(barrelGeo, oliveArmorMat);
  barrelMesh.castShadow = true;
  barrelMesh.receiveShadow = true;
  barrelRecoilGroup.add(barrelMesh);

  // Dark inner bore throat liner for crisp muzzle depth
  const boreLiner = new THREE.Mesh(
    new THREE.CylinderGeometry(0.0605, 0.0605, 0.55, 24, 1, true),
    darkBoreMat
  );
  boreLiner.position.y = 1.52;
  barrelRecoilGroup.add(boreLiner);

  // Machined cooling fins / reinforcing rings near breech
  for (let i = 0; i < 5; i++) {
    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(0.090, 0.0085, 8, 28),
      gunmetalSteelMat
    );
    ring.rotation.x = Math.PI / 2;
    ring.position.y = 0.32 + i * 0.052;
    barrelRecoilGroup.add(ring);
  }

  // White/amber alignment witness stripe along top-rear of barrel
  const witnessLine = new THREE.Mesh(
    new THREE.BoxGeometry(0.010, 0.85, 0.008),
    new THREE.MeshStandardMaterial({ color: 0xe8e2ce, roughness: 0.45 })
  );
  witnessLine.position.set(0, 1.15, 0.079);
  barrelRecoilGroup.add(witnessLine);

  // Heavy Split Clamp Collar (Обойма) at y = 1.05m
  const collar = new THREE.Mesh(
    new THREE.CylinderGeometry(0.106, 0.106, 0.20, 24),
    gunmetalSteelMat
  );
  collar.position.y = 1.05;
  collar.castShadow = true;
  barrelRecoilGroup.add(collar);

  for (const cy of [0.97, 1.13]) {
    const band = new THREE.Mesh(
      new THREE.TorusGeometry(0.106, 0.011, 8, 24),
      oliveArmorMat
    );
    band.rotation.x = Math.PI / 2;
    band.position.y = cy;
    barrelRecoilGroup.add(band);
  }

  // Dual Hydraulic Shock Absorbers flanking the barrel collar with rubber gaiter boots
  for (const side of [-1, 1]) {
    const cyl = new THREE.Mesh(
      new THREE.CylinderGeometry(0.030, 0.030, 0.38, 16),
      oliveArmorMat
    );
    cyl.position.set(side * 0.125, 0.96, 0.04);
    cyl.castShadow = true;
    barrelRecoilGroup.add(cyl);

    const endCap = new THREE.Mesh(
      new THREE.CylinderGeometry(0.034, 0.034, 0.025, 16),
      brassDialMat
    );
    endCap.position.set(side * 0.125, 1.15, 0.04);
    barrelRecoilGroup.add(endCap);

    const piston = new THREE.Mesh(
      new THREE.CylinderGeometry(0.017, 0.017, 0.26, 14),
      chromePistonMat
    );
    piston.position.set(side * 0.125, 1.24, 0.04);
    barrelRecoilGroup.add(piston);

    const trunnionBlock = new THREE.Mesh(
      new THREE.BoxGeometry(0.065, 0.07, 0.09),
      gunmetalSteelMat
    );
    trunnionBlock.position.set(side * 0.095, 1.05, 0.02);
    barrelRecoilGroup.add(trunnionBlock);
  }

  // Muzzle helper point for shell spawn & muzzle flash
  const muzzlePoint = new THREE.Object3D();
  muzzlePoint.position.set(0, 1.84, 0);
  barrelRecoilGroup.add(muzzlePoint);

  // 6. Precision MPM-44M Panoramic Optical Mortar Sight (mounted left of collar)
  const sightHousing = new THREE.Group();
  sightHousing.position.set(-0.185, 1.08, -0.02);
  barrelPivot.add(sightHousing);

  const sightBracket = new THREE.Mesh(
    new THREE.BoxGeometry(0.12, 0.055, 0.065),
    gunmetalSteelMat
  );
  sightBracket.position.set(0.052, 0, 0);
  sightBracket.castShadow = true;
  sightHousing.add(sightBracket);

  // Dovetail locking lever
  const lockLever = new THREE.Mesh(
    new THREE.CylinderGeometry(0.008, 0.008, 0.055, 8),
    brassDialMat
  );
  lockLever.position.set(0.06, 0.045, 0.028);
  lockLever.rotation.z = 0.4;
  sightHousing.add(lockLever);

  const sightBody = new THREE.Mesh(
    new THREE.CylinderGeometry(0.036, 0.042, 0.155, 20),
    oliveArmorMat
  );
  sightBody.position.set(-0.02, 0.055, 0);
  sightBody.castShadow = true;
  sightHousing.add(sightBody);

  // Engraved elevation mil-scale drum
  const elevationDrum = new THREE.Mesh(
    new THREE.CylinderGeometry(0.031, 0.031, 0.038, 24),
    sightScaleMat
  );
  elevationDrum.rotation.z = Math.PI / 2;
  elevationDrum.position.set(-0.074, 0.032, 0);
  sightHousing.add(elevationDrum);

  const elevKnob = new THREE.Mesh(
    new THREE.CylinderGeometry(0.022, 0.024, 0.022, 16),
    brassDialMat
  );
  elevKnob.rotation.z = Math.PI / 2;
  elevKnob.position.set(-0.102, 0.032, 0);
  sightHousing.add(elevKnob);

  // Longitudinal & cross spirit level vials (зелені рівні)
  for (const [vx, vy, vz, ry] of [
    [-0.02, 0.095, 0.046, 0],
    [0.022, 0.055, 0.042, Math.PI / 2],
  ] as [number, number, number, number][]) {
    const vialHousing = new THREE.Mesh(
      new THREE.BoxGeometry(0.042, 0.015, 0.015),
      gunmetalSteelMat
    );
    vialHousing.position.set(vx, vy, vz);
    vialHousing.rotation.y = ry;
    sightHousing.add(vialHousing);

    const vialTube = new THREE.Mesh(
      new THREE.CylinderGeometry(0.0055, 0.0055, 0.034, 10),
      spiritLevelMat
    );
    vialTube.rotation.z = Math.PI / 2;
    vialTube.rotation.y = ry;
    vialTube.position.set(vx, vy + 0.003, vz);
    sightHousing.add(vialTube);
  }

  // Gunner eyepiece tube + rubber eyecup bellows
  const eyepieceTube = new THREE.Mesh(
    new THREE.CylinderGeometry(0.015, 0.019, 0.052, 16),
    gunmetalSteelMat
  );
  eyepieceTube.rotation.x = Math.PI / 2;
  eyepieceTube.position.set(-0.02, 0.035, 0.045);
  sightHousing.add(eyepieceTube);

  const rubberEyecup = new THREE.Mesh(
    new THREE.CylinderGeometry(0.021, 0.016, 0.028, 16),
    rubberMat
  );
  rubberEyecup.rotation.x = Math.PI / 2;
  rubberEyecup.position.set(-0.02, 0.035, 0.08);
  sightHousing.add(rubberEyecup);

  // Rotating MPM-44M Panoramic Objective Head
  const sightPanoramaHead = new THREE.Group();
  sightPanoramaHead.position.set(-0.02, 0.148, 0);
  sightHousing.add(sightPanoramaHead);

  // Graduated goniometer azimuth scale ring
  const goniometerRing = new THREE.Mesh(
    new THREE.CylinderGeometry(0.042, 0.042, 0.026, 24),
    sightScaleMat
  );
  goniometerRing.position.set(0, -0.004, 0);
  sightPanoramaHead.add(goniometerRing);

  const goniometerBevel = new THREE.Mesh(
    new THREE.CylinderGeometry(0.040, 0.043, 0.008, 24),
    brassDialMat
  );
  goniometerBevel.position.set(0, 0.011, 0);
  sightPanoramaHead.add(goniometerBevel);

  const panoramaTurret = new THREE.Mesh(
    new THREE.BoxGeometry(0.056, 0.054, 0.060),
    oliveArmorMat
  );
  panoramaTurret.position.set(0, 0.034, 0);
  panoramaTurret.castShadow = true;
  sightPanoramaHead.add(panoramaTurret);

  // Knurled azimuth fine-adjustment micrometer knob on side of panoramic head
  const gonKnob = new THREE.Mesh(
    new THREE.CylinderGeometry(0.014, 0.014, 0.024, 14),
    brassDialMat
  );
  gonKnob.rotation.z = Math.PI / 2;
  gonKnob.position.set(0.038, 0.022, 0);
  sightPanoramaHead.add(gonKnob);

  // Forward-pointing objective hood & AR-coated optical lens (-Z in head space)
  const objectiveHood = new THREE.Mesh(
    new THREE.CylinderGeometry(0.024, 0.027, 0.064, 18),
    gunmetalSteelMat
  );
  objectiveHood.rotation.x = Math.PI / 2;
  objectiveHood.position.set(0, 0.035, -0.046);
  sightPanoramaHead.add(objectiveHood);

  const sightLens = new THREE.Mesh(
    new THREE.CylinderGeometry(0.019, 0.019, 0.012, 18),
    opticGlassMat
  );
  sightLens.rotation.x = Math.PI / 2;
  sightLens.position.set(0, 0.035, -0.075);
  sightPanoramaHead.add(sightLens);

  // Collimator open-sight rib with glowing amber index tip
  const visorIndex = new THREE.Mesh(
    new THREE.BoxGeometry(0.010, 0.012, 0.048),
    brassDialMat
  );
  visorIndex.position.set(0, 0.065, -0.014);
  sightPanoramaHead.add(visorIndex);

  // 7. Articulated Bipod Assembly (Двонога-лафет) planted forward (-Z) on ground
  const bipodGroup = new THREE.Group();
  turntable.add(bipodGroup);

  const elevatingGearTube = new THREE.Mesh(
    new THREE.CylinderGeometry(0.036, 0.044, 0.72, 16),
    gunmetalSteelMat
  );
  elevatingGearTube.position.set(0, 0.68, -0.58);
  elevatingGearTube.rotation.x = 0.22;
  elevatingGearTube.castShadow = true;
  bipodGroup.add(elevatingGearTube);

  const elevScrew = new THREE.Mesh(
    new THREE.CylinderGeometry(0.019, 0.019, 0.42, 14),
    chromePistonMat
  );
  elevScrew.position.set(0, 1.02, -0.49);
  elevScrew.rotation.x = 0.22;
  bipodGroup.add(elevScrew);

  // Elevating handwheel at top of gear housing
  const elevWheel = new THREE.Mesh(
    new THREE.TorusGeometry(0.056, 0.009, 8, 20),
    brassDialMat
  );
  elevWheel.rotation.y = Math.PI / 2;
  elevWheel.position.set(-0.08, 0.90, -0.52);
  bipodGroup.add(elevWheel);

  // Traversing cross-beam & screw sleeve
  const crossBeam = new THREE.Mesh(
    new THREE.CylinderGeometry(0.028, 0.028, 0.48, 16),
    oliveArmorMat
  );
  crossBeam.rotation.z = Math.PI / 2;
  crossBeam.position.set(0, 1.08, -0.44);
  crossBeam.castShadow = true;
  bipodGroup.add(crossBeam);

  // Spoked brass traversing handwheel
  const handwheelGroup = new THREE.Group();
  handwheelGroup.position.set(0.255, 1.08, -0.44);
  const handwheel = new THREE.Mesh(
    new THREE.TorusGeometry(0.068, 0.010, 8, 22),
    brassDialMat
  );
  handwheel.rotation.y = Math.PI / 2;
  handwheelGroup.add(handwheel);

  for (let sp = 0; sp < 3; sp++) {
    const spoke = new THREE.Mesh(
      new THREE.CylinderGeometry(0.006, 0.006, 0.13, 6),
      gunmetalSteelMat
    );
    spoke.rotation.x = (sp * Math.PI) / 3;
    handwheelGroup.add(spoke);
  }
  bipodGroup.add(handwheelGroup);

  // Two splayed bipod legs with spiked steel feet seated flush at y = 0
  for (const side of [-1, 1]) {
    const legCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0, 0.88, -0.56),
      new THREE.Vector3(side * 0.28, 0.46, -0.68),
      new THREE.Vector3(side * 0.54, 0.03, -0.84),
    ]);
    const legGeo = new THREE.TubeGeometry(legCurve, 14, 0.027, 10, false);
    const legMesh = new THREE.Mesh(legGeo, oliveArmorMat);
    legMesh.castShadow = true;
    bipodGroup.add(legMesh);

    const ankleCollar = new THREE.Mesh(
      new THREE.CylinderGeometry(0.036, 0.036, 0.07, 12),
      gunmetalSteelMat
    );
    ankleCollar.position.set(side * 0.54, 0.055, -0.84);
    bipodGroup.add(ankleCollar);

    const footPad = new THREE.Mesh(
      new THREE.BoxGeometry(0.13, 0.04, 0.16),
      gunmetalSteelMat
    );
    footPad.position.set(side * 0.54, 0.02, -0.84);
    footPad.castShadow = true;
    footPad.receiveShadow = true;
    bipodGroup.add(footPad);
  }

  // Articulation updater with collar-coupled bipod alignment
  const updatePose = (
    elevationRad: number,
    azimuthRad: number,
    recoilMeters: number,
    goniometerRad = Math.PI
  ) => {
    turntable.rotation.y = -azimuthRad;
    const tiltFromVertical = Math.PI / 2 - elevationRad;
    barrelPivot.rotation.x = -tiltFromVertical;
    barrelRecoilGroup.position.y = -recoilMeters;
    // Keep sight housing upright vertically relative to world horizon
    sightHousing.rotation.x = tiltFromVertical;
    // MPM-44M goniometer rotation
    sightPanoramaHead.rotation.y = goniometerRad;
    // Track barrel collar world position in turntable space (collar at local y=1.05)
    const collarZ = -1.05 * Math.sin(tiltFromVertical);
    const collarY = 0.18 + 1.05 * Math.cos(tiltFromVertical);
    crossBeam.position.set(0, collarY, collarZ + 0.02);
    handwheelGroup.position.set(0.255, collarY, collarZ + 0.02);
    elevScrew.position.set(0, collarY - 0.06, collarZ - 0.04);
    const pitchDelta = (elevationRad - THREE.MathUtils.degToRad(60)) * 0.25;
    bipodGroup.position.z = pitchDelta * 0.22;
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
