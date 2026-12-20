// The Aldermere valley: a heightfield with a river carved through it, one
// grass-strip airstrip on the meadow, pine woods, and two hamlets.
// Everything is generated from a fixed seed — same valley every flight.

import { WORLD_SIZE, GRID, CELL, mulberry32, clamp, lerp, smoothstep } from './config.js';

export const WATER_Y = 18.5;            // river surface height, metres (valley floor sits just under it)
export const RUNWAY = {
  x: 420, z: 1150,                      // centre of the strip
  heading: -0.32,                       // radians, direction of travel on final
  length: 620, width: 34,
  elev: 26,                             // flattened meadow height
};

// The river wanders north–south; its centreline x as a function of z.
export function riverCentreX(z) {
  return Math.sin(z * 0.00055) * 620 + Math.sin(z * 0.0016 + 1.7) * 240;
}

function valueNoiseFactory(rand, cells) {
  const g = new Float32Array((cells + 1) * (cells + 1));
  for (let i = 0; i < g.length; i++) g[i] = rand();
  return (u, v) => {
    const x = clamp(u, 0, 0.9999) * cells;
    const y = clamp(v, 0, 0.9999) * cells;
    const xi = Math.floor(x), yi = Math.floor(y);
    const xf = x - xi, yf = y - yi;
    const s = (t) => t * t * (3 - 2 * t);
    const a = g[yi * (cells + 1) + xi], b = g[yi * (cells + 1) + xi + 1];
    const c = g[(yi + 1) * (cells + 1) + xi], d = g[(yi + 1) * (cells + 1) + xi + 1];
    return lerp(lerp(a, b, s(xf)), lerp(c, d, s(xf)), s(yf));
  };
}

export function buildWorld() {
  const rand = mulberry32(20261220);
  const octaves = [
    { n: valueNoiseFactory(rand, 6), amp: 300 },
    { n: valueNoiseFactory(rand, 12), amp: 150 },
    { n: valueNoiseFactory(rand, 24), amp: 62 },
    { n: valueNoiseFactory(rand, 48), amp: 24 },
  ];
  const heights = new Float32Array(GRID * GRID);
  const half = WORLD_SIZE / 2;

  for (let j = 0; j < GRID; j++) {
    for (let i = 0; i < GRID; i++) {
      const x = -half + i * CELL;
      const z = -half + j * CELL;
      const u = i / (GRID - 1), v = j / (GRID - 1);
      let h = 0;
      for (const o of octaves) h += (o.n(u, v) - 0.42) * o.amp;
      // Rim of high ground so the valley feels enclosed.
      const rim = Math.max(Math.abs(x), Math.abs(z)) / half;
      h += smoothstep(0.62, 1.0, rim) * 520;
      // Carve the river valley: pull ground down near the centreline.
      const dxRiver = Math.abs(x - riverCentreX(z));
      const valley = smoothstep(980, 120, dxRiver);
      h = lerp(h, 14 + Math.sin(z * 0.002) * 4, valley * 0.92);
      // Flatten the airstrip meadow.
      const dx = x - RUNWAY.x, dz = z - RUNWAY.z;
      const along = dx * Math.sin(RUNWAY.heading) - dz * Math.cos(RUNWAY.heading);
      const across = dx * Math.cos(RUNWAY.heading) + dz * Math.sin(RUNWAY.heading);
      const pad = smoothstep(560, 330, Math.abs(along)) * smoothstep(300, 90, Math.abs(across));
      h = lerp(h, RUNWAY.elev, pad);
      heights[j * GRID + i] = Math.max(h, 2);
    }
  }

  const world = {
    heights,
    trees: scatterTrees(rand, heights),
    houses: scatterHouses(rand, heights),
    clouds: scatterClouds(rand),
  };
  world.groundHeight = (x, z) => sampleHeight(heights, x, z);
  return world;
}

export function sampleHeight(heights, x, z) {
  const half = WORLD_SIZE / 2;
  const gx = clamp((x + half) / CELL, 0, GRID - 1.001);
  const gz = clamp((z + half) / CELL, 0, GRID - 1.001);
  const i = Math.floor(gx), j = Math.floor(gz);
  const fx = gx - i, fz = gz - j;
  const a = heights[j * GRID + i], b = heights[j * GRID + i + 1];
  const c = heights[(j + 1) * GRID + i], d = heights[(j + 1) * GRID + i + 1];
  return lerp(lerp(a, b, fx), lerp(c, d, fx), fz);
}

function scatterTrees(rand, heights) {
  const trees = [];
  const half = WORLD_SIZE / 2;
  for (let tries = 0; tries < 9000 && trees.length < 2400; tries++) {
    const x = (rand() * 2 - 1) * (half - 120);
    const z = (rand() * 2 - 1) * (half - 120);
    const h = sampleHeight(heights, x, z);
    if (h < WATER_Y + 4 || h > 330) continue;                 // not in the river, not on the tops
    if (Math.abs(x - riverCentreX(z)) < 90) continue;         // keep the banks clear
    const dx = x - RUNWAY.x, dz = z - RUNWAY.z;
    if (dx * dx + dz * dz < 520 * 520) continue;              // keep the strip clear
    const slope = Math.abs(sampleHeight(heights, x + 30, z) - h) / 30;
    if (slope > 0.85) continue;
    // Woods grow in drifts: accept more often where a low-frequency mask is high.
    const drift = Math.sin(x * 0.0011 + 2.0) * Math.cos(z * 0.0009 - 1.0);
    if (rand() > 0.35 + drift * 0.45) continue;
    trees.push({ x, z, y: h, s: 7 + rand() * 7, tone: rand() });
  }
  return trees;
}

function scatterHouses(rand, heights) {
  // Two hamlets on the meadow either side of the river bend.
  const houses = [];
  const villages = [
    { x: 760, z: 620, n: 26 },
    { x: -980, z: -420, n: 20 },
    { x: 240, z: -1650, n: 14 },
  ];
  for (const v of villages) {
    for (let k = 0; k < v.n; k++) {
      const x = v.x + (rand() * 2 - 1) * 260;
      const z = v.z + (rand() * 2 - 1) * 200;
      const h = sampleHeight(heights, x, z);
      if (h < WATER_Y + 3 || h > 120) continue;
      houses.push({
        x, z, y: h, rot: rand() * Math.PI,
        w: 12 + rand() * 10, d: 10 + rand() * 8, hgt: 6 + rand() * 4,
        roof: rand(), wall: rand(),
      });
    }
  }
  return houses;
}

function scatterClouds(rand) {
  const clouds = [];
  for (let k = 0; k < 46; k++) {
    clouds.push({
      x: (rand() * 2 - 1) * 5200,
      z: (rand() * 2 - 1) * 5200,
      y: 620 + rand() * 420,
      s: 260 + rand() * 420,
      puffs: 4 + Math.floor(rand() * 4),
      seed: rand() * 100,
    });
  }
  return clouds;
}

// Where the strip's threshold is, and the point a landing rollout should end.
export function runwayEnds() {
  // Forward along the strip is (sin h, -cos h); the threshold is behind the
  // centre against that direction, the far end ahead of it.
  const sx = Math.sin(RUNWAY.heading), cz = Math.cos(RUNWAY.heading);
  return {
    threshold: { x: RUNWAY.x - sx * RUNWAY.length * 0.5, z: RUNWAY.z + cz * RUNWAY.length * 0.5 },
    farEnd: { x: RUNWAY.x + sx * RUNWAY.length * 0.5, z: RUNWAY.z - cz * RUNWAY.length * 0.5 },
  };
}
