'use strict';
// /components/inputs in a real Chrome (rule inputs-are-ours, 2027-01-02): at 390 on a touch phone and at 1280, in a dark
// and a light theme: nothing sticks out sideways; every box, ring and switch stands level with the first line of its words
// within 0.6 px, however many lines follow; each row's fields are as tall as each other and stand on one line; on a phone
// every target is 44 px; the maker draws what it shows as HTML; "Show it in" paints the tab light and dark.
const assert = require('node:assert/strict');
const browser = require('openvibe-shared/browser-harness');
const { boot } = require('./helpers/boot');

if (process.env.OV_SKIP_BROWSER === '1' || !browser.findChrome()) { console.log('inputs-page-chrome: skipped (no Chrome)'); process.exit(0); }

const MEASURE = `JSON.stringify((() => {
    const out = { wide: document.documentElement.scrollWidth - innerWidth, level: [], rows: [], small: [], focus: [] };
    for (const e of document.querySelectorAll('.in-cell label > input:is([type=checkbox], [type=radio])')) {
        const r = e.getBoundingClientRect(), words = document.createRange();
        words.selectNodeContents(e.parentElement);
        const first = [...words.getClientRects()].find((x) => x.left >= r.right && x.width > 0);
        const cs = getComputedStyle(e.parentElement), line = e.parentElement.getBoundingClientRect().top + parseFloat(cs.paddingTop) + parseFloat(cs.lineHeight) / 2;
        out.level.push({ at: e.id || e.name, off: (r.top + r.height / 2) - (first.top + first.height / 2), line: (r.top + r.height / 2) - line });
        const l = e.parentElement.getBoundingClientRect();
        if (l.height < 44) out.small.push(e.id || e.name);
    }
    for (const k of document.querySelectorAll('.in-kind')) {
        const boxes = [...k.querySelectorAll('.in-cell .ov-sel, .in-cell .ov-field > input:not([type=range], [type=file], [type=color]), .in-cell textarea')].map((e) => e.getBoundingClientRect());
        if (!boxes.length) continue;
        const lines = {};
        for (const b of boxes) (lines[Math.round(b.top / 30)] = lines[Math.round(b.top / 30)] || []).push(b);
        for (const line of Object.values(lines)) out.rows.push({ at: k.id, tops: line.map((b) => +b.top.toFixed(1)), heights: line.map((b) => +b.height.toFixed(1)) });
        for (const b of boxes) if (b.height < 44) out.small.push(k.id);
    }
    // "Show it in": each theme is a target too.
    for (const e of document.querySelectorAll('.in-look .ovk-seg label')) {
        const r = e.getBoundingClientRect();
        if (r.height < 44 || r.width < 44) out.small.push('look ' + e.querySelector('input').value + ' ' + Math.round(r.width) + 'x' + Math.round(r.height));
    }
    // The Focus cell is drawn in focus without a Tab: its control does not look like the Filled one.
    const sig = (cell) => {
        const c = cell.querySelector('.ov-sel, .ovcp-field') || cell.querySelector('[role=radiogroup] > label:first-of-type > input') || cell.querySelector('input, textarea');
        const s = getComputedStyle(c), pseudo = c.type === 'range' ? '::-webkit-slider-thumb' : c.type === 'file' ? '::file-selector-button' : null;
        return [s.outlineStyle, s.outlineWidth, s.outlineColor, s.boxShadow, s.borderColor, pseudo ? getComputedStyle(c, pseudo).boxShadow : ''].join('|');
    };
    for (const k of document.querySelectorAll('.in-kind')) {
        const focus = k.querySelector('.in-cell[data-in-state=focus]:not(.in-none)'), filled = k.querySelector('.in-cell[data-in-state=filled]:not(.in-none)');
        if (!focus) continue;
        const c = focus.querySelector('.ov-sel, .ovcp-field') || focus.querySelector('[role=radiogroup] > label:first-of-type > input') || focus.querySelector('input, textarea');
        const s = getComputedStyle(c);
        out.focus.push({ at: k.id, ring: s.outlineStyle !== 'none' || s.boxShadow !== 'none' || (c.type === 'range' && getComputedStyle(c, '::-webkit-slider-thumb').boxShadow.includes('6px')), same: filled ? sig(focus) === sig(filled) : false });
    }
    return out;
})())`;

