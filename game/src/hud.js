// hud.js — flight instruments overlay, mission card, minimap and menu screens.
// Drawn over the 3D scene; everything a courier needs at a glance, nothing she doesn't.

import { ISLANDS, RUNWAY, terrainHeight } from './world.js';
import { RINGS, currentObjective, objectiveText } from './missions.js';
import { headingDeg } from './aircraft.js';

const INK = 'rgba(10,18,30,0.58)';
const LINE = 'rgba(170,215,255,0.45)';
const TEXT = '#eef6ff';
const GOLD = '#ffd25e';

function panel(ctx, x, y, w, h, r = 12) {
  ctx.fillStyle = INK;
  ctx.beginPath(); ctx.roundRect(x, y, w, h, r); ctx.fill();
  ctx.strokeStyle = LINE; ctx.lineWidth = 1.4; ctx.stroke();
}

function bar(ctx, x, y, w, frac, colour, label, valueText) {
  ctx.fillStyle = 'rgba(255,255,255,0.16)';
  ctx.beginPath(); ctx.roundRect(x, y, w, 11, 5); ctx.fill();
  ctx.fillStyle = colour;
  if (frac > 0.005) {
    ctx.beginPath(); ctx.roundRect(x, y, Math.max(10, w * Math.min(1, frac)), 11, 5); ctx.fill();
  }
  ctx.fillStyle = TEXT;
  ctx.font = '700 12px "Segoe UI", sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText(label, x, y - 5);
  ctx.textAlign = 'right';
  ctx.fillText(valueText, x + w, y - 5);
}

function compassRibbon(ctx, W, plane, objective) {
  const w = 430, x = W / 2 - w / 2, y = 16;
  panel(ctx, x, y, w, 40, 10);
  const hdg = headingDeg(plane);
  ctx.save();
  ctx.beginPath(); ctx.roundRect(x + 4, y + 4, w - 8, 32, 8); ctx.clip();
  ctx.font = '700 15px "Segoe UI", sans-serif';
  ctx.textAlign = 'center';
  for (let d = -70; d <= 70; d += 5) {
    const bearing = ((Math.round((hdg + d) / 5) * 5) % 360 + 360) % 360;
    const offset = ((bearing - hdg + 540) % 360) - 180;
    const px = W / 2 + offset * 3.1;
    if (px < x + 8 || px > x + w - 8) continue;
    const cardinal = { 0: 'N', 45: 'NE', 90: 'E', 135: 'SE', 180: 'S', 225: 'SW', 270: 'W', 315: 'NW' }[bearing];
    if (cardinal) {
      ctx.fillStyle = bearing === 0 ? GOLD : TEXT;
      ctx.fillText(cardinal, px, y + 27);
    } else if (bearing % 30 === 0) {
      ctx.fillStyle = 'rgba(220,238,255,0.8)';
      ctx.font = '600 12px "Segoe UI", sans-serif';
      ctx.fillText(String(bearing / 10).padStart(2, '0'), px, y + 26);
      ctx.font = '700 15px "Segoe UI", sans-serif';
    } else {
      ctx.fillStyle = 'rgba(220,238,255,0.55)';
      ctx.fillRect(px - 0.8, y + 24, 1.6, 8);
    }
  }
  // Objective bug on the ribbon.
  if (objective) {
    const bearingTo = ((Math.atan2(objective.x - plane.x, objective.z - plane.z) * 180 / Math.PI) + 360) % 360;
    const offset = ((bearingTo - hdg + 540) % 360) - 180;
    const px = Math.max(x + 14, Math.min(x + w - 14, W / 2 + offset * 3.1));
    ctx.fillStyle = GOLD;
    ctx.beginPath();
    ctx.moveTo(px, y + 34); ctx.lineTo(px - 7, y + 22); ctx.lineTo(px + 7, y + 22);
    ctx.closePath(); ctx.fill();
  }
  ctx.restore();
  ctx.fillStyle = GOLD;
  ctx.beginPath();
  ctx.moveTo(W / 2, y + 8); ctx.lineTo(W / 2 - 7, y - 2); ctx.lineTo(W / 2 + 7, y - 2);
  ctx.closePath(); ctx.fill();
  ctx.fillStyle = TEXT;
  ctx.font = '800 14px "Segoe UI", sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(`${String(Math.round(hdg)).padStart(3, '0')}°`, W / 2, y + 54);
}

