// Synthesized sound, no audio files: a puttering prop engine whose note
// follows the throttle, wind that rises with airspeed, a chime for gates,
// a warning buzz for the stall, and a thump for arrivals of every quality.

export function createAudio() {
  let ctx = null;
  let engineOsc = null, engineGain = null, windSrc = null, windGain = null, windFilter = null;
  let muted = false;

  function ensure() {
    if (ctx) { if (ctx.state === 'suspended') ctx.resume(); return true; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return false;
    ctx = new AC();

    // Engine: two detuned saws through a lowpass, amplitude-chopped by a
    // square LFO so it putters like a small prop at idle.
    engineGain = ctx.createGain(); engineGain.gain.value = 0;
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 620;
    engineOsc = ctx.createOscillator(); engineOsc.type = 'sawtooth'; engineOsc.frequency.value = 62;
    const sub = ctx.createOscillator(); sub.type = 'square'; sub.frequency.value = 31;
    const subGain = ctx.createGain(); subGain.gain.value = 0.5;
    const chop = ctx.createOscillator(); chop.type = 'square'; chop.frequency.value = 13;
    const chopGain = ctx.createGain(); chopGain.gain.value = 0.35;
    const chopBase = ctx.createConstantSource(); chopBase.offset.value = 0.65;
    chop.connect(chopGain); chopGain.connect(engineGain.gain); chopBase.connect(engineGain.gain);
    engineOsc.connect(lp); sub.connect(subGain); subGain.connect(lp);
    lp.connect(engineGain); engineGain.connect(ctx.destination);
    engineOsc.start(); sub.start(); chop.start(); chopBase.start();
    engineOsc._sub = sub; engineOsc._chop = chop; engineOsc._lp = lp;

    // Wind: looped filtered noise.
    const len = ctx.sampleRate * 2;
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    let last = 0;
    for (let i = 0; i < len; i++) { const w = Math.random() * 2 - 1; last = (last + 0.02 * w) / 1.02; data[i] = last * 3.2; }
    windSrc = ctx.createBufferSource(); windSrc.buffer = buf; windSrc.loop = true;
    windFilter = ctx.createBiquadFilter(); windFilter.type = 'bandpass'; windFilter.frequency.value = 480; windFilter.Q.value = 0.6;
    windGain = ctx.createGain(); windGain.gain.value = 0;
    windSrc.connect(windFilter); windFilter.connect(windGain); windGain.connect(ctx.destination);
    windSrc.start();
    return true;
  }

  return {
    unlock() { ensure(); },
    setMuted(m) { muted = m; if (ctx && m) { engineGain.gain.value = 0; windGain.gain.value = 0; } },
    get muted() { return muted; },
    // Called each frame while flying.
    update({ throttle, speed, stalled, flying }) {
      if (!ctx || muted) return;
      const t = ctx.currentTime;
      const rpm = flying ? 0.25 + throttle * 0.75 : 0;
      engineOsc.frequency.setTargetAtTime(48 + rpm * 88, t, 0.08);
      engineOsc._sub.frequency.setTargetAtTime(24 + rpm * 44, t, 0.08);
      engineOsc._chop.frequency.setTargetAtTime(9 + rpm * 17, t, 0.08);
      engineOsc._lp.frequency.setTargetAtTime(420 + rpm * 900, t, 0.1);
      engineGain.gain.setTargetAtTime(flying ? 0.05 + throttle * 0.075 : 0, t, 0.12);
      windGain.gain.setTargetAtTime(flying ? Math.min(0.16, (speed / 95) ** 2 * 0.16) : 0, t, 0.15);
      windFilter.frequency.setTargetAtTime(340 + speed * 7 + (stalled ? 260 : 0), t, 0.1);
    },
    chime(good = true) {
      if (!ctx || muted) return;
      const t = ctx.currentTime;
      const notes = good ? [880, 1318] : [392, 311];
      notes.forEach((f, i) => {
        const o = ctx.createOscillator(); o.type = 'sine'; o.frequency.value = f;
        const g = ctx.createGain();
        g.gain.setValueAtTime(0.0001, t + i * 0.09);
        g.gain.exponentialRampToValueAtTime(0.14, t + i * 0.09 + 0.02);
        g.gain.exponentialRampToValueAtTime(0.0001, t + i * 0.09 + 0.5);
        o.connect(g); g.connect(ctx.destination);
        o.start(t + i * 0.09); o.stop(t + i * 0.09 + 0.55);
      });
    },
    thump(hard) {
      if (!ctx || muted) return;
      const t = ctx.currentTime;
      const o = ctx.createOscillator(); o.type = 'sine';
      o.frequency.setValueAtTime(hard ? 90 : 64, t);
      o.frequency.exponentialRampToValueAtTime(34, t + 0.28);
      const g = ctx.createGain();
      g.gain.setValueAtTime(hard ? 0.5 : 0.28, t);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.34);
      o.connect(g); g.connect(ctx.destination);
      o.start(t); o.stop(t + 0.4);
    },
    stallBuzz() {
      if (!ctx || muted) return;
      const t = ctx.currentTime;
      const o = ctx.createOscillator(); o.type = 'square'; o.frequency.value = 196;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.045, t);
      g.gain.setValueAtTime(0.045, t + 0.11);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.14);
      o.connect(g); g.connect(ctx.destination);
      o.start(t); o.stop(t + 0.16);
    },
  };
}
