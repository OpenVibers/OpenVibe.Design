'use strict';
/**
 * Any icon or logo, to use (2027-01-02): the results of the one search on /icons, "Use it" (a size, a look and a colour
 * by pressing, the sentence as a post draws it on a light and a dark ground, and four forms to copy), and a page for
 * each logo, /icons/<brand|ai|site>/<name>: where it comes from, its guidelines and licence beside the maker's choices.
 *
 * Every part is whole without JavaScript: the choices are radio chips in GET forms with a "Show it" button;
 * mark.js sends them as they are pressed and swaps in the answer.
 *
 *   resultsHtml(list, { q, set })       usePanel({ entry, choice, base })       markPage({ entry, choice, opts, base })
 */
const kit = require('openvibe-shared/kit');
const marksLib = require('openvibe-publishing/marks');
const { layout, esc } = require('../render/layout');
const ex = require('../glyphs/export');
const use = require('../glyphs/use');

const SET_WORDS = { icon: 'Our icons', brand: 'Brands', ai: 'AI apps', site: 'Our sites' };
const ONE = { icon: 'icon', brand: 'brand', ai: 'AI app', site: 'site' };
const pageOf = (e) => (e.set === 'icon' ? `/icons/${e.name}` : `/icons/${e.set}/${e.name}`);
const fileOf = (e, ext) => `/icons/${e.set === 'icon' ? '' : `${e.set}/`}${e.name}.${ext}`;

/** The mark as a post shows it by default: Publishing draws it, so a result looks like what it gives. */
function markHtml(e) {
    const token = /^\[\[(icon|brand|site):/.test(e.use) ? e.use : `[[icon:${e.name}]]`;
    const drawn = marksLib.draw(`<b>${token}</b>`).slice(3, -4);
    const f = e.set === 'ai' ? marksLib.find('ai', e.name) : null;
    return f && f.svg ? `<span class="ov-mk ov-mk-tile ov-mk-m" aria-hidden="true">${f.svg}</span>` : drawn;
}

function resultsHtml(list, { q = '', set = '' } = {}) {
    if (!list.length) {
        const draw = String(q).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
        return `<p class="ic-none">Nothing in ${esc(set ? SET_WORDS[set] || 'that set' : 'any set')} is called that yet.${/^[a-z][a-z0-9-]{1,31}$/.test(draw) ? ` <a href="/icons?draw=${encodeURIComponent(draw)}#draw">Draw it</a>.` : ''}</p>`;
    }
    const tiles = list.map((e) => `<a class="ic-tile is-mark" href="${esc(pageOf(e))}" data-set="${esc(e.set)}" data-name="${esc(e.name)}" data-title="${esc(e.title)}">${markHtml(e)}<span>${esc(e.title)}</span><small>${esc(ONE[e.set])}</small></a>`).join('');
    return `<p class="ic-grid-cap" role="status">${list.length === 1 ? 'One' : list.length} ${q ? `for “${esc(q)}”` : `in ${esc(SET_WORDS[set] || 'every set')}`}, nearest first</p><div class="ic-grid mk-grid">${tiles}</div>`;
}

const chips = (name, label, options, value) => kit.chips({ name, label, single: true, options: options.map(([v, l]) => [v, l, String(v) === String(value)]) });

/** "Use it": the choices, the sentence on a light and a dark ground, and the four forms to copy. */
function usePanel({ entry: e, choice: c, base = 'https://openvibe.design' }) {
    const own = e.set === 'brand' || e.set === 'ai';
    const f = use.forms(e, c, base);
    const p = use.preview(e, c);
    const look = use.lookOf(e, c);
    const colours = [[own ? 'brand' : '', own ? 'Its own' : 'The text’s'], ['accent', 'Accent'], ['good', 'Good'], ['warn', 'Warn'], ['bad', 'Bad'], ['muted', 'Muted']];
    const colourNow = c.color.startsWith('#') ? 'custom' : c.color || (own ? 'brand' : '');
    const snip = (id, code, label) => kit.snippet({ code, id: `mk-${id}`, label });
    return `<section class="ic-sec mk-use" id="use" aria-labelledby="mk-use-h" data-mk-use="/icons/${esc(e.set)}/${esc(e.name)}">
  <div class="ic-sec-head"><h2 id="mk-use-h">Use it</h2><p>Press a size, a look and a colour. The sentence shows it as a post draws it, and each line below copies it.</p></div>
  <form class="mk-use-form" method="get" action="${esc(e.set === 'icon' ? `/icons/${e.name}` : pageOf(e))}#use" data-mk-use-form>
    ${chips('use_size', 'Size', [['s', 'S'], ['m', 'M'], ['l', 'L'], ['xl', 'XL']], c.size)}
    ${chips('use_look', 'Look', [['plain', 'Plain'], ['tile', 'Tile'], ['round', 'Round']], look)}
    ${chips('use_color', 'Colour', colours, colourNow)}
    <label class="mk-hex"><span>Or any colour</span><input name="use_hex" value="${esc(c.color.startsWith('#') ? c.color : '')}" maxlength="7" pattern="#?[0-9a-fA-F]{6}" placeholder="#rrggbb" spellcheck="false" autocomplete="off"></label>
    <noscript><button type="submit" class="ic-btn">Show it</button></noscript>
  </form>
  <div class="mk-grounds" aria-live="polite">${['light', 'dark'].map((t) => `<div class="mk-ground is-${t}"><small>On ${t}</small>${p.html}</div>`).join('')}</div>
  ${c.color && !c.color.startsWith('#') && c.color !== 'brand' ? '<p class="ic-more">In a post this colour follows the reader&rsquo;s theme; the HTML and the address take its usual shade.</p>' : ''}
  ${p.drawn ? '' : `<p class="ic-more">A post names this one <code>${esc(f.post)}</code>: it shows the logo by the name and takes no size, look or colour yet.</p>`}
  <div class="mk-copies">
    <div><h3>In a post</h3>${snip('post', f.post, 'Copy for a post')}<p class="ic-more">Words after a bar stay beside it: <code>${esc(f.post.replace(/\]\]$/, `|${e.set === 'icon' ? 'Your words' : e.title}]]`))}</code>.</p></div>
    <div><h3>As HTML</h3>${snip('html', f.html, 'Copy the HTML')}</div>
    <div><h3>As an address</h3>${snip('url', f.url, 'Copy the address')}<p class="ic-more"><a href="${esc(f.url.replace('.svg?', '.png?'))}">The same as a PNG</a></p></div>
    <div><h3>As <code>&lt;ov-icon&gt;</code></h3>${f.element ? `${snip('element', f.element, 'Copy the tag')}<p class="ic-more">With <code>&lt;script src="${esc(base)}/ov-icon.js" defer&gt;&lt;/script&gt;</code> once on the page.</p>` : '<p class="ic-more"><code>&lt;ov-icon&gt;</code> draws our own icons only. For a logo, copy the HTML.</p>'}</div>
  </div>
</section>`;
}

