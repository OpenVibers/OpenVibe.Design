'use strict';
/**
 * Code-point parity (plan 147: "WOFF2/TTF/OTF match SVG with immutable code points"): every font file this site serves
 * (WOFF2, TTF and OTF, all five styles) is opened and each of its Unicode character maps read, and each is held to the
 * glyph set and to glyph-codepoints.json. A glyph is in a font when its code point maps to a drawn glyph in every
 * Unicode map the font carries: a renderer picks one of them (Windows the 3/10 or 3/1 map, others the platform 0
 * map), so a glyph missing from any one of them is missing for someone. A font that misses one, or maps a code point no
 * glyph owns, says which. Nothing is assumed from a file's name or size: the numbers are read from the bytes.
 *
 *   cmapsOf(buffer)   → [{ platform, encoding, format, map: Map(code point → glyph id) }]: every Unicode map of a
 *                       TrueType, OpenType or WOFF2 file (formats 4, 6 and 12); throws on a file it cannot read whole
 *   cmapOf(buffer)    → the map a renderer prefers (3/10, then platform 0, then 3/1)
 *   check({ names, codepoints, fonts })  → { ok, glyphs, codepoints: { ok, missing, unique }, fonts: [...] }
 *   served()          → [{ file, style, path }]: the fonts of every style, under the names /icons/pack serves
 *   load(list)        → check() on those files; report() → load(served()), read once
 */
const fs = require('fs');
const zlib = require('zlib');

const UNICODE = (platform, encoding) => (platform === 0 && encoding !== 5 && encoding !== 14) || (platform === 3 && (encoding === 1 || encoding === 10));

/** The cmap table of an sfnt (TTF/OTF) or WOFF2 file, as its own buffer. */
function cmapTable(buf) {
    if (buf.length < 12) throw new Error('not a TrueType, OpenType or WOFF2 file');
    const tag = buf.toString('latin1', 0, 4);
    if (tag === 'wOF2') return woff2Cmap(buf);
    if (buf.readUInt32BE(0) !== 0x00010000 && tag !== 'OTTO' && tag !== 'true') throw new Error('not a TrueType, OpenType or WOFF2 file');
    const n = buf.readUInt16BE(4);
    if (12 + 16 * n > buf.length) throw new Error('table directory past the end of the file');
    for (let i = 0; i < n; i++) {
        const rec = 12 + 16 * i;
        if (buf.toString('latin1', rec, rec + 4) !== 'cmap') continue;
        const at = buf.readUInt32BE(rec + 8), len = buf.readUInt32BE(rec + 12);
        if (at + len > buf.length) throw new Error('character map past the end of the file');
        return buf.subarray(at, at + len);
    }
    throw new Error('no character map');
}

// WOFF2 (W3C WOFF File Format 2.0, section 5): a table directory, then every table brotli-compressed in one stream, in
// directory order and without padding. The cmap is never transformed, so it is read straight from that stream.
function woff2Cmap(buf) {
    if (buf.length < 48) throw new Error('WOFF2 header cut short');
    if (buf.toString('latin1', 4, 8) === 'ttcf') throw new Error('a WOFF2 font collection, not one font');
    const numTables = buf.readUInt16BE(12), compressed = buf.readUInt32BE(20);
    let p = 48;
    const base128 = () => {
        let v = 0;
        for (let i = 0; i < 5; i++) {
            if (p >= buf.length) throw new Error('WOFF2 table directory cut short');
            const c = buf[p++];
            if (i === 0 && c === 0x80) throw new Error('WOFF2 length with a leading zero');
            v = v * 128 + (c & 0x7F);
            if (!(c & 0x80)) return v;
        }
        throw new Error('WOFF2 length longer than five bytes');
    };
    let offset = 0, cmap = null;
    for (let i = 0; i < numTables; i++) {
        if (p >= buf.length) throw new Error('WOFF2 table directory cut short');
        const flags = buf[p++];
        let tag = flags & 0x3F;
        if (tag === 0x3F) { tag = buf.toString('latin1', p, p + 4); p += 4; }
        const transform = flags >> 6;
        const length = base128();
        const transformed = tag === 10 || tag === 11 ? transform !== 3 : transform !== 0;   // glyf and loca: 0 is the transform
        const stored = transformed ? base128() : length;
        if (tag === 0 || tag === 'cmap') {
            if (transformed) throw new Error('WOFF2 character map is transformed');
            cmap = { offset, length: stored };
        }
        offset += stored;
    }
    if (!cmap) throw new Error('no character map');
    if (p + compressed > buf.length) throw new Error('WOFF2 data cut short');
    let tables;
    try { tables = zlib.brotliDecompressSync(buf.subarray(p, p + compressed), { maxOutputLength: Math.max(offset, 1) }); }
    catch { throw new Error('WOFF2 data does not decompress'); }
    if (tables.length !== offset) throw new Error('WOFF2 data is not the size its directory says');
    return tables.subarray(cmap.offset, cmap.offset + cmap.length);
}

