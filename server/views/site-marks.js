'use strict';
/**
 * /icons/marks: the site mark receipt (server/glyphs/site-marks.js) as a page. Complete without JavaScript: the ring
 * marks are one sprite drawn on the server, the glyphs are standalone SVGs, and the sites that need a look come first.
 *
 *   siteMarksPage({ receipt, shared })
 */
const icons = require('openvibe-shared/icons');
const glyphs = require('openvibe-shared/glyphs');
const { layout, esc } = require('../render/layout');

const pic = (name, style, label) => `<span class="sm-pic">${glyphs.svg(name, { size: 24, style, title: label })}</span>`;

function row(s) {
    const pics = `${icons.use(s.id, 40)}${s.glyph ? pic(s.glyph.name, 'regular', `${s.glyph.name}, line`) : '<span class="sm-pic sm-none">No glyph</span>'}${s.glyph && s.glyph.solid ? pic(s.glyph.name, 'solid', `${s.glyph.name}, solid`) : ''}`;
    const notes = s.notes.length ? s.notes.map((n) => esc(n)).join(' ') : 'Its own mark, its own glyph, with a solid twin.';
    return `<div role="row" data-site="${esc(s.id)}"><span role="cell" class="legacy-what"><span class="sm-pics">${pics}</span><a href="${esc(s.origin)}">${esc(s.name)}</a></span><span role="cell" class="legacy-how">${notes}</span><span role="cell" class="legacy-mark ${s.ok ? 'is-ok' : 'is-look'}">${s.ok ? 'Fine' : 'Look'}</span></div>`;
}

function siteMarksPage({ receipt, shared = '' }) {
    const { counts, sites } = receipt;
    const order = [...sites.filter((s) => !s.ok), ...sites.filter((s) => s.ok)];
    const body = `<article class="ic">
<nav class="gp-crumbs" aria-label="Breadcrumb"><a href="/icons">Icons</a><span aria-hidden="true">/</span><span>Site marks</span></nav>
<header class="ic-hero"><p class="ic-eye">Site marks</p><h1 class="ic-h1">Each site&rsquo;s own mark.</h1>
<p class="ic-lede">Every live OpenVibe site, with the ring mark and the glyph this build draws for it${shared ? ` from Shared ${esc(shared)}` : ''}. Sites to look at come first.</p></header>
<section class="ic-sec" aria-labelledby="sm-list">
  <div class="ic-sec-head"><h2 id="sm-list">${counts.ok} of ${counts.sites} fine</h2><p>${counts.fallback} draw the bare &ldquo;V&rdquo;, ${counts.borrowed} draw another site&rsquo;s mark, ${counts.noGlyph} have no glyph, ${counts.sameGlyph} share a glyph. <a href="/api/v1/glyphs/marks">As data</a>.</p></div>
  ${icons.sprite(order.map((s) => s.id))}
  <div class="legacy-table sm-table" role="table" aria-label="Site marks">${order.map(row).join('')}</div>
</section>
</article>`;
    return layout({
        title: 'Site marks: each OpenVibe site’s own mark',
        description: 'Every live OpenVibe site with its ring mark, its glyph and the glyph’s solid twin, and which ones still borrow a mark or draw the bare V.',
        path: '/icons/marks', active: '/icons', styles: ['css/icons.css'], scripts: [], inlineStyles: [icons.CSS],
        body,
    });
}

module.exports = { siteMarksPage };
