'use strict';

/**
 * Generated Stage art: the owner's gate in front of any picture a model would draw for a Stage game
 * (stage-system.md: optional generated game assets need their own owner switch, an approved model and a budget,
 * and a plain "off" when they cannot run).
 *
 * The namespace `design.stage_art` holds three settings, all off by default:
 *   enabled                the owner switch (a danger change: a fresh sign-in)
 *   model                  the one image model the owner approved, as `provider/model`; empty approves none
 *   daily_budget_nano_usd  what all Stage art may cost in one UTC day; 0 is no budget
 *
 * status() says whether art can be made now and, when not, why in one plain line; when it can, it names the
 * approved model and the UTC day a picture is priced for. reserve({ model, day, nano_usd }) is the budget: it sets
 * that priced offer aside as one reservation (design_stage_art_reservation) and adds it to the day's total
 * (design_stage_art_spend) only while the total stays within the cap (one conditional statement, so two at once
 * cannot both pass), only for the owner's current settings, model and day, and never for a price it is not told:
 * a missing or malformed price is refused, a measured 0 is a price. settle(reservation, nano_usd) records what the
 * picture cost and release(reservation) gives back one that was never made, each exactly once per reservation.
 * makePicture() is the only path to a model: AI's free quote, the reservation, the make, then settle or release.
 */
const crypto = require('crypto');
const { createConfigStore } = require('openvibe-shared/config');
const { http } = require('openvibe-contracts');

const NAMESPACE = 'design.stage_art';
const GROUP = 'Stage art';
const MODEL = /^[a-z0-9][a-z0-9._-]*\/[A-Za-z0-9][A-Za-z0-9._:-]*$/;
const MAX_BUDGET_NANO = 100 * 1_000_000_000;   // $100 a day at most

const SCHEMA = Object.freeze({
    $schema: 'https://json-schema.org/draft/2020-12/schema',
    title: 'Stage art',
    description: 'Pictures an image model draws for Stage games. Off until the owner turns it on, approves one model and sets a daily budget.',
    type: 'object',
    additionalProperties: false,
    properties: {
        enabled: {
            type: 'boolean', default: false, title: 'Make Stage art', 'x-group': GROUP, 'x-danger': true,
            description: 'Lets Design ask the approved image model for Stage game pictures. Off by default; with it off no picture is made and no money is spent.',
        },
        model: {
            type: 'string', default: '', maxLength: 120, pattern: `^(?:|${MODEL.source.slice(1, -1)})$`, title: 'Approved image model', 'x-group': GROUP,
            description: 'The one image model Stage art may use, as provider/model (for example openai/gpt-image-1). Empty approves none, and art stays off.',
        },
        daily_budget_nano_usd: {
            type: 'integer', default: 0, minimum: 0, maximum: MAX_BUDGET_NANO, title: 'Daily budget', 'x-group': GROUP, 'x-unit': 'nano_usd',
            description: 'The most all Stage art may cost in one UTC day. 0 means no budget, and art stays off; a picture that would pass it is refused.',
        },
    },
});

const REASONS = {
    off: 'Generated Stage art is off.',
    no_model: 'No image model is approved for Stage art.',
    no_budget: 'Stage art has no budget.',
    budget_spent: 'Today\u2019s Stage art budget is spent.',
    unavailable: 'Stage art cannot be checked right now.',
    price_required: 'The picture has no price, so it cannot be counted against the budget.',
    over_budget: 'That picture would pass today\u2019s Stage art budget.',
    stale_model: 'The picture was priced for a model that is not the approved one now.',
    stale_day: 'The picture was priced for another day.',
    stale_settings: 'The Stage art settings changed while the picture was being set aside.',
    unknown_reservation: 'There is no such Stage art reservation.',
    sign_in: 'Sign in to make Stage art.',
    prompt_required: 'Say what the picture should show.',
    no_ai: 'Stage art needs OpenVibe.AI, which is not set up here.',
    ai_off: 'OpenVibe.AI has no image model set up for pictures.',
    daily_cap: 'You have made all the pictures allowed today. Try again tomorrow.',
    quote_failed: 'The picture could not be priced just now. Nothing was spent.',
    make_failed: 'The picture could not be made. Nothing was spent.',
    make_unsure: 'The picture did not come back. Its price stays counted in case it was made.',
};

const no = (code) => ({ available: false, ok: false, code, reason: REASONS[code] });

