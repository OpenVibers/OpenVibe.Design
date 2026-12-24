'use strict';

/**
 * Generic stand-ins where a product's own mark belongs (plan 148), read from a page's markup for the page audit
 * (server/review/page-audit.js) and so for the daily watch of every site's front door.
 *
 * Two sets draw OpenVibe's icons, and their roles stay apart (rule two-icon-sets):
 *   - the product marks, Shared's ov-icons.js: <span class="ov-icon" data-icon="live"> and the app tile
 *     <span class="ov-appicon" data-icon="live">. A name the set has no mark for draws the fallback mark, a bare "V",
 *     so a product grid of "V"s looks whole and says nothing (4.182.0: five of them on Live's and Network's homes).
 *   - the UI glyphs, Shared's glyphs.js: <i data-ov-icon="…">. A link to a product that leads with a plain circle,
 *     square or box glyph, when that is not the product's own glyph (glyphs.forApp), is a placeholder dressed as a mark.
 *
 * What the page itself drew wins: a mark drawn on the server carries the key it resolved to (data-ovi, or the app
 * tile's inner .ov-icon), so a page on a newer Shared that knows a mark Design's pin does not is not counted. An empty
 * mark is the blank-glyph check's, not this one's; data-icon="ov" is the network's own mark.
 *
 *   standInMarks(page) → [{ at, tag, why }]   page: markup with scripts, styles and templates already taken out
 */

const icons = require('openvibe-shared/icons');
const glyphs = require('openvibe-shared/glyphs');

// The plain shapes a page reaches for when it has nothing better. Each is a real glyph (inventory's mark is the box,
// Space's the cubes), so it is a stand-in only on a product whose own glyph it is not.
const PLAIN = new Set(['circle', 'square', 'box', 'cubes', 'shapes'].filter((n) => glyphs.path(n)));
const FALLBACK = 'ov';

const NAMED = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const decode = (v) => String(v).replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e) => {
    if (e[0] === '#') {
        const n = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
        return n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : m;
    }
    return NAMED[e.toLowerCase()] ?? m;
});
const attr = (tag, name) => {
    const m = new RegExp(`\\s${name}\\s*=\\s*("([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i').exec(tag);
    return m ? decode(m[2] ?? m[3] ?? m[4] ?? '').trim() : null;
};
const classes = (tag) => (attr(tag, 'class') || '').split(/\s+/).filter(Boolean);
// A tag written inside an attribute (a template in data-*, quotes escaped as &quot;) is no element.
const real = (tag) => !/&quot;|&#34;/.test(tag);

/** The glyph a UI icon element draws: data-ov-icon, the shim's data-ovg, or a Font Awesome name with a twin. */
function glyphOf(tag) {
    const own = attr(tag, 'data-ov-icon') ?? attr(tag, 'data-ovg');
    if (own) return own.toLowerCase();
    for (const c of classes(tag)) {
        const g = /^fa-[a-z0-9-]+$/.test(c) ? glyphs.fromFa(c) : null;
        if (g) return g;
    }
    return null;
}

/** "openvibe.chat" → "chat": the product a link goes to, or null for anywhere else. */
function productOf(href) {
    const m = /^(?:https?:)?\/\/(?:www\.)?openvibe\.([a-z]+)\.?(?=$|[/:?#])/i.exec(String(href || '').trim());
    return m ? m[1].toLowerCase() : null;
}

function marks(page, out) {
    for (const m of page.matchAll(/<[a-z][a-z0-9-]*\b[^>]*>/gi)) {
        const tag = m[0];
        if (!real(tag)) continue;
        const cls = classes(tag);
        const app = cls.includes('ov-appicon');
        if (!app && !cls.includes('ov-icon')) continue;
        const asked = (attr(tag, 'data-icon') || '').toLowerCase();
        if (!asked || asked === FALLBACK) continue;
        let drawn = app ? null : attr(tag, 'data-ovi');
        if (app) {
            // appHtml() draws the tile's mark inside it on the server: the inner .ov-icon says what this page resolved.
            const inner = /^\s*(<span\b[^>]*>)/i.exec(page.slice(m.index + tag.length, m.index + tag.length + 400));
            if (inner && classes(inner[1]).includes('ov-icon')) drawn = attr(inner[1], 'data-ovi');
        }
        drawn = (drawn || icons.resolve(asked)).toLowerCase();
        if (drawn !== FALLBACK) continue;
        // "ov:live" is how a button or heading names a product's glyph (glyphs.forApp); the ringed mark is plain "live".
        const bare = asked.replace(/^ov:/, '');
        const mark = bare !== asked && icons.resolve(bare) !== FALLBACK ? icons.resolve(bare) : null;
        const glyph = glyphs.path(asked) ? asked : glyphs.fromFa(`fa-${asked}`);
        const why = mark ? `data-icon="${asked}" draws the bare "V": the mark is data-icon="${mark}"`
            : glyph ? `data-icon="${asked}" draws the bare "V": "${asked}" is a glyph, so data-ov-icon="${glyph}"`
                : `data-icon="${asked}" draws the bare "V": no product mark has that name`;
        out.push({ at: m.index, tag, why });
    }
}

function links(page, out) {
    for (const m of page.matchAll(/<a\b[^>]*>([\s\S]{0,1500}?)<\/a\s*>/gi)) {
        const open = /^<a\b[^>]*>/i.exec(m[0])[0];
        if (!real(open)) continue;
        const product = productOf(attr(open, 'href'));
        if (!product) continue;
        // The first icon in the link is its mark; a dot after the name is a status, not the mark.
        const first = [...m[1].matchAll(/<(?:i|span|svg)\b[^>]*>/gi)].map((t) => t[0]).find((t) => {
            const c = classes(t);
            return c.includes('ov-icon') || c.includes('ov-appicon') || glyphOf(t);
        });
        if (!first) continue;
        const c = classes(first);
        if (c.includes('ov-icon') || c.includes('ov-appicon')) continue;   // a product mark: marks() reads it
        const glyph = glyphOf(first);
        const own = glyphs.forApp(product);
        if (!PLAIN.has(glyph) || glyph === own) continue;
        out.push({ at: m.index, tag: first, why: `a link to openvibe.${product} leads with a plain "${glyph}"${own ? `; its glyph is "${own}"` : ''}` });
    }
}

function standInMarks(page) {
    const out = [];
    const html = String(page || '');
    marks(html, out);
    links(html, out);
    return out.sort((a, b) => a.at - b.at);
}

module.exports = { standInMarks, productOf, PLAIN };
