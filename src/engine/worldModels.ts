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
  sightScaleTex: THREE.CanvasTexture;
  tabletScreenTex: THREE.CanvasTexture;
}

export interface TerrainHandle {
  mesh: THREE.Mesh;
  material: THREE.MeshStandardMaterial;
  updateShader: (timeSec: number, windX: number, windZ: number, flir: boolean) => void;
}

export interface FiringPositionHandle {
  group: THREE.Group;
  updateWind: (timeSec: number, windStrength: number) => void;
}

function createRng(seedInit: number) {
  let seed = seedInit;
  return () => {
    seed = (seed * 1664525 + 1013904223) % 4294967296;
    return seed / 4294967296;
  };
}

/**
 * Builds an adaptive-density 6400m x 6400m rolling steppe terrain mesh with
 * world-space UVs, biome vertex colors, and a custom GLSL shader that adds
 * multi-scale macro variation, dirt tracks, and drifting cloud shadows.
 */
export function createTerrainMesh(
  terrainMap: THREE.CanvasTexture,
  bumpMap: THREE.CanvasTexture,
  roughnessMap: THREE.CanvasTexture
): TerrainHandle {
  const segs = 230;
  const geo = new THREE.PlaneGeometry(1, 1, segs, segs);
  geo.rotateX(-Math.PI / 2);

  const pos = geo.attributes.position;
  const uv = geo.attributes.uv;

  for (let i = 0; i < pos.count; i++) {
    // Original plane spans x in [-0.5..0.5], z in [-0.5..0.5]
    const ux = pos.getX(i) * 2; // -1..1
    const vz = pos.getZ(i) * 2; // -1..1

    // Nonlinear warp concentrates high mesh resolution around firing pit & mid-range corridor
    const wx = Math.sign(ux) * Math.pow(Math.abs(ux), 1.65) * 3200;
    const wz =
      vz < 0
        ? -Math.pow(Math.abs(vz), 1.60) * 4600
        : Math.pow(vz, 1.65) * 1800;

    const wy = groundHeightAt(wx, wz);
    pos.setXYZ(i, wx, wy, wz);

    // Uniform world-space UVs so CanvasTexture texel density never stretches
    uv.setXY(i, (wx + 3200) / 6400, (wz + 4600) / 6400);
  }
  geo.computeVertexNormals();

  // Biome vertex color tinting (compacted soil near pit, lush valley olive, warm ochre ridges)
  const norm = geo.attributes.normal;
  const colors = new Float32Array(pos.count * 3);
  const col = new THREE.Color();
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const ny = norm.getY(i);
    const dist = Math.hypot(x, z);

    col.setRGB(0.92, 0.94, 0.87);

    const ridgeFactor = THREE.MathUtils.clamp((y - 122) / 26, 0, 1);
    const slopeFactor = THREE.MathUtils.clamp((0.975 - ny) * 14, 0, 1);
    col.lerp(new THREE.Color(0xa89a70), Math.max(ridgeFactor * 0.48, slopeFactor * 0.58));

    const valleyFactor = THREE.MathUtils.clamp((116 - y) / 20, 0, 1);
    col.lerp(new THREE.Color(0x637548), valleyFactor * 0.44);

    if (dist < 18) {
      const pitBlend = 1 - THREE.MathUtils.smoothstep(dist, 5, 18);
      col.lerp(new THREE.Color(0x84775f), pitBlend * 0.62);
    }

    colors[i * 3] = col.r;
    colors[i * 3 + 1] = col.g;
    colors[i * 3 + 2] = col.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));

  const terrainUniforms = {
    uTime: { value: 0 },
    uWindX: { value: 0.7 },
    uWindZ: { value: -0.7 },
    uFlir: { value: 0 },
  };

  const material = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: terrainMap,
    bumpMap,
    bumpScale: 0.72,
    roughnessMap,
    vertexColors: true,
    roughness: 0.94,
    metalness: 0.02,
  });

  material.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = terrainUniforms.uTime;
    shader.uniforms.uWindX = terrainUniforms.uWindX;
    shader.uniforms.uWindZ = terrainUniforms.uWindZ;
    shader.uniforms.uFlir = terrainUniforms.uFlir;

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
         varying vec3 vTerrainWorldPos;`
      )
      .replace(
        '#include <worldpos_vertex>',
        `#include <worldpos_vertex>
         vTerrainWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;`
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
         varying vec3 vTerrainWorldPos;
         uniform float uTime;
         uniform float uWindX;
         uniform float uWindZ;
         uniform float uFlir;

         float hash21(vec2 p) {
           p = fract(p * vec2(123.34, 456.21));
           p += dot(p, p + 45.32);
           return fract(p.x * p.y);
         }
         float vnoise(vec2 p) {
           vec2 i = floor(p);
           vec2 f = fract(p);
           vec2 u = f * f * (3.0 - 2.0 * f);
           return mix(
             mix(hash21(i), hash21(i + vec2(1.0, 0.0)), u.x),
             mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), u.x),
             u.y
           );
         }`
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
         // Multi-scale macro patch modulation to eliminate distant grass tiling
         float macro = vnoise(vTerrainWorldPos.xz * 0.0085);
         float meso = vnoise(vTerrainWorldPos.xz * 0.038);
         float detail = vnoise(vTerrainWorldPos.xz * 0.24);

         vec3 dryStraw = vec3(0.70, 0.64, 0.43);
         vec3 lushMeadow = vec3(0.39, 0.48, 0.29);
         vec3 darkLoam = vec3(0.33, 0.29, 0.21);

         float patchMix = smoothstep(0.28, 0.76, macro * 0.65 + meso * 0.35);
         vec3 biomeMod = mix(lushMeadow, dryStraw, patchMix);
         biomeMod = mix(biomeMod, darkLoam, smoothstep(0.66, 0.92, detail) * 0.24);

         // Subtle winding convoy track in target valley
         float roadCurveX = 920.0 * smoothstep(-3200.0, -400.0, -vTerrainWorldPos.z) * 0.0 + (vTerrainWorldPos.z * -0.295 + sin(vTerrainWorldPos.z * 0.0025) * 85.0);
         float roadDist = abs(vTerrainWorldPos.x - roadCurveX);
         float roadMask = (1.0 - smoothstep(3.2, 11.5, roadDist)) * smoothstep(-420.0, -850.0, vTerrainWorldPos.z) * (1.0 - smoothstep(-3250.0, -3500.0, vTerrainWorldPos.z));

         if (uFlir < 0.5) {
           diffuseColor.rgb *= mix(vec3(0.86), biomeMod * 1.68, 0.48);
           diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.38, 0.32, 0.24), roadMask * 0.58);

           // Drifting cumulus cloud shadow dapples across the steppe hills
           vec2 cloudUv = vTerrainWorldPos.xz * 0.0024 - vec2(uWindX, uWindZ) * uTime * 0.018;
           float c1 = vnoise(cloudUv);
           float c2 = vnoise(cloudUv * 2.1 + 4.3);
           float cloudShadow = smoothstep(0.40, 0.76, c1 * 0.68 + c2 * 0.32);
           float pitFade = smoothstep(14.0, 48.0, length(vTerrainWorldPos.xz));
           diffuseColor.rgb *= 1.0 - cloudShadow * 0.22 * pitFade;
         } else {
           // FLIR thermal contrast on terrain tracks & ridges
           diffuseColor.rgb *= 0.85 + 0.25 * patchMix;
           diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.58, 0.62, 0.60), roadMask * 0.45);
         }`
      );
  };

  const mesh = new THREE.Mesh(geo, material);
  mesh.receiveShadow = true;
  mesh.name = 'SteppeTerrain';

  return {
    mesh,
    material,
    updateShader: (timeSec, windX, windZ, flir) => {
      terrainUniforms.uTime.value = timeSec;
      terrainUniforms.uWindX.value = windX;
      terrainUniforms.uWindZ.value = windZ;
      terrainUniforms.uFlir.value = flir ? 1 : 0;
    },
  };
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
    roughness: 0.40,
    metalness: 0.52,
  });
  const gunmetalMat = new THREE.MeshStandardMaterial({
    color: 0x2a2f30,
    roughness: 0.32,
    metalness: 0.84,
  });
  const steelMat = new THREE.MeshStandardMaterial({
    color: 0xbac0c3,
    roughness: 0.22,
    metalness: 0.92,
  });
  const brassMat = new THREE.MeshStandardMaterial({
    color: 0xc5953c,
    roughness: 0.26,
    metalness: 0.90,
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
  const warheadGeo = new THREE.LatheGeometry(pts, 22);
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

    const nx = x / 0.32;
    const ny = y / 0.095;
    const nz = z / 0.17;

    const dome = Math.max(0, 1 - nx * nx * 0.45 - nz * nz * 0.35);
    if (ny > 0) {
      y *= 0.65 + 0.5 * dome;
    } else {
      y *= 0.85 + 0.15 * dome;
    }

    const endPinch = Math.pow(Math.abs(nx), 2.4);
    y *= 1 - endPinch * 0.45;
    z *= 1 - endPinch * 0.24;
    x *= 1 + (1 - Math.abs(nx)) * 0.04;

    pos.setXYZ(i, x, y, z);
  }
  geo.computeVertexNormals();
  return geo;
}

function createOrganicBermMesh(pitEarthBump: THREE.CanvasTexture): THREE.Mesh {
  const angularSteps = 64;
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
  const startAng = Math.PI * 0.69;
  const sweepAng = Math.PI * 1.62;

  const positions: number[] = [];
  const uvs: number[] = [];
  const colors: number[] = [];
  const indices: number[] = [];

  const soilCol = new THREE.Color(0x4d402e);
  const crestCol = new THREE.Color(0x574a35);
  const sodCol = new THREE.Color(0x444e2f);
  const c = new THREE.Color();

  for (let a = 0; a <= angularSteps; a++) {
    const u = a / angularSteps;
    const theta = startAng + u * sweepAng;
    const endTaper = Math.sin(Math.min(1, Math.min(u, 1 - u) * 7.5) * (Math.PI / 2));

    for (let p = 0; p < radialSteps; p++) {
      const [baseR, baseH] = profilePts[p];
      const noise =
        Math.sin(theta * 7 + p * 1.3) * 0.06 +
        Math.cos(theta * 13 - p * 0.8) * 0.035;
      const r = baseR + (p === 0 || p === radialSteps - 1 ? 0 : noise * 0.7);
      const h =
        baseH === 0 ? 0 : Math.max(0.02, (baseH + noise * 0.45) * endTaper);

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
 * Builds the fortified 120mm Mortar Firing Position (ОГП) with wind-fluttering camo net
 * and illuminated tactical crew tablet.
 */
export function createFiringPositionProps(tex: FiringPositionTextures): {
  group: THREE.Group;
  updateWind: (timeSec: number, windStrength: number) => void;
} {
  const group = new THREE.Group();
  const baseY = groundHeightAt(0, 0);
  group.position.set(0, baseY, 0);
  const rand = createRng(773);

  const camoUniforms = {
    uTime: { value: 0 },
    uWind: { value: 0.4 },
  };

  // 1. Compacted dug-out pit floor + South crew trail
  const pitFloor = new THREE.Mesh(
    new THREE.CircleGeometry(6.8, 56),
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: tex.pitEarthMap,
      bumpMap: tex.pitEarthBump,
      bumpScale: 0.11,
      roughness: 0.96,
      metalness: 0.0,
    })
  );
  pitFloor.rotation.x = -Math.PI / 2;
  pitFloor.position.y = 0.025;
  pitFloor.receiveShadow = true;
  group.add(pitFloor);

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
    roughness: 0.42,
    metalness: 0.76,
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

  // 4. Timber Duckboard Crew Floor Planks (Трапи)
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
    bumpScale: 0.06,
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

  const nicheCos = Math.cos(-0.35);
  const nicheSin = Math.sin(-0.35);
  for (let nb = 0; nb < nicheExtraBags; nb++) {
    const row = Math.floor(nb / 4);
    const colIdx = nb % 4;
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
  for (let b = -3; b <= 3; b++) {
    const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.06, 1.55, 8), logMat);
    beam.rotation.z = Math.PI / 2;
    beam.position.set(0, 1.16, b * 0.24);
    beam.castShadow = true;
    niche.add(beam);
  }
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

  const crateMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: tex.ammoCrateMap,
    roughness: 0.80,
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

  // 7. Open Ammo Crate in Loader Foreground with 2 Horizontal 120mm Shells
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

  // Tactical Field Radio + Illuminated Kropyva Map Tablet Case resting on side crate
  const commCrate = new THREE.Group();
  commCrate.position.set(-1.18, 0.02, 1.85);
  commCrate.rotation.y = 0.42;
  const smallBox = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.28, 0.38), crateMat);
  smallBox.position.y = 0.14;
  smallBox.castShadow = true;
  smallBox.receiveShadow = true;
  commCrate.add(smallBox);

  const radioCase = new THREE.Mesh(
    new THREE.BoxGeometry(0.24, 0.08, 0.18),
    new THREE.MeshStandardMaterial({ color: 0x262b25, roughness: 0.55, metalness: 0.22 })
  );
  radioCase.position.set(-0.08, 0.32, 0.02);
  radioCase.rotation.y = 0.18;
  commCrate.add(radioCase);

  // Glowing ruggedized tactical tablet resting next to field radio
  const tabletBody = new THREE.Mesh(
    new THREE.BoxGeometry(0.22, 0.022, 0.17),
    new THREE.MeshStandardMaterial({ color: 0x1b1e1c, roughness: 0.48, metalness: 0.35 })
  );
  tabletBody.position.set(0.14, 0.295, -0.02);
  tabletBody.rotation.y = -0.25;
  commCrate.add(tabletBody);

  const tabletScreen = new THREE.Mesh(
    new THREE.PlaneGeometry(0.19, 0.14),
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: tex.tabletScreenTex,
      emissive: 0xffffff,
      emissiveMap: tex.tabletScreenTex,
      emissiveIntensity: 0.85,
      roughness: 0.2,
    })
  );
  tabletScreen.rotation.x = -Math.PI / 2;
  tabletScreen.rotation.z = -0.25;
  tabletScreen.position.set(0.14, 0.308, -0.02);
  commCrate.add(tabletScreen);

  const antenna = new THREE.Mesh(new THREE.CylinderGeometry(0.004, 0.006, 0.56, 6), ironMat);
  antenna.position.set(-0.16, 0.60, -0.02);
  commCrate.add(antenna);
  group.add(commCrate);

  // 8. Flank Camouflage Net Canopy with Wind-Fluttering Shader & Angled Guy-Ropes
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

  const netGeo = new THREE.PlaneGeometry(canopyW, canopyD, 16, 16);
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
  netMat.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = camoUniforms.uTime;
    shader.uniforms.uWind = camoUniforms.uWind;
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
         uniform float uTime;
         uniform float uWind;`
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
         float edgeMask = clamp((abs(position.x) + abs(position.z)) * 0.28, 0.0, 1.0);
         float ripple = sin(uTime * 2.8 + position.x * 3.1 + position.z * 2.4) * 0.022 * uWind;
         transformed.y += ripple * edgeMask;`
      );
  };
  const netMesh = new THREE.Mesh(netGeo, netMat);
  netMesh.position.set(0, canopyH, 0);
  netMesh.castShadow = true;
  camoCanopy.add(netMesh);

  const sideSkirt = new THREE.Mesh(new THREE.PlaneGeometry(canopyD, 1.15, 10, 6), netMat);
  sideSkirt.position.set(-canopyW * 0.5 - 0.24, canopyH - 0.52, 0);
  sideSkirt.rotation.y = Math.PI / 2;
  sideSkirt.rotation.x = 0.42;
  sideSkirt.castShadow = true;
  camoCanopy.add(sideSkirt);
  group.add(camoCanopy);

  // 9. PAB-2M Aiming Circle (Бусоль) on Tripod + Graduated Ring + Carrying Case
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
  const tripodHead = new THREE.Mesh(new THREE.CylinderGeometry(0.072, 0.082, 0.06, 14), ironMat);
  tripodHead.position.y = 1.18;
  bussole.add(tripodHead);

  const dialCollar = new THREE.Mesh(
    new THREE.CylinderGeometry(0.056, 0.056, 0.045, 20),
    new THREE.MeshStandardMaterial({ color: 0xffffff, map: tex.sightScaleTex, roughness: 0.35, metalness: 0.55 })
  );
  dialCollar.position.y = 1.24;
  bussole.add(dialCollar);

  const periscope = new THREE.Mesh(
    new THREE.CylinderGeometry(0.036, 0.044, 0.22, 14),
    new THREE.MeshStandardMaterial({ color: 0x3b4832, roughness: 0.52, metalness: 0.38 })
  );
  periscope.position.y = 1.36;
  periscope.castShadow = true;
  bussole.add(periscope);

  const bussoleLens = new THREE.Mesh(
    new THREE.CylinderGeometry(0.018, 0.018, 0.03, 12),
    new THREE.MeshStandardMaterial({ color: 0x208088, roughness: 0.1, metalness: 0.4 })
  );
  bussoleLens.rotation.x = Math.PI / 2;
  bussoleLens.position.set(0, 1.42, -0.035);
  bussole.add(bussoleLens);

  const bussoleBox = new THREE.Mesh(
    new THREE.BoxGeometry(0.24, 0.26, 0.2),
    new THREE.MeshStandardMaterial({ color: 0x454f34, roughness: 0.78, metalness: 0.1 })
  );
  bussoleBox.position.set(0.22, 0.13, 0.18);
  bussoleBox.rotation.y = 0.45;
  bussoleBox.castShadow = true;
  bussole.add(bussoleBox);
  group.add(bussole);

  // 10. Entrenching Shovel & 120mm Bore Cleaning Ramrod (Банник)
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

  return {
    group,
    updateWind: (timeSec, windStrength) => {
      camoUniforms.uTime.value = timeSec;
      camoUniforms.uWind.value = windStrength;
    },
  };
}

/**
 * Builds detailed composite 6–12 part 3D models for all tactical targets,
 * grounded flush at groundHeightAt(x, z), with hot engine/gun signatures for FLIR.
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
    color: 0x454f3a,
    roughness: 0.62,
    metalness: 0.30,
  });
  const darkMetalMat = new THREE.MeshStandardMaterial({
    color: 0x202423,
    roughness: 0.35,
    metalness: 0.80,
  });
  const rubberTireMat = new THREE.MeshStandardMaterial({
    color: 0x191b1a,
    roughness: 0.90,
    metalness: 0.04,
  });
  const glassMat = new THREE.MeshPhysicalMaterial({
    color: 0x1a3036,
    roughness: 0.10,
    metalness: 0.25,
    clearcoat: 1.0,
  });
  const canvasOliveMat = new THREE.MeshStandardMaterial({
    color: 0x52593b,
    roughness: 0.88,
    metalness: 0.02,
  });
  const concreteMat = new THREE.MeshStandardMaterial({
    color: 0x76746a,
    roughness: 0.94,
    metalness: 0.02,
  });
  const woodMat = new THREE.MeshStandardMaterial({
    color: 0x5c4732,
    roughness: 0.90,
    metalness: 0.02,
  });

  for (const t of targets) {
    const tGroup = new THREE.Group();
    tGroup.position.set(t.position.x, t.position.y, t.position.z);
    tGroup.name = `Target_${t.id}`;

    if (t.kind === 'btr') {
      // Sloped extruded armored BTR-80/82 hull
      const hullMat = armorMat.clone();
      const hullProfile = new THREE.Shape();
      hullProfile.moveTo(-3.4, 0.55);
      hullProfile.lineTo(2.6, 0.55);
      hullProfile.lineTo(3.45, 1.15); // lower glacis
      hullProfile.lineTo(2.55, 1.85); // upper glacis
      hullProfile.lineTo(-2.7, 1.85);
      hullProfile.lineTo(-3.4, 1.45); // rear engine deck
      hullProfile.closePath();

      const hullGeo = new THREE.ExtrudeGeometry(hullProfile, {
        depth: 2.6,
        bevelEnabled: true,
        bevelThickness: 0.12,
        bevelSize: 0.10,
        bevelSegments: 2,
      });
      hullGeo.translate(0, 0, -1.3);
      hullGeo.rotateY(-Math.PI / 2); // forward faces +Z

      const hull = new THREE.Mesh(hullGeo, hullMat);
      hull.castShadow = true;
      hull.receiveShadow = true;
      tGroup.add(hull);
      heatMeshes.push(hull);

      // Engine exhaust grille on rear deck (hot FLIR signature)
      const exhaustGrille = new THREE.Mesh(
        new THREE.BoxGeometry(1.6, 0.12, 1.1),
        darkMetalMat.clone()
      );
      exhaustGrille.position.set(0, 1.88, -2.1);
      tGroup.add(exhaustGrille);
      heatMeshes.push(exhaustGrille);

      // BPU-1 Turret + 30mm Autocannon + Coaxial Barrel + Smoke Launchers
      const turret = new THREE.Mesh(
        new THREE.CylinderGeometry(0.56, 0.78, 0.58, 12),
        hullMat
      );
      turret.position.set(0, 2.22, 0.55);
      turret.castShadow = true;
      tGroup.add(turret);
      heatMeshes.push(turret);

      const cupola = new THREE.Mesh(
        new THREE.CylinderGeometry(0.22, 0.25, 0.16, 10),
        darkMetalMat
      );
      cupola.position.set(-0.22, 2.55, 0.45);
      tGroup.add(cupola);

      const barrel = new THREE.Mesh(
        new THREE.CylinderGeometry(0.042, 0.055, 2.35, 10),
        darkMetalMat
      );
      barrel.rotation.x = Math.PI / 2;
      barrel.position.set(0, 2.28, 1.82);
      tGroup.add(barrel);

      // 8 Off-road rubber tires with olive steel wheel hubs
      const tireGeo = new THREE.CylinderGeometry(0.56, 0.56, 0.36, 16);
      tireGeo.rotateZ(Math.PI / 2);
      const hubGeo = new THREE.CylinderGeometry(0.28, 0.28, 0.38, 12);
      hubGeo.rotateZ(Math.PI / 2);
      for (const side of [-1, 1]) {
        for (const wz of [-2.3, -0.85, 0.75, 2.25]) {
          const tire = new THREE.Mesh(tireGeo, rubberTireMat);
          tire.position.set(side * 1.42, 0.56, wz);
          tire.castShadow = true;
          tGroup.add(tire);

          const hub = new THREE.Mesh(hubGeo, hullMat);
          hub.position.set(side * 1.42, 0.56, wz);
          tGroup.add(hub);
        }
      }
      tGroup.rotation.y = 0.65;
    } else if (t.kind === 'bunker') {
      const base = new THREE.Mesh(
        new THREE.CylinderGeometry(3.8, 4.5, 1.75, 10),
        concreteMat.clone()
      );
      base.position.y = 0.88;
      base.castShadow = true;
      base.receiveShadow = true;
      tGroup.add(base);
      heatMeshes.push(base);

      // Layered timber log & earth mound roof
      const logRoof = new THREE.Mesh(
        new THREE.CylinderGeometry(4.2, 4.3, 0.42, 10),
        woodMat
      );
      logRoof.position.y = 1.92;
      tGroup.add(logRoof);

      const sodCap = new THREE.Mesh(
        new THREE.SphereGeometry(4.15, 14, 8, 0, Math.PI * 2, 0, Math.PI * 0.42),
        new THREE.MeshStandardMaterial({ color: 0x4d5837, roughness: 0.95 })
      );
      sodCap.scale.set(1, 0.34, 1);
      sodCap.position.y = 1.95;
      tGroup.add(sodCap);

      // Firing embrasure & stove vent pipe (hot in FLIR)
      const embrasure = new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.42, 0.75), darkMetalMat);
      embrasure.position.set(0, 1.18, 3.65);
      tGroup.add(embrasure);

      const stovePipe = new THREE.Mesh(
        new THREE.CylinderGeometry(0.11, 0.11, 0.85, 10),
        darkMetalMat.clone()
      );
      stovePipe.position.set(-1.1, 2.75, -0.6);
      tGroup.add(stovePipe);
      heatMeshes.push(stovePipe);

      for (const side of [-1, 1]) {
        const berm = new THREE.Mesh(new THREE.BoxGeometry(6.8, 1.15, 1.65), woodMat);
        berm.position.set(side * 6.3, 0.55, -0.85);
        berm.rotation.y = side * 0.25;
        tGroup.add(berm);
      }
    } else if (t.kind === 'truck') {
      const cabMat = armorMat.clone();
      // Sloped nose hood + cab cabin + windshield glass
      const hood = new THREE.Mesh(new THREE.BoxGeometry(2.1, 1.05, 1.35), cabMat);
      hood.position.set(0, 1.25, 2.75);
      tGroup.add(hood);
      heatMeshes.push(hood);

      const cab = new THREE.Mesh(new THREE.BoxGeometry(2.3, 1.65, 1.55), cabMat);
      cab.position.set(0, 1.58, 1.5);
      tGroup.add(cab);
      heatMeshes.push(cab);

      const windshield = new THREE.Mesh(new THREE.BoxGeometry(2.05, 0.55, 0.08), glassMat);
      windshield.position.set(0, 1.95, 2.28);
      windshield.rotation.x = -0.18;
      tGroup.add(windshield);

      // Arched canvas cargo bed
      const bedBase = new THREE.Mesh(new THREE.BoxGeometry(2.48, 0.68, 4.6), woodMat);
      bedBase.position.set(0, 1.22, -1.45);
      tGroup.add(bedBase);

      const canopyGeo = new THREE.CylinderGeometry(1.22, 1.22, 4.55, 14, 1, false, 0, Math.PI);
      canopyGeo.rotateZ(Math.PI / 2);
      canopyGeo.rotateY(Math.PI / 2);
      const canopy = new THREE.Mesh(canopyGeo, canvasOliveMat);
      canopy.position.set(0, 1.56, -1.45);
      tGroup.add(canopy);
      heatMeshes.push(canopy);

      const chassis = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.36, 6.8), darkMetalMat);
      chassis.position.set(0, 0.72, 0.2);
      tGroup.add(chassis);

      const tireGeo = new THREE.CylinderGeometry(0.54, 0.54, 0.36, 14);
      tireGeo.rotateZ(Math.PI / 2);
      for (const side of [-1, 1]) {
        for (const wz of [-2.4, -1.05, 2.35]) {
          const w = new THREE.Mesh(tireGeo, rubberTireMat);
          w.position.set(side * 1.16, 0.54, wz);
          tGroup.add(w);
        }
      }
      tGroup.rotation.y = -0.45;
    } else {
      const pitWall = new THREE.Mesh(
        new THREE.TorusGeometry(3.4, 0.68, 10, 22),
        woodMat
      );
      pitWall.rotation.x = Math.PI / 2;
      pitWall.position.y = 0.45;
      tGroup.add(pitWall);

      for (const offset of [-1.25, 1.25]) {
        const tube = new THREE.Mesh(
          new THREE.CylinderGeometry(0.11, 0.13, 1.95, 14),
          darkMetalMat.clone()
        );
        tube.position.set(offset, 1.0, 0);
        tube.rotation.x = 0.35;
        tGroup.add(tube);
        heatMeshes.push(tube);

        const bipod = new THREE.Mesh(
          new THREE.CylinderGeometry(0.03, 0.03, 1.2, 8),
          armorMat
        );
        bipod.position.set(offset, 0.55, 0.45);
        bipod.rotation.x = -0.35;
        tGroup.add(bipod);
      }

      const crate = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.72, 0.95), armorMat.clone());
      crate.position.set(0, 0.36, -1.65);
      tGroup.add(crate);
    }

    const ring = new THREE.Mesh(
      new THREE.RingGeometry(t.lethalRadius * 0.96, t.lethalRadius, 40),
      new THREE.MeshBasicMaterial({
        color: 0xd99b26,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.24,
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
