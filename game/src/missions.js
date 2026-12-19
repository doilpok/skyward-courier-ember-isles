// missions.js — one courier run over the Ember Isles, in four legs:
// thread the sky-rings, make a low parcel drop over the harbour, photograph the
// lighthouse point, then bring her home to the Emberholm strip before dark.

export const RINGS = [
  { x: 0, z: 1750, y: 300, r: 95, label: 'Ring 1 · Emberholm climb-out' },
  { x: 1500, z: 2900, y: 360, r: 90, label: 'Ring 2 · Cindervale shoulder' },
  { x: 2750, z: 4200, y: 430, r: 85, label: 'Ring 3 · Vesper gate' },
  { x: 1400, z: 5450, y: 520, r: 85, label: 'Ring 4 · Ashen Crown pass' },
  { x: -350, z: 4600, y: 420, r: 90, label: 'Ring 5 · the long glide home' },
];

export const DROP_ZONE = { x: 620, z: 950, y: 0, r: 260, maxAlt: 190, label: 'Parcel drop · harbour town' };
export const PHOTO_POINT = { x: -420, z: -260, y: 0, r: 420, maxAlt: 260, label: 'Photo pass · Lantern Point light' };

export function freshMission() {
  return {
    leg: 0,               // 0..4 rings, 5 drop, 6 photo, 7 landing, 8 done
    ringsHit: 0,
    dropped: false,
    photographed: false,
    score: 0,
    elapsed: 0,
    message: '',
    messageUntil: 0,
    finished: false,
    grade: '',
  };
}

export function currentObjective(m) {
  if (m.leg < RINGS.length) return { kind: 'ring', ...RINGS[m.leg] };
  if (m.leg === 5) return { kind: 'drop', ...DROP_ZONE };
  if (m.leg === 6) return { kind: 'photo', ...PHOTO_POINT };
  if (m.leg === 7) return { kind: 'land', x: 0, z: 900, y: 26, r: 0, label: 'Land on the Emberholm strip' };
  return { kind: 'done', x: 0, z: 900, y: 26, r: 0, label: 'Run complete' };
}

export function objectiveText(m) {
  const o = currentObjective(m);
  switch (o.kind) {
    case 'ring': return `Thread ${o.label} — fly through the golden ring`;
    case 'drop': return 'Parcel drop: cross the harbour below 190 m and press X to release';
    case 'photo': return 'Photo pass: sweep past the lighthouse below 260 m';
    case 'land': return 'Final approach: gear down (G), flaps (F), land northbound on the strip';
    default: return 'Courier run complete — the isles sleep well tonight';
  }
}

const dist2d = (p, o) => Math.hypot(p.x - o.x, p.z - o.z);

// Check the active objective against the plane. Returns an event string or null.
// `actions` carries one-frame pilot actions such as the parcel release.
export function stepMission(m, p, dt, actions, now) {
  if (m.finished) return null;
  m.elapsed += dt;
  const o = currentObjective(m);
  let event = null;

  if (o.kind === 'ring') {
    const d3 = Math.hypot(p.x - o.x, p.y - o.y, p.z - o.z);
    if (d3 < o.r) {
      m.ringsHit += 1;
      m.score += 400;
      m.leg += 1;
      event = 'ring';
      say(m, now, `Ring threaded! +400 — ${objectiveText(m)}`);
    }
  } else if (o.kind === 'drop') {
    if (actions.drop) {
      if (dist2d(p, o) < o.r && p.y < o.maxAlt) {
        m.dropped = true;
        m.score += 600;
        m.leg += 1;
        event = 'drop-good';
        say(m, now, 'Parcel away — dead centre on the harbour green! +600');
      } else {
        event = 'drop-miss';
        say(m, now, p.y >= o.maxAlt ? 'Too high to drop — get below 190 m over the town' : 'Not over the harbour yet — hold the parcel');
      }
    }
  } else if (o.kind === 'photo') {
    if (dist2d(p, o) < o.r && p.y < o.maxAlt) {
      m.photographed = true;
      m.score += 500;
      m.leg += 1;
      event = 'photo';
      say(m, now, 'Shutter clicked — the Lantern Point light, framed perfectly. +500');
    }
  }
  return event;
}

export function say(m, now, text, seconds = 4.5) {
  m.message = text;
  m.messageUntil = now + seconds;
}

// Final grading once the wheels stop: rewards a whole, fuel-wise, punctual courier.
export function gradeRun(m, p) {
  const fuelBonus = Math.round(p.fuel * 4);
  const hullBonus = Math.round((100 - p.damage) * 3);
  const timeBonus = Math.max(0, Math.round(900 - m.elapsed * 1.5));
  const total = m.score + fuelBonus + hullBonus + timeBonus;
  const grade = total >= 3800 ? 'S — Skyward Legend'
    : total >= 3200 ? 'A — Ember Ace'
    : total >= 2500 ? 'B — Trusted Courier'
    : total >= 1600 ? 'C — Fair-weather Flyer'
    : 'D — Lucky to be home';
  return { fuelBonus, hullBonus, timeBonus, total, grade };
}
