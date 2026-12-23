'use strict';
/**
 * The Arena's vote in a real Chromium, at 390 px on a touch screen and at 1280 px with a mouse, in a light and a
 * dark theme (plan item 384: "Verify Arena vote and Try-it respond in place without trapping swipe, moving the
 * frames"; the 12-16 recheck's #2235 on the phone pair). The page is the real /arena from the booted app; only
 * Bench's render origin is answered here, with a small page laid out at the frame's own width.
 *
 *   - every vote control is a 44 px target on touch: Try it, the Desktop/Phone switch and the four verdicts
 *   - no sideways scroll, and each drawing is scaled to exactly its handset or window (nothing clipped)
 *   - the cover over a drawing lets the page pan, Try it lifts it and Done puts it back
 *   - a tap (or Enter on the keyboard) lights the pick at once, and the answer swaps in on the same page with
 *     frames of the same size
 */
const assert = require('node:assert/strict');
const browser = require('openvibe-shared/browser-harness');
const { BUILTIN_THEMES } = require('openvibe-shared/builtin-themes');
const { boot, check, done } = require('./helpers/boot');

const chrome = browser.findChrome(process.env.CHROME_PATH);
const browserUnavailable = process.env.OV_SKIP_BROWSER === '1' ? 'OV_SKIP_BROWSER=1' : !chrome ? 'Chrome not found' : '';
if (browserUnavailable && process.env.OV_REQUIRE_BROWSER === '1') {
    throw new Error(`Arena browser checks are required: ${browserUnavailable}`);
}

// What Bench's render origin would draw: a header whose right end ("Open 7–19") clips first if the scale is wrong.
const DRAWING = '<!doctype html><style>body{margin:0;font:16px sans-serif}header{display:flex;justify-content:space-between;padding:12px}</style>'
    + '<header><b>Bakery</b><span>Open 7–19</span></header><p>Fresh bread every morning.</p>';

const measure = `(() => {
    const box = (el) => { const r = el.getBoundingClientRect(); return { w: Math.round(r.width), h: Math.round(r.height) }; };
    const shown = (el) => el.offsetParent !== null && getComputedStyle(el).display !== 'none';
    const controls = [...document.querySelectorAll('.ar-try, .ar-view label, #ar-vote-actions .ovk-btn, #ar-next .ovk-btn')].filter(shown)
        .map((el) => ({ name: (el.getAttribute('for') || el.getAttribute('data-winner') || el.className).trim(), ...box(el) }));
    const frames = [...document.querySelectorAll('.ar-shot-frame')].filter(shown).map((f) => {
        const r = f.querySelector('iframe').getBoundingClientRect();
        return { box: [f.clientWidth, f.clientHeight], drawing: [Math.round(r.width), Math.round(r.height)] };
    });
    const cover = document.querySelector('#ar-vote-left .ar-cover');
    return { controls, frames, overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
        coverShown: cover ? shown(cover) : null, pan: cover ? getComputedStyle(cover).touchAction : null,
        pick: (document.getElementById('ar-vote-pair') || {}).dataset?.pick || null, revealed: Boolean(document.getElementById('ar-reveal')),
        theme: document.documentElement.dataset.theme, marker: window.__arenaPage || null };
})()`;

// A drawing fits its frame when the scaled iframe matches the frame's inner box (clientWidth/Height are whole pixels).
function fits(f, log) {
    assert.ok(Math.abs(f.drawing[0] - f.box[0]) <= 1 && Math.abs(f.drawing[1] - f.box[1]) <= 1, `${log}: drawing ${f.drawing} in a ${f.box} frame`);
}

async function point(page, selector) {
    return page.evaluate(`(() => {
        const el = document.querySelector(${JSON.stringify(selector)});
        el.scrollIntoView({ block: 'center', behavior: 'instant' });
        const r = el.getBoundingClientRect();
        return { x: r.left + r.width / 2, y: r.top + Math.min(r.height / 2, 60) };
    })()`);
}

