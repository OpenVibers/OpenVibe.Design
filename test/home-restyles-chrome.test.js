'use strict';
/**
 * The restyle tripwire for register rule heroes-hold-still, in real Chrome at 1280 px dark (vibe) and 390 px
 * light (paper): after the page settles and finite entrances are fast-forwarded, 8 s untouched restyle at most
 * a few times (the shared scripts' own housekeeping passing through: the theme loader's off-screen scan, the
 * clock updater) and lay out at most twice. An unending animation or a per-frame script writer exceeds this by
 * orders of magnitude (the homes that motivated the rule restyled hundreds of times in 8 s).
 * The shared fold (openvibe-shared 4.583.0, ov-fold.js) draws the folded footer once, 10 s after a still load: a finite
 * entrance like the others, so it is opened up front (OVFold.openAll) and the drawn footer rests inside the window too.
 * Skipped (exit 0) without Chrome or with OV_SKIP_BROWSER=1.
 */
const assert = require('node:assert/strict');
const browser = require('openvibe-shared/browser-harness');
const { boot } = require('./helpers/boot');

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

const OPEN_FOLDED = `window.OVFold && window.OVFold.openAll(); 1`;
const FINISH_FINITE = `document.getAnimations().forEach((a) => { try { if (a.effect && a.effect.getTiming && a.effect.getTiming().iterations !== Infinity) a.finish(); } catch (e) {} }); 1`;

(async () => {
    if (process.env.OV_SKIP_BROWSER === '1' || !browser.findChrome(process.env.CHROME_PATH)) {
        console.log('home-restyles-chrome: skipped (no Chrome)');
        return;
    }
    const app = await boot();
    let chrome;
    try {
        chrome = await browser.launch({ bin: browser.findChrome(process.env.CHROME_PATH), args: ['--no-proxy-server', '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1'] });
        const context = await chrome.newContext();
        for (const [width, theme] of [[1280, 'vibe'], [390, 'paper']]) {
            const label = `${width}px ${theme}`;
            const page = await browser.openPage(chrome, context, { width, height: 900 });
            try {
                await page.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'no-preference' }] });
                await page.goto(`${app.base}/?ov-try=${theme}`);
                await page.settle({ quietMs: 800, maxMs: 20000 });
                await page.evaluate(OPEN_FOLDED);
                // Let the shared mark's intro timers end (~9 s after first paint) so only housekeeping is left.
                await wait(8000);
                await page.evaluate(FINISH_FINITE);
                await wait(300);
                const a = await page.metrics();
                await wait(8000);
                const b = await page.metrics();
                assert.ok(b.RecalcStyleCount - a.RecalcStyleCount <= 6, `${label}: nothing restyles at rest (${b.RecalcStyleCount - a.RecalcStyleCount} recalcs in 8 s)`);
                assert.ok(b.LayoutCount - a.LayoutCount <= 2, `${label}: nothing lays out at rest (${b.LayoutCount - a.LayoutCount} layouts in 8 s)`);
            } finally {
                await page.close();
            }
        }
        await context.dispose();
        console.log('home-restyles-chrome: the home rests at 1280 and 390 px');
    } finally {
        if (chrome) await chrome.close();
        await app.close();
    }
})().catch((e) => { console.error(e); process.exitCode = 1; });
