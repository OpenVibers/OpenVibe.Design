'use strict';
// Plan 291 (licensed icon search provenance): every reference the glyph drafter finds says what its licence allows
// (credit, commercial use, changes) and whether it may inform an MIT glyph at all; a licence nobody listed is "rights
// unknown", never a broad open one. How the lookup went is kept with the draft, so a search that failed is not read
// as "none found", and results that named no licence are counted as withheld. Drafts made before this show their
// references alone.
//   node test/glyph-reference-rights.test.js
const assert = require('node:assert/strict');
const express = require('express');
const http = require('http');
const { lookupReferences, searchReferences, rightsOf } = require('../server/glyphs/references');
const { createGlyphDrafts } = require('../server/glyphs/drafts');
const { createIconRoutes } = require('../server/http/icons');
const { iconsPage } = require('../server/views/icons');
const { testDb } = require('./helpers/db');

const ok = (body) => ({ ok: true, async json() { return body; } });
const down = { ok: false, status: 503, async json() { return {}; } };
const ref = (name, license) => ({ name, set: 'set', title: `Set: ${name}`, author: 'A', license, url: `https://cdn.test/${name}.svg` });

(async () => {
    // What each licence allows.
    assert.deepEqual(rightsOf('MIT'), { known: true, license: 'MIT', credit: 'required', commercial: 'allowed', changes: 'allowed', informs: true });
    assert.equal(rightsOf('cc0-1.0').credit, 'not required');
    assert.equal(rightsOf('CC0-1.0').informs, true);
    assert.equal(rightsOf('CC-BY-SA-4.0').informs, false, 'a share-alike icon cannot become MIT');
    assert.equal(rightsOf('CC-BY-NC-4.0').commercial, 'not allowed');
    assert.equal(rightsOf('CC-BY-NC-4.0').informs, false);
    assert.deepEqual(rightsOf('Free for personal use'), { known: false, license: 'Free for personal use', credit: 'unknown', commercial: 'unknown', changes: 'unknown', informs: false });
    assert.equal(rightsOf('toString').known, false, 'a prototype name is not a licence');

    // The lookup tells a failed search, an empty one and withheld rights apart.
    {
        const unavailable = await lookupReferences('hot tub', { key: 'ovx', baseUrl: 'https://exchange.test', fetchImpl: async () => down });
        assert.equal(unavailable.status, 'unavailable', 'Exchange and Iconify both down is not "none found"');
        assert.equal(unavailable.fallback, true);
        await assert.rejects(searchReferences('hot tub', { key: '', fetchImpl: async () => down }), /503/, 'the array form still throws');
        const empty = await lookupReferences('hot tub', { key: 'ovx', baseUrl: 'https://exchange.test', fetchImpl: async () => ok({ results: [] }) });
        assert.deepEqual([empty.status, empty.source, empty.withheld], ['empty', 'exchange', 0]);
        const garbled = await lookupReferences('hot tub', { key: 'ovx', baseUrl: 'https://exchange.test', fetchImpl: async () => ok({ error: 'busy' }) });
        assert.deepEqual([garbled.status, garbled.fallback], ['unavailable', true], 'a reply without its list is not an empty result');
        const withheld = await lookupReferences('hot tub', { key: 'ovx', baseUrl: 'https://exchange.test', fetchImpl: async () => ok({ results: [ref('a', null), ref('b', '')] }) });
        assert.deepEqual([withheld.status, withheld.withheld, withheld.references.length], ['withheld', 2, 0]);
        const found = await lookupReferences('hot tub', { key: '', fetchImpl: async () => ok({ icons: ['lucide:tub', 'nolic:tub'], collections: { lucide: { name: 'Lucide', license: { spdx: 'ISC' } } } }) });
        assert.deepEqual([found.status, found.source, found.fallback, found.withheld, found.references.length], ['found', 'iconify', false, 1, 1]);
        const fellBack = await lookupReferences('hot tub', { key: 'ovx', baseUrl: 'https://exchange.test', fetchImpl: async (url) => (new URL(url).hostname === 'exchange.test' ? down : ok({ icons: ['lucide:tub'], collections: { lucide: { name: 'Lucide', license: { spdx: 'ISC' } } } })) });
        assert.deepEqual([fellBack.status, fellBack.source, fellBack.fallback], ['found', 'iconify', true]);
    }

    // The drafter on a migrated database: only references that may become MIT reach the model, and the lookup is kept.
    const tdb = await testDb();
    const db = tdb.db;
    const prompts = [];
    // One drawing model on Exchange: without a model list a way that draws is refused (409) before any model is asked.
    const ai = { enabled: true, async text(args) { prompts.push(args.prompt); return { provider: 'stub', model: 'stub', text: JSON.stringify({ candidates: ['<path d="M5 10h14v8H5z"/>'] }) }; },
        exchangeCatalog: async ({ kind }) => ({ models: kind === 'chat' ? [{ slug: 'stub-draw', name: 'Stub draw', offers: [{ provider: 'stub', model: 'stub' }] }] : [] }) };
    const draftWith = (referenceSearch, name) => createGlyphDrafts({ db, ai, referenceSearch }).draft({ subject: 'usr_1', name, sentence: 'a tub', method: 'write' });
    await draftWith(async () => ({ status: 'found', source: 'exchange', fallback: false, withheld: 1, references: [
        { name: 'open-tub', setName: 'Open', license: 'MIT', preview: 'https://cdn.test/open.svg', source: 'exchange' },
        { name: 'nc-tub', setName: 'NC', license: 'CC-BY-NC-4.0', preview: 'https://cdn.test/nc.svg', source: 'exchange' },
        { name: 'odd-tub', setName: 'Odd', license: 'Custom', preview: 'https://cdn.test/odd.svg', source: 'exchange' },
    ] }), 'tub-found');
    assert.match(prompts[0], /open tub \(Open; MIT\)/);
    assert.doesNotMatch(prompts[0], /nc tub|odd tub/, 'a non-commercial or unknown licence is not named to the model');
    await draftWith(async () => { throw new Error('boom'); }, 'tub-failed');
    await draftWith(async () => [], 'tub-empty');
    // A draft from before this change: no lookup recorded.
    await db.exec("INSERT INTO glyph_drafts (id, subject, name, sentence, svg, provider, model, status, created_at, references_json) VALUES ('gd_old', 'usr_1', 'tub-old', '', '<path d=\"M5 10h14\"/>', 'stub', 'stub', 'draft', now(), $1)",
        [JSON.stringify([{ name: 'sa-tub', setName: 'SA', license: 'CC-BY-SA-4.0', preview: 'https://cdn.test/sa.svg', source: 'iconify' }])]);
    const lookups = Object.fromEntries((await db.many('SELECT name, references_lookup FROM glyph_drafts')).map((r) => [r.name, r.references_lookup]));
    assert.deepEqual(lookups['tub-found'], { status: 'found', source: 'exchange', fallback: false, withheld: 1 });
    assert.equal(lookups['tub-failed'].status, 'unavailable', 'a thrown search is kept as unavailable, not as none');
    assert.equal(lookups['tub-empty'].status, 'empty');
    assert.equal(lookups['tub-old'], null);

    // The review list says it in words, and the API as data.
    const rows = await createGlyphDrafts({ db, ai, referenceSearch: async () => [] }).list({ status: 'draft', limit: 50 });
    const page = iconsPage({ drafts: rows, reviewer: true }).replace(/\s+/g, ' ');
    const line = (name) => { const at = page.indexOf(`/icons/drafts/${rows.find((r) => r.name === name).id}/review`); return page.slice(at, page.indexOf('</li>', at)); };
    assert.match(line('tub-found'), /Open · open-tub · MIT · credit the author/);
    assert.match(line('tub-found'), /NC · nc-tub · CC-BY-NC-4.0 · no commercial use: look only/);
    assert.match(line('tub-found'), /Odd · odd-tub · Custom · rights unknown: look only/);
    assert.match(line('tub-found'), /1 more left out: no licence named\./);
    assert.match(line('tub-failed'), /did not answer, so this was drawn without references/);
    assert.match(line('tub-empty'), /The reference search found none\./);
    assert.match(line('tub-old'), /SA · sa-tub · CC-BY-SA-4.0 · keeps its own licence: look only/);
    assert.match(line('tub-old'), /data-lookup="not_recorded"/);
    assert.doesNotMatch(line('tub-old'), /reference search/);

    await db.exec("UPDATE glyph_drafts SET status = 'approved'");
    const app = express();
    app.use(createIconRoutes({ config: {}, s: { db }, ai: null, glyphDrafts: createGlyphDrafts({ db, ai, referenceSearch: async () => [] }), glyphPrice: {}, referenceSearch: async () => [], log: { warn() {}, log() {} } }));
    const server = await new Promise((resolve) => { const s = http.createServer(app); s.listen(0, '127.0.0.1', () => resolve(s)); });
    try {
        const body = await (await fetch(`http://127.0.0.1:${server.address().port}/api/v1/glyphs/drafts`)).json();
        const by = Object.fromEntries(body.drafts.map((d) => [d.name, d]));
        assert.equal(by['tub-failed'].references_lookup.status, 'unavailable');
        assert.equal(by['tub-old'].references_lookup, null);
        assert.equal(by['tub-old'].references[0].rights.informs, false);
        assert.equal(by['tub-found'].references.find((r) => r.license === 'MIT').rights.credit, 'required');
    } finally { server.close(); }

    // A new draft's own answer (POST /api/v1/glyphs/draft) says the same as the list: each reference's rights, and how
    // the lookup went, so a caller can tell a failed search from an empty one without asking the list again.
    let answer = { status: 'found', source: 'exchange', fallback: false, withheld: 0, references: [
        { name: 'nc-tub', setName: 'NC', license: 'CC-BY-NC-4.0', preview: 'https://cdn.test/nc.svg', source: 'exchange' }] };
    const search = async () => answer;
    const signedIn = express();
    signedIn.use((req, _res, next) => { req.viewer = { kind: 'user', subject: 'usr_2' }; next(); });
    signedIn.use(createIconRoutes({ config: {}, s: { db }, ai, glyphDrafts: createGlyphDrafts({ db, ai, referenceSearch: search }), glyphPrice: {}, referenceSearch: search, log: { warn() {}, log() {} } }));
    const api = await new Promise((resolve) => { const s = http.createServer(signedIn); s.listen(0, '127.0.0.1', () => resolve(s)); });
    try {
        // The person is signed in by their session, so the write must come from this site (same-origin.js): a browser on
        // openvibe.design sends Sec-Fetch-Site: same-origin; without it the draft is refused 403 before anything is drawn.
        const post = async (name) => {
            const res = await fetch(`http://127.0.0.1:${api.address().port}/api/v1/glyphs/draft`, { method: 'POST', headers: { 'content-type': 'application/json', 'sec-fetch-site': 'same-origin' }, body: JSON.stringify({ name, sentence: 'a tub', method: 'write' }) });
            assert.equal(res.status, 201);
            return (await res.json()).kept[0];
        };
        const crossSite = await fetch(`http://127.0.0.1:${api.address().port}/api/v1/glyphs/draft`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: 'tub-api-cross', sentence: 'a tub', method: 'write' }) });
        assert.equal(crossSite.status, 403, 'a session write with no same-origin signal is refused');
        const nc = await post('tub-api-nc');
        assert.deepEqual([nc.references[0].rights.commercial, nc.references[0].rights.informs], ['not allowed', false], 'a new draft names its references\' rights');
        assert.equal(nc.references_lookup.status, 'found');
        answer = { status: 'unavailable', source: null, fallback: true, withheld: 0, references: [] };
        const failed = await post('tub-api-down');
        assert.deepEqual(failed.references, []);
        assert.deepEqual(failed.references_lookup, { status: 'unavailable', source: null, fallback: true, withheld: 0 }, 'a failed search is said in the answer, not shown as none');
    } finally { api.close(); await tdb.close(); }
    console.log('glyph reference rights: licences labelled, only MIT-compatible ones inform a glyph, failed/empty/withheld lookups kept apart');
})().catch((err) => { console.error(err); process.exit(1); });
