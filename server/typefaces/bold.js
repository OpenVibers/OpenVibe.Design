'use strict';
/**
 * A Bold to go with a Regular (plan 289: consistent variants).
 *
 * A family reads as one family when its styles share their heights: the Bold's capitals stand on the same baseline
 * and reach the same cap height as the Regular's, its small letters reach the same x-height, and its descenders drop
 * as far. Only the weight changes. This module measures the Regular, tells the model those measures letter by letter,
 * and checks the Bold that comes back against them.
 *
 *   heightsOf(glyphs)            -> { cap, x, base } (the face's own, read from its flat-topped letters)
 *   notes({ face, chars })       -> the words the model is given for one batch of the Bold
 *   fits(regular, bold)          -> null | the plain reason one Bold letter does not fit its Regular
 *   sharesHeights(regular, bold) -> { ok, words, missing, off, light, heights }
 *
 * No I/O: it reads the stored outlines it is given.
 */
const path = require('./path');

/** How far a Bold letter's top or foot may stray from the Regular's, in font units: an overshoot, no more. */
const DRIFT = 30;
/** How much more ink a Bold letter carries than its Regular, at least. */
const HEAVIER = 1.08;
/** The share of letters that must be heavier for the face to read as a Bold. */
const HEAVY_SHARE = 0.8;
/** Capitals with a flat top and a flat foot, and small letters with a flat top at the x-height. */
const FLAT_CAPS = 'EFHIKLMNTXZ';
const FLAT_SMALL = 'mnrvwxz';
/** The letters and digits whose weight is compared. */
const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';

function median(values) {
    const v = values.filter(Number.isFinite).sort((a, b) => a - b);
    if (!v.length) return null;
    return v.length % 2 ? v[(v.length - 1) / 2] : Math.round((v[v.length / 2 - 1] + v[v.length / 2]) / 2);
}

function byChar(glyphs) {
    return new Map((Array.isArray(glyphs) ? glyphs : []).filter((g) => g && g.char && g.bounds).map((g) => [String(g.char), g]));
}

/** The face's cap height, x-height and baseline, read from the letters that have a flat top and foot. */
function heightsOf(glyphs) {
    const by = byChar(glyphs);
    const pick = (chars, key) => median(chars.split('').filter((c) => by.has(c)).map((c) => Number(by.get(c).bounds[key])));
    return { cap: pick(FLAT_CAPS, 'y2'), x: pick(FLAT_SMALL, 'y2'), base: pick(FLAT_CAPS + FLAT_SMALL, 'y1') };
}

/** The ink of one outline, in square units: the outer contour less the holes inside it (curves are flattened). */
function inkOf(d) {
    const parsed = path.parse(String(d || ''));
    if (!parsed.ok) return 0;
    const areas = [];
    let pts = [];
    let at = [0, 0];
    const close = () => {
        if (pts.length > 2) {
            let a = 0;
            for (let i = 0; i < pts.length; i++) { const [x1, y1] = pts[i]; const [x2, y2] = pts[(i + 1) % pts.length]; a += x1 * y2 - x2 * y1; }
            areas.push(Math.abs(a) / 2);
        }
        pts = [];
    };
    for (const s of parsed.segments) {
        const a = s.args || [];
        if (s.type === 'M') { close(); at = [a[0], a[1]]; pts.push(at); }
        else if (s.type === 'L') { at = [a[0], a[1]]; pts.push(at); }
        else if (s.type === 'C' || s.type === 'Q') {
            const p0 = at;
            for (let i = 1; i <= 8; i++) {
                const t = i / 8, u = 1 - t;
                const pt = s.type === 'C'
                    ? [0, 1].map((k) => u * u * u * p0[k] + 3 * u * u * t * a[k] + 3 * u * t * t * a[2 + k] + t * t * t * a[4 + k])
                    : [0, 1].map((k) => u * u * p0[k] + 2 * u * t * a[k] + t * t * a[2 + k]);
                pts.push(pt);
            }
            at = s.type === 'C' ? [a[4], a[5]] : [a[2], a[3]];
        } else if (s.type === 'Z') close();
    }
    close();
    if (!areas.length) return 0;
    // Every contour but the largest is taken as a counter (the eye of an e, the bowls of a B). A dot or an accent is
    // counted the same way in both styles, so the comparison holds even where the reading is rough.
    const outer = Math.max(...areas);
    const total = areas.reduce((sum, x) => sum + x, 0);
    return Math.max(0, 2 * outer - total);
}

