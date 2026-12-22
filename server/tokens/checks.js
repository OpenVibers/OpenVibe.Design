'use strict';
/**
 * The checks every exported half of a theme carries (/tokens): the studio's WCAG contrast pairs, and the same theme as
 * someone with protanopia, deuteranopia, tritanopia or no colour vision sees it. The studio checks its preview; this
 * checks the file someone downloads, so a theme is never taken into an app without its readings beside it.
 *
 *   checkDoc(doc) → { name, mode, ok, verdict: pass|fail|partial, failing, unassessed,
 *                     contrast: [{ label, ratio, need, required, status: pass|fail|unassessed, pass, why?, missing? }],
 *                     vision: [{ id, label, ratio, weakest, readable, assessed, of, partial, delta, apart }] }
 *
 * Contrast follows the studio (public/js/studio.js): five pairs at 4.5:1 are required, "lines against cards" at 1.3:1
 * is advice. A see-through colour is read where it is drawn: text over its background over what that sits on (a card on
 * the page, a filled button on the page and on cards, the weakest counting), down to a solid colour. When that bottom is
 * see-through or not in the file, or a colour is missing or unreadable, the pair is unassessed (why: missing,
 * unreadable, underlay), never a pass: ok is every required pair read and passing, and verdict is "partial" when none
 * fails but one was not read. Colour vision uses the Machado (2009) full-strength matrices, the ones the studio's "See
 * it as" filters use, in linear light: under each one the required pairs it could read should still read at 4.5:1 (the
 * weakest is named), and success and danger should stay apart (a CIE Lab difference of 20 or more); null when there is
 * nothing to read. Both are advice, like "lines against cards": the simulation is an estimate, and a status never rests
 * on its colour alone. Pure, no I/O.
 */
const tokens = require('openvibe-shared/tokens');

// [label, text token(s), background token(s), floor, required]: the first token of each list the file has, as the studio
// falls back (a link is the accent when there is no lighter one).
const PAIRS = [
    ['Text on the background', 'color.text.primary', 'color.bg.base', 4.5, true],
    ['Text on cards', 'color.text.primary', 'color.bg.raised|color.bg.surface', 4.5, true],
    ['Muted text on cards', 'color.text.muted|color.text.secondary', 'color.bg.raised|color.bg.surface', 4.5, true],
    ['Button text', 'color.accent.onStrong|color.accent.on', 'color.accent.strong|color.accent.base', 4.5, true],
    ['Links on the background', 'color.accent.light|color.accent.base', 'color.bg.base', 4.5, true],
    ['Lines against cards', 'color.line.base', 'color.bg.raised|color.bg.surface', 1.3, false],
];

const VISIONS = [
    { id: 'protan', label: 'Protanopia (red-blind)', m: [0.152, 1.053, -0.205, 0.115, 0.786, 0.099, -0.004, -0.048, 1.052] },
    { id: 'deutan', label: 'Deuteranopia (green-blind)', m: [0.367, 0.861, -0.228, 0.280, 0.673, 0.047, -0.012, 0.043, 0.969] },
    { id: 'tritan', label: 'Tritanopia (blue-blind)', m: [1.256, -0.077, -0.179, -0.078, 0.931, 0.148, 0.005, 0.691, 0.304] },
    { id: 'gray', label: 'Grayscale', m: [0.2126, 0.7152, 0.0722, 0.2126, 0.7152, 0.0722, 0.2126, 0.7152, 0.0722] },
];

const NEED = 4.5;
const APART = 20;

const toLinear = (v) => { const x = v / 255; return x <= 0.04045 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4); };
const clamp = (x) => Math.max(0, Math.min(1, x));
const lum = (lin) => 0.2126 * lin[0] + 0.7152 * lin[1] + 0.0722 * lin[2];
const ratio = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
const see = (lin, m) => [0, 1, 2].map((i) => clamp(m[i * 3] * lin[0] + m[i * 3 + 1] * lin[1] + m[i * 3 + 2] * lin[2]));

/** Linear-light D65 → CIE Lab. */
function lab(lin) {
    const x = (0.4124 * lin[0] + 0.3576 * lin[1] + 0.1805 * lin[2]) / 0.95047;
    const y = 0.2126 * lin[0] + 0.7152 * lin[1] + 0.0722 * lin[2];
    const z = (0.0193 * lin[0] + 0.1192 * lin[1] + 0.9505 * lin[2]) / 1.08883;
    const f = (t) => (t > 216 / 24389 ? Math.cbrt(t) : (24389 / 27 * t + 16) / 116);
    return [116 * f(y) - 16, 500 * (f(x) - f(y)), 200 * (f(y) - f(z))];
}
const delta = (a, b) => { const p = lab(a), q = lab(b); return Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]); };

// Down, so a ratio just under its floor never shows as the floor itself.
const round1 = (x) => Math.floor(x * 10) / 10;

// What each background is drawn on, as the network paints it: the page on nothing this file knows, a card on the page,
// a filled button on the page or on a card. The first surface is the one it always has; the others count when present.
const ON = {
    'color.bg.base': [],
    'color.bg.raised|color.bg.surface': ['color.bg.base'],
    'color.accent.strong|color.accent.base': ['color.bg.base', 'color.bg.raised|color.bg.surface'],
};

