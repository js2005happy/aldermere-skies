// Aldermere Skies — game flow: title, three sorties over the valley, debrief.
// Owns the state machine, gate threading, landings and crashes, and the
// staged ?shot= scenes the maker's screenshots are taken from.

import { VIEW_W, VIEW_H, PALETTE, clamp, angleDelta } from './config.js';
import { buildWorld, RUNWAY, WATER_Y, riverCentreX } from './world.js';
import { newPlane, stepPlane, touchdownQuality } from './plane.js';
import { MISSIONS, scoreSortie, gradeFor } from './missions.js';
import { createRenderer } from './render.js';
import { drawHud, formatTime, roundRect } from './hud.js';
import { createInput } from './input.js';
import { createAudio } from './audio.js';

const canvas = document.getElementById('sky');
const ctx = canvas.getContext('2d');
const world = buildWorld();
const renderer = createRenderer(ctx, world);
const input = createInput(canvas);
const audio = createAudio();

const game = {
  screen: 'title',            // title | flying | paused | debrief
  mission: MISSIONS[0],
  plane: null,
  gates: [],
  nextGate: 0,
  seconds: 0,
  time: 0,
  cameraMode: 'chase',
  banner: null,
  outcome: null,              // { landing, score, headline, detail }
  rollout: 0,
  stallBuzzAt: 0,
  shot: null,
};

function banner(text, seconds = 2.6) {
  game.banner = { text, until: game.time + seconds };
}

function startSortie(mission) {
  game.mission = mission;
  game.plane = newPlane(mission.spawn);
  game.plane.fuel = mission.fuel;
  game.gates = mission.gates();
  game.nextGate = 0;
  game.seconds = 0;
  game.outcome = null;
  game.rollout = 0;
  game.screen = 'flying';
  renderer.resetCamera();
  banner(`${mission.name} — gate 1 ahead`, 3.2);
  audio.unlock();
}

function finishSortie(landing, headline, detail) {
  const p = game.plane;
  const score = scoreSortie({
    gatesHit: game.gates.filter((g) => g.done).length,
    gatesTotal: game.gates.length,
    seconds: game.seconds,
    parSeconds: game.mission.parSeconds,
    fuelLeft: p.fuel,
    hullLeft: Math.max(0, p.hull),
    landing,
  });
  game.outcome = { landing, score, headline, detail };
  game.screen = 'debrief';
  saveBest(game.mission.id, score.total);
  audio.update({ throttle: 0, speed: 0, stalled: false, flying: false });
}

function saveBest(id, total) {
  try {
    const key = `aldermere-best-${id}`;
    const prev = Number(localStorage.getItem(key) ?? 0);
    if (total > prev) localStorage.setItem(key, String(total));
  } catch { /* private mode: best scores simply do not persist */ }
}
function bestFor(id) {
  try { return Number(localStorage.getItem(`aldermere-best-${id}`) ?? 0); }
  catch { return 0; }
}

// --- flying ---------------------------------------------------------------

function stepFlying(dt) {
  const p = game.plane;
  const controls = input.poll();
  game.seconds += dt;

  const prev = { x: p.x, y: p.y, z: p.z };
  const groundY = Math.max(world.groundHeight(p.x, p.z), WATER_Y);
  stepPlane(p, controls, dt, game.mission.wind, groundY);

  // Overspeed shakes the airframe apart, slowly.
  if (p.speed > 92) {
    p.hull -= dt * 0.03;
    if (Math.random() < dt * 2) banner('Airframe groaning — ease off', 1.4);
  }
  if (p.stalled && game.time > game.stallBuzzAt) {
    audio.stallBuzz();
    game.stallBuzzAt = game.time + 0.55;
  }

  checkGate(prev);
  checkGroundContact(groundY, dt);
  audio.update({ throttle: p.throttle, speed: p.speed, stalled: p.stalled, flying: true });
}

