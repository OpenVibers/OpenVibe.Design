'use strict';
/**
 * /motion's ghost cursor scene (server/views/motion.js, openvibe-shared/motion.js [data-ov-ghost]) in real Chrome at
 * the widths a test file asks for, light (paper) and dark (vibe):
 *   - below the fold it waits; scrolled to, the cursor taps List, Grid, Cards in turn and each is drawn chosen
 *   - the choices are 44 px targets, readable, inside the page, with no sideways scroll
 *   - a real tap or click picks that choice, the cursor goes, and it stays gone (time passing, scrolling away and back)
 *   - a hidden tab pauses on List, then resumes at Grid; switching Motion to Off clears the running demo
 *   - see motion-ghost-show-me-chrome.test.js for starting in Calm and Off
 * Skipped (exit 0) without Chrome or with OV_SKIP_BROWSER=1.
 * test/motion-ghost-chrome.test.js runs 390 px and test/motion-ghost-desktop-chrome.test.js 1280 px: each width takes
 * about 45 s, nearly all real waiting (the scene's own taps and the "nothing happens" holds), and both in one file came to
 * ~90 s, the suite's per-file budget (test/run.js), and ran past it on CI (Design #779).
 */
const assert = require('node:assert/strict');
const browser = require('openvibe-shared/browser-harness');
const { boot } = require('./boot');

const { eventually } = browser;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

// Colours are read in the page as rgb() through a canvas (a computed colour can be color(), oklab() or mid-transition).
function luminance(c) {
    return String(c).match(/[\d.]+/g).slice(0, 3).map(Number).reduce((sum, value, i) => {
        const ch = value / 255;
        return sum + [0.2126, 0.7152, 0.0722][i] * (ch <= 0.04045 ? ch / 12.92 : ((ch + 0.055) / 1.055) ** 2.4);
    }, 0);
}
const contrast = (a, b) => { const [lo, hi] = [luminance(a), luminance(b)].sort((x, y) => x - y); return (hi + 0.05) / (lo + 0.05); };

const CHOSEN = 'Array.from(document.querySelectorAll(".mo-ghost-scene [data-ov-ghost-on] b")).map((b) => b.textContent).join(",")';
const CURSOR = '!!document.querySelector(".mo-ghost-scene .ov-ghost")';
const SHOWN = '!!document.querySelector(".mo-ghost-scene .ov-ghost.is-on")';
const toScene = 'document.querySelector(".mo-ghost-scene").scrollIntoView({ block: "center" }); 1';

// Every change to what is chosen or to the cursor inside the scene over ms: a "nothing happens" check reads this record.
const changes = (page, ms) => page.evaluate(`new Promise((done) => {
    const seen = [], scene = document.querySelector('.mo-ghost-scene');
    const state = () => JSON.stringify([!!scene.querySelector('.ov-ghost.is-on'), Array.from(scene.querySelectorAll('[data-ov-ghost-on]'), x => x.dataset.ovGhostStep)]);
    let prev = state();
    const mo = new MutationObserver(() => { const next = state(); if (next !== prev) seen.push(next); prev = next; });
    mo.observe(scene, { subtree: true, childList: true, attributes: true, attributeFilter: ['data-ov-ghost-on', 'class'] });
    setTimeout(() => { mo.disconnect(); done(seen); }, ${ms});
})`, ms + 5000);

async function order(page, label) {
    const seen = [];
    for (let k = 0; k < 80 && seen.length < 3; k++) {
        const now = await page.evaluate(CHOSEN);
        if (now && now !== seen[seen.length - 1]) {
            seen.push(now);
            if (seen.length === 1) await pauseInHiddenTab(page, label);
        }
        await wait(120);
    }
    return seen;
}

