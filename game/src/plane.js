// The Kestrel's flight model: throttle, bank, pitch, stall, fuel and hull.
// Arcade-honest — energy matters (climbing bleeds speed, diving gains it),
// turns come from bank, and the wing lets go if you get slow and greedy.

import { PLANE, clamp, lerp, angleDelta } from './config.js';

export function newPlane(spawn) {
  return {
    x: spawn.x, y: spawn.y, z: spawn.z,
    heading: spawn.heading,       // radians, 0 = north (-z), clockwise
    pitch: 0,                     // radians, + nose up
    roll: 0,                      // radians, + right bank
    speed: spawn.speed ?? 46,     // m/s
    vy: 0,                        // vertical speed, m/s
    throttle: 0.72,
    fuel: 1,                      // 0..1
    hull: 1,                      // 0..1
    stalled: false,
    onGround: false,
    propPhase: 0,
  };
}

// controls: { pitchIn, rollIn } in -1..1, throttleDelta per second.
// wind: { x, z } m/s. groundY: terrain height under the plane.
export function stepPlane(p, controls, dt, wind, groundY) {
  // Throttle lever moves, engine answers a beat later.
  p.throttle = clamp(p.throttle + controls.throttleDelta * dt, 0, 1);
  const burning = p.throttle > 0.02 && p.fuel > 0;
  if (burning) p.fuel = Math.max(0, p.fuel - (dt / (PLANE.fuelMinutes * 60)) * (0.35 + p.throttle));
  const power = p.fuel > 0 ? p.throttle : 0;

  // Stick: pitch and roll chase the pilot's input, faster with airspeed.
  const authority = clamp(p.speed / 40, 0.25, 1.25);
  const targetRoll = controls.rollIn * PLANE.maxRoll;
  p.roll = lerp(p.roll, targetRoll, 1 - Math.exp(-dt * 3.2 * authority));
  const targetPitch = controls.pitchIn * 0.42;
  p.pitch = lerp(p.pitch, targetPitch, 1 - Math.exp(-dt * 2.4 * authority));

  // Stall: too slow with the nose up and the wing drops, nose falls through.
  p.stalled = p.speed < PLANE.stallSpeed && !p.onGround;
  if (p.stalled) {
    p.pitch = lerp(p.pitch, -0.38, 1 - Math.exp(-dt * 2.2));
    p.roll += Math.sin(p.propPhase * 0.7) * dt * 0.35;   // a wing rocks
  }

  // Energy: thrust pushes toward cruise, gravity trades height for speed.
  const thrustAccel = power * 9.5;
  const dragAccel = 0.0038 * p.speed * p.speed * (1 + Math.abs(p.roll) * 0.55);
  const gravityAccel = -Math.sin(p.pitch) * 9.81;
  p.speed = clamp(p.speed + (thrustAccel - dragAccel + gravityAccel) * dt, 0, PLANE.maxSpeed + 30);

  // Coordinated turn from bank; heading rate fades when slow.
  const turn = Math.tan(clamp(p.roll, -1.2, 1.2)) * PLANE.turnRate * clamp(p.speed / PLANE.cruiseSpeed, 0.3, 1.15);
  p.heading += turn * dt;

  // Vertical speed follows pitch and speed, capped by climb performance;
  // a stalled wing sinks no matter where the nose points.
  const wantedVy = Math.sin(p.pitch) * p.speed * 0.92;
  p.vy = lerp(p.vy, clamp(wantedVy, -34, PLANE.climbRate + 6), 1 - Math.exp(-dt * 1.8));
  if (p.stalled) p.vy = Math.min(p.vy, -7 - (PLANE.stallSpeed - p.speed) * 0.5);

  const vx = Math.sin(p.heading) * Math.cos(p.pitch) * p.speed + wind.x;
  const vz = -Math.cos(p.heading) * Math.cos(p.pitch) * p.speed + wind.z;
  p.x += vx * dt;
  p.z += vz * dt;
  p.y += p.vy * dt;
  p.propPhase += dt * (6 + power * 46);

  // The valley rim is the edge of the world: a gentle wall of rising air
  // turns you back rather than letting you leave the map.
  const limit = 3050;
  if (Math.abs(p.x) > limit || Math.abs(p.z) > limit) {
    const home = Math.atan2(-p.x, p.z);   // heading back to the middle
    p.heading += angleDelta(p.heading, home) * dt * 0.7;
    p.x = clamp(p.x, -limit - 200, limit + 200);
    p.z = clamp(p.z, -limit - 200, limit + 200);
  }

  // Ground contact is judged by the caller (runway vs hillside), but the
  // plane never sinks through the earth while rolling.
  if (p.y < groundY + 1.6) {
    p.y = groundY + 1.6;
    if (p.vy < 0) p.vy = 0;
  }
  return p;
}

// How a touchdown reads: returns 'smooth' | 'firm' | 'hard' | 'crash'.
export function touchdownQuality(p, alignedWithStrip) {
  if (p.speed > 62 || p.vy < -9 || Math.abs(p.roll) > 0.5) return 'crash';
  if (!alignedWithStrip) return p.vy < -4.5 || p.speed > 48 ? 'crash' : 'hard';
  if (p.vy < -5.5 || p.speed > 52) return 'hard';
  if (p.vy < -2.6 || p.speed > 42) return 'firm';
  return 'smooth';
}

export const knots = (ms) => ms * 1.94384;
export const feet = (m) => m * 3.28084;
