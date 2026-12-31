'use strict';
// The web exports against the one code-point list (plan 147; server/glyphs/web-parity.js): /icons.css, the <ov-icon>
// web component (its own name filter and batch, and the lookup it asks) and the PNGs inside each favicon set carry every
// glyph, nothing else, drawn as that glyph; a format that falls short is named with the glyphs; a build that fails is a
// 503, never an "ok", and is tried again; the report is open and cached.
const assert = require('node:assert/strict');
const fs = require('fs');
const { boot, check, done } = require('./helpers/boot');
const glyphs = require('openvibe-shared/glyphs');
const ex = require('../server/glyphs/export');
const formats = require('../server/glyphs/formats');
const aliases = require('../server/glyphs/aliases');
const wp = require('../server/glyphs/web-parity');

const NAMES = ['check', 'heart', 'search'];
const SCRIPT = fs.readFileSync(wp.SCRIPT, 'utf8');
const small = (over = {}) => ({ names: NAMES, codepoints: { check: 'E001', heart: 'E002', search: 'E003' }, css: formats.iconsCss(NAMES), ...over });
const byId = (r) => Object.fromEntries(r.formats.map((f) => [f.id, f]));
const favicon = (n) => formats.faviconZip(n, ex.options(formats.FAVICON));
/** A favicon set with some of its files swapped or dropped (undefined drops one). */
const rezip = (n, swap) => {
    const files = { ...wp.unzip(favicon(n)), ...swap };
    return ex.zipOf(Object.entries(files).filter(([, data]) => data !== undefined).map(([name, data]) => ({ name, data })));
};

