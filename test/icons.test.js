'use strict';
// /icons: the OpenVibe glyphs (plan L32, 2026-10-31). The page shows every glyph with the Font Awesome names it stands
// for and is whole without JavaScript; each glyph is a standalone SVG anyone may fetch; the registry is data; a signed-in
// person asks OpenVibe.AI for drafts, which pass the validator before they are kept; only an admin reviews them, and
// only approved drafts are public.
const assert = require('node:assert/strict');
const { boot, check, done } = require('./helpers/boot');
const glyphs = require('openvibe-shared/glyphs');
const { createIconRoutes } = require('../server/http/icons');
const { clean, cleanSolid } = require('../server/glyphs/validate');
const { stillFontAwesome } = require('../server/views/icons');

const ORIGIN = 'https://openvibe.design';
const asked = [];
let answer = '';
const ai = {
    enabled: true,
    text: async (req) => { asked.push(req); return { text: answer, provider: 'fake', model: 'fake-draw-1', run_id: 'run_1' }; },
    slotPlan: async () => ({ slots: [] }),
    // One drawing model on Exchange, so the ways that draw are offered (and not refused).
    exchangeCatalog: async ({ kind }) => ({ models: kind === 'chat' ? [{ slug: 'fake-draw-1', name: 'Fake draw', offers: [{ provider: 'fake', model: 'fake-draw-1' }] }] : [] }),
};
const form = (fields) => ({ body: new URLSearchParams(fields).toString(), headers: { 'content-type': 'application/x-www-form-urlencoded' } });

