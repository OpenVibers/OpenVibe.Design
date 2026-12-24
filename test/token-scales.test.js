'use strict';
/**
 * The token files carry the kit's spacing, sizes and type (plan 293: one semantic DTCG source across every web and
 * native format, colour, radius, space, type and motion alike). Every value of openvibe-shared/tokens' SCALES for
 * space, size, type.size and type.weight is read back out of each of the seven files (the DTCG JSON, the CSS, the
 * Tailwind preset, the Style Dictionary source, the Swift, the Kotlin and the Android XML), for every built-in theme and
 * a community one, and the JSON says the same sizes as the document openvibe-shared/tokens makes for the /tokens page.
 */
const assert = require('assert');
const sharedTokens = require('openvibe-shared/tokens');
const { BUILTIN_THEMES } = require('openvibe-shared/builtin-themes');
const { boot, check, done } = require('./helpers/boot');
const { FORMATS, findTheme, render } = require('../server/tokens/exports');
const formats = require('../server/tokens/formats');

// The oracle: openvibe-shared's own scales, walked here, not through Design's code.
const WANT = [];
for (const [path, def] of [['space', sharedTokens.SCALES.space], ['size', sharedTokens.SCALES.size], ['type.size', sharedTokens.SCALES.type.size], ['type.weight', sharedTokens.SCALES.type.weight]]) {
    for (const [id, n] of Object.entries(def)) if (!id.startsWith('$')) WANT.push({ path: `${path}.${id}`, id, n, weight: def.$type === 'fontWeight' });
}
const camel = (p) => p.split('.').map((x, i) => (i ? x[0].toUpperCase() + x.slice(1) : x)).join('');
const kebab = (p) => p.replace(/\./g, '-');
const snake = (p) => p.replace(/\./g, '_');
const get = (o, p) => p.split('.').reduce((x, k) => (x ? x[k] : undefined), o);
const SWIFT = { 400: 'regular', 600: 'semibold', 700: 'bold', 800: 'heavy' };
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Every scale value, read out of one file, or the first one that is missing. */
function readBack(format, text) {
    const missing = [];
    const has = (re, w) => { if (!re.test(text)) missing.push(w.path); };
    if (format === 'tokens' || format === 'style-dictionary') {
        const doc = JSON.parse(text);
        for (const w of WANT) {
            const leaf = get(doc, w.path) || {};
            const value = format === 'tokens' ? leaf.$value : leaf.value;
            const type = format === 'tokens' ? leaf.$type : leaf.type;
            const ok = w.weight ? Number(value) === w.n && type === 'fontWeight' : value === `${w.n}px` && type === 'dimension';
            if (!ok) missing.push(w.path);
        }
    } else if (format === 'tailwind') {
        const mod = { exports: {} };
        new Function('module', 'exports', text)(mod, mod.exports);
        const x = mod.exports.theme.extend;
        for (const w of WANT) {
            const v = w.path.startsWith('space.') ? (x.spacing || {})[w.id]
                : w.path.startsWith('size.') ? (x.spacing || {})[`ov-${w.id}`]
                    : w.path.startsWith('type.size.') ? (x.fontSize || {})[w.id] : (x.fontWeight || {})[w.id];
            if (v !== (w.weight ? String(w.n) : `${w.n}px`)) missing.push(w.path);
        }
    } else {
        for (const w of WANT) {
            if (format === 'css') has(new RegExp(`--ov-${esc(kebab(w.path))}: ${w.n}${w.weight ? '' : 'px'};`), w);
            if (format === 'swift') has(new RegExp(`public static let ${camel(w.path)}: ${w.weight ? `Font\\.Weight = \\.${SWIFT[w.n]}` : `CGFloat = ${w.n}`}\\n`), w);
            if (format === 'kotlin') has(new RegExp(`val ${camel(w.path)} = ${w.weight ? `FontWeight\\(${w.n}\\)` : `${w.n}\\.${w.path.startsWith('type.') ? 'sp' : 'dp'}`}\\n`), w);
            if (format === 'android') has(new RegExp(w.weight ? `<integer name="ov_${snake(w.path)}">${w.n}</integer>` : `<dimen name="ov_${snake(w.path)}">${w.n}${w.path.startsWith('type.') ? 'sp' : 'dp'}</dimen>`), w);
        }
    }
    return missing;
}

