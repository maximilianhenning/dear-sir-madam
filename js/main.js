/* Boot: loads i18n + content, wires the UI, starts the loop.
 * Query params:
 *   ?lang=fr|de|es        language
 *   ?seed=123             fixed RNG seed
 *   ?sim=1                headless simulation: 1000 auto-plays -> #sim-result (JSON)
 *   ?autotest=1           bot-driven live run on the real canvas -> #autotest-result (JSON)
 *   ?daySeconds=0.25      override working-day length (testing)
 */
(function () {
  window.__errors = [];
  window.addEventListener('error', e => window.__errors.push(String(e.message || e)));
  window.addEventListener('unhandledrejection', e => window.__errors.push('rejection: ' + String(e.reason && e.reason.message || e.reason)));

  const q = new URLSearchParams(location.search);

  async function boot() {
    const lang = q.get('lang') || localStorage.getItem('dsm_lang') || 'en';
    await DSM.i18n.load(lang);
    await DSM.content.load();
    DSM.i18n.apply(document);

    const sel = document.getElementById('sel-lang');
    if (sel) {
      sel.value = lang;
      sel.addEventListener('change', async () => {
        localStorage.setItem('dsm_lang', sel.value);
        await DSM.i18n.load(sel.value);
        DSM.i18n.apply(document);
      });
    }
    const chkMotion = document.getElementById('chk-motion');
    const chkSpeed = document.getElementById('chk-speed');
    const chkMusic = document.getElementById('chk-music');
    if (chkMusic) {
      chkMusic.checked = DSM.audio.musicEnabled();
      chkMusic.addEventListener('change', () => DSM.audio.setMusic(chkMusic.checked));
    }

    const seed = q.get('seed') ? (parseInt(q.get('seed'), 10) >>> 0) : undefined;
    const daySeconds = q.get('daySeconds') ? parseFloat(q.get('daySeconds')) : undefined;
    const game = new DSM.Game({
      canvas: document.getElementById('game'),
      seed,
      daySeconds,
      slow: false,
      reducedMotion: false,
    });
    if (chkMotion) chkMotion.addEventListener('change', () => { game.reducedMotion = chkMotion.checked; });
    if (chkSpeed) chkSpeed.addEventListener('change', () => { game.slowMul = chkSpeed.checked ? 0.75 : 1.0; });
    game.attachUI();
    game.showScreen('title');
    game.start();
    window.__game = game;

    // ---- headless simulation mode ----
    if (q.get('sim') === '1') {
      const out = document.getElementById('sim-result');
      out.classList.remove('hidden');
      const n = parseInt(q.get('runs') || '1000', 10);
      const res = await DSM.Sim.run(n, { daySeconds: parseFloat(q.get('simDaySeconds') || '2.0') });
      res.errors = window.__errors;
      out.textContent = JSON.stringify(res, null, 2);
      document.title = 'SIM DONE pass=' + res.passWithin10;
      return;
    }

    // ---- autotest: bot plays the real game on canvas ----
    if (q.get('autotest') === '1') {
      const out = document.getElementById('autotest-result');
      out.classList.remove('hidden');
      game.bot = DSM.Sim.botInput;
      game.startRun();
      game.showScreen(null);
      const t0 = performance.now();
      const iv = setInterval(() => {
        if (game.runEnded || performance.now() - t0 > 60000) {
          clearInterval(iv);
          const res = {
            ended: game.runEnded, published: game.endPublished,
            level: game.levelIndex, stats: game.stats, seed: game.seed,
            fragmentsSeen: game.fragments.length, errors: window.__errors,
          };
          out.textContent = JSON.stringify(res, null, 2);
          document.title = 'AUTOTEST DONE ended=' + game.runEnded;
        }
      }, 500);
    }
  }

  function fatal(err) {
    window.__errors.push('boot: ' + String(err && err.message || err));
    const el = document.createElement('div');
    el.style.cssText = 'position:fixed;top:8px;left:8px;right:8px;z-index:99;background:#d40000;color:#fff;padding:10px;font:14px monospace;border:3px solid #fff';
    el.textContent = 'Failed to start: ' + String(err && err.message || err) + ' — serve the folder over HTTP (e.g. node serve / python -m http.server) or check the console.';
    document.body.appendChild(el);
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => boot().catch(fatal));
  else boot().catch(fatal);
})();
