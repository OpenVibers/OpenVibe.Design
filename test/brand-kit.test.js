'use strict';
// /brand#kit (12-05): ready-made profile pictures, logos and banners, rendered from the real mark by
// scripts/brand-kit.js. Every card links a file that exists, the four brand rules are registered, and the old
// "give it room" advice now says the mark fills a picture.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const brand = require('../server/views/brand');
const register = require('../server/rules/register');

const html = brand.brandPage({ base: 'https://openvibe.design' });
assert.ok(html.includes('id="kit"'), 'the kit section is on the page');
const files = [...new Set([...html.matchAll(/brand\/kit\/([a-z0-9.-]+\.(?:png|jpg))/g)].map((m) => m[1]))];
assert.ok(files.length >= 8, `at least 8 kit files linked, saw ${files.length}`);
for (const f of files) {
    const p = path.join(__dirname, '..', 'public', 'brand', 'kit', f);
    assert.ok(fs.existsSync(p), `${f} exists`);
    assert.ok(fs.statSync(p).size < 700 * 1024, `${f} stays under 700 KB`);
}
assert.ok(/let it fill a picture/.test(html), 'the room rule says the mark fills a picture');
assert.ok(!/give it room/.test(html), 'the old room advice is gone');

const all = register.RULES || Object.values(register).find(Array.isArray);
for (const id of ['mark-fills-its-frame', 'static-art-default-look', 'name-as-address', 'one-public-contact']) {
    assert.ok(all.find((r) => r.id === id), `rule ${id} is registered`);
}
// The files are served (12-05: the page linked /brand/kit/* but only /brand/motion had a static route).
const app = require('fs').readFileSync(path.join(__dirname, '..', 'server', 'app.js'), 'utf8');
assert.ok(/app\.use\('\/brand\/kit', express\.static/.test(app), '/brand/kit is served');
console.log('brand-kit: ok');
