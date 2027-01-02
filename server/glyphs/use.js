'use strict';
/**
 * "Use it" (2027-01-02): one icon or logo with a size, a look and a colour, as a post draws it and in the forms people
 * paste. The settings and the drawing are openvibe-publishing's own (lib/marks.js, the grammar a post on OpenVibe.Blog
 * reads since today), never a copy: the preview sentence is drawn by marks.draw, and its CSS is the .ov-mk part of
 * Publishing's blocks.css, read from the pinned package.
 *
 *   choiceOf(query)                 → { size, look, color } from use_size, use_look, use_color, use_hex (the rest ignored)
 *   forms(entry, choice, base)      → { post, html, url, element, px, settings } (element is null for a logo)
 *   preview(entry, choice)          → { html, drawn } the sentence with the mark in it, drawn by Publishing
 *   lookOf(entry, choice)           → the look a post shows: the one asked, or tile for a brand or AI app, plain for the rest
 *   css()                           → the .ov-mk rules of openvibe-publishing/blocks.css
 */
const fs = require('fs');
const marksLib = require('openvibe-publishing/marks');
const { lum } = require('./marks');

const { SETTINGS } = marksLib;
const HEX = /^#?([0-9a-f]{6})$/i;
// A size in a post is relative to its words; an image needs pixels. These are what .ov-mk comes to beside 17 px text.
const PX = { s: 16, m: 20, l: 28, xl: 44 };

let cssText = null;
let named = null;
/** The .ov-mk rules of Publishing's blocks.css, and the colour each named setting falls back to outside a themed page. */
function css() {
    if (cssText != null) return cssText;
    let src = '';
    try { src = fs.readFileSync(require.resolve('openvibe-publishing/blocks.css'), 'utf8'); } catch { src = ''; }
    src = src.replace(/\/\*[\s\S]*?\*\//g, '');
    const out = [];
    let depth = 0, start = 0;
    for (let i = 0; i < src.length; i++) {
        if (src[i] === '{') depth++;
        else if (src[i] === '}' && --depth === 0) {
            const rule = src.slice(start, i + 1).trim();
            if (/\.ov-mk\b/.test(rule.slice(0, rule.indexOf('{')))) out.push(rule.replace(/\s+/g, ' '));
            start = i + 1;
        }
    }
    named = {};
    for (const m of src.matchAll(/\.ov-mk-c-([a-z]+)\s*\{\s*--ov-mk:\s*var\(--[a-z-]+,\s*#([0-9a-f]{6})\)/gi)) named[m[1]] = m[2].toLowerCase();
    return (cssText = out.join('\n'));
}
const namedHex = (name) => { css(); return named[name] || null; };

function choiceOf(q = {}) {
    const pick = (list, v) => (list.includes(String(v || '')) ? String(v) : '');
    const hex = HEX.exec(String(q.use_hex || '').trim());
    return {
        size: pick(SETTINGS.size, q.use_size) || 'm',
        look: pick(SETTINGS.look, q.use_look),
        color: hex ? `#${hex[1].toLowerCase()}` : pick(SETTINGS.color, q.use_color),
    };
}

const lookOf = (e, c) => c.look || (e.set === 'brand' || e.set === 'ai' ? 'tile' : 'plain');
/** The settings a post needs: what differs from how it would draw anyway. */
function settings(e, c) {
    const own = e.set === 'brand' || e.set === 'ai';
    return [c.size !== 'm' && `size=${c.size}`, c.look && c.look !== lookOf(e, { look: '' }) && `look=${c.look}`,
        c.color && !(c.color === 'brand' && own) && `color=${c.color}`].filter(Boolean).join(' ');
}
/** The token: [[icon:twitch size=l]]. An AI app a post can only name as [[ai:…]] takes no settings there. */
function tokenOf(e, c, words = '') {
    const m = /^\[\[(icon|brand|site):([^\]\s|]+)\]\]$/.exec(e.use || '');
    if (!m) return e.use;
    const s = settings(e, c);
    return `[[${m[1]}:${m[2]}${s ? ` ${s}` : ''}${words ? `|${words}` : ''}]]`;
}

/** The colour of the drawing for an image (6 hex digits), or null: the mark's own as its address draws it. */
function toneOf(e, c) {
    if (c.color.startsWith('#')) return c.color.slice(1);
    if (c.color && c.color !== 'brand') return namedHex(c.color);
    return e.color ? String(e.color).replace('#', '').toLowerCase() : null;
}

const escAttr = (s) => String(s).replace(/[&<>"]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch]));

function forms(e, c, base = 'https://openvibe.design') {
    const look = lookOf(e, c);
    const px = PX[c.size] || PX.m;
    let tone = toneOf(e, c);
    const q = new URLSearchParams({ size: String(px) });
    if (look === 'plain') {
        // A black logo without a ground is left to its address, which turns it light for a dark reader (as a post does).
        if (tone && !(lum(tone) < 0.12 && !c.color.startsWith('#'))) q.set('color', tone);
    } else {
        q.set('ground', look === 'round' ? 'circle' : 'square');
        if (look === 'tile') q.set('rounding', 'round');
        if (tone) { q.set('bg', tone); q.set('color', lum(tone) > 0.42 ? '10131a' : 'ffffff'); }
    }
    const url = `${base}/icons/${e.set === 'icon' ? '' : `${e.set}/`}${e.name}.svg?${q}`;
    const tint = tone && look === 'plain' && q.has('color') ? ` style="color:#${tone}"` : '';
    return {
        post: tokenOf(e, c), url, px, settings: settings(e, c),
        html: `<img src="${escAttr(url)}" alt="${escAttr(e.title)}" width="${px}" height="${px}">`,
        element: e.set === 'icon' ? `<ov-icon name="${escAttr(e.name)}" size="${px}"${tint}></ov-icon>` : null,
    };
}

/** The sentence a person reads, with the mark in it as Publishing draws it: a logo with its name, an icon before words. */
function preview(e, c) {
    // The words go into finished HTML (draw works on a page, not on text), so they are escaped first.
    const words = e.set === 'icon' ? '' : escAttr(String(e.title).replace(/[\]|[\n]/g, '').slice(0, 60));
    const token = tokenOf(e, c, words);
    const sentence = e.set === 'icon' ? `<p>${token} Your stream starts in five minutes.</p>` : `<p>We go live on ${token} at eight tonight.</p>`;
    const html = marksLib.draw(sentence);
    if (html.includes('class="ov-mk')) return { html, drawn: true };
    return { html: sentence.replace(token, words || ''), drawn: false };
}

module.exports = { choiceOf, forms, preview, lookOf, css, PX };
