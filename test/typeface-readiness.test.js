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
 */
const assert = require('node:assert/strict');
const { boot, check, done } = require('./helpers/boot');
const { compile, CHARSET } = require('../server/typefaces/compile');
const { evaluate } = require('../server/typefaces/readiness');

const rect = (x1, y1, x2, y2) => `M${x1} ${y1} L${x2} ${y1} L${x2} ${y2} L${x1} ${y2} Z`;

/** A face where every character has its own outline: capitals 0..700, small letters 0..500, digits 0..680. */
function goodGlyphs() {
    return [...CHARSET].map((char, i) => {
        const w = 200 + i * 5;
        if (/[A-Z]/.test(char)) return { char, d: rect(60, 0, 60 + w, 700) };
        if (/[a-z]/.test(char)) return { char, d: rect(60, 0, 60 + w, 500) };
        if (/[0-9]/.test(char)) return { char, d: rect(60, 0, 60 + w, 680) };
        return { char, d: rect(60, 0, 60 + Math.round(w / 4), 120 + i) };
    });
}
const face = (over = {}) => ({ name: 'Pebble', license: 'OFL-1.1', baseFamily: null, glyphs: goodGlyphs(), ...over });
const byId = (r, id) => r.checks.find((c) => c.id === id);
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

    await check('a full, distinct, even face with good files is ready, and says it has one style', () => {
        const r = evaluate({ face: good, compiled: goodFiles });
        assert.equal(r.ready, true, JSON.stringify(r.checks.filter((c) => !c.ok)));
        assert.match(r.label, /^Ready/);
        for (const id of ['coverage', 'readable', 'consistent', 'licence', 'export']) assert.equal(byId(r, id).ok, true, id);
        const variants = byId(r, 'variants');
        assert.equal(variants.ok, false);
        assert.equal(variants.blocking, false);
        assert.match(variants.words, /Regular/);
    });

    await check('a missing character is named', () => {
        const r = evaluate({ face: face({ glyphs: goodGlyphs().filter((g) => g.char !== 'q') }), compiled: goodFiles });
        assert.equal(r.ready, false);
        assert.match(byId(r, 'coverage').words, /Not drawn yet: q\./);
        assert.match(r.label, /Not ready yet: 1 thing/);
    });

    await check('letters drawn the same are not readable, look-alikes are allowed', () => {
        const same = goodGlyphs().map((g) => ('abc'.includes(g.char) ? { ...g, d: rect(60, 0, 300, 500) } : g));
        const r = evaluate({ face: face({ glyphs: same }), compiled: goodFiles });
        assert.equal(byId(r, 'readable').ok, false);
        assert.match(byId(r, 'readable').words, /a b c/);
        const alike = goodGlyphs().map((g) => ('lI1'.includes(g.char) ? { ...g, d: rect(60, 0, 160, 700) } : g));
        assert.equal(byId(evaluate({ face: face({ glyphs: alike }) }), 'readable').ok, true);
    });

    await check('a letter off the cap height or the baseline, and small letters as tall as capitals, are named', () => {
        const tall = goodGlyphs().map((g) => (g.char === 'H' ? { ...g, d: rect(60, 0, 400, 790) } : g.char === 'n' ? { ...g, d: rect(60, -150, 400, 500) } : g));
        const r = evaluate({ face: face({ glyphs: tall }) });
        assert.equal(byId(r, 'consistent').ok, false);
        assert.match(byId(r, 'consistent').words, /H n/);
        const caps = goodGlyphs().map((g) => (/[a-z]/.test(g.char) ? { ...g, d: g.d.replace(/500/g, '700') } : g));
        assert.match(byId(evaluate({ face: face({ glyphs: caps }) }), 'consistent').words, /as tall as the capitals/);
    });

    await check('the licence: a known base allows it, an unknown or wrong one does not, an OFL name is not reused', () => {
        const fira = { family: 'Fira Sans', license: 'OFL-1.1' };
        assert.equal(byId(evaluate({ face: face({ baseFamily: 'Fira Sans' }), compiled: goodFiles, base: fira }), 'licence').ok, true);
        const reused = byId(evaluate({ face: face({ baseFamily: 'Fira Sans', name: 'Fira Round' }), base: fira }), 'licence');
        assert.equal(reused.ok, false);
        assert.match(reused.words, /reserved name/);
        const unknown = byId(evaluate({ face: face({ baseFamily: 'Helvetica' }), base: null }), 'licence');
        assert.equal(unknown.ok, false);
        assert.match(unknown.words, /cannot be checked/);
        const ufl = byId(evaluate({ face: face({ baseFamily: 'Ubuntu' }), base: { family: 'Ubuntu', license: 'UFL-1.0' } }), 'licence');
        assert.equal(ufl.ok, false);
        assert.match(ufl.words, /does not allow/);
        assert.equal(byId(evaluate({ face: face({ baseFamily: 'Roboto' }), base: { family: 'Roboto', license: 'Apache-2.0' } }), 'licence').ok, true);
    });

    await check('the files: no build, a broken OTF and a wrong web file each fail', () => {
        assert.equal(byId(evaluate({ face: good, compiled: null }), 'export').ok, false);
        assert.match(byId(evaluate({ face: good, compiled: { ...goodFiles, otf: Buffer.from('OTTO broken') } }), 'export').words, /does not read back/);
        assert.match(byId(evaluate({ face: good, compiled: { ...goodFiles, woff2: Buffer.from('nope') } }), 'export').words, /not a WOFF2/);
        // A character drawn after the files were built is not in them.
        const more = face({ glyphs: good.glyphs.concat([{ char: '~', d: rect(60, 300, 400, 400) }]) });
        assert.match(byId(evaluate({ face: more, compiled: goodFiles }), 'export').words, /missing from the OTF: ~/);
    });

    // ── The page and the API ──
    const t = await boot({ ai: fakeAi() });
    try {
        const user = t.network.addUser('ada');
        const other = t.network.addUser('bob');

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

        await check('a face said to be based on a font outside the open library cannot pass the licence check', async () => {
            const made = await t.get('/api/v1/typefaces', { as: user, method: 'POST', json: { prompt: 'like a famous grotesk', baseFamily: 'Helvetica', name: 'Grotty' } });
            assert.equal(made.status, 201, made.text);
            const r = (await t.get('/api/v1/typefaces/' + made.json().id, { as: user })).json().readiness;
            assert.equal(r.checks.find((c) => c.id === 'licence').ok, false);
        });
    } finally { await t.close(); }

    done();
})();
