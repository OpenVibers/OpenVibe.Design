'use strict';

const assert = require('node:assert/strict');
const { boot } = require('./helpers/boot');
const { createWatch } = require('../server/review/watch');
const browser = require('openvibe-shared/browser-harness');
const { BUILTIN_THEMES } = require('openvibe-shared/builtin-themes');

if (process.env.OV_SKIP_BROWSER === '1' || !browser.findChrome()) {
    console.log('rules-area-nav-chrome: skipped (no Chrome)');
    process.exit(0);
}

const HEIGHT = 900;

async function load(page, url, { scripts = false } = {}) {
    const result = await page.send('Page.navigate', { url });
    assert.ok(!result.errorText, result.errorText);
    await browser.eventually(async () => {
        assert.equal(await page.evaluate('location.href'), url);
        if (scripts) assert.equal(await page.evaluate("document.querySelector('[data-rl-find]')?.hidden"), false);
        else assert.equal(await page.evaluate('document.readyState'), 'complete');
    }, { timeout: scripts ? 12000 : 5000 });
}

async function theme(page, variables) {
    await page.evaluate(`for (const [name, value] of Object.entries(${JSON.stringify(variables)})) {
        document.documentElement.style.setProperty(name, value);
    }`);
}

async function checkTarget(page, hash, label) {
    await browser.eventually(async () => {
        const bounds = await page.evaluate(`(() => {
            const target = document.querySelector(':target');
            const index = document.querySelector('.rl-areas');
            const masthead = document.querySelector('[data-ov-server-nav]');
            return {
                hash: location.hash,
                target: target?.getBoundingClientRect().top,
                index: index?.getBoundingClientRect().bottom ?? 0,
                masthead: masthead?.getBoundingClientRect().bottom ?? 0,
                height: innerHeight,
            };
        })()`);
        assert.equal(bounds.hash, hash, label + ' native fragment');
        assert.ok(bounds.target >= Math.max(bounds.masthead, bounds.index) && bounds.target < bounds.height,
            label + ' target clears the index and masthead ' + JSON.stringify(bounds));
    });
}

async function click(page, selector) {
    await page.evaluate(`document.querySelector(${JSON.stringify(selector)}).click()`);
}

async function pressEnter(page, selector) {
    await page.evaluate(`document.querySelector(${JSON.stringify(selector)}).focus()`);
    const enter = { key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 };
    await page.send('Input.dispatchKeyEvent', { type: 'keyDown', text: '\r', ...enter });
    await page.send('Input.dispatchKeyEvent', { type: 'keyUp', ...enter });
}

