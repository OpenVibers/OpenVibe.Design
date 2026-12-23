'use strict';
/**
 * The page audit finds icons that draw nothing (plan 148): Shared's ov-glyphs.js leaves an element empty when its
 * data-ov-icon or data-ov-brand names nothing in the registry, and hands a Font Awesome name it has no twin for to a
 * font the page may not load. The daily watch runs this audit on every site's front door, so a blank slot shows there.
 */
const assert = require('node:assert/strict');
const { auditHtml } = require('../server/review/page-audit');

const page = (head, body) => `<html lang="en"><head><title>T</title><meta name="viewport" content="width=device-width">${head}</head><body><main>${body}</main></body></html>`;
// navbar.js loads ov-glyphs.js from OpenVibeNavbar.init() (its render), as Shared's shell.js and Frame pages start it.
const INIT = '<script>window.addEventListener(\'DOMContentLoaded\', function () { OpenVibeNavbar.init({"service":"design"}); });</script>';
const SHARED = `<script src="/shared/navbar.js?v=cfd1cfab5534" defer></script>${INIT}`;
const blankOf = (html) => auditHtml(html).findings.find((f) => f.id === 'blank-glyphs') || null;

// Names the registry has, "busy", a known brand and the shim's Font Awesome twins draw: no finding.
assert.equal(blankOf(page(SHARED, '<i data-ov-icon="gear"></i><i data-ov-icon="busy"></i><i data-ov-brand="github"></i><i class="fa-solid fa-gear"></i><i class="fa-brands fa-github"></i>')), null);

// A name the registry lacks is blank; the example names the glyph it means when another set's name finds one.
const own = blankOf(page(SHARED, '<button aria-label="Settings"><i data-ov-icon="settings"></i></button><i data-ov-icon=""></i><i data-ov-icon="Gear"></i><i data-ov-brand="no-such-brand"></i>'));
assert.equal(own.severity, 'high');
assert.equal(own.rule, 'icons-draw-without-a-font');
assert.equal(own.rule_url, 'https://openvibe.design/rules#icons-draw-without-a-font');
assert.equal(own.count, 4);
assert.deepEqual(own.examples, ['data-ov-icon="settings": the glyph is "gear"', 'data-ov-icon="": no such glyph', 'data-ov-icon="Gear": the glyph is "gear"']);

// Text of the element's own is its fallback, not a blank.
assert.equal(blankOf(page(SHARED, '<i data-ov-icon="no-such-glyph">Plans</i>')), null);

// With the shim, a Font Awesome name it has no twin for falls to a font the page does not load.
const fa = blankOf(page(SHARED, '<i class="fa-solid fa-zz-not-an-icon"></i><i class="fa-brands fa-zz-not-a-brand"></i><i class="fa-solid fa-gear"></i>'));
assert.equal(fa.count, 2);
assert.match(fa.examples[0], /^fa-zz-not-an-icon: no glyph and no icon font$/);
// The same page with Font Awesome's stylesheet draws them: no finding.
assert.equal(blankOf(page(`${SHARED}<link rel="stylesheet" href="https://cdn.example/font-awesome/6/css/all.min.css">`, '<i class="fa-solid fa-zz-not-an-icon"></i>')), null);

// Without the shim or a font every Font Awesome icon is blank (openvibe.network's home, 2026-11-11); Shared's
// ov-glyphs-fa.css draws the covered names on the glyph font, but not the rest.
const bare = auditHtml(page('', '<i class="fa-solid fa-gear"></i><i class="fa-solid fa-house"></i>'));
assert.equal(bare.findings.find((f) => f.id === 'blank-glyphs').count, 2);
assert.match(bare.findings.find((f) => f.id === 'blank-glyphs').examples[0], /^fa-gear: no icon font; the glyph is "gear"$/);
assert.equal(bare.findings.find((f) => f.id === 'icon-fonts'), undefined, 'one finding for one element: a blank icon is not counted twice');
assert.equal(blankOf(page('<link rel="stylesheet" href="/shared/ov-glyphs-fa.css">', '<i class="fa-solid fa-gear"></i>')), null);
assert.equal(blankOf(page('<link rel="stylesheet" href="/shared/ov-glyphs-fa.css">', '<i class="fa-solid fa-zz-not-an-icon"></i>')).count, 1);

// A template inside an attribute is no element, and the check is listed as run.
assert.equal(blankOf(page(SHARED, '<div data-tpl="<i data-ov-icon=&quot;nope&quot;></i>"></div>')), null);
assert.ok(auditHtml(page('', '')).checked.includes('blank-glyphs'));

// ── The review of 4870e833 (Design #621) ──
const fs = require('node:fs');
const path = require('node:path');
const countOf = (html) => (blankOf(html) || { count: 0 }).count;
const findingIds = (html) => auditHtml(html).findings.map((f) => [f.id, f.count]);

