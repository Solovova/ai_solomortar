import * as THREE from 'three';

function createRng(seedInit: number) {
  let seed = seedInit;
  return () => {
    seed = (seed * 1664525 + 1013904223) % 4294967296;
    return seed / 4294967296;
  };
}

/**
 * Generates high-detail seamless steppe grass & soil CanvasTextures with
 * albedo map, micro-relief bumpMap, and moisture/dry-grass roughnessMap.
 */
export function createTerrainTextures(maxAnisotropy: number): {
  map: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
} {
  const size = 1024;
  const rand = createRng(31415);

  const colorCanvas = document.createElement('canvas');
  colorCanvas.width = size;
  colorCanvas.height = size;
  const ctx = colorCanvas.getContext('2d')!;

  // Realistic Ukrainian steppe chernozem soil & olive turf base
  ctx.fillStyle = '#3b422a';
  ctx.fillRect(0, 0, size, size);

  // Soft soil, dry straw, clover & loamy meadow patches (seamless wrap)
  for (let i = 0; i < 920; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const r = 10 + rand() * 44;
    const pick = rand();
    const col =
      pick < 0.34
        ? 'rgba(50, 44, 30, 0.26)'
        : pick < 0.66
        ? 'rgba(68, 76, 44, 0.24)'
        : pick < 0.88
        ? 'rgba(104, 94, 58, 0.20)'
        : 'rgba(40, 48, 28, 0.22)';
    ctx.fillStyle = col;
    for (const ox of [-size, 0, size]) {
      for (const oy of [-size, 0, size]) {
        if (x + ox + r < 0 || x + ox - r > size || y + oy + r < 0 || y + oy - r > size) {
          continue;
        }
        ctx.beginPath();
        ctx.arc(x + ox, y + oy, r, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  // Fine organic grass blades, dry straw flecks & dark chernozem specks
  for (let i = 0; i < 20000; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const len = 3 + rand() * 9;
    const ang = rand() * Math.PI * 2;
    const pick = rand();
    ctx.strokeStyle =
      pick < 0.30
        ? 'rgba(32, 36, 22, 0.52)'
        : pick < 0.65
        ? 'rgba(78, 88, 48, 0.44)'
        : pick < 0.88
        ? 'rgba(124, 112, 68, 0.38)'
        : 'rgba(54, 44, 30, 0.42)';
    ctx.lineWidth = 0.85 + rand() * 1.3;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + Math.cos(ang) * len, y + Math.sin(ang) * len);
    ctx.stroke();
  }

  // Natural pebbles & weathered soil grit
  for (let i = 0; i < 1800; i++) {
    const x = rand() * size;
    const y = rand() * size;
    ctx.fillStyle = rand() > 0.45 ? 'rgba(128, 120, 98, 0.22)' : 'rgba(38, 34, 26, 0.32)';
    ctx.fillRect(x, y, 1.5 + rand() * 2, 1.5 + rand() * 2);
  }

  const map = new THREE.CanvasTexture(colorCanvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(360, 360);
  map.anisotropy = maxAnisotropy;

  // High-contrast grayscale micro-relief bump map + matching roughness map
  const bSize = 512;
  const bumpCanvas = document.createElement('canvas');
  bumpCanvas.width = bSize;
  bumpCanvas.height = bSize;
  const bCtx = bumpCanvas.getContext('2d')!;
  bCtx.fillStyle = '#808080';
  bCtx.fillRect(0, 0, bSize, bSize);

  const roughCanvas = document.createElement('canvas');
  roughCanvas.width = bSize;
  roughCanvas.height = bSize;
  const rCtx = roughCanvas.getContext('2d')!;
  rCtx.fillStyle = '#e6e6e6';
  rCtx.fillRect(0, 0, bSize, bSize);

  for (let i = 0; i < 12000; i++) {
    const x = rand() * bSize;
    const y = rand() * bSize;
    const v = 64 + Math.floor(rand() * 128);
    bCtx.fillStyle = `rgb(${v},${v},${v})`;
    bCtx.fillRect(x, y, 1.8 + rand() * 2.2, 1.8 + rand() * 2.2);

    const rv = 205 + Math.floor(rand() * 48);
    rCtx.fillStyle = `rgb(${rv},${rv},${rv})`;
    rCtx.fillRect(x, y, 3 + rand() * 4, 3 + rand() * 4);
  }
  const bumpMap = new THREE.CanvasTexture(bumpCanvas);
  bumpMap.wrapS = THREE.RepeatWrapping;
  bumpMap.wrapT = THREE.RepeatWrapping;
  bumpMap.repeat.set(360, 360);
  bumpMap.anisotropy = maxAnisotropy;

  const roughnessMap = new THREE.CanvasTexture(roughCanvas);
  roughnessMap.wrapS = THREE.RepeatWrapping;
  roughnessMap.wrapT = THREE.RepeatWrapping;
  roughnessMap.repeat.set(360, 360);
  roughnessMap.anisotropy = maxAnisotropy;

  return { map, bumpMap, roughnessMap };
}

/**
 * Compacted dugout chernozem/clay earth texture for the mortar firing pit floor & berm.
 */
export function createPitEarthTexture(maxAnisotropy: number): {
  map: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
} {
  const size = 1024;
  const rand = createRng(9123);
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  const grad = ctx.createRadialGradient(512, 512, 48, 512, 512, 512);
  grad.addColorStop(0, '#332b1f');
  grad.addColorStop(0.28, '#493d2c');
  grad.addColorStop(0.62, '#5b4e3a');
  grad.addColorStop(0.84, '#544b35');
  grad.addColorStop(1, '#495134');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  // Organic compacted soil scuffs, brushed loam variation & fine grit (no circular polka dots)
  for (let i = 0; i < 4800; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const w = 1.5 + rand() * 14;
    const h = 1.0 + rand() * 4.5;
    const p = rand();
    ctx.fillStyle =
      p < 0.45
        ? 'rgba(26, 20, 14, 0.14)'
        : p < 0.8
        ? 'rgba(110, 96, 72, 0.09)'
        : 'rgba(138, 126, 100, 0.08)';
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(rand() * Math.PI);
    ctx.fillRect(-w * 0.5, -h * 0.5, w, h);
    ctx.restore();
  }
  for (let i = 0; i < 6000; i++) {
    const p = rand();
    ctx.fillStyle =
      p < 0.5 ? 'rgba(20, 16, 11, 0.22)' : 'rgba(132, 118, 92, 0.18)';
    ctx.fillRect(rand() * size, rand() * size, 1.5, 1.5);
  }

  // Subtle concentric baseplate recoil ring & spade impressions
  ctx.strokeStyle = 'rgba(22, 17, 11, 0.46)';
  ctx.lineWidth = 11;
  ctx.beginPath();
  ctx.arc(512, 512, 86, 0, Math.PI * 2);
  ctx.stroke();

  // Blast scorch dust fan forward of mortar
  const blastGrad = ctx.createRadialGradient(512, 460, 10, 512, 340, 180);
  blastGrad.addColorStop(0, 'rgba(32, 28, 22, 0.35)');
  blastGrad.addColorStop(1, 'rgba(32, 28, 22, 0)');
  ctx.fillStyle = blastGrad;
  ctx.fillRect(280, 160, 464, 360);

  // Worn path leading South (+Z) out of pit entrance
  const pathGrad = ctx.createLinearGradient(512, 560, 512, 1024);
  pathGrad.addColorStop(0, 'rgba(62, 52, 36, 0.42)');
  pathGrad.addColorStop(1, 'rgba(72, 62, 45, 0.08)');
  ctx.fillStyle = pathGrad;
  ctx.beginPath();
  ctx.moveTo(444, 560);
  ctx.lineTo(580, 560);
  ctx.lineTo(638, 1024);
  ctx.lineTo(386, 1024);
  ctx.closePath();
  ctx.fill();

  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = maxAnisotropy;

  const bumpCanvas = document.createElement('canvas');
  bumpCanvas.width = 512;
  bumpCanvas.height = 512;
  const bCtx = bumpCanvas.getContext('2d')!;
  bCtx.fillStyle = '#808080';
  bCtx.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 9500; i++) {
    const v = 58 + Math.floor(rand() * 140);
    bCtx.fillStyle = `rgb(${v},${v},${v})`;
    bCtx.fillRect(rand() * 512, rand() * 512, 2.5, 2.5);
  }
  const bumpMap = new THREE.CanvasTexture(bumpCanvas);
  bumpMap.anisotropy = maxAnisotropy;

  return { map, bumpMap };
}

/**
 * Woven burlap sandbag texture + bump map with realistic dirt staining and seam stitching.
 */
export function createSandbagTextures(maxAnisotropy: number): {
  map: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
} {
  const size = 256;
  const rand = createRng(5521);
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#7e7054';
  ctx.fillRect(0, 0, size, size);

  // Burlap weave threads
  for (let y = 0; y < size; y += 3) {
    ctx.fillStyle = y % 6 === 0 ? 'rgba(46, 38, 26, 0.26)' : 'rgba(162, 146, 118, 0.16)';
    ctx.fillRect(0, y, size, 1.5);
  }
  for (let x = 0; x < size; x += 3) {
    ctx.fillStyle = x % 6 === 0 ? 'rgba(46, 38, 26, 0.22)' : 'rgba(162, 146, 118, 0.14)';
    ctx.fillRect(x, 0, 1.5, size);
  }

  // Earth dust mottling & moisture stains
  for (let i = 0; i < 950; i++) {
    ctx.fillStyle =
      rand() > 0.32 ? 'rgba(52, 43, 30, 0.24)' : 'rgba(144, 130, 102, 0.15)';
    ctx.beginPath();
    ctx.arc(rand() * size, rand() * size, 1.5 + rand() * 6, 0, Math.PI * 2);
    ctx.fill();
  }

  // Stitched end seam & tie band
  ctx.strokeStyle = 'rgba(42, 34, 22, 0.62)';
  ctx.setLineDash([5, 3]);
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(0, size * 0.5);
  ctx.lineTo(size, size * 0.5);
  ctx.stroke();

  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = maxAnisotropy;

  const bump = document.createElement('canvas');
  bump.width = size;
  bump.height = size;
  const bCtx = bump.getContext('2d')!;
  bCtx.fillStyle = '#808080';
  bCtx.fillRect(0, 0, size, size);
  for (let y = 0; y < size; y += 3) {
    bCtx.fillStyle = y % 6 === 0 ? '#5c5c5c' : '#a4a4a4';
    bCtx.fillRect(0, y, size, 1.5);
  }
  for (let x = 0; x < size; x += 3) {
    bCtx.fillStyle = x % 6 === 0 ? 'rgba(80,80,80,0.55)' : 'rgba(178,178,178,0.55)';
    bCtx.fillRect(x, 0, 1.5, size);
  }
  const bumpMap = new THREE.CanvasTexture(bump);
  bumpMap.anisotropy = maxAnisotropy;

  return { map, bumpMap };
}

/**
 * Weathered pine/oak timber logs for trench revetment walls & bunker roof beams.
 */
export function createLogTimberTexture(maxAnisotropy: number): {
  map: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
} {
  const size = 256;
  const rand = createRng(8842);
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#524230';
  ctx.fillRect(0, 0, size, size);

  // Natural longitudinal wood grain + subtle weathered knots (no zebra stripes)
  for (let i = 0; i < 420; i++) {
    const x = rand() * size;
    ctx.fillStyle =
      rand() > 0.45 ? 'rgba(32, 24, 16, 0.24)' : 'rgba(112, 92, 66, 0.16)';
    ctx.fillRect(x, 0, 1 + rand() * 3.5, size);
  }
  for (let i = 0; i < 120; i++) {
    ctx.fillStyle = 'rgba(28, 21, 14, 0.28)';
    ctx.beginPath();
    ctx.ellipse(rand() * size, rand() * size, 2 + rand() * 4, 6 + rand() * 14, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.anisotropy = maxAnisotropy;

  const bump = document.createElement('canvas');
  bump.width = size;
  bump.height = size;
  const bCtx = bump.getContext('2d')!;
  bCtx.fillStyle = '#808080';
  bCtx.fillRect(0, 0, size, size);
  for (let i = 0; i < 260; i++) {
    const v = 64 + Math.floor(rand() * 124);
    bCtx.fillStyle = `rgb(${v},${v},${v})`;
    bCtx.fillRect(0, rand() * size, size, 1 + rand() * 2.5);
  }
  const bumpMap = new THREE.CanvasTexture(bump);
  bumpMap.wrapS = THREE.RepeatWrapping;
  bumpMap.wrapT = THREE.RepeatWrapping;
  bumpMap.anisotropy = maxAnisotropy;

  return { map, bumpMap };
}

/**
 * Deeply furrowed vertical tree bark texture + bump map.
 */
export function createBarkTexture(maxAnisotropy: number): {
  map: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
} {
  const size = 256;
  const rand = createRng(6249);
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#47392b';
  ctx.fillRect(0, 0, size, size);

  for (let i = 0; i < 240; i++) {
    const x = rand() * size;
    ctx.fillStyle =
      rand() > 0.45 ? 'rgba(26, 20, 14, 0.45)' : 'rgba(108, 90, 68, 0.26)';
    ctx.fillRect(x, 0, 1.5 + rand() * 4, size);
  }
  for (let i = 0; i < 160; i++) {
    ctx.fillStyle = rand() > 0.68 ? 'rgba(68, 84, 46, 0.24)' : 'rgba(40, 32, 22, 0.28)';
    ctx.fillRect(rand() * size, rand() * size, 3 + rand() * 7, 8 + rand() * 20);
  }

  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(2, 3);
  map.anisotropy = maxAnisotropy;

  const bump = document.createElement('canvas');
  bump.width = size;
  bump.height = size;
  const bCtx = bump.getContext('2d')!;
  bCtx.fillStyle = '#808080';
  bCtx.fillRect(0, 0, size, size);
  for (let i = 0; i < 280; i++) {
    const v = 46 + Math.floor(rand() * 150);
    bCtx.fillStyle = `rgb(${v},${v},${v})`;
    bCtx.fillRect(rand() * size, 0, 2 + rand() * 4, size);
  }
  const bumpMap = new THREE.CanvasTexture(bump);
  bumpMap.wrapS = THREE.RepeatWrapping;
  bumpMap.wrapT = THREE.RepeatWrapping;
  bumpMap.repeat.set(2, 3);
  bumpMap.anisotropy = maxAnisotropy;

  return { map, bumpMap };
}

/**
 * Fine high-density organic leaf cluster texture for broadleaf oak/poplar & shrub canopies.
 */
export function createFoliageTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const size = 512;
  const rand = createRng(7321);
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#202b17';
  ctx.fillRect(0, 0, size, size);

  const palette = ['#2c3d1e', '#384b26', '#192312', '#44572e', '#526032'];
  for (let i = 0; i < 4200; i++) {
    ctx.fillStyle = palette[Math.floor(rand() * palette.length)];
    const x = rand() * size;
    const y = rand() * size;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(rand() * Math.PI * 2);
    ctx.beginPath();
    ctx.ellipse(0, 0, 3.0 + rand() * 4.8, 1.6 + rand() * 2.6, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(4, 4);
  tex.anisotropy = maxAnisotropy;
  return tex;
}

/**
 * Fine layered conifer pine-needle spray texture for Scots pine boughs.
 */
export function createPineNeedleTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const size = 512;
  const rand = createRng(5814);
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#1b2715';
  ctx.fillRect(0, 0, size, size);

  const palette = ['#25381c', '#2f4523', '#152010', '#3a4f2b', '#22331a'];
  for (let i = 0; i < 6200; i++) {
    ctx.strokeStyle = palette[Math.floor(rand() * palette.length)];
    ctx.lineWidth = 1.0 + rand() * 1.25;
    const x = rand() * size;
    const y = rand() * size;
    const a = rand() * Math.PI * 2;
    const len = 4 + rand() * 7;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + Math.cos(a) * len, y + Math.sin(a) * len);
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(4, 4);
  tex.anisotropy = maxAnisotropy;
  return tex;
}

/**
 * Weathered military timber planks for pit duckboards and wooden props.
 */
export function createWoodPlankTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const size = 256;
  const rand = createRng(2107);
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#6c583d';
  ctx.fillRect(0, 0, size, size);

  const planks = 4;
  const ph = size / planks;
  for (let p = 0; p < planks; p++) {
    const y0 = p * ph;
    ctx.fillStyle = p % 2 === 0 ? '#6e5a3f' : '#635138';
    ctx.fillRect(0, y0, size, ph - 3);
    for (let g = 0; g < 32; g++) {
      ctx.fillStyle = 'rgba(42, 32, 20, 0.25)';
      ctx.fillRect(0, y0 + rand() * (ph - 4), size, 1 + rand() * 1.5);
    }
    // Nail heads
    ctx.fillStyle = '#25211c';
    ctx.fillRect(14, y0 + 10, 4, 4);
    ctx.fillRect(14, y0 + ph - 16, 4, 4);
    ctx.fillRect(size - 18, y0 + 10, 4, 4);
    ctx.fillRect(size - 18, y0 + ph - 16, 4, 4);

    ctx.fillStyle = '#2b2319';
    ctx.fillRect(0, y0 + ph - 3, size, 3);
  }

  for (let i = 0; i < 520; i++) {
    ctx.fillStyle = 'rgba(64, 54, 38, 0.22)';
    ctx.fillRect(rand() * size, rand() * size, 3, 2);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = maxAnisotropy;
  return tex;
}

/**
 * Waterproof olive field tarpaulin texture for ammo niche shelter.
 */
export function createTarpTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const size = 256;
  const rand = createRng(4410);
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#3f4931';
  ctx.fillRect(0, 0, size, size);

  for (let i = 0; i < 48; i++) {
    ctx.strokeStyle = 'rgba(25, 30, 20, 0.26)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(0, rand() * size);
    ctx.lineTo(size, rand() * size);
    ctx.stroke();
  }
  for (let i = 0; i < 450; i++) {
    ctx.fillStyle = 'rgba(84, 78, 56, 0.16)';
    ctx.fillRect(rand() * size, rand() * size, 4, 4);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  return tex;
}

/**
 * Olive military ammo crate face with stencil "120 ОФ-843Б".
 */
export function createAmmoCrateTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const rand = createRng(1984);
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#475031';
  ctx.fillRect(0, 0, 256, 128);

  for (let i = 0; i < 34; i++) {
    ctx.fillStyle = 'rgba(30, 34, 20, 0.24)';
    ctx.fillRect(0, rand() * 128, 256, 1.5);
  }

  ctx.strokeStyle = '#323822';
  ctx.lineWidth = 5;
  ctx.strokeRect(4, 4, 248, 120);

  ctx.fillStyle = 'rgba(225, 192, 72, 0.9)';
  ctx.font = 'bold 20px monospace';
  ctx.textAlign = 'center';
  ctx.fillText('120 ОФ-843Б', 128, 60);
  ctx.font = 'bold 14px monospace';
  ctx.fillText('2 ШТ · ПІДР. М-12', 128, 84);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  return tex;
}

/**
 * Authentic 120mm ОФ-843Б cast-iron mortar shell body texture (mapped along Lathe V).
 */
export function createShellBodyTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const rand = createRng(3088);
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#3b452e';
  ctx.fillRect(0, 0, 256, 256);

  // Machined steel bourrelet ring
  ctx.fillStyle = '#757d7f';
  ctx.fillRect(0, 98, 256, 36);

  ctx.fillStyle = '#202425';
  ctx.fillRect(0, 106, 256, 4);
  ctx.fillRect(0, 115, 256, 4);
  ctx.fillRect(0, 124, 256, 4);

  // Yellow HE warhead band
  ctx.fillStyle = '#dda926';
  ctx.fillRect(0, 62, 256, 18);

  ctx.fillStyle = '#1b1d1b';
  ctx.fillRect(0, 40, 256, 8);

  for (let i = 0; i < 360; i++) {
    ctx.fillStyle = 'rgba(220, 225, 215, 0.08)';
    ctx.fillRect(rand() * 256, rand() * 256, 4, 1);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.anisotropy = maxAnisotropy;
  return tex;
}

/**
 * High-detail perforated woodland military camouflage net texture.
 */
export function createCamoNetTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const size = 512;
  const rand = createRng(1091);
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  ctx.clearRect(0, 0, size, size);

  ctx.strokeStyle = '#343c24';
  ctx.lineWidth = 4;
  for (let i = -size; i < size * 2; i += 24) {
    ctx.beginPath();
    ctx.moveTo(i, 0);
    ctx.lineTo(i + size, size);
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(i, size);
    ctx.lineTo(i + size, 0);
    ctx.stroke();
  }

  const colors = ['#485432', '#646240', '#333d25', '#584c35', '#766f4d'];
  for (let i = 0; i < 460; i++) {
    ctx.fillStyle = colors[Math.floor(rand() * colors.length)];
    const x = rand() * size;
    const y = rand() * size;
    const w = 14 + rand() * 28;
    const h = 9 + rand() * 18;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(rand() * Math.PI);
    ctx.beginPath();
    ctx.moveTo(-w * 0.5, -h * 0.35);
    ctx.lineTo(0, -h * 0.55);
    ctx.lineTo(w * 0.5, -h * 0.25);
    ctx.lineTo(w * 0.38, h * 0.5);
    ctx.lineTo(-w * 0.42, h * 0.42);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(2.5, 2.5);
  tex.anisotropy = maxAnisotropy;
  return tex;
}

/**
 * Painted military armor metal bump & subtle brush/wear grain.
 */
export function createPaintedMetalBump(maxAnisotropy: number): THREE.CanvasTexture {
  const rand = createRng(1702);
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#808080';
  ctx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 2400; i++) {
    const v = 108 + Math.floor(rand() * 40);
    ctx.fillStyle = `rgb(${v},${v},${v})`;
    ctx.fillRect(rand() * 256, rand() * 256, 3 + rand() * 2, 1);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(4, 4);
  tex.anisotropy = maxAnisotropy;
  return tex;
}

/**
 * Engraved optical mil scale dial texture for MPM-44M sight drums & goniometer ring.
 */
export function createSightScaleTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#1e2220';
  ctx.fillRect(0, 0, 512, 128);

  // Brushed brass/steel bevel edges
  ctx.fillStyle = '#b48b3b';
  ctx.fillRect(0, 0, 512, 12);
  ctx.fillRect(0, 116, 512, 12);

  // Fine engraved graduation ticks (00..55)
  ctx.strokeStyle = '#ece9de';
  ctx.fillStyle = '#ece9de';
  ctx.font = 'bold 18px monospace';
  ctx.textAlign = 'center';

  const totalTicks = 60;
  for (let i = 0; i < totalTicks; i++) {
    const x = (i / totalTicks) * 512;
    const isMajor = i % 5 === 0;
    ctx.lineWidth = isMajor ? 2.4 : 1.2;
    ctx.beginPath();
    ctx.moveTo(x, 18);
    ctx.lineTo(x, isMajor ? 48 : 34);
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(x, 110);
    ctx.lineTo(x, isMajor ? 92 : 100);
    ctx.stroke();

    if (i % 10 === 0) {
      const label = String(i).padStart(2, '0');
      ctx.fillText(label, x + 2, 74);
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.anisotropy = maxAnisotropy;
  return tex;
}

/**
 * Illuminated field artillery tablet screen (tactical topo map + grid + target crosshair).
 */
export function createTabletScreenTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 192;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#111915';
  ctx.fillRect(0, 0, 256, 192);

  // Subtle topo contour lines
  ctx.strokeStyle = 'rgba(94, 168, 107, 0.25)';
  ctx.lineWidth = 1.2;
  for (let r = 24; r <= 120; r += 22) {
    ctx.beginPath();
    ctx.ellipse(150, 80, r * 1.2, r * 0.75, 0.3, 0, Math.PI * 2);
    ctx.stroke();
  }

  // MGRS grid
  ctx.strokeStyle = 'rgba(160, 190, 170, 0.16)';
  ctx.lineWidth = 1;
  for (let x = 0; x < 256; x += 32) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, 192);
    ctx.stroke();
  }
  for (let y = 0; y < 192; y += 32) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(256, y);
    ctx.stroke();
  }

  // Firing line vector & target reticle
  ctx.strokeStyle = '#d99b26';
  ctx.lineWidth = 2;
  ctx.setLineDash([5, 4]);
  ctx.beginPath();
  ctx.moveTo(54, 152);
  ctx.lineTo(176, 56);
  ctx.stroke();
  ctx.setLineDash([]);

  ctx.fillStyle = '#5ea86b';
  ctx.beginPath();
  ctx.arc(54, 152, 5, 0, Math.PI * 2);
  ctx.fill();

  ctx.strokeStyle = '#dc4a38';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(176, 56, 10, 0, Math.PI * 2);
  ctx.stroke();

  ctx.fillStyle = '#e4ece5';
  ctx.font = 'bold 12px monospace';
  ctx.fillText('КРОПИВА · СКВ 120', 10, 18);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  return tex;
}

/**
 * Textured blast crater decal with scorched center, radial ejecta streaks & torn sod rim.
 */
export function createCraterTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const size = 256;
  const rand = createRng(9941);
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  ctx.clearRect(0, 0, size, size);

  const grad = ctx.createRadialGradient(128, 128, 4, 128, 128, 124);
  grad.addColorStop(0, 'rgba(14, 12, 10, 0.96)');
  grad.addColorStop(0.28, 'rgba(26, 22, 17, 0.92)');
  grad.addColorStop(0.55, 'rgba(72, 58, 40, 0.80)');
  grad.addColorStop(0.80, 'rgba(92, 78, 56, 0.42)');
  grad.addColorStop(1, 'rgba(92, 78, 56, 0)');
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.arc(128, 128, 124, 0, Math.PI * 2);
  ctx.fill();

  // Radial blast rays / soot streaks
  for (let i = 0; i < 42; i++) {
    const a = rand() * Math.PI * 2;
    const r0 = 14 + rand() * 18;
    const r1 = 62 + rand() * 58;
    ctx.strokeStyle =
      rand() > 0.35 ? 'rgba(20, 17, 14, 0.55)' : 'rgba(104, 86, 62, 0.42)';
    ctx.lineWidth = 1.5 + rand() * 4;
    ctx.beginPath();
    ctx.moveTo(128 + Math.cos(a) * r0, 128 + Math.sin(a) * r0);
    ctx.lineTo(128 + Math.cos(a) * r1, 128 + Math.sin(a) * r1);
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  return tex;
}

/**
 * Soft multi-lobe volumetric cumulus cloud puff sprite texture (alpha in A, internal fluff density in RGB).
 */
export function createVolumetricCloudPuffTexture(): THREE.CanvasTexture {
  const size = 256;
  const rand = createRng(7013);
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  ctx.clearRect(0, 0, size, size);

  // Soft outer body
  const baseGrad = ctx.createRadialGradient(128, 128, 14, 128, 128, 120);
  baseGrad.addColorStop(0, 'rgba(255, 255, 255, 0.72)');
  baseGrad.addColorStop(0.5, 'rgba(242, 245, 248, 0.36)');
  baseGrad.addColorStop(1, 'rgba(235, 240, 245, 0)');
  ctx.fillStyle = baseGrad;
  ctx.beginPath();
  ctx.arc(128, 128, 120, 0, Math.PI * 2);
  ctx.fill();

  // Cauliflower cumulus sub-lobes for billowing realistic silhouettes
  for (let i = 0; i < 28; i++) {
    const a = rand() * Math.PI * 2;
    const dist = rand() * 54;
    const cx = 128 + Math.cos(a) * dist;
    const cy = 128 + Math.sin(a) * dist * 0.72;
    const r = 26 + rand() * 44;
    const g = ctx.createRadialGradient(cx, cy - r * 0.14, 4, cx, cy, r);
    const alpha = 0.22 + rand() * 0.26;
    g.addColorStop(0, `rgba(255, 255, 255, ${alpha})`);
    g.addColorStop(0.6, `rgba(244, 247, 250, ${alpha * 0.45})`);
    g.addColorStop(1, 'rgba(240, 244, 248, 0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * High-altitude wispy cirrus streaks texture for upper atmospheric dome.
 */
export function createCirrusSkyTexture(): THREE.CanvasTexture {
  const w = 1024;
  const h = 512;
  const rand = createRng(4049);
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  ctx.clearRect(0, 0, w, h);

  // Subtle brushed cirrus filaments concentrated in mid-upper sky band
  for (let i = 0; i < 160; i++) {
    const x = rand() * w;
    const y = h * (0.12 + rand() * 0.62);
    const len = 70 + rand() * 210;
    const thick = 6 + rand() * 22;
    const tilt = (rand() - 0.5) * 0.18;
    const alpha = 0.04 + rand() * 0.08;

    for (const ox of [-w, 0, w]) {
      ctx.save();
      ctx.translate(x + ox, y);
      ctx.rotate(tilt);
      const grad = ctx.createRadialGradient(0, 0, 2, 0, 0, len);
      grad.addColorStop(0, `rgba(255, 250, 240, ${alpha})`);
      grad.addColorStop(0.55, `rgba(242, 245, 250, ${alpha * 0.45})`);
      grad.addColorStop(1, 'rgba(240, 244, 250, 0)');
      ctx.fillStyle = grad;
      ctx.scale(1, thick / len);
      ctx.beginPath();
      ctx.arc(0, 0, len, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  return tex;
}

export function createStakeTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  const stripes = 6;
  const h = canvas.height / stripes;
  for (let i = 0; i < stripes; i++) {
    ctx.fillStyle = i % 2 === 0 ? '#d93b2b' : '#f1efe8';
    ctx.fillRect(0, i * h, 64, h);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  return tex;
}

export function createContactShadowTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createRadialGradient(64, 64, 8, 64, 64, 62);
  grad.addColorStop(0, 'rgba(0, 0, 0, 0.72)');
  grad.addColorStop(0.55, 'rgba(0, 0, 0, 0.35)');
  grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}
