'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const browser = require('openvibe-shared/browser-harness');
const { boot } = require('./boot');
const { auditPage, enforceIconRule, pseudoStates, stateFindings, assertAligned } = require('../../server/review/icon-alignment');
const { RULES } = require('../../server/rules/register');

// labelled-hover-ink-shift: a labelled button keeps its box while hover slides only its glyph 4 px
// sideways. Its words give no static horizontal reference, so the state gate must compare the glyph
// with its own baseline capture: unchanged hover passes, the planted x shift fails. A page without a
// labelled control (the catalogue) gets a synthetic one, styled by the page's own CSS.
async function labelledHoverInkShift(page, before, root, label) {
    const measured = (e) => !e.iconOnly && !e.symbol && e.textInk && e.ink && !e.clipped && !e.occluded;
    let labelled = before.entries.find(measured);
    if (!labelled) {
        await page.evaluate(`(() => {
            const button = document.createElement('button');
            button.type = 'button'; button.id = 'ov-test-labelled';
            button.style.cssText = 'display:inline-flex;align-items:center;gap:8px;padding:8px 14px;margin:16px;font:inherit';
            button.innerHTML = '<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path d="M5 12h14M12 5v14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg><span>Add item</span>';
            document.querySelector(${JSON.stringify(root.split(',')[0])}).append(button);
        })()`);
        labelled = { selector: '#ov-test-labelled > svg:nth-child(1)', interaction: '#ov-test-labelled' };
    }
    const options = { root, visibleOnly: true };
    const hover = async (states) => { await pseudoStates(page, [{ selector: labelled.interaction, states }]); await page.settle({ minMs: 300, maxMs: 800 }); };
    const gate = async (baseline) => {
        const changed = await auditPage(page, options);
        changed.findings.push(...stateFindings(baseline, changed));
        assertAligned(changed, `${label} labelled hover`);
        return changed;
    };
    try {
        await page.evaluate(`document.querySelector(${JSON.stringify(labelled.selector)}).scrollIntoView({block:'center',behavior:'instant'})`);
        await page.settle({ minMs: 200, maxMs: 600 });
        const baseline = await auditPage(page, options);
        assert(baseline.entries.some((e) => e.selector === labelled.selector && measured(e)), `${label}: the labelled glyph and its words are measured in view`);
        await hover(['hover']);
        await gate(baseline);
        await page.evaluate(`(() => {
            document.querySelector(${JSON.stringify(labelled.selector)}).setAttribute('data-ov-test-shift', '');
            const style = document.createElement('style');
            style.id = 'ov-test-shift';
            style.textContent = ${JSON.stringify(`:is(${labelled.interaction}):hover [data-ov-test-shift] { translate: 4px 0 !important; }`)};
            document.head.append(style);
        })()`);
        await hover([]);
        await hover(['hover']);
        await assert.rejects(() => gate(baseline), /state-ink-x/, `${label}: a labelled glyph sliding 4 px on hover fails the build`);
        console.log(`${label}: labelled hover ink shift rejected on ${labelled.interaction === '#ov-test-labelled' ? 'a synthetic' : 'the real'} control ${labelled.interaction}`);
    } finally {
        await page.evaluate(`['#ov-test-shift', '#ov-test-labelled'].forEach((s) => document.querySelector(s)?.remove()); document.querySelector('[data-ov-test-shift]')?.removeAttribute('data-ov-test-shift')`);
        await hover([]).catch(() => {});
    }
}

