'use strict';
/**
 * The voice-strip component page (/components?c=voice-strip): Chat's sidebar voice rows and the call strip
 * mounted over the messages, drawn as a live sample (Join/Leave are a demo toggle on this page only), with
 * its parts, states and phone/computer behaviour — the page the Chat voice build (OpenVibe.Chat#994) names.
 */
const assert = require('node:assert/strict');
const { existsSync } = require('node:fs');
const { boot, check, done } = require('./helpers/boot');

function loadPlaywright() {
    for (const name of [process.env.PLAYWRIGHT_MODULE, 'playwright',
        '/home/workstation/openvibe/work/OpenVibe.Games/node_modules/playwright'].filter(Boolean)) {
        try { return require(name); } catch { /* try the next installation */ }
    }
    return null;
}

(async () => {
    const t = await boot();
    try {
        await check('the voice-strip page draws the sidebar rows and the strip sample, with its anatomy', async () => {
            const { componentsPage } = require('../server/views/components');
            const html = componentsPage({ id: 'voice-strip' });
            assert.match(html, /Voice strip/, 'the component has its own page, not the first spec as a fallback');
            assert.match(html, /data-vs-join="lounge"/, 'a configured voice room draws a Join button');
            assert.match(html, /id="cp-vs-strip"/, 'the strip sample is in the page');
            assert.match(html, /Who is in it/, 'the occupants are part of the anatomy');
            assert.match(html, /nothing extra/, 'a server with no voice room renders neither, and the page says so');
            assert.match(html, /voice-strip\.js/, 'the sample toggle script is loaded');
        });

        await check('the catalog and neighboring component tabs link to Voice strip', async () => {
            for (const url of ['/components', '/components?c=button']) {
                const response = await t.get(url);
                assert.equal(response.status, 200);
                assert.match(response.text, /href="\/components\?c=voice-strip"[^>]*>(?:<b>|<span>)Voice strip/);
            }
        });

        await check('each platform shows implementation code and the sample’s theme tokens', async () => {
            for (const [platform, code] of [
                ['web', /data-oc-voice-join/],
                ['android', /fun VoiceStrip/],
                ['ios', /struct VoiceStrip: View/],
            ]) {
                const page = await t.get(`/components?c=voice-strip&p=${platform}`);
                assert.equal(page.status, 200);
                assert.match(page.text, code);
                assert.match(page.text, /color\.bg\.surface/);
                assert.match(page.text, /size\.tap/);
                assert.match(page.text, /aria-label="Join Lounge"/);
                assert.match(page.text, /aria-label="Join Stage"/);
            }
        });

        const playwright = loadPlaywright();
        const chrome = process.env.CHROME_PATH || '/usr/bin/google-chrome';
        if (!playwright || !existsSync(chrome)) {
            console.log('  ◌ Voice strip interactions skipped (requires Chrome and Playwright)');
        } else {
            await check('join, mute, switch to listening, leave with focus, and rejoin in Chrome', async () => {
                const browser = await playwright.chromium.launch({ executablePath: chrome, headless: true, args: ['--no-sandbox'] });
                try {
                    for (const width of [390, 1280]) {
                        const page = await browser.newPage({ viewport: { width, height: 900 } });
                        try {
                            const origin = new URL(t.base).origin;
                            await page.route('**/*', (route) => {
                                const request = route.request();
                                const url = new URL(request.url());
                                const usedByDemo = request.isNavigationRequest() || request.resourceType() === 'stylesheet'
                                    || url.pathname === '/js/voice-strip.js';
                                return url.origin === origin && usedByDemo ? route.continue() : route.abort();
                            });
                            await page.goto(t.base + '/components?c=voice-strip', { waitUntil: 'domcontentloaded', timeout: 60_000 });
                            const strip = page.locator('#cp-vs-strip');
                            const status = page.locator('#cp-vs-status');
                            const people = strip.locator('#cp-vs-people > li');
                            const mute = strip.getByRole('button', { name: 'Mute microphone' });
                            const joinLounge = page.getByRole('button', { name: 'Join Lounge', exact: true });
                            const joinStage = page.getByRole('button', { name: 'Join Stage', exact: true });
                            assert.equal(await strip.isHidden(), true);
                            assert.equal(await joinLounge.isVisible(), true);
                            assert.equal(await joinStage.isVisible(), true);
                            await joinLounge.press('Enter');
                            assert.match(await strip.getByRole('heading').textContent(), /Lounge · 4 in/);
                            assert.deepEqual(await people.allTextContents(), ['Ana', 'Ben (muted)', 'Maru', 'You (able to speak)']);
                            await mute.click();
                            assert.equal(await mute.getAttribute('aria-pressed'), 'true');
                            assert.equal(await status.innerText(), 'You are muted in Lounge.');
                            assert.equal(await people.last().innerText(), 'You (muted)');
                            await mute.click();
                            assert.equal(await status.innerText(), 'You are able to speak in Lounge.');
                            await mute.click();

                            await joinStage.click();
                            assert.match(await strip.getByRole('heading').textContent(), /Stage · 1 in/);
                            assert.deepEqual(await people.allTextContents(), ['You (listening)']);
                            assert.equal(await mute.isHidden(), true);
                            assert.equal(await status.innerText(), 'You are listening in Stage.');
                            assert.equal(await joinLounge.isVisible(), true);
                            await strip.getByRole('button', { name: 'Leave Stage from the call strip' }).press('Enter');
                            assert.equal(await strip.isHidden(), true);
                            assert.equal(await status.innerText(), 'You left Stage.');
                            assert.equal(await joinStage.evaluate((button) => button === document.activeElement), true);
                            await joinStage.press('Space');
                            assert.equal(await status.innerText(), 'You are listening in Stage.');
                            await joinLounge.click();
                            assert.equal(await mute.getAttribute('aria-pressed'), 'false');
                            assert.equal(await status.innerText(), 'You are able to speak in Lounge.');
                            await page.getByRole('button', { name: 'Leave Lounge', exact: true }).click();
                            assert.equal(await strip.isHidden(), true);
                            assert.equal(await joinLounge.evaluate((button) => button === document.activeElement), true);
                        } finally {
                            await page.close();
                        }
                    }
                } finally {
                    await browser.close();
                }
            });
        }
    } finally { await t.close(); }
    done();
})().catch((e) => { console.error(e); process.exit(1); });