// A price is a measured whole number of nano-USD, 0 included. Anything else (a string, false, [], null, NaN, a
// fraction, a negative or an unsafe integer) is no price at all, never 0.
const isPrice = (v) => typeof v === 'number' && Number.isSafeInteger(v) && v >= 0;
const reservationId = () => `sar_${crypto.randomBytes(16).toString('hex')}`;

function createStageArt({ db, env = process.env, log = console, now = () => Date.now() } = {}) {
    let store = null;
    const ready = createConfigStore({ db, service: 'design', namespace: NAMESPACE, schema: SCHEMA, classify: () => 'internal', env, log })
        .then((s) => { store = s; return s; });

    const day = () => new Date(now()).toISOString().slice(0, 10);
    const settings = () => {
        const v = (store && store.get()) || {};
        const budget = Number(v.daily_budget_nano_usd);
        return {
            enabled: v.enabled === true,
            model: typeof v.model === 'string' && MODEL.test(v.model) ? v.model : '',
            budget: Number.isInteger(budget) && budget > 0 ? Math.min(budget, MAX_BUDGET_NANO) : 0,
            revision: store ? store.revision() : null,
        };
    };
    const gate = (s) => (!s.enabled ? no('off') : !s.model ? no('no_model') : !s.budget ? no('no_budget') : null);
    // The owner's settings as they are in the database now (another process may have changed them), not as cached.
    const fresh = async () => { if (!store) throw new Error('Stage art settings are not loaded'); await store.reload(); return settings(); };
    const spentOn = async (d) => Number(await db.value('SELECT spent_nano_usd FROM design_stage_art_spend WHERE day = $1', [d])) || 0;

    /**
     * → { available: true, model, day, left_nano_usd } or { available: false, code, reason }. Never throws. A picture
     * is priced for this model and day, and reserve() takes that offer back only while both are still current.
     */
    async function status() {
        const s = settings();
        const shut = gate(s);
        if (shut) return shut;
        const d = day();
        try {
            const left = s.budget - await spentOn(d);
            return left > 0 ? { available: true, model: s.model, day: d, left_nano_usd: left } : no('budget_spent');
        } catch (err) {
            log.warn('[OpenVibe.Design] Stage art spend read failed:', (err && err.message) || err);
            return no('unavailable');
        }
    }

    /**
     * Settle one reservation exactly once: `charged` is what the picture cost (a measured price, 0 included), or null
     * when it was never made. Only a reservation still open changes, and its row and the day's total change in the
     * same statement, so a second settle or release of the same reservation changes nothing and never touches another.
     */
    async function close(reservation, charged) {
        const id = typeof reservation === 'string' ? reservation : reservation && reservation.id;
        if (typeof id !== 'string' || !id) return no('unknown_reservation');
        const state = charged === null ? 'released' : 'settled';
        const row = await db.maybe(`WITH r AS (
                UPDATE design_stage_art_reservation SET state = $2, charged_nano_usd = $3, settled_at = now()
                WHERE id = $1 AND state = 'reserved'
                RETURNING day, reserved_nano_usd, COALESCE(charged_nano_usd, 0) AS charged
            ), sp AS (
                UPDATE design_stage_art_spend SET spent_nano_usd = design_stage_art_spend.spent_nano_usd - r.reserved_nano_usd + r.charged, updated_at = now()
                FROM r WHERE design_stage_art_spend.day = r.day
                RETURNING design_stage_art_spend.day
            )
            SELECT r.day::text AS day, r.reserved_nano_usd::text AS reserved, r.charged::text AS charged FROM r`, [id, state, charged]);
        if (row) return { ok: true, id, state, changed: true, day: row.day, nano_usd: Number(row.reserved), charged_nano_usd: Number(row.charged) };
        const was = await db.maybe(`SELECT state, day::text AS day, reserved_nano_usd::text AS reserved, charged_nano_usd::text AS charged
            FROM design_stage_art_reservation WHERE id = $1`, [id]);
        if (!was) return no('unknown_reservation');
        return { ok: true, id, state: was.state, changed: false, day: was.day, nano_usd: Number(was.reserved), charged_nano_usd: was.charged == null ? null : Number(was.charged) };
    }

    /** The picture was never made: give its whole price back. Idempotent per reservation. */
    const release = (reservation) => close(reservation, null);

    /**
     * The picture was made and cost `nano_usd` (measured; 0 is a price, a missing one is refused). What it did not use
     * goes back; a cost above the reservation counts in full, so the day's total is what was spent. Idempotent per reservation.
     */
    async function settle(reservation, nano_usd) {
        if (!isPrice(nano_usd)) return no('price_required');
        return close(reservation, nano_usd);
    }

    /**
     * Set a priced picture aside: `offer` is { model, day, nano_usd }, the model and day status() gave and the price
     * that model quoted for it. → { ok: true, id, day, nano_usd, model } or { ok: false, code, reason }.
     * It lands only for the owner's current settings (re-read from the database), the approved model the offer was
     * priced for and today's date; if any of them changed by the time the reservation is in, it is released again.
     */
    async function reserve(offer) {
        let s;
        try { s = await fresh(); } catch (err) {
            log.warn('[OpenVibe.Design] Stage art settings reload failed:', (err && err.message) || err);
            return no('unavailable');
        }
        const shut = gate(s);
        if (shut) return shut;
        const o = offer && typeof offer === 'object' ? offer : {};
        if (!isPrice(o.nano_usd)) return no('price_required');
        if (o.model !== s.model) return no('stale_model');
        const d = day();
        if (o.day !== d) return no('stale_day');
        const price = o.nano_usd;
        if (price > s.budget) return no('over_budget');
        const id = reservationId();
        const row = await db.maybe(`WITH sp AS (
                INSERT INTO design_stage_art_spend (day, spent_nano_usd, updated_at) VALUES ($2, $4, now())
                ON CONFLICT (day) DO UPDATE SET spent_nano_usd = design_stage_art_spend.spent_nano_usd + EXCLUDED.spent_nano_usd, updated_at = now()
                WHERE design_stage_art_spend.spent_nano_usd + EXCLUDED.spent_nano_usd <= $5
                RETURNING day
            )
            INSERT INTO design_stage_art_reservation (id, day, model, reserved_nano_usd)
            SELECT $1, sp.day, $3, $4 FROM sp RETURNING id`, [id, d, s.model, price, s.budget]);
        if (!row) return no('over_budget');
        // The settings and the date were checked before the reservation went in; check them again now that it is in.
        // A change in between (switched off, another model, another budget, midnight) gives the price straight back.
        let after = null;
        try { after = await fresh(); } catch (err) {
            log.warn('[OpenVibe.Design] Stage art settings reload failed:', (err && err.message) || err);
        }
        const code = !after ? 'unavailable'
            : after.revision !== s.revision ? 'stale_settings'
                : day() !== d ? 'stale_day' : null;
        if (code) {
            await release(id);
            return no(code);
        }
        return { ok: true, id, day: d, nano_usd: price, model: s.model };
    }

    return { namespace: NAMESPACE, schema: SCHEMA, ready, get store() { return store; }, status, reserve, settle, release };
}

