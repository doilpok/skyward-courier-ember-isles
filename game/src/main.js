// main.js — Skyward Courier: Ember Isles.
// Game state machine (title / flying / paused / crashed / debrief), the fixed-step
// flight loop, landing and crash judgement, and deterministic ?shot=1..4 scenes
// used for the entry screenshots (real rendering of preset flight states).

import { freshPlane, stepPlane } from './aircraft.js';
import { terrainHeight, onRunway, RUNWAY } from './world.js';
import { freshMission, stepMission, say, gradeRun, RINGS } from './missions.js';
import { drawScene } from './render.js';
import { drawHud, drawTitle, drawPause, drawCrash, drawDebrief } from './hud.js';
import { createInput } from './input.js';
import { createAudio } from './audio.js';

const canvas = document.getElementById('sky');
const ctx = canvas.getContext('2d');
const W = canvas.width, H = canvas.height;
const input = createInput(canvas);
const audio = createAudio();

const game = {
  state: 'title',           // title | flying | paused | crashed | debrief
  plane: freshPlane(),
  mission: freshMission(),
  camera: 'chase',          // chase | cockpit
  time: 0,
  crashReason: '',
  result: null,
  landedAt: 0,
  scrapeCooldown: 0,
};

function resetRun() {
  game.plane = freshPlane();
  game.mission = freshMission();
  game.result = null;
  game.crashReason = '';
  game.state = 'flying';
  say(game.mission, game.time, 'Emberwing away — climb through Ring 1 over Emberholm', 5);
}

function crash(reason) {
  game.state = 'crashed';
  game.crashReason = reason;
  audio.thud(true);
  audio.update(0, 0, false);
}

function completeRun() {
  game.mission.finished = true;
  game.mission.leg = 8;
  game.result = gradeRun(game.mission, game.plane);
  game.mission.score = game.result.total;
  game.state = 'debrief';
  audio.fanfare();
  audio.update(0, 0, false);
}

// Touchdown judgement: gentle, aligned and slow on the strip is a landing;
// anything else is a scrape, a bend, or a wreck.
function judgeGroundContact(dt) {
  const p = game.plane;
  const ground = Math.max(0, terrainHeight(p.x, p.z));
  const agl = p.y - ground;
  game.scrapeCooldown = Math.max(0, game.scrapeCooldown - dt);
  if (agl > 2.2) return;

  const onStrip = onRunway(p.x, p.z);
  const headingErr = Math.abs(((p.heading + Math.PI * 3) % (Math.PI * 2)) - Math.PI);
  const aligned = headingErr < 0.32 || headingErr > Math.PI - 0.32;
  const sink = -p.vspeed;

  if (ground <= 0.5 && !onStrip) {
    crash('The sea took her — ditching is not in the courier handbook.');
    return;
  }
  if (onStrip && p.gearDown && aligned && sink < 6.5 && p.speed < 62 && Math.abs(p.roll) < 0.3) {
    // Rolling out on the strip.
    p.y = RUNWAY.elevation + 2.2;
    p.pitch *= 0.8;
    p.roll *= 0.7;
    p.vspeed = 0;
    p.speed = Math.max(0, p.speed - dt * (p.speed > 24 ? 7 : 11));
    p.throttle = Math.max(0, p.throttle - dt * 1.6);
    if (game.mission.leg === 7 && p.speed < 9) {
      say(game.mission, game.time, 'Touchdown — the Emberwing rolls to a stop. Welcome home.', 6);
      completeRun();
    } else if (game.mission.leg < 7 && p.speed < 9 && game.state === 'flying') {
      say(game.mission, game.time, 'Landed early — throttle up and finish the run, courier.', 5);
      p.speed = 9.5; // keep her rolling so take-off remains possible
    }
    return;
  }
  if (onStrip && !p.gearDown) {
    p.damage = Math.min(100, p.damage + 55);
    if (p.damage >= 100) { crash('Belly landing at speed — the airframe gave up.'); return; }
    p.y = ground + 3;
    p.vspeed = Math.abs(p.vspeed) * 0.3;
    p.pitch = Math.max(p.pitch, 0.08);
    if (game.scrapeCooldown <= 0) {
      say(game.mission, game.time, 'Gear-up scrape! She is bent but flying — press G and go around.', 5);
      audio.scrape();
      game.scrapeCooldown = 2;
    }
    return;
  }
  if (sink > 13 || Math.abs(p.roll) > 0.85) {
    crash(onStrip
      ? 'Too hard, too crooked — the strip wins this round.'
      : 'Into the hillside. The isles keep their own.');
    return;
  }
  // Rough-field scrape: bounce, bend, and a chance to climb away.
  p.damage = Math.min(100, p.damage + 14 + sink * 1.6);
  if (p.damage >= 100) { crash('One scrape too many — the Emberwing is wrecked.'); return; }
  p.y = ground + 4;
  p.vspeed = Math.abs(p.vspeed) * 0.35;
  p.pitch = Math.max(p.pitch, 0.12);
  p.speed *= 0.86;
  if (game.scrapeCooldown <= 0) {
    say(game.mission, game.time, 'Scraped the ground! Climb away and mind the terrain.', 4.5);
    audio.scrape();
    game.scrapeCooldown = 2;
  }
}

