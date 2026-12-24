'use strict';
/**
 * /brand's download row in a real Chromium, at 390 px on a touch screen and at 1280 px, in a light (paper) and a dark
 * (vibe) theme (plan 149, "Ship one versioned OpenVibe brand asset family": check the Files row after #622 and #637).
 *
 *   - no sideways scroll; "Download all" and family.json are whole 44 px targets inside the page, side by side at 1280
 *   - "Download all" is the version's ZIP that family.json names, and it answers as a ZIP; every file card answers 200
 *   - every file card is a 44 px target, and the cards in one row are one height (they used to be 62 and 72 px)
 *   - a card's name is in the theme's text colour, readable on the card (Design's plain-link colour used to win)
 */
const assert = require('node:assert/strict');
const browser = require('openvibe-shared/browser-harness');
const { boot } = require('./helpers/boot');

const chrome = browser.findChrome(process.env.CHROME_PATH);
const browserUnavailable = process.env.OV_SKIP_BROWSER === '1' ? 'OV_SKIP_BROWSER=1' : !chrome ? 'Chrome not found' : '';
if (browserUnavailable && process.env.OV_REQUIRE_BROWSER === '1') {
    throw new Error(`Brand browser checks are required: ${browserUnavailable}`);
}

function luminance(rgb) {
    return rgb.match(/[\d.]+/g).slice(0, 3).map(Number).reduce((sum, value, index) => {
        const c = value / 255;
        return sum + [0.2126, 0.7152, 0.0722][index] * (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
    }, 0);
}
const contrast = (a, b) => { const [lo, hi] = [luminance(a), luminance(b)].sort((x, y) => x - y); return (hi + 0.05) / (lo + 0.05); };

const measure = `(async () => {
    const box = (el) => { const r = el.getBoundingClientRect(); return { left: r.left, right: r.right, top: Math.round(r.top + scrollY), w: r.width, h: r.height }; };
    const row = document.querySelector('.br-family-acts');
    row.scrollIntoView({ block: 'start', behavior: 'instant' });
    const probe = document.createElement('span');
    probe.style.color = 'var(--text-primary)';
    document.querySelector('.br').appendChild(probe);
    const textColor = getComputedStyle(probe).color;
    probe.remove();
    const status = async (href, method) => { const r = await fetch(href, { method }); return { status: r.status, type: r.headers.get('content-type') || '' }; };
    const family = await (await fetch('/brand/family.json')).json();
    const buttons = [...row.querySelectorAll('a, button')].map((b) => ({ text: b.textContent.trim(), href: b.getAttribute('href'),
        ...box(b), clipped: b.scrollWidth > b.clientWidth + 1 }));
    const cards = [];
    for (const a of document.querySelectorAll('.br-files > li > a')) {
        const name = a.querySelector('b');
        cards.push({ name: name.textContent, href: a.getAttribute('href'), ...box(a), color: getComputedStyle(name).color,
            ground: getComputedStyle(a).backgroundColor, answer: await status(a.getAttribute('href'), 'HEAD') });
    }
    const zip = buttons[0] && buttons[0].href ? await status(buttons[0].href, 'HEAD') : null;
    return { theme: document.documentElement.dataset.theme, scheme: getComputedStyle(document.documentElement).colorScheme,
        overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth, width: innerWidth,
        zipPath: family.zip && new URL(family.zip.url, location.href).pathname, buttons, cards, zip, textColor };
})()`;

(async () => {
    if (browserUnavailable) {
        console.log(`brand-downloads-chrome: skipped (${browserUnavailable})`);
        return;
    }
    const app = await boot();
    let session;
    try {
        session = await browser.launch({ bin: chrome, args: ['--no-proxy-server', '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1'] });
        const context = await session.newContext();
        for (const width of [390, 1280]) {
            const touch = width === 390;
            const page = await browser.openPage(session, context, { width, height: 900 });
            try {
                await page.send('Emulation.setTouchEmulationEnabled', { enabled: touch });
                for (const [theme, scheme] of [['paper', 'light'], ['vibe', 'dark']]) {
                    const label = `${width}px ${theme}`;
                    await page.goto(app.base + '/brand?ov-try=' + theme);
                    const m = await page.evaluate(measure);
                    assert.equal(m.theme, theme, label + ': the theme is on');
                    assert.equal(m.scheme, scheme, label + ': a ' + scheme + ' page');
                    assert.equal(m.overflow, 0, label + ': no sideways scroll');

                    assert.equal(m.buttons.length, 2, label + ': Download all and family.json');
                    for (const b of m.buttons) {
                        assert.ok(b.h >= 44 && b.w >= 44, `${label}: ${b.text} is a 44 px target (${b.w}x${b.h})`);
                        assert.ok(b.left >= 0 && b.right <= m.width, `${label}: ${b.text} is inside the page (${b.left}-${b.right})`);
                        assert.ok(!b.clipped, `${label}: ${b.text} shows its whole label`);
                    }
                    if (!touch) assert.equal(m.buttons[0].top, m.buttons[1].top, label + ': the two buttons share a line');
                    assert.match(m.buttons[0].text, /^Download all · ZIP, [\d.]+ (MB|KB)$/, label + ': it says what it downloads');
                    assert.equal(m.buttons[0].href, m.zipPath, label + ': Download all is the ZIP family.json names');
                    assert.equal(m.zip.status, 200, label + ': the ZIP answers');
                    assert.match(m.zip.type, /^application\/zip/, label + ': as a ZIP');
                    assert.equal(m.buttons[1].href, '/brand/family.json', label + ': family.json is the second');

                    assert.equal(m.cards.length, 7, label + ': five marks, the app icon and the brand face');
                    const rows = new Map();
                    for (const c of m.cards) {
                        assert.equal(c.answer.status, 200, `${label}: ${c.name} downloads (${c.href})`);
                        assert.ok(c.h >= 44 && c.left >= 0 && c.right <= m.width, `${label}: ${c.name} is a whole 44 px target`);
                        assert.equal(c.color, m.textColor, `${label}: ${c.name} is in the text colour, not the link colour`);
                        assert.ok(contrast(c.color, c.ground) >= 4.5, `${label}: ${c.name} is readable on its card`);
                        rows.set(c.top, [...(rows.get(c.top) || []), c]);
                    }
                    for (const [top, row] of rows) {
                        const heights = row.map((c) => Math.round(c.h));
                        assert.ok(Math.max(...heights) - Math.min(...heights) <= 1, `${label}: the cards in the row at ${top} are one height (${heights})`);
                    }
                    assert.equal(rows.size, touch ? 7 : 2, label + (touch ? ': one card a row on a phone' : ': two rows on a computer'));
                }
            } finally {
                await page.close();
            }
        }
        await context.dispose();
        console.log('brand-downloads-chrome: the Files row holds at 390 and 1280 px, light and dark');
    } finally {
        if (session) await session.close();
        await app.close();
    }
})().catch((e) => { console.error(e); process.exitCode = 1; });
