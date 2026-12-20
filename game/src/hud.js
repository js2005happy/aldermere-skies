// The head-up display: compass ribbon across the top, altitude and speed
// tapes at the edges, fuel and hull bars, a gate counter with a bearing
// arrow, and the warnings a pilot actually needs (stall, low fuel, terrain).

import { VIEW_W, VIEW_H, PALETTE, clamp, headingDeg, angleDelta } from './config.js';
import { knots, feet } from './plane.js';

export function drawHud(ctx, state) {
  const { plane, gates, nextGate, mission, seconds, banner, groundY } = state;
  ctx.save();
  ctx.font = '600 15px system-ui, sans-serif';

  drawCompass(ctx, plane.heading);
  drawTape(ctx, 26, 'ALT', feet(plane.y), 'ft', 500, 100, '#7dffb0');
  drawTape(ctx, VIEW_W - 96, 'SPD', knots(plane.speed), 'kt', 20, 10, '#ffd75e');
  drawBars(ctx, plane);
  drawGateInfo(ctx, plane, gates, nextGate);
  drawMissionClock(ctx, mission, seconds);
  drawWarnings(ctx, plane, groundY, state.time);

  if (banner && banner.until > state.time) {
    const fade = clamp((banner.until - state.time) / 0.6, 0, 1);
    ctx.globalAlpha = fade;
    ctx.font = '700 34px Georgia, serif';
    ctx.textAlign = 'center';
    ctx.fillStyle = 'rgba(10,14,28,0.45)';
    const w = ctx.measureText(banner.text).width + 56;
    roundRect(ctx, VIEW_W / 2 - w / 2, 108, w, 56, 14);
    ctx.fill();
    ctx.fillStyle = '#ffe9b8';
    ctx.fillText(banner.text, VIEW_W / 2, 147);
    ctx.globalAlpha = 1;
  }
  ctx.restore();
}

function drawCompass(ctx, heading) {
  const cx = VIEW_W / 2, y = 30, w = 460;
  panel(ctx, cx - w / 2, 12, w, 40);
  const pxPerDeg = 3.4;
  const hdg = headingDeg(heading);
  ctx.save();
  ctx.beginPath(); ctx.rect(cx - w / 2 + 4, 12, w - 8, 40); ctx.clip();
  ctx.textAlign = 'center';
  for (let d = -80; d <= 80; d += 5) {
    const degMark = ((Math.round(hdg / 5) * 5 + d) % 360 + 360) % 360;
    const x = cx + (degMark - hdg + (degMark - hdg > 180 ? -360 : degMark - hdg < -180 ? 360 : 0)) * pxPerDeg;
    if (x < cx - w / 2 || x > cx + w / 2) continue;
    const major = degMark % 30 === 0;
    ctx.strokeStyle = major ? PALETTE.hudInk : PALETTE.hudDim;
    ctx.lineWidth = major ? 2.4 : 1.2;
    ctx.beginPath();
    ctx.moveTo(x, 44); ctx.lineTo(x, major ? 32 : 38);
    ctx.stroke();
    if (major) {
      const label = { 0: 'N', 90: 'E', 180: 'S', 270: 'W' }[degMark] ?? String(degMark / 10).padStart(2, '0');
      ctx.font = label.length === 1 ? '700 17px system-ui, sans-serif' : '600 13px system-ui, sans-serif';
      ctx.fillStyle = label === 'N' ? '#ff8a70' : PALETTE.hudInk;
      ctx.fillText(label, x, 28);
    }
  }
  ctx.restore();
  // Lubber line and digital heading.
  ctx.fillStyle = '#ffd75e';
  ctx.beginPath();
  ctx.moveTo(cx - 7, 54); ctx.lineTo(cx + 7, 54); ctx.lineTo(cx, 44);
  ctx.closePath(); ctx.fill();
  ctx.font = '700 16px ui-monospace, monospace';
  ctx.textAlign = 'center';
  ctx.fillStyle = PALETTE.hudInk;
  ctx.fillText(`${String(Math.round(hdg)).padStart(3, '0')}°`, cx, 74);
}

