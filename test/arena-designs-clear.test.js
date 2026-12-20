'use strict';
// The arena keeps its designs clear (12-16, Codex's UI note #1482: "Pick A" and "Pick B" sat over the designs' own
// headers, and the kind names broke mid-word, "Compone/nts" at 1100 px). The pick tag shows only when a pointer or the
// keyboard is on a design and never on a touch screen (the bar's A better / B better do the same); kind names stay whole
// in wider tiles. Rendered from views.arenaHome at 390 px: 2 tags over the designs before, 0 after; on production's
// /arena with this stylesheet: no kind name broken or cut at 1100 or 390 px.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const css = fs.readFileSync(path.join(__dirname, '..', 'public', 'css', 'design.css'), 'utf8');
assert.match(css, /\.ar-cover \.ar-pick-tag \{ opacity: 0; \}/);
assert.match(css, /\.ar-cover:is\(:hover, :focus-visible\) \.ar-pick-tag \{ opacity: 1; \}/);
assert.match(css, /@media \(hover: none\) \{ \.ar-cover \.ar-pick-tag \{ display: none; \} \}/);
assert.match(css, /\.ar-kind-t b \{[^}]*white-space: nowrap;/);
assert.doesNotMatch(css, /\.ar-kind-t b \{[^}]*overflow-wrap: anywhere/);
console.log('arena-designs-clear: no tags over the designs at rest, kind names whole');
