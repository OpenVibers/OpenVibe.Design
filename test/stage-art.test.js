'use strict';
/**
 * Generated Stage art's gate (server/stage-art.js, design.stage_art):
 *   - off by default: no switch, no model, no budget, and GET /api/v1/stage-art says so in plain words;
 *   - the switch is a danger change (a fresh sign-in), a model that is not provider/model is refused;
 *   - each missing piece keeps it off with its own reason, and the public answer never shows the model or money;
 *   - the budget is enforced: an unpriced picture, one over the cap, and the second of two that together pass it are
 *     refused; a spent day says so, a refund gives it back, and a new UTC day starts again.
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

(async () => {
    const t = await boot();
    const now = Math.floor(Date.now() / 1000);
    const bearer = serviceAuth.signServiceToken({ iss: t.network.url, sub: 'svc:network', actor_type: 'service', aud: ['openvibe.design'], cap: [CAP], iat: now, exp: now + 300, jti: 'tok_stage_art' }, t.network.privatePem);
    const owner = { authorization: `Bearer ${bearer}`, 'x-ov-subject': USR };
    const set = (values, fresh = true) => t.get(`/internal/config/${NS}`, { method: 'POST', json: { values, merge: true, reason: 'stage art test' }, headers: fresh ? { ...owner, 'x-ov-fresh': '1' } : owner });
    const pub = async () => (await t.get('/api/v1/stage-art')).json();
    const art = t.ctx.stageArt;
    const checks = [];
    const check = async (name, fn) => {
        try { await fn(); checks.push(name); console.log(`  ✓ ${name}`); } catch (e) { console.log(`  ✗ ${name}\n${e.stack}`); await t.close(); process.exit(1); }
    };

    await check('it is off by default and says so', async () => {
        assert.deepStrictEqual(config.lintSchema(SCHEMA), [], 'every field reads clearly in the admin panel');
        const r = await t.get(`/internal/config/${NS}`, { headers: { authorization: `Bearer ${bearer}` } });
        assert.strictEqual(r.status, 200, r.text);
        assert.strictEqual(r.json().schema.properties.enabled.default, false);
        const out = await pub();
        assert.deepStrictEqual(out, { available: false, code: 'off', reason: 'Generated Stage art is off.' });
        assert.strictEqual((await art.reserve(1000)).code, 'off', 'nothing is set aside while it is off');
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
    });

    await check('the budget is enforced', async () => {
        assert.strictEqual((await art.reserve(null)).code, 'price_required', 'an unpriced picture is refused, not guessed');
        assert.strictEqual((await art.reserve(0.5)).code, 'price_required');
        assert.strictEqual((await art.reserve(NANO)).code, 'over_budget', 'one picture over the whole cap');
        const both = await Promise.all([art.reserve(6 * NANO / 100), art.reserve(6 * NANO / 100)]);
        assert.deepStrictEqual(both.map((x) => x.ok).sort(), [false, true], 'two that together pass the cap: only one lands');
        const kept = both.find((x) => x.ok);
        assert.strictEqual(kept.model, 'openai/gpt-image-1');
        assert.strictEqual((await art.reserve(4 * NANO / 100)).ok, true);
        const spent = await pub();
        assert.deepStrictEqual(spent, { available: false, code: 'budget_spent', reason: 'Today\u2019s Stage art budget is spent.' });
        await art.refund(kept);
        assert.deepStrictEqual(await pub(), { available: true }, 'a refund gives the budget back');
    });

    await check('a new UTC day starts again, and turning it off stops it', async () => {
        const tomorrow = createStageArt({ db: t.ctx.s.db, env: {}, log: { warn() {} }, now: () => Date.now() + 86_400_000 });
        await tomorrow.ready;
        assert.strictEqual((await tomorrow.reserve(NANO / 10)).ok, true, 'the whole cap again tomorrow');
        assert.strictEqual((await set({ enabled: false })).status, 200);
        assert.strictEqual((await pub()).code, 'off');
        assert.strictEqual((await art.reserve(1)).code, 'off');
    });

    await t.close();
    console.log(`\n${checks.length} checks passed`);
})().catch((e) => { console.error(e); process.exit(1); });
