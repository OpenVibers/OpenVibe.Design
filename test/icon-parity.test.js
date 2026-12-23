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

/** An sfnt from { tag: Buffer } (TrueType unless `magic` says OTTO). */
function sfntOf(tables, magic = 0x00010000) {
    const tags = Object.keys(tables);
    const head = Buffer.alloc(12 + 16 * tags.length);
    head.writeUInt32BE(magic, 0); head.writeUInt16BE(tags.length, 4);
    let at = head.length;
    tags.forEach((tag, i) => { head.write(tag, 12 + 16 * i, 'latin1'); head.writeUInt32BE(at, 20 + 16 * i); head.writeUInt32BE(tables[tag].length, 24 + 16 * i); at += tables[tag].length; });
    return Buffer.concat([head, ...tags.map((t) => tables[t])]);
}

/** A minimal sfnt with only a cmap table: no outlines. */
const sfnt = (cmap) => sfntOf({ cmap });

const DRAWN = Array(64).fill('drawn');
/** One TrueType glyf entry: 'drawn' (one contour, one point), 'empty' (no bytes) or [component glyph ids]. */
function glyfEntry(k) {
    if (k === 'empty') return Buffer.alloc(0);
    if (k === 'drawn') { const g = Buffer.alloc(16); g.writeInt16BE(1, 0); g.writeInt16BE(100, 6); g.writeInt16BE(100, 8); g[14] = 0x31; return g; }
    const g = Buffer.alloc(10 + 6 * k.length);
    g.writeInt16BE(-1, 0);
    k.forEach((gid, i) => { g.writeUInt16BE((i < k.length - 1 ? 0x20 : 0) | 0x02, 10 + 6 * i); g.writeUInt16BE(gid, 12 + 6 * i); });
    return g;
}

/** A TrueType font: the cmap, and glyph id i drawn as kinds[i] (glyf, long loca, head, maxp). */
function ttfWith(cmap, kinds = DRAWN) {
    const parts = kinds.map(glyfEntry);
    const loca = Buffer.alloc(4 * (kinds.length + 1));
    parts.reduce((at, g, i) => { loca.writeUInt32BE(at + g.length, 4 * (i + 1)); return at + g.length; }, 0);
    const head = Buffer.alloc(54); head.writeInt16BE(1, 50);
    const maxp = Buffer.alloc(6); maxp.writeUInt32BE(0x00005000, 0); maxp.writeUInt16BE(kinds.length, 4);
    return sfntOf({ cmap, head, maxp, loca, glyf: Buffer.concat(parts) });
}

/** A minimal font whose one Unicode map (3/10, format 12) maps the given code points, every glyph drawn. */
const fontWith = (cps) => ttfWith(cmapTable([{ platform: 3, encoding: 10, sub: format12(cps) }]));

/** A CFF INDEX of the given items, 4-byte offsets. */
function cffIndexOf(items) {
    if (!items.length) return Buffer.from([0, 0]);
    const head = Buffer.alloc(3 + 4 * (items.length + 1));
    head.writeUInt16BE(items.length, 0); head[2] = 4;
    items.reduce((at, it, i) => { head.writeUInt32BE(at, 3 + 4 * i); return at + it.length; }, 1);
    head.writeUInt32BE(1 + items.reduce((n, it) => n + it.length, 0), 3 + 4 * items.length);
    return Buffer.concat([head, ...items]);
}
const dictOp = (op, ...vals) => Buffer.concat([...vals.map((v) => { const b = Buffer.alloc(5); b[0] = 29; b.writeInt32BE(v, 1); return b; }), Buffer.from([op])]);

/** An OpenType (CFF) font: the cmap, Type 2 charstrings for glyph ids 0, 1, 2 …, and local subroutines. */
function otfWith(cmap, charstrings, subrs = []) {
    const name = cffIndexOf([Buffer.from('x')]);
    const topSize = 3 + 4 * 2 + 16;   // one Top DICT: CharStrings (6 bytes), Private (11 bytes) less the count of its INDEX
    const csAt = 4 + name.length + topSize + 1 + 2 + 2;
    const cs = cffIndexOf(charstrings.map((c) => Buffer.from(c)));
    const priv = dictOp(19, 6);
    const top = Buffer.concat([dictOp(17, csAt), dictOp(18, priv.length, csAt + cs.length)]);
    const cff = Buffer.concat([Buffer.from([1, 0, 4, 4]), name, cffIndexOf([top]), cffIndexOf([]), cffIndexOf([]), cs, priv, cffIndexOf(subrs.map((c) => Buffer.from(c)))]);
    return sfntOf({ cmap, 'CFF ': cff }, 0x4F54544F);
}

