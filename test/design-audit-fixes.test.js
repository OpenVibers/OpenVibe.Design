'use strict';
/**
 * M7-2 audit (owner, 12-20) on openvibe.design home: glyphs measured under their band.
 *   - .ds-more arrows: 1em of .9rem = 14.4px beside their words (band 18-24px);
 *   - .ds-sys-ic system-map glyphs: a 22px SVG in a 40px tile (glyph drawing ~38% of the tile);
 *   - .pv-send preview glyph: 16px in its 32px disc.
 * The rules page's chips/search/checks live in rules.css (held by #597) and are recorded in the PR.
 */
const assert = require('assert');
const fs = require('fs');
const path = require('path');

const css = fs.readFileSync(path.join(__dirname, '..', 'public', 'css', 'design.css'), 'utf8');

assert.ok(/\.ds-more \.ovk-i \{ width: 1\.3em; height: 1\.3em; \}/.test(css), 'the more-arrow is 18.7px at .9rem');
assert.ok(/\.ds-sys-ic svg \{ width: 32px; height: 32px;/.test(css), 'the system-map glyph fills its tile');
assert.ok(/\.pv-send \.ovk-i \{ width: 20px; height: 20px;/.test(css), 'the preview send glyph is 20px');

console.log('design-audit-fixes: more-arrow 1.3em, system glyph 32px, preview send 20px');
