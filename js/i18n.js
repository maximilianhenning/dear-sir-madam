/* i18n: string tables in data/strings.<lang>.js (window.DSM_STRINGS), EN fallback.
 * Plain scripts so it also works from file:// without fetch. */
window.DSM = window.DSM || {};

DSM.i18n = (function () {
  let lang = 'en';
  let strings = {};
  let fallback = {};

  async function load(l) {
    lang = l || 'en';
    const S = window.DSM_STRINGS || {};
    strings = S[lang] || {};
    fallback = S.en || {};
  }
  function t(key) {
    return strings[key] !== undefined ? strings[key] : (fallback[key] !== undefined ? fallback[key] : key);
  }
  function apply(root) {
    (root || document).querySelectorAll('[data-i18n]').forEach(el => { el.textContent = t(el.getAttribute('data-i18n')); });
  }
  return { load, t, apply, get lang() { return lang; }, set lang(v) { lang = v; } };
})();
