// The view out of the Kestrel: a software-projected heightfield valley at
// golden hour — river, pine woods, hamlets, the meadow strip, glowing gates —
// with the aircraft in frame (chase) or its lit panel (cockpit). Canvas 2D,
// painter's algorithm, no assets: every shape is drawn from the world data.

import { VIEW_W, VIEW_H, WORLD_SIZE, GRID, CELL, PALETTE, clamp, lerp, smoothstep, mulberry32 } from './config.js';
import { WATER_Y, RUNWAY, riverCentreX } from './world.js';

const FOCAL = 1060;
const SUN_AZIMUTH = -0.55;              // radians of heading the sun sits on (west-northwest)
const SUN_ELEV = 0.16;

export function createRenderer(ctx, world) {
  const cam = { x: 0, y: 300, z: 0, heading: 0, pitch: 0, roll: 0, init: false };
  const particles = [];

  function burst(x, y, z, colour, n = 26, spread = 14) {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2;
      const v = (0.3 + Math.random() * 0.7) * spread;
      particles.push({
        x, y, z, vx: Math.cos(a) * v, vy: Math.random() * spread * 0.7, vz: Math.sin(a) * v,
        life: 0.9 + Math.random() * 0.8, age: 0, colour, size: 2 + Math.random() * 3,
      });
    }
  }

  // Camera basis from heading/pitch/roll. Forward is -z at heading 0.
  function basis(heading, pitch, roll) {
    const ch = Math.cos(heading), sh = Math.sin(heading);
    const cp = Math.cos(pitch), sp = Math.sin(pitch);
    const fwd = { x: sh * cp, y: sp, z: -ch * cp };
    let right = { x: ch, y: 0, z: sh };
    let up = {
      x: right.y * fwd.z - right.z * fwd.y,
      y: right.z * fwd.x - right.x * fwd.z,
      z: right.x * fwd.y - right.y * fwd.x,
    };
    const cr = Math.cos(roll), sr = Math.sin(roll);
    const r2 = { x: right.x * cr + up.x * sr, y: right.y * cr + up.y * sr, z: right.z * cr + up.z * sr };
    const u2 = { x: up.x * cr - right.x * sr, y: up.y * cr - right.y * sr, z: up.z * cr - right.z * sr };
    right = r2; up = u2;
    return { fwd, right, up };
  }

  function makeProjector(c, b) {
    return (x, y, z) => {
      const dx = x - c.x, dy = y - c.y, dz = z - c.z;
      const depth = dx * b.fwd.x + dy * b.fwd.y + dz * b.fwd.z;
      if (depth < 3) return null;
      const rx = dx * b.right.x + dy * b.right.y + dz * b.right.z;
      const uy = dx * b.up.x + dy * b.up.y + dz * b.up.z;
      return { x: VIEW_W / 2 + (rx / depth) * FOCAL, y: VIEW_H / 2 - (uy / depth) * FOCAL, depth };
    };
  }

  function draw(state) {
    const { plane, gates, nextGate, cameraMode, timeOfDay, time, dt } = state;
    updateCamera(plane, cameraMode, dt);
    const b = basis(cam.heading, cam.pitch, cam.roll);
    const project = makeProjector(cam, b);

    drawSky(timeOfDay, cam.heading, cam.pitch);
    const items = [];
    collectTerrain(items, project);
    collectRiver(items, project, time);
    collectTrees(items, project);
    collectHouses(items, project);
    items.sort((a, c) => c.depth - a.depth);
    for (const it of items) it.draw();
    drawRunway(project, time);
    drawGates(project, gates, nextGate, time);
    drawClouds(project, timeOfDay);
    drawShadow(project, plane);
    stepParticles(project, dt);
    if (cameraMode === 'chase') drawAircraft(plane, time);
    else drawCockpit(plane, time);
    if (state.vignette > 0) drawVignette(state.vignette);
  }

  function updateCamera(plane, mode, dt) {
    if (!cam.init) {
      cam.heading = plane.heading; cam.pitch = plane.pitch; cam.roll = plane.roll; cam.init = true;
    }
    const k = 1 - Math.exp(-dt * 4.2);
    let dh = plane.heading - cam.heading;
    while (dh > Math.PI) dh -= Math.PI * 2;
    while (dh < -Math.PI) dh += Math.PI * 2;
    cam.heading += dh * k;
    cam.pitch = lerp(cam.pitch, plane.pitch * 0.82 - 0.045, k);
    cam.roll = lerp(cam.roll, plane.roll * (mode === 'chase' ? 0.55 : 0.92), k);
    const b = basis(cam.heading, cam.pitch, 0);
    if (mode === 'chase') {
      const back = 27, up = 8.5;
      cam.x = plane.x - b.fwd.x * back;
      cam.y = plane.y - b.fwd.y * back + up;
      cam.z = plane.z - b.fwd.z * back;
      const ground = world.groundHeight(cam.x, cam.z) + 4;
      if (cam.y < ground) cam.y = ground;
    } else {
      cam.x = plane.x + b.fwd.x * 1.5;
      cam.y = plane.y + 1.7;
      cam.z = plane.z + b.fwd.z * 1.5;
    }
  }

  function drawSky(tod, heading, pitch) {
    // tod 0 = golden hour, 1 = dusk: the whole sky slides toward indigo.
    const top = mixHex(PALETTE.skyTop, '#1d2447', tod);
    const mid = mixHex(PALETTE.skyMid, '#7a4460', tod);
    const low = mixHex(PALETTE.skyLow, '#e08a52', tod);
    const horizonY = VIEW_H / 2 + Math.tan(pitch) * FOCAL * 0.55;
    const g = ctx.createLinearGradient(0, 0, 0, Math.max(horizonY, 60));
    g.addColorStop(0, top); g.addColorStop(0.55, mid); g.addColorStop(1, low);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, VIEW_W, VIEW_H);

    // Sun: fixed in the world, so it swings across the view as you turn.
    let rel = SUN_AZIMUTH - heading;
    while (rel > Math.PI) rel -= Math.PI * 2;
    while (rel < -Math.PI) rel += Math.PI * 2;
    if (Math.abs(rel) < 1.15) {
      const sx = VIEW_W / 2 + Math.tan(rel) * FOCAL;
      const sy = horizonY - Math.tan(SUN_ELEV - pitch) * FOCAL;
      const halo = ctx.createRadialGradient(sx, sy, 4, sx, sy, 300);
      halo.addColorStop(0, 'rgba(255,224,160,0.85)');
      halo.addColorStop(0.25, PALETTE.sunHalo);
      halo.addColorStop(1, 'rgba(255,180,90,0)');
      ctx.fillStyle = halo;
      ctx.fillRect(sx - 300, sy - 300, 600, 600);
      ctx.fillStyle = hexA(PALETTE.sunCore, 1 - tod * 0.35);
      ctx.beginPath(); ctx.arc(sx, sy, 23 - tod * 5, 0, Math.PI * 2); ctx.fill();
    }

    // Distant ground haze below the horizon, so gaps between near quads and
    // the edge of the heightfield read as far country, not sky.
    const ground = ctx.createLinearGradient(0, horizonY - 30, 0, VIEW_H);
    ground.addColorStop(0, mixHex('#c98d5f', '#6e4a5e', tod));
    ground.addColorStop(0.35, mixHex('#7d7a52', '#4c4258', tod));
    ground.addColorStop(1, mixHex('#4c613c', '#332e42', tod));
    ctx.fillStyle = ground;
    ctx.fillRect(0, Math.max(0, horizonY - 30), VIEW_W, VIEW_H);

    // Two silhouette ridge lines that parallax against the heading.
    drawRidge(horizonY, heading, 0.9, 92, PALETTE.ridgeFar, 7, tod);
    drawRidge(horizonY, heading, 1.7, 54, PALETTE.ridgeNear, 13, tod);
  }

  function drawRidge(horizonY, heading, parallax, amp, colour, seed, tod) {
    const rand = mulberry32(seed * 977);
    const peaks = [];
    for (let i = 0; i <= 24; i++) peaks.push(0.35 + rand() * 0.65);
    ctx.fillStyle = mixHex(colour, '#241d3d', tod * 0.7);
    ctx.beginPath();
    ctx.moveTo(0, VIEW_H);
    for (let x = 0; x <= VIEW_W; x += 16) {
      const u = ((x / VIEW_W) * Math.PI * 2 + heading * parallax) / (Math.PI * 2) * 24;
      const i = Math.floor(u) % 24, f = u - Math.floor(u);
      const h = lerp(peaks[((i % 24) + 24) % 24], peaks[(((i + 1) % 24) + 24) % 24], f * f * (3 - 2 * f));
      ctx.lineTo(x, horizonY - h * amp + 26);
    }
    ctx.lineTo(VIEW_W, VIEW_H);
    ctx.closePath(); ctx.fill();
  }

  function terrainColour(h, slope, x, z, depth, tod) {
    let c;
    if (h > 430) c = mixRgb(PALETTE.rock, PALETTE.snow, smoothstep(430, 560, h));
    else if (h > 260) c = mixRgb(PALETTE.meadowHigh, PALETTE.rock, smoothstep(260, 430, h));
    else if (h > 90) c = mixRgb(PALETTE.forest, PALETTE.meadowHigh, smoothstep(90, 260, h));
    else c = mixRgb(PALETTE.meadowLow, PALETTE.forest, smoothstep(30, 90, h) * 0.7);
    if (slope > 0.55) c = mixRgb(c, PALETTE.rock, smoothstep(0.55, 1.1, slope) * 0.8);
    // Field patchwork on the flat valley floor, kept subtle.
    if (h < 60 && slope < 0.25) {
      const patch = Math.sin(Math.floor(x / 240) * 12.9898 + Math.floor(z / 240) * 78.233) * 43758.5453;
      const t = patch - Math.floor(patch);
      if (t > 0.62) c = mixRgb(c, [196, 168, 92], 0.28);
      else if (t < 0.2) c = mixRgb(c, [86, 128, 66], 0.24);
    }
    const shade = clamp(0.86 + slope * -0.1 + (h / 700) * 0.16, 0.62, 1.08);
    const haze = smoothstep(700, 3400, depth) * 0.62;
    const hazeC = tod > 0.5 ? [150, 110, 130] : [247, 199, 150];
    return rgb(mixRgb(scaleRgb(c, shade), hazeC, haze));
  }

  function collectTerrain(items, project) {
    const half = WORLD_SIZE / 2;
    const heights = world.heights;
    const reach = 3600;
    const i0 = clamp(Math.floor((cam.x - reach + half) / CELL), 0, GRID - 2);
    const i1 = clamp(Math.ceil((cam.x + reach + half) / CELL), 0, GRID - 2);
    const j0 = clamp(Math.floor((cam.z - reach + half) / CELL), 0, GRID - 2);
    const j1 = clamp(Math.ceil((cam.z + reach + half) / CELL), 0, GRID - 2);
    const tod = draw.tod ?? 0;
    for (let j = j0; j <= j1; j++) {
      for (let i = i0; i <= i1; i++) {
        const x = -half + i * CELL, z = -half + j * CELL;
        const h00 = heights[j * GRID + i], h10 = heights[j * GRID + i + 1];
        const h01 = heights[(j + 1) * GRID + i], h11 = heights[(j + 1) * GRID + i + 1];
        const cx = x + CELL / 2, cz = z + CELL / 2;
        const dx = cx - cam.x, dz = cz - cam.z;
        if (dx * dx + dz * dz > reach * reach) continue;
        const p00 = project(x, h00, z), p10 = project(x + CELL, h10, z);
        const p01 = project(x, h01, z + CELL), p11 = project(x + CELL, h11, z + CELL);
        if (!p00 || !p10 || !p01 || !p11) continue;
        const depth = (p00.depth + p11.depth) / 2;
        if (Math.max(p00.x, p10.x, p01.x, p11.x) < -80 || Math.min(p00.x, p10.x, p01.x, p11.x) > VIEW_W + 80) continue;
        if (Math.min(p00.y, p10.y, p01.y, p11.y) > VIEW_H + 80) continue;
        const hAvg = (h00 + h10 + h01 + h11) / 4;
        const slope = Math.max(Math.abs(h10 - h00), Math.abs(h01 - h00)) / CELL;
        const colour = terrainColour(hAvg, slope, cx, cz, depth, tod);
        items.push({
          depth,
          draw: () => {
            ctx.fillStyle = colour;
            ctx.strokeStyle = colour;
            ctx.lineWidth = 1.4;
            ctx.beginPath();
            ctx.moveTo(p00.x, p00.y); ctx.lineTo(p10.x, p10.y);
            ctx.lineTo(p11.x, p11.y); ctx.lineTo(p01.x, p01.y);
            ctx.closePath(); ctx.fill(); ctx.stroke();
          },
        });
      }
    }
  }

  function collectRiver(items, project, time) {
    // A ribbon down the valley floor, glinting where it catches the sun.
    for (let z = -3100; z < 3100; z += 55) {
      const x0 = riverCentreX(z), x1 = riverCentreX(z + 55);
      const w = 54;
      const a = project(x0 - w, WATER_Y, z), b = project(x0 + w, WATER_Y, z);
      const c = project(x1 + w, WATER_Y, z + 55), d = project(x1 - w, WATER_Y, z + 55);
      if (!a || !b || !c || !d) continue;
      const depth = (a.depth + c.depth) / 2;
      if (depth > 3400) continue;
      const glint = 0.5 + 0.5 * Math.sin(z * 0.011 + time * 1.4);
      const colour = rgb(mixRgb(PALETTE.river, PALETTE.riverGlint, glint * 0.34 * smoothstep(2400, 500, depth)));
      items.push({
        depth: depth - 2,
        draw: () => {
          ctx.fillStyle = colour;
          ctx.beginPath();
          ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.lineTo(c.x, c.y); ctx.lineTo(d.x, d.y);
          ctx.closePath(); ctx.fill();
        },
      });
    }
  }

  function collectTrees(items, project) {
    for (const t of world.trees) {
      const dx = t.x - cam.x, dz = t.z - cam.z;
      const d2 = dx * dx + dz * dz;
      if (d2 > 1500 * 1500) continue;
      const base = project(t.x, t.y, t.z);
      if (!base || base.x < -40 || base.x > VIEW_W + 40 || base.y < -40 || base.y > VIEW_H + 60) continue;
      const top = project(t.x, t.y + t.s, t.z);
      if (!top) continue;
      const hPx = Math.max(2, base.y - top.y);
      const wPx = hPx * 0.34;
      const shade = 0.7 + t.tone * 0.5;
      const colour = rgb(scaleRgb(mixRgb(PALETTE.forest, [38, 74, 44], t.tone), shade));
      const trunk = 'rgba(74,52,36,0.9)';
      items.push({
        depth: base.depth - 1,
        draw: () => {
          if (hPx > 9) {
            ctx.fillStyle = trunk;
            ctx.fillRect(base.x - 1, base.y - hPx * 0.22, 2, hPx * 0.22);
          }
          ctx.fillStyle = colour;
          ctx.beginPath();
          ctx.moveTo(base.x, base.y - hPx);
          ctx.lineTo(base.x + wPx, base.y - hPx * 0.18);
          ctx.lineTo(base.x + wPx * 0.45, base.y - hPx * 0.18);
          ctx.lineTo(base.x + wPx * 0.8, base.y);
          ctx.lineTo(base.x - wPx * 0.8, base.y);
          ctx.lineTo(base.x - wPx * 0.45, base.y - hPx * 0.18);
          ctx.lineTo(base.x - wPx, base.y - hPx * 0.18);
          ctx.closePath(); ctx.fill();
        },
      });
    }
  }

  function collectHouses(items, project) {
    for (const hs of world.houses) {
      const dx = hs.x - cam.x, dz = hs.z - cam.z;
      if (dx * dx + dz * dz > 2200 * 2200) continue;
      const c = Math.cos(hs.rot), s = Math.sin(hs.rot);
      const corner = (lx, ly, lz) => project(
        hs.x + lx * c - lz * s, hs.y + ly, hs.z + lx * s + lz * c);
      const w = hs.w / 2, d = hs.d / 2, h = hs.hgt;
      const pts = {
        a: corner(-w, 0, -d), b: corner(w, 0, -d), cc: corner(w, 0, d), dd: corner(-w, 0, d),
        a2: corner(-w, h, -d), b2: corner(w, h, -d), c2: corner(w, h, d), d2: corner(-w, h, d),
        r1: corner(0, h + h * 0.62, -d - 1), r2: corner(0, h + h * 0.62, d + 1),
      };
      if (Object.values(pts).some((p) => !p)) continue;
      const wall = rgb(mixRgb([232, 220, 196], [196, 168, 138], hs.wall));
      const roof = rgb(mixRgb([150, 74, 58], [110, 64, 74], hs.roof));
      const depth = pts.a.depth;
      const face = (list, fill) => {
        ctx.fillStyle = fill;
        ctx.beginPath();
        ctx.moveTo(list[0].x, list[0].y);
        for (let i = 1; i < list.length; i++) ctx.lineTo(list[i].x, list[i].y);
        ctx.closePath(); ctx.fill();
      };
      items.push({
        depth: depth - 1,
        draw: () => {
          face([pts.a, pts.b, pts.b2, pts.a2], wall);
          face([pts.b, pts.cc, pts.c2, pts.b2], rgb(scaleRgb([232, 220, 196], 0.82)));
          face([pts.cc, pts.dd, pts.d2, pts.c2], wall);
          face([pts.dd, pts.a, pts.a2, pts.d2], rgb(scaleRgb([232, 220, 196], 0.9)));
          face([pts.a2, pts.b2, pts.r1], wall);
          face([pts.c2, pts.d2, pts.r2], wall);
          face([pts.b2, pts.c2, pts.r2, pts.r1], roof);
          face([pts.d2, pts.a2, pts.r1, pts.r2], rgb(scaleRgb([150, 74, 58], 0.8)));
          // Lit windows at dusk.
          if ((draw.tod ?? 0) > 0.35 && depth < 900) {
            ctx.fillStyle = 'rgba(255,205,110,0.95)';
            const wx = (pts.a.x + pts.b.x) / 2, wy = (pts.a2.y + pts.a.y) / 2;
            ctx.fillRect(wx - 2, wy - 2, 4, 5);
          }
        },
      });
    }
  }

  function drawRunway(project, time) {
    const sx = Math.sin(RUNWAY.heading), cz = Math.cos(RUNWAY.heading);
    // Along-strip forward is (sin h, -cos h); across (right) is (cos h, sin h).
    const pt = (along, across, y = RUNWAY.elev + 0.6) => project(
      RUNWAY.x + sx * along + cz * across, y, RUNWAY.z - cz * along + sx * across);
    const L = RUNWAY.length / 2, W = RUNWAY.width / 2;
    const corners = [pt(-L, -W), pt(-L, W), pt(L, W), pt(L, -W)];
    if (corners.some((p) => !p)) return;
    ctx.fillStyle = rgb(PALETTE.runway);
    poly(corners);
    // Grass shoulder mown lighter either side.
    ctx.fillStyle = 'rgba(150,170,90,0.35)';
    const sh = [pt(-L - 30, -W - 26), pt(-L - 30, W + 26), pt(L + 30, W + 26), pt(L + 30, -W - 26)];
    if (sh.every(Boolean)) { ctx.globalCompositeOperation = 'destination-over'; poly(sh); ctx.globalCompositeOperation = 'source-over'; }
    // Threshold piano keys and centreline dashes.
    ctx.fillStyle = rgb(PALETTE.runwayMark);
    for (let k = -2; k <= 2; k++) {
      const bar = [pt(-L + 12, k * 6 - 1.6), pt(-L + 12, k * 6 + 1.6), pt(-L + 52, k * 6 + 1.6), pt(-L + 52, k * 6 - 1.6)];
      if (bar.every(Boolean)) poly(bar);
    }
    for (let along = -L + 90; along < L - 60; along += 64) {
      const dash = [pt(along, -1.1), pt(along, 1.1), pt(along + 34, 1.1), pt(along + 34, -1.1)];
      if (dash.every(Boolean)) poly(dash);
    }
    // Edge lights, brighter as the light goes.
    const glow = 0.45 + (draw.tod ?? 0) * 0.55;
    for (let along = -L; along <= L; along += 62) {
      for (const side of [-W - 3, W + 3]) {
        const p = pt(along, side, RUNWAY.elev + 1.6);
        if (!p) continue;
        const r = clamp(900 / p.depth, 1, 5);
        ctx.fillStyle = `rgba(255,214,120,${glow})`;
        ctx.beginPath(); ctx.arc(p.x, p.y, r, 0, Math.PI * 2); ctx.fill();
      }
    }
    // Windsock by the threshold.
    const base = pt(-L + 40, W + 34, RUNWAY.elev);
    const top = pt(-L + 40, W + 34, RUNWAY.elev + 13);
    if (base && top) {
      ctx.strokeStyle = 'rgba(240,240,240,0.9)'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(base.x, base.y); ctx.lineTo(top.x, top.y); ctx.stroke();
      const flutter = Math.sin(time * 6) * 3;
      ctx.fillStyle = '#ff7a3c';
      ctx.beginPath();
      ctx.moveTo(top.x, top.y);
      ctx.lineTo(top.x + 26, top.y + 4 + flutter);
      ctx.lineTo(top.x + 26, top.y + 11 + flutter);
      ctx.lineTo(top.x, top.y + 8);
      ctx.closePath(); ctx.fill();
    }
  }

  function drawGates(project, gates, nextGate, time) {
    // Far gates first so the next one paints over them.
    const order = gates.map((g, i) => ({ g, i })).sort((a, c) =>
      dist2(c.g, cam) - dist2(a.g, cam));
    for (const { g, i } of order) {
      if (g.done && i !== nextGate - 1) continue;
      const isNext = i === nextGate;
      const c = Math.cos(g.heading), s = Math.sin(g.heading);
      const ring = [];
      for (let k = 0; k <= 30; k++) {
        const a = (k / 30) * Math.PI * 2;
        const lx = Math.cos(a) * g.radius, ly = Math.sin(a) * g.radius;
        // Ring stands across the line of flight: local x runs across heading.
        const p = project(g.x + lx * c, g.y + ly, g.z + lx * s);
        if (!p) { ring.length = 0; break; }
        ring.push(p);
      }
      if (!ring.length) continue;
      const depth = ring[0].depth;
      const width = clamp(2600 / depth, 1.6, 13) * (isNext ? 1.35 : 1);
      ctx.lineJoin = 'round';
      if (isNext) {
        ctx.strokeStyle = 'rgba(255,190,60,0.30)';
        ctx.lineWidth = width * 2.6;
        strokeRing(ring);
        // Light pillar so the gate reads from across the valley.
        const foot = project(g.x, world.groundHeight(g.x, g.z), g.z);
        const head = project(g.x, g.y, g.z);
        if (foot && head) {
          const grad = ctx.createLinearGradient(0, head.y, 0, foot.y);
          grad.addColorStop(0, 'rgba(255,215,94,0.34)');
          grad.addColorStop(1, 'rgba(255,215,94,0)');
          ctx.fillStyle = grad;
          const w = clamp(5200 / depth, 3, 34);
          ctx.fillRect(head.x - w / 2, head.y, w, foot.y - head.y);
        }
      }
      ctx.strokeStyle = g.done ? PALETTE.gateDone : isNext ? PALETTE.gateNext : PALETTE.gateLater;
      ctx.lineWidth = width;
      strokeRing(ring);
      // Chevrons on the next gate point the way through.
      if (isNext) {
        const centre = project(g.x, g.y, g.z);
        if (centre && depth < 1600) {
          const pulse = 0.6 + 0.4 * Math.sin(time * 5);
          ctx.fillStyle = `rgba(255,215,94,${pulse})`;
          const s2 = clamp(9000 / depth, 6, 30);
          ctx.beginPath();
          ctx.moveTo(centre.x - s2, centre.y - s2 * 0.7);
          ctx.lineTo(centre.x + s2 * 0.4, centre.y);
          ctx.lineTo(centre.x - s2, centre.y + s2 * 0.7);
          ctx.lineTo(centre.x - s2 * 0.45, centre.y);
          ctx.closePath(); ctx.fill();
        }
      }
    }
  }

  function drawClouds(project, tod) {
    const sorted = [...world.clouds].sort((a, c) => dist2(c, cam) - dist2(a, cam));
    for (const cloud of sorted) {
      const p = project(cloud.x, cloud.y, cloud.z);
      if (!p || p.depth > 7000) continue;
      const scale = (cloud.s / p.depth) * FOCAL;
      if (scale < 8 || p.x < -scale * 2 || p.x > VIEW_W + scale * 2 || p.y < -scale || p.y > VIEW_H + scale) continue;
      const rand = mulberry32(Math.floor(cloud.seed * 1000));
      const warm = mixHex('#fff1d8', '#c09ab0', tod);
      const shadeC = mixHex('#eab08e', '#7e6488', tod);
      // A bank of overlapping soft puffs along a horizontal band, each very
      // translucent; the accumulation reads as cloud, no single hard edge.
      for (let k = 0; k < cloud.puffs * 3; k++) {
        const t = cloud.puffs * 3 === 1 ? 0.5 : k / (cloud.puffs * 3 - 1);
        const ox = (t - 0.5) * scale * 2.1 + (rand() - 0.5) * scale * 0.3;
        const oy = Math.sin(t * Math.PI) * -scale * 0.1 + (rand() - 0.5) * scale * 0.12;
        const rx = scale * (0.3 + rand() * 0.26) * (0.55 + Math.sin(t * Math.PI) * 0.6);
        const ry = rx * 0.42;
        ctx.save();
        ctx.translate(p.x + ox, p.y + oy);
        ctx.scale(1, ry / rx);
        const g = ctx.createRadialGradient(0, -rx * 0.25, rx * 0.05, 0, 0, rx);
        g.addColorStop(0, hexA(warm, 0.34));
        g.addColorStop(0.6, hexA(mixHex(warm, shadeC, 0.55), 0.2));
        g.addColorStop(1, hexA(shadeC, 0));
        ctx.fillStyle = g;
        ctx.beginPath(); ctx.arc(0, 0, rx, 0, Math.PI * 2); ctx.fill();
        ctx.restore();
      }
    }
  }

  function drawShadow(project, plane) {
    const gy = Math.max(world.groundHeight(plane.x, plane.z), WATER_Y);
    const p = project(plane.x, gy + 0.8, plane.z);
    if (!p) return;
    const alt = plane.y - gy;
    const r = clamp((16 / Math.max(p.depth, 1)) * FOCAL, 3, 90);
    ctx.fillStyle = `rgba(20,16,30,${clamp(0.42 - alt / 900, 0.05, 0.42)})`;
    ctx.beginPath();
    ctx.ellipse(p.x, p.y, r * 1.5, r * 0.42, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  function stepParticles(project, dt) {
    for (let i = particles.length - 1; i >= 0; i--) {
      const pt = particles[i];
      pt.age += dt;
      if (pt.age > pt.life) { particles.splice(i, 1); continue; }
      pt.x += pt.vx * dt; pt.y += pt.vy * dt; pt.z += pt.vz * dt;
      pt.vy -= 9 * dt;
      const p = project(pt.x, pt.y, pt.z);
      if (!p) continue;
      const fade = 1 - pt.age / pt.life;
      ctx.fillStyle = hexA(pt.colour, fade * 0.9);
      ctx.beginPath();
      ctx.arc(p.x, p.y, clamp(pt.size * 60 / p.depth, 1, 7), 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // The Kestrel from behind: cream fuselage, burgundy wings, teal cheatline,
  // a blurred prop disc and control surfaces that answer the stick.
  function drawAircraft(plane, time) {
    const cx = VIEW_W / 2;
    const cy = VIEW_H * 0.60 + Math.sin(time * 2.1) * 3 - plane.pitch * 46;
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(plane.roll * 0.88);
    const span = 470, chord = 54;
    const lift = Math.sin(plane.roll) * 10;
    // Tailplane and fin first (behind the wing from this angle).
    ctx.fillStyle = '#7e2a3a';
    ctx.beginPath();
    ctx.moveTo(-118, 58); ctx.lineTo(118, 58); ctx.lineTo(96, 76); ctx.lineTo(-96, 76);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#93334a';
    ctx.beginPath();
    ctx.moveTo(-7, 66); ctx.lineTo(0, -6); ctx.lineTo(10, 64); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#f3e9d2';
    ctx.beginPath();
    ctx.moveTo(-3, 62); ctx.lineTo(1, 6); ctx.lineTo(6, 60); ctx.closePath(); ctx.fill();
    // Main wing with dihedral, ailerons deflecting against the roll.
    const ail = clamp(plane.roll, -1, 1) * 13;
    wing(-1, span, chord, lift, ail);
    wing(1, span, chord, lift, -ail);
    // Fuselage.
    const body = ctx.createLinearGradient(0, -34, 0, 84);
    body.addColorStop(0, '#fdf6e3'); body.addColorStop(0.55, '#f3e2c2'); body.addColorStop(1, '#d9b98c');
    ctx.fillStyle = body;
    ctx.beginPath();
    ctx.moveTo(0, -52);
    ctx.bezierCurveTo(30, -46, 36, -8, 30, 30);
    ctx.bezierCurveTo(25, 62, 12, 84, 0, 88);
    ctx.bezierCurveTo(-12, 84, -25, 62, -30, 30);
    ctx.bezierCurveTo(-36, -8, -30, -46, 0, -52);
    ctx.closePath(); ctx.fill();
    // Cheatline and registration stripe.
    ctx.fillStyle = '#1f7a7d';
    ctx.fillRect(-31, 8, 62, 7);
    ctx.fillStyle = '#7e2a3a';
    ctx.fillRect(-31, 17, 62, 4);
    // Canopy glass catching the sky.
    const glass = ctx.createLinearGradient(0, -44, 0, 4);
    glass.addColorStop(0, '#bfe6ff'); glass.addColorStop(0.6, '#4d7fa8'); glass.addColorStop(1, '#2c4d6e');
    ctx.fillStyle = glass;
    ctx.beginPath();
    ctx.moveTo(0, -44);
    ctx.bezierCurveTo(19, -40, 23, -16, 19, 2);
    ctx.lineTo(-19, 2);
    ctx.bezierCurveTo(-23, -16, -19, -40, 0, -44);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.5)';
    ctx.beginPath(); ctx.ellipse(-7, -30, 5, 12, 0.4, 0, Math.PI * 2); ctx.fill();
    // Wheel spats.
    for (const side of [-1, 1]) {
      ctx.fillStyle = '#7e2a3a';
      ctx.beginPath();
      ctx.ellipse(side * 74, 66, 13, 22, side * 0.12, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#2b2b33';
      ctx.beginPath(); ctx.ellipse(side * 74, 84, 9, 7, 0, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = 'rgba(60,50,44,0.8)'; ctx.lineWidth = 4;
      ctx.beginPath(); ctx.moveTo(side * 40, 34); ctx.lineTo(side * 72, 56); ctx.stroke();
    }
    // Prop disc: a translucent blur with two ghost blades.
    const propR = 96;
    const disc = ctx.createRadialGradient(0, -52, 6, 0, -52, propR);
    disc.addColorStop(0, 'rgba(40,36,40,0.30)');
    disc.addColorStop(0.85, 'rgba(40,36,40,0.13)');
    disc.addColorStop(1, 'rgba(40,36,40,0)');
    ctx.fillStyle = disc;
    ctx.beginPath(); ctx.arc(0, -52, propR, 0, Math.PI * 2); ctx.fill();
    ctx.save();
    ctx.translate(0, -52); ctx.rotate(plane.propPhase);
    ctx.fillStyle = 'rgba(52,40,34,0.55)';
    for (const a of [0, Math.PI]) {
      ctx.save(); ctx.rotate(a);
      ctx.beginPath();
      ctx.moveTo(-5, 0); ctx.lineTo(-3, -propR + 8); ctx.lineTo(6, -propR + 14); ctx.lineTo(7, 0);
      ctx.closePath(); ctx.fill();
      ctx.restore();
    }
    ctx.restore();
    ctx.fillStyle = '#93334a';
    ctx.beginPath(); ctx.arc(0, -52, 11, 0, Math.PI * 2); ctx.fill();
    ctx.restore();

    function wing(side, spanW, chordH, liftY, ailY) {
      const tipX = side * spanW / 2;
      const rootY = 6, tipY = -26 - liftY * side * 0.2;
      const grad = ctx.createLinearGradient(0, tipY, 0, rootY + chordH);
      grad.addColorStop(0, '#a83a52'); grad.addColorStop(1, '#7e2a3a');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.moveTo(side * 24, rootY);
      ctx.lineTo(tipX, tipY);
      ctx.lineTo(tipX, tipY + chordH * 0.52 + ailY);
      ctx.lineTo(side * 24, rootY + chordH);
      ctx.closePath(); ctx.fill();
      // Cream tip band and a nav light: red left, green right.
      ctx.fillStyle = '#f3e9d2';
      ctx.beginPath();
      ctx.moveTo(side * (spanW / 2 - 44), tipY + 3);
      ctx.lineTo(tipX, tipY);
      ctx.lineTo(tipX, tipY + chordH * 0.52 + ailY);
      ctx.lineTo(side * (spanW / 2 - 44), tipY + chordH * 0.56 + ailY * 0.8);
      ctx.closePath(); ctx.fill();
      ctx.fillStyle = side < 0 ? '#ff4444' : '#44ff88';
      ctx.beginPath(); ctx.arc(tipX - side * 4, tipY + 12, 5, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = side < 0 ? 'rgba(255,68,68,0.35)' : 'rgba(68,255,136,0.35)';
      ctx.beginPath(); ctx.arc(tipX - side * 4, tipY + 12, 12, 0, Math.PI * 2); ctx.fill();
    }
  }

  // Cockpit: glareshield, lit gauges, the nose and prop ahead.
  function drawCockpit(plane, time) {
    // Nose cowling.
    const nose = ctx.createLinearGradient(0, VIEW_H * 0.52, 0, VIEW_H * 0.78);
    nose.addColorStop(0, '#a83a52'); nose.addColorStop(1, '#6e2434');
    ctx.fillStyle = nose;
    ctx.beginPath();
    ctx.moveTo(VIEW_W / 2 - 130, VIEW_H * 0.78);
    ctx.quadraticCurveTo(VIEW_W / 2, VIEW_H * 0.50, VIEW_W / 2 + 130, VIEW_H * 0.78);
    ctx.closePath(); ctx.fill();
    // Prop blur over the nose.
    ctx.save();
    ctx.translate(VIEW_W / 2, VIEW_H * 0.585);
    const disc = ctx.createRadialGradient(0, 0, 8, 0, 0, 210);
    disc.addColorStop(0, 'rgba(40,36,40,0.26)');
    disc.addColorStop(1, 'rgba(40,36,40,0)');
    ctx.fillStyle = disc;
    ctx.beginPath(); ctx.arc(0, 0, 210, 0, Math.PI * 2); ctx.fill();
    ctx.rotate(plane.propPhase);
    ctx.fillStyle = 'rgba(52,40,34,0.34)';
    for (const a of [0, Math.PI]) {
      ctx.save(); ctx.rotate(a);
      ctx.beginPath();
      ctx.moveTo(-4, 0); ctx.lineTo(-3, -198); ctx.lineTo(5, -190); ctx.lineTo(5, 0);
      ctx.closePath(); ctx.fill();
      ctx.restore();
    }
    ctx.restore();
    // Panel.
    const panelY = VIEW_H * 0.735;
    const panel = ctx.createLinearGradient(0, panelY, 0, VIEW_H);
    panel.addColorStop(0, '#3a3040'); panel.addColorStop(0.12, '#241e2c'); panel.addColorStop(1, '#17131f');
    ctx.fillStyle = panel;
    ctx.beginPath();
    ctx.moveTo(0, VIEW_H);
    ctx.lineTo(0, panelY + 44);
    ctx.quadraticCurveTo(VIEW_W / 2, panelY - 58, VIEW_W, panelY + 44);
    ctx.lineTo(VIEW_W, VIEW_H);
    ctx.closePath(); ctx.fill();
    ctx.strokeStyle = 'rgba(255,205,140,0.35)'; ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(0, panelY + 44);
    ctx.quadraticCurveTo(VIEW_W / 2, panelY - 58, VIEW_W, panelY + 44);
    ctx.stroke();
    // Canopy pillars.
    ctx.fillStyle = 'rgba(30,24,38,0.92)';
    for (const side of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo(VIEW_W / 2 + side * 560, 0);
      ctx.lineTo(VIEW_W / 2 + side * 640, 0);
      ctx.lineTo(VIEW_W / 2 + side * 470, panelY + 30);
      ctx.lineTo(VIEW_W / 2 + side * 410, panelY + 30);
      ctx.closePath(); ctx.fill();
    }
    // Gauges: airspeed, altimeter, artificial horizon, compass, fuel.
    gauge(VIEW_W / 2 - 300, panelY + 92, 62, 'KNOTS', plane.speed * 1.94384, 0, 200);
    gauge(VIEW_W / 2 - 150, panelY + 84, 62, 'ALT FT', plane.y * 3.28084 / 100, 0, 50);
    horizonGauge(VIEW_W / 2, panelY + 78, 66, plane);
    gauge(VIEW_W / 2 + 150, panelY + 84, 62, 'FUEL', plane.fuel * 100, 0, 100);
    gauge(VIEW_W / 2 + 300, panelY + 92, 62, 'RPM x100', 6 + plane.throttle * 19, 0, 30);
    void time;
  }

  function gauge(x, y, r, label, value, lo, hi) {
    ctx.fillStyle = '#100d16';
    ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = 'rgba(255,205,140,0.55)'; ctx.lineWidth = 2.5;
    ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.stroke();
    for (let k = 0; k <= 10; k++) {
      const a = Math.PI * 0.75 + (k / 10) * Math.PI * 1.5;
      ctx.strokeStyle = 'rgba(234,246,255,0.8)'; ctx.lineWidth = k % 5 === 0 ? 3 : 1.6;
      ctx.beginPath();
      ctx.moveTo(x + Math.cos(a) * (r - 12), y + Math.sin(a) * (r - 12));
      ctx.lineTo(x + Math.cos(a) * (r - 4), y + Math.sin(a) * (r - 4));
      ctx.stroke();
    }
    const t = clamp((value - lo) / (hi - lo), 0, 1);
    const a = Math.PI * 0.75 + t * Math.PI * 1.5;
    ctx.strokeStyle = '#ffd75e'; ctx.lineWidth = 4; ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(x - Math.cos(a) * 12, y - Math.sin(a) * 12);
    ctx.lineTo(x + Math.cos(a) * (r - 16), y + Math.sin(a) * (r - 16));
    ctx.stroke();
    ctx.fillStyle = '#eaf6ff';
    ctx.beginPath(); ctx.arc(x, y, 6, 0, Math.PI * 2); ctx.fill();
    ctx.font = '600 13px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillStyle = 'rgba(234,246,255,0.85)';
    ctx.fillText(label, x, y + r * 0.52);
  }

  function horizonGauge(x, y, r, plane) {
    ctx.save();
    ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.clip();
    ctx.translate(x, y);
    ctx.rotate(-plane.roll);
    const pitchPx = plane.pitch * r * 1.5;
    ctx.fillStyle = '#4d7fa8';
    ctx.fillRect(-r * 1.6, -r * 1.6 + pitchPx, r * 3.2, r * 1.6);
    ctx.fillStyle = '#8a5c38';
    ctx.fillRect(-r * 1.6, pitchPx, r * 3.2, r * 1.6);
    ctx.fillStyle = '#fff';
    ctx.fillRect(-r * 1.6, pitchPx - 1.5, r * 3.2, 3);
    ctx.restore();
    ctx.strokeStyle = 'rgba(255,205,140,0.55)'; ctx.lineWidth = 2.5;
    ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.stroke();
    ctx.strokeStyle = '#ffd75e'; ctx.lineWidth = 4; ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(x - 34, y); ctx.lineTo(x - 10, y); ctx.lineTo(x, y + 8); ctx.lineTo(x + 10, y); ctx.lineTo(x + 34, y);
    ctx.stroke();
  }

  function drawVignette(amount) {
    const g = ctx.createRadialGradient(VIEW_W / 2, VIEW_H / 2, VIEW_H * 0.42, VIEW_W / 2, VIEW_H / 2, VIEW_H * 0.95);
    g.addColorStop(0, 'rgba(10,6,18,0)');
    g.addColorStop(1, `rgba(10,6,18,${0.38 * amount})`);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, VIEW_W, VIEW_H);
  }

  function poly(pts) {
    ctx.beginPath();
    ctx.moveTo(pts[0].x, pts[0].y);
    for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
    ctx.closePath(); ctx.fill();
  }
  function strokeRing(ring) {
    ctx.beginPath();
    ctx.moveTo(ring[0].x, ring[0].y);
    for (let i = 1; i < ring.length; i++) ctx.lineTo(ring[i].x, ring[i].y);
    ctx.closePath(); ctx.stroke();
  }
  function dist2(p, c) {
    const dx = p.x - c.x, dz = p.z - c.z;
    return dx * dx + dz * dz;
  }

  return {
    draw(state) { draw.tod = state.timeOfDay; draw(state); },
    burst,
    resetCamera() { cam.init = false; },
  };
}

// --- colour helpers -------------------------------------------------------
function mixRgb(a, b, t) {
  return [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
}
function scaleRgb(c, s) { return [c[0] * s, c[1] * s, c[2] * s]; }
function rgb(c) {
  return `rgb(${clamp(Math.round(c[0]), 0, 255)},${clamp(Math.round(c[1]), 0, 255)},${clamp(Math.round(c[2]), 0, 255)})`;
}
function hexToRgb(hex) {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
function mixHex(a, b, t) { return rgb(mixRgb(hexToRgb(a), hexToRgb(b), t)); }
function hexA(hex, alpha) {
  if (hex.startsWith('rgb')) return hex.replace('rgb', 'rgba').replace(')', `,${alpha})`);
  const c = hexToRgb(hex);
  return `rgba(${c[0]},${c[1]},${c[2]},${alpha})`;
}
