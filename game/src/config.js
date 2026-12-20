// Aldermere Skies — shared constants: world size, palette, flight envelope.
// One clear job: numbers every other module agrees on.

export const VIEW_W = 1280;
export const VIEW_H = 720;

// The valley is a square of rolling country, metres across, centred on (0,0).
export const WORLD_SIZE = 6400;          // metres, edge to edge
export const GRID = 128;                 // heightfield samples per side
export const CELL = WORLD_SIZE / (GRID - 1);

// Flight envelope of the little Aldermere Kestrel monoplane.
export const PLANE = {
  stallSpeed: 24,        // m/s — below this the wing lets go
  cruiseSpeed: 58,       // m/s at full throttle, level
  maxSpeed: 96,          // m/s in a dive before the airframe complains
  maxRoll: 1.15,         // radians of bank the ailerons will hold
  turnRate: 0.62,        // rad/s of heading change at full bank, cruise speed
  climbRate: 14,         // m/s best climb
  fuelMinutes: 6,        // a full tank, at full throttle
};

// Golden-hour palette. Terrain colours are mixed from these by height and slope.
export const PALETTE = {
  skyTop: '#3d4a8f',
  skyMid: '#c96f4a',
  skyLow: '#f7c873',
  sunCore: '#fff3cf',
  sunHalo: 'rgba(255,196,110,0.55)',
  ridgeFar: '#6b5684',
  ridgeNear: '#54446e',
  meadowLow: [106, 148, 74],
  meadowHigh: [150, 160, 84],
  forest: [52, 96, 58],
  rock: [122, 104, 92],
  snow: [244, 240, 235],
  river: [64, 128, 160],
  riverGlint: [250, 205, 140],
  runway: [70, 70, 78],
  runwayMark: [240, 238, 228],
  gateNext: '#ffd75e',
  gateLater: 'rgba(140,220,255,0.75)',
  gateDone: 'rgba(120,255,170,0.55)',
  hudInk: '#eaf6ff',
  hudDim: 'rgba(190,220,245,0.75)',
  hudPanel: 'rgba(10,18,34,0.55)',
  hudWarn: '#ff5d47',
  hudGood: '#7dffb0',
};

// Deterministic PRNG so the valley, trees and villages are the same every visit
// (and the same in every screenshot).
export function mulberry32(seed) {
  let a = seed >>> 0;
  return function next() {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
export const lerp = (a, b, t) => a + (b - a) * t;
export const smoothstep = (a, b, x) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};
// Shortest signed angle from a to b, radians.
export const angleDelta = (a, b) => {
  let d = (b - a) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return d;
};
export const deg = (rad) => (rad * 180) / Math.PI;
export const headingDeg = (rad) => ((deg(rad) % 360) + 360) % 360;