/** The identifiers a Swift or Kotlin file declares: each once, or the file does not build. */
const declared = (text, re) => [...text.matchAll(re)].map((m) => m[1]);
const dupes = (names) => names.filter((n, i) => names.indexOf(n) !== i);

(async () => {
    const themes = [
        { id: 'aurora', name: 'Aurora', slug: 'aurora', mode: 'dark', description: 'A community theme.', variables: { '--bg-primary': '#101820', '--bg-card': '#16212c', '--text-primary': '#f2f7f5', '--accent': '#00e0a4' } },
    ];
    const t = await boot({ network: { themes } });

    await check('the scales are the ones openvibe-shared ships', () => {
        assert.ok(WANT.length >= 15, 'space, size and type are there to check');
        assert.deepStrictEqual(WANT.find((w) => w.path === 'size.tap').n, 44, 'the tap size');
        assert.deepStrictEqual(FORMATS.map((f) => f.id), ['tokens', 'css', 'tailwind', 'style-dictionary', 'swift', 'kotlin', 'android']);
    });

    await check('every file a tool fetches carries every spacing, size and type value', async () => {
        for (const slug of ['vibe', 'paper', 'aurora']) {
            for (const f of FORMATS) {
                const r = await t.get(`/tokens/${slug}.${f.ext}`);
                assert.strictEqual(r.status, 200, `${slug}.${f.ext}`);
                assert.deepStrictEqual(readBack(f.id, r.text), [], `${slug}.${f.ext} says every scale`);
            }
        }
    });

    await check('every built-in theme, in every format, and its JSON says what openvibe-shared says', () => {
        assert.ok(BUILTIN_THEMES.length > 3);
        for (const theme of BUILTIN_THEMES) {
            const found = findTheme([], theme.slug || theme.id);
            assert.ok(found, theme.id);
            for (const f of FORMATS) assert.deepStrictEqual(readBack(f.id, render(f.id, found.theme)), [], `${theme.id}.${f.ext}`);
            // One semantic source: the file's space, size and type are the document the /tokens page compiles.
            const ours = JSON.parse(render('tokens', found.theme));
            const theirs = sharedTokens.fromTheme(found.theme);
            for (const w of WANT) assert.deepStrictEqual(get(ours, w.path).$value, get(theirs, w.path).$value, `${theme.id} ${w.path}`);
        }
    });

    await check('the Swift and the Kotlin declare each name once, with the imports they use', () => {
        const theme = findTheme([], 'vibe').theme;
        const swift = render('swift', theme);
        const kt = render('kotlin', theme);
        assert.deepStrictEqual(dupes(declared(swift, /public static let (\w+)/g)), [], 'Swift');
        assert.deepStrictEqual(dupes(declared(kt, /\bval (\w+) =/g)), [], 'Kotlin');
        assert.match(kt, /^import androidx\.compose\.ui\.unit\.sp$/m);
        assert.match(kt, /^import androidx\.compose\.ui\.text\.font\.FontWeight$/m);
        const xml = render('android', theme);
        assert.deepStrictEqual(dupes(declared(xml, /name="([^"]+)"/g)), [], 'Android XML');
    });

    await check('a scale value that is not a sane number never reaches a file', () => {
        const doc = {
            $extensions: { 'network.openvibe': { name: 'Odd', slug: 'odd', mode: 'dark' } },
            space: { xs: { $type: 'dimension', $value: '4px; } body { display: none' }, sm: { $type: 'dimension', $value: '8px' } },
            type: { weight: { bold: { $type: 'fontWeight', $value: '700); import os' } } },
        };
        const css = formats.css(doc);
        assert.ok(!css.includes('display: none'), 'a value cannot close the rule');
        assert.match(css, /--ov-space-sm: 8px;/, 'a real size passes');
        assert.ok(!/--ov-space-xs/.test(css), 'the odd one is left out');
        assert.ok(!formats.kotlin(doc).includes('import os') && !formats.swift(doc).includes('import os'));
    });

    await check('the /tokens page says what the files carry', async () => {
        const html = (await t.get('/tokens?theme=aurora')).text;
        assert.ok(html.includes('with the motion, spacing, tap size and type every OpenVibe page shares'), 'the files row');
    });

    await t.close();
    done();
})();
