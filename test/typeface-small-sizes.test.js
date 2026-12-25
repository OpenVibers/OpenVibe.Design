'use strict';
/**
 * Plan 289: can the letters that look alike be told apart at 14 and 16 px?
 *
 *   - real open fonts from the library, as a control: JetBrains Mono (drawn to keep I l 1 and O 0 apart) passes,
 *     Roboto's I and l and Bebas Neue's O and 0 are the same few pixels and fail
 *   - a face the model drew: blocks fail and name the pairs; distinct shapes pass
 *   - a file that cannot be read, a face without the letters, a compile that failed: "not known", never a pass
 *   - the specimen page and the API say it, from the stored outlines of the moment (a changed letter shows at once)
 */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const wawoff2 = require('wawoff2');
const { boot, check, done } = require('./helpers/boot');
const { compile } = require('../server/typefaces/compile');
const small = require('../server/typefaces/small-sizes');

async function vendored(id) {
    const file = path.join(__dirname, '..', 'public', 'fonts', id, id + '-latin-400-normal.woff2');
    return Buffer.from(await wawoff2.decompress(fs.readFileSync(file)));
}
const pair = (r, a, b, size) => r.pairs.find((p) => p.a === a && p.b === b && p.size === size);
const rect = (w, h) => 'M100 0 L' + (100 + w) + ' 0 L' + (100 + w) + ' ' + h + ' L100 ' + h + ' Z';
const BLOCK = rect(300, 700);