async function tap(page, selector, touch) {
    const { x, y } = await point(page, selector);
    if (touch) {
        await page.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
        await page.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    } else {
        for (const type of ['mousePressed', 'mouseReleased']) await page.send('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount: 1 });
    }
}

async function runCell(chromium, base, width, theme) {
    const touch = width === 390;
    const log = `${width}px ${theme.id}`;
    const context = await chromium.newContext();
    const page = await browser.openPage(chromium, context, { width, height: 844 });
    try {
        if (touch) await page.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
        const settings = { ov_theme: { id: theme.id, variables: theme.variables }, ov_display: { seasonal: 'off', scheme: 'manual', motion: 'off' } };
        await page.send('Page.addScriptToEvaluateOnNewDocument', { source: `try {
            for (const [k, v] of Object.entries(${JSON.stringify(settings)})) localStorage.setItem(k, JSON.stringify(v));
        } catch {}` });
        const origin = new URL(base).origin;
        await page.send('Fetch.enable', { patterns: [{ urlPattern: '*' }] });
        page.on('Fetch.requestPaused', ({ requestId, request }) => {
            const url = new URL(request.url);
            const reply = url.origin === origin ? page.send('Fetch.continueRequest', { requestId })
                : /\/render\/e\//.test(url.pathname) ? page.send('Fetch.fulfillRequest', { requestId, responseCode: 200, responseHeaders: [{ name: 'content-type', value: 'text/html; charset=utf-8' }], body: Buffer.from(DRAWING).toString('base64') })
                    : page.send('Fetch.failRequest', { requestId, errorReason: 'BlockedByClient' });
            void reply.catch(() => {});
        });
        await page.goto(`${base}/arena?kind=design.page`, { maxMs: 15000 });
        await page.evaluate('window.__arenaPage = "first load"');
        const read = () => page.evaluate(measure);

        let before;
        await browser.eventually(async () => {
            before = await read();
            assert.equal(before.theme, theme.id, log);
            assert.equal(before.frames.length, 2, `${log}: one frame a side at this width`);
            for (const f of before.frames) fits(f, `${log}: the drawing is scaled to its frame, nothing clipped`);
        }, { timeout: 8000 });
        assert.equal(before.overflow, 0, `${log}: no sideways scroll`);
        assert.deepEqual(before.frames[0].box, before.frames[1].box, `${log}: A and B are the same size`);
        assert.match(before.pan, /pan-y/, `${log}: a swipe over a drawing still scrolls the page`);
        if (touch) {
            const small = before.controls.filter((c) => c.w < 44 || c.h < 44);
            assert.deepEqual(small, [], `${log}: every vote control is a 44 px target on touch`);
            for (const name of ['ar-view-phone', 'ar-view-desktop', 'tie', 'both_bad']) {
                assert.ok(before.controls.some((c) => c.name === name), `${log}: ${name} was measured`);
            }
            assert.equal(before.controls.filter((c) => /^ar-try-(left|right)$/.test(c.name)).length, 2, `${log}: both Try it toggles were measured`);
        }

        await tap(page, '#ar-vote-left .ar-try', touch);
        await browser.eventually(async () => assert.equal((await read()).coverShown, false, `${log}: Try it lifts the cover`));
        await tap(page, '#ar-vote-left .ar-try', touch);
        await browser.eventually(async () => assert.equal((await read()).coverShown, true, `${log}: Done puts it back`));

        if (touch) await tap(page, '#ar-vote-left .ar-cover', true);
        else {
            await page.evaluate('document.querySelector("#ar-vote-left .ar-cover").focus()');
            await page.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, text: '\r' });
            await page.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 });
        }
        let after;
        await browser.eventually(async () => {
            after = await read();
            assert.ok(after.pick === 'left' || after.revealed, `${log}: the pick shows at once`);
        });
        await browser.eventually(async () => {
            after = await read();
            assert.equal(after.revealed, true, `${log}: the answer arrives`);
            assert.equal(after.frames.length, 2, log);
            for (const f of after.frames) fits(f, `${log}: the revealed drawings fit their frames`);
        }, { timeout: 8000 });
        assert.equal(after.marker, 'first load', `${log}: the answer swapped in on the same page`);
        assert.deepEqual(after.frames.map((f) => f.box), before.frames.map((f) => f.box), `${log}: the frames keep their size`);
        // The cross-fade's snapshots may stick out for its 0.34 s; once it settles there is no sideways scroll.
        await browser.eventually(async () => assert.equal((await read()).overflow, 0, `${log}: no sideways scroll after the vote`), { timeout: 3000 });
        if (touch) assert.deepEqual(after.controls.filter((c) => c.w < 44 || c.h < 44), [], `${log}: Next pair and the switch stay 44 px`);
    } finally {
        await page.close();
        await context.dispose();
    }
}

(async () => {
    const t = await boot();
    try {
        const ana = t.network.addUser('ana');
        t.bench.seedRound({ kind: 'design.page', prompt: 'A one-page site for a bakery', createdBy: ana.subject });
        if (browserUnavailable) {
            console.log(`  ◌ Arena browser checks skipped (${browserUnavailable})`);
        } else {
            await check('the Arena vote at 390 px on touch and 1280 px, light and dark: 44 px controls, fitted frames, in place', async () => {
                const chromium = await browser.launch({
                    bin: chrome,
                    args: ['--no-proxy-server', '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1'],
                });
                try {
                    let cells = 0;
                    for (const width of [390, 1280]) {
                        for (const theme of BUILTIN_THEMES.filter(({ id }) => id === 'paper' || id === 'vibe')) {
                            await runCell(chromium, t.base, width, theme);
                            cells++;
                        }
                    }
                    assert.equal(cells, 4, '390 and 1280 px in Paper and Vibe actually ran');
                } finally {
                    await chromium.close();
                }
            });
        }
    } finally { await t.close(); }
    done();
})().catch((e) => { console.error(e); process.exit(1); });
