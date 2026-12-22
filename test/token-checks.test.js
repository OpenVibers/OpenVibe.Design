'use strict';
/**
 * /tokens carries the studio's checks for every half it exports: the required WCAG contrast pairs (a failing one says
 * so in words and points back to the studio), the advisory lines-against-cards, and the theme seen with protanopia,
 * deuteranopia, tritanopia and in gray, naming the weakest pair and a success/danger pair that looks alike.
 */
const assert = require('assert');
const tokens = require('openvibe-shared/tokens');
const { deriveTokens } = require('openvibe-shared/builtin-themes');
const { checkDoc } = require('../server/tokens/checks');
const { boot, check, done } = require('./helpers/boot');

const docOf = (t) => tokens.fromTheme({ ...t, variables: deriveTokens({ ...t.variables }, t.mode) });

(async () => {
    const themes = [
        { id: 'vibe', name: 'Vibe', slug: 'vibe', mode: 'dark', variables: { '--bg-primary': '#0a0f1c', '--bg-card': '#131c2e', '--text-primary': '#e6edf7', '--accent': '#3b82f6', '--border': '#1f2d47' } },
        { id: 'cloud', name: 'Vibe Light', slug: 'cloud', mode: 'light', variables: { '--bg-primary': '#f5f7fb', '--bg-card': '#ffffff', '--text-primary': '#0f172a', '--accent': '#2563eb', '--border': '#d8dee9' } },
        // A link colour set too dark to read on its page (derive lifts text, not a dark theme's links), and a red/green status pair.
        { id: 'murk', name: 'Murk <b>', slug: 'murk', mode: 'dark', variables: { '--bg-primary': '#101010', '--bg-card': '#181818', '--text-primary': '#f0f0f0', '--text-muted': '#3a3a3a', '--accent': '#3b82f6', '--accent-light': '#1e3a8a', '--border': '#2a2a2a', '--success': '#22c55e', '--danger': '#ef4444' } },
        // Status colours that differ only in lightness stay apart for every kind of vision.
        { id: 'clear', name: 'Clear', slug: 'clear', mode: 'dark', variables: { '--bg-primary': '#000000', '--bg-card': '#000000', '--text-primary': '#ffffff', '--text-muted': '#cccccc', '--accent': '#ffffff', '--border': '#777777', '--success': '#ffffff', '--danger': '#333333' } },
    ];

    await check('checkDoc: the required pairs gate ok, lines against cards is advice', () => {
        const murk = checkDoc(docOf(themes[2]));
        const links = murk.contrast.find((c) => c.label === 'Links on the background');
        assert.strictEqual(links.required, true);
        assert.strictEqual(links.pass, false, `links ${links.ratio}`);
        assert.strictEqual(murk.contrast.find((c) => c.label === 'Muted text on cards').pass, true, 'derived muted text is lifted to the floor');
        assert.strictEqual(murk.ok, false);
        const lines = murk.contrast.find((c) => c.label === 'Lines against cards');
        assert.strictEqual(lines.required, false);
        const vibe = checkDoc(docOf(themes[0]));
        assert.strictEqual(vibe.ok, true, JSON.stringify(vibe.contrast));
        const bare = checkDoc(tokens.fromTheme({ name: 'Bare', mode: 'dark', variables: { '--bg-primary': '#000000', '--text-primary': '#ffffff' } }));
        const button = bare.contrast.find((c) => c.label === 'Button text');
        assert.deepStrictEqual([button.missing, button.pass, button.ratio], [true, true, null], 'a pair the file lacks is said, not dropped');
        assert.strictEqual(bare.contrast.length, 6);
        assert.deepStrictEqual(vibe.contrast.map((c) => c.label), ['Text on the background', 'Text on cards', 'Muted text on cards', 'Button text', 'Links on the background', 'Lines against cards']);
    });

    await check('checkDoc: four colour-vision views; red and green look alike to deuteranopia, lightness stays apart', () => {
        const murk = checkDoc(docOf(themes[2]));
        assert.deepStrictEqual(murk.vision.map((v) => v.id), ['protan', 'deutan', 'tritan', 'gray']);
        const deutan = murk.vision.find((v) => v.id === 'deutan');
        assert.strictEqual(deutan.apart, false, `deutan delta ${deutan.delta}`);
        assert.strictEqual(murk.vision.find((v) => v.id === 'tritan').apart, true, 'red and green stay apart without blue');
        assert.strictEqual(deutan.readable, false, 'the unreadable links are unreadable here too');
        assert.strictEqual(deutan.weakest, 'Links on the background');
        const clear = checkDoc(docOf(themes[3]));
        for (const v of clear.vision) {
            assert.strictEqual(v.apart, true, `${v.id} delta ${v.delta}`);
            assert.strictEqual(v.readable, true, `${v.id} ${v.ratio}`);
        }
        // The gray view keeps luminance, so its lowest ratio is the plain lowest required ratio.
        const low = Math.min(...clear.contrast.filter((c) => c.required).map((c) => c.ratio));
        assert.ok(Math.abs(clear.vision.find((v) => v.id === 'gray').ratio - low) <= 0.1);
    });

    const t = await boot({ network: { themes } });

    await check('/tokens shows the checks for each half it exports', async () => {
        const r = await t.get('/tokens?theme=vibe&format=css');
        assert.strictEqual(r.status, 200);
        assert.match(r.text, /<h2 id="tk-checks-h">Checks for this file<\/h2>/);
        const halves = r.text.match(/<div class="tk-check-half" data-ok="[01]">/g) || [];
        assert.strictEqual(halves.length, 2, 'dark and light');
        assert.match(r.text, /<h3>Vibe <small>Dark<\/small><\/h3>[\s\S]*<h3>Vibe Light<\/h3>/, 'a name that says its mode does not say it twice');
        assert.match(r.text, /Every required contrast check passes\./);
        for (const id of ['protan', 'deutan', 'tritan', 'gray']) assert.match(r.text, new RegExp(`data-vision="${id}"`), id);
        const one = await t.get('/tokens?theme=vibe&both=0');
        assert.strictEqual((one.text.match(/class="tk-check-half"/g) || []).length, 1, 'one half when only one is exported');
    });

    await check('a failing export says so in words, links to the studio, and escapes the theme name', async () => {
        const r = await t.get('/tokens?theme=murk');
        assert.strictEqual(r.status, 200);
        assert.match(r.text, /data-ok="0"/);
        assert.match(r.text, /1 required check is below the floor\. <a href="\/themes\?theme=murk">Fix it in the studio<\/a>/);
        assert.match(r.text, /<li class="is-fail"><b>Links on the background<\/b><span>[\d.]+:1 · needs 4\.5<\/span><\/li>/);
        assert.match(r.text, /<li class="is-warn" data-vision="deutan"><b>Deuteranopia \(green-blind\)<\/b><span>Links on the background [\d.]+:1 · success and danger look alike<\/span><\/li>/);
        assert.match(r.text, /<h3>Murk &lt;b&gt; <small>Dark<\/small><\/h3>/);
    });

    await t.close();
    done();
})();
