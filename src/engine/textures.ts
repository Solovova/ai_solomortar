import * as THREE from 'three';

/**
 * Generates procedural tileable CanvasTextures with proper colorSpace and anisotropy.
 */
export function createTerrainTextures(maxAnisotropy: number): {
  map: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
} {
  const size = 512;
  const colorCanvas = document.createElement('canvas');
  colorCanvas.width = size;
  colorCanvas.height = size;
  const ctx = colorCanvas.getContext('2d')!;

  // Steppe grass / dry earth base
  ctx.fillStyle = '#4f5a3e';
  ctx.fillRect(0, 0, size, size);

  // Subtle organic soil & dry grass mottling
  for (let i = 0; i < 4200; i++) {
    const x = Math.random() * size;
    const y = Math.random() * size;
    const r = 1.5 + Math.random() * 6;
    const shade = Math.random();
    if (shade < 0.35) {
      ctx.fillStyle = 'rgba(62, 54, 40, 0.24)'; // earth
    } else if (shade < 0.72) {
      ctx.fillStyle = 'rgba(92, 102, 65, 0.22)'; // steppe grass
    } else {
      ctx.fillStyle = 'rgba(122, 118, 82, 0.18)'; // dry straw
    }
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }

  // Subtle tactical grid lines baked into terrain texture for spatial orientation
  ctx.strokeStyle = 'rgba(20, 26, 20, 0.12)';
  ctx.lineWidth = 1;
  ctx.strokeRect(0, 0, size, size);

  const map = new THREE.CanvasTexture(colorCanvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(220, 220);
  map.anisotropy = maxAnisotropy;

  // Grayscale micro-relief bump map
  const bumpCanvas = document.createElement('canvas');
  bumpCanvas.width = 256;
  bumpCanvas.height = 256;
  const bCtx = bumpCanvas.getContext('2d')!;
  bCtx.fillStyle = '#808080';
  bCtx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 3000; i++) {
    const v = 90 + Math.floor(Math.random() * 80);
    bCtx.fillStyle = `rgb(${v},${v},${v})`;
    bCtx.fillRect(Math.random() * 256, Math.random() * 256, 2, 2);
  }
  const bumpMap = new THREE.CanvasTexture(bumpCanvas);
  bumpMap.wrapS = THREE.RepeatWrapping;
  bumpMap.wrapT = THREE.RepeatWrapping;
  bumpMap.repeat.set(120, 120);

  return { map, bumpMap };
}

/**
 * Compacted dugout earth texture for the mortar firing pit floor & earthen berm.
 */
export function createPitEarthTexture(maxAnisotropy: number): {
  map: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
} {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  const grad = ctx.createRadialGradient(256, 256, 24, 256, 256, 256);
  grad.addColorStop(0, '#3f3628');
  grad.addColorStop(0.38, '#544936');
  grad.addColorStop(0.75, '#625641');
  grad.addColorStop(1, '#52573c');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  // Scuff & gravel speckles
  for (let i = 0; i < 4500; i++) {
    const x = Math.random() * size;
    const y = Math.random() * size;
    const r = 0.8 + Math.random() * 3.2;
    ctx.fillStyle =
      Math.random() > 0.5 ? 'rgba(35, 29, 20, 0.25)' : 'rgba(135, 122, 95, 0.18)';
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }

  // Subtle recoil ring depression around center baseplate
  ctx.strokeStyle = 'rgba(28, 22, 16, 0.35)';
  ctx.lineWidth = 6;
  ctx.beginPath();
  ctx.arc(256, 256, 46, 0, Math.PI * 2);
  ctx.stroke();

  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = maxAnisotropy;

  const bumpCanvas = document.createElement('canvas');
  bumpCanvas.width = 256;
  bumpCanvas.height = 256;
  const bCtx = bumpCanvas.getContext('2d')!;
  bCtx.fillStyle = '#808080';
  bCtx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 3200; i++) {
    const v = 80 + Math.floor(Math.random() * 96);
    bCtx.fillStyle = `rgb(${v},${v},${v})`;
    bCtx.fillRect(Math.random() * 256, Math.random() * 256, 2, 2);
  }
  const bumpMap = new THREE.CanvasTexture(bumpCanvas);

  return { map, bumpMap };
}

/**
 * Woven burlap sandbag texture + bump map.
 */
export function createSandbagTextures(maxAnisotropy: number): {
  map: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
} {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#928364';
  ctx.fillRect(0, 0, size, size);

  // Burlap weave threads
  for (let y = 0; y < size; y += 4) {
    ctx.fillStyle = y % 8 === 0 ? 'rgba(65, 56, 40, 0.18)' : 'rgba(170, 156, 125, 0.14)';
    ctx.fillRect(0, y, size, 2);
  }
  for (let x = 0; x < size; x += 4) {
    ctx.fillStyle = x % 8 === 0 ? 'rgba(65, 56, 40, 0.16)' : 'rgba(170, 156, 125, 0.12)';
    ctx.fillRect(x, 0, 2, size);
  }

  // Earth dust mottling
  for (let i = 0; i < 500; i++) {
    ctx.fillStyle = 'rgba(72, 62, 44, 0.16)';
    ctx.beginPath();
    ctx.arc(Math.random() * size, Math.random() * size, 2 + Math.random() * 6, 0, Math.PI * 2);
    ctx.fill();
  }

  // Center stitched seam
  ctx.strokeStyle = 'rgba(55, 45, 32, 0.45)';
  ctx.setLineDash([5, 4]);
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
  for (let y = 0; y < size; y += 4) {
    bCtx.fillStyle = y % 8 === 0 ? '#686868' : '#969696';
    bCtx.fillRect(0, y, size, 2);
  }
  for (let x = 0; x < size; x += 4) {
    bCtx.fillStyle = x % 8 === 0 ? 'rgba(90,90,90,0.45)' : 'rgba(165,165,165,0.45)';
    bCtx.fillRect(x, 0, 2, size);
  }
  const bumpMap = new THREE.CanvasTexture(bump);
  bumpMap.anisotropy = maxAnisotropy;

  return { map, bumpMap };
}

