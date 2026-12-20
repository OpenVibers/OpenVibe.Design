'use strict';

// The Design demo uses the installed Shared forum renderer and Quote handler, not a mocked DOM.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const chrome = require('openvibe-shared/browser-harness');
const { boot } = require('./helpers/boot');

if (process.env.OV_SKIP_BROWSER === '1' || !chrome.findChrome()) {
    console.log('comment-thread-chrome: skipped (no Chrome)');
    process.exit(0);
}

async function waitFor(page, check, label) {
    const end = Date.now() + 6000;
    do {
        if (await page.evaluate(check)) return;
        await new Promise(resolve => setTimeout(resolve, 30));
    } while (Date.now() < end);
    assert.fail(label);
}

(async () => {
    const t = await boot();
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ov-design-comment-'));
    let browser;
    try {
        browser = await chrome.launch({ tmpDir: tmp });
        const ctx = await browser.newContext();
        for (const width of [390, 1280]) for (const theme of ['light', 'dark']) {
            const tag = width + 'px ' + theme;
            const p = await chrome.openPage(browser, ctx, { width, block: ['https://*'] });
            try {
                await p.send('Page.addScriptToEvaluateOnNewDocument', {
                    source: `localStorage.setItem('ov_display', JSON.stringify({ scheme: 'manual', seasonal: 'off' }));
                        localStorage.setItem('ov_theme', JSON.stringify({ id: ${JSON.stringify(theme === 'light' ? 'daylight' : 'vibe')} }));`,
                });
                await p.goto(t.base + '/components/registry', { quietMs: 150, maxMs: 6500 });
                assert.equal(p.state.doc.status, 200, tag + ' registry');
                const href = await p.evaluate('document.querySelector(\'.cr-card-link[href="/components/comment-thread"]\')?.href');
                assert.equal(href, t.base + '/components/comment-thread', tag + ' registry links the demo');

                await p.goto(href, { quietMs: 150, maxMs: 6500 });
                assert.equal(p.state.doc.status, 200, tag + ' demo page');
                assert.deepEqual(await p.evaluate(`(() => {
                    const forum = document.querySelector('[data-ov-component="comment-thread"] .ovc-thread--forum');
                    return {
                        theme: document.documentElement.dataset.themeMode,
                        numbers: [...forum.querySelectorAll('a.ovc-n')].map(a => [a.textContent, a.getAttribute('href')]),
                        quoted: forum.querySelector('blockquote').textContent,
                        quoteControls: forum.querySelectorAll('[data-ovc-quote]').length,
                        forumLink: !!forum.querySelector('.ovc-open'),
                        overflow: document.documentElement.scrollWidth > innerWidth,
                    };
                })()`), {
                    theme, numbers: [['#1', '#comment-1'], ['#1.1', '#comment-2'], ['#2', '#comment-3']],
                    quoted: 'Demo host wroteThe robot finally looked down',
                    quoteControls: 3, forumLink: false, overflow: false,
                }, tag + ' real numbered and quoted posts');

                await p.evaluate('document.querySelector("#comment-1 [data-ovc-quote]").click()');
                await waitFor(p, 'document.activeElement.matches("#comment-1 [data-ovc-composer-slot] textarea") && document.activeElement.value.startsWith("> Demo host wrote:")', tag + ' Quote focuses and fills the shared composer below that post');
                assert.match(await p.evaluate('document.activeElement.value'), /> The robot finally looked down at the floor in this clip\./);
                assert.equal(await p.evaluate(`(() => {
                    const form = document.activeElement.form;
                    let prevented = false;
                    form.addEventListener('submit', (event) => { prevented = event.defaultPrevented; event.preventDefault(); }, { once: true });
                    form.requestSubmit();
                    return prevented;
                })()`), true, tag + ' demo does not send or save anything');

                const newest = await p.evaluate('document.querySelectorAll("#comments [data-ovc-order]")[1].href');
                await p.goto(newest, { quietMs: 150, maxMs: 6500 });
                assert.equal(await p.evaluate('document.querySelector("#comments [aria-current=page]").textContent'), 'Newest');
                assert.equal(await p.evaluate('document.querySelector("#comments .ovc-list > article").id'), 'comment-3');
                assert.deepEqual(p.state.errors.filter(e => e.source === 'exception'), [], tag + ' no browser exceptions');
            } finally { await p.close(); }
        }
        console.log('comment-thread-chrome: registry, forum layout, quoting, local-only composer, and ordering at 390/1280 in light/dark');
    } finally {
        await browser?.close();
        await t.close();
        fs.rmSync(tmp, { recursive: true, force: true });
    }
})().catch(err => { console.error(err); process.exitCode = 1; });
