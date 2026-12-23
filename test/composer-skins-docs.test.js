'use strict';

const assert = require('node:assert/strict');
const { boot, check, done } = require('./helpers/boot');

(async () => {
    const t = await boot();
    try {
        await check('composer skins are a dated rule in HTML, JSON and Markdown', async () => {
            const html = await t.get('/rules');
            const doc = await t.get('/api/v1/rules');
            const md = await t.get('/rules.md');
            assert.equal(html.status, 200);
            assert.equal(doc.status, 200);
            assert.equal(md.status, 200);
            assert.ok(html.text.includes('id="composer-skins"'), 'the register has a shareable composer-skins anchor');
            const r = doc.json().rules.find(rule => rule.id === 'composer-skins');
            assert.ok(r, 'the public register includes the rule');
            assert.equal(r.decided, '2026-12-05');
            assert.match(r.why, /adjustable on a per site basis/);
            assert.match(r.detail, /data-ovc-skin/);
            assert.match(r.detail, /OpenVibeComposer\.mount\(host, \{ skin: "classic" \}\)/);
            const rules = doc.json().rules;
            const numbers = (ids) => ids.map(id => rules.filter(row => row.id === id).map(row => row.n));
            assert.deepEqual(numbers(['targets-44', 'app-icon-fills-its-square', 'site-names-as-chips']), [[51], [158], [275]], 'existing public numbers do not move');
            const published = ['heading-icon-gap', 'one-feed-card-header', 'controls-use-shared-glass',
                'one-hero-showcase-item', 'charts-show-the-current-period-on-pace'];
            assert.deepEqual(numbers(published), [[276], [277], [278], [279], [280]], 'the December 19 rules keep their published numbers');
            assert.deepEqual(numbers(['comments-are-a-forum-thread', 'icons-when-narrow', 'composer-skins']), [[281], [282], [283]], 'new rules are appended once');
            assert.match(r.detail, /--ovc-send-fg/);
            assert.deepEqual(r.see.map(link => link.href), ['/components/thread-composer', '/components/composer']);
            assert.ok(md.text.includes(r.rule), 'same rule in Markdown');
        });

        await check('the public Thread composer definition and its page describe presets, skins and tokens', async () => {
            const page = await t.get('/components/thread-composer');
            const detail = await t.get('/api/v1/components/thread-composer');
            const registry = await t.get('/components/registry');
            assert.equal(page.status, 200);
            assert.equal(detail.status, 200);
            assert.equal(registry.status, 200);
            assert.match(registry.text, /href="\/api\/v1\/components\/thread-composer"/);
            const { component } = detail.json();
            assert.equal(component.props.preset, 'post|chat|comment');
            assert.equal(component.props.skin, 'soft|flat|raised|classic|glass');
            const tokens = ['--ovc-radius', '--ovc-surface', '--ovc-line', '--ovc-ring', '--ovc-shadow', '--ovc-send-bg', '--ovc-send-fg'];
            for (const token of tokens) {
                assert.ok(component.tokens.includes(token), token);
                assert.ok(page.text.includes(token), token + ' on the public page');
            }
            assert.match(component.behaviors.skins, /data-ovc-skin.*mount\(host, \{ skin: "classic" \}\)/);
            assert.match(component.platforms.web.markup, /thread\.composer\(\{[^}]*\bpreset\b[^}]*\}\)/);
            assert.match(page.text, /<code>preset<\/code><\/dt><dd>post\|chat\|comment/);
            assert.match(page.text, /<code>skin<\/code><\/dt><dd>soft\|flat\|raised\|classic\|glass/);
        });

        await check('the existing release specimen links back to the rule and remains Shared’s five demos', async () => {
            const page = await t.get('/components/composer');
            assert.equal(page.status, 200);
            assert.ok(page.text.includes('href="/rules#composer-skins"'), 'the existing demo cites the rule');
            assert.deepEqual([...page.text.matchAll(/data-ovc-spec="([a-z]+)"/g)].map(m => m[1]), ['soft', 'flat', 'raised', 'classic', 'glass']);
            assert.match(page.text, /<script[^>]+src="[^"]*ov-composer\.js[^"]*"/);
            assert.doesNotMatch(page.text, /data-ovc-compose[ =]|data-ovc-preset[ =]/, 'the copied sample uses the real mount entry point');
        });

        await check('the composer recipe only names callbacks the pinned Shared composer wires', async () => {
            const served = await t.get('/shared/ov-composer.js');
            assert.equal(served.status, 200, 'the page loads the pinned Shared composer from /shared');
            const shared = served.text;
            const { NOTES } = require('../server/views/component-notes');
            const recipe = NOTES.composer.build;
            const callbacks = [...new Set([...recipe.matchAll(/\b(on[A-Z]\w*)\b/g)].map(m => m[1]))];
            assert.ok(callbacks.includes('onSubmit'), 'the recipe shows how to receive what a person sends');
            for (const name of callbacks) {
                // The served file is minified: match the option check, not the variable's name.
                assert.match(shared, new RegExp('typeof\\s*[\\w$]+\\.' + name + '\\b'), name + ' is read by the pinned ov-composer.js');
            }
            const page = await t.get('/components/composer');
            assert.doesNotMatch(page.text, /onSend/, 'no callback the composer ignores');
        });

        await check('the composer recipe sends the photos it offers, and the forum demo form is inert until its handler runs', async () => {
            const { NOTES } = require('../server/views/component-notes');
            const send = NOTES.composer.build.match(/async function sendComment\(([^)]*)\) \{[\s\S]*?\n  \}\n/);
            assert.ok(send, 'the recipe has the send function');
            assert.match(send[1], /\bfiles\b/, 'it takes the files the composer hands over');
            assert.match(send[0], /FormData/);
            assert.match(send[0], /append\('files', file\)/, 'every file goes with the words');
            assert.doesNotMatch(send[0], /JSON\.stringify\(\{ text \}\)/, 'not words only');

            const page = await t.get('/components/comment-thread');
            assert.equal(page.status, 200);
            const demo = page.text.slice(page.text.indexOf('cr-demo--comment-thread'));
            const forms = demo.match(/<form\b[^>]*>/g) || [];
            assert.ok(forms.length >= 1, 'the demo draws a composer form');
            for (const tag of forms) assert.match(tag, /\sinert[\s>]/, 'no script, no post: ' + tag);
            const script = await t.get('/js/component-registry.js');
            assert.ok(script.text.indexOf("addEventListener('submit'") < script.text.indexOf("removeAttribute('inert')"), 'inert lifts only after the cancelling handler is installed');
        });
    } finally { await t.close(); }
    done();
})().catch(err => { console.error(err); process.exitCode = 1; });
