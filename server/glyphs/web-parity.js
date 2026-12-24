'use strict';
/**
 * The web exports held to the one code-point list (plan 147), beside the fonts (parity.js): the CSS classes
 * (/icons.css), the <ov-icon> web component (public/ov-icon.js, and the batched lookup it asks) and the PNGs inside each
 * favicon set (/icons/<name>/favicon.zip). Each must carry every glyph in glyph-codepoints.json, nothing else, drawn as
 * that glyph; a glyph the route's own name filter refuses is named too, since nobody can ask for it.
 *
 *   report(deps?) → Promise<{ ok, glyphs, list, formats: [{ id, label, file, carries, of, missing, extra, differ, refused, ok, error? }] }>
 *   current()     → report() of what this site serves, built once per process; callers at the same time share one build,
 *                   and a build that throws is not kept, so the next call tries again
 *
 * deps are injectable for tests: { names, codepoints, path, solid, css, script, lookup, favicon, nameOk, bg }.
 */
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const glyphs = require('openvibe-shared/glyphs');
const ex = require('./export');
const formats = require('./formats');
const aliases = require('./aliases');
const { decodePng } = require('./trace');
const { check } = require('./parity');

const SCRIPT = path.join(__dirname, '..', '..', 'public', 'ov-icon.js');
const CAP = 50;   // names listed per problem; the counts stay exact
const tick = () => new Promise((resolve) => setImmediate(resolve));
const geometry = (markup) => formats.shapes(markup).map(formats.toPath);
const same = (a, b) => { const x = geometry(a), y = geometry(b); return x.length > 0 && x.length === y.length && x.every((d, i) => d === y[i]); };

function defaults() {
    let codepoints = {};
    let script = '';
    try { codepoints = JSON.parse(fs.readFileSync(ex.PACK['glyph-codepoints.json'].path, 'utf8')).glyphs || {}; } catch { /* reported as an empty list */ }
    try { script = fs.readFileSync(SCRIPT, 'utf8'); } catch { /* reported: the component's rules could not be read */ }
    return {
        names: glyphs.NAMES, codepoints, script,
        path: (n) => glyphs.path(n) || '', solid: (n) => glyphs.solid(n) || '',
        css: formats.iconsCss(glyphs.NAMES),
        lookup: aliases.lookup,
        favicon: (n) => formats.faviconZip(n, ex.options(formats.FAVICON)),
        nameOk: (n) => ex.NAME.test(n),
        bg: formats.FAVICON.bg,
    };
}

function row(id, label, file, list, has, differ, { extra = [], refused = [], error } = {}) {
    const missing = list.filter((n) => !has.has(n) && !refused.includes(n));
    const bad = new Set([...differ, ...refused]);
    const carries = list.filter((n) => has.has(n) && !bad.has(n)).length;
    return { id, label, file, carries, of: list.length, missing: missing.slice(0, CAP), extra: extra.slice(0, CAP), differ: differ.slice(0, CAP), refused: refused.slice(0, CAP),
        ok: list.length > 0 && carries === list.length && !extra.length && !error, ...(error ? { error } : {}) };
}

