'use strict';
// Code-point parity (plan 147): every style's font is offered, and every TTF and OTF is read from its bytes and held to
// the glyph set and glyph-codepoints.json; a font that misses a glyph or maps a stray code point is named, not hidden.
const assert = require('node:assert/strict');
const { boot, check, done } = require('./helpers/boot');
const glyphs = require('openvibe-shared/glyphs');
const ex = require('../server/glyphs/export');
const parity = require('../server/glyphs/parity');

/** A minimal sfnt with only a cmap (format 12) mapping the given code points to glyphs 1, 2, 3 … */
function fontWith(cps) {
    const sorted = [...cps].sort((a, b) => a - b);
    const sub = Buffer.alloc(16 + 12 * sorted.length);
    sub.writeUInt16BE(12, 0); sub.writeUInt32BE(sub.length, 4); sub.writeUInt32BE(sorted.length, 12);
    sorted.forEach((cp, i) => { sub.writeUInt32BE(cp, 16 + 12 * i); sub.writeUInt32BE(cp, 20 + 12 * i); sub.writeUInt32BE(i + 1, 24 + 12 * i); });
    const cmap = Buffer.concat([Buffer.from([0, 0, 0, 1, 0, 3, 0, 10, 0, 0, 0, 12]), sub]);
    const head = Buffer.alloc(28);
    head.writeUInt32BE(0x00010000, 0); head.writeUInt16BE(1, 4);
    head.write('cmap', 12, 'latin1'); head.writeUInt32BE(28, 20); head.writeUInt32BE(cmap.length, 24);
    return Buffer.concat([head, cmap]);
}

(async () => {
    await check('every served font carries every glyph at its own code point, read from the bytes', () => {
        const r = parity.report();
        assert.equal(r.ok, true, JSON.stringify(r.fonts.filter((f) => !f.ok)));
        assert.equal(r.glyphs, glyphs.NAMES.length);
        assert.deepEqual(r.codepoints, { ok: true, missing: [], unique: true });
        assert.deepEqual([...new Set(r.fonts.map((f) => f.style))].sort(), [...ex.FONT_STYLES].sort(), 'all five styles are checked');
        assert.equal(r.fonts.length, ex.FONT_STYLES.length * 2, 'a TTF and an OTF for each');
        for (const f of r.fonts) assert.equal(f.mapped, glyphs.NAMES.length, f.file);
        const eye = parseInt(ex.codepointOf('eye'), 16);
        assert.ok(parity.cmapOf(require('fs').readFileSync(ex.PACK['ov-glyphs-solid.otf'].path)).has(eye), 'format 4 is read');
    });

    await check('a font that misses a glyph or maps a stray code point is named, and the set fails', () => {
        const names = ['a', 'b', 'c'];
        const codepoints = { a: 'E001', b: 'E002', c: 'E003' };
        const good = parity.check({ names, codepoints, fonts: [{ file: 'x.ttf', style: 'regular', buffer: fontWith([0x41, 0xE001, 0xE002, 0xE003]) }] });
        assert.equal(good.ok, true, 'ASCII a font carries for itself is not counted');
        const bad = parity.check({ names, codepoints, fonts: [
            { file: 'x.ttf', style: 'regular', buffer: fontWith([0xE001, 0xE003, 0xE0FF]) },
            { file: 'y.otf', style: 'bold', buffer: Buffer.from('not a font at all') },
        ] });
        assert.equal(bad.ok, false);
        assert.deepEqual(bad.fonts[0], { file: 'x.ttf', style: 'regular', ok: false, mapped: 2, missing: ['b'], extra: ['U+E0FF'] });
        assert.equal(bad.fonts[1].ok, false);
        assert.match(bad.fonts[1].error, /not a TrueType or OpenType file/);
        const dup = parity.check({ names, codepoints: { a: 'E001', b: 'E001' }, fonts: [] });
        assert.deepEqual(dup.codepoints, { ok: false, missing: ['c'], unique: false });
        assert.equal(dup.ok, false, 'no fonts read is not a pass');
    });

    const t = await boot();
    try {
        await check('GET /api/v1/glyphs/parity: open, cached, the same report', async () => {
            const res = await t.get('/api/v1/glyphs/parity');
            assert.equal(res.status, 200);
            assert.equal(res.headers.get('access-control-allow-origin'), '*');
            assert.match(res.headers.get('cache-control'), /public/);
            const body = res.json();
            assert.equal(body.ok, true);
            assert.equal(body.fonts.length, 10);
        });

        await check('every style is a download: WOFF2, TTF and OTF', async () => {
            for (const st of ['thin', 'light', 'bold', 'solid']) {
                const woff = await t.get(`/icons/pack/ov-glyphs-${st}.woff2`);
                assert.equal(woff.status, 200, st);
                assert.equal(woff.headers.get('content-type'), 'font/woff2');
                assert.equal(woff.buffer.subarray(0, 4).toString('latin1'), 'wOF2');
                assert.equal((await t.get(`/icons/pack/ov-glyphs-${st}.ttf`)).buffer.readUInt32BE(0), 0x00010000);
                assert.equal((await t.get(`/icons/pack/ov-glyphs-${st}.otf`)).buffer.subarray(0, 4).toString('latin1'), 'OTTO');
            }
            assert.equal((await t.get('/icons/pack/ov-glyphs-heavy.ttf')).status, 404, 'no style that is not built');
        });

        await check('/icons lists every style with its files and what the check read', async () => {
            const html = (await t.get('/icons')).text;
            assert.ok(html.includes('<h3 id="ic-styles">Every style as a font</h3>'));
            assert.ok(html.includes(`Every style carries all ${glyphs.NAMES.length} glyphs at the same code points, checked in each file.`));
            for (const st of ex.FONT_STYLES) for (const f of Object.values(ex.fontsOf(st))) assert.ok(html.includes(`href="/icons/pack/${f}" download`), f);
            assert.equal((html.match(new RegExp(`<small>${glyphs.NAMES.length} of ${glyphs.NAMES.length}</small>`, 'g')) || []).length, 5);
            assert.ok(html.includes('href="/api/v1/glyphs/parity"'));
        });
    } finally {
        await t.close();
    }
    done();
})().catch((err) => { console.error(err); process.exit(1); });
