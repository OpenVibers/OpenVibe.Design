'use strict';
// Code-point parity (plan 147): every style's font is offered, and every WOFF2, TTF and OTF is read from its bytes (each
// Unicode map in it) and held to the glyph set and glyph-codepoints.json; a font that misses a glyph or maps a stray code
// point is named, not hidden, and the counts shown are the counts read.
const assert = require('node:assert/strict');
const fs = require('fs');
const zlib = require('zlib');
const { boot, check, done } = require('./helpers/boot');
const glyphs = require('openvibe-shared/glyphs');
const ex = require('../server/glyphs/export');
const parity = require('../server/glyphs/parity');
const views = require('../server/views/icons');

/** A format 12 cmap subtable mapping the given code points to glyphs 1, 2, 3 … */
function format12(cps) {
    const sorted = [...cps].sort((a, b) => a - b);
    const sub = Buffer.alloc(16 + 12 * sorted.length);
    sub.writeUInt16BE(12, 0); sub.writeUInt32BE(sub.length, 4); sub.writeUInt32BE(sorted.length, 12);
    sorted.forEach((cp, i) => { sub.writeUInt32BE(cp, 16 + 12 * i); sub.writeUInt32BE(cp, 20 + 12 * i); sub.writeUInt32BE(i + 1, 24 + 12 * i); });
    return sub;
}

/** A format 4 cmap subtable: one segment a code point (glyphs 1, 2, 3 …), then the closing 0xFFFF segment. */
function format4(cps) {
    const sorted = [...cps].sort((a, b) => a - b);
    const segs = sorted.length + 1;
    const sub = Buffer.alloc(16 + 8 * segs);
    sub.writeUInt16BE(4, 0); sub.writeUInt16BE(sub.length, 2); sub.writeUInt16BE(2 * segs, 6);
    const ends = 14, starts = ends + 2 * segs + 2, deltas = starts + 2 * segs;
    sorted.forEach((cp, i) => { sub.writeUInt16BE(cp, ends + 2 * i); sub.writeUInt16BE(cp, starts + 2 * i); sub.writeInt16BE(((i + 1 - cp) << 16) >> 16, deltas + 2 * i); });
    sub.writeUInt16BE(0xFFFF, ends + 2 * sorted.length); sub.writeUInt16BE(0xFFFF, starts + 2 * sorted.length); sub.writeInt16BE(1, deltas + 2 * sorted.length);
    return sub;
}

/** A cmap table from [{ platform, encoding, sub }]. */
function cmapTable(subs) {
    const head = Buffer.alloc(4 + 8 * subs.length);
    head.writeUInt16BE(subs.length, 2);
    let at = head.length;
    subs.forEach(({ platform, encoding, sub }, i) => { head.writeUInt16BE(platform, 4 + 8 * i); head.writeUInt16BE(encoding, 6 + 8 * i); head.writeUInt32BE(at, 8 + 8 * i); at += sub.length; });
    return Buffer.concat([head, ...subs.map((s) => s.sub)]);
}

/** A minimal sfnt with only a cmap table. */
function sfnt(cmap) {
    const head = Buffer.alloc(28);
    head.writeUInt32BE(0x00010000, 0); head.writeUInt16BE(1, 4);
    head.write('cmap', 12, 'latin1'); head.writeUInt32BE(28, 20); head.writeUInt32BE(cmap.length, 24);
    return Buffer.concat([head, cmap]);
}

/** A minimal sfnt whose one Unicode map (3/10, format 12) maps the given code points. */
const fontWith = (cps) => sfnt(cmapTable([{ platform: 3, encoding: 10, sub: format12(cps) }]));

/** A minimal WOFF2 holding only a cmap table, brotli-compressed as the format asks. */
function woff2With(cmap) {
    const base128 = (n) => { const out = [n & 0x7F]; for (n = Math.floor(n / 128); n; n = Math.floor(n / 128)) out.unshift(0x80 | (n & 0x7F)); return Buffer.from(out); };
    const data = zlib.brotliCompressSync(cmap);
    const dir = Buffer.concat([Buffer.from([0]), base128(cmap.length)]);   // tag index 0 is cmap, no transform
    const head = Buffer.alloc(48);
    head.write('wOF2', 0, 'latin1'); head.writeUInt32BE(0x00010000, 4); head.writeUInt32BE(48 + dir.length + data.length, 8);
    head.writeUInt16BE(1, 12); head.writeUInt32BE(12 + 16 + cmap.length, 16); head.writeUInt32BE(data.length, 20);
    return Buffer.concat([head, dir, data]);
}

