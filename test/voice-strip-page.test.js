'use strict';
/**
 * The voice-strip component page (/components?c=voice-strip): Chat's sidebar voice rows and the call strip
 * mounted over the messages, drawn as a live sample (Join/Leave are a demo toggle on this page only), with
 * its parts, states and phone/computer behaviour — the page the Chat voice build (OpenVibe.Chat#994) names.
 */
const assert = require('node:assert/strict');
const browser = require('openvibe-shared/browser-harness');
const { BUILTIN_THEMES } = require('openvibe-shared/builtin-themes');
const { boot, check, done } = require('./helpers/boot');

const chrome = browser.findChrome(process.env.CHROME_PATH);
const browserUnavailable = process.env.OV_SKIP_BROWSER === '1' ? 'OV_SKIP_BROWSER=1' : !chrome ? 'Chrome not found' : '';
if (browserUnavailable && process.env.OV_REQUIRE_BROWSER === '1') {
    throw new Error(`Voice strip browser checks are required: ${browserUnavailable}`);
}

// Use actual browser input and the mounted page, not a replica of the sample's state.
async function focusAndPress(page, selector, key, code, virtualKey) {
    const q = JSON.stringify(selector);
    const focused = await page.evaluate(`(() => { const b = document.querySelector(${q}); b.focus(); return document.activeElement === b; })()`);
    assert.equal(focused, true, `focus reaches ${selector}`);
    const event = { key, code, windowsVirtualKeyCode: virtualKey, nativeVirtualKeyCode: virtualKey };
    const text = key === 'Enter' ? '\r' : key;
    await page.send('Input.dispatchKeyEvent', { type: 'keyDown', ...event, text, unmodifiedText: text });
    await page.send('Input.dispatchKeyEvent', { type: 'keyUp', ...event });
}

