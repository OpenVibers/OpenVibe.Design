'use strict';

const assert = require('node:assert/strict');
const { boot } = require('./helpers/boot');
const browser = require('openvibe-shared/browser-harness');
const { BUILTIN_THEMES } = require('openvibe-shared/builtin-themes');

if (process.env.OV_SKIP_BROWSER === '1' || !browser.findChrome()) {
    console.log('rules-area-nav-chrome: skipped (no Chrome)');
    process.exit(0);
}

(async () => {
    const app = await boot();
    let chrome;
    try {
        chrome = await browser.launch({ args: ['--no-proxy-server', '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1'] });
        for (const width of [390, 721, 1280]) {
            const context = await chrome.newContext();
            const page = await browser.openPage(chrome, context, { width, height: 900, js: false });
            try {
                await page.goto(app.base + '/rules', { maxMs: 12000 });
                for (const { id, variables } of BUILTIN_THEMES.filter(({ id }) => ['paper', 'vibe'].includes(id))) {
                    const label = width + 'px ' + id;
                    const index = await page.evaluate(`(() => {
                        for (const [name, color] of Object.entries(${JSON.stringify(variables)})) {
                            document.documentElement.style.setProperty(name, color);
                        }
                        window.scrollTo({ top: 0, behavior: 'instant' });
                        const nav = document.querySelector('.rl-areas');
                        const links = [...nav.querySelectorAll('a')];
                        return { position: getComputedStyle(nav).position, items: links.length,
                            height: Math.min(...links.map(a => a.getBoundingClientRect().height)),
                            target: links.at(-1).getAttribute('href') };
                    })()`);
                    assert.equal(index.position, width === 390 ? 'static' : 'sticky', label + ' area index positioning');
                    assert.ok(index.items > 1 && index.height >= 44, label + ' area links keep their hit area');
                    await page.evaluate("window.scrollTo({ top: 3000, behavior: 'instant' })");
                    const bottom = await page.evaluate('document.querySelector(".rl-areas").getBoundingClientRect().bottom');
                    assert.ok(width === 390 ? bottom <= 0 : bottom > 0, label + ' scrolled area index');
                    await page.evaluate(`document.querySelector('a[href="' + ${JSON.stringify(index.target)} + '"]').click()`);
                    await browser.eventually(async () => {
                        assert.equal(await page.evaluate('location.hash'), index.target, label + ' native fragment navigation');
                    });
                    const checkTarget = () => browser.eventually(async () => {
                        const bounds = await page.evaluate(`(() => {
                            const target = document.getElementById(location.hash.slice(1));
                            const heading = target.querySelector('h2,h3');
                            const index = document.querySelector('.rl-areas');
                            return { heading: heading.getBoundingClientRect().top,
                                index: index.getBoundingClientRect().bottom, height: innerHeight };
                        })()`);
                        assert.ok(bounds.heading >= Math.max(0, bounds.index) && bounds.heading < bounds.height,
                            label + ' heading clears the index ' + JSON.stringify(bounds));
                    });
                    await checkTarget();
                    const rule = await page.evaluate('document.querySelector(".rl-rule").id');
                    await page.goto(app.base + '/rules#' + rule, { maxMs: 12000 });
                    await checkTarget();
                }
            } finally {
                await page.close();
                await context.dispose();
            }
        }
        console.log('rules-area-nav-chrome: phone area list scrolls away and desktop area links stay available');
    } finally {
        if (chrome) await chrome.close();
        await app.close();
    }
})().catch((err) => { console.error(err); process.exitCode = 1; });