async function pauseInHiddenTab(page, label) {
    assert.equal(await page.evaluate(SHOWN), true, label + ': the cursor is playing before the tab hides');
    // Drive the visibility signal as Shared does: background tabs can throttle the test's own clock.
    await page.evaluate("Object.defineProperty(document, 'hidden', { configurable: true, value: true }); document.dispatchEvent(new Event('visibilitychange')); 1");
    try {
        assert.equal(await page.evaluate(SHOWN), false, label + ': hiding the tab hides the cursor immediately');
        assert.equal(await page.evaluate(CHOSEN), 'List', label + ': hiding keeps the current step');
        assert.deepEqual(await changes(page, 2300), [], label + ': hidden past the next tap, the scene stays still');
    } finally {
        await page.evaluate("delete document.hidden; document.dispatchEvent(new Event('visibilitychange')); 1");
    }
}

async function switchOffMidPlay(page, label) {
    const stopped = await page.evaluate(`(async () => {
        document.documentElement.dataset.ovMotion = 'off';
        await new Promise(resolve => setTimeout(resolve, 0));
        return [${SHOWN}, ${CHOSEN}];
    })()`);
    assert.deepEqual(stopped, [false, ''], label + ': Off clears the playing cursor and choice immediately');
    assert.deepEqual(await changes(page, 2200), [], label + ': Off does not restart the demo');
    await page.evaluate("document.documentElement.dataset.ovMotion = 'full'; 1");
    await eventually(async () => assert.equal(await page.evaluate(SHOWN), true, label + ': Full plays again before the reader intervenes'));
}

const measure = `(() => {
    const root = document.documentElement, scene = document.querySelector('.mo-ghost-scene');
    const cx = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
    const rgb = (c) => { cx.clearRect(0, 0, 1, 1); cx.fillStyle = '#000'; cx.fillStyle = c; cx.fillRect(0, 0, 1, 1); const d = cx.getImageData(0, 0, 1, 1).data; return 'rgb(' + d[0] + ', ' + d[1] + ', ' + d[2] + ')'; };
    const picks = Array.from(scene.querySelectorAll('.mo-ghost-pick')).map((el) => {
        const r = el.getBoundingClientRect(), cs = getComputedStyle(el);
        return { name: el.querySelector('b').textContent, on: el.hasAttribute('data-ov-ghost-on'), w: r.width, h: r.height, left: r.left, right: r.right, top: Math.round(r.top),
            color: rgb(cs.color), ground: rgb(cs.backgroundColor), edge: rgb(cs.borderTopColor), small: rgb(getComputedStyle(el.querySelector('small')).color) };
    });
    return { theme: root.dataset.theme, scheme: getComputedStyle(root).colorScheme, width: root.clientWidth, overflow: root.scrollWidth - root.clientWidth,
        accent: (() => { const p = document.createElement('i'); p.style.color = 'var(--accent)'; scene.appendChild(p); const c = rgb(getComputedStyle(p).color); p.remove(); return c; })(),
        ghost: scene.hasAttribute('data-ov-ghost'), cursorHidden: (scene.querySelector('.ov-ghost') || {}).getAttribute?.('aria-hidden'), picks };
})()`;

