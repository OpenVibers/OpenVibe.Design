'use strict';

/**
 * Icons that draw nothing (plan 148), read from markup the way a browser and Shared's renderers read it, for the page
 * audit (server/review/page-audit.js).
 *
 * The markup is parsed as a browser does, not matched with patterns: a comment, a <template>, <noscript> (a page with
 * scripts), the text inside <textarea>, <title>, <xmp>, <iframe>, <noembed>, <noframes> and <script>/<style>, and markup
 * written inside an attribute's value are no elements. Attribute values are read as the browser reads them: the first
 * of a repeated attribute wins, a bare attribute is "", entities are decoded.
 *
 * What draws an icon is only what the page actually runs:
 *   - Shared's ov-glyphs.js (or navbar.js, which loads it), from a <script src> that executes. It draws, as its draw()
 *     does: data-ov-icon with a glyph the registry has (or "busy"), whatever the element holds; data-ov-brand with a
 *     brand the registry has, and a Font Awesome name on an <i> or <span> it has a twin for (glyph, or brand logo with
 *     fa-brands/fab), only when the element has no text. Anything else it leaves as it is.
 *   - Font Awesome's own stylesheet or kit (an applied stylesheet, @import or executing script): any Font Awesome name.
 *   - Shared's ov-glyphs-fa.css (applied): a Font Awesome name with a glyph twin on an element with a style class.
 * An icon that nothing draws is blank unless it shows something of its own: visible text, or a picture (svg, img …),
 * or an icon inside it that draws. Text a screen reader alone reads (sr-only, hidden) is not seen.
 *
 *   blankGlyphs(html) → { blank: [{ at, tag, why }], renderer: { glyphs, forms, faFont, faCss } }
 *     at: the element's offset in html; why: one line naming the cause.
 */

const glyphs = require('openvibe-shared/glyphs');
const { resolve: resolveGlyph } = require('../glyphs/aliases');
let brands = null;
try { brands = require('openvibe-shared/brands'); } catch { brands = null; }

// openvibe-shared/ov-glyphs.js: its style, size, layout and animation classes (MOD) and what it selects (SEL). The test
// holds these to the installed file, so a Shared release that changes them fails it.
const MOD = /^fa-(solid|regular|light|thin|duotone|sharp|sharp-duotone|classic|brands|fw|lg|xl|xs|sm|2xs|2xl|[0-9]+x|spin|spin-pulse|spin-reverse|pulse|beat|beat-fade|bounce|fade|flip|shake|border|inverse|li|ul|stack|stack-1x|stack-2x|layers|layers-text|layers-counter|pull-left|pull-right|rotate-[0-9]+|rotate-by|flip-horizontal|flip-vertical|flip-both|swap-opacity|width-auto|width-fixed)$/;
const SHIM_TAGS = new Set(['i', 'span']);
// ov-glyphs-fa.css sets the glyph font on these; a name class alone gets no font.
const FA_CSS_BASE = ['fa', 'fas', 'far', 'fal', 'fat', 'fa-solid', 'fa-regular', 'fa-light', 'fa-thin', 'fa-duotone'];

const VOID = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'source', 'track', 'wbr', 'param', 'keygen']);
// Elements whose content is text, not elements (scripting on: noscript too); the visible ones show that text.
const RAW = new Set(['script', 'style', 'xmp', 'iframe', 'noembed', 'noframes', 'noscript', 'textarea', 'title']);
const RAW_SHOWN = new Set(['xmp', 'textarea']);
// Elements that show something of their own without text.
const PICTURES = new Set(['svg', 'img', 'picture', 'canvas', 'video', 'object', 'embed', 'iframe', 'input', 'textarea', 'select', 'meter', 'progress', 'math']);
const JS_TYPES = /^(|module|(text|application)\/(x-)?(java|ecma)script|text\/(javascript1\.[0-5]|jscript|livescript))$/i;