// 1. A known glyph with no renderer that runs draws nothing. ov-glyphs.js (or navbar.js) counts only as a script that
// executes: one in a comment, a <template>, <noscript>, of a data type or nomodule loads nothing. Font Awesome counts only
// as an applied stylesheet, @import or script; a preconnect, a preload for a font, a disabled or alternate sheet do not.
const KNOWN = '<i data-ov-icon="gear"></i><i data-ov-brand="github"></i>';
assert.equal(countOf(page('', KNOWN)), 2, 'no ov-glyphs.js: a known glyph and a known brand are blank');
assert.deepEqual(blankOf(page('', KNOWN)).examples, ['data-ov-icon="gear": ov-glyphs.js is not on the page', 'data-ov-brand="github": ov-glyphs.js is not on the page']);
for (const inert of [`<!-- ${SHARED} -->`, `<template>${SHARED}</template>`, `<noscript>${SHARED}</noscript>`,
    '<script type="text/plain" src="/shared/ov-glyphs.js"></script>', '<script nomodule src="/shared/ov-glyphs.js"></script>',
    '<link rel="preload" as="script" href="/shared/ov-glyphs.js">', '<div data-src=\'<script src="/shared/navbar.js"></script>\'></div>']) {
    assert.equal(countOf(page(inert, KNOWN)), 2, `inert: ${inert}`);
}
for (const live of [SHARED, '<script defer src="/shared/ov-glyphs.js"></script>', '<script src="ov-glyphs.a1b2c3d4.js" type="module"></script>', `<script type="text/javascript" src=/shared/navbar.js></script>${INIT}`]) {
    assert.equal(blankOf(page(live, KNOWN)), null, `runs: ${live}`);
}
const FA_ZZ = '<i class="fa-solid fa-zz-not-an-icon"></i>';
for (const inert of ['<link rel="preconnect" href="https://kit.fontawesome.com">', '<link rel="preload" as="font" href="/fonts/fontawesome/fa-solid-900.woff2">',
    '<link rel="alternate stylesheet" href="/css/font-awesome.min.css">', '<link rel="stylesheet" disabled href="/css/font-awesome.min.css">',
    '<noscript><link rel="stylesheet" href="/css/font-awesome.min.css"></noscript>', '<!-- <link rel="stylesheet" href="/css/font-awesome.min.css"> -->']) {
    assert.equal(countOf(page(SHARED + inert, FA_ZZ)), 1, `no font: ${inert}`);
}
for (const live of ['<script src="https://kit.fontawesome.com/abc123.js" crossorigin="anonymous"></script>', '<style>@import url("/css/fontawesome/all.css");</style>',
    '<link rel="preload" as="style" href="/css/font-awesome.min.css" onload="this.rel=\'stylesheet\'">', '<link rel=stylesheet href=/css/font-awesome.min.css>']) {
    assert.equal(blankOf(page(SHARED + live, FA_ZZ)), null, `font: ${live}`);
}
assert.equal(countOf(page('<!-- <link rel="stylesheet" href="/shared/ov-glyphs-fa.css"> -->', '<i class="fa-solid fa-gear"></i>')), 1, 'a commented ov-glyphs-fa.css draws nothing');
// The same holds for ov-forms.js (navbar.js brings it): a commented navbar.js takes no <select>.
assert.deepEqual(findingIds(page(`<!-- ${SHARED} -->`, '<select><option>A</option></select>')), [['native-controls', 1]]);

// 2. What the element shows of its own is its fallback, wherever it sits inside it: text in a child, an <svg>, an <img>,
// an icon inside that draws. ov-glyphs.js leaves an unknown name's content as it is. Text nobody sees (sr-only, hidden)
// and an empty child are no fallback; neither is text beside the element.
for (const shown of ['<i data-ov-icon="nope"><span>Plans</span></i>', '<i data-ov-icon="nope"><svg viewBox="0 0 24 24"><path d="M0 0h24"/></svg></i>',
    '<span data-ov-brand="no-such-brand"><img src="/logo.png" alt="Logo"></span>', '<i data-ov-icon="nope">\n' + ' '.repeat(120) + 'Plans</i>',
    '<i class="fa-solid fa-zz-not-an-icon"><b>New</b></i>', '<span data-ov-icon="nope"><i data-ov-icon="gear"></i></span>']) {
    assert.equal(blankOf(page(SHARED, shown)), null, `shows: ${shown}`);
}
for (const empty of ['<i data-ov-icon="nope"><span class="sr-only">Plans</span></i>', '<i data-ov-icon="nope"><span hidden>Plans</span></i>',
    '<i data-ov-icon="nope"><span></span></i>', '<i data-ov-icon="nope"></i> Plans', '<i data-ov-icon="nope"><svg hidden></svg></i>']) {
    assert.equal(countOf(page(SHARED, empty)), 1, `blank: ${empty}`);
}
// A Font Awesome brand with text nobody sees: ov-glyphs.js leaves it (it has text), so the slot is blank.
assert.deepEqual(blankOf(page(SHARED, '<i class="fa-brands fa-github"><span class="visually-hidden">GitHub</span></i>')).examples, ['fa-github: its text is hidden, so ov-glyphs.js leaves it; the brand is "github"']);

