/* Headless simulation mode: auto-plays the game with a bot policy, 1000 seeded runs,
 * and checks the outcome distribution against the real asktheeu.org statistics (§6)
 * within ±10 percentage points. Run with ?sim=1 — results land in #sim-result.
 */
window.DSM = window.DSM || {};

DSM.Sim = (function () {
  // Bot policy: returns the input state for one tick.
  function botInput(g) {
    const inp = { left: false, right: false, jump: false, send: false, clear: false, switchTo: -1 };
    const p = g.player;
    let req = g.activeRequest();

    if (req.clutter > 0) inp.clear = true;
    if (g.canSend(req)) { inp.send = true; return inp; }

    const catchable = (r) => g.fragments.filter(f =>
      (f.type === 'build' && f.color === r.color && r.state === 'drafting') ||
      f.type === 'bonus' ||
      f.type === 'clarify' || f.type === 'appeal');

    // if active request has nothing to catch, switch to a drafting one that does
    if (req.state === 'drafting' && !catchable(req).some(f => f.type === 'build' && f.color === req.color)) {
      for (const r of g.requests) {
        if (r !== req && r.state === 'drafting' && catchable(r).some(f => f.type === 'build' && f.color === r.color)) {
          inp.switchTo = r.slot; req = r; break;
        }
      }
    }
    if (req.state !== 'drafting') {
      for (const r of g.requests) {
        if (r.state === 'drafting' && catchable(r).length) { inp.switchTo = r.slot; req = r; break; }
      }
    }

    const targets = catchable(req).filter(f => f.y > -30);
    const threats = g.fragments.filter(f =>
      f.type === 'junk' || f.type === 'refusal' ||
      (f.type === 'build' && req.state === 'drafting' && f.color !== req.color));

    // priority: appeals and clarifications first (time-windowed), then bonuses, then builds.
    // Real-world behaviour: ~70% of users never file a confirmatory application,
    // so the bot only chases appeal fragments ~30% of the time.
    g._appealCounter = (g._appealCounter || 0) + 1;
    const chaseAppeal = (g._appealCounter % 10) >= 7;
    const pri = { appeal: 0, clarify: 1, bonus: 2, build: 3 };
    const pool = chaseAppeal ? targets : targets.filter(f => f.type !== 'appeal');
    let target = pool.sort((a, b) => (pri[a.type] - pri[b.type]) || (b.y - a.y))[0];
    if (target) {
      const tx = target.x + target.w / 2, px = p.x + p.w / 2;
      if (tx < px - 6) inp.left = true; else if (tx > px + 6) inp.right = true;
      if (target.y > p.y - 175 && target.y < p.y + 8 && Math.abs(tx - px) < 62) inp.jump = true;
    }
    // dodge threats falling right onto the player
    for (const th of threats) {
      const tx = th.x + th.w / 2, px = p.x + p.w / 2;
      if (Math.abs(tx - px) < 26 && th.y > p.y - 150 && th.y < p.y + 20) {
        if (tx < px) { inp.right = true; inp.left = false; } else { inp.left = true; inp.right = false; }
      }
    }
    return inp;
  }

  function runOne(seed, opts) {
    opts = opts || {};
    const game = new DSM.Game({
      canvas: null,
      seed: seed,
      daySeconds: opts.daySeconds || 2.0,
      slow: false,
    });
    game.bot = botInput;
    const outcomes = [];
    game.onEvent = (e) => { if (e.type === 'outcome') outcomes.push(e.outcome); if (e.type === 'sent') outcomes.push('sent'); };
    game.startRun();
    const dt = 1 / 30;
    let ticks = 0;
    const cap = opts.tickCap || 40000;
    while (!game.runEnded && ticks < cap) {
      game.update(dt);
      ticks++;
    }
    return { stats: game.stats, seed, ticks, ended: game.runEnded, published: game.endPublished, level: game.levelIndex, outcomes };
  }

  // Run n auto-plays in chunks (setTimeout) so the page stays responsive / virtual-time friendly.
  async function run(n, opts) {
    n = n || 1000;
    opts = opts || {};
    // In sims, stretch the story deadline so runs complete all six levels and
    // every sent request gets a reply (the distribution is measured over replies).
    const SC = DSM.content.scenarios;
    const savedDeadline = SC.storyDeadlineWd;
    SC.storyDeadlineWd = opts.storyDeadlineWd || 200;
    const agg = { full: 0, partial: 0, refused: 0, not_held: 0 };
    const raw = {};
    let published = 0, runs = 0, totalTicks = 0, sent = 0;
    try {
      for (let i = 0; i < n; i++) {
        const r = runOne((opts.seed0 || 1) + i, opts);
        runs++;
        totalTicks += r.ticks;
        if (r.published) published++;
        for (const o of r.outcomes) {
          raw[o] = (raw[o] || 0) + 1;
          if (o === 'sent') { sent++; continue; }
          if (agg[o] !== undefined) agg[o]++;
        }
        if (i % 25 === 0) await new Promise(res => setTimeout(res, 0));
      }
    } finally {
      SC.storyDeadlineWd = savedDeadline;
    }
    const pending = Math.max(0, sent - (agg.full + agg.partial + agg.refused + agg.not_held));
    const total = agg.full + agg.partial + agg.refused + agg.not_held || 1; // replies only
    const pct = {
      full: +(100 * agg.full / total).toFixed(1),
      partial: +(100 * agg.partial / total).toFixed(1),
      not_held: +(100 * agg.not_held / total).toFixed(1),
      refused: +(100 * agg.refused / total).toFixed(1),
      pendingAtDeadlinePctOfSent: +(100 * pending / Math.max(1, sent)).toFixed(1),
    };
    // §6 real platform stats (AskTheEU 2011–2012, 214 requests)
    const targets = { full: 37, partial: 28, not_held: 19, refused: 6 };
    const deltas = {};
    let pass = true;
    for (const k of Object.keys(targets)) {
      deltas[k] = +(pct[k] - targets[k]).toFixed(1);
      if (Math.abs(deltas[k]) > 10) pass = false;
    }
    return {
      runs, publishedRuns: published, publishedRate: +(100 * published / runs).toFixed(1),
      totalReplies: total, avgTicksPerRun: Math.round(totalTicks / runs),
      distributionPct: pct, targets, deltas, passWithin10: pass, rawOutcomes: raw,
    };
  }

  return { botInput, runOne, run };
})();