function checkGate(prev) {
  const p = game.plane;
  if (game.nextGate >= game.gates.length) return;
  const g = game.gates[game.nextGate];
  const fx = Math.sin(g.heading), fz = -Math.cos(g.heading);
  const sideBefore = (prev.x - g.x) * fx + (prev.z - g.z) * fz;
  const sideNow = (p.x - g.x) * fx + (p.z - g.z) * fz;
  if (sideBefore === 0 || Math.sign(sideBefore) === Math.sign(sideNow)) return;
  // Radial distance from the ring's centre at the crossing.
  const radial = Math.hypot(p.x - g.x, p.y - g.y, p.z - g.z);
  if (radial <= g.radius) {
    g.done = true;
    game.nextGate++;
    renderer.burst(g.x, g.y, g.z, '#ffd75e', 30, 16);
    audio.chime(true);
    if (game.nextGate >= game.gates.length) banner('All gates threaded — bring her home', 3.4);
    else banner(`Gate ${game.nextGate} of ${game.gates.length}`, 1.8);
  } else if (radial <= g.radius + 9) {
    p.hull -= 0.16;
    renderer.burst(p.x, p.y, p.z, '#ff8a70', 18, 10);
    audio.thump(true);
    banner('Clipped the gate frame!', 2.2);
    g.done = true;
    game.nextGate++;
  } else if (radial < g.radius * 2.6) {
    audio.chime(false);
    banner('Missed the gate — circle back', 2.4);
  }
}

function stripPosition(p) {
  const sx = Math.sin(RUNWAY.heading), cz = Math.cos(RUNWAY.heading);
  const dx = p.x - RUNWAY.x, dz = p.z - RUNWAY.z;
  return {
    along: dx * sx - dz * cz,
    across: dx * cz + dz * sx,
    aligned: Math.min(
      Math.abs(angleDelta(p.heading, RUNWAY.heading)),
      Math.abs(angleDelta(p.heading, RUNWAY.heading + Math.PI)),
    ) < 0.38,
  };
}

function checkGroundContact(groundY, dt) {
  const p = game.plane;
  if (game.rollout > 0) {
    // Rolling out after touchdown: bleed speed, keep her straight-ish.
    game.rollout += dt;
    p.speed = Math.max(0, p.speed - dt * (p.speed > 20 ? 7 : 4));
    p.y = groundY + 1.6;
    p.pitch *= 0.9; p.roll *= 0.85;
    p.x += Math.sin(p.heading) * p.speed * dt;
    p.z += -Math.cos(p.heading) * p.speed * dt;
    if (p.speed < 3 || game.rollout > 6) {
      const o = game.pendingOutcome;
      finishSortie(o.landing, o.headline, o.detail);
    }
    return;
  }
  const agl = p.y - groundY;
  if (agl > 1.75 || p.vy > 1.5) return;      // still flying
  const strip = stripPosition(p);
  const onStrip = Math.abs(strip.along) < RUNWAY.length / 2 + 30 &&
                  Math.abs(strip.across) < RUNWAY.width / 2 + 14;
  const inWater = world.groundHeight(p.x, p.z) < WATER_Y - 1;
  const quality = touchdownQuality(p, onStrip && strip.aligned);

  if (inWater) {
    renderer.burst(p.x, p.y + 2, p.z, '#bfe6ff', 42, 18);
    audio.thump(true);
    p.hull = Math.min(p.hull, 0.25);
    finishSortie('crash', 'Ditched in the river',
      'The Kestrel floats, more or less. The valley ferryman will tow her in.');
    return;
  }
  if (quality === 'crash' || p.hull <= 0) {
    renderer.burst(p.x, p.y + 3, p.z, '#ff8a70', 46, 20);
    renderer.burst(p.x, p.y + 3, p.z, '#8a8a96', 30, 12);
    audio.thump(true);
    p.hull = Math.min(p.hull, 0.15);
    finishSortie('crash', onStrip ? 'Arrived all at once' : 'Down in the rough',
      'Bent metal and a long walk home. The gates will keep.');
    return;
  }
  // A landing. Damage by quality, then roll out.
  const damage = { smooth: 0, firm: 0.1, hard: 0.42 }[quality];
  p.hull -= damage;
  audio.thump(quality !== 'smooth');
  renderer.burst(p.x, p.y, p.z, '#e8dcc0', quality === 'smooth' ? 10 : 26, 9);
  const allGates = game.nextGate >= game.gates.length;
  game.pendingOutcome = {
    landing: quality,
    headline: !allGates ? 'Down early' :
      quality === 'smooth' ? 'Greased it on' :
      quality === 'firm' ? 'Firm, but fair' : 'Bounced her in',
    detail: !allGates
      ? `You put her down with ${game.gates.length - game.nextGate} gates still lit.`
      : quality === 'smooth'
        ? 'The strip barely noticed. Tea at the clubhouse.'
        : quality === 'firm'
          ? 'A thump the passengers would write home about.'
          : 'The undercarriage will want a word with you.',
  };
  game.rollout = 0.0001;
  banner(quality === 'smooth' ? 'Smooth touchdown' : 'Touchdown', 2);
}

// --- screens ----------------------------------------------------------------

