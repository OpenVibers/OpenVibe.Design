'use strict';
/**
 * The overlay lint: a stream overlay (an OBS scene, a stinger, an alert) as a theme paints it, read from the overlay's
 * own CSS. It answers two questions before a streamer puts it on air:
 *
 *   - Contrast: every text part named in `parts` is read where it is drawn, its colour over its backgrounds (top first),
 *     down to something solid. An overlay with a see-through bottom sits on the stream, which is not known, so it is
 *     laid over the synthetic scene instead: stand-in frames from black to white and two busy game colours, and the
 *     weakest frame counts. 4.5:1, or 3:1 for a part marked large. A colour that is missing, unreadable or a gradient
 *     is said and left unassessed, never a pass.
 *   - Motion: every animation's duration, delay and loop against the budget. A loop is slow (4 s or more a cycle),
 *     never flashes (under a third of a second), never spins, and only moves transform and opacity (anything else
 *     repaints every frame while the scene sits idle). A one-shot settles within the kind's budget. An overlay that
 *     moves must carry a reduced-motion rule or the network's Off switch ([data-ov-motion]). A duration or curve that
 *     bypasses the kit's motion tokens is advice.
 *
 *   lint({ kind, source, theme, parts, scene? }) → { kind, theme, ok, verdict: pass|fail|partial, scene,
 *       contrast: [{ label, ratio, need, on, status: pass|fail|unassessed, why? }],
 *       motion: { reduced, animations: [{ selector, name, durationMs, delayMs, loop, token, props }],
 *                 findings: [{ id, severity: fail|advice, selector, say }] } }
 *
 * The theme's colours come from the same token document every export carries (kit.tokenDocument), so the overlay is
 * linted in the colours the streamer downloads. Pure, no I/O.
 */
const tokens = require('openvibe-shared/tokens');
const kit = require('../tokens/kit');
const { composite } = require('../tokens/checks');

// The synthetic scene: what the stream under a see-through overlay could be showing.
const SCENE = [
    { id: 'black', label: 'A black frame', color: '#000000' },
    { id: 'white', label: 'A white frame', color: '#ffffff' },
    { id: 'grey', label: 'A grey frame', color: '#808080' },
    { id: 'grass', label: 'A green game field', color: '#3a7d2c' },
    { id: 'sky', label: 'A bright sky', color: '#7ec8f0' },
];
const BUDGET = { settleMs: { scene: 2500, stinger: 2000, alert: 2000 }, loopMinMs: 4000, flashMs: 334 };
const KINDS = Object.keys(BUDGET.settleMs);
const MOVES = /^(transform|opacity|translate|scale|rotate|offset(-[a-z]+)?)$/;
const DUR = new Map(kit.MOTION.durations.map((d) => [d.css, d.ms]));
const EASE = new Set(kit.MOTION.easings.map((e) => e.css));

/** Split on a separator outside brackets. */
function split(s, sep) {
    const out = []; let depth = 0, cur = '';
    for (const ch of String(s)) {
        if (ch === '(') depth++;
        if (ch === ')') depth--;
        if (depth === 0 && (sep === ' ' ? /\s/.test(ch) : ch === sep)) { if (cur.trim()) out.push(cur.trim()); cur = ''; } else cur += ch;
    }
    if (cur.trim()) out.push(cur.trim());
    return out;
}

/** The CSS of an overlay page (its <style> blocks) or a stylesheet: rules, keyframes, and whether it can be stilled. */
function parse(source) {
    let css = String(source || '');
    if (/<style[\s>]/i.test(css)) css = [...css.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/gi)].map((m) => m[1]).join('\n');
    css = css.replace(/\/\*[\s\S]*?\*\//g, '');
    const out = { rules: [], keyframes: {}, reduced: false };
    const walk = (text, still) => {
        let i = 0;
        while (i < text.length) {
            const open = text.indexOf('{', i);
            if (open < 0) break;
            let depth = 1, j = open + 1;
            for (; j < text.length && depth; j++) depth += text[j] === '{' ? 1 : text[j] === '}' ? -1 : 0;
            const prelude = text.slice(i, open).replace(/^[\s;}]+/, '').trim(), body = text.slice(open + 1, j - 1);
            i = j;
            const kf = /^@(?:-webkit-)?keyframes\s+([\w-]+)/i.exec(prelude);
            if (kf) {
                out.keyframes[kf[1]] = [...new Set([...body.matchAll(/([a-z-]+)\s*:([^;}]*)/gi)].flatMap(([, p, v]) =>
                    (p.toLowerCase() === 'transform' && /rotate/i.test(v) ? ['transform', 'rotate'] : [p.toLowerCase()])))];
            } else if (/^@media/i.test(prelude)) {
                const r = /prefers-reduced-motion/i.test(prelude);
                if (r) out.reduced = true;
                walk(body, still || r);
            } else if (!prelude.startsWith('@')) {
                const decls = split(body, ';').map((d) => d.split(/:(.*)/s)).filter((d) => d.length > 1)
                    .map(([p, v]) => [p.trim().toLowerCase(), v.replace(/!important/i, '').trim()]);
                const off = /\[data-ov-motion/i.test(prelude);
                if (off) out.reduced = true;
                out.rules.push({ selectors: split(prelude, ','), decls, still: still || off });
            }
        }
    };
    walk(css, false);
    return out;
}

