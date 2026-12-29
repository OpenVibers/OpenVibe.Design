'use strict';
// The scrollbars rule on openvibe.design/rules carries live demos (plan-chat-overhaul §4): the page loads the shared
// ov-scroll.js and the rule itself shows a sideways strip and an overlay list with the same data-ov-scroll attributes
// sites use. Only that rule has the demo; the Markdown/JSON exports stay plain.
const assert = require('node:assert/strict');
const { boot, check, done } = require('./helpers/boot');

(async () => {
    const t = await boot();
    try {
        await check('the scrollbars rule shows live strip and overlay demos with the shared script', async () => {
            const res = await t.get('/rules');
            assert.equal(res.status, 200);
            assert.match(res.text, /<script src="\/shared\/ov-scroll\.js(?:\?[^"]*)?" defer><\/script>/, 'the shared scrollbar script is loaded');
            const article = res.text.match(/<article class="rl-rule" id="scrollbars-themed-and-floating"[\s\S]*?<\/article>/)[0];
            assert.match(article, /class="rl-demo" aria-label="Live scrollbar demos"/);
            // axe scrollable-region-focusable: the chips are plain text and ov-scroll's ‹ › buttons are pointer-only
            // (tabIndex -1), so the strip itself must take the focus and carry a name, or a keyboard cannot scroll it.
            const strip = article.match(/<div class="rl-demo-strip"[^>]*>/)[0];
            assert.match(strip, /data-ov-scroll="strip"/);
            assert.match(strip, / tabindex="0"/, 'the sideways strip takes the keyboard focus');
            assert.match(strip, / role="region"/, 'the focusable strip is a named region');
            assert.match(strip, / aria-label="Demo strip"/);
            assert.doesNotMatch(article.slice(article.indexOf(strip) + strip.length).split('</div>')[0], /<(?:a|button|input|select|textarea)\b|tabindex="0"/, 'nothing inside the strip is focusable, so the strip is the stop');
            assert.ok((article.match(/class="rl-demo-chip"/g) || []).length >= 8, 'the demo strip has enough chips to scroll');
            assert.match(article, /data-ov-scroll="overlay end" tabindex="0" role="region" aria-label="Demo list"/);
            assert.ok((article.match(/class="rl-demo-row"/g) || []).length >= 12, 'the demo list has enough rows to scroll');
            assert.match(article, /Live scrollbar demos[\s\S]*class="rl-demo-strip"[\s\S]*class="rl-demo-list"/);
            assert.doesNotMatch(article, /data-ov-scroll="(?:thin|hidden)"/, 'the demo shows the shipped strip and overlay modes');
        });

        await check('only the scrollbars rule carries a demo; other rules and the JSON/Markdown exports do not', async () => {
            const page = await t.get('/rules');
            const demos = page.text.match(/class="rl-demo"/g) || [];
            assert.equal(demos.length, 1, 'one live demo block in the register');
            for (const id of ['name-as-address', 'one-composer', 'missing-is-not-zero']) {
                const article = page.text.match(new RegExp(`<article class="rl-rule" id="${id}"[\\s\\S]*?</article>`))[0];
                assert.ok(!article.includes('rl-demo'), `${id} has no demo`);
            }
            const md = await t.get('/rules.md');
            assert.equal(md.status, 200);
            assert.ok(!md.text.includes('rl-demo') && !md.text.includes('Live scrollbar demos') && !md.text.includes('rl-demo-list'), 'Markdown stays plain prose');
            const js = await t.get('/api/v1/rules');
            assert.equal(js.status, 200);
            assert.ok(!JSON.stringify(js.json()).includes('rl-demo'));
        });

        await check('the demo markup has its own styles and the shared script is served', async () => {
            const css = await t.get('/css/rules.css');
            assert.equal(css.status, 200);
            for (const sel of ['.rl-demo{', '.rl-demo-strip{', '.rl-demo-chip{', '.rl-demo-list{', '.rl-demo-row{']) {
                assert.ok(css.text.includes(sel), `rules.css styles ${sel}`);
            }
            assert.match(css.text, /\.rl-demo-list\{[^}]*overflow-y:auto/, 'the list is its own vertical scroller');
            assert.match(css.text, /\.rl-demo-strip:focus-visible[^{]*\{[^}]*outline:2px solid var\(--accent\)/, 'the focused strip shows a ring');
            assert.match(css.text, /\.rl-demo-list\{[^}]*display:flex;flex-direction:column/, 'the overlay list is a flex column so sticky rail/jump constrain to its scrollport');
            assert.match(css.text, /\.rl-demo-row\{[^}]*flex:0 0 auto/, 'demo rows do not shrink in the flex column');
            const shared = await t.get('/shared/ov-scroll.js');
            assert.equal(shared.status, 200);
            assert.match(shared.text, /OpenVibeScroll/);
            assert.match(shared.text, /data-ov-scroll/);
        });
    } finally { await t.close(); }
    done();
})().catch((error) => { console.error(error); process.exitCode = 1; });
