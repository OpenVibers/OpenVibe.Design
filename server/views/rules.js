'use strict';
/**
 * /rules: how OpenVibe decides. The decision register (server/rules/register.js) as a page: every style, design and
 * organization rule in one sentence, grouped by area, each with the day it was decided, why, what carries it out and
 * what checks it. Whole without JavaScript; rules.js adds filtering and keeps visible anchors in view on resize.
 *
 *   rulesPage()      the page
 *   rulesJson()      the same register as data (/api/v1/rules)
 */
const kit = require('openvibe-shared/kit');
const { layout, esc, baseUrl } = require('../render/layout');
const { AREAS, RULES, byArea, latest } = require('../rules/register');
const deepDiveView = require('./deepdive');

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const day = (iso) => { const [y, m, d] = String(iso || '').split('-').map(Number); return y ? `${d} ${MONTHS[m - 1]} ${y}` : ''; };
const isExternal = (href) => /^https?:\/\//.test(href);

// Live demos for the rules that describe an interactive part (plan-chat-overhaul §4): the rules page loads the
// shared scripts the site pins, so the strip and overlay below are the same OpenVibeScroll a page uses.
const DEMOS = {
    'scrollbars-themed-and-floating': () => `<div class="rl-demo" aria-label="Live scrollbar demos">
  <div class="rl-demo-col">
    <h4>Strip: a sideways row</h4>
    <p class="rl-demo-note">On a computer, round ‹ › buttons float over the ends and page by a screen; they leave at each end. On touch, swipe with a soft edge fade and no buttons.</p>
    <div class="rl-demo-strip" data-ov-scroll="strip" tabindex="0" role="region" aria-label="Demo strip">
      ${['Teal', 'Forest', 'Amber', 'Plum', 'Rose', 'Ocean', 'Slate', 'Moss', 'Sand', 'Ink'].map((name) => `<span class="rl-demo-chip">${esc(name)}</span>`).join('')}
    </div>
  </div>
  <div class="rl-demo-col">
    <h4>Overlay: a list that scrolls</h4>
    <p class="rl-demo-note">A thin thumb floats over the list’s edge, taking no width; it drags, and “Jump to the end” stays while the list is away from its end. Keyboard, wheel, touch and screen readers keep the native scroller.</p>
    <div class="rl-demo-list" data-ov-scroll="overlay end" tabindex="0" role="region" aria-label="Demo list">
      ${Array.from({ length: 14 }, (_, i) => `<p class="rl-demo-row">Row ${i + 1} · the list keeps its own scrollbar</p>`).join('')}
    </div>
  </div>
</div>`,
};

function rule(r) {
    const see = r.see.map((s) => `<a class="rl-chip" href="${esc(s.href)}"${isExternal(s.href) ? ' rel="noopener"' : ''}>${esc(s.label)}</a>`).join('');
    const checked = r.checked.map((c) => `<span class="rl-chip rl-chip--check">${kit.icon('check')}${esc(c)}</span>`).join('');
    return `<article class="rl-rule" id="${esc(r.id)}" data-rl-text="${esc(`${r.rule} ${r.detail} ${r.why}`.toLowerCase())}">
  <header class="rl-rule-head"><h3><a href="#${esc(r.id)}"><span class="rl-num" aria-label="Rule ${esc(String(r.n))}">${esc(String(r.n))}</span>${esc(r.rule)}</a></h3><time datetime="${esc(r.decided)}">${esc(day(r.decided))}</time></header>
  <p class="rl-detail">${esc(r.detail)}</p>
  <p class="rl-why"><span>Why</span> ${esc(r.why)}</p>
  ${DEMOS[r.id] ? DEMOS[r.id]() : ''}
  ${see || checked ? `<p class="rl-links">${see ? `<span class="rl-label">See</span>${see}` : ''}${checked ? `<span class="rl-label">Checked by</span>${checked}` : ''}</p>` : ''}
</article>`;
}