function drawTape(ctx, x, label, value, unit, step, minor, colour) {
  const y0 = 150, y1 = 470, cy = (y0 + y1) / 2, w = 70;
  panel(ctx, x, y0 - 34, w, y1 - y0 + 68);
  ctx.textAlign = 'center';
  ctx.font = '700 13px system-ui, sans-serif';
  ctx.fillStyle = PALETTE.hudDim;
  ctx.fillText(label, x + w / 2, y0 - 14);
  ctx.save();
  ctx.beginPath(); ctx.rect(x + 3, y0, w - 6, y1 - y0); ctx.clip();
  const pxPerUnit = (y1 - y0) / (step * 4);
  const first = Math.floor((value - step * 2.2) / minor) * minor;
  ctx.font = '600 12px ui-monospace, monospace';
  for (let v = first; v < value + step * 2.2; v += minor) {
    if (v < 0) continue;
    const y = cy + (value - v) * pxPerUnit;
    const major = Math.round(v) % step === 0;
    ctx.strokeStyle = major ? PALETTE.hudInk : PALETTE.hudDim;
    ctx.lineWidth = major ? 2 : 1;
    ctx.beginPath();
    ctx.moveTo(x + w - (major ? 22 : 13), y);
    ctx.lineTo(x + w - 6, y);
    ctx.stroke();
    if (major) {
      ctx.fillStyle = PALETTE.hudInk;
      ctx.textAlign = 'right';
      ctx.fillText(String(Math.round(v)), x + w - 26, y + 4);
    }
  }
  ctx.restore();
  // Readout box at centre.
  ctx.fillStyle = 'rgba(8,14,26,0.88)';
  roundRect(ctx, x + 4, cy - 17, w - 8, 34, 7);
  ctx.fill();
  ctx.strokeStyle = colour; ctx.lineWidth = 1.6;
  roundRect(ctx, x + 4, cy - 17, w - 8, 34, 7);
  ctx.stroke();
  ctx.fillStyle = '#fff';
  ctx.font = '700 19px ui-monospace, monospace';
  ctx.textAlign = 'center';
  ctx.fillText(String(Math.round(value)), x + w / 2, cy + 7);
  ctx.font = '600 11px system-ui, sans-serif';
  ctx.fillStyle = PALETTE.hudDim;
  ctx.fillText(unit, x + w / 2, y1 + 26);
}

function drawBars(ctx, plane) {
  const x = 26, y = VIEW_H - 108, w = 190;
  panel(ctx, x - 8, y - 26, w + 16, 96);
  bar(ctx, x, y, w, 'FUEL', plane.fuel, plane.fuel < 0.18 ? PALETTE.hudWarn : '#ffb84d');
  bar(ctx, x, y + 34, w, 'HULL', plane.hull, plane.hull < 0.35 ? PALETTE.hudWarn : '#7dffb0');
  // Throttle lever readout.
  ctx.font = '700 12px system-ui, sans-serif';
  ctx.textAlign = 'left';
  ctx.fillStyle = PALETTE.hudDim;
  ctx.fillText('THR', x, y + 62);
  ctx.fillStyle = 'rgba(190,220,245,0.25)';
  roundRect(ctx, x + 42, y + 52, w - 42, 10, 5); ctx.fill();
  ctx.fillStyle = '#ffd75e';
  roundRect(ctx, x + 42, y + 52, (w - 42) * plane.throttle, 10, 5); ctx.fill();
}

function bar(ctx, x, y, w, label, frac, colour) {
  ctx.font = '700 12px system-ui, sans-serif';
  ctx.textAlign = 'left';
  ctx.fillStyle = PALETTE.hudDim;
  ctx.fillText(label, x, y + 4);
  ctx.fillStyle = 'rgba(190,220,245,0.25)';
  roundRect(ctx, x + 42, y - 8, w - 42, 13, 6); ctx.fill();
  ctx.fillStyle = colour;
  if (frac > 0.005) { roundRect(ctx, x + 42, y - 8, (w - 42) * clamp(frac, 0, 1), 13, 6); ctx.fill(); }
  ctx.fillStyle = PALETTE.hudInk;
  ctx.font = '600 11px ui-monospace, monospace';
  ctx.fillText(`${Math.round(frac * 100)}%`, x + w + 6, y + 4);
}

