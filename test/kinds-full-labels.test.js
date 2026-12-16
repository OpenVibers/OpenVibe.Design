'use strict';
// The design kinds show their whole names wider than a phone (12-16, Codex's UI note #1259: at 1280 px eight equal
// columns cut "App screen", "Component", "Social card" and "Element"). Two rows of four; a phone keeps its scroller.
// Measured on production's /create with this stylesheet: no name cut at 1280 or 800 px (two rows), one row at 390.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const css = fs.readFileSync(path.join(__dirname, '..', 'public', 'css', 'design.css'), 'utf8');
assert.match(css, /@media \(min-width: 641px\) \{ \.dv-kinds \{ grid-auto-flow: row; grid-template-columns: repeat\(4, minmax\(0, 1fr\)\); \} \}/);
assert.match(css, /@media \(max-width: 640px\) \{[\s\S]*?\.dv-kinds \{ grid-auto-columns: minmax\(84px, 1fr\); overflow-x: auto;/, 'the phone scroller stays');
console.log('kinds-full-labels: whole names, two rows of four');
