'use strict';
/**
 * A Bold to go with a Regular (plan 289: consistent variants).
 *
 * Proved here:
 *   - the check: a Bold passes only when it has every letter, at the Regular's heights, and is heavier
 *   - the switch: with DESIGN_AI_MAKE_BOLD unset, there is no Bold button, route or file
 *   - the maker: with it on, a Bold is drawn at the Regular's heights. A letter drawn at another height is not kept and
 *     is asked for again. The runs are counted, and the Bold's OTF is the same family, style Bold, weight 700, with
 *     each letter as tall as the Regular's
 *   - the Bold is the person's: another person cannot draw it or take its files, and another site cannot post the form
 *   - the Bold keeps the base rule a redrawn letter keeps: a base outside the open library is refused before a run, and
 *     the family takes the base's licence
 */
const assert = require('node:assert/strict');
const opentype = require('opentype.js');
const { boot, check, done } = require('./helpers/boot');
const bold = require('../server/typefaces/bold');

const LETTERS = {
    A: 'M100 0 L300 700 L500 0 L420 0 L340 180 L160 180 L80 0 Z',
    B: 'M100 0 L100 700 L350 700 L500 540 L500 390 L330 370 L500 0 Z M180 80 L180 620 L330 620 L420 540 L420 460 L330 460 L180 460 Z',
    C: 'M450 0 L380 70 L340 30 L300 0 L200 0 L100 150 L100 550 L200 700 L300 700 L340 670 L380 630 L450 700 L330 800 L220 800 L100 720 L0 550 L0 150 L100 -20 L220 -100 L330 -100 Z',
};
const BLOCK = 'M100 0 L100 700 L400 700 L400 0 Z';
/** The Bold of an outline, as the fake model draws it: the same heights, wider strokes (every x times 1.15). */
const widen = (d) => d.replace(/(-?\d+) (-?\d+)/g, (_, x, y) => Math.round(Number(x) * 1.15) + ' ' + y);
const asked = (prompt) => (/Draw these characters, and only these: (.+)/.exec(String(prompt)) || [])[1].trim();

/** The fake model. The first Bold it is asked for draws C too short; asked again, it draws C right. */
function fakeAi(prompts) {
    let shortC = true;
    return {
        enabled: true,
        text: async ({ prompt }) => {
            prompts.push(String(prompt));
            const glyphs = {};
            if (String(prompt).includes('Draw its Bold')) {
                for (const c of asked(prompt)) {
                    if (c === 'C' && shortC) { shortC = false; glyphs[c] = widen(BLOCK); continue; }
                    glyphs[c] = widen(LETTERS[c] || BLOCK);
                }
            } else if (String(prompt).includes('Draw these characters')) {
                for (const c of asked(prompt)) glyphs[c] = LETTERS[c] || BLOCK;
            }
            return { text: JSON.stringify({ glyphs }), provider: 'anthropic', model: 'claude-opus-5-5' };
        },
    };
}

const form = (body = {}) => ({ method: 'POST', body: new URLSearchParams(body).toString(),
    headers: { 'content-type': 'application/x-www-form-urlencoded', origin: 'https://openvibe.design' } });
const bounded = (char, d) => {
    const g = require('../server/typefaces/glyph').clean(d);
    assert.ok(g.ok, g.why);
    return { char, d: g.glyph.d, advance: g.glyph.advance, bounds: g.glyph.bounds };
};
const parse = (buf) => opentype.parse(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength));