// Exercise the real server-rendered component catalogue. A centred SVG box is insufficient: shifting only
// the drawing must fail the same gate that accepts the unchanged page. Missing Chrome must fail this gate.
async function run(width, route = '/components') {
    const app = await boot();
    let chrome;
    try {
        assert(RULES.find((r) => r.id === 'icons-fill-their-place').checked.includes(`test/icons-rule-measures-rendered-ink-${width}-chrome.test.js`));
        chrome = await browser.launch({});
        for (const theme of ['paper', 'vibe']) {
            const context = await chrome.newContext();
            const page = await browser.openPage(chrome, context, { width, height: 900 });
            try {
                await page.send('Emulation.setDeviceMetricsOverride', { width, height: 900, deviceScaleFactor: 2, mobile: width < 700 });
                await page.goto(`${app.base}${route}?ov-try=${theme}`);
                await page.evaluate('document.fonts.ready.then(()=>true)');
                await page.settle({ minMs: 600, maxMs: 1200 });
                if (route === '/create') {
                    const clipped = await page.evaluate(`(() => {
                        const context = document.createElement('canvas').getContext('2d');
                        return [...document.querySelectorAll('.dv-kinds b, .dv-mod > summary b')].filter((label) => {
                            const style = getComputedStyle(label);
                            context.font = style.font;
                            const ink = context.measureText(label.textContent);
                            return label.getBoundingClientRect().height + 0.5 < ink.actualBoundingBoxAscent + ink.actualBoundingBoxDescent;
                        }).map(label => label.textContent);
                    })()`);
                    assert.deepEqual(clipped, [], 'trimmed choice labels retain the full painted height of capitals and descenders');
                }
                const options = { root: route === '/create' ? '.dv-composer,.dv-create-door' : '#main', fullPage: true, evidence: !!process.env.ICON_AUDIT_EVIDENCE };
                const before = await enforceIconRule(page, options);
                if (process.env.ICON_AUDIT_EVIDENCE) {
                    fs.mkdirSync(process.env.ICON_AUDIT_EVIDENCE, { recursive: true });
                    for (const [index, frame] of before.captures.entries()) fs.writeFileSync(path.join(process.env.ICON_AUDIT_EVIDENCE, `design-${route.slice(1)}-${width}-${theme}-${index + 1}.png`), Buffer.from(frame.screenshot, 'base64'));
                }
                const controls = [...new Set(before.entries.filter((e) => !e.clipped && !e.occluded).map((e) => e.interaction || e.control))];
                for (const state of ['hover', 'focus', 'active']) {
                    await pseudoStates(page, controls.map((selector) => ({ selector, states: state === 'focus' ? ['focus', 'focus-visible'] : [state] })));
                    await page.settle({ minMs: 400, maxMs: 1000 });
                    const changed = await enforceIconRule(page, options);
                    changed.findings.push(...stateFindings(before, changed));
                    assertAligned(changed, `Design catalogue ${state}`);
                    await pseudoStates(page, controls.map((selector) => ({ selector, states: [] })));
                }
                await labelledHoverInkShift(page, before, options.root, `${route} ${width} ${theme}`);
                if (route === '/create') {
                    const modules = await page.evaluate('[...document.querySelectorAll(".dv-mod")].map(el=>el.dataset.mod)');
                    for (const module of modules) {
                        await page.evaluate(`document.querySelector('.dv-mod[data-mod="${module}"]>summary').click()`);
                        await page.settle({ minMs: 400, maxMs: 1000 });
                        // The open sheet can cover the composer and part of the link below it. Those
                        // partially covered words are not an optical label for the uncovered arrow.
                        const panel = await auditPage(page, { ...options, root: `.dv-mod[data-mod="${module}"] .dv-mod-sheet` });
                        if (panel.entries.length) assertAligned(panel, `Create open ${module}`);
                        else console.log(`Coverage gap: open ${module} has no supported glyphs; CSS pseudo-element drawings need a fixture`);
                        await page.evaluate(`document.querySelector('.dv-mod[data-mod="${module}"]>summary').click()`);
                    }
                    // Hold the local API response so the real submit handler renders its busy label.
                    await page.evaluate(`(() => { const original = window.fetch; window.fetch = (...args) => String(args[0]).includes('/api/create') ? new Promise(()=>{}) : original(...args); document.querySelector('#dv-prompt').value = 'A simple page'; document.querySelector('.dv-composer').requestSubmit(); })()`);
                    assert(await page.evaluate('document.querySelector(".dv-go").getAttribute("aria-busy") === "true"'), 'the submit handler renders the busy state');
                    await enforceIconRule(page, options);
                    continue;
                }
                const icon = before.entries.find((e) => e.iconOnly && e.ink && !e.clipped && !e.occluded);
                assert(icon, 'the catalogue renders an icon cell');
                await page.evaluate(`document.querySelector(${JSON.stringify(icon.selector)}).scrollIntoView({block:'center',behavior:'instant'})`);
                await page.evaluate(`document.querySelector(${JSON.stringify(icon.selector)}).style.setProperty('translate', '4px 0', 'important')`);
                await assert.rejects(() => enforceIconRule(page, { root: '#main', visibleOnly: true }), /ink-centre-x/, `${width} ${theme}: displaced ink fails the build`);
                await page.evaluate(`document.querySelector(${JSON.stringify(icon.selector)}).style.removeProperty('translate')`);
            } finally { await page.close(); await context.dispose(); }
        }
        console.log(`Design icon rule measures ${route} at ${width} in Paper/Vibe${route === '/components' ? ' and rejects displaced ink' : ', including busy submit; CSS-only panel marks remain a coverage gap'}`);
    } finally { if (chrome) await chrome.close(); await app.close(); }
}
module.exports = { run };