(async () => {
    const t = await boot();
    try {
        // First, before anything builds the served report: a build that throws answers 503 and is not kept.
        await check('a check that fails answers 503, not ok, and the next request runs it again', async () => {
            const real = wp.report;
            wp.report = async () => { throw new Error('the favicon maker is down'); };
            try {
                const res = await t.get('/api/v1/glyphs/parity/web');
                assert.equal(res.status, 503);
                assert.doesNotMatch(res.text, /"ok":true/);
            } finally { wp.report = real; }
            const again = await t.get('/api/v1/glyphs/parity/web');
            assert.equal(again.status, 200);
            assert.equal(again.headers.get('access-control-allow-origin'), '*');
            assert.match(again.headers.get('cache-control'), /max-age=86400/);
            const body = JSON.parse(again.text);
            assert.equal(body.ok, true, JSON.stringify(body.formats.filter((f) => !f.ok)));
            assert.deepEqual(body.formats.map((f) => f.id), ['css', 'component', 'favicon-png']);
            for (const f of body.formats) assert.equal(f.carries, body.list.codePoints, f.id);
            assert.ok(body.list.codePoints === glyphs.NAMES.length && body.list.codePoints > 200);
            const llms = await t.get('/llms-full.txt');
            assert.ok(llms.text.includes('favicon set against the same code points at GET /api/v1/glyphs/parity/web'), 'the discovery file names the check');
        });

        await check('callers at the same time share one build of what this site serves', async () => {
            const [a, b] = await Promise.all([wp.current(), wp.current()]);
            assert.equal(a, b);
            assert.equal(a.ok, true);
        });
    } finally {
        await t.close();
    }

    await check('a small set that matches passes', async () => {
        const r = await wp.report(small());
        assert.equal(r.ok, true, JSON.stringify(r));
        for (const f of r.formats) assert.equal(f.carries, 3, f.id);
    });

    await check('favicon sets made with different choices also carry every drawing at every size', async () => {
        for (const choices of [
            { ground: 'square', bg: 'ffffff', color: '123456', pad: 20, stroke: 1.5, style: 'line' },
            { ground: 'circle', bg: '111827', color: 'abcdef', pad: 10, stroke: 2.5, style: 'solid' },
        ]) {
            const opts = ex.options({ ...formats.FAVICON, ...choices });
            const customised = (n) => formats.faviconZip(n, opts);
            const r = byId(await wp.report(small({ favicon: customised, bg: opts.bg })))['favicon-png'];
            assert.equal(r.ok, true, JSON.stringify(r));
            assert.equal(r.carries, NAMES.length);
            for (const n of NAMES) {
                const files = wp.unzip(customised(n));
                for (const [file] of formats.FAVICON_PNGS) {
                    assert.ok(!files[file].equals(wp.unzip(favicon(n))[file]), n + ' ' + file + ' is not the default export');
                }
            }
        }
    });

    await check('CSS: a lost class, a lost solid, a wrong picture, a stray class and no shared rule are named', async () => {
        assert.ok(glyphs.solid('search') && !glyphs.solid('check'), 'search has a solid, check has none');
        const full = formats.iconsCss(NAMES);
        const heartLine = full.match(/^\.icon-heart\{.*$/m)[0];
        const css = full.replace(/^\.icon-search\.is-solid\{.*\n/m, '')
            .replace(/^\.icon-check\{.*\n/m, '')
            .replace(heartLine, heartLine.replace('.icon-heart', '.icon-heart-x') + '\n' + formats.iconsCss(['star']).match(/^\.icon-star\{.*$/m)[0].replace('.icon-star', '.icon-heart'));
        const r = byId(await wp.report(small({ css })));
        assert.equal(r.css.ok, false);
        assert.deepEqual(r.css.missing, ['check']);
        assert.deepEqual(r.css.differ.sort(), ['heart', 'search'], 'heart shows the star, search lost its solid');
        assert.deepEqual(r.css.extra, ['heart-x']);
        assert.equal(r.css.carries, 0);
        const bare = byId(await wp.report(small({ css: full.replace(/^\[class\^="icon-"\].*\n/m, '') })));
        assert.equal(bare.css.ok, false);
        assert.match(bare.css.error, /shared mask rule/);
    });

    await check('<ov-icon>: its own filter, its batch against the lookup cap, a wrong answer and a lookup that fails', async () => {
        const strict = await wp.report(small({ script: SCRIPT.replace(/var NAME = \/.+\/;/, 'var NAME = /^[a-z]{1,5}$/;') }));
        assert.deepEqual(byId(strict).component.refused, ['search'], 'the script would never ask for it');
        // The real lookup answers at most LOOKUP_CAP names; a batch bigger than that loses the rest of each batch.
        const batch = aliases.LOOKUP_CAP + 30;
        const big = byId(await wp.report({ script: SCRIPT.replace(/i \+ 60\)/, `i + ${batch})`), favicon: () => null })).component;
        assert.equal(big.ok, false);
        let lost = 0;
        for (let i = 0; i < glyphs.NAMES.length; i += batch) lost += Math.max(0, Math.min(batch, glyphs.NAMES.length - i) - aliases.LOOKUP_CAP);
        assert.ok(lost > 0);
        assert.equal(big.carries, glyphs.NAMES.length - lost);
        assert.equal(big.missing.length, Math.min(lost, 50));
        const swapped = byId(await wp.report(small({ lookup: (l) => aliases.lookup(l).map((g) => (g.asked === 'heart' ? { ...g, name: 'star', svg: glyphs.path('star') } : g)) }))).component;
        assert.deepEqual(swapped.differ, ['heart']);
        const down = byId(await wp.report(small({ lookup: () => { throw new Error('down'); } }))).component;
        assert.equal(down.ok, false, 'a failed lookup is not an empty pass');
        assert.equal(down.carries, 0);
        assert.match(down.error, /lookup failed/);
        const unread = byId(await wp.report(small({ script: '' }))).component;
        assert.equal(unread.ok, false);
        assert.match(unread.error, /could not be read/);
    });

    await check('favicon PNGs: a wrong size, a lost file, a shrunk drawing, another glyph and a broken ZIP are named', async () => {
        const shrunk = ex.png('heart', { ...ex.options({ ...formats.FAVICON, pad: 40 }), size: 512, scale: 1 });
        const sets = {
            check: rezip('check', { 'icon-512.png': wp.unzip(favicon('check'))['favicon-32.png'] }),
            heart: rezip('heart', { 'icon-512.png': shrunk }),
            search: rezip('search', { 'apple-touch-icon.png': undefined }),
        };
        const r = byId(await wp.report(small({ favicon: (n) => sets[n] })));
        assert.deepEqual(r['favicon-png'].differ.sort(), ['check', 'heart', 'search']);
        assert.equal(r['favicon-png'].ok, false);
        // Each on its own line: the same drawing at 1024 in the 512 slot (its ink share is right, only its size is wrong),
        // and a set drawn in the ground's colour at every size (every share is 0, so they all agree).
        const big = ex.png('check', { ...ex.options(formats.FAVICON), scale: 1, size: 1024 });
        const blank = (n) => formats.faviconZip(n, ex.options({ ...formats.FAVICON, color: formats.FAVICON.bg }));
        const odd = byId(await wp.report(small({ favicon: (n) => (n === 'check' ? rezip('check', { 'icon-512.png': big }) : n === 'heart' ? blank(n) : favicon(n)) })));
        assert.deepEqual(odd['favicon-png'].differ.sort(), ['check', 'heart'], 'a 1024 px icon-512.png and a set with no ink are named');
        assert.equal(odd['favicon-png'].carries, 1);
        const twin = byId(await wp.report(small({ favicon: (n) => favicon(n === 'search' ? 'heart' : n) })));
        assert.deepEqual(twin['favicon-png'].differ, ['search'], 'heart drawn for search is not search');
        const broken = byId(await wp.report(small({ favicon: (n) => (n === 'check' ? Buffer.from('not a zip') : favicon(n)) })));
        assert.deepEqual(broken['favicon-png'].missing, ['check']);
        const refused = byId(await wp.report(small({ nameOk: (n) => n !== 'heart' })));
        assert.deepEqual(refused['favicon-png'].refused, ['heart']);
        assert.deepEqual(refused.css.refused, ['heart'], '/icons.css?names= would drop it too');
    });

    await check('the list itself: a glyph without a code point, a reused one, one without a glyph, and none at all', async () => {
        const r = await wp.report(small({ codepoints: { check: 'E001', heart: 'e001', ghost: 'E009' } }));
        assert.equal(r.ok, false);
        assert.deepEqual(r.list.withoutCodePoint, ['search']);
        assert.deepEqual(r.list.withoutGlyph, ['ghost']);
        assert.equal(r.list.unique, false);
        assert.equal((await wp.report(small({ codepoints: {} }))).ok, false, 'an empty list proves nothing');
    });
    done();
})().catch((err) => { console.error(err); process.exit(1); });