/** A minimal WOFF2: the cmap brotli-compressed as the format asks, and a transformed glyf drawing glyph i as kinds[i]. */
function woff2With(cmap, kinds = DRAWN) {
    const base128 = (n) => { const out = [n & 0x7F]; for (n = Math.floor(n / 128); n; n = Math.floor(n / 128)) out.unshift(0x80 | (n & 0x7F)); return Buffer.from(out); };
    const composite = Buffer.concat(kinds.filter(Array.isArray).map((k) => glyfEntry(k).subarray(10)));
    const glyf = Buffer.alloc(36 + 2 * kinds.length);
    glyf.writeUInt16BE(kinds.length, 4); glyf.writeUInt16BE(1, 6);
    glyf.writeUInt32BE(2 * kinds.length, 8); glyf.writeUInt32BE(composite.length, 24);
    kinds.forEach((k, i) => glyf.writeInt16BE(k === 'drawn' ? 1 : k === 'empty' ? 0 : -1, 36 + 2 * i));
    const tables = Buffer.concat([cmap, glyf, composite]);
    const data = zlib.brotliCompressSync(tables);
    const dir = Buffer.concat([
        Buffer.from([0]), base128(cmap.length),                                         // tag index 0 is cmap, no transform
        Buffer.from([10]), base128(16 * kinds.length), base128(glyf.length + composite.length),   // glyf, transform 0
        Buffer.from([11]), base128(4 * (kinds.length + 1)), base128(0),                  // loca, rebuilt from glyf
    ]);
    const head = Buffer.alloc(48);
    head.write('wOF2', 0, 'latin1'); head.writeUInt32BE(0x00010000, 4); head.writeUInt32BE(48 + dir.length + data.length, 8);
    head.writeUInt16BE(3, 12); head.writeUInt32BE(12 + 16 * 3 + tables.length, 16); head.writeUInt32BE(data.length, 20);
    return Buffer.concat([head, dir, data]);
}

const SOLID = (n) => Object.prototype.hasOwnProperty.call(glyphs.SOLID, n);

