'use strict';
// Separate from the Full-motion viewport matrix to keep both within the suite's per-file budget.
const assert = require('node:assert/strict');
const browser = require('openvibe-shared/browser-harness');
const { boot } = require('./helpers/boot');
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));

(async () => {
    const bin = browser.findChrome(process.env.CHROME_PATH);
    if (process.env.OV_SKIP_BROWSER === '1' || !bin) return console.log('motion-ghost-show-me-chrome: skipped (no Chrome)');
    const app = await boot();
    let chrome;
    try {
        chrome = await browser.launch({ bin, args: ['--no-proxy-server', '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1'] });
        const ctx = await chrome.newContext();
        const page = await browser.openPage(chrome, ctx, { width: 390, height: 900 });
        try {
            for (const mode of ['reduced', 'off']) {
                await page.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
                if (mode === 'off') await page.evaluate("localStorage.setItem('ov_display', JSON.stringify({ motion: 'off' })); 1");
                await page.goto(app.base + '/motion');
                await page.evaluate("document.querySelector('.mo-ghost-scene').scrollIntoView({block:'center'}); 1");
                const btn = "document.querySelector('.mo-ghost .ov-ghost-play')";
                await browser.eventually(async () => assert.equal(await page.evaluate(`!!${btn} && ${btn}.offsetHeight >= 44`), true));
                assert.equal(await page.evaluate('document.documentElement.dataset.ovMotion'), mode);
                await page.evaluate(`(() => {
                    const scene = document.querySelector('.mo-ghost-scene');
                    window.seenSteps = [];
                    new MutationObserver(() => {
                        const marked = scene.querySelector('[data-ov-ghost-on] b');
                        if (marked && window.seenSteps.at(-1) !== marked.textContent) window.seenSteps.push(marked.textContent);
                    }).observe(scene, {subtree:true, attributes:true, attributeFilter:['data-ov-ghost-on']});
                })()`);
                await wait(2200);
                assert.deepEqual(await page.evaluate('window.seenSteps'), [], mode + ': no autoplay');
                await page.evaluate(`${btn}.focus(); 1`);
                assert.equal(await page.evaluate(`document.activeElement === ${btn}`), true);
                await page.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, text: '\r' });
                await page.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 });
                assert.equal(await page.evaluate(`${btn}.getAttribute('aria-disabled')`), 'true', mode + ': keyboard starts one round');
                await browser.eventually(async () => assert.equal(await page.evaluate(`${btn}.getAttribute('aria-disabled')`), 'false'), { timeout: 15000 });
                assert.deepEqual(await page.evaluate('window.seenSteps'), ['List','Grid','Cards'], mode + ': all three steps played once');
                await wait(2500);
                assert.deepEqual(await page.evaluate('window.seenSteps'), ['List','Grid','Cards'], mode + ': no second round');
                assert.equal(await page.evaluate("!!document.querySelector('.mo-ghost-scene .ov-ghost.is-on, .mo-ghost-scene [data-ov-ghost-on]')"), false);
                assert.equal(await page.evaluate('document.documentElement.dataset.ovMotion'), mode, 'saved setting unchanged');
            }
        } finally { await page.close(); await ctx.dispose(); }
        console.log('motion-ghost-show-me-chrome: Calm and Off wait, Enter plays one round, no preference changes');
    } finally { if (chrome) await chrome.close(); await app.close(); }
})().catch(e => { console.error(e); process.exitCode = 1; });
