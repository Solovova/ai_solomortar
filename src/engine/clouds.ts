import * as THREE from 'three';

export interface CloudSystemHandle {
  group: THREE.Group;
  update: (
    timeSec: number,
    windDirX: number,
    windDirZ: number,
    windSpeedMs: number,
    sunDir: THREE.Vector3
  ) => void;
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
 * Multi-layered realistic atmospheric cloud system:
 *  1) High-altitude wispy cirrus dome (6.2 km radius)
 *  2) 3D volumetric-shaded cumulus cloud banks (~26 rich multi-puff clusters / ~360 puffs)
 *     using crisp multi-octave FBM noise carving, bright ivory sunlit crowns,
 *     luminous atmospheric blue-gray undersides, subtle sun-scatter rim, and wind advection.
 */
export function createRealisticCloudSystem(
  _puffTex: THREE.CanvasTexture,
  cirrusTex: THREE.CanvasTexture,
  initialSunDir: THREE.Vector3
): CloudSystemHandle {
  const group = new THREE.Group();
  group.name = 'RealisticCloudSystem';

  // 1. High-altitude wispy cirrus dome
  const cirrusGeo = new THREE.SphereGeometry(
    6200,
    36,
    16,
    0,
    Math.PI * 2,
    0,
    Math.PI * 0.52
  );
  const cirrusMat = new THREE.MeshBasicMaterial({
    map: cirrusTex,
    transparent: true,
    opacity: 0.45,
    depthWrite: false,
    fog: false,
    side: THREE.BackSide,
  });
  const cirrusDome = new THREE.Mesh(cirrusGeo, cirrusMat);
  cirrusDome.position.set(0, -140, 0);
  group.add(cirrusDome);

  // 2. Volumetric-shaded 3D Cumulus Cloud Banks
  const rand = createRng(8421);

  interface PuffRecord {
    x: number;
    y: number;
    z: number;
    w: number;
    h: number;
    heightNorm: number;
    opacity: number;
    rot: number;
    seed: number;
  }

  const puffs: PuffRecord[] = [];
  const clusterCount = 26;

  for (let c = 0; c < clusterCount; c++) {
    let angle: number;
    let dist: number;
    let baseY: number;

    if (c < 11) {
      // Hero cumulus banks across the N / NW / NE sky horizon
      angle = -Math.PI * 0.5 + (c / 10 - 0.5) * Math.PI * 1.25 + (rand() - 0.5) * 0.14;
      dist = 1400 + rand() * 1400;
      baseY = 260 + rand() * 130;
    } else {
      // Full 360-degree atmospheric coverage
      angle = ((c - 11) / (clusterCount - 11)) * Math.PI * 2 + (rand() - 0.5) * 0.25;
      dist = 1200 + rand() * 2100;
      baseY = 250 + rand() * 175;
    }

    const cx = Math.cos(angle) * dist;
    const cz = Math.sin(angle) * dist;
    const clusterScale = 0.85 + rand() * 0.72;
    const puffsInCluster = 14;

    for (let p = 0; p < puffsInCluster; p++) {
      const tierRoll = p / (puffsInCluster - 1);
      const isCrown = tierRoll > 0.55;
      const spreadX = (rand() - 0.5) * (isCrown ? 220 : 380) * clusterScale;
      const spreadZ = (rand() - 0.5) * (isCrown ? 190 : 320) * clusterScale;
      const heightOffset =
        (tierRoll * 105 + (rand() - 0.3) * 34) * clusterScale;

      const puffW = (135 + rand() * 145) * clusterScale * (isCrown ? 0.82 : 1.12);
      const puffH = puffW * (0.54 + rand() * 0.22);
      const heightNorm = THREE.MathUtils.clamp(
        0.10 + tierRoll * 0.85 + (rand() - 0.5) * 0.14,
        0.05,
        1.0
      );

      puffs.push({
        x: cx + spreadX,
        y: baseY + heightOffset,
        z: cz + spreadZ,
        w: puffW,
        h: puffH,
        heightNorm,
        opacity: 0.62 + rand() * 0.22,
        rot: (rand() - 0.5) * 0.4,
        seed: rand() * 120.0,
      });
    }
  }

  const baseQuad = new THREE.PlaneGeometry(1, 1);
  const instGeo = new THREE.InstancedBufferGeometry();
  instGeo.index = baseQuad.index;
  instGeo.attributes.position = baseQuad.attributes.position;
  instGeo.attributes.uv = baseQuad.attributes.uv;
  instGeo.instanceCount = puffs.length;

  const offsets = new Float32Array(puffs.length * 3);
  const sizes = new Float32Array(puffs.length * 2);
  const meta = new Float32Array(puffs.length * 4);

  for (let i = 0; i < puffs.length; i++) {
    const p = puffs[i];
    offsets[i * 3] = p.x;
    offsets[i * 3 + 1] = p.y;
    offsets[i * 3 + 2] = p.z;

    sizes[i * 2] = p.w;
    sizes[i * 2 + 1] = p.h;

    meta[i * 4] = p.heightNorm;
    meta[i * 4 + 1] = p.opacity;
    meta[i * 4 + 2] = p.rot;
    meta[i * 4 + 3] = p.seed;
  }

  instGeo.setAttribute('aOffset', new THREE.InstancedBufferAttribute(offsets, 3));
  instGeo.setAttribute('aSize', new THREE.InstancedBufferAttribute(sizes, 2));
  instGeo.setAttribute('aCloudMeta', new THREE.InstancedBufferAttribute(meta, 4));
  baseQuad.dispose();

  const cloudUniforms = {
    uTime: { value: 0 },
    uWindDir: { value: new THREE.Vector2(0.7, -0.7) },
    uWindSpeed: { value: 4.0 },
    uSunDir: { value: initialSunDir.clone().normalize() },
    uHorizonColor: { value: new THREE.Color(0xa5b9c9) },
  };

  const cloudMat = new THREE.ShaderMaterial({
    uniforms: cloudUniforms,
    transparent: true,
    depthWrite: false,
    fog: false,
    vertexShader: /* glsl */ `
      attribute vec3 aOffset;
      attribute vec2 aSize;
      attribute vec4 aCloudMeta;

      uniform float uTime;
      uniform vec2 uWindDir;
      uniform float uWindSpeed;
      uniform vec3 uSunDir;

      varying vec2 vUv;
      varying float vHeightNorm;
      varying float vOpacity;
      varying float vSilver;
      varying float vSunSide;
      varying float vDist;
      varying float vDistFade;
      varying float vSeed;

      void main() {
        vUv = uv;
        vHeightNorm = aCloudMeta.x;
        vOpacity = aCloudMeta.y;
        vSeed = aCloudMeta.w;

        // Continuous world-box wind advection wrapped inside horizon fadeout
        vec2 drifted = aOffset.xz + uWindDir * (uTime * max(1.2, uWindSpeed) * 0.85);
        drifted = mod(drifted + 3800.0, 7600.0) - 3800.0;
        vec3 centerPos = vec3(drifted.x, aOffset.y, drifted.y);

        vec3 camRight = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
        vec3 camUp = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);

        float c = cos(aCloudMeta.z);
        float s = sin(aCloudMeta.z);
        vec2 local = vec2(
          position.x * c - position.y * s,
          position.x * s + position.y * c
        ) * aSize;

        vec3 worldPos = centerPos + camRight * local.x + camUp * local.y;
        vec3 toPoint = worldPos - cameraPosition;
        float dist = length(toPoint);
        vDist = dist;

        float farFade = 1.0 - smoothstep(2550.0, 3650.0, dist);
        float nearFade = smoothstep(220.0, 520.0, dist);
        vDistFade = farFade * nearFade;

        vec3 viewDir = toPoint / max(dist, 0.001);
        float cosTheta = dot(viewDir, normalize(uSunDir));
        float g = 0.58;
        float hg = (1.0 - g * g) / pow(max(0.08, 1.0 + g * g - 2.0 * g * cosTheta), 1.5);
        vSilver = clamp(hg * 0.11, 0.0, 0.65);

        vec3 puffNormal = normalize(camRight * position.x * 1.1 + camUp * (position.y + 0.3) * 1.3 - viewDir * 0.5);
        vSunSide = clamp(dot(puffNormal, normalize(uSunDir)) * 0.5 + 0.5, 0.0, 1.0);

        gl_Position = projectionMatrix * viewMatrix * vec4(worldPos, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uHorizonColor;

      varying vec2 vUv;
      varying float vHeightNorm;
      varying float vOpacity;
      varying float vSilver;
      varying float vSunSide;
      varying float vDist;
      varying float vDistFade;
      varying float vSeed;

      float hash21(vec2 p) {
        p = fract(p * vec2(127.1, 311.7));
        p += dot(p, p + 34.23);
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
      }

      float fbm3(vec2 p) {
        float v = 0.0;
        float a = 0.52;
        v += a * vnoise(p); p *= 2.07; a *= 0.5;
        v += a * vnoise(p + vec2(5.2, 1.3)); p *= 2.13; a *= 0.5;
        v += a * vnoise(p + vec2(1.7, 9.2));
        return v;
      }

      void main() {
        if (vDistFade < 0.01) discard;

        // Asymmetric cumulus base (flatter underside, billowing upper crown)
        vec2 centered = vUv - vec2(0.5, 0.42);
        centered.x *= 1.02;
        centered.y *= centered.y < 0.0 ? 1.65 : 1.06;
        float r2 = dot(centered, centered) * 4.6;
        if (r2 > 1.05) discard;

        float detail = fbm3(vUv * 4.2 + vec2(vSeed, vSeed * 0.43));
        float fineBillow = fbm3(vUv * 9.8 - vec2(vSeed * 0.37, vSeed * 0.81));

        // Strong multi-octave FBM edge carving eliminates oval puff outlines
        float radialFalloff = 1.0 - smoothstep(0.12, 0.96, r2);
        float density = radialFalloff + (detail - 0.46) * 1.18 + (fineBillow - 0.5) * 0.52;

        float alpha = smoothstep(0.28, 0.78, density) * vOpacity * vDistFade;
        if (alpha < 0.014) discard;

        // Volumetric cumulus shading: luminous cool slate-blue underside to warm sunlit white crown
        float puffRelief = clamp(detail * 0.65 + fineBillow * 0.35, 0.0, 1.0);
        float verticalGrad = clamp(vHeightNorm * 0.54 + (vUv.y - 0.18) * 0.58 + (puffRelief - 0.45) * 0.28, 0.0, 1.0);
        float lightMix = clamp(verticalGrad * 0.72 + vSunSide * 0.28, 0.0, 1.0);

        vec3 shadowBase = vec3(0.56, 0.62, 0.71);
        vec3 midCloud = vec3(0.86, 0.89, 0.93);
        vec3 sunlitCrown = vec3(0.99, 0.97, 0.92);

        vec3 col = mix(shadowBase, midCloud, smoothstep(0.08, 0.52, lightMix));
        col = mix(col, sunlitCrown, smoothstep(0.50, 0.92, lightMix));

        // Subtle forward scattering along thin outer cumulus wisps (no bright center blob)
        float edgeMask = smoothstep(0.82, 0.30, density);
        col += vec3(1.0, 0.96, 0.88) * vSilver * edgeMask * 0.75;

        // Aerial perspective blend into atmospheric horizon haze
        float hazeMix = smoothstep(1300.0, 3550.0, vDist) * 0.56;
        col = mix(col, uHorizonColor, hazeMix);

        gl_FragColor = vec4(col, alpha);
      }
    `,
  });

  const cumulusMesh = new THREE.Mesh(instGeo, cloudMat);
  cumulusMesh.frustumCulled = false;
  cumulusMesh.renderOrder = -1;
  group.add(cumulusMesh);

  return {
    group,
    update: (timeSec, windDirX, windDirZ, windSpeedMs, sunDir) => {
      cloudUniforms.uTime.value = timeSec;
      cloudUniforms.uWindDir.value.set(windDirX, windDirZ);
      cloudUniforms.uWindSpeed.value = windSpeedMs;
      cloudUniforms.uSunDir.value.copy(sunDir).normalize();

      cirrusDome.rotation.y = timeSec * 0.00055 * (windDirX >= 0 ? 1 : -1);
    },
    setFlirMode: (enabled) => {
      group.visible = !enabled;
    },
    dispose: () => {
      cirrusGeo.dispose();
      cirrusMat.dispose();
      instGeo.dispose();
      cloudMat.dispose();
    },
  };
}
