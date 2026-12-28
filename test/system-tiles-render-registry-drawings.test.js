'use strict';
const assert = require('node:assert/strict');
const { home } = require('../server/views/index');
const { systemPage } = require('../server/views/system');

for (const [name, html] of [['home', home()], ['system', systemPage()]]) {
    const tiles = [...html.matchAll(/<span class="ds-sys-ic">([\s\S]*?)<\/span>/g)];
    assert(tiles.length >= 8, `${name} renders its system tiles`);
    for (const [, drawing] of tiles) assert.match(drawing, /<svg[^>]*>[\s\S]+<\/svg>/, `${name}: every tile has a registry drawing`);
}
console.log('home and system tiles all render registry drawings');
