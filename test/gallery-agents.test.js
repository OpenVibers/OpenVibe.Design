'use strict';
/**
 * Agents on the gallery (plan 254): with DESIGN_GALLERY_AGENTS=1 the gallery lists OpenVibe.Actor's public agent
 * blueprints, read from Actor's signed-out GET /api/v1/gallery, as kind Agent; each card opens that exact version on
 * Actor (/experts/<id>?version=N). What Actor answers is data: a card is escaped, one that does not fit is left out, an
 * author's account id is never shown. Off by default: no Agents chip and Actor is never asked.
 */
const assert = require('assert');
const http = require('http');
const { ulid } = require('openvibe-contracts/lib/ids');
const { boot, check, done } = require('./helpers/boot');
const { createAgentGallery, cardOf, merged, STALE_MS } = require('../server/elements/agents');

// A maker's blueprint id as Actor makes it (server/db.js newId('bp')): bp_ + ULID, upper-case Crockford letters.
const MAKER_ID = 'bp_01KD2X7M3Q9ZJ4W8V6T5R0NBHC';

const CARDS = [
    { id: 'bp_stream_producer', name: 'Stream producer', summary: 'Keeps your stream on time.', who: 'A dry, fast producer who keeps your stream on time.',
        face: { glyph: 'live', hue: 330 }, author: { type: 'service', id: 'actor' }, official: true, version: 2, tags: ['live'], installs: 3, forked_from: null },
    { id: 'bp_usr_budget', name: 'Budget <script>alert(1)</script> pal', summary: 'A budget you keep.', who: '', face: { glyph: '"><img>' },
        author: { type: 'user', id: 'usr_01JSECRETSUBJECT000000000' }, official: false, version: 1, tags: ['money'], installs: 0, forked_from: 'bp_budget_coach@1' },
    { id: MAKER_ID, name: 'Rent splitter', summary: 'Splits the rent fairly.', who: 'A calm helper who splits the rent fairly.',
        face: { glyph: 'home' }, author: { type: 'user', id: 'usr_01JSECRETSUBJECT000000001' }, official: false, version: 3, tags: ['money'], installs: 4, forked_from: null },
    { id: 'javascript:alert(1)', name: 'Bad id', version: 1 },
    { id: 'bp_no_version', name: 'No version' },
    { id: 'bp_no_name', name: '   ', version: 1 },
];

const MAKER_CARD = () => CARDS.find((c) => c.id === MAKER_ID);
const MIXER = {
    mixer: 'bot.crowd-mixer@1',
    name: 'Mixer',
    description: 'Each direction gets a vote; the most popular one wins the tick.',
    source: '// Majority vote\nfunction mix(inputs, config, state) {\n  return { axes: {} };\n}\n',
};

async function startActor(cards = CARDS) {
    const actor = { hits: 0, fail: false };
    const server = http.createServer((req, res) => {
        if (req.url !== '/api/v1/gallery') { res.writeHead(404); return res.end(); }
        actor.hits += 1;
        if (actor.fail) { res.writeHead(503, { 'content-type': 'application/json' }); return res.end('{}'); }
        res.writeHead(200, { 'content-type': 'application/json' });
        return res.end(JSON.stringify({ experts: cards }));
    });
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    actor.url = `http://127.0.0.1:${server.address().port}`;
    actor.close = () => new Promise((resolve) => server.close(resolve));
    return actor;
}

