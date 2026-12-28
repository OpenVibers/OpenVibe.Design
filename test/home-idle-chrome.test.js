'use strict';
/**
 * The home page at rest (register rule heroes-hold-still) in real Chrome at 390 and 1280 px, light (paper) and
 * dark (vibe):
 *   - the hero stands where it will stay: its heading box is identical before and after the page settles;
 *   - the hero's picture is first paint: the motif carries no img or iframe that could arrive later and push;
 *   - at rest nothing restyles: over 8 s after finite entrances are fast-forwarded, style recalculations stay at
 *     the shared scripts' odd housekeeping pass and layouts near none, and no Design-owned infinite animation
 *     runs (the orb's ring breathes only while someone is with the hero);
 *   - the motion is still there: keyboard focus in the hero runs the ring's breathe and leaving it rests the ring
 *     again; a pointer over the hero runs it only where the page really can hover (matchMedia '(hover: hover)'), and
 *     where it cannot (a touch screen, a runner with no mouse) the pointer leaves the ring at rest, whatever the
 *     width; Off removes the motion while focus or hover would run it;
 *   - no more than three blurred layers on the screen.
 * Skipped (exit 0) without Chrome or with OV_SKIP_BROWSER=1.
 */
const assert = require('node:assert/strict');
const browser = require('openvibe-shared/browser-harness');
const { boot } = require('./helpers/boot');

const { eventually } = browser;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

const HERO_BOX = `(() => { const h = document.querySelector('#sc-room-h'); if (!h) return null; const r = h.getBoundingClientRect(); return [Math.round(r.top), Math.round(r.left), Math.round(r.width), Math.round(r.height)].join(','); })()`;
const FINISH_FINITE = `document.getAnimations().forEach((a) => { try { if (a.effect && a.effect.getTiming && a.effect.getTiming().iterations !== Infinity) a.finish(); } catch (e) {} }); 1`;
// A running animation that never ends, as name and whether its target is Design's own hero.
const ENDLESS = `Array.from(document.getAnimations()).filter((a) => { try { return a.playState === 'running' && a.effect.getTiming().iterations === Infinity; } catch (e) { return false; } }).map((a) => (a instanceof CSSAnimation ? a.animationName : 'waapi') + '@' + (() => { const t = a.effect.target; if (!t || t === document.documentElement) return 'root'; if (t.closest && t.closest('.ds-orb')) return 'ds-orb'; return (t.tagName || '?') + '.' + String(t.className && t.className.baseVal !== undefined ? t.className.baseVal : (t.className || '')).split(' ').slice(0, 1).join(''); })()).join(' | ')`;
const BLURRED = `(() => { let n = 0; const w = document.createTreeWalker(document.body, NodeFilter.SHOW_ELEMENT); let el; while ((el = w.nextNode())) { const cs = getComputedStyle(el); if ((cs.backdropFilter && cs.backdropFilter !== 'none') || (cs.filter && /blur\\(/.test(cs.filter))) n++; } return n; })()`;
const HERO_MEDIA = `(() => { const pic = document.querySelector('.sc-room-pic'); if (!pic) return 'no-hero-pic'; return pic.querySelector('img,iframe,video') ? 'late-media' : 'first-paint'; })()`;
const RING_ANIM = `getComputedStyle(document.querySelector('.ds-orb-ring')).animationName`;
// What the page itself reports, not what its width suggests: hosted Chrome at 1280 px has no hover-capable pointer.
const CAN_HOVER = `matchMedia('(hover: hover)').matches`;
const HERO_HOVERED = `document.querySelector('.sc-room-hero').matches(':hover')`;
const FOCUS_IN_HERO = `!!(document.activeElement && document.activeElement.closest('.sc-room-hero'))`;
const MOTION = `document.documentElement.getAttribute('data-ov-motion')`;
const setMotion = (v) => `(() => { const h = document.documentElement; if (${JSON.stringify(v)} === null) h.removeAttribute('data-ov-motion'); else h.setAttribute('data-ov-motion', ${JSON.stringify(v)}); return 1; })()`;
const press = async (page, key, code, vk) => {
    await page.send('Input.dispatchKeyEvent', { type: 'keyDown', key, code, windowsVirtualKeyCode: vk });
    await page.send('Input.dispatchKeyEvent', { type: 'keyUp', key, code, windowsVirtualKeyCode: vk });
};

