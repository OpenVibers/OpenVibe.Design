'use strict';
/**
 * Is a typeface the model drew ready for brand and UI text? (plan 289)
 *
 * A downloadable font file is not proof of a usable face. Proved here:
 *   - a full, distinct, even face with a clean licence and good files is ready; Regular only is said, not hidden
 *   - each gap is named: a missing character, letters drawn the same, a letter off the cap height or the
 *     baseline, small letters as tall as capitals, a base the catalog does not know, a licence the base does
 *     not allow, an OFL base's name reused, an OTF that does not read back
 *   - the specimen page and the API say it, for the owner only
 *   - compiled-shapes: letters are compared as the filled outlines the compiler places, so a moved, restarted or
 *     renumbered copy is the same letter and a folded outline draws no ink; the check says it is a heuristic
 *   - artifact-pair: both files are decoded and must be this face, Regular, this drawing, with these outlines: a
 *     cut-short WOFF2, files from an older drawing (even ones that claim this drawing's revision), another face's or
 *     a bold's files all fail
 *   - provenance-name: the base recorded when it was drawn must still be the catalog's; a catalog that cannot be
 *     read, a base that changed or left, or one never recorded is unknown, not passed (and not called "not in the
 *     library"); a base's name is matched word for word, so an ordinary name that contains it passes, and a digit
 *     beside it (Inter2, Fira9 Sans) does not make it another name
 *   - fractional-curves: a face drawn with decimals compiles to files whose points are the drawn ones rounded once, so
 *     its fresh files pass the export check
 *   - migration-number: the migration adding ai_typefaces.base_source has a number no other migration uses, after
 *     main's stage-art 0031 and 0032 (the SDK refuses two migrations with one number), and the column lands
 */
const assert = require('node:assert/strict');
const opentype = require('opentype.js');
const wawoff2 = require('wawoff2');
const { boot, check, done } = require('./helpers/boot');
const { compile, CHARSET } = require('../server/typefaces/compile');
const { evaluate } = require('../server/typefaces/readiness');

const rect = (x1, y1, x2, y2) => `M${x1} ${y1} L${x2} ${y1} L${x2} ${y2} L${x1} ${y2} Z`;
/** A counter: the same box drawn the other way round, so it is cut out of the ink. */
const hole = (x1, y1, x2, y2) => `M${x1} ${y1} L${x1} ${y2} L${x2} ${y2} L${x2} ${y1} Z`;

/**
 * A face where every character has its own outline: capitals 0..700, small letters 0..500, digits 0..680, each with a
 * counter at its own height and its own width, so no two letters fill the same ink.
 */
function goodGlyphs() {
    return [...CHARSET].map((char, i) => {
        const w = 200 + i * 5;
        const counter = ' ' + hole(100, 40 + (i % 8) * 50, 220, 100 + (i % 8) * 50);
        if (/[A-Z]/.test(char)) return { char, d: rect(60, 0, 60 + w, 700) + counter };
        if (/[a-z]/.test(char)) return { char, d: rect(60, 0, 60 + w, 500) + counter };
        if (/[0-9]/.test(char)) return { char, d: rect(60, 0, 60 + w, 680) + counter };
        return { char, d: rect(60, 0, 60 + Math.round(w / 4), 120 + i) };
    });
}
const face = (over = {}) => ({ name: 'Pebble', license: 'OFL-1.1', baseFamily: null, glyphs: goodGlyphs(), ...over });
/** Move an outline sideways, number by number: the same letter, written with other numbers. */
const moved = (d, dx) => d.replace(/([ML])(-?[\d.]+)/g, (m, c, n) => c + (Number(n) + dx));
const FIRA = { id: 'fira-sans', family: 'Fira Sans', license: 'OFL-1.1', version: 'v18' };
const byId = (r, id) => r.checks.find((c) => c.id === id);
const checkOf = async (args, id) => byId(await evaluate(args), id);
const fakeAi = () => ({
    enabled: true,
    text: async ({ prompt }) => {
        const wanted = /Draw these characters, and only these: (.+)/.exec(String(prompt));
        const glyphs = {};
        for (const c of (wanted ? wanted[1].trim() : 'A')) glyphs[c] = rect(100, 0, 400, 700);   // every letter a block
        return { text: JSON.stringify({ glyphs }), provider: 'anthropic', model: 'claude-opus-5-5' };
    },
});

