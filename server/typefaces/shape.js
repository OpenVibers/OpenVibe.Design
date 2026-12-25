'use strict';
/**
 * A glyph's shape as ink, for comparing outlines (plan 289: is a typeface ready?).
 *
 * Two outlines can be written differently and still be the same letter: moved sideways (the compiler centres the
 * ink in its advance anyway), started from another corner, written with other numbers. And an outline can pass
 * every check of the path and still draw no ink (a contour folded back on itself). So outlines are compared here
 * as what they fill: each one is cut into rows five font units tall, and each row is the stretches of x the
 * outline covers (non-zero winding, the rule a CFF font fills by).
 *
 *   ink(commands, { align })   -> { rows: Map<row, [[x1, x2], ...]>, area, box } from opentype.js path commands
 *   overlap(a, b)              -> { inter, union, xor } in square font units
 *
 * `align: true` moves the ink so it starts at x = 0, so where in its advance a letter sits does not count.
 * A heuristic at five units: it tells drawn-the-same and no-ink apart from real letters, not whether a face reads well.
 */

/** The height of one row, in font units. */
const STEP = 5;
/** How many straight pieces a curve becomes. */
const CURVE = 12;

/** The outline's contours as closed polygons. */
function polygons(commands) {
    const out = [];
    let poly = null;
    let x = 0, y = 0;
    for (const c of Array.isArray(commands) ? commands : []) {
        if (c.type === 'M') { poly = [[c.x, c.y]]; out.push(poly); x = c.x; y = c.y; continue; }
        if (c.type === 'Z') { poly = null; continue; }
        if (!poly) { poly = [[x, y]]; out.push(poly); }
        if (c.type === 'L') poly.push([c.x, c.y]);
        else if (c.type === 'Q') {
            for (let i = 1; i <= CURVE; i++) {
                const t = i / CURVE, u = 1 - t;
                poly.push([u * u * x + 2 * u * t * c.x1 + t * t * c.x, u * u * y + 2 * u * t * c.y1 + t * t * c.y]);
            }
        } else if (c.type === 'C') {
            for (let i = 1; i <= CURVE; i++) {
                const t = i / CURVE, u = 1 - t;
                poly.push([u * u * u * x + 3 * u * u * t * c.x1 + 3 * u * t * t * c.x2 + t * t * t * c.x,
                    u * u * u * y + 3 * u * u * t * c.y1 + 3 * u * t * t * c.y2 + t * t * t * c.y]);
            }
        }
        if (c.x !== undefined) { x = c.x; y = c.y; }
    }
    return out.filter((p) => p.length > 2);
}

/** Where the outline is filled along one row: sorted, separate stretches of x. */
function spansAt(edges, y) {
    const hits = [];
    for (const [x0, y0, x1, y1] of edges) {
        if ((y0 <= y && y < y1) || (y1 <= y && y < y0)) hits.push([x0 + (y - y0) * (x1 - x0) / (y1 - y0), y1 > y0 ? 1 : -1]);
    }
    hits.sort((a, b) => a[0] - b[0]);
    const spans = [];
    let winding = 0;
    let from = 0;
    for (const [hx, dir] of hits) {
        const was = winding;
        winding += dir;
        if (was === 0 && winding !== 0) from = hx;
        else if (was !== 0 && winding === 0 && hx > from) {
            const last = spans[spans.length - 1];
            if (last && from <= last[1]) last[1] = Math.max(last[1], hx);
            else spans.push([from, hx]);
        }
    }
    return spans;
}

function ink(commands, { align = false } = {}) {
    const polys = polygons(commands);
    let x1 = Infinity, y1 = Infinity, x2 = -Infinity, y2 = -Infinity;
    for (const p of polys) for (const [px, py] of p) { x1 = Math.min(x1, px); y1 = Math.min(y1, py); x2 = Math.max(x2, px); y2 = Math.max(y2, py); }
    const rows = new Map();
    if (!polys.length) return { rows, area: 0, box: null };
    const dx = align ? -x1 : 0;
    const edges = [];
    for (const p of polys) {
        for (let i = 0; i < p.length; i++) {
            const a = p[i], b = p[(i + 1) % p.length];
            if (a[1] !== b[1]) edges.push([a[0] + dx, a[1], b[0] + dx, b[1]]);
        }
    }
    let area = 0;
    for (let k = Math.floor(y1 / STEP); k * STEP < y2; k++) {
        const spans = spansAt(edges, k * STEP + STEP / 2);
        if (!spans.length) continue;
        rows.set(k, spans);
        for (const [a, b] of spans) area += (b - a) * STEP;
    }
    return { rows, area, box: { x1: x1 + dx, y1, x2: x2 + dx, y2 } };
}

/** How much two inks share, and how much only one of them covers. */
function overlap(a, b) {
    let inter = 0;
    for (const [k, sa] of a.rows) {
        const sb = b.rows.get(k);
        if (!sb) continue;
        let i = 0, j = 0;
        while (i < sa.length && j < sb.length) {
            const lo = Math.max(sa[i][0], sb[j][0]);
            const hi = Math.min(sa[i][1], sb[j][1]);
            if (hi > lo) inter += hi - lo;
            if (sa[i][1] < sb[j][1]) i++; else j++;
        }
    }
    inter *= STEP;
    const union = a.area + b.area - inter;
    return { inter, union, xor: union - inter };
}

/** Rows the ink covers in either shape, for a tolerance that grows with a letter's height. */
function rowsOf(a, b) {
    const keys = new Set([...a.rows.keys(), ...b.rows.keys()]);
    return keys.size;
}

module.exports = { ink, overlap, polygons, rowsOf, STEP };
