'use strict';

const assert = require('node:assert/strict');
const browser = require('openvibe-shared/browser-harness');
const { boot } = require('./helpers/boot');

if (process.env.OV_SKIP_BROWSER === '1' || !browser.findChrome()) {
    console.log('theme-filter-targets-chrome: skipped (no Chrome)');
    process.exit(0);
}

function luminance(color) {
    const channels = color.match(/[\d.]+/g).slice(0, 3).map(Number);
    return channels.reduce((sum, value, index) => {
        const v = value / 255;
        const linear = v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
        return sum + linear * [0.2126, 0.7152, 0.0722][index];
    }, 0);
}

(async () => {
    const app = await boot();
    let chrome;
    try {
        chrome = await browser.launch({ args: ['--no-proxy-server', '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1'] });
        for (const width of [390, 1280]) {
            const context = await chrome.newContext();
            const page = await browser.openPage(chrome, context, { width, height: 900 });
            try {
                for (const theme of ['paper', 'vibe']) {
                    const label = width + 'px ' + theme;
                    await page.goto(app.base + '/themes?ov-try=' + theme);
                    const controls = await page.evaluate(`[...document.querySelectorAll('.ds-seg button')].map(button => {
                        const { width, height } = button.getBoundingClientRect();
                        const style = getComputedStyle(button);
                        const background = style.backgroundColor === 'rgba(0, 0, 0, 0)'
                            ? getComputedStyle(button.parentElement).backgroundColor : style.backgroundColor;
                        return { width, height, color: style.color, background };
                    })`);
                    assert.equal(controls.length, 3);
                    for (const control of controls) {
                        assert.ok(control.width >= 44 && control.height >= 44, label + ' filter targets: ' + JSON.stringify(control));
                        const [low, high] = [luminance(control.color), luminance(control.background)].sort((a, b) => a - b);
                        assert.ok((high + 0.05) / (low + 0.05) >= 4.5, label + ' filter contrast: ' + JSON.stringify(control));
                    }
                    for (const mode of ['dark', 'light', 'all']) {
                        const state = await page.evaluate(`(() => {
                            const mode = ${JSON.stringify(mode)};
                            document.querySelector('.ds-seg [data-show="' + mode + '"]').click();
                            const pressed = [...document.querySelectorAll('.ds-seg [aria-pressed=true]')].map(button => button.dataset.show);
                            const visibleModes = [...document.querySelectorAll('.ds-gal-list li:not([hidden]) [data-mode]')].map(swatch => swatch.dataset.mode);
                            return { pressed, modes: [...new Set(visibleModes)].sort() };
                        })()`);
                        assert.deepEqual(state.pressed, [mode], label + ' selected filter');
                        assert.deepEqual(state.modes, mode === 'all' ? ['dark', 'light'] : [mode], label + ' available themes');
                    }
                }
            } finally {
                await page.close();
                await context.dispose();
            }
        }

        const context = await chrome.newContext();
        const page = await browser.openPage(chrome, context, { width: 390, height: 900, js: false });
        try {
            await page.goto(app.base + '/themes');
            assert.ok(await page.evaluate("document.querySelectorAll('.ds-gal-list li:not([hidden]) [data-theme-id]').length > 1"));
        } finally {
            await page.close();
            await context.dispose();
        }
        console.log('theme-filter-targets-chrome: all three filters are 44px and the catalog still opens without script');
    } finally {
        if (chrome) await chrome.close();
        await app.close();
    }
})().catch((err) => { console.error(err); process.exitCode = 1; });
