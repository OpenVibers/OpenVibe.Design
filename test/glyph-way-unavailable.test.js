'use strict';
// Plan 147: a draft whose way has nothing to run on is refused on the server, by the same lists the page offers from.
//   • with no drawing model, Draw and Draw, measure, fix are refused, and so is Auto when it would fall back to a model;
//     Auto on a regular name (a gear) still makes the exact shape;
//   • a picture needs an image model and a drawing model for its line twin; a coding agent needs Codes' agents;
//   • the refusal comes before a guest's attempt or a person's day is counted, and before any model is asked;
//   • GET /api/v1/glyphs/methods marks the same ways available: false;
//   • a list that could not be read is not kept, so the next request reads it again;
//   • a model list that could not be read (Exchange 5xx, a timeout, an answer without models, the person's own keys
//     unreadable) is unknown, not empty: no way is refused for it, and AI's own route for the task draws it.
//   node test/glyph-way-unavailable.test.js
const assert = require('node:assert/strict');
const { boot, check, done } = require('./helpers/boot');
const { createGlyphDrafts } = require('../server/glyphs/drafts');
const methods = require('../server/glyphs/methods');
const shapes = require('../server/glyphs/shapes');

const ORIGIN = 'https://openvibe.design';
const NO_MODEL = /No model can draw icons here right now/;
const doc = (slug) => ({ slug, name: slug, offers: [{ provider: 'p', model: slug, price: { in: 1, out: 2 } }] });
const lists = ({ draw = [], image = [], harnesses = [] } = {}) => methods.available({ methods: methods.METHODS, models: { draw, image, vision: [] }, harnesses });
const fakeDb = () => {
    const sql = [];
    return { sql, async maybe(q) { sql.push(q); return { n: 0 }; }, async exec(q) { sql.push(q); }, async many() { return []; } };
};
const drawn = { provider: 'stub', model: 'stub-model', text: JSON.stringify({ candidates: [{ line: shapes.star() }] }) };

