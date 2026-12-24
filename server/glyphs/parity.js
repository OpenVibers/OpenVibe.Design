'use strict';
/**
 * Code-point parity (plan 147: "WOFF2/TTF/OTF match SVG with immutable code points"): every font file this site serves
 * (WOFF2, TTF and OTF, all five styles) is opened and each of its Unicode character maps read, and each is held to the
 * glyph set and to glyph-codepoints.json. A glyph is in a font when its code point maps to a glyph that draws something
 * in every Unicode map the font carries: a renderer picks one of them (Windows the 3/10 or 3/1 map, others the platform 0
 * map), so a glyph missing from any one of them is missing for someone, and a code point mapped to an empty outline shows
 * nothing (the solid style's glyphs with no solid drawing, 12-22). A font that misses one, maps one to nothing, or maps a
 * code point no glyph owns, says which. Nothing is assumed from a file's name or size: the numbers are read from the bytes.
 *
 *   cmapsOf(buffer)   → [{ platform, encoding, format, map: Map(code point → glyph id) }]: every Unicode map of a
 *                       TrueType, OpenType or WOFF2 file (formats 4, 6 and 12); throws on a file it cannot read whole
 *   cmapOf(buffer)    → the map a renderer prefers (3/10, then platform 0, then 3/1)
 *   outlinesOf(buffer) → { count, drawn(gid) }: whether each glyph draws a contour, line or curve (glyf, WOFF2's
 *                       transformed glyf, or CFF); throws on outlines it cannot read
 *   check({ names, codepoints, fonts })  → { ok, glyphs, codepoints: { ok, missing, unique }, fonts: [...], styles: [...] }
 *   served()          → [{ file, style, path }]: the fonts of every style, under the names /icons/pack serves
 *   load(list)        → check() on those files; report() → load(served()), read once
 */
const fs = require('fs');
const zlib = require('zlib');

const UNICODE = (platform, encoding) => (platform === 0 && encoding !== 5 && encoding !== 14) || (platform === 3 && (encoding === 1 || encoding === 10));

// WOFF2's known-table tags, by the index its directory gives them (W3C WOFF2, section 5.1).
const WOFF2_TAGS = ['cmap', 'head', 'hhea', 'hmtx', 'maxp', 'name', 'OS/2', 'post', 'cvt ', 'fpgm', 'glyf', 'loca', 'prep', 'CFF ', 'VORG', 'EBDT',
    'EBLC', 'gasp', 'hdmx', 'kern', 'LTSH', 'PCLT', 'VDMX', 'vhea', 'vmtx', 'BASE', 'GDEF', 'GPOS', 'GSUB', 'EBSC', 'JSTF', 'MATH', 'CBDT', 'CBLC',
    'COLR', 'CPAL', 'SVG ', 'sbix', 'acnt', 'avar', 'bdat', 'bloc', 'bsln', 'cvar', 'fdsc', 'feat', 'fmtx', 'fvar', 'gvar', 'hsty', 'just', 'lcar',
    'mort', 'morx', 'opbd', 'prop', 'trak', 'Zapf', 'Silf', 'Glat', 'Gloc', 'Feat', 'Sill'];
const NAMED = { cmap: 'character map' };

/**
 * The tables of an sfnt (TTF/OTF) or WOFF2 file: { get(tag) → Buffer or null, transformed: Set(tag) }. A table that
 * reaches past the end of the file is refused when it is asked for.
 */
function tablesOf(buf) {
    if (buf.length < 12) throw new Error('not a TrueType, OpenType or WOFF2 file');
    const tag = buf.toString('latin1', 0, 4);
    if (tag === 'wOF2') return woff2Tables(buf);
    if (buf.readUInt32BE(0) !== 0x00010000 && tag !== 'OTTO' && tag !== 'true') throw new Error('not a TrueType, OpenType or WOFF2 file');
    const n = buf.readUInt16BE(4);
    if (12 + 16 * n > buf.length) throw new Error('table directory past the end of the file');
    const dir = new Map();
    for (let i = 0; i < n; i++) {
        const rec = 12 + 16 * i;
        dir.set(buf.toString('latin1', rec, rec + 4), { at: buf.readUInt32BE(rec + 8), len: buf.readUInt32BE(rec + 12) });
    }
    return {
        transformed: new Set(),
        get(t) {
            const d = dir.get(t);
            if (!d) return null;
            if (d.at + d.len > buf.length) throw new Error(`${NAMED[t] || `${t.trim()} table`} past the end of the file`);
            return buf.subarray(d.at, d.at + d.len);
        },
    };
}