function drawTitleBackdrop(dt) {
  // The Kestrel circles the valley behind the title, on gentle autopilot.
  if (!game.plane) {
    game.mission = MISSIONS[0];
    game.gates = game.mission.gates();
    game.nextGate = 2;
    game.plane = newPlane({ x: 0, y: 380, z: 300, heading: 0, speed: 52 });
  }
  const p = game.plane;
  const a = game.time * 0.055 + 2.2;
  p.x = Math.sin(a) * 1450;
  p.z = 250 + Math.cos(a) * 1450;
  p.y = 400 + Math.sin(game.time * 0.3) * 26;
  p.heading = a + Math.PI / 2 + Math.PI;
  p.roll = 0.42;
  p.pitch = 0.03;
  p.speed = 52;
  p.throttle = 0.68;
  p.propPhase += dt * 38;
  renderer.draw({
    plane: p, gates: game.gates, nextGate: game.nextGate,
    cameraMode: 'chase', timeOfDay: 0.12, time: game.time, dt, vignette: 0.55,
  });
}

function drawTitle() {
  ctx.textAlign = 'center';
  ctx.fillStyle = 'rgba(16,12,30,0.34)';
  ctx.fillRect(0, 0, VIEW_W, VIEW_H);
  ctx.font = '700 92px Georgia, "Times New Roman", serif';
  ctx.fillStyle = '#fff3cf';
  ctx.shadowColor = 'rgba(60,20,40,0.65)';
  ctx.shadowBlur = 26;
  ctx.fillText('Aldermere Skies', VIEW_W / 2, 148);
  ctx.shadowBlur = 0;
  ctx.font = 'italic 400 24px Georgia, serif';
  ctx.fillStyle = '#ffe0ae';
  ctx.fillText('a golden-hour flight over the river valley', VIEW_W / 2, 190);

  // Mission cards.
  MISSIONS.forEach((m, i) => {
    const x = VIEW_W / 2 - 486 + i * 332, y = 248, w = 308, h = 196;
    const hover = game.hoverCard === i;
    ctx.fillStyle = hover ? 'rgba(38,30,64,0.88)' : 'rgba(20,16,40,0.78)';
    roundRect(ctx, x, y, w, h, 18); ctx.fill();
    ctx.strokeStyle = hover ? '#ffd75e' : 'rgba(255,205,140,0.45)';
    ctx.lineWidth = hover ? 2.6 : 1.6;
    roundRect(ctx, x, y, w, h, 18); ctx.stroke();
    ctx.textAlign = 'left';
    ctx.font = '700 23px Georgia, serif';
    ctx.fillStyle = '#fff3cf';
    ctx.fillText(m.name, x + 24, y + 44);
    ctx.font = '400 16.5px system-ui, sans-serif';
    ctx.fillStyle = 'rgba(234,246,255,0.92)';
    wrapText(m.brief, x + 24, y + 78, w - 48, 23);
    const best = bestFor(m.id);
    ctx.font = '600 14px system-ui, sans-serif';
    ctx.fillStyle = '#ffd75e';
    ctx.fillText(best > 0 ? `Best ${best.toLocaleString()} · press ${i + 1}` : `Press ${i + 1} or click to fly`, x + 24, y + h - 24);
    ctx.textAlign = 'center';
  });

  ctx.font = '600 17px system-ui, sans-serif';
  ctx.fillStyle = 'rgba(255,243,207,0.95)';
  ctx.fillText('Arrows / WASD fly · Shift & Ctrl throttle (or wheel) · drag mouse to lean', VIEW_W / 2, 508);
  ctx.font = '500 15.5px system-ui, sans-serif';
  ctx.fillStyle = 'rgba(234,246,255,0.82)';
  ctx.fillText('C cockpit · P pause · M mute · I invert pitch — thread every gate, mind fuel and hull, land on the strip', VIEW_W / 2, 538);
  ctx.font = 'italic 400 15px Georgia, serif';
  ctx.fillStyle = 'rgba(255,224,174,0.75)';
  ctx.fillText('Slow is smooth, smooth is fast. The wing lets go below 47 knots.', VIEW_W / 2, 588);
}

function wrapText(text, x, y, maxWidth, lineHeight) {
  const words = text.split(' ');
  let line = '', yy = y;
  for (const word of words) {
    const trial = line ? `${line} ${word}` : word;
    if (ctx.measureText(trial).width > maxWidth && line) {
      ctx.fillText(line, x, yy);
      line = word; yy += lineHeight;
    } else line = trial;
  }
  if (line) ctx.fillText(line, x, yy);
}

