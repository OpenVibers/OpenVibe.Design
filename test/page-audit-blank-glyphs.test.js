'use strict';
/**
 * The page audit finds icons that draw nothing (plan 148): Shared's ov-glyphs.js leaves an element empty when its
 * data-ov-icon or data-ov-brand names nothing in the registry, and hands a Font Awesome name it has no twin for to a
 * font the page may not load. The daily watch runs this audit on every site's front door, so a blank slot shows there.
 */
const assert = require('node:assert/strict');
const { auditHtml } = require('../server/review/page-audit');

const page = (head, body) => `<html lang="en"><head><title>T</title><meta name="viewport" content="width=device-width">${head}</head><body><main>${body}</main></body></html>`;
const SHARED = '<script src="/shared/navbar.js?v=cfd1cfab5534"></script>';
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

console.log('page audit: blank glyphs ok');