/** Why one Bold letter does not fit its Regular, in words; null when it fits. */
function fits(regular, bold) {
    if (!regular || !regular.bounds) return null;
    if (!bold || !bold.bounds) return 'it is missing';
    const top = Math.round(bold.bounds.y2), foot = Math.round(bold.bounds.y1);
    const wantTop = Math.round(regular.bounds.y2), wantFoot = Math.round(regular.bounds.y1);
    const off = [];
    if (Math.abs(top - wantTop) > DRIFT) off.push('its top is at ' + top + ', the Regular\'s at ' + wantTop);
    if (Math.abs(foot - wantFoot) > DRIFT) off.push('its foot is at ' + foot + ', the Regular\'s at ' + wantFoot);
    return off.length ? off.join(' and ') : null;
}

/** The words the model is given for one batch of the Bold: the face, then each letter's top and foot to keep. */
function notes({ face, chars }) {
    const by = byChar(face.glyphs);
    const h = heightsOf(face.glyphs);
    const keep = String(chars).split('').filter((c) => by.has(c))
        .map((c) => c + ' ' + Math.round(by.get(c).bounds.y1) + '..' + Math.round(by.get(c).bounds.y2)).join(', ');
    return [
        'The typeface: ' + String(face.prompt || 'a plain, legible sans').slice(0, 600),
        face.baseFamily ? 'It is based on ' + String(face.baseFamily).slice(0, 80) + ', and keeps that letterform.' : '',
        'Draw its Bold. The letters are the same letters as the Regular, with thicker strokes (about 1.6 times as thick) and',
        'counters that stay open. The heights do not change: the cap height stays ' + (h.cap ?? 700) + ', the x-height stays '
            + (h.x ?? 500) + ' and the baseline stays ' + (h.base ?? 0) + '. A letter may grow wider, never taller or deeper.',
        'Keep each letter\'s foot and top (y from..to) where the Regular has them: ' + keep + '.',
        'Draw these characters, and only these: ' + chars,
    ].filter(Boolean).join('\n');
}

/** Does this Bold share the Regular's heights, letter by letter, and is it heavier? With the result in words. */
function sharesHeights(regularGlyphs, boldGlyphs) {
    const regular = byChar(regularGlyphs);
    const bold = byChar(boldGlyphs);
    const missing = [], off = [], light = [];
    let compared = 0;
    for (const [char, r] of regular) {
        const b = bold.get(char);
        if (!b) { missing.push(char); continue; }
        const why = fits(r, b);
        if (why) off.push({ char, why });
        if (LETTERS.includes(char)) {
            compared++;
            if (inkOf(b.d) < inkOf(r.d) * HEAVIER) light.push(char);
        }
    }
    const heights = { regular: heightsOf(regularGlyphs), bold: heightsOf(boldGlyphs) };
    const heavy = compared > 0 && (compared - light.length) / compared >= HEAVY_SHARE;
    const ok = bold.size > 0 && !missing.length && !off.length && heavy;
    const list = (chars) => chars.slice(0, 12).join(' ') + (chars.length > 12 ? ' and ' + (chars.length - 12) + ' more' : '');
    const words = !bold.size ? 'No Bold yet.'
        : ok ? 'The Bold has every letter of the Regular, on the same baseline, with the same cap height (' + heights.regular.cap
            + ') and x-height (' + heights.regular.x + '), and it is heavier.'
            : [missing.length ? 'Missing in the Bold: ' + list(missing) + '.' : '',
                off.length ? 'Not at the Regular\'s height: ' + off.slice(0, 6).map((o) => o.char + ' (' + o.why + ')').join('; ') + (off.length > 6 ? '; and ' + (off.length - 6) + ' more' : '') + '.' : '',
                heavy ? '' : 'Not heavier than the Regular: ' + list(light) + '.'].filter(Boolean).join(' ');
    return { ok, words, missing, off, light, heights };
}

module.exports = { heightsOf, inkOf, fits, notes, sharesHeights, DRIFT, HEAVIER, HEAVY_SHARE };
