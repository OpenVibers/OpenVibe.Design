'use strict';
/**
 * Generated Stage art's gate (server/stage-art.js, design.stage_art):
 *   - off by default: no switch, no model, no budget, and GET /api/v1/stage-art says so in plain words;
 *   - the switch is a danger change (a fresh sign-in), a model that is not provider/model is refused;
 *   - each missing piece keeps it off with its own reason, and the public answer never shows the model or money;
 *   - the budget is enforced: an unpriced picture, one over the cap, and the second of two that together pass it are
 *     refused; a spent day says so, a release gives it back, and a new UTC day starts again;
 *   - gate-and-midnight: a reservation lands only for the owner's current settings, the approved model the picture
 *     was priced for and the day it was priced on, also when they change while it is pending;
 *   - unknown-versus-zero: a missing or malformed price is refused, a measured 0 is a price;
 *   - settlement: each reservation is settled or released once; repeating it never touches another one.
 *   node test/stage-art.test.js
 */
const assert = require('assert');
const { serviceAuth } = require('openvibe-contracts');
const config = require('openvibe-shared/config');
const { boot } = require('./helpers/boot');
const { createStageArt, SCHEMA } = require('../server/stage-art');

const CAP = 'design.config.manage';
const NS = 'design.stage_art';
const USR = 'usr_01J8Z3Q4R5S6T7V8W9X0Y1Z2A3';
const NANO = 1_000_000_000;
const DAY_MS = 86_400_000;

