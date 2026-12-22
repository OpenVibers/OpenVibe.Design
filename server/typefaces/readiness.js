'use strict';
/**
 * Is a typeface the model drew ready for brand and UI text? (plan 289: evaluate font authoring)
 *
 * Making a font file is not the same as making a usable typeface. This reads one face and says, in plain
 * words, which of the five things it needs are true, so nobody calls it ready on the strength of a download:
 *
 *   coverage    every character the maker promises (CHARSET) has an outline
 *   readable    the letters and digits are not drawn the same (a row of blocks is a font file, not a face)
 *   consistent  capitals share one cap height and one baseline, small letters share one x-height
 *   licence     the open face it started from allows the licence it is offered under, and its name is not
 *               the base's (an OFL font's name may be a Reserved Font Name); a base the catalog does not
 *               know cannot be vouched for
 *   export      the OTF (desktop, iOS, Android) reads back with every drawn character mapped, and the WOFF2
 *               (the web) is a WOFF2
 *
 * One more is reported but does not block: variants. The maker draws one style (Regular); a brand or UI
 * family usually wants a bold too, and saying so is part of being honest about "ready".
 *
 *   evaluate({ face, compiled, base }) -> { ready, label, checks: [{ id, ok, blocking, title, words }] }
 *
 * `base` is the catalog entry of the face it started from ({ family, license }) or null; pure, no I/O.
 */
const opentype = require('opentype.js');
const glyph = require('./glyph');
const { CHARSET } = require('./compile');

/** How far a capital's top, bottom or a small letter's top may stray from the face's own, as a share of the em. */
const DRIFT = 0.06;
/** Capitals with a flat top and a flat foot: the letters a cap height and a baseline are read from. */
const FLAT_CAPS = 'EFHIKLMNTXZ';
/** Small letters with a flat top at the x-height. */
const FLAT_SMALL = 'mnrvwxz';
/** Characters that may share one outline: they look alike in many good faces. */
const ALIKE = [new Set(['l', 'I', '1']), new Set(['0', 'O', 'o'])];
/** Which licence a face drawn from a base may be offered under: OFL stays OFL, UFL stays UFL; Apache allows either. */
const OUTPUT_LICENCES = { 'OFL-1.1': ['OFL-1.1'], 'UFL-1.0': ['UFL-1.0'], 'Apache-2.0': ['Apache-2.0', 'OFL-1.1'] };

const median = (xs) => { const s = xs.slice().sort((a, b) => a - b); return s.length ? s[Math.floor(s.length / 2)] : 0; };
const list = (chars, max = 12) => chars.slice(0, max).join(' ') + (chars.length > max ? ' and ' + (chars.length - max) + ' more' : '');

/** The face's glyphs, read again (a stored outline is data) with their bounds. */
function readGlyphs(face) {
    const out = new Map();
    for (const g of Array.isArray(face && face.glyphs) ? face.glyphs : []) {
        const char = String(g && g.char != null ? g.char : '');
        if (!char || out.has(char)) continue;
        const r = glyph.clean(g.d);
        if (r.ok) out.set(char, r.glyph);
    }
    return out;
}

function coverage(glyphs) {
    const missing = [...CHARSET].filter((c) => !glyphs.has(c));
    return missing.length
        ? { ok: false, words: 'Not drawn yet: ' + list(missing) + '.' }
        : { ok: true, words: 'All ' + CHARSET.length + ' letters, digits and marks are drawn.' };
}

function readable(glyphs) {
    const byShape = new Map();
    for (const c of 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789') {
        const g = glyphs.get(c);
        if (!g) continue;
        const key = String(g.d).replace(/\s+/g, ' ').trim();
        byShape.set(key, (byShape.get(key) || []).concat(c));
    }
    const same = [];
    for (const chars of byShape.values()) {
        if (chars.length < 2 || ALIKE.some((set) => chars.every((c) => set.has(c)))) continue;
        same.push(...chars);
    }
    return same.length
        ? { ok: false, words: 'These are drawn the same, so a reader cannot tell them apart: ' + list(same) + '.' }
        : { ok: true, words: 'Every letter and digit has its own shape.' };
}

