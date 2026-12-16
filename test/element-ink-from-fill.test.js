'use strict';
// An element preview's words take black or white from its fill's own lightness (12-16, Codex's UI note #1301: Look up,
// Look down, Look level and Say hello were white on teal, 1.86:1). Checked on the live gallery with the rule injected:
// default, Vibe and Bright, dark and light, contrast clean (dark on teal and blue, white on Bright's grey).
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const css = fs.readFileSync(path.join(__dirname, '..', 'public', 'css', 'design.css'), 'utf8');
const rule = /\.dv-elx \{[^}]*\}/.exec(css);
assert.ok(rule, 'the preview chip rule');
assert.ok(rule[0].includes('color: #fff; color: oklch(from var(--el-tint) clamp(0, (0.6 - l) * 1000, 1) 0 0);'), 'white where unsupported, else from the fill');
console.log('element-ink-from-fill: the chip words follow the fill');
