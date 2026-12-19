// input.js — keyboard and mouse flight controls.
//   W / ↑ climb        S / ↓ descend      A D / ← → bank and turn
//   Shift / R throttle up    Ctrl / F... (no: F is flaps) — see below
//   Shift throttle up · Ctrl throttle down · mouse wheel trims throttle
//   Mouse position steers gently · Space air-brake · F flaps · G gear
//   X drop parcel · C camera · P pause · M mute · Enter start / restart

export function createInput(canvas) {
  const keys = new Set();
  const state = {
    mouseX: 0, mouseY: 0, mouseSeen: false, wheel: 0,
    pressed: new Set(), // one-frame action keys, drained by the game loop
  };

  addEventListener('keydown', (e) => {
    const k = e.key.toLowerCase();
    if (['arrowup', 'arrowdown', 'arrowleft', 'arrowright', ' '].includes(k)) e.preventDefault();
    if (!e.repeat) state.pressed.add(k);
    keys.add(k);
  });
  addEventListener('keyup', (e) => keys.delete(e.key.toLowerCase()));
  addEventListener('blur', () => keys.clear());

  canvas.addEventListener('pointermove', (e) => {
    const r = canvas.getBoundingClientRect();
    state.mouseX = ((e.clientX - r.left) / r.width) * 2 - 1;
    state.mouseY = ((e.clientY - r.top) / r.height) * 2 - 1;
    state.mouseSeen = true;
  });
  canvas.addEventListener('pointerdown', () => { state.pressed.add('click'); canvas.focus?.(); });
  canvas.addEventListener('wheel', (e) => {
    e.preventDefault();
    state.wheel += e.deltaY < 0 ? 0.06 : -0.06;
  }, { passive: false });

  const held = (...names) => names.some((n) => keys.has(n));

  return {
    // Continuous pilot intent for the flight model.
    controls() {
      let pitch = 0, roll = 0;
      if (held('w', 'arrowup')) pitch += 1;
      if (held('s', 'arrowdown')) pitch -= 1;
      if (held('a', 'arrowleft')) roll -= 1;
      if (held('d', 'arrowright')) roll += 1;
      if (pitch === 0 && roll === 0 && state.mouseSeen) {
        // Mouse steering: offset from centre is the stick deflection, with a dead zone.
        const dead = (v) => (Math.abs(v) < 0.09 ? 0 : (v - Math.sign(v) * 0.09) / 0.91);
        roll = Math.max(-1, Math.min(1, dead(state.mouseX) * 1.15));
        pitch = Math.max(-1, Math.min(1, -dead(state.mouseY) * 0.9));
      }
      let throttleDelta = state.wheel * 2.2;
      state.wheel = 0;
      if (held('shift', 'r')) throttleDelta += 0.55;
      if (held('control', 'v')) throttleDelta -= 0.55;
      return { pitch, roll, throttleDelta, brake: held(' ') ? 1 : 0 };
    },
    // Drain one-frame actions (keys pressed since the last frame).
    takePressed() {
      const out = state.pressed;
      state.pressed = new Set();
      return out;
    },
  };
}