function consistent(glyphs) {
    const limit = glyph.UPEM * DRIFT;
    const off = [];
    const caps = [...FLAT_CAPS].filter((c) => glyphs.has(c));
    const capTop = median(caps.map((c) => glyphs.get(c).bounds.y2));
    for (const c of caps) {
        const b = glyphs.get(c).bounds;
        if (Math.abs(b.y2 - capTop) > limit || Math.abs(b.y1) > limit) off.push(c);
    }
    const small = [...FLAT_SMALL].filter((c) => glyphs.has(c));
    const xTop = median(small.map((c) => glyphs.get(c).bounds.y2));
    for (const c of small) {
        const b = glyphs.get(c).bounds;
        if (Math.abs(b.y2 - xTop) > limit || Math.abs(b.y1) > limit) off.push(c);
    }
    if (caps.length < 3 || small.length < 3) return { ok: false, words: 'Too few letters are drawn to measure the cap height and the x-height.' };
    if (small.length && xTop >= capTop - limit) return { ok: false, words: 'The small letters are as tall as the capitals, so words read as all capitals.' };
    return off.length
        ? { ok: false, words: 'Off the shared height or the baseline: ' + list(off) + '. Redraw them to match.' }
        : { ok: true, words: 'Capitals share one height and baseline; small letters share one x-height.' };
}

function licence(face, base) {
    const offered = String(face.license || '');
    if (!face.baseFamily) return { ok: true, words: 'Drawn from a description, not from another font, and offered under the ' + offered + '.' };
    if (!base) return { ok: false, words: 'It says it is based on ' + face.baseFamily + ', which is not in the open font library, so its licence cannot be checked.' };
    const allowed = OUTPUT_LICENCES[base.license] || [];
    if (!allowed.includes(offered)) return { ok: false, words: base.family + ' is under the ' + base.license + ', which does not allow offering a font drawn from it under the ' + offered + '.' };
    const words = String(base.family).toLowerCase().split(/\s+/).filter((w) => w.length > 2 && !['sans', 'serif', 'mono', 'one', 'display'].includes(w));
    const name = String(face.name || '').toLowerCase();
    if (base.license === 'OFL-1.1' && words.some((w) => name.includes(w))) {
        return { ok: false, words: 'The name repeats ' + base.family + '. A font drawn from an OFL font may not carry its reserved name; give it its own.' };
    }
    return { ok: true, words: 'Drawn from ' + base.family + ' (' + base.license + '), offered under the ' + offered + ', with its own name.' };
}

function exported(glyphs, compiled) {
    if (!compiled || !compiled.ok || !compiled.otf || !compiled.woff2) return { ok: false, words: 'The font files could not be built.' };
    if (compiled.woff2.slice(0, 4).toString('latin1') !== 'wOF2') return { ok: false, words: 'The web file is not a WOFF2.' };
    let font;
    try {
        const b = compiled.otf;
        font = opentype.parse(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength));
    } catch { return { ok: false, words: 'The OTF does not read back.' }; }
    const lost = [...glyphs.keys()].filter((c) => !(font.charToGlyphIndex(c) > 0));
    return lost.length
        ? { ok: false, words: 'Drawn but missing from the OTF: ' + list(lost) + '.' }
        : { ok: true, words: 'The OTF (desktop and phones) and the WOFF2 (the web) carry every drawn character.' };
}

function evaluate({ face = {}, compiled = null, base = null } = {}) {
    const glyphs = readGlyphs(face);
    const checks = [
        { id: 'coverage', title: 'Every character', ...coverage(glyphs) },
        { id: 'readable', title: 'Readable', ...readable(glyphs) },
        { id: 'consistent', title: 'One rhythm', ...consistent(glyphs) },
        { id: 'licence', title: 'Licence', ...licence(face, base) },
        { id: 'export', title: 'Web and native files', ...exported(glyphs, compiled) },
    ].map((c) => ({ ...c, blocking: true }));
    checks.push({ id: 'variants', title: 'Styles', blocking: false, ok: false,
        words: 'One style, Regular. A brand or UI family usually needs a bold too; the maker does not draw one yet.' });
    const failing = checks.filter((c) => c.blocking && !c.ok).length;
    return {
        ready: failing === 0,
        label: failing === 0 ? 'Ready for brand and UI text, in one style' : 'Not ready yet: ' + failing + (failing === 1 ? ' thing' : ' things') + ' to fix',
        checks,
    };
}

module.exports = { evaluate, OUTPUT_LICENCES, DRIFT };
