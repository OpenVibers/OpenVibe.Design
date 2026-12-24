'use strict';
// The exports beside the fonts against the one code-point list (plan 147; server/glyphs/export-parity.js): the npm
// packages, the Android file, the favicon SVG and the sprite each carry every glyph, nothing else, the glyph's own
// drawing; a format that falls short is named with the glyphs; the report is open and cached; /icons says so.
const assert = require('node:assert/strict');
const zlib = require('zlib');
const { boot, check, done } = require('./helpers/boot');
const parity = require('../server/glyphs/export-parity');
const npm = require('../server/glyphs/npm');

/** A gzipped tar of { name: text } under package/ (only what untar reads). */
function tgz(files) {
    const parts = [];
    for (const [name, text] of Object.entries(files)) {
        const data = Buffer.from(text);
        const h = Buffer.alloc(512, 0);
        h.write(`package/${name}`, 0, 100, 'utf8');
        h.write(`${data.length.toString(8).padStart(11, '0')}\0`, 124);
        parts.push(h, data, Buffer.alloc((512 - (data.length % 512)) % 512));
    }
    parts.push(Buffer.alloc(1024));
    return zlib.gzipSync(Buffer.concat(parts));
}

// A made-up set of three glyphs; each format is broken in its own way.
const DRAW = { alpha: ['<path d="M1 1h2"/>', '<path d="M1 1h4Z"/>'], beta: ['<circle cx="12" cy="12" r="4"/><path d="M2 2"/>', ''], gamma: ['<rect x="2" y="2" width="4" height="4"/>', ''] };
const fake = (over = {}) => ({
    names: Object.keys(DRAW),
    codepoints: { alpha: 'E001', beta: 'E002', gamma: 'E003' },
    path: (n) => (DRAW[n] ? DRAW[n][0] : ''),
    solid: (n) => (DRAW[n] ? DRAW[n][1] : ''),
    packages: ['openvibe-icons.tgz', 'openvibe-icons-react.tgz'],
    tarball: (file) => tgz(file === 'openvibe-icons.tgz'
        ? { 'glyphs.mjs': `export const DATA = ${JSON.stringify(DRAW)};\n` }
        : { 'glyphs.mjs': `export const DATA = ${JSON.stringify(DRAW)};\n`, 'index.mjs': 'export const AlphaIcon = 1;\nexport const BetaIcon = 1;\nexport const GammaIcon = 1;\n' }),
    vectorDrawable: (n, style) => '<vector>' + (style === 'solid' ? DRAW[n][1] : DRAW[n][0]).replace(/<(circle|rect)\b/g, '<path') + '</vector>',
    faviconSvg: (n) => `<svg><title>${n}</title><g>${DRAW[n][0]}</g></svg>`,
    sprite: `<svg>${Object.entries(DRAW).map(([n, [l]]) => `<symbol id="ovg-${n}" viewBox="0 0 24 24">${l}</symbol><symbol id="ovg-${n}-bold" viewBox="0 0 24 24">${l}</symbol>`).join('')}</svg>`,
    ...over,
});
const byId = (r) => Object.fromEntries(r.formats.map((f) => [f.id, f]));