(async () => {
    assert.equal(typeof createIconRoutes, 'function');
    const t = await boot({ ai });
    const ana = t.network.addUser('ana');
    const boss = t.network.addUser('boss', { role: 'admin' });
    try {
        await check('the page shows every glyph with its Font Awesome names, the finder and the sheet', async () => {
            const res = await t.get('/icons');
            assert.equal(res.status, 200);
            const html = res.text;
            assert.ok(html.includes('<h1 class="ic-h1">One hand for every icon.</h1>'), 'its heading');
            assert.equal((html.match(/class="ic-tile"/g) || []).length, glyphs.NAMES.length, 'one tile a glyph');
            const eye = Object.entries(glyphs.FA).filter(([, g]) => g === 'eye').map(([fa]) => fa);
            assert.ok(eye.length && html.includes(`data-name="eye" data-fa="${eye.join(' ')}"`), 'a tile carries its Font Awesome names for the search');
            assert.ok(html.includes(`<path d="${glyphs.path('eye').match(/d="([^"]+)"/)[1]}"`), 'the glyph is drawn on the server');
            assert.ok(html.includes('<form class="ic-tools" method="get" action="/icons#ic-all" role="search" data-ic-tools>'), 'the finder is a form: it works without script');
            assert.ok(html.includes('<dialog class="ic-sheet" data-ic-sheet'), 'the one-glyph sheet');
            assert.ok(html.includes('/css/icons.css') && html.includes('/js/icons.js'), 'its style and script');
            assert.ok(html.includes('id="draw"') && html.includes('action="/icons/draft"'), 'Draw an icon');
            assert.ok(!html.includes('Waiting for review'), 'no review list for a visitor');
            assert.ok(html.includes('/shared/ov-glyphs.js'), 'the drop-in snippet');
        });

        await check('what is still Font Awesome: uncovered names only, brand logos aside, most used first', async () => {
            const left = stillFontAwesome();
            assert.ok(left.length > 0);
            for (const n of left) assert.equal(glyphs.fromFa(n.name), null, `${n.name} has no glyph`);
            assert.ok(!left.some((n) => n.name === 'youtube' || n.name === 'github'), 'brands stay theirs');
            for (let i = 1; i < left.length; i++) assert.ok(left[i - 1].uses >= left[i].uses, 'most used first');
            const html = (await t.get('/icons')).text;
            assert.ok(html.includes(`href="/icons?draw=${encodeURIComponent(left[0].name)}#draw"`), 'each one links to Draw an icon');
        });

        await check('one glyph is a standalone SVG anyone may fetch; an unknown name is a 404', async () => {
            const res = await t.get('/icons/eye.svg');
            assert.equal(res.status, 200);
            assert.match(res.headers.get('content-type'), /^image\/svg\+xml/);
            assert.equal(res.headers.get('access-control-allow-origin'), '*');
            assert.equal(res.text, glyphs.svg('eye', { size: 24, title: 'eye' }));
            assert.equal((await t.get('/icons/not-a-glyph.svg')).status, 404);
            assert.equal((await t.get('/icons/EYE.svg')).status, 404);
        });

        await check('the registry is data', async () => {
            const res = await t.get('/api/v1/glyphs');
            assert.equal(res.status, 200);
            assert.equal(res.headers.get('access-control-allow-origin'), '*');
            const j = res.json();
            assert.equal(j.count, glyphs.NAMES.length);
            const eye = j.glyphs.find((g) => g.name === 'eye');
            assert.equal(eye.svg, glyphs.path('eye'));
            assert.ok(eye.fa.includes('eye'));
            assert.equal(j.fa['fa-eye'] || j.fa.eye, 'eye');
        });

        await check('style and name search API returns the selected glyph drawing', async () => {
            const thin = await t.get('/api/v1/glyphs/eye?style=thin');
            assert.equal(thin.status, 200);
            assert.equal(thin.json().style, 'thin');
            assert.equal(thin.json().svg, glyphs.path('eye'));
            assert.equal(thin.json().strokeWidth, 1);
            const bad = await t.get('/api/v1/glyphs/eye?style=unknown');
            assert.equal(bad.status, 422);
            const search = await t.get('/api/v1/glyphs/search?q=eye');
            assert.equal(search.status, 200);
            assert.ok(search.json().glyphs.some((g) => g.name === 'eye'));
        });

        await check('the validator keeps strokes on the grid and refuses anything else', async () => {
            const ok = clean('<path d="M4 12h16"/><circle cx="12" cy="12" r="8"/>');
            assert.ok(ok.ok, ok.why);
            assert.equal(ok.svg, '<path d="M4 12h16"/><circle cx="12" cy="12" r="8"/>');
            for (const [bad, what] of [
                ['<script>alert(1)</script>', 'a script'],
                ['<path d="M4 12h16" onload="x()"/>', 'a handler'],
                ['<image href="https://x.test/a.png"/>', 'an image'],
                ['<path d="M4 12h16" style="fill:red"/>', 'a style'],
                ['<path d="M400 12h16"/>', 'off the grid'],
                [Array.from({ length: 12 }, (_, i) => `<line x1="2" y1="${i + 2}" x2="22" y2="${i + 2}"/>`).join(''), 'too many shapes'],
                ['', 'nothing'],
            ]) assert.equal(clean(bad).ok, false, what);
        });

        await check('a solid twin: filled shapes, evenodd holes and class="ln" lines, nothing else', async () => {
            const ok = cleanSolid('<path fill-rule="evenodd" d="M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18ZM11 10h2v7h-2Z"/><path class="ln" d="M8 21h8"/>');
            assert.ok(ok.ok, ok.why);
            assert.equal(ok.svg, '<path d="M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18ZM11 10h2v7h-2Z" fill-rule="evenodd"/><path d="M8 21h8" class="ln"/>');
            for (const [bad, what] of [
                ['<path class="ln" d="M8 20h8"/>', 'lines only: nothing filled'],
                ['<path d="M4 4h4v4H4Z" fill="red"/>', 'a colour'],
                ['<path d="M4 4h4v4H4Z" class="x"/>', 'another class'],
                ['<circle cx="12" cy="12" r="8" fill-rule="evenodd"/>', 'evenodd on a circle'],
                ['<path d="M4 4h4v4H4Z" style="opacity:.5"/>', 'a style'],
            ]) assert.equal(cleanSolid(bad).ok, false, what);
            assert.equal(clean('<path fill-rule="evenodd" d="M4 4h4"/>').ok, false, 'a line drawing takes no fill rule');
        });

        await check('drawing takes this site\'s own form, signed in or not', async () => {
            const cross = await t.get('/icons/draft', { method: 'POST', as: ana, ...form({ name: 'hot-tub' }), origin: 'https://evil.test' });
            assert.equal(cross.status, 403);
            const anonCross = await t.get('/icons/draft', { method: 'POST', ...form({ name: 'hot-tub' }), origin: 'https://evil.test' });
            assert.equal(anonCross.status, 403, 'a guest\'s post must come from openvibe.design too');
            const noOrigin = await t.get('/icons/draft', { method: 'POST', ...form({ name: 'hot-tub' }) });
            assert.equal(noOrigin.status, 403, 'and say so');
            assert.equal(asked.length, 0, 'no AI call for any of them');
        });

        await check('a guest draws without signing in, inside the caps: per guest, per address, all guests', async () => {
            answer = JSON.stringify({ candidates: ['<rect x="4" y="10" width="16" height="8" rx="2"/><line x1="8" y1="4" x2="8" y2="7"/>', '<path d="M5 10h14v8H5z"/><path d="M9 6c0-1 1-1 1-2"/>'] });
            const before = asked.length;
            const page0 = await t.get('/icons');
            assert.ok(page0.text.includes('you can draw 2 icons a day as a guest'), 'the form says what a guest may do');
            const first = await t.get('/icons/draft', { method: 'POST', ...form({ name: 'kettle', sentence: 'A kettle' }), origin: ORIGIN });
            assert.equal(first.status, 303);
            assert.match(first.headers.get('location'), /^\/icons\?drafted=2&draw=kettle#draw$/);
            const cookie = (first.headers.get('set-cookie') || '').split(';')[0];
            assert.match(cookie, /^ovd_guest=[0-9a-f]{32}$/, 'a random guest id, in a cookie');
            assert.match(first.headers.get('set-cookie'), /HttpOnly/i);
            assert.equal(asked.length, before + 1);
            assert.equal(asked[asked.length - 1].person, undefined, 'a guest runs on OpenVibe\'s key, not a person\'s');
            const row = await t.store.db.maybe("SELECT subject FROM glyph_drafts WHERE name = 'kettle'");
            assert.match(row.subject, /^guest:[0-9a-f]{40}$/, 'stored under a keyed hash, never the id itself');
            const mine = await t.get('/icons', { headers: { cookie } });
            assert.ok(mine.text.includes('<h3>Your drafts, on this browser</h3>'), 'the guest sees their drafts');
            assert.match(mine.headers.get('cache-control'), /no-store/);
            const said = (r) => decodeURIComponent(String(r.headers.get('location') || '').replace(/\+/g, ' '));
            const asGuest = (f) => { const x = form(f); return { ...x, headers: { ...x.headers, cookie } }; };
            const second = await t.get('/icons/draft', { method: 'POST', ...asGuest({ name: 'teapot' }), origin: ORIGIN });
            assert.match(second.headers.get('location'), /drafted=2/);
            const third = await t.get('/icons/draft', { method: 'POST', ...asGuest({ name: 'mugs' }), origin: ORIGIN });
            assert.match(said(third), /you can draw 2 icons a day/, 'the guest\'s day is spent');
            assert.equal(asked.length, before + 2, 'and no model was asked for the third');
            // Two drawn so far from this address; two more from fresh browsers reach its four, the fifth is refused.
            const fresh = () => t.get('/icons/draft', { method: 'POST', ...form({ name: 'cups' }), origin: ORIGIN });
            assert.match(said(await fresh()), /drafted=2/);
            assert.match(said(await fresh()), /drafted=2/);
            assert.match(said(await fresh()), /this connection can draw today/, 'a new cookie does not reset the address');
            const rows = await t.store.db.many('SELECT guest, ip_hash FROM glyph_guest_draws');
            assert.ok(rows.length >= 4 && rows.every((r) => /^[0-9a-f]{40}$/.test(r.guest) && /^[0-9a-f]{40}$/.test(r.ip_hash)), 'only hashes are kept');
            await t.store.db.exec('DELETE FROM glyph_guest_draws');
            await t.store.db.exec("DELETE FROM glyph_drafts WHERE subject LIKE 'guest:%'");
            asked.length = 0;
        });

        await check('the address cap holds across midnight UTC: the day in its hash does not hand out a new four', async () => {
            // Main went red (12-23) on a run from 23:59:29 to 00:00:29 UTC: the fifth draw from one address came after
            // midnight, under the new day's hash, and was let through.
            answer = JSON.stringify({ candidates: ['<rect x="4" y="10" width="16" height="8" rx="2"/><line x1="8" y1="4" x2="8" y2="7"/>'] });
            const said = (r) => decodeURIComponent(String(r.headers.get('location') || '').replace(/\+/g, ' '));
            const fresh = () => t.get('/icons/draft', { method: 'POST', ...form({ name: 'cups' }), origin: ORIGIN });
            const was = t.ctx.now;
            try {
                t.ctx.now = () => Date.parse('2026-12-23T23:59:30Z');
                for (let i = 0; i < 4; i++) assert.match(said(await fresh()), /drafted=/, `draw ${i + 1} before midnight`);
                t.ctx.now = () => Date.parse('2026-12-24T00:00:30Z');
                assert.match(said(await fresh()), /this connection can draw today/, 'the fifth, a minute later, is refused');
                // Two days on, neither hash it is counted under is that day's: the old day is not held against it.
                t.ctx.now = () => Date.parse('2026-12-25T00:00:30Z');
                assert.match(said(await fresh()), /drafted=/, 'two days on, the old day is not counted');
            } finally {
                t.ctx.now = was;
                await t.store.db.exec('DELETE FROM glyph_guest_draws');
                await t.store.db.exec("DELETE FROM glyph_drafts WHERE subject LIKE 'guest:%'");
                asked.length = 0;
            }
        });

        await check('draws sent at once from one address stop at its cap: the counts and the insert are one step', async () => {
            // Six at once against a cap of four all counted the same rows and all went in (12-23).
            const { createGlyphDrafts } = require('../server/glyphs/drafts');
            const d = createGlyphDrafts({ db: t.store.db, ai, guests: { perGuest: 2, perAddress: 4, daily: 25 }, referenceSearch: async () => [] });
            answer = JSON.stringify({ candidates: ['<rect x="4" y="10" width="16" height="8" rx="2"/><line x1="8" y1="4" x2="8" y2="7"/>'] });
            try {
                const out = await Promise.allSettled([1, 2, 3, 4, 5, 6].map((i) => d.draft({ guest: { id: String(i).repeat(32), ipHash: 'a'.repeat(40), ipHashes: ['a'.repeat(40), 'b'.repeat(40)] }, name: 'cups' })));
                const refused = out.filter((r) => r.status === 'rejected');
                assert.equal(out.length - refused.length, 4, 'four drawn');
                assert.ok(refused.every((r) => r.reason.status === 429 && /this connection can draw today/.test(r.reason.message)), 'the other two refused by the address cap');
                assert.equal((await t.store.db.maybe('SELECT count(*)::int AS n FROM glyph_guest_draws')).n, 4, 'four recorded');
            } finally {
                await t.store.db.exec('DELETE FROM glyph_guest_draws');
                await t.store.db.exec("DELETE FROM glyph_drafts WHERE subject LIKE 'guest:%'");
                asked.length = 0;
            }
        });

        await check('OpenVibe.AI drafts candidates; the checked ones are kept, the rest refused', async () => {
            answer = '```json\n' + JSON.stringify({ candidates: [
                { line: '<path d="M5 10h14v8H5z"/><path d="M9 6c0-1 1-1 1-2M14 6c0-1 1-1 1-2"/>', solid: '<path d="M4.5 9.5h15v9h-15Z"/><path class="ln" d="M9 6c0-1 1-1 1-2M14 6c0-1 1-1 1-2"/>' },
                { line: '<rect x="4" y="10" width="16" height="8" rx="2"/><line x1="8" y1="4" x2="8" y2="7"/>', solid: '<rect x="4" y="10" width="16" height="8" rx="2" fill="red"/>' },
                '<path d="M5 10h14v8H5z" onclick="steal()"/>',
                '<rect x="4" y="10" width="16" height="8" rx="2"/><line x1="8" y1="4" x2="8" y2="7"/>',
            ] }) + '\n```';
            const res = await t.get('/icons/draft', { method: 'POST', as: ana, ...form({ name: 'hot-tub', sentence: 'A tub with steam over it' }), origin: ORIGIN });
            assert.equal(res.status, 303);
            assert.match(res.headers.get('location'), /^\/icons\?drafted=2&draw=hot-tub#draw$/);
            // Draw, measure, fix (2026-11-16): the steam is not mirrored (x 9 and 14), so the measures go back once; the
            // same drawings again end it.
            assert.equal(asked.length, 2);
            assert.match(asked[1].prompt, /mirror ↔ 0\.9\d\d/, 'what was off went back to the model');
            assert.ok(asked[0].prompt.includes('hot-tub') && asked[0].prompt.includes('A tub with steam over it'));
            assert.deepEqual(asked[0].target, { service: 'design', type: 'glyph_draft', id: 'hot-tub' });
            const page = await t.get('/icons?drafted=2&draw=hot-tub', { as: ana });
            assert.ok(page.text.includes('2 candidates drawn'), 'the notice');
            assert.ok(page.text.includes('<h3>Your drafts</h3>'), 'their drafts');
            assert.equal((page.text.match(/class="ic-draft is-draft"/g) || []).length, 2);
            assert.ok(page.text.includes('value="hot-tub"'), 'the form keeps the name');
            assert.ok(!page.text.includes('onclick="steal()"'), 'the refused one is nowhere');
            assert.ok(!page.text.includes('Waiting for review'), 'not a reviewer');
            // Each kept drawing has its solid twin when that passed its own checks; a failing twin costs the drawing nothing.
            const twin = page.text.match(/<svg class="is-solid"[^>]*>[\s\S]*?<\/svg>/);
            assert.ok(twin && twin[0].includes('class="ln"') && twin[0].includes('<path'), 'the fitted solid twin is drawn beside its line drawing');
            assert.ok(!page.text.includes('fill="red"'), 'a twin that failed its checks is not kept');
            assert.ok(asked[0].system.includes('solid twin'), 'the model is asked for the twins');
        });

        await check('a bad name or an empty answer says so, without a stored draft', async () => {
            const bad = await t.get('/icons/draft', { method: 'POST', as: ana, ...form({ name: 'Hot Tub!' }), origin: ORIGIN });
            assert.equal(bad.status, 303);
            assert.match(new URLSearchParams(bad.headers.get('location').split('?')[1]).get('error'), /^a name is 2 to 32/);
            answer = 'I cannot draw that.';
            const none = await t.get('/icons/draft', { method: 'POST', as: ana, ...form({ name: 'cloud-sync' }), origin: ORIGIN });
            assert.match(none.headers.get('location'), /drafted=0/);
            const page = await t.get('/icons?drafted=0', { as: ana });
            assert.ok(page.text.includes('No candidate passed the checks'));
        });

        let ids = [];
        await check('only an admin sees and reviews the waiting drafts', async () => {
            const asAna = await t.get('/api/v1/glyphs/drafts?status=draft', { as: ana });
            assert.equal(asAna.status, 403);
            const waiting = await t.get('/api/v1/glyphs/drafts?status=draft', { as: boss });
            assert.equal(waiting.status, 200);
            ids = waiting.json().drafts.map((d) => d.id);
            assert.equal(ids.length, 2);
            const page = await t.get('/icons', { as: boss });
            assert.ok(page.text.includes('Waiting for review'));
            assert.equal((page.text.match(/action="\/icons\/drafts\/gd_[0-9a-f]+\/review"/g) || []).length, 4, 'approve and reject on each');
            const notAdmin = await t.get(`/icons/drafts/${ids[0]}/review`, { method: 'POST', as: ana, ...form({ action: 'approve' }), origin: ORIGIN });
            assert.equal(notAdmin.status, 403);
            const cross = await t.get(`/icons/drafts/${ids[0]}/review`, { method: 'POST', as: boss, ...form({ action: 'approve' }), origin: 'https://evil.test' });
            assert.equal(cross.status, 403);
            const ok = await t.get(`/icons/drafts/${ids[0]}/review`, { method: 'POST', as: boss, ...form({ action: 'approve' }), origin: ORIGIN });
            assert.equal(ok.status, 303);
            assert.match(ok.headers.get('location'), /reviewed=approved/);
            const no = await t.get(`/icons/drafts/${ids[1]}/review`, { method: 'POST', as: boss, ...form({ action: 'reject' }), origin: ORIGIN });
            assert.match(no.headers.get('location'), /reviewed=rejected/);
            const missing = await t.get('/icons/drafts/gd_0000000000000000/review', { method: 'POST', as: boss, ...form({ action: 'approve' }), origin: ORIGIN });
            assert.match(new URLSearchParams(missing.headers.get('location').split('?')[1]).get('error'), /^no such draft/);
        });

        await check('approved drafts are public data for openvibe-shared to take in; the others are not', async () => {
            const res = await t.get('/api/v1/glyphs/drafts');
            assert.equal(res.status, 200);
            const list = res.json().drafts;
            assert.equal(list.length, 1);
            assert.equal(list[0].id, ids[0]);
            assert.equal(list[0].name, 'hot-tub');
            assert.equal(list[0].status, 'approved');
            assert.ok(clean(list[0].svg).ok, 'what is served passed the validator');
            assert.ok('solid_svg' in list[0], 'each draft carries its solid twin (or null), for the Shared pull');
            assert.ok(!('subject' in list[0]), 'who asked stays private');
            assert.equal((await t.get('/api/v1/glyphs/drafts?status=rejected')).status, 403);
            assert.equal((await t.get('/api/v1/glyphs/drafts?status=nope', { as: boss })).status, 422);
        });

        await check('llms-full.txt (SEO-33): the site in full, from the same descriptor as llms.txt', async () => {
            const r = await t.get('/llms-full.txt');
            assert.strictEqual(r.status, 200);
            assert.match(r.headers.get('content-type') || '', /^text\/plain/);
            assert.ok(r.text.startsWith('# OpenVibe.Design'), r.text.slice(0, 60));
            assert.ok(r.text.length > 500, `${r.text.length} characters`);
            assert.match(r.text, /## About\n\n### /);
        });

        await check('it is in the navbar, the sitemap and llms.txt', async () => {
            assert.ok((await t.get('/sitemap.xml')).text.includes('/icons</loc>'), 'sitemap');
            assert.ok((await t.get('/llms.txt')).text.includes('/icons'), 'llms.txt');
            const page = await t.get('/icons');
            assert.ok(/"href":"\/make"[^}]*"active":true/.test(page.text), 'the bar marks the Make door');
            assert.match(page.text, /<a href="\/make">Make<\/a>[\s\S]*?aria-current="page">Icons</, 'and the breadcrumb says where it sits');
        });

        await check('the ways to draw: the API lists them, the page offers them, a guest gets the one-call ways', async () => {
            const api = await t.get('/api/v1/glyphs/methods');
            assert.equal(api.status, 200);
            const ways = JSON.parse(api.text);
            assert.deepEqual(ways.methods.map((m) => m.id), ['auto', 'shape', 'refine', 'write', 'trace', 'harness']);
            assert.ok(ways.models && Array.isArray(ways.models.draw) && Array.isArray(ways.models.image) && Array.isArray(ways.models.vision) && Array.isArray(ways.harnesses));
            const signed = await t.get('/icons', { as: ana });
            assert.ok(signed.text.includes('How to draw it') && signed.text.includes('name="model"') && signed.text.includes('value="harness"'), 'every way and its pickers');
            const guestPage = await t.get('/icons');
            assert.ok(guestPage.text.includes('How to draw it') && !guestPage.text.includes('name="model"') && !guestPage.text.includes('value="refine"') && !guestPage.text.includes('value="harness"'), 'a guest: Auto, an exact shape or Draw');
            const before = asked.length;
            const gear = await t.get('/icons/draft', { method: 'POST', as: ana, ...form({ name: 'settings', sentence: 'Your settings' }), origin: ORIGIN });
            assert.equal(gear.status, 303);
            assert.match(gear.headers.get('location'), /drafted=[1-9]/, 'Auto computes the exact gear');
            assert.equal(asked.length, before, 'with no model at all');
        });

        await check('the lists cannot be read at all: the fallback keeps the drawing ways, it does not read the failure as no model', async () => {
            const methods = require('../server/glyphs/methods');
            methods.options.reset();
            ai.exchangeCatalog = async () => ({ models: [null] });   // an answer the options cannot be built from
            try {
                const ways = JSON.parse((await t.get('/api/v1/glyphs/methods')).text);
                assert.deepEqual(ways.methods.filter((m) => m.available).map((m) => m.id), ['auto', 'shape', 'refine', 'write', 'trace']);
                assert.match(ways.methods.find((m) => m.id === 'auto').what, /draw, measure and fix/);
                const page = (await t.get('/icons', { as: ana })).text;
                assert.ok(page.includes('value="refine"') && page.includes('value="write"'), 'the page still offers Draw and Draw, measure, fix');
            } finally { delete ai.exchangeCatalog; methods.options.reset(); }
        });
    } finally {
        await t.close();
    }
    done();
})().catch((err) => { console.error(err); process.exit(1); });
