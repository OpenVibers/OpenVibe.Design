'use strict';
// Every icon and logo in one search (2027-01-02): the brands, the AI makers and our sites' marks at addresses beside
// the glyphs, with the same choices, and GET /api/v1/marks over all of them with how a post names each one.
const assert = require('node:assert/strict');
const { boot, check, done } = require('./helpers/boot');
const marks = require('../server/glyphs/marks');

(async () => {
    const t = await boot();
    try {
        await check('a brand logo has an address beside the icons, in its own colour', async () => {
            const res = await t.get('/icons/brand/twitch.svg');
            assert.equal(res.status, 200);
            assert.match(res.headers.get('content-type') || '', /image\/svg\+xml/);
            assert.equal(res.headers.get('access-control-allow-origin'), '*', 'any site may use it');
            assert.match(res.headers.get('cache-control') || '', /public/);
            assert.ok(res.text.includes('fill="#9146ff"'), 'Twitch purple by default');
            assert.ok(res.text.includes('<title>Twitch</title>'), 'named for a screen reader');
            assert.ok((await t.get('/icons/brand/twitch.svg?color=brand')).text.includes('fill="#9146ff"'), 'color=brand says the same');
            assert.ok((await t.get('/icons/brand/twitch.svg?color=ff0000')).text.includes('fill="#ff0000"'), 'or any colour asked');
        });

        await check('the same size, pad, ground, rounding and bg as a glyph', async () => {
            const svg = (await t.get('/icons/brand/github.svg?size=64&pad=25&ground=square&rounding=soft&bg=ffffff')).text;
            assert.ok(svg.includes('width="64" height="64"'), 'the size');
            assert.ok(svg.includes('viewBox="0 0 48 48"'), 'a quarter of padding on each side');
            assert.ok(svg.includes('<rect width="48" height="48" rx="5.76" fill="#ffffff"/>'), 'a soft square ground');
            assert.ok(svg.includes('translate(12 12)'), 'the logo in its middle');
            assert.equal((await t.get('/icons/brand/github.svg?ground=square&rounding=squarish')).status, 400, 'an unknown corner is refused');
            assert.equal((await t.get('/icons/brand/nobody.svg')).status, 404, 'an unknown brand is not a file');
            assert.equal((await t.get('/icons/paint/twitch.svg')).status, 404, 'nor an unknown set');
        });

        await check('a black logo stays visible on a dark ground', async () => {
            const onDark = (await t.get('/icons/brand/x.svg?ground=circle&bg=000000')).text;
            assert.ok(onDark.includes('viewBox="0 0 35.294 35.294"'), 'on a ground, a logo keeps clear of its rim');
            assert.ok(onDark.includes('<circle cx="17.647" cy="17.647" r="17.647" fill="#000000"/>'), 'the dark ground');
            assert.ok(onDark.includes('fill="#ffffff"'), 'X is drawn white on it');
            assert.ok(!onDark.includes('class="ovl" transform="translate(0 0)" fill="#000000"'), 'not black on black');
            const onLight = (await t.get('/icons/brand/x.svg?ground=circle&bg=ffffff')).text;
            assert.ok(onLight.includes('fill="#000000"><path'), 'on a light ground it keeps its black');
            const bare = (await t.get('/icons/brand/x.svg')).text;
            assert.match(bare, /@media \(prefers-color-scheme:dark\)\{\.ovl\{fill:#fff\}\}/, 'with no ground it turns white for a dark reader');
            assert.ok(!(await t.get('/icons/brand/twitch.svg')).text.includes('prefers-color-scheme'), 'a bright logo is left as it is');
            assert.ok(!(await t.get('/icons/brand/x.svg?color=333333&ground=circle&bg=000000')).text.includes('fill="#ffffff"'), 'a colour the person chose is theirs');
        });

        await check('the PNG of a logo, at any size', async () => {
            const a = await t.get('/icons/brand/twitch.png?size=32');
            assert.equal(a.status, 200);
            assert.equal(a.headers.get('content-type'), 'image/png');
            assert.equal(a.buffer.readUInt32BE(16), 32, '32 px wide');
            const b = await t.get('/icons/brand/twitch.png?size=32&scale=2');
            assert.equal(b.buffer.readUInt32BE(16), 64, 'twice as dense');
            assert.equal((await t.get('/icons/ai/openai.png?size=48')).buffer.readUInt32BE(16), 48, 'an AI maker too');
            assert.equal((await t.get('/icons/site/live.png?size=48')).buffer.readUInt32BE(16), 48, 'and a site');
        });

        await check('AI makers and our sites the same way', async () => {
            const claude = await t.get('/icons/ai/anthropic.svg?color=d97757&size=40');
            assert.equal(claude.status, 200);
            assert.ok(claude.text.includes('<title>Anthropic</title>') && claude.text.includes('fill="#d97757"'));
            assert.ok(claude.text.includes('fill-rule="evenodd"'), 'drawn as the maker\'s mark is');
            const site = (await t.get('/icons/site/live.svg?color=brand')).text;
            assert.ok(site.includes('<title>OpenVibe.Live</title>'), 'the site by its name');
            assert.ok(site.includes('url(#ovg-mark)'), 'color=brand is the OpenVibe gradient');
            assert.equal((await t.get('/icons/site/nowhere.svg')).status, 404);
        });

        await check('one search over every set, nearest first, with how a post names it', async () => {
            const res = await t.get('/api/v1/marks?q=twitch');
            assert.equal(res.status, 200);
            assert.equal(res.headers.get('access-control-allow-origin'), '*', 'open to everyone');
            assert.match(res.headers.get('cache-control') || '', /public, max-age=\d+/, 'cached');
            const [first] = res.json().marks;
            assert.deepEqual({ ...first, source: undefined, guidelines: undefined, licence: undefined }, {
                set: 'brand', name: 'twitch', title: 'Twitch', color: '#9146ff', use: '[[icon:twitch]]',
                svg: 'https://openvibe.design/icons/brand/twitch.svg', png: 'https://openvibe.design/icons/brand/twitch.png',
                source: undefined, guidelines: undefined, licence: undefined,
            });
            assert.equal(first.source, 'https://brand.twitch.tv', 'where the logo comes from (Shared docs/brand-sources.md)');
            assert.equal(first.licence, 'CC0-1.0, Simple Icons', 'and what its drawing may be used for');
            const top = async (q, extra = '') => (await t.get(`/api/v1/marks?q=${encodeURIComponent(q)}${extra}`)).json().marks.map((m) => `${m.set}:${m.name}`);
            assert.equal((await top('claude'))[0], 'ai:anthropic', 'what people call a maker finds it');
            assert.equal((await top('delete'))[0], 'icon:trash', 'a glyph by its other words');
            assert.equal((await top('fa-github'))[0], 'brand:github', 'a Font Awesome name');
            assert.equal((await top('openvibe.live'))[0], 'site:live', 'a site by its address');
            const x = await top('x');
            assert.equal(x[0], 'brand:x', 'the name itself first');
            assert.ok(x.includes('icon:close'), 'then the glyph that x means');
            const live = (await t.get('/api/v1/marks?q=live')).json().marks;
            assert.deepEqual(live.slice(0, 2).map((m) => m.use), ['[[icon:live]]', '[[site:live]]'], 'a name in two sets says which');
            assert.equal(live[0].svg, 'https://openvibe.design/icons/live.svg', 'a glyph keeps its own address');
            assert.ok((await top('live', '&set=brand')).every((k) => k.startsWith('brand:')), 'set= keeps to one set');
            assert.equal((await t.get('/api/v1/marks?limit=5')).json().marks.length, 5, 'limit=');
            assert.ok((await t.get('/api/v1/marks?limit=100')).json().marks.length === 100, 'up to 100');
            assert.equal((await t.get('/api/v1/marks?q=zzzqqq')).json().marks.length, 0, 'nothing near is nothing');
        });

        await check('every mark the search names draws at its address', async () => {
            const sets = ['brand', 'ai', 'site'];
            for (const set of sets) {
                const found = (await t.get(`/api/v1/marks?set=${set}&limit=100`)).json().marks;
                assert.ok(found.length >= (set === 'brand' ? 59 : 10), `${set}: ${found.length}`);
                for (const m of found) assert.ok(marks.draw(m.set, m.name, {}), `${m.set}/${m.name} draws`);
                assert.equal((await t.get(found[0].svg.replace('https://openvibe.design', ''))).status, 200, `${set}: the address answers`);
            }
        });

        await check('every site with a glyph on /icons/marks is in the search and at its address, by id or by address', async () => {
            const { siteMarks } = require('../server/glyphs/site-marks');
            const receipt = siteMarks().sites.filter((r) => r.glyph);
            const found = (await t.get('/api/v1/marks?set=site&limit=100')).json().marks;
            assert.deepEqual(found.map((m) => m.name).sort(), receipt.map((r) => r.id).sort(), 'the same sites as the receipt');
            for (const r of receipt) {
                const res = await t.get(`/icons/site/${r.id}.svg`);
                assert.equal(res.status, 200, `/icons/site/${r.id}.svg answers`);
                assert.equal(marks.draw('site', r.id, {}).glyph, r.glyph.name, `${r.id} draws the receipt's glyph`);
                const host = new URL(r.origin).hostname.replace(/^www\./, '');
                assert.ok((await t.get(`/api/v1/marks?q=${encodeURIComponent(host)}&set=site`)).json().marks.some((m) => m.name === r.id), `${host} finds ${r.id}`);
            }
        });

        await check('set= is read whatever its case', async () => {
            const keys = async (set) => (await t.get(`/api/v1/marks?limit=100&set=${set}`)).json().marks.map((m) => `${m.set}:${m.name}`);
            const brand = await keys('brand');
            assert.ok(brand.length > 0 && brand.every((k) => k.startsWith('brand:')), 'brand alone');
            assert.deepEqual(await keys('BRAND'), brand, 'BRAND is brand, not every set');
            assert.deepEqual(await keys('Brand,%20AI'), await keys('brand,ai'), 'a list, with a space');
            assert.ok(marks.search('live', { set: 'SITE' }).every((e) => e.set === 'site'), 'and in the module itself');
        });

        await check('once Publishing says how a post draws a name, use follows it', async () => {
            const find = (set, name) => (name === 'google' ? { set: 'ai', name: 'Google' } : null);
            const google = marks.search('google', { find, limit: 3 });
            assert.equal(google[0].set, 'ai', 'what [[icon:google]] draws comes first');
            assert.equal(google[0].use, '[[icon:google]]');
            assert.equal(google.find((e) => e.set === 'brand').use, '[[brand:google]]', 'the other one names its set');
        });

        await check('default-site-paint: a site with no colour asked is the OpenVibe gradient, visible on a dark ground', async () => {
            const bare = (await t.get('/icons/site/live.svg')).text;
            assert.ok(bare.includes('url(#ovg-mark)'), 'the gradient by default, as promised');
            assert.ok(!bare.includes('stroke="#0f172a"'), 'not the glyphs\' ink');
            const png = async (extra) => (await t.get(`/icons/site/live.png?ground=square&bg=0f172a${extra}`)).buffer;
            const plain = await png('');
            assert.ok(!plain.equals(await png('&color=0f172a')), 'not ink on the same ink: that square is blank');
            assert.ok(plain.equals(await png('&color=brand')), 'the same file as color=brand');
            assert.ok((await t.get('/icons/site/live.svg?color=ff0000')).text.includes('stroke="#ff0000"'), 'a colour asked is kept');
            assert.ok(marks.draw('site', 'live', {}).svg.includes('url(#ovg-mark)'), 'and in the module itself');
        });

        await check('site-use-roundtrip: every site\'s use is a name a post draws, and that name draws here too', async () => {
            const glyphs = require('openvibe-shared/glyphs');
            // As Publishing's marks find a [[site:…]] or an [[icon:…]]: the glyph by that name alone, else the site by forApp.
            const slug = (n) => String(n).toLowerCase().replace(/[\s_.]+/g, '-').replace(/^openvibe-/, '');
            const siteFind = (n) => { const g = glyphs.forApp(slug(n)); return g && glyphs.path(g) ? { set: 'site', name: slug(n), glyph: g } : null; };
            const find = (set, n) => (set === 'site' ? siteFind(n) : set === 'icon' ? (glyphs.path(n) ? { set: 'icon', name: n } : siteFind(n)) : null);
            for (const withFind of [undefined, find]) {
                const found = marks.search('', { set: 'site', limit: 100, ...(withFind ? { find: withFind } : {}) });
                assert.ok(found.length > 0);
                for (const e of found) {
                    const m = /^\[\[(icon|site):([a-z0-9-]+)\]\]$/.exec(e.use);
                    assert.ok(m, `${e.name}: ${e.use}`);
                    const post = find(m[1], m[2]);
                    assert.ok(post && post.set === 'site', `${e.use} validates as a site in a post`);
                    assert.equal(post.glyph, marks.draw('site', e.name, {}).glyph, `${e.use} draws ${e.name}'s glyph`);
                    assert.equal(marks.draw('site', m[2], {}).glyph, post.glyph, `${m[2]} draws here as well`);
                }
            }
            const video = (await t.get('/api/v1/marks?q=openvibe.video&set=site')).json().marks[0];
            assert.ok(video, 'openvibe.video is found');
            assert.equal(video.use, '[[site:video]]', 'written by its address, which a post can draw');
            assert.equal((await t.get('/icons/site/video.svg')).status, 200, 'and drawn at that name');
            assert.equal((await t.get('/icons/site/video.svg')).text, (await t.get(`/icons/site/${video.name}.svg`)).text, 'the same file as by its id');
            assert.equal((await t.get('/api/v1/marks?q=openvibe.live&set=site')).json().marks[0].use, '[[site:live]]');
        });

        await check('an AI reader finds it in llms.txt and on /icons', async () => {
            const llms = (await t.get('/llms.txt')).text;
            assert.ok(llms.includes('/api/v1/marks'), 'the search');
            assert.ok(llms.includes('/icons/brand/<slug>.svg'), 'the addresses');
            const count = require('openvibe-shared/brands').SLUGS.length;
            assert.ok(llms.includes(`searches our glyphs, ${count} brands,`), `the brands counted as listed (${count})`);
            assert.ok((await t.get('/icons')).text.includes('/api/v1/marks?q=twitch'), 'and the page says it as data');
        });
    } finally {
        await t.close();
    }
    done();
})().catch((err) => { console.error(err); process.exit(1); });