(async () => {
    // ── The check, on its own ──
    await check('a Bold passes only at the Regular\'s heights, with every letter, heavier', () => {
        const regular = ['A', 'B', 'C', 'E', 'n'].map((c) => bounded(c, LETTERS[c] || BLOCK));
        const good = regular.map((g) => bounded(g.char, widen(g.d)));
        const yes = bold.sharesHeights(regular, good);
        assert.equal(yes.ok, true, yes.words);
        assert.match(yes.words, /same cap height \(700\)/);

        const tall = good.map((g) => (g.char === 'E' ? bounded('E', 'M100 0 L100 780 L460 780 L460 0 Z') : g));
        const no = bold.sharesHeights(regular, tall);
        assert.equal(no.ok, false);
        assert.deepEqual(no.off.map((o) => o.char), ['E']);
        assert.match(no.words, /E \(its top is at 780, the Regular's at 700\)/);

        const short = bold.sharesHeights(regular, good.filter((g) => g.char !== 'B'));
        assert.equal(short.ok, false);
        assert.deepEqual(short.missing, ['B']);

        const same = bold.sharesHeights(regular, regular);
        assert.equal(same.ok, false, 'a Bold that is the Regular again is not a Bold');
        assert.match(same.words, /Not heavier/);
        assert.equal(bold.sharesHeights(regular, []).words, 'No Bold yet.');
    });

    // ── The switch, off ──
    await check('with the switch off there is no Bold to draw', async () => {
        const t = await boot({ ai: fakeAi([]) });
        try {
            const user = t.network.addUser('ada');
            const made = await t.get('/fonts/make', { as: user, ...form({ prompt: 'a plain sans', name: 'Plain Sans' }) });
            assert.equal(made.status, 303, made.text);
            const id = made.headers.get('location').split('/').pop();
            const page = await t.get('/fonts/made/' + id, { as: user });
            assert.equal(page.status, 200);
            assert.ok(!page.text.includes('Draw the Bold'));
            assert.equal((await t.get('/fonts/made/' + id + '/bold', { as: user, ...form() })).status, 404);
            assert.equal((await t.get('/api/v1/typefaces/' + id + '/bold', { as: user, method: 'POST', json: {} })).status, 404);
            assert.equal((await t.get('/api/v1/typefaces/' + id + '/bold.otf', { as: user })).status, 404);
        } finally { await t.close(); }
    });

    // ── The maker, on ──
    const prompts = [];
    const t = await boot({ ai: fakeAi(prompts), env: { DESIGN_AI_MAKE_BOLD: '1' } });
    try {
        const user = t.network.addUser('ada');
        const other = t.network.addUser('bob');
        const made = await t.get('/fonts/make', { as: user, ...form({ prompt: 'a plain sans', name: 'Plain Sans' }) });
        assert.equal(made.status, 303, made.text);
        const id = made.headers.get('location').split('/').pop();

        await check('the specimen offers a Bold, and only its owner on this site may draw it', async () => {
            const page = await t.get('/fonts/made/' + id, { as: user });
            assert.match(page.text, /Draw the Bold/);
            assert.match(page.text, /action="\/fonts\/made\/[^"]+\/bold"/);
            assert.equal((await t.get('/fonts/made/' + id + '/bold', { as: other, ...form() })).status, 404);
            assert.equal((await t.get('/api/v1/typefaces/' + id + '/bold', { as: other, method: 'POST', json: {}, origin: 'https://openvibe.design' })).status, 404);
            const elsewhere = await t.get('/fonts/made/' + id + '/bold', { as: user, method: 'POST', body: '',
                headers: { 'content-type': 'application/x-www-form-urlencoded', origin: 'https://evil.example' } });
            assert.equal(elsewhere.status, 403);
            assert.equal(prompts.filter((p) => p.includes('Draw its Bold')).length, 0, 'no run was spent');
        });

        await check('readiness, with the Bold maker on and no Bold yet: one style, and it says to draw the Bold', async () => {
            const api = await t.get('/api/v1/typefaces/' + id, { as: user });
            const styles = api.json().readiness.checks.find((c) => c.id === 'variants');
            assert.equal(styles.ok, false);
            assert.equal(styles.blocking, false);
            assert.match(styles.words, /draw the Bold below/);
            assert.doesNotMatch(styles.words, /does not draw one yet/);
        });

        await check('a Bold is drawn at the Regular\'s heights, and a letter at another height is asked for again', async () => {
            const before = Number(await t.store.db.value('SELECT COUNT(*) FROM ai_make_runs WHERE owner = $1', [user.subject]));
            const drawn = await t.get('/fonts/made/' + id + '/bold', { as: user, ...form() });
            assert.equal(drawn.status, 303, drawn.text);
            assert.match(drawn.headers.get('location'), /#bold$/);

            const boldPrompts = prompts.filter((p) => p.includes('Draw its Bold'));
            assert.match(boldPrompts[0], /the cap height stays 700/);
            assert.match(boldPrompts[0], /A 0\.\.700/);
            assert.equal(boldPrompts.length, 5, 'four batches and one more for the short C');
            assert.match(boldPrompts[1], /C: its top is at 700, the Regular's at 800/);
            const after = Number(await t.store.db.value('SELECT COUNT(*) FROM ai_make_runs WHERE owner = $1', [user.subject]));
            assert.equal(after - before, 5, 'every run is counted against the person');

            const row = (await t.store.db.many('SELECT glyphs, bold_glyphs, bold_model FROM ai_typefaces WHERE id = $1', [id]))[0];
            assert.equal(row.bold_glyphs.length, row.glyphs.length);
            assert.equal(row.bold_model, 'claude-opus-5-5');
            const result = bold.sharesHeights(row.glyphs, row.bold_glyphs);
            assert.equal(result.ok, true, result.words);

            const page = await t.get('/fonts/made/' + id, { as: user });
            assert.match(page.text, /Same heights as the Regular\./);
            assert.match(page.text, /font-weight:700;font-style:normal/);
            assert.match(page.text, /Draw the Bold again/);
        });

        await check('readiness counts two styles once a Bold that shares the Regular\'s heights is drawn', async () => {
            const api = await t.get('/api/v1/typefaces/' + id, { as: user });
            const styles = api.json().readiness.checks.find((c) => c.id === 'variants');
            assert.equal(styles.ok, true, styles.words);
            assert.match(styles.words, /Two styles, Regular and Bold/);
            const page = await t.get('/fonts/made/' + id, { as: user });
            assert.match(page.text, /Is it ready\?/);
            assert.match(page.text, /Two styles, Regular and Bold/);
        });

        await check('the Bold\'s files are the same family, style Bold, weight 700, as tall as the Regular', async () => {
            const regular = parse((await t.get('/api/v1/typefaces/' + id + '/font.otf', { as: user })).buffer);
            const res = await t.get('/api/v1/typefaces/' + id + '/bold.otf', { as: user });
            assert.equal(res.status, 200);
            assert.match(res.headers.get('content-disposition') || '', /Plain Sans Bold\.otf/);
            const font = parse(res.buffer);
            assert.equal(font.names.windows.fontFamily.en, 'Plain Sans');
            assert.equal(font.names.windows.fontSubfamily.en, 'Bold');
            assert.equal(font.tables.os2.usWeightClass, 700);
            for (const c of 'ABCHnx0') {
                const r = regular.charToGlyph(c).getBoundingBox();
                const b = font.charToGlyph(c).getBoundingBox();
                assert.ok(Math.abs(r.y1 - b.y1) <= bold.DRIFT && Math.abs(r.y2 - b.y2) <= bold.DRIFT, c);
                assert.ok(b.x2 - b.x1 > r.x2 - r.x1, c + ' is wider in the Bold');
            }
            const web = await t.get('/api/v1/typefaces/' + id + '/bold.woff2', { as: user });
            assert.equal(web.buffer.slice(0, 4).toString('latin1'), 'wOF2');
            assert.equal((await t.get('/api/v1/typefaces/' + id + '/bold.woff2', { as: other })).status, 404);
            assert.equal((await t.get('/api/v1/typefaces/' + id + '/bold.woff2')).status, 401);
        });

        await check('the API draws a Bold and says whether it shares the heights', async () => {
            const res = await t.get('/api/v1/typefaces/' + id + '/bold', { as: user, method: 'POST', json: {}, origin: 'https://openvibe.design' });
            assert.equal(res.status, 200, res.text);
            assert.equal(res.json().bold.ok, true, res.json().bold.words);
            assert.equal(res.json().runs, 4);
            assert.equal(res.json().boldGlyphs.length, res.json().glyphs.length);
        });
    } finally { await t.close(); }

    // ── Late, twice, changed while it waited ──
    // A fake model whose Bold answers can be held, broken or made to change the face while it draws.
    const hooks = {};
    const held = {
        enabled: true,
        text: async ({ prompt }) => {
            const p = String(prompt);
            const glyphs = {};
            if (p.includes('Draw its Bold')) {
                if (hooks.during) await hooks.during(p);
                if (hooks.fail) { hooks.fail = false; throw Object.assign(new Error('upstream 503'), { status: 502 }); }
                for (const c of asked(p)) glyphs[c] = c === 'C' && hooks.tallC ? (hooks.tallC = false, 'M100 0 L100 900 L480 900 L480 0 Z') : widen(LETTERS[c] || BLOCK);
            } else {
                for (const c of asked(p)) glyphs[c] = LETTERS[c] || BLOCK;
            }
            return { text: JSON.stringify({ glyphs }), provider: 'anthropic', model: 'claude-opus-5-5' };
        },
    };
    const u = await boot({ ai: held, env: { DESIGN_AI_MAKE_BOLD: '1', DESIGN_AI_MAKE_PER_DAY: '8' } });
    try {
        const user = u.network.addUser('cy');
        const runs = async () => Number(await u.store.db.value('SELECT COUNT(*) FROM ai_make_runs WHERE owner = $1', [user.subject]));
        const fresh = async () => {
            await u.store.db.exec('DELETE FROM ai_make_runs');
            const made = await u.get('/fonts/make', { as: user, ...form({ prompt: 'a plain sans', name: 'Plain Sans' }) });
            assert.equal(made.status, 303, made.text);
            return made.headers.get('location').split('/').pop();
        };
        const api = (id, extra = {}) => u.get('/api/v1/typefaces/' + id + '/bold', { as: user, method: 'POST', json: {}, origin: 'https://openvibe.design', ...extra });

        await check('a second asking never takes the person past the day\'s runs', async () => {
            const id = await fresh();
            assert.equal(await runs(), 4, 'the Regular took four of the eight');
            hooks.tallC = true;
            const res = await u.get('/fonts/made/' + id + '/bold', { as: user, ...form() });
            assert.equal(res.status, 303, res.text);
            assert.equal(await runs(), 8, 'four batches, and no fifth run for the tall C');
            const row = (await u.store.db.many('SELECT bold_glyphs FROM ai_typefaces WHERE id = $1', [id]))[0];
            assert.ok(row.bold_glyphs.length > 0 && !row.bold_glyphs.some((g) => g.char === 'C'), 'the tall C is not kept');
        });

        await check('a second click while the Bold is drawn is refused, and spends nothing', async () => {
            const id = await fresh();
            let entered, release;
            const inside = new Promise((r) => { entered = r; });
            const gate = new Promise((r) => { release = r; });
            hooks.during = async () => { hooks.during = null; entered(); await gate; };
            const first = u.get('/fonts/made/' + id + '/bold', { as: user, ...form() });
            await inside;
            const second = await u.get('/fonts/made/' + id + '/bold', { as: user, ...form() });
            const twin = await api(id);
            release();
            assert.equal((await first).status, 303);
            assert.equal(second.status, 409, second.text);
            assert.equal(twin.status, 409, twin.text);
            assert.equal(await runs(), 8, 'the Regular\'s four and one Bold\'s four');
        });

        await check('an upstream that fails frees the person to try again', async () => {
            const id = await fresh();
            hooks.fail = true;
            const broken = await api(id);
            assert.equal(broken.status, 502, broken.text);
            await u.store.db.exec('DELETE FROM ai_make_runs');
            const again = await api(id);
            assert.equal(again.status, 200, again.text);
        });

        await check('a face deleted while its Bold was drawn is not found, not drawn', async () => {
            let id = await fresh();
            hooks.during = async () => { hooks.during = null; await u.store.db.exec('DELETE FROM ai_typefaces WHERE id = $1', [id]); };
            const res = await api(id);
            assert.equal(res.status, 404, res.text);
            id = await fresh();
            hooks.during = async () => { hooks.during = null; await u.store.db.exec('DELETE FROM ai_typefaces WHERE id = $1', [id]); };
            assert.equal((await u.get('/fonts/made/' + id + '/bold', { as: user, ...form() })).status, 404);
        });

        await check('the API\'s check is of the face as stored, after the Regular changed while it drew', async () => {
            const id = await fresh();
            hooks.during = async () => {
                hooks.during = null;
                const row = (await u.store.db.many('SELECT glyphs FROM ai_typefaces WHERE id = $1', [id]))[0];
                const glyphs = row.glyphs.map((g) => (g.char === 'E' ? { ...g, bounds: { ...g.bounds, y2: 800 } } : g));
                await u.store.db.exec('UPDATE ai_typefaces SET glyphs = $2::jsonb WHERE id = $1', [id, JSON.stringify(glyphs)]);
            };
            const res = await api(id);
            assert.equal(res.status, 200, res.text);
            assert.equal(res.json().bold.ok, false, 'E is 800 tall in the Regular now');
            assert.match(res.json().bold.words, /E \(its top is at 700, the Regular's at 800\)/);
        });

        await check('a Bold is drawn under the base\'s rule, as a redrawn letter is', async () => {
            // A face made before the base rule (main's plan 289 slice): a base the library does not carry is refused
            // before any run, on the form and the API, and the row is left as it was.
            const closed = await fresh();
            await u.store.db.exec("UPDATE ai_typefaces SET base_family = 'Helvetica', license = 'OFL-1.1' WHERE id = $1", [closed]);
            const form1 = await u.get('/fonts/made/' + closed + '/bold', { as: user, ...form() });
            assert.equal(form1.status, 422, form1.text);
            assert.match(form1.text, /not in the open font library/);
            const api1 = await api(closed);
            assert.equal(api1.status, 422, api1.text);
            assert.match(api1.json().error, /not in the open font library/);
            assert.equal(await runs(), 4, 'only the Regular\'s runs');
            const kept = (await u.store.db.many('SELECT license, bold_glyphs FROM ai_typefaces WHERE id = $1', [closed]))[0];
            assert.equal(kept.license, 'OFL-1.1');
            assert.equal(kept.bold_glyphs.length, 0);

            // A UFL base labelled OFL by the old release: the family takes the base's licence, the Bold's file too.
            const ubuntu = await fresh();
            await u.store.db.exec("UPDATE ai_typefaces SET base_family = 'Ubuntu', license = 'OFL-1.1' WHERE id = $1", [ubuntu]);
            const drawn = await api(ubuntu);
            assert.equal(drawn.status, 200, drawn.text);
            assert.equal(drawn.json().license, 'UFL-1.0');
            const row = (await u.store.db.many('SELECT license FROM ai_typefaces WHERE id = $1', [ubuntu]))[0];
            assert.equal(row.license, 'UFL-1.0');
            const otf = await u.get('/api/v1/typefaces/' + ubuntu + '/bold.otf', { as: user });
            assert.equal(otf.status, 200);
            assert.match(JSON.stringify(parse(otf.buffer).names), /UFL-1\.0/);
            assert.doesNotMatch(JSON.stringify(parse(otf.buffer).names), /OFL-1\.1/);
        });

        await check('the API, like the form, refuses a cookie post from another origin before any run', async () => {
            const id = await fresh();
            const res = await u.get('/api/v1/typefaces/' + id + '/bold', { as: user, method: 'POST', body: '',
                headers: { 'content-type': 'text/plain', origin: 'https://evil.openvibe.design', 'sec-fetch-site': 'same-site' } });
            assert.equal(res.status, 403, res.text);
            assert.equal(await runs(), 4, 'only the Regular\'s runs');
        });
    } finally { await u.close(); }

    done();
})();