/** A colour value → { c } or { why }: var() through the theme then the overlay's own variables, color-mix in sRGB. */
function colour(value, vars, depth = 0) {
    const v = String(value || '').trim();
    if (!v || depth > 8) return { why: 'missing' };
    if (/gradient\(|url\(/i.test(v)) return { why: 'gradient' };
    if (/^transparent$/i.test(v)) return { c: { r: 0, g: 0, b: 0, a: 0 } };
    const ref = /^var\(\s*(--[\w-]+)\s*(?:,([\s\S]*))?\)$/.exec(v);
    if (ref) return vars.has(ref[1]) ? colour(vars.get(ref[1]), vars, depth + 1) : ref[2] ? colour(ref[2], vars, depth + 1) : { why: 'missing' };
    const mix = /^color-mix\(\s*in srgb\s*,([\s\S]*)\)$/i.exec(v);
    if (mix) {
        const parts = split(mix[1], ',').map((p) => { const m = /^([\s\S]*?)\s+([\d.]+)%$/.exec(p); return m ? { v: m[1], p: +m[2] / 100 } : { v: p, p: null }; });
        if (parts.length !== 2) return { why: 'unreadable' };
        const [a, b] = parts.map((p) => colour(p.v, vars, depth + 1));
        if (!a.c || !b.c) return { why: a.why || b.why };
        const pa = parts[0].p != null ? parts[0].p : parts[1].p != null ? 1 - parts[1].p : 0.5, pb = 1 - pa;
        const alpha = a.c.a * pa + b.c.a * pb;
        const ch = (k) => (alpha ? (a.c[k] * a.c.a * pa + b.c[k] * b.c.a * pb) / alpha : 0);
        return { c: { r: ch('r'), g: ch('g'), b: ch('b'), a: alpha } };
    }
    const c = tokens.parseColor(v);
    return c ? { c } : { why: 'unreadable' };
}

const WHY = { missing: 'not in the overlay or the theme', unreadable: 'a colour this cannot read', gradient: 'a gradient, read it by eye' };
const round1 = (x) => Math.floor(x * 10) / 10;
const lumOf = (lin) => 0.2126 * lin[0] + 0.7152 * lin[1] + 0.0722 * lin[2];
const ratio = (a, b) => { const x = lumOf(a), y = lumOf(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };

/** One animation item of a shorthand, its timing resolved through the kit's tokens. */
function timing(item, keyframes) {
    const a = { name: null, times: [], loop: false, iterations: 1, token: true };
    for (const t of split(item, ' ')) {
        const ref = /^var\(\s*(--[\w-]+)\s*(?:,([\s\S]*))?\)$/.exec(t);
        const raw = ref ? (ref[2] || '').trim() : t;
        if (ref && DUR.has(ref[1])) a.times.push(DUR.get(ref[1]));
        else if (ref && EASE.has(ref[1])) continue;
        else if (/^[\d.]+m?s$/.test(raw)) { a.times.push(parseFloat(raw) * (/ms$/.test(raw) ? 1 : 1000)); if (a.times.length === 1) a.token = false; }
        else if (/^(cubic-bezier|steps)\(|^(ease|ease-in|ease-out|ease-in-out|linear)$/.test(raw)) a.token = false;
        else if (raw === 'infinite') a.loop = true;
        else if (/^\d+(\.\d+)?$/.test(raw)) a.iterations = +raw;
        else if (keyframes[raw]) a.name = raw;
    }
    return a;
}

function lint({ kind, source, theme, parts, scene } = {}) {
    const k = KINDS.includes(kind) ? kind : 'scene';
    const css = parse(source);
    const doc = kit.tokenDocument(theme || {});
    const vars = new Map(kit.colourList(doc).map((c) => [c.css, c.value]));
    for (const r of css.rules) for (const [p, v] of r.decls) if (p.startsWith('--') && !vars.has(p)) vars.set(p, v);
    // The last value a selector sets for a property, as the cascade leaves it (one selector, no specificity).
    const prop = (sel, names) => {
        let found = null;
        for (const r of css.rules) if (!r.still && r.selectors.includes(sel)) for (const [p, v] of r.decls) if (names.includes(p)) found = v;
        return found;
    };
    const frames = (Array.isArray(scene) && scene.length ? scene : SCENE).map((f) => ({ ...f, c: tokens.parseColor(f.color) }));

    const contrast = (parts || []).map((part) => {
        const need = part.large ? 3 : 4.5, base = { label: String(part.label || part.text), need };
        const text = String(part.text || '').split('|').map((s) => prop(s, ['color'])).find((x) => x != null);
        const fg = colour(text, vars);
        if (!fg.c) return { ...base, ratio: null, on: null, status: 'unassessed', why: WHY[fg.why] };
        if (fg.c.a === 0) return { ...base, ratio: null, on: null, status: 'unassessed', why: WHY.gradient };
        const stack = [fg.c];
        for (const sel of part.on || []) {
            const bg = prop(sel, ['background', 'background-color']);
            if (bg == null) continue;
            const g = colour(bg, vars);
            if (!g.c) return { ...base, ratio: null, on: null, status: 'unassessed', why: WHY[g.why] };
            stack.push(g.c);
            if (g.c.a >= 1) break;
        }
        const under = stack[stack.length - 1].a >= 1 && stack.length > 1 ? [{ id: 'overlay', stack }] : frames.map((f) => ({ id: f.id, stack: stack.concat(f.c) }));
        let low = null, on = null;
        for (const u of under) {
            const r = ratio(composite(u.stack), composite(u.stack.slice(1)));
            if (low == null || r < low) { low = r; on = u.id; }
        }
        return { ...base, ratio: round1(low), on, status: low >= need ? 'pass' : 'fail' };
    });

    const animations = [], findings = [];
    const say = (id, severity, selector, words) => findings.push({ id, severity, selector, say: words });
    for (const r of css.rules) {
        if (r.still) continue;
        for (const [p, v] of r.decls) {
            if (p !== 'animation' && p !== 'transition') continue;
            for (const item of split(v, ',')) {
                const a = timing(item, css.keyframes);
                const selector = r.selectors.join(', ');
                if (!a.token && a.times.length) say('token', 'advice', selector, 'Its timing bypasses the motion tokens (--ov-dur-*, --ov-ease-*).');
                if (p === 'transition') continue;
                const props = a.name ? css.keyframes[a.name] : [];
                const [durationMs = 0, delayMs = 0] = a.times;
                animations.push({ selector, name: a.name, durationMs, delayMs, loop: a.loop, token: a.token, props });
                const repaints = props.filter((x) => !MOVES.test(x));
                if (a.loop) {
                    if (durationMs < BUDGET.flashMs && props.some((x) => /opacity|color|background|filter/.test(x))) say('flash', 'fail', selector, 'It could flash more than three times a second.');
                    else if (durationMs < BUDGET.loopMinMs) say('busy-loop', 'fail', selector, `A loop under ${BUDGET.loopMinMs / 1000} s keeps pulling the eye off the stream.`);
                    if (props.includes('rotate')) say('spin', 'fail', selector, 'Nothing spins.');
                    if (repaints.length) say('repaint', 'fail', selector, `A loop that moves ${repaints.join(', ')} repaints every frame while idle.`);
                } else {
                    const settle = delayMs + durationMs * a.iterations;
                    if (settle > BUDGET.settleMs[k]) say('slow', 'fail', selector, `It settles after ${Math.round(settle)} ms; a ${k} settles within ${BUDGET.settleMs[k]} ms.`);
                    if (repaints.length) say('repaint', 'advice', selector, `It moves ${repaints.join(', ')}; transform and opacity stay off the main thread.`);
                }
            }
        }
    }
    // A staggered part (animation-delay on its own) settles after its delay plus the one-shot it delays: the one whose
    // selector it shares the most of (".sc > :nth-child(2)" delays ".sc > *").
    const shared = (a, b) => { let n = 0; while (n < a.length && a[n] === b[n]) n++; return n; };
    for (const r of css.rules) {
        const delay = r.still ? null : r.decls.find(([p]) => p === 'animation-delay');
        if (!delay || r.decls.some(([p]) => p === 'animation')) continue;
        const sel = r.selectors.join(', ');
        const own = r.decls.find(([p]) => p === 'animation-duration');
        const near = animations.filter((a) => !a.loop).reduce((best, a) => (!best || shared(a.selector, sel) > shared(best.selector, sel) ? a : best), null);
        const settle = (timing(delay[1], {}).times[0] || 0) + (own ? timing(own[1], {}).times[0] || 0 : near ? near.durationMs : 0);
        if (settle > BUDGET.settleMs[k]) say('slow', 'fail', sel, `It settles after ${Math.round(settle)} ms; a ${k} settles within ${BUDGET.settleMs[k]} ms.`);
    }
    if (animations.length && !css.reduced) say('reduced-motion', 'fail', null, 'It moves but has no reduced-motion rule and no [data-ov-motion] Off rule.');

    const failing = contrast.some((c) => c.status === 'fail') || findings.some((f) => f.severity === 'fail');
    const partial = contrast.some((c) => c.status === 'unassessed');
    const meta = doc.$extensions['network.openvibe'];
    return {
        kind: k, theme: meta.slug, mode: meta.mode, ok: !failing && !partial,
        verdict: failing ? 'fail' : partial ? 'partial' : 'pass',
        scene: frames.map((f) => f.id), contrast,
        motion: { reduced: css.reduced, animations, findings },
    };
}

module.exports = { lint, parse, colour, SCENE, BUDGET, KINDS };