module.exports = (name, widths) => (async () => {
    if (process.env.OV_SKIP_BROWSER === '1' || !browser.findChrome(process.env.CHROME_PATH)) {
        console.log(name + ': skipped (no Chrome)');
        return;
    }
    const app = await boot();
    let chrome;
    try {
        chrome = await browser.launch({ bin: browser.findChrome(process.env.CHROME_PATH), args: ['--no-proxy-server', '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1'] });
        const context = await chrome.newContext();
        for (const width of widths) {
            const touch = width === 390;
            for (const [theme, scheme] of [['paper', 'light'], ['vibe', 'dark']]) {
                const label = `${width}px ${theme}`;
                const page = await browser.openPage(chrome, context, { width, height: 900 });
                try {
                    // A runner may ask for less motion (macOS CI does): this page asks for full motion explicitly.
                    await page.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'no-preference' }] });
                    await page.goto(`${app.base}/motion?ov-try=${theme}`);
                    assert.equal(await page.evaluate('document.querySelector(".mo-ghost-scene").getBoundingClientRect().top > innerHeight'), true, label + ': the scene starts below the fold');
                    await eventually(async () => assert.equal(await page.evaluate(CURSOR), true, label + ': the scene is set up'));
                    assert.deepEqual(await changes(page, 1500), [], label + ': out of view it does not play');

                    await page.evaluate(toScene);
                    assert.deepEqual(await order(page, label), ['List', 'Grid', 'Cards'], label + ': after the tab returns it resumes in order');
                    await eventually(async () => assert.equal(await page.evaluate(SHOWN), true, label + ': the cursor shows'));

                    await wait(400);   // the chosen look's own transition settles (Cards stays chosen for 3 s)
                    const m = await page.evaluate(measure);
                    assert.equal(m.theme, theme, label + ': the theme is on');
                    assert.equal(m.scheme, scheme, label + ': a ' + scheme + ' page');
                    assert.equal(m.overflow, 0, label + ': no sideways scroll');
                    assert.equal(m.cursorHidden, 'true', label + ': the cursor is hidden from assistive tech');
                    assert.equal(m.picks.length, 3, label + ': three choices');
                    for (const p of m.picks) {
                        assert.ok(p.h >= 44 && p.w >= 44, `${label}: ${p.name} is a 44 px target (${p.w}x${p.h})`);
                        assert.ok(p.left >= 0 && p.right <= m.width, `${label}: ${p.name} is inside the page`);
                        assert.ok(contrast(p.color, p.ground) >= 4.5, `${label}: ${p.name} reads on its ground (${p.color} on ${p.ground})`);
                        assert.ok(contrast(p.small, p.ground) >= 4.5, `${label}: ${p.name}'s line reads on its ground`);
                    }
                    const on = m.picks.filter((p) => p.on), off = m.picks.filter((p) => !p.on);
                    assert.equal(on.length, 1, label + ': one choice drawn chosen at a time');
                    assert.equal(on[0].edge, m.accent, label + ': the chosen one has the accent edge');
                    assert.ok(off.every((p) => p.edge !== m.accent && p.ground !== on[0].ground), label + ': the others look unchosen');
                    assert.equal(new Set(m.picks.map((p) => p.top)).size, touch ? 3 : 1, label + (touch ? ': one choice a row on a phone' : ': the three share a row'));

                    await switchOffMidPlay(page, label);

                    // A real tap (phone) or click (computer) on Grid: it is picked, the cursor goes, and it stays gone.
                    const at = await page.evaluate('(() => { const r = document.querySelectorAll(".mo-ghost-pick")[1].getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()');
                    if (touch) {
                        await page.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [at] });
                        await page.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
                    } else {
                        await page.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: at.x, y: at.y, button: 'left', clickCount: 1 });
                        await page.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: at.x, y: at.y, button: 'left', clickCount: 1 });
                    }
                    await eventually(async () => assert.equal(await page.evaluate(`!${SHOWN} && ${CHOSEN} === "" && document.querySelector(".mo-ghost-pick:has(input:checked) b").textContent === "Grid"`), true, label + ': the reader picked Grid and the cursor is hidden'));
                    assert.deepEqual(await changes(page, 3000), [], label + ': time passes and it stays stopped');
                    await page.evaluate('window.scrollTo(0, 0); 1');
                    await wait(300);
                    await page.evaluate(toScene);
                    assert.deepEqual(await changes(page, 2500), [], label + ': scrolled away and back, it stays stopped');
                    const after = await page.evaluate(measure);
                    assert.deepEqual(after.picks.map((p) => p.edge === after.accent), [false, true, false], label + ': only the reader\'s pick is drawn chosen');
                } finally {
                    await page.close();
                }
            }
        }

        await context.dispose();
        console.log(name + ': /motion\'s ghost cursor taps its choices in view at ' + widths.join(' and ') + ' px, light and dark, and stops on a tap or click');
    } finally {
        if (chrome) await chrome.close();
        await app.close();
    }
})().catch((e) => { console.error(e); process.exitCode = 1; });
