'use strict';
/**
 * The typefaces and vectors a person makes with the model (plan R1 item 8, Seven Domains §11).
 *
 *   GET  /fonts/make             the typeface maker: describe a face, start from an open one
 *   POST /fonts/make             draw it
 *   GET  /fonts/made/:id         the specimen, the download and the redraw
 *   POST /fonts/made/:id/glyph   redraw one glyph with a note
 *   POST /fonts/made/:id/bold    draw its Bold, at the Regular's heights (plan 289; off unless DESIGN_AI_MAKE_BOLD)
 *
 *   GET  /vectors/make           the vector maker: one drawing from a prompt
 *   POST /vectors/make           draw it
 *   GET  /vectors/made/:id       the drawing, the downloads and the notes
 *   POST /vectors/made/:id/edit  regenerate it, or edit it with a note
 *
 *   The API, for agents and for the pages themselves:
 *   POST /api/v1/typefaces       draw a typeface
 *   GET  /api/v1/typefaces/:id   read it, with whether it is ready for brand and UI text
 *   POST /api/v1/typefaces/:id/glyph  redraw one glyph
 *   POST /api/v1/typefaces/:id/bold   draw its Bold; GET .../bold.woff2 and .../bold.otf are its files
 *   POST /api/v1/vectors         draw a vector
 *   GET  /api/v1/vectors/:id     read it
 *   POST /api/v1/vectors/:id/edit     regenerate it, or edit it with a note
 *
 * Signed in only: a run is charged to the person's own allowance, so there is always a person behind it.
 * The outputs are the person's: nobody else's, and the site does not list them.
 */
const express = require('express');
const { asyncRouter } = require('./router');
const views = require('../views/typefaces');
const { send } = require('../render/layout');
const { writeAllowed } = require('./same-origin');
const readiness = require('../typefaces/readiness');
const { sourceFor, baseSource } = require('../typefaces/source');

/** The plain words a person gets when the model is not there or says no. */
function plainError(err) {
    if (!err) return 'Something went wrong.';
    const status = Number(err.status) || 500;
    const detail = String(err.detail || err.message || '').trim();
    if (status === 503 && err.code === 'typeface.library_unavailable') return detail;
    if (status === 503) return 'OpenVibe.AI is not configured for OpenVibe.Design right now. Try again later.';
    if (status === 429) return detail || 'You have made all the runs you can today. More tomorrow.';
    if (status === 401) return 'Sign in to make this on openvibe.design.';
    if (status === 403) return detail || 'This belongs to somebody else.';
    if (status === 404) return 'Not found.';
    return detail && status < 500 ? detail : 'Something went wrong.';
}

