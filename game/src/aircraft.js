// aircraft.js — flight model for the courier plane "Emberwing".
// Deliberately forgiving arcade physics with real disciplines: throttle sets energy,
// pitch trades speed for height, bank turns the nose, and slow flight stalls.

export const PLANE_NAME = 'Emberwing';

export function freshPlane() {
  return {
    x: 0, z: -1500, y: 320,          // south of Emberholm, over the water
    heading: 0,                       // radians, 0 = north (+z), clockwise from above
    pitch: 0,                         // radians, positive = nose up
    roll: 0,                          // radians, positive = banked right
    speed: 62,                        // m/s
    throttle: 0.62,                   // 0..1
    fuel: 100,                        // percent
    damage: 0,                        // percent, 100 = wrecked
    flaps: false,
    gearDown: true,
    vspeed: 0,                        // m/s, for the variometer and landing judgement
    stalled: false,
    propAngle: 0,
  };
}

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

// Advance the flight model. `ctl` carries pilot intent in -1..1 (pitch, roll),
// throttleDelta in units/second, and brake 0..1. `groundY` is terrain height below.
export function stepPlane(p, ctl, dt, groundY) {
  // Throttle lever moves at a human pace; an empty tank means a quiet engine.
  p.throttle = clamp(p.throttle + ctl.throttleDelta * dt, 0, 1);
  const power = p.fuel > 0 ? p.throttle : 0;

  // Control authority grows with airspeed, so slow flight feels mushy — as it should.
  const authority = clamp(p.speed / 55, 0.35, 1.25);
  const targetRoll = clamp(ctl.roll, -1, 1) * 1.05;               // up to ~60 degrees of bank
  p.roll += clamp(targetRoll - p.roll, -2.4 * dt * authority, 2.4 * dt * authority);
  if (Math.abs(ctl.roll) < 0.04) p.roll *= Math.pow(0.35, dt);    // gentle self-levelling

  // Stick position commands an attitude, not a pitch rate: full back-stick is a
  // firm climb, full forward a firm descent, centred stick trims to level. This
  // keeps approaches predictable — small inputs, small sink-rate changes.
  const targetPitch = clamp(ctl.pitch, -1, 1) * (ctl.pitch > 0 ? 0.36 : 0.3);
  const pitchStep = 1.15 * authority * dt;
  p.pitch += clamp(targetPitch - p.pitch, -pitchStep, pitchStep);
  p.pitch = clamp(p.pitch, -0.6, 0.55);

  // Coordinated turn: bank angle and speed decide the turn rate.
  p.heading += (Math.tan(p.roll) * 9.81 / Math.max(24, p.speed)) * dt;

  // Energy: thrust, drag (worse with flaps, gear and brake), and gravity along the flight path.
  const dragK = 0.00042 + (p.flaps ? 0.00035 : 0) + (p.gearDown ? 0.00012 : 0) + ctl.brake * 0.0016;
  const thrust = power * 11.5;
  const accel = thrust - dragK * p.speed * p.speed - Math.sin(p.pitch) * 9.81;
  p.speed = clamp(p.speed + accel * dt, 0, 118);

  // Stall: below the wing's speed the nose drops and lift fades until speed returns.
  const stallSpeed = p.flaps ? 26 : 34;
  p.stalled = p.speed < stallSpeed && p.y > groundY + 4;
  // The wing always pays a little sink at approach speeds; level stick at
  // 30 m/s settles gently instead of floating forever over the strip.
  let climb = Math.sin(p.pitch) * p.speed - Math.max(0, 44 - p.speed) * 0.11;
  if (p.stalled) {
    climb -= (stallSpeed - p.speed) * 0.55;
    p.pitch = clamp(p.pitch - 0.5 * dt, -0.72, 0.62);
  }
  p.vspeed = climb;
  p.y += climb * dt;

  const groundSpeed = Math.cos(p.pitch) * p.speed;
  p.x += Math.sin(p.heading) * groundSpeed * dt;
  p.z += Math.cos(p.heading) * groundSpeed * dt;

  // Fuel burn follows the throttle; gliding home on fumes is a real option.
  p.fuel = clamp(p.fuel - dt * (0.16 + power * 0.85), 0, 100);
  p.propAngle += dt * (6 + power * 90);
  return p;
}

// Heading in degrees 0..359 for instruments.
export function headingDeg(p) {
  return ((p.heading * 180 / Math.PI) % 360 + 360) % 360;
}
