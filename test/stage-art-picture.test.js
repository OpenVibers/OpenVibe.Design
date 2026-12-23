'use strict';
/**
 * A Stage game picture within the owner's budget (server/stage-art.js makePicture, POST /api/v1/stage-art/picture,
 * server/arena/ai.js picture): AI's image.picture task in make mode, behind design.stage_art.
 *   - off by default: the Stage editor gets the gate's plain reason and AI is never asked;
 *   - signed out is refused, and a cookie write from another site is refused, the SDK's ov_token session included;
 *   - on: a free dry-run quote for the approved model, that price reserved, the picture made with that model and the
 *     quote as its ceiling, and the reservation settled at the lower final price (the rest goes back);
 *   - no reported cost keeps the whole price counted; a refusal from before any model gives it all back; AI not answering,
 *     a 5xx, a broken poll, a run that failed after the model or a paid make with no usable picture keeps it;
 *   - a quote for another model, with no price, or over the budget is refused before anything is reserved or made.
 *   node test/stage-art-picture.test.js
 */
const assert = require('assert');
const http = require('http');
const { serviceAuth } = require('openvibe-contracts');

const NS = 'design.stage_art';
const OWNER = 'usr_01J8Z3Q4R5S6T7V8W9X0Y1Z2A3';
const MODEL = 'openai/gpt-image-1';
const NANO = 1_000_000_000;
const ORIGIN = 'https://openvibe.design';

// OpenVibe.AI's image.picture task, as server/workflows/pictures.js answers it. `st` sets the next answers.
function startAi() {
    const st = { quote: { model: MODEL, price: 0.04 }, cost: 0.03, make: 'ok', calls: [] };
    const server = http.createServer((req, res) => {
        const chunks = [];
        req.on('data', (c) => chunks.push(c));
        req.on('end', () => {
            const json = (status, body) => { res.writeHead(status, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(body)); };
            const url = new URL(req.url, 'http://x');
            // A run AI answered 202 (still running) for: the poll answers what `st.poll` says.
            if (req.method === 'GET' && url.pathname.startsWith('/api/v1/runs/')) return json(st.poll || 500, { code: 'internal', detail: 'AI broke while the run was going' });
            if (req.method !== 'POST' || url.pathname !== '/api/v1/runs') return json(404, { code: 'not_found' });
            const body = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
            st.calls.push(body);
            const input = body.input || {};
            const id = `run_${st.calls.length}`;
            if (input.dry_run) {
                if (st.quote.refuse) return json(st.quote.refuse.status, { code: st.quote.refuse.code, detail: 'refused' });
                // AI's step refusals (daily cap, no price, no model) are a run that failed: 201 with run.error.
                if (st.quote.failRun) return json(201, { run: { id, status: 'failed', output: null, error: { code: st.quote.failRun, detail: 'refused' }, usage: { cost_usd: null } } });
                const estimate = { model: st.quote.model, source: 'openvibe', images: 1, per_image_usd: st.quote.price, price_usd: st.quote.price };
                return json(201, { run: { id, status: 'succeeded', output: { mode: 'make', dry_run: true, estimate, media: [] }, usage: { cost_usd: 0 } } });
            }
            if (st.make === 'refuse') return json(402, { code: 'ai.allowance_spent', detail: 'refused before the run' });
            if (st.make === 'http502') return json(502, { code: 'provider.unavailable', detail: 'the image model is down' });
            if (st.make === 'running') return json(202, { run: { id, status: 'running', output: null, usage: { cost_usd: null } } });
            if (String(st.make).startsWith('failed:')) return json(201, { run: { id, status: 'failed', output: null, error: { code: st.make.slice(7), detail: 'failed' }, usage: { cost_usd: null } } });
            if (st.make === 'drop') return res.socket.destroy();
            // A run that succeeded and was paid for, but whose answer carries no picture Design can use.
            if (st.make === 'empty') return json(201, { run: { id, status: 'succeeded', output: { mode: 'make', dry_run: false, media: [{ id: 'not-a-media-row' }] }, usage: { cost_usd: st.cost } } });
            const estimate = { model: st.quote.model, source: 'openvibe', images: 1, per_image_usd: st.quote.price, price_usd: st.quote.price };
            const media = [{ media_id: 'med_01J8Z3Q4R5S6T7V8W9X0Y1Z2A3', url: 'https://openvibe.media/o/med_01J8Z3Q4R5S6T7V8W9X0Y1Z2A3', width: 1024, height: 1024, alt: input.prompt, credit: 'Made with AI (gpt-image-1)', ai: true }];
            return json(201, { run: { id, status: 'succeeded', output: { mode: 'make', dry_run: false, estimate, media }, usage: st.cost === null ? {} : { cost_usd: st.cost } } });
        });
    });
    return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve({ st, url: `http://127.0.0.1:${server.address().port}`, close: () => new Promise((r) => { server.closeAllConnections(); server.close(r); }) })));
}

