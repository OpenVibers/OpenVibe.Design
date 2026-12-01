'use strict';
/**
 * Robot crowd mixers on the gallery (plan §H2 stage 3: "Mixers are shared on Design's gallery and remixed"). OpenVibe.Bot
 * hands over a bot.crowd-mixer@1 document with the person's own token; the gallery lists it under Robot mixers and shows
 * its code (never run here) with "Use on your robot", which opens Bot. A remix is a new mixer naming its original. A
 * mixer is never installed on a channel, tried in Design's element preview, or copied by Design's element remix.
 */
const assert = require('assert');
const { boot, check, done } = require('./helpers/boot');

const MIXER = {
    mixer: 'bot.crowd-mixer@1',
    name: 'Majority vote',
    description: 'Each direction gets a vote; the most popular one wins the tick.',
    source: '// Majority vote\nfunction mix(inputs, config, state) {\n  if (!inputs.length) return { axes: {} };\n  return { axes: { throttle: inputs.length > 1 && 2 < 3 ? 0.5 : 0 }, why: "votes" };\n}\n',
};

(async () => {
    const t = await boot({});
    const alice = t.network.addUser('alice');
    const bob = t.network.addUser('bob');
    const token = (u) => ({ authorization: `Bearer ${t.network.userToken(u)}` });
    const publish = (u, body) => t.get('/api/v1/gallery/listings', { headers: token(u), json: body });
    try {
        let listing;
        await check('Bot hands over a mixer with the person\'s token: listed under Robot mixers, its code shown as text', async () => {
            const r = await publish(alice, { document: MIXER, source: 'bot', source_id: 'mix_abcdef123' });
            assert.strictEqual(r.status, 201, r.text);
            listing = r.json();
            assert.deepStrictEqual([listing.kind, listing.source, listing.source_id, listing.author.name], ['mixer', 'bot', 'mix_abcdef123', 'alice']);
            assert.strictEqual(listing.document.source, MIXER.source, 'the code is kept exactly');
            const all = await t.get('/gallery?kind=mixer');
            assert.strictEqual(all.status, 200, all.text);
            assert.ok(all.text.includes('Majority vote') && all.text.includes('Robot mixer'));
            assert.match(all.text, /Robot mixers<\/span><span class="el-g-n">1</);
            const page = await t.get(`/gallery/${listing.slug}`);
            assert.strictEqual(page.status, 200, page.text);
            assert.ok(page.text.includes('How it decides'));
            assert.ok(page.text.includes('inputs.length &gt; 1 &amp;&amp; 2 &lt; 3'), 'the code is escaped, never markup');
            assert.ok(page.text.includes(`https://openvibe.bot/mixers/from-design/${listing.id}`), 'Use on your robot opens Bot');
            assert.ok(!page.text.includes('Try it') && !page.text.includes('Install mixer'), 'no element preview or channel install');
            const api = (await t.get('/api/v1/gallery/listings?kind=mixer')).json();
            assert.deepStrictEqual(api.listings.map((l) => l.id), [listing.id]);
        });

        await check('a mixer is never installed on a channel, tried as an element, or copied by Design\'s remix', async () => {
            for (const path of ['install', 'remix']) {
                const r = await t.get(`/gallery/${listing.slug}/${path}`, { headers: token(bob), body: 'key=' });
                assert.strictEqual(r.status, 303, `${path}: ${r.text}`);
                assert.strictEqual(r.headers.get('location'), `/gallery/${listing.slug}`, path);
            }
            const tried = await t.get(`/gallery/${listing.slug}/try`);
            assert.strictEqual(tried.status, 303);
            assert.strictEqual((await t.ctx.gallery.list({ kind: 'mixer' })).length, 1, 'nothing was copied');
        });

        await check('a remix is the new code, naming its original; a remix of something that is not a mixer is refused', async () => {
            const changed = { ...MIXER, name: 'Majority vote, gentler', source: MIXER.source.replace('0.5', '0.3') };
            const r = await publish(bob, { document: changed, source: 'bot', source_id: 'mix_bob1234567', remix_of: listing.id });
            assert.strictEqual(r.status, 201, r.text);
            const remix = r.json();
            assert.deepStrictEqual([remix.remix_of, remix.source, remix.author.name], [listing.id, 'bot', 'bob']);
            assert.ok(remix.document.source.includes('0.3'), 'the remix keeps its own code');
            const page = await t.get(`/gallery/${remix.slug}`);
            assert.ok(page.text.includes(`A remix of <a href="/gallery/${listing.id}">`));
            const missing = await publish(bob, { document: changed, source: 'bot', remix_of: 'del_nothing' });
            assert.strictEqual(missing.status, 404, missing.text);
        });

        await check('the gallery\'s checks: a name, code that defines mix, no links in the words, no price, not too long', async () => {
            const bad = async (doc, why) => {
                const r = await publish(alice, { document: { ...MIXER, ...doc }, source: 'bot' });
                assert.strictEqual(r.status, 422, `${why}: ${r.text}`);
            };
            await bad({ name: '' }, 'no name');
            await bad({ source: 'return 1;' }, 'no mix');
            await bad({ description: 'see https://example.com' }, 'a link');
            await bad({ price_cents: 100 }, 'a price');
            await bad({ source: `function mix(){}\n${'x'.repeat(20001)}` }, 'too long');
            assert.strictEqual((await publish(bob, { document: MIXER })).status, 201, 'any signed-in person may share one');
            assert.strictEqual((await t.get('/api/v1/gallery/listings', { json: { document: MIXER, source: 'bot' } })).status, 401, 'signed out: no');
        });
    } finally {
        await t.close();
    }
    done();
})();