const NAMED = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: '\u00a0' };
const decode = (v) => v.replace(/&(#x[0-9a-f]+|#[0-9]+|[a-z]+);?/gi, (m, e) => {
    if (e[0] === '#') {
        const n = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
        return n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : m;
    }
    return Object.prototype.hasOwnProperty.call(NAMED, e.toLowerCase()) ? NAMED[e.toLowerCase()] : m;
});
const WS = /[\t\n\f\r ]/;
const classesOf = (node) => String(node.attrs.get('class') || '').split(/[\t\n\f\r ]+/).filter(Boolean);

/** A start tag at s[i] (s[i] is '<', s[i+1] a letter): { name, attrs (first wins), end }. */
function startTag(s, i) {
    let j = i + 1;
    while (j < s.length && !WS.test(s[j]) && s[j] !== '/' && s[j] !== '>') j++;
    const name = s.slice(i + 1, j).toLowerCase();
    const attrs = new Map();
    for (;;) {
        while (j < s.length && (WS.test(s[j]) || s[j] === '/')) j++;
        if (j >= s.length) return { name, attrs, end: s.length };
        if (s[j] === '>') return { name, attrs, end: j + 1 };
        let k = j + 1;
        while (k < s.length && !WS.test(s[k]) && s[k] !== '/' && s[k] !== '>' && s[k] !== '=') k++;
        const key = s.slice(j, k).toLowerCase();
        j = k;
        while (j < s.length && WS.test(s[j])) j++;
        let value = '';
        if (s[j] === '=') {
            j++;
            while (j < s.length && WS.test(s[j])) j++;
            if (s[j] === '"' || s[j] === "'") {
                const close = s.indexOf(s[j], j + 1);
                const stop = close < 0 ? s.length : close;
                value = s.slice(j + 1, stop);
                j = stop + 1;
            } else {
                k = j;
                while (k < s.length && !WS.test(s[k]) && s[k] !== '>') k++;
                value = s.slice(j, k);
                j = k;
            }
        }
        if (!attrs.has(key)) attrs.set(key, decode(value));
    }
}

/** The page as a tree of the elements a browser makes, with the text each holds; and its stylesheets' text. */
function parse(html) {
    const s = String(html || '');
    const root = { name: '#root', attrs: new Map(), children: [], text: '', shownText: '', parent: null, inert: false };
    const stack = [root];
    const top = () => stack[stack.length - 1];
    const styles = [];
    const addText = (t, shown) => { const n = top(); n.text += t; if (shown) n.shownText += t; };
    let i = 0;
    while (i < s.length) {
        const lt = s.indexOf('<', i);
        if (lt < 0) { addText(decode(s.slice(i)), true); break; }
        if (lt > i) addText(decode(s.slice(i, lt)), true);
        const c = s[lt + 1] || '';
        if (s.startsWith('<!--', lt)) {
            // <!--> and <!---> end where they start; otherwise --> (or --!>) ends it.
            if (s.startsWith('<!-->', lt)) { i = lt + 5; continue; }
            if (s.startsWith('<!--->', lt)) { i = lt + 6; continue; }
            const close = /--!?>/g;
            close.lastIndex = lt + 4;
            const m = close.exec(s);
            i = m ? m.index + m[0].length : s.length;
            continue;
        }
        if (c === '!' || c === '?') { const e = s.indexOf('>', lt); i = e < 0 ? s.length : e + 1; continue; }
        if (c === '/' && /[a-z]/i.test(s[lt + 2] || '')) {
            const m = /^<\/([^\t\n\f\r />]+)/.exec(s.slice(lt, lt + 200));
            const name = m[1].toLowerCase();
            const e = s.indexOf('>', lt);
            i = e < 0 ? s.length : e + 1;
            for (let d = stack.length - 1; d > 0; d--) if (stack[d].name === name) { stack.length = d; break; }
            continue;
        }
        if (!/[a-z]/i.test(c)) { addText('<', true); i = lt + 1; continue; }
        const t = startTag(s, lt);
        const parent = top();
        const node = { name: t.name, attrs: t.attrs, at: lt, tag: s.slice(lt, t.end), children: [], text: '', shownText: '', parent, inert: parent.inert || parent.name === 'template' };
        parent.children.push(node);
        i = t.end;
        if (t.name === 'plaintext') { node.text = node.shownText = s.slice(i); break; }
        if (RAW.has(t.name)) {
            const close = new RegExp(`</${t.name}(?=[\\t\\n\\f\\r />])`, 'ig');
            close.lastIndex = i;
            const m = close.exec(s);
            const body = s.slice(i, m ? m.index : s.length);
            const text = t.name === 'textarea' || t.name === 'title' ? decode(body) : body;
            node.text = text;
            if (RAW_SHOWN.has(t.name)) node.shownText = text;
            if (t.name === 'style' && !node.inert) styles.push(body);
            if (!m) break;
            const e = s.indexOf('>', m.index);
            i = e < 0 ? s.length : e + 1;
            continue;
        }
        if (!VOID.has(t.name)) stack.push(node);
    }
    const all = [];
    const walk = (n) => { for (const ch of n.children) { all.push(ch); walk(ch); } };
    walk(root);
    return { root, all, styles };
}

