'use strict';
// Each font card's CSS link is easy to tap and names its font (12-16, Codex's UI note #1483: 54 links of 25 x 15 px at
// 390 px, all called "CSS"). Measured on production's /fonts with this markup and CSS: a tap 12 px above or below lands.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const src = fs.readFileSync(path.join(__dirname, '..', 'server', 'views', 'fonts.js'), 'utf8');
assert.ok(src.includes('<a class="fo-css" href="/fonts/css2?family=${encodeURIComponent(f.family)}" aria-label="${esc(f.family)} CSS">CSS</a>'));
const css = fs.readFileSync(path.join(__dirname, '..', 'public', 'css', 'fonts.css'), 'utf8');
assert.match(css, /@media \(pointer:coarse\)\{\.fo-meta a\.fo-css::after\{content:'';position:absolute;inset:-12px -10px\}\}/);
console.log('font-css-link-tap: each CSS link is easy to tap and named');
