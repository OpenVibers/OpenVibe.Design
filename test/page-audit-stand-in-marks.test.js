'use strict';
/**
 * The page audit's stand-in-marks (plan 148, rule two-icon-sets): a product shown by the bare "V" its mark name falls
 * back to, or by a plain circle/square/box glyph on a link to a product with its own glyph, is found on the front
 * door; a real mark, the network's own "V", a product whose own glyph is the box, and a status dot after the name are
 * not. The fixtures are Shared's own server markup (ov-icons appHtml), so the check reads what sites render.
 *   node test/page-audit-stand-in-marks.test.js
 */
const assert = require('assert/strict');
const icons = require('openvibe-shared/icons');
const { auditHtml } = require('../server/review/page-audit');
const { standInMarks, productOf } = require('../server/review/stand-in-marks');

const PAGE = (body) => `<!doctype html><html lang="en"><head><title>Home</title><meta name="viewport" content="width=device-width"></head><body><main><h1>Every place</h1>${body}</main></body></html>`;
const found = (body) => auditHtml(PAGE(body)).findings.find((f) => f.id === 'stand-in-marks') || null;
const tile = (name, label) => `<a href="https://openvibe.${name}/">${icons.appHtml(name, { size: 56 })}<span>${label}</span></a>`;

let n = 0;
const check = (name, fn) => { fn(); n += 1; console.log(`  ✓ ${name}`); };

check('a product grid of real marks is no finding, and the check is listed', () => {
    const a = auditHtml(PAGE(['live', 'chat', 'quest', 'design', 'network', 'space'].map((s) => tile(s, s)).join('')));
    assert.ok(a.checked.includes('stand-in-marks'));
    assert.equal(a.findings.find((f) => f.id === 'stand-in-marks'), undefined);
});

check('a tile whose name has no mark draws the bare "V": found once, not again for its inner mark', () => {
    const f = found(tile('live', 'Live') + tile('nebula', 'Nebula'));
    assert.ok(f, 'the stand-in is found');
    assert.deepEqual([f.rule, f.severity, f.count, f.rule_url], ['two-icon-sets', 'medium', 1, 'https://openvibe.design/rules#two-icon-sets']);
    assert.match(f.examples[0], /data-icon="nebula" draws the bare "V": no product mark/);
});

check('a glyph name written as a mark says which glyph to write', () => {
    // As a page on a Shared before 4.588.0 drew it: the ring set resolved "wrench" to the fallback and drew the "V".
    const f = found(`<span class="ov-icon" data-icon="wrench" data-ovi="ov"></span><span class="ov-appicon" data-icon="fa-heart-x"></span>`);
    assert.equal(f.count, 2);
    assert.match(f.examples[0], /"wrench" is a glyph, so data-ov-icon="wrench"/);
});

check('a glyph name the ring set draws as its own glyph (Shared 4.588.0) is no stand-in; a Font Awesome name still is', () => {
    assert.equal(icons.resolve('wrench'), 'wrench');
    assert.equal(found(`<span class="ov-icon" data-icon="wrench"></span>${icons.appHtml('wrench')}`), null);
    const f = found(`<span class="ov-icon" data-icon="crosshairs"></span>`);
    assert.equal(f.count, 1);
    assert.match(f.examples[0], /"crosshairs" is a glyph, so data-ov-icon="/);
});

check('a product\'s glyph-form name in a mark (openvibe.network\'s home, 12-22) says the mark\'s own name', () => {
    // As Network's home drew it: the server resolved "ov:tools" to the fallback and drew the "V".
    const f = found(`<a href="https://openvibe.tools/"><span class="ov-icon" data-icon="ov:tools" data-ovi="${icons.resolve('ov:tools')}">${icons.svg('ov:tools')}</span><span><b>Tools</b></span></a>`);
    assert.equal(f.count, 1);
    assert.match(f.examples[0], /data-icon="ov:tools" draws the bare "V": the mark is data-icon="tools"/);
});

check('the network\'s own mark and a mark the page itself drew are not stand-ins', () => {
    assert.equal(found(`<span class="ov-icon" data-icon="ov"></span>${icons.appHtml('ov')}<span class="ov-icon"></span>`), null);
    // A page on a newer Shared resolved a mark Design's pin does not know: what the page drew wins.
    assert.equal(found(`<span class="ov-icon" data-icon="nebula" data-ovi="nebula"></span>`), null);
    assert.equal(found(`<span class="ov-appicon" data-icon="nebula"><span class="ov-icon" data-icon="nebula" data-ovi="nebula"></span></span>`), null);
    // And the other way: the page drew the "V" for a name this pin knows.
    assert.equal(found(`<span class="ov-icon" data-icon="live" data-ovi="ov"></span>`).count, 1);
});

check('a product link that leads with a plain shape is found; its own glyph is not', () => {
    const f = found('<a href="https://openvibe.chat/"><i data-ov-icon="circle"></i>Chat</a>'
        + '<a href="https://www.OpenVibe.Quest/play"><i class="fa-solid fa-square" aria-hidden="true"></i>Quest</a>'
        + '<a href="https://openvibe.space/"><i data-ov-icon="cubes"></i>Space</a>');
    assert.equal(f.count, 2, 'Chat and Quest; Space\'s own glyph is the cubes');
    assert.match(f.examples[0], /openvibe\.chat leads with a plain "circle"/);
});

check('a status dot after the name, a link elsewhere and markup in a template or attribute are not marks', () => {
    assert.equal(found('<a href="https://openvibe.live/"><i data-ov-icon="live"></i>Live <i data-ov-icon="circle"></i></a>'
        + '<a href="https://example.com/"><i data-ov-icon="circle"></i>Elsewhere</a>'
        + '<a href="/settings"><i data-ov-icon="square"></i>Settings</a>'
        + '<template><span class="ov-icon" data-icon="nebula"></span></template>'
        + '<script>document.body.innerHTML = \'<span class="ov-icon" data-icon="nebula"></span>\';</script>'
        + '<div data-tpl="<span class=&quot;ov-icon&quot; data-icon=&quot;nebula&quot;></span>"></div>'), null);
});

check('the product a link goes to', () => {
    assert.deepEqual(['https://openvibe.live/', '//openvibe.chat', 'https://www.openvibe.network:443/x', 'https://openvibe.live.example/', 'https://evilopenvibe.live/', '/live', null]
        .map(productOf), ['live', 'chat', 'network', null, null, null, null]);
    assert.deepEqual(standInMarks('').length, 0);
});

console.log(`page audit stand-in marks: ${n} checks`);
