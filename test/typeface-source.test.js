'use strict';
/**
 * Where a typeface the model draws may start from (plan 289): a base outside the open font library is refused
 * before a model run is spent, the face is offered under the base's own licence, and it gets a name of its own.
 * Proved on the form, the API and MCP, and on the font file itself.
 */
const assert = require('node:assert/strict');
const opentype = require('opentype.js');
const { boot, check, done } = require('./helpers/boot');
const { sourceFor, carries } = require('../server/typefaces/source');
const { publicPages } = require('../server/http/discovery');

/** The fake model: a plain block for every letter it is asked for. */
function fakeAi() {
    return {
        enabled: true,
        text: async ({ prompt }) => {
            const wanted = /Draw these characters, and only these: (.+)/.exec(String(prompt));
            const glyphs = {};
            for (const c of (wanted ? wanted[1].trim() : 'ABC')) glyphs[c] = 'M100 0 L100 700 L400 700 L400 0 Z';
            return { text: JSON.stringify({ glyphs }), provider: 'anthropic', model: 'claude-opus-5-5' };
        },
    };
}

/** A small library, for the rules on their own. */
const LIBRARY = [
    { id: 'inter', family: 'Inter', category: 'sans-serif', license: 'OFL-1.1' },
    { id: 'ubuntu', family: 'Ubuntu', category: 'sans-serif', license: 'UFL-1.0' },
    { id: 'roboto-slab', family: 'Roboto Slab', category: 'serif', license: 'Apache-2.0' },
];
const fonts = { list: async () => LIBRARY, get: async (id) => LIBRARY.find((f) => f.id === id) || null };

const FORM = { 'content-type': 'application/x-www-form-urlencoded', origin: 'https://openvibe.design' };