(async () => {
    await check('the rule: every way the lists mark unavailable is refused, and only those', async () => {
        const cases = [lists(), lists({ draw: [{ id: 'm' }] }), lists({ image: [{ id: 'i' }] }), lists({ harnesses: [{ id: 'h' }] }),
            lists({ draw: [{ id: 'm' }], image: [{ id: 'i' }], harnesses: [{ id: 'h' }] })];
        for (const o of cases) {
            for (const m of o.methods) assert.equal(m.available, !methods.refusal(o, m.id), `${m.id}: the page and the server agree`);
        }
        const none = lists();
        assert.deepEqual(none.methods.filter((m) => !m.available).map((m) => m.id), ['refine', 'write', 'trace', 'harness']);
        assert.match(methods.refusal(none, 'write'), NO_MODEL);
        assert.match(methods.refusal(lists({ image: [{ id: 'i' }] }), 'trace'), NO_MODEL, 'a picture without a model for its line twin');
        assert.match(methods.refusal(lists({ draw: [{ id: 'm' }] }), 'trace'), /No picture model/);
        assert.match(methods.refusal(lists({ draw: [{ id: 'm' }] }), 'harness'), /No coding agent/);
        assert.equal(methods.refusal(none, 'shape'), null);
    });

    await check('draft(): no drawing model refuses the drawing ways and Auto\'s fallback, before any cap or model', async () => {
        const calls = [];
        const ai = { enabled: true, async text(a) { calls.push(a); return drawn; }, async image() { calls.push('image'); throw new Error('no'); } };
        const db = fakeDb();
        const d = createGlyphDrafts({ db, ai, referenceSearch: async () => { calls.push('references'); return []; } });
        const ways = lists();
        for (const method of ['auto', 'write', 'refine']) {
            await assert.rejects(d.draft({ subject: 'usr_1', name: 'hot-tub', method, ways }), (err) => err.status === 409 && err.code === 'design.glyph_way_unavailable' && NO_MODEL.test(err.message), method);
        }
        await assert.rejects(d.draft({ subject: 'usr_1', name: 'hot-tub', sourceSvg: '<path d="M5 12h14"/>', ways }), NO_MODEL, 'a solid twin needs a model too');
        await assert.rejects(d.draft({ subject: 'usr_1', name: 'hot-tub', method: 'trace', ways }), /No picture model/);
        await assert.rejects(d.draft({ subject: 'usr_1', name: 'hot-tub', method: 'harness', harness: 'codex', token: 'tok', ways }), /No coding agent/);
        const guest = { id: 'c'.repeat(32), ipHash: 'h' };
        await assert.rejects(d.draft({ guest, name: 'kettle', ways }), NO_MODEL, 'a guest\'s Auto too');
        assert.deepEqual(calls, [], 'no model and no reference search was asked');
        assert.deepEqual(db.sql, [], 'no day counted and no guest attempt recorded');
        // Auto on a regular name needs no model: the exact gear.
        const gear = await d.draft({ subject: 'usr_1', name: 'settings', ways });
        assert.equal(gear.method, 'shape');
        assert.ok(gear.kept.length >= 1);
        assert.deepEqual(calls, []);
        // With a drawing model on the lists, Draw runs.
        const out = await d.draft({ subject: 'usr_1', name: 'star', method: 'write', ways: lists({ draw: [{ id: 'm' }] }) });
        assert.equal(out.method, 'write');
        assert.equal(calls.filter((c) => c && c.task === 'design.icon').length, 1);
    });

    await check('a list that could not be read is not kept for the next request', async () => {
        methods.options.reset();
        let fail = true;
        const ai = { async exchangeCatalog({ kind }) { if (fail) throw new Error('Exchange is down'); return { models: kind === 'chat' ? [doc('gpt-5')] : [] }; } };
        const log = { warn() {} };
        const first = await methods.options({ ai, log });
        assert.deepEqual(first.unread, ['draw', 'image'], 'the lists that could not be read are named');
        assert.equal(methods.refusal(first, 'write'), null, 'a list that could not be read is not a list with nothing on it');
        fail = false;
        const next = await methods.options({ ai, log });
        assert.deepEqual(next.models.draw.map((m) => m.id), ['gpt-5'], 'read again, not five minutes of the failure');
        assert.equal(methods.refusal(next, 'write'), null);
        assert.equal(next.unread, undefined);
        methods.options.reset();
    });

    await check('an unread model list refuses nothing; an empty one that was read still refuses', async () => {
        const log = { warn() {} };
        const timeout = Object.assign(new Error('OpenVibe.AI did not answer in time.'), { name: 'TimeoutError', status: 502 });
        for (const [what, exchangeCatalog] of [
            ['a 5xx', async () => { throw Object.assign(new Error('OpenVibe.AI answered 503'), { status: 502 }); }],
            ['a timeout', async () => { throw timeout; }],
            ['an answer without models', async () => ({ error: 'maintenance' })],
        ]) {
            methods.options.reset();
            const o = await methods.options({ ai: { exchangeCatalog }, log });
            assert.deepEqual(o.unread, ['draw', 'image'], what);
            for (const way of ['write', 'refine', 'trace']) assert.equal(methods.refusal(o, way), null, `${what}: ${way}`);
            assert.deepEqual(o.methods.filter((m) => !m.available).map((m) => m.id), ['harness'], `${what}: the page offers the same ways`);
        }
        // Exchange read fine and sells no drawing model; the person's own keys could not be read: not known to be none.
        methods.options.reset();
        const ai = { async exchangeCatalog() { return { models: [] }; }, async choices() { throw new Error('OpenVibe.AI could not be reached.'); } };
        const mine = await methods.options({ ai, log, token: 'tok' });
        assert.deepEqual(mine.unread, ['draw', 'image']);
        assert.equal(methods.refusal(mine, 'write'), null);
        // Both read, both empty: refused, as before.
        methods.options.reset();
        const none = await methods.options({ ai: { ...ai, async choices() { return { options: { keys: [], machines: [] } }; } }, log, token: 'tok' });
        assert.equal(none.unread, undefined);
        assert.match(methods.refusal(none, 'write'), NO_MODEL);
        methods.options.reset();
    });

    // Through the routes: an AI with no Exchange catalogue (no drawing model anywhere) and no person's keys.
    const asked = [];
    const ai = { enabled: true, async text(a) { asked.push(a); return drawn; }, slotPlan: async () => ({ slots: [] }) };
    methods.options.reset();
    const t = await boot({ ai });
    const ana = t.network.addUser('ana');
    const form = (fields) => ({ body: new URLSearchParams(fields).toString(), headers: { 'content-type': 'application/x-www-form-urlencoded' } });
    try {
        await check('the API and the form refuse the way the page does not offer, with a plain message', async () => {
            const ways = (await t.get('/api/v1/glyphs/methods')).json();
            assert.deepEqual(ways.methods.filter((m) => m.available === false).map((m) => m.id), ['refine', 'write', 'trace'], 'the page leaves these out');
            const page = await t.get('/icons', { as: ana });
            assert.ok(!page.text.includes('value="write"') && !page.text.includes('value="refine"'), 'not on the page');
            const post = (json) => t.get('/api/v1/glyphs/draft', { method: 'POST', as: ana, json, origin: ORIGIN });
            // Two at once: both refused, nothing counted.
            const [a, b] = await Promise.all([post({ name: 'hot-tub', method: 'write' }), post({ name: 'hot-tub' })]);
            for (const res of [a, b]) {
                assert.equal(res.status, 409, res.text.slice(0, 200));
                assert.equal(res.json().code, 'design.glyph_way_unavailable');
                assert.match(res.json().detail, NO_MODEL);
            }
            const guest = await t.get('/icons/draft', { method: 'POST', ...form({ name: 'kettle' }), origin: ORIGIN });
            assert.equal(guest.status, 303);
            assert.match(new URLSearchParams(guest.headers.get('location').split('?')[1].split('#')[0]).get('error'), NO_MODEL);
            const signed = await t.get('/icons/draft', { method: 'POST', as: ana, ...form({ name: 'kettle', method: 'refine' }), origin: ORIGIN });
            assert.match(new URLSearchParams(signed.headers.get('location').split('?')[1].split('#')[0]).get('error'), NO_MODEL);
            assert.equal(asked.length, 0, 'no model was asked');
            assert.equal(Number((await t.store.db.maybe('SELECT count(*)::int AS n FROM glyph_guest_draws')).n), 0, 'the guest\'s day is untouched');
            assert.equal(Number((await t.store.db.maybe('SELECT count(*)::int AS n FROM glyph_drafts')).n), 0);
            // An exact shape still works.
            const gear = await post({ name: 'settings' });
            assert.equal(gear.status, 201, gear.text.slice(0, 200));
            assert.equal(gear.json().method, 'shape');
        });
    } finally { await t.close(); }

    // Through the routes again: Exchange's catalogue answers 5xx, while AI's own route for design.icon draws.
    const drewOnRoute = [];
    const down = { enabled: true, async text(a) { drewOnRoute.push(a); return drawn; }, slotPlan: async () => ({ slots: [] }),
        async exchangeCatalog() { throw Object.assign(new Error('OpenVibe.AI answered 503'), { status: 502 }); },
        // The person's lists break outright, so a signed-in request takes icons.js's fallback lists; a guest's does not.
        get choices() { throw new Error('the choices client broke'); } };
    methods.options.reset();
    const u = await boot({ ai: down });
    const bo = u.network.addUser('bo');
    try {
        await check('a catalogue that cannot be read refuses no drawing: the page offers Draw and the drafts are drawn', async () => {
            const ways = (await u.get('/api/v1/glyphs/methods')).json();
            assert.deepEqual(ways.methods.filter((m) => m.available === false).map((m) => m.id), [], 'the page and the API keep the ways');
            const page = await u.get('/icons', { as: bo });
            assert.ok(page.text.includes('value="write"') && page.text.includes('value="refine"'));
            const post = (json) => u.get('/api/v1/glyphs/draft', { method: 'POST', as: bo, json, origin: ORIGIN });
            const [a, b] = await Promise.all([post({ name: 'hot-tub', method: 'write' }), post({ name: 'kettle', method: 'write' })]);
            for (const res of [a, b]) {
                assert.equal(res.status, 201, res.text.slice(0, 200));
                assert.equal(res.json().method, 'write');
            }
            const guest = await u.get('/icons/draft', { method: 'POST', ...form({ name: 'teapot' }), origin: ORIGIN });
            assert.equal(guest.status, 303);
            const said = new URLSearchParams(guest.headers.get('location').split('?')[1].split('#')[0]);
            assert.equal(said.get('error'), null, said.get('error') || '');
            assert.equal(said.get('drafted'), '1');
            assert.equal(drewOnRoute.length, 3);
            assert.ok(drewOnRoute.every((r) => r.task === 'design.icon' && !r.prefer), 'on AI\'s own route, no model named');
        });
    } finally { await u.close(); methods.options.reset(); }
    done();
})().catch((err) => { process.stderr.write(`${err.stack || err}\n`); process.exit(1); });
