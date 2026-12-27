'use strict';
// The actual /motion renderer must opt in on the working scene as well as its copyable example.
const assert = require('node:assert/strict');
const { motionPage } = require('../server/views/motion');

const html = motionPage({ base: 'https://openvibe.design' });
assert.match(html, /<fieldset[^>]*\bdata-ov-ghost\s+data-ov-ghost-show(?:\s|>)/, 'the live demo opts into Show me');
assert.match(html, /&lt;div data-ov-ghost data-ov-ghost-show&gt;/, 'the copyable example opts in too');
const shared = require('node:fs').readFileSync(require('node:path').join(require('node:path').dirname(require.resolve('openvibe-shared/package.json')), 'motion.js'), 'utf8');
assert.ok(shared.includes("scene.hasAttribute('data-ov-ghost-show')"), 'the pinned Shared runtime supports Show me');
console.log('motion-ghost-show-me: both the live example and the snippet use the pinned Shared opt-in');
