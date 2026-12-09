/**
 * Deterministic procedural terrain height function shared between
 * the Three.js terrain mesh and the RK4 ballistic collision solver.
 * Coordinates are in meters: (0, 0) is the 120mm mortar firing position.
 * North is -Z, East is +X.
 */
export function groundHeightAt(x: number, z: number): number {
  const distFromMortar = Math.hypot(x, z);

  // Smooth flat firing pad around (0, 0) up to r=65m so surrounding terrain triangles stay level
  const padBlend = smoothstep(65, 125, distFromMortar);

  // Rolling steppe hills & valley ridges
  const macroHills =
    Math.sin(x * 0.0014 + 0.4) * Math.cos(z * 0.0012 - 0.3) * 26 +
    Math.sin((x + z) * 0.00075) * 18;

  const ridge = Math.cos(x * 0.0026 - 0.8) * Math.sin(z * 0.0019 + 0.5) * 11;
  const microUndulation = Math.sin(x * 0.011) * Math.cos(z * 0.011) * 1.6;

  // Base elevation ~120m ASL at mortar pad, gentle valley drop toward North (-Z)
  const baseElevation = 120;
  const terrainDelta = (macroHills + ridge + microUndulation) * padBlend;

  return baseElevation + terrainDelta;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}
