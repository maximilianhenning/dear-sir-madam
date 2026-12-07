/* i18n: string files in data/strings.<lang>.json, EN fallback. */
window.DSM = window.DSM || {};

DSM.i18n = (function () {
  let lang = 'en';
  let strings = {};
  let fallback = {};

  async function load(l) {
    lang = l || 'en';
    try {
      const [main, en] = await Promise.all([
        fetch('data/strings.' + lang + '.json').then(r => r.ok ? r.json() : null).catch(() => null),
        fetch('data/strings.en.json').then(r => r.json()).catch(() => ({})),
      ]);
      strings = main || {};
      fallback = en || {};
    } catch (e) {
      strings = {}; fallback = {};
    }
  }
  function t(key) {
    return strings[key] !== undefined ? strings[key] : (fallback[key] !== undefined ? fallback[key] : key);
  }
  function apply(root) {
    (root || document).querySelectorAll('[data-i18n]').forEach(el => { el.textContent = t(el.getAttribute('data-i18n')); });
  }
  return { load, t, apply, get lang() { return lang; }, set lang(v) { lang = v; } };
})();
