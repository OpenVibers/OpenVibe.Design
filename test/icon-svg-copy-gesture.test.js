'use strict';
// The public glyph page's Copy button, with a synthetic clipboard and held, local-only SVG data.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const source = fs.readFileSync(path.join(__dirname, '../public/js/icon.js'), 'utf8');
const start = source.indexOf("    // Keep each button's feedback independent");
assert.ok(start >= 0);
const block = source.slice(start, source.indexOf('\n})();', start));
const SVG = '<svg xmlns="http://www.w3.org/2000/svg"><path d="M0 0"/></svg>';
const tick = () => new Promise(setImmediate);

function fixture({ item = true, deny = false, httpError = false, clipboardPresent = true } = {}) {
    const requests = [], writes = [], timers = new Map();
    let click, active = false, serial = 0;
    const copy = { hidden: true, textContent: 'Copy the SVG', dataset: { gpCopy: '/icons/example.svg' }, setAttribute() {}, addEventListener(type, fn) { assert.equal(type, 'click'); click = fn; } };
    const clipboard = clipboardPresent ? {
        writeText: async text => { writes.push({ active, text }); if (deny) throw new Error('not allowed'); },
        ...(item ? { write: async items => {
            const row = { active, text: null };
            writes.push(row);
            if (!active || deny) throw new Error('not allowed');
            const blob = await items[0].data['text/plain'];
            assert.equal(blob.type, 'text/plain');
            row.text = await blob.text();
        } } : {}),
    } : undefined;
    const sandbox = { $: selector => (selector === '[data-gp-copy]' ? copy : null), navigator: { clipboard }, Blob,
        ClipboardItem: item ? class { constructor(data) { this.data = data; } } : undefined,
        fetch(url) { assert.equal(url, '/icons/example.svg'); return new Promise(resolve => requests.push(() => resolve({ ok: !httpError, text: async () => SVG }))); },
        setTimeout(fn, delay) { assert.equal(delay, 1400); timers.set(++serial, fn); return serial; },
        clearTimeout(id) { timers.delete(id); },
    };
    vm.runInNewContext(block, sandbox);
    return { copy, requests, writes, timers, click: () => { active = true; try { return click?.(); } finally { active = false; } } };
}

(async () => {
    const held = fixture();
    assert.equal(held.copy.hidden, false);
    const pending = held.click();
    assert.equal(held.writes.length, 1, 'ClipboardItem write is called during the click, before held SVG fetch settles');
    assert.equal(held.writes[0].active, true);
    assert.equal(held.copy.textContent, 'Copy the SVG', 'not copied before the data arrives');
    held.requests[0](); await pending; await tick();
    assert.equal(held.writes[0].text, SVG);
    assert.equal(held.copy.textContent, 'Copied');
    [...held.timers.values()][0](); assert.equal(held.copy.textContent, 'Copy the SVG');

    const legacy = fixture({ item: false });
    const old = legacy.click(); assert.equal(legacy.writes.length, 0);
    legacy.requests[0](); await old; await tick();
    assert.equal(legacy.writes[0].text, SVG); assert.equal(legacy.copy.textContent, 'Copied');

    const denied = fixture({ deny: true });
    const refusal = denied.click(); denied.requests[0](); await refusal; await tick();
    assert.equal(denied.writes.length, 1, 'no second write after refusal');
    assert.equal(denied.copy.textContent, 'Copy failed');
    const failed = fixture({ httpError: true });
    const response = failed.click(); failed.requests[0](); await response; await tick();
    assert.equal(failed.copy.textContent, 'Copy failed');
    assert.equal(failed.writes[0].text, null, 'an HTTP error is not copied');
    const absent = fixture({ clipboardPresent: false });
    assert.equal(absent.copy.hidden, true); assert.equal(absent.requests.length, 0);

    const two = fixture();
    const first = two.click(), second = two.click();
    two.requests[1](); await second; await tick();
    assert.equal(two.copy.textContent, 'Copied'); assert.equal(two.timers.size, 1);
    two.requests[0](); await first; await tick();
    assert.equal(two.timers.size, 1, 'a late result from an earlier click does not replace the reset');
    console.log('icon-svg-copy-gesture: ok');
})().catch(err => { console.error(err); process.exitCode = 1; });
