'use strict';
/**
 * Searched titles (M6-1): public pages carry the words people type into a search engine in their <title>
 * ("free website themes", "icon library", "font library", "UI components") instead of one-word names
 * ("Themes", "Motion", "See") that nobody searches for. Titles fit the shared head's 60-character clip.
 * The home WebSite JSON-LD carries a SearchAction to /icons?q=, which the icons route really reads.
 * Signed-out callers still get the public pages; a private research page stays refused.
 */
const assert = require('assert');
const { boot, check, done } = require('./helpers/boot');

const titleOf = (html) => ((html.match(/<title>([^<]*)<\/title>/) || [])[1] || '')
    .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'");
const metaOf = (html, name) => (html.match(new RegExp(`<meta name="${name}" content="([^"]*)"`)) || [])[1] || '';
const ldOf = (html) => [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map((m) => JSON.parse(m[1]));

(async () => {
    const t = await boot();
    try {
        await check('home title says what people search for, with a SearchAction to icon search', async () => {
            const r = await t.get('/');
            assert.strictEqual(r.status, 200);
            assert.ok(titleOf(r.text).includes('Website Themes'), titleOf(r.text));
            assert.ok(metaOf(r.text, 'description').includes('one theme across every OpenVibe site'), metaOf(r.text, 'description'));
            const site = ldOf(r.text).find((x) => x['@type'] === 'WebSite');
            assert.ok(site && site.potentialAction && site.potentialAction['@type'] === 'SearchAction', 'WebSite SearchAction');
            assert.ok(String(site.potentialAction.target.urlTemplate).includes('/icons?q={search_term_string}'), site.potentialAction.target.urlTemplate);
        });

        await check('the doors and the big library pages carry searched titles', async () => {
            const cases = [
                ['/see', 'Design System'],
                ['/make', 'AI Design Studio'],
                ['/use', 'Design System API'],
                ['/themes', 'Website Themes'],
                ['/icons', 'Icon Library'],
                ['/fonts', 'Font Library'],
                ['/components', 'UI Component'],
                ['/gallery', 'Free UI Elements'],
                ['/motion', 'Motion'],
                ['/system', 'Design System'],
                ['/kit', 'UI Kit'],
            ];
            for (const [path, needle] of cases) {
                const r = await t.get(path);
                assert.strictEqual(r.status, 200, `${path}: ${r.status}`);
                assert.ok(titleOf(r.text).includes(needle), `${path}: ${titleOf(r.text)}`);
                assert.ok(titleOf(r.text).length <= 60, `${path}: title too long (${titleOf(r.text).length})`);
            }
        });

        await check('the gallery keeps its own name on the page: only the search title changed', async () => {
            // Every way in (the /create door, a listing's back link, the publish notice) calls it "Elements and packs".
            const r = await t.get('/gallery');
            assert.strictEqual(r.status, 200);
            assert.ok(titleOf(r.text).includes('Free UI Elements'), titleOf(r.text));
            const h1 = ((r.text.match(/<h1[^>]*>([\s\S]*?)<\/h1>/) || [])[1] || '').replace(/<[^>]+>/g, '').trim();
            assert.strictEqual(h1, 'Elements and packs');
        });

        await check('pages that had no description now name what they are', async () => {
            const dev = await t.get('/developers');
            assert.strictEqual(dev.status, 200);
            assert.ok(metaOf(dev.text, 'description').includes('open JSON'), metaOf(dev.text, 'description'));
            const create = await t.get('/create');
            assert.strictEqual(create.status, 200);
            assert.ok(metaOf(create.text, 'description').length > 40, `create description: ${metaOf(create.text, 'description')}`);
        });

        await check('signed out, a private research page is still refused (not a public 200)', async () => {
            const r = await t.get('/research/does-not-exist');
            assert.notStrictEqual(r.status, 200, `expected refusal, got ${r.status}`);
        });
    } finally {
        await done(t);
    }
})().catch((e) => { console.error(e); process.exit(1); });