(async () => {
    await check('what this site serves: every format carries every glyph at its code point', async () => {
        const r = parity.report();
        assert.equal(r.ok, true, JSON.stringify(r.formats.filter((f) => !f.ok)));
        assert.ok(r.list.ok && r.list.codePoints === r.glyphs && r.glyphs > 200);
        assert.deepEqual(r.formats.map((f) => f.id), [...Object.keys(npm.PACKAGES).map((f) => f.replace(/\.tgz$/, '')), 'android', 'favicon', 'sprite']);
        for (const f of r.formats) assert.equal(f.carries, r.glyphs, f.id);
        assert.equal(parity.current(), parity.current(), 'built once');
    });

    await check('a made-up set that matches passes', async () => {
        const r = parity.report(fake());
        assert.equal(r.ok, true, JSON.stringify(r));
        assert.equal(r.formats.length, 5);
    });

    await check('a package that lacks a glyph, adds one or changes a drawing is named with them', async () => {
        const data = { alpha: DRAW.alpha, beta: [DRAW.beta[0], '<path d="M0 0"/>'], stray: ['<path/>', ''] };
        const r = byId(parity.report(fake({ tarball: () => tgz({ 'glyphs.mjs': `export const DATA = ${JSON.stringify(data)};\n` }) })));
        for (const id of ['openvibe-icons', 'openvibe-icons-react']) {
            assert.equal(r[id].ok, false);
            assert.deepEqual(r[id].missing, ['gamma']);
            assert.deepEqual(r[id].extra, ['stray']);
            assert.ok(r[id].differ.includes('beta'));
        }
        assert.equal(r['openvibe-icons'].carries, 1);
        assert.equal(r['openvibe-icons-react'].carries, 0, 'with no index.mjs, no glyph has its component');
        assert.equal(byId(parity.report(fake({ tarball: () => Buffer.from('not a tarball') })))['openvibe-icons'].carries, 0);
    });

    await check('React: a glyph without its component, or with it twice, is named', async () => {
        const tarball = (file) => tgz({ 'glyphs.mjs': `export const DATA = ${JSON.stringify(DRAW)};\n`, ...(file.includes('react') ? { 'index.mjs': 'export const AlphaIcon = 1;\nexport const AlphaIcon = 2;\nexport const BetaIcon = 1;\n' } : {}) });
        const r = byId(parity.report(fake({ tarball })));
        assert.equal(r['openvibe-icons'].ok, true);
        assert.deepEqual(r['openvibe-icons-react'].differ.sort(), ['alpha', 'gamma']);
    });

    await check('Android and the favicon: a lost shape or an empty file is named', async () => {
        const r = byId(parity.report(fake({
            vectorDrawable: (n, style) => (n === 'gamma' ? '' : `<vector>${n === 'beta' ? '<path/>' : (style === 'solid' ? '' : '<path/>')}</vector>`),
            faviconSvg: (n) => (n === 'alpha' ? '' : n === 'beta' ? '<svg><circle/></svg>' : `<svg>${DRAW[n][0]}</svg>`),
        })));
        assert.deepEqual(r.android.missing, ['gamma']);
        assert.deepEqual(r.android.differ.sort(), ['alpha', 'beta'], 'alpha lost its solid, beta a line shape');
        assert.deepEqual(r.favicon.missing, ['alpha']);
        assert.deepEqual(r.favicon.differ, ['beta']);
        assert.equal(r.favicon.carries, 1);
    });

    await check('the sprite: a missing symbol, a stray one and a changed drawing; styled ids are fine', async () => {
        const sprite = '<svg><symbol id="ovg-alpha">' + DRAW.alpha[0] + '</symbol><symbol id="ovg-alpha-thin">x</symbol><symbol id="ovg-beta"><path d="M9 9"/></symbol><symbol id="ovg-old">x</symbol></svg>';
        const r = byId(parity.report(fake({ sprite })));
        assert.deepEqual(r.sprite.missing, ['gamma']);
        assert.deepEqual(r.sprite.extra, ['old']);
        assert.deepEqual(r.sprite.differ, ['beta']);
    });

    await check('the list itself: a reused code point, a glyph without one, a code point without a glyph', async () => {
        const r = parity.report(fake({ codepoints: { alpha: 'E001', beta: 'e001', ghost: 'E009' } }));
        assert.equal(r.ok, false);
        assert.deepEqual(r.list.withoutCodePoint, ['gamma']);
        assert.deepEqual(r.list.withoutGlyph, ['ghost']);
        assert.equal(r.list.reused.length, 1);
        assert.equal(parity.report(fake({ codepoints: {} })).ok, false, 'an empty list proves nothing');
    });

    await check('the list is read by the fonts\' rule: no real code point is none, and 0E001 is E001', async () => {
        const codepoints = { alpha: 'E001', beta: '0E001', gamma: 'zz' };
        const r = parity.report(fake({ codepoints }));
        assert.equal(r.ok, false);
        assert.deepEqual(r.list.withoutCodePoint, ['gamma']);
        assert.deepEqual(r.list.reused, ['beta']);
        assert.equal(r.list.codePoints, 2);
        assert.ok(r.formats.every((f) => f.of === 2), 'a glyph with no code point is not held against the exports');
        const fonts = require('../server/glyphs/parity').check({ names: Object.keys(DRAW), codepoints, fonts: [] }).codepoints;
        assert.deepEqual(fonts.missing, r.list.withoutCodePoint, 'the same glyph has no code point for the fonts');
        assert.equal(fonts.unique, !r.list.reused.length, 'the same reuse for the fonts');
    });

    const t = await boot();
    try {
        await check('GET /api/v1/glyphs/parity/exports is open and cached, and /icons says what was checked', async () => {
            const res = await t.get('/api/v1/glyphs/parity/exports');
            assert.equal(res.status, 200);
            assert.equal(res.headers.get('access-control-allow-origin'), '*');
            assert.match(res.headers.get('cache-control'), /max-age=86400/);
            const body = JSON.parse(res.text);
            assert.equal(body.ok, true);
            assert.equal(body.formats.find((f) => f.id === 'sprite').carries, body.list.codePoints);
            const page = await t.get('/icons');
            assert.match(page.text, /data-ic-exports="ok">Checked against the code points: .* each carry all \d+ glyphs\. <a href="\/api\/v1\/glyphs\/parity\/exports">/);
        });
    } finally {
        await t.close();
    }
    done();
})().catch((err) => { console.error(err); process.exit(1); });
