'use strict';
/**
 * The glyph exports beside the fonts, checked against the one code-point list (plan 147): the npm packages (plain
 * JavaScript, React, Vue, Svelte), the Android VectorDrawable, the favicon set's SVG and the SVG sprite. Each must
 * carry every glyph in glyph-codepoints.json, nothing else, and the glyph's own drawing, with no shape lost.
 *
 *   report(deps?) → { ok, glyphs, list, formats: [{ id, label, file, carries, of, missing, extra, differ, ok }] }
 *   current()     → report() of what this site serves, built once (the exports only change with a release)
 *
 * deps are injectable for tests: { names, codepoints, path, solid, tarball, packages, sprite, vectorDrawable, faviconSvg }.
 */
const fs = require('fs');
const zlib = require('zlib');
const glyphs = require('openvibe-shared/glyphs');
const ex = require('./export');
const formats = require('./formats');
const npm = require('./npm');
const fontParity = require('./parity');

const CAP = 50;   // names listed per problem; the counts stay exact
const SHAPES = /<(path|circle|rect|ellipse|line|polyline|polygon)\b/g;
const shapeCount = (markup) => (String(markup || '').match(SHAPES) || []).length;
const pascal = (n) => n.split('-').map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join('');

/** The files in a gzipped tar: { 'package/x': string }. */
function untar(tgz) {
    const tar = zlib.gunzipSync(tgz);
    const out = {};
    for (let at = 0; at + 512 <= tar.length;) {
        const name = tar.toString('utf8', at, at + 100).replace(/\0.*$/s, '');
        if (!name) break;
        const size = parseInt(tar.toString('utf8', at + 124, at + 136).replace(/\0.*$/s, '').trim(), 8) || 0;
        out[name] = tar.toString('utf8', at + 512, at + 512 + size);
        at += 512 + Math.ceil(size / 512) * 512;
    }
    return out;
}

function defaults() {
    let codepoints = {};
    let sprite = '';
    try { codepoints = JSON.parse(fs.readFileSync(ex.PACK['glyph-codepoints.json'].path, 'utf8')).glyphs || {}; } catch { /* reported as an empty list */ }
    try { sprite = fs.readFileSync(ex.PACK['ov-glyphs.svg'].path, 'utf8'); } catch { /* reported as missing every glyph */ }
    return {
        names: Array.isArray(glyphs.NAMES) ? glyphs.NAMES : Object.keys(glyphs.NAMES),
        codepoints, sprite,
        path: (n) => glyphs.path(n), solid: (n) => glyphs.solid(n) || '',
        tarball: npm.tarball, packages: Object.keys(npm.PACKAGES),
        vectorDrawable: (n, style) => formats.vectorDrawable(n, ex.options({ size: 24, style })),
        faviconSvg: (n) => ex.svg(n, ex.options({ size: 32 })),
    };
}

/** One format's row: names it lacks, names it adds, names whose drawing is not the glyph's. */
function row(id, label, file, list, has, differ, extra = []) {
    const missing = list.filter((n) => !has.has(n));
    const carries = list.length - missing.length - differ.filter((n) => has.has(n)).length;
    return { id, label, file, carries, of: list.length, missing: missing.slice(0, CAP), extra: extra.slice(0, CAP), differ: differ.slice(0, CAP),
        ok: list.length > 0 && !missing.length && !extra.length && !differ.length };
}

