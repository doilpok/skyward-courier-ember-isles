// render.js — perspective renderer for the Ember Isles.
// A true 3D projection of a procedural heightfield (distance-spaced grid, painter's
// algorithm), plus the runway, sky-rings, town, pines, clouds, the chase-view
// Emberwing herself, and a fully instrumented cockpit for the second camera.

import { terrainHeight, terrainColour, RUNWAY, PINES, HOUSES, CLOUDS, LIGHTHOUSE } from './world.js';
import { RINGS } from './missions.js';
import { headingDeg } from './aircraft.js';

const FOCAL = 840; // pixels at 1280x720; scaled by canvas height in drawScene

function makeCamera(plane, mode) {
  const h = plane.heading;
  const fx = Math.sin(h), fz = Math.cos(h);
  const rx = Math.cos(h), rz = -Math.sin(h);
  let cam, pitch;
  if (mode === 'cockpit') {
    cam = { x: plane.x + fx * 2, y: plane.y + 2.2, z: plane.z + fz * 2 };
    pitch = plane.pitch * 0.82 - 0.015;
  } else {
    cam = { x: plane.x - fx * 62, y: plane.y + 20, z: plane.z - fz * 62 };
    pitch = plane.pitch * 0.42 - 0.075;
  }
  const cp = Math.cos(pitch), sp = Math.sin(pitch);
  const F = { x: fx * cp, y: sp, z: fz * cp };
  const R = { x: rx, y: 0, z: rz };
  const U = { // F x R
    x: F.y * R.z - F.z * R.y,
    y: F.z * R.x - F.x * R.z,
    z: F.x * R.y - F.y * R.x,
  };
  return { cam, F, R, U, fx, fz, rx, rz };
}

function projector(ctx, W, H, camera) {
  const f = FOCAL * (H / 720);
  const cx = W / 2, cy = H / 2;
  return (x, y, z) => {
    const dx = x - camera.cam.x, dy = y - camera.cam.y, dz = z - camera.cam.z;
    const vx = dx * camera.R.x + dy * camera.R.y + dz * camera.R.z;
    const vy = dx * camera.U.x + dy * camera.U.y + dz * camera.U.z;
    const vz = dx * camera.F.x + dy * camera.F.y + dz * camera.F.z;
    if (vz < 2) return null;
    return { x: cx + (vx / vz) * f, y: cy - (vy / vz) * f, z: vz, s: f / vz };
  };
}

const HORIZON = [247, 201, 139];
const colourCache = new Map();
function fogged(rgb, dist) {
  const step = Math.min(20, Math.max(0, Math.round((dist - 900) / 380)));
  const key = ((rgb[0] << 16) | (rgb[1] << 8) | rgb[2]) * 32 + step;
  const hit = colourCache.get(key);
  if (hit) return hit;
  const t = Math.min(0.82, step / 24.4);
  const r = Math.round(rgb[0] + (HORIZON[0] - rgb[0]) * t);
  const g = Math.round(rgb[1] + (HORIZON[1] - rgb[1]) * t);
  const b = Math.round(rgb[2] + (HORIZON[2] - rgb[2]) * t);
  const css = `rgb(${r},${g},${b})`;
  if (colourCache.size > 4096) colourCache.clear();
  colourCache.set(key, css);
  return css;
}

function drawSky(ctx, W, H, camera, project, time) {
  const grad = ctx.createLinearGradient(0, -H * 0.35, 0, H * 0.72);
  grad.addColorStop(0, '#1d4470');
  grad.addColorStop(0.42, '#4d84b8');
  grad.addColorStop(0.74, '#a8cbe4');
  grad.addColorStop(0.92, '#f7c98b');
  grad.addColorStop(1, '#f2a56b');
  ctx.fillStyle = grad;
  ctx.fillRect(-W * 0.35, -H * 0.4, W * 1.7, H * 1.8);

  // Low ember sun ahead-left, with a warm halo.
  const sun = project(camera.cam.x - 4200, camera.cam.y + 1500, camera.cam.z + 6800);
  if (sun) {
    const glow = ctx.createRadialGradient(sun.x, sun.y, 4, sun.x, sun.y, 340);
    glow.addColorStop(0, 'rgba(255,236,190,0.95)');
    glow.addColorStop(0.18, 'rgba(255,205,130,0.55)');
    glow.addColorStop(1, 'rgba(255,180,110,0)');
    ctx.fillStyle = glow;
    ctx.fillRect(sun.x - 340, sun.y - 340, 680, 680);
    ctx.fillStyle = '#fff3d6';
    ctx.beginPath(); ctx.arc(sun.x, sun.y, 30, 0, Math.PI * 2); ctx.fill();
  }
  void time;
}

// Distance-spaced heightfield grid anchored on the plane: dense near, sparse far.
function drawTerrain(ctx, plane, camera, project) {
  const ROWS = 54, COLS = 76;
  const dists = [];
  for (let i = 0; i < ROWS; i++) dists.push(24 * Math.pow(1.093, i)); // 24 m .. ~9.5 km
  const grid = [];
  for (let i = 0; i < ROWS; i++) {
    const d = dists[i];
    const halfWidth = d * 1.02 + 180;
    const row = [];
    for (let j = 0; j <= COLS; j++) {
      const lat = ((j / COLS) * 2 - 1) * halfWidth;
      const wx = plane.x + camera.fx * d + camera.rx * lat;
      const wz = plane.z + camera.fz * d + camera.rz * lat;
      const h = terrainHeight(wx, wz);
      const pt = project(wx, Math.max(h, 0), wz);
      row.push({ pt, h, wx, wz, d });
    }
    grid.push(row);
  }
  for (let i = ROWS - 2; i >= 0; i--) {
    const rowFar = grid[i + 1], rowNear = grid[i];
    const dMid = (dists[i] + dists[i + 1]) / 2;
    const rowDepth = Math.max(8, dists[i + 1] - dists[i]);
    for (let j = 0; j < COLS; j++) {
      const a = rowNear[j], b = rowNear[j + 1], c = rowFar[j + 1], e = rowFar[j];
      if (!a.pt || !b.pt || !c.pt || !e.pt) continue;
      const hAvg = (a.h + b.h + c.h + e.h) / 4;
      const slope = Math.abs((c.h + e.h) / 2 - (a.h + b.h) / 2) / rowDepth +
        Math.abs(b.h - a.h) / Math.max(8, (dMid * 2.04 + 360) / COLS);
      ctx.fillStyle = fogged(terrainColour(hAvg, slope, (a.wx + c.wx) / 2, (a.wz + c.wz) / 2), dMid);
      ctx.beginPath();
      ctx.moveTo(a.pt.x, a.pt.y);
      ctx.lineTo(b.pt.x, b.pt.y);
      ctx.lineTo(c.pt.x, c.pt.y);
      ctx.lineTo(e.pt.x, e.pt.y);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = ctx.fillStyle;
      ctx.lineWidth = 1.6;
      ctx.stroke();
    }
  }
}