/** The renderers the page really runs: only an executing script, an applied stylesheet or an @import. */
function renderersOf({ all, styles }) {
    const live = all.filter((n) => !n.inert);
    const scripts = live.filter((n) => n.name === 'script' && n.attrs.has('src') && !n.attrs.has('nomodule') && JS_TYPES.test(String(n.attrs.get('type') || '').trim()))
        .map((n) => n.attrs.get('src').trim());
    const sheets = live.filter((n) => {
        if (n.name !== 'link' || !n.attrs.has('href') || n.attrs.has('disabled')) return false;
        const rel = String(n.attrs.get('rel') || '').toLowerCase().split(/[\t\n\f\r ]+/);
        if (rel.includes('stylesheet')) return !rel.includes('alternate');
        // <link rel="preload" as="style" onload="this.rel='stylesheet'">: applied once it loads.
        return rel.includes('preload') && String(n.attrs.get('as') || '').toLowerCase() === 'style' && /stylesheet/i.test(String(n.attrs.get('onload') || ''));
    }).map((n) => n.attrs.get('href').trim());
    const imports = styles.flatMap((css) => [...css.replace(/\/\*[\s\S]*?\*\//g, ' ').matchAll(/@import\s+(?:url\(\s*)?["']?([^"')\s;]+)/gi)].map((m) => m[1]));
    const file = (name, ext) => new RegExp(`(^|/)${name}(\\.[a-f0-9]{6,})?\\.${ext}([?#]|$)`, 'i');
    const script = (name) => scripts.some((u) => file(name, 'js').test(u));
    const css = [...sheets, ...imports];
    return {
        glyphs: script('navbar') || script('ov-glyphs'),
        forms: script('navbar') || script('ov-forms'),
        faFont: [...scripts, ...css].some((u) => /font-?awesome/i.test(u)),
        faCss: css.some((u) => file('ov-glyphs-fa', 'css').test(u)),
    };
}

const hidden = (n) => n.attrs.has('hidden')
    || /(^|[\t\n\f\r ])(sr-only|visually-hidden)([\t\n\f\r ]|$)/.test(String(n.attrs.get('class') || ''))
    || /(^|;)\s*(display\s*:\s*none|visibility\s*:\s*hidden)/i.test(String(n.attrs.get('style') || ''));
// Element.textContent: every descendant's text, a template's content aside.
const textContent = (n) => n.text + n.children.filter((c) => c.name !== 'template').map(textContent).join('');

function blankGlyphs(html) {
    const tree = parse(html);
    const r = renderersOf(tree);
    const hasText = (n) => textContent(n).trim() !== '';
    const faNames = (n) => classesOf(n).filter((c) => c.startsWith('fa-') && !MOD.test(c)).map((c) => c.slice(3));

    // What ov-glyphs.js draws in this element (its draw()), or null.
    function shim(n) {
        if (!r.glyphs) return null;
        if (n.attrs.has('data-ov-icon')) { const g = n.attrs.get('data-ov-icon').trim(); return g === 'busy' || glyphs.path(g) ? g : null; }
        if (n.attrs.has('data-ov-brand')) {
            if (!brands) return 'brand';
            const slug = n.attrs.get('data-ov-brand').trim();
            return brands.get(slug) && !hasText(n) ? slug : null;
        }
        if (!SHIM_TAGS.has(n.name) || !String(n.attrs.get('class') || '').includes('fa-')) return null;
        const cls = classesOf(n);
        if (cls.includes('fa-brands') || cls.includes('fab')) {
            const fa = brands && cls.find((c) => c.startsWith('fa-') && c !== 'fa-brands' && !MOD.test(c) && brands.fromFa(c.slice(3)));
            const slug = fa && brands.fromFa(fa.slice(3));
            return slug && brands.get(slug) && !hasText(n) ? slug : null;
        }
        const fa = faNames(n)[0];
        const g = fa && glyphs.fromFa(fa);
        return g && !hasText(n) ? g : null;
    }
    // A font a stylesheet puts in front of it.
    const font = (n) => {
        const names = faNames(n);
        if (!names.length) return false;
        if (r.faFont) return true;
        return r.faCss && classesOf(n).some((c) => FA_CSS_BASE.includes(c)) && names.some((x) => glyphs.fromFa(x));
    };
    const isIcon = (n) => n.attrs.has('data-ov-icon') || n.attrs.has('data-ov-brand') || faNames(n).length > 0;
    const draws = (n) => isIcon(n) && (shim(n) !== null || font(n));
    // Something of its own a person sees: visible text, a picture, or an icon inside it that draws.
    const shows = (n) => n.shownText.trim() !== '' || n.children.some((c) => c.name !== 'template' && !hidden(c) && (PICTURES.has(c.name) || draws(c) || shows(c)));

    function why(n) {
        const fallback = hasText(n) ? 'its text is hidden' : null;
        if (n.attrs.has('data-ov-icon')) {
            const g = n.attrs.get('data-ov-icon').trim();
            if (g === 'busy' || glyphs.path(g)) return `data-ov-icon="${g}": ov-glyphs.js is not on the page`;
            const twin = g && resolveGlyph(g);
            return `data-ov-icon="${g}": ${twin ? `the glyph is "${twin}"` : 'no such glyph'}`;
        }
        if (n.attrs.has('data-ov-brand')) {
            const slug = n.attrs.get('data-ov-brand').trim();
            if (brands && !brands.get(slug)) return `data-ov-brand="${slug}": no such brand`;
            return `data-ov-brand="${slug}": ${r.glyphs ? `${fallback}, so ov-glyphs.js leaves it` : 'ov-glyphs.js is not on the page'}`;
        }
        const cls = classesOf(n);
        const brand = cls.includes('fa-brands') || cls.includes('fab');
        const names = faNames(n).filter((x) => !brand || x !== 'brands');
        const name = (brand && brands && names.find((x) => brands.fromFa(x))) || names[0];
        const twin = brand ? (brands && brands.fromFa(name) ? `the brand is "${brands.fromFa(name)}"` : null) : (glyphs.fromFa(name) ? `the glyph is "${glyphs.fromFa(name)}"` : null);
        if (!twin) return `fa-${name}: no ${brand ? 'brand' : 'glyph'} and no icon font`;
        if (!r.glyphs) return `fa-${name}: no icon font; ${twin}`;
        if (!SHIM_TAGS.has(n.name)) return `fa-${name} on <${n.name}>: ov-glyphs.js draws only <i> and <span>; ${twin}`;
        return `fa-${name}: ${fallback || 'nothing draws it'}, so ov-glyphs.js leaves it; ${twin}`;
    }

    const blank = tree.all.filter((n) => !n.inert && isIcon(n) && !draws(n) && !shows(n))
        .map((n) => ({ at: n.at, tag: n.tag, why: why(n) }));
    return { blank, renderer: r };
}

module.exports = { blankGlyphs, parse, renderersOf, MOD, SHIM_TAGS, FA_CSS_BASE };
