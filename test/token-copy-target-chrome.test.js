'use strict';

const assert = require('node:assert/strict');
const browser = require('openvibe-shared/browser-harness');
const { boot } = require('./helpers/boot');

function luminance(rgb) {
    return rgb.match(/[\d.]+/g).slice(0, 3).map(Number).reduce((sum, value, index) => {
        const channel = value / 255;
        return sum + [0.2126, 0.7152, 0.0722][index] * (channel <= 0.04045
            ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4);
    }, 0);
}

(async () => {
    if (process.env.OV_SKIP_BROWSER === '1' || !browser.findChrome()) {
        console.log('token-copy-target-chrome: skipped (no Chrome)');
        return;
    }
    const app = await boot();
    let chrome;
    try {
        chrome = await browser.launch({ args: ['--no-proxy-server', '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1'] });
        const context = await chrome.newContext();
        for (const width of [390, 1280]) {
            const touch = width === 390;
            const page = await browser.openPage(chrome, context, { width, height: 900 });
            try {
                await page.send('Emulation.setTouchEmulationEnabled', { enabled: touch });
                for (const theme of ['paper', 'vibe']) {
                    const label = width + 'px ' + theme;
                    await page.goto(app.base + '/tokens?ov-try=' + theme);
                    const copy = await page.evaluate(`(() => {
                        const button = document.querySelector('[data-ovk-copy="#tk-code"]');
                        button.scrollIntoView({ block: 'center' });
                        const rect = button.getBoundingClientRect();
                        const { color, backgroundColor } = getComputedStyle(button);
                        const x = rect.left + rect.width / 2;
                        const y = rect.top + rect.height / 2;
                        const owns = (dx, dy) => button.contains(document.elementFromPoint(x + dx, y + dy));
                        const hit = [[0, 0], [-21, 0], [21, 0], [0, -21], [0, 21]].map(([dx, dy]) => owns(dx, dy));
                        return { size: [rect.width, rect.height], color, backgroundColor, hit };
                    })()`);
                    if (touch) {
                        assert.deepEqual(copy.hit, [true, true, true, true, true], label + ' Copy button owns its 44px target: ' + JSON.stringify(copy));
                        assert.ok(copy.size.every((size) => size >= 44), label + ' visible button fits its target');
                    } else {
                        assert.deepEqual(copy.size, [34, 34], label + ' desktop copy stays compact');
                    }
                    const [low, high] = [luminance(copy.color), luminance(copy.backgroundColor)].sort((a, b) => a - b);
                    assert.ok((high + 0.05) / (low + 0.05) >= 4.5, label + ' icon contrast');
                    assert.ok(await page.evaluate(`(() => {
                        const code = document.querySelector('#tk-code');
                        const button = document.querySelector('[data-ovk-copy="#tk-code"]');
                        const padding = parseFloat(getComputedStyle(code).paddingRight);
                        const fits = document.documentElement.scrollWidth <= document.documentElement.clientWidth;
                        let copied;
                        navigator.clipboard.writeText = async (value) => { copied = value; };
                        button.click();
                        return fits && padding >= button.offsetWidth + 12 && copied === code.textContent;
                    })()`), label + ' code stays in its box and Copy exports it');
                }
                if (touch) {
                    await page.goto(app.base + '/icons');
                    assert.equal(await page.evaluate(`document.querySelector('[data-ovk-copy="#ic-use-wc"]').offsetWidth`), 34,
                        'unrelated snippets keep their existing kit sizing');
                }
            } finally {
                await page.close();
            }
        }
        const page = await browser.openPage(chrome, context, { width: 390, height: 900, js: false });
        try {
            await page.goto(app.base + '/tokens');
            assert.ok(await page.evaluate(`document.querySelector('[data-ovk-copy="#tk-code"]').hidden
                && document.querySelector('#tk-code').textContent.includes('--ov-color-bg-base')
                && document.querySelector('.tk-out-head a').getAttribute('href').includes('download=1')`));
        } finally {
            await page.close();
            await context.dispose();
        }
        console.log('token-copy-target-chrome: Copy has a full touchscreen target and downloads remain available without scripts');
    } finally {
        if (chrome) await chrome.close();
        await app.close();
    }
})().catch((e) => { console.error(e); process.exitCode = 1; });