// WOFF2 (W3C WOFF File Format 2.0, section 5): a table directory, then every table brotli-compressed in one stream, in
// directory order and without padding. The cmap is never transformed; glyf and loca usually are (read by outlinesOf).
function woff2Tables(buf) {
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
    let offset = 0;
    const dir = new Map(), transformed = new Set();
    for (let i = 0; i < numTables; i++) {
        if (p >= buf.length) throw new Error('WOFF2 table directory cut short');
        const flags = buf[p++];
        let tag = WOFF2_TAGS[flags & 0x3F];
        if ((flags & 0x3F) === 0x3F) { if (p + 4 > buf.length) throw new Error('WOFF2 table directory cut short'); tag = buf.toString('latin1', p, p + 4); p += 4; }
        const transform = flags >> 6;
        const length = base128();
        const isGlyf = tag === 'glyf' || tag === 'loca';
        const xf = isGlyf ? transform !== 3 : transform !== 0;   // glyf and loca: 0 is the transform, 3 none
        const stored = xf ? base128() : length;
        if (tag !== undefined) dir.set(tag, { offset, length: stored });
        if (xf) transformed.add(tag);
        offset += stored;
    }
    if (dir.has('cmap') && transformed.has('cmap')) throw new Error('WOFF2 character map is transformed');
    if (!dir.has('cmap')) throw new Error('no character map');
    if (p + compressed > buf.length) throw new Error('WOFF2 data cut short');
    let tables;
    try { tables = zlib.brotliDecompressSync(buf.subarray(p, p + compressed), { maxOutputLength: Math.max(offset, 1) }); }
    catch { throw new Error('WOFF2 data does not decompress'); }
    if (tables.length !== offset) throw new Error('WOFF2 data is not the size its directory says');
    return { transformed, get(t) { const d = dir.get(t); return d ? tables.subarray(d.offset, d.offset + d.length) : null; } };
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
    return mapsOf(tablesOf(buf));
}