(async () => {
    await check('every served font maps every glyph at its own code point, and the solid style is named incomplete, read from the bytes', () => {
        const r = parity.report();
        assert.equal(r.glyphs, glyphs.NAMES.length);
        assert.deepEqual(r.codepoints, { ok: true, missing: [], unique: true });
        assert.deepEqual([...new Set(r.fonts.map((f) => f.style))].sort(), [...ex.FONT_STYLES].sort(), 'all five styles are checked');
        assert.equal(r.fonts.length, ex.FONT_STYLES.length * 3, 'a WOFF2, a TTF and an OTF for each');
        for (const st of ex.FONT_STYLES) for (const f of Object.values(ex.fontsOf(st))) assert.ok(r.fonts.some((x) => x.file === f && x.style === st), f);
        for (const f of r.fonts) assert.equal(f.mapped, glyphs.NAMES.length, f.file);
        for (const f of r.fonts) assert.deepEqual([f.missing, f.extra, f.error], [[], [], undefined], f.file);
        for (const f of r.fonts.filter((x) => x.style !== 'solid')) assert.deepEqual([f.ok, f.drawn, f.blank], [true, glyphs.NAMES.length, []], f.file);
        const eye = parseInt(ex.codepointOf('eye'), 16);
        assert.ok(parity.cmapOf(fs.readFileSync(ex.PACK['ov-glyphs-solid.otf'].path)).has(eye), 'format 4 is read');
        assert.ok(parity.cmapOf(fs.readFileSync(ex.PACK['ov-glyphs-solid.woff2'].path)).has(eye), 'a WOFF2 is decoded and read');
    });

    await check('a glyph mapped to an empty outline is blank, not carried: the solid fonts draw only the solid drawings', () => {
        const r = parity.report();
        const unsolid = glyphs.NAMES.filter((n) => !SOLID(n));
        assert.ok(unsolid.length > 0, 'some glyphs have no solid drawing in this openvibe-shared');
        for (const f of r.fonts.filter((x) => x.style === 'solid')) {
            assert.equal(f.ok, false, f.file);
            assert.equal(f.drawn, glyphs.NAMES.length - unsolid.length, `${f.file} draws only the solid drawings`);
            assert.deepEqual(f.blank, unsolid, `${f.file} names each blank glyph (TrueType glyf, WOFF2 transformed glyf, CFF)`);
        }
        assert.equal(r.ok, false, 'a style with blank glyphs fails the set');
        assert.deepEqual(r.styles.map((s) => [s.style, s.ok, s.drawn, s.blank.length]), ex.FONT_STYLES.map((st) => (st === 'solid'
            ? [st, false, glyphs.NAMES.length - unsolid.length, unsolid.length] : [st, true, glyphs.NAMES.length, 0])));
        const ink = parity.outlinesOf(fs.readFileSync(ex.PACK['ov-glyphs-solid.otf'].path));
        const cmap = parity.cmapOf(fs.readFileSync(ex.PACK['ov-glyphs-solid.otf'].path));
        assert.equal(ink.drawn(cmap.get(parseInt(ex.codepointOf(unsolid[0]), 16))), false, `${unsolid[0]} has no solid outline`);
        assert.equal(ink.drawn(cmap.get(parseInt(ex.codepointOf(glyphs.NAMES.find(SOLID)), 16))), true);
    });

    await check('outlines are read in each format: an empty, a contour, a composite of either, a CFF subroutine', () => {
        const names = ['a', 'b', 'c', 'd'];
        const codepoints = { a: 'E001', b: 'E002', c: 'E003', d: 'E004' };
        const cmap = cmapTable([{ platform: 3, encoding: 10, sub: format12([0xE001, 0xE002, 0xE003, 0xE004]) }]);
        const kinds = ['empty', 'drawn', 'empty', [1], [2]];   // a: drawn; b: empty; c: a composite of a; d: a composite of b
        for (const [file, buffer] of [['x.ttf', ttfWith(cmap, kinds)], ['x.woff2', woff2With(cmap, kinds)]]) {
            const f = parity.check({ names, codepoints, fonts: [{ file, style: 'solid', buffer }] }).fonts[0];
            assert.deepEqual([f.ok, f.mapped, f.drawn, f.blank], [false, 4, 2, ['b', 'd']], file);
        }
        const draw = [139, 139, 21, 149, 149, 5, 14];   // rmoveto 0 0, rlineto 10 10, endchar
        const moveOnly = [139, 139, 21, 14];
        const viaSubr = [32, 10, 14];   // callsubr -107 + bias 107 = local subroutine 0
        const otf = otfWith(cmap, [[14], draw, moveOnly, viaSubr, [33, 10, 14]], [[139, 139, 21, 149, 149, 5, 11], [139, 139, 21, 11]]);
        const o = parity.check({ names, codepoints, fonts: [{ file: 'x.otf', style: 'solid', buffer: otf }] }).fonts[0];
        assert.deepEqual([o.ok, o.drawn, o.blank], [false, 2, ['b', 'd']], 'a move draws nothing; a subroutine that draws does');
        assert.deepEqual(parity.check({ names, codepoints, fonts: [{ file: 'y.otf', style: 'solid', buffer: otfWith(cmap, [[14], draw, draw, viaSubr, draw], [draw.slice(0, 6).concat(11)]) }] }).fonts[0].ok, true);
        assert.match(parity.check({ names, codepoints, fonts: [{ file: 'z.ttf', style: 'solid', buffer: sfnt(cmap) }] }).fonts[0].error, /no outlines/, 'a font with no outlines is not a pass');
        assert.match(parity.check({ names, codepoints, fonts: [{ file: 'w.ttf', style: 'solid', buffer: ttfWith(cmap, ['empty', [4], 'drawn', 'drawn', [1]]) }] }).fonts[0].error, /loop/, 'a composite loop is refused');
    });

    await check('an incomplete style is said, on the page and in the counts', () => {
        const names = ['a', 'b', 'c'];
        const codepoints = { a: 'E001', b: 'E002', c: 'E003' };
        const cmap = cmapTable([{ platform: 3, encoding: 10, sub: format12([0xE001, 0xE002, 0xE003]) }]);
        const fonts = ex.FONT_STYLES.flatMap((st) => [['woff2', woff2With], ['ttf', ttfWith]].map(([x, make]) => ({ file: `ov-glyphs-${st}.${x}`, style: st, buffer: make(cmap, st === 'solid' ? ['empty', 'drawn', 'empty', 'drawn'] : DRAWN) })));
        const r = parity.check({ names, codepoints, fonts });
        assert.equal(r.ok, false);
        const html = views.stylesHtml(r);
        assert.ok(html.includes('<small class="is-off">incomplete: 2 of 3 drawn, 1 blank (b)</small>'), html);
        assert.ok(html.includes('Incomplete: Solid draws 2 of 3, and 1 of its characters map to an empty outline and show nothing.'), html);
        assert.equal((html.match(/<small>3 of 3<\/small>/g) || []).length, 4, 'the other styles draw all three');
        assert.ok(!html.includes('Every style draws all'));
        assert.ok(!html.includes('files named below'), 'a blank is not called a missing glyph');
    });

    await check('a WOFF2 is measured, not assumed: a missing or short one is named', () => {
        const gone = parity.load(parity.served().map((f) => (f.file === 'ov-glyphs-solid.woff2' ? { ...f, path: '/nonexistent/ov-glyphs-solid.woff2' } : f)));
        assert.equal(gone.ok, false, 'a missing Solid WOFF2 fails the set');
        assert.deepEqual(gone.fonts.filter((f) => f.error).map((f) => [f.file, f.error]), [['ov-glyphs-solid.woff2', 'file missing']]);
        const names = ['a', 'b', 'c'];
        const codepoints = { a: 'E001', b: 'E002', c: 'E003' };
        const whole = woff2With(cmapTable([{ platform: 3, encoding: 1, sub: format4([0xE001, 0xE002, 0xE003]) }]));
        const short = woff2With(cmapTable([{ platform: 3, encoding: 1, sub: format4([0xE001, 0xE003]) }]));
        const r = parity.check({ names, codepoints, fonts: [{ file: 'x.woff2', style: 'solid', buffer: whole }, { file: 'y.woff2', style: 'solid', buffer: short }] });
        assert.equal(r.fonts[0].ok, true, JSON.stringify(r.fonts[0]));
        assert.deepEqual([r.fonts[1].ok, r.fonts[1].mapped, r.fonts[1].drawn, r.fonts[1].missing], [false, 2, 2, ['b']]);
        const cut = whole.subarray(0, whole.length - 4);
        assert.equal(parity.check({ names, codepoints, fonts: [{ file: 'z.woff2', style: 'solid', buffer: cut }] }).fonts[0].ok, false, 'a cut-short WOFF2 fails');
    });

    await check('every Unicode map is held to the set: a glyph missing from the preferred one is missing', () => {
        const names = ['eye', 'b'];
        const codepoints = { eye: 'E001', b: 'E002' };
        // The 3/1 BMP map has Eye; the 3/10 map, the one a renderer prefers, does not.
        const font = ttfWith(cmapTable([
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
        assert.deepEqual(bad.fonts[0], { file: 'x.ttf', style: 'regular', ok: false, mapped: 2, drawn: 2, missing: ['b'], blank: [], extra: ['U+E0FF'], maps: ['3/10 format 12'] });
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
            assert.deepEqual(body, JSON.parse(JSON.stringify(parity.report())));
            assert.equal(body.fonts.length, 15);
            assert.equal(body.ok, glyphs.NAMES.every(SOLID), 'the set passes only when the solid style draws every glyph');
            assert.equal(body.styles.find((s) => s.style === 'solid').ok, glyphs.NAMES.every(SOLID));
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
            const unsolid = glyphs.NAMES.filter((n) => !SOLID(n));
            const n = glyphs.NAMES.length;
            assert.ok(!html.includes(`Every style draws all ${n} glyphs`), 'the page does not say the solid style is whole');
            assert.ok(html.includes(`Incomplete: Solid draws ${n - unsolid.length} of ${n}, and ${unsolid.length} of its characters map to an empty outline and show nothing.`));
            assert.ok(html.includes(`<small class="is-off">incomplete: ${n - unsolid.length} of ${n} drawn, ${unsolid.length} blank (${unsolid.slice(0, 5).join(', ')}`));
            for (const st of ex.FONT_STYLES) {
                for (const f of Object.values(ex.fontsOf(st))) {
                    assert.ok(html.includes(`href="/icons/pack/${f}" download`), f);
                    assert.equal((await t.get(`/icons/pack/${f}`)).status, 200, `${f} is served`);
                }
            }
            assert.equal((html.match(new RegExp(`<small>${n} of ${n}</small>`, 'g')) || []).length, 4, 'the four line styles draw every glyph');
            assert.ok(html.includes('href="/api/v1/glyphs/parity"'));
        });
    } finally {
        await t.close();
    }
    done();
})().catch((err) => { console.error(err); process.exit(1); });