function createTypefaceRoutes(ctx) {
    const { config, ai, aiStore, maker, fonts, s } = ctx;
    const store = aiStore;
    const r = asyncRouter();
    const subjectOf = (req) => (req.viewer && req.viewer.kind === 'user' ? req.viewer.subject : null);
    const page = (res, status, html, viewer, options = {}) => send(res, status, html, { viewer, ...options });

    /** A face of this person's, or a refusal in words. */
    async function own(req, res, id) {
        const owner = subjectOf(req);
        if (!owner) { res.status(401).type('text/plain').send('Sign in to open this on openvibe.design.'); return null; }
        const row = await store.typeface(id, owner);
        if (!row) { res.status(404).type('text/plain').send('Not found.'); return null; }
        return row;
    }

    /** The face compiled from its stored outlines, or null. */
    const compiledOf = (row) => require('../typefaces/compile').compile({
        familyName: row.name, glyphs: row.glyphs, license: row.license, model: row.model, designer: 'Made on OpenVibe.Design',
    }).catch(() => null);

    /**
     * Is it ready for brand and UI text: the checks, with the open face it started from looked up in the catalog as it
     * is now. A catalog that cannot be read is said to be unavailable, not taken for one without the base.
     */
    async function readinessOf(row, compiled) {
        let base = null;
        let catalog = 'read';
        if (row.baseFamily) {
            const all = await fonts.list().catch(() => null);
            if (!Array.isArray(all)) catalog = 'unavailable';
            else {
                const id = row.baseSource && row.baseSource.id;
                base = (id && all.find((f) => f.id === id)) || all.find((f) => f.family === row.baseFamily) || null;
            }
        }
        // With the Bold maker on, the styles check reads the Bold stored beside the Regular (main's #644).
        const bold = maker.boldOn
            ? { drawn: row.boldGlyphs.length > 0, check: row.boldGlyphs.length ? boldCheck.sharesHeights(row.glyphs, row.boldGlyphs) : null }
            : null;
        return readiness.evaluate({ face: row, compiled, base, catalog, bold });
    }

    /**
     * The licence a redrawn face is saved under. A face made before plan 289 may name a base the library does not
     * carry (it is refused, as a new face would be) or carry OFL over a UFL or Apache base (it takes the base's).
     */
    async function redrawLicense(row) {
        if (!row.baseFamily) return row.license;
        return (await baseSource({ fonts, base: row.baseFamily })).license;
    }

    // ── The maker ──
    r.get('/fonts/make', async (req, res) => {
        res.set('Cache-Control', 'private, no-store');
        const owner = subjectOf(req);
        const bases = await fonts.list().catch(() => []);
        const mine = owner ? await store.typefacesOf(owner).catch(() => []) : [];
        return page(res, 200, views.make({ bases, mine, signedIn: Boolean(owner), left: owner ? await maker.left(owner) : 0, perDay: maker.perDay }), req.viewer,
            { cacheControl: 'private, no-store' });
    });

    r.post('/fonts/make', express.urlencoded({ extended: false, limit: '8kb' }), async (req, res) => {
        if (!writeAllowed(req, config)) return res.status(403).type('text/plain').send('Open this form on openvibe.design.');
        const owner = subjectOf(req);
        if (!owner) return res.status(401).type('text/plain').send('Sign in to make a typeface on openvibe.design.');
        try {
            const prompt = String(req.body.prompt || '').trim();
            const baseId = String(req.body.base || '').trim();
            const name = String(req.body.name || '').trim().slice(0, 60);
            if (!prompt) return res.status(422).type('text/plain').send('Describe the typeface you want.');
            // The base must be an open font, the face takes its licence and a name of its own (plan 289).
            const source = await sourceFor({ fonts, base: baseId, name, prompt });
            const id = s.newId('typ');
            const drawn = await maker.drawTypeface({
                owner, prompt,
                baseFamily: source.baseFamily,
                baseNote: source.baseNote,
                name: source.name,
                license: source.license,
            });
            await store.saveTypeface({
                id, owner, name: drawn.name, prompt,
                baseFamily: source.baseFamily,
                baseSource: readiness.baseSourceOf(source.base),
                styleNotes: prompt,
                glyphs: drawn.glyphs,
                metrics: drawn.metrics,
                provider: drawn.provider, model: drawn.model,
                license: drawn.license, state: 'ready',
            });
            return res.redirect(303, '/fonts/made/' + encodeURIComponent(id));
        } catch (err) {
            return res.status(err.status || 500).type('text/plain').send(plainError(err));
        }
    });

    // ── The specimen ──
    r.get('/fonts/made/:id', async (req, res) => {
        res.set('Cache-Control', 'private, no-store');
        const row = await own(req, res, req.params.id);
        if (!row) return undefined;
        const compiled = await compiledOf(row);
        const ready = await readinessOf(row, compiled);
        const small = require('../typefaces/small-sizes').ofCompiled(compiled);
        const boldFiles = maker.boldOn && row.boldGlyphs.length ? await compileBold(row) : null;
        const boldView = maker.boldOn ? { compiled: boldFiles, check: boldCheck.sharesHeights(row.glyphs, row.boldGlyphs) } : null;
        return page(res, 200, views.specimen({ face: row, compiled, chars: maker.CORE, ready, small, bold: boldView }), req.viewer,
            { cacheControl: 'private, no-store' });
    });

    r.post('/fonts/made/:id/glyph', express.urlencoded({ extended: false, limit: '4kb' }), async (req, res) => {
        if (!writeAllowed(req, config)) return res.status(403).type('text/plain').send('Open this form on openvibe.design.');
        const owner = subjectOf(req);
        if (!owner) return res.status(401).type('text/plain').send('Sign in to redraw this on openvibe.design.');
        const row = await store.typeface(req.params.id, owner);
        if (!row) return res.status(404).type('text/plain').send('Not found.');
        try {
            const char = String(req.body.char || '').slice(0, 4);
            const note = String(req.body.note || '').trim().slice(0, 400);
            if (!char || !note) return res.status(422).type('text/plain').send('Say which letter and what to change.');
            // A redrawn letter is drawn from the face's base too: the same check as a new face, before the run.
            const license = await redrawLicense(row);
            const redrawn = await maker.redrawGlyph({ owner, face: row, char, note });
            if (!redrawn) return res.status(502).type('text/plain').send('The model did not draw that letter. Try again.');
            const glyphs = row.glyphs.filter((g) => g.char !== char).concat([redrawn]);
            await store.saveTypeface({
                id: row.id, owner: row.owner, name: row.name, prompt: row.prompt,
                baseFamily: row.baseFamily, styleNotes: row.styleNotes,
                glyphs, metrics: { ...row.metrics, glyphs: glyphs.length },
                provider: row.provider, model: redrawn.model || row.model,
                license, state: 'ready', note: note,
            });
            return res.redirect(303, '/fonts/made/' + encodeURIComponent(row.id));
        } catch (err) {
            return res.status(err.status || 500).type('text/plain').send(plainError(err));
        }
    });

    // ── The API ──
    r.post('/api/v1/typefaces', express.json({ limit: '32kb' }), async (req, res) => {
        const owner = subjectOf(req);
        if (!owner) return res.status(401).json({ error: 'Sign in to make a typeface on openvibe.design.' });
        try {
            const prompt = String((req.body && req.body.prompt) || '').trim();
            if (!prompt) return res.status(422).json({ error: 'Describe the typeface you want.' });
            // A base or a name that is not a string is refused, as the MCP tool refuses it, not quietly dropped.
            const baseFamily = req.body.baseFamily == null ? null : req.body.baseFamily;
            const name = req.body.name == null ? null : req.body.name;
            if (baseFamily !== null && typeof baseFamily !== 'string') return res.status(422).json({ error: 'baseFamily is the name of a font in the open library.' });
            if (name !== null && typeof name !== 'string') return res.status(422).json({ error: 'name is the name of your typeface, as text.' });
            const source = await sourceFor({ fonts, base: baseFamily, name, prompt });
            const drawn = await maker.drawTypeface({ owner, prompt, baseFamily: source.baseFamily, baseNote: source.baseNote, name: source.name, license: source.license });
            const id = s.newId('typ');
            const saved = await store.saveTypeface({
                id, owner, name: drawn.name, prompt, baseFamily: source.baseFamily, baseSource: readiness.baseSourceOf(source.base),
                styleNotes: prompt, glyphs: drawn.glyphs, metrics: drawn.metrics,
                provider: drawn.provider, model: drawn.model, license: drawn.license, state: 'ready',
            });
            return res.status(201).json(saved);
        } catch (err) {
            return res.status(err.status || 500).json({ error: plainError(err) });
        }
    });

    r.get('/api/v1/typefaces/:id', async (req, res) => {
        const owner = subjectOf(req);
        if (!owner) return res.status(401).json({ error: 'Sign in to open this on openvibe.design.' });
        const row = await store.typeface(req.params.id, owner);
        if (!row) return res.status(404).json({ error: 'Not found.' });
        // One compile feeds both: the readiness checks and the look-alike pairs at 14 and 16 px, from the same
        // file the downloads are compiled to.
        const compiled = await compiledOf(row);
        return res.json({
            ...row,
            readiness: await readinessOf(row, compiled),
            smallSizes: require('../typefaces/small-sizes').ofCompiled(compiled),
        });
    });

    // The font files. They are compiled from the stored outlines on the way out, so a redrawn letter
    // is in the next download without anything being rebuilt by hand.
    for (const [ext, type] of [['woff2', 'font/woff2'], ['otf', 'font/otf']]) {
        r.get('/api/v1/typefaces/:id/font.' + ext, async (req, res) => {
            const row = await own(req, res, req.params.id);
            if (!row) return undefined;
            const compiled = await require('../typefaces/compile').compile({
                familyName: row.name, glyphs: row.glyphs, license: row.license, model: row.model, designer: 'Made on OpenVibe.Design',
            }).catch(() => null);
            if (!compiled || !compiled.ok) return res.status(502).type('text/plain').send('The font could not be compiled.');
            const file = ext === 'woff2' ? compiled.woff2 : compiled.otf;
            return res.set('Cache-Control', 'private, no-store')
                .set('Content-Disposition', 'attachment; filename="' + row.name.replace(/[^A-Za-z0-9 .'-]/g, '') + '.' + ext + '"')
                .type(type).send(file);
        });
    }

    r.post('/api/v1/typefaces/:id/glyph', express.json({ limit: '8kb' }), async (req, res) => {
        const owner = subjectOf(req);
        if (!owner) return res.status(401).json({ error: 'Sign in to redraw this on openvibe.design.' });
        const row = await store.typeface(req.params.id, owner);
        if (!row) return res.status(404).json({ error: 'Not found.' });
        try {
            const char = String((req.body && req.body.char) || '').slice(0, 4);
            const note = String((req.body && req.body.note) || '').trim().slice(0, 400);
            if (!char || !note) return res.status(422).json({ error: 'Say which letter and what to change.' });
            const license = await redrawLicense(row);
            const redrawn = await maker.redrawGlyph({ owner, face: row, char, note });
            if (!redrawn) return res.status(502).json({ error: 'The model did not draw that letter. Try again.' });
            const glyphs = row.glyphs.filter((g) => g.char !== char).concat([redrawn]);
            const saved = await store.saveTypeface({
                id: row.id, owner: row.owner, name: row.name, prompt: row.prompt,
                baseFamily: row.baseFamily, styleNotes: row.styleNotes, glyphs,
                metrics: { ...row.metrics, glyphs: glyphs.length },
                provider: row.provider, model: redrawn.model || row.model, license, state: 'ready', note,
            });
            return res.json(saved);
        } catch (err) {
            return res.status(err.status || 500).json({ error: plainError(err) });
        }
    });

    // ── The Bold (plan 289) ──
    // Off unless the owner turns DESIGN_AI_MAKE_BOLD on: until then these are not here at all.
    r.post('/fonts/made/:id/bold', express.urlencoded({ extended: false, limit: '1kb' }), async (req, res) => {
        if (!maker.boldOn) return res.status(404).type('text/plain').send('Not found.');
        if (!writeAllowed(req, config)) return res.status(403).type('text/plain').send('Open this form on openvibe.design.');
        const row = await own(req, res, req.params.id);
        if (!row) return undefined;
        const owner = subjectOf(req);
        try {
            // The Bold is drawn from the face's base, as a redrawn letter is: the same check, before the run, and the
            // family (its Regular and its Bold) takes the base's licence.
            const license = await redrawLicense(row);
            const drawn = await maker.drawBold({ owner, face: row });
            // The face may have been deleted while the model drew: then there is nothing to show it on.
            const saved = await store.saveBold({ id: row.id, owner, glyphs: drawn.glyphs, model: drawn.model, license });
            if (!saved) return res.status(404).type('text/plain').send('Not found.');
            return res.redirect(303, '/fonts/made/' + encodeURIComponent(row.id) + '#bold');
        } catch (err) {
            return res.status(err.status || 500).type('text/plain').send(plainError(err));
        }
    });

    r.post('/api/v1/typefaces/:id/bold', express.json({ limit: '1kb' }), async (req, res) => {
        if (!maker.boldOn) return res.status(404).json({ error: 'Not found.' });
        // It needs no body, so a plain cross-origin post could start it with the session cookie: the same Origin check
        // as the form (a Bearer caller is not a cookie write and passes).
        if (!writeAllowed(req, config)) return res.status(403).json({ error: 'Open this on openvibe.design.' });
        const owner = subjectOf(req);
        if (!owner) return res.status(401).json({ error: 'Sign in to draw a Bold on openvibe.design.' });
        const row = await store.typeface(req.params.id, owner);
        if (!row) return res.status(404).json({ error: 'Not found.' });
        try {
            const license = await redrawLicense(row);
            const drawn = await maker.drawBold({ owner, face: row });
            const saved = await store.saveBold({ id: row.id, owner, glyphs: drawn.glyphs, model: drawn.model, license });
            if (!saved) return res.status(404).json({ error: 'Not found.' });
            // The check is of what is stored now: the Regular may have been redrawn while the Bold was drawn.
            return res.json({ ...saved, bold: boldCheck.sharesHeights(saved.glyphs, saved.boldGlyphs), runs: drawn.runs });
        } catch (err) {
            return res.status(err.status || 500).json({ error: plainError(err) });
        }
    });

    for (const [ext, type] of [['woff2', 'font/woff2'], ['otf', 'font/otf']]) {
        r.get('/api/v1/typefaces/:id/bold.' + ext, async (req, res) => {
            if (!maker.boldOn) return res.status(404).type('text/plain').send('Not found.');
            const row = await own(req, res, req.params.id);
            if (!row) return undefined;
            if (!row.boldGlyphs.length) return res.status(404).type('text/plain').send('This typeface has no Bold yet.');
            const compiled = await compileBold(row);
            if (!compiled || !compiled.ok) return res.status(502).type('text/plain').send('The font could not be compiled.');
            return res.set('Cache-Control', 'private, no-store')
                .set('Content-Disposition', 'attachment; filename="' + row.name.replace(/[^A-Za-z0-9 .'-]/g, '') + ' Bold.' + ext + '"')
                .type(type).send(ext === 'woff2' ? compiled.woff2 : compiled.otf);
        });
    }

    return r;
}

/** The Bold's files: the same family, style Bold, weight 700, compiled from its own outlines. */
function compileBold(row) {
    return require('../typefaces/compile').compile({
        familyName: row.name, styleName: 'Bold', weightClass: 700, glyphs: row.boldGlyphs, license: row.license,
        model: row.boldModel || row.model, designer: 'Made on OpenVibe.Design',
    }).catch(() => null);
}
const boldCheck = require('../typefaces/bold');

/** The kinds of drawing the maker makes; 'item' (2026-11-16) is an item icon in the house item style. */
const VECTOR_KINDS = ['icon', 'illustration', 'pattern', 'item'];
const itemStyle = require('../vectors/item-style');

/**
 * The model the person chose: { provider, model }, or a model id with its provider in its own field (model ids carry
 * slashes of their own: openai/gpt-5); null for the maker's default.
 */
function chosenModel(model, provider = null) {
    if (!model) return null;
    if (typeof model === 'object') return model.model ? { provider: model.provider ? String(model.provider).slice(0, 80) : null, model: String(model.model).slice(0, 160) } : null;
    const m = String(model).trim().slice(0, 240);
    if (!m || m === 'default') return null;
    // The maker's picker sends both in one value: provider::model.
    const at = m.indexOf('::');
    if (at > 0) return { provider: m.slice(0, at).slice(0, 80), model: m.slice(at + 2).slice(0, 160) || null };
    return { provider: provider ? String(provider).trim().slice(0, 80) || null : null, model: m.slice(0, 160) };
}

/**
 * What a form or an API call asks to draw → { prompt, kind, prefer } or { error }. An item's details come as fields
 * (name or prompt, description, rarity, type, hint), or as `item` in the API, and ride on its prompt's first line.
 */
function drawingAsked(body = {}) {
    const kind = VECTOR_KINDS.includes(body.kind) ? body.kind : 'icon';
    const prefer = chosenModel(body.model, body.provider);
    if (kind === 'item') {
        const it = body.item && typeof body.item === 'object' ? body.item : body;
        const name = String(it.name || it.prompt || body.prompt || '').trim();
        if (!name) return { error: 'Name the item you want drawn.' };
        return { kind, prefer, prompt: itemStyle.itemPrompt({ name, description: it.description, rarity: it.rarity, type: it.type, hint: it.hint }) };
    }
    const prompt = String(body.prompt || '').trim();
    if (!prompt) return { error: 'Describe the drawing you want.' };
    return { kind, prefer, prompt };
}

function createVectorRoutes(ctx) {
    const { config, ai, aiStore, maker, s, sharing } = ctx;
    const store = aiStore;
    const r = asyncRouter();
    const subjectOf = (req) => (req.viewer && req.viewer.kind === 'user' ? req.viewer.subject : null);
    const page = (res, status, html, viewer, options = {}) => send(res, status, html, { viewer, ...options });

    async function own(req, res, id) {
        const owner = subjectOf(req);
        if (!owner) { res.status(401).type('text/plain').send('Sign in to open this on openvibe.design.'); return null; }
        const row = await store.vector(id, owner);
        if (!row) { res.status(404).type('text/plain').send('Not found.'); return null; }
        return row;
    }

    // The models AI offers for drawing, for the maker's picker: read once every five minutes, never in the way of the page.
    let offered = { at: 0, list: [] };
    async function models() {
        if (Date.now() - offered.at < 300000) return offered.list;
        const list = ai && typeof ai.offeredModels === 'function' ? await ai.offeredModels().catch(() => []) : [];
        offered = { at: Date.now(), list: (list || []).filter((m) => m && m.model).slice(0, 24) };
        return offered.list;
    }

    r.get('/vectors/make', async (req, res) => {
        res.set('Cache-Control', 'private, no-store');
        const owner = subjectOf(req);
        const mine = owner ? await store.vectorsOf(owner).catch(() => []) : [];
        const kind = VECTOR_KINDS.includes(req.query.kind) ? req.query.kind : 'icon';
        return page(res, 200, views.vectorMake({ mine, signedIn: Boolean(owner), left: owner ? await maker.left(owner) : 0, perDay: maker.perDay,
            kind, models: owner ? await models() : [], rarities: itemStyle.RARITIES, types: itemStyle.TYPES }), req.viewer,
            { cacheControl: 'private, no-store' });
    });

    r.post('/vectors/make', express.urlencoded({ extended: false, limit: '8kb' }), async (req, res) => {
        if (!writeAllowed(req, config)) return res.status(403).type('text/plain').send('Open this form on openvibe.design.');
        const owner = subjectOf(req);
        if (!owner) return res.status(401).type('text/plain').send('Sign in to make a vector on openvibe.design.');
        try {
            const asked = drawingAsked(req.body || {});
            if (asked.error) return res.status(422).type('text/plain').send(asked.error);
            const { prompt, kind, prefer } = asked;
            const drawn = await maker.drawVector({ owner, prompt, kind, prefer });
            const id = s.newId('vec');
            await store.saveVector({ id, owner, prompt, kind, svg: drawn.svg, provider: drawn.provider, model: drawn.model, license: drawn.license, state: 'drawn' });
            return res.redirect(303, '/vectors/made/' + encodeURIComponent(id));
        } catch (err) {
            return res.status(err.status || 500).type('text/plain').send(plainError(err));
        }
    });

    // The drawing itself, as a file. These come before the page, so /vectors/made/<id>.svg is the file
    // and not a drawing called "<id>.svg".
    r.get('/vectors/made/:id.svg', async (req, res) => {
        const row = await own(req, res, req.params.id);
        if (!row) return undefined;
        // A saved drawing opened on its own is a document: no script, no fetches, whatever the sanitiser missed.
        return res.set('Cache-Control', 'private, no-store').set('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'; sandbox")
            .set('X-Content-Type-Options', 'nosniff').type('image/svg+xml').send(row.svg);
    });
    r.get('/vectors/made/:id.png', async (req, res) => {
        const row = await own(req, res, req.params.id);
        if (!row) return undefined;
        const png = await maker.png(row.svg, Number(req.query.size) || 512).catch(() => null);
        if (!png) return res.status(502).type('text/plain').send('The drawing could not be rendered as a PNG.');
        return res.set('Cache-Control', 'private, no-store').type('image/png').send(png);
    });

    r.get('/vectors/made/:id', async (req, res) => {
        res.set('Cache-Control', 'private, no-store');
        const row = await own(req, res, req.params.id);
        if (!row) return undefined;
        return page(res, 200, views.vector({ vector: row }), req.viewer, { cacheControl: 'private, no-store' });
    });

    r.post('/vectors/made/:id/edit', express.urlencoded({ extended: false, limit: '8kb' }), async (req, res) => {
        if (!writeAllowed(req, config)) return res.status(403).type('text/plain').send('Open this form on openvibe.design.');
        const owner = subjectOf(req);
        if (!owner) return res.status(401).type('text/plain').send('Sign in to change this on openvibe.design.');
        const row = await store.vector(req.params.id, owner);
        if (!row) return res.status(404).type('text/plain').send('Not found.');
        try {
            const note = String(req.body.note || '').trim().slice(0, 400);
            const drawn = await maker.drawVector({ owner, prompt: row.prompt, kind: row.kind, note: note || null, prefer: chosenModel(req.body && req.body.model, req.body && req.body.provider) });
            await store.saveVector({ id: row.id, owner: row.owner, prompt: row.prompt, kind: row.kind, svg: drawn.svg,
                provider: drawn.provider, model: drawn.model, license: row.license, state: 'drawn', note: note || null });
            return res.redirect(303, '/vectors/made/' + encodeURIComponent(row.id));
        } catch (err) {
            return res.status(err.status || 500).type('text/plain').send(plainError(err));
        }
    });

    // ── The API ──
    r.post('/api/v1/vectors', express.json({ limit: '32kb' }), async (req, res) => {
        const owner = subjectOf(req);
        if (!owner) return res.status(401).json({ error: 'Sign in to make a vector on openvibe.design.' });
        try {
            const asked = drawingAsked(req.body || {});
            if (asked.error) return res.status(422).json({ error: asked.error });
            const { prompt, kind, prefer } = asked;
            const drawn = await maker.drawVector({ owner, prompt, kind, prefer });
            const id = s.newId('vec');
            const saved = await store.saveVector({ id, owner, prompt, kind, svg: drawn.svg, provider: drawn.provider, model: drawn.model, license: drawn.license, state: 'drawn' });
            return res.status(201).json(saved);
        } catch (err) {
            return res.status(err.status || 500).json({ error: plainError(err) });
        }
    });

    r.get('/api/v1/vectors/:id', async (req, res) => {
        const owner = subjectOf(req);
        if (!owner) return res.status(401).json({ error: 'Sign in to open this on openvibe.design.' });
        const row = await store.vector(req.params.id, owner);
        if (!row) return res.status(404).json({ error: 'Not found.' });
        // The look-alike pairs at 14 and 16 px, from the same file the downloads are compiled to.
        const compiled = await require('../typefaces/compile').compile({
            familyName: row.name, glyphs: row.glyphs, license: row.license, model: row.model, designer: 'Made on OpenVibe.Design',
        }).catch(() => null);
        return res.json({ ...row, smallSizes: require('../typefaces/small-sizes').ofCompiled(compiled) });
    });

    r.post('/api/v1/vectors/:id/edit', express.json({ limit: '8kb' }), async (req, res) => {
        const owner = subjectOf(req);
        if (!owner) return res.status(401).json({ error: 'Sign in to change this on openvibe.design.' });
        const row = await store.vector(req.params.id, owner);
        if (!row) return res.status(404).json({ error: 'Not found.' });
        try {
            const note = String((req.body && req.body.note) || '').trim().slice(0, 400);
            const drawn = await maker.drawVector({ owner, prompt: row.prompt, kind: row.kind, note: note || null, prefer: chosenModel(req.body && req.body.model, req.body && req.body.provider) });
            const saved = await store.saveVector({ id: row.id, owner: row.owner, prompt: row.prompt, kind: row.kind, svg: drawn.svg,
                provider: drawn.provider, model: drawn.model, license: row.license, state: 'drawn', note: note || null });
            return res.json(saved);
        } catch (err) {
            return res.status(err.status || 500).json({ error: plainError(err) });
        }
    });

    return r;
}

module.exports = { drawingAsked, chosenModel, VECTOR_KINDS, createTypefaceRoutes, createVectorRoutes, plainError };
