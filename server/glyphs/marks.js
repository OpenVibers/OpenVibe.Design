'use strict';
/**
 * Every icon and logo in one place (2027-01-02): our own glyphs, the brands (openvibe-shared/brands), the AI makers
 * (openvibe-shared/ai-marks) and our sites' marks (each site's glyph), in the sets a post names them by
 * (openvibe-publishing's marks: [[icon:twitch]], [[brand:x]], [[ai:Anthropic]], [[site:live]]).
 *
 *   draw(set, name, query) → { svg, title } or null: a brand, AI or site mark with the PNG maker's choices (size, color,
 *                            pad, ground, rounding, bg). color=brand is the mark's own colour (a brand's or an AI maker's
 *                            by default; the OpenVibe gradient for a site, found by its id or its address); a dark mark on a dark ground turns light, and with no ground
 *                            it turns white where the viewer reads in the dark.
 *   png(set, name, query)  → a PNG Buffer (resvg), or null
 *   search(q, { set, limit, find }) → the entries nearest first: { set, name, title, color, words, use, rights? }
 *   rightsOf(slug)         → a brand's { source, guidelines, licence } from Shared's docs/brand-sources.md
 */
const fs = require('fs');
const path = require('path');
const glyphs = require('openvibe-shared/glyphs');
const brands = require('openvibe-shared/brands');
const ai = require('openvibe-shared/ai-marks');
const contracts = require('openvibe-contracts');
const ex = require('./export');
const rounding = require('./rounding');
const aliases = require('./aliases');
const { liveSites, addressName } = require('./site-marks');

const SETS = ['icon', 'brand', 'ai', 'site'];
const has = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
// Publishing's marks, once its release carries them: then "use" is exactly what a post draws. Optional.
const publishing = (() => { try { return require('openvibe-publishing/marks'); } catch { return null; } })();

let sources = null;
function rightsOf(slug) {
    if (!sources) {
        sources = {};
        try {
            const md = fs.readFileSync(path.join(path.dirname(require.resolve('openvibe-shared/brands')), 'docs', 'brand-sources.md'), 'utf8');
            for (const line of md.split('\n')) {
                const c = line.split('|').map((x) => x.trim());
                const m = c.length >= 7 && /^`([a-z0-9-]+)`$/.exec(c[2]);
                if (m) sources[m[1]] = { source: c[3] || null, guidelines: c[4] || null, licence: c[5] || null };
            }
        } catch { /* no table: the marks still draw, without their sources */ }
    }
    return has(sources, slug) ? sources[slug] : null;
}

const AI_KEY = new Map(ai.FAMILIES.map((k) => [k.toLowerCase(), k]));
const aiInner = (key) => (/<svg[^>]*>([\s\S]*)<\/svg>/.exec(ai.mark(key, { label: false })) || [])[1] || '';
let siteList = null;
function sites() {
    if (!siteList) {
        siteList = new Map();
        for (const m of liveSites(contracts.services.manifests)) {
            // The same glyph the site marks receipt shows: by id, then by its openvibe.<name> address (media-hub is video).
            const address = addressName(m.publicOrigin);
            const glyph = glyphs.forApp(m.id) || (address && address !== m.id ? glyphs.forApp(address) : null);
            let host = null;
            try { host = new URL(m.publicOrigin).hostname.replace(/^www\./, ''); } catch { /* no address: its id is enough */ }
            // How a post names it: Publishing's [[site:…]] finds a glyph by the name alone (forApp), so a site whose id has
            // no glyph of its own is written by its address ([[site:video]], not [[site:media-hub]]).
            const post = glyphs.forApp(m.id) ? m.id : address;
            if (glyph && glyphs.path(glyph)) siteList.set(m.id, { title: String(m.name || m.id), glyph, host, address, post });
        }
    }
    return siteList;
}
/** A site by its id, or by the name a post uses for it (its address: video is media-hub). */
function siteOf(name) {
    const all = sites();
    if (all.has(name)) return all.get(name);
    for (const s of all.values()) if (s.post === name) return s;
    return null;
}