function drawDebrief() {
  const o = game.outcome;
  ctx.fillStyle = 'rgba(14,10,28,0.55)';
  ctx.fillRect(0, 0, VIEW_W, VIEW_H);
  const x = VIEW_W / 2 - 300, y = 92, w = 600, h = 520;
  ctx.fillStyle = 'rgba(22,18,44,0.92)';
  roundRect(ctx, x, y, w, h, 22); ctx.fill();
  ctx.strokeStyle = 'rgba(255,205,140,0.55)'; ctx.lineWidth = 2;
  roundRect(ctx, x, y, w, h, 22); ctx.stroke();

  ctx.textAlign = 'center';
  ctx.font = '700 44px Georgia, serif';
  ctx.fillStyle = '#fff3cf';
  ctx.fillText(o.headline, VIEW_W / 2, y + 70);
  ctx.font = 'italic 400 18px Georgia, serif';
  ctx.fillStyle = 'rgba(255,224,174,0.9)';
  ctx.fillText(o.detail, VIEW_W / 2, y + 104);

  const rows = [
    ['Gates threaded', o.score.gatePts],
    ['Time against par', o.score.timePts],
    ['Fuel in hand', o.score.fuelPts],
    ['Hull intact', o.score.hullPts],
    ['The landing', o.score.landingPts],
  ];
  ctx.font = '500 19px system-ui, sans-serif';
  rows.forEach(([label, pts], i) => {
    const ry = y + 162 + i * 42;
    ctx.textAlign = 'left';
    ctx.fillStyle = 'rgba(234,246,255,0.92)';
    ctx.fillText(label, x + 70, ry);
    ctx.textAlign = 'right';
    ctx.font = '600 19px ui-monospace, monospace';
    ctx.fillStyle = '#ffd75e';
    ctx.fillText(pts.toLocaleString(), x + w - 70, ry);
    ctx.font = '500 19px system-ui, sans-serif';
    ctx.strokeStyle = 'rgba(160,205,240,0.18)';
    ctx.beginPath(); ctx.moveTo(x + 70, ry + 13); ctx.lineTo(x + w - 70, ry + 13); ctx.stroke();
  });

  ctx.textAlign = 'center';
  ctx.font = '700 30px Georgia, serif';
  ctx.fillStyle = '#fff3cf';
  ctx.fillText(`Score ${o.score.total.toLocaleString()} — ${gradeFor(o.score.total)}`, VIEW_W / 2, y + 408);
  ctx.font = '600 16px system-ui, sans-serif';
  ctx.fillStyle = 'rgba(234,246,255,0.85)';
  ctx.fillText(`${game.mission.name} · ${formatTime(game.seconds)} · Enter fly it again · Esc back to the valley`, VIEW_W / 2, y + 452);
}

// --- staged scenes for the maker's screenshots -------------------------------

function stageShot(name) {
  game.shot = name;
  if (name === 'title') { game.screen = 'title'; return; }
  const mission = name === 'slalom' ? MISSIONS[1] : name === 'landing' ? MISSIONS[2] : MISSIONS[0];
  game.mission = mission;
  game.gates = mission.gates();
  game.screen = 'flying';
  game.seconds = name === 'landing' ? 168 : 74;
  if (name === 'cover') {
    // Banking over the river toward the gold ring, strip off the right wing.
    game.nextGate = 2;
    game.gates.forEach((g, i) => { g.done = i < 2; });
    const g = game.gates[2];
    game.plane = newPlane({
      x: g.x - Math.sin(g.heading) * 620, y: g.y + 36,
      z: g.z + Math.cos(g.heading) * 620, heading: g.heading, speed: 54,
    });
    game.plane.roll = 0.34; game.plane.pitch = 0.03; game.plane.throttle = 0.78; game.plane.fuel = 0.84;
    banner('Gate Run — thread the gold ring', 999);
  } else if (name === 'slalom') {
    // Cockpit, low over the water, gate filling the windscreen.
    game.nextGate = 4;
    game.gates.forEach((g, i) => { g.done = i < 4; });
    const g = game.gates[4];
    game.plane = newPlane({
      x: g.x - Math.sin(g.heading) * 330, y: g.y + 6,
      z: g.z + Math.cos(g.heading) * 330, heading: g.heading, speed: 57,
    });
    game.plane.roll = -0.34; game.plane.pitch = 0.01; game.plane.throttle = 0.86; game.plane.fuel = 0.61;
    game.cameraMode = 'cockpit';
    banner('Canyon Slalom — mind the ridge', 999);
  } else if (name === 'landing') {
    // On final at dusk, edge lights lit, all gates behind her.
    game.nextGate = game.gates.length;
    game.gates.forEach((g) => { g.done = true; });
    const back = 430;
    game.plane = newPlane({
      x: RUNWAY.x - Math.sin(RUNWAY.heading) * (RUNWAY.length / 2 + back),
      y: RUNWAY.elev + 68,
      z: RUNWAY.z + Math.cos(RUNWAY.heading) * (RUNWAY.length / 2 + back),
      heading: RUNWAY.heading, speed: 34,
    });
    game.plane.roll = 0.06; game.plane.pitch = -0.06; game.plane.throttle = 0.34; game.plane.fuel = 0.22;
    banner('All gates threaded — bring her home', 999);
  }
  renderer.resetCamera();
}

