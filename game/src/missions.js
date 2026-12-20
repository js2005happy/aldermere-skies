// Three sorties over the Aldermere valley. Each is a chain of gates to thread
// in order, then a landing back on the meadow strip. Fuel and hull carry the
// whole sortie, so throttle discipline is part of the score.

import { riverCentreX, RUNWAY } from './world.js';

function gate(x, y, z, heading, radius = 46) {
  return { x, y, z, heading, radius, done: false };
}

// Gates strung along the river, alternating banks so the line weaves.
function riverGates(count, height, weave) {
  const gates = [];
  for (let k = 0; k < count; k++) {
    const z = 2100 - k * (4200 / (count - 1));
    const side = k % 2 === 0 ? 1 : -1;
    const x = riverCentreX(z) + side * weave;
    const ahead = riverCentreX(z - 300) - riverCentreX(z + 300);
    gates.push(gate(x, height + (k % 3) * 26, z, Math.atan2(ahead, 600), 48));
  }
  return gates;
}

export const MISSIONS = [
  {
    id: 'gate-run',
    name: 'Sortie 1 · Gate Run',
    brief: 'Thread eight gates down the river, then bring her home to the strip.',
    timeOfDay: 0.0,               // golden hour
    wind: { x: 1.5, z: 0.5 },
    fuel: 1,
    spawn: { x: RUNWAY.x - 500, y: 240, z: RUNWAY.z + 1500, heading: -0.1, speed: 48 },
    gates: () => riverGates(8, 190, 260),
    parSeconds: 210,
  },
  {
    id: 'canyon-slalom',
    name: 'Sortie 2 · Canyon Slalom',
    brief: 'Low gates, tight turns, a crosswind off the ridge. Mind the trees.',
    timeOfDay: 0.45,              // later, warmer light
    wind: { x: -6.5, z: 2.0 },
    fuel: 0.82,
    spawn: { x: -300, y: 300, z: 2500, heading: 0.15, speed: 52 },
    gates: () => riverGates(10, 105, 430),
    parSeconds: 250,
  },
  {
    id: 'dusk-landing',
    name: 'Sortie 3 · Dusk Landing',
    brief: 'Six gates in the last of the light, half a tank, and a landing to make.',
    timeOfDay: 0.85,              // dusk
    wind: { x: 3.0, z: -2.5 },
    fuel: 0.52,
    spawn: { x: 900, y: 420, z: 2600, heading: -0.35, speed: 50 },
    gates: () => riverGates(6, 260, 340),
    parSeconds: 200,
  },
];

// Score a finished sortie: gates, time against par, fuel left, hull intact,
// and how the landing read. Max is a round 10,000.
export function scoreSortie({ gatesHit, gatesTotal, seconds, parSeconds, fuelLeft, hullLeft, landing }) {
  const gatePts = Math.round(4500 * (gatesHit / gatesTotal));
  const timePts = Math.round(1800 * Math.max(0, Math.min(1, parSeconds / Math.max(seconds, 1))));
  const fuelPts = Math.round(900 * fuelLeft);
  const hullPts = Math.round(900 * hullLeft);
  const landingPts = { smooth: 900, firm: 620, hard: 300, crash: 0, none: 0 }[landing] ?? 0;
  return {
    gatePts, timePts, fuelPts, hullPts, landingPts,
    total: gatePts + timePts + fuelPts + hullPts + landingPts,
  };
}

export function gradeFor(total) {
  if (total >= 8800) return 'Valley ace';
  if (total >= 7200) return 'Seasoned hand';
  if (total >= 5400) return 'Steady pilot';
  if (total >= 3400) return 'Getting the feel';
  return 'Walked away from it';
}