// 3. Attributes as the browser reads them and the renderer's own selectors: a bare data-ov-icon is "" (blank), a name
// inside another attribute's value is no attribute, entities are decoded, the first of a repeated attribute wins, an
// element with &quot; in a title is still an element. Markup in an attribute value (any quotes), <textarea>, <title>,
// <xmp> and <iframe> is text. ov-glyphs.js reads Font Awesome names on <i> and <span> only, the first name only, and a
// fa-brands element only as a brand.
assert.equal(countOf(page(SHARED, '<i data-ov-icon></i>')), 1, 'a bare data-ov-icon names nothing');
assert.deepEqual(blankOf(page(SHARED, '<i title=\'see data-ov-icon="gear"\' class="fa-solid fa-zz-not-an-icon"></i>')).examples, ['fa-zz-not-an-icon: no glyph and no icon font']);
assert.equal(blankOf(page(SHARED, '<i data-ov-icon="g&#101;ar"></i><i data-ov-icon="&#x67;ear"></i>')), null, 'entities decode to "gear"');
assert.equal(countOf(page(SHARED, '<i data-ov-icon="nope" data-ov-icon="gear"></i>')), 1, 'the first attribute wins');
assert.equal(countOf(page(SHARED, '<i data-ov-icon="nope" title="say &quot;hi&quot;"></i>')), 1);
assert.equal(countOf(page(SHARED, '<i data-ov-icon="nope" title="a > b"></i>')), 1);
for (const inert of ['<div data-tpl=\'<i data-ov-icon="nope"></i>\'></div>', '<div data-tpl="<i data-ov-icon=\'nope\'></i>"></div>',
    '<textarea><i data-ov-icon="nope"></i></textarea>', '<xmp><i data-ov-icon="nope"></i></xmp>', '<iframe><i data-ov-icon="nope"></i></iframe>',
    '<template><template></template><i data-ov-icon="nope"></i></template>']) {
    assert.equal(blankOf(page(SHARED, inert)), null, `inert: ${inert}`);
}
assert.equal(blankOf(`<html lang="en"><head><title><i data-ov-icon="nope"></i></title><meta name="viewport" content="width=device-width">${SHARED}</head><body></body></html>`), null, 'title is text');
assert.deepEqual(blankOf(page(SHARED, '<div class="fa-solid fa-gear"></div><a class="fa fa-house"></a>')).examples,
    ['fa-gear on <div>: ov-glyphs.js draws only <i> and <span>; the glyph is "gear"', 'fa-house on <a>: ov-glyphs.js draws only <i> and <span>; the glyph is "home"']);
assert.equal(blankOf(page(SHARED, '<i class="fa-solid fa-gear fa-zz-not-an-icon"></i>')), null, 'the first name is the one drawn');
assert.equal(countOf(page(SHARED, '<i class="fa-solid fa-zz-not-an-icon fa-gear"></i>')), 1, 'the first name is the one drawn');
assert.equal(countOf(page(SHARED, '<i class="fa-brands fa-gear"></i>')), 1, 'a fa-brands element is drawn only as a brand');
assert.equal(blankOf(page('<link rel="stylesheet" href="/shared/ov-glyphs-fa.css">', '<span class="fa-gear"></span>')).count, 1, 'ov-glyphs-fa.css gives a name alone no font');

// 4. Each icon is counted once, as the element it is: a blank one is not counted again as an icon font or a spinner, and a
// drawn twin of its markup elsewhere is not hidden by it.
assert.deepEqual(findingIds(page('', '<i class="fa-solid fa-gear"></i><i class="fa-solid fa-gear">Gear</i>')), [['blank-glyphs', 1], ['icon-fonts', 1]]);
assert.deepEqual(findingIds(page('', '<i class="fa-solid fa-spinner fa-spin"></i>')), [['blank-glyphs', 1]]);
assert.deepEqual(findingIds(page('<!-- note --><style>p{}</style>', '<!-- a --><i class="fa-solid fa-gear"></i><script>x()</script><i class="fa-solid fa-gear">Gear</i><div class="spinner"></div>')),
    [['blank-glyphs', 1], ['icon-fonts', 1], ['spinners', 1]], 'offsets hold across what the audit strips');