(async () => {
    const app = await boot();
    const chrome = await browser.launch({});
    try {
        for (const width of [390, 1280]) for (const theme of ['vibe', 'daylight']) {
            const say = `${width} ${theme}`;
            const page = await browser.openPage(chrome, await chrome.newContext(), { width, height: 900 });
            await page.send('Emulation.setDeviceMetricsOverride', { width, height: 900, deviceScaleFactor: 2, mobile: width < 700 });
            if (width < 700) await page.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 1 });
            await page.goto(`${app.base}/components/inputs?ov-try=${theme}`);
            await browser.eventually(async () => assert.ok(await page.evaluate("document.querySelectorAll('.in-cell .ov-sel').length >= 12"), 'the selects are ours'), { timeout: 10000 });
            await page.evaluate('document.fonts.ready.then(() => true)');
            const m = JSON.parse(await page.evaluate(MEASURE));
            assert.ok(m.wide <= 0, `${say}: nothing sticks out sideways (${m.wide} px)`);
            assert.ok(m.level.length >= 24, `${say}: boxes and rings measured`);
            for (const l of m.level) {
                assert.ok(Math.abs(l.off) <= 0.6, `${say}: ${l.at} level with its first words (${l.off.toFixed(2)} px)`);
                assert.ok(Math.abs(l.line) <= 0.6, `${say}: ${l.at} in the middle of its first line (${l.line.toFixed(2)} px)`);
            }
            for (const r of m.rows) {
                assert.ok(Math.max(...r.tops) - Math.min(...r.tops) <= 0.6, `${say}: ${r.at} stands on one line ${r.tops}`);
                assert.ok(Math.max(...r.heights) - Math.min(...r.heights) <= 0.6, `${say}: ${r.at} as tall as its neighbours ${r.heights}`);
            }
            if (width < 700) assert.deepEqual(m.small, [], `${say}: 44 px targets`);
            assert.ok(m.focus.length >= 10, `${say}: focus cells measured`);
            for (const f of m.focus) assert.ok(f.ring && !f.same, `${say}: ${f.at} in focus is drawn in focus, not as Filled`);

            if (theme === 'vibe' && width === 1280) {
                // The maker: a kind and a setting pressed, drawn live and written out the same.
                const made = JSON.parse(await page.evaluate(`(async () => {
                    const f = document.getElementById('in-maker');
                    f.kind.value = 'checkbox'; f.kind.dispatchEvent(new Event('change', { bubbles: true }));
                    f.disabled.click();
                    const input = document.querySelector('#in-m-live input');
                    return JSON.stringify({ hidden: f.querySelector('[data-in-set=placeholder]').hidden, disabled: input.disabled, checked: input.checked, code: document.querySelector('#in-m-code code').textContent, live: document.getElementById('in-m-live').innerHTML, parsed: Object.assign(document.createElement('template'), { innerHTML: document.querySelector('#in-m-code code').textContent }).innerHTML });
                })()`));
                assert.deepEqual([made.hidden, made.disabled, made.checked], [true, true, true], 'a box has no placeholder; Off and Filled pressed');
                assert.equal(made.parsed, made.live, 'what is shown is what is copied');
                assert.match(made.code, /<input type="checkbox" id="my-checkbox" name="my-checkbox" checked disabled>/);
                // Show it in: Light paints the tab light, Dark dark, nothing saved.
                const mode = async (v) => page.evaluate(`(() => { const r = document.querySelector('input[name=in-look][value=${v}]'); r.click(); return document.documentElement.getAttribute('data-theme-mode'); })()`);
                assert.equal(await page.evaluate("document.querySelector('[data-in-look]').hidden"), false);
                assert.equal(await mode('daylight'), 'light');
                assert.equal(await mode('vibe'), 'dark');
                // custom-end-label: a label a person typed stays theirs at its end, in the box and in the HTML to copy.
                for (const kind of ['checkbox', 'switch']) {
                    const ends = JSON.parse(await page.evaluate(`(() => {
                        const f = document.getElementById('in-maker');
                        f.kind.value = '${kind}'; f.kind.dispatchEvent(new Event('change', { bubbles: true }));
                        f.label.value = 'Send a receipt'; f.label.dispatchEvent(new Event('input', { bubbles: true }));
                        const read = () => ({ live: document.querySelector('#in-m-live label').textContent.trim(), code: document.querySelector('#in-m-code code').textContent });
                        if (f.end.checked) f.end.click();
                        f.end.click(); const on = read();
                        f.end.click(); const off = read();
                        f.label.value = f.kind.selectedOptions[0].textContent.split(' · ')[0]; f.label.dispatchEvent(new Event('input', { bubbles: true }));
                        f.end.click(); const own = read(); f.end.click();
                        return JSON.stringify({ on, off, own });
                    })()`));
                    for (const [when, r] of [['at its end', ends.on], ['End off again', ends.off]]) {
                        assert.equal(r.live, 'Send a receipt', `${kind} ${when}: the box says my label`);
                        assert.match(r.code, /> Send a receipt<\/label>/, `${kind} ${when}: the HTML says my label`);
                    }
                    assert.doesNotMatch(ends.on.code, /once more|forget who/, `${kind}: no long example over my label`);
                    assert.match(ends.own.code, /once more|forget who/, `${kind}: with its own title, at its end shows its long words`);
                }
            }
            await page.close();
        }
        console.log('inputs-page-chrome: at 390 and 1280, dark and light, every box level with its words, rows even, the maker and the look');
    } finally { await chrome.close(); await app.close(); }
})().then(() => process.exit(0), (e) => { console.error(e); process.exit(1); });