const STATUS = { sign_in: 401, prompt_required: 422, daily_cap: 429, no_ai: 503, ai_off: 503, unavailable: 503, quote_failed: 503, make_failed: 502, make_unsure: 504 };
const AI_CODES = { 'image.make_unconfigured': 'ai_off', 'image.price_required': 'price_required', 'image.daily_cap': 'daily_cap' };
// What AI's image.picture make refuses with before it asks any model (OpenVibe.AI server/workflows/pictures.js make()):
// a run that failed with one of these spent nothing. A run that failed with anything else may have paid the model
// (media.upload_refused is "the image was made but no picture reached Media"), so it is not proof of no charge.
const BEFORE_MODEL = new Set(['input.invalid', 'image.sign_in', 'image.make_unconfigured', 'image.machine_unavailable', 'image.key_unsupported',
    'ai.needs_key', 'choice.unavailable', 'image.price_required', 'choice.cost_ceiling', 'image.daily_cap', 'route.unavailable']);
// The run's own failure code when AI took it and it failed, else the HTTP answer's code.
const aiCode = (err) => (err && (err.runError || err.code)) || null;
/**
 * Whether a make that threw certainly made nothing, so its price may go back: Design never sent it (no AI set up, no
 * token), AI refused the request itself (a 4xx before any run), or the run failed with a refusal from before the model.
 * Anything else (not reached, timed out, a 5xx, a broken answer, a poll that failed, a run that failed later) may have
 * made and paid for the picture, so its price stays counted.
 */
function nothingMade(err) {
    if (!err || typeof err !== 'object') return false;
    if (err.started) return err.code === 'ai.run_failed' && BEFORE_MODEL.has(err.runError);
    if (err.code === 'ai.not_configured' || err.code === 'ai.token_failed') return true;
    return Number.isInteger(err.status) && err.status >= 400 && err.status < 500;
}
const nanoOf = (usd) => (typeof usd === 'number' && Number.isFinite(usd) && usd >= 0 && usd * 1e9 <= Number.MAX_SAFE_INTEGER ? Math.round(usd * 1e9) : null);