function mapsOf(tables) {
    const t = tables.get('cmap');
    if (!t) throw new Error('no character map');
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

// ── Outlines: which glyph ids draw something ───────────────────────────────────────────────────────────────────────
// A code point mapped to a glyph with no outline shows nothing, so a map alone does not say a glyph is in a font: each
// mapped glyph's outline is read too. TrueType: its glyf entry has a contour (a composite, a component that has one).
// WOFF2: the transformed glyf's contour counts and composite stream (W3C WOFF2, section 5.1), or the plain glyf. CFF: its
// Type 2 charstring draws a line or a curve (moves and hints alone draw nothing). Colour and bitmap tables are not read:
// a font is held to its outlines.

/** One composite glyph's components, read from `b` at `p`: { gids, end }. */
function components(b, p, limit) {
    const gids = [];
    for (let more = true; more;) {
        if (p + 4 > limit) throw new Error('composite glyph cut short');
        const flags = b.readUInt16BE(p);
        gids.push(b.readUInt16BE(p + 2));
        p += 4 + (flags & 0x0001 ? 4 : 2) + (flags & 0x0008 ? 2 : flags & 0x0040 ? 4 : flags & 0x0080 ? 8 : 0);
        more = Boolean(flags & 0x0020);
    }
    if (p > limit) throw new Error('composite glyph cut short');
    return { gids, end: p };
}

/** kind(gid) → 'simple' | 'empty' | [component gids], over `count` glyphs → drawn(gid), a composite drawn when a part is. */
function drawnBy(count, kind) {
    const memo = new Map();
    const drawn = (gid, depth = 0) => {
        if (!(gid >= 0 && gid < count)) return false;
        if (memo.has(gid)) return memo.get(gid);
        if (depth > 16) throw new Error('composite glyphs nested too deep or in a loop');
        const k = kind(gid);
        const v = k === 'simple' ? true : k === 'empty' ? false : k.some((g) => drawn(g, depth + 1));
        memo.set(gid, v);
        return v;
    };
    return drawn;
}

function glyfOutlines(tables) {
    const head = tables.get('head'), maxp = tables.get('maxp'), loca = tables.get('loca'), glyf = tables.get('glyf');
    if (!head || head.length < 54 || !maxp || maxp.length < 6 || !loca) throw new Error('TrueType outline tables missing or cut short');
    const count = maxp.readUInt16BE(4), long = head.readInt16BE(50) === 1;
    if (loca.length < (count + 1) * (long ? 4 : 2)) throw new Error('loca table cut short');
    const at = (i) => (long ? loca.readUInt32BE(4 * i) : 2 * loca.readUInt16BE(2 * i));
    const drawn = drawnBy(count, (gid) => {
        const start = at(gid), end = at(gid + 1);
        if (end <= start) return 'empty';
        if (end > glyf.length || end - start < 10) throw new Error('glyf entry past the end of its table');
        const contours = glyf.readInt16BE(start);
        if (contours > 0) return 'simple';
        if (contours === 0) return 'empty';
        return components(glyf, start + 10, end).gids;
    });
    return { count, drawn };
}

function woff2GlyfOutlines(g) {
    if (g.length < 36) throw new Error('WOFF2 glyf cut short');
    const count = g.readUInt16BE(4);
    const sizes = Array.from({ length: 7 }, (_, i) => g.readUInt32BE(8 + 4 * i));
    const contoursAt = 36, compositeAt = 36 + sizes[0] + sizes[1] + sizes[2] + sizes[3], compositeEnd = compositeAt + sizes[4];
    if (sizes[0] < 2 * count || compositeEnd > g.length) throw new Error('WOFF2 glyf streams past the end of the table');
    const kinds = new Array(count);
    let p = compositeAt;
    for (let gid = 0; gid < count; gid++) {
        const contours = g.readInt16BE(contoursAt + 2 * gid);
        if (contours > 0) kinds[gid] = 'simple';
        else if (contours === 0) kinds[gid] = 'empty';
        else if (contours === -1) { const c = components(g, p, compositeEnd); kinds[gid] = c.gids; p = c.end; }
        else throw new Error('WOFF2 glyf contour count not read');
    }
    return { count, drawn: drawnBy(count, (gid) => kinds[gid]) };
}

/** A CFF INDEX at `p`: { items: [Buffer], end }. */
function cffIndex(c, p) {
    if (p + 2 > c.length) throw new Error('CFF index cut short');
    const count = c.readUInt16BE(p);
    if (!count) return { items: [], end: p + 2 };
    const size = c[p + 2];
    if (size < 1 || size > 4) throw new Error('CFF index offset size out of range');
    const offs = p + 3, data = offs + (count + 1) * size - 1;
    if (offs + (count + 1) * size > c.length) throw new Error('CFF index cut short');
    const off = (i) => c.readUIntBE(offs + i * size, size);
    const items = [];
    for (let i = 0; i < count; i++) {
        const a = data + off(i), b = data + off(i + 1);
        if (b < a || b > c.length) throw new Error('CFF index entry past the end of the table');
        items.push(c.subarray(a, b));
    }
    return { items, end: data + off(count) };
}

/** A CFF DICT as Map(operator → [operands]); an escaped operator is 1200 + its second byte. */
function cffDict(d) {
    const out = new Map();
    let ops = [];
    for (let p = 0; p < d.length;) {
        const b = d[p];
        if (b <= 21) { const op = b === 12 ? 1200 + d[p + 1] : b; p += b === 12 ? 2 : 1; out.set(op, ops); ops = []; }
        else if (b === 28) { ops.push(d.readInt16BE(p + 1)); p += 3; }
        else if (b === 29) { ops.push(d.readInt32BE(p + 1)); p += 5; }
        else if (b === 30) { p++; while (p < d.length && (d[p] & 0x0F) !== 0x0F && (d[p] >> 4) !== 0x0F) p++; p++; ops.push(0); }
        else if (b >= 32 && b <= 246) { ops.push(b - 139); p++; }
        else if (b >= 247 && b <= 250) { ops.push((b - 247) * 256 + d[p + 1] + 108); p += 2; }
        else if (b >= 251 && b <= 254) { ops.push(-(b - 251) * 256 - d[p + 1] - 108); p += 2; }
        else throw new Error('CFF dictionary not read');
    }
    return out;
}

const DRAWS = new Set([5, 6, 7, 8, 24, 25, 26, 27, 30, 31, 1234, 1235, 1236, 1237]);   // lines, curves, flex
const STEMS = new Set([1, 3, 18, 23]);
const bias = (n) => (n < 1240 ? 107 : n < 33900 ? 1131 : 32768);

/** Whether a Type 2 charstring draws a line or a curve, following its subroutines. */
function charstringDraws(cs, global, local) {
    const st = { stack: [], stems: 0, done: false };
    const run = (code, depth) => {
        if (depth > 10) throw new Error('CFF subroutines nested too deep');
        for (let p = 0; p < code.length && !st.done;) {
            const b = code[p];
            if (b === 28) { st.stack.push(code.readInt16BE(p + 1)); p += 3; continue; }
            if (b >= 32 && b <= 246) { st.stack.push(b - 139); p++; continue; }
            if (b >= 247 && b <= 250) { st.stack.push((b - 247) * 256 + code[p + 1] + 108); p += 2; continue; }
            if (b >= 251 && b <= 254) { st.stack.push(-(b - 251) * 256 - code[p + 1] - 108); p += 2; continue; }
            if (b === 255) { st.stack.push(code.readInt32BE(p + 1) / 65536); p += 5; continue; }
            const op = b === 12 ? 1200 + code[p + 1] : b;
            p += b === 12 ? 2 : 1;
            if (DRAWS.has(op)) return true;
            if (op === 10 || op === 29) {
                const subrs = op === 10 ? local : global;
                const i = st.stack.pop() + bias(subrs.length);
                if (!(i >= 0 && i < subrs.length)) throw new Error('CFF subroutine out of range');
                if (run(subrs[i], depth + 1)) return true;
                continue;
            }
            if (op === 11) return false;   // return
            if (op === 14) {   // endchar; with four more operands it is an accent (seac), not read
                if (st.stack.length >= 4) throw new Error('CFF endchar accent (seac) not read');
                st.done = true; return false;
            }
            if (STEMS.has(op)) st.stems += st.stack.length >> 1;
            else if (op === 19 || op === 20) { st.stems += st.stack.length >> 1; p += (st.stems + 7) >> 3; }
            else if (![4, 21, 22].includes(op)) throw new Error(`CFF charstring operator ${op >= 1200 ? `12 ${op - 1200}` : op} not read`);
            st.stack = [];
        }
        return false;
    };
    return run(cs, 0);
}

function cffOutlines(c) {
    if (c.length < 4 || c[0] !== 1) throw new Error(c.length >= 1 && c[0] === 2 ? 'CFF2 outlines not read' : 'CFF table not read');
    const names = cffIndex(c, c[2]);
    const tops = cffIndex(c, names.end);
    const strings = cffIndex(c, tops.end);
    const global = cffIndex(c, strings.end).items;
    if (tops.items.length !== 1) throw new Error('CFF with other than one font not read');
    const top = cffDict(tops.items[0]);
    if (top.has(1230)) throw new Error('CID-keyed CFF not read');
    if (top.has(1206) && top.get(1206)[0] !== 2) throw new Error('CFF charstrings other than Type 2 not read');
    if (!top.has(17)) throw new Error('CFF without charstrings');
    const charstrings = cffIndex(c, top.get(17)[0]).items;
    let local = [];
    const priv = top.get(18);
    if (priv && priv.length === 2) {
        const [size, at] = priv;
        if (at + size > c.length) throw new Error('CFF private dictionary past the end of the table');
        const pd = cffDict(c.subarray(at, at + size));
        if (pd.has(19)) local = cffIndex(c, at + pd.get(19)[0]).items;
    }
    const memo = new Map();
    return {
        count: charstrings.length,
        drawn(gid) {
            if (!(gid >= 0 && gid < charstrings.length)) return false;
            if (!memo.has(gid)) memo.set(gid, charstringDraws(charstrings[gid], global, local));
            return memo.get(gid);
        },
    };
}

/** { count, drawn(gid) } for a font's outlines: glyf (plain or WOFF2-transformed) or CFF. Throws when it has neither. */
function outlinesFrom(tables) {
    if (tables.get('glyf')) return tables.transformed.has('glyf') ? woff2GlyfOutlines(tables.get('glyf')) : glyfOutlines(tables);
    if (tables.get('CFF ')) return cffOutlines(tables.get('CFF '));
    if (tables.get('CFF2')) throw new Error('CFF2 outlines not read');
    throw new Error('no outlines (glyf or CFF)');
}

/** The outlines of a TTF, OTF or WOFF2 file: { count, drawn(gid) → whether that glyph draws anything }. */
function outlinesOf(buf) {
    return outlinesFrom(tablesOf(buf));
}

const RANK = (m) => (m.platform === 3 && m.encoding === 10 ? 0 : m.platform === 0 ? 1 : 2);
/** The Unicode map a renderer prefers: 3/10 (full Unicode), then platform 0, then 3/1 (the BMP). */
function cmapOf(buf) {
    return cmapsOf(buf).slice().sort((a, b) => RANK(a) - RANK(b))[0].map;
}

const hex = (cp) => cp.toString(16).toUpperCase().padStart(4, '0');
const PUA = (cp) => (cp >= 0xE000 && cp <= 0xF8FF) || (cp >= 0xF0000 && cp <= 0xFFFFD) || (cp >= 0x100000 && cp <= 0x10FFFD);

/**
 * The code-point rule every check shares (the fonts here, the other exports in export-parity.js): a glyph has a code
 * point when glyph-codepoints.json gives it four to six hex digits, and two glyphs share one when the numbers are equal
 * (E001, e001 and 0E001 are one character). missing: glyphs with none; owned: Map(code point → glyph, the last to
 * claim it); reused: the glyphs whose code point an earlier glyph already holds; unique: none is reused.
 */
const VALID_CP = (cp) => /^[0-9A-F]{4,6}$/i.test(String(cp || ''));
function codepointsOf(names, codepoints) {
    const missing = names.filter((n) => !VALID_CP(codepoints[n]));
    const owned = new Map();
    const reused = [];
    for (const n of names) {
        if (missing.includes(n)) continue;
        const cp = parseInt(codepoints[n], 16);
        if (owned.has(cp)) reused.push(n);
        owned.set(cp, n);
    }
    return { missing, owned, reused, unique: !reused.length };
}

/**
 * names: the glyph set; codepoints: { name: 'E001' }; fonts: [{ file, style, buffer }] (a buffer of null is a file
 * that is not there). The code points must cover every glyph, once each; each Unicode map of each font must map exactly
 * those code points (a private-use code point no glyph owns is a leftover), each to a glyph that draws something. The
 * ASCII a font may carry for its own sake is not counted. A file's `mapped` is how many of the glyph set it carries at
 * their code points, `drawn` how many of those have an outline in every map, and `blank` names the ones that map to an
 * empty outline and so show nothing: a glyph with no code point is carried by none, so no count says more than was read.
 * `styles` sums each style's files: `drawn` is the least any of them draws, `blank` every glyph blank in one of them, and
 * a style is ok only when all its files are.
 */
function check({ names, codepoints, fonts }) {
    const { missing, owned, unique } = codepointsOf(names, codepoints);
    const files = fonts.map(({ file, style, buffer }) => {
        const none = { file, style, ok: false, mapped: 0, drawn: 0, missing: [], blank: [], extra: [] };
        if (!buffer) return { ...none, error: 'file missing' };
        let maps, ink;
        try { const tables = tablesOf(buffer); maps = mapsOf(tables); ink = outlinesFrom(tables); }
        catch (err) { return { ...none, error: err.message }; }
        const lost = [...owned].filter(([cp]) => maps.some((m) => !m.map.has(cp))).map(([, n]) => n);
        let blank;
        try { blank = [...owned].filter(([cp, n]) => !lost.includes(n) && maps.some((m) => !ink.drawn(m.map.get(cp)))).map(([, n]) => n); }
        catch (err) { return { ...none, error: err.message }; }
        const extra = [...new Set(maps.flatMap((m) => [...m.map.keys()]))].filter((cp) => PUA(cp) && !owned.has(cp)).sort((a, b) => a - b).map((cp) => `U+${hex(cp)}`);
        const mapped = owned.size - lost.length;
        return { file, style, ok: !lost.length && !extra.length && !blank.length, mapped, drawn: mapped - blank.length, missing: lost, blank, extra, maps: maps.map((m) => `${m.platform}/${m.encoding} format ${m.format}`) };
    });
    const styles = [...new Set(files.map((f) => f.style))].map((style) => {
        const own = files.filter((f) => f.style === style);
        const blank = new Set(own.flatMap((f) => f.blank));
        return { style, ok: own.every((f) => f.ok), drawn: Math.min(...own.map((f) => f.drawn)), blank: names.filter((n) => blank.has(n)), files: own.map((f) => f.file) };
    });
    const cpOk = !missing.length && unique;
    return { ok: cpOk && files.length > 0 && files.every((f) => f.ok), glyphs: names.length, codepoints: { ok: cpOk, missing, unique }, fonts: files, styles };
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

module.exports = { cmapsOf, cmapOf, outlinesOf, check, codepointsOf, VALID_CP, served, load, report };
