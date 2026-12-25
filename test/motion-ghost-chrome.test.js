'use strict';
/**
 * /motion's ghost cursor scene (server/views/motion.js, openvibe-shared/motion.js [data-ov-ghost]) in real Chrome at
 * 390 and 1280 px, light (paper) and dark (vibe):
 *   - below the fold it waits; scrolled to, the cursor taps List, Grid, Cards in turn and each is drawn chosen
 *   - the choices are 44 px targets, readable, inside the page, with no sideways scroll
 *   - a real tap or click picks that choice, the cursor goes, and it stays gone (time passing, scrolling away and back)
 *   - Calm (the device asks for less motion) still plays it; motion Off never shows it
 * Skipped (exit 0) without Chrome or with OV_SKIP_BROWSER=1.
 */
const assert = require('node:assert/strict');
const browser = require('openvibe-shared/browser-harness');
const { boot } = require('./helpers/boot');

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
    const seen = [];
    const mo = new MutationObserver((rs) => rs.forEach((r) => seen.push(r.type === 'childList' ? 'children' : r.attributeName)));
    mo.observe(document.querySelector('.mo-ghost-scene'), { subtree: true, childList: true, attributes: true, attributeFilter: ['data-ov-ghost-on', 'class'] });
    setTimeout(() => { mo.disconnect(); done(seen); }, ${ms});
})`, ms + 5000);

async function order(page) {
    const seen = [];
    for (let k = 0; k < 80 && seen.length < 3; k++) {
        const now = await page.evaluate(CHOSEN);
        if (now && now !== seen[seen.length - 1]) seen.push(now);
        await wait(120);
    }
    return seen;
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

(async () => {
    if (process.env.OV_SKIP_BROWSER === '1' || !browser.findChrome(process.env.CHROME_PATH)) {
        console.log('motion-ghost-chrome: skipped (no Chrome)');
        return;
    }
    const app = await boot();
    let chrome;
    try {
        chrome = await browser.launch({ bin: browser.findChrome(process.env.CHROME_PATH), args: ['--no-proxy-server', '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1'] });
        const context = await chrome.newContext();
        for (const width of [390, 1280]) {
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
                    assert.deepEqual(await order(page), ['List', 'Grid', 'Cards'], label + ': in view it taps each choice in turn');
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

                    // A real tap (phone) or click (computer) on Grid: it is picked, the cursor goes, and it stays gone.
                    const at = await page.evaluate('(() => { const r = document.querySelectorAll(".mo-ghost-pick")[1].getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()');
                    if (touch) {
                        await page.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [at] });
                        await page.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
                    } else {
                        await page.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: at.x, y: at.y, button: 'left', clickCount: 1 });
                        await page.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: at.x, y: at.y, button: 'left', clickCount: 1 });
                    }
                    await eventually(async () => assert.equal(await page.evaluate(`!${CURSOR} && ${CHOSEN} === "" && document.querySelector(".mo-ghost-pick:has(input:checked) b").textContent === "Grid"`), true, label + ': the reader picked Grid and the cursor is gone'));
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

        // Calm: the device asks for less motion, and the cursor still plays (gentler); Off: it never shows.
        const calm = await browser.openPage(chrome, context, { width: 390, height: 900 });
        try {
            await calm.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
            await calm.goto(`${app.base}/motion`);
            assert.equal(await calm.evaluate('document.documentElement.getAttribute("data-ov-motion")'), 'reduced', 'Calm: the device asked for less motion');
            await calm.evaluate(toScene);
            await eventually(async () => assert.equal(await calm.evaluate(`${SHOWN} && ${CHOSEN} === "List"`), true, 'Calm: it still plays'), { timeout: 8000 });
            // "Play them in full on this page" (demo-motion-controls.js) rebuilds the effects' stages: the scene is not one
            // of them, so it keeps its one cursor and plays on.
            await calm.evaluate('Array.from(document.querySelectorAll(".ov-demo-motion-notice button")).find((b) => !b.hidden && /in full on this page/.test(b.textContent)).click(); 1');
            assert.equal(await calm.evaluate('document.querySelector(".mo").hasAttribute("data-fx-demo") && document.querySelectorAll(".mo-ghost-scene .ov-ghost").length'), 1, 'Play in full: one cursor, not a second');
            await eventually(async () => assert.equal(await calm.evaluate(`${SHOWN} && ${CHOSEN} === "Grid"`), true, 'Play in full: it plays on'), { timeout: 8000 });

            await calm.evaluate("localStorage.setItem('ov_display', JSON.stringify({ motion: 'off' })); 1");
            await calm.goto(`${app.base}/motion`);
            assert.equal(await calm.evaluate('document.documentElement.getAttribute("data-ov-motion")'), 'off', 'Off: motion is off');
            await calm.evaluate(toScene);
            assert.deepEqual(await changes(calm, 3000), [], 'Off: nothing plays');
            assert.equal(await calm.evaluate(`!${CURSOR} && ${CHOSEN} === ""`), true, 'Off: no cursor, nothing chosen');
        } finally {
            await calm.close();
            await context.dispose();
        }
        console.log('motion-ghost-chrome: /motion\'s ghost cursor taps its choices in view at 390 and 1280 px, light and dark, stops for good on a tap or click, plays under Calm and never under Off');
    } finally {
        if (chrome) await chrome.close();
        await app.close();
    }
})().catch((e) => { console.error(e); process.exitCode = 1; });
