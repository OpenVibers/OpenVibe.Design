'use strict';
// /look's Icons choice (Auto, Line, Solid: <html data-ov-icons>, openvibe-shared theme-loader.js) in real Chrome at 390
// and 1280, light and dark:
// - the choice is on <html> before <body> is drawn after a reload, and the radios show it;
// - the account's answer, which lands in this tab after load (no storage event), moves the radios too;
// - each sample screen follows the real order in which the rules win (size, then the person's choice, then the rule
//   that fills the tab you are on), whatever the person chose for the page around it;
// - the real app bar agrees with the Line screen: the tab you are on is filled, the others are lines.
const assert = require('node:assert/strict');
const browser = require('openvibe-shared/browser-harness');
const { boot } = require('./helpers/boot');

if (process.env.OV_SKIP_BROWSER === '1' || !browser.findChrome()) {
    console.log('look-icons-chrome: skipped (no Chrome)');
    process.exit(0);
}

// Before any of the page's own scripts: what <html> says when <body> first appears.
const FIRST = `window.__ovFirstIcons = null; new MutationObserver(function (m, o) { if (document.body) { window.__ovFirstIcons = document.documentElement.getAttribute('data-ov-icons') || 'auto'; o.disconnect(); } }).observe(document, { childList: true, subtree: true });`;

// 'filled' when an icon's solid twin is painted and its lines are off, 'line' otherwise.
const LOOK = `function look(svg) {
    const s = svg && svg.querySelector('.ovg-s'); if (!s) return '?';
    const cs = getComputedStyle(s);
    return parseFloat(getComputedStyle(svg).strokeWidth) === 0 && cs.display !== 'none' && (cs.clipPath === 'none' || cs.clipPath === 'inset(0px)') ? 'filled' : 'line';
}`;

const READ = `(() => { ${LOOK}
    const screens = {};
    document.querySelectorAll('.lk-style').forEach((l) => {
        const icon = (el) => { const svg = el.querySelector('svg.has-s'); return { look: look(svg), px: svg ? svg.getBoundingClientRect().width : 0 }; };
        screens[l.querySelector('input').value] = {
            head: icon(l.querySelector('.lk-st-head')),
            tabs: [...l.querySelectorAll('.lk-st-tab')].map((t) => ({ ...icon(t), here: t.getAttribute('aria-current') === 'page' })),
            box: (() => { const r = l.getBoundingClientRect(); return { w: r.width, h: r.height }; })(),
        };
    });
    return {
        html: document.documentElement.getAttribute('data-ov-icons') || 'auto',
        first: window.__ovFirstIcons,
        checked: [...document.querySelectorAll('input[name=icons]:checked')].map((i) => i.value),
        screens,
        sideways: document.documentElement.scrollWidth > window.innerWidth,
    };
})()`;

const drawn = `document.querySelectorAll('.lk-style svg.has-s').length >= 18`;

// Whatever the person chose, each screen paints its own style in the real order.
function screensFollowTheRules(state, label) {
    const { auto, line, solid } = state.screens;
    for (const [name, s] of Object.entries(state.screens)) {
        assert.equal(s.tabs.filter((t) => t.here).length, 1, `${label} ${name}: one tab you are on`);
        assert.ok(s.box.w >= 44 && s.box.h >= 44, `${label} ${name}: a 44 px target ${JSON.stringify(s.box)}`);
    }
    // Auto: solid where small (under 18.4 px), lines where large, the tab you are on filled.
    assert.equal(auto.head.look, auto.head.px < 18.4 ? 'filled' : 'line', `${label} Auto header ${JSON.stringify(auto.head)}`);
    for (const t of auto.tabs) assert.equal(t.look, t.here || t.px < 18.4 ? 'filled' : 'line', `${label} Auto tab ${JSON.stringify(t)}`);
    // Line: lines at every size, but the tab you are on is filled, as on the real app bar.
    assert.equal(line.head.look, 'line', `${label} Line header`);
    assert.deepEqual(line.tabs.map((t) => t.look), line.tabs.map((t) => (t.here ? 'filled' : 'line')), `${label} Line tabs`);
    // Solid: filled at every size.
    assert.equal(solid.head.look, 'filled', `${label} Solid header`);
    assert.deepEqual(solid.tabs.map((t) => t.look), solid.tabs.map(() => 'filled'), `${label} Solid tabs`);
    assert.equal(state.sideways, false, `${label}: no sideways scroll`);
}

