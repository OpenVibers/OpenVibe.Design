'use strict';

/**
 * /create as a real adopter of Shared's showcase parts (plan 150): three steps to start, the limits table and short
 * questions with FAQPage data, all in the server's HTML (no script needed). The numbers the page shows are the ones
 * GET /api/create/options answers and the ones designs.create() enforces: a guest gets exactly the designs the page
 * promises, and the next one is refused.
 */
const assert = require('assert');
const { boot, check, done } = require('./helpers/boot');
const { LIMITS } = require('../server/create/limits');
const designView = require('../server/views/design');

const html = '<!doctype html><html><head><style>body{background:#ffffff;color:#222222}</style></head><body><h1>Design</h1></body></html>';
const ai = {
    slotPlan: async () => ({ slots: [{ provider: 'alpha', model: 'one' }, { provider: 'beta', model: 'two' }, { provider: 'gamma', model: 'three' }] }),
    generate: async ({ slot }) => ({ html, provider: slot.provider, model: slot.model, cost_usd: 0.001, ms: 10 }),
};

// The cells of the limits table row that starts with `label`.
function row(page, label) {
    const table = /<section class="sc-sec" id="dv-limits"[\s\S]*?<\/table>/.exec(page);
    assert.ok(table, 'the limits table is in the page');
    const tr = new RegExp(`<tr><th scope="row">${label}</th>([\\s\\S]*?)</tr>`).exec(table[0]);
    assert.ok(tr, `the limits table has a "${label}" row`);
    return [...tr[1].matchAll(/<td>([^<]*)<\/td>/g)].map((m) => m[1]);
}

(async () => {
    const t = await boot({ ai });
    try {
        await check('the options API answers the limits the server enforces, daily designs included', async () => {
            const r = await t.get('/api/create/options');
            assert.equal(r.status, 200, r.text);
            assert.deepEqual(r.json().limits, JSON.parse(JSON.stringify(LIMITS)));
            assert.equal(r.json().takes.max, LIMITS.takes_per_model);
        });

        let page;
        await check('/create shows three steps, the limits and the questions without a script', async () => {
            const r = await t.get('/create');
            assert.equal(r.status, 200);
            page = r.text;
            const steps = /<section class="sc-sec" id="dv-how"[\s\S]*?<\/section>/.exec(page);
            assert.ok(steps, 'the steps section is there');
            assert.equal((steps[0].match(/<li>/g) || []).length, 3, 'three steps to start');
            assert.deepEqual(row(page, 'Designs a day'), [String(LIMITS.designs_per_day.guest), String(LIMITS.designs_per_day.account)]);
            assert.deepEqual(row(page, 'Characters in a prompt'), Array(2).fill(LIMITS.prompt.toLocaleString('en-US')));
            assert.deepEqual(row(page, 'Takes in one run'), Array(2).fill(String(LIMITS.takes_total)));
            assert.match(page, /These are the limits the service enforces, read from <a href="\/api\/create\/options">/);
            assert.match(page, new RegExp(`Creating works without an account \\(${LIMITS.designs_per_day.guest} designs a day`));
        });

        await check('the questions are an accordion with FAQPage data that matches it', async () => {
            const faq = /<section class="sc-sec" id="dv-faq"[\s\S]*?<\/section>/.exec(page);
            assert.ok(faq, 'the questions are there');
            const shown = [...faq[0].matchAll(/<summary>[\s\S]*?<span>([^<]+)<\/span><\/summary>/g)].map((m) => m[1]);
            assert.equal(shown.length, 3);
            const ld = [...page.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)]
                .map((m) => JSON.parse(m[1])).find((x) => x['@type'] === 'FAQPage');
            assert.ok(ld, 'FAQPage data is in the page');
            assert.deepEqual(ld.mainEntity.map((q) => q.name), shown);
            assert.match(ld.mainEntity[0].acceptedAnswer.text, new RegExp(`make ${LIMITS.designs_per_day.guest} designs a day`));
        });

        await check('a guest gets exactly the designs the page promises, and the next is refused', async () => {
            for (let i = 0; i < LIMITS.designs_per_day.guest; i++) {
                const r = await t.get('/api/v1/designs', { json: { prompt: `Guest page ${i}`, kind: 'page' }, origin: 'https://openvibe.design' });
                assert.equal(r.status, 201, r.text);
            }
            const over = await t.get('/api/v1/designs', { json: { prompt: 'One too many', kind: 'page' }, origin: 'https://openvibe.design' });
            assert.equal(over.status, 429, over.text);
            assert.equal(over.json().code, 'design.daily_limit');
        });

        await check('without the options (the catalogue did not answer) the page still shows the enforced numbers', async () => {
            const out = designView.create({ options: null });
            const text = typeof out === 'string' ? out : String(out.html || out.s || out);
            assert.deepEqual(row(text, 'Designs a day'), [String(LIMITS.designs_per_day.guest), String(LIMITS.designs_per_day.account)]);
            assert.deepEqual(row(text, 'Models you pick at once'), Array(2).fill(String(LIMITS.models)));
        });
    } finally { await t.close(); }
    done();
})().catch((err) => { console.error(err); process.exit(1); });