// ── The review of 3754e2e9 (Design #621) ──
// page-audit-blank-glyphs::active-screen-renderer. navbar.js draws icons only once the page starts it
// (OpenVibeNavbar.init, its render loads ov-glyphs.js and ov-forms.js), and not with { glyphs: false }; a stylesheet
// draws on a screen only when its media is the screen's (media="print" is for paper).
const NAVBAR = '<script src="/shared/navbar.js?v=cfd1cfab5534" defer></script>';
for (const inactive of [NAVBAR, `${NAVBAR}<script>OpenVibeNavbar.init({ service: 'design', glyphs: false });</script>`,
    `${NAVBAR}<script type="text/plain">OpenVibeNavbar.init({});</script>`, `${NAVBAR}<!-- ${INIT} -->`, `${NAVBAR}<template>${INIT}</template>`,
    `<script>OpenVibeNavbar.init({});</script>`]) {
    assert.deepEqual(blankOf(page(inactive, KNOWN)).examples, ['data-ov-icon="gear": ov-glyphs.js is not on the page', 'data-ov-brand="github": ov-glyphs.js is not on the page'], `not started: ${inactive}`);
}
assert.equal(blankOf(page(`${NAVBAR}<script>try{OpenVibeNavbar.init({service:"design",forms:false,token:t?decodeURIComponent(t):null})}catch(e){}</script>`, KNOWN)), null, 'started, its forms off');
assert.deepEqual(findingIds(page(NAVBAR, '<select><option>A</option></select>')), [['native-controls', 1]], 'a navbar.js nobody starts takes no <select>');
assert.deepEqual(findingIds(page(`${NAVBAR}<script>OpenVibeNavbar.init({ forms: false });</script>`, '<select><option>A</option></select>')), [['native-controls', 1]]);
assert.deepEqual(findingIds(page(SHARED, '<select><option>A</option></select>')), []);
for (const paper of ['<link rel="stylesheet" media="print" href="/css/font-awesome.min.css">', '<link rel="stylesheet" media="print, speech" href="/css/font-awesome.min.css">',
    '<link rel="stylesheet" media="not screen" href="/css/font-awesome.min.css">', '<link rel="stylesheet" media="only print and (min-width: 10cm)" href="/css/font-awesome.min.css">',
    '<style media="print">@import url("/css/fontawesome/all.css");</style>', '<style>@import url("/css/fontawesome/all.css") print;</style>',
    '<style>@import "/css/fontawesome/all.css" layer(icons) print;</style>', '<link rel="preload" as="style" media="print" href="/css/font-awesome.min.css" onload="this.rel=\'stylesheet\'">']) {
    assert.equal(countOf(page(SHARED + paper, FA_ZZ)), 1, `print only: ${paper}`);
}
assert.equal(countOf(page('<link rel="stylesheet" media="print" href="/shared/ov-glyphs-fa.css">', '<i class="fa-solid fa-gear"></i>')), 1, 'a print-only ov-glyphs-fa.css');
for (const screen of ['<link rel="stylesheet" media="screen" href="/css/font-awesome.min.css">', '<link rel="stylesheet" media="all" href="/css/font-awesome.min.css">',
    '<link rel="stylesheet" media="print, screen" href="/css/font-awesome.min.css">', '<link rel="stylesheet" media="(min-width: 600px)" href="/css/font-awesome.min.css">',
    '<link rel="stylesheet" media="not print" href="/css/font-awesome.min.css">', '<link rel="stylesheet" media="print" onload="this.media=\'all\'" href="/css/font-awesome.min.css">',
    '<style>@import url("/css/fontawesome/all.css") screen and (min-width: 1px);</style>', '<style>@import url("/css/fontawesome/all.css") layer(icons);</style>']) {
    assert.equal(blankOf(page(SHARED + screen, FA_ZZ)), null, `on screen: ${screen}`);
}