/**
 * Translucent colours laid over each other, top first, onto the solid colour at the bottom (in sRGB, as a browser
 * blends), in linear light. Null when the bottom is see-through: what shows through it is not in the file.
 */
function composite(stack) {
    const bottom = stack[stack.length - 1];
    if (!bottom || bottom.a < 1) return null;
    let rgb = [bottom.r, bottom.g, bottom.b];
    for (let i = stack.length - 2; i >= 0; i--) {
        const c = stack[i];
        rgb = [c.r, c.g, c.b].map((v, k) => v * c.a + rgb[k] * (1 - c.a));
    }
    return rgb.map(toLinear);
}

function checkDoc(doc) {
    const meta = (doc && doc.$extensions && doc.$extensions['network.openvibe']) || {};
    const token = (path) => path.split('.').reduce((o, k) => (o && typeof o === 'object' ? o[k] : undefined), doc);
    // The first token of the list the file has decides, as a browser takes the first variable that is set: one it has but
    // this cannot read (an alias, a colour function) is unreadable, not a reason to check the next one in its place.
    const at = (paths) => {
        for (const path of paths.split('|')) {
            const t = token(path);
            if (t == null || typeof t !== 'object' || t.$value == null) continue;
            const c = tokens.parseColor(t.$value);
            return c ? { c } : { why: 'unreadable' };
        }
        return { why: 'missing' };
    };
    // Every stack a background lands as, top first down to something solid; or why it cannot be known.
    const grounds = (key) => {
        const x = at(key);
        if (!x.c) return { why: x.why };
        if (x.c.a >= 1) return { stacks: [[x.c]] };
        const out = [];
        for (const [i, under] of (ON[key] || []).entries()) {
            const g = grounds(under);
            if (!g.stacks && i > 0 && g.why === 'missing') continue;
            if (!g.stacks) return { why: 'underlay' };
            for (const st of g.stacks) out.push([x.c].concat(st));
        }
        return out.length ? { stacks: out } : { why: 'underlay' };
    };
    const all = PAIRS.map(([label, fg, bg, need, required]) => {
        const f = at(fg), g = grounds(bg);
        const why = !f.c ? f.why : !g.stacks ? g.why : null;
        const lands = why ? [] : g.stacks.map((st) => ({ fg: composite([f.c].concat(st)), bg: composite(st) }));
        return { label, need, required, why, lands };
    });
    // The weakest place a pair lands (a see-through button reads worst on one of its surfaces), as seen through m.
    const worst = (lands, m) => lands.reduce((low, l) => {
        const r = m ? ratio(see(l.fg, m), see(l.bg, m)) : ratio(l.fg, l.bg);
        return low == null || r < low ? r : low;
    }, null);

    // A pair the file does not carry, or cannot be read, is said and left unassessed: never a pass.
    const contrast = all.map((p) => {
        if (p.why) return { label: p.label, ratio: null, need: p.need, required: p.required, status: 'unassessed', pass: null, why: p.why, missing: p.why === 'missing' };
        const r = worst(p.lands);
        return { label: p.label, ratio: round1(r), need: p.need, required: p.required, status: r >= p.need ? 'pass' : 'fail', pass: r >= p.need };
    });
    const asked = contrast.filter((c) => c.required);
    const failing = asked.filter((c) => c.status === 'fail').length;
    const unassessed = asked.filter((c) => c.status === 'unassessed').length;
    const read = all.filter((p) => p.required && !p.why);

    // Status fills are drawn on the page.
    const page = grounds('color.bg.base');
    const fill = (x) => (!x.c ? null : x.c.a >= 1 ? composite([x.c]) : page.stacks ? composite([x.c].concat(page.stacks[0])) : null);
    const okLin = fill(at('color.status.ok.base')), badLin = fill(at('color.status.bad.base'));
    const vision = VISIONS.map((v) => {
        let low = null, weakest = null;
        for (const p of read) {
            const r = worst(p.lands, v.m);
            if (low == null || r < low) { low = r; weakest = p.label; }
        }
        const d = okLin && badLin ? delta(see(okLin, v.m), see(badLin, v.m)) : null;
        return {
            id: v.id, label: v.label,
            // Over the required pairs the file lets it read: null when none, partial when some are not there.
            ratio: low == null ? null : round1(low), weakest, readable: low == null ? null : low >= NEED,
            assessed: read.length, of: asked.length, partial: read.length < asked.length,
            delta: d == null ? null : Math.round(d), apart: d == null ? null : d >= APART,
        };
    });
    return {
        name: String(meta.name || ''), mode: meta.mode === 'light' ? 'light' : 'dark',
        // ok: every required pair read and passing. verdict says which way it is not: a failing pair, or one not read.
        ok: failing === 0 && unassessed === 0,
        verdict: failing ? 'fail' : unassessed ? 'partial' : 'pass',
        failing, unassessed, contrast, vision,
    };
}

module.exports = { checkDoc, composite, PAIRS, VISIONS, NEED, APART };
