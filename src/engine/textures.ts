import * as THREE from 'three';

function createRng(seedInit: number) {
  let seed = seedInit;
  return () => {
    seed = (seed * 1664525 + 1013904223) % 4294967296;
    return seed / 4294967296;
  };
}

/**
 * Generates high-detail seamless steppe grass & soil CanvasTextures with proper colorSpace and anisotropy.
 */
export function createTerrainTextures(maxAnisotropy: number): {
  map: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
} {
  const size = 1024;
  const rand = createRng(31415);

  const colorCanvas = document.createElement('canvas');
  colorCanvas.width = size;
  colorCanvas.height = size;
  const ctx = colorCanvas.getContext('2d')!;

  // Rich steppe soil & moss-grass base
  ctx.fillStyle = '#4c5738';
  ctx.fillRect(0, 0, size, size);

  // Soft soil & meadow patches (wrapped across edges for seamless tiling)
  for (let i = 0; i < 650; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const r = 12 + rand() * 38;
    const pick = rand();
    const col =
      pick < 0.34
        ? 'rgba(66, 58, 40, 0.18)'
        : pick < 0.68
        ? 'rgba(84, 96, 56, 0.22)'
        : 'rgba(116, 112, 72, 0.16)';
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

  // Fine organic grass blades, dry straw flecks & dark loam speckles
  for (let i = 0; i < 14000; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const len = 3 + rand() * 8;
    const ang = rand() * Math.PI * 2;
    const pick = rand();
    ctx.strokeStyle =
      pick < 0.28
        ? 'rgba(46, 54, 30, 0.45)'
        : pick < 0.64
        ? 'rgba(98, 114, 62, 0.42)'
        : pick < 0.88
        ? 'rgba(138, 128, 78, 0.38)'
        : 'rgba(64, 52, 36, 0.35)';
    ctx.lineWidth = 1 + rand() * 1.4;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + Math.cos(ang) * len, y + Math.sin(ang) * len);
    ctx.stroke();
  }

  const map = new THREE.CanvasTexture(colorCanvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(380, 380);
  map.anisotropy = maxAnisotropy;

  // High-contrast grayscale micro-relief bump map
  const bSize = 512;
  const bumpCanvas = document.createElement('canvas');
  bumpCanvas.width = bSize;
  bumpCanvas.height = bSize;
  const bCtx = bumpCanvas.getContext('2d')!;
  bCtx.fillStyle = '#808080';
  bCtx.fillRect(0, 0, bSize, bSize);
  for (let i = 0; i < 9500; i++) {
    const v = 70 + Math.floor(rand() * 116);
    bCtx.fillStyle = `rgb(${v},${v},${v})`;
    bCtx.fillRect(rand() * bSize, rand() * bSize, 2 + rand() * 2, 2 + rand() * 2);
  }
  const bumpMap = new THREE.CanvasTexture(bumpCanvas);
  bumpMap.wrapS = THREE.RepeatWrapping;
  bumpMap.wrapT = THREE.RepeatWrapping;
  bumpMap.repeat.set(380, 380);
  bumpMap.anisotropy = maxAnisotropy;

  return { map, bumpMap };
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
  grad.addColorStop(0, '#362e22');
  grad.addColorStop(0.28, '#4a3f2e');
  grad.addColorStop(0.62, '#5c4f3b');
  grad.addColorStop(0.84, '#564d37');
  grad.addColorStop(1, '#4b5235');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  // Compacted churned earth patches, clay clods & gravel
  for (let i = 0; i < 2400; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const r = 1.5 + rand() * 9;
    const p = rand();
    ctx.fillStyle =
      p < 0.45
        ? 'rgba(32, 26, 18, 0.24)'
        : p < 0.8
        ? 'rgba(118, 102, 78, 0.16)'
        : 'rgba(155, 144, 118, 0.15)';
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }

  // Subtle concentric recoil pad disturbance & crew foot-traffic tracks toward South (+Y on canvas)
  ctx.strokeStyle = 'rgba(24, 19, 13, 0.38)';
  ctx.lineWidth = 10;
  ctx.beginPath();
  ctx.arc(512, 512, 92, 0, Math.PI * 2);
  ctx.stroke();

  // Worn path leading South (+Z) out of pit entrance
  const pathGrad = ctx.createLinearGradient(512, 560, 512, 1024);
  pathGrad.addColorStop(0, 'rgba(66, 56, 40, 0.35)');
  pathGrad.addColorStop(1, 'rgba(72, 62, 45, 0.08)');
  ctx.fillStyle = pathGrad;
  ctx.beginPath();
  ctx.moveTo(450, 560);
  ctx.lineTo(574, 560);
  ctx.lineTo(630, 1024);
  ctx.lineTo(394, 1024);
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
  for (let i = 0; i < 8000; i++) {
    const v = 64 + Math.floor(rand() * 128);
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

  ctx.fillStyle = '#8d7d5e';
  ctx.fillRect(0, 0, size, size);

  // Burlap weave threads
  for (let y = 0; y < size; y += 3) {
    ctx.fillStyle = y % 6 === 0 ? 'rgba(58, 49, 34, 0.22)' : 'rgba(176, 162, 130, 0.16)';
    ctx.fillRect(0, y, size, 1.5);
  }
  for (let x = 0; x < size; x += 3) {
    ctx.fillStyle = x % 6 === 0 ? 'rgba(58, 49, 34, 0.19)' : 'rgba(176, 162, 130, 0.14)';
    ctx.fillRect(x, 0, 1.5, size);
  }

  // Earth dust mottling & moisture stains
  for (let i = 0; i < 750; i++) {
    ctx.fillStyle =
      rand() > 0.35 ? 'rgba(66, 56, 39, 0.18)' : 'rgba(154, 140, 112, 0.14)';
    ctx.beginPath();
    ctx.arc(rand() * size, rand() * size, 1.5 + rand() * 6, 0, Math.PI * 2);
    ctx.fill();
  }

  // Stitched end seam & tie band
  ctx.strokeStyle = 'rgba(46, 38, 26, 0.55)';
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
    bCtx.fillStyle = y % 6 === 0 ? '#626262' : '#9c9c9c';
    bCtx.fillRect(0, y, size, 1.5);
  }
  for (let x = 0; x < size; x += 3) {
    bCtx.fillStyle = x % 6 === 0 ? 'rgba(84,84,84,0.5)' : 'rgba(172,172,172,0.5)';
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

  ctx.fillStyle = '#584631';
  ctx.fillRect(0, 0, size, size);

  for (let i = 0; i < 240; i++) {
    const y = rand() * size;
    ctx.fillStyle =
      rand() > 0.48 ? 'rgba(38, 28, 18, 0.30)' : 'rgba(118, 96, 68, 0.20)';
    ctx.fillRect(0, y, size, 1 + rand() * 2.5);
  }
  // Subtle bark crevices & lower mud stain
  for (let i = 0; i < 120; i++) {
    ctx.fillStyle = 'rgba(34, 27, 19, 0.18)';
    ctx.fillRect(rand() * size, rand() * size, 14 + rand() * 34, 1.5);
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
  for (let i = 0; i < 240; i++) {
    const v = 68 + Math.floor(rand() * 118);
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

  for (let i = 0; i < 220; i++) {
    const x = rand() * size;
    ctx.fillStyle =
      rand() > 0.45 ? 'rgba(28, 22, 16, 0.42)' : 'rgba(104, 86, 66, 0.25)';
    ctx.fillRect(x, 0, 1.5 + rand() * 4, size);
  }
  // Subtle mossy bark plates
  for (let i = 0; i < 140; i++) {
    ctx.fillStyle = rand() > 0.7 ? 'rgba(68, 82, 46, 0.22)' : 'rgba(42, 34, 24, 0.26)';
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
  for (let i = 0; i < 260; i++) {
    const v = 50 + Math.floor(rand() * 145);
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

  ctx.fillStyle = '#25351b';
  ctx.fillRect(0, 0, size, size);

  const palette = ['#344a24', '#415b2d', '#202f17', '#4f6936', '#5e7039'];
  for (let i = 0; i < 3400; i++) {
    ctx.fillStyle = palette[Math.floor(rand() * palette.length)];
    const x = rand() * size;
    const y = rand() * size;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(rand() * Math.PI * 2);
    ctx.beginPath();
    ctx.ellipse(0, 0, 3.2 + rand() * 5.2, 1.8 + rand() * 2.8, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(3, 3);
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

  ctx.fillStyle = '#1f301b';
  ctx.fillRect(0, 0, size, size);

  const palette = ['#2a4224', '#34502b', '#1b2917', '#3f5b32', '#263a20'];
  for (let i = 0; i < 5200; i++) {
    ctx.strokeStyle = palette[Math.floor(rand() * palette.length)];
    ctx.lineWidth = 1.1 + rand() * 1.3;
    const x = rand() * size;
    const y = rand() * size;
    const a = rand() * Math.PI * 2;
    const len = 4 + rand() * 8;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + Math.cos(a) * len, y + Math.sin(a) * len);
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(3, 3);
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
    for (let g = 0; g < 28; g++) {
      ctx.fillStyle = 'rgba(42, 32, 20, 0.24)';
      ctx.fillRect(0, y0 + rand() * (ph - 4), size, 1 + rand() * 1.5);
    }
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

  for (let i = 0; i < 40; i++) {
    ctx.strokeStyle = 'rgba(25, 30, 20, 0.25)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(0, rand() * size);
    ctx.lineTo(size, rand() * size);
    ctx.stroke();
  }
  for (let i = 0; i < 400; i++) {
    ctx.fillStyle = 'rgba(84, 78, 56, 0.15)';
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

  for (let i = 0; i < 28; i++) {
    ctx.fillStyle = 'rgba(30, 34, 20, 0.22)';
    ctx.fillRect(0, rand() * 128, 256, 1.5);
  }

  ctx.strokeStyle = '#323822';
  ctx.lineWidth = 4;
  ctx.strokeRect(4, 4, 248, 120);

  ctx.fillStyle = 'rgba(225, 192, 72, 0.88)';
  ctx.font = 'bold 20px monospace';
  ctx.textAlign = 'center';
  ctx.fillText('120 ОФ-843Б', 128, 62);
  ctx.font = 'bold 14px monospace';
  ctx.fillText('2 ШТ · ПІДР. М-12', 128, 86);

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

  ctx.fillStyle = '#3c462f';
  ctx.fillRect(0, 0, 256, 256);

  ctx.fillStyle = '#737a7c';
  ctx.fillRect(0, 98, 256, 36);

  ctx.fillStyle = '#222627';
  ctx.fillRect(0, 106, 256, 4);
  ctx.fillRect(0, 115, 256, 4);
  ctx.fillRect(0, 124, 256, 4);

  ctx.fillStyle = '#d9a926';
  ctx.fillRect(0, 62, 256, 18);

  ctx.fillStyle = '#1b1d1b';
  ctx.fillRect(0, 40, 256, 8);

  for (let i = 0; i < 320; i++) {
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

  // Twine mesh backing diamond grid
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

  // Scalloped woodland garnish strips leaving natural sunlight gaps (~30%)
  const colors = ['#485432', '#646240', '#333d25', '#584c35', '#766f4d'];
  for (let i = 0; i < 420; i++) {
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

export function createPaintedMetalBump(maxAnisotropy: number): THREE.CanvasTexture {
  const rand = createRng(1702);
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#808080';
  ctx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 1800; i++) {
    const v = 112 + Math.floor(rand() * 32);
    ctx.fillStyle = `rgb(${v},${v},${v})`;
    ctx.fillRect(rand() * 256, rand() * 256, 3, 1);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(4, 4);
  tex.anisotropy = maxAnisotropy;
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