(async () => {
    const app = await boot();
    let chrome;
    try {
        const watch = createWatch({
            db: app.store.db,
            networkUrl: 'https://openvibe.network',
            fetchImpl: async () => Response.json({ nav: [{ url: 'https://fixture.example/' }] }),
            readPage: async (url) => ({ url, html: '<title>Fixture</title><main><h1>Fixture</h1></main>' }),
            log: { warn() {} },
        });
        await watch.tick();
        chrome = await browser.launch({ args: ['--no-proxy-server', '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1'] });
        for (const { id, variables } of BUILTIN_THEMES.filter(({ id }) => ['paper', 'vibe'].includes(id))) {
            for (const width of [1000, 721, 390, 1280]) {
                const label = width + 'px ' + id;
                const context = await chrome.newContext();
                const page = await browser.openPage(chrome, context, { width, height: HEIGHT, js: false });
                try {
                    await load(page, app.base + '/rules');
                    await theme(page, variables);
                    const index = await page.evaluate(`(() => {
                        const nav = document.querySelector('.rl-areas');
                        const links = [...nav.querySelectorAll('a')];
                        const fits = links.every(link => {
                            const rect = link.getBoundingClientRect();
                            const content = document.createRange();
                            content.selectNodeContents(link);
                            const label = content.getBoundingClientRect();
                            return rect.width >= 44 && rect.height >= 44 && label.left >= rect.left &&
                                label.right <= rect.right && label.top >= rect.top && label.bottom <= rect.bottom;
                        });
                        return { position: getComputedStyle(nav).position,
                            fits,
                            rows: new Set(links.map(a => a.getBoundingClientRect().top)).size,
                            section: links.at(-1).hash,
                            rule: document.querySelector('.rl-recent-list a').hash };
                    })()`);
                    assert.equal(index.position, width === 390 ? 'static' : 'sticky', label + ' area index positioning');
                    assert.ok(index.rows > 1 && index.fits,
                        label + ' wrapped area links keep their hit area and fit their labels');
                    await page.evaluate("window.scrollTo({ top: 3000, behavior: 'instant' })");
                    const bottom = await page.evaluate('document.querySelector(".rl-areas").getBoundingClientRect().bottom');
                    assert.ok(width === 390 ? bottom <= 0 : bottom > 0, label + ' scrolled area index');

                    const sectionLink = `.rl-areas a[href="${index.section}"]`;
                    const ruleLink = `.rl-recent-list a[href="${index.rule}"]`;
                    await click(page, sectionLink);
                    await checkTarget(page, index.section, label + ' section click');
                    await pressEnter(page, ruleLink);
                    await checkTarget(page, index.rule, label + ' rule Enter');

                    await load(page, app.base + '/rules?direct=section' + index.section);
                    await theme(page, variables);
                    await checkTarget(page, index.section, label + ' direct section');
                    await click(page, ruleLink);
                    await checkTarget(page, index.rule, label + ' rule click');

                    await load(page, app.base + '/rules?direct=rule' + index.rule);
                    await theme(page, variables);
                    await checkTarget(page, index.rule, label + ' direct rule');
                    await pressEnter(page, sectionLink);
                    await checkTarget(page, index.section, label + ' section Enter');

                    if (width === 1280) {
                        await page.send('Emulation.setDeviceMetricsOverride', { width: 721, height: HEIGHT, deviceScaleFactor: 1, mobile: false });
                        await pressEnter(page, ruleLink);
                        await checkTarget(page, index.rule, id + ' rule after resize');
                        await click(page, sectionLink);
                        await checkTarget(page, index.section, id + ' section after resize');

                        const selectedPage = await browser.openPage(chrome, context, { width, height: HEIGHT, block: ['https://*'] });
                        try {
                            await load(selectedPage, app.base + '/rules?direct=resize' + index.section, { scripts: true });
                            await theme(selectedPage, variables);
                            await checkTarget(selectedPage, index.section, id + ' selected section before resizing');
                            await selectedPage.send('Emulation.setDeviceMetricsOverride', { width: 721, height: HEIGHT, deviceScaleFactor: 1, mobile: false });
                            await checkTarget(selectedPage, index.section, id + ' existing section selection after resize');

                            await selectedPage.evaluate(`new Promise(resolve => {
                                window.addEventListener('scroll', () => requestAnimationFrame(resolve), { once: true });
                                window.scrollTo({ top: 0, behavior: 'instant' });
                            })`);
                            await selectedPage.send('Emulation.setDeviceMetricsOverride', { width, height: HEIGHT, deviceScaleFactor: 1, mobile: false });
                            const position = await selectedPage.evaluate(
                                'new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve({ width: innerWidth, top: scrollY }))))'
                            );
                            assert.deepEqual(position, { width, top: 0 }, id + ' resize respects scrolling away');
                        } finally {
                            await selectedPage.close();
                        }
                    }

                    if (width === 721) {
                        await load(page, app.base + '/watch#fixture.example');
                        const margin = await page.evaluate('getComputedStyle(document.querySelector(":target")).scrollMarginTop');
                        assert.equal(margin, '120px', label + ' retains the watch fragment offset');
                        await checkTarget(page, '#fixture.example', label + ' watch fallback');
                    }
                } finally {
                    await page.close();
                    await context.dispose();
                }
            }
        }
        console.log('rules-area-nav-chrome: section, rule and watch links clear the sticky chrome, and resize preserves visible selections');
    } finally {
        if (chrome) await chrome.close();
        await app.close();
    }
})().catch((err) => { console.error(err); process.exitCode = 1; });