/** One subtable at `at` in the cmap table `t`, as Map(code point → glyph id). */
function subtable(t, at, format) {
    const out = new Map();
    if (format === 4) {
        const segs = t.readUInt16BE(at + 6) / 2;
        const ends = at + 14, starts = ends + 2 * segs + 2, deltas = starts + 2 * segs, ranges = deltas + 2 * segs;
        if (ranges + 2 * segs > t.length) throw new Error('format 4 map past the end of its table');
        let last = -1;
        for (let s = 0; s < segs; s++) {
            const end = t.readUInt16BE(ends + 2 * s), start = t.readUInt16BE(starts + 2 * s);
            const delta = t.readInt16BE(deltas + 2 * s), range = t.readUInt16BE(ranges + 2 * s);
            if (start > end || start <= last) throw new Error('format 4 segments out of order');
            last = end;
            for (let c = start; c <= end && c !== 0xFFFF; c++) {
                let gid;
                if (!range) gid = (c + delta) & 0xFFFF;
                else {
                    const g = t.readUInt16BE(ranges + 2 * s + range + 2 * (c - start));
                    gid = g ? (g + delta) & 0xFFFF : 0;
                }
                if (gid) out.set(c, gid);
            }
        }
    } else if (format === 6) {
        const first = t.readUInt16BE(at + 6), count = t.readUInt16BE(at + 8);
        if (first + count > 0x10000 || at + 10 + 2 * count > t.length) throw new Error('format 6 map past its range');
        for (let i = 0; i < count; i++) { const gid = t.readUInt16BE(at + 10 + 2 * i); if (gid) out.set(first + i, gid); }
    } else if (format === 12) {
        const groups = t.readUInt32BE(at + 12);
        if (at + 16 + 12 * groups > t.length) throw new Error('format 12 map past the end of its table');
        let last = -1;
        for (let g = 0; g < groups; g++) {
            const rec = at + 16 + 12 * g;
            const start = t.readUInt32BE(rec), end = t.readUInt32BE(rec + 4), first = t.readUInt32BE(rec + 8);
            if (start > end || end > 0x10FFFF || start <= last) throw new Error('format 12 groups out of order or past U+10FFFF');
            last = end;
            for (let c = start; c <= end; c++) if (first + c - start) out.set(c, first + c - start);
        }
    } else {
        throw new Error(`character map format ${format} is not read`);
    }
    return out;
}

/** Every Unicode map of a TTF, OTF or WOFF2 file. Throws on a file that is not one, or has none, or one cut short. */
function cmapsOf(buf) {
    const t = cmapTable(buf);
    if (t.length < 4) throw new Error('character map cut short');
    const n = t.readUInt16BE(2);
    if (4 + 8 * n > t.length) throw new Error('character map cut short');
    const maps = [];
    for (let i = 0; i < n; i++) {
        const platform = t.readUInt16BE(4 + 8 * i), encoding = t.readUInt16BE(6 + 8 * i);
        if (!UNICODE(platform, encoding)) continue;
        const at = t.readUInt32BE(8 + 8 * i);
        if (at + 2 > t.length) throw new Error('character map cut short');
        const format = t.readUInt16BE(at);
        maps.push({ platform, encoding, format, map: subtable(t, at, format) });
    }
    if (!maps.length) throw new Error('no Unicode character map');
    return maps;
}