(async () => {
    await check('every served font carries every glyph at its own code point, read from the bytes', () => {
        const r = parity.report();
        assert.equal(r.ok, true, JSON.stringify(r.fonts.filter((f) => !f.ok)));
        assert.equal(r.glyphs, glyphs.NAMES.length);
        assert.deepEqual(r.codepoints, { ok: true, missing: [], unique: true });
        assert.deepEqual([...new Set(r.fonts.map((f) => f.style))].sort(), [...ex.FONT_STYLES].sort(), 'all five styles are checked');
        assert.equal(r.fonts.length, ex.FONT_STYLES.length * 3, 'a WOFF2, a TTF and an OTF for each');
        for (const st of ex.FONT_STYLES) for (const f of Object.values(ex.fontsOf(st))) assert.ok(r.fonts.some((x) => x.file === f && x.style === st), f);
        for (const f of r.fonts) assert.equal(f.mapped, glyphs.NAMES.length, f.file);
        const eye = parseInt(ex.codepointOf('eye'), 16);
        assert.ok(parity.cmapOf(fs.readFileSync(ex.PACK['ov-glyphs-solid.otf'].path)).has(eye), 'format 4 is read');
        assert.ok(parity.cmapOf(fs.readFileSync(ex.PACK['ov-glyphs-solid.woff2'].path)).has(eye), 'a WOFF2 is decoded and read');
    });

    await check('a WOFF2 is measured, not assumed: a missing or short one is named', () => {
        const gone = parity.load(parity.served().map((f) => (f.file === 'ov-glyphs-solid.woff2' ? { ...f, path: '/nonexistent/ov-glyphs-solid.woff2' } : f)));
        assert.equal(gone.ok, false, 'a missing Solid WOFF2 fails the set');
        assert.deepEqual(gone.fonts.filter((f) => !f.ok).map((f) => [f.file, f.error]), [['ov-glyphs-solid.woff2', 'file missing']]);
        const names = ['a', 'b', 'c'];
        const codepoints = { a: 'E001', b: 'E002', c: 'E003' };
        const whole = woff2With(cmapTable([{ platform: 3, encoding: 1, sub: format4([0xE001, 0xE002, 0xE003]) }]));
        const short = woff2With(cmapTable([{ platform: 3, encoding: 1, sub: format4([0xE001, 0xE003]) }]));
        const r = parity.check({ names, codepoints, fonts: [{ file: 'x.woff2', style: 'solid', buffer: whole }, { file: 'y.woff2', style: 'solid', buffer: short }] });
        assert.equal(r.fonts[0].ok, true, JSON.stringify(r.fonts[0]));
        assert.deepEqual([r.fonts[1].ok, r.fonts[1].mapped, r.fonts[1].missing], [false, 2, ['b']]);
        const cut = whole.subarray(0, whole.length - 4);
        assert.equal(parity.check({ names, codepoints, fonts: [{ file: 'z.woff2', style: 'solid', buffer: cut }] }).fonts[0].ok, false, 'a cut-short WOFF2 fails');
    });

    await check('every Unicode map is held to the set: a glyph missing from the preferred one is missing', () => {
        const names = ['eye', 'b'];
        const codepoints = { eye: 'E001', b: 'E002' };
        // The 3/1 BMP map has Eye; the 3/10 map, the one a renderer prefers, does not.
        const font = sfnt(cmapTable([
            { platform: 3, encoding: 1, sub: format4([0xE001, 0xE002]) },
            { platform: 3, encoding: 10, sub: format12([0xE002]) },
        ]));
        assert.equal(parity.cmapOf(font).has(0xE001), false, 'the preferred map is 3/10');
        const r = parity.check({ names, codepoints, fonts: [{ file: 'x.ttf', style: 'regular', buffer: font }] });
        assert.equal(r.ok, false);
        assert.deepEqual([r.fonts[0].ok, r.fonts[0].mapped, r.fonts[0].missing], [false, 1, ['eye']]);
        assert.deepEqual(r.fonts[0].maps, ['3/1 format 4', '3/10 format 12']);
        // A map in a format that is not read is not skipped: the file is named.
        const odd = cmapTable([{ platform: 3, encoding: 10, sub: format12([0xE001, 0xE002]) }, { platform: 0, encoding: 3, sub: Buffer.from([0, 13, 0, 0, 0, 0, 0, 0]) }]);
        assert.match(parity.check({ names, codepoints, fonts: [{ file: 'y.ttf', style: 'regular', buffer: sfnt(odd) }] }).fonts[0].error, /format 13/);
        // A corrupt group (end past U+10FFFF) is refused at once, not walked.
        const wild = format12([0xE001]);
        wild.writeUInt32BE(0xFFFFFFFF, 20);
        assert.match(parity.check({ names, codepoints, fonts: [{ file: 'z.ttf', style: 'regular', buffer: sfnt(cmapTable([{ platform: 3, encoding: 10, sub: wild }])) }] }).fonts[0].error, /U\+10FFFF/);
    });

    await check('the counts shown are the counts read: a glyph with no code point is not counted as carried', () => {
        const names = ['a', 'b', 'c'];
        const r = parity.check({ names, codepoints: { a: 'E001', b: 'E002' }, fonts: ['woff2', 'ttf', 'otf'].map((x) => ({ file: `ov-glyphs-regular.${x}`, style: 'regular', buffer: fontWith([0xE001, 0xE002]) })) });
        assert.equal(r.ok, false);
        for (const f of r.fonts) assert.equal(f.mapped, 2, f.file);
        const html = views.stylesHtml(r);
        assert.ok(html.includes('<small class="is-off">2 of 3</small>'), html);
        assert.ok(!html.includes('3 of 3'));
        assert.ok(html.includes('glyph-codepoints.json gives no code point to 1 glyph (c).'), 'the code points are named');
        assert.ok(!html.includes('files named below'), 'the fonts are not blamed for the code points');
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
        assert.deepEqual(bad.fonts[0], { file: 'x.ttf', style: 'regular', ok: false, mapped: 2, missing: ['b'], extra: ['U+E0FF'], maps: ['3/10 format 12'] });
        assert.equal(bad.fonts[1].ok, false);
        assert.match(bad.fonts[1].error, /not a TrueType, OpenType or WOFF2 file/);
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
            assert.equal(body.fonts.length, 15);
        });

        await check('every style is a download: WOFF2, TTF and OTF, at ov-glyphs-<style>.<ext> for all five', async () => {
            for (const st of ex.FONT_STYLES) {
                const woff = await t.get(`/icons/pack/ov-glyphs-${st}.woff2`);
                assert.equal(woff.status, 200, st);
                assert.equal(woff.headers.get('content-type'), 'font/woff2');
                assert.equal(woff.buffer.subarray(0, 4).toString('latin1'), 'wOF2');
                assert.equal((await t.get(`/icons/pack/ov-glyphs-${st}.ttf`)).buffer.readUInt32BE(0), 0x00010000);
                assert.equal((await t.get(`/icons/pack/ov-glyphs-${st}.otf`)).buffer.subarray(0, 4).toString('latin1'), 'OTTO');
            }
            for (const x of ['woff2', 'ttf', 'otf']) {
                assert.ok((await t.get(`/icons/pack/ov-glyphs-regular.${x}`)).buffer.equals((await t.get(`/icons/pack/ov-glyphs.${x}`)).buffer), `regular ${x} is the same file`);
            }
            assert.equal((await t.get('/icons/pack/ov-glyphs-heavy.ttf')).status, 404, 'no style that is not built');
        });

        await check('llms.txt gives the font URL pattern, and it answers for all five styles', async () => {
            const llms = (await t.get('/llms.txt')).text;
            assert.ok(llms.includes('/icons/pack/ov-glyphs-<style>.<woff2|ttf|otf>'), 'the pattern is named');
            for (const st of ex.FONT_STYLES) for (const x of ['woff2', 'ttf', 'otf']) assert.equal((await t.get(`/icons/pack/ov-glyphs-${st}.${x}`)).status, 200, `${st} ${x}`);
        });

        await check('/icons lists every style with its files and what the check read', async () => {
            const html = (await t.get('/icons')).text;
            assert.ok(html.includes('<h3 id="ic-styles">Every style as a font</h3>'));
            assert.ok(html.includes(`Every style carries all ${glyphs.NAMES.length} glyphs at the same code points, read from the character maps of each WOFF2, TTF and OTF.`));
            for (const st of ex.FONT_STYLES) {
                for (const f of Object.values(ex.fontsOf(st))) {
                    assert.ok(html.includes(`href="/icons/pack/${f}" download`), f);
                    assert.equal((await t.get(`/icons/pack/${f}`)).status, 200, `${f} is served`);
                }
            }
            assert.equal((html.match(new RegExp(`<small>${glyphs.NAMES.length} of ${glyphs.NAMES.length}</small>`, 'g')) || []).length, 5);
            assert.ok(html.includes('href="/api/v1/glyphs/parity"'));
        });
    } finally {
        await t.close();
    }
    done();
})().catch((err) => { console.error(err); process.exit(1); });
