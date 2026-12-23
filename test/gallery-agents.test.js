'use strict';
/**
 * Agents on the gallery (plan 254): with DESIGN_GALLERY_AGENTS=1 the gallery lists OpenVibe.Actor's public agent
 * blueprints, read from Actor's signed-out GET /api/v1/gallery, as kind Agent; each card opens that exact version on
 * Actor (/experts/<id>?version=N). What Actor answers is data: a card is escaped, one that does not fit is left out, an
 * author's account id is never shown. Off by default: no Agents chip and Actor is never asked.
 */
const assert = require('assert');
const http = require('http');
const { boot, check, done } = require('./helpers/boot');

const CARDS = [
    { id: 'bp_stream_producer', name: 'Stream producer', summary: 'Keeps your stream on time.', who: 'A dry, fast producer who keeps your stream on time.',
        face: { glyph: 'live', hue: 330 }, author: { type: 'service', id: 'actor' }, official: true, version: 2, tags: ['live'], installs: 3, forked_from: null },
    { id: 'bp_usr_budget', name: 'Budget <script>alert(1)</script> pal', summary: 'A budget you keep.', who: '', face: { glyph: '"><img>' },
        author: { type: 'user', id: 'usr_01JSECRETSUBJECT000000000' }, official: false, version: 1, tags: ['money'], installs: 0, forked_from: 'bp_budget_coach@1' },
    { id: 'javascript:alert(1)', name: 'Bad id', version: 1 },
    { id: 'bp_no_version', name: 'No version' },
    { id: 'bp_no_name', name: '   ', version: 1 },
];

async function startActor() {
    const actor = { hits: 0, fail: false };
    const server = http.createServer((req, res) => {
        if (req.url !== '/api/v1/gallery') { res.writeHead(404); return res.end(); }
        actor.hits += 1;
        if (actor.fail) { res.writeHead(503, { 'content-type': 'application/json' }); return res.end('{}'); }
        res.writeHead(200, { 'content-type': 'application/json' });
        return res.end(JSON.stringify({ experts: CARDS }));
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
                assert.match(page.text, /Agents<\/span><span class="el-g-n">2</);
                assert.ok(page.text.includes('href="https://openvibe.actor/experts/bp_stream_producer?version=2"'), 'the exact version on Actor');
                assert.ok(page.text.includes('href="https://openvibe.actor/experts/bp_usr_budget?version=1"'));
                assert.ok(page.text.includes('A dry, fast producer who keeps your stream on time.'));
                assert.ok(page.text.includes('OpenVibe · version 2 · 3 installs'));
                assert.ok(page.text.includes('A maker · version 1 · 0 installs'));
                assert.ok(page.text.includes('Agent · Remix'));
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
                assert.match(all.text, /All<\/span><span class="el-g-n">2</);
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
                    assert.strictEqual((await t2.get('/gallery')).status, 200, 'the rest of the gallery still serves');
                } finally { await t2.close(); }
            });
        } finally { await t.close(); }
    } finally {
        await actor.close();
    }
    done();
})();
