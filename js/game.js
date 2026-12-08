/* Dear Sir/Madam — core engine.
 * Fixed-timestep loop, seeded RNG, canvas playfield + DOM HUD.
 * Runs headless (canvas=null) for the simulation mode.
 */
window.DSM = window.DSM || {};

// A request letter is built from three kinds of parts, each with its own block symbol.
DSM.PARTS = {
  intro:    { sym: '\u25a0' }, // square
  request:  { sym: '\u25cf' }, // circle
  ending:  { sym: '\u2605' },  // star
};

DSM.Game = class Game {
  constructor(opts) {
    opts = opts || {};
    this.W = 960; this.H = 540;
    this.canvas = opts.canvas || null;
    this.headless = !opts.canvas;
    this.ctx = this.canvas ? this.canvas.getContext('2d') : null;
    this.seed = (opts.seed >>> 0) || ((Math.random() * 0xffffffff) >>> 0);
    this.rng = new DSM.RNG(this.seed);
    // 1 working day = 480 game-minutes (9:00–17:00). daySeconds = real seconds per working day.
    // A week is 5 working days; the day is stretched so a week still lasts ~84 real seconds.
    this.daySeconds = opts.daySeconds || 5.6 / 9; // ~0.62 real seconds per working day
    this.CAL_DAYS = 5;         // working days added per answered request
    this.CAL_START_DAYS = 60;  // days on the calendar at run start
    this.slowMul = opts.slow ? 0.75 : 1.0;
    this.reducedMotion = !!opts.reducedMotion;
    // Level/scenario progression is switched off for now; flip to true to restore it.
    this.useLevels = false;
    this.bot = null; // optional bot policy: fn(game) -> input
    this.onEvent = opts.onEvent || null; // hook for sim/tests

    this.input = { left: false, right: false, jump: false };
    this.screen = 'title';
    this.resetRunState();
  }

  resetRunState() {
    const S = DSM.content.scenarios;
    this.levelIndex = 0;
    this.time = 0;                 // seconds since level start (spawner clock)
    this.clock = new Date(S.storyStart); // working-day calendar clock
    this.storyStart = new Date(S.storyStart);
    this.storyDeadline = DSM.Calendar.addWorkingDays(this.storyStart, S.storyDeadlineWd);
    this.runEnd = null;            // endless mode: deadline of the single countdown calendar
    this.speedMul = 1.0;
    this.completedCycles = 0;
    this.fragments = [];
    this.particles = [];
    this.spawnTimer = 1.0;
    this.wind = 0;
    this.player = { x: this.W / 2, y: this.H - 60 - 40, vx: 0, vy: 0, w: 26, h: 40, onGround: true, jumps: 0, maxJumps: 1, face: 1 };
    this.activeSlot = 0; // last-touched request slot (cosmetic: scarf colour, HUD highlight)
    this.requests = [];
    this.stats = { sent: 0, full: 0, partial: 0, refused: 0, not_held: 0, confirmFiled: 0, words: 0, scoopBest: 0 };
    this.combo = 0;
    this.unlocks = new Set(JSON.parse(localStorage.getItem('dsm_unlocks') || '[]'));
    this.ombudsmanUsed = false;
    this.postalCards = 0;
    this.levelDone = false;
    this.runEnded = false;
    this.endPublished = false;
    this.tutorialScript = null;
    this.tutorialT = 0;
    this.outcomeFlash = null; // outcome seal shown on a slot after a reply
    this._auraUntil = 0;      // double-jump unlock aura (drawn on the player)
  }

  /* ---------------- run / level flow ---------------- */

  startRun() {
    this.resetRunState();
    if (this.useLevels) this.startLevel(0);
    else this.startEndless();
  }

  // every request is a three-part letter: intro, request body, ending
  mkGaps(n) {
    return [{ part: 'intro', text: null }]
      .concat(Array.from({ length: n }, () => ({ part: 'request', text: null })))
      .concat([{ part: 'ending', text: null }]);
  }

  startLevel(i) {
    this.levelIndex = i;
    const lvl = DSM.content.scenarios.levels[i];
    this.level = lvl;
    this.time = 0;
    this.fragments = [];
    this.levelDone = false;
    this.ombudsmanUsed = false;
    this.player.x = this.W / 2; this.player.vx = 0; this.player.vy = 0;
    this.player.y = this.H - 100; this.player.jumps = 0; this.player.maxJumps = this.stats.sent > 0 ? 2 : 1;
    // build the three request slots
    const colors = ['blue', 'amber', 'magenta'];
    this.requests = colors.map((c, idx) => ({
      slot: idx, color: c, gaps: [], clutter: 0, state: 'drafting',
      caseNo: null, sentClock: null, deadline: null, pausedUntil: null,
      events: [], outcome: null, confirmDeadline: null, clarDeadline: null,
      addrDeadline: null, holdingUntil: null, holdUntil: null, rerolled: false,
      name: DSM.COLORS[c].name,
    }));
    // the scenario's primary request sits in its colour slot
    const primary = this.requests[colors.indexOf(lvl.color)];
    primary.gaps = this.mkGaps(lvl.gaps);
    primary.primary = true;
    // the other two slots get smaller side requests (1–2 body gaps) for score
    this.requests.forEach(r => {
      if (!r.primary) r.gaps = this.mkGaps(this.levelIndex === 0 ? 1 : 2);
    });
    this.activeSlot = colors.indexOf(lvl.color);
    if (!this.headless && document.getElementById('slots')) this.buildSlots();
    this.spawnTimer = 0.8;
    if (lvl.scripted) {
      // tutorial choreography: teach the three parts → dodge → complete
      this.tutorialScript = [
        { t: 1.0, type: 'build', color: 'blue', part: 'intro' },
        { t: 2.6, type: 'junk' },
        { t: 4.2, type: 'build', color: 'blue', part: 'request' },
        { t: 6.0, type: 'bonus', id: 'postal' },
        { t: 7.5, type: 'build', color: 'blue', part: 'request' },
        { t: 9.5, type: 'junk' },
      ];
      this.tutorialT = 0;
    } else {
      this.tutorialScript = null;
    }
    this.screen = 'play';
    if (!this.headless) { this.showIntro(lvl); }
    if (this.onEvent) this.onEvent({ type: 'level', level: i });
  }

  /* Endless mode (default): no levels — keep completing requests until the
   * calendar stack runs out. Every closed request adds a new 7-working-day
   * calendar to the top-right stack and ramps the difficulty slightly.
   */
  startEndless() {
    const cfg = DSM.content.scenarios.endless;
    this.level = cfg;
    this.levelIndex = -1;
    this.time = 0;
    this.fragments = [];
    this.levelDone = false;
    this.ombudsmanUsed = false;
    this.player.x = this.W / 2; this.player.vx = 0; this.player.vy = 0;
    this.player.y = this.H - 100; this.player.jumps = 0; this.player.maxJumps = this.stats.sent > 0 ? 2 : 1;
    const colors = ['blue', 'amber', 'magenta'];
    this.requests = colors.map((c, idx) => ({
      slot: idx, color: c, gaps: this.mkGaps(1), clutter: 0, state: 'drafting',
      caseNo: null, sentClock: null, deadline: null, pausedUntil: null,
      events: [], outcome: null, confirmDeadline: null, clarDeadline: null,
      addrDeadline: null, holdingUntil: null, holdUntil: null, rerolled: false,
      name: DSM.COLORS[c].name,
    }));
    this.runEnd = DSM.Calendar.addWorkingDays(this.clock, this.CAL_START_DAYS);
    this.activeSlot = 0;
    this.tutorialScript = null;
    if (!this.headless && document.getElementById('slots')) this.buildSlots();
    this.spawnTimer = 0.8;
    this.screen = 'play';
    if (this.onEvent) this.onEvent({ type: 'level', level: -1 });
  }

  // answered request: days are added to the calendar, weighted by how good the answer was
  addCalendar(days) {
    if (!this.runEnd) return; // the countdown calendar only exists in endless mode
    days = days || this.CAL_DAYS;
    this.runEnd = DSM.Calendar.addWorkingDays(this.runEnd, days);
    if (!this.headless) {
      const box = document.getElementById('clockbox');
      if (box) {
        const el = document.createElement('div');
        el.className = 'floatd';
        el.textContent = '+' + days + 'd';
        box.appendChild(el);
        setTimeout(() => el.remove(), 1100);
      }
    }
  }

  // endless mode: a closed slot immediately becomes a fresh letter to draft
  respawnRequest(r) {
    r.state = 'drafting'; r.clutter = 0; r.caseNo = null; r.outcome = null;
    r.sentClock = null; r.deadline = null; r.pausedUntil = null;
    r.events = []; r.confirmDeadline = null; r.clarDeadline = null;
    r.addrDeadline = null; r.holdingUntil = null; r.holdUntil = null; r.rerolled = false;
    r.pauseReason = null; r._fx = null;
    r.gaps = this.mkGaps(1); // three-part letter: intro, request, ending
  }

  primaryRequest() { return this.requests.find(r => r.primary) || this.requests[0]; }
  activeRequest() { return this.requests[this.activeSlot]; }

  /* ---------------- main update (fixed dt) ---------------- */

  update(dt) {
    if (this.screen !== 'play' || this.runEnded) return;
    dt *= this.slowMul;
    this.time += dt;

    // bot policy supplies input
    if (this.bot) {
      const bi = this.bot(this) || {};
      Object.assign(this.input, bi);
    }

    // advance the working-day calendar clock (weekends/holidays don't count)
    const gameMinPerSec = 480 / this.daySeconds;
    this.clock = DSM.Calendar.tick(this.clock, dt * gameMinPerSec);

    // time limit: level mode uses the story deadline, endless mode the calendar stack
    const runDeadline = this.useLevels ? this.storyDeadline : this.runEnd;
    if (this.clock >= runDeadline && !this.runEnded) {
      this.endRun(this.useLevels ? false : (this.stats.full + this.stats.partial >= 3));
      return;
    }

    this.updatePlayer(dt);
    this.spawnFragments(dt);
    this.updateFragments(dt);
    this.updateRequests(dt);
    this.checkLevelDone();
    this.updateParticles(dt);

    // consume one-shot inputs
    this.input.jump = false;
  }

  updatePlayer(dt) {
    const p = this.player;
    const SPEED = 340;
    const ACC = 2600, FRIC = 2200;
    if (this.input.left) { p.vx -= ACC * dt; p.face = -1; }
    if (this.input.right) { p.vx += ACC * dt; p.face = 1; }
    if (!this.input.left && !this.input.right) {
      const f = FRIC * dt;
      p.vx = Math.abs(p.vx) <= f ? 0 : p.vx - Math.sign(p.vx) * f;
    }
    p.vx = Math.max(-SPEED, Math.min(SPEED, p.vx));
    p.x += p.vx * dt;
    p.x = Math.max(10, Math.min(this.W - 10 - p.w, p.x));

    if (this.input.jump) {
      if (p.onGround) { p.vy = -780; p.onGround = false; p.jumps = 1; }
      else if (p.jumps < p.maxJumps) { p.vy = -680; p.jumps++; }
    }
    p.vy += 2200 * dt;
    p.y += p.vy * dt;
    const ground = this.H - 60 - p.h;
    if (p.y >= ground) { p.y = ground; p.vy = 0; p.onGround = true; p.jumps = 0; }
  }

  /* ---------------- fragments ---------------- */

  levelSpeed() { return this.level.baseSpeed * this.speedMul; }

  spawnFragments(dt) {
    // tutorial scripted spawns
    if (this.tutorialScript) {
      this.tutorialT += dt;
      while (this.tutorialScript.length && this.tutorialScript[0].t <= this.tutorialT) {
        const s = this.tutorialScript.shift();
        this.spawnFragment(s.type, s.color, s.id, null, s.part);
      }
    }
    this.spawnTimer -= dt;
    if (this.spawnTimer <= 0) {
      const density = this.level.density * (1 + 0.15 * this.completedCycles);
      this.spawnTimer = Math.max(0.35, 1.5 / density) * this.rng.range(0.7, 1.3);
      // stuck requests keep getting fresh copies of the fragment that unsticks them
      const clar = this.requests.find(r => r.state === 'clarification');
      const app = this.requests.find(r => r.state === 'confirmatory');
      const addr = this.requests.find(r => r.addrDeadline);
      if (clar && this.rng.chance(0.6)) {
        this.spawnFragment('clarify', clar.color, null, 0.8);
      } else if (app && this.rng.chance(0.6)) {
        this.spawnFragment('appeal', app.color, null, 0.7);
      } else if (addr && this.rng.chance(0.35)) {
        this.spawnFragment('bonus', null, 'postal');
      } else {
      const roll = this.rng.next();
      if (roll < 0.55) {
        // build fragment: mostly primary colour, some of the others
        let color, part = null;
        const anyDrafting = this.requests.some(r => r.state === 'drafting' && r.gaps.some(g => !g.text));
        if (!this.useLevels && anyDrafting && this.rng.chance(0.75)) {
          // endless mode: mostly spawn exactly what the closest-to-done letter still needs
          const drafting = this.requests.filter(r => r.state === 'drafting' && r.gaps.some(g => !g.text));
          const focus = drafting.sort((a, b) => a.gaps.filter(g => !g.text).length - b.gaps.filter(g => !g.text).length)[0];
          const missing = focus.gaps.filter(g => !g.text);
          const pick = this.rng.pick(missing);
          color = focus.color; part = pick.part;
        } else if (this.level.allColors) color = this.rng.pick(['blue', 'amber', 'magenta']);
        else color = this.rng.chance(0.6) ? this.level.color : this.rng.pick(['blue', 'amber', 'magenta'].filter(c => c !== this.level.color));
        this.spawnFragment('build', color, null, null, part);
      } else if (roll < 0.73) {
        // while requests carry clutter, some junk turns into green shredders (self-balancing)
        if (this.requests.some(r => r.clutter > 0) && this.rng.chance(0.4)) this.spawnFragment('shredder');
        else this.spawnFragment('junk');
      } else if (roll < 0.87) {
        // an open address demand biases the spawn towards the Postal Address Card;
        // Quick Hit stays rare (a third of an even split with the postal card)
        const forced = this.requests.some(r => r.addrDeadline) && this.rng.chance(0.5);
        const id = forced ? 'postal' : (this.rng.chance(1 / 6) ? 'quickhit' : 'postal');
        this.spawnFragment('bonus', null, id);
      } else if (roll < 0.92) {
        this.spawnFragment('refusal');
      } else {
        this.spawnFragment('shredder'); // green while any request carries clutter
      }
      }
    }
    // wind gusts from level 4 (printer-jet currents); endless mode ramps with completed requests
    if (this.levelIndex >= 3 || (this.levelIndex < 0 && this.completedCycles >= 3)) this.wind = Math.sin(this.time * 0.7) * 40 + Math.sin(this.time * 2.3) * 15;
    else this.wind = 0;
  }

  spawnFragment(type, color, bonusId, spdMul, part) {
    const F = DSM.content.fragments;
    let text = '', w = 120, h = 34, id = null;
    if (type === 'build') {
      // every falling request fragment belongs to one letter part: intro, request or ending
      if (!part) {
        const roll = this.rng.next();
        part = roll < 0.25 ? 'intro' : roll < 0.75 ? 'request' : 'ending';
      }
      const pool = part === 'intro' ? F.intro[color] : part === 'ending' ? F.ending[color] : F.build[color];
      const item = this.rng.pick(pool);
      text = item.text; id = item.id;
      w = Math.min(230, 60 + text.length * 2.6); h = 30 + Math.ceil(text.length / 34) * 9;
    } else if (type === 'junk') {
      const item = this.rng.pick(F.junk);
      text = item.text; id = item.id; w = Math.min(200, 60 + text.length * 2.6); h = 30;
    } else if (type === 'bonus') {
      const item = bonusId ? F.bonus.find(b => b.id === bonusId) : this.rng.pick(F.bonus);
      id = item.id; text = item.name; w = 120; h = 34;
    } else if (type === 'refusal') {
      text = F.refusalText; w = 110; h = 30;
    } else if (type === 'shredder') {
      text = '✂ SHREDDER'; w = 120; h = 34;
    } else if (type === 'clarify') {
      text = '? ' + (DSM.i18n.t('t_clarification').slice(0, 40)); w = 130; h = 34;
    } else if (type === 'appeal') {
      text = '⚖ ' + 'Confirmatory application — Art. 8'; w = 150; h = 34;
    }
    const vy = this.levelSpeed() * (spdMul || 1) * this.rng.range(0.9, 1.15);
    // 'rerouted' mid-fall colour switches disabled: a block's colour never changes
    // const canSwitch = (this.levelIndex >= 2 || (this.levelIndex < 0 && this.completedCycles >= 2)) && type === 'build' && this.rng.chance(0.3);
    const canSwitch = false;
    this.fragments.push({
      type, color: color || null, id, text, w, h,
      x: this.rng.range(30, this.W - 30 - w),
      y: -h - 10,
      vy, drift: this.rng.range(-12, 12),
      rot: type === 'junk' ? this.rng.range(-0.3, 0.3) : 0,
      switchColor: canSwitch ? this.rng.pick(['blue', 'amber', 'magenta'].filter(c => c !== color)) : null,
      part: type === 'build' ? part : null,
      partSym: type === 'build' ? DSM.PARTS[part].sym : type === 'clarify' ? '?' : type === 'appeal' ? '\u2696' : null,
      dead: false,
    });
  }

  updateFragments(dt) {
    const p = this.player;
    for (const f of this.fragments) {
      f.y += f.vy * dt;
      f.x += (f.drift + this.wind) * dt;
      // if (f.switchColor && f.y > this.H * 0.45) { f.color = f.switchColor; f.switchColor = null; } // "rerouted mid-fall"
      if (f.x < 5 || f.x > this.W - 5 - f.w) f.drift *= -1;
      // collision with player
      if (!f.dead &&
          p.x < f.x + f.w && p.x + p.w > f.x &&
          p.y < f.y + f.h && p.y + p.h > f.y) {
        this.collide(f);
      }
      if (f.y > this.H + 20) f.dead = true;
    }
    this.fragments = this.fragments.filter(f => !f.dead);
  }

  // a shredder block is helpful (green) while any request carries clutter
  shredderHelpful() {
    return this.requests.some(r => r.clutter > 0);
  }

  collide(f) {
    if (f.type === 'bonus') {
      f.dead = true;
      this.applyBonus(f.id);
      DSM.audio.play('bonus');
      return;
    }
    if (f.type === 'clarify') {
      f.dead = true;
      const r = this.requests.find(r => r.state === 'clarification' && r.color === f.color) ||
                this.requests.find(r => r.state === 'clarification');
      if (r) { r.state = 'waiting'; r.clarDeadline = null; r.holdUntil = null; }
      return;
    }
    if (f.type === 'appeal') {
      f.dead = true;
      const r = this.requests.find(r => r.state === 'confirmatory');
      if (r) this.lodgeConfirmatory(r);
      return;
    }
    if (f.type === 'refusal') {
      f.dead = true;
      this.unlock('art4');
      const waiting = this.requests.find(r => r.state === 'waiting' || r.state === 'clarification');
      if (waiting) {
        // immediate Art. 4 exception event: clock pauses 5 working days
        waiting.pausedUntil = DSM.Calendar.addWorkingDays(this.clock, 5);
        waiting.pauseReason = 'art4';
        waiting.deadline = DSM.Calendar.addWorkingDays(waiting.deadline, 5);
        waiting.holdUntil = waiting.pausedUntil;
        this.toast('⚖ ' + DSM.i18n.t('t_refused').replace('{reason}', 'Art. 4 exception'));
      } else {
        const r = this.draftingTarget(f.color);
        if (r) { r.clutter++; r._fx = { type: 'bad', until: this.time + 0.6 }; }
      }
      DSM.audio.play('refusal');
      this.combo = 0;
      return;
    }
    // build fragments fill the request of their own colour — no manual switching
    if (f.type === 'build') {
      const r = this.requests.find(r => r.color === f.color);
      if (r && r.state === 'drafting') {
        const gap = r.gaps.find(g => !g.text && g.part === f.part);
        if (gap) {
          gap.text = f.text;
          f.dead = true;
          this.activeSlot = r.slot;
          this.combo++;
          this.stats.words += f.text.split(/\s+/).length * 3;
          if (this.combo % 5 === 0) this.stats.scoopBest = Math.max(this.stats.scoopBest, this.combo);
          DSM.audio.play(r.color);
          return;
        }
        // that colour doesn't need this part: clutter on its own request
        f.dead = true;
        r.clutter++;
        r._fx = { type: 'bad', until: this.time + 0.6 };
        this.combo = 0;
        DSM.audio.play('junk');
        return;
      }
      // request already sent or closed: fragment is consumed harmlessly
      f.dead = true;
      return;
    }
    if (f.type === 'shredder') {
      f.dead = true;
      if (this.shredderHelpful()) {
        // green: shreds ALL clutter out of one request
        const cluttered = this.requests.filter(r => r.clutter > 0);
        const r = this.rng.pick(cluttered);
        r.clutter = 0;
        r._fx = { type: 'good', until: this.time + 0.6 };
        DSM.audio.play('shredder');
      } else {
        // red: tears a random filled part out of a drafting request
        const filled = this.requests.filter(r => r.state === 'drafting' && r.gaps.some(g => g.text));
        if (filled.length) {
          const r = this.rng.pick(filled);
          const g = this.rng.pick(r.gaps.filter(g => g.text));
          g.text = null;
          r._fx = { type: 'bad', until: this.time + 0.6 };
          this.combo = 0;
        }
        DSM.audio.play('shredder');
      }
      return;
    }
    // junk: clutter on the last-touched drafting request
    f.dead = true;
    const jt = this.requests.find(r => r.slot === this.activeSlot && r.state === 'drafting') ||
              this.requests.find(r => r.state === 'drafting');
    if (jt) { jt.clutter++; jt._fx = { type: 'bad', until: this.time + 0.6 }; }
    this.combo = 0;
    DSM.audio.play('junk');
  }

  // which drafting request takes clutter (the fragment's colour first, else last-touched)
  draftingTarget(color) {
    return this.requests.find(r => r.color === color && r.state === 'drafting') ||
           this.requests.find(r => r.slot === this.activeSlot && r.state === 'drafting') ||
           this.requests.find(r => r.state === 'drafting');
  }

  applyBonus(id) {
    const F = DSM.content.fragments;
    switch (id) {
      case 'postal':
        this.postalCards++;
        // pre-empt any pending address demand
        this.requests.forEach(r => { r.addrDeadline = null; r.holdUntil = null; });
        break;
      case 'quickhit':
        this.addCalendar(5);
        break;
// temporarily disabled — re-enable together with their data/fragments.js entries:
//       case 'casestar': {
//         // speed up processing: halve remaining time on the active waiting request
//         const r = this.requests.find(r => r.state === 'waiting');
//         if (r && r.deadline > this.clock) {
//           const mid = new Date((this.clock.getTime() + r.deadline.getTime()) / 2);
//           r.deadline = mid;
//         }
//         break;
//       }
//       case 'badge1049':
//         this.unlock('documentsVsInfo');
//         // handled as documents request: cancel any holding message on active
//         this.requests.forEach(r => { r.events = r.events.filter(e => e.type !== 'holding'); });
//         break;
//       case 'ombudsman': {
//         this.unlock('ombudsman');
//         if (!this.ombudsmanUsed) {
//           this.ombudsmanUsed = true;
//           const stalled = this.requests.filter(r => r.state === 'waiting' || r.state === 'clarification')
//             .sort((a, b) => a.sentClock - b.sentClock)[0];
//           if (stalled) {
//             stalled.state = 'closed';
//             stalled.outcome = this.rng.chance(0.5) ? 'full' : 'partial';
//             this.registerOutcome(stalled);
//           }
//         }
//         break;
//       }
//       case 'metoo': {
//         this.unlock('metoo');
//         const r = this.requests.find(r => r.state === 'drafting' && r.gaps.some(g => !g.text));
//         if (r) { const gap = r.gaps.find(g => !g.text); gap.text = '“Me too” — reused answer (asktheeu.org)'; this.stats.words += 5; }
//         break;
//       }
//       case 'eraser': {
//         const r = this.requests.find(r => r.clutter > 0);
//         if (r) r.clutter--;
//         break;
//       }
    }
  }

  /* ---------------- requests: state machine ---------------- */

  canSend(r) { return r && r.state === 'drafting' && r.clutter === 0 && r.gaps.every(g => g.text); }

  sendRequest(r) {
    if (!this.canSend(r)) return false;
    r.state = 'waiting';
    r.sentClock = new Date(this.clock.getTime());
    r.caseNo = 'GESTDEM/2026/' + this.rng.int(1000, 9999);
    r.deadline = DSM.Calendar.addWorkingDays(this.clock, 15); // Art. 7: 15 working days
    r.spanTotal = this.wdRemaining(r.deadline); // full allotted span of this phase (bar denominator)
    r.events = [{ at: new Date(this.clock.getTime()), type: 'ack' }];
    const p = this.level.profile;
    if (this.rng.chance(p.address)) r.events.push({ at: DSM.Calendar.addWorkingDays(this.clock, 2), type: 'address' });
    if (this.rng.chance(p.clarification)) r.events.push({ at: DSM.Calendar.addWorkingDays(this.clock, this.rng.int(3, 8)), type: 'clarification' });
    if (this.rng.chance(p.extension)) r.events.push({ at: DSM.Calendar.addWorkingDays(this.clock, 5), type: 'extension' });
    if (this.rng.chance(p.holding)) r.events.push({ at: new Date(r.deadline.getTime()), type: 'holding' });
    r.events.push({ at: new Date(r.deadline.getTime()), type: 'reply' });
    this.stats.sent++;
    this.unlock('sent');
    if (this.onEvent) this.onEvent({ type: 'sent', slot: r.slot });
    return true;
  }

  updateRequests(dt) {
    for (const r of this.requests) {
      // fire due events
      while (r.events.length && r.events[0].at <= this.clock) {
        const ev = r.events.shift();
        this.fireEvent(r, ev);
      }
      // clarification window (7 working days)
      if (r.state === 'clarification' && r.clarDeadline && this.clock >= r.clarDeadline) {
        r.state = 'closed'; r.outcome = 'closed_clarification';
        this.outcomeFlash = { slot: r.slot, sym: '✖', key: 'seal_missed', until: this.time + 2 };
        if (!this.useLevels) this.respawnRequest(r);
      }
      // address demand auto-resolves after 7 wd if no postal card was used (friction!)
      if (r.addrDeadline && this.clock >= r.addrDeadline) {
        r.addrDeadline = null;
      }
      // confirmatory window (15 working days)
      if (r.state === 'confirmatory' && r.confirmDeadline && this.clock >= r.confirmDeadline) {
        r.state = 'closed'; r.outcome = 'refused';
        this.registerOutcome(r);
      }
    }
    // a complete, uncluttered letter files itself automatically
    for (const r of this.requests) {
      if (this.canSend(r)) this.sendRequest(r);
    }
  }

  fireEvent(r, ev) {
    switch (ev.type) {
      case 'ack': break; // toast already shown at send
      case 'address':
        this.unlock('address');
        if (this.postalCards > 0) { this.postalCards--; }
        else {
          r.addrDeadline = DSM.Calendar.addWorkingDays(this.clock, 7);
          // the 15-day clock is paused while the institution waits for a postal
          // address: deadline moves out, window does not grow, bar freezes
          r.deadline = DSM.Calendar.addWorkingDays(r.deadline, 7);
          r.holdUntil = r.addrDeadline;
          r.events = r.events.filter(e => e.type !== 'reply').concat([{ at: new Date(r.deadline.getTime()), type: 'reply' }]);
        }
        break;
      case 'clarification':
        if (r.state === 'waiting') {
          this.unlock('clarification');
          r.state = 'clarification';
          r.clarDeadline = DSM.Calendar.addWorkingDays(this.clock, 7); // 7 working days to respond
          // the reply clock is suspended while the institution waits for your
          // clarification: the deadline moves out, but the allotted window does
          // not grow - the bar freezes instead
          r.deadline = DSM.Calendar.addWorkingDays(r.deadline, 7);
          r.holdUntil = r.clarDeadline;
          r.events = r.events.filter(e => e.type !== 'reply').concat([{ at: new Date(r.deadline.getTime()), type: 'reply' }]);
          for (let i = 0; i < 3; i++) this.spawnFragment('clarify', r.color, null, 0.55);
        }
        break;
      case 'extension':
        this.unlock('extension');
        r.pausedUntil = DSM.Calendar.addWorkingDays(this.clock, 15);
        r.deadline = DSM.Calendar.addWorkingDays(r.deadline, 15); // single extension, Art. 7(3)
        r.events = r.events.filter(e => e.type !== 'reply').concat([{ at: new Date(r.deadline.getTime()), type: 'reply' }]);
        r.spanTotal += 15;
        r.pauseReason = 'ext';
        break;
      case 'holding':
        this.unlock('silence');
        r.holdingUntil = DSM.Calendar.addWorkingDays(this.clock, 10);
        r.deadline = new Date(r.holdingUntil.getTime());
        r.spanTotal = this.wdRemaining(r.deadline);
        r.events = r.events.filter(e => e.type !== 'reply').concat([{ at: new Date(r.holdingUntil.getTime()), type: 'reply' }]);
        break;
      case 'reply':
        if (r.state === 'waiting') this.reply(r);
        else if (r.state === 'clarification') {
          // requeue at the (suspended) deadline; never at or before 'now' so the
          // event loop always makes progress
          const at = new Date(Math.max(r.deadline ? r.deadline.getTime() : 0, this.clock.getTime() + 60000));
          r.events.push({ at, type: 'reply' });
        }
        break;
    }
  }

  reply(r) {
    const p = r.rerolled
      ? { full: 0.30, partial: 0.50, refused: 0.10, not_held: 0.10 }
      : this.level.profile;
    const roll = this.rng.next();
    let acc = 0, outcome = 'not_held';
    for (const k of ['full', 'partial', 'refused', 'not_held']) {
      acc += p[k];
      if (roll < acc) { outcome = k; break; }
    }
    if (outcome === 'refused') {
      // Art. 8: 15-working-day window for a confirmatory application
      this.unlock('confirmatory');
      r.state = 'confirmatory';
      r.confirmDeadline = DSM.Calendar.addWorkingDays(this.clock, 15);
      r.confirmSpanTotal = this.wdRemaining(r.confirmDeadline);
      r.events = [];
      const reason = this.rng.pick(['international relations', 'privacy (Art. 4(1)(b))', 'commercial interests', 'decision-making space (Art. 4(3))']);
      this.toast('✖ ' + DSM.i18n.t('t_refused').replace('{reason}', reason));
      this.spawnFragment('appeal', r.color, null, 0.5);
      this.spawnFragment('appeal', r.color, null, 0.5);
      if (this.onEvent) this.onEvent({ type: 'refusal', slot: r.slot });
    } else {
      r.state = 'closed';
      r.outcome = outcome;
      this.registerOutcome(r);
    }
  }

  lodgeConfirmatory(r) {
    this.stats.confirmFiled++;
    r.state = 'waiting';
    r.rerolled = true;
    r.confirmDeadline = null;
    r.deadline = DSM.Calendar.addWorkingDays(this.clock, 15);
    r.spanTotal = this.wdRemaining(r.deadline);
    r.events = [{ at: new Date(r.deadline.getTime()), type: 'reply' }];
    if (this.onEvent) this.onEvent({ type: 'confirmatory', slot: r.slot });
  }

  registerOutcome(r) {
    if (r.outcome === 'full') { this.stats.full++; this.stats.words += 120; DSM.audio.jingle(); this.burst(r); }
    else if (r.outcome === 'partial') { this.stats.partial++; this.stats.words += 60; }
    else if (r.outcome === 'refused') { this.stats.refused++; }
    else if (r.outcome === 'not_held') { this.stats.not_held++; }
    if (this.onEvent) this.onEvent({ type: 'outcome', outcome: r.outcome, slot: r.slot });
    const seals = { full: ['✔', 'seal_full'], partial: ['▤', 'seal_partial'], not_held: ['∅', 'seal_notheld'], refused: ['✖', 'seal_refused'] };
    const seal = seals[r.outcome];
    if (seal && r.state === 'closed') this.outcomeFlash = { slot: r.slot, sym: seal[0], key: seal[1], until: this.time + 2 };
    if (!this.useLevels && r.state === 'closed') {
      // endless mode: an answered request adds calendar days (better answer = more days),
      // ramps difficulty, and the slot goes back to drafting a fresh letter
      this.addCalendar({ full: 30, partial: 15, not_held: 10, refused: 5 }[r.outcome] || 0);
      this.completedCycles++;
      this.speedMul = Math.min(2.2, this.speedMul * 1.03);
      if (this.player.maxJumps < 2 && this.stats.full + this.stats.partial > 0) {
        this.player.maxJumps = 2;
        this._auraUntil = this.time + 1.5;
      }
      this.respawnRequest(r);
    }
  }

  checkLevelDone() {
    if (this.levelDone || !this.useLevels) return; // level flow disabled in endless mode
    const p = this.primaryRequest();
    if (p.state === 'closed') {
      this.levelDone = true;
      this.completedCycles++;
      this.speedMul *= 1.12; // +12% fall speed per completed request cycle
      this.toast('★ ' + DSM.i18n.t('t_leveldone'));
      if (this.stats.full + this.stats.partial > this.stats.sent - 1 && this.player.maxJumps < 2) {
        this.player.maxJumps = 2;
        if (!this.headless) this.toast('⤴ ' + DSM.i18n.t('t_doublejump'));
      }
      const next = this.levelIndex + 1;
      if (next < DSM.content.scenarios.levels.length) {
        if (this.headless) this.startLevel(next);
        else setTimeout(() => { if (!this.runEnded) this.startLevel(next); }, 1200);
      } else {
        this.endRun(this.stats.full + this.stats.partial >= 3);
      }
    }
  }

  endRun(published) {
    if (this.runEnded) return;
    this.runEnded = true;
    this.endPublished = published;
    this.screen = 'end';
    this.unlock('end');
    localStorage.setItem('dsm_unlocks', JSON.stringify(Array.from(this.unlocks)));
    const key = 'dsm_high';
    const prev = parseInt(localStorage.getItem(key) || '0', 10);
    if (this.stats.words > prev) localStorage.setItem(key, String(this.stats.words));
    this.stats.high = Math.max(prev, this.stats.words);
    if (this.onEvent) this.onEvent({ type: 'end', published, stats: this.stats, seed: this.seed });
    if (!this.headless) this.showEnd();
  }

  unlock(id) {
    if (!this.unlocks.has(id)) {
      this.unlocks.add(id);
      localStorage.setItem('dsm_unlocks', JSON.stringify(Array.from(this.unlocks)));
    }
  }

  /* ---------------- particles / fx ---------------- */
  burst(r) {
    if (this.reducedMotion) return;
    for (let i = 0; i < 30; i++) {
      this.particles.push({
        x: this.rng.range(100, this.W - 100), y: this.H - 80,
        vx: this.rng.range(-60, 60), vy: this.rng.range(-320, -120),
        life: this.rng.range(0.8, 1.6), color: this.rng.pick(['#000', '#333', '#666']),
      });
    }
  }
  updateParticles(dt) {
    for (const pt of this.particles) { pt.x += pt.vx * dt; pt.y += pt.vy * dt; pt.vy += 500 * dt; pt.life -= dt; }
    this.particles = this.particles.filter(pt => pt.life > 0);
  }

  /* ---------------- helpers ---------------- */
  toast(msg) {
    if (this.headless) return;
    const box = document.getElementById('toasts');
    if (!box) return;
    const el = document.createElement('div');
    el.className = 'toast';
    el.textContent = msg;
    box.appendChild(el);
    setTimeout(() => el.remove(), 4200);
    while (box.children.length > 5) box.firstChild.remove();
  }

  wdRemaining(deadline) {
    if (!deadline) return 0;
    // exact working time left, in working days (no day-granularity artefacts)
    return DSM.Calendar.workingMinutesBetween(this.clock, deadline) / 480;
  }

  /* ================= UI (non-headless) ================= */

  attachUI() {
    if (this.headless) return;
    this.buildSlots();
    document.querySelectorAll('.screen .btn-back').forEach(b => b.addEventListener('click', () => this.showScreen('title')));
    document.getElementById('btn-start').addEventListener('click', () => { DSM.audio.unlock(); this.startRun(); this.showScreen(null); });
    document.getElementById('btn-intro-go').addEventListener('click', () => this.showScreen(null));
    document.getElementById('btn-again').addEventListener('click', () => { this.startRun(); this.showScreen(null); });
    document.getElementById('btn-title').addEventListener('click', () => this.showScreen('title'));
    document.getElementById('btn-codex').addEventListener('click', () => { this.buildCodex(); this.showScreen('codex'); });
    document.getElementById('btn-credits').addEventListener('click', () => { this.buildCredits(); this.showScreen('credits'); });
    this.attachInput();
    this.hudTimer = 0;
  }

  updateCodexBadge() {
    if (this.headless) return;
    const b = document.getElementById('btn-codex');
    if (!b) return;
    const seen = parseInt(localStorage.getItem('dsm_codex_seen') || '0', 10);
    const fresh = Math.max(0, this.unlocks.size - seen);
    b.textContent = DSM.i18n.t('codex') + (fresh > 0 ? ' ' + DSM.i18n.t('codexNew').replace('{n}', fresh) : '');
  }

  showScreen(name) {
    this.screen = name || 'play';
    if (name === 'title') this.updateCodexBadge();
    ['title', 'intro', 'end', 'codex', 'credits'].forEach(s => {
      const el = document.getElementById('screen-' + s);
      if (el) el.classList.toggle('hidden', s !== name);
    });
    const inGame = !name;
    document.getElementById('hud').classList.toggle('hidden', !inGame);
    const touch = 'ontouchstart' in window;
    document.querySelectorAll('.touchzone').forEach(z => z.classList.toggle('hidden', !inGame || !touch));
  }

  showIntro(lvl) {
    document.getElementById('intro-kicker').textContent = DSM.i18n.t(lvl.titleKey);
    document.getElementById('intro-headline').textContent = DSM.i18n.t(lvl.headlineKey);
    document.getElementById('intro-text').textContent = DSM.i18n.t(lvl.id === 'secret-drawers' ? 'lvl4Intro' : lvl.titleKey.replace('Title', 'Intro'));
    this.showScreen('intro');
  }

  showEnd() {
    const t = DSM.i18n.t.bind(DSM.i18n);
    document.getElementById('end-headline').textContent = t(this.endPublished ? 'end_published' : 'end_missed');
    document.getElementById('end-stats').innerHTML = [
      t('stat_documents').replace('{n}', this.stats.full),
      t('stat_partial').replace('{n}', this.stats.partial),
      t('stat_refused').replace('{n}', this.stats.refused),
      t('stat_notheld').replace('{n}', this.stats.not_held),
      t('stat_confirm').replace('{n}', this.stats.confirmFiled),
      t('stat_words').replace('{n}', this.stats.words),
      t('stat_highscore').replace('{n}', this.stats.high).replace('{seed}', this.seed),
      t('stat_seed').replace('{seed}', this.seed),
    ].join('<br>');
    document.getElementById('end-realstats').textContent = t('realstats');
    this.showScreen('end');
  }

  buildCodex() {
    const list = document.getElementById('codex-list');
    list.innerHTML = '';
    localStorage.setItem('dsm_codex_seen', String(this.unlocks.size));
    for (const e of DSM.content.rights.entries) {
      const unlocked = this.unlocks.has(e.id);
      const div = document.createElement('div');
      div.className = 'codex-entry' + (unlocked ? '' : ' locked');
      div.innerHTML = '<h3>' + (unlocked ? e.title : '？？？') + '</h3><p>' + (unlocked ? e.text : '—') + '</p>';
      list.appendChild(div);
    }
  }

  buildCredits() {
    const t = DSM.i18n.t.bind(DSM.i18n);
    const links = [
      [t('eurlex'), 'https://eur-lex.europa.eu/legal-content/EN/LSU/?uri=oj%3AJOL_2001_145_R_0043_01'],
      [t('askTheEU'), 'https://www.asktheeu.org'],
      [t('askTheEUBlog'), 'https://blog.asktheeu.org'],
      [t('survey'), 'https://blog.asktheeu.org/2020/04/asktheeu-org-user-survey/'],
      [t('councilReport'), 'https://www.access-info.org/2014-05-19/council-report-2013/'],
      [t('makingReality'), 'https://www.access-info.org/wp-content/uploads/Making-the-Right-to-EU-Documents-a-Reality_-Recommendations-on-Implementing-Regulation-1049-3.pdf'],
      [t('guide'), 'https://www.democracyrally.eu/wp-content/uploads/2023/05/EUDR_Guide-on-access-to-EU-documents.pdf'],
      [t('ombudsman'), 'https://www.ombudsman.europa.eu/en/decision/en/11189'],
    ];
    document.getElementById('credits-body').innerHTML =
      '<p>' + t('creditsIntro') + '</p><h3>' + t('sourcesTitle') + '</h3>' +
      links.map(l => '<a href="' + l[1] + '" target="_blank" rel="noopener">' + l[0] + '</a><br>' + l[1]).join('<br>') +
      '<p class="disclaimer">' + t('creditsDisclaimer') + '</p>';
  }

  buildSlots() {
    const slots = document.getElementById('slots');
    slots.innerHTML = '';
    this.requests.forEach((r, i) => {
      const C = DSM.COLORS[r.color];
      const div = document.createElement('div');
      div.className = 'slot';
      div.style.color = C.hex;
      div.dataset.slot = i;
      div.innerHTML =
        '<span class="sym">' + C.sym + '</span><span class="slotname">' + r.name + '</span>' +
        '<div class="gaps"></div><div class="waitbar hidden"><div class="waitfill"></div></div><div class="slotstate"></div>' +
        '<div class="overlay hidden"></div>';
      div.addEventListener('mouseenter', ev => this.showTooltip(ev, r));
      div.addEventListener('mouseleave', () => document.getElementById('tooltip').classList.add('hidden'));
      slots.appendChild(div);
    });
    DSM.i18n.apply(slots);
  }

  updateHUD() {
    if (this.headless) return;
    const t = DSM.i18n.t.bind(DSM.i18n);
    // single countdown calendar: whole days left on the run
    const calbox = document.getElementById('calendars');
    if (calbox) {
      const deadline = this.useLevels ? this.storyDeadline : this.runEnd;
      // whole days only, not counting the day currently in progress
      const days = Math.max(0, DSM.Calendar.workingDaysBetween(this.clock, deadline) - 1);
      if (calbox.dataset.days !== String(days)) {
        calbox.innerHTML = '';
        const cal = document.createElement('div');
        cal.className = 'cal active' + (days <= this.CAL_DAYS ? ' urgent' : '');
        cal.innerHTML = '<div class="cal-top"></div><div class="cal-num">' + days + '</div>';
        calbox.appendChild(cal);
        calbox.dataset.days = String(days);
      }
    }
    document.getElementById('wordcount').textContent = this.stats.words + ' ' + t('words');
    const slots = document.getElementById('slots').children;
    this.requests.forEach((r, i) => {
      const div = slots[i];
      if (!div) return;
      div.classList.toggle('active', i === this.activeSlot);
      const waitingState = r.state !== 'drafting' && r.state !== 'closed';
      div.classList.toggle('blocked', waitingState);
      const gaps = div.querySelector('.gaps');
      gaps.innerHTML = '';
      gaps.classList.toggle('hidden', waitingState);
      if (r.state === 'drafting') {
        r.gaps.forEach(g => {
          const pip = document.createElement('div');
          pip.className = 'gap' + (g.text ? ' filled' : '');
          pip.textContent = DSM.PARTS[g.part].sym;
          gaps.appendChild(pip);
        });
        for (let k = 0; k < r.clutter; k++) {
          const pip = document.createElement('div');
          pip.className = 'gap clutter';
          gaps.appendChild(pip);
        }
      }
      // waiting time is shown directly in the slot: the field is blocked out
      const bar = div.querySelector('.waitbar');
      bar.classList.toggle('hidden', !waitingState);
      if (waitingState) {
        // the bar shows the REMAINING time fraction of the allotted window:
        // it only drains, grows exactly when time is gained (extension, hold,
        // confirmatory window), and freezes while a suspension is running
        const conf = r.state === 'confirmatory';
        let rem = this.wdRemaining(conf ? r.confirmDeadline : r.deadline);
        if (r.holdUntil && r.holdUntil > this.clock) {
          rem -= Math.min(rem, this.wdRemaining(r.holdUntil));
        }
        const span = (conf ? r.confirmSpanTotal : r.spanTotal) || 15;
        const fill = Math.max(0, Math.min(100, 100 * rem / span));
        div.querySelector('.waitfill').style.width = fill + '%';
      }
      // reason chips: extension / Art. 4 pause / holding message on the countdown line
      const st = div.querySelector('.slotstate');
      let label = t('state_' + (r.state === 'closed' ? 'closed' : r.state));
      if (waitingState) {
        let rem = this.wdRemaining(r.state === 'confirmatory' ? r.confirmDeadline : r.deadline);
        if (r.holdUntil && r.holdUntil > this.clock) rem -= Math.min(rem, this.wdRemaining(r.holdUntil));
        label += ' · ' + rem.toFixed(1) + ' wd left';
        if (r.pausedUntil && r.pausedUntil > this.clock) label += r.pauseReason === 'art4' ? ' · ⏸§4' : ' · ⏸+15';
        if (r.holdingUntil && r.holdingUntil > this.clock) label += ' · …hold';
      }
      st.textContent = (r.caseNo ? r.caseNo + ' — ' : '') + label;
      // clutter / shred feedback: brief outline flash on the affected slot
      div.classList.toggle('fx-good', !!(r._fx && r._fx.type === 'good' && this.time < r._fx.until));
      div.classList.toggle('fx-bad', !!(r._fx && r._fx.type === 'bad' && this.time < r._fx.until));
      // outcome seal for a fresh reply, else the stuck overlay naming the block to catch
      const flash = this.outcomeFlash && this.time < this.outcomeFlash.until && this.outcomeFlash.slot === i ? this.outcomeFlash : null;
      const ovData = flash ? { sym: flash.sym, key: flash.key, cls: 'seal' } :
                     r.state === 'confirmatory' ? { sym: '⚖', key: 'overlay_appeal', cls: '' } :
                     r.state === 'clarification' ? { sym: '?', key: 'overlay_clarify', cls: '' } :
                     r.addrDeadline ? { sym: '✉', key: 'overlay_address', cls: '' } : null;
      const ovKey = ovData ? ovData.cls + ':' + ovData.key : '';
      if (ovKey !== div.dataset.ovkey) {
        const ov = div.querySelector('.overlay');
        ov.classList.toggle('hidden', !ovData);
        ov.classList.toggle('seal', !!(ovData && ovData.cls));
        if (ovData) ov.innerHTML = '<div class="ov-sym">' + ovData.sym + '</div><div class="ov-txt">' + t(ovData.key) + '</div>';
        div.dataset.ovkey = ovKey;
      }
    });
    if (this.outcomeFlash && this.time >= this.outcomeFlash.until) this.outcomeFlash = null;
    // combo meter next to the word count
    const cb = document.getElementById('combo');
    if (cb) cb.textContent = this.combo > 1 ? '×' + this.combo : '';
    // inventory: postal address cards currently held
    const inv = document.getElementById('inventory');
    if (inv) inv.textContent = this.postalCards > 0 ? '✉ ×' + this.postalCards : '';
  }

  showTooltip(ev, r) {
    const tip = document.getElementById('tooltip');
    const hints = {
      waiting: 'Art. 7: reply within 15 working days. Weekends & EU holidays do not count.',
      clarification: 'Art. 6/7 practice: respond within 7 working days or the request closes.',
      confirmatory: 'Art. 8: after a refusal you have 15 working days to ask for a review.',
    };
    let hint = hints[r.state] || '';
    if (r.pausedUntil && r.pausedUntil > this.clock) {
      hint = r.pauseReason === 'art4'
        ? 'Art. 4 exception event: the clock is paused for 5 working days.'
        : 'Art. 7(3): a single 15-working-day extension. Reasons required. Clock paused.';
    } else if (r.holdingUntil && r.holdingUntil > this.clock) {
      hint = 'Holding message: "We will reply as soon as possible. We regret this additional delay."';
    }
    tip.textContent = hint;
    tip.style.left = Math.min(ev.clientX + 12, window.innerWidth - 320) + 'px';
    tip.style.top = (ev.clientY + 12) + 'px';
    tip.classList.remove('hidden');
  }

  /* ---------------- input ---------------- */

  attachInput() {
    const keymap = {
      ArrowLeft: 'left', KeyA: 'left',
      ArrowRight: 'right', KeyD: 'right',
      Space: 'jump', KeyZ: 'jump', ArrowUp: 'jump',
    };
    window.addEventListener('keydown', e => {
      if (this.screen !== 'play') return;
      const k = keymap[e.code];
      if (!k) return;
      e.preventDefault();
      if (k === 'left') this.input.left = true;
      else if (k === 'right') this.input.right = true;
      else if (k === 'jump') this.input.jump = true;
    });
    window.addEventListener('keyup', e => {
      const k = keymap[e.code];
      if (k === 'left') this.input.left = false;
      else if (k === 'right') this.input.right = false;
    });
    // touch zones
    const bind = (id, prop) => {
      const el = document.getElementById(id);
      if (!el) return;
      el.addEventListener('pointerdown', e => { e.preventDefault(); this.input[prop] = true; if (prop === 'jump') this.input.jump = true; });
      el.addEventListener('pointerup', () => { this.input[prop] = false; });
      el.addEventListener('pointerleave', () => { this.input[prop] = false; });
    };
    bind('touchleft', 'left'); bind('touchright', 'right'); bind('touchjump', 'jump');
  }

  pollGamepad() {
    if (!navigator.getGamepads || this.headless) return;
    const gp = navigator.getGamepads()[0];
    if (!gp) return;
    const ax = gp.axes[0] || 0;
    this.input.left = ax < -0.3 || gp.buttons[14] && gp.buttons[14].pressed;
    this.input.right = ax > 0.3 || gp.buttons[15] && gp.buttons[15].pressed;
    if (gp.buttons[0] && gp.buttons[0].pressed) this.input.jump = true;
  }

  /* ---------------- render ---------------- */

  render() {
    if (this.headless || !this.ctx) return;
    const ctx = this.ctx;
    // sky
    const g = ctx.createLinearGradient(0, 0, 0, this.H);
    g.addColorStop(0, '#23235a'); g.addColorStop(1, '#3a2a6a');
    ctx.fillStyle = g; ctx.fillRect(0, 0, this.W, this.H);
    // stars
    ctx.fillStyle = '#ffffff88';
    for (let i = 0; i < 40; i++) ctx.fillRect((i * 173) % this.W, (i * 97) % 200, 2, 2);
    // Brussels skyline silhouette (Berlaymont-ish tower)
    ctx.fillStyle = '#15152e';
    ctx.fillRect(0, this.H - 160, 90, 160); ctx.fillRect(120, this.H - 120, 70, 120);
    ctx.fillRect(this.W - 200, this.H - 180, 60, 180); ctx.fillRect(this.W - 120, this.H - 130, 90, 130);
    ctx.fillRect(700, this.H - 150, 50, 150);
    ctx.fillStyle = '#ffd70033';
    for (let i = 0; i < 30; i++) ctx.fillRect((i * 61) % this.W, this.H - 170 + (i * 37) % 150, 4, 5);
    // ground
    ctx.fillStyle = '#101024'; ctx.fillRect(0, this.H - 60, this.W, 60);
    ctx.fillStyle = '#00f0ff'; ctx.fillRect(0, this.H - 60, this.W, 3);

    // fragments
    for (const f of this.fragments) this.drawFragment(ctx, f);
    // player (only once a run exists)
    if (this.requests && this.requests.length) this.drawPlayer(ctx);
    // particles (redacted bars rising on full disclosure)
    for (const pt of this.particles) {
      ctx.fillStyle = pt.color;
      ctx.fillRect(pt.x, pt.y, 14, 5);
    }
  }

  drawFragment(ctx, f) {
    ctx.save();
    ctx.translate(f.x + f.w / 2, f.y + f.h / 2);
    ctx.rotate(f.rot);
    const C = f.color ? DSM.COLORS[f.color] : null;
    if (f.type === 'shredder') {
      const helpful = this.shredderHelpful();
      const glow = helpful ? '#40ff70' : '#ff4040';
      ctx.shadowColor = glow; ctx.shadowBlur = 20;
      ctx.fillStyle = '#1a1a1a'; ctx.strokeStyle = glow; ctx.lineWidth = 3;
      ctx.fillRect(-f.w / 2, -f.h / 2, f.w, f.h);
      ctx.strokeRect(-f.w / 2, -f.h / 2, f.w, f.h);
      ctx.shadowBlur = 0;
      ctx.fillStyle = glow; ctx.font = 'bold 13px monospace'; ctx.textAlign = 'center';
      ctx.fillText(f.text, 0, 5);
    } else if (f.type === 'refusal') {
      ctx.fillStyle = '#d40000';
      ctx.strokeStyle = '#7a0000'; ctx.lineWidth = 3;
      ctx.fillRect(-f.w / 2, -f.h / 2, f.w, f.h);
      ctx.strokeRect(-f.w / 2, -f.h / 2, f.w, f.h);
      ctx.fillStyle = '#fff'; ctx.font = 'bold 16px monospace'; ctx.textAlign = 'center';
      ctx.fillText(f.text, 0, 5);
    } else if (f.type === 'bonus') {
      // white glow — golden was too close to the yellow/amber request colour
      ctx.shadowColor = '#ffffff'; ctx.shadowBlur = 18;
      ctx.fillStyle = '#f5f5f5'; ctx.strokeStyle = '#9a9a9a'; ctx.lineWidth = 3;
      ctx.fillRect(-f.w / 2, -f.h / 2, f.w, f.h); ctx.strokeRect(-f.w / 2, -f.h / 2, f.w, f.h);
      ctx.shadowBlur = 0;
      // big icon of the pickup: the postal address card is an envelope
      const icon = f.id === 'postal' ? '✉' : f.id === 'quickhit' ? '⚡' : '✦';
      ctx.fillStyle = '#333'; ctx.font = 'bold 20px monospace'; ctx.textAlign = 'left';
      ctx.fillText(icon, -f.w / 2 + 6, -f.h / 2 + 20);
      ctx.fillStyle = '#333'; ctx.font = 'bold 9px monospace'; ctx.textAlign = 'left';
      this.wrapText(ctx, f.text, -f.w / 2 + 28, -f.h / 2 + 11, f.w - 32, 10);
    } else {
      // paper
      ctx.fillStyle = f.type === 'junk' ? '#c9b8a0' : '#fdf6e3';
      ctx.strokeStyle = C ? C.hex : '#8a7a5a';
      ctx.lineWidth = 3;
      // the unstick blocks ('?' clarification, '⚖' confirmatory) glow in the
      // request's colour, matching their slot overlays
      if (f.type === 'clarify' || f.type === 'appeal') {
        ctx.shadowColor = C ? C.hex : '#fff'; ctx.shadowBlur = 14;
      }
      ctx.fillRect(-f.w / 2, -f.h / 2, f.w, f.h);
      ctx.strokeRect(-f.w / 2, -f.h / 2, f.w, f.h);
      ctx.shadowBlur = 0;
      if (f.type === 'junk') { ctx.fillStyle = '#6b4f2a55'; ctx.beginPath(); ctx.arc(f.w / 5, -f.h / 5, 6, 0, 7); ctx.fill(); }
      // single corner symbol: the part this block fills (■ intro / ● request / ★ ending)
      // or '?' / '⚖' for clarify and appeal blocks; the institution is the border colour
      if (f.partSym) {
        ctx.fillStyle = C ? C.hex : '#222';
        ctx.font = 'bold 24px monospace'; ctx.textAlign = 'left';
        ctx.fillText(f.partSym, -f.w / 2 + 6, -f.h / 2 + 20);
      }
      ctx.fillStyle = '#222'; ctx.font = '8px monospace'; ctx.textAlign = 'left';
      this.wrapText(ctx, f.text, -f.w / 2 + (f.partSym ? 28 : 4), -f.h / 2 + 15, f.w - (f.partSym ? 32 : 8), 9);
    }
    ctx.restore();
  }

  wrapText(ctx, text, x, y, maxW, lh) {
    const words = text.split(' ');
    let line = '', yy = y;
    for (const w of words) {
      const test = line ? line + ' ' + w : w;
      if (ctx.measureText(test).width > maxW && line) { ctx.fillText(line, x, yy); line = w; yy += lh; }
      else line = test;
    }
    if (line) ctx.fillText(line, x, yy);
  }

  drawPlayer(ctx) {
    const p = this.player;
    const C = DSM.COLORS[this.activeRequest().color];
    ctx.save();
    if (this._auraUntil && this.time < this._auraUntil) {
      ctx.shadowColor = '#ffd700'; ctx.shadowBlur = 30;
      ctx.strokeStyle = '#ffd700'; ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(0, -26, 34, 0, 7);
      ctx.stroke();
      ctx.shadowBlur = 0;
    }
    ctx.translate(p.x + p.w / 2, p.y + p.h);
    if (p.face < 0) ctx.scale(-1, 1);
    // legs
    ctx.fillStyle = '#2b2b40';
    ctx.fillRect(-10, -14, 8, 14); ctx.fillRect(3, -14, 8, 14);
    // trench coat
    ctx.fillStyle = '#8a6d4b';
    ctx.fillRect(-12, -32, 25, 20);
    // head
    ctx.fillStyle = '#f0c8a0';
    ctx.fillRect(-8, -42, 17, 11);
    // hair
    ctx.fillStyle = '#4a2f1d';
    ctx.fillRect(-8, -45, 17, 4);
    // scarf / press lanyard in active colour
    ctx.fillStyle = C.hex;
    ctx.fillRect(-11, -31, 23, 4);
    // press badge
    ctx.fillStyle = '#fff'; ctx.fillRect(6, -28, 6, 8);
    // laptop bag
    ctx.fillStyle = '#333'; ctx.fillRect(-18, -26, 7, 12);
    ctx.restore();
  }

  /* ---------------- frame loop ---------------- */

  start() {
    if (this.headless) return;
    const DT = 1 / 60;
    let last = performance.now(), acc = 0;
    // setTimeout-driven loop: rAF never fires in some headless environments
    // without a compositor, and setTimeout works everywhere.
    const frame = () => {
      try {
        const now = performance.now();
        acc += Math.min(0.1, (now - last) / 1000);
        last = now;
        let steps = 0;
        while (acc >= DT && steps < 5) {
          this.pollGamepad();
          this.update(DT);
          acc -= DT; steps++;
        }
        this.render();
        this.hudTimer += 1;
        if (this.hudTimer % 6 === 0) this.updateHUD();
      } catch (e) {
        if (window.__errors) window.__errors.push(String(e && e.message || e));
      }
      setTimeout(frame, 16);
    };
    setTimeout(frame, 16);
  }
};
