'use strict';
/**
 * Stage games on the gallery (the stage plan's "a gallery: install and remix"). OpenVibe.Bot hands over a
 * bot.stage-game@1 document with the person's own token: a game's code, the owner's options and looks for it, and its
 * pictures and sounds by sha256. The gallery lists it under Stage games, plays Bot's recording of pretend viewers
 * playing it, shows the code as text (never run here), and "Use on your robot" opens Bot. A remix is a new game naming
 * its original. A game is never installed on a channel, tried in Design's element preview, or copied by Design's remix.
 */
const assert = require('assert');
const { boot, check, done } = require('./helpers/boot');

const SHA = 'a'.repeat(64);
const GAME = {
    game: 'bot.stage-game@1',
    name: 'Bubble Pop',
    description: 'Viewers pick a bubble and pop the sparks the streamer drops.',
    source: "// Bubble Pop\nconst kit = require('stage/kit');\nmodule.exports = { meta: { name: 'Bubble Pop' }, init(w) { w.n = 0 < 1; }, view(w) { return { sprites: [] }; } };\n",
    props: { options: { speed: 2, names: true }, styles: { pink: { body: 'shape', shape: 'blob', color: '#ff6a9a' } }, sounds: { pop: `${SHA}` } },
    assets: [{ id: SHA, ext: 'mp3', name: 'pop.mp3' }],
};

(async () => {
    const t = await boot({});
    const alice = t.network.addUser('alice');
    const bob = t.network.addUser('bob');
    const token = (u) => ({ authorization: `Bearer ${t.network.userToken(u)}` });
    const publish = (u, body) => t.get('/api/v1/gallery/listings', { headers: token(u), json: body });
    try {
        let listing;
        await check('Bot hands over a game with the person\'s token: listed under Stage games, Bot\'s recording plays, the code is text', async () => {
            const r = await publish(alice, { document: GAME, source: 'bot', source_id: 'sel_abcdef123' });
            assert.strictEqual(r.status, 201, r.text);
            listing = r.json();
            assert.deepStrictEqual([listing.kind, listing.source, listing.source_id, listing.author.name], ['game', 'bot', 'sel_abcdef123', 'alice']);
            assert.strictEqual(listing.document.source, GAME.source, 'the code is kept exactly');
            assert.deepStrictEqual(listing.document.assets, GAME.assets);
            assert.deepStrictEqual(listing.document.props, GAME.props);
            const all = await t.get('/gallery?kind=game');
            assert.strictEqual(all.status, 200, all.text);
            assert.ok(all.text.includes('Bubble Pop') && all.text.includes('Stage game'));
            assert.match(all.text, /Stage games<\/span><span class="el-g-n">1</);
            assert.ok(all.text.includes(`src="https://openvibe.bot/stage/gallery/${listing.id}?card=1" loading="lazy"`), 'its card plays the game, loaded when near the screen');
            const page = await t.get(`/gallery/${listing.slug}`);
            assert.strictEqual(page.status, 200, page.text);
            assert.ok(page.text.includes(`src="https://openvibe.bot/stage/gallery/${listing.id}"`), 'Bot\'s recording plays on the listing');
            assert.match(page.headers.get('content-security-policy'), /frame-src [^;]*https:\/\/openvibe\.bot/);
            assert.ok(page.text.includes('w.n = 0 &lt; 1'), 'the code is escaped, never markup');
            assert.ok(page.text.includes(`https://openvibe.bot/stage/from-design/${listing.id}`), 'Use on your robot opens Bot');
            assert.ok(!page.text.includes('Install game') && !page.text.includes('>Try it<'), 'no channel install or element preview');
            const api = (await t.get('/api/v1/gallery/listings?kind=game')).json();
            assert.deepStrictEqual(api.listings.map((l) => l.id), [listing.id]);
        });

        await check('a game is never installed on a channel, tried as an element, or copied by Design\'s remix', async () => {
            for (const path of ['install', 'remix']) {
                const r = await t.get(`/gallery/${listing.slug}/${path}`, { headers: token(bob), body: 'key=' });
                assert.strictEqual(r.status, 303, `${path}: ${r.text}`);
                assert.strictEqual(r.headers.get('location'), `/gallery/${listing.slug}`, path);
            }
            const tried = await t.get(`/gallery/${listing.slug}/try`);
            assert.strictEqual(tried.status, 303);
            assert.strictEqual((await t.ctx.gallery.list({ kind: 'game' })).length, 1, 'nothing was copied');
        });

        await check('a remix is its own code, naming its original; naming something that is not a game is refused', async () => {
            const changed = { ...GAME, name: 'Bubble Pop, faster', source: GAME.source.replace('0 < 1', '1 < 2') };
            const r = await publish(bob, { document: changed, source: 'bot', source_id: 'sel_bob1234567', remix_of: listing.id });
            assert.strictEqual(r.status, 201, r.text);
            const remix = r.json();
            assert.deepStrictEqual([remix.remix_of, remix.kind, remix.author.name], [listing.id, 'game', 'bob']);
            assert.ok(remix.document.source.includes('1 < 2'), 'the remix keeps its own code');
            const page = await t.get(`/gallery/${remix.slug}`);
            assert.ok(page.text.includes(`A remix of <a href="/gallery/${listing.id}">`));
            const mixer = await publish(alice, { document: { mixer: 'bot.crowd-mixer@1', name: 'Votes', source: 'function mix() { return {}; }' }, source: 'bot' });
            assert.strictEqual(mixer.status, 201, mixer.text);
            const wrong = await publish(bob, { document: changed, source: 'bot', remix_of: mixer.json().id });
            assert.strictEqual(wrong.status, 404, wrong.text);
        });

        await check('the gallery\'s checks: a name, code that sets module.exports, plain words, files by sha256, no price', async () => {
            const bad = async (doc, why) => {
                const r = await publish(alice, { document: { ...GAME, ...doc }, source: 'bot' });
                assert.strictEqual(r.status, 422, `${why}: ${r.text}`);
            };
            await bad({ name: '' }, 'no name');
            await bad({ source: 'return 1;' }, 'no module.exports');
            await bad({ description: 'see https://example.com' }, 'a link');
            await bad({ props: { options: { title: '<script>alert(1)</script>' } } }, 'markup in an option');
            await bad({ props: { options: { site: 'https://example.com' } } }, 'a link in an option');
            await bad({ assets: [{ id: 'nope', ext: 'png' }] }, 'a file that is not a sha256');
            await bad({ assets: [{ id: SHA, ext: 'exe' }] }, 'a file kind a stage never takes');
            await bad({ price_cents: 100 }, 'a price');
            await bad({ source: `module.exports = {};\n${'x'.repeat(40001)}` }, 'too long');
            assert.strictEqual((await t.get('/api/v1/gallery/listings', { json: { document: GAME, source: 'bot' } })).status, 401, 'signed out: no');
        });
    } finally {
        await t.close();
    }
    done();
})();
