export interface ChaseCameraInput {
  shellX: number;
  shellY: number;
  shellZ: number;
  vx: number;
  vy: number;
  vz: number;
  fallbackAzimuthRad: number;
  prevOffset: { x: number; y: number; z: number };
  initialized: boolean;
  dt: number;
  groundHeightAt: (x: number, z: number) => number;
}

export interface ChaseCameraOutput {
  target: { x: number; y: number; z: number };
  position: { x: number; y: number; z: number };
  offset: { x: number; y: number; z: number };
}

/**
 * Computes a translation-locked chase camera position behind the mortar shell.
 * Tracks the shell's visual midpoint (tail origin + ~0.45m along velocity) and
 * damps only the relative camera offset so there is zero world-space lag or
 * teleport oscillation during steep, high-speed terminal descent.
 */
export function computeShellChaseCamera(input: ChaseCameraInput): ChaseCameraOutput {
  const hSpeed = Math.hypot(input.vx, input.vz);
  let hx: number;
  let hz: number;

  if (hSpeed > 0.25) {
    hx = input.vx / hSpeed;
    hz = input.vz / hSpeed;
  } else {
    hx = Math.sin(input.fallbackAzimuthRad);
    hz = -Math.cos(input.fallbackAzimuthRad);
  }

  // Right-hand lateral normal perpendicular to horizontal travel (X=East, Z=South)
  const rx = -hz;
  const rz = hx;

  const desiredX = -hx * 3.8 + rx * 1.65;
  const desiredY = 1.15;
  const desiredZ = -hz * 3.8 + rz * 1.65;

  let offsetX: number;
  let offsetY: number;
  let offsetZ: number;

  if (!input.initialized) {
    offsetX = desiredX;
    offsetY = desiredY;
    offsetZ = desiredZ;
  } else {
    const alpha = 1 - Math.exp(-6 * Math.max(0, input.dt));
    offsetX = input.prevOffset.x + (desiredX - input.prevOffset.x) * alpha;
    offsetY = input.prevOffset.y + (desiredY - input.prevOffset.y) * alpha;
    offsetZ = input.prevOffset.z + (desiredZ - input.prevOffset.z) * alpha;
  }

  // Shell mesh origin is at the tail fins; center look-at near the shell midpoint.
  const speed3d = Math.hypot(input.vx, input.vy, input.vz);
  const bodyCenterDist = 0.42;
  const dirX = speed3d > 0.25 ? input.vx / speed3d : hx;
  const dirY = speed3d > 0.25 ? input.vy / speed3d : 0;
  const dirZ = speed3d > 0.25 ? input.vz / speed3d : hz;

  const targetX = input.shellX + dirX * bodyCenterDist;
  const targetY = input.shellY + dirY * bodyCenterDist;
  const targetZ = input.shellZ + dirZ * bodyCenterDist;

  const camX = targetX + offsetX;
  const camZ = targetZ + offsetZ;
  const groundY = input.groundHeightAt(camX, camZ);
  const camY = Math.max(targetY + offsetY, groundY + 0.75);

  return {
    target: { x: targetX, y: targetY, z: targetZ },
    position: { x: camX, y: camY, z: camZ },
    offset: { x: offsetX, y: offsetY, z: offsetZ },
  };
}
