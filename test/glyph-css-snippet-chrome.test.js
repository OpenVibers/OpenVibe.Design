'use strict';
// The copyable one-glyph CSS and the visible example must be the same drawing.
const assert = require('node:assert/strict');
const h = require('openvibe-shared/browser-harness');
const { glyphPage } = require('../server/views/icon-page');
const formats = require('../server/glyphs/formats');
const ex = require('../server/glyphs/export');
const { boot } = require('./helpers/boot');
const name = 'eye';
const css = formats.cssMask(name, ex.options({ size: 24 }));
const html = glyphPage({ name });
assert.ok(html.includes(`<style>${css}</style>`), 'the preview uses the exact copied stylesheet');
assert.ok(html.includes('data-gp-mask-preview') && html.includes('data-gp-mask-copy'), 'preview and explicit Copy button');
if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) { console.log('glyph-css-snippet-chrome: skipped (no Chrome)'); process.exit(0); }

// A refused clipboard must say so on the button that was pressed. A retry still copies the original.
async function copyRefusedThenRetried(p, width) {
    for (const selector of ['[data-gp-copy]', '[data-gp-mask-copy]']) {
        const button = `document.querySelector('${selector}')`;
        const press = async () => {
            await p.evaluate(`${button}.scrollIntoView({ block: 'center', behavior: 'instant' }); ${button}.focus()`);
            await p.evaluate('new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))');
            const { x, y, hit } = await p.evaluate(`(() => {
                const b = ${button};
                const r = b.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2;
                return { x, y, hit: document.elementFromPoint(x, y) === b };
            })()`);
            assert.ok(hit, selector + ' at ' + width + ' px');
            if (width === 390) {
                await p.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
                await p.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
            } else {
                await p.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, text: '\r' });
                await p.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 });
            }
        };
        await p.evaluate(`(() => {
            window.__denied = false;
            const refuse = async () => { window.__denied = true; throw new DOMException('Denied', 'NotAllowedError'); };
            navigator.clipboard.writeText = refuse;
            navigator.clipboard.write = refuse;
        })()`);
        await press();
        await h.eventually(async () => assert.equal(await p.evaluate('window.__denied'), true, selector + ' ' + width + ' denied'));
        assert.equal(await p.evaluate(button + '.textContent.trim()'), 'Copy failed', selector);
        assert.equal(await p.evaluate(`(() => {
            const r = ${button}.getBoundingClientRect();
            return r.height >= 44 && r.width >= 44 && document.documentElement.scrollWidth <= innerWidth;
        })()`), true, selector + ' failed label fits');
        await p.evaluate(`(() => {
            window.__retry = ''; navigator.clipboard.writeText = async text => { window.__retry = text; };
            navigator.clipboard.write = async items => { window.__retry = await (await items[0].getType('text/plain')).text(); };
        })()`);
        await press();
        await h.eventually(async () => assert.equal(await p.evaluate(button + '.textContent.trim()'), 'Copied'));
        const copied = await p.evaluate('window.__retry');
        if (selector === '[data-gp-copy]') assert.match(copied, /<svg\b/);
        else assert.equal(copied, css);
    }
}
(async () => {
    const app = await boot();
    let chrome;
    try {
        chrome = await h.launch({ args: ['--no-proxy-server', '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1'] });
        for (const width of [390, 1280]) for (const theme of ['paper', 'vibe']) {
            const ctx = await chrome.newContext();
            const p = await h.openPage(chrome, ctx, { width, height: 900, block: ['https://*'] });
            try {
                await p.send('Emulation.setTouchEmulationEnabled', { enabled: width === 390 });
                await p.goto(`${app.base}/icons/${name}?ov-try=${theme}`);
                await p.evaluate(`(() => { document.querySelector('.gp-more').open = true; document.querySelector('[data-gp-mask-copy]').scrollIntoView({block:'center'}); navigator.clipboard.writeText = async (s) => { window.__copiedMask = s; }; })()`);
                const state = await p.evaluate(`(() => {
                    const preview = document.querySelector('[data-gp-mask-preview]'), icon = preview.querySelector('.icon-eye'), btn = document.querySelector('[data-gp-mask-copy]');
                    const r = icon.getBoundingClientRect(), b = btn.getBoundingClientRect(), s = getComputedStyle(icon);
                    const code = document.querySelector('#gp-mask').textContent;
                    const sheet = Array.from(document.querySelectorAll('style')).find(el => el.textContent === code);
                    const rule = sheet && sheet.sheet.cssRules[0];
                    const x = b.left + b.width / 2, y = b.top + b.height / 2;
                    return { code, sameMask: !!rule && s.maskImage === rule.style.maskImage && s.maskImage !== 'none', color: s.color === s.backgroundColor, size: [r.width,r.height], target: [b.width,b.height], hit: [[0,0],[-21,0],[21,0],[0,-21],[0,21]].every(([dx,dy]) => btn.contains(document.elementFromPoint(x+dx,y+dy))), wide: document.documentElement.scrollWidth > innerWidth, text: btn.textContent.trim(), visible: !btn.hidden };
                })()`);
                assert.equal(state.code, css, `${width} ${theme} code exact`);
                assert.equal(state.sameMask, true, `${width} ${theme} actual mask from displayed CSS`);
                assert.equal(state.color, true, `${width} ${theme} paints currentColor`);
                assert.ok(state.size.every(n => n >= 24), `${width} ${theme} visible glyph`);
                assert.ok(state.target.every(n => n >= 44) && state.hit, `${width} ${theme} Copy target`);
                assert.equal(state.wide, false, `${width} ${theme} no document overflow`);
                assert.deepEqual([state.text, state.visible], ['Copy', true]);
                await p.evaluate(`document.querySelector('[data-gp-mask-copy]').focus()`);
                await p.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, text: '\r' });
                await p.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 });
                await h.eventually(async () => assert.deepEqual(await p.evaluate(`[window.__copiedMask,document.querySelector('[data-gp-mask-copy]').textContent.trim()]`), [css, 'Copied']));
                await copyRefusedThenRetried(p, width);
            } finally { await p.close(); await ctx.dispose(); }
        }
        console.log('glyph-css-snippet-chrome: preview, refused Copy and retry on both buttons at 390/1280, paper/vibe');
    } finally { if (chrome) await chrome.close(); await app.close(); }
})().catch(e => { console.error(e); process.exitCode = 1; });
