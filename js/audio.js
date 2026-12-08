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
  /* ---------- background music: Ode to Joy (embedded MIDI) ----------
   * The Standard MIDI File lives in data/music.js (base64, mirrored in
   * audio/odetojoy.mid) so playback also works from file://. A tiny parser
   * reads the SMF and a WebAudio synth schedules chiptune notes in a loop. */
  function readVLQ(b, p) {
    let v = 0, s = 0x80;
    while (s & 0x80) { s = b[p++]; v = (v << 7) | (s & 0x7f); }
    return [v, p];
  }

  // minimal SMF reader -> { notes: [{t, dur, note, vel, ch}], length }
  function parseMidi(bytes) {
    let p = 0;
    const str4 = () => { const s = String.fromCharCode(bytes[p], bytes[p+1], bytes[p+2], bytes[p+3]); p += 4; return s; };
    const u32 = () => { const v = (bytes[p] << 24) | (bytes[p+1] << 16) | (bytes[p+2] << 8) | bytes[p+3]; p += 4; return v >>> 0; };
    const u16 = () => { const v = (bytes[p] << 8) | bytes[p+1]; p += 2; return v; };
    if (str4() !== 'MThd') return null;
    u32(); u16(); // header length, format (unused)
    const ntrk = u16(), ppq = u16() || 480;
    let tempo = 500000;
    const notes = [];
    for (let tr = 0; tr < ntrk; tr++) {
      if (str4() !== 'MTrk') break;
      const len = u32(), end = p + len;
      let tick = 0, run = 0;
      const open = {};
      const sec = t => t * tempo / 1e6 / ppq;
      while (p < end) {
        let d; [d, p] = readVLQ(bytes, p); tick += d;
        let st = bytes[p];
        if (st & 0x80) { p++; run = st; } else { st = run; }
        if (st === 0xff) {
          const type = bytes[p++]; let l; [l, p] = readVLQ(bytes, p);
          if (type === 0x51 && l === 3) tempo = (bytes[p] << 16) | (bytes[p+1] << 8) | bytes[p+2];
          p += l;
        } else if (st === 0xf0 || st === 0xf7) {
          let l; [l, p] = readVLQ(bytes, p); p += l;
        } else {
          const ch = st & 0x0f, cmd = st & 0xf0, note = bytes[p], vel = bytes[p+1];
          const key = ch * 128 + note;
          if (cmd === 0x90 && vel > 0) { open[key] = { tick, vel }; p += 2; }
          else if (cmd === 0x80 || cmd === 0x90) {
            const o = open[key];
            if (o !== undefined) {
              notes.push({ t: sec(o.tick), dur: sec(tick - o.tick), note, vel: o.vel, ch });
              delete open[key];
            }
            p += 2;
          }
          else p += (cmd === 0xc0 || cmd === 0xd0) ? 1 : 2;
        }
      }
      p = end;
    }
    notes.sort((a, b) => a.t - b.t);
    const length = notes.reduce((m, n) => Math.max(m, n.t + n.dur), 0);
    return { notes, length };
  }

  function decodeMusic() {
    const D = window.DSM_DATA || {};
    const b64 = D.music && D.music.base64;
    if (!b64) return null;
    try {
      const bin = atob(b64);
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      return parseMidi(bytes);
    } catch (e) { return null; }
  }

  let musicData = null, musicNodes = [], musicTimer = null, musicGen = 0;
  let musicOn = false;
  try { musicOn = localStorage.getItem('dsm_music') !== '0'; } catch (e) { musicOn = true; }

  function scheduleMusic() {
    if (!ctx || !musicOn || !musicData) return;
    musicNodes = [];
    const gen = ++musicGen;
    const t0 = ctx.currentTime + 0.08;
    for (const n of musicData.notes) {
      try {
        const osc = ctx.createOscillator(), g = ctx.createGain();
        osc.type = n.ch === 0 ? 'square' : 'triangle';
        osc.frequency.value = 440 * Math.pow(2, (n.note - 69) / 12);
        const v = (n.ch === 0 ? 0.035 : 0.05) * (n.vel / 127);
        const at = t0 + n.t;
        g.gain.setValueAtTime(0, at);
        g.gain.linearRampToValueAtTime(v, at + 0.02);
        g.gain.exponentialRampToValueAtTime(0.0001, at + n.dur);
        osc.connect(g); g.connect(ctx.destination);
        osc.start(at); osc.stop(at + n.dur + 0.05);
        musicNodes.push(osc);
      } catch (e) { /* ignore */ }
    }
    musicTimer = setTimeout(() => { if (gen === musicGen) scheduleMusic(); }, (musicData.length + 0.1) * 1000);
  }

  function stopMusic() {
    musicGen++;
    clearTimeout(musicTimer);
    for (const o of musicNodes) { try { o.stop(); o.disconnect(); } catch (e) { /* ignore */ } }
    musicNodes = [];
  }

  function startMusic() {
    if (!musicData) musicData = decodeMusic();
    if (ctx && musicOn && musicData && !musicTimer) scheduleMusic();
  }

  return {
    unlock() { ensure(); if (ctx && ctx.state === 'suspended') ctx.resume().catch(() => {}); startMusic(); },
    play(name) { if (!ctx) return; const f = PITCH[name] || 440; blip(f, name === 'refusal' ? 0.3 : 0.08, name === 'junk' || name === 'refusal' || name === 'shredder' ? 'sawtooth' : 'square'); },
    jingle() { if (!ctx) return; [523, 659, 784, 1047].forEach((f, i) => setTimeout(() => blip(f, 0.12, 'square', 0.06), i * 90)); },
    setEnabled(v) { enabled = v; },
    musicEnabled() { return musicOn; },
    setMusic(v) {
      musicOn = !!v;
      try { localStorage.setItem('dsm_music', musicOn ? '1' : '0'); } catch (e) { /* ignore */ }
      if (musicOn) { ensure(); startMusic(); } else stopMusic();
    },
    parseMidi, // exposed for tests
  };
})();
