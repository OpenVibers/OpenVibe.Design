'use strict';
/**
 * The checks every exported half of a theme carries (/tokens): the studio's WCAG contrast pairs, and the same theme as
 * someone with protanopia, deuteranopia, tritanopia or no colour vision sees it. The studio checks its preview; this
 * checks the file someone downloads, so a theme is never taken into an app without its readings beside it.
 *
 *   checkDoc(doc) → { name, mode, ok, contrast: [{ label, ratio, need, required, pass, missing? }],
 *                     vision: [{ id, label, ratio, weakest, readable, delta, apart }] }
 *
 * Contrast follows the studio (public/js/studio.js): five pairs at 4.5:1 are required, "lines against cards" at 1.3:1
 * is advice. Colour vision uses the Machado (2009) full-strength matrices, the ones the studio's "See it as" filters
 * use, in linear light: under each one the required pairs should still read at 4.5:1 (the weakest is named), and success
 * and danger should stay apart (a CIE Lab difference of 20 or more). Both are advice, like "lines against cards": the
 * simulation is an estimate, and a status never rests on its colour alone. ok is the required contrast. Pure, no I/O.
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

function checkDoc(doc) {
    const meta = (doc && doc.$extensions && doc.$extensions['network.openvibe']) || {};
    const one = (path) => { const t = path.split('.').reduce((o, k) => (o ? o[k] : null), doc); return t ? tokens.parseColor(t.$value) : null; };
    const at = (paths) => paths.split('|').map(one).find(Boolean) || null;
    const page = at('color.bg.base');
    // A see-through colour is read where it lands: over its own background, or the page.
    const solid = (c, under) => {
        const u = under || page || { r: 0, g: 0, b: 0 };
        const a = c.a == null ? 1 : c.a;
        return [c.r, c.g, c.b].map((v, i) => toLinear(v * a + [u.r, u.g, u.b][i] * (1 - a)));
    };
    const all = PAIRS.map(([label, fg, bg, need, required]) => {
        const b = at(bg), f = at(fg);
        return { label, need, required, fg: f && b ? solid(f, b.a < 1 ? null : b) : null, bg: b ? solid(b) : null };
    });
    const pairs = all.filter((p) => p.fg && p.bg);

    // A pair the file does not carry is said, not dropped; it cannot fail what is not there.
    const contrast = all.map((p) => {
        if (!p.fg || !p.bg) return { label: p.label, ratio: null, need: p.need, required: p.required, pass: true, missing: true };
        const r = ratio(p.fg, p.bg);
        return { label: p.label, ratio: round1(r), need: p.need, required: p.required, pass: r >= p.need };
    });
    const required = pairs.filter((p) => p.required);
    const ok = at('color.status.ok.base'), bad = at('color.status.bad.base');
    const vision = VISIONS.map((v) => {
        let low = null, weakest = null;
        for (const p of required) {
            const r = ratio(see(p.fg, v.m), see(p.bg, v.m));
            if (low == null || r < low) { low = r; weakest = p.label; }
        }
        const d = ok && bad ? delta(see(solid(ok), v.m), see(solid(bad), v.m)) : null;
        return {
            id: v.id, label: v.label,
            ratio: low == null ? null : round1(low), weakest, readable: low == null || low >= NEED,
            delta: d == null ? null : Math.round(d), apart: d == null || d >= APART,
        };
    });
    return {
        name: String(meta.name || ''), mode: meta.mode === 'light' ? 'light' : 'dark',
        ok: contrast.every((c) => c.pass || !c.required),
        contrast, vision,
    };
}

module.exports = { checkDoc, PAIRS, VISIONS, NEED, APART };