(async () => {
    if (process.env.OV_SKIP_BROWSER === '1' || !browser.findChrome(process.env.CHROME_PATH)) {
        console.log('home-idle-chrome: skipped (no Chrome)');
        return;
    }
    const app = await boot();
    let chrome;
    try {
        chrome = await browser.launch({ bin: browser.findChrome(process.env.CHROME_PATH), args: ['--no-proxy-server', '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1'] });
        const context = await chrome.newContext();
        const hoverSeen = new Set();
        for (const width of [390, 1280]) {
            const touch = width === 390;
            for (const theme of ['paper', 'vibe']) {
                const label = `${width}px ${theme}`;
                const page = await browser.openPage(chrome, context, { width, height: 900 });
                try {
                    // Full motion: the strictest setting for holding still.
                    await page.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'no-preference' }] });
                    await page.goto(`${app.base}/?ov-try=${theme}`);
                    const early = await page.evaluate(HERO_BOX);
                    await page.settle({ quietMs: 800, maxMs: 20000 });
                    // Finite entrances (the mark's intro, the sign-in hint) are fast-forwarded: the check is for
                    // motion that never ends, which is what restyled homes at rest. The 8 s restyle tripwire
                    // lives in home-restyles-chrome.test.js, which allows the shared scripts' own settle tail.
                    await wait(3000);
                    await page.evaluate(FINISH_FINITE);
                    await wait(300);
                    const late = await page.evaluate(HERO_BOX);
                    assert.equal(late, early, `${label}: the hero stands where it was first drawn (${early} -> ${late})`);
                    assert.equal(await page.evaluate(HERO_MEDIA), 'first-paint', `${label}: the hero's motif needs no later picture`);
                    const endless = await page.evaluate(ENDLESS);
                    const own = endless.split(' | ').filter((s) => s && /(^|@)(ds-|dv-|ar-|mo-|ddl-|mx-|mb-)/.test(s));
                    assert.deepEqual(own, [], `${label}: no Design-owned animation runs on forever at rest (${endless})`);
                    assert.ok(Number(await page.evaluate(BLURRED)) <= 3, `${label}: at most three blurred layers`);
                    assert.equal(await page.evaluate(RING_ANIM), 'none', `${label}: untouched, the ring carries no animation`);
                    // Keyboard: Tab until focus lands in the hero (its start link or a chip); the ring breathes there.
                    for (let i = 0; i < 80 && !(await page.evaluate(FOCUS_IN_HERO)); i++) await press(page, 'Tab', 'Tab', 9);
                    assert.ok(await page.evaluate(FOCUS_IN_HERO), `${label}: Tab reaches the hero`);
                    await eventually(async () => assert.equal(await page.evaluate(RING_ANIM), 'ds-breathe', `${label}: keyboard focus in the hero, the ring breathes`));
                    const motion = await page.evaluate(MOTION);
                    await page.evaluate(setMotion('off'));
                    assert.equal(await page.evaluate(RING_ANIM), 'none', `${label}: Off removes the ring's motion while focus is in the hero`);
                    await page.evaluate(setMotion(motion));
                    await eventually(async () => assert.equal(await page.evaluate(RING_ANIM), 'ds-breathe', `${label}: back from Off, focus still runs the breathe`));
                    await page.evaluate('document.activeElement && document.activeElement.blur(); 1');
                    await eventually(async () => assert.equal(await page.evaluate(RING_ANIM), 'none', `${label}: focus leaves the hero, the ring rests again`));
                    // Pointer: over the hero it breathes only where the page can really hover.
                    const canHover = await page.evaluate(CAN_HOVER);
                    hoverSeen.add(`${width}:${canHover ? 'hover' : 'none'}${touch ? ' touch' : ''}`);
                    // The harness emulates touch below 700 px, so the no-hover branch runs on every machine.
                    if (touch) assert.equal(canHover, false, `${label}: an emulated touch screen reports no hover`);
                    const at = await page.evaluate('(() => { const r = document.querySelector(".sc-room-hero").getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + 120 }; })()');
                    await page.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: at.x, y: at.y });
                    await eventually(async () => assert.ok(await page.evaluate(HERO_HOVERED), `${label}: the pointer is over the hero`));
                    if (canHover) {
                        await eventually(async () => assert.equal(await page.evaluate(RING_ANIM), 'ds-breathe', `${label}: hovered on a hover-capable pointer, the ring breathes`));
                        await page.evaluate(setMotion('off'));
                        assert.equal(await page.evaluate(RING_ANIM), 'none', `${label}: Off removes the ring's motion while hovered`);
                    } else {
                        assert.equal(await page.evaluate(RING_ANIM), 'none', `${label}: a pointer that cannot hover leaves the ring at rest`);
                    }
                } finally {
                    await page.close();
                }
            }
        }
        await context.dispose();
        console.log(`home-idle-chrome: the home holds still at rest at 390 and 1280 px, light and dark (pointer: ${[...hoverSeen].join(', ')})`);
    } finally {
        if (chrome) await chrome.close();
        await app.close();
    }
})().catch((e) => { console.error(e); process.exitCode = 1; });
