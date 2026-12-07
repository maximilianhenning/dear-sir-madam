/* Loads all data-driven content (JSON) so it can be edited without engine changes. */
window.DSM = window.DSM || {};

DSM.COLORS = {
  blue:    { hex: '#0072B2', sym: '★', name: 'Commission' },
  amber:   { hex: '#E69F00', sym: '◆', name: 'Council of the EU' },
  magenta: { hex: '#CC79A7', sym: '●', name: 'EEAS / Frontex' },
};

DSM.content = {
  fragments: null, scenarios: null, rights: null,
  async load() {
    const [f, s, r] = await Promise.all([
      fetch('data/fragments.json').then(r => r.json()),
      fetch('data/scenarios.json').then(r => r.json()),
      fetch('data/rights.json').then(r => r.json()),
    ]);
    this.fragments = f; this.scenarios = s; this.rights = r;
    return this;
  },
};