// --- main loop ----------------------------------------------------------------

let lastStamp = performance.now();
function frame(stamp) {
  const dt = clamp((stamp - lastStamp) / 1000, 0, 0.05);
  lastStamp = stamp;
  game.time += dt;

  const pressed = input.takePressed();
  const click = input.takeClick();

  if (pressed.has('KeyM')) audio.setMuted(!audio.muted);
  if (pressed.has('KeyI')) input.invertPitch = !input.invertPitch;

  if (game.screen === 'title') {
    drawTitleBackdrop(game.shot ? 0 : dt);
    drawTitle();
    // Hover + click on mission cards.
    game.hoverCard = -1;
    if (input.pointer.down || click) {
      const px = click ? click.x : input.pointer.x;
      const py = click ? click.y : input.pointer.y;
      MISSIONS.forEach((m, i) => {
        const x = VIEW_W / 2 - 486 + i * 332;
        if (px > x && px < x + 308 && py > 248 && py < 444) {
          game.hoverCard = i;
          if (click && !game.shot) startSortie(m);
        }
      });
    }
    ['Digit1', 'Digit2', 'Digit3'].forEach((code, i) => {
      if (pressed.has(code) && !game.shot) startSortie(MISSIONS[i]);
    });
  } else if (game.screen === 'flying' || game.screen === 'paused' || game.screen === 'debrief') {
    if (pressed.has('KeyC')) game.cameraMode = game.cameraMode === 'chase' ? 'cockpit' : 'chase';
    if (game.screen === 'flying' && (pressed.has('KeyP') || pressed.has('Escape'))) game.screen = 'paused';
    else if (game.screen === 'paused' && (pressed.has('KeyP') || pressed.has('Enter'))) game.screen = 'flying';
    else if (game.screen === 'paused' && pressed.has('Escape')) { game.screen = 'title'; game.plane = null; }

    if (game.screen === 'flying' && !game.shot) stepFlying(dt);
    if (game.shot && game.plane) game.plane.propPhase += dt * 40;

    renderer.draw({
      plane: game.plane, gates: game.gates, nextGate: game.nextGate,
      cameraMode: game.cameraMode, timeOfDay: game.mission.timeOfDay,
      time: game.time, dt: game.screen === 'paused' ? 0 : dt,
      vignette: game.plane.stalled ? 0.8 : 0.35,
    });
    if (game.screen !== 'debrief') {
      drawHud(ctx, {
        plane: game.plane, gates: game.gates, nextGate: game.nextGate,
        mission: game.mission, seconds: game.seconds, banner: game.banner,
        groundY: Math.max(world.groundHeight(game.plane.x, game.plane.z), WATER_Y),
        time: game.time,
      });
    }
    if (game.screen === 'paused') {
      ctx.fillStyle = 'rgba(14,10,28,0.5)';
      ctx.fillRect(0, 0, VIEW_W, VIEW_H);
      ctx.textAlign = 'center';
      ctx.font = '700 52px Georgia, serif';
      ctx.fillStyle = '#fff3cf';
      ctx.fillText('Holding pattern', VIEW_W / 2, 330);
      ctx.font = '500 19px system-ui, sans-serif';
      ctx.fillStyle = 'rgba(234,246,255,0.9)';
      ctx.fillText('P or Enter to fly on · Esc to leave the sortie', VIEW_W / 2, 372);
    }
    if (game.screen === 'debrief') {
      drawDebrief();
      if (pressed.has('Enter') || click) startSortie(game.mission);
      if (pressed.has('Escape')) { game.screen = 'title'; game.plane = null; }
    }
  }
  requestAnimationFrame(frame);
}

const shotParam = new URLSearchParams(location.search).get('shot');
if (shotParam) stageShot(shotParam);
requestAnimationFrame(frame);