/** WCAG relative luminance of a 6-digit hex (no #). */
function lum(hex) {
    const c = [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
    return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
}
const contrast = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
const full = (h) => (h.length === 3 ? h.split('').map((x) => x + x).join('') : h);

/** A filled 24-unit drawing (a brand or an AI maker) inside the maker's box, ground and colour. */
function filled(inner, { title, own, evenodd }, q) {
    // A logo fills its 24 units to the edge: on a ground, with no padding asked, it keeps clear of the ground's rim.
    const given = ex.options(q);
    const o = (q.pad == null || q.pad === '') && given.ground !== 'none' ? { ...given, pad: 16 } : given;
    const asked = String(q.color || '').toLowerCase();
    const brand = asked === 'brand' || !q.color;
    let fill = brand ? full((own || `#${ex.DEFAULT.color}`).replace('#', '')) : o.color;
    let darkSwap = false;
    if (brand && o.ground !== 'none') {
        const bg = full(o.bg);
        if (contrast(fill, bg) < 1.6) fill = lum(bg) > 0.4 ? '10131a' : 'ffffff';
    } else if (brand && lum(fill) < 0.12) darkSwap = true;
    const box = +(24 / (1 - (2 * o.pad) / 100)).toFixed(3);
    const off = +((box - 24) / 2).toFixed(3);
    const paint = fill === 'mark' ? 'url(#ovl-mark)' : `#${fill}`;
    const defs = fill === 'mark' ? `<defs><linearGradient id="ovl-mark" gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="24" y2="24"><stop offset="0" stop-color="${ex.MARK[0]}"/><stop offset="1" stop-color="${ex.MARK[1]}"/></linearGradient></defs>` : '';
    const style = darkSwap ? '<style>@media (prefers-color-scheme:dark){.ovl{fill:#fff}}</style>' : '';
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${box} ${box}" width="${o.size}" height="${o.size}" role="img" aria-label="${esc(title)}">`
        + `<title>${esc(title)}</title>${style}${defs}${rounding.ground({ ground: o.ground, rounding: o.rounding, box, bg: o.bg })}`
        + `<g class="ovl" transform="translate(${off} ${off})" fill="${paint}"${evenodd ? ' fill-rule="evenodd"' : ''}>${inner}</g></svg>`;
}

function draw(set, name, q = {}) {
    if (set === 'brand') {
        const b = brands.get(name);
        return b ? { title: b.title, svg: filled(`<path d="${b.path}"/>`, { title: b.title, own: b.hex }, q) } : null;
    }
    if (set === 'ai') {
        const key = AI_KEY.get(name);
        return key ? { title: ai.NAMES[key], svg: filled(aiInner(key), { title: ai.NAMES[key], evenodd: true }, q) } : null;
    }
    if (set === 'site') {
        const s = siteOf(name);
        if (!s) return null;
        // A site's own colour is the OpenVibe gradient: with no colour asked, as with color=brand (not the glyphs' ink,
        // which vanishes on a dark ground).
        const o = ex.options({ ...q, color: !q.color || String(q.color).toLowerCase() === 'brand' ? 'mark' : q.color });
        return { title: s.title, glyph: s.glyph, opts: o, svg: ex.svg(s.glyph, o).replace(/<title>[^<]*<\/title>/, `<title>${esc(s.title)}</title>`) };
    }
    return null;
}

const pngCache = new Map();
let Resvg = null;
function png(set, name, q = {}) {
    const d = draw(set, name, q);
    if (!d) return null;
    if (d.glyph) return ex.png(d.glyph, d.opts);
    const o = ex.options(q);
    const key = `${o.size * o.scale}|${d.svg}`;
    if (pngCache.has(key)) return pngCache.get(key);
    if (!Resvg) ({ Resvg } = require('@resvg/resvg-js'));
    const out = new Resvg(d.svg, { fitTo: { mode: 'width', value: o.size * o.scale }, font: { loadSystemFonts: false } }).render().asPng();
    pngCache.set(key, out);
    if (pngCache.size > 200) pngCache.delete(pngCache.keys().next().value);
    return out;
}

const lower = (xs) => [...new Set(xs.filter(Boolean).map((x) => String(x).toLowerCase()))];
let index = null;
function entries() {
    if (index) return index;
    const faOf = (map, v) => Object.keys(map).filter((k) => map[k] === v);
    const icon = glyphs.NAMES.map((n) => ({ set: 'icon', name: n, title: n.replace(/-/g, ' '), color: null,
        words: lower([n, ...n.split('-'), ...((glyphs.META[n] || {}).tags || []), ...faOf(glyphs.FA, n), ...aliases.words(n)]) }));
    const brand = brands.SLUGS.map((s) => ({ set: 'brand', name: s, title: brands.BRANDS[s].title, color: brands.BRANDS[s].hex,
        words: lower([s, brands.BRANDS[s].title, ...faOf(brands.FA, s)]), rights: rightsOf(s) }));
    const aiSet = ai.FAMILIES.map((k) => ({ set: 'ai', name: k.toLowerCase(), title: ai.NAMES[k], color: null, words: lower([k, ai.NAMES[k], 'ai']),
        rights: { source: 'https://github.com/lobehub/lobe-icons', guidelines: null, licence: 'MIT, LobeHub icons' } }));
    const site = [...sites()].map(([id, s]) => ({ set: 'site', name: id, title: s.title, color: null, words: lower([id, s.title, s.host || `openvibe.${id}`, s.address, s.glyph]), post: s.post || id }));
    return (index = [...icon, ...brand, ...aiSet, ...site]);
}

// Publishing's answer is the entry when set and name agree (an AI maker by its family: "claude" is Anthropic; a site by
// the name a post uses for it).
const same = (f, e) => !!f && f.set === e.set && (e.set === 'ai' ? String(ai.family(f.name) || '').toLowerCase() : f.name) === (e.post || e.name);

/** How a post names this entry: [[icon:name]] when the icon lookup reaches it, else its own set. */
function useOf(e, find) {
    const name = e.post || e.name;
    let plainReaches;
    if (find) {
        const f = find('icon', name);
        plainReaches = same(f, e);
    } else {
        const glyph = (n) => !!(glyphs.path(n) || glyphs.fromFa(n));
        plainReaches = e.set === 'icon' || (e.set === 'brand' && !glyph(e.name))
            || (e.set === 'ai' && !glyph(e.name) && !brands.get(e.name));
    }
    return `[[${plainReaches ? 'icon' : e.set}:${name}]]`;
}

function search(query, { set = '', limit = 24, find = publishing && publishing.find } = {}) {
    const q = String(query || '').trim().toLowerCase().slice(0, 100);
    const sets = String(set || '').toLowerCase().split(',').map((x) => x.trim()).filter((x) => SETS.includes(x));
    const n = Math.min(Math.max(Number(limit) || 24, 1), 100);
    const terms = q.split(/\s+/).filter(Boolean);
    const slug = q.replace(/[\s_.]+/g, '-');
    const hits = new Set([`icon:${aliases.resolve(q)}`, `brand:${brands.fromFa(slug)}`, `ai:${(ai.family(q) || '').toLowerCase()}`, `site:${slug.replace(/^openvibe-/, '')}`]);
    const drawn = q && find ? find('icon', slug) : null;
    const scored = [];
    entries().forEach((e, order) => {
        if (sets.length && !sets.includes(e.set)) return;
        let score = 1;
        if (q) {
            if (same(drawn, e)) score = 110;
            else if (e.name === slug || e.title.toLowerCase() === q) score = 100;
            else if (hits.has(`${e.set}:${e.name}`)) score = 95;
            else if (!terms.every((t) => e.words.some((w) => w.includes(t)))) return;
            else score = e.words.includes(q) ? 80 : e.name.startsWith(slug) ? 70 : e.words.some((w) => w.startsWith(q)) ? 60 : e.name.includes(slug) ? 50 : 30;
        }
        scored.push([e, score, order]);
    });
    return scored.sort((a, b) => b[1] - a[1] || a[2] - b[2]).slice(0, n).map(([e]) => ({ ...e, use: useOf(e, find) }));
}

module.exports = { SETS, draw, png, search, entries, rightsOf, lum, contrast };