function tape(ctx, x, y, h, value, step, format, label, accent) {
  panel(ctx, x, y, 86, h, 10);
  ctx.save();
  ctx.beginPath(); ctx.roundRect(x + 3, y + 3, 80, h - 6, 8); ctx.clip();
  ctx.font = '600 13px "Segoe UI", sans-serif';
  const pxPerUnit = h / (step * 7);
  const first = Math.floor((value - step * 4) / step) * step;
  for (let v = first; v <= value + step * 4; v += step) {
    if (v < 0) continue;
    const py = y + h / 2 - (v - value) * pxPerUnit;
    ctx.fillStyle = 'rgba(220,238,255,0.75)';
    ctx.fillRect(x + 8, py - 0.8, 12, 1.6);
    ctx.textAlign = 'left';
    ctx.fillText(format(v), x + 26, py + 4.5);
  }
  ctx.restore();
  // Current value flag.
  ctx.fillStyle = accent;
  ctx.beginPath();
  ctx.roundRect(x + 6, y + h / 2 - 16, 74, 32, 7);
  ctx.fill();
  ctx.fillStyle = '#14202f';
  ctx.font = '800 19px "Segoe UI", sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(format(Math.round(value)), x + 43, y + h / 2 + 7);
  ctx.fillStyle = 'rgba(220,238,255,0.85)';
  ctx.font = '700 11px "Segoe UI", sans-serif';
  ctx.fillText(label, x + 43, y - 7);
}

