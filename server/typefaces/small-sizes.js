'use strict';
/**
 * Can you tell the letters apart at UI sizes? (plan 289: readable brand and UI output.)
 *
 * A face that looks fine at 80 px can still fail in a button label: at 14 or 16 px "I", "l" and "1" may be the
 * same few pixels, "rn" may read as "m". This draws each look-alike pair from the font file itself, at 14 px
 * and at 16 px, with resvg's anti-aliasing and no hinting (as phones and Macs draw text), and counts how many
 * pixels of ink differ between the two.
 *
 *   check(otf) -> { ok, unknown?, why, sizes, pairs: [{ a, b, size, apart, diff }] }
 *   ofCompiled(compile's result) -> the same; a compile that failed is "not known"
 *
 * The two drawings share a baseline and are centred on each other, so a pair only counts as different when a
 * reader could see it: a taller stem, a foot, a slash, a gap. A pair is told apart when at least APART pixels of
 * ink differ (a pixel half covered in one and empty in the other counts as half a pixel).
 *
 * A file that cannot be read, or a font that lacks one of the letters, is not "readable": the check says it does
 * not know, and why.
 */
const opentype = require('opentype.js');

/** The sizes UI text is set in. */
const SIZES = [14, 16];

/** The letters and pairs of letters that look alike in many faces. */
const PAIRS = [
    ['I', 'l'], ['l', '1'], ['I', '1'], ['O', '0'], ['o', '0'],
    ['rn', 'm'], ['cl', 'd'], ['vv', 'w'], ['S', '5'], ['Z', '2'], ['B', '8'], ['g', '9'],
];

/** How many pixels of ink must differ for a reader to tell two drawings apart. */
const APART = 2;

/** How much larger each pair is drawn before it is averaged down to the UI size. */
const SUPER = 8;

let Resvg = null;
function resvg() {
    if (!Resvg) Resvg = require('@resvg/resvg-js').Resvg;
    return Resvg;
}

/** The ink of one string at one size: coverage 0..1 per pixel, on a canvas the same for every string. */
function ink(font, text, size, canvas) {
    // Laid out letter by letter, with each letter's own advance and the font's kerning: the shaping features
    // are not needed for two Latin letters, and opentype.js cannot run some of them.
    const scale = size / font.unitsPerEm;
    const p = new opentype.Path();
    let x = 0, prev = null;
    for (const c of text) {
        const g = font.charToGlyph(c);
        if (prev) x += font.getKerningValue(prev, g) * scale;
        p.extend(g.getPath(x, 0, size));
        x += g.advanceWidth * scale;
        prev = g;
    }
    const box = p.getBoundingBox();
    // Centred across, on a fixed baseline: a taller or lower letter still shows as different. A letter with no ink
    // has no box; it is drawn as nothing.
    const mid = (box.x1 + box.x2) / 2;
    const dx = canvas.w / 2 - (Number.isFinite(mid) ? mid : 0);
    const d = p.toPathData(3);
    // Drawn eight times larger and averaged down, so each pixel holds the share of it the letter covers. resvg's
    // own anti-aliasing steps in quarters, which is coarser than the stems being compared.
    const k = SUPER;
    const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="' + canvas.w * k + '" height="' + canvas.h * k + '">'
        + '<path transform="scale(' + k + ') translate(' + dx.toFixed(3) + ' ' + canvas.baseline + ')" d="' + d + '" fill="#000"/></svg>';
    const px = new (resvg())(svg, { font: { loadSystemFonts: false } }).render().pixels;
    const out = new Float32Array(canvas.w * canvas.h);
    const W = canvas.w * k, unit = 1 / (255 * k * k);
    for (let y = 0, i = 3; y < canvas.h * k; y++) {
        const row = ((y / k) | 0) * canvas.w;
        for (let x = 0; x < W; x++, i += 4) if (px[i]) out[row + ((x / k) | 0)] += px[i] * unit;
    }
    return out;
}

function missing(font, text) {
    for (const c of text) {
        const g = font.charToGlyph(c);
        if (!g || g.index === 0) return c;
    }
    return null;
}

function check(file) {
    let font, lacking;
    try {
        const buf = Buffer.isBuffer(file) ? file : Buffer.from(file || []);
        font = opentype.parse(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength));
        lacking = [...new Set(PAIRS.flat().join(''))].filter((c) => missing(font, c));
    } catch {
        return { ok: false, unknown: true, why: 'The font file could not be read, so nobody knows yet.', sizes: SIZES, pairs: [] };
    }
    if (lacking.length)
        return { ok: false, unknown: true, why: 'It has no ' + lacking.join(' ') + ' yet, so those pairs cannot be compared.', sizes: SIZES, pairs: [] };

    const pairs = [];
    for (const size of SIZES) {
        // Room for two wide letters, an ascender and a descender: ink outside the canvas would hide a difference.
        const canvas = { w: Math.ceil(size * 4), h: Math.ceil(size * 1.8), baseline: Math.ceil(size * 1.3) };
        const drawn = new Map();
        const of = (t) => { if (!drawn.has(t)) drawn.set(t, ink(font, t, size, canvas)); return drawn.get(t); };
        for (const [a, b] of PAIRS) {
            let x, y;
            try { x = of(a); y = of(b); } catch {
                return { ok: false, unknown: true, why: 'The letters could not be drawn, so nobody knows yet.', sizes: SIZES, pairs: [] };
            }
            let diff = 0;
            for (let i = 0; i < x.length; i++) diff += Math.abs(x[i] - y[i]);
            diff = Math.round(diff * 10) / 10;
            pairs.push({ a, b, size, diff, apart: diff >= APART });
        }
    }
    const same = pairs.filter((p) => !p.apart);
    return {
        ok: same.length === 0,
        why: same.length ? 'At UI sizes these look the same: ' + same.map((p) => p.a + ' and ' + p.b + ' at ' + p.size + ' px').join(', ') + '.'
            : 'Every look-alike pair is told apart at ' + SIZES.join(' and ') + ' px.',
        sizes: SIZES,
        pairs,
    };
}

/**
 * The answers so far, by the outlines they were drawn from: drawing the pairs takes about a third of a second, and
 * the specimen is opened again and again. A redrawn letter is other outlines, so it is checked afresh.
 */
const seen = new Map();
const SEEN_MAX = 200;

/** The check on a compile's result: a compile that failed is not known, never "told apart". */
function ofCompiled(compiled) {
    if (!compiled || !compiled.ok || !compiled.otf)
        return { ok: false, unknown: true, why: 'The font could not be compiled, so nobody knows yet.', sizes: SIZES, pairs: [] };
    const outlines = Array.isArray(compiled.glyphs) ? compiled.glyphs.map((g) => [g.char, g.d, g.advance, g.left]) : null;
    const key = outlines && require('node:crypto').createHash('sha256')
        .update(JSON.stringify([compiled.metrics, outlines])).digest('hex');
    if (key && seen.has(key)) return seen.get(key);
    const result = check(compiled.otf);
    if (key && !result.unknown) {
        if (seen.size >= SEEN_MAX) seen.delete(seen.keys().next().value);
        seen.set(key, result);
    }
    return result;
}

module.exports = { check, ofCompiled, SIZES, PAIRS, APART };