function rulesPage({ proposals = [], owner = false, notice = null, error = null } = {}) {
    const areas = byArea();
    const indexRows = [3, 4, 5].map((columns) => `--rl-index-rows-${columns}:${Math.ceil(areas.length / columns)}`).join(';');
    const newest = latest();
    const recent = [...RULES].sort((a, b) => (a.decided < b.decided ? 1 : -1)).slice(0, 5);
    const hero = `<header class="rl-hero">
  <p class="rl-eye">Rules</p>
  <h1 class="rl-h1">How OpenVibe decides.</h1>
  <p class="rl-lede">Every style, design and organization decision behind OpenVibe, one sentence each, with the day it was made and what went wrong without it. <a href="/patterns">Patterns</a> show how a rule looks in a page; this says what the rule is and why.</p>
  ${kit.stats([[RULES.length, 'rules'], [areas.length, 'areas'], [day(newest), 'last decided']], { label: 'The register in numbers' })}
  <form class="rl-find" role="search" action="#" data-rl-find hidden><label for="rl-q" class="ovk-sr">Find a rule</label>${kit.icon('search')}<input id="rl-q" type="search" placeholder="Find a rule: tabs, spinner, price, phone…" autocomplete="off"><output data-rl-count></output></form>
</header>`;
    // The Rules door's two pages: this register, then the System map (the owner, 2026-11-10).
    const door = `<p class="rl-links rl-door"><span class="rl-label">Rules</span><span class="rl-chip rl-chip--check" aria-current="page">The register</span><a class="rl-chip" href="/system">The system map</a><a class="rl-chip" href="/watch">The watch</a></p>`;
    const index = `<nav class="rl-areas" aria-label="Areas"><ul>${areas.map((a) => `<li><a class="rl-area-link" href="#area-${esc(a.id)}">${esc(a.title)}<span>${a.rules.length}</span></a></li>`).join('')}</ul></nav>`;
    const latestBlock = `<section class="rl-sec rl-recent" aria-labelledby="rl-recent-h"><div class="rl-sec-head"><h2 id="rl-recent-h">Decided lately</h2><p>The newest rules first; each links to its place below.</p></div>
  <ol class="rl-recent-list">${recent.map((r) => `<li><a href="#${esc(r.id)}"><time datetime="${esc(r.decided)}">${esc(day(r.decided))}</time><b>${esc(r.rule)}</b></a></li>`).join('')}</ol></section>`;
    const sections = areas.map((a) => `<section class="rl-sec" id="area-${esc(a.id)}" aria-labelledby="area-${esc(a.id)}-h" data-rl-area>
  <div class="rl-sec-head"><h2 id="area-${esc(a.id)}-h">${esc(a.title)}<span class="rl-n">${a.rules.length}</span></h2><p>${esc(a.lede)}</p></div>
  <div class="rl-list">${a.rules.map(rule).join('')}</div>
</section>`).join('');
    const data = `<section class="rl-sec rl-data" aria-labelledby="rl-data-h"><div class="rl-sec-head"><h2 id="rl-data-h">Use the rules</h2><p>The register is data too: read it from code, hand it to an AI assistant before it designs for OpenVibe, or link one rule by its address.</p></div>
  <p class="rl-links">${kit.button({ href: '/api/v1/rules', label: 'As JSON', kind: 'quiet', icon: 'code' })}${kit.button({ href: '/rules.md', label: 'As Markdown', kind: 'quiet', icon: 'file' })}${kit.button({ href: '/patterns', label: 'The patterns', kind: 'quiet', icon: 'forward' })}</p></section>`;
    const proposed = owner ? deepDiveView.proposalsSection(proposals) : '';
    const noticeBar = notice || error ? `<p class="dd-notice${error ? ' is-error' : ''}" role="status">${esc(error || notice)}</p>` : '';
    const jsonLd = [{ '@context': 'https://schema.org', '@type': 'CollectionPage', name: 'How OpenVibe decides', url: `${baseUrl()}/rules`, dateModified: newest, hasPart: RULES.map((r) => ({ '@type': 'CreativeWork', name: r.rule, url: `${baseUrl()}/rules#${r.id}`, dateCreated: r.decided })) }];
    return layout({
        title: 'Rules: how OpenVibe decides',
        description: `${RULES.length} style, design and organization rules behind OpenVibe, each with the day it was decided, why, and what carries it out: honest pages, length without hiding, motion, navigation, phones, words, marks, data, agents and products.`,
        path: '/rules',
        active: '/system',
        styles: ['css/rules.css'],
        scripts: ['js/rules.js'],
        shared: ['ov-scroll.js'],
        jsonLd,
        body: `<article class="rl" style="${indexRows}">${hero}${noticeBar}${door}${proposed}${index}${latestBlock}${sections}${data}</article>`,
    });
}

function rulesJson() {
    return { count: RULES.length, updated: latest(), areas: AREAS, rules: RULES.map((r) => ({ ...r, url: `${baseUrl()}/rules#${r.id}` })) };
}

module.exports = { rulesPage, rulesJson };
