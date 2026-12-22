'use strict';
/**
 * Code-point parity (plan 147: "WOFF2/TTF/OTF match SVG with immutable code points"): every font openvibe-shared ships
 * is opened and its character map read, and each is held to the glyph set and to glyph-codepoints.json. A glyph is in
 * a font when its code point maps to a drawn glyph there; a font that misses one, or maps a code point no glyph owns,
 * says which. Nothing is assumed from a file's name or size: the numbers are read from the bytes.
 *
 *   cmapOf(buffer)    → Map(code point → glyph id) from a TrueType or OpenType file (cmap formats 4 and 12)
 *   check({ names, codepoints, fonts })  → { ok, glyphs, codepoints: { ok, missing, unique }, fonts: [...] }
 *   report()          → check() on the files this site serves, read once
 *
 * WOFF2 files are compressed copies of the same outlines; the TTF and OTF beside each one are what is measured.
 */
const fs = require('fs');

/** The Unicode character map of an sfnt file (TTF or OTF). Throws on a file that is not one. */
function cmapOf(buf) {
    const tag = buf.toString('latin1', 0, 4);
    if (buf.length < 12 || (buf.readUInt32BE(0) !== 0x00010000 && tag !== 'OTTO' && tag !== 'true')) throw new Error('not a TrueType or OpenType file');
    let table = -1;
    for (let i = 0, n = buf.readUInt16BE(4); i < n; i++) {
        const rec = 12 + 16 * i;
        if (buf.toString('latin1', rec, rec + 4) === 'cmap') table = buf.readUInt32BE(rec + 8);
    }
    if (table < 0) throw new Error('no character map');
    const out = new Map();
    for (let i = 0, n = buf.readUInt16BE(table + 2); i < n; i++) {
        const platform = buf.readUInt16BE(table + 4 + 8 * i), encoding = buf.readUInt16BE(table + 6 + 8 * i);
        if (!(platform === 0 || (platform === 3 && (encoding === 1 || encoding === 10)))) continue;   // Unicode only
        const at = table + buf.readUInt32BE(table + 8 + 8 * i);
        const format = buf.readUInt16BE(at);
        if (format === 4) {
            const segs = buf.readUInt16BE(at + 6) / 2;
            const ends = at + 14, starts = ends + 2 * segs + 2, deltas = starts + 2 * segs, ranges = deltas + 2 * segs;
            for (let s = 0; s < segs; s++) {
                const end = buf.readUInt16BE(ends + 2 * s), start = buf.readUInt16BE(starts + 2 * s);
                const delta = buf.readInt16BE(deltas + 2 * s), range = buf.readUInt16BE(ranges + 2 * s);
                for (let c = start; c <= end && c !== 0xFFFF; c++) {
                    let gid;
                    if (!range) gid = (c + delta) & 0xFFFF;
                    else {
                        const g = buf.readUInt16BE(ranges + 2 * s + range + 2 * (c - start));
                        gid = g ? (g + delta) & 0xFFFF : 0;
                    }
                    if (gid) out.set(c, gid);
                }
            }
        } else if (format === 12) {
            for (let g = 0, groups = buf.readUInt32BE(at + 12); g < groups; g++) {
                const rec = at + 16 + 12 * g;
                const start = buf.readUInt32BE(rec), end = buf.readUInt32BE(rec + 4), first = buf.readUInt32BE(rec + 8);
                for (let c = start; c <= end; c++) if (first + c - start) out.set(c, first + c - start);
            }
        }
    }
    return out;
}

const hex = (cp) => cp.toString(16).toUpperCase().padStart(4, '0');

/**
 * names: the glyph set; codepoints: { name: 'E001' }; fonts: [{ file, style, buffer }]. The code points must cover
 * every glyph, once each; each font must map exactly those code points (a private-use code point no glyph owns is a
 * leftover). The ASCII a font may carry for its own sake is not counted.
 */
function check({ names, codepoints, fonts }) {
    const missing = names.filter((n) => !/^[0-9A-F]{4,6}$/i.test(String(codepoints[n] || '')));
    const owned = new Map(names.filter((n) => !missing.includes(n)).map((n) => [parseInt(codepoints[n], 16), n]));
    const unique = owned.size === names.length - missing.length;
    const files = fonts.map(({ file, style, buffer }) => {
        let map;
        try { map = cmapOf(buffer); } catch (err) { return { file, style, ok: false, error: err.message, mapped: 0, missing: [], extra: [] }; }
        const lost = [...owned].filter(([cp]) => !map.has(cp)).map(([, n]) => n);
        const extra = [...map.keys()].filter((cp) => cp >= 0xE000 && cp <= 0xF8FF && !owned.has(cp)).map((cp) => `U+${hex(cp)}`);
        return { file, style, ok: !lost.length && !extra.length, mapped: owned.size - lost.length, missing: lost, extra };
    });
    const cpOk = !missing.length && unique;
    return { ok: cpOk && files.length > 0 && files.every((f) => f.ok), glyphs: names.length, codepoints: { ok: cpOk, missing, unique }, fonts: files };
}

let cached = null;
/** The check on the served files (export.js FONTS), read once per process: the files only change with a release. */
function report() {
    if (cached) return cached;
    const glyphs = require('openvibe-shared/glyphs');
    const ex = require('./export');
    let codepoints = {};
    try { codepoints = JSON.parse(fs.readFileSync(ex.PACK['glyph-codepoints.json'].path, 'utf8')).glyphs || {}; } catch { codepoints = {}; }
    const fonts = Object.entries(ex.PACK).filter(([f]) => /\.(ttf|otf)$/.test(f)).map(([file, p]) => {
        let buffer;
        try { buffer = fs.readFileSync(p.path); } catch { buffer = Buffer.alloc(0); }
        return { file, style: p.style || 'regular', buffer };
    });
    cached = check({ names: glyphs.NAMES, codepoints, fonts });
    return cached;
}

module.exports = { cmapOf, check, report };