function handleActions(pressed) {
  const p = game.plane;
  if (pressed.has('click')) audio.unlock();
  if (game.state === 'title') {
    if (pressed.has('enter') || pressed.has('click')) { audio.unlock(); audio.click(); resetRun(); }
    return;
  }
  if (game.state === 'crashed' || game.state === 'debrief') {
    if (pressed.has('enter') || pressed.has('click')) { audio.unlock(); resetRun(); }
    return;
  }
  if (pressed.has('p') || (game.state === 'paused' && pressed.has('enter'))) {
    game.state = game.state === 'paused' ? 'flying' : 'paused';
    audio.click();
    return;
  }
  if (game.state === 'paused') {
    if (pressed.has('r')) resetRun();
    return;
  }
  if (pressed.has('c')) { game.camera = game.camera === 'chase' ? 'cockpit' : 'chase'; audio.click(); }
  if (pressed.has('f')) { p.flaps = !p.flaps; say(game.mission, game.time, p.flaps ? 'Flaps out — slower, draggier, kinder.' : 'Flaps in — clean wing.', 2.6); }
  if (pressed.has('g')) { p.gearDown = !p.gearDown; say(game.mission, game.time, p.gearDown ? 'Gear down and locked.' : 'Gear up — she slips through the air.', 2.6); }
  if (pressed.has('m')) { audio.setMuted(!audio.muted); }
  if (pressed.has('r')) resetRun();
}

function step(dt) {
  const pressed = input.takePressed();
  handleActions(pressed);
  if (game.state !== 'flying' && game.state !== 'title') return;

  if (game.state === 'title') {
    // Attract mode: the Emberwing circles Emberholm behind the title card.
    const p = game.plane;
    p.heading += dt * 0.055;
    p.roll += ((0.32) - p.roll) * dt;
    p.pitch += (0.02 - p.pitch) * dt;
    p.y += (380 - p.y) * dt * 0.4;
    p.speed += (66 - p.speed) * dt;
    p.throttle = 0.66;
    p.x += Math.sin(p.heading) * p.speed * dt;
    p.z += Math.cos(p.heading) * p.speed * dt;
    p.propAngle += dt * 60;
    return;
  }

  const ctl = input.controls();
  const ground = Math.max(0, terrainHeight(game.plane.x, game.plane.z));
  stepPlane(game.plane, ctl, dt, ground);
  const event = stepMission(game.mission, game.plane, dt, { drop: pressed.has('x') }, game.time);
  if (event === 'ring') audio.chime();
  else if (event === 'drop-good') audio.drop();
  else if (event === 'drop-miss') audio.click();
  else if (event === 'photo') { audio.shutter(); audio.chime(); }
  judgeGroundContact(dt);
  audio.update(game.plane.throttle, game.plane.speed, game.state === 'flying');
}