(async () => {
    await check('the rules on their own: open base, its licence, a name of its own', async () => {
        assert.ok(carries('Inter Rounded', 'Inter'));
        assert.ok(!carries('Winter Sans', 'Inter'), 'a word that only contains the name is not the name');

        await assert.rejects(sourceFor({ fonts, base: 'Helvetica', prompt: 'x' }), (e) => e.status === 422 && e.code === 'typeface.base_not_open');
        assert.equal((await sourceFor({ fonts, base: 'ubuntu', name: 'Dawn', prompt: 'x' })).license, 'UFL-1.0');
        assert.equal((await sourceFor({ fonts, base: 'Roboto Slab', name: 'Dawn', prompt: 'x' })).license, 'Apache-2.0', 'a family name finds it too');
        assert.equal((await sourceFor({ fonts, name: 'Dawn', prompt: 'x' })).license, 'OFL-1.1', 'no base: the person\'s own drawing');

        await assert.rejects(sourceFor({ fonts, base: 'inter', name: 'Inter Rounded', prompt: 'x' }), (e) => e.code === 'typeface.name_taken' && /base font/.test(e.detail));
        await assert.rejects(sourceFor({ fonts, base: 'inter', name: 'roboto slab', prompt: 'x' }), (e) => e.code === 'typeface.name_taken' && /open library/.test(e.detail));
        assert.equal((await sourceFor({ fonts, base: 'inter', name: 'Winter Sans', prompt: 'x' })).name, 'Winter Sans');

        // A name nobody gave is made from the words, without the base's name.
        assert.equal((await sourceFor({ fonts, base: 'roboto-slab', prompt: 'Roboto Slab with soft corners' })).name, 'with soft corners');
        assert.equal((await sourceFor({ fonts, base: 'inter', prompt: 'Inter' })).name, 'New Face');
        assert.equal((await sourceFor({ fonts, prompt: 'Ubuntu' })).name, 'New Face', 'nor another library font\'s');
    });

    await check('the base\'s name written joined up is still the base\'s name', async () => {
        assert.ok(carries('InterRounded', 'Inter'));
        assert.ok(carries('RobotoSlab Soft', 'Roboto Slab'));
        assert.ok(!carries('Interior Sans', 'Inter'));
        await assert.rejects(sourceFor({ fonts, base: 'roboto-slab', name: 'RobotoSlab Soft', prompt: 'x' }), (e) => e.code === 'typeface.name_taken' && /base font/.test(e.detail));
        await assert.rejects(sourceFor({ fonts, base: 'inter', name: 'InterRounded', prompt: 'x' }), (e) => e.code === 'typeface.name_taken');
        await assert.rejects(sourceFor({ fonts, name: 'RobotoSlab', prompt: 'x' }), (e) => e.code === 'typeface.name_taken' && /open library/.test(e.detail));
        assert.equal((await sourceFor({ fonts, base: 'inter', name: 'Interior Sans', prompt: 'x' })).name, 'Interior Sans');
    });

    await check('a library that cannot be read is not an empty library', async () => {
        const down = { list: async () => { throw new Error('connection reset'); }, get: async () => { throw new Error('connection reset'); } };
        // Before: the name was compared with no library at all and taken; the open base was called closed.
        await assert.rejects(sourceFor({ fonts: down, name: 'Roboto Slab', prompt: 'x' }), (e) => e.status === 503 && e.code === 'typeface.library_unavailable');
        await assert.rejects(sourceFor({ fonts: down, base: 'inter', name: 'Dawn', prompt: 'x' }), (e) => e.status === 503 && e.code === 'typeface.library_unavailable');
        await assert.rejects(sourceFor({ fonts: down, base: 'Roboto Slab', name: 'Dawn', prompt: 'x' }), (e) => e.status === 503);
        await assert.rejects(sourceFor({ fonts: down, prompt: 'a plain sans' }), (e) => e.status === 503);
    });

    await check('the crawl files say whose licence a made face takes', async () => {
        const make = publicPages([]).find((p) => p.path === '/fonts/make');
        assert.ok(make);
        assert.doesNotMatch(make.text, /SIL Open Font License/, 'a face from a UFL or Apache base is not OFL');
        assert.match(make.text, /licence of the font it starts from/);
    });

    const t = await boot({ ai: fakeAi() });
    try {
        const user = t.network.addUser('ada');
        const runs = async () => Number((await t.store.db.many('SELECT count(*)::int AS n FROM ai_make_runs WHERE owner = $1', [user.subject]))[0].n);
        const faces = async () => Number((await t.store.db.many('SELECT count(*)::int AS n FROM ai_typefaces WHERE owner = $1', [user.subject]))[0].n);

        await check('a base outside the open library is refused before a run is spent', async () => {
            const api = await t.get('/api/v1/typefaces', { as: user, method: 'POST', json: { prompt: 'a neutral grotesk', baseFamily: 'Helvetica', name: 'Plain' } });
            assert.equal(api.status, 422, api.text);
            assert.match(api.json().error, /not in the open font library/);
            const form = await t.get('/fonts/make', { as: user, method: 'POST', headers: FORM,
                body: new URLSearchParams({ prompt: 'a neutral grotesk', base: 'helvetica' }).toString() });
            assert.equal(form.status, 422);
            assert.match(form.text, /not in the open font library/);
            const tool = await t.get('/mcp', { as: user, method: 'POST', json: { jsonrpc: '2.0', id: 1, method: 'tools/call',
                params: { name: 'openvibe_design_make_typeface', arguments: { prompt: 'a neutral grotesk', baseFamily: 'Helvetica' } } } });
            assert.equal(tool.json().result.isError, true);
            assert.match(tool.json().result.content[0].text, /not in the open font library/);
            assert.equal(await runs(), 0, 'no model run was spent');
            assert.equal(await faces(), 0);
        });

        await check('a name that is the base\'s is refused', async () => {
            const api = await t.get('/api/v1/typefaces', { as: user, method: 'POST', json: { prompt: 'rounder', baseFamily: 'Ubuntu', name: 'Ubuntu Round' } });
            assert.equal(api.status, 422);
            assert.match(api.json().error, /name of its own/);
            assert.equal(await runs(), 0);
        });

        await check('the face takes the base\'s licence, in the row and in the font file', async () => {
            const api = await t.get('/api/v1/typefaces', { as: user, method: 'POST', json: { prompt: 'rounder and warmer', baseFamily: 'Ubuntu', name: 'Sunrise Sans' } });
            assert.equal(api.status, 201, api.text);
            assert.equal(api.json().license, 'UFL-1.0');
            assert.equal(api.json().baseFamily, 'Ubuntu');
            assert.equal(api.json().name, 'Sunrise Sans');
            const otf = await t.get('/api/v1/typefaces/' + api.json().id + '/font.otf', { as: user });
            assert.equal(otf.status, 200);
            const font = opentype.parse(otf.buffer.buffer.slice(otf.buffer.byteOffset, otf.buffer.byteOffset + otf.buffer.length));
            assert.match(JSON.stringify(font.names), /UFL-1\.0/);

            const form = await t.get('/fonts/make', { as: user, method: 'POST', headers: FORM,
                body: new URLSearchParams({ prompt: 'Roboto Slab with soft corners', base: 'roboto-slab' }).toString() });
            assert.equal(form.status, 303, form.text);
            const row = (await t.store.db.many('SELECT * FROM ai_typefaces WHERE id = $1', [form.headers.get('location').split('/').pop()]))[0];
            assert.equal(row.license, 'Apache-2.0');
            assert.equal(row.base_family, 'Roboto Slab');
            assert.equal(row.name, 'with soft corners', 'its own name, without the base\'s');
        });

        await check('a base or a name that is not text is refused by the API, not dropped', async () => {
            const before = await runs();
            const base = await t.get('/api/v1/typefaces', { as: user, method: 'POST', json: { prompt: 'a neutral grotesk', baseFamily: ['Helvetica'], name: 'Plain' } });
            assert.equal(base.status, 422, base.text);
            const name = await t.get('/api/v1/typefaces', { as: user, method: 'POST', json: { prompt: 'a neutral grotesk', name: { family: 'Inter' } } });
            assert.equal(name.status, 422, name.text);
            assert.equal(await runs(), before, 'no model run was spent');
        });

        await check('a library that cannot be read refuses on every path, and spends nothing', async () => {
            const before = await runs();
            const made = await faces();
            await t.store.db.exec('ALTER TABLE font_families RENAME TO font_families_away');
            try {
                const api = await t.get('/api/v1/typefaces', { as: user, method: 'POST', json: { prompt: 'a plain sans', name: 'Roboto Slab' } });
                assert.equal(api.status, 503, api.text);
                assert.match(api.json().error, /font library could not be read/);
                const form = await t.get('/fonts/make', { as: user, method: 'POST', headers: FORM,
                    body: new URLSearchParams({ prompt: 'a plain sans', base: 'inter', name: 'Dawn' }).toString() });
                assert.equal(form.status, 503, form.text);
                assert.match(form.text, /font library could not be read/);
                const tool = await t.get('/mcp', { as: user, method: 'POST', json: { jsonrpc: '2.0', id: 2, method: 'tools/call',
                    params: { name: 'openvibe_design_make_typeface', arguments: { prompt: 'a plain sans', name: 'Roboto Slab' } } } });
                assert.equal(tool.json().result.isError, true);
                assert.match(tool.json().result.content[0].text, /font library could not be read/);
            } finally {
                await t.store.db.exec('ALTER TABLE font_families_away RENAME TO font_families');
            }
            assert.equal(await runs(), before, 'no model run was spent');
            assert.equal(await faces(), made, 'no face was saved');
        });

        await check('a face made before this change is redrawn under the same rule', async () => {
            const glyphs = JSON.stringify([{ char: 'a', d: 'M100 0 L100 500 L400 500 L400 0 Z', advance: 500 }, { char: 'b', d: 'M100 0 L100 700 L400 700 L400 0 Z', advance: 500 }]);
            const legacy = async (id, base) => t.store.db.exec('INSERT INTO ai_typefaces (id, owner, name, prompt, base_family, style_notes, glyphs, metrics, provider, model, license, state) '
                + "VALUES ($1, $2, $3, 'rounder', $4, 'rounder', $5::jsonb, '{}'::jsonb, 'anthropic', 'claude-opus-5-5', 'OFL-1.1', 'ready')", [id, user.subject, 'Old ' + base, base, glyphs]);
            await legacy('typ_old_helvetica', 'Helvetica');
            await legacy('typ_old_ubuntu', 'Ubuntu');
            const before = await runs();

            // A base the library does not carry: refused before the run, on the API and on the form.
            const api = await t.get('/api/v1/typefaces/typ_old_helvetica/glyph', { as: user, method: 'POST', json: { char: 'a', note: 'rounder bowl' } });
            assert.equal(api.status, 422, api.text);
            assert.match(api.json().error, /not in the open font library/);
            const form = await t.get('/fonts/made/typ_old_helvetica/glyph', { as: user, method: 'POST', headers: FORM,
                body: new URLSearchParams({ char: 'a', note: 'rounder bowl' }).toString() });
            assert.equal(form.status, 422, form.text);
            assert.equal(await runs(), before, 'no model run was spent');
            const kept = (await t.store.db.many('SELECT license, glyphs FROM ai_typefaces WHERE id = $1', ['typ_old_helvetica']))[0];
            assert.equal(kept.license, 'OFL-1.1', 'the row is left as it was');

            // A UFL base labelled OFL by the old release: the redrawn face takes the base's licence, in the row and the file.
            const ubuntu = await t.get('/api/v1/typefaces/typ_old_ubuntu/glyph', { as: user, method: 'POST', json: { char: 'a', note: 'rounder bowl' } });
            assert.equal(ubuntu.status, 200, ubuntu.text);
            const redrawn = (await t.store.db.many('SELECT license FROM ai_typefaces WHERE id = $1', ['typ_old_ubuntu']))[0];
            assert.equal(redrawn.license, 'UFL-1.0');
            const otf = await t.get('/api/v1/typefaces/typ_old_ubuntu/font.otf', { as: user });
            assert.equal(otf.status, 200);
            const font = opentype.parse(otf.buffer.buffer.slice(otf.buffer.byteOffset, otf.buffer.byteOffset + otf.buffer.length));
            assert.match(JSON.stringify(font.names), /UFL-1\.0/);
        });

        await check('the maker says so before anything is drawn', async () => {
            const page = await t.get('/fonts/make', { as: user });
            assert.equal(page.status, 200);
            assert.match(page.text, /Ubuntu — sans-serif · UFL-1\.0/);
            assert.match(page.text, /keeps the base font&#39;s licence|keeps the base font's licence/);
        });
    } finally { await t.close(); }

    done();
})();