function drawGateInfo(ctx, plane, gates, nextGate) {
  const x = VIEW_W - 216, y = VIEW_H - 108, w = 190;
  panel(ctx, x - 8, y - 26, w + 16, 96);
  ctx.textAlign = 'left';
  ctx.font = '700 12px system-ui, sans-serif';
  ctx.fillStyle = PALETTE.hudDim;
  ctx.fillText('GATES', x, y + 4);
  // Pips for every gate in the sortie.
  gates.forEach((g, i) => {
    const px = x + 52 + i * 17;
    ctx.beginPath(); ctx.arc(px, y, 6, 0, Math.PI * 2);
    if (g.done) { ctx.fillStyle = PALETTE.hudGood; ctx.fill(); }
    else if (i === nextGate) {
      ctx.strokeStyle = '#ffd75e'; ctx.lineWidth = 2.4; ctx.stroke();
      ctx.fillStyle = '#ffd75e';
      ctx.beginPath(); ctx.arc(px, y, 2.4, 0, Math.PI * 2); ctx.fill();
    } else { ctx.strokeStyle = PALETTE.hudDim; ctx.lineWidth = 1.4; ctx.stroke(); }
  });
  ctx.font = '600 14px system-ui, sans-serif';
  ctx.fillStyle = PALETTE.hudInk;
  if (nextGate < gates.length) {
    const g = gates[nextGate];
    const dist = Math.hypot(g.x - plane.x, g.z - plane.z);
    const bearing = Math.atan2(g.x - plane.x, -(g.z - plane.z));
    const rel = angleDelta(plane.heading, bearing);
    ctx.fillText(`Gate ${nextGate + 1} · ${dist >= 1000 ? (dist / 1000).toFixed(1) + ' km' : Math.round(dist) + ' m'}`, x, y + 34);
    // Bearing arrow.
    const ax = x + 24, ay = y + 58;
    ctx.save();
    ctx.translate(ax, ay); ctx.rotate(rel);
    ctx.fillStyle = '#ffd75e';
    ctx.beginPath();
    ctx.moveTo(0, -13); ctx.lineTo(8, 9); ctx.lineTo(0, 4); ctx.lineTo(-8, 9);
    ctx.closePath(); ctx.fill();
    ctx.restore();
    ctx.fillStyle = PALETTE.hudDim;
    ctx.font = '600 12px system-ui, sans-serif';
    ctx.fillText('next gate bearing', x + 44, y + 62);
  } else {
    ctx.fillStyle = PALETTE.hudGood;
    ctx.font = '700 15px system-ui, sans-serif';
    ctx.fillText('All gates — land!', x, y + 34);
    ctx.fillStyle = PALETTE.hudDim;
    ctx.font = '600 12px system-ui, sans-serif';
    ctx.fillText('follow the edge lights home', x, y + 58);
  }
}

function drawMissionClock(ctx, mission, seconds) {
  ctx.textAlign = 'left';
  ctx.font = '700 14px system-ui, sans-serif';
  ctx.fillStyle = 'rgba(10,18,34,0.45)';
  const label = `${mission.name}   ${formatTime(seconds)} / par ${formatTime(mission.parSeconds)}`;
  const w = ctx.measureText(label).width + 28;
  roundRect(ctx, 18, 14, w, 34, 9); ctx.fill();
  ctx.fillStyle = PALETTE.hudInk;
  ctx.fillText(label, 32, 37);
}

function drawWarnings(ctx, plane, groundY, time) {
  const warnings = [];
  if (plane.stalled) warnings.push({ text: 'STALL — nose down, add power', colour: PALETTE.hudWarn });
  else if (plane.speed * 1.94384 < 58) warnings.push({ text: 'Slow — watch the wing', colour: '#ffb84d' });
  if (plane.fuel <= 0) warnings.push({ text: 'ENGINE OUT — glide her in', colour: PALETTE.hudWarn });
  else if (plane.fuel < 0.15) warnings.push({ text: 'Low fuel', colour: '#ffb84d' });
  const agl = plane.y - groundY;
  if (agl < 42 && plane.vy < -6) warnings.push({ text: 'TERRAIN — pull up', colour: PALETTE.hudWarn });
  if (plane.hull < 0.35 && plane.hull > 0) warnings.push({ text: 'Hull badly bent — land soon', colour: '#ffb84d' });

  ctx.textAlign = 'center';
  warnings.forEach((w, i) => {
    const blink = w.colour === PALETTE.hudWarn ? (Math.sin(time * 7) > -0.2 ? 1 : 0.35) : 1;
    ctx.globalAlpha = blink;
    ctx.font = '800 21px system-ui, sans-serif';
    const width = ctx.measureText(w.text).width + 44;
    const y = 196 + i * 46;
    ctx.fillStyle = 'rgba(30,8,10,0.62)';
    roundRect(ctx, VIEW_W / 2 - width / 2, y - 27, width, 40, 10);
    ctx.fill();
    ctx.strokeStyle = w.colour; ctx.lineWidth = 1.6;
    roundRect(ctx, VIEW_W / 2 - width / 2, y - 27, width, 40, 10);
    ctx.stroke();
    ctx.fillStyle = w.colour;
    ctx.fillText(w.text, VIEW_W / 2, y + 1);
    ctx.globalAlpha = 1;
  });
}

export function formatTime(seconds) {
  const m = Math.floor(seconds / 60);
  const s = Math.floor(seconds % 60);
  return `${m}:${String(s).padStart(2, '0')}`;
}

function panel(ctx, x, y, w, h) {
  ctx.fillStyle = PALETTE.hudPanel;
  roundRect(ctx, x, y, w, h, 12);
  ctx.fill();
  ctx.strokeStyle = 'rgba(160,205,240,0.28)';
  ctx.lineWidth = 1.2;
  roundRect(ctx, x, y, w, h, 12);
  ctx.stroke();
}

export function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}
