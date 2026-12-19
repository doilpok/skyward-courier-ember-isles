// audio.js — all sound is synthesised with WebAudio: a puttering radial engine,
// wind over the wings, ring chimes, the parcel thump and the landing rumble.
// No audio files, no network. Starts on the first user gesture.

export function createAudio() {
  let ctx = null, engineOsc = null, engineGain = null, windGain = null, muted = false;

  function ensure() {
    if (ctx) { if (ctx.state === 'suspended') ctx.resume(); return true; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return false;
    ctx = new AC();

    // Engine: two detuned saws through a low-pass, pitch follows the throttle.
    engineGain = ctx.createGain(); engineGain.gain.value = 0;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass'; filter.frequency.value = 520; filter.Q.value = 2;
    engineOsc = ctx.createOscillator(); engineOsc.type = 'sawtooth'; engineOsc.frequency.value = 62;
    const sub = ctx.createOscillator(); sub.type = 'square'; sub.frequency.value = 31;
    const subGain = ctx.createGain(); subGain.gain.value = 0.5;
    engineOsc.connect(filter); sub.connect(subGain); subGain.connect(filter);
    filter.connect(engineGain); engineGain.connect(ctx.destination);
    engineOsc.start(); sub.start();

    // Wind: filtered noise whose level follows airspeed.
    const len = ctx.sampleRate * 2;
    const buffer = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    const noise = ctx.createBufferSource(); noise.buffer = buffer; noise.loop = true;
    const band = ctx.createBiquadFilter(); band.type = 'bandpass'; band.frequency.value = 900; band.Q.value = 0.6;
    windGain = ctx.createGain(); windGain.gain.value = 0;
    noise.connect(band); band.connect(windGain); windGain.connect(ctx.destination);
    noise.start();
    return true;
  }

  function tone(freq, dur, type = 'sine', vol = 0.16, when = 0, slideTo = null) {
    if (!ctx || muted) return;
    const t = ctx.currentTime + when;
    const osc = ctx.createOscillator(); osc.type = type; osc.frequency.setValueAtTime(freq, t);
    if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(vol, t + 0.015);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    osc.connect(g); g.connect(ctx.destination);
    osc.start(t); osc.stop(t + dur + 0.05);
  }

  return {
    unlock() { ensure(); },
    setMuted(m) { muted = m; if (engineGain) engineGain.gain.value = 0; if (windGain) windGain.gain.value = 0; },
    get muted() { return muted; },
    // Continuous engine + wind bed, called every frame while flying.
    update(throttle, speed, running) {
      if (!ctx) return;
      const t = ctx.currentTime;
      const on = running && !muted;
      engineGain.gain.setTargetAtTime(on ? 0.028 + throttle * 0.075 : 0, t, 0.12);
      engineOsc.frequency.setTargetAtTime(52 + throttle * 88, t, 0.1);
      windGain.gain.setTargetAtTime(on ? Math.min(0.09, speed / 1400) : 0, t, 0.2);
    },
    chime() { tone(880, 0.5, 'sine', 0.18); tone(1318, 0.7, 'sine', 0.14, 0.09); },
    drop() { tone(420, 0.55, 'sine', 0.15, 0, 140); tone(196, 0.4, 'triangle', 0.2, 0.42); },
    shutter() { tone(2400, 0.06, 'square', 0.07); tone(1800, 0.08, 'square', 0.06, 0.09); },
    thud(hard) { tone(hard ? 70 : 95, 0.5, 'sine', 0.3, 0, 38); },
    scrape() { tone(300, 0.35, 'sawtooth', 0.08, 0, 120); },
    fanfare() { [523, 659, 784, 1046].forEach((f, i) => tone(f, 0.65, 'triangle', 0.16, i * 0.14)); },
    click() { tone(660, 0.08, 'triangle', 0.1); },
  };
}