(async () => {
    const actor = await startActor();
    try {
        await check('off by default: no Agents chip, kind=agent is All, and Actor is never asked', async () => {
            const t = await boot({ env: { OV_ACTOR_INTERNAL_URL: actor.url } });
            try {
                const page = await t.get('/gallery');
                assert.strictEqual(page.status, 200, page.text);
                assert.ok(!page.text.includes('>Agents<'), 'no Agents chip');
                const asked = await t.get('/gallery?kind=agent');
                assert.strictEqual(asked.status, 200);
                assert.ok(!asked.text.includes('Stream producer'));
                assert.strictEqual(actor.hits, 0, 'Actor was not asked');
            } finally { await t.close(); }
        });

        let clock = Date.now();
        const t = await boot({ now: () => clock, env: { DESIGN_GALLERY_AGENTS: '1', OV_ACTOR_INTERNAL_URL: actor.url, OV_ACTOR_URL: 'https://openvibe.actor' } });
        try {
            await check('on: the Agents chip counts Actor\'s public agents, each card opens its version on Actor', async () => {
                const page = await t.get('/gallery?kind=agent');
                assert.strictEqual(page.status, 200, page.text);
                assert.match(page.text, /Agents<\/span><span class="el-g-n">3</);
                assert.ok(page.text.includes('href="https://openvibe.actor/experts/bp_stream_producer?version=2"'), 'the exact version on Actor');
                assert.ok(page.text.includes('href="https://openvibe.actor/experts/bp_usr_budget?version=1"'));
                assert.ok(page.text.includes('A dry, fast producer who keeps your stream on time.'));
                assert.ok(page.text.includes('OpenVibe · version 2 · 3 installs'));
                assert.ok(page.text.includes('A maker · version 1 · 0 installs'));
                assert.ok(page.text.includes('Agent · Remix'));
            });

            await check('a maker\'s blueprint (bp_ + ULID, as Actor makes it) is listed and opens its version on Actor', async () => {
                const page = await t.get('/gallery?kind=agent');
                assert.ok(page.text.includes('Rent splitter'), 'the maker\'s agent is listed');
                assert.ok(page.text.includes(`href="https://openvibe.actor/experts/${MAKER_ID}?version=3"`), 'its exact version on Actor');
                assert.ok(page.text.includes('A maker · version 3 · 4 installs'));
                assert.ok(!page.text.includes('usr_01JSECRETSUBJECT'));
                const found = await t.get('/gallery?q=rent');
                assert.ok(found.text.includes('Rent splitter'), 'search under All finds it');
            });

            await check('Actor\'s words are data: escaped, a card that does not fit left out, no author account id', async () => {
                const page = await t.get('/gallery?kind=agent');
                assert.ok(page.text.includes('Budget &lt;script&gt;alert(1)&lt;/script&gt; pal'));
                assert.ok(!page.text.includes('<script>alert(1)'));
                assert.ok(!page.text.includes('"><img>'), 'an odd glyph name is not drawn');
                assert.ok(!page.text.includes('javascript:') && !page.text.includes('Bad id') && !page.text.includes('No version'));
                assert.ok(!page.text.includes('usr_01JSECRETSUBJECT'), 'the author\'s account id is never shown');
            });

            await check('All lists them after Design\'s own and counts them; search reads their words', async () => {
                const all = await t.get('/gallery');
                assert.match(all.text, /All<\/span><span class="el-g-n">3</);
                assert.ok(all.text.includes('Stream producer'));
                const found = await t.get('/gallery?kind=agent&q=producer');
                assert.match(found.text, /Agents<\/span><span class="el-g-n">1</);
                assert.ok(found.text.includes('Stream producer') && !found.text.includes('Budget'));
            });

            await check('Actor is asked once a minute; when it fails the last list stays, and with none the tab says so', async () => {
                const before = actor.hits;
                await t.get('/gallery?kind=agent');
                assert.strictEqual(actor.hits, before, 'kept a minute');
                actor.fail = true;
                clock += 61_000;
                const stale = await t.get('/gallery?kind=agent');
                assert.strictEqual(actor.hits, before + 1);
                assert.ok(stale.text.includes('Stream producer'), 'the last good list stays');

                const t2 = await boot({ env: { DESIGN_GALLERY_AGENTS: '1', OV_ACTOR_INTERNAL_URL: actor.url } });
                try {
                    const page = await t2.get('/gallery?kind=agent');
                    assert.strictEqual(page.status, 200, page.text);
                    assert.ok(page.text.includes('Agents could not be read'));
                    const all = await t2.get('/gallery');
                    assert.strictEqual(all.status, 200, 'the rest of the gallery still serves');
                    assert.doesNotMatch(all.text, /Agents<\/span><span class="el-g-n"[^>]*>0</, 'an unread count is not a 0');
                    assert.match(all.text, /Agents<\/span><span class="el-g-n" aria-hidden="true">–<\/span><span class="dv-visually-hidden">could not be read</);
                } finally { await t2.close(); }
            });

            await check('while Actor stays down the last list is shown five minutes at most: a deleted agent does not stay listed', async () => {
                // Actor has been failing since the check above; the list was read more than a minute before that.
                clock += STALE_MS;
                const page = await t.get('/gallery?kind=agent');
                assert.strictEqual(page.status, 200, page.text);
                assert.ok(!page.text.includes('Stream producer'), 'the old list is no longer shown');
                assert.ok(page.text.includes('Agents could not be read'));
                actor.fail = false;
                clock += 61_000;
                const back = await t.get('/gallery?kind=agent');
                assert.ok(back.text.includes('Stream producer'), 'and Actor\'s answer is shown again once it answers');
            });
        } finally { await t.close(); }

        await check('every id Actor makes for a maker is kept; an id Actor would refuse is not', async () => {
            for (let i = 0; i < 3; i++) {
                const id = `bp_${ulid()}`;
                const c = cardOf({ id, name: 'Made', version: 1 });
                assert.ok(c && c.id === id, `${id} is kept`);
            }
            for (const id of ['bp_', 'bp_ab', 'bp_a/b', 'bp_a"b', 'bp_a b', `bp_${'A'.repeat(41)}`, 'BP_01KD2X7M3Q9ZJ4W8V6T5R0NBHC']) {
                assert.strictEqual(cardOf({ id, name: 'Made', version: 1 }), null, `${id} is left out`);
            }
        });

        await check('concurrent requests after the minute share one read of Actor', async () => {
            const waiting = [];   // every read Actor was asked for, answered together once all three requests are in
            const fetchImpl = () => new Promise((resolve) => { waiting.push(resolve); });
            const g = createAgentGallery({ config: { actor: { galleryAgents: true, url: 'http://actor.test' } }, fetchImpl, log: { warn() {} } });
            const both = Promise.all([g.all(), g.all(), g.list({ sort: 'installs' })]);
            await Promise.resolve();
            const calls = waiting.length;
            for (const answer of waiting) answer({ ok: true, json: async () => ({ experts: [CARDS[0]] }) });
            const [a, b, c] = await both;
            assert.strictEqual(calls, 1, 'Actor was asked once');
            assert.deepStrictEqual([a.length, b.length, c.length], [1, 1, 1]);
            await g.all();
            assert.strictEqual(waiting.length, 1, 'and then kept');
        });

        await check('an answer in which not one card can be read is a failed read, not "no agents"', async () => {
            // Another shape (a release beside this one that renamed its fields): Actor answers 200 with cards none of which fit.
            const other = { ok: true, json: async () => ({ experts: [{ blueprint_id: 'bp_stream_producer', title: 'Stream producer', latest: 2 }] }) };
            let clock = 0;
            let answer = { ok: true, json: async () => ({ experts: [CARDS[0]] }) };
            const g = createAgentGallery({ config: { actor: { galleryAgents: true, url: 'http://actor.test' } }, fetchImpl: async () => answer, now: () => clock, log: { warn() {} } });
            assert.deepStrictEqual((await g.all()).map((c) => c.id), ['bp_stream_producer']);
            answer = other;
            clock += 61_000;
            assert.deepStrictEqual((await g.all()).map((c) => c.id), ['bp_stream_producer'], 'the last good list stays, not an empty one');
            const fresh = createAgentGallery({ config: { actor: { galleryAgents: true, url: 'http://actor.test' } }, fetchImpl: async () => other, log: { warn() {} } });
            assert.strictEqual(await fresh.all(), null, 'with nothing kept it could not be read');
            const none = createAgentGallery({ config: { actor: { galleryAgents: true, url: 'http://actor.test' } }, fetchImpl: async () => ({ ok: true, json: async () => ({ experts: [] }) }), log: { warn() {} } });
            assert.deepStrictEqual(await none.all(), [], 'an empty gallery is still no agents');
        });

        await check('cards that do not fit never push good ones out: checked first, then cut', async () => {
            const junk = Array.from({ length: 200 }, (_, i) => ({ id: `bad id ${i}`, name: 'x', version: 1 }));
            const fetchImpl = async () => ({ ok: true, json: async () => ({ experts: [...junk, CARDS[0], MAKER_CARD()] }) });
            const g = createAgentGallery({ config: { actor: { galleryAgents: true, url: 'http://actor.test' } }, fetchImpl, log: { warn() {} } });
            assert.deepStrictEqual((await g.all()).map((c) => c.id), ['bp_stream_producer', MAKER_ID]);
        });

        await check('under All, Design\'s own keep the database\'s exact order (its averages are rounded for display)', async () => {
            // 4.44 and 4.36 both show as 4.4; the database put the 4.44 one first, and the merge must not swap them.
            const local = [{ kind: 'element', name: 'a', rating: { average: 4.4, count: 1 }, created_at: '2026-12-01T00:00:00Z' },
                { kind: 'element', name: 'b', rating: { average: 4.4, count: 9 }, created_at: '2026-12-02T00:00:00Z' },
                { kind: 'element', name: 'c', rating: { average: null, count: 0 }, created_at: '2026-12-01T00:00:00Z' }];
            const agents = [{ kind: 'agent', name: 'z', installs: 0, at: Date.parse('2026-12-05T00:00:00Z') }];
            assert.deepStrictEqual(merged(local, agents, 'rating').map((x) => x.name), ['a', 'b', 'z', 'c']);
        });

        await check('Newest, Most installed and Best rated rank Design\'s listings and agents together, on All and on Agents', async () => {
            const day = 86_400_000;
            const T = Date.UTC(2026, 11, 20, 12);
            const iso = (ms) => new Date(ms).toISOString();
            // Actor's own order (OpenVibe's first, by name) is neither newest nor most installed.
            const ordered = await startActor([
                { id: 'bp_agent_popular', name: 'Agent popular', version: 1, installs: 20, official: true, updated_at: iso(T - day) },
                { id: MAKER_ID, name: 'Agent fresh', version: 1, installs: 0, updated_at: iso(T) },
            ]);
            const o = await boot({ now: () => T - 5 * day, env: { DESIGN_GALLERY_AGENTS: '1', OV_ACTOR_INTERNAL_URL: ordered.url, OV_ACTOR_URL: 'https://openvibe.actor' } });
            try {
                const alice = o.network.addUser('alice');
                const mixer = async (name, sourceId, { installs, sum, n, at }) => {
                    const r = await o.get('/api/v1/gallery/listings', { headers: { authorization: `Bearer ${o.network.userToken(alice)}` },
                        json: { document: { ...MIXER, name }, source: 'bot', source_id: sourceId } });
                    assert.strictEqual(r.status, 201, r.text);
                    await o.store.db.maybe('UPDATE design_element_listings SET installs = $2, rating_sum = $3, rating_count = $4, created_at = $5::timestamptz WHERE id = $1 RETURNING id',
                        [r.json().id, installs, sum, n, iso(at)]);
                };
                await mixer('Mixer rated', 'mix_order000001', { installs: 1, sum: 10, n: 2, at: T - 3 * day });
                await mixer('Mixer busy', 'mix_order000002', { installs: 50, sum: 0, n: 0, at: T - 2 * day });
                const order = async (path) => {
                    const text = (await o.get(path)).text;
                    return ['Mixer rated', 'Mixer busy', 'Agent popular', 'Agent fresh'].map((name) => [name, text.indexOf(`<span class="el-g-title">${name}</span>`)])
                        .filter(([, at]) => at >= 0).sort((a, b) => a[1] - b[1]).map(([name]) => name);
                };
                assert.deepStrictEqual(await order('/gallery?sort=installs'), ['Mixer busy', 'Agent popular', 'Mixer rated', 'Agent fresh']);
                assert.deepStrictEqual(await order('/gallery?sort=rating'), ['Mixer rated', 'Agent fresh', 'Agent popular', 'Mixer busy'], 'unrated agents rank as unrated listings do');
                assert.deepStrictEqual(await order('/gallery'), ['Agent fresh', 'Agent popular', 'Mixer busy', 'Mixer rated']);
                assert.deepStrictEqual(await order('/gallery?kind=agent&sort=rating'), ['Agent fresh', 'Agent popular'], 'Best rated is not Actor\'s order');
                assert.deepStrictEqual(await order('/gallery?kind=agent&sort=installs'), ['Agent popular', 'Agent fresh']);
                assert.deepStrictEqual(await order('/gallery?kind=agent'), ['Agent fresh', 'Agent popular']);
            } finally { await o.close(); await ordered.close(); }
        });
    } finally {
        await actor.close();
    }
    done();
})();