/** Where a logo comes from and what its licence allows: Shared's docs/brand-sources.md for a brand. */
function rightsHtml(e) {
    const r = e.rights || (e.set === 'site' ? { source: null, guidelines: null, licence: 'MIT, drawn for OpenVibe' } : null);
    const link = (u) => (/^https:\/\//.test(u || '') ? `<a href="${esc(u)}" rel="noopener">${esc(u.replace(/^https:\/\//, '').replace(/\/$/, ''))}</a>` : esc(u || 'not named'));
    if (!r) return '<p class="ic-more">Its source is not recorded yet.</p>';
    return `<dl class="gp-facts mk-rights">
      <div><dt>Source</dt><dd>${r.source ? link(r.source) : 'Our own'}</dd></div>
      <div><dt>Guidelines</dt><dd>${r.guidelines ? link(r.guidelines) : 'None published'}</dd></div>
      <div><dt>Licence</dt><dd>${esc(r.licence || 'not named')}</dd></div>
    </dl>
    ${e.set === 'site' ? '' : '<p class="ic-more">The drawing is free to use; the logo stays its maker&rsquo;s trademark. Use it to name them, as their guidelines say.</p>'}`;
}

/** One logo's page: the mark on both grounds, its rights, the maker's choices for its SVG and PNG, and "Use it". */
function markPage({ entry: e, choice, opts: asked, base = 'https://openvibe.design' }) {
    // "Its own" is pressed first, so the first file is drawn in it too (a site's mark: the OpenVibe gradient).
    const opts = { color: 'brand', ...asked };
    const q = new URLSearchParams();
    for (const k of ['size', 'color', 'pad', 'ground', 'rounding', 'bg']) if (opts[k] != null && opts[k] !== '') q.set(k, String(opts[k]));
    const qs = q.toString() ? `?${q}` : '';
    const stage = (bg) => `<img src="${esc(fileOf(e, 'svg'))}?size=144&amp;color=brand&amp;ground=square&amp;bg=${bg}&amp;pad=14" alt="" width="144" height="144">`;
    const cur = (k, d) => (opts[k] == null || opts[k] === '' ? d : String(opts[k]));
    const makerChips = [
        ['size', 'Size', ex.SIZES.filter((s) => s <= 512).map((s) => [s, String(s)]), cur('size', '256')],
        ['color', 'Colour', [['brand', 'Its own'], ['0f172a', 'Dark'], ['ffffff', 'White']], cur('color', 'brand')],
        ['ground', 'Ground', [['none', 'None'], ['circle', 'Circle'], ['squircle', 'Squircle'], ['square', 'Square']], cur('ground', 'none')],
        ['rounding', 'Corners', ex.ROUNDINGS.map((r) => [r, r[0].toUpperCase() + r.slice(1)]), cur('rounding', 'none')],
        ['pad', 'Room around it', [['', 'Auto'], ['0', '0%'], ['10', '10%'], ['20', '20%'], ['30', '30%']], cur('pad', '')],
        ['bg', 'Ground colour', [['ffffff', 'White'], ['10131a', 'Dark']], cur('bg', 'ffffff')],
    ];
    const body = `<article class="ic mk-page">
<nav class="gp-crumbs" aria-label="Breadcrumb"><a href="/icons">Icons</a><span aria-hidden="true">/</span><a href="/icons?set=${esc(e.set)}">${esc(SET_WORDS[e.set])}</a><span aria-hidden="true">/</span><span>${esc(e.title)}</span></nav>
<header class="gp-hero mk-hero">
  <div class="mk-stages"><figure class="mk-stage is-light">${stage('fbfcfe')}</figure><figure class="mk-stage is-dark">${stage('0d111c')}</figure></div>
  <div class="gp-say">
    <p class="ic-eye">${esc(SET_WORDS[e.set])}</p>
    <h1 class="gp-h1">${esc(e.title)}</h1>
    <p class="gp-lede">The ${esc(e.title)} ${e.set === 'site' ? 'mark' : 'logo'}${e.color ? ` in its own colour, <code>${esc(e.color)}</code>,` : ''} as SVG and PNG at any size, and in a post as <code>${esc(e.use)}</code>.</p>
    ${rightsHtml(e)}
  </div>
</header>
<section class="ic-sec" id="make" aria-labelledby="mk-make-h">
  <div class="ic-sec-head"><h2 id="mk-make-h">Make a file</h2><p>The link rebuilds the same file every time. A dark logo on a dark ground turns light by itself.</p></div>
  <form class="gp-maker mk-maker" method="get" action="${esc(pageOf(e))}#make" data-mk-maker="${esc(fileOf(e, ''))}">
    <div class="gp-preview"><img src="${esc(fileOf(e, 'svg') + qs)}" alt="${esc(e.title)}, as the choices make it" width="160" height="160" data-mk-img></div>
    <div class="gp-controls">${makerChips.map(([n, l, o, v]) => chips(n, l, o, v)).join('')}
      <div class="gp-go"><noscript><button type="submit" class="ic-btn">Show it</button></noscript>
        <a class="ic-btn is-go" href="${esc(fileOf(e, 'png') + qs)}" download="${esc(e.name)}.png" data-mk-file="png">${kit.icon('download')} PNG</a>
        <a class="ic-btn" href="${esc(fileOf(e, 'svg') + qs)}" download="${esc(e.name)}.svg" data-mk-file="svg">SVG</a></div>
    </div>
  </form>
</section>
${usePanel({ entry: e, choice, base })}
<p class="ic-more"><a href="/icons">Every icon and logo</a> · the same as data: <a href="/api/v1/marks?q=${encodeURIComponent(e.name)}">GET /api/v1/marks?q=${esc(e.name)}</a></p>
</article>`;
    return layout({
        title: `${e.title} ${e.set === 'site' ? 'mark' : 'logo'}: SVG, PNG and in a post`,
        description: `The ${e.title} ${e.set === 'site' ? 'mark' : 'logo'} as SVG and PNG at any size and colour, its source and licence, and how to put it in a post.`,
        path: pageOf(e), active: '/icons', styles: ['css/icons.css'], scripts: ['js/mark.js'], inlineStyles: [use.css()], body,
    });
}

module.exports = { resultsHtml, usePanel, markPage, markHtml, pageOf, SET_WORDS };
