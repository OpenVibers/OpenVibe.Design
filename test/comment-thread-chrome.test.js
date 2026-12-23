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

// Run the documented call, not a hand-fixed copy of it.
function mountCall(text) {
    const call = String(text).match(/OpenVibeComposer\.mount\(host, \{ skin: "classic" \}\)/);
    assert.ok(call, 'the public instruction includes both arguments to mount');
    return call[0];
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
        const doc = (await t.get('/api/v1/rules')).json().rules.find(r => r.id === 'composer-skins');
        const component = (await t.get('/api/v1/components/thread-composer')).json().component;
        const calls = [mountCall(doc.detail), mountCall(component.behaviors.skins)];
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
                assert.equal(await p.evaluate('document.querySelector(".cr-demo--comment-thread form[inert]")'), null, tag + ' with script the demo form is live');

                const newest = await p.evaluate('document.querySelectorAll("#comments [data-ovc-order]")[1].href');
                await p.goto(newest, { quietMs: 150, maxMs: 6500 });
                assert.equal(await p.evaluate('document.querySelector("#comments [aria-current=page]").textContent'), 'Newest');
                assert.equal(await p.evaluate('document.querySelector("#comments .ovc-list > article").id'), 'comment-3');
                await p.goto(t.base + '/components/composer', { quietMs: 150, maxMs: 6500 });
                assert.equal(p.state.doc.status, 200, tag + ' composer page');
                await waitFor(p, 'document.querySelectorAll("[data-ovc-spec] form.ovc-v2").length === 5', tag + ' all five live skins mount');
                assert.equal(await p.evaluate('[...document.links].some(a => a.getAttribute("href") === "/rules#composer-skins")'), true, tag + ' rule link');
                const noteCall = mountCall(await p.evaluate('document.querySelector(".cn-shipped > p").textContent'));
                const copiedCalls = [...calls, noteCall].map((call, i) => '<div id="how-' + i + '"></div><script>{ const host = document.getElementById("how-' + i + '"); ' + call + '; }</script>').join('');
                await p.evaluate(`(() => {
                    const sample = document.querySelector("#cn-build-composer code").textContent;
                    const frame = document.createElement("iframe");
                    frame.id = "copied-composer";
                    frame.title = "Copied composer examples";
                    frame.style.width = "100%";
                    frame.srcdoc = sample + ${JSON.stringify(copiedCalls)};
                    document.querySelector(".cn").appendChild(frame);
                })()`);
                await waitFor(p, `(() => {
                    const frame = document.querySelector("#copied-composer");
                    const forms = frame.contentDocument?.querySelectorAll("form.ovc-v2");
                    return forms?.length === 5 && frame.contentWindow.getComputedStyle(forms[0]).borderTopLeftRadius === "10px";
                })()`, tag + ' the exact copied HTML and the three documented mount calls work');
                const samples = await p.evaluate(`(() => {
                    const f = document.querySelector("#copied-composer");
                    const doc = f.contentDocument;
                    const nodes = ["forum-composer", "video-composer", "how-0", "how-1", "how-2"].map(id => doc.querySelector("#" + id + " form"));
                    return nodes.map(form => [form.dataset.preset, form.dataset.ovcSkin || null, f.contentWindow.getComputedStyle(form).borderTopLeftRadius,
                        !!form.querySelector('.ovc-pop'), !!form.querySelector('[type="submit"]')]);
                })()`);
                assert.deepEqual(samples, [
                    ['comment', null, '10px', true, true], ['comment', 'flat', '16px', true, true],
                    ['post', 'classic', '10px', true, true], ['post', 'classic', '10px', true, true], ['post', 'classic', '10px', true, true],
                ], tag + ' copied examples inherit or set the right skin and activate the shared controls');
                // The recipe's own callback receives the words and the native post never leaves the page.
                await p.evaluate(`(() => {
                    const w = document.querySelector("#copied-composer").contentWindow;
                    w.__posts = [];
                    w.__native = [];
                    w.fetch = async (url, init) => {
                        w.__posts.push([String(url), init.method, init.body.get('text'), init.body.getAll('files').map(f => f.name + ':' + f.size)]);
                        return { ok: true };
                    };
                    for (const id of ["forum-composer", "video-composer"]) {
                        const form = w.document.querySelector("#" + id + " form");
                        form.addEventListener("submit", (event) => { w.__native.push([id, event.defaultPrevented]); event.preventDefault(); });
                        const box = form.querySelector("textarea");
                        box.value = "Hello from " + id;
                        box.dispatchEvent(new w.Event("input", { bubbles: true }));
                        form.__ovc.add([new w.File(["abc"], id + ".gif", { type: "image/gif" })]);
                        form.requestSubmit();
                    }
                })()`);
                await waitFor(p, 'document.querySelector("#copied-composer").contentWindow.__posts.length === 2', tag + ' the recipe onSubmit runs for each composer');
                assert.deepEqual(await p.evaluate(`(() => {
                    const w = document.querySelector("#copied-composer").contentWindow;
                    return { posts: w.__posts, native: w.__native, url: w.location.href };
                })()`), {
                    posts: [['/comments', 'POST', 'Hello from forum-composer', ['forum-composer.gif:3']], ['/comments', 'POST', 'Hello from video-composer', ['video-composer.gif:3']]],
                    native: [['forum-composer', true], ['video-composer', true]],
                    url: 'about:srcdoc',
                }, tag + ' onSubmit ran once per send and the composer prevented the native submit');
                assert.deepEqual(p.state.errors.filter(e => e.source === 'exception'), [], tag + ' no browser exceptions');
            } finally { await p.close(); }
        }
        // Without script the demo form cannot be used, so nothing is posted to this page.
        const bare = await chrome.openPage(browser, ctx, { width: 390, js: false });
        try {
            await bare.goto(t.base + '/components/comment-thread', { quietMs: 150, maxMs: 6500 });
            assert.equal(bare.state.doc.status, 200, 'no-script demo page');
            assert.deepEqual(await bare.evaluate(`(() => {
                const forms = [...document.querySelectorAll('.cr-demo--comment-thread form')];
                return { count: forms.length > 0, inert: forms.every(f => f.inert), focusable: forms.some(f => { f.querySelector('textarea').focus(); return document.activeElement === f.querySelector('textarea'); }) };
            })()`), { count: true, inert: true, focusable: false }, 'without script the demo form is inert');
        } finally { await bare.close(); }
        console.log('comment-thread-chrome: registry, forum layout, quoting, local-only composer, ordering and all copied composer recipes at 390/1280 in light/dark');
    } finally {
        await browser?.close();
        await t.close();
        fs.rmSync(tmp, { recursive: true, force: true });
    }
})().catch(err => { console.error(err); process.exitCode = 1; });