(async () => {
    const ai = await startAi();
    const { boot } = require('./helpers/boot');
    const t = await boot({ env: { OV_AI_INTERNAL_URL: ai.url, DESIGN_AI_POLL_MS: '100' } });
    const now = Math.floor(Date.now() / 1000);
    const bearer = serviceAuth.signServiceToken({ iss: t.network.url, sub: 'svc:network', actor_type: 'service', aud: ['openvibe.design'], cap: ['design.config.manage'], iat: now, exp: now + 300, jti: 'tok_stage_pic' }, t.network.privatePem);
    const set = (values) => t.get(`/internal/config/${NS}`, { method: 'POST', json: { values, merge: true, reason: 'stage art picture test' }, headers: { authorization: `Bearer ${bearer}`, 'x-ov-subject': OWNER, 'x-ov-fresh': '1' } });
    const maker = t.network.addUser('stage-maker');
    const ask = (o = {}) => t.get('/api/v1/stage-art/picture', { method: 'POST', json: { prompt: 'a red balloon on a blue sky' }, as: maker, origin: ORIGIN, ...o });
    const db = t.ctx.s.db;
    const spent = async () => Number(await db.value('SELECT spent_nano_usd FROM design_stage_art_spend WHERE day = $1', [new Date().toISOString().slice(0, 10)])) || 0;
    const rows = () => db.many('SELECT state, reserved_nano_usd::text AS reserved, charged_nano_usd::text AS charged FROM design_stage_art_reservation ORDER BY created_at');
    const fresh = async () => { await db.query('DELETE FROM design_stage_art_reservation'); await db.query('DELETE FROM design_stage_art_spend'); ai.st.calls.length = 0; };

    const failed = [];
    const check = async (name, fn) => {
        try { await fn(); console.log(`  ✓ ${name}`); } catch (e) { failed.push(name); console.log(`  ✗ ${name}\n${e.stack}`); }
    };

    await check('off by default: the editor gets the plain reason and AI is never asked', async () => {
        const r = await ask();
        assert.strictEqual(r.status, 409, r.text);
        assert.strictEqual(r.json().code, 'stage_art.off');
        assert.strictEqual(r.json().reason, 'Generated Stage art is off.');
        assert.strictEqual(ai.st.calls.length, 0);
    });

    await check('signed out, and a cookie write from another site, are refused', async () => {
        const out = await t.get('/api/v1/stage-art/picture', { method: 'POST', json: { prompt: 'x' }, origin: ORIGIN });
        assert.strictEqual(out.status, 401);
        assert.strictEqual(out.json().reason, 'Sign in to make Stage art.');
        assert.strictEqual((await ask({ origin: 'https://evil.example' })).status, 403);
        assert.strictEqual(ai.st.calls.length, 0);
    });

    assert.strictEqual((await set({ enabled: true, model: MODEL, daily_budget_nano_usd: NANO / 10 })).status, 200);

    await check('a session in the SDK\'s own cookie (ov_token) is a cookie write too: another origin, a sibling site or no Origin is refused', async () => {
        await fresh();
        const cookie = `ov_token=${t.network.userToken(maker)}`;
        for (const [origin, site] of [['https://evil.example', 'cross-site'], ['https://games.openvibe.design', 'same-site'], [null, null]]) {
            const headers = { cookie, ...(site ? { 'sec-fetch-site': site } : {}) };
            const r = await t.get('/api/v1/stage-art/picture', { method: 'POST', json: { prompt: 'a red balloon' }, headers, ...(origin ? { origin } : {}) });
            assert.strictEqual(r.status, 403, `${origin}: ${r.text}`);
            assert.strictEqual(r.json().code, 'design.cross_site');
        }
        assert.strictEqual(ai.st.calls.length, 0, 'AI was never asked');
        assert.deepStrictEqual(await rows(), []);
        assert.strictEqual(await spent(), 0);
        // The same session from openvibe.design itself still makes the picture.
        const own = await t.get('/api/v1/stage-art/picture', { method: 'POST', json: { prompt: 'a red balloon' }, headers: { cookie }, origin: ORIGIN });
        assert.strictEqual(own.status, 201, own.text);
    });

    await check('quote, reserve, make with the approved model, and give back what the lower final price did not use', async () => {
        await fresh();
        const r = await ask();
        assert.strictEqual(r.status, 201, r.text);
        assert.strictEqual(r.json().media[0].media_id, 'med_01J8Z3Q4R5S6T7V8W9X0Y1Z2A3');
        const [quote, make] = ai.st.calls;
        assert.strictEqual(ai.st.calls.length, 2);
        assert.strictEqual(quote.workflow, 'image.picture');
        assert.deepStrictEqual(quote.input, { mode: 'make', prompt: 'a red balloon on a blue sky', n: 1, dry_run: true }, 'the quote is a dry run');
        assert.deepStrictEqual(quote.choice, { model: MODEL, source: 'openvibe' });
        assert.deepStrictEqual(make.choice, { model: MODEL, source: 'openvibe' }, 'made with the approved model');
        assert.strictEqual(make.input.dry_run, undefined);
        assert.strictEqual(make.max_cost_usd, 0.04, 'the quote is the make\'s ceiling');
        assert.deepStrictEqual(make.on_behalf_of, { type: 'user', id: maker.subject });
        assert.deepStrictEqual(await rows(), [{ state: 'settled', reserved: String(4 * NANO / 100), charged: String(3 * NANO / 100) }]);
        assert.strictEqual(await spent(), 3 * NANO / 100);
    });

    await check('no reported final cost keeps the whole price counted', async () => {
        await fresh();
        ai.st.cost = null;
        assert.strictEqual((await ask()).status, 201);
        assert.strictEqual(await spent(), 4 * NANO / 100);
        ai.st.cost = 0.03;
    });

    await check('an AI refusal gives the whole price back and the editor says so', async () => {
        await fresh();
        ai.st.make = 'refuse';
        const r = await ask();
        assert.strictEqual(r.status, 502);
        assert.strictEqual(r.json().code, 'stage_art.make_failed');
        assert.strictEqual(r.json().reason, 'The picture could not be made. Nothing was spent.');
        assert.ok(!r.text.includes('gpt-image') && !r.text.includes('0.04'), 'no model or money in a refusal');
        assert.deepStrictEqual((await rows()).map((x) => x.state), ['released']);
        assert.strictEqual(await spent(), 0);
    });

    await check('an answer that may follow a made picture keeps the price counted: AI 5xx, a failed run after the model, a broken poll', async () => {
        // AI's run fails after the provider was paid (media.upload_refused: "the image was made but no picture reached
        // Media", output.invalid, a provider timeout); a 5xx may come from a proxy while the run goes on; a poll that
        // breaks leaves a run that exists. None proves nothing was spent.
        for (const [make, poll] of [['http502'], ['failed:media.upload_refused'], ['failed:output.invalid'], ['failed:run.interrupted'], ['running', 500], ['running', 404]]) {
            await fresh();
            ai.st.make = make; ai.st.poll = poll;
            const r = await ask();
            assert.strictEqual(r.json().code, 'stage_art.make_unsure', `${make}: ${r.text}`);
            assert.deepStrictEqual((await rows()).map((x) => x.state), ['settled'], make);
            assert.strictEqual(await spent(), 4 * NANO / 100, make);
        }
        ai.st.make = 'ok'; ai.st.poll = undefined;
    });

    await check('a make run AI refused before any model was asked gives the price back and says why', async () => {
        for (const [code, out] of [['image.daily_cap', 'daily_cap'], ['choice.cost_ceiling', 'make_failed'], ['image.price_required', 'price_required']]) {
            await fresh();
            ai.st.make = `failed:${code}`;
            const r = await ask();
            assert.strictEqual(r.json().code, `stage_art.${out}`, `${code}: ${r.text}`);
            assert.deepStrictEqual((await rows()).map((x) => x.state), ['released'], code);
            assert.strictEqual(await spent(), 0, code);
        }
        ai.st.make = 'ok';
    });

    await check('a paid make that brings back no usable picture keeps its price counted and never says nothing was spent', async () => {
        await fresh();
        ai.st.make = 'empty';
        const r = await ask();
        assert.strictEqual(r.json().code, 'stage_art.make_unsure', r.text);
        assert.ok(!/Nothing was spent/.test(r.text), r.text);
        assert.deepStrictEqual(await rows(), [{ state: 'settled', reserved: String(4 * NANO / 100), charged: String(3 * NANO / 100) }]);
        assert.strictEqual(await spent(), 3 * NANO / 100);
        // Measured at 0 by AI, nothing was spent, and the editor may say so.
        await fresh();
        ai.st.cost = 0;
        assert.strictEqual((await ask()).json().code, 'stage_art.make_failed');
        assert.strictEqual(await spent(), 0);
        ai.st.cost = 0.03; ai.st.make = 'ok';
    });

    await check('AI not answering keeps the price counted, since the picture may have been made', async () => {
        await fresh();
        ai.st.make = 'drop';
        const r = await ask();
        assert.strictEqual(r.json().code, 'stage_art.make_unsure', r.text);
        assert.strictEqual(await spent(), 4 * NANO / 100);
        ai.st.make = 'ok';
    });

    await check('a quote for another model, with no price, or over the budget: nothing reserved, nothing made', async () => {
        for (const [quote, code] of [[{ model: 'openai/gpt-image-2', price: 0.01 }, 'stale_model'], [{ model: MODEL, price: null }, 'price_required'],
            [{ model: MODEL, price: 0.2 }, 'over_budget'], [{ refuse: { status: 402, code: 'image.price_required' } }, 'price_required'],
            [{ refuse: { status: 429, code: 'image.daily_cap' } }, 'daily_cap'],
            // As AI really answers them: the dry run is a run, and its step refusal is that run failing.
            [{ failRun: 'image.daily_cap' }, 'daily_cap'], [{ failRun: 'image.price_required' }, 'price_required'],
            [{ failRun: 'image.make_unconfigured' }, 'ai_off']]) {
            await fresh();
            ai.st.quote = quote;
            const r = await ask();
            assert.strictEqual(r.json().code, `stage_art.${code}`, `${JSON.stringify(quote)}: ${r.text}`);
            assert.ok(r.json().reason);
            assert.strictEqual(ai.st.calls.length, 1, 'only the free quote was asked for');
            assert.deepStrictEqual(await rows(), []);
            assert.strictEqual(await spent(), 0);
        }
    });

    await t.close();
    await ai.close();
    console.log(failed.length ? `\n${failed.length} failed` : '\nall passed');
    process.exit(failed.length ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
