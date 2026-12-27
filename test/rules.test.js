'use strict';
// The decision register (/rules), the system map (/system), the theme editor's move to /themes, and the bar.
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { boot, check, done } = require('./helpers/boot');
const { AREAS, RULES } = require('../server/rules/register');
const { patterns } = require('../server/patterns/catalog');
const { NAV } = require('../server/render/layout');
const rulesView = require('../server/views/rules');

(async () => {
    const t = await boot();
    try {
        await check('every rule is whole: a unique id, a known area, a real date, a sentence and a reason', async () => {
            const ids = new Set();
            const areas = new Set(AREAS.map((a) => a.id));
            const today = new Date().toISOString().slice(0, 10);
            for (const r of RULES) {
                assert.ok(/^[a-z0-9-]+$/.test(r.id), `${r.id} id`);
                assert.ok(!ids.has(r.id), `${r.id} is unique`);
                ids.add(r.id);
                assert.ok(areas.has(r.area), `${r.id} area ${r.area}`);
                assert.ok(/^\d{4}-\d{2}-\d{2}$/.test(r.decided) && r.decided <= today, `${r.id} decided ${r.decided}`);
                assert.ok(/[.!?]$/.test(r.rule) && r.rule.length <= 120, `${r.id}: one sentence`);
                assert.ok(r.detail && r.why, `${r.id} detail and why`);
            }
            for (const a of AREAS) assert.ok(RULES.some((r) => r.area === a.id), `${a.id} has rules`);
        });

        await check('what a rule points at exists: patterns by slug, pages by route, tests by file', async () => {
            const slugs = new Set(patterns.map((p) => p.slug));
            for (const r of RULES) {
                for (const s of r.see) {
                    const m = s.href.match(/^\/patterns\/([a-z0-9-]+)$/);
                    if (m) assert.ok(slugs.has(m[1]), `${r.id} → pattern ${m[1]}`);
                    else if (s.href.startsWith('/')) assert.equal((await t.get(s.href)).status, 200, `${r.id} → ${s.href}`);
                }
                for (const c of r.checked) {
                    const file = c.match(/^test\/[\w.-]+\.js$/);
                    if (file) assert.ok(fs.existsSync(path.join(__dirname, '..', c)), `${r.id} checked by ${c}`);
                }
            }
        });

        // 12-26: "Checked by" is a claim on a page whose rule 3 is "never show content that is not real". Three of that night's
        // rules named checks that do not check them: menu-home-screen-chrome asserts All apps' group cards and its A–Z
        // switch (the opposite of the-menu-starts-at-its-first-view), and menu-opens-light-chrome and Live's home-feed-cards
        // were in no repository. Nor was names-as-people-spell-them's "openvibe-shared: the bare-handle check": Shared's main,
        // its open pull requests and its branches have no check that fails a page printing a bare handle as a name.
        // A rule without a real check says nothing under "Checked by" until the check lands.
        await check('a rule of 12-26 names no check that does not check it, on the page and in the data', async () => {
            const page = (await t.get('/rules')).text;
            const body = (await t.get('/api/v1/rules')).json();
            for (const [id, wrong] of [
                ['the-menu-starts-at-its-first-view', 'menu-home-screen-chrome'],
                ['opening-a-panel-leaves-the-page-alone', 'menu-opens-light-chrome'],
                ['cards-in-a-row-share-their-lines', 'home-feed-cards'],
                ['names-as-people-spell-them', 'bare-handle'],
            ]) {
                const rule = body.rules.find((r) => r.id === id);
                assert.equal(rule?.decided, '2026-12-26', id);
                assert.ok(!rule.checked.some((c) => c.includes(wrong)), `${id} does not claim ${wrong}`);
                const article = page.match(new RegExp(`<article class="rl-rule" id="${id}"[\\s\\S]+?</article>`))[0];
                assert.ok(!article.includes(wrong), `${id} on /rules does not show ${wrong} under Checked by`);
            }
        });

        await check('/rules shows every rule under its area, with its date and an anchor', async () => {
            const res = await t.get('/rules');
            assert.equal(res.status, 200);
            for (const r of RULES) assert.ok(res.text.includes(`id="${r.id}"`), r.id);
            for (const a of AREAS) assert.ok(res.text.includes(`id="area-${a.id}"`), a.id);
            assert.ok(res.text.includes('How OpenVibe decides.'));
            assert.ok(res.text.includes(`${RULES.length}`), 'the count');
            assert.ok(!/spin/i.test(res.text.replace(/no-spin|spinning|spinner/gi, '')), 'no spinner on the rules page');
        });

        await check('the register as Markdown and as JSON', async () => {
            const md = await t.get('/rules.md');
            assert.equal(md.status, 200);
            assert.match(md.headers.get('content-type'), /markdown/);
            for (const r of RULES) assert.ok(md.text.includes(r.rule), r.id);
            const js = await t.get('/api/v1/rules');
            assert.equal(js.status, 200);
            const body = js.json();
            assert.equal(body.count, RULES.length);
            assert.equal(body.rules.length, RULES.length);
            assert.ok(body.rules.every((r) => r.url.endsWith(`/rules#${r.id}`)));
            assert.equal(js.headers.get('access-control-allow-origin'), '*');

            // The owner's latest rules appear with their date and real policy text in both export formats.
            const markdownText = md.text.replace(/\\([\[\]])/g, '$1');
            for (const [id, detail] of [
                ['app-icon-fills-its-square', /no plate or ring.*without the OpenVibe\. prefix/],
                ['heading-icon-gap', /12 px between the icon and the heading text/],
                ['one-feed-card-header', /title first.*site chip.*live-updating time with an exact-time tooltip.*then the badge/],
                ['controls-use-shared-glass', /shared glass surface for dropdowns, inputs and disclosures/],
                ['one-hero-showcase-item', /Centre one item at a time.*html\[data-ov-motion\]/],
                ['charts-show-the-current-period-on-pace', /current day or hour on pace and dashed.*Tooltips, tables and exports show actuals only/],
            ]) {
                const rule = body.rules.find((r) => r.id === id);
                assert.equal(rule?.decided, '2026-12-19', id);
                assert.match(rule.detail, detail, id);
                assert.ok(markdownText.includes(rule.detail), id);
            }
        });

        await check('the app-tile rule and Icon Ink distinguish full app art from historical favicon ink', async () => {
            const register = await t.get('/rules');
            const tileRule = register.text.match(/<article class="rl-rule" id="app-icon-fills-its-square"[\s\S]+?<\/article>/)[0];
            assert.match(tileRule, /href="\/components\/icon-ink"/);
            const page = await t.get('/components/icon-ink');
            assert.equal(page.status, 200);
            assert.match(page.text, /href="\/rules#app-icon-fills-its-square"/);
            const specimen = page.text.match(/<div class="spec spec--ink">[\s\S]+?<\/section>/)[0];
            assert.match(specimen, /spec-tile--app[^>]*><svg[^>]*viewBox="-256 -256 512 512"/);
            assert.match(specimen, /spec-tile--favicon[^>]*><svg[^>]*viewBox="-32 -32 64 64"/);
            assert.match(specimen, /full app artwork, no extra plate or ring/i);
            assert.doesNotMatch(specimen, /the app tile uses a 0\.58/i);
            const build = page.text.match(/<h2>Build it<\/h2>[\s\S]+?<\/section>/)[0];
            assert.match(build, /appIcon\.svg\(\{ site, maskable: false \}\)/);
            assert.match(build, /Browser tabs only: appIcon\.favicon/);
            assert.doesNotMatch(build, /0\.58/);
            assert.match(page.text, /historical 50\/58\/64% comparison/);
        });

        await check('/system maps every reference page, and a count is shown only where it is counted', async () => {
            const res = await t.get('/system');
            assert.equal(res.status, 200);
            for (const href of ['/themes', '/tokens', '/fonts', '/icons', '/brand', '/motion', '/components', '/kit', '/forms', '/loading', '/progress', '/uploader', '/rules', '/patterns', '/prompts', '/native', '/developers']) {
                assert.ok(res.text.includes(`href="${href}"`), href);
            }
            assert.ok(res.text.includes(`${RULES.length} rules`), 'the rules count');
            assert.ok(res.text.includes(`${patterns.length} patterns`), 'the patterns count');
            assert.ok(!/<em>0 /.test(res.text), 'no zero counts');
        });

        await check('the theme editor is /themes, and /studio answers 301 with its query', async () => {
            assert.equal((await t.get('/themes')).status, 200);
            const old = await t.get('/studio?theme=forest');
            assert.equal(old.status, 301);
            assert.equal(old.headers.get('location'), '/themes?theme=forest');
            assert.equal((await t.get('/studio')).headers.get('location'), '/themes');
        });

        await check('the pages that moved point at /themes, and the rules page brings its own files', async () => {
            for (const asset of ['/js/rules.js', '/css/rules.css', '/js/look.js', '/js/studio.js']) assert.equal((await t.get(asset)).status, 200, asset);
            assert.ok((await t.get('/look')).text.includes('href="/themes"'), 'Your look sends people to /themes');
            assert.ok(!(await t.get('/components/registry')).text.includes('href="/studio'), 'the registry has no /studio link');
            assert.ok((await t.get('/patterns/tabs-not-folds')).text.includes('never split content'), 'tabs are for settings, never content');
        });

        await check('the register names the Rules door and its second page', async () => {
            const html = rulesView.rulesPage();
            assert.match(html, /class="rl-chip rl-chip--check" aria-current="page">The register</);
            assert.match(html, /class="rl-chip" href="\/system">The system map</);
        });

        await check('the bar is the four doors, in order, and no two share an icon', async () => {
            assert.equal(NAV.length, 4, NAV.map((l) => l.label).join(', '));
            assert.deepEqual(NAV.map((l) => l.href), ['/see', '/make', '/rules', '/use']);
            assert.ok(NAV.every((l) => !l.more), 'nothing under More: the four doors are the whole bar');
            const icons = NAV.map((l) => l.icon);
            assert.equal(new Set(icons).size, icons.length, 'one icon per door');
            assert.ok(NAV.every((l) => l.label.length <= 22), 'labels stay short');
        });
    } finally {
        await t.close();
    }
    done();
})().catch((error) => { console.error(error); process.exitCode = 1; });
