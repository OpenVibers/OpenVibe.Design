'use strict';
/**
 * GET /api/v1/overlays/lint (plan 288): the overlay lint on Live's real /obs pages, for the report Live's dashboard
 * shows beside each scene link. The page is read from Live once and held; a page that could not be read is a 503,
 * never a report that passes.
 *   node test/overlays-api.test.js
 */
const assert = require('node:assert/strict');
const { boot, check, done } = require('./helpers/boot');
const { createLivePageLint, PARTS, HOLD_MS, RETRY_MS } = require('../server/overlays/live-pages');

// A scene page in the shape of Live's public/obs/scene.html: a solid ground in the theme, its text parts, a one-shot
// entrance within the budget and the network's Off rule.
const SCENE = `<!DOCTYPE html><html><head><style>
body { background: var(--bg-primary, #0a0f1c); color: var(--text-primary, #e6edf7); }
.sc-who { background: var(--bg-card, #111827); }
.sc-h { color: var(--text-primary, #fff); }
.sc-sub { color: var(--text-secondary, #a8b3c4); }
.sc-chip { background: var(--bg-card, #111827); }
.sc-foot { color: var(--text-secondary, #a8b3c4); }
.sc > * { opacity: 0; animation: scIn var(--ov-dur-4, .8s) var(--ov-ease-out, ease) forwards; }
@keyframes scIn { to { opacity: 1; } }
html[data-ov-motion=off] .sc > * { opacity: 1; animation: none; }
</style></head><body><main class="sc"><p class="sc-who"></p><h1 class="sc-h">Starting soon</h1><p class="sc-sub"></p><p class="sc-chip"></p></main><p class="sc-foot"></p></body></html>`;

(async () => {
    let clock = Date.parse('2026-12-24T12:00:00Z');
    const reads = [];
    let answer = async () => ({ html: SCENE });
    const reader = (url) => { reads.push(url); return answer(url); };
    const overlayLint = createLivePageLint({ liveUrl: 'https://openvibe.live/', readPage: reader, now: () => clock });
    const t = await boot({ overlayLint });
    const lintOf = (q) => t.get(`/api/v1/overlays/lint?${q}`);
    try {
        await check('a scene is linted from the page Live serves to OBS, in the theme asked for, open to any origin', async () => {
            const r = await lintOf('kind=scene&theme=paper');
            assert.equal(r.status, 200, r.text);
            assert.equal(r.headers.get('access-control-allow-origin'), '*');
            assert.match(r.headers.get('cache-control'), /public, max-age=300/);
            const j = r.json();
            assert.deepEqual(reads, ['https://openvibe.live/obs/scene/starting/openvibe']);
            assert.equal(j.page, 'https://openvibe.live/obs/scene/starting/openvibe');
            assert.equal(j.read_at, new Date(clock).toISOString());
            assert.equal(j.kind, 'scene');
            assert.equal(j.theme, 'paper');
            assert.equal(j.mode, 'light');
            assert.deepEqual(j.contrast.map((c) => c.label), PARTS.scene.map((p) => p.label));
            assert.equal(j.verdict, 'pass', JSON.stringify(j));
            assert.ok(j.contrast.every((c) => c.on === 'overlay' && c.ratio >= c.need), 'a solid ground is read on itself');
            assert.equal(j.motion.reduced, true);
            const vibe = (await lintOf('kind=scene&theme=vibe')).json();
            assert.equal(vibe.mode, 'dark');
            assert.notEqual(vibe.contrast[1].ratio, j.contrast[1].ratio, 'each theme is read in its own colours');
            assert.equal(reads.length, 1, 'one read of the page serves every theme');
        });

        await check('two dashboards at once share one read; the page is read again once it is ten minutes old', async () => {
            clock += HOLD_MS;
            const waiting = [];
            answer = () => new Promise((resolve) => { waiting.push(() => resolve({ html: SCENE })); });
            const both = Promise.all([lintOf('kind=scene&theme=nord'), lintOf('kind=scene&theme=snow')]);
            // Both requests are in before the read answers; every read held is then answered.
            for (let i = 0; !waiting.length && i < 400; i++) await new Promise((r) => setTimeout(r, 5));
            await new Promise((r) => setTimeout(r, 100));
            assert.ok(waiting.length, 'Live\'s page was read');
            waiting.forEach((go) => go());
            const [a, b] = await both;
            assert.equal(a.status, 200);
            assert.equal(b.status, 200);
            assert.equal(reads.length, 2, 'one new read for both');
            assert.equal(a.json().read_at, b.json().read_at);
        });

        await check('Live not answering is a 503 with no report, held 30 s, then read again', async () => {
            clock += HOLD_MS;
            answer = async () => { throw new Error('That page answered 502.'); };
            const r = await lintOf('kind=alert&theme=vibe');
            assert.equal(r.status, 503);
            assert.equal(r.headers.get('cache-control'), 'no-store');
            assert.equal(r.json().code, 'overlay.page_unreadable');
            assert.match(r.json().detail, /answered 502/);
            assert.equal(r.json().verdict, undefined, 'no verdict for a page that was not read');
            assert.equal(reads.at(-1), 'https://openvibe.live/obs/alerts/openvibe');
            const n = reads.length;
            assert.equal((await lintOf('kind=alert&theme=vibe')).status, 503);
            assert.equal(reads.length, n, 'the failure is held, not retried on every request');
            clock += RETRY_MS;
            answer = async () => ({ html: '<!DOCTYPE html><html><body><p>Not found</p></body></html>' });
            const back = await lintOf('kind=alert&theme=vibe');
            assert.equal(back.status, 200);
            assert.equal(reads.length, n + 1);
            // Live answered, but not with the alert page: every part is unread, so it is partial, never a pass.
            assert.equal(back.json().verdict, 'partial');
            assert.equal(back.json().ok, false);
            assert.ok(back.json().contrast.every((c) => c.status === 'unassessed'));
        });

        await check('a reader that throws at once, or an empty page, is unreadable and does not stick', async () => {
            const lone = createLivePageLint({ liveUrl: 'https://openvibe.live', readPage: () => { throw new Error('boom'); }, now: () => clock });
            await assert.rejects(lone.report('scene', 'vibe'), { code: 'overlay.page_unreadable' });
            clock += RETRY_MS;
            await assert.rejects(lone.report('scene', 'vibe'), { code: 'overlay.page_unreadable' });
            const empty = createLivePageLint({ liveUrl: 'https://openvibe.live', readPage: async () => ({ html: '  ' }), now: () => clock });
            await assert.rejects(empty.report('scene', 'vibe'), { code: 'overlay.page_unreadable' });
        });

        await check('a kind Live has no page for and a theme that is not built in are refused before any read', async () => {
            const n = reads.length;
            for (const q of ['kind=stinger&theme=vibe', 'kind=__proto__&theme=vibe', 'kind=&theme=vibe']) {
                const r = await lintOf(q);
                assert.equal(r.status, 400, q);
                assert.equal(r.json().code, 'overlay.kind_unknown');
            }
            for (const q of ['kind=scene&theme=nope', 'kind=scene&theme=../vibe', 'kind=scene']) {
                const r = await lintOf(q);
                assert.equal(r.status, 404, q);
                assert.equal(r.json().code, 'overlay.theme_unknown');
            }
            assert.equal(reads.length, n);
        });

        await check('the route is in /openapi.json', async () => {
            const doc = (await t.get('/openapi.json')).json();
            assert.ok(Object.keys(doc.paths).some((p) => p.startsWith('/api/v1/overlays/lint')), Object.keys(doc.paths).join(' '));
        });
    } finally {
        await t.close();
    }
    done();
})();