function quad(ctx, project, pts, style) {
  const ps = pts.map(([x, y, z]) => project(x, y, z));
  if (ps.some((p) => !p)) return false;
  ctx.fillStyle = style;
  ctx.beginPath();
  ctx.moveTo(ps[0].x, ps[0].y);
  for (let i = 1; i < ps.length; i++) ctx.lineTo(ps[i].x, ps[i].y);
  ctx.closePath();
  ctx.fill();
  return true;
}

function drawRunway(ctx, project, plane, time) {
  const { x, z, length, width, elevation: y } = RUNWAY;
  const hw = width / 2, hl = length / 2;
  // Apron and strip.
  quad(ctx, project, [[x - hw - 12, y + 0.4, z - hl - 26], [x + hw + 12, y + 0.4, z - hl - 26],
    [x + hw + 12, y + 0.4, z + hl + 26], [x - hw - 12, y + 0.4, z + hl + 26]], '#77875f');
  quad(ctx, project, [[x - hw, y + 0.8, z - hl], [x + hw, y + 0.8, z - hl],
    [x + hw, y + 0.8, z + hl], [x - hw, y + 0.8, z + hl]], '#33383f');
  // Edge lines.
  for (const side of [-1, 1]) {
    quad(ctx, project, [[x + side * (hw - 2.4), y + 1, z - hl], [x + side * hw, y + 1, z - hl],
      [x + side * hw, y + 1, z + hl], [x + side * (hw - 2.4), y + 1, z + hl]], '#e8e4d8');
  }
  // Threshold piano keys at the south end, centreline dashes the length of the strip.
  for (let i = 0; i < 8; i++) {
    const sx = x - hw + 6 + i * ((width - 12) / 8);
    quad(ctx, project, [[sx, y + 1, z - hl + 14], [sx + 4.6, y + 1, z - hl + 14],
      [sx + 4.6, y + 1, z - hl + 74], [sx, y + 1, z - hl + 74]], '#f4f1e6');
  }
  for (let d = -hl + 130; d < hl - 60; d += 92) {
    quad(ctx, project, [[x - 1.8, y + 1, z + d], [x + 1.8, y + 1, z + d],
      [x + 1.8, y + 1, z + d + 46], [x - 1.8, y + 1, z + d + 46]], '#f4f1e6');
  }
  // Touchdown zone marks.
  for (const side of [-1, 1]) for (const d of [190, 300]) {
    quad(ctx, project, [[x + side * 13 - 3, y + 1, z - hl + d], [x + side * 13 + 3, y + 1, z - hl + d],
      [x + side * 13 + 3, y + 1, z - hl + d + 42], [x + side * 13 - 3, y + 1, z - hl + d + 42]], '#e8e4d8');
  }
  // Edge lights and the approach light ladder running south over the water.
  const blink = 0.75 + 0.25 * Math.sin(time * 4);
  for (let d = -hl; d <= hl; d += 92) {
    for (const side of [-1, 1]) {
      const p = project(x + side * (hw + 5), y + 2.2, z + d);
      if (!p) continue;
      ctx.fillStyle = `rgba(255,214,120,${blink})`;
      ctx.beginPath(); ctx.arc(p.x, p.y, Math.max(1.2, Math.min(4.5, 260 * p.s)), 0, Math.PI * 2); ctx.fill();
    }
  }
  for (let i = 1; i <= 7; i++) {
    const p = project(x, y + 2.5, z - hl - i * 85);
    if (!p) continue;
    ctx.fillStyle = `rgba(255,240,200,${0.45 + 0.4 * Math.sin(time * 5 - i)})`;
    ctx.beginPath(); ctx.arc(p.x, p.y, Math.max(1.2, Math.min(4, 240 * p.s)), 0, Math.PI * 2); ctx.fill();
  }
  // PAPI glidepath lights beside the touchdown zone: white = high, red = low.
  const glide = Math.atan2(plane.y - y, Math.max(1, (z - hl + 260) - plane.z));
  for (let i = 0; i < 4; i++) {
    const p = project(x - hw - 16 - i * 7, y + 2.4, z - hl + 260);
    if (!p) continue;
    ctx.fillStyle = glide > 0.045 + i * 0.008 ? '#ffffff' : '#ff4b3e';
    ctx.beginPath(); ctx.arc(p.x, p.y, Math.max(1.4, Math.min(5, 320 * p.s)), 0, Math.PI * 2); ctx.fill();
  }
}