async function tap(page, selector, width) {
    const { x, y } = await page.evaluate(`(() => {
        const b = document.querySelector(${JSON.stringify(selector)});
        b.scrollIntoView({ block: 'center', behavior: 'instant' });
        const r = b.getBoundingClientRect();
        return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
    })()`);
    if (width === 390) {
        await page.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
        await page.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    } else {
        for (const type of ['mousePressed', 'mouseReleased']) {
            await page.send('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount: 1 });
        }
    }
}

const readSample = `(() => {
    const get = (id) => document.getElementById(id);
    const people = (list) => [...list.children].map((li) => li.textContent.trim());
    const side = {};
    const sizes = [];
    for (const button of document.querySelectorAll('[data-vs-join]')) {
        const row = button.closest('li');
        const list = row.querySelector('.cp-vs-people');
        const count = row.querySelector('.cp-vs-count');
        side[button.dataset.vsJoin] = {
            count: count?.textContent.trim() || '', countHidden: count ? count.hidden : true,
            listHidden: list.hidden, people: people(list),
            button: button.textContent.trim(), label: button.getAttribute('aria-label'),
        };
        const r = button.getBoundingClientRect();
        sizes.push([r.width, r.height]);
    }
    return { side, sizes, stripHidden: get('cp-vs-strip').hidden, name: get('cp-vs-name').textContent,
        count: get('cp-vs-count').textContent, people: people(get('cp-vs-people')),
        muteHidden: get('cp-vs-mute').hidden, pressed: get('cp-vs-mute').getAttribute('aria-pressed'),
        status: get('cp-vs-status').textContent, focusedRoom: document.activeElement.dataset.vsJoin || '',
        overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth, theme: document.documentElement.dataset.theme };
})()`;

const LOUNGE = ['Ana', 'Ben (muted)', 'Maru'];
const LOUNGE_BTN = '[data-vs-join="lounge"]';
const STAGE_BTN = '[data-vs-join="stage"]';

async function runVoiceCase(page, base, width, theme) {
    const origin = new URL(base).origin;
    const settings = {
        ov_theme: { id: theme.id, variables: theme.variables },
        ov_display: { seasonal: 'off', scheme: 'manual', motion: 'off' },
    };
    await page.send('Page.addScriptToEvaluateOnNewDocument', { source: `try {
        for (const [key, value] of Object.entries(${JSON.stringify(settings)})) localStorage.setItem(key, JSON.stringify(value));
    } catch {}` });
    await page.send('Fetch.enable', { patterns: [{ urlPattern: '*' }] });
    page.on('Fetch.requestPaused', ({ requestId, request, resourceType }) => {
        const url = new URL(request.url);
        const demoScript = url.pathname === '/js/voice-strip.js' || /^\/shared\/theme-(loader|try)\.js$/.test(url.pathname);
        const allowed = request.method === 'GET' && url.origin === origin
            && (resourceType === 'Document' || resourceType === 'Stylesheet' || demoScript);
        void page.send(allowed ? 'Fetch.continueRequest' : 'Fetch.failRequest',
            allowed ? { requestId } : { requestId, errorReason: 'BlockedByClient' }).catch(() => {});
    });
    await page.goto(base + '/components?c=voice-strip', { maxMs: 12000 });
    await page.send('Page.bringToFront');
    await browser.eventually(async () => {
        assert.equal(await page.evaluate('document.readyState'), 'complete');
    });
    const read = () => page.evaluate(readSample);
    const log = `${width}px ${theme.id}`;
    function assertSide(row, name, expected, active = false) {
        assert.deepEqual(row, {
            count: expected.length ? `· ${expected.length} in` : '', countHidden: !expected.length,
            listHidden: !expected.length, people: expected, button: active ? 'Leave' : 'Join', label: `${active ? 'Leave' : 'Join'} ${name}`,
        }, `${log}: ${name} sidebar`);
    }
    async function joined(name, expected, state, muted = false) {
        await browser.eventually(async () => {
            const s = await read();
            assert.equal(s.stripHidden, false, log);
            assert.equal(s.name, name, log);
            assert.equal(s.count, `· ${expected.length} in`, log);
            assert.deepEqual(s.people, expected, `${log}: ${name} strip roster`);
            assertSide(s.side.lounge, 'Lounge', name === 'Lounge' ? expected : LOUNGE, name === 'Lounge');
            assertSide(s.side.stage, 'Stage', name === 'Stage' ? expected : [], name === 'Stage');
            assert.equal(s.muteHidden, name === 'Stage', log);
            assert.equal(s.pressed, String(muted), log);
            assert.equal(s.status, `You are ${state} in ${name}.`, log);
        });
    }
    async function idle(last = '') {
        await browser.eventually(async () => {
            const s = await read();
            assert.equal(s.stripHidden, true, log);
            assert.deepEqual(s.people, [], log);
            assertSide(s.side.lounge, 'Lounge', LOUNGE);
            assertSide(s.side.stage, 'Stage', []);
            if (last) {
                assert.equal(s.status, `You left ${last}.`, log);
                assert.equal(s.focusedRoom, last.toLowerCase(), `${log}: focus returns to ${last}`);
            }
        });
    }
    const initial = await read();
    assert.equal(initial.theme, theme.id, log);
    assert.equal(initial.overflow, 0, log);
    assert.ok(initial.sizes.every(([w, h]) => w >= 44 && h >= 44), `${log}: both Join buttons have 44px targets`);
    await idle();
    await focusAndPress(page, LOUNGE_BTN, 'Enter', 'Enter', 13);
    await joined('Lounge', [...LOUNGE, 'You (able to speak)'], 'able to speak');
    await focusAndPress(page, '#cp-vs-mute', ' ', 'Space', 32);
    await joined('Lounge', [...LOUNGE, 'You (muted)'], 'muted', true);
    await tap(page, '#cp-vs-mute', width);
    await joined('Lounge', [...LOUNGE, 'You (able to speak)'], 'able to speak');
    await tap(page, '#cp-vs-mute', width);
    await joined('Lounge', [...LOUNGE, 'You (muted)'], 'muted', true);
    await tap(page, STAGE_BTN, width);
    await joined('Stage', ['You (listening)'], 'listening');
    await focusAndPress(page, '#cp-vs-leave', 'Enter', 'Enter', 13);
    await idle('Stage');
    await focusAndPress(page, STAGE_BTN, ' ', 'Space', 32);
    await joined('Stage', ['You (listening)'], 'listening');
    await tap(page, LOUNGE_BTN, width);
    await joined('Lounge', [...LOUNGE, 'You (able to speak)'], 'able to speak');
    await tap(page, LOUNGE_BTN, width);
    await idle('Lounge');
    await focusAndPress(page, LOUNGE_BTN, 'Enter', 'Enter', 13);
    await joined('Lounge', [...LOUNGE, 'You (able to speak)'], 'able to speak');
    await focusAndPress(page, '#cp-vs-leave', ' ', 'Space', 32);
    await idle('Lounge');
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

        await check('the HTML-only demo is labeled without changing registry and kit JSON', async () => {
            const catalog = await t.get('/components');
            assert.match(catalog.text, /href="\/api\/v1\/components">Registry and Shared kit JSON<\/a>/);
            assert.match(catalog.text, /href="\/components\?c=voice-strip"><b>Voice strip<\/b>[^]*?HTML demo/);
            assert.doesNotMatch(catalog.text, /All of it as JSON/);
            const see = await t.get('/see');
            assert.equal(see.status, 200);
            assert.match(see.text, /from the Shared kit and OpenVibe apps/i);
            const listing = await t.get('/api/v1/components');
            assert.equal(listing.status, 200);
            const registry = listing.json();
            assert.equal(registry.schema, 'design.component@1');
            assert.ok(registry.kitComponents.some(({ id }) => id === 'button'));
            assert.ok(!registry.kitComponents.some(({ id }) => id === 'voice-strip'));
            assert.ok(!registry.components.some(({ name }) => name === 'voice-strip'));
            assert.equal((await t.get('/api/v1/components/page-head')).status, 200);
            assert.equal((await t.get('/api/v1/components/voice-strip')).status, 404);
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

        if (browserUnavailable) {
            console.log(`  ◌ Voice strip browser checks skipped (${browserUnavailable})`);
        } else {
            await check('the sidebar and call strip share all rosters through join, mute, switch, leave and rejoin', async () => {
                const chromium = await browser.launch({
                    bin: chrome,
                    args: ['--no-proxy-server', '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1'],
                });
                try {
                    let cells = 0;
                    for (const width of [390, 1280]) {
                        for (const theme of BUILTIN_THEMES.filter(({ id }) => id === 'paper' || id === 'vibe')) {
                            const context = await chromium.newContext();
                            const page = await browser.openPage(chromium, context, { width, height: 900 });
                            try {
                                await runVoiceCase(page, t.base, width, theme);
                                cells++;
                            } finally {
                                await page.close();
                                await context.dispose();
                            }
                        }
                    }
                    assert.equal(cells, 4, '390px and 1280px in Paper and Vibe actually ran');
                    console.log('  Voice strip Chromium: 4 viewport/theme cells, both rosters, both Leave paths, keyboard and touch');
                } finally {
                    await chromium.close();
                }
            });
        }
    } finally { await t.close(); }
    done();
})().catch((e) => { console.error(e); process.exit(1); });