/** Each look-alike letter its own rectangle: 90 units wider or 200 taller than any other. */
const LOOKALIKE = 'Il1O0ormncdvwS5Z2B8g9';
const distinct = (c) => {
    const i = LOOKALIKE.indexOf(c);
    return i < 0 ? BLOCK : rect(100 + (i % 7) * 90, 250 + Math.floor(i / 7) * 200);
};
const face = (draw, chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789') =>
    compile({ familyName: 'Test Face', glyphs: [...chars].map((char) => ({ char, d: draw(char) })) });

/** The fake model draws every letter with whatever `drawing` says at the time. */
let drawing = () => BLOCK;
const fakeAi = {
    enabled: true,
    text: async ({ prompt }) => {
        const wanted = /Draw these characters, and only these: (.+)/.exec(String(prompt));
        const glyphs = {};
        for (const c of (wanted ? wanted[1].trim() : '')) glyphs[c] = drawing(c);
        return { text: JSON.stringify({ glyphs }), provider: 'anthropic', model: 'claude-opus-5-5' };
    },
};

(async () => {
    await check('open fonts: JetBrains Mono passes; Roboto I/l and Bebas Neue O/0 look the same', async () => {
        const mono = small.check(await vendored('jetbrains-mono'));
        assert.equal(mono.ok, true, mono.why);
        assert.equal(mono.pairs.length, small.PAIRS.length * 2);
        assert.deepEqual(small.SIZES, [14, 16]);

        const roboto = small.check(await vendored('roboto'));
        assert.equal(roboto.ok, false);
        assert.equal(pair(roboto, 'I', 'l', 14).apart, false);
        assert.equal(pair(roboto, 'I', 'l', 16).apart, false);
        assert.equal(pair(roboto, 'l', '1', 14).apart, true);
        assert.match(roboto.why, /I and l at 14 px/);

        const bebas = small.check(await vendored('bebas-neue'));
        assert.equal(pair(bebas, 'O', '0', 16).apart, false);
        assert.equal(pair(bebas, 'I', 'l', 16).apart, true);
    });

    await check('inter: a stem 10 units wider is not a difference at 14 or 16 px', async () => {
        // resvg's own anti-aliasing steps in quarters; on its own it counted this pair 5 pixels apart.
        const inter = small.check(await vendored('inter'));
        assert.ok(pair(inter, 'I', 'l', 14).diff < small.APART, String(pair(inter, 'I', 'l', 14).diff));
        assert.ok(pair(inter, 'O', '0', 14).apart);
    });

    await check('a drawn face: blocks fail and name the pairs, distinct shapes pass', async () => {
        const blocks = small.ofCompiled(await face(() => BLOCK));
        assert.equal(blocks.ok, false);
        assert.ok(!blocks.unknown);
        assert.match(blocks.why, /I and l at 14 px/);
        assert.match(blocks.why, /O and 0 at 16 px/);
        assert.equal(pair(blocks, 'O', '0', 14).diff, 0);
        // rn is two blocks and m one, so that pair is apart even here.
        assert.equal(pair(blocks, 'rn', 'm', 14).apart, true);

        const good = small.ofCompiled(await face(distinct));
        assert.equal(good.ok, true, good.why);
        assert.ok(good.pairs.every((p) => p.apart));
        // The same outlines compiled again are not drawn again; one letter changed is.
        assert.equal(small.ofCompiled(await face(distinct)), good);
        const oneOff = small.ofCompiled(await face((c) => (c === 'l' ? distinct('I') : distinct(c))));
        assert.equal(oneOff.ok, false);
        assert.equal(pair(oneOff, 'I', 'l', 16).apart, false);
    });

    await check('not known is not a pass: an unreadable file, missing letters, a failed compile', async () => {
        const junk = small.check(Buffer.from('not a font'));
        assert.equal(junk.ok, false);
        assert.equal(junk.unknown, true);
        const partial = small.ofCompiled(await face(distinct, 'ABCIl'));
        assert.equal(partial.ok, false);
        assert.equal(partial.unknown, true);
        assert.match(partial.why, /no 1 O 0/);
        const failed = small.ofCompiled({ ok: false, why: 'the face has no glyphs to compile' });
        assert.equal(failed.ok, false);
        assert.equal(failed.unknown, true);
        assert.equal(small.ofCompiled(null).unknown, true);
    });

    const t = await boot({ ai: fakeAi });
    try {
        const user = t.network.addUser('ada');
        const other = t.network.addUser('bob');
        drawing = () => BLOCK;
        const made = await t.get('/api/v1/typefaces', { as: user, method: 'POST', json: { prompt: 'a plain block sans', name: 'Block Sans' } });
        assert.ok(made.status < 300, made.text);
        const id = made.json().id || (made.json().typeface && made.json().typeface.id);
        assert.ok(id, made.text);

        await check('the specimen and the API say which pairs look the same', async () => {
            const page = await t.get('/fonts/made/' + id, { as: user });
            assert.equal(page.status, 200);
            assert.match(page.text, /At 14 and 16 px/);
            assert.match(page.text, /Some look the same/);
            assert.match(page.text, /I and l at 14 px/);
            assert.match(page.text, /font-size:14px/);
            const api = await t.get('/api/v1/typefaces/' + id, { as: user });
            assert.equal(api.status, 200);
            assert.equal(api.json().smallSizes.ok, false);
            assert.equal(api.json().smallSizes.pairs.length, small.PAIRS.length * 2);
            assert.equal((await t.get('/api/v1/typefaces/' + id, { as: other })).status, 404);
        });

        await check('a changed letter is in the next answer: nothing is kept from before', async () => {
            const row = (await t.store.db.many('SELECT glyphs FROM ai_typefaces WHERE id=$1', [id]))[0];
            const glyphs = (typeof row.glyphs === 'string' ? JSON.parse(row.glyphs) : row.glyphs)
                .map((g) => ({ ...g, d: distinct(g.char) }));
            await t.store.db.query('UPDATE ai_typefaces SET glyphs=$2 WHERE id=$1', [id, JSON.stringify(glyphs)]);
            const api = await t.get('/api/v1/typefaces/' + id, { as: user });
            assert.equal(api.json().smallSizes.ok, true, api.json().smallSizes.why);
            const page = await t.get('/fonts/made/' + id, { as: user });
            assert.match(page.text, /Told apart/);
        });
    } finally { await t.close(); }
    done();
})();
