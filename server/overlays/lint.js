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
 *   - Motion: every animation's and transition's duration, delay and loop against the budget. A loop is slow (4 s or more a cycle),
 *     never flashes (under a third of a second), never spins, and only moves transform and opacity (anything else
 *     repaints every frame while the scene sits idle). A one-shot settles within the kind's budget. An overlay that
 *     moves must carry a reduced-motion rule or the network's Off switch ([data-ov-motion]). A duration or curve that
 *     bypasses the kit's motion tokens is advice. A timing this cannot read (calc()), keyframes or a stylesheet it does
 *     not have are unassessed, never a pass.
 *
 *   lint({ kind, source, theme, parts, scene? }) → { kind, theme, ok, verdict: pass|fail|partial, scene,
 *       contrast: [{ label, ratio, need, on, status: pass|fail|unassessed, why? }],
 *       motion: { reduced, animations: [{ selector, name, durationMs, delayMs, loop, token, props }],
 *                 findings: [{ id, severity: fail|advice|unassessed, selector, say }] } }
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
const OFF = /\[\s*data-ov-motion\s*=\s*(["']?)off\1\s*(?:\s[is])?\]/i;
const VAR = /^var\(\s*(--[\w-]+)\s*(?:,([\s\S]*))?\)$/;
const LONG = ['animation-name', 'animation-duration', 'animation-delay', 'animation-iteration-count'];
const TLONG = ['transition-property', 'transition-duration', 'transition-delay'];
// Words of an animation shorthand that are not its name.
const KEYWORDS = /^(both|forwards|backwards|none|normal|reverse|alternate|alternate-reverse|running|paused|infinite|step-start|step-end|initial|inherit|unset|revert|auto)$/i;
const unquote = (x) => String(x).replace(/^(["'])(.*)\1$/, '$2');

/** A selector without its :not(…) parts, brackets balanced. */
function withoutNot(sel) {
    let out = '', i = 0;
    while (i < sel.length) {
        if (sel.slice(i, i + 5).toLowerCase() === ':not(') {
            let depth = 1; i += 5;
            for (; i < sel.length && depth; i++) depth += sel[i] === '(' ? 1 : sel[i] === ')' ? -1 : 0;
        } else out += sel[i++];
    }
    return out;
}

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
    const out = { rules: [], keyframes: {}, reduced: false, unread: [] };
    const declsOf = (body) => split(body, ';').map((d) => d.split(/:(.*)/s)).filter((d) => d.length > 1)
        .map(([p, v]) => [p.trim().toLowerCase(), v.replace(/!\s*important/i, '').trim(), /!\s*important/i.test(v)]);
    let inline = [];
    if (/^\s*</.test(css) || /<style[\s>]/i.test(css)) {
        const html = css.replace(/<!--[\s\S]*?-->/g, '');
        // A page also moves through its style="" attributes, and through sheets it links, which this file does not hold.
        inline = [...html.replace(/<style[^>]*>[\s\S]*?<\/style>/gi, '').matchAll(/\sstyle\s*=\s*(?:"([^"]*)"|'([^']*)')/gi)]
            .map((m) => declsOf(m[1] != null ? m[1] : m[2])).filter((d) => d.length);
        for (const m of html.matchAll(/<link\b[^>]*>/gi)) {
            if (/\brel\s*=\s*["']?[^"'>]*\bstylesheet\b/i.test(m[0])) out.unread.push((/\bhref\s*=\s*["']?([^"'\s>]+)/i.exec(m[0]) || [, 'a linked sheet'])[1]);
        }
        css = [...html.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/gi)].map((m) => m[1]).join('\n');
    }
    css = css.replace(/\/\*[\s\S]*?\*\//g, '');
    for (const m of css.matchAll(/@import\s+(?:url\(\s*)?["']?([^"')\s;]+)/gi)) out.unread.push(m[1]);
    // Returns how many declarations it found, so an empty reduced-motion block does not count as one.
    const walk = (text, still) => {
        let i = 0, n = 0;
        while (i < text.length) {
            const open = text.indexOf('{', i);
            if (open < 0) break;
            let depth = 1, j = open + 1;
            for (; j < text.length && depth; j++) depth += text[j] === '{' ? 1 : text[j] === '}' ? -1 : 0;
            // A statement before the block (@charset, @import, @layer a, b;) ends at its semicolon; it is not the selector.
            const prelude = text.slice(i, open).replace(/^[\s;}]+/, '').split(';').pop().trim(), body = text.slice(open + 1, j - 1);
            i = j;
            const kf = /^@(?:-webkit-)?keyframes\s+([\w-]+|"[^"]*"|'[^']*')/i.exec(prelude);
            if (kf) {
                out.keyframes[unquote(kf[1])] = [...new Set([...body.matchAll(/([a-z-]+)\s*:([^;}]*)/gi)].flatMap(([, p, v]) =>
                    (p.toLowerCase() === 'transform' && /rotate/i.test(v) ? ['transform', 'rotate'] : [p.toLowerCase()])))];
            } else if (/^@(media|supports|layer|container|scope|document)\b/i.test(prelude)) {
                // Only a query that holds when the viewer asks for less motion stills what it wraps; a no-preference
                // (or "not") query is the motion-safe way to play it, so its rules run by default and are linted.
                const r = /prefers-reduced-motion/i.test(prelude);
                const found = walk(body, still || (r && !/no-preference|\bnot\b/i.test(prelude)));
                if (r && found) out.reduced = true;
                n += found;
            } else if (!prelude.startsWith('@')) {
                const decls = declsOf(body);
                n += decls.length;
                // A selector under the network's Off switch is stilled; one guarded by :not(Off) plays by default.
                const sels = split(prelude, ','), off = sels.filter((s) => OFF.test(withoutNot(s)));
                if ((off.length || sels.some((s) => OFF.test(s))) && decls.length) out.reduced = true;
                const on = sels.filter((s) => !off.includes(s));
                if (off.length) out.rules.push({ selectors: off, decls, still: true });
                if (on.length) out.rules.push({ selectors: on, decls, still });
            }
        }
        return n;
    };
    walk(css, false);
    // An attribute wins over the sheet, so it comes last.
    for (const decls of inline) out.rules.push({ selectors: ['[style]'], decls, still: false });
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

const WHY = { missing: 'not in the overlay or the theme', unreadable: 'a colour this cannot read', gradient: 'a gradient, read it by eye',
    faded: 'drawn see-through (opacity), read it by eye' };
const round1 = (x) => Math.floor(x * 10) / 10;
const lumOf = (lin) => 0.2126 * lin[0] + 0.7152 * lin[1] + 0.0722 * lin[2];
const ratio = (a, b) => { const x = lumOf(a), y = lumOf(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };

/** One animation item of a shorthand (or one value of a longhand), its timing resolved through the kit's tokens, then
 *  through the overlay's own variables, then the fallback. */
function timing(item, keyframes, vars = new Map()) {
    const a = { name: null, times: [], loop: false, iterations: 1, token: true, none: false, unread: null, unknown: null, idents: [] };
    const take = (t, depth) => {
        const ref = VAR.exec(t);
        if (ref && DUR.has(ref[1])) return void a.times.push(DUR.get(ref[1]));
        if (ref && EASE.has(ref[1])) return undefined;
        if (ref) {
            const v = vars.has(ref[1]) ? vars.get(ref[1]) : (ref[2] || '').trim();
            if (depth < 8) for (const s of split(v, ' ')) take(s, depth + 1);
            return undefined;
        }
        const raw = t, low = t.toLowerCase();
        // A time unit is any case (3S is 3 s); a time this cannot work out (calc(), min(), a bad number) is said, not 0.
        if (/^(\d+\.?\d*|\.\d+)m?s$/i.test(raw)) { a.times.push(parseFloat(raw) * (/ms$/i.test(raw) ? 1 : 1000)); if (a.times.length === 1) a.token = false; }
        else if (/^(calc|min|max|clamp|env|attr)\(/i.test(raw) || /^[-+]?[\d.]+[a-z]*$/i.test(raw) && /m?s$/i.test(raw)) { a.unread = a.unread || raw; a.token = false; }
        else if (/^(cubic-bezier|steps|linear)\(|^(ease|ease-in|ease-out|ease-in-out|linear|step-start|step-end)$/i.test(raw)) a.token = false;
        else if (low === 'infinite') a.loop = true;
        else if (low === 'none') a.none = true;
        else if (/^\d+(\.\d+)?$/.test(raw)) a.iterations = +raw;
        else if (keyframes[unquote(raw)]) a.name = unquote(raw);
        else if (!KEYWORDS.test(raw)) { a.unknown = a.unknown || unquote(raw); a.idents.push(raw); }
        else a.idents.push(raw);
        return undefined;
    };
    for (const t of split(item, ' ')) take(t, 0);
    return a;
}

/** The longhands a rule sets, value i (a list repeats), laid over an animation. */
function merge(base, long, i) {
    const pick = (p) => (long[p] ? long[p][i % long[p].length] : null);
    const a = { ...base };
    const n = pick('animation-name'), d = pick('animation-duration'), l = pick('animation-delay'), c = pick('animation-iteration-count');
    if (n) { a.name = n.name; a.none = n.none; a.unknown = n.unknown; }
    if (d) { a.durationMs = d.times[0] || 0; a.token = d.token; a.unread = d.unread || null; }
    if (l) a.delayMs = l.times[0] || 0;
    if (c) { a.loop = c.loop; a.iterations = c.loop ? 1 : c.iterations; }
    a.unread = a.unread || (l && l.unread) || (c && c.unread) || null;
    return a;
}

function lint({ kind, source, theme, parts, scene } = {}) {
    const k = KINDS.includes(kind) ? kind : 'scene';
    const css = parse(source);
    const doc = kit.tokenDocument(theme || {});
    const vars = new Map(kit.colourList(doc).map((c) => [c.css, c.value]));
    for (const r of css.rules) for (const [p, v] of r.decls) if (p.startsWith('--') && !vars.has(p)) vars.set(p, v);
    // What a selector's rules leave for each property, as the cascade does for one selector: the last value, unless an
    // earlier one is !important. `at` orders the winners, so a shorthand and its longhand can be told apart.
    const cascade = (sel) => {
        const m = new Map(); let at = 0;
        for (const r of css.rules) if (!r.still && r.selectors.includes(sel)) for (const [p, v, imp] of r.decls) {
            at++;
            const had = m.get(p);
            if (!had || imp || !had.imp) m.set(p, { v, imp, rank: (imp ? 1e9 : 0) + at });
        }
        return m;
    };
    const prop = (sel, names) => {
        const m = cascade(sel); let best = null;
        for (const n of names) { const x = m.get(n); if (x && (!best || x.rank > best.rank)) best = x; }
        return best ? best.v : null;
    };
    // A text's fill: -webkit-text-fill-color paints over color (gradient text sets it transparent).
    const ink = (sel) => {
        const m = cascade(sel), fill = m.get('-webkit-text-fill-color'), col = m.get('color');
        return fill && !/^currentcolor$/i.test(fill.v) ? fill.v : col ? col.v : null;
    };
    // A background's colour, or null for none; a picture (background-image, a url or a gradient) is not one colour.
    const ground = (sel) => {
        const m = cascade(sel), sh = m.get('background'), col = m.get('background-color'), img = m.get('background-image');
        const rank = (x) => (x ? x.rank : -1);
        const image = rank(img) > rank(sh) ? img.v : sh && /gradient\(|url\(|image\(/i.test(sh.v) ? sh.v : null;
        if (image != null && !/^none$/i.test(image.trim())) return { image };
        const c = rank(col) > rank(sh) ? col.v : sh ? sh.v : null;
        return c == null ? null : { c };
    };
    const frames = (Array.isArray(scene) && scene.length ? scene : SCENE).map((f) => ({ ...f, c: tokens.parseColor(f.color) }));

    const contrast = (parts || []).map((part) => {
        const need = part.large ? 3 : 4.5, base = { label: String(part.label || part.text), need };
        const text = String(part.text || '').split('|').map(ink).find((x) => x != null);
        const fg = colour(text, vars);
        // Opacity on the part or on anything it sits in fades the text into what is under it; its colour alone cannot
        // say how far, so it is not read as if it were drawn solid.
        const faded = String(part.text || '').split('|').concat(part.on || []).some((sel) => {
            const o = prop(sel, ['opacity']);
            if (o == null) return false;
            const m = /^([\d.]+)(%?)$/.exec(String(o).trim());
            return !m || +m[1] / (m[2] ? 100 : 1) < 1;
        });
        if (faded) return { ...base, ratio: null, on: null, status: 'unassessed', why: WHY.faded };
        if (!fg.c) return { ...base, ratio: null, on: null, status: 'unassessed', why: WHY[fg.why] };
        if (fg.c.a === 0) return { ...base, ratio: null, on: null, status: 'unassessed', why: WHY.gradient };
        const stack = [fg.c];
        for (const sel of part.on || []) {
            const bg = ground(sel);
            if (bg == null) continue;
            if (bg.image != null) return { ...base, ratio: null, on: null, status: 'unassessed', why: WHY.gradient };
            const g = colour(bg.c, vars);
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
    const judge = (a, selector, moved) => {
        const props = moved || (a.name ? css.keyframes[a.name] : []);
        const { durationMs, delayMs } = a;
        if (!moved) played.push({ ...a, selector });
        animations.push({ selector, name: a.name, durationMs, delayMs, loop: a.loop, token: a.token, props });
        // A timing this cannot work out is not 0 ms: it is said, and the timing checks wait for it.
        if (a.unread) return void say('unread', 'unassessed', selector, `Its timing ${a.unread} cannot be read here; check it by hand.`);
        // Keyframes that are not in this CSS move something this cannot see: their flash, spin and repaint are unknown.
        if (!moved && !a.name && a.unknown) say('unread', 'unassessed', selector, `Its keyframes ${a.unknown} are not in this CSS; check them by hand.`);
        const repaints = props.filter((x) => !MOVES.test(x));
        // Under a third of a second a cycle, a loop or more than three repeats flashes more than three times a second.
        const flashes = durationMs < BUDGET.flashMs && (a.loop || a.iterations > 3) && props.some((x) => /opacity|color|background|filter|visibility|fill|stroke|shadow/.test(x));
        if (flashes) say('flash', 'fail', selector, 'It could flash more than three times a second.');
        if (a.loop) {
            if (!flashes && durationMs < BUDGET.loopMinMs) say('busy-loop', 'fail', selector, `A loop under ${BUDGET.loopMinMs / 1000} s keeps pulling the eye off the stream.`);
            if (props.includes('rotate')) say('spin', 'fail', selector, 'Nothing spins.');
            if (repaints.length) say('repaint', 'fail', selector, `A loop that moves ${repaints.join(', ')} repaints every frame while idle.`);
        } else {
            const settle = delayMs + durationMs * a.iterations;
            if (settle > BUDGET.settleMs[k]) say('slow', 'fail', selector, `It settles after ${Math.round(settle)} ms; a ${k} settles within ${BUDGET.settleMs[k]} ms.`);
            if (repaints.length) say('repaint', 'advice', selector, `It moves ${repaints.join(', ')}; transform and opacity stay off the main thread.`);
        }
    };
    const item = (t) => ({ name: t.name, none: t.none, durationMs: t.times[0] || 0, delayMs: t.times[1] || 0, loop: t.loop, iterations: t.loop ? 1 : t.iterations, token: t.token, unread: t.unread, unknown: t.unknown });
    const idle = (a) => a.none || (!a.name && !a.unknown && !a.durationMs && !a.unread);
    const BLANK = { name: null, none: false, durationMs: 0, delayMs: 0, loop: false, iterations: 1, token: true, unread: null, unknown: null };
    const mods = [], played = [];
    for (const r of css.rules) {
        if (r.still) continue;
        const selector = r.selectors.join(', ');
        let list = null, trans = null; const long = {}, tlong = {};
        for (const [p, v] of r.decls) {
            if (p === 'animation' || p === 'transition') {
                const items = split(v, ',').map((x) => timing(x, css.keyframes, vars));
                for (const a of items) if (!a.token && a.times.length) say('token', 'advice', selector, 'Its timing bypasses the motion tokens (--ov-dur-*, --ov-ease-*).');
                // The shorthand resets the longhands set before it.
                if (p === 'animation') { list = items.map(item); for (const l of LONG) delete long[l]; }
                else { trans = items; for (const l of TLONG) delete tlong[l]; }
            } else if (TLONG.includes(p)) {
                tlong[p] = split(v, ',').map((x) => (p === 'transition-property' ? x.trim().toLowerCase() : timing(x, css.keyframes, vars)));
                if (p === 'transition-duration' && tlong[p].some((a) => !a.token && a.times.length)) say('token', 'advice', selector, 'Its timing bypasses the motion tokens (--ov-dur-*, --ov-ease-*).');
            } else if (LONG.includes(p)) {
                long[p] = split(v, ',').map((x) => timing(x, css.keyframes, vars));
                if (p === 'animation-duration' && long[p].some((a) => !a.token && a.times.length)) say('token', 'advice', selector, 'Its timing bypasses the motion tokens (--ov-dur-*, --ov-ease-*).');
            }
        }
        // As many animations as names; the other lists repeat. Longhands alone with a name and a duration are a whole
        // animation; any other longhand changes the animation another rule gives the element.
        if (list || (long['animation-name'] && long['animation-duration'])) {
            const count = long['animation-name'] ? long['animation-name'].length : list.length;
            for (let i = 0; i < count; i++) {
                const a = merge(list ? list[i % list.length] : BLANK, long, i);
                if (!idle(a)) judge(a, selector);
            }
        } else if (Object.keys(long).length) mods.push({ selector, long });
        // A transition is a one-shot too: what it moves settles within the budget, and it needs the reduced rule.
        if (trans || tlong['transition-duration']) {
            const props = tlong['transition-property'] || (trans || []).map((t) => (t.idents.find((x) => !KEYWORDS.test(x) || /^all$/i.test(x)) || 'all').toLowerCase());
            const count = Math.max(props.length, trans ? trans.length : 0);
            for (let i = 0; i < count; i++) {
                const t = trans ? trans[i % trans.length] : null, d = tlong['transition-duration'], l = tlong['transition-delay'];
                const dur = d ? d[i % d.length] : t, del = l ? l[i % l.length] : null;
                const a = { name: null, none: /^none$/i.test(props[i % props.length]), loop: false, iterations: 1, token: dur ? dur.token : true,
                    durationMs: dur ? dur.times[0] || 0 : 0, delayMs: del ? del.times[0] || 0 : t && !l ? t.times[1] || 0 : 0,
                    unread: (dur && dur.unread) || (del && del.unread) || (t && t.unread) || null };
                if (!a.none && (a.durationMs || a.unread)) judge(a, selector, [props[i % props.length]]);
            }
        }
    }
    // A staggered part (animation-delay on its own, or another longhand) changes the one-shot whose selector it shares
    // the most of (".sc > :nth-child(2)" delays ".sc > *"), and is judged as that one-shot changed.
    const shared = (a, b) => { let n = 0; while (n < a.length && a[n] === b[n]) n++; return n; };
    // A longhand can change a loop too (".x.fast { animation-duration: 200ms }"), so loops are candidates as well.
    const base = played.slice();
    for (const { selector, long } of mods) {
        const near = base.reduce((best, a) => (!best || shared(a.selector, selector) > shared(best.selector, selector) ? a : best), null);
        const count = Math.max(...Object.values(long).map((l) => l.length));
        for (let i = 0; i < count; i++) {
            const a = merge(near || BLANK, long, i);
            if (!idle(a)) judge(a, selector);
        }
    }
    if (animations.length && !css.reduced) say('reduced-motion', 'fail', null, 'It moves but has no reduced-motion rule and no [data-ov-motion] Off rule.');
    for (const href of css.unread) say('unread', 'unassessed', null, `It loads ${href}, which this does not read; lint that sheet too.`);

    const failing = contrast.some((c) => c.status === 'fail') || findings.some((f) => f.severity === 'fail');
    const partial = contrast.some((c) => c.status === 'unassessed') || findings.some((f) => f.severity === 'unassessed');
    const meta = doc.$extensions['network.openvibe'];
    return {
        kind: k, theme: meta.slug, mode: meta.mode, ok: !failing && !partial,
        verdict: failing ? 'fail' : partial ? 'partial' : 'pass',
        scene: frames.map((f) => f.id), contrast,
        motion: { reduced: css.reduced, animations, findings },
    };
}

module.exports = { lint, parse, colour, SCENE, BUDGET, KINDS };
