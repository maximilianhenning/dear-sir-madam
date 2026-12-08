/* Loads all data-driven content (JSON) so it can be edited without engine changes. */
window.DSM = window.DSM || {};

DSM.COLORS = {
  blue:    { hex: '#0072B2', sym: '★', name: 'Commission' },
  amber:   { hex: '#E69F00', sym: '◆', name: 'Council of the EU' },
  magenta: { hex: '#CC79A7', sym: '●', name: 'EEAS / Frontex' },
};

DSM.content = {
  fragments: null, scenarios: null, rights: null,
  // Data lives in data/*.js (window.DSM_DATA) so the game works from file:// too.
  async load() {
    const D = window.DSM_DATA || {};
    if (!D.fragments || !D.scenarios || !D.rights) {
      throw new Error('DSM_DATA missing — data/*.js files failed to load');
    }
    this.fragments = D.fragments; this.scenarios = D.scenarios; this.rights = D.rights;
    return this;
  },
};