// page-audit-blank-glyphs::painted-fallback-and-siblings. A fallback counts only when it paints: an <svg> with a
// <title> alone, a path with no d, or only <defs> paints nothing, nor does an <img> with nothing to show. The markup is
// read as the browser builds it: the next <li>, <p>, <dt>/<dd>, <button> or cell closes an open one, so what follows is
// not inside the icon; an end tag with a block between is ignored, so a valid fallback stays inside; an icon inside one
// ov-glyphs.js draws is replaced, not blank; an icon's own inline SVG paints.
for (const unpainted of ['<i data-ov-icon="nope"><svg viewBox="0 0 24 24"><title>Plans</title></svg></i>', '<i data-ov-icon="nope"><svg><desc>Plans</desc><defs><path d="M0 0h24"/></defs></svg></i>',
    '<i data-ov-icon="nope"><svg viewBox="0 0 24 24"><path/></svg></i>', '<i data-ov-icon="nope"><svg><path d="M0 0h24" display="none"/></svg></i>', '<i data-ov-icon="nope"><svg><symbol id="s"><rect width="9" height="9"/></symbol></svg></i>',
    '<i data-ov-icon="nope"><img></i>', '<i data-ov-icon="nope"><input type="hidden" name="x"></i>', '<i data-ov-icon="nope"><picture><source srcset="/a.webp"></picture></i>',
    '<span data-ov-icon="nope"><svg viewBox="0 0 24 24"/></span><b>Plans</b>']) {
    assert.equal(countOf(page(SHARED, unpainted)), 1, `paints nothing: ${unpainted}`);
}
// A basic shape's geometry defaults to 0: bare, zero, one-sided or zero-length shapes paint nothing, nor does a
// size the inline style takes back to 0.
for (const shape of ['<rect/>', '<rect width="9"/>', '<rect height="9"/>', '<rect width="0" height="9"/>', '<rect width="9" height="-1"/>', '<rect width="auto" height="9"/>',
    '<rect width="9" height="9" style="height: 0"/>', '<circle/>', '<circle cx="12" cy="12"/>', '<circle r="0"/>', '<circle r="4" style="r:0px"/>',
    '<ellipse/>', '<ellipse rx="4" ry="0"/>', '<ellipse rx="0"/>', '<line/>', '<line x1="3" y1="3" x2="3" y2="3" stroke="currentColor"/>', '<line x1="4" x2="4"/>']) {
    assert.equal(countOf(page(SHARED, `<i data-ov-icon="nope"><svg viewBox="0 0 24 24">${shape}</svg></i>`)), 1, `a shape of no size: ${shape}`);
}
for (const shape of ['<rect width="9" height="9"/>', '<rect width="50%" height="1em"/>', '<rect style="width: 9px; height: 9px"/>', '<rect width="0" height="9" style="width:calc(1px + 1%)"/>',
    '<rect width="9" height="9" style="height:-2px"/>', '<circle r="4"/>', '<circle style="r: 4px"/>', '<ellipse rx="4" ry="2"/>', '<ellipse rx="4"/>', '<ellipse style="ry:3"/>',
    '<line x2="24"/>', '<line x1="1" y1="1" x2="1" y2="9"/>', '<line x1="3" y1="3" x2="3" y2="3" stroke-linecap="round"/>', '<line style="stroke-linecap: square"/>']) {
    assert.equal(blankOf(page(SHARED, `<i data-ov-icon="nope"><svg viewBox="0 0 24 24">${shape}</svg></i>`)), null, `a sized shape paints: ${shape}`);
}
// A zero-length line's cap is read as CSS cascades it (headless Chrome's getComputedStyle agrees with each case): the
// style's last valid declaration, an !important one first, over the attribute; an invalid one is dropped; "initial" is
// butt; with none, or "inherit", the parent's. Its endpoints are attributes only: Blink has no x1..y2 property
// (CSS.supports('x2', '1px') is false) and style="x2:…" leaves the line where its attributes put it.
for (const shape of ['<line style="stroke-linecap:round;stroke-linecap:butt"/>', '<line stroke-linecap="round" style="stroke-linecap: butt"/>',
    '<line stroke-linecap="round" style="stroke-linecap:initial"/>', '<g stroke-linecap="round"><line style="stroke-linecap:butt"/></g>',
    '<g style="stroke-linecap:round"><line stroke-linecap="butt"/></g>', '<line style="stroke-linecap:round !important;stroke-linecap:butt !important"/>', '<line style="x2:24"/>']) {
    assert.equal(countOf(page(SHARED, `<i data-ov-icon="nope"><svg viewBox="0 0 24 24">${shape}</svg></i>`)), 1, `a dot without a cap: ${shape}`);
}
for (const shape of ['<line style="stroke-linecap:butt;stroke-linecap:round"/>', '<line style="stroke-linecap:round;stroke-linecap:bogus"/>',
    '<line style="stroke-linecap:round !important;stroke-linecap:butt"/>', '<line style="stroke-linecap: ROUND"/>', '<g stroke-linecap="square"><line/></g>',
    '<g style="stroke-linecap:round"><g><line stroke-linecap="inherit"/></g></g>', '<g stroke-linecap="round"><line stroke-linecap="bogus"/></g>',
    '<line x2="24" style="x2:0"/>']) {
    assert.equal(blankOf(page(SHARED, `<i data-ov-icon="nope"><svg viewBox="0 0 24 24">${shape}</svg></i>`)), null, `a dot with a cap, or a line: ${shape}`);
}
for (const root of ['<svg viewBox="0 0 24 24" stroke-linecap="round">', '<svg viewBox="0 0 24 24" style="stroke-linecap: square">']) {
    assert.equal(blankOf(page(SHARED, `<i data-ov-icon="nope">${root}<line x1="3" y1="3" x2="3" y2="3"/></svg></i>`)), null, `the svg's cap is inherited: ${root}`);
}
// The review of ba6cff08: the dot did not read the page's CSS. A zero-length line's cap, and a shape's size (its twin),
// come from the cascade over the style attribute, the page's <style> sheets and the presentation attribute, as Blink
// computes them (headless Chrome's getComputedStyle and getBBox agree with every case here): a sheet's rule over the
// attribute, the style attribute over a rule, !important first, specificity and order, print media and a sheet of
// another type left out, comments as nothing, var() followed, "initial" the initial value. Where the audit cannot
// settle the rule (@supports, @layer, nesting, a size query, :not()) the shape counts as drawn.
const DOT_BLANK = [
    ['<style>line{stroke-linecap:butt}</style>', '<line stroke-linecap="round"/>'],
    ['<style>#d{stroke-linecap:butt} line{stroke-linecap:round}</style>', '<line id="d"/>'],
    ['<style media="print">line{stroke-linecap:round}</style>', '<line/>'],
    ['<style>@media print{line{stroke-linecap:round}}</style>', '<line/>'],
    ['<style type="text/plain">line{stroke-linecap:round}</style>', '<line/>'],
    ['<style>.y line{stroke-linecap:round}</style>', '<g class="x"><line/></g>'],
    ['<style>svg>line{stroke-linecap:round}</style>', '<g><line/></g>'],
    ['', '<g stroke-linecap="round"><line stroke-linecap="initial"/></g>'],
    ['', '<line stroke-linecap="round" style="stroke-linecap:var(--nope)"/>'],
    ['<style>line{stroke-linecap:round!important}</style>', '<line style="stroke-linecap:butt!important"/>'],
    ['', '<line style="stroke-linecap:round;stroke-lineca\\70:butt"/>'],
    ['<style>line{stroke-linecap:initial}</style>', '<g stroke-linecap="round"><line/></g>'],
    ['<style>circle{r:0}</style>', '<circle cx="5" cy="5" r="4"/>'],
    ['<style>circle{r:0!important}</style>', '<circle cx="5" cy="5" style="r:4px"/>'],
    ['<style>rect{width:0}</style>', '<rect width="9" height="9"/>'],
];
for (const [head, shape] of DOT_BLANK) {
    assert.equal(countOf(page(SHARED + head, `<i data-ov-icon="nope"><svg viewBox="0 0 24 24">${shape}</svg></i>`)), 1, `draws nothing: ${head}${shape}`);
}
const DOT_DRAWN = [
    ['<style>line{stroke-linecap:round}</style>', '<line/>'],
    ['<style>.ic{stroke-linecap:round}</style>', '<g class="ic"><line/></g>'],
    ['<style>svg{stroke-linecap:round}</style>', '<line/>'],
    ['', '<line style="/* c */ stroke-linecap:round"/>'],
    ['', '<line style="stroke-linecap:/*x*/round"/>'],
    ['', '<line stroke-linecap="round" style="/*;stroke-linecap:butt*/"/>'],
    ['', '<g style="--c:round"><line style="stroke-linecap:var(--c)"/></g>'],
    ['<style>:root{--c:round}</style>', '<line style="stroke-linecap:var(--c)"/>'],
    ['', '<line style="stroke-linecap:var(--c, round)"/>'],
    ['<style>:root{--c:round}</style>', '<line stroke-linecap="var(--c)"/>'],
    ['<style>line{stroke-linecap:butt}</style>', '<line style="stroke-linecap:round"/>'],
    ['<style>line{stroke-linecap:round!important}</style>', '<line style="stroke-linecap:butt"/>'],
    ['<style>line{stroke-linecap:butt} line{stroke-linecap:round}</style>', '<line/>'],
    ['<style>@media screen{line{stroke-linecap:round}}</style>', '<line/>'],
    ['', '<style>line{stroke-linecap:round}</style><line/>'],
    ['<style>[data-dot]{stroke-linecap:round}</style>', '<line data-dot=""/>'],
    ['<style>/* line{stroke-linecap:butt} */line{stroke-linecap:round}</style>', '<line/>'],
    ['<style>.a\\:b line{stroke-linecap:round}</style>', '<g class="a:b"><line/></g>'],
    ['<style>LINE{stroke-linecap:round}</style>', '<line/>'],
    ['<style type="TEXT/CSS">line{stroke-linecap:round}</style>', '<line/>'],
    ['<style>@supports (display:grid){line{stroke-linecap:round}}</style>', '<line/>'],
    ['<style>@layer a{line{stroke-linecap:round}}</style>', '<line stroke-linecap="butt"/>'],
    ['<style>svg{& line{stroke-linecap:round}}</style>', '<line/>'],
    ['<style>@media (min-width:1px){line{stroke-linecap:round}}</style>', '<line/>'],
    ['<style>line:not(.x){stroke-linecap:round}</style>', '<line/>'],
    ['<style>rect{width:9px;height:9px}</style>', '<rect/>'],
    ['', '<rect style="/*c*/width:9px;height:9px"/>'],
    ['<style>:root{--w:9px}</style>', '<rect style="width:var(--w);height:var(--w)"/>'],
    ['<style>circle{r:0}</style>', '<circle cx="5" cy="5" r="4" style="r:4px"/>'],
    ['<style>g{r:4px}</style>', '<g><circle cx="5" cy="5" style="r:inherit"/></g>'],
    ['<style>ellipse{rx:4px}</style>', '<ellipse cx="5" cy="5"/>'],
];
for (const [head, shape] of DOT_DRAWN) {
    assert.equal(blankOf(page(SHARED + head, `<i data-ov-icon="nope"><svg viewBox="0 0 24 24">${shape}</svg></i>`)), null, `draws: ${head}${shape}`);
}
// The same reading decides which <style> imports Font Awesome: a sheet of another type imports nothing.
assert.equal(countOf(page(`${SHARED}<style type="text/plain">@import url("/css/fontawesome/all.css");</style>`, FA_ZZ)), 1);
for (const painted of ['<i data-ov-icon="nope"><svg viewBox="0 0 24 24"><title>Plans</title><path d="M0 0h24"/></svg></i>', '<i data-ov-icon="nope"><svg><g><circle cx="12" cy="12" r="4"/></g></svg></i>',
    '<i data-ov-icon="nope"><svg><use href="#plans"/></svg></i>', '<i data-ov-icon="nope"><svg><text x="0" y="12">Plans</text></svg></i>', '<i data-ov-icon="nope"><img alt="Plans"></i>']) {
    assert.equal(blankOf(page(SHARED, painted)), null, `paints: ${painted}`);
}
for (const closed of ['<ul><li><i data-ov-icon="nope"><li>Plans</li></ul>', '<p><span data-ov-icon="nope"><p>Plans</p>', '<button data-ov-icon="nope"><button>Plans</button>',
    '<dl><dt><span data-ov-icon="nope"><dd>Plans</dd></dl>', '<table><tr><td><span data-ov-icon="nope"><td>Plans</td></tr></table>', '<p><span data-ov-icon="nope"><div>Plans</div>']) {
    assert.equal(countOf(page(SHARED, closed)), 1, `closed before its sibling: ${closed}`);
}
assert.equal(countOf(page(SHARED, '<span data-ov-icon="nope"><svg><rect width="9" height="9"/></svg><svg></span>')), 0, 'a painted child stays inside');
assert.equal(countOf(page(SHARED, '<span data-ov-icon="nope"><svg><rect/></svg><svg></span>')), 1, 'a bare rect inside paints nothing');
for (const valid of ['<span data-ov-icon="nope"><div></span>Plans</div></span>', '<span data-ov-icon="gear"><i data-ov-icon="nope"></i></span>',
    '<svg class="svg-inline--fa fa-gear" viewBox="0 0 512 512" aria-hidden="true"><path d="M0 0h512v512z"/></svg>', '<i data-ov-icon="nope"><b>New</b></i> <p>Next</p>']) {
    assert.equal(blankOf(page(SHARED, valid)), null, `rendered: ${valid}`);
}