function drawScatter(ctx, project, plane, time) {
  // Houses first (they sit behind the pines from most angles), then pines near-to-far
  // is wrong for painter's order, so both are drawn far-to-near by camera depth.
  const items = [];
  for (const house of HOUSES) {
    const d = Math.hypot(house.x - plane.x, house.z - plane.z);
    if (d < 3000) items.push({ kind: 'house', o: house, d });
  }
  for (const pine of PINES) {
    const d = Math.hypot(pine.x - plane.x, pine.z - plane.z);
    if (d < 2100) items.push({ kind: 'pine', o: pine, d });
  }
  items.sort((a, b) => b.d - a.d);
  for (const { kind, o, d } of items) {
    const base = project(o.x, o.y, o.z);
    if (!base || base.x < -80 || base.x > 1360 || base.y < -80 || base.y > 800) continue;
    const fogT = Math.min(0.75, d / 4200);
    if (kind === 'pine') {
      const hgt = o.s * base.s;
      if (hgt < 2.5) continue;
      const wdt = hgt * 0.42;
      ctx.fillStyle = fogged([34 + o.tone * 26, 84 + o.tone * 30, 52], d);
      for (let tier = 0; tier < 3; tier++) {
        const ty = base.y - hgt * (0.28 + tier * 0.26);
        const tw = wdt * (1 - tier * 0.26);
        ctx.beginPath();
        ctx.moveTo(base.x - tw / 2, ty);
        ctx.lineTo(base.x + tw / 2, ty);
        ctx.lineTo(base.x, ty - hgt * 0.42);
        ctx.closePath(); ctx.fill();
      }
      ctx.fillStyle = fogged([92, 64, 44], d);
      ctx.fillRect(base.x - Math.max(0.7, hgt * 0.03), base.y - hgt * 0.3, Math.max(1.4, hgt * 0.06), hgt * 0.3);
    } else {
      const wdt = o.w * base.s, hgt = o.h * base.s;
      if (wdt < 3) continue;
      ctx.fillStyle = fogged([226 - o.roof * 40, 206 - o.roof * 36, 182 - o.roof * 30], d);
      ctx.fillRect(base.x - wdt / 2, base.y - hgt, wdt, hgt);
      ctx.fillStyle = fogged(o.roof > 0.5 ? [166, 74, 52] : [104, 84, 96], d);
      ctx.beginPath();
      ctx.moveTo(base.x - wdt * 0.58, base.y - hgt);
      ctx.lineTo(base.x + wdt * 0.58, base.y - hgt);
      ctx.lineTo(base.x, base.y - hgt - wdt * 0.34);
      ctx.closePath(); ctx.fill();
      // Lit windows: the town is expecting its parcels.
      if (wdt > 9) {
        ctx.fillStyle = `rgba(255,205,110,${0.85 - fogT * 0.5})`;
        const cols = Math.max(1, Math.floor(wdt / 9));
        const rows = Math.max(1, Math.floor(hgt / 11));
        for (let cx = 0; cx < cols; cx++) for (let cy = 0; cy < rows; cy++) {
          if ((cx * 7 + cy * 13 + Math.floor(o.lit * 10)) % 3 === 0) continue;
          ctx.fillRect(base.x - wdt / 2 + 3 + cx * 9, base.y - hgt + 4 + cy * 11, 3.4, 4.6);
        }
      }
    }
  }
  void time;
}

