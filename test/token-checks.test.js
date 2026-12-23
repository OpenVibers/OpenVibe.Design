'use strict';
/**
 * /tokens carries the studio's checks for every half it exports: the required WCAG contrast pairs (a failing one says
 * so in words and points back to the studio), the advisory lines-against-cards, and the theme seen with protanopia,
 * deuteranopia, tritanopia and in gray, naming the weakest pair and a success/danger pair that looks alike. A see-through
 * colour is read where it is drawn; a pair the file does not let it read is unassessed, never a pass; each half names
 * the theme it comes from and links its repair there.
 */
const assert = require('assert');
const tokens = require('openvibe-shared/tokens');
const { deriveTokens } = require('openvibe-shared/builtin-themes');
const { checkDoc } = require('../server/tokens/checks');
const { boot, check, done } = require('./helpers/boot');

const docOf = (t) => tokens.fromTheme({ ...t, variables: deriveTokens({ ...t.variables }, t.mode) });

(async () => {
    const themes = [
        { id: 'vibe', name: 'Vibe', slug: 'vibe', mode: 'dark', variables: { '--bg-primary': '#0a0f1c', '--bg-card': '#131c2e', '--text-primary': '#e6edf7', '--text-muted': '#94a3b8', '--accent': '#3b82f6', '--border': '#1f2d47' } },
        { id: 'cloud', name: 'Vibe Light', slug: 'cloud', mode: 'light', variables: { '--bg-primary': '#f5f7fb', '--bg-card': '#ffffff', '--text-primary': '#0f172a', '--text-muted': '#475569', '--accent': '#2563eb', '--border': '#d8dee9' } },
        // A link colour set too dark to read on its page (derive lifts text, not a dark theme's links), and a red/green status pair.
        { id: 'murk', name: 'Murk <b>', slug: 'murk', mode: 'dark', variables: { '--bg-primary': '#101010', '--bg-card': '#181818', '--text-primary': '#f0f0f0', '--text-muted': '#3a3a3a', '--accent': '#3b82f6', '--accent-light': '#1e3a8a', '--border': '#2a2a2a', '--success': '#22c55e', '--danger': '#ef4444' } },
        // A dark half that fails (its links), exported with a light half that passes: the pair midnight/dawn.
        { id: 'midnight', name: 'Midnight', slug: 'midnight', mode: 'dark', variables: { '--bg-primary': '#101010', '--bg-card': '#181818', '--text-primary': '#f0f0f0', '--text-muted': '#a3a3a3', '--accent': '#3b82f6', '--accent-light': '#1e3a8a', '--border': '#2a2a2a' } },
        { id: 'dawn', name: 'Dawn', slug: 'dawn', mode: 'light', variables: { '--bg-primary': '#f5f7fb', '--bg-card': '#ffffff', '--text-primary': '#0f172a', '--text-muted': '#475569', '--accent': '#2563eb', '--border': '#d8dee9' } },
        // Only an accent: nothing to read text or links against.
        { id: 'spark', name: 'Spark', slug: 'spark', mode: 'dark', variables: { '--accent': '#3b82f6' } },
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
        assert.deepStrictEqual([button.missing, button.status, button.pass, button.ratio], [true, 'unassessed', null, null], 'a pair the file lacks is said, not dropped, and not passed');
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
        const clear = checkDoc(docOf(themes.find((x) => x.id === 'clear')));
        for (const v of clear.vision) {
            assert.strictEqual(v.apart, true, `${v.id} delta ${v.delta}`);
            assert.strictEqual(v.readable, true, `${v.id} ${v.ratio}`);
        }
        // The gray view keeps luminance, so its lowest ratio is the plain lowest required ratio.
        const low = Math.min(...clear.contrast.filter((c) => c.required).map((c) => c.ratio));
        assert.ok(Math.abs(clear.vision.find((v) => v.id === 'gray').ratio - low) <= 0.1);
    });

    const t = await boot({ network: { themes } });

    // The sRGB "over" a browser paints, written out apart from the module: top colour, alpha, the solid colour below.
    const over = (top, a, below) => top.map((v, i) => v * a + below[i] * (1 - a));
    const lumOf = (rgb) => { const c = rgb.map((v) => { const x = v / 255; return x <= 0.04045 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4); }); return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]; };
    const contrastOf = (a, b) => { const x = lumOf(a), y = lumOf(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
    const bare = (variables) => checkDoc(tokens.fromTheme({ name: 'Glass', mode: 'dark', variables }));
    const row = (c, label) => c.contrast.find((x) => x.label === label);

    await check('composite: a see-through label is read over its see-through card or button and what is under it', () => {
        const page = [0, 0, 0], white = [255, 255, 255], black = [0, 0, 0];
        const glass = bare({
            '--bg-primary': '#000000', '--bg-card': 'rgba(255,255,255,0.1)', '--text-primary': '#ffffff',
            '--text-muted': 'rgba(255,255,255,0.4)', '--accent': '#60a5fa',
            '--accent-strong': 'rgba(255,255,255,0.5)', '--on-accent-strong': 'rgba(0,0,0,0.6)', '--border': '#444444',
        });
        // Muted text on the card: the text over the card over the page.
        const card = over(white, 0.1, page);
        const muted = contrastOf(over(white, 0.4, card), card);
        assert.strictEqual(row(glass, 'Muted text on cards').ratio, Math.floor(muted * 10) / 10);
        // The button is drawn on the page and on the card; it reads at the weaker of the two.
        const onPage = over(white, 0.5, page), onCard = over(white, 0.5, card);
        const button = Math.min(contrastOf(over(black, 0.6, onPage), onPage), contrastOf(over(black, 0.6, onCard), onCard));
        const b = row(glass, 'Button text');
        assert.strictEqual(b.ratio, Math.floor(button * 10) / 10, `button ${b.ratio}`);
        assert.ok(button < 4.5 && b.status === 'fail' && b.pass === false, 'the label over the see-through button fails (the old reading, over the page alone, was 5.2)');
        assert.strictEqual(glass.verdict, 'fail');
        assert.strictEqual(glass.ok, false);
        // A see-through page sits on something this file does not know: what is on it is not assessed, not assumed black.
        const veil = bare({ '--bg-primary': 'rgba(0,0,0,0.5)', '--bg-card': 'rgba(20,20,20,0.5)', '--text-primary': '#ffffff', '--accent': '#93c5fd', '--accent-strong': '#1d4ed8', '--on-accent-strong': '#ffffff' });
        for (const label of ['Text on the background', 'Text on cards', 'Links on the background']) {
            const r = row(veil, label);
            assert.deepStrictEqual([r.status, r.pass, r.ratio, r.why], ['unassessed', null, null, 'underlay'], label);
        }
        assert.strictEqual(row(veil, 'Button text').status, 'pass', 'a solid button needs nothing under it');
        assert.strictEqual(veil.verdict, 'partial');
        assert.strictEqual(veil.ok, false);
        // A see-through card with no page under it is not read either.
        const noPage = bare({ '--bg-card': 'rgba(20,20,20,0.5)', '--text-primary': '#ffffff' });
        assert.strictEqual(row(noPage, 'Text on cards').why, 'underlay');
    });

    await check('missing-evidence: a file without the colours a pair needs is partial, never all-pass', async () => {
        const spark = checkDoc(docOf(themes.find((x) => x.id === 'spark')));
        assert.strictEqual(spark.ok, false);
        assert.strictEqual(spark.verdict, 'partial');
        assert.ok(spark.unassessed >= 1);
        for (const c of spark.contrast.filter((x) => x.status === 'unassessed')) assert.strictEqual(c.pass, null, c.label);
        assert.ok(!spark.contrast.some((c) => c.required && c.status === 'unassessed' && c.pass), 'an unread pair is not a pass');
        const accentOnly = bare({ '--accent': '#3b82f6' });
        assert.deepStrictEqual([accentOnly.ok, accentOnly.verdict, accentOnly.unassessed], [false, 'partial', 5]);
        for (const v of accentOnly.vision) assert.deepStrictEqual([v.readable, v.ratio, v.partial, v.assessed], [null, null, true, 0], v.id);
        // A colour the file has but this cannot read is not swapped for the next one in the list.
        const alias = tokens.fromTheme({ name: 'Alias', mode: 'dark', variables: { '--bg-primary': '#000000', '--text-primary': '#ffffff', '--accent': '#93c5fd' } });
        alias.color.accent.light = { $type: 'color', $value: '{color.accent.base}' };
        assert.deepStrictEqual([row(checkDoc(alias), 'Links on the background').status, row(checkDoc(alias), 'Links on the background').why], ['unassessed', 'unreadable']);
        // The page says so: no all-pass line, a not-passed line with the way to the studio.
        const r = await t.get('/tokens?theme=spark');
        assert.strictEqual(r.status, 200);
        assert.match(r.text, /<div class="tk-check-half" data-ok="0" data-verdict="partial"/);
        assert.doesNotMatch(r.text, /Every required contrast check passes/);
        assert.match(r.text, /required checks are not read from this file, so it has not passed\. <a href="\/themes\?theme=spark">Complete it in the studio<\/a>/);
        assert.match(r.text, /<li class="is-warn" data-status="unassessed"><b>Text on the background<\/b><span>not in this file<\/span><\/li>/);
        for (const id of ['protan', 'deutan', 'tritan', 'gray']) {
            assert.match(r.text, new RegExp(`<li class="is-warn" data-vision="${id}"><b>[^<]+</b><span>[^<]*\\(1 of 5 required pairs\\)</span></li>`), `${id}: read over the one pair it has, and says so`);
        }
        assert.doesNotMatch(r.text.slice(r.text.indexOf('tk-checks-h')), /class="is-pass" data-vision/, 'no colour-vision row passes on no evidence');
    });

    await check('export-half-links: each half names its source and half, and its repair opens that theme', async () => {
        // A light theme exported with its dark half: the failing dark half is fixed in the dark theme.
        const r = await t.get('/tokens?theme=dawn&format=css');
        assert.strictEqual(r.status, 200);
        const halves = [...r.text.matchAll(/<div class="tk-check-half" data-ok="([01])" data-verdict="(\w+)" data-half="(\w+)" data-source="(\w+)"><h3>([^<]*) <small>([^<]*)<\/small><\/h3>\s*<p class="tk-verdict">([\s\S]*?)<\/p>/g)]
            .map((m) => ({ ok: m[1], verdict: m[2], half: m[3], source: m[4], name: m[5], small: m[6], words: m[7] }));
        assert.deepStrictEqual(halves.map((h) => [h.half, h.source, h.name, h.small, h.verdict]),
            [['dark', 'midnight', 'Midnight', 'Dark half', 'fail'], ['light', 'dawn', 'Dawn', 'Light half', 'pass']]);
        assert.match(halves[0].words, /<a href="\/themes\?theme=midnight">Fix it in the studio<\/a>/);
        assert.doesNotMatch(halves[0].words, /theme=dawn/, 'not the light theme the page was opened on');
        assert.match(r.text, /:root\[data-theme-mode=&quot;dark&quot;\]|:root\[data-theme-mode="dark"\]/, 'the CSS shown is the paired file');
        assert.match(r.text, /This file carries both halves/);
        // The same theme alone: one half, the light one, from dawn.
        const one = await t.get('/tokens?theme=dawn&format=css&both=0');
        const single = one.text.match(/<div class="tk-check-half"[^>]*data-half="(\w+)" data-source="(\w+)"><h3>([^<]*) <small>([^<]*)<\/small>/g) || [];
        assert.strictEqual(single.length, 1);
        assert.match(single[0], /data-half="light" data-source="dawn"><h3>Dawn <small>Light<\/small>/);
        assert.match(one.text, /This file carries one half\./);
        // The dark theme alone links to itself.
        const dark = await t.get('/tokens?theme=midnight&both=0');
        assert.match(dark.text, /data-half="dark" data-source="midnight"[\s\S]*?<a href="\/themes\?theme=midnight">Fix it in the studio<\/a>/);
    });

    await check('/tokens shows the checks for each half it exports', async () => {
        const r = await t.get('/tokens?theme=vibe&format=css');
        assert.strictEqual(r.status, 200);
        assert.match(r.text, /<h2 id="tk-checks-h">Checks for this file<\/h2>/);
        const halves = r.text.match(/<div class="tk-check-half" data-ok="[01]"/g) || [];
        assert.strictEqual(halves.length, 2, 'dark and light');
        assert.match(r.text, /<h3>Vibe <small>Dark half<\/small><\/h3>[\s\S]*<h3>Vibe Light <small>Light half<\/small><\/h3>/, 'each half says which it is');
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
