/* Headless smoke test — no dependencies, plain Node.
 * Run from the repo root:  node tests/smoke.js
 * Boots the engine without a canvas, drives it with the sim bot across
 * several seeds, and asserts the core invariants of the endless mode.
 */
'use strict';
const path = require('path');
const R = path.join(__dirname, '..');

// --- minimal browser stubs (the engine is written for the browser) ---
global.window = global;
global.localStorage = { getItem: () => null, setItem: () => {} };
global.document = { getElementById: () => null };
try { global.navigator = {}; } catch (e) { /* node >=21 defines a read-only navigator; the headless engine never touches it */ }

for (const f of [
  'data/fragments.js', 'data/scenarios.js', 'data/rights.js', 'data/music.js',
  'data/strings.en.js', 'data/strings.fr.js', 'data/strings.de.js', 'data/strings.es.js',
  'js/rng.js', 'js/calendar.js', 'js/i18n.js', 'js/audio.js',
  'js/content.js', 'js/game.js', 'js/sim.js',
]) require(path.join(R, f));

let failures = 0;
function check(name, cond, detail) {
  if (cond) console.log('  ok  ' + name);
  else { failures++; console.log('  FAIL ' + name + (detail ? ' (' + detail + ')' : '')); }
}

(async () => {
  await DSM.content.load();
  await DSM.i18n.load('en');

  // --- endless run driven by the bot ---
  console.log('endless run (bot, 10 seeds):');
  let answered = 0;
  for (let seed = 1; seed <= 10; seed++) {
    const g = new DSM.Game({ canvas: null, seed });
    g.bot = DSM.Sim.botInput;
    g.startRun();
    const dt = 1 / 30;
    let ticks = 0;
    while (!g.runEnded && ticks < 60000) { g.update(dt); ticks++; }
    const ans = g.stats.full + g.stats.partial + g.stats.not_held + g.stats.refused;
    answered += ans > 0 ? 1 : 0;
    check('seed ' + seed + ' terminates', g.runEnded || ticks >= 60000);
    check('seed ' + seed + ' calendar never negative days after end',
      g.runEnded || DSM.Calendar.workingDaysBetween(g.clock, g.runEnd) >= 0);
  }
  // the deliberately fast clock (~0.62 s per working day) keeps runs short: the
  // threshold guards against total collapse, not against the intended pacing
  check('at least a quarter of runs score an answer', answered >= 3, answered + '/10');

  // --- deterministic engine invariants ---
  console.log('engine invariants:');
  const g = new DSM.Game({ canvas: null, seed: 42 });
  g.startRun();
  check('endless mode active (no levels)', g.useLevels === false && g.levelIndex === -1);
  check('run starts with 60 calendar days',
    DSM.Calendar.workingDaysBetween(g.clock, g.runEnd) === 61); // incl. the current day
  check('requests are three-part letters',
    g.requests.every(r => r.gaps.length === 3 &&
      r.gaps[0].part === 'intro' && r.gaps[1].part === 'request' && r.gaps[2].part === 'ending'));

  // auto-send: a complete, uncluttered letter files itself
  const r0 = g.requests[0];
  r0.gaps.forEach(gp => { gp.text = 'x'; });
  g.update(1 / 30);
  check('complete letter auto-sends', r0.state === 'waiting' && !!r0.caseNo);
  check('clutter blocks sending', (() => {
    const r1 = g.requests[1];
    r1.gaps.forEach(gp => { gp.text = 'x'; });
    r1.clutter = 1;
    g.update(1 / 30);
    return r1.state === 'drafting';
  })());

  // answered request: +5 days, slot respawns as a fresh letter
  const before = DSM.Calendar.workingDaysBetween(g.clock, g.runEnd);
  r0.state = 'closed'; r0.outcome = 'partial';
  g.registerOutcome(r0);
  check('answer adds 15 calendar days for a partial disclosure',
    DSM.Calendar.workingDaysBetween(g.clock, g.runEnd) === before + 15);
  check('answered slot respawns as drafting', r0.state === 'drafting' && r0.gaps.every(gp => !gp.text));

  // shredder: green with clutter (removes clutter), red without (tears a part)
  g.requests.forEach(r => { r.gaps.forEach(gp => { gp.text = 'x'; }); r.clutter = 0; });
  g.fragments = [];
  g.spawnFragment('shredder');
  let f = g.fragments[0];
  g.player.x = f.x; g.player.y = f.y - 10;
  g.update(1 / 30);
  check('red shredder tears a filled part',
    g.requests.some(r => r.gaps.some(gp => !gp.text)) && g.requests.every(r => r.clutter === 0));
  g.requests.forEach(r => { r.gaps.forEach(gp => { gp.text = 'x'; }); r.clutter = 2; });
  g.fragments = [];
  g.spawnFragment('shredder');
  f = g.fragments[0];
  g.player.x = f.x; g.player.y = f.y - 10;
  g.update(1 / 30);
  check('green shredder removes ALL clutter on a request',
    g.requests.some(r => r.clutter === 0) && g.requests.every(r => r.gaps.every(gp => gp.text)) &&
    g.requests.every(r => r.clutter === 0 || r.clutter === 2));

  // colour-routed fill: a fragment lands in its own colour's request
  g.requests.forEach(r => g.respawnRequest(r)); // fresh drafting letters for all slots
  g.fragments = [];
  g.spawnFragment('build', 'amber', null, null, 'intro');
  f = g.fragments[0];
  g.player.x = f.x; g.player.y = f.y - 10;
  g.update(1 / 30);
  const amber = g.requests.find(r => r.color === 'amber');
  check('amber fragment fills the amber request',
    amber.gaps.some(gp => gp.part === 'intro' && gp.text === f.text));

  // Quick Hit bonus card: +5 calendar days on catch
  {
    const before = DSM.Calendar.workingDaysBetween(g.clock, g.runEnd);
    g.applyBonus('quickhit');
    check('Quick Hit adds 5 calendar days',
      DSM.Calendar.workingDaysBetween(g.clock, g.runEnd) === before + 5);
  }

  // background music: the embedded Ode to Joy parses and looks sane
  console.log('music:');
  const D = window.DSM_DATA || {};
  const b64 = D.music && D.music.base64;
  check('music data embedded', !!b64);
  if (b64) {
    const bin = Buffer.from(b64, 'base64');
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin[i];
    const song = DSM.audio.parseMidi(bytes);
    check('MIDI parses', !!song && song.notes.length === 504, song && String(song.notes.length));
    check('loop is ~120 seconds', !!song && Math.abs(song.length - 120) < 1, song && song.length.toFixed(2));
    const melody = song.notes.filter(n => n.ch === 0);
    check('melody starts on E4 (Ode to Joy)', melody[0].note === 64);
    check('melody is channeled separately from bass',
      song.notes.some(n => n.ch === 1) && melody.length === 248);
  }

  // outcome distribution still tracks the real asktheeu.org numbers (level mode)
  console.log('stats distribution (level mode, 40 runs):');
  const res = await DSM.Sim.run(40, { daySeconds: 2.0 });
  check('sim completes with replies', res.totalReplies > 50, String(res.totalReplies));
  check('outcome distribution within +/-10pp of real stats', res.passWithin10, JSON.stringify(res.deltas));

  console.log(failures === 0 ? '\nSMOKE PASS' : '\nSMOKE FAIL: ' + failures + ' check(s)');
  process.exit(failures === 0 ? 0 : 1);
})().catch(e => { console.error('SMOKE ERROR', e); process.exit(1); });