(async () => {
    const t = await boot();
    const now = Math.floor(Date.now() / 1000);
    const bearer = serviceAuth.signServiceToken({ iss: t.network.url, sub: 'svc:network', actor_type: 'service', aud: ['openvibe.design'], cap: [CAP], iat: now, exp: now + 300, jti: 'tok_stage_art' }, t.network.privatePem);
    const owner = { authorization: `Bearer ${bearer}`, 'x-ov-subject': USR };
    const set = (values, fresh = true) => t.get(`/internal/config/${NS}`, { method: 'POST', json: { values, merge: true, reason: 'stage art test' }, headers: fresh ? { ...owner, 'x-ov-fresh': '1' } : owner });
    const pub = async () => (await t.get('/api/v1/stage-art')).json();
    const art = t.ctx.stageArt;
    const db = t.ctx.s.db;
    const today = () => new Date().toISOString().slice(0, 10);
    const spent = async (d = today()) => Number(await db.value('SELECT spent_nano_usd FROM design_stage_art_spend WHERE day = $1', [d])) || 0;
    const open = async () => Number(await db.value("SELECT count(*) FROM design_stage_art_reservation WHERE state = 'reserved'")) || 0;
    const offer = (nano_usd, o = {}) => ({ model: 'openai/gpt-image-1', day: today(), nano_usd, ...o });
    // Another Stage art on the same database with its own clock, whose next reservation write first runs `hook`.
    const instance = async () => {
        const ctl = { clock: Date.now(), hook: null };
        const wrapped = new Proxy(db, {
            get(target, k) {
                if (k === 'maybe') {
                    return async (sql, params) => {
                        if (ctl.hook && /INSERT INTO design_stage_art_(spend|reservation)/.test(sql)) { const h = ctl.hook; ctl.hook = null; await h(); }
                        return target.maybe(sql, params);
                    };
                }
                const v = target[k];
                return typeof v === 'function' ? v.bind(target) : v;
            },
        });
        const a = createStageArt({ db: wrapped, env: {}, log: { warn() {} }, now: () => ctl.clock });
        await a.ready;
        return { a, ctl };
    };

    const checks = [];
    const failed = [];
    const check = async (name, fn) => {
        try { await fn(); checks.push(name); console.log(`  ✓ ${name}`); } catch (e) { failed.push(name); console.log(`  ✗ ${name}\n${e.stack}`); }
    };

    await check('it is off by default and says so', async () => {
        assert.deepStrictEqual(config.lintSchema(SCHEMA), [], 'every field reads clearly in the admin panel');
        const r = await t.get(`/internal/config/${NS}`, { headers: { authorization: `Bearer ${bearer}` } });
        assert.strictEqual(r.status, 200, r.text);
        assert.strictEqual(r.json().schema.properties.enabled.default, false);
        const out = await pub();
        assert.deepStrictEqual(out, { available: false, code: 'off', reason: 'Generated Stage art is off.' });
        assert.strictEqual((await art.reserve(offer(1000))).code, 'off', 'nothing is set aside while it is off');
    });

    await check('the switch needs a fresh sign-in and the model must be provider/model', async () => {
        assert.strictEqual((await set({ enabled: true }, false)).status, 403);
        assert.notStrictEqual((await set({ model: 'gpt image; drop' })).status, 200);
        assert.strictEqual((await set({ enabled: true })).status, 200);
    });

    await check('each missing piece keeps it off, and the public answer shows no model or money', async () => {
        assert.strictEqual((await pub()).code, 'no_model');
        assert.strictEqual((await set({ model: 'openai/gpt-image-1' })).status, 200);
        assert.strictEqual((await pub()).code, 'no_budget');
        assert.strictEqual((await set({ daily_budget_nano_usd: NANO / 10 })).status, 200);   // $0.10 a day
        const r = await t.get('/api/v1/stage-art');
        assert.deepStrictEqual(r.json(), { available: true });
        assert.ok(!r.text.includes('gpt-image') && !r.text.includes('nano'));
        const st = await art.status();
        assert.strictEqual(st.model, 'openai/gpt-image-1');
        assert.strictEqual(st.day, today(), 'the status names the day a picture is priced for');
    });

    await check('the budget is enforced', async () => {
        assert.strictEqual((await art.reserve(offer(null))).code, 'price_required', 'an unpriced picture is refused, not guessed');
        assert.strictEqual((await art.reserve(offer(0.5))).code, 'price_required');
        assert.strictEqual((await art.reserve(offer(NANO))).code, 'over_budget', 'one picture over the whole cap');
        const both = await Promise.all([art.reserve(offer(6 * NANO / 100)), art.reserve(offer(6 * NANO / 100))]);
        assert.deepStrictEqual(both.map((x) => x.ok).sort(), [false, true], 'two that together pass the cap: only one lands');
        const kept = both.find((x) => x.ok);
        assert.strictEqual(kept.model, 'openai/gpt-image-1');
        const rest = await art.reserve(offer(4 * NANO / 100));
        assert.strictEqual(rest.ok, true);
        assert.strictEqual(await spent(), NANO / 10);
        const out = await pub();
        assert.deepStrictEqual(out, { available: false, code: 'budget_spent', reason: 'Today\u2019s Stage art budget is spent.' });
        assert.strictEqual((await art.release(kept)).changed, true);
        assert.deepStrictEqual(await pub(), { available: true }, 'a release gives the budget back');
        await art.release(rest);
        assert.strictEqual(await spent(), 0);
    });

    await check('stage-art::gate-and-midnight', async () => {
        const base = await spent();
        // A quote taken for the approved model, and the owner approves another before the reservation: refused.
        const { a: other } = await instance();   // its own cached copy of the settings
        const quoted = await other.status();
        assert.strictEqual(quoted.model, 'openai/gpt-image-1');
        assert.strictEqual((await set({ model: 'openai/gpt-image-2' })).status, 200);
        const stale = await other.reserve({ model: quoted.model, day: quoted.day, nano_usd: NANO / 100 });
        assert.strictEqual(stale.code, 'stale_model', 'a price for a model the owner no longer approves is refused');
        assert.strictEqual((await other.reserve({ model: 'openai/gpt-image-2', day: quoted.day, nano_usd: NANO / 100 })).ok, true, 'the current model and day');
        assert.strictEqual((await set({ model: 'openai/gpt-image-1' })).status, 200);
        assert.strictEqual((await art.reserve(offer(NANO / 100, { model: 'openai/gpt-image-2' }))).code, 'stale_model');
        assert.strictEqual((await art.reserve(offer(NANO / 100, { model: undefined }))).code, 'stale_model', 'an offer names its model');
        const afterModel = await spent();
        assert.strictEqual(afterModel, base + NANO / 100, 'only the current offer was set aside');

        // The owner turns it off while a reservation is being written: it is given straight back.
        const { a: pending, ctl } = await instance();
        ctl.hook = async () => { assert.strictEqual((await set({ enabled: false })).status, 200); };
        const raced = await pending.reserve(offer(NANO / 100));
        assert.strictEqual(raced.ok, false, 'switched off during the reservation: refused');
        assert.strictEqual(raced.code, 'stale_settings');
        assert.strictEqual(await spent(), afterModel, 'nothing stays set aside');
        assert.strictEqual((await pending.reserve(offer(NANO / 100))).code, 'off');
        assert.strictEqual((await set({ enabled: true })).status, 200);
        const opened = await open();

        // A quote from before midnight is refused after it.
        const { a: clocked, ctl: c2 } = await instance();
        const st = await clocked.status();
        c2.clock += DAY_MS;
        assert.strictEqual((await clocked.reserve({ model: st.model, day: st.day, nano_usd: NANO / 100 })).code, 'stale_day');
        // Midnight passes while the reservation is being written: given back, on neither day.
        c2.clock -= DAY_MS;
        const d0 = st.day;
        const d1 = new Date(c2.clock + DAY_MS).toISOString().slice(0, 10);
        const before0 = await spent(d0);
        const before1 = await spent(d1);
        c2.hook = async () => { c2.clock += DAY_MS; };
        const late = await clocked.reserve({ model: st.model, day: st.day, nano_usd: NANO / 100 });
        assert.strictEqual(late.code, 'stale_day', 'midnight during the reservation: refused');
        assert.strictEqual(await spent(d0), before0);
        assert.strictEqual(await spent(d1), before1);
        assert.strictEqual(await open(), opened, 'no reservation left open');
    });

    await check('stage-art::unknown-versus-zero', async () => {
        const base = await spent();
        const opened = await open();
        const malformed = [undefined, null, '', ' ', '0', '100', false, true, [], [0], {}, NaN, Infinity, -1, 0.5, 2 ** 53];
        for (const v of malformed) {
            const r = await art.reserve(offer(v));
            assert.strictEqual(r.code, 'price_required', `a price of ${JSON.stringify(v)} is no price`);
        }
        assert.strictEqual((await art.reserve({ model: 'openai/gpt-image-1', day: today() })).code, 'price_required', 'an offer with no price');
        assert.strictEqual(await spent(), base, 'no malformed price was set aside as 0');
        assert.strictEqual(await open(), opened, 'and no reservation was made for one');
        const zero = await art.reserve(offer(0));
        assert.strictEqual(zero.ok, true, 'a measured 0 is a price');
        assert.strictEqual(zero.nano_usd, 0);
        assert.strictEqual(await open(), opened + 1);
        const priced = await art.reserve(offer(NANO / 100));
        for (const v of [undefined, null, '', '0', false, [], NaN, -1, 0.5]) {
            assert.strictEqual((await art.settle(priced, v)).code, 'price_required', `a cost of ${JSON.stringify(v)} is no cost`);
        }
        assert.strictEqual(await spent(), base + NANO / 100, 'the reservation stays whole until its cost is known');
        const free = await art.settle(priced, 0);
        assert.strictEqual(free.state, 'settled');
        assert.strictEqual(free.charged_nano_usd, 0, 'a measured 0 settles at 0');
        assert.strictEqual(await spent(), base);
        assert.strictEqual((await art.settle(zero, 0)).state, 'settled');
        assert.strictEqual(await open(), opened);
    });

    await check('stage-art::settlement', async () => {
        const base = await spent();
        const a = await art.reserve(offer(2 * NANO / 100));
        const b = await art.reserve(offer(3 * NANO / 100));
        const c = await art.reserve(offer(1 * NANO / 100));
        assert.ok(a.ok && b.ok && c.ok && a.id !== b.id);
        assert.strictEqual(await spent(), base + 6 * NANO / 100);
        const first = await art.release(a);
        assert.strictEqual(first.changed, true);
        assert.strictEqual(await spent(), base + 4 * NANO / 100);
        const again = await art.release(a);
        assert.strictEqual(again.changed, false, 'a second release of the same reservation changes nothing');
        assert.strictEqual(again.state, 'released');
        assert.strictEqual((await art.settle(a, NANO / 100)).changed, false, 'nor does settling a released one');
        assert.strictEqual(await spent(), base + 4 * NANO / 100, 'the other reservations are still counted');
        const used = await art.settle(b, 2 * NANO / 100);
        assert.strictEqual(used.changed, true);
        assert.strictEqual(used.charged_nano_usd, 2 * NANO / 100);
        assert.strictEqual(await spent(), base + 3 * NANO / 100, 'what b did not use goes back, once');
        assert.strictEqual((await art.settle(b, 0)).changed, false);
        assert.strictEqual((await art.release(b)).changed, false, 'a settled picture is not given back');
        assert.strictEqual(await spent(), base + 3 * NANO / 100);
        const twice = await Promise.all([art.release(c), art.release(c), art.release(c.id)]);
        assert.strictEqual(twice.filter((x) => x.changed).length, 1, 'three releases at once settle it once');
        assert.strictEqual(await spent(), base + 2 * NANO / 100, 'only b\u2019s charge is left');
        assert.strictEqual((await art.release({ id: 'sar_nope' })).code, 'unknown_reservation');
        assert.strictEqual((await art.release({ day: today(), nano_usd: NANO / 100 })).code, 'unknown_reservation', 'a day and an amount are not a reservation');
        assert.strictEqual(await spent(), base + 2 * NANO / 100);
    });

    await check('a new UTC day starts again, and turning it off stops it', async () => {
        const { a: tomorrow, ctl } = await instance();
        ctl.clock += DAY_MS;
        const st = await tomorrow.status();
        assert.strictEqual(st.left_nano_usd, NANO / 10);
        assert.strictEqual((await tomorrow.reserve({ model: st.model, day: st.day, nano_usd: NANO / 10 })).ok, true, 'the whole cap again tomorrow');
        assert.strictEqual((await set({ enabled: false })).status, 200);
        assert.strictEqual((await pub()).code, 'off');
        assert.strictEqual((await art.reserve(offer(1))).code, 'off');
    });

    await t.close();
    if (failed.length) { console.log(`\n${failed.length} checks failed: ${failed.join(', ')}`); process.exit(1); }
    console.log(`\n${checks.length} checks passed`);
})().catch((e) => { console.error(e); process.exit(1); });
