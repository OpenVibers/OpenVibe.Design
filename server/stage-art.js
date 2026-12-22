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
 * status() says whether art can be made now and, when not, why in one plain line. reserve(price) is the
 * budget: it sets the price aside in design_stage_art_spend only while the day's total stays within the cap
 * (one conditional upsert, so two at once cannot both pass), and refuses a price it is not told. refund()
 * gives back a reservation whose picture was never made. Nothing here calls a model.
 */
const { createConfigStore } = require('openvibe-shared/config');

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
};

const no = (code) => ({ available: false, ok: false, code, reason: REASONS[code] });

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
        };
    };
    const spentOn = async (d) => Number(await db.value('SELECT spent_nano_usd FROM design_stage_art_spend WHERE day = $1', [d])) || 0;

    /** → { available: true, model, left_nano_usd } or { available: false, code, reason }. Never throws. */
    async function status() {
        const s = settings();
        if (!s.enabled) return no('off');
        if (!s.model) return no('no_model');
        if (!s.budget) return no('no_budget');
        try {
            const left = s.budget - await spentOn(day());
            return left > 0 ? { available: true, model: s.model, left_nano_usd: left } : no('budget_spent');
        } catch (err) {
            log.warn('[OpenVibe.Design] Stage art spend read failed:', (err && err.message) || err);
            return no('unavailable');
        }
    }

    /** Set a picture's price aside: → { ok: true, day, nano_usd, model } or { ok: false, code, reason }. */
    async function reserve(priceNano) {
        const open = await status();
        if (!open.available) return open;
        const price = Number(priceNano);
        if (priceNano == null || priceNano === '' || !Number.isInteger(price) || price < 0) return no('price_required');
        const { budget } = settings();
        if (price > budget) return no('over_budget');
        const d = day();
        const row = await db.maybe(`INSERT INTO design_stage_art_spend (day, spent_nano_usd, updated_at) VALUES ($1, $2, now())
            ON CONFLICT (day) DO UPDATE SET spent_nano_usd = design_stage_art_spend.spent_nano_usd + EXCLUDED.spent_nano_usd, updated_at = now()
            WHERE design_stage_art_spend.spent_nano_usd + EXCLUDED.spent_nano_usd <= $3
            RETURNING spent_nano_usd`, [d, price, budget]);
        if (!row) return no('over_budget');
        return { ok: true, day: d, nano_usd: price, model: open.model };
    }

    /** Give back a reservation whose picture was not made (or cost less). */
    async function refund({ day: d, nano_usd: nano } = {}) {
        const n = Number(nano);
        if (!d || !Number.isInteger(n) || n <= 0) return;
        await db.exec('UPDATE design_stage_art_spend SET spent_nano_usd = GREATEST(0, spent_nano_usd - $2), updated_at = now() WHERE day = $1', [d, n]);
    }

    return { namespace: NAMESPACE, schema: SCHEMA, ready, get store() { return store; }, status, reserve, refund };
}

/** GET /api/v1/stage-art: whether Stage art can be made now, for the Stage editor. No model, budget or spend in it. */
function stageArtRoute(ctx) {
    return async (_req, res) => {
        const out = ctx.stageArt ? await ctx.stageArt.status() : no('off');
        res.set('Cache-Control', 'no-store');
        res.json(out.available ? { available: true } : { available: false, code: out.code, reason: out.reason });
    };
}

module.exports = { NAMESPACE, SCHEMA, REASONS, createStageArt, stageArtRoute };
