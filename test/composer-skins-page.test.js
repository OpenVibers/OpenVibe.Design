'use strict';
// /components/composer (plan AD.43 D, the owner 12-05: "make the composer … adjustable per site"): the shared composer's
// five skins, each a real composer mounted by the page, its build snippet, and listed with the other components.
//   node test/composer-skins-page.test.js
const assert = require('assert');
const notes = require('../server/views/component-notes');

const html = notes.notePage('composer');
assert.ok(html, 'the page exists');
const skins = [...html.matchAll(/data-ovc-spec="([a-z]+)"/g)].map((m) => m[1]);
assert.deepStrictEqual(skins, ['soft', 'flat', 'raised', 'classic', 'glass'], 'one box per skin, in order');
assert.match(html, /<script[^>]+src="[^"]*ov-composer\.js[^"]*"/, 'drawn by openvibe-shared\'s composer');
assert.match(html, /<script[^>]+src="[^"]*component-composer\.js[^"]*"/, 'mounted by the page\'s script');
assert.ok(html.includes('data-ovc-skin=&quot;classic&quot;') || html.includes('data-ovc-skin="classic"'), 'the build snippet shows the attribute');
assert.ok(notes.list().some((n) => n.name === 'composer' && n.title === 'The composer'), 'listed with the components');
console.log('composer-skins-page: five skins, each a real composer, the snippet, listed');
