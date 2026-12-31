'use strict';
// Actual glyph page, with only an in-memory clipboard and local SVG response held until after the click.
const assert = require('node:assert/strict');
const h = require('openvibe-shared/browser-harness');
const { boot } = require('./helpers/boot');
if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) { console.log('icon-svg-copy-chrome: skipped (no Chrome)'); process.exit(0); }
const MOCK = `(() => {
    window.__writes = [];
    window.ClipboardItem = class { constructor(data) { this.data = data; } };
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: {
        write(items) {
            const observed = { active: navigator.userActivation.isActive, text: null };
            window.__writes.push(observed);
            return items[0].data['text/plain'].then(blob => blob.text()).then(text => { observed.text = text; });
        },
        writeText() { throw new Error('unexpected legacy clipboard path'); },
    } });
    const original = window.fetch.bind(window);
    window.fetch = (input, options) => {
        const copy = document.querySelector('[data-gp-copy]');
        if (copy && new URL(input, location.href).href === new URL(copy.dataset.gpCopy, location.href).href) {
            return new Promise((resolve, reject) => { window.__releaseSvg = () => original(input, options).then(resolve, reject); });
        }
        return original(input, options);
    };
})()`;
(async () => {
    const app = await boot();
    let chrome;
    try {
        chrome = await h.launch({ args: ['--no-proxy-server', '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1'] });
        for (const width of [390, 1280]) for (const theme of ['paper', 'vibe']) {
            const ctx = await chrome.newContext();
            const p = await h.openPage(chrome, ctx, { width, height: 900, block: ['https://*'] });
            try {
                await p.send('Page.addScriptToEvaluateOnNewDocument', { source: MOCK });
                await p.send('Emulation.setTouchEmulationEnabled', { enabled: width === 390 });
                await p.goto(`${app.base}/icons/eye?ov-try=${theme}`);
                await h.eventually(async () => assert.equal(await p.evaluate(`!document.querySelector('[data-gp-copy]').hidden`), true));
                const state = await p.evaluate(`(() => { const b=document.querySelector('[data-gp-copy]');b.scrollIntoView({block:'center'});const r=b.getBoundingClientRect();const x=r.left+r.width/2,y=r.top+r.height/2;return {x,y,w:r.width,h:r.height,wide:document.documentElement.scrollWidth>innerWidth,hit:[[-21,0],[21,0],[0,-21],[0,21],[0,0]].every(([dx,dy])=>b.contains(document.elementFromPoint(x+dx,y+dy))),href:b.dataset.gpCopy}; })()`);
                assert.ok(state.w >= 44 && state.h >= 44 && state.hit, `${width} ${theme} actual touch target ${JSON.stringify(state)}`);
                assert.equal(state.wide, false);
                if (width === 390) {
                    await p.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{x:state.x,y:state.y}] });
                    await p.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
                } else {
                    await p.evaluate(`document.querySelector('[data-gp-copy]').focus()`);
                    await p.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, text: '\r' });
                    await p.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 });
                }
                await h.eventually(async () => assert.deepEqual(await p.evaluate(`[window.__writes.length,window.__writes[0]?.active,window.__writes[0]?.text,typeof window.__releaseSvg]`), [1,true,null,'function']));
                const expected = (await app.get(state.href)).text;
                await p.evaluate('window.__releaseSvg()');
                await h.eventually(async () => assert.deepEqual(await p.evaluate(`[window.__writes[0]?.text,document.querySelector('[data-gp-copy]').textContent.trim()]`), [expected,'Copied']));
            } finally { await p.close(); await ctx.dispose(); }
        }
        console.log('icon-svg-copy-chrome: 4/4 touch/keyboard, 390/1280 paper/vibe, 44 px, exact local SVG copied after held response');
    } finally { if (chrome) await chrome.close(); await app.close(); }
})().catch(err => { console.error(err); process.exit(1); });
