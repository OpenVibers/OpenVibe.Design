'use strict';
// /components/inputs (plan INPUTS_DESIGN, 2027-01-02): every input of the pinned Shared, live in each state, in the first
// HTML as plain inputs; the maker draws from the same builder the rows are drawn from; a kind the pinned Shared's forms
// docs do not name is not drawn at all; the rule is in the register and the page is found.
const assert = require('node:assert/strict');
const { boot, check, done } = require('./helpers/boot');
const make = require('../public/js/inputs-make');
const { inputsPage, pinnedDocs } = require('../server/views/inputs');
const { RULES } = require('../server/rules/register');

(async () => {
    const t = await boot();
    try {
        await check('every released kind in each of its six states, as plain inputs in the first HTML', async () => {
            const r = await t.get('/components/inputs');
            assert.equal(r.status, 200);
            const kinds = make.released(pinnedDocs().doc);
            assert.ok(kinds.length >= 10, 'select, boxes, switch, radio, slider, file, colour, text and search at least');
            for (const k of kinds) {
                const row = r.text.match(new RegExp(`<section class="in-kind" id="in-k-${k.id}"[\\s\\S]+?</section>`));
                assert.ok(row, `${k.id} has a row`);
                for (const [state] of make.STATES) {
                    const cell = row[0].match(new RegExp(`<div class="in-cell( in-none)?" data-in-state="${state}">([\\s\\S]*?)(?=<div class="in-cell|</div>\\n</section>)`));
                    assert.ok(cell, `${k.id} ${state}`);
                    if (cell[1]) assert.match(cell[2], /<p>[^<]{8,}<\/p>/, `${k.id} ${state}: says why it has no such state, never an empty place`);
                    else assert.match(cell[2], new RegExp(`(id="in-${k.id}-${state}"|name="in-${k.id}-${state}")`), `${k.id} ${state}: a real input`);
                }
            }
            assert.match(r.text, /<input id="in-text-off" name="in-text-off" type="text"[^>]* value="Ada" disabled>/, 'off is the input’s own disabled');
            assert.match(r.text, /<input id="in-text-error"[^>]* required aria-invalid="true" aria-describedby="in-text-error-e">/);
            assert.match(r.text, /<input type="checkbox" role="switch" id="in-switch-filled" name="in-switch-filled" checked>/);
            assert.match(r.text, /<select id="in-multiple-end" name="in-multiple-end" multiple>(\s*<option selected>[^<]+<\/option>){5}/, 'at its end: all chosen');
            assert.match(r.text, /<input id="in-range-end"[^>]* max="100"[^>]* value="100">/, 'a slider at its most');
            assert.match(r.text, /\/shared\/ov-forms\.js/);
            assert.match(r.text, /\/js\/inputs-make\.js[\s\S]*\/js\/inputs-page\.js/, 'the builder before the maker');
        });

        await check('a kind appears when the pinned Shared’s forms docs name it, and not before', async () => {
            const base = make.released('');
            assert.ok(!base.some((k) => k.doc), 'no docs: only what is there since 4.109 and 4.466');
            const withNumber = inputsPage({ doc: 'Every `<input type="number">` has our own − and +', version: '9.9.9' });
            assert.match(withNumber, /id="in-k-number"/);
            assert.match(withNumber, /<input id="in-number-end"[^>]* max="50"[^>]* value="50">/, 'a number at its most');
            assert.doesNotMatch(inputsPage({ doc: '', version: '9.9.9' }), /id="in-k-number"|id="in-k-date"|value="number"/, 'nor in the maker');
            const served = (await t.get('/components/inputs')).text;
            for (const k of make.KINDS) assert.equal(served.includes(`id="in-k-${k.id}"`), !k.doc || pinnedDocs().doc.includes(k.doc), k.id);
        });

        await check('the maker: its first HTML is the live one, and wrong is never also filled in', async () => {
            const html = (await t.get('/components/inputs')).text;
            const live = html.match(/<div class="in-make-live" id="in-m-live" aria-live="polite">([\s\S]*?)<\/div>\n    <div class="ovk-snip">/)[1];
            const code = html.match(/<pre tabindex="0" id="in-m-code"><code>([\s\S]*?)<\/code><\/pre>/)[1];
            assert.equal(code.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&amp;/g, '&'), live);
            for (const k of make.KINDS) {
                const wrong = make.make(k, { filled: true, end: true, invalid: true, required: true });
                if (!k.err || !k.set.includes('invalid')) continue;
                assert.doesNotMatch(wrong, /\schecked|\sselected/, `${k.id}: nothing chosen in an error`);
                if (k.kind === 'field' && k.type !== 'textarea') assert.match(wrong, k.bad ? new RegExp(` value="${k.bad}"`) : /^(?![\s\S]* value=)/, `${k.id}: holds what is wrong`);
                assert.match(wrong, /aria-invalid="true"/);
                assert.ok(wrong.includes(make.esc(k.err)), `${k.id} says what is wrong`);
            }
            for (const id of ['checkbox', 'switch']) {
                const k = make.byId(id);
                for (const end of [true, false]) assert.match(make.make(k, { label: 'Send a receipt', end, filled: true }), /> Send a receipt<\/label>$/, `${id}: my label stays mine, end ${end}`);
                assert.ok(make.make(k, { label: k.title, end: true }).includes(make.esc(k.long)), `${id}: its own title at its end is the long example`);
                assert.ok(make.make(k, { end: true }).includes(make.esc(k.long)), `${id}: no label at its end is the long example`);
            }
            assert.match(make.make(make.byId('text'), { placeholder: '"><script>', label: '<b>' }), /placeholder="&quot;&gt;&lt;script&gt;"[\s\S]*&lt;b&gt;|&lt;b&gt;[\s\S]*placeholder="&quot;&gt;&lt;script&gt;"/, 'what a person types is escaped');
        });

        await check('the rule is in the register, and the page is found', async () => {
            const rule = RULES.find((r) => r.id === 'inputs-are-ours');
            assert.equal(rule.rule, 'Inputs are ours: plain HTML underneath, nothing off by a pixel, a phone and a computer each designed.');
            assert.ok(rule.see.some((s) => s.href === '/components/inputs'));
            assert.match((await t.get('/rules')).text, /id="inputs-are-ours"/);
            assert.ok((await t.get('/forms')).text.includes('href="/components/inputs"'), 'from Forms');
            assert.ok((await t.get('/components/registry')).text.includes('href="/components/inputs"'), 'from the registry');
            assert.ok((await t.get('/sitemap.xml')).text.includes('https://openvibe.design/components/inputs'));
        });
    } finally {
        await done(t);
    }
})();