(async () => {
    const app = await boot();
    let chrome;
    try {
        chrome = await browser.launch({ args: ['--no-proxy-server', '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1'] });
        for (const width of [390, 1280]) {
            for (const theme of ['paper', 'vibe']) {
                const label = `${width}px ${theme}`;
                const context = await chrome.newContext();
                const page = await browser.openPage(chrome, context, { width, height: 900 });
                try {
                    await page.send('Page.addScriptToEvaluateOnNewDocument', { source: FIRST });
                    const open = async () => {
                        // The next first frame has what the last visit kept (openvibe-shared 4.576.0, theme-first.js), and a tab that
                        // tries a theme (?ov-try=) keeps nothing: the trying ends first, the look is kept, then this page is lit again.
                        await page.goto(`${app.base}/look?ov-try=off`);
                        await browser.eventually(async () => assert.ok(await page.evaluate(`(() => { const kept = JSON.parse(localStorage.getItem('ov_paint') || 'null'); return !!kept && ((kept.a || {})['data-ov-icons'] || 'auto') === (document.documentElement.getAttribute('data-ov-icons') || 'auto'); })()`), `${label}: the look is kept for the next visit`));
                        await page.goto(`${app.base}/look?ov-try=${theme}`);
                        await browser.eventually(async () => assert.ok(await page.evaluate(drawn), `${label}: the screens are drawn`));
                        return page.evaluate(READ);
                    };

                    // Nobody chose: Auto, on <html> and in the radios.
                    let s = await open();
                    assert.equal(s.html, 'auto', label);
                    assert.deepEqual(s.checked, ['auto'], `${label}: Auto is the default`);
                    screensFollowTheRules(s, `${label} (Auto)`);

                    // The person picks Line here; a reload paints it before any script and the radios say so.
                    await page.evaluate(`document.querySelector('input[name=icons][value=line]').click()`);
                    assert.equal(await page.evaluate(`document.documentElement.getAttribute('data-ov-icons')`), 'line', `${label}: Line applies at once`);
                    s = await open();
                    assert.equal(s.first, 'line', `${label}: Line is on <html> before <body> is drawn`);
                    assert.deepEqual(s.checked, ['line'], `${label}: the radios show Line after a reload`);
                    screensFollowTheRules(s, `${label} (person: Line)`);

                    // The account's answer arrives after load (theme-loader adopts it with { local: true }): Solid.
                    await page.evaluate(`OpenVibeThemeLoader.display.set({ icons: 'solid' }, { local: true })`);
                    s = await page.evaluate(READ);
                    assert.equal(s.html, 'solid', label);
                    assert.deepEqual(s.checked, ['solid'], `${label}: the radios follow the account's choice`);
                    screensFollowTheRules(s, `${label} (account: Solid)`);

                    // The real app bar (phones) under Line: the tab you are on filled, the others lines, as the Line screen.
                    if (width === 390) {
                        await page.evaluate(`OpenVibeThemeLoader.display.set({ icons: 'line' }, { local: true })`);
                        await page.goto(`${app.base}/see?ov-try=${theme}`);
                        const bar = await browser.eventually(async () => {
                            const tabs = await page.evaluate(`(() => { ${LOOK} return [...document.querySelectorAll('.ovnav-appbar .ovnav-ab')].map((a) => ({ here: a.classList.contains('is-here'), look: look(a.querySelector('svg.has-s')) })).filter((t) => t.look !== '?'); })()`);
                            assert.ok(tabs.some((t) => t.here) && tabs.some((t) => !t.here), `${label}: the app bar is drawn ${JSON.stringify(tabs)}`);
                            return tabs;
                        });
                        assert.deepEqual(bar.map((t) => t.look), bar.map((t) => (t.here ? 'filled' : 'line')), `${label}: the real app bar under Line`);
                    }
                } finally {
                    await page.close();
                    await context.dispose();
                }
            }
        }
        console.log('look-icons-chrome: Auto, Line and Solid paint first, the radios follow the account, each screen and the app bar follow the same rules');
    } finally {
        if (chrome) await chrome.close();
        await app.close();
    }
})().catch((err) => { console.error(err); process.exitCode = 1; });