/**
 * One Stage game picture, made within the owner's gate and budget (`stageArt`) through AI's image.picture task (`ai`):
 * AI's free dry run quotes the approved model first, that price is reserved, the picture is made with that model and
 * the quote as its cost ceiling, and the reservation is settled at what AI reports it cost (the rest goes back). A
 * refusal from AI before any model was asked gives the whole price back; when AI may still have made it (not reached
 * in time, a 5xx, a broken poll, a run that failed after the model) or reports no cost, the whole price stays counted. → { ok: true, media } or { ok: false, code, reason }.
 */
async function makePicture({ stageArt, ai, log = console }, { prompt, person }) {
    if (!person) return no('sign_in');
    const text = typeof prompt === 'string' ? prompt.trim().slice(0, 1000) : '';
    if (!text) return no('prompt_required');
    const st = stageArt ? await stageArt.status() : no('off');
    if (!st.available) return st;
    if (!ai || !ai.enabled || typeof ai.picture !== 'function') return no('no_ai');
    const target = { service: 'design', type: 'stage_art', id: st.day };
    const refused = (err, fallback) => {
        const code = AI_CODES[aiCode(err)] || fallback;
        log.warn('[OpenVibe.Design] Stage art', fallback === 'quote_failed' ? 'quote' : 'make', 'failed:', aiCode(err) || (err && err.message) || err);
        return no(code);
    };
    let quote;
    try { quote = await ai.picture({ prompt: text, model: st.model, person, dryRun: true, target }); } catch (err) { return refused(err, 'quote_failed'); }
    const est = quote && quote.estimate;
    if (!est || est.model !== st.model) return no('stale_model');
    const nano = nanoOf(est.price_usd);
    if (nano === null || est.images !== 1) return no('price_required');
    const held = await stageArt.reserve({ model: st.model, day: st.day, nano_usd: nano });
    if (!held.ok) return held;
    let made;
    try {
        made = await ai.picture({ prompt: text, model: held.model, person, maxCostUsd: est.price_usd, target });
    } catch (err) {
        if (!nothingMade(err)) {
            await stageArt.settle(held, held.nano_usd);
            log.warn('[OpenVibe.Design] Stage art make unsure, its price stays counted:', aiCode(err) || (err && err.message) || err);
            return no('make_unsure');
        }
        await stageArt.release(held);
        return refused(err, 'make_failed');
    }
    const charged = nanoOf(made && made.cost_usd);
    await stageArt.settle(held, charged === null ? held.nano_usd : charged);
    // Settled above, so its price counts: the editor hears "Nothing was spent" only when AI measured it at 0.
    if (!made.media.length) return no(charged === 0 ? 'make_failed' : 'make_unsure');
    return { ok: true, media: made.media };
}

/**
 * POST /api/v1/stage-art/picture { prompt }: the signed-in person's Stage editor asks for one picture. A refusal is
 * problem+json `stage_art.<code>` with the plain reason (`reason`) the editor shows; no model or money in either.
 */
function stagePictureRoute(ctx) {
    return async (req, res) => {
        res.set('Cache-Control', 'no-store');
        const v = req.viewer;
        const person = v && v.kind === 'user' && v.subject ? v.subject : null;
        let out;
        try { out = await makePicture(ctx, { prompt: req.body && req.body.prompt, person }); } catch (err) {
            ctx.log.warn('[OpenVibe.Design] Stage art picture failed:', (err && err.message) || err);
            out = no('unavailable');
        }
        if (out.ok) return res.status(201).json({ ok: true, media: out.media });
        return http.sendProblem(res, STATUS[out.code] || 409, `stage_art.${out.code}`, { detail: out.reason, ctx: req.ov, extra: { reason: out.reason } });
    };
}

/** GET /api/v1/stage-art: whether Stage art can be made now, for the Stage editor. No model, budget or spend in it. */
function stageArtRoute(ctx) {
    return async (_req, res) => {
        const out = ctx.stageArt ? await ctx.stageArt.status() : no('off');
        res.set('Cache-Control', 'no-store');
        res.json(out.available ? { available: true } : { available: false, code: out.code, reason: out.reason });
    };
}

module.exports = { NAMESPACE, SCHEMA, REASONS, createStageArt, stageArtRoute, makePicture, stagePictureRoute };