(async () => {
    const good = face();
    const goodFiles = await compile({ familyName: good.name, glyphs: good.glyphs, license: good.license });

    await check('a full, distinct, even face with good files is ready, and says it has one style', async () => {
        const r = await evaluate({ face: good, compiled: goodFiles });
        assert.equal(r.ready, true, JSON.stringify(r.checks.filter((c) => !c.ok)));
        assert.match(r.label, /^Ready/);
        for (const id of ['coverage', 'readable', 'consistent', 'licence', 'export']) assert.equal(byId(r, id).ok, true, id);
        const variants = byId(r, 'variants');
        assert.equal(variants.ok, false);
        assert.equal(variants.blocking, false);
        assert.match(variants.words, /Regular/);
    });

    await check('styles follow the Bold maker: off says one style, on without a Bold says to draw it, a Bold at other heights is not counted, one at the same heights makes two', async () => {
        const off = byId(await evaluate({ face: good, compiled: goodFiles }), 'variants');
        assert.match(off.words, /does not draw one yet/);
        const none = byId(await evaluate({ face: good, compiled: goodFiles, bold: { drawn: false, check: null } }), 'variants');
        assert.equal(none.ok, false);
        assert.match(none.words, /draw the Bold below/);
        const uneven = byId(await evaluate({ face: good, compiled: goodFiles, bold: { drawn: true, check: { ok: false, words: 'C stands 100 units lower.' } } }), 'variants');
        assert.equal(uneven.ok, false);
        assert.match(uneven.words, /does not share the Regular's heights yet\. C stands 100 units lower\./);
        const two = await evaluate({ face: good, compiled: goodFiles, bold: { drawn: true, check: { ok: true, words: '' } } });
        assert.equal(byId(two, 'variants').ok, true);
        assert.equal(byId(two, 'variants').blocking, false);
        assert.equal(two.ready, true);
        assert.match(two.label, /in two styles$/);
    });

    await check('css: the readiness list\'s .tf-check rules are scoped, so the Bold\'s .tf-check line keeps its own look', async () => {
        const css = require('fs').readFileSync(require('path').join(__dirname, '..', 'public', 'css', 'typefaces.css'), 'utf8');
        const flex = css.split('}').filter((r) => /display:flex/.test(r) && /\.tf-check\s*\{/.test(r));
        assert.ok(flex.length >= 1, 'the readiness list lays its checks out in a row');
        for (const r of flex) assert.match(r.trim(), /^(\/\*[^]*?\*\/\s*)?\.tf-ready \.tf-check\{/, 'an unscoped flex .tf-check: ' + r.trim().slice(0, 60));
    });

    await check('a missing character is named', async () => {
        const glyphs = goodGlyphs().filter((g) => g.char !== 'q');
        const r = await evaluate({ face: face({ glyphs }), compiled: await compile({ familyName: 'Pebble', glyphs }) });
        assert.equal(r.ready, false);
        assert.match(byId(r, 'coverage').words, /Not drawn yet: q\./);
        assert.match(r.label, /Not ready yet: 1 thing/);
    });

    await check('letters drawn the same are not readable, look-alikes are allowed', async () => {
        const same = goodGlyphs().map((g) => ('abc'.includes(g.char) ? { ...g, d: rect(60, 0, 300, 500) } : g));
        const r = await evaluate({ face: face({ glyphs: same }), compiled: goodFiles });
        assert.equal(byId(r, 'readable').ok, false);
        assert.match(byId(r, 'readable').words, /a b c/);
        const alike = goodGlyphs().map((g) => ('lI1'.includes(g.char) ? { ...g, d: rect(60, 0, 160, 700) } : g));
        assert.equal((await checkOf({ face: face({ glyphs: alike }) }, 'readable')).ok, true);
    });

    await check('compiled-shapes: copies written differently are the same letter, a folded outline draws no ink, and it says it is a heuristic', async () => {
        const base = goodGlyphs();
        const a = base.find((g) => g.char === 'a').d;
        // b is a moved sideways (the compiler centres the ink, so the font draws them alike); c is a started from
        // its other corners; d is a written with decimals and commas. Every one differs from a as text.
        const i = CHARSET.indexOf('a');
        const x2 = 260 + i * 5, y1 = 40 + (i % 8) * 50, y2 = y1 + 60;
        assert.equal(a, rect(60, 0, x2, 500) + ' ' + hole(100, y1, 220, y2));
        const restarted = `M${x2} 0 L${x2} 500 L60 500 L60 0 Z M100 ${y2} L220 ${y2} L220 ${y1} L100 ${y1} Z`;
        const renumbered = a.replace(/(\d+)/g, '$1.00').replace(/ (?=\d)/g, ',');
        const copies = base.map((g) => (g.char === 'b' ? { ...g, d: moved(a, 40) } : g.char === 'c' ? { ...g, d: restarted }
            : g.char === 'd' ? { ...g, d: renumbered } : g));
        for (const c of 'bcd') assert.notEqual(copies.find((g) => g.char === c).d, a, c + ' is written differently');
        const same = await checkOf({ face: face({ glyphs: copies }) }, 'readable');
        assert.equal(same.ok, false);
        assert.match(same.words, /drawn the same[^.]*: a b c d\./);
        assert.equal(same.heuristic, true);
        assert.match(same.words, /a shape check, not a reading test/);

        // A contour folded back on itself has a box (so the path checks pass) and no ink.
        const folded = base.map((g) => (g.char === 'k' ? { ...g, d: 'M60 0 L400 500 L60 0 Z' } : g));
        const blank = await checkOf({ face: face({ glyphs: folded }) }, 'readable');
        assert.equal(blank.ok, false);
        assert.match(blank.words, /draw no ink[^.]*: k\./);

        const fine = await checkOf({ face: good }, 'readable');
        assert.equal(fine.ok, true);
        assert.equal(fine.heuristic, true);
    });

    await check('a letter off the cap height or the baseline, and small letters as tall as capitals, are named', async () => {
        const tall = goodGlyphs().map((g) => (g.char === 'H' ? { ...g, d: rect(60, 0, 400, 790) } : g.char === 'n' ? { ...g, d: rect(60, -150, 400, 500) } : g));
        const r = await evaluate({ face: face({ glyphs: tall }) });
        assert.equal(byId(r, 'consistent').ok, false);
        assert.match(byId(r, 'consistent').words, /H n/);
        const caps = goodGlyphs().map((g) => (/[a-z]/.test(g.char) ? { ...g, d: g.d.replace(/ 500/g, ' 700') } : g));
        assert.match((await checkOf({ face: face({ glyphs: caps }) }, 'consistent')).words, /as tall as the capitals/);
    });

    await check('the licence: a known base allows it, an unknown or wrong one does not, an OFL name is not reused', async () => {
        const fromFira = (over = {}) => face({ baseFamily: 'Fira Sans', baseSource: FIRA, ...over });
        assert.equal((await checkOf({ face: fromFira(), compiled: goodFiles, base: FIRA }, 'licence')).ok, true);
        const reused = await checkOf({ face: fromFira({ name: 'Fira Round' }), base: FIRA }, 'licence');
        assert.equal(reused.ok, false);
        assert.match(reused.words, /reserved name/);
        const unknown = await checkOf({ face: face({ baseFamily: 'Helvetica' }), base: null }, 'licence');
        assert.equal(unknown.ok, false);
        assert.match(unknown.words, /cannot be checked/);
        const ubuntu = { id: 'ubuntu', family: 'Ubuntu', license: 'UFL-1.0', version: 'v21' };
        const ufl = await checkOf({ face: face({ baseFamily: 'Ubuntu', baseSource: ubuntu }), base: ubuntu }, 'licence');
        assert.equal(ufl.ok, false);
        assert.match(ufl.words, /does not allow/);
        const slab = { id: 'roboto-slab', family: 'Roboto Slab', license: 'Apache-2.0', version: 'v36' };
        assert.equal((await checkOf({ face: face({ baseFamily: 'Roboto Slab', baseSource: slab }), base: slab }, 'licence')).ok, true);
    });

    await check('provenance-name: the recorded base must still be the catalog\'s, an unreadable catalog is unknown, and names match word for word', async () => {
        const fromFira = (over = {}) => face({ baseFamily: 'Fira Sans', baseSource: FIRA, ...over });
        // The catalog could not be read: unknown, and not "not in the open font library".
        const down = await checkOf({ face: fromFira(), base: null, catalog: 'unavailable' }, 'licence');
        assert.equal(down.ok, false);
        assert.equal(down.unknown, true);
        assert.match(down.words, /could not be read/);
        assert.doesNotMatch(down.words, /not in the open font library/);
        // The base has a new version, or a new licence, since the face was drawn: unknown, saying what changed.
        const newer = await checkOf({ face: fromFira(), base: { ...FIRA, version: 'v19' } }, 'licence');
        assert.equal(newer.ok, false);
        assert.equal(newer.unknown, true);
        assert.match(newer.words, /has changed[^)]*v18[^)]*v19/);
        const relicensed = await checkOf({ face: fromFira(), base: { ...FIRA, license: 'Apache-2.0' } }, 'licence');
        assert.equal(relicensed.unknown, true);
        // The base left the catalog since: unknown. A base never recorded: unknown.
        const gone = await checkOf({ face: fromFira(), base: null }, 'licence');
        assert.equal(gone.unknown, true);
        assert.match(gone.words, /is not now/);
        const unrecorded = await checkOf({ face: face({ baseFamily: 'Fira Sans' }), base: FIRA }, 'licence');
        assert.equal(unrecorded.ok, false);
        assert.equal(unrecorded.unknown, true);
        assert.match(unrecorded.words, /not recorded/);
        const r = await evaluate({ face: fromFira(), compiled: goodFiles, base: null, catalog: 'unavailable' });
        assert.equal(r.ready, false);
        assert.match(r.label, /to fix or check/);
        // An ordinary name that contains the base's name passes; the base's name as a word, or run together, does not.
        const inter = { id: 'inter', family: 'Inter', license: 'OFL-1.1', version: 'v20' };
        for (const [name, base, ok] of [['Safira', FIRA, true], ['Winter Grotesk', inter, true], ['Interval', inter, true], ['Sans Fira', FIRA, false],
            ['Fira Round', FIRA, false], ['FiraRound', FIRA, false], ['Firasans Text', FIRA, false], ['Inter Display', inter, false],
            // name-digits: a digit beside the base's name does not make it another name.
            ['Inter2', inter, false], ['2Inter', inter, false], ['Fira9 Sans', FIRA, false], ['Firasans3', FIRA, false], ['X2Inter', inter, false], ['Pebble 2', inter, true]]) {
            const got = await checkOf({ face: face({ name, baseFamily: base.family, baseSource: base }), base }, 'licence');
            assert.equal(got.ok, ok, name + ' from ' + base.family + ': ' + got.words);
        }
    });

    await check('the files: no build, a broken OTF and a wrong web file each fail', async () => {
        assert.equal((await checkOf({ face: good, compiled: null }, 'export')).ok, false);
        assert.match((await checkOf({ face: good, compiled: { ...goodFiles, otf: Buffer.from('OTTO broken') } }, 'export')).words, /does not read back/);
        assert.match((await checkOf({ face: good, compiled: { ...goodFiles, woff2: Buffer.from('nope') } }, 'export')).words, /not a WOFF2/);
        // A character drawn after the files were built is not in them.
        const more = face({ glyphs: good.glyphs.concat([{ char: '~', d: rect(60, 300, 400, 400) }]) });
        assert.match((await checkOf({ face: more, compiled: goodFiles }, 'export')).words, /missing from the OTF: ~/);
    });

    await check('artifact-pair: both files are decoded and must be this face, Regular, this drawing, with these outlines', async () => {
        assert.equal((await checkOf({ face: good, compiled: goodFiles }, 'export')).ok, true);
        // A WOFF2 cut short still starts with wOF2.
        const cut = await checkOf({ face: good, compiled: { ...goodFiles, woff2: goodFiles.woff2.subarray(0, goodFiles.woff2.length - 64) } }, 'export');
        assert.equal(cut.ok, false);
        assert.match(cut.words, /does not decode/);
        // Files from an older drawing: the same characters, so every one is mapped, but a is drawn wider now.
        const redrawn = face({ glyphs: good.glyphs.map((g) => (g.char === 'a' ? { ...g, d: rect(60, 0, 520, 500) } : g)) });
        const stale = await checkOf({ face: redrawn, compiled: goodFiles }, 'export');
        assert.equal(stale.ok, false);
        assert.match(stale.words, /OTF was built from another drawing/);
        assert.match(stale.words, /OTF has other outlines than the ones drawn for: a\./);
        assert.match(stale.words, /WOFF2 has other outlines than the ones drawn for: a\./);
        // An older drawing's outlines in files that claim this drawing's revision: the outlines are still compared.
        const fresh = await compile({ familyName: 'Pebble', glyphs: redrawn.glyphs });
        const font = goodFiles.font;
        const claimed = new opentype.Font({ familyName: 'Pebble', styleName: 'Regular', unitsPerEm: font.unitsPerEm, ascender: font.ascender,
            descender: font.descender, version: 'Version 1.000; rev ' + fresh.revision,
            glyphs: Array.from({ length: font.glyphs.length }, (_, i) => font.glyphs.get(i)) });
        claimed.outlinesFormat = 'cff';
        const otf = Buffer.from(claimed.toArrayBuffer());
        const lying = await checkOf({ face: redrawn, compiled: { ok: true, otf, woff2: Buffer.from(await wawoff2.compress(otf)) } }, 'export');
        assert.equal(lying.ok, false);
        assert.doesNotMatch(lying.words, /another drawing/);
        assert.match(lying.words, /other outlines than the ones drawn for: a\./);
        // Another face's files, and a bold's.
        const other = await compile({ familyName: 'Gravel', glyphs: good.glyphs });
        assert.match((await checkOf({ face: good, compiled: other }, 'export')).words, /OTF is of another face \(Gravel\), not Pebble/);
        const bold = await compile({ familyName: 'Pebble', styleName: 'Bold', glyphs: good.glyphs });
        assert.match((await checkOf({ face: good, compiled: bold }, 'export')).words, /OTF is Bold, not Regular/);
        // A pair whose WOFF2 is another drawing's, beside a good OTF.
        const mixed = await checkOf({ face: redrawn, compiled: { ok: true, otf: fresh.otf, woff2: goodFiles.woff2 } }, 'export');
        assert.equal(mixed.ok, false);
        assert.doesNotMatch(mixed.words, /OTF/);
        assert.match(mixed.words, /WOFF2 was built from another drawing/);
    });

    await check('fractional-curves: a face drawn with decimals compiles to files that keep its points, and its fresh files pass', async () => {
        // Outlines the way a model writes them: many curves, two decimals. opentype.js rounds each step of a curve from
        // the last point it rounded, so fractions left in add up along a contour and move the later points.
        let seed = 11;
        const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
        const blob = () => {
            const pts = [];
            for (let k = 0; k < 24; k++) {
                const a = (k / 24) * Math.PI * 2, r = 200 + rnd() * 80;
                pts.push([300 + r * Math.cos(a), 350 + r * Math.sin(a) * 1.4]);
            }
            const f = (v) => v.toFixed(2);
            let d = `M${f(pts[0][0])} ${f(pts[0][1])}`;
            for (let k = 1; k <= 24; k++) {
                const p = pts[k % 24], q = pts[k - 1];
                d += ` C${f(q[0] + (p[0] - q[0]) / 3 + 7.3)} ${f(q[1] + (p[1] - q[1]) / 3 - 4.1)} ${f(q[0] + 2 * (p[0] - q[0]) / 3 - 5.7)} ${f(q[1] + 2 * (p[1] - q[1]) / 3 + 3.3)} ${f(p[0])} ${f(p[1])}`;
            }
            return d + ' Z';
        };
        const glyphs = [...CHARSET].map((char) => ({ char, d: blob() }));
        const curvy = face({ glyphs });
        const files = await compile({ familyName: 'Pebble', glyphs });
        assert.equal(files.ok, true);
        // The OTF's points are the drawn points, placed and rounded once: no drift along the contour.
        const font = opentype.parse(files.otf.buffer.slice(files.otf.byteOffset, files.otf.byteOffset + files.otf.byteLength));
        const { metrics, checkedGlyphs } = require('../server/typefaces/compile');
        const path = require('../server/typefaces/path');
        let worst = 0;
        for (const g of metrics(checkedGlyphs(glyphs)).glyphs) {
            const want = path.pathOf(path.parse(g.d).segments).commands;
            const got = font.glyphs.get(font.charToGlyphIndex(g.char)).path.commands.filter((c) => c.type !== 'Z');
            const drawn = want.filter((c) => c.type !== 'Z');
            assert.equal(got.length, drawn.length, g.char);
            drawn.forEach((c, i) => {
                for (const k of ['x', 'x1', 'x2']) if (c[k] !== undefined) worst = Math.max(worst, Math.abs(got[i][k] - Math.round(c[k] + g.left)));
                for (const k of ['y', 'y1', 'y2']) if (c[k] !== undefined) worst = Math.max(worst, Math.abs(got[i][k] - Math.round(c[k])));
            });
        }
        assert.equal(worst, 0, 'the OTF moved a point by ' + worst + ' units');
        const exp = await checkOf({ face: curvy, compiled: files }, 'export');
        assert.equal(exp.ok, true, exp.words);
    });

    await check('migration-number: base_source has a number of its own, after the stage-art and glyph-reference migrations already applied', async () => {
        const dir = require('path').join(__dirname, '..', 'migrations');
        const files = require('fs').readdirSync(dir).filter((f) => f.endsWith('.sql'));
        const numbers = files.map((f) => f.slice(0, 4));
        const twice = numbers.filter((n, i) => numbers.indexOf(n) !== i);
        assert.deepEqual(twice, [], 'two migrations share a number: ' + files.filter((f) => twice.includes(f.slice(0, 4))).join(', '));
        const mine = files.filter((f) => /ADD COLUMN IF NOT EXISTS base_source/.test(require('fs').readFileSync(require('path').join(dir, f), 'utf8')));
        assert.equal(mine.length, 1, 'one migration adds ai_typefaces.base_source');
        // A migration numbered before one a database has already applied is refused at boot.
        for (const f of files.filter((x) => /^003[12]_stage_art_|^0033_glyph_reference_lookup|^0034_ai_typeface_bold/.test(x))) assert.ok(mine[0] > f, mine[0] + ' must come after ' + f);
        assert.ok(files.includes('0033_glyph_reference_lookup.sql'), 'main\'s 0033 is present, so this test sees the clash');
    });

    // ── The page and the API ──
    const t = await boot({ ai: fakeAi() });
    try {
        const user = t.network.addUser('ada');
        const other = t.network.addUser('bob');
        // Each face drawn spends runs of its own; this one has its own day's allowance.
        const agent = t.network.addUser('cy');

        await check('migration-number: the migrated database has ai_typefaces.base_source', async () => {
            const rows = await t.store.db.many(`SELECT column_name FROM information_schema.columns WHERE table_name = 'ai_typefaces' AND column_name = 'base_source'`);
            assert.equal(rows.length, 1);
        });

        await check('the specimen and the API say a face of blocks is not ready, for the owner only', async () => {
            const made = await t.get('/fonts/make', { as: user, method: 'POST',
                body: new URLSearchParams({ prompt: 'blocky test face', name: 'Blocky' }).toString(),
                headers: { 'content-type': 'application/x-www-form-urlencoded', origin: 'https://openvibe.design' } });
            assert.equal(made.status, 303, made.text);
            const id = made.headers.get('location').split('/').pop();

            const page = await t.get('/fonts/made/' + id, { as: user });
            assert.equal(page.status, 200);
            assert.match(page.text, /Is it ready\?/);
            assert.match(page.text, /Not ready yet/);
            assert.match(page.text, /drawn the same/);

            const api = await t.get('/api/v1/typefaces/' + id, { as: user });
            assert.equal(api.status, 200);
            const r = api.json().readiness;
            assert.equal(r.ready, false);
            assert.equal(r.checks.find((c) => c.id === 'readable').ok, false);
            assert.equal(r.checks.find((c) => c.id === 'export').ok, true);
            assert.equal((await t.get('/api/v1/typefaces/' + id, { as: other })).status, 404);
        });

        await check('with-small-sizes: the specimen and the API carry readiness and main\'s 14/16 px pairs, each verdict styled as its own', async () => {
            const made = await t.get('/fonts/make', { as: user, method: 'POST',
                body: new URLSearchParams({ prompt: 'blocky test face', name: 'Blocky Two' }).toString(),
                headers: { 'content-type': 'application/x-www-form-urlencoded', origin: 'https://openvibe.design' } });
            assert.equal(made.status, 303, made.text);
            const id = made.headers.get('location').split('/').pop();

            const page = await t.get('/fonts/made/' + id, { as: user });
            assert.equal(page.status, 200);
            assert.match(page.text, /Is it ready\?/);
            assert.match(page.text, /class="tf-small"/);
            assert.match(page.text, /At 14 and 16 px/);

            const api = (await t.get('/api/v1/typefaces/' + id, { as: user })).json();
            assert.equal(api.readiness.ready, false);
            assert.equal(typeof api.smallSizes.ok, 'boolean');
            assert.deepEqual(api.smallSizes.sizes, [14, 16]);

            // Both panels use .tf-verdict: the readiness line is scoped, so it neither unboxes nor recolours the
            // small-sizes verdict (and that one's box does not land on the readiness line).
            const css = require('node:fs').readFileSync(require('node:path').join(__dirname, '..', 'public', 'css', 'typefaces.css'), 'utf8');
            const bare = css.split('}').filter((rule) => /(^|[\s,}])\.tf-verdict[.{:\s]/.test(rule.trim().replace(/^\/\*[\s\S]*?\*\/\s*/, '')) && !/\.tf-ready\s+\.tf-verdict/.test(rule));
            assert.ok(bare.every((rule) => !/font-weight:800/.test(rule) && !/margin:0[;}]/.test(rule + '}')), 'an unscoped .tf-verdict rule overrides the small-sizes verdict: ' + bare.join('}'));
            assert.match(css, /\.tf-ready \.tf-verdict\{[^}]*padding:0[^}]*border:0/);
        });

        await check('a face said to be based on a font outside the open library cannot pass the licence check', async () => {
            // A new one is refused before it is drawn (server/typefaces/source.js) ...
            const made = await t.get('/api/v1/typefaces', { as: user, method: 'POST', json: { prompt: 'like a famous grotesk', baseFamily: 'Helvetica', name: 'Grotty' } });
            assert.equal(made.status, 422, made.text);
            // ... and one drawn before that rule, still in the database, is not ready.
            const old = await t.ctx.aiStore.saveTypeface({ id: 'typ_old_grotty', owner: user.subject, name: 'Grotty', prompt: 'like a famous grotesk',
                baseFamily: 'Helvetica', glyphs: goodGlyphs(), license: 'OFL-1.1', state: 'ready' });
            assert.equal(old.baseSource, null);
            const r = (await t.get('/api/v1/typefaces/typ_old_grotty', { as: user })).json().readiness;
            const licence = r.checks.find((c) => c.id === 'licence');
            assert.equal(licence.ok, false);
            assert.match(licence.words, /not in the open font library/);
        });

        await check('provenance-name: the base the library check found is recorded, however it was named, on the API and on MCP', async () => {
            for (const [baseFamily, name] of [['fira-sans', 'Gravel'], ['fira sans', 'Shingle']]) {
                const api = await t.get('/api/v1/typefaces', { as: agent, method: 'POST', json: { prompt: 'a rounder fira', baseFamily, name } });
                assert.equal(api.status, 201, api.text);
                assert.equal(api.json().baseFamily, 'Fira Sans');
                assert.deepEqual(api.json().baseSource, FIRA, baseFamily);
            }
            const tool = await t.get('/mcp', { as: agent, method: 'POST', json: { jsonrpc: '2.0', id: 1, method: 'tools/call',
                params: { name: 'openvibe_design_make_typeface', arguments: { prompt: 'a rounder fira', baseFamily: 'fira-sans', name: 'Flint' } } } });
            const result = tool.json().result;
            assert.notEqual(result.isError, true, JSON.stringify(result));
            const row = (await t.get('/api/v1/typefaces/' + result.structuredContent.id, { as: agent })).json();
            assert.equal(row.baseFamily, 'Fira Sans');
            assert.deepEqual(row.baseSource, FIRA);
            assert.equal(row.readiness.checks.find((c) => c.id === 'licence').ok, true);
        });

        await check('provenance-name: the base is recorded when a face is drawn, and a changed or unreadable catalog makes it unknown', async () => {
            const made = await t.get('/fonts/make', { as: user, method: 'POST',
                body: new URLSearchParams({ prompt: 'a softer fira', name: 'Pebble', base: 'fira-sans' }).toString(),
                headers: { 'content-type': 'application/x-www-form-urlencoded', origin: 'https://openvibe.design' } });
            assert.equal(made.status, 303, made.text);
            const id = made.headers.get('location').split('/').pop();
            const read = async () => (await t.get('/api/v1/typefaces/' + id, { as: user })).json();
            const first = await read();
            assert.deepEqual(first.baseSource, FIRA);
            const licence = (r) => r.readiness.checks.find((c) => c.id === 'licence');
            assert.equal(licence(first).ok, true, licence(first).words);

            // Through the API, a base named by its family is looked up and recorded too.
            const api = await t.get('/api/v1/typefaces', { as: user, method: 'POST', json: { prompt: 'a rounder fira', baseFamily: 'Fira Sans', name: 'Cobble' } });
            assert.equal(api.status, 201, api.text);
            assert.deepEqual(api.json().baseSource, FIRA);

            await t.store.db.exec(`UPDATE font_families SET metadata = jsonb_set(metadata, '{version}', '"v19"') WHERE id = 'fira-sans'`);
            const changed = licence(await read());
            assert.equal(changed.ok, false);
            assert.equal(changed.unknown, true);
            assert.match(changed.words, /has changed/);

            const list = t.ctx.fonts.list;
            t.ctx.fonts.list = async () => { throw new Error('the catalog is down'); };
            try {
                const down = licence(await read());
                assert.equal(down.unknown, true);
                assert.match(down.words, /could not be read/);
                const page = await t.get('/fonts/made/' + id, { as: user });
                assert.match(page.text, /could not be read/);
            } finally { t.ctx.fonts.list = list; }
        });
    } finally { await t.close(); }

    done();
})();
