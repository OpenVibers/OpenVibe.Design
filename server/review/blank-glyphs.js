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
            if (ch.name === 'style' && !inert) styles.push({ css: ch.ns === 'html' ? ch.text : textContent(ch), media: ch.attrs.get('media') });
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
    const imports = styles.filter((st) => onScreen(st.media)).flatMap((st) => [...st.css.replace(/\/\*[\s\S]*?\*\//g, ' ')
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
// A basic shape's geometry defaults to 0, and a shape of no size paints nothing. The inline style's geometry property
// wins over the attribute; an invalid one is dropped. A length is its number (any unit or percent); calc(), var() and
// the like are taken as sized; "auto" is absent; a negative one in the style is dropped. Returns null when absent, 0 when it is no size.
const LEN = /^[+-]?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?([a-z]+|%)?$/i;
function lengthOf(v) {
    v = String(v).replace(/!\s*important\s*$/i, '').trim();
    if (v === '' || /^auto$/i.test(v)) return null;
    if (/^[a-z-]+\(/i.test(v)) return Infinity;
    return LEN.test(v) ? Number(/^[+-]?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?/i.exec(v)[0]) : undefined;
}
function geometry(n, prop, css = true) {
    if (css) {
        const decl = String(n.attrs.get('style') || '').split(';').map((d) => /^\s*([a-z-]+)\s*:(.*)$/i.exec(d))
            .filter((m) => m && m[1].toLowerCase() === prop).map((m) => lengthOf(m[2])).filter((v) => v !== undefined && !(v < 0));
        if (decl.length) return decl[decl.length - 1];
    }
    if (!n.attrs.has(prop)) return null;
    const v = lengthOf(n.attrs.get(prop));
    return v === undefined ? null : v;
}
const positive = (v) => v !== null && v > 0;
// The computed stroke-linecap, as CSS cascades it: the inline style's last valid declaration (an !important one before
// any other) wins over the presentation attribute; an invalid value is dropped; with neither, or "inherit", "unset",
// "revert", the parent's (it is an inherited property); "initial" and the root are butt.
const CAPS = /^(butt|round|square)$/; const CAP_INHERIT = /^(inherit|unset|revert|revert-layer)$/;
const capMemo = new WeakMap();
function ownCap(n) {
    let own = null; let important = false;
    for (const d of String(n.attrs.get('style') || '').split(';')) {
        const m = /^\s*stroke-linecap\s*:(.*)$/i.exec(d);
        if (!m) continue;
        const imp = /!\s*important\s*$/i.test(m[1]);
        const v = m[1].replace(/!\s*important\s*$/i, '').trim().toLowerCase();
        if (!(CAPS.test(v) || CAP_INHERIT.test(v) || v === 'initial') || (important && !imp)) continue;
        own = v; important = imp;
    }
    if (own === null && n.ns === 'svg' && n.attrs.has('stroke-linecap')) {
        const v = String(n.attrs.get('stroke-linecap')).trim().toLowerCase();
        if (CAPS.test(v) || v === 'inherit') own = v;
    }
    return own;
}
// Walked up without recursion (a page may nest deeply) and kept per element.
function linecap(n) {
    const chain = [];
    for (let e = n; e && !capMemo.has(e); e = e.parent) chain.push(e);
    const top = chain.length ? chain[chain.length - 1].parent : n;
    let cap = top ? capMemo.get(top) : 'butt';
    for (let k = chain.length - 1; k >= 0; k--) {
        const own = ownCap(chain[k]);
        if (own === 'initial') cap = 'butt'; else if (own !== null && !CAP_INHERIT.test(own)) cap = own;
        capMemo.set(chain[k], cap);
    }
    return cap;
}
function sized(n) {
    switch (n.name) {
    case 'rect': return positive(geometry(n, 'width')) && positive(geometry(n, 'height'));
    case 'circle': return positive(geometry(n, 'r'));
    case 'ellipse': {
        // SVG 2: an absent or auto rx or ry takes the other's value.
        const rx = geometry(n, 'rx'); const ry = geometry(n, 'ry');
        return positive(rx ?? ry) && positive(ry ?? rx);
    }
    case 'line': {
        // x1..y2 are attributes only (no browser has them as CSS properties: Blink's CSS.supports('x2', '1px') is
        // false and style="x2:24" leaves the line where its attributes put it); a zero-length line paints a dot only
        // with a round or square cap.
        const at = (a) => geometry(n, a, false) ?? 0;
        if (at('x1') !== at('x2') || at('y1') !== at('y2')) return true;
        return linecap(n) !== 'butt';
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
            if (['circle', 'ellipse', 'rect', 'line'].includes(n.name)) return sized(n);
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
