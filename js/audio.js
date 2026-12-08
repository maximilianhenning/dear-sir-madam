/* Tiny chiptune blips via WebAudio. Each request colour has its own pitch.
 * Guarded so headless/test environments without audio simply skip. */
window.DSM = window.DSM || {};

DSM.audio = (function () {
  let ctx = null;
  let enabled = true;
  const PITCH = { blue: 520, amber: 620, magenta: 740, junk: 140, bonus: 880, refusal: 90, shredder: 190 };
  function ensure() {
    if (ctx || !enabled) return;
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (AC) ctx = new AC();
    } catch (e) { enabled = false; }
  }
  function blip(freq, dur, type, vol) {
    if (!ctx) return;
    try {
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.type = type || 'square';
      o.frequency.value = freq;
      g.gain.setValueAtTime(vol || 0.05, ctx.currentTime);
      g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + (dur || 0.08));
      o.connect(g); g.connect(ctx.destination);
      o.start(); o.stop(ctx.currentTime + (dur || 0.08));
    } catch (e) { /* ignore */ }
  }
  return {
    unlock() { ensure(); if (ctx && ctx.state === 'suspended') ctx.resume().catch(() => {}); },
    play(name) { if (!ctx) return; const f = PITCH[name] || 440; blip(f, name === 'refusal' ? 0.3 : 0.08, name === 'junk' || name === 'refusal' || name === 'shredder' ? 'sawtooth' : 'square'); },
    jingle() { if (!ctx) return; [523, 659, 784, 1047].forEach((f, i) => setTimeout(() => blip(f, 0.12, 'square', 0.06), i * 90)); },
    setEnabled(v) { enabled = v; },
  };
})();
