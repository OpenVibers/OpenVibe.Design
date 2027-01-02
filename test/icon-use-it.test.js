'use strict';
// Find any icon or logo and use it (2027-01-02): one search on /icons over every set with the sets as chips, "Use it"
// (size, look and colour by pressing, the sentence drawn by openvibe-publishing's own marks on a light and a dark
// ground, and four forms to copy), a page for each logo with its source, guidelines and licence, and the search's
// `use` following Publishing's own lookup now that its release carries lib/marks.js.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { boot, check, done } = require('./helpers/boot');
const publishing = require('openvibe-publishing/marks');
const brands = require('openvibe-shared/brands');
const marks = require('../server/glyphs/marks');
const use = require('../server/glyphs/use');

(async () => {
    const t = await boot();
    try {
        await check('the pin carries lib/marks.js, and the search names each mark as Publishing finds it', async () => {
            assert.equal(require('openvibe-publishing/package.json').version, '1.20.0');
            assert.equal(marks.search('twitch')[0].use, '[[icon:twitch]]');
            // "signal" is one of our glyphs, so [[icon:signal]] draws that: the brand needs its own set in a post.
            assert.equal(publishing.find('icon', 'signal').set, 'icon');
            assert.equal(marks.search('signal', { set: 'brand' })[0].use, '[[brand:signal]]');
            // Nothing passed in: Publishing's lookup is the one asked, for every entry.
            const mine = marks.search('', { set: 'brand', limit: 100 }).map((e) => e.use);
            assert.deepEqual(mine, marks.search('', { set: 'brand', limit: 100, find: publishing.find }).map((e) => e.use));
            assert.equal(marks.one('brand', 'twitch').use, '[[icon:twitch]]');
            assert.equal(marks.one('brand', 'nobody'), null);
        });

        await check('"Use it": a size, a look and a colour become the post, the HTML, the address and the tag', async () => {
            const twitch = marks.one('brand', 'twitch');
            const plain = use.forms(twitch, use.choiceOf({}));
            assert.equal(plain.post, '[[icon:twitch]]', 'what it would draw anyway adds nothing');
            assert.match(plain.url, /\/icons\/brand\/twitch\.svg\?size=20&ground=square&rounding=round&bg=9146ff&color=ffffff$/, 'a brand stands on its own colour, as a post shows it');
            assert.equal(plain.element, null, '<ov-icon> draws our own icons only');
            const round = use.forms(twitch, use.choiceOf({ use_size: 'l', use_look: 'round', use_color: 'accent' }));
            assert.equal(round.post, '[[icon:twitch size=l look=round color=accent]]');
            assert.ok(round.html.startsWith('<img src="https://openvibe.design/icons/brand/twitch.svg?size=28&amp;ground=circle') && round.html.includes('alt="Twitch" width="28" height="28"'));
            const hex = use.forms(twitch, use.choiceOf({ use_look: 'plain', use_hex: '#FF0000', use_color: 'good' }));
            assert.equal(hex.post, '[[icon:twitch look=plain color=#ff0000]]', 'a colour typed wins over one pressed');
            assert.match(hex.url, /size=20&color=ff0000$/);
            assert.deepEqual(use.choiceOf({ use_size: 'huge', use_look: '<x>', use_color: 'red' }), { size: 'm', look: '', color: '' }, 'anything else is not a setting');
            const heart = use.forms(marks.one('icon', 'heart'), use.choiceOf({ use_size: 'xl', use_hex: '9146ff' }));
            assert.equal(heart.post, '[[icon:heart size=xl color=#9146ff]]');
            assert.equal(heart.element, '<ov-icon name="heart" size="44" style="color:#9146ff"></ov-icon>');
            // A black logo without a ground is left to its address, which turns it light for a dark reader.
            assert.ok(!/color=/.test(use.forms(marks.one('brand', 'x'), use.choiceOf({ use_look: 'plain' })).url));
        });

        await check('the preview sentence is drawn by openvibe-publishing/marks itself, with its own CSS', async () => {
            const twitch = marks.one('brand', 'twitch');
            const c = use.choiceOf({ use_size: 'l', use_look: 'round' });
            const p = use.preview(twitch, c);
            assert.equal(p.html, publishing.draw('<p>We go live on [[icon:twitch size=l look=round|Twitch]] at eight tonight.</p>'), 'the same HTML a post gets');
            assert.ok(p.drawn && p.html.includes('class="ov-mk ov-mk-round ov-mk-l"'));
            const blocks = fs.readFileSync(require.resolve('openvibe-publishing/blocks.css'), 'utf8');
            const css = use.css();
            assert.ok(css.includes('.ov-mk-round { border-radius: 50%; }') && blocks.includes('.ov-mk-round { border-radius: 50%; }'), 'its rule, read from the package');
            assert.ok(!/\.ov-media|\.ov-ai-name/.test(css), 'only the marks part');
            // An AI app a post can only name as [[ai:…]] says so instead of showing settings that do nothing.
            const google = marks.one('ai', 'google');
            assert.equal(google.use, '[[ai:google]]');
            assert.equal(use.forms(google, use.choiceOf({ use_size: 'xl' })).post, '[[ai:google]]');
            assert.equal(use.preview(google, use.choiceOf({})).drawn, false);
        });

        await check('/icons: one search box over every set, with the sets as chips, whole without script', async () => {
            const page = (await t.get('/icons?q=twitch')).text;
            assert.ok(page.includes('name="q" placeholder="Any icon or logo'), 'one box');
            for (const [v, l] of [['', 'Everything'], ['icon', 'Our icons'], ['brand', 'Brands'], ['ai', 'AI apps'], ['site', 'Our sites']]) {
                assert.ok(page.includes(`<input type="radio" name="set" value="${v}"${v ? '' : ' checked'}><span>${l}</span>`), `the ${l} chip`);
            }
            assert.match(page, /<div class="mk-results" data-mk-results><p class="ic-grid-cap" role="status">One for “twitch”, nearest first<\/p>/);
            assert.ok(page.includes('<a class="ic-tile is-mark" href="/icons/brand/twitch" data-set="brand" data-name="twitch" data-title="Twitch">'));
            assert.ok(page.includes('<div data-ic-browse hidden>'), 'the browsing grids step aside for the answer');
            assert.ok(page.includes('.ov-mk-tile'), 'Publishing\'s mark CSS is on the page');
            assert.ok((await t.get('/icons')).text.includes('<div data-ic-browse>'), 'no search: the grids as before');
            const part = await t.get('/icons?part=results&q=git');
            assert.ok(!part.text.includes('<html') && part.text.includes('href="/icons/brand/github"') && part.text.includes('href="/icons/branch"'), 'the list alone, every set');
            assert.equal(part.headers.get('x-robots-tag'), 'noindex');
            const all = (await t.get('/icons?part=results&set=brand')).text;
            assert.equal((all.match(/class="ic-tile is-mark"/g) || []).length, Math.min(60, brands.SLUGS.length), 'a chip alone lists its set');
            assert.match((await t.get('/icons?part=results&q=zzqx-nothing')).text, /Nothing in any set is called that yet/);
            const js = fs.readFileSync(path.join(__dirname, '..', 'public', 'js', 'icons.js'), 'utf8');
            assert.ok(js.includes('?part=use') && js.includes("t.classList.contains('is-mark')"), 'each result opens "Use it" in the sheet');
        });

        await check('each logo has a page: its source, guidelines and licence beside the maker\'s choices and "Use it"', async () => {
            const res = await t.get('/icons/brand/twitch');
            assert.equal(res.status, 200);
            const html = res.text;
            const r = marks.rightsOf('twitch');
            assert.ok(r && r.source && r.licence, 'Shared records where Twitch comes from');
            assert.ok(html.includes(`<dt>Source</dt><dd><a href="${r.source}"`) && html.includes(`<dt>Licence</dt><dd>${r.licence}</dd>`));
            assert.ok(html.includes('<dt>Guidelines</dt>'));
            assert.ok(html.includes('data-mk-maker="/icons/brand/twitch."') && html.includes('name="ground" value="circle"') && html.includes('name="rounding" value="soft"'), 'the maker\'s choices, pressed');
            assert.ok(html.includes('data-mk-use="/icons/brand/twitch"') && html.includes('<h2 id="mk-use-h">Use it</h2>'));
            assert.ok(!/<select/.test(html.split('<article')[1]), 'no native select');
            assert.ok((await t.get('/icons/brand/twitch?use_size=xl&use_look=plain')).text.includes('[[icon:twitch size=xl look=plain]]'), 'the choices by address, without script');
            assert.ok((await t.get('/icons/ai/anthropic')).text.includes('lobehub'), 'an AI app with its source');
            assert.equal((await t.get('/icons/brand/nobody')).status, 404);
        });

        await check('"Use it" alone for the sheet, and on a glyph\'s own page', async () => {
            const part = await t.get('/icons/brand/twitch?part=use&use_color=bad');
            assert.equal(part.status, 200);
            assert.ok(part.text.startsWith('<section class="ic-sec mk-use"') && !part.text.includes('<html'));
            assert.equal(part.headers.get('x-robots-tag'), 'noindex');
            assert.ok(part.text.includes('[[icon:twitch color=bad]]') && part.text.includes('ov-mk-c-bad'));
            assert.equal((part.text.match(/class="mk-ground is-(light|dark)"/g) || []).length, 2, 'on a light and a dark ground');
            const heart = await t.get('/icons/icon/heart?part=use');
            assert.ok(heart.text.includes('&lt;ov-icon name=&quot;heart&quot; size=&quot;20&quot;&gt;&lt;/ov-icon&gt;'), 'our icon as <ov-icon>');
            const moved = await t.get('/icons/icon/heart');
            assert.equal(moved.status, 301);
            assert.equal(moved.headers.get('location'), '/icons/heart');
            const glyphPage = (await t.get('/icons/heart?use_size=l')).text;
            assert.ok(glyphPage.includes('[[icon:heart size=l]]') && glyphPage.includes('/js/mark.js'), 'a glyph page has it too');
        });

        await check('the API gives each result its page', async () => {
            const j = (await t.get('/api/v1/marks?q=twitch')).json();
            assert.equal(j.marks[0].page, 'https://openvibe.design/icons/brand/twitch');
            assert.ok((await t.get('/llms.txt')).text.includes('/icons/brand/<slug>'));
        });
    } finally {
        await done(t);
    }
})();