// The renderer's selectors and classes, held to the installed openvibe-shared: a release that changes them fails here.
const { MOD, SHIM_TAGS, FA_CSS_BASE } = require('../server/review/blank-glyphs');
const shared = path.join(path.dirname(require.resolve('openvibe-shared/glyphs')));
const shim = fs.readFileSync(path.join(shared, 'ov-glyphs.js'), 'utf8');
assert.equal(/const MOD = (\/.*\/);/.exec(shim)[1], String(MOD));
assert.equal(/const SEL = '([^']*)'/.exec(shim)[1], `[data-ov-icon],[data-ov-brand],${[...SHIM_TAGS].map((t) => `${t}[class*="fa-"]`).join(',')}`);
const faCss = fs.readFileSync(path.join(shared, 'ov-glyphs-fa.css'), 'utf8');
assert.deepEqual(/\n(\.fa,[^{]*)\{display:inline-block;font-family:'OV Glyphs'/.exec(faCss)[1].split(',').map((c) => c.slice(1)), FA_CSS_BASE);
const glyphsMod = require('openvibe-shared/glyphs');
assert.deepEqual([...faCss.matchAll(/\n\.fa-([a-z0-9-]+)::before/g)].map((m) => m[1]).filter((n) => !glyphsMod.fromFa(n)), [], 'every name ov-glyphs-fa.css draws has a glyph twin');

// The review of d8d9b30f: anyone can have the audit read a page of theirs (the MCP tool needs no sign-in), up to the
// guarded reader's cap, and it runs on the event loop. A page nested deep threw RangeError (the tool answered 500, the
// watch kept ok: false), and pages under the cap held the loop for minutes: every open element walked for each tag,
// each icon's question asked again for every icon around it, each tag's offset mapped through every cut comment.
// Now the tree nests no deeper than Blink's 512 (deeper ones go in beside each other), each answer is worked out once
// and an offset is found by binary search. The budget is ten times what these take here; the old code took 12 s to
// 4 minutes, or threw.
{
    const { MAX_BYTES } = require('../server/create/egress');
    const fill = (unit, tail = '') => unit.repeat(Math.floor((MAX_BYTES - tail.length - 200) / unit.length)) + tail;
    const BUDGET_MS = 4000;
    const timed = (name, html) => {
        const t = process.hrtime.bigint();
        const a = auditHtml(html);
        const ms = Number(process.hrtime.bigint() - t) / 1e6;
        assert.ok(ms < BUDGET_MS, `${name}: ${Math.round(ms)} ms`);
        return a.findings.find((f) => f.id === 'blank-glyphs') || null;
    };
    // Past the depth limit an icon is still read, and still blank.
    assert.equal(timed('nested spans', fill('<span>', '<i data-ov-icon="nope"></i>')).count, 1);
    assert.equal(timed('nested divs', fill('<div>', '<i data-ov-icon="nope"></i>')).count, 1);
    assert.equal(timed('nested paragraphs and divs', fill('<p><div>', '<i data-ov-icon="nope"></i>')).count, 1);
    // Icons inside icons: every one is counted, none twice.
    const icons = fill('<span class="fa-nope">');
    assert.equal(timed('nested icons', icons).count, icons.length / '<span class="fa-nope">'.length);
    // Headings and table parts at the depth limit, and many comments before many tags.
    assert.equal(timed('terms and headings', fill('<dt><h1>')), null);
    assert.equal(timed('stray cells', fill('</td><g><tr>')), null);
    assert.equal(timed('comments then links', '<!---->'.repeat(21000) + '<link>'.repeat(60000)), null);
    // The page's CSS against its shapes: every rule tried on every dot, a token sheet followed through var(), universal
    // rules, many width rules for many rects. Past the cascade's budget a shape counts as drawn.
    const half = (unit) => unit.repeat(Math.floor((MAX_BYTES / 2 - 200) / unit.length));
    const DOT = '<i data-ov-icon="nope"><svg><line/></svg></i>';
    assert.equal(timed('cap rules and dots', `<style>${half('line{stroke-linecap:round}')}</style>${half(DOT)}`), null);
    timed('butt rules and dots', `<style>${half('line{stroke-linecap:butt}')}</style>${half(DOT)}`);
    timed('universal rules', `<style>${half('*{stroke-linecap:butt}')}</style>${half(DOT)}`);
    timed('descendant rules, deep', `<style>${half('a b c d e f g h line{stroke-linecap:butt}')}</style>${'<span>'.repeat(3000)}${half(DOT)}`);
    assert.equal(timed('a token followed through var()', `<style>:root{${half('--c:round;')}}</style>${half('<i data-ov-icon="nope"><svg><line style="stroke-linecap:var(--c)"/></svg></i>')}`), null);
    timed('width rules and rects', `<style>${half('.w{width:1px}')}</style>${half('<i data-ov-icon="nope"><svg><rect class="w"/></svg></i>')}`);
    timed('nested at-rules', `<style>${half('@media screen{')}</style>${half(DOT)}`);
    // Past the limit, as in Chrome, an element holds nothing: what it would hold goes in beside it. So text there is no
    // icon's fallback, an end tag closes the element it names there, and a drawn icon there is still drawn.
    const deep = '<div>'.repeat(600);
    assert.equal(blankOf(page(SHARED, `${deep}<span data-ov-icon="nope">Plans</span>`)).count, 1);
    assert.equal(blankOf(page(SHARED, `${deep}<div><span data-ov-icon="nope"></span></div>Plans<i data-ov-icon="gear"></i>`)).count, 1);
    assert.equal(blankOf(page(SHARED, `${deep}<i data-ov-icon="gear"></i><span data-ov-brand="github"></span>`)), null);
}

console.log('page audit: blank glyphs ok');