function minimap(ctx, W, H, plane, mission, objective) {
  const size = 180, x = W - size - 20, y = H - size - 16;
  panel(ctx, x - 8, y - 8, size + 16, size + 16, 14);
  ctx.save();
  ctx.beginPath(); ctx.roundRect(x, y, size, size, 10); ctx.clip();
  ctx.fillStyle = '#1d4e6e';
  ctx.fillRect(x, y, size, size);
  // Chart covers x -5200..5200, z -3600..7600 (the courier's working area).
  const toMap = (wx, wz) => [
    x + ((wx + 5200) / 10400) * size,
    y + size - ((wz + 3600) / 11200) * size,
  ];
  for (const isl of ISLANDS) {
    const [mx, my] = toMap(isl.x, isl.z);
    const mr = (isl.r / 10400) * size;
    ctx.fillStyle = '#7fae62';
    ctx.beginPath(); ctx.ellipse(mx, my, mr, mr * 0.92, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = 'rgba(240,220,170,0.8)';
    ctx.beginPath(); ctx.ellipse(mx, my, mr * 1.04, mr * 0.96, 0, 0, Math.PI * 2); ctx.stroke();
    ctx.fillStyle = 'rgba(255,255,255,0.75)';
    ctx.font = '600 9px "Segoe UI", sans-serif';
    ctx.textAlign = 'center';
    if (mr > 26) ctx.fillText(isl.name, mx, my + 3);
  }
  // Runway tick.
  const [rx, ry] = toMap(RUNWAY.x, RUNWAY.z);
  ctx.strokeStyle = '#fff'; ctx.lineWidth = 3;
  ctx.beginPath(); ctx.moveTo(rx, ry + 9); ctx.lineTo(rx, ry - 9); ctx.stroke();
  // Course line through the remaining objectives.
  ctx.strokeStyle = 'rgba(255,210,94,0.75)';
  ctx.lineWidth = 1.8;
  ctx.setLineDash([5, 4]);
  ctx.beginPath();
  const [px, py] = toMap(plane.x, plane.z);
  ctx.moveTo(px, py);
  for (let i = mission.leg; i < RINGS.length; i++) {
    const [mx, my] = toMap(RINGS[i].x, RINGS[i].z);
    ctx.lineTo(mx, my);
  }
  if (mission.leg <= 5) { const [mx, my] = toMap(620, 950); ctx.lineTo(mx, my); }
  if (mission.leg <= 6) { const [mx, my] = toMap(-420, -260); ctx.lineTo(mx, my); }
  ctx.lineTo(rx, ry);
  ctx.stroke();
  ctx.setLineDash([]);
  // Objective pulse.
  if (objective) {
    const [ox, oy] = toMap(objective.x, objective.z);
    ctx.strokeStyle = GOLD; ctx.lineWidth = 2.4;
    ctx.beginPath(); ctx.arc(ox, oy, 8, 0, Math.PI * 2); ctx.stroke();
    ctx.fillStyle = GOLD;
    ctx.beginPath(); ctx.arc(ox, oy, 3, 0, Math.PI * 2); ctx.fill();
  }
  // Plane arrow.
  ctx.save();
  ctx.translate(px, py);
  ctx.rotate(plane.heading);
  ctx.fillStyle = '#fff';
  ctx.strokeStyle = '#14202f'; ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.moveTo(0, -10); ctx.lineTo(6.5, 7); ctx.lineTo(0, 3.4); ctx.lineTo(-6.5, 7);
  ctx.closePath(); ctx.fill(); ctx.stroke();
  ctx.restore();
  ctx.restore();
  ctx.fillStyle = 'rgba(220,238,255,0.9)';
  ctx.font = '700 11px "Segoe UI", sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText('EMBER ISLES CHART', x, y - 14);
}

export function drawHud(ctx, W, H, plane, mission, cameraMode, time) {
  const objective = currentObjective(mission);
  compassRibbon(ctx, W, plane, objective);

  // Mission card, top-left.
  panel(ctx, 18, 16, 372, 104, 12);
  ctx.fillStyle = GOLD;
  ctx.font = '800 13px "Segoe UI", sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText(`COURIER RUN · LEG ${Math.min(8, mission.leg + 1)} OF 8`, 34, 40);
  ctx.fillStyle = TEXT;
  ctx.font = '600 15.5px "Segoe UI", sans-serif';
  wrapText(ctx, objectiveText(mission), 34, 63, 342, 20, 2);
  const dist = Math.hypot(objective.x - plane.x, objective.z - plane.z);
  ctx.fillStyle = 'rgba(220,238,255,0.9)';
  ctx.font = '700 13px "Segoe UI", sans-serif';
  ctx.fillText(`Target ${dist >= 1000 ? `${(dist / 1000).toFixed(2)} km` : `${Math.round(dist)} m`} · Score ${mission.score} · ${formatTime(mission.elapsed)}`, 34, 108);

  // Speed and altitude tapes (chase view; the cockpit has real dials).
  if (cameraMode !== 'cockpit') {
    tape(ctx, 22, 196, 252, plane.speed * 1.944, 20, (v) => String(v), 'KNOTS', '#9fd0ff');
    tape(ctx, W - 108, 196, 252, plane.y * 3.281, 200, (v) => String(v), 'ALT · FT', GOLD);
    // Vertical speed readout under the altimeter tape.
    panel(ctx, W - 108, 458, 86, 40, 9);
    ctx.fillStyle = plane.vspeed < -9 ? '#ff8a7a' : TEXT;
    ctx.font = '800 16px "Segoe UI", sans-serif';
    ctx.textAlign = 'center';
    const fpm = Math.round(plane.vspeed * 196.85);
    ctx.fillText(`${fpm > 0 ? '+' : ''}${fpm}`, W - 65, 477);
    ctx.font = '600 10px "Segoe UI", sans-serif';
    ctx.fillStyle = 'rgba(220,238,255,0.8)';
    ctx.fillText('FT / MIN', W - 65, 491);
  }

  // Engine and airframe bars, bottom-left (the cockpit panel carries its own).
  if (cameraMode !== 'cockpit') {
  panel(ctx, 18, H - 158, 292, 140, 12);
  bar(ctx, 36, H - 116, 256, plane.throttle, '#f2b13c', 'THROTTLE', `${Math.round(plane.throttle * 100)}%`);
  bar(ctx, 36, H - 82, 256, plane.fuel / 100, plane.fuel < 22 ? '#ff5a4a' : '#57c785', 'FUEL', `${Math.round(plane.fuel)}%`);
  bar(ctx, 36, H - 48, 256, 1 - plane.damage / 100, plane.damage > 45 ? '#ff5a4a' : '#9fd0ff', 'AIRFRAME', `${Math.round(100 - plane.damage)}%`);
  ctx.fillStyle = 'rgba(220,238,255,0.85)';
  ctx.font = '700 12px "Segoe UI", sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText(`GEAR ${plane.gearDown ? 'DOWN' : 'UP'} · FLAPS ${plane.flaps ? 'OUT' : 'IN'} · CAM ${cameraMode === 'cockpit' ? 'COCKPIT' : 'CHASE'}`, 36, H - 26);

  minimap(ctx, W, H, plane, mission, objective);
  }

  // Centre reticle and flight-path marker.
  const cx = W / 2, cy = H / 2 - 26;
  ctx.strokeStyle = 'rgba(255,255,255,0.85)';
  ctx.lineWidth = 2;
  ctx.beginPath(); ctx.arc(cx, cy, 17, 0, Math.PI * 2); ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(cx - 34, cy); ctx.lineTo(cx - 21, cy);
  ctx.moveTo(cx + 21, cy); ctx.lineTo(cx + 34, cy);
  ctx.moveTo(cx, cy - 30); ctx.lineTo(cx, cy - 21);
  ctx.stroke();
  ctx.fillStyle = GOLD;
  ctx.beginPath(); ctx.arc(cx, cy, 2.6, 0, Math.PI * 2); ctx.fill();

  // Warnings, centre-top under the compass.
  const ground = Math.max(0, terrainHeight(plane.x, plane.z));
  const warnings = [];
  if (plane.stalled) warnings.push(['STALL — nose down, add power', '#ff5a4a']);
  else if (plane.y - ground < 65 && plane.vspeed < -7) warnings.push(['TERRAIN — pull up', '#ff8a3c']);
  if (plane.fuel <= 0) warnings.push(['ENGINE STARVED — glide for the strip', '#ff5a4a']);
  else if (plane.fuel < 18) warnings.push(['LOW FUEL', '#f2b13c']);
  if (mission.leg === 7 && !plane.gearDown && plane.y < 320) warnings.push(['GEAR UP — press G', '#f2b13c']);
  warnings.forEach(([text, colour], i) => {
    const y = 92 + i * 36;
    ctx.globalAlpha = 0.72 + 0.28 * Math.sin(time * 8);
    panel(ctx, W / 2 - 190, y - 22, 380, 32, 9);
    ctx.fillStyle = colour;
    ctx.font = '800 16px "Segoe UI", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(text, W / 2, y);
    ctx.globalAlpha = 1;
  });

  // Radio-style mission message.
  if (mission.message && time < mission.messageUntil) {
    const w = Math.min(880, 60 + mission.message.length * 8.4);
    panel(ctx, W / 2 - w / 2, H - 86, w, 44, 12);
    ctx.fillStyle = '#ffe9b0';
    ctx.font = '600 17px "Segoe UI", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(mission.message, W / 2, H - 58);
  }
}

function wrapText(ctx, text, x, y, maxWidth, lineHeight, maxLines) {
  const words = text.split(' ');
  let line = '', lines = 0;
  for (const word of words) {
    const test = line ? `${line} ${word}` : word;
    if (ctx.measureText(test).width > maxWidth && line) {
      ctx.fillText(line, x, y + lines * lineHeight);
      lines += 1;
      line = word;
      if (lines >= maxLines) return;
    } else line = test;
  }
  if (line && lines < maxLines) ctx.fillText(line, x, y + lines * lineHeight);
}

export function formatTime(seconds) {
  const m = Math.floor(seconds / 60);
  const s = Math.floor(seconds % 60);
  return `${m}:${String(s).padStart(2, '0')}`;
}

// ---- Full-screen states: title, pause, crash, debrief. ----
function dim(ctx, W, H, alpha = 0.42) {
  ctx.fillStyle = `rgba(8,14,26,${alpha})`;
  ctx.fillRect(0, 0, W, H);
}

export function drawTitle(ctx, W, H, time) {
  dim(ctx, W, H, 0.3);
  ctx.textAlign = 'center';
  ctx.fillStyle = 'rgba(255,210,94,0.95)';
  ctx.font = '700 19px Georgia, serif';
  ctx.fillText('T H E   E M B E R   I S L E S   C O U R I E R   S E R V I C E', W / 2, 128);
  ctx.fillStyle = '#ffffff';
  ctx.font = '800 84px Georgia, serif';
  ctx.shadowColor = 'rgba(10,20,40,0.65)';
  ctx.shadowBlur = 18;
  ctx.fillText('Skyward Courier', W / 2, 212);
  ctx.shadowBlur = 0;
  ctx.fillStyle = GOLD;
  ctx.font = 'italic 600 30px Georgia, serif';
  ctx.fillText('— Ember Isles —', W / 2, 256);
  ctx.fillStyle = 'rgba(238,246,255,0.95)';
  ctx.font = '600 18px "Segoe UI", sans-serif';
  ctx.fillText('Thread five sky-rings, drop the harbour parcel, photograph the light,', W / 2, 304);
  ctx.fillText('and bring the Emberwing home before the fuel — or the light — runs out.', W / 2, 330);

  panel(ctx, W / 2 - 330, 362, 660, 196, 16);
  ctx.fillStyle = GOLD;
  ctx.font = '800 15px "Segoe UI", sans-serif';
  ctx.fillText('HOW TO FLY', W / 2, 392);
  ctx.fillStyle = TEXT;
  ctx.font = '600 16.5px "Segoe UI", sans-serif';
  const rows = [
    'W / ↑ climb · S / ↓ descend · A D / ← → bank & turn · mouse steers too',
    'Shift throttle up · Ctrl throttle down · wheel trims · Space air-brake',
    'X drop parcel · F flaps · G gear · C cockpit / chase · P pause · M mute',
  ];
  rows.forEach((row, i) => ctx.fillText(row, W / 2, 426 + i * 32));
  ctx.fillStyle = 'rgba(220,238,255,0.85)';
  ctx.font = '600 14.5px "Segoe UI", sans-serif';
  ctx.fillText('Slow flight stalls. Hard arrivals bend the airframe. The sea is unforgiving.', W / 2, 532);

  const pulse = 0.75 + 0.25 * Math.sin(time * 3.4);
  ctx.fillStyle = `rgba(255,210,94,${pulse})`;
  ctx.font = '800 25px "Segoe UI", sans-serif';
  ctx.fillText('Press ENTER or click to take off', W / 2, 618);
}

export function drawPause(ctx, W, H) {
  dim(ctx, W, H, 0.45);
  ctx.textAlign = 'center';
  ctx.fillStyle = '#fff';
  ctx.font = '800 54px Georgia, serif';
  ctx.fillText('Holding pattern', W / 2, H / 2 - 30);
  ctx.fillStyle = 'rgba(238,246,255,0.92)';
  ctx.font = '600 19px "Segoe UI", sans-serif';
  ctx.fillText('P or Enter to resume · R to restart the run', W / 2, H / 2 + 18);
}

export function drawCrash(ctx, W, H, reason, mission) {
  dim(ctx, W, H, 0.5);
  ctx.textAlign = 'center';
  ctx.fillStyle = '#ff8a7a';
  ctx.font = '800 62px Georgia, serif';
  ctx.fillText('Down in the Ember Isles', W / 2, 238);
  ctx.fillStyle = TEXT;
  ctx.font = '600 20px "Segoe UI", sans-serif';
  ctx.fillText(reason, W / 2, 288);
  ctx.font = '600 17px "Segoe UI", sans-serif';
  ctx.fillStyle = 'rgba(220,238,255,0.9)';
  ctx.fillText(`Rings threaded ${mission.ringsHit} of 5 · Score ${mission.score} · Airborne ${formatTime(mission.elapsed)}`, W / 2, 336);
  ctx.fillStyle = GOLD;
  ctx.font = '800 23px "Segoe UI", sans-serif';
  ctx.fillText('Press ENTER to fly the run again', W / 2, 416);
}

export function drawDebrief(ctx, W, H, mission, plane, result) {
  dim(ctx, W, H, 0.34);
  ctx.fillStyle = 'rgba(10,18,30,0.9)';
  ctx.beginPath(); ctx.roundRect(W / 2 - 320, 108, 640, 470, 20); ctx.fill();
  ctx.strokeStyle = LINE; ctx.lineWidth = 1.6; ctx.stroke();
  ctx.textAlign = 'center';
  ctx.fillStyle = GOLD;
  ctx.font = '700 16px Georgia, serif';
  ctx.fillText('C O U R I E R   D E B R I E F', W / 2, 152);
  ctx.fillStyle = '#fff';
  ctx.font = '800 46px Georgia, serif';
  ctx.fillText('Home before dark', W / 2, 206);
  ctx.fillStyle = 'rgba(238,246,255,0.95)';
  ctx.font = '600 18px "Segoe UI", sans-serif';
  const lines = [
    `Sky-rings threaded ............ ${mission.ringsHit} / 5`,
    `Harbour parcel ................ ${mission.dropped ? 'delivered' : 'still aboard'}`,
    `Lantern Point photograph ...... ${mission.photographed ? 'in the camera' : 'missed'}`,
    `Flight time ................... ${formatTime(mission.elapsed)}`,
    `Fuel remaining ................ ${Math.round(plane.fuel)}%  (+${result.fuelBonus})`,
    `Airframe intact ............... ${Math.round(100 - plane.damage)}%  (+${result.hullBonus})`,
    `Punctuality bonus ............. +${result.timeBonus}`,
  ];
  ctx.textAlign = 'left';
  lines.forEach((line, i) => ctx.fillText(line, W / 2 - 238, 258 + i * 34));
  ctx.textAlign = 'center';
  ctx.fillStyle = GOLD;
  ctx.font = '800 34px "Segoe UI", sans-serif';
  ctx.fillText(`Score ${result.total}`, W / 2, 522);
  ctx.fillStyle = '#fff';
  ctx.font = 'italic 700 24px Georgia, serif';
  ctx.fillText(result.grade, W / 2, 556);
}