function report(deps = {}) {
    const d = { ...defaults(), ...deps };
    // The list is read by the fonts' rule (parity.js codepointsOf): an entry counts only with a real code point (four to
    // six hex digits), and E001, e001 and 0E001 are the same one.
    const inList = new Set(Object.keys(d.codepoints).filter((n) => fontParity.VALID_CP(d.codepoints[n])));
    const list = [...inList].sort();
    const { missing: withoutCodePoint, reused } = fontParity.codepointsOf(list.concat(d.names.filter((n) => !inList.has(n))), d.codepoints);
    const listCheck = {
        codePoints: list.length,
        withoutCodePoint: withoutCodePoint.slice(0, CAP),
        withoutGlyph: list.filter((n) => !d.names.includes(n)).slice(0, CAP),
        reused: reused.slice(0, CAP),
    };
    listCheck.ok = list.length > 0 && !withoutCodePoint.length && !listCheck.withoutGlyph.length && !reused.length;

    const out = [];
    for (const file of d.packages) {
        const id = file.replace(/\.tgz$/, '');
        let files = {};
        try { files = untar(d.tarball(file)); } catch { /* an unreadable tarball carries nothing */ }
        let data = {};
        const m = String(files['package/glyphs.mjs'] || '').match(/^export const DATA = (\{.*\});$/m);
        try { data = m ? JSON.parse(m[1]) : {}; } catch { data = {}; }
        const has = new Set(Object.keys(data));
        const differ = list.filter((n) => has.has(n) && (!Array.isArray(data[n]) || data[n][0] !== d.path(n) || (data[n][1] || '') !== d.solid(n)));
        if (id === 'openvibe-icons-react') {
            // A component per glyph, exported once: a missing or doubled <Name>Icon is a glyph React cannot import.
            const js = String(files['package/index.mjs'] || '');
            const count = new Map();
            for (const c of js.matchAll(/^export const (\w+)Icon = /gm)) count.set(c[1], (count.get(c[1]) || 0) + 1);
            for (const n of list) if (has.has(n) && count.get(pascal(n)) !== 1 && !differ.includes(n)) differ.push(n);
        }
        out.push(row(id, `npm: ${id}`, `/icons/npm/${file}`, list, has, differ, [...has].filter((n) => !inList.has(n))));
    }

    // Android draws paths only: every shape of the line and the solid drawing must come out as a path.
    const androidHas = new Set();
    const androidDiffer = [];
    for (const n of list) {
        const line = d.path(n);
        const xml = line ? d.vectorDrawable(n, 'line') : '';
        if (!xml) continue;
        androidHas.add(n);
        const solid = d.solid(n);
        const lost = shapeCount(xml) !== shapeCount(line)
            || (solid && shapeCount(d.vectorDrawable(n, 'solid')) !== shapeCount(solid));
        if (lost) androidDiffer.push(n);
    }
    out.push(row('android', 'Android VectorDrawable', '/icons/<name>.xml', list, androidHas, androidDiffer));

    // The favicon set is drawn from favicon.svg's choices; at 32 px that is the line drawing, every shape of it.
    const favHas = new Set();
    const favDiffer = [];
    for (const n of list) {
        const svg = d.path(n) ? d.faviconSvg(n) : '';
        if (!svg) continue;
        favHas.add(n);
        if (shapeCount(svg) !== shapeCount(d.path(n))) favDiffer.push(n);
    }
    out.push(row('favicon', 'Favicon set (favicon.svg)', '/icons/<name>/favicon.zip', list, favHas, favDiffer));

    // The sprite: <symbol id="ovg-<name>"> is the regular drawing; ovg-<name>-<style> are its styles.
    const symbols = new Map();
    for (const s of String(d.sprite).matchAll(/<symbol id="ovg-([a-z0-9-]+)"[^>]*>([\s\S]*?)<\/symbol>/g)) symbols.set(s[1], s[2]);
    const styled = /-(thin|light|regular|bold|solid|duotone)$/;
    const spriteExtra = [...symbols.keys()].filter((id) => !inList.has(id) && !(styled.test(id) && inList.has(id.replace(styled, ''))));
    const spriteDiffer = list.filter((n) => symbols.has(n) && symbols.get(n) !== d.path(n));
    out.push(row('sprite', 'SVG sprite', '/icons/pack/ov-glyphs.svg', list, new Set(symbols.keys()), spriteDiffer, spriteExtra));

    return { ok: listCheck.ok && out.every((f) => f.ok), glyphs: d.names.length, list: listCheck, formats: out };
}

let built = null;
const current = () => (built = built || report());

module.exports = { report, current, untar, shapeCount };