const RANK = (m) => (m.platform === 3 && m.encoding === 10 ? 0 : m.platform === 0 ? 1 : 2);
/** The Unicode map a renderer prefers: 3/10 (full Unicode), then platform 0, then 3/1 (the BMP). */
function cmapOf(buf) {
    return cmapsOf(buf).slice().sort((a, b) => RANK(a) - RANK(b))[0].map;
}

const hex = (cp) => cp.toString(16).toUpperCase().padStart(4, '0');
const PUA = (cp) => (cp >= 0xE000 && cp <= 0xF8FF) || (cp >= 0xF0000 && cp <= 0xFFFFD) || (cp >= 0x100000 && cp <= 0x10FFFD);

/**
 * names: the glyph set; codepoints: { name: 'E001' }; fonts: [{ file, style, buffer }] (a buffer of null is a file
 * that is not there). The code points must cover every glyph, once each; each Unicode map of each font must map exactly
 * those code points (a private-use code point no glyph owns is a leftover). The ASCII a font may carry for its own sake
 * is not counted. A file's `mapped` is how many of the glyph set it carries at their code points: a glyph with no code
 * point is carried by none, so the count never says more than was read.
 */
function check({ names, codepoints, fonts }) {
    const missing = names.filter((n) => !/^[0-9A-F]{4,6}$/i.test(String(codepoints[n] || '')));
    const owned = new Map(names.filter((n) => !missing.includes(n)).map((n) => [parseInt(codepoints[n], 16), n]));
    const unique = owned.size === names.length - missing.length;
    const files = fonts.map(({ file, style, buffer }) => {
        if (!buffer) return { file, style, ok: false, error: 'file missing', mapped: 0, missing: [], extra: [] };
        let maps;
        try { maps = cmapsOf(buffer); } catch (err) { return { file, style, ok: false, error: err.message, mapped: 0, missing: [], extra: [] }; }
        const lost = [...owned].filter(([cp]) => maps.some((m) => !m.map.has(cp))).map(([, n]) => n);
        const extra = [...new Set(maps.flatMap((m) => [...m.map.keys()]))].filter((cp) => PUA(cp) && !owned.has(cp)).sort((a, b) => a - b).map((cp) => `U+${hex(cp)}`);
        const carried = [...owned.values()].filter((n) => !lost.includes(n)).length;
        return { file, style, ok: !lost.length && !extra.length, mapped: carried, missing: lost, extra, maps: maps.map((m) => `${m.platform}/${m.encoding} format ${m.format}`) };
    });
    const cpOk = !missing.length && unique;
    return { ok: cpOk && files.length > 0 && files.every((f) => f.ok), glyphs: names.length, codepoints: { ok: cpOk, missing, unique }, fonts: files };
}

/** The fonts of every style, under the names /icons/pack serves them (export.js fontsOf), with the path each is read from. */
function served() {
    const ex = require('./export');
    return ex.FONT_STYLES.flatMap((style) => Object.values(ex.fontsOf(style)).map((file) => ({ file, style, path: ex.PACK[file] && ex.PACK[file].path })));
}

/** check() on [{ file, style, path }]: each file read from disk; one that is not there is named as missing. */
function load(list) {
    const glyphs = require('openvibe-shared/glyphs');
    const ex = require('./export');
    let codepoints = {};
    try { codepoints = JSON.parse(fs.readFileSync(ex.PACK['glyph-codepoints.json'].path, 'utf8')).glyphs || {}; } catch { codepoints = {}; }
    const fonts = list.map(({ file, style, path }) => {
        let buffer = null;
        try { if (path) buffer = fs.readFileSync(path); } catch { buffer = null; }
        return { file, style, buffer };
    });
    return check({ names: glyphs.NAMES, codepoints, fonts });
}

let cached = null;
/** The check on the served files, read once per process: the files only change with a release. */
function report() {
    if (!cached) cached = load(served());
    return cached;
}

module.exports = { cmapsOf, cmapOf, check, served, load, report };