function drawLighthouse(ctx, project, time) {
  const { x, z, y } = LIGHTHOUSE;
  const base = project(x, y, z);
  const top = project(x, y + 46, z);
  if (!base || !top) return;
  const w = Math.max(2, 7 * base.s);
  // Sweeping beam.
  const ang = time * 0.7;
  const beamEnd = project(x + Math.sin(ang) * 900, y + 40, z + Math.cos(ang) * 900);
  if (beamEnd) {
    const grad = ctx.createLinearGradient(top.x, top.y, beamEnd.x, beamEnd.y);
    grad.addColorStop(0, 'rgba(255,240,190,0.5)');
    grad.addColorStop(1, 'rgba(255,240,190,0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.moveTo(top.x, top.y);
    ctx.lineTo(beamEnd.x, beamEnd.y - 26 * beamEnd.s * 8);
    ctx.lineTo(beamEnd.x, beamEnd.y + 26 * beamEnd.s * 8);
    ctx.closePath(); ctx.fill();
  }
  for (let i = 0; i < 4; i++) {
    const y0 = base.y - (base.y - top.y) * (i / 4);
    const y1 = base.y - (base.y - top.y) * ((i + 1) / 4);
    const w0 = w * (1 - i * 0.12), w1 = w * (1 - (i + 1) * 0.12);
    ctx.fillStyle = i % 2 ? '#c8433a' : '#f2ede2';
    ctx.beginPath();
    ctx.moveTo(base.x - w0, y0); ctx.lineTo(base.x + w0, y0);
    ctx.lineTo(base.x + w1, y1); ctx.lineTo(base.x - w1, y1);
    ctx.closePath(); ctx.fill();
  }
  ctx.fillStyle = '#2c3440';
  ctx.fillRect(top.x - w * 0.75, top.y - Math.max(3, 8 * top.s), w * 1.5, Math.max(3, 8 * top.s));
  const lamp = ctx.createRadialGradient(top.x, top.y, 1, top.x, top.y, Math.max(8, 60 * top.s));
  lamp.addColorStop(0, 'rgba(255,246,205,0.95)');
  lamp.addColorStop(1, 'rgba(255,246,205,0)');
  ctx.fillStyle = lamp;
  ctx.beginPath(); ctx.arc(top.x, top.y, Math.max(8, 60 * top.s), 0, Math.PI * 2); ctx.fill();
}

function ringBasis(index) {
  const ring = RINGS[index];
  const prev = index === 0 ? { x: 0, z: -1500 } : RINGS[index - 1];
  let nx = ring.x - prev.x, nz = ring.z - prev.z;
  const len = Math.hypot(nx, nz) || 1;
  nx /= len; nz /= len;
  return { n: { x: nx, z: nz }, side: { x: nz, z: -nx } };
}

function drawRings(ctx, project, mission, time) {
  const sorted = RINGS.map((ring, i) => ({ ring, i })).reverse();
  for (const { ring, i } of sorted) {
    const state = i < mission.leg ? 'done' : i === mission.leg ? 'next' : 'later';
    if (state === 'done') continue;
    const { side } = ringBasis(i);
    const pulse = state === 'next' ? 1 + Math.sin(time * 3.2) * 0.035 : 1;
    const pts = [];
    for (let s = 0; s <= 44; s++) {
      const a = (s / 44) * Math.PI * 2;
      const px = ring.x + side.x * Math.cos(a) * ring.r * pulse;
      const pz = ring.z + side.z * Math.cos(a) * ring.r * pulse;
      const py = ring.y + Math.sin(a) * ring.r * pulse;
      pts.push(project(px, py, pz));
    }
    if (pts.some((p) => !p)) continue;
    const depth = pts[0].z;
    // Light pillar from the ground so the gate can be found from far off.
    if (state === 'next') {
      const ground = project(ring.x, Math.max(0, terrainHeight(ring.x, ring.z)), ring.z);
      const centre = project(ring.x, ring.y, ring.z);
      if (ground && centre) {
        const grad = ctx.createLinearGradient(0, centre.y, 0, ground.y);
        grad.addColorStop(0, 'rgba(255,205,90,0.34)');
        grad.addColorStop(1, 'rgba(255,205,90,0.02)');
        ctx.fillStyle = grad;
        const w = Math.max(3, ring.r * 0.5 * centre.s);
        ctx.fillRect(centre.x - w / 2, centre.y, w, ground.y - centre.y);
      }
    }
    ctx.beginPath();
    ctx.moveTo(pts[0].x, pts[0].y);
    for (const p of pts) ctx.lineTo(p.x, p.y);
    ctx.closePath();
    if (state === 'next') {
      ctx.fillStyle = 'rgba(255,205,90,0.10)';
      ctx.fill();
      ctx.strokeStyle = 'rgba(255,190,60,0.35)';
      ctx.lineWidth = Math.max(9, Math.min(34, 11000 / depth));
      ctx.stroke();
      ctx.strokeStyle = '#ffd25e';
      ctx.lineWidth = Math.max(4, Math.min(18, 5600 / depth));
      ctx.stroke();
      ctx.strokeStyle = '#fff3cf';
      ctx.lineWidth = Math.max(1.6, Math.min(6, 1800 / depth));
      ctx.stroke();
    } else {
      ctx.strokeStyle = 'rgba(140,220,235,0.55)';
      ctx.lineWidth = Math.max(1.5, Math.min(7, 1400 / depth));
      ctx.stroke();
    }
    // Chevrons on the next ring show the way through.
    if (state === 'next') {
      const centre = project(ring.x, ring.y, ring.z);
      if (centre && depth < 2600) {
        ctx.fillStyle = 'rgba(255,226,150,0.9)';
        const s = Math.max(5, Math.min(22, 9000 / depth));
        for (let k = 0; k < 3; k++) {
          const oy = (k - 1) * s * 1.15 + Math.sin(time * 4 - k) * 2;
          ctx.beginPath();
          ctx.moveTo(centre.x - s, centre.y + oy - s * 0.55);
          ctx.lineTo(centre.x, centre.y + oy + s * 0.35);
          ctx.lineTo(centre.x + s, centre.y + oy - s * 0.55);
          ctx.lineTo(centre.x + s, centre.y + oy - s * 0.1);
          ctx.lineTo(centre.x, centre.y + oy + s * 0.8);
          ctx.lineTo(centre.x - s, centre.y + oy - s * 0.1);
          ctx.closePath(); ctx.fill();
        }
      }
    }
  }
}

function drawClouds(ctx, project, plane, time) {
  const sorted = CLOUDS
    .map((c) => ({ c, d: Math.hypot(c.x - plane.x, c.z - plane.z) }))
    .filter(({ d }) => d > 320 && d < 8200)
    .sort((a, b) => b.d - a.d);
  for (const { c } of sorted) {
    const drift = ((time * 7) % 18000);
    const p = project(c.x + drift * 0.12, c.y, c.z);
    if (!p || p.x < -500 || p.x > 1780 || p.y < -260 || p.y > 900) continue;
    const r = c.r * p.s;
    if (r < 6) continue;
    const alpha = Math.min(0.5, 0.18 + r / 520);
    ctx.fillStyle = `rgba(250,244,238,${alpha})`;
    for (const [ox, oy, s] of [[-0.55, 0.08, 0.62], [0, -0.14, 0.85], [0.55, 0.06, 0.66], [0.18, 0.16, 0.7], [-0.25, 0.18, 0.58]]) {
      ctx.beginPath();
      ctx.ellipse(p.x + ox * r, p.y + oy * r * 0.5, r * s, r * s * 0.5, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.fillStyle = `rgba(214,178,168,${alpha * 0.32})`;
    ctx.beginPath();
    ctx.ellipse(p.x, p.y + r * 0.2, r * 0.92, r * 0.24, 0, 0, Math.PI * 2);
    ctx.fill();
  }
}

// The Emberwing from behind and above: cream-and-ember paint, glass canopy,
// blurred prop disc, nav lights, and a shadow that tells the pilot her height.
function drawAircraft(ctx, W, H, plane, project, time) {
  const groundY = Math.max(0, terrainHeight(plane.x, plane.z));
  const shadow = project(plane.x, groundY + 1.2, plane.z);
  const agl = plane.y - groundY;
  if (shadow && agl < 700) {
    ctx.fillStyle = `rgba(18,30,44,${Math.max(0.05, 0.34 - agl / 2400)})`;
    ctx.beginPath();
    ctx.ellipse(shadow.x, shadow.y, Math.max(14, 190 * shadow.s * 8), Math.max(5, 52 * shadow.s * 8), 0, 0, Math.PI * 2);
    ctx.fill();
  }

  const pos = project(plane.x, plane.y, plane.z);
  if (!pos) return;
  const S = (H / 720) * 0.9;
  ctx.save();
  ctx.translate(pos.x, pos.y + 6 * S);
  ctx.rotate(plane.roll * 0.92);
  ctx.scale(S, S * (1 - Math.abs(plane.pitch) * 0.16));
  const pitchShift = -plane.pitch * 46;
  ctx.translate(0, pitchShift);

  // Exhaust shimmer behind the cowling.
  if (plane.throttle > 0.12 && plane.fuel > 0) {
    for (let i = 0; i < 7; i++) {
      const t = (time * 2.4 + i / 7) % 1;
      ctx.fillStyle = `rgba(235,238,242,${0.16 * (1 - t)})`;
      ctx.beginPath();
      ctx.ellipse((i % 2 ? -13 : 13) + Math.sin(time * 9 + i) * 3, 118 + t * 92, 7 + t * 17, 12 + t * 24, 0, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  const wing = (side) => {
    // Main wing with ember tip, aileron line and a roundel.
    const grad = ctx.createLinearGradient(0, -26, 0, 42);
    grad.addColorStop(0, '#f6ead2');
    grad.addColorStop(0.55, '#ecd9b4');
    grad.addColorStop(1, '#d9bd8d');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.moveTo(side * 16, -30);
    ctx.lineTo(side * 196, 6);
    ctx.quadraticCurveTo(side * 216, 12, side * 212, 30);
    ctx.lineTo(side * 202, 48);
    ctx.lineTo(side * 18, 40);
    ctx.closePath(); ctx.fill();
    ctx.strokeStyle = 'rgba(120,84,44,0.55)';
    ctx.lineWidth = 2; ctx.stroke();
    // Ember tip band.
    ctx.fillStyle = '#d9542e';
    ctx.beginPath();
    ctx.moveTo(side * 168, -1);
    ctx.lineTo(side * 196, 6);
    ctx.quadraticCurveTo(side * 216, 12, side * 212, 30);
    ctx.lineTo(side * 202, 48);
    ctx.lineTo(side * 166, 42);
    ctx.closePath(); ctx.fill();
    // Aileron hinge line + flap.
    ctx.strokeStyle = 'rgba(110,76,40,0.5)';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(side * 96, 38); ctx.lineTo(side * 196, 40);
    ctx.moveTo(side * 30, 34); ctx.lineTo(side * 92, 37);
    ctx.stroke();
    // Roundel.
    ctx.fillStyle = '#2e6f8e';
    ctx.beginPath(); ctx.ellipse(side * 128, 17, 21, 12.5, side * 0.1, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#f2b13c';
    ctx.beginPath(); ctx.ellipse(side * 128, 17, 12, 7, side * 0.1, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#c8433a';
    ctx.beginPath(); ctx.ellipse(side * 128, 17, 5.5, 3.4, side * 0.1, 0, Math.PI * 2); ctx.fill();
    // Nav light: port red, starboard green, strobe blink.
    const blink = (time * 1.4) % 1 < 0.09;
    ctx.fillStyle = side < 0 ? '#ff4438' : '#2fe673';
    ctx.shadowColor = ctx.fillStyle;
    ctx.shadowBlur = blink ? 22 : 9;
    ctx.beginPath(); ctx.arc(side * 210, 26, 4.6, 0, Math.PI * 2); ctx.fill();
    ctx.shadowBlur = 0;
  };
  wing(-1); wing(1);

  // Tailplane and fin.
  for (const side of [-1, 1]) {
    ctx.fillStyle = '#ecd9b4';
    ctx.beginPath();
    ctx.moveTo(side * 8, 128);
    ctx.lineTo(side * 82, 142);
    ctx.quadraticCurveTo(side * 90, 146, side * 86, 156);
    ctx.lineTo(side * 10, 156);
    ctx.closePath(); ctx.fill();
    ctx.strokeStyle = 'rgba(120,84,44,0.5)'; ctx.lineWidth = 1.6; ctx.stroke();
    ctx.fillStyle = '#d9542e';
    ctx.beginPath();
    ctx.moveTo(side * 62, 139); ctx.lineTo(side * 82, 142);
    ctx.quadraticCurveTo(side * 90, 146, side * 86, 156);
    ctx.lineTo(side * 62, 154);
    ctx.closePath(); ctx.fill();
  }

  // Fuselage: tapered spine from prop hub to tail, with cheatline stripes.
  const body = ctx.createLinearGradient(-30, 0, 30, 0);
  body.addColorStop(0, '#cbb086');
  body.addColorStop(0.28, '#f6ead2');
  body.addColorStop(0.55, '#fff6e0');
  body.addColorStop(0.8, '#ecd9b4');
  body.addColorStop(1, '#bfa075');
  ctx.fillStyle = body;
  ctx.beginPath();
  ctx.moveTo(0, -118);
  ctx.bezierCurveTo(27, -112, 34, -78, 31, -34);
  ctx.bezierCurveTo(28, 22, 20, 92, 11, 148);
  ctx.quadraticCurveTo(6, 162, 0, 162);
  ctx.quadraticCurveTo(-6, 162, -11, 148);
  ctx.bezierCurveTo(-20, 92, -28, 22, -31, -34);
  ctx.bezierCurveTo(-34, -78, -27, -112, 0, -118);
  ctx.closePath(); ctx.fill();
  ctx.strokeStyle = 'rgba(120,84,44,0.45)'; ctx.lineWidth = 1.8; ctx.stroke();
  for (const side of [-1, 1]) {
    ctx.strokeStyle = '#d9542e';
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.moveTo(side * 27, -52);
    ctx.bezierCurveTo(side * 26, 16, side * 18, 86, side * 10, 142);
    ctx.stroke();
  }
  // Vertical fin rising toward the viewer.
  ctx.fillStyle = '#d9542e';
  ctx.beginPath();
  ctx.moveTo(0, 96);
  ctx.quadraticCurveTo(5, 128, 4, 158);
  ctx.lineTo(-4, 158);
  ctx.quadraticCurveTo(-5, 128, 0, 96);
  ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#fff3d6';
  ctx.font = 'bold 13px Georgia, serif';
  ctx.textAlign = 'center';
  ctx.save();
  ctx.translate(0, 136); ctx.rotate(-Math.PI / 2);
  ctx.fillText('EMBERWING', 0, 4);
  ctx.restore();

  // Canopy glass with sky reflection and a pilot silhouette.
  const glass = ctx.createLinearGradient(-16, -66, 18, 6);
  glass.addColorStop(0, '#bfe3f2');
  glass.addColorStop(0.45, '#4d84a8');
  glass.addColorStop(1, '#274b66');
  ctx.fillStyle = glass;
  ctx.beginPath();
  ctx.moveTo(0, -70);
  ctx.bezierCurveTo(17, -66, 21, -38, 18, -6);
  ctx.bezierCurveTo(15, 20, 8, 34, 0, 36);
  ctx.bezierCurveTo(-8, 34, -15, 20, -18, -6);
  ctx.bezierCurveTo(-21, -38, -17, -66, 0, -70);
  ctx.closePath(); ctx.fill();
  ctx.strokeStyle = 'rgba(40,60,80,0.8)'; ctx.lineWidth = 2.4; ctx.stroke();
  ctx.strokeStyle = 'rgba(255,255,255,0.65)'; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.moveTo(-11, -58); ctx.quadraticCurveTo(-15, -28, -11, 2); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(-17, -22); ctx.quadraticCurveTo(0, -15, 17, -22); ctx.stroke();
  ctx.fillStyle = 'rgba(24,32,44,0.85)';
  ctx.beginPath(); ctx.arc(0, -14, 8.5, 0, Math.PI * 2); ctx.fill();      // helmet
  ctx.beginPath(); ctx.ellipse(0, 4, 11, 10, 0, 0, Math.PI * 2); ctx.fill(); // shoulders
  ctx.fillStyle = '#f2b13c';
  ctx.fillRect(-8.5, -19, 17, 3.4); // goggle strap

  // Engine cowling, intakes and the blurred propeller disc.
  ctx.fillStyle = '#b8432a';
  ctx.beginPath(); ctx.ellipse(0, -104, 24, 19, 0, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#8f3120';
  for (const side of [-1, 1]) {
    ctx.beginPath(); ctx.ellipse(side * 14, -100, 6.5, 4.6, 0, 0, Math.PI * 2); ctx.fill();
  }
  const propAlpha = plane.fuel > 0 ? 0.16 + plane.throttle * 0.2 : 0.05;
  ctx.fillStyle = `rgba(40,42,48,${propAlpha})`;
  ctx.beginPath(); ctx.ellipse(0, -122, 86, 13, 0, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = `rgba(240,230,205,${propAlpha + 0.25})`;
  ctx.lineWidth = 2.4;
  ctx.beginPath(); ctx.ellipse(0, -122, 86, 13, 0, 0, Math.PI * 2); ctx.stroke();
  // Two blade ghosts at the current prop angle.
  ctx.fillStyle = `rgba(46,40,36,${0.35 + plane.throttle * 0.3})`;
  for (const off of [0, Math.PI]) {
    const a = plane.propAngle + off;
    ctx.save();
    ctx.translate(0, -122);
    ctx.rotate(Math.cos(a) * 0.14);
    ctx.scale(Math.abs(Math.cos(a)) * 0.92 + 0.08, 1);
    ctx.beginPath(); ctx.ellipse(52, 0, 36, 5.2, 0, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
  }
  ctx.fillStyle = '#f2b13c';
  ctx.beginPath(); ctx.ellipse(0, -122, 8, 6.4, 0, 0, Math.PI * 2); ctx.fill();

  // Fixed gear legs and spats when the wheels are down.
  if (plane.gearDown) {
    for (const side of [-1, 1]) {
      ctx.strokeStyle = '#5a5148'; ctx.lineWidth = 5;
      ctx.beginPath(); ctx.moveTo(side * 52, 34); ctx.lineTo(side * 66, 66); ctx.stroke();
      ctx.fillStyle = '#33383f';
      ctx.beginPath(); ctx.ellipse(side * 68, 74, 9, 13, side * 0.18, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#d9542e';
      ctx.beginPath(); ctx.ellipse(side * 68, 66, 10, 8, side * 0.18, Math.PI, Math.PI * 2); ctx.fill();
    }
  }
  // Damage smoke when she has been hurt.
  if (plane.damage > 35) {
    for (let i = 0; i < 6; i++) {
      const t = (time * 1.6 + i / 6) % 1;
      ctx.fillStyle = `rgba(52,50,54,${0.3 * (1 - t) * (plane.damage / 100)})`;
      ctx.beginPath();
      ctx.ellipse(Math.sin(time * 5 + i * 2) * 9, -96 + t * 150, 8 + t * 22, 10 + t * 26, 0, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  ctx.restore();
}

// ---- Cockpit: panel, six-pack gauges, warning lamps, yoke and canopy frame. ----
function gauge(ctx, cx, cy, r, label, drawFace) {
  ctx.fillStyle = '#141a22';
  ctx.beginPath(); ctx.arc(cx, cy, r + 5, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = '#8b98a8'; ctx.lineWidth = 2.4;
  ctx.beginPath(); ctx.arc(cx, cy, r + 3.4, 0, Math.PI * 2); ctx.stroke();
  ctx.save();
  ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.clip();
  drawFace(cx, cy, r);
  ctx.restore();
  ctx.font = `600 ${Math.max(9, r * 0.24)}px "Segoe UI", sans-serif`;
  const labelW = ctx.measureText(label).width + 14;
  ctx.fillStyle = 'rgba(10,15,22,0.88)';
  ctx.beginPath(); ctx.roundRect(cx - labelW / 2, cy + r * 0.52, labelW, r * 0.34, 6); ctx.fill();
  ctx.fillStyle = 'rgba(235,244,255,0.95)';
  ctx.textAlign = 'center';
  ctx.fillText(label, cx, cy + r * 0.52 + r * 0.25);
  // Glass glint.
  ctx.fillStyle = 'rgba(255,255,255,0.10)';
  ctx.beginPath(); ctx.ellipse(cx - r * 0.34, cy - r * 0.44, r * 0.5, r * 0.24, -0.6, 0, Math.PI * 2); ctx.fill();
}

function needle(ctx, cx, cy, r, angle, colour = '#ffd25e') {
  ctx.strokeStyle = colour; ctx.lineWidth = 3.2; ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(cx - Math.sin(angle) * r * 0.18, cy + Math.cos(angle) * r * 0.18);
  ctx.lineTo(cx + Math.sin(angle) * r * 0.82, cy - Math.cos(angle) * r * 0.82);
  ctx.stroke();
  ctx.fillStyle = '#e8eef6';
  ctx.beginPath(); ctx.arc(cx, cy, 4.4, 0, Math.PI * 2); ctx.fill();
}

function dialTicks(ctx, cx, cy, r, count, from, to, colour = '#cfe0f2') {
  ctx.strokeStyle = colour;
  for (let i = 0; i <= count; i++) {
    const a = from + (to - from) * (i / count);
    const big = i % 5 === 0;
    ctx.lineWidth = big ? 2.6 : 1.3;
    ctx.beginPath();
    ctx.moveTo(cx + Math.sin(a) * r * (big ? 0.78 : 0.85), cy - Math.cos(a) * r * (big ? 0.78 : 0.85));
    ctx.lineTo(cx + Math.sin(a) * r * 0.95, cy - Math.cos(a) * r * 0.95);
    ctx.stroke();
  }
}

function drawCockpit(ctx, W, H, plane, time) {
  const S = H / 720;
  // Canopy frame pillars and glareshield.
  ctx.fillStyle = '#232b36';
  ctx.beginPath();
  ctx.moveTo(0, H); ctx.lineTo(0, H * 0.30); ctx.lineTo(W * 0.085, H * 0.52); ctx.lineTo(W * 0.13, H);
  ctx.closePath(); ctx.fill();
  ctx.beginPath();
  ctx.moveTo(W, H); ctx.lineTo(W, H * 0.30); ctx.lineTo(W * 0.915, H * 0.52); ctx.lineTo(W * 0.87, H);
  ctx.closePath(); ctx.fill();
  ctx.fillStyle = 'rgba(20,26,34,0.92)';
  ctx.fillRect(0, 0, W, H * 0.045);

  // Panel.
  const panelY = H * 0.615;
  const panel = ctx.createLinearGradient(0, panelY, 0, H);
  panel.addColorStop(0, '#39434f');
  panel.addColorStop(0.12, '#2b333e');
  panel.addColorStop(1, '#171d26');
  ctx.fillStyle = panel;
  ctx.beginPath();
  ctx.moveTo(W * 0.06, H);
  ctx.lineTo(W * 0.085, panelY + 26 * S);
  ctx.quadraticCurveTo(W * 0.5, panelY - 34 * S, W * 0.915, panelY + 26 * S);
  ctx.lineTo(W * 0.94, H);
  ctx.closePath(); ctx.fill();
  ctx.strokeStyle = 'rgba(170,195,220,0.35)'; ctx.lineWidth = 2; ctx.stroke();
  // Rivets.
  ctx.fillStyle = 'rgba(200,216,234,0.5)';
  for (let i = 0; i < 26; i++) {
    const x = W * 0.11 + (W * 0.78) * (i / 25);
    const y = panelY + 8 * S + Math.sin((i / 25) * Math.PI) * -20 * S;
    ctx.beginPath(); ctx.arc(x, y, 2.2 * S, 0, Math.PI * 2); ctx.fill();
  }

  const gy = H * 0.775, r = 62 * S;
  const gx = [0.235, 0.365, 0.5, 0.635, 0.765].map((f) => W * f);
  const knots = plane.speed * 1.944;
  const feet = plane.y * 3.281;

  // Airspeed.
  gauge(ctx, gx[0], gy, r, 'KNOTS', (cx, cy, rr) => {
    ctx.fillStyle = '#10151d'; ctx.fillRect(cx - rr, cy - rr, rr * 2, rr * 2);
    dialTicks(ctx, cx, cy, rr, 24, -2.25, 2.25);
    ctx.strokeStyle = '#3fae5a'; ctx.lineWidth = 5;
    ctx.beginPath(); ctx.arc(cx, cy, rr * 0.9, (-2.25 + (55 / 240) * 4.5) - Math.PI / 2, (-2.25 + (175 / 240) * 4.5) - Math.PI / 2); ctx.stroke();
    needle(ctx, cx, cy, rr, -2.25 + Math.min(240, knots) / 240 * 4.5);
    ctx.fillStyle = '#fff'; ctx.font = `700 ${rr * 0.34}px "Segoe UI", sans-serif`; ctx.textAlign = 'center';
    ctx.fillText(String(Math.round(knots)), cx, cy + rr * 0.34);
  });
  // Artificial horizon.
  gauge(ctx, gx[1], gy, r, 'HORIZON', (cx, cy, rr) => {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(-plane.roll);
    const pitchPx = plane.pitch * rr * 1.15;
    ctx.fillStyle = '#3d7ab5'; ctx.fillRect(-rr * 1.5, -rr * 1.5 + pitchPx, rr * 3, rr * 1.5);
    ctx.fillStyle = '#8a5a34'; ctx.fillRect(-rr * 1.5, pitchPx, rr * 3, rr * 1.5);
    ctx.fillStyle = '#fff'; ctx.fillRect(-rr * 1.5, pitchPx - 1.6, rr * 3, 3.2);
    ctx.strokeStyle = 'rgba(255,255,255,0.75)'; ctx.lineWidth = 2;
    for (const off of [-0.5, -0.25, 0.25, 0.5]) {
      ctx.beginPath();
      ctx.moveTo(-rr * 0.34, pitchPx + off * rr);
      ctx.lineTo(rr * 0.34, pitchPx + off * rr);
      ctx.stroke();
    }
    ctx.restore();
    // Fixed aircraft symbol.
    ctx.strokeStyle = '#ffd25e'; ctx.lineWidth = 4; ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(cx - rr * 0.62, cy); ctx.lineTo(cx - rr * 0.2, cy); ctx.lineTo(cx - rr * 0.2, cy + rr * 0.14);
    ctx.moveTo(cx + rr * 0.62, cy); ctx.lineTo(cx + rr * 0.2, cy); ctx.lineTo(cx + rr * 0.2, cy + rr * 0.14);
    ctx.stroke();
    ctx.fillStyle = '#ffd25e';
    ctx.beginPath(); ctx.arc(cx, cy, 4, 0, Math.PI * 2); ctx.fill();
  });
  // Altimeter (hundreds needle + thousands drum).
  gauge(ctx, gx[2], gy, r, 'ALT · FT', (cx, cy, rr) => {
    ctx.fillStyle = '#10151d'; ctx.fillRect(cx - rr, cy - rr, rr * 2, rr * 2);
    dialTicks(ctx, cx, cy, rr, 50, 0, Math.PI * 2);
    ctx.fillStyle = '#dfeaf6'; ctx.font = `700 ${rr * 0.3}px "Segoe UI", sans-serif`; ctx.textAlign = 'center';
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2;
      ctx.fillText(String(i), cx + Math.sin(a) * rr * 0.66, cy - Math.cos(a) * rr * 0.66 + rr * 0.11);
    }
    needle(ctx, cx, cy, rr, ((feet % 1000) / 1000) * Math.PI * 2);
    needle(ctx, cx, cy, rr * 0.55, ((feet % 10000) / 10000) * Math.PI * 2, '#9fd0ff');
  });
  // Compass card.
  gauge(ctx, gx[3], gy, r, 'HEADING', (cx, cy, rr) => {
    ctx.fillStyle = '#10151d'; ctx.fillRect(cx - rr, cy - rr, rr * 2, rr * 2);
    const hdg = headingDeg(plane) * Math.PI / 180;
    ctx.save(); ctx.translate(cx, cy); ctx.rotate(-hdg);
    ctx.fillStyle = '#dfeaf6'; ctx.font = `700 ${rr * 0.34}px "Segoe UI", sans-serif`; ctx.textAlign = 'center';
    for (const [label, a] of [['N', 0], ['E', Math.PI / 2], ['S', Math.PI], ['W', Math.PI * 1.5]]) {
      ctx.fillText(label, Math.sin(a) * rr * 0.68, -Math.cos(a) * rr * 0.68 + rr * 0.12);
    }
    dialTicks(ctx, 0, 0, rr, 36, 0, Math.PI * 2);
    ctx.restore();
    ctx.fillStyle = '#ffd25e';
    ctx.beginPath();
    ctx.moveTo(cx, cy - rr * 0.94); ctx.lineTo(cx - 7, cy - rr * 0.74); ctx.lineTo(cx + 7, cy - rr * 0.74);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#fff'; ctx.font = `700 ${rr * 0.32}px "Segoe UI", sans-serif`; ctx.textAlign = 'center';
    ctx.fillText(`${String(Math.round(headingDeg(plane))).padStart(3, '0')}°`, cx, cy + rr * 0.14);
  });
  // Vertical speed + fuel combined dial.
  gauge(ctx, gx[4], gy, r, 'V/S · FUEL', (cx, cy, rr) => {
    ctx.fillStyle = '#10151d'; ctx.fillRect(cx - rr, cy - rr, rr * 2, rr * 2);
    dialTicks(ctx, cx, cy, rr, 20, -2.4, 2.4);
    const vs = Math.max(-14, Math.min(14, plane.vspeed));
    needle(ctx, cx, cy, rr, (vs / 14) * 2.4);
    // Fuel arc along the bottom of the dial.
    ctx.strokeStyle = plane.fuel < 22 ? '#ff5a4a' : '#f2b13c';
    ctx.lineWidth = 7;
    ctx.beginPath();
    ctx.arc(cx, cy, rr * 0.8, Math.PI * 0.72, Math.PI * 0.72 + (plane.fuel / 100) * Math.PI * 0.56);
    ctx.stroke();
    ctx.fillStyle = '#fff'; ctx.font = `700 ${rr * 0.3}px "Segoe UI", sans-serif`; ctx.textAlign = 'center';
    ctx.fillText(`${Math.round(plane.fuel)}%`, cx, cy + rr * 0.46);
  });

  // Warning lamps row.
  const lamps = [
    ['STALL', plane.stalled, '#ff4438'],
    ['GEAR', plane.gearDown, '#2fe673'],
    ['FLAP', plane.flaps, '#f2b13c'],
    ['FUEL', plane.fuel < 22, '#f2b13c'],
    ['HULL', plane.damage > 45, '#ff8a3c'],
  ];
  lamps.forEach(([label, on, colour], i) => {
    const x = W * 0.5 + (i - 2) * 92 * S;
    const y = H * 0.655;
    ctx.fillStyle = on ? colour : 'rgba(90,104,120,0.45)';
    if (on && (label === 'STALL' || label === 'HULL')) {
      ctx.globalAlpha = 0.65 + 0.35 * Math.sin(time * 9);
    }
    ctx.beginPath();
    ctx.roundRect(x - 38 * S, y - 13 * S, 76 * S, 26 * S, 6 * S);
    ctx.fill();
    ctx.globalAlpha = 1;
    ctx.fillStyle = on ? '#161c24' : 'rgba(200,214,230,0.55)';
    ctx.font = `800 ${13 * S}px "Segoe UI", sans-serif`;
    ctx.textAlign = 'center';
    ctx.fillText(label, x, y + 4.5 * S);
  });

  // Throttle quadrant on the left, trim wheel on the right.
  const qx = W * 0.135, qy = H * 0.82;
  ctx.fillStyle = '#1c242f';
  ctx.beginPath(); ctx.roundRect(qx - 26 * S, qy - 88 * S, 52 * S, 176 * S, 12 * S); ctx.fill();
  ctx.strokeStyle = 'rgba(170,195,220,0.4)'; ctx.lineWidth = 2; ctx.stroke();
  ctx.strokeStyle = '#0d1117'; ctx.lineWidth = 7 * S; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(qx, qy - 66 * S); ctx.lineTo(qx, qy + 66 * S); ctx.stroke();
  const leverY = qy + 66 * S - plane.throttle * 132 * S;
  ctx.strokeStyle = '#c8d4e2'; ctx.lineWidth = 6 * S;
  ctx.beginPath(); ctx.moveTo(qx, qy + 78 * S); ctx.lineTo(qx, leverY); ctx.stroke();
  ctx.fillStyle = '#c8433a';
  ctx.beginPath(); ctx.ellipse(qx, leverY, 17 * S, 12 * S, 0, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = 'rgba(235,244,255,0.9)';
  ctx.font = `700 ${12 * S}px "Segoe UI", sans-serif`; ctx.textAlign = 'center';
  ctx.fillText('THR', qx, qy - 98 * S);
  ctx.fillText(`${Math.round(plane.throttle * 100)}%`, qx, qy + 106 * S);

  // Yoke.
  const yx = W * 0.5, yy = H * 0.965;
  ctx.save();
  ctx.translate(yx, yy);
  ctx.rotate(plane.roll * 0.55);
  ctx.strokeStyle = '#12171f'; ctx.lineWidth = 17 * S; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(0, 60 * S); ctx.lineTo(0, -16 * S); ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(-96 * S, -44 * S);
  ctx.quadraticCurveTo(-96 * S, -4 * S, -40 * S, -8 * S);
  ctx.lineTo(40 * S, -8 * S);
  ctx.quadraticCurveTo(96 * S, -4 * S, 96 * S, -44 * S);
  ctx.stroke();
  ctx.fillStyle = '#232b36';
  ctx.beginPath(); ctx.ellipse(0, -12 * S, 34 * S, 22 * S, 0, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#f2b13c';
  ctx.font = `700 ${13 * S}px Georgia, serif`; ctx.textAlign = 'center';
  ctx.fillText('EW', 0, -7 * S);
  ctx.restore();

  // Maker's placard.
  ctx.fillStyle = 'rgba(242,177,60,0.16)';
  ctx.beginPath(); ctx.roundRect(W * 0.815, H * 0.925, W * 0.13, 30 * S, 6 * S); ctx.fill();
  ctx.fillStyle = '#f2cf8f';
  ctx.font = `600 ${13 * S}px Georgia, serif`; ctx.textAlign = 'center';
  ctx.fillText('EMBERWING · No. 7', W * 0.88, H * 0.925 + 20 * S);
}

// Draw the whole 3D scene for the active camera. HUD and menus live in hud.js.
export function drawScene(ctx, W, H, plane, mission, cameraMode, time) {
  const camera = makeCamera(plane, cameraMode);
  const project = projector(ctx, W, H, camera);
  ctx.save();
  // The world tilts against the bank; the panel and HUD stay put.
  const tilt = cameraMode === 'cockpit' ? -plane.roll * 0.72 : -plane.roll * 0.3;
  ctx.translate(W / 2, H / 2);
  ctx.rotate(tilt);
  ctx.translate(-W / 2, -H / 2);
  drawSky(ctx, W, H, camera, project, time);
  drawTerrain(ctx, plane, camera, project);
  drawRunway(ctx, project, plane, time);
  drawScatter(ctx, project, plane, time);
  drawLighthouse(ctx, project, time);
  drawRings(ctx, project, mission, time);
  drawClouds(ctx, project, plane, time);
  ctx.restore();
  if (cameraMode === 'cockpit') drawCockpit(ctx, W, H, plane, time);
  else drawAircraft(ctx, W, H, plane, project, time);
  return { camera, project };
}