/** /icons.css: the shared mask rule, then a class per glyph whose picture is its line drawing, and its solid where it has one. */
function cssRow(d, list, inList) {
    const css = String(d.css || '');
    const base = css.includes('[class^="icon-"],[class*=" icon-"]{') && css.includes('mask:var(--ovi) center/contain no-repeat');
    const pic = (s) => { try { return decodeURIComponent(s).replace(/'/g, '"'); } catch { return ''; } };
    const line = new Map(), solid = new Map();
    for (const m of css.matchAll(/^\.icon-([a-z0-9-]+)(\.is-solid)?\{--ovi:url\("data:image\/svg\+xml,([^"]*)"\)\}$/gm)) (m[2] ? solid : line).set(m[1], pic(m[3]));
    const differ = list.filter((n) => line.has(n) && (!base || !same(line.get(n), d.path(n))
        || (d.solid(n) ? !solid.has(n) || !same(solid.get(n), d.solid(n)) : solid.has(n))));
    const extra = [...new Set([...line.keys(), ...solid.keys()])].filter((n) => !inList.has(n));
    return row('css', 'CSS classes', '/icons.css', list, new Set(line.keys()), differ,
        { extra, refused: list.filter((n) => !d.nameOk(n)), error: base ? undefined : 'the shared mask rule is missing, so no class paints' });
}

/** <ov-icon>: its own name filter and batch, read from the script it serves, then the lookup it asks, batch by batch. */
function componentRow(d, list) {
    const script = String(d.script || '');
    const re = /var NAME = \/(.+)\/;/.exec(script);
    const batch = /names\.slice\(i, i \+ (\d+)\)/.exec(script);
    let NAME = null;
    try { NAME = re ? new RegExp(re[1]) : null; } catch { NAME = null; }
    const asks = script.includes("'/api/v1/glyphs?draw=1&names='");
    const file = '/ov-icon.js';
    if (!NAME || !batch || !asks) return row('component', '<ov-icon> web component', file, list, new Set(), [], { error: 'its name filter, batch or lookup could not be read from the script' });
    const refused = list.filter((n) => !NAME.test(n));
    const asked = list.filter((n) => NAME.test(n));
    const has = new Set(), differ = [], extra = [];
    let error;
    for (let i = 0; i < asked.length; i += Number(batch[1])) {
        const part = asked.slice(i, i + Number(batch[1]));
        let got = [];
        try { got = d.lookup(part.join(',')); } catch (err) { error = `the lookup failed: ${err.message}`; continue; }
        const by = new Map(got.map((g) => [g.asked || g.name, g]));
        for (const g of got) if (!part.includes(g.asked || g.name)) extra.push(g.asked || g.name);
        for (const n of part) {
            const g = by.get(n);
            if (!g || !g.svg) continue;   // the component draws nothing for an answer without a drawing
            has.add(n);
            if (g.name !== n || String(g.svg) !== d.path(n) || String(g.solid || '') !== d.solid(n)) differ.push(n);
        }
    }
    return row('component', '<ov-icon> web component', file, list, has, differ, { extra, refused, error });
}

/** The entries of a ZIP the export writer made (deflated, one central directory): { name: Buffer }. */
function unzip(buf) {
    const out = {};
    const end = buf.length - 22;
    if (end < 0 || buf.readUInt32LE(end) !== 0x06054b50) throw new Error('not a ZIP');
    let at = buf.readUInt32LE(end + 16);
    for (let i = 0, n = buf.readUInt16LE(end + 10); i < n; i++) {
        const nameLen = buf.readUInt16LE(at + 28), size = buf.readUInt32LE(at + 20), local = buf.readUInt32LE(at + 42);
        const lnl = buf.readUInt16LE(local + 26);
        out[buf.toString('utf8', at + 46, at + 46 + nameLen)] = zlib.inflateRawSync(buf.subarray(local + 30 + lnl, local + 30 + lnl + size));
        at += 46 + nameLen;
    }
    return out;
}

/** The share of a PNG's pixels that are ink: opaque, and plainly not the ground's colour. */
function inkOf({ rgba }, bg) {
    const r = parseInt(String(bg).slice(0, 2), 16) || 0, g = parseInt(String(bg).slice(2, 4), 16) || 0, b = parseInt(String(bg).slice(4, 6), 16) || 0;
    let ink = 0;
    for (let i = 0; i < rgba.length; i += 4) {
        if (rgba[i + 3] < 128) continue;
        const dr = rgba[i] - r, dg = rgba[i + 1] - g, db = rgba[i + 2] - b;
        if (dr > 48 || dr < -48 || dg > 48 || dg < -48 || db > 48 || db < -48) ink++;
    }
    return rgba.length ? ink / (rgba.length / 4) : 0;
}

/**
 * The favicon set's PNGs: each one named in FAVICON_PNGS is there, at its size, with the glyph's ink on the ground in
 * about the same share at every size, and no two glyphs that are drawn differently give the same picture; the <head>
 * lines and the manifest name only files the set has.
 */
async function faviconRow(d, list) {
    const has = new Set(), differ = [], refused = [];
    const seen = new Map();
    for (const n of list) {
        await tick();
        if (!d.nameOk(n)) { refused.push(n); continue; }
        let files;
        try { const zip = d.favicon(n); if (!zip) continue; files = unzip(zip); } catch { continue; }
        has.add(n);
        const linked = [...String(files['head.html'] || '').matchAll(/href="\/([^"]+)"/g), ...String(files['site.webmanifest'] || '').matchAll(/"src": "\/([^"]+)"/g)].map((m) => m[1]);
        let fine = linked.length > 0 && linked.every((f) => files[f]);
        const shares = [];
        for (const [file, size] of formats.FAVICON_PNGS) {
            if (!fine) break;
            try {
                const img = decodePng(files[file]);
                shares.push(inkOf(img, d.bg));
                fine = img.width === size && img.height === size && shares[shares.length - 1] > 0;
            } catch { fine = false; }
        }
        // The same drawing at every density: each PNG's ink share near the largest one's (anti-aliasing thickens the
        // small ones; 1 to 1.5 times is what the glyphs give), so a glyph drawn shrunk, cropped or blank at one size shows.
        const top = shares[shares.length - 1];
        if (fine && !shares.every((x) => x >= 0.8 * top && x <= 2 * top)) fine = false;
        const key = files[formats.FAVICON_PNGS[0][0]] ? crypto.createHash('sha256').update(files[formats.FAVICON_PNGS[0][0]]).digest('hex') : '';
        const twin = key && seen.get(key);
        if (twin && d.path(twin) !== d.path(n)) fine = false;
        if (key && !twin) seen.set(key, n);
        if (!fine) differ.push(n);
    }
    return row('favicon-png', 'Favicon PNGs', '/icons/<name>/favicon.zip', list, has, differ, { refused });
}

async function report(deps = {}) {
    const d = { ...defaults(), ...deps };
    const names = [...d.names];
    const list = Object.keys(d.codepoints).sort();
    const inList = new Set(list);
    const cp = check({ names, codepoints: d.codepoints, fonts: [] }).codepoints;
    const listCheck = { codePoints: list.length, withoutCodePoint: cp.missing.slice(0, CAP), withoutGlyph: list.filter((n) => !names.includes(n)).slice(0, CAP), unique: cp.unique };
    listCheck.ok = list.length > 0 && cp.ok && !listCheck.withoutGlyph.length;
    const out = [cssRow(d, list, inList), componentRow(d, list), await faviconRow(d, list)];
    return { ok: listCheck.ok && out.every((f) => f.ok), glyphs: names.length, list: listCheck, formats: out };
}

let building = null;
function current() {
    if (!building) building = module.exports.report().catch((err) => { building = null; throw err; });
    return building;
}

module.exports = { report, current, unzip, inkOf, SCRIPT };