/**
 * Weathered military timber planks for pit duckboards and wooden props.
 */
export function createWoodPlankTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const size = 256;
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
    for (let g = 0; g < 26; g++) {
      ctx.fillStyle = 'rgba(42, 32, 20, 0.22)';
      ctx.fillRect(0, y0 + Math.random() * (ph - 4), size, 1 + Math.random() * 1.5);
    }
    // Plank gap
    ctx.fillStyle = '#2b2319';
    ctx.fillRect(0, y0 + ph - 3, size, 3);
  }

  // Mud wear near center
  for (let i = 0; i < 420; i++) {
    ctx.fillStyle = 'rgba(64, 54, 38, 0.2)';
    ctx.fillRect(Math.random() * size, Math.random() * size, 3, 2);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = maxAnisotropy;
  return tex;
}

/**
 * Olive military ammo crate face with stencil "120 ОФ-843Б".
 */
export function createAmmoCrateTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#475031';
  ctx.fillRect(0, 0, 256, 128);

  for (let i = 0; i < 24; i++) {
    ctx.fillStyle = 'rgba(30, 34, 20, 0.2)';
    ctx.fillRect(0, Math.random() * 128, 256, 1.5);
  }

  ctx.strokeStyle = '#323822';
  ctx.lineWidth = 4;
  ctx.strokeRect(4, 4, 248, 120);

  // Yellow military ordnance stencil
  ctx.fillStyle = 'rgba(225, 192, 72, 0.85)';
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
 * Lathe v=0 (bottom/tail) -> canvas bottom; v=1 (top/nose) -> canvas top.
 */
export function createShellBodyTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;

  // Olive-drab painted cast-iron body
  ctx.fillStyle = '#3c462f';
  ctx.fillRect(0, 0, 256, 256);

  // Machined steel bourrelet ring around waist (v ~ 0.48..0.62 -> y ~ 95..135)
  ctx.fillStyle = '#737a7c';
  ctx.fillRect(0, 98, 256, 36);

  // 3 dark obturator grooves inside bourrelet
  ctx.fillStyle = '#222627';
  ctx.fillRect(0, 106, 256, 4);
  ctx.fillRect(0, 115, 256, 4);
  ctx.fillRect(0, 124, 256, 4);

  // Yellow HE explosive identification band above bourrelet
  ctx.fillStyle = '#d9a926';
  ctx.fillRect(0, 62, 256, 18);

  // Black tactical marking band near nose
  ctx.fillStyle = '#1b1d1b';
  ctx.fillRect(0, 40, 256, 8);

  // Subtle steel wear scratches
  for (let i = 0; i < 320; i++) {
    ctx.fillStyle = 'rgba(220, 225, 215, 0.08)';
    ctx.fillRect(Math.random() * 256, Math.random() * 256, 4, 1);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.anisotropy = maxAnisotropy;
  return tex;
}

/**
 * Perforated military camouflage net texture with cutout openings.
 */
export function createCamoNetTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  ctx.clearRect(0, 0, size, size);

  // Mesh backing grid
  ctx.strokeStyle = '#394228';
  ctx.lineWidth = 3;
  for (let i = -size; i < size * 2; i += 16) {
    ctx.beginPath();
    ctx.moveTo(i, 0);
    ctx.lineTo(i + size, size);
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(i, size);
    ctx.lineTo(i + size, 0);
    ctx.stroke();
  }

  // Irregular olive / khaki / charcoal cloth leaves leaving ~30% light gaps
  const colors = ['#4d5737', '#676443', '#384129', '#5a4f38'];
  let seed = 1091;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) % 4294967296;
    return seed / 4294967296;
  };
  for (let i = 0; i < 180; i++) {
    ctx.fillStyle = colors[Math.floor(rand() * colors.length)];
    const x = rand() * size;
    const y = rand() * size;
    const w = 10 + rand() * 20;
    const h = 8 + rand() * 14;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(rand() * Math.PI);
    ctx.fillRect(-w * 0.5, -h * 0.5, w, h);
    ctx.restore();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(2, 2);
  tex.anisotropy = maxAnisotropy;
  return tex;
}

export function createPaintedMetalBump(maxAnisotropy: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#808080';
  ctx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 1800; i++) {
    const v = 112 + Math.floor(Math.random() * 32);
    ctx.fillStyle = `rgb(${v},${v},${v})`;
    ctx.fillRect(Math.random() * 256, Math.random() * 256, 3, 1);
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