function frame(nowMs) {
  requestAnimationFrame(frame);
  const now = nowMs / 1000;
  if (!frame.last) frame.last = now;
  let dt = Math.min(0.05, now - frame.last);
  frame.last = now;
  game.time += dt;
  // Fixed sub-steps keep the flight model stable at any refresh rate.
  while (dt > 0) {
    const h = Math.min(dt, 1 / 120);
    step(h);
    dt -= h;
  }
  drawScene(ctx, W, H, game.plane, game.mission, game.camera, game.time);
  if (game.state === 'title') drawTitle(ctx, W, H, game.time);
  else if (game.state === 'debrief') drawDebrief(ctx, W, H, game.mission, game.plane, game.result);
  else {
    drawHud(ctx, W, H, game.plane, game.mission, game.camera, game.time);
    if (game.state === 'paused') drawPause(ctx, W, H);
    else if (game.state === 'crashed') drawCrash(ctx, W, H, game.crashReason, game.mission);
  }
}

// Deterministic screenshot scenes: preset the flight state, then let the real
// renderer draw it. ?shot=1 chase + ring · 2 cockpit · 3 final approach · 4 debrief.
function applyShotScene(n) {
  // Screenshot scenes fill the viewport edge-to-edge so the capture is the game frame.
  document.getElementById('stage').style.padding = '0';
  document.getElementById('hint').style.display = 'none';
  canvas.style.width = '1280px';
  canvas.style.borderRadius = '0';
  canvas.style.boxShadow = 'none';
  document.body.style.background = '#87b7dd';
  const p = game.plane, m = game.mission;
  game.state = 'flying';
  if (n === 1) {
    Object.assign(p, { x: -380, z: 120, y: 308, heading: 0.23, pitch: 0.05, roll: -0.34, speed: 68, throttle: 0.72, fuel: 86, damage: 0, gearDown: false, flaps: false });
    m.leg = 0; m.score = 0; m.elapsed = 74;
    say(m, 1e9, 'Ring 1 ahead — thread the golden gate over Emberholm', 1e9);
    game.camera = 'chase';
  } else if (n === 2) {
    Object.assign(p, { x: 980, z: 2050, y: 392, heading: 0.57, pitch: 0.04, roll: 0.38, speed: 71, throttle: 0.78, fuel: 74, damage: 6, gearDown: false, flaps: false });
    m.leg = 1; m.ringsHit = 1; m.score = 400; m.elapsed = 168;
    game.camera = 'cockpit';
  } else if (n === 3) {
    Object.assign(p, { x: 14, z: 70, y: 104, heading: -0.02, pitch: -0.045, roll: 0.06, speed: 43, throttle: 0.34, fuel: 41, damage: 12, gearDown: true, flaps: true });
    m.leg = 7; m.ringsHit = 5; m.dropped = true; m.photographed = true; m.score = 2500; m.elapsed = 512;
    say(m, 1e9, 'Final approach — gear down, flaps out, PAPI two white two red', 1e9);
    game.camera = 'chase';
  } else if (n === 4) {
    Object.assign(p, { x: 4, z: 1010, y: RUNWAY.elevation + 2.2, heading: 0.01, pitch: 0.01, roll: 0, speed: 0, throttle: 0, fuel: 38, damage: 12, gearDown: true, flaps: true });
    m.leg = 7; m.ringsHit = 5; m.dropped = true; m.photographed = true; m.score = 2500; m.elapsed = 548;
    game.camera = 'chase';
    completeRun();
  }
  game.time = 12.5;
  drawScene(ctx, W, H, p, m, game.camera, game.time);
  if (game.state === 'debrief') {
    drawDebrief(ctx, W, H, m, p, game.result);
  } else {
    drawHud(ctx, W, H, p, m, game.camera, game.time);
  }
}

const shotParam = new URLSearchParams(location.search).get('shot');
if (shotParam) {
  applyShotScene(Number(shotParam));
} else {
  // Title attract mode starts south of the island, looking at the ring and strip.
  Object.assign(game.plane, { x: -650, z: -1150, y: 380, heading: 0.42, roll: 0.3, speed: 66 });
  requestAnimationFrame(frame);
}

// Exposed for automated play-testing in a headless browser.
window.__courier = { game, resetRun, RINGS };
