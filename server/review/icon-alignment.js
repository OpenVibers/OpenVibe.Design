'use strict';
// The bootstrap copy is Shared scripts/icon-alignment.js plus the state-ink comparison in
// stateFindings (labelled glyphs moving inside a steady box), which Shared must carry too. Remove it after
// the first Shared release exporting icon-alignment is pinned. An older dependency must still run the pixel gate.
let engine;
try { engine = require('openvibe-shared/icon-alignment'); }
catch (error) {
    if (error.code !== 'ERR_PACKAGE_PATH_NOT_EXPORTED') throw error;
    engine = require('./vendor/icon-alignment');
}
async function enforceIconRule(page, options = {}) {
    const audit = await engine.auditPage(page, options);
    engine.assertAligned(audit, 'icons-fill-their-place');
    return audit;
}
module.exports = { ...engine, enforceIconRule };
