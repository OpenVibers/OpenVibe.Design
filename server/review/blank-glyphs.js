'use strict';

/**
 * Icons that draw nothing (plan 148), read from markup the way a browser and Shared's renderers read it, for the page
 * audit (server/review/page-audit.js).
 *
 * The markup is parsed as a browser does, not matched with patterns: a comment, a <template>, <noscript> (a page with
 * scripts), the text inside <textarea>, <title>, <xmp>, <iframe>, <noembed>, <noframes> and <script>/<style>, and markup
 * written inside an attribute's value are no elements. Attribute values are read as the browser reads them: the first
 * of a repeated attribute wins, a bare attribute is "", entities are decoded. The tree is the one the browser builds:
 * the next <li>, <p>, <dd>/<dt>, <button> or cell closes an open one, an end tag with a block between is ignored, an
 * open <i> (or <b>, <a> …) goes on as a copy into what follows, SVG closes its self-closing tags.
 * Past Blink's depth limit (512) an element holds nothing: what it would hold goes in beside it.
 *
 * What draws an icon is only what the page actually runs on a screen:
 *   - Shared's ov-glyphs.js, from a <script src> that executes, or navbar.js once the page starts it
 *     (OpenVibeNavbar.init in a script that runs, not with glyphs: false). It draws, as its draw() does: data-ov-icon
 *     with a glyph the registry has (or "busy"), replacing whatever the element holds; data-ov-brand with a brand the
 *     registry has, and a Font Awesome name on an <i> or <span> it has a twin for (glyph, or brand logo with
 *     fa-brands/fab), only when the element has no text. Anything else it leaves as it is.
 *   - Font Awesome's own stylesheet or kit (a stylesheet or @import for the screen, not media="print", or an executing
 *     script): any Font Awesome name.
 *   - Shared's ov-glyphs-fa.css (for the screen): a Font Awesome name with a glyph twin on an element with a style class.
 * An icon that nothing draws is blank unless it shows something of its own that paints: visible text, a picture (an
 * <svg> with a shape in it, not a <title> alone; an <img> with a source or alt …), or an icon inside it that draws.
 * Text a screen reader alone reads (sr-only, hidden) is not seen. An icon inside one ov-glyphs.js draws is replaced.
 * A shape's size and a zero-length line's cap are read as the browser cascades them from the page's own CSS (its style
 * attributes and <style> sheets); where that cannot be settled the shape counts as drawn.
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

const VOID = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'source', 'track', 'wbr', 'param', 'keygen', 'basefont', 'bgsound', 'frame']);
// Elements whose content is text, not elements (scripting on: noscript too); the visible ones show that text.
const RAW = new Set(['script', 'style', 'xmp', 'iframe', 'noembed', 'noframes', 'noscript', 'textarea', 'title']);
const RAW_SHOWN = new Set(['xmp', 'textarea']);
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
const JS_TYPES = /^(|module|(text|application)\/(x-)?(java|ecma)script|text\/(javascript1\.[0-5]|jscript|livescript))$/i;

// The tree a browser builds (the HTML standard's tree construction, as far as it moves an element): a <p>, <li>, <dd>,
// <dt>, <option>, <button> or table cell closed by the next one, an end tag that a block in between makes the browser
// ignore, Font Awesome's <i> and the other formatting elements carried on into what follows, SVG and MathML with their
// self-closing tags, and what a table holds outside its cells put before it.
// Made once per list (every name passed in is one of the fixed lists here): the scope checks ask for one on every
// element they pass.
const SETS = new Map();
const set = (s) => { let v = SETS.get(s); if (!v) { v = new Set(s.split(' ')); SETS.set(s, v); } return v; };
const SPECIAL = set('address applet area article aside base basefont bgsound blockquote body br button caption center col colgroup dd details dir div dl dt embed fieldset figcaption figure footer form frame frameset h1 h2 h3 h4 h5 h6 head header hgroup hr html iframe img input keygen li link listing main marquee menu meta nav noembed noframes noscript object ol p param plaintext pre script search section select source style summary table tbody td template textarea tfoot th thead title tr track ul wbr xmp');
const SPECIAL_SVG = set('foreignobject desc title');
const SPECIAL_MATH = set('mi mo mn ms mtext annotation-xml');
const SCOPE = set('applet caption html table td th marquee object template');
const BUTTON_SCOPE = set('button');
const LIST_SCOPE = set('ol ul');
const BLOCKS = set('address article aside blockquote center details dialog dir div dl fieldset figcaption figure footer header hgroup main menu nav ol p search section summary ul');
const BLOCK_END = set('address article aside blockquote button center details dialog dir div dl fieldset figcaption figure footer header hgroup listing main menu nav ol pre search section summary ul');
const HEADINGS = set('h1 h2 h3 h4 h5 h6');
const FORMATTING = set('a b big code em font i nobr s small strike strong tt u');
const IMPLIED = set('dd dt li optgroup option p rb rp rt rtc');
const TABLEISH = set('table tbody tfoot thead tr');
const SECTIONS = set('tbody tfoot thead');
const TABLE_PARTS = set('caption col colgroup tbody td tfoot th thead tr');
const HEAD_CONTENT = set('base basefont bgsound link meta noframes script style template title noscript');
const BREAKOUT = set('b big blockquote body br center code dd div dl dt em embed h1 h2 h3 h4 h5 h6 head hr i img li listing menu meta nobr ol p pre ruby s small span strong strike sub sup table tt u ul var');

const isSpecial = (n) => (n.ns === 'html' ? SPECIAL.has(n.name) : (n.ns === 'svg' ? SPECIAL_SVG : SPECIAL_MATH).has(n.name));
const htmlPoint = (n) => (n.ns === 'svg' && SPECIAL_SVG.has(n.name))
    || (n.ns === 'math' && n.name === 'annotation-xml' && /^(text\/html|application\/xhtml\+xml)$/i.test(String(n.attrs.get('encoding') || '').trim()));
const mathText = (n) => n.ns === 'math' && SPECIAL_MATH.has(n.name) && n.name !== 'annotation-xml';
const is = (n, names) => n.ns === 'html' && names.has(n.name);
// Blink's limit on how deep the parser nests elements (kMaximumHTMLParserDOMTreeDepth): deeper ones go in beside each
// other. It also bounds the work: every scope check walks the open elements, and the walks of the tree recurse.
const MAX_DEPTH = 512;

/** A start tag at s[i] (s[i] is '<', s[i+1] a letter): { name, attrs (first wins), end, selfClosing }. */
function startTag(s, i) {
    let j = i + 1;
    while (j < s.length && !WS.test(s[j]) && s[j] !== '/' && s[j] !== '>') j++;
    const name = s.slice(i + 1, j).toLowerCase();
    const attrs = new Map();
    let selfClosing = false;
    for (;;) {
        while (j < s.length && (WS.test(s[j]) || s[j] === '/')) { selfClosing = s[j] === '/' && s[j + 1] === '>'; j++; }
        if (j >= s.length) return { name, attrs, end: s.length, selfClosing };
        if (s[j] === '>') return { name, attrs, end: j + 1, selfClosing };
        selfClosing = false;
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

/** The page as the tree of elements a browser makes, with the text each holds; and its stylesheets' text. */
function parse(html) {
    const s = String(html || '');
    const make = (tok, ns) => ({ name: tok.name, ns, attrs: tok.attrs, at: tok.at, tag: tok.tag, children: [], text: '', shownText: '', parent: null, inert: false });
    const root = make({ name: '#root', attrs: new Map(), at: -1, tag: '' }, 'html');
    const stack = [root];
    const afe = [];   // the list of active formatting elements: { node, tok } or { marker: true }
    const top = () => stack[stack.length - 1];
    const seen = { html: false, head: false, body: false };
    // Elements opened past MAX_DEPTH: in the tree, under the deepest open one, but not open themselves. Their end tags
    // close them here (by name, the latest first), not an element of the same name further out.
    const flat = [];
    const flatCount = new Map();

    // How many open elements of each HTML name: a scope check for a name none is open of answers at once, not after
    // walking every open element (a <p> or heading at the depth limit would walk 512 of them).
    const openN = new Map();
    const opened = (n, d) => { if (n.ns === 'html') openN.set(n.name, (openN.get(n.name) || 0) + d); };
    const pop = () => { const n = stack.pop(); opened(n, -1); if (n.marker) { const k = afe.indexOf(n.marker); if (k >= 0) afe.length = k; } return n; };
    const popTo = (node) => { while (stack.length > 1 && pop() !== node) { /* popping */ } };
    const popWhile = (keep) => { while (stack.length > 1 && !keep(top())) pop(); };
    const boundary = (n, extra) => n === root || (n.ns === 'html' ? SCOPE.has(n.name) || (extra && extra.has(n.name)) : isSpecial(n));
    const inScope = (names, extra) => {
        if (![...names].some((x) => openN.get(x) > 0)) return null;
        for (let d = stack.length - 1; d > 0; d--) { const n = stack[d]; if (is(n, names)) return n; if (boundary(n, extra)) return null; }
        return null;
    };
    const inTableScope = (names) => {
        if (![...names].some((x) => openN.get(x) > 0)) return null;
        for (let d = stack.length - 1; d > 0; d--) { const n = stack[d]; if (is(n, names)) return n; if (n.ns === 'html' && (n.name === 'table' || n.name === 'template' || n.name === 'html')) return null; }
        return null;
    };
    const implied = (except) => { while (top().ns === 'html' && IMPLIED.has(top().name) && top().name !== except) pop(); };
    const closeP = () => { const p = inScope(set('p'), BUTTON_SCOPE); if (p) { implied('p'); popTo(p); } };
    // Where a table puts what does not belong in it: before the table, in the table's parent.
    const fosterTarget = () => {
        for (let d = stack.length - 1; d > 0; d--) {
            const n = stack[d];
            if (is(n, set('template'))) return n;
            if (is(n, set('table'))) return n.parent || stack[d - 1];
        }
        return top();
    };
    const append = (parent, node) => { node.parent = parent; parent.children.push(node); };
    const fosterAppend = (node) => {
        const parent = fosterTarget();
        const table = parent.children.findLastIndex((c) => stack.includes(c) && is(c, set('table')));
        node.parent = parent;
        if (table >= 0) parent.children.splice(table, 0, node); else parent.children.push(node);
    };
    const detach = (node) => { if (node.parent) { const k = node.parent.children.indexOf(node); if (k >= 0) node.parent.children.splice(k, 1); } node.parent = null; };
    function insert(tok, { ns = 'html', foster = true, push = true } = {}) {
        const node = make(tok, ns);
        const cur = top();
        if (foster && is(cur, TABLEISH)) fosterAppend(node); else append(cur, node);
        if (push && stack.length > MAX_DEPTH) { node.flat = true; flat.push(node.name); flatCount.set(node.name, (flatCount.get(node.name) || 0) + 1); } else if (push) { stack.push(node); opened(node, 1); }
        return node;
    }
    const closeFlat = (name) => {
        if (!flatCount.get(name)) return false;
        const k = flat.lastIndexOf(name);
        for (const n of flat.splice(k)) flatCount.set(n, flatCount.get(n) - 1);
        return true;
    };
    const addMarker = (node) => { if (!node.flat) { node.marker = { marker: true }; afe.push(node.marker); } return node; };
    function pushFormatting(node, tok) {
        if (node.flat) return;
        // No more than three of the same element with the same attributes after the last marker.
        const same = [];
        for (let k = afe.length - 1; k >= 0 && !afe[k].marker; k--) {
            const e = afe[k].tok;
            if (e.name === tok.name && e.attrs.size === tok.attrs.size && [...tok.attrs].every(([a, v]) => e.attrs.get(a) === v)) same.push(k);
        }
        if (same.length >= 3) afe.splice(same[same.length - 1], 1);
        afe.push({ node, tok });
    }
    // An open formatting element that was closed by a block goes on into what follows, as a copy of itself.
    function reconstruct() {
        if (!afe.length || stack.length > MAX_DEPTH) return;
        let k = afe.length - 1;
        if (afe[k].marker || stack.includes(afe[k].node)) return;
        while (k > 0 && !afe[k - 1].marker && !stack.includes(afe[k - 1].node)) k--;
        for (; k < afe.length; k++) afe[k].node = insert(afe[k].tok);
    }
    // The adoption agency: </i> (or </b>, </a> …) with blocks inside it.
    function adopt(name) {
        const cur = top();
        if (is(cur, set(name)) && !afe.some((e) => e.node === cur)) { pop(); return; }
        for (let outer = 0; outer < 8; outer++) {
            let fi = -1;
            for (let k = afe.length - 1; k >= 0 && !afe[k].marker; k--) if (afe[k].node.name === name) { fi = k; break; }
            if (fi < 0) { otherEnd(name); return; }
            const fe = afe[fi].node;
            const si = stack.indexOf(fe);
            if (si < 0) { afe.splice(fi, 1); return; }
            if (!stack.slice(si + 1).every((n) => !boundary(n))) return;
            let fbi = -1;
            for (let k = si + 1; k < stack.length; k++) if (isSpecial(stack[k])) { fbi = k; break; }
            if (fbi < 0) { popTo(fe); afe.splice(afe.findIndex((e) => e.node === fe), 1); return; }
            const fb = stack[fbi];
            const common = stack[si - 1];
            let bookmark = fi;
            let last = fb;
            let ni = fbi;
            for (let inner = 1; ; inner++) {
                ni--;
                const node = stack[ni];
                if (node === fe) break;
                let ai = afe.findIndex((e) => e.node === node);
                if (inner > 3 && ai >= 0) { afe.splice(ai, 1); if (ai < bookmark) bookmark--; ai = -1; }
                if (ai < 0) { stack.splice(ni, 1); opened(node, -1); continue; }
                const copy = make(afe[ai].tok, 'html');
                afe[ai].node = copy;
                stack[ni] = copy; opened(node, -1); opened(copy, 1);
                if (last === fb) bookmark = ai + 1;
                detach(last);
                append(copy, last);
                last = copy;
            }
            detach(last);
            if (is(common, TABLEISH)) fosterAppend(last); else append(common, last);
            const tok = afe[afe.findIndex((e) => e.node === fe)].tok;
            const copy = make(tok, 'html');
            copy.children = fb.children; copy.children.forEach((c) => { c.parent = copy; });
            copy.text = fb.text; copy.shownText = fb.shownText;
            fb.children = []; fb.text = ''; fb.shownText = '';
            append(fb, copy);
            const fk = afe.findIndex((e) => e.node === fe);
            afe.splice(fk, 1);
            if (fk < bookmark) bookmark--;
            afe.splice(bookmark, 0, { node: copy, tok });
            stack.splice(stack.indexOf(fe), 1); opened(fe, -1);
            stack.splice(stack.indexOf(fb) + 1, 0, copy); opened(copy, 1);
        }
    }
    // Any other end tag: it closes the nearest element of its name, unless a block lies between (then it is ignored).
    function otherEnd(name) {
        for (let d = stack.length - 1; d > 0; d--) {
            const n = stack[d];
            if (n.ns === 'html' && n.name === name) { implied(name); popTo(n); return; }
            if (isSpecial(n)) return;
        }
    }
    function text(t, shown) {
        if (!t) return;
        let n = top();
        if (n.ns !== 'html' && !htmlPoint(n) && !mathText(n)) { n.text += t; if (shown) n.shownText += t; return; }
        const ws = !/[^\t\n\f\r ]/.test(t);
        if (!ws && is(n, set('head'))) pop();
        if (!(ws && is(n, TABLEISH))) {
            reconstruct();
            n = top();
            if (!ws && is(n, TABLEISH)) n = fosterTarget();
        }
        n.text += t;
        if (shown) n.shownText += t;
    }

    let i = 0;
    while (i < s.length) {
        const lt = s.indexOf('<', i);
        if (lt < 0) { text(decode(s.slice(i)), true); break; }
        if (lt > i) text(decode(s.slice(i, lt)), true);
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
        if (s.startsWith('<![CDATA[', lt) && top().ns !== 'html') {
            const e = s.indexOf(']]>', lt + 9);
            text(s.slice(lt + 9, e < 0 ? s.length : e), true);
            i = e < 0 ? s.length : e + 3;
            continue;
        }
        if (c === '!' || c === '?' || (c === '/' && !/[a-z]/i.test(s[lt + 2] || ''))) { const e = s.indexOf('>', lt); i = e < 0 ? s.length : e + 1; continue; }
        if (c === '/') {
            const name = /^<\/([^\t\n\f\r />]+)/.exec(s.slice(lt, lt + 200))[1].toLowerCase();
            const e = s.indexOf('>', lt);
            i = e < 0 ? s.length : e + 1;
            endTag(name);
            continue;
        }
        if (!/[a-z]/i.test(c)) { text('<', true); i = lt + 1; continue; }
        const t = startTag(s, lt);
        const tok = { name: t.name === 'image' ? 'img' : t.name, attrs: t.attrs, at: lt, tag: s.slice(lt, t.end) };
        i = t.end;
        const cur = top();
        if (cur.ns !== 'html' && !htmlPoint(cur) && !(mathText(cur) && tok.name !== 'mglyph' && tok.name !== 'malignmark')
            && !(cur.ns === 'math' && cur.name === 'annotation-xml' && tok.name === 'svg')) {
            if (!BREAKOUT.has(tok.name) && !(tok.name === 'font' && ['color', 'face', 'size'].some((a) => tok.attrs.has(a)))) {
                insert(tok, { ns: cur.ns, foster: false, push: !t.selfClosing });
                continue;
            }
            while (stack.length > 1 && top().ns !== 'html' && !htmlPoint(top()) && !mathText(top())) pop();
        }
        const name = tok.name;
        if (is(top(), set('head')) && !HEAD_CONTENT.has(name) && name !== 'head') pop();
        if (name === 'html') { if (!seen.html && stack.length === 1) { seen.html = true; insert(tok); } continue; }
        if (name === 'head') { if (!seen.head && !seen.body) { seen.head = true; insert(tok); } continue; }
        if (name === 'body') { if (!seen.body) { seen.body = true; insert(tok); } continue; }
        if (name === 'svg' || name === 'math') { reconstruct(); insert(tok, { ns: name, push: !t.selfClosing }); continue; }
        if (TABLE_PARTS.has(name)) {
            const ctx = !['td', 'th', 'caption', 'table'].some((x) => openN.get(x) > 0) ? null : (() => { for (let d = stack.length - 1; d > 0; d--) { const n = stack[d]; if (is(n, set('td th caption table'))) return n; if (is(n, set('template'))) return null; } return null; })();
            if (!ctx) continue;   // outside a table the browser drops it
            if (ctx.name !== 'table') { implied(); popTo(ctx); }
            if (name === 'td' || name === 'th') { popWhile((n) => is(n, set('tr tbody tfoot thead table template'))); addMarker(insert(tok, { foster: false })); continue; }
            if (name === 'tr') { popWhile((n) => is(n, set('tbody tfoot thead table template'))); insert(tok, { foster: false }); continue; }
            popWhile((n) => is(n, set('table template')));
            const node = insert(tok, { foster: false, push: name !== 'col' });
            if (name === 'caption') addMarker(node);
            continue;
        }
        if (name === 'table') {
            const open = inTableScope(set('table'));
            if (open && !inTableScope(set('td th caption'))) popTo(open); else closeP();
            insert(tok, { foster: false });
            continue;
        }
        if (BLOCKS.has(name) || name === 'pre' || name === 'listing' || name === 'form') { closeP(); insert(tok); continue; }
        if (HEADINGS.has(name)) { closeP(); if (is(top(), HEADINGS)) pop(); insert(tok); continue; }
        if (name === 'li' || name === 'dd' || name === 'dt') {
            const same = name === 'li' ? set('li') : set('dd dt');
            for (let d = stack.length - 1; d > 0; d--) {
                const n = stack[d];
                if (is(n, same)) { implied(n.name); popTo(n); break; }
                if (isSpecial(n) && !is(n, set('address div p'))) break;
            }
            closeP();
            insert(tok);
            continue;
        }
        if (name === 'plaintext') { closeP(); const n = insert(tok); n.text = n.shownText = s.slice(i); break; }
        if (name === 'button') { const b = inScope(set('button')); if (b) { implied(); popTo(b); } reconstruct(); insert(tok); continue; }
        if (name === 'hr') { closeP(); insert(tok, { push: false }); continue; }
        if (name === 'a') {
            let k = afe.length - 1;
            while (k >= 0 && !afe[k].marker && afe[k].node.name !== 'a') k--;
            if (k >= 0 && !afe[k].marker) {
                const old = afe[k].node;
                adopt('a');
                const ak = afe.findIndex((e) => e.node === old); if (ak >= 0) afe.splice(ak, 1);
                const sk = stack.indexOf(old); if (sk > 0) { stack.splice(sk, 1); opened(old, -1); }
            }
        }
        if (name === 'nobr') { reconstruct(); if (inScope(set('nobr'))) adopt('nobr'); }
        if (name === 'option' || name === 'optgroup') { if (is(top(), set('option'))) pop(); }
        if (name === 'template') { addMarker(insert(tok, { foster: false })); continue; }
        if (RAW.has(name)) {
            if (name === 'xmp') { closeP(); reconstruct(); }
            const tableOk = name === 'script' || name === 'style';
            const node = insert(tok, { foster: !tableOk, push: false });
            const close = new RegExp(`</${name}(?=[\\t\\n\\f\\r />])`, 'ig');
            close.lastIndex = i;
            const m = close.exec(s);
            const body = s.slice(i, m ? m.index : s.length);
            node.text = name === 'textarea' || name === 'title' ? decode(body) : body;
            if (RAW_SHOWN.has(name)) node.shownText = node.text;
            if (!m) break;
            const e = s.indexOf('>', m.index);
            i = e < 0 ? s.length : e + 1;
            continue;
        }
        const hiddenInput = name === 'input' && String(tok.attrs.get('type') || '').trim().toLowerCase() === 'hidden';
        if (!['param', 'source', 'track', 'base', 'basefont', 'bgsound', 'link', 'meta', 'frame'].includes(name) && !hiddenInput) reconstruct();
        const node = insert(tok, { foster: !hiddenInput && name !== 'form', push: !VOID.has(name) });
        if (FORMATTING.has(name)) pushFormatting(node, tok);
        if (name === 'applet' || name === 'marquee' || name === 'object') addMarker(node);
    }

    function endTag(name) {
        if (closeFlat(name)) return;
        if (top().ns !== 'html') {
            for (let d = stack.length - 1; d > 0; d--) {
                if (stack[d].name === name) { popTo(stack[d]); return; }
                if (stack[d - 1].ns === 'html') break;
            }
        }
        if (name === 'body' || name === 'html' || name === 'br') return;
        if (name === 'head') { if (is(top(), set('head'))) pop(); return; }
        if (name === 'p') { closeP(); return; }
        if (name === 'li') { const n = inScope(set('li'), LIST_SCOPE); if (n) { implied('li'); popTo(n); } return; }
        if (name === 'dd' || name === 'dt') { const n = inScope(set(name)); if (n) { implied(name); popTo(n); } return; }
        if (HEADINGS.has(name)) { const n = inScope(HEADINGS); if (n) { implied(); popTo(n); } return; }
        if (FORMATTING.has(name)) { adopt(name); return; }
        if (TABLE_PARTS.has(name) || name === 'table') { const n = inTableScope(set(name)); if (n) { implied(); popTo(n); } return; }
        if (BLOCK_END.has(name) || name === 'form' || name === 'applet' || name === 'marquee' || name === 'object') { const n = inScope(set(name)); if (n) { implied(); popTo(n); } return; }
        if (name === 'template') { for (let d = stack.length - 1; d > 0; d--) if (is(stack[d], set('template'))) { implied(); popTo(stack[d]); return; } return; }
        otherEnd(name);
    }

    // Every element, in tree order; a template's content is inert. Each <style>'s text with its media.
    const all = [];
    const styles = [];
    const walk = (n, inert) => {
        for (const ch of n.children) {
            ch.inert = inert;
            all.push(ch);
            if (ch.name === 'style' && !inert) styles.push({ css: ch.ns === 'html' ? ch.text : textContent(ch), media: ch.attrs.get('media'), type: ch.attrs.get('type') });
            walk(ch, inert || is(ch, set('template')));
        }
    };
    walk(root, false);
    return { root, all, styles };
}

/** Whether a media list applies to a screen: "print" or "not screen" does not; no list, "all", "screen" or a size does. */
function onScreen(media) {
    if (media == null) return true;
    const list = String(media).toLowerCase().split(',').map((q) => q.trim());
    if (list.length === 1 && list[0] === '') return true;
    return list.some((q) => {
        const not = /^not\s+/.test(q);
        const type = (/^(?:not\s+|only\s+)?([a-z-]+)/.exec(q) || [])[1];
        if (!type || q.startsWith('(')) return !not;
        const screen = type === 'all' || type === 'screen';
        return not ? !screen : screen;
    });
}

/** The argument text of each OpenVibeNavbar.init( … ) call in a script, read to its closing parenthesis. */
function initCalls(js) {
    const out = [];
    const re = /\bOpenVibeNavbar\s*\.\s*init\s*\(/g;
    for (let m = re.exec(js); m; m = re.exec(js)) {
        let depth = 1;
        let k = re.lastIndex;
        for (; k < js.length && depth > 0; k++) {
            const ch = js[k];
            if (ch === '"' || ch === "'" || ch === '`') { const q = ch; for (k++; k < js.length && js[k] !== q; k++) if (js[k] === '\\') k++; continue; }
            if (ch === '(') depth++; else if (ch === ')') depth--;
        }
        out.push(js.slice(re.lastIndex, k - 1));
    }
    return out;
}

/**
 * The renderers the page really runs on a screen: a script that executes, a stylesheet or @import that applies to the
 * screen (not media="print"). navbar.js loads ov-glyphs.js and ov-forms.js only from OpenVibeNavbar.init() (its render),
 * and not with { glyphs: false } or { forms: false }: a navbar.js nobody starts draws nothing.
 */
function renderersOf({ all, styles }) {
    const live = all.filter((n) => !n.inert);
    const runs = (n) => n.name === 'script' && !n.attrs.has('nomodule') && JS_TYPES.test(String(n.attrs.get('type') || '').trim());
    const scripts = live.filter((n) => runs(n) && n.ns === 'html' && n.attrs.has('src')).map((n) => n.attrs.get('src').trim());
    const inits = live.filter((n) => runs(n) && !n.attrs.has('src')).flatMap((n) => initCalls(textContent(n)));
    const sheets = live.filter((n) => {
        if (n.name !== 'link' || !n.attrs.has('href') || n.attrs.has('disabled')) return false;
        const rel = String(n.attrs.get('rel') || '').toLowerCase().split(/[\t\n\f\r ]+/);
        const onload = String(n.attrs.get('onload') || '');
        // <link media="print" onload="this.media='all'">: on the screen once it loads.
        const screen = onScreen(n.attrs.get('media')) || /\bmedia\s*=\s*(['"])\s*(all|screen)\s*\1/i.test(onload);
        if (!screen) return false;
        if (rel.includes('stylesheet')) return !rel.includes('alternate');
        // <link rel="preload" as="style" onload="this.rel='stylesheet'">: applied once it loads.
        return rel.includes('preload') && String(n.attrs.get('as') || '').toLowerCase() === 'style' && /stylesheet/i.test(onload);
    }).map((n) => n.attrs.get('href').trim());
    const imports = styles.filter((st) => cssType(st.type) && onScreen(st.media)).flatMap((st) => [...st.css.replace(/\/\*[\s\S]*?\*\//g, ' ')
        .matchAll(/@import\s+(?:url\(\s*["']?([^"')\s]+)["']?\s*\)|["']([^"']+)["'])([^;]*)/gi)]
        .filter((m) => onScreen(m[3].replace(/\b(layer|supports)\s*\([^)]*\)|\blayer\b/gi, ' ').trim() || null)).map((m) => m[1] || m[2]));
    const file = (name, ext) => new RegExp(`(^|/)${name}(\\.[a-f0-9]{6,})?\\.${ext}([?#]|$)`, 'i');
    const script = (name) => scripts.some((u) => file(name, 'js').test(u));
    const navbar = script('navbar') ? inits : [];
    const css = [...sheets, ...imports];
    return {
        glyphs: navbar.some((a) => !/\bglyphs\s*:\s*false\b/.test(a)) || script('ov-glyphs'),
        forms: navbar.some((a) => !/\bforms\s*:\s*false\b/.test(a)) || script('ov-forms'),
        faFont: [...scripts, ...css].some((u) => /font-?awesome/i.test(u)),
        faCss: css.some((u) => file('ov-glyphs-fa', 'css').test(u)),
    };
}

const hidden = (n) => n.attrs.has('hidden')
    || /(^|[\t\n\f\r ])(sr-only|visually-hidden)([\t\n\f\r ]|$)/.test(String(n.attrs.get('class') || ''))
    || /(^|;)\s*(display\s*:\s*none|visibility\s*:\s*hidden)/i.test(String(n.attrs.get('style') || ''))
    || (n.ns !== 'html' && (/^\s*none\s*$/i.test(String(n.attrs.get('display') || '')) || /^\s*hidden\s*$/i.test(String(n.attrs.get('visibility') || ''))));
const filled = (n, ...names) => names.some((a) => String(n.attrs.get(a) || '').trim() !== '');
// SVG that paints: a shape with its geometry (a basic shape of some size), text, a picture or a use with what it points to. A <title>, <desc>,
// <defs> or <symbol> alone paints nothing.
const SVG_UNPAINTED = new Set(['title', 'desc', 'metadata', 'defs', 'symbol', 'clippath', 'mask', 'pattern', 'marker', 'lineargradient', 'radialgradient', 'filter', 'style', 'script']);
// A basic shape's geometry defaults to 0, and a shape of no size paints nothing. A length is its number (any unit or
// percent); calc() and the like are taken as sized; "auto" is absent (null); anything else is invalid (undefined).
const LEN = /^[+-]?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?([a-z]+|%)?$/i;
function lengthOf(v) {
    v = String(v).trim();
    if (v === '' || /^auto$/i.test(v)) return null;
    if (/^[a-z-]+\(/i.test(v)) return Infinity;
    return LEN.test(v) ? Number(/^[+-]?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?/i.exec(v)[0]) : undefined;
}
const positive = (v) => v !== null && v !== undefined && v > 0;

// ── The style a shape's size and a dot's cap come from ──
// A rect's width and height, a circle's r, an ellipse's rx and ry and a line's stroke-linecap are CSS properties. The
// browser cascades each from the element's style attribute, the page's <style> sheets (for the screen, text/css) and the
// presentation attribute: an !important declaration first (the style attribute's before a sheet's), then the style
// attribute, then a sheet's rule by specificity and order, then the attribute; an invalid value is dropped; comments
// are nothing; "initial" is the initial value; "inherit", and for stroke-linecap (an inherited property) no value,
// "unset" or "revert", is the parent's; var() takes the custom property's value, inherited like it. Stylesheets the page
// links are not read here, as nothing else in this audit reads them.
// Each answer is the set of values the property may have: where the audit cannot be sure (a rule under a size query,
// @supports or @layer, a :hover or :not(), a var() it cannot follow, a selector it cannot read, a match past its budget),
// every value it might take is in the set, so a shape is called empty only when nothing could draw it.
const YES = 2; const MAYBE = 1; const NO = 0;
const UNKNOWN = Symbol('unknown');
const CSS_WIDE = /^(inherit|initial|unset|revert|revert-layer)$/;
const CAPS = /^(butt|round|square)$/;
const INITIAL = { 'stroke-linecap': 'butt', width: 'auto', height: 'auto', r: '0', rx: 'auto', ry: 'auto' };
const inheritedProp = (prop) => prop === 'stroke-linecap' || prop.startsWith('--');
const initialOf = (prop) => (prop.startsWith('--') ? undefined : INITIAL[prop]);
// The work one audit spends on the cascade (a rule tried on an element, a step of a selector's match); past it an
// answer is "any value", so a page made to cost more is read as drawn, in well under a second.
const WORK_BUDGET = 300000;

const unescapeCss = (s) => s.replace(/\\([0-9a-f]{1,6})[\t\n\f\r ]?|\\([\s\S])/gi, (m, hex, ch) => {
    if (!hex) return ch;
    const cp = parseInt(hex, 16);
    return cp > 0 && cp <= 0x10ffff && !(cp >= 0xd800 && cp <= 0xdfff) ? String.fromCodePoint(cp) : '\ufffd';
});
// A style element's sheet applies only with no type or text/css.
const cssType = (type) => type == null || type === '' || /^text\/css$/i.test(type);
/** How sure a media list applies to a screen: NO for print, YES for none, all or screen, MAYBE for a size query. */
function mediaCond(media) {
    if (media == null) return YES;
    if (!onScreen(media)) return NO;
    return String(media).toLowerCase().split(',').some((q) => /^\s*((only\s+)?(all|screen))?\s*$/.test(q)) ? YES : MAYBE;
}

/**
 * Reads CSS in one pass, without recursion (so any nesting is safe): a comment is nothing, a string or an escape stays
 * whole, a ; inside parentheses (a data: URL) ends nothing. open(prelude, frame) gives the frame a { opens; each
 * declaration in a { kind: 'rule' } frame goes to onDecl(prop, value, important, frame).
 */
function walkCss(text, top, open, onDecl) {
    const stack = [top];
    let buf = '';
    let paren = 0;
    const declare = () => {
        const f = stack[stack.length - 1];
        const m = f.kind === 'rule' && /^\s*([^:]+?)\s*:([\s\S]*)$/.exec(buf);
        buf = '';
        if (!m) return;
        let prop = unescapeCss(m[1]);
        if (!prop.startsWith('--')) prop = prop.toLowerCase();
        if (!prop.startsWith('--') && !Object.prototype.hasOwnProperty.call(INITIAL, prop)) return;
        const important = /!\s*important\s*$/i.test(m[2]);
        const value = m[2].replace(/!\s*important\s*$/i, '').trim();
        onDecl(prop, prop.startsWith('--') ? value : unescapeCss(value), important, f);
    };
    for (let i = 0; i < text.length; i++) {
        const ch = text[i];
        if (ch === '/' && text[i + 1] === '*') { const e = text.indexOf('*/', i + 2); i = e < 0 ? text.length : e + 1; continue; }
        if (ch === '\\') { buf += text.slice(i, i + 2); i++; continue; }
        if (ch === '"' || ch === "'") {
            let k = i + 1;
            for (; k < text.length && text[k] !== ch && text[k] !== '\n'; k++) if (text[k] === '\\') k++;
            buf += text.slice(i, k + 1); i = k; continue;
        }
        if (ch === '(') paren++; else if (ch === ')' && paren > 0) paren--;
        if (ch === '{') { stack.push(open(buf.trim(), stack[stack.length - 1])); buf = ''; paren = 0; continue; }
        if (ch === ';' && paren === 0) { declare(); continue; }
        if (ch === '}') { declare(); paren = 0; if (stack.length > 1) stack.pop(); continue; }
        buf += ch;
    }
    declare();
}
const SKIP = { kind: 'skip' };
const GROUPING = new Set(['supports', 'layer', 'container', 'scope', 'document', '-moz-document', 'starting-style']);
// A sheet's blocks: @media for the screen keeps its rules (a size query only maybe), print drops them; @supports, @layer
// and the like keep them as maybe (their order or condition is not read); a rule nested in a rule is relative to it, so
// it may match anything; other at-rules hold no element's style.
function openSheetBlock(prelude, p) {
    if (p.kind === 'skip') return SKIP;
    if (p.kind === 'rule') return { kind: 'rule', sel: null, cond: MAYBE };
    if (prelude.startsWith('@')) {
        const name = (/^@([-\w]+)/.exec(prelude) || [])[1];
        if (!name) return SKIP;
        if (name.toLowerCase() === 'media') { const c = mediaCond(prelude.slice(6)); return c === NO ? SKIP : { kind: 'group', cond: Math.min(p.cond, c) }; }
        return GROUPING.has(name.toLowerCase()) ? { kind: 'group', cond: MAYBE } : SKIP;
    }
    return { kind: 'rule', sel: prelude, cond: p.cond };
}

// Where the bracket opened at i closes (strings and escapes skipped), or -1.
function closeAt(s, i, open, close) {
    let depth = 0;
    for (let k = i; k < s.length; k++) {
        const ch = s[k];
        if (ch === '\\') { k++; continue; }
        if (ch === '"' || ch === "'") { for (k++; k < s.length && s[k] !== ch; k++) if (s[k] === '\\') k++; continue; }
        if (ch === open) depth++; else if (ch === close && --depth === 0) return k;
    }
    return -1;
}
// The selectors of a list, split at the commas outside brackets and strings.
function splitList(s) {
    const out = [];
    let from = 0;
    for (let k = 0; k < s.length; k++) {
        const ch = s[k];
        if (ch === '\\') { k++; continue; }
        if (ch === '(' || ch === '[') { const e = closeAt(s, k, ch, ch === '(' ? ')' : ']'); if (e < 0) return null; k = e; continue; }
        if (ch === '"' || ch === "'") { for (k++; k < s.length && s[k] !== ch; k++) if (s[k] === '\\') k++; continue; }
        if (ch === ',') { out.push(s.slice(from, k)); from = k + 1; }
    }
    out.push(s.slice(from));
    return out.map((x) => x.trim());
}
const IDENT = /^(?:[-_a-zA-Z0-9\u0080-\uffff]|\\[0-9a-fA-F]{1,6}[\t\n\f\r ]?|\\[^\n\r\f0-9a-fA-F])+/;
const ATTR_SEL = /^\s*([-\w]+)\s*(?:([~|^$*]?=)\s*("(?:[^"\\]|\\[\s\S])*"|'(?:[^'\\]|\\[\s\S])*'|[^\s"']+)\s*([iIsS])?)?\s*$/;
const PSEUDO_ELEMENT = new Set(['before', 'after', 'first-line', 'first-letter']);
/** One complex selector as compounds and combinators, with its specificity (null when not read), or null. */
function parseComplex(s) {
    if (!s || s.length > 1000) return null;
    const parts = []; const combs = []; const spec = [0, 0, 0];
    let known = true;
    let i = 0;
    const ident = () => { const m = IDENT.exec(s.slice(i)); if (!m) return null; i += m[0].length; return unescapeCss(m[0]); };
    while (i < s.length) {
        if (parts.length) {
            const m = /^[\t\n\f\r ]*([>+~])?[\t\n\f\r ]*/.exec(s.slice(i));
            if (!m[0]) return null;
            i += m[0].length;
            if (i >= s.length) { if (m[1]) return null; break; }
            combs.push(m[1] || ' ');
        }
        const c = { type: null, ids: [], classes: [], attrs: [], pseudos: [], element: false };
        if (s[i] === '*') { c.type = '*'; i++; } else if (!'#.[:'.includes(s[i])) { const t = ident(); if (t === null) return null; c.type = t.toLowerCase(); spec[2]++; }
        if (s[i] === '|') return null;
        for (let more = true; more && i < s.length;) {
            const ch = s[i];
            if (ch === '#' || ch === '.') {
                i++;
                const v = ident();
                if (v === null) return null;
                if (ch === '#') { c.ids.push(v); spec[0]++; } else { c.classes.push(v); spec[1]++; }
            } else if (ch === '[') {
                const e = closeAt(s, i, '[', ']');
                const a = e > 0 && ATTR_SEL.exec(s.slice(i + 1, e));
                if (!a) return null;
                const raw = a[3] === undefined ? undefined : /^["']/.test(a[3]) ? a[3].slice(1, -1) : a[3];
                c.attrs.push({ name: a[1].toLowerCase(), op: a[2], value: raw === undefined ? undefined : unescapeCss(raw), i: /i/i.test(a[4] || '') });
                spec[1]++; i = e + 1;
            } else if (ch === ':') {
                const el = s[i + 1] === ':';
                i += el ? 2 : 1;
                const name = ident();
                if (name === null) return null;
                let fn = false;
                if (s[i] === '(') { const e = closeAt(s, i, '(', ')'); if (e < 0) return null; i = e + 1; fn = true; }
                if (el || PSEUDO_ELEMENT.has(name.toLowerCase())) { c.element = true; spec[2]++; } else { c.pseudos.push(name.toLowerCase()); if (fn) known = false; else spec[1]++; }
            } else more = false;
        }
        if (c.type === null && !c.ids.length && !c.classes.length && !c.attrs.length && !c.pseudos.length && !c.element) return null;
        parts.push(c);
    }
    if (!parts.length) return null;
    return { parts, combs, spec: known ? spec[0] * 1e6 + spec[1] * 1e3 + spec[2] : null };
}

// Whether a declared value parses for prop: var() waits for the computed value; the attribute keeps a negative size.
function valid(prop, v, attr) {
    if (prop.startsWith('--')) return true;
    if (/var\(/i.test(v)) return !attr || prop === 'stroke-linecap';
    const kw = v.trim().toLowerCase();
    if (CSS_WIDE.test(kw)) return true;
    if (prop === 'stroke-linecap') return CAPS.test(kw);
    const len = lengthOf(kw);
    return len !== undefined && (attr || !(len < 0));
}

/** The cascade over one parsed page: values(n, prop) → the Set of values prop may compute to on n. */
function stylerOf(tree) {
    const htmlEl = tree.root.children.find((c) => c.ns === 'html' && c.name === 'html');
    // With no <html> or <body> in the markup the browser makes them: the tree's root stands for both, or <html> for a
    // <body> it lacks, and may match their rules.
    const hasBody = !!htmlEl && htmlEl.children.some((c) => c.ns === 'html' && c.name === 'body');
    const rootStands = !htmlEl;
    let budget = WORK_BUDGET;
    const selCache = new Map();
    const selectors = (text) => {
        if (text === null) return null;
        if (!selCache.has(text)) { const list = splitList(text); selCache.set(text, list && list.map(parseComplex)); }
        return selCache.get(text);
    };
    // Each property's rules, filed as a browser files them: by the id, a class or the type its selectors' last compound
    // needs (lower case, so a match in another case is found too), the rest under none.
    let sheet = null;
    const keysOf = (rule) => {
        const list = selectors(rule.sel);
        if (!list || list.some((c) => !c)) return null;
        const keys = [];
        for (const c of list) {
            const last = c.parts[c.parts.length - 1];
            if (last.ids.length) keys.push(`#${last.ids[0].toLowerCase()}`);
            else if (last.classes.length) keys.push(`.${last.classes[0].toLowerCase()}`);
            else if (last.type && last.type !== '*') keys.push(`<${last.type}`);
            else return null;
        }
        return keys;
    };
    const filed = (prop) => {
        if (!sheet) {
            sheet = new Map();
            let order = 0;
            for (const st of tree.styles) {
                const cond = cssType(st.type) ? mediaCond(st.media) : NO;
                if (cond === NO) continue;
                walkCss(st.css, { kind: 'group', cond }, openSheetBlock, (p, value, important, f) => {
                    if (!valid(p, value, false)) return;
                    // In one rule the last valid declaration of a property (of the same importance) is the one that counts.
                    if (!f.last) f.last = new Map();
                    const same = f.last.get(`${important}${p}`);
                    if (same) { same.value = value; same.order = order++; return; }
                    if (!sheet.has(p)) sheet.set(p, { byKey: new Map(), rest: [] });
                    const rule = { sel: f.sel, value, important, order: order++, cond: f.cond };
                    f.last.set(`${important}${p}`, rule);
                    const keys = keysOf(rule);
                    const box = sheet.get(p);
                    if (!keys) { box.rest.push(rule); return; }
                    for (const k of new Set(keys)) { if (!box.byKey.has(k)) box.byKey.set(k, []); box.byKey.get(k).push(rule); }
                });
            }
        }
        return sheet.get(prop);
    };
    // The lists of prop's rules that may apply to n (a rule filed under two of its keys is in two: tried twice, the
    // same answer).
    const rules = (prop, n) => {
        const box = filed(prop);
        if (!box) return [];
        const keys = [`<${n.name}`, ...new Set(classesOf(n).map((c) => `.${c.toLowerCase()}`))];
        if (n === tree.root) keys.push('<html', '<body');
        if (n === htmlEl && !hasBody) keys.push('<body');
        if (n.attrs.has('id')) keys.push(`#${String(n.attrs.get('id')).toLowerCase()}`);
        return [box.rest, ...keys.map((k) => box.byKey.get(k) || [])];
    };
    // A page in quirks mode compares classes and ids without case: a match only in case is not sure.
    const near = (a, b) => (a === b ? YES : a.toLowerCase() === b.toLowerCase() ? MAYBE : NO);
    function attrMatch(a, n) {
        if (!n.attrs.has(a.name)) return NO;
        if (!a.op) return YES;
        const test = (x, y) => {
            switch (a.op) {
            case '=': return x === y;
            case '~=': return y !== '' && !/[\t\n\f\r ]/.test(y) && x.split(/[\t\n\f\r ]+/).includes(y);
            case '|=': return x === y || x.startsWith(`${y}-`);
            case '^=': return y !== '' && x.startsWith(y);
            case '$=': return y !== '' && x.endsWith(y);
            default: return y !== '' && x.includes(y);
            }
        };
        const x = n.attrs.get(a.name);
        if (test(x, a.value)) return YES;
        // An HTML attribute's value may be compared without case (type, and the like): not sure.
        return test(x.toLowerCase(), a.value.toLowerCase()) ? (a.i ? YES : MAYBE) : NO;
    }
    function compoundMatch(c, n) {
        if (c.element) return NO;
        if (c.type === 'body' && n === htmlEl && !hasBody) return MAYBE;
        if (c.type && c.type !== '*' && c.type !== n.name) return NO;
        let r = YES;
        for (const id of c.ids) { r = Math.min(r, n.attrs.has('id') ? near(n.attrs.get('id'), id) : NO); if (r === NO) return NO; }
        const cls = c.classes.length ? classesOf(n) : [];
        for (const k of c.classes) { r = Math.min(r, cls.reduce((b, x) => Math.max(b, near(x, k)), NO)); if (r === NO) return NO; }
        for (const a of c.attrs) { r = Math.min(r, attrMatch(a, n)); if (r === NO) return NO; }
        for (const p of c.pseudos) {
            r = Math.min(r, p === 'root' ? (n === htmlEl ? YES : NO) : MAYBE);
            if (r === NO) return NO;
        }
        return r;
    }
    function complexMatch(sel, n) {
        const go = (k, node) => {
            if (--budget < 0) return MAYBE;
            if (node === tree.root) return rootStands ? MAYBE : NO;
            const r = compoundMatch(sel.parts[k], node);
            if (r === NO || k === 0) return r;
            // <html> standing for the <body> the markup lacks: what is around that <body> is not in the tree.
            if (node === htmlEl && !hasBody && sel.parts[k].type === 'body') return MAYBE;
            const comb = sel.combs[k - 1];
            let best = NO;
            if (comb === '>') best = node.parent ? go(k - 1, node.parent) : NO;
            else if (comb === ' ') { for (let a = node.parent; a && best !== YES; a = a.parent) best = Math.max(best, go(k - 1, a)); } else {
                const sib = node.parent ? node.parent.children : [];
                const at = sib.indexOf(node);
                budget -= Math.max(at, 0);
                for (let j = at - 1; j >= 0 && best !== YES; j--) { best = Math.max(best, go(k - 1, sib[j])); if (comb === '+') break; }
            }
            return Math.min(r, best);
        };
        return go(sel.parts.length - 1, n);
    }
    // How a rule matches n: [YES | MAYBE | NO, its specificity or null].
    function ruleMatch(rule, n) {
        if (n === tree.root) return [rootStands ? MAYBE : NO, null];
        const list = selectors(rule.sel);
        if (!list) return [MAYBE, null];
        let r = NO; let spec = -1; let sure = true;
        for (const sel of list) {
            const m = sel ? complexMatch(sel, n) : MAYBE;
            if (m === NO) continue;
            r = Math.max(r, m);
            if (m !== YES || sel.spec === null) sure = false; else spec = Math.max(spec, sel.spec);
        }
        return [sure ? r : Math.min(r, MAYBE), sure ? spec : null];
    }
    const inlineMemo = new Map();
    const inline = (n) => {
        if (!inlineMemo.has(n)) {
            const out = [];
            if (n.attrs.has('style')) walkCss(String(n.attrs.get('style')), { kind: 'rule' }, () => SKIP, (prop, value, important) => out.push({ prop, value, important }));
            inlineMemo.set(n, out);
        }
        return inlineMemo.get(n);
    };
    // The values a declared value computes to on n; parent() is the parent's set.
    function resolve(n, prop, v, parent) {
        const kw = v.trim().toLowerCase();
        if (kw === 'initial') return [initialOf(prop)];
        if (CSS_WIDE.test(kw)) return kw === 'inherit' || inheritedProp(prop) ? [...parent()] : [initialOf(prop)];
        if (prop.startsWith('--')) return [/var\(/i.test(v) ? UNKNOWN : v.trim()];
        if (/var\(/i.test(v)) {
            const m = /^var\(\s*(--[^\s,)]+)\s*(?:,([\s\S]*))?\)$/i.exec(v.trim());
            // var() inside calc() and the like is a length; for a keyword, not followed.
            if (!m) return [prop === 'stroke-linecap' ? UNKNOWN : v.trim()];
            const out = [];
            for (const c of values(n, m[1])) {
                const s = c === undefined ? (m[2] === undefined ? undefined : m[2].trim()) : c;
                if (s === UNKNOWN || (typeof s === 'string' && /var\(/i.test(s))) out.push(UNKNOWN);
                else if (s !== undefined && !CSS_WIDE.test(s.toLowerCase()) && valid(prop, s, false)) out.push(prop === 'stroke-linecap' ? s.toLowerCase() : s);
                // Invalid once substituted: as unset.
                else out.push(...(inheritedProp(prop) ? parent() : [initialOf(prop)]));
            }
            return out;
        }
        return [prop === 'stroke-linecap' ? kw : v.trim()];
    }
    function own(n, prop, parent) {
        const cands = [];
        let k = 0;
        for (const d of inline(n)) if (d.prop === prop && valid(prop, d.value, false)) cands.push({ tier: d.important ? 4 : 2, spec: 0, order: k++, value: d.value, sure: true });
        if (budget <= 0) return new Set([UNKNOWN]);
        for (const list of rules(prop, n)) {
            for (const d of list) {
                if (--budget < 0) return new Set([UNKNOWN]);
                const [m, spec] = ruleMatch(d, n);
                if (m === NO) continue;
                cands.push({ tier: d.important ? 3 : 1, spec, order: d.order, value: d.value, sure: m === YES && spec !== null && d.cond === YES });
            }
        }
        if (n.ns === 'svg' && !prop.startsWith('--') && n.attrs.has(prop) && valid(prop, String(n.attrs.get(prop)), true)) {
            cands.push({ tier: 0, spec: 0, order: 0, value: String(n.attrs.get(prop)), sure: true });
        }
        const out = new Set();
        const add = (v) => { for (const x of resolve(n, prop, v, parent)) out.add(x); };
        let top = null;
        for (const c of cands) {
            if (!c.sure) add(c.value);
            else if (!top || c.tier > top.tier || (c.tier === top.tier && (c.spec > top.spec || (c.spec === top.spec && c.order >= top.order)))) top = c;
        }
        add(top ? top.value : 'unset');
        return out;
    }
    const memo = new Map();
    const rootSet = (prop) => new Set([initialOf(prop)]);
    function values(n, prop) {
        if (!memo.has(prop)) memo.set(prop, new Map());
        const m = memo.get(prop);
        if (m.has(n)) return m.get(n);
        if (!inheritedProp(prop)) {
            m.set(n, own(n, prop, () => (n.parent ? values(n.parent, prop) : rootSet(prop))));
            return m.get(n);
        }
        // Inherited: worked out from the top down, without recursion.
        const chain = [];
        for (let e = n; e && !m.has(e); e = e.parent) chain.push(e);
        for (let j = chain.length - 1; j >= 0; j--) {
            const e = chain[j];
            m.set(e, own(e, prop, () => (e.parent ? m.get(e.parent) : rootSet(prop))));
        }
        return m.get(n);
    }
    return { values };
}

function sized(n, css) {
    const lengths = (prop) => [...css.values(n, prop)].map((v) => (v === UNKNOWN ? Infinity : v === undefined ? null : lengthOf(v) ?? null));
    switch (n.name) {
    case 'rect': return lengths('width').some(positive) && lengths('height').some(positive);
    case 'circle': return lengths('r').some(positive);
    case 'ellipse': {
        // SVG 2: an absent or auto rx or ry takes the other's value.
        const rys = lengths('ry');
        return lengths('rx').some((rx) => rys.some((ry) => positive(rx ?? ry) && positive(ry ?? rx)));
    }
    case 'line': {
        // x1..y2 are attributes only (no browser has them as CSS properties: Blink's CSS.supports('x2', '1px') is
        // false and style="x2:24" leaves the line where its attributes put it); a zero-length line paints a dot only
        // with a round or square cap.
        const at = (a) => { const v = n.attrs.has(a) ? lengthOf(n.attrs.get(a)) : null; return v ?? 0; };
        if (at('x1') !== at('x2') || at('y1') !== at('y2')) return true;
        return [...css.values(n, 'stroke-linecap')].some((c) => c !== 'butt');
    }
    default: return true;
    }
}
// Element.textContent: every descendant's text, a template's content aside.
const textContent = (n) => n.text + n.children.filter((c) => c.name !== 'template').map(textContent).join('');

// Each answer about an element is worked out once: an icon's question reaches into everything inside it, and icons
// nest, so asking again for each icon around it would be the depth times the page.
const once = (fn) => { const seen = new Map(); return (n) => { if (!seen.has(n)) seen.set(n, fn(n)); return seen.get(n); }; };

function blankGlyphs(html) {
    const tree = parse(html);
    const r = renderersOf(tree);
    const css = stylerOf(tree);
    // Element.textContent has text: its own, or a descendant's (a template's content aside).
    const hasText = once((n) => /[^\s]/.test(n.text) || n.children.some((c) => c.name !== 'template' && hasText(c)));
    const faNames = once((n) => classesOf(n).filter((c) => c.startsWith('fa-') && !MOD.test(c)).map((c) => c.slice(3)));

    // What ov-glyphs.js draws in this element (its draw()), or null.
    const shim = once((n) => {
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
    });
    // A font a stylesheet puts in front of it.
    const font = (n) => {
        const names = faNames(n);
        if (!names.length) return false;
        if (r.faFont) return true;
        return r.faCss && classesOf(n).some((c) => FA_CSS_BASE.includes(c)) && names.some((x) => glyphs.fromFa(x));
    };
    const isIcon = (n) => n.attrs.has('data-ov-icon') || n.attrs.has('data-ov-brand') || faNames(n).length > 0;
    const draws = once((n) => isIcon(n) && (shim(n) !== null || font(n)));
    // What an element paints by itself: an <svg> with something drawn in it, a picture with a source, a field.
    const paints = once((n) => {
        if (n.ns === 'svg') {
            if (hidden(n) || SVG_UNPAINTED.has(n.name)) return false;
            if (n.name === 'path') return filled(n, 'd');
            if (n.name === 'polygon' || n.name === 'polyline') return filled(n, 'points');
            if (['circle', 'ellipse', 'rect', 'line'].includes(n.name)) return sized(n, css);
            if (n.name === 'text') return textContent(n).trim() !== '';
            if (n.name === 'image' || n.name === 'use') return filled(n, 'href', 'xlink:href');
            if (n.name === 'foreignobject') return shows(n);
            return n.children.some((c) => c.ns === 'svg' && paints(c));
        }
        if (n.ns === 'math') return textContent(n).trim() !== '';
        switch (n.name) {
        case 'img': return filled(n, 'src', 'srcset', 'alt');
        case 'picture': return n.children.some((c) => c.name === 'img' && paints(c));
        case 'input': return String(n.attrs.get('type') || '').trim().toLowerCase() !== 'hidden';
        case 'embed': return filled(n, 'src');
        case 'object': return filled(n, 'data');
        case 'canvas': case 'video': case 'iframe': case 'textarea': case 'select': case 'meter': case 'progress': return true;
        default: return false;
        }
    });
    // Something of its own a person sees: visible text, a picture that paints, or an icon inside it that draws.
    const shows = once((n) => n.shownText.trim() !== '' || n.children.some((c) => (c.ns === 'html' ? c.name !== 'template' && !hidden(c) && (paints(c) || draws(c) || shows(c)) : paints(c))));
    // ov-glyphs.js replaces what an element it draws holds: an icon inside one is gone, not blank.
    const insideDrawn = once((n) => !!n.parent && ((isIcon(n.parent) && shim(n.parent) !== null) || insideDrawn(n.parent)));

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

    const blank = tree.all.filter((n) => !n.inert && isIcon(n) && !draws(n) && !(paints(n) && !hidden(n)) && !shows(n) && !insideDrawn(n))
        .map((n) => ({ at: n.at, tag: n.tag, why: why(n) }));
    return { blank, renderer: r };
}

module.exports = { blankGlyphs, parse, renderersOf, onScreen, MOD, SHIM_TAGS, FA_CSS_BASE };
