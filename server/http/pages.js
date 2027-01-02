'use strict';

/**
 * The pages:
 *   /see, /make, /use       the doors: their pages as cards in order, each from its own lede (views/doors.js)
 *   /                       the theme catalogue's front door
 *   /themes                 the theme editor and gallery (/studio answers 301)
 *   /rules                  the decision register (its Markdown twin /rules.md; data at /api/v1/rules)
 *   /system                 the design system's map
 *   /t/:slug                one public theme
 *   /arena                  the Arena leaderboard and its front door
 *   /arena/new              start a round (the form also posts here, so it works without JavaScript)
 *   /arena/vote             the next blind pair, and the reveal after a vote
 *   /arena/r/:id            one round: every output at 390 px and 1280 px, with cost and time
 *   /developers             the API
 *   /brand                  the OpenVibe mark: its moves, forms, colours, names, files and code
 *   /brand/<file>.svg       the mark's files (server/views/brand.js FILES)
 *
 * Every page is server-rendered. The Arena's model HTML is only ever inside `<iframe sandbox srcdoc>`; the pages
 * themselves never contain it. `me` comes from the session the SSO middleware already resolved.
 */
const express = require('express');
const path = require('path');
const nodeCrypto = require('crypto');
const views = require('../views');
const tokensView = require('../views/tokens');
const lookView = require('../views/look');
const componentsView = require('../views/components');
const componentsListView = require('../views/components-list');
const kitView = require('../views/kit');
const themeTokens = require('../tokens');
const designView = require('../views/design');
const elementPreviewView = require('../views/element-preview');
const elementLib = require('../create/element');
const galleryView = require('../views/gallery');
const { merged: inGalleryOrder } = require('../elements/agents');
const { isStaff } = require('../identity/staff');
const patternsView = require('../views/patterns');
const brandView = require('../views/brand');
const changesView = require('../views/changes');
const motionView = require('../views/motion');
const { baseUrl: layoutBase } = require('../render/layout');
const { asyncRouter } = require('./router');
const { send } = require('../render/layout');
const { ArenaError } = require('../arena/store');
const { writeAllowed, sameOrigin } = require('./same-origin');
const arenaKinds = require('../arena/kinds');
const { LIMITS: CREATE_LIMITS } = require('../create/limits');

// The no-script create form's body: room for the longest prompt the server takes (one UTF-16 unit is at most nine
// bytes once form-encoded, %E2%82%AC) and the few short fields beside it, so the form never refuses a prompt the
// page's limits table allows.
const CREATE_FORM_BYTES = CREATE_LIMITS.prompt * 9 + 4096;

function meOf(viewer) {
    if (!viewer || viewer.kind !== 'user') return { signedIn: false, user: null };
    return {
        signedIn: true,
        user: {
            subject_id: viewer.subject || null,
            username: viewer.username || null,
            display_name: viewer.displayName || null,
            role: viewer.role || 'user',
            avatar_url: viewer.avatarUrl || null,
            profile_color: viewer.profileColor || null,
        },
    };
}

const subjectOf = (req) => (req.viewer && req.viewer.kind === 'user' ? req.viewer.subject : null);
const tokenOf = (req) => (req.viewer && req.viewer.kind === 'user' ? req.viewer.token : null);

function createPageRoutes(ctx) {
    const { config, catalog, arena, log, registry } = ctx;
    const r = asyncRouter();
    const safe = (fn) => Promise.resolve().then(fn).catch((err) => {
        log.warn('[OpenVibe.Design] page catalogue failed:', (err && err.message) || err);
        return null;
    });
    const page = (res, status, html, viewer, options = {}) => send(res, status, html, { viewer, ...options });
    const categories = arena.CATEGORIES;
    const aria = async (viewer) => {
        const subject = viewer && viewer.kind === 'user' ? viewer.subject : null;
        return subject ? await arena.counts(subject).catch(() => null) : null;
    };

    // ── The four doors: the site's whole bar, and where every page says it sits (server/views/doors.js) ──
    r.get('/see', (req, res) => page(res, 200, require('../views/doors').doorPage('see'), req.viewer));
    r.get('/make', (req, res) => page(res, 200, require('../views/doors').doorPage('make'), req.viewer));
    r.get('/use', (req, res) => page(res, 200, require('../views/doors').doorPage('use'), req.viewer));

    // ── Production patterns: one data-backed page and generated native spec per pattern ──
    // ── The OpenVibe mark, and its files ──
    r.get('/brand', (req, res) => page(res, 200, brandView.brandPage({ base: layoutBase() }), req.viewer));
    // A hundred takes on the Loop and the Pair, for feedback (the owner, 2026-11-01). Before /brand/:file.
    // Every prompt the service sends, word for word (the owner, 2026-11-01).
    r.get('/prompts', (req, res) => page(res, 200, require('../views/prompts').promptsPage(), req.viewer));
    r.get('/brand/explore', async (req, res) => {
        // What people picked so far, at the top (a database hiccup leaves the page whole, without it).
        const tally = ctx.picks ? await safe(() => ctx.picks.tally()) : null;
        // The Wildcards are off the vote (the owner, 11-01: "I've changed my mind on them… keep them, they're cool to
        // look at"): ?wild=1 still shows them.
        page(res, 200, require('../views/marks-explore').explorePage({ tally, wild: req.query.wild === '1' }), req.viewer);
    });
    // The whole brand as one versioned family: every file with its revision, size and an address that carries it.
    r.get('/brand/family.json', (req, res) => {
        res.set('Cache-Control', 'public, max-age=300, stale-while-revalidate=300').set('Access-Control-Allow-Origin', '*');
        res.json(require('../brand-family').family({ base: layoutBase() }));
    });
    // The whole family in one ZIP named after its version: that name means these bytes, so it is kept for good. An old
    // version is gone (404 names the current one); /brand/openvibe-brand.zip always leads to the current one.
    r.get('/brand/openvibe-brand.zip', (req, res) => {
        res.set('Cache-Control', 'public, max-age=300').redirect(302, `/brand/${require('../brand-family').family().zip.name}`);
    });
    r.get(/^\/brand\/openvibe-brand-([0-9a-f]{10})\.zip$/, (req, res) => {
        const out = require('../brand-family').zip({ base: layoutBase() });
        res.set('Access-Control-Allow-Origin', '*');
        if (req.params[0] !== out.version) {
            return res.status(404).set('Cache-Control', 'public, max-age=300').type('application/problem+json')
                .json({ type: 'about:blank', title: 'Not the current brand version', status: 404, code: 'brand_version_gone', current: out.name, detail: `The brand is now version ${out.version}: /brand/${out.name}` });
        }
        res.set('Cache-Control', 'public, max-age=31536000, immutable').type('application/zip').attachment(out.name).send(out.bytes);
    });
    r.get('/brand/:file', (req, res) => {
        const svg = brandView.file(req.params.file);
        if (!svg) return page(res, 404, views.notFound(), req.viewer);
        // ?v=<its revision> names these exact bytes, so it may be kept for good; any other address is a day's copy.
        const pinned = req.query.v && req.query.v === require('../brand-family').svgRev(req.params.file);
        res.set('Cache-Control', pinned ? 'public, max-age=31536000, immutable' : 'public, max-age=86400').set('Access-Control-Allow-Origin', '*').type('image/svg+xml').send(svg);
    });
    // ── How OpenVibe moves: the mark's motion and the shared effects kit (plan L45) ──
    r.get('/motion', (req, res) => page(res, 200, motionView.motionPage({ base: layoutBase() }), req.viewer));
    r.get('/native', (req, res) => page(res, 200, require('../views/native').nativePage(), req.viewer));
    r.get('/loading', (req, res) => page(res, 200, require('../views/loading').loadingPage({ base: layoutBase() }), req.viewer));
    r.get('/progress', (req, res) => page(res, 200, require('../views/upload-kit').progressPage(), req.viewer));
    r.get('/uploader', (req, res) => page(res, 200, require('../views/upload-kit').uploaderPage(), req.viewer));
    // ── OpenVibe's own form controls (openvibe-shared ov-forms, 2026-11-03) ──
    r.get('/forms', (req, res) => page(res, 200, require('../views/forms').formsPage({ base: layoutBase() }), req.viewer));
    r.get('/patterns', (req, res) => page(res, 200, patternsView.index(), req.viewer));
    r.get('/patterns/mark/studies', (req, res) => res.sendFile(path.join(__dirname, '../../public/mark-studies.html')));
    r.get('/patterns/:slug', (req, res) => {
        const pattern = patternsView.patterns.find((item) => item.slug === req.params.slug);
        return pattern ? page(res, 200, patternsView.page(pattern), req.viewer) : page(res, 404, views.notFound(), req.viewer);
    });

    r.get('/create', async (req, res) => {
        res.set('Cache-Control', 'private, no-store');
        let links = [];
        try { links = JSON.parse(req.cookies.design_drafts || '[]'); if (!Array.isArray(links)) links = []; } catch { /* empty */ }
        const signedIn = Boolean(subjectOf(req));
        // The page's reads, all at once (11-28: one after another, a slow one held the whole page):
        //   your recent designs; the catalogue's themes for the Look choice (without it the default still works);
        //   what can be made, in which sizes and looks, by which models at what price (the same answer
        //   /api/create/options gives; without it the composer shows the themes and the four ways); and "Research
        //   first": the depths and their price, and your finished dives to attach (a failure leaves the link to
        //   OpenVibe Exchange rather than failing the page).
        const [recent, themes, options, diveOptions, dives] = await Promise.all([
            ctx.designs.recent(subjectOf(req), links),
            catalog.list().then((x) => x.themes, () => []),
            ctx.createOptions ? ctx.createOptions.options({ token: tokenOf(req) }).then((all) => ctx.createOptions.publicOptions(all), () => null) : null,
            ctx.deepDive ? ctx.deepDive.options().catch(() => null) : null,
            signedIn && ctx.deepDive ? ctx.deepDive.list(subjectOf(req), { limit: 8 }).catch(() => []) : [],
        ]);
        return page(res, 200, designView.create({ recent, themes, options, signedIn,
            research: { options: diveOptions, recent: dives.filter((x) => x.status === 'done' || x.status === 'running'), signedIn } }), req.viewer, { cacheControl: 'private, no-store' });
    });
    // The design deep dive's own page (11-15, the owner: it "was supposed to be for openvibe.design", built on
    // Exchange's general deep dive): start one here, then follow it live at /research/:id.
    const diveHome = async (req, res, status = 200, { question = '', error = null } = {}) => {
        const signedIn = Boolean(subjectOf(req));
        const options = ctx.deepDive ? await ctx.deepDive.options().catch(() => null) : null;
        const recent = signedIn && ctx.deepDive ? await ctx.deepDive.list(subjectOf(req), { limit: 12 }).catch(() => []) : [];
        return page(res, status, require('../views/deepdive').deepDivePage({ options, recent, signedIn, question, error }), req.viewer, { cacheControl: 'private, no-store' });
    };
    r.get('/deep-dive', (req, res) => diveHome(req, res, 200, { question: String(req.query.q || '').slice(0, 500) }));
    r.post('/deep-dive', express.urlencoded({ extended: false, limit: '16kb' }), async (req, res) => {
        const question = String(req.body.question || '').replace(/\s+/g, ' ').trim().slice(0, 500);
        if (!subjectOf(req)) return res.redirect(303, `/auth/login?next=${encodeURIComponent(`/deep-dive${question ? `?q=${encodeURIComponent(question)}` : ''}`)}`);
        if (!writeAllowed(req, config)) return res.status(403).send('Open this form on openvibe.design.');
        if (!question) return diveHome(req, res, 422, { error: 'Say what you are designing first.' });
        const depth = ['quick', 'thorough', 'expert'].includes(req.body.depth) ? req.body.depth : 'quick';
        const sites = String(req.body.sites || '').split(/\r?\n/).map((x) => x.trim()).filter((x) => /^https?:\/\//i.test(x)).slice(0, 30);
        const diveOptions = require('../deepdive/options').fromForm(req.body);
        try {
            const out = await ctx.deepDive.create({ owner: subjectOf(req), question, depth, sites, token: tokenOf(req), diveOptions });
            return res.redirect(303, `/research/${encodeURIComponent(out.research.id)}`);
        } catch (err) {
            return diveHome(req, res, [401, 402, 422, 503].includes(err.status) ? err.status : 502, { question, error: err.detail || err.message || 'The deep dive could not start.' });
        }
    });
    // The live state of one of the person's dives, for the live view (AI's state, as the service that started it).
    const ownDive = async (req) => {
        const research = await ctx.deepDive.get(req.params.id, subjectOf(req)).catch(() => null);
        return research && research.runId ? research : null;
    };
    r.get('/research/:id/state', async (req, res) => {
        if (!subjectOf(req)) return res.status(401).json({ error: 'Sign in to see this deep dive.' });
        const research = await ownDive(req);
        if (!research) return res.status(404).json({ error: 'Not found.' });
        try {
            res.set('Cache-Control', 'no-store');
            return res.json({ deep_dive: await ctx.deepDiveAi.state(research.runId) });
        } catch (err) { return res.status(err.status === 404 ? 404 : 502).json({ error: err.detail || err.message || 'OpenVibe.AI did not answer.' }); }
    });
    r.post('/research/:id/sites', express.urlencoded({ extended: false, limit: '16kb' }), async (req, res) => {
        if (!subjectOf(req)) return res.redirect(303, `/auth/login?next=${encodeURIComponent(`/research/${req.params.id}`)}`);
        if (!writeAllowed(req, config)) return res.status(403).send('Open this form on openvibe.design.');
        const research = await ownDive(req);
        if (!research) return page(res, 404, views.notFound(), req.viewer);
        const add = String(req.body.sites || '').split(/\r?\n/).map((x) => x.trim()).filter((x) => /^https?:\/\//i.test(x)).slice(0, 30);
        const drop = req.body.drop ? [String(req.body.drop).slice(0, 2048)] : [];
        await ctx.deepDiveAi.sites(research.runId, { add, drop, start: Boolean(req.body.start) }).catch(() => null);
        return res.redirect(303, `/research/${encodeURIComponent(req.params.id)}`);
    });
    r.post('/research/:id/cancel', express.urlencoded({ extended: false, limit: '1kb' }), async (req, res) => {
        if (!subjectOf(req)) return res.redirect(303, `/auth/login?next=${encodeURIComponent(`/research/${req.params.id}`)}`);
        if (!writeAllowed(req, config)) return res.status(403).send('Open this form on openvibe.design.');
        const research = await ownDive(req);
        if (research && !['done', 'failed', 'cancelled'].includes(research.status)) await ctx.deepDiveAi.cancel(research.runId).catch(() => null);
        return res.redirect(303, `/research/${encodeURIComponent(req.params.id)}`);
    });
    // One deep dive's report, read on Design: the numbered points with their evidence and the rules it proposes.
    // It is the person's own dive, so only the person who started or attached it can open it.
    r.get('/research/:id/crop/:cropId', async (req, res) => {
        if (!subjectOf(req)) return res.status(401).type('text/plain').send('Sign in to see this deep dive.');
        const research = await ctx.deepDive.get(req.params.id, subjectOf(req)).catch(() => null);
        if (!research || !research.runId) return res.status(404).type('text/plain').send('Not found.');
        try {
            const out = await ctx.deepDiveAi.crop(research.runId, req.params.cropId);
            return res.set({ 'Content-Type': out.contentType, 'Cache-Control': 'private, max-age=86400', 'X-Content-Type-Options': 'nosniff' }).send(out.body);
        } catch (err) {
            return res.status(err.status || 502).type('text/plain').send(err.detail || 'The crop could not be read.');
        }
    });
    r.get('/research/:id', async (req, res) => {
        if (!subjectOf(req)) return res.redirect(303, `/auth/login?next=${encodeURIComponent(req.originalUrl)}`);
        let research = await ctx.deepDive.get(req.params.id, subjectOf(req)).catch(() => null);
        if (!research) return page(res, 404, views.notFound(), req.viewer);
        // While it runs: the live view, from AI's own state. One that has just ended is waited for (a few seconds) so
        // the report is what shows, never a live view of a finished run.
        if (research.runId && (research.status === 'starting' || research.status === 'running')) {
            const live = await ctx.deepDiveAi.state(research.runId).catch(() => null);
            if (live && !['succeeded', 'failed', 'cancelled'].includes(live.status)) {
                return page(res, 200, require('../views/deepdive').researchLivePage({ research, state: live }), req.viewer, { cacheControl: 'private, no-store' });
            }
            if (live) research = (await ctx.deepDive.wait(research.id, { timeoutMs: 8000 }).then(() => ctx.deepDive.get(req.params.id, subjectOf(req))).catch(() => null)) || research;
        }
        return page(res, 200, require('../views/deepdive').researchPage({ research, viewer: req.viewer }), req.viewer, { cacheControl: 'private, no-store' });
    });
    r.post('/create', express.urlencoded({ extended: false, limit: CREATE_FORM_BYTES }), async (req, res) => {
        if (!writeAllowed(req, config)) return res.status(403).send('Open this form on openvibe.design.');
        try {
            // A browser sends a textarea's line breaks as CRLF; its maxlength counted each as one character.
            const prompt = String(req.body.prompt == null ? '' : req.body.prompt).replace(/\r\n?/g, '\n');
            const out = await ctx.designs.create({ prompt, kind: req.body.kind || 'page',
                themeId: req.body.themeId || (req.body.look && req.body.look !== 'system' ? req.body.look : undefined), owner: subjectOf(req), ip: req.ip, who: req.body.who });
            if (out.editKey) {
                let links = [];
                try { links = JSON.parse(req.cookies.design_drafts || '[]'); if (!Array.isArray(links)) links = []; } catch { /* empty */ }
                links = [{ id: out.design.id, key: out.editKey }, ...links.filter(x => x.id !== out.design.id)].slice(0, 3);
                res.cookie('design_drafts', JSON.stringify(links), { httpOnly: true, sameSite: 'lax',
                    secure: config.cookies.secure, maxAge: 30 * 86400000, path: '/' });
            }
            return res.redirect(303, out.editUrl || `/d/${out.design.id}`);
        } catch (err) {
            return res.status(err.status || 500).type('text/plain').send(err.detail || 'Could not create the design.');
        }
    });
    r.get('/d/:id', async (req, res) => {
        res.set('Cache-Control', 'private, no-store');
        res.set('Referrer-Policy', 'no-referrer');
        try {
            const data = await ctx.designs.read(req.params.id, subjectOf(req), req.query.key, req.viewer);
            const themes = (await catalog.list()).themes;
            return page(res, 200, designView.canvas({ data, themes, editKey: req.query.key || '', viewer: subjectOf(req), publishing: { enabled: Boolean(ctx.publisher && ctx.publisher.enabled), notice: req.query.published ? 'Published.' : null, error: req.query.publish_error ? String(req.query.publish_error).slice(0, 300) : null } }), req.viewer,
                { cacheControl: 'private, no-store' });
        } catch (err) {
            if (err && (err.status === 403 || err.status === 404) && ctx.sharing) {
                const share = await ctx.sharing.shareOf(req.params.id).catch(() => null);
                if (share && (share.audience === 'people' || share.audience === 'private')) {
                    res.set('Cache-Control', 'private, no-store');
                    res.set('Referrer-Policy', 'no-referrer');
                    const body = share.audience === 'people'
                        ? designView.gate({ id: req.params.id,
                            signedInAs: req.viewer && req.viewer.kind === 'user' && req.viewer.username ? String(req.viewer.username) : null,
                            signInUrl: `/auth/login?next=${encodeURIComponent(req.originalUrl || '')}` })
                        : views.notFound();
                    return page(res, 404, body, req.viewer, { cacheControl: 'private, no-store' });
                }
            }
            return res.status(err.status || 500).type('text/plain').send(err.detail || 'Could not read the design.');
        }
    });
    // ── Elements (OpenVibe Elements stage 2, 2026-11-11) ─────
    // The canvas's element panel and the gallery's "Try it" share one preview view: the look, the recipe on
    // sample data, the price line, the generated sliders and the hand-offs.
    const elementBack = (req, res, query = '') => res.redirect(303, `/d/${encodeURIComponent(req.params.id)}/element/preview${query}`);
    r.get('/d/:id/element/preview', async (req, res) => {
        res.set('Cache-Control', 'private, no-store');
        try {
            const key = req.query.key || '';
            const data = await ctx.designs.read(req.params.id, subjectOf(req), key, req.viewer);
            if (data.design.kind !== 'element') return res.redirect(303, `/d/${encodeURIComponent(req.params.id)}${key ? `?key=${encodeURIComponent(key)}` : ''}`);
            if (!data.pick) return res.redirect(303, `/d/${encodeURIComponent(req.params.id)}${key ? `?key=${encodeURIComponent(key)}` : ''}`);
            const variant = data.variants[Number(data.pick.variantIndex)];
            if (!variant || !variant.element) return page(res, 409, views.notFound(), req.viewer);
            const sim = await ctx.designs.simulate(req.params.id, { owner: subjectOf(req), key, viewer: req.viewer });
            return page(res, 200, elementPreviewView.elementPreview({
                design: data.design, variant, element: variant.element, sim, price: sim.price, editKey: key, viewer: req.viewer, mode: 'canvas',
                notice: req.query.channel === 'ok' ? 'Added to your Live element library.' : req.query.listing === 'ok' ? 'Published to the Elements and packs gallery.' : null,
                error: req.query.channel_error ? String(req.query.channel_error).slice(0, 300) : req.query.listing_error ? String(req.query.listing_error).slice(0, 300) : null,
            }), req.viewer, { cacheControl: 'private, no-store' });
        } catch (err) {
            return res.status(err.status || 500).type('text/plain').send(err.detail || 'Could not open the element preview.');
        }
    });
    r.post('/d/:id/element/tweak', express.urlencoded({ extended: false, limit: '8kb' }), async (req, res) => {
        if (!writeAllowed(req, config)) return res.status(403).send('Open this form on openvibe.design.');
        try {
            await ctx.designs.tweakElement({ id: req.params.id, values: { size: req.body.size, tint: req.body.tint,
                label: req.body.label, icon: req.body.icon, show_label: req.body.show_label === '1' }, owner: subjectOf(req), key: req.body.key || '', viewer: req.viewer });
            return elementBack(req, res, req.body.key ? `?key=${encodeURIComponent(req.body.key)}` : '');
        } catch (err) { return res.status(err.status || 500).type('text/plain').send(err.detail || 'Could not apply the tweak.'); }
    });
    r.post('/d/:id/element/channel', express.urlencoded({ extended: false, limit: '4kb' }), async (req, res) => {
        if (!writeAllowed(req, config)) return res.status(403).send('Open this form on openvibe.design.');
        if (!subjectOf(req)) return res.redirect(303, `/auth/login?next=${encodeURIComponent(`/d/${req.params.id}/element/preview`)}`);
        const key = req.body.key || '';
        const suffix = key ? `?key=${encodeURIComponent(key)}&channel=` : '?channel=';
        try {
            const { element } = await ctx.designs.elementOf({ id: req.params.id, owner: subjectOf(req), key, viewer: req.viewer,
                authorName: (req.viewer && (req.viewer.displayName || req.viewer.username)) || 'A maker', sharing: 'private' });
            const channel = await ctx.elementHandoff.addToChannel({ element, token: tokenOf(req) });
            channel.at = new Date().toISOString();
            await ctx.designs.rememberHandoff({ id: req.params.id, owner: subjectOf(req), key, viewer: req.viewer, kind: 'channel', value: channel });
            return elementBack(req, res, suffix + 'ok');
        } catch (err) {
            await ctx.designs.rememberHandoff({ id: req.params.id, owner: subjectOf(req), key, viewer: req.viewer, kind: 'channel',
                value: { error: String(err.message || 'Live did not accept the element.').slice(0, 300), at: new Date().toISOString() } }).catch(() => {});
            return elementBack(req, res, suffix + `error=${encodeURIComponent(String(err.message || 'Could not add it.').slice(0, 300))}`);
        }
    });
    r.post('/d/:id/element/gallery', express.urlencoded({ extended: false, limit: '4kb' }), async (req, res) => {
        if (!writeAllowed(req, config)) return res.status(403).send('Open this form on openvibe.design.');
        if (!subjectOf(req)) return res.redirect(303, `/auth/login?next=${encodeURIComponent(`/d/${req.params.id}/element/preview`)}`);
        const key = req.body.key || '';
        const suffix = key ? `?key=${encodeURIComponent(key)}&listing=` : '?listing=';
        try {
            const { design, element } = await ctx.designs.elementOf({ id: req.params.id, owner: subjectOf(req), key, viewer: req.viewer,
                authorName: (req.viewer && (req.viewer.displayName || req.viewer.username)) || 'A maker', sharing: 'gallery' });
            const listing = await ctx.gallery.publish({ subject: subjectOf(req),
                authorName: (req.viewer && (req.viewer.displayName || req.viewer.username)) || 'A maker', authorUsername: (req.viewer && req.viewer.username) || null,
                document: element, source: 'design', sourceId: req.params.id, remixOf: design.elementRemixOf || null });
            const value = { id: listing.id, slug: listing.slug, url: `/gallery/${encodeURIComponent(listing.slug)}`, at: new Date().toISOString() };
            await ctx.designs.rememberHandoff({ id: req.params.id, owner: subjectOf(req), key, viewer: req.viewer, kind: 'listing', value });
            return elementBack(req, res, suffix + 'ok');
        } catch (err) {
            await ctx.designs.rememberHandoff({ id: req.params.id, owner: subjectOf(req), key, viewer: req.viewer, kind: 'listing',
                value: { error: String(err.message || 'The gallery did not accept the element.').slice(0, 300), at: new Date().toISOString() } }).catch(() => {});
            return elementBack(req, res, suffix + `error=${encodeURIComponent(String(err.message || 'Could not publish it.').slice(0, 300))}`);
        }
    });

    r.post('/d/:id/theme', express.urlencoded({ extended: false }), async (req, res) => {
        if (!writeAllowed(req, config)) return res.status(403).send('Open this form on openvibe.design.');
        try {
            const key = req.body.key || '';
            await ctx.designs.setTheme(req.params.id, req.body.themeId, subjectOf(req), key);
            return res.redirect(303, `/d/${req.params.id}${key ? `?key=${encodeURIComponent(key)}` : ''}`);
        } catch (err) {
            return res.status(err.status || 500).type('text/plain').send(err.detail || 'Could not change theme.');
        }
    });
    const backToCanvas = (req, res, key) => res.redirect(303, `/d/${encodeURIComponent(req.params.id)}${key ? `?key=${encodeURIComponent(key)}` : ''}`);
    r.post('/d/:id/pick', express.urlencoded({ extended: false, limit: '8kb' }), async (req, res) => {
        if (!writeAllowed(req, config)) return res.status(403).send('Open this form on openvibe.design.');
        const key = req.body.key || '';
        try {
            await ctx.designs.pick({ id: req.params.id, variantIndex: req.body.variantIndex, variantId: req.body.variantId,
                owner: subjectOf(req), key, subject: subjectOf(req), token: tokenOf(req) });
            return backToCanvas(req, res, key);
        } catch (err) {
            return res.status(err.status || 500).type('text/plain').send(err.detail || 'Could not choose that frame.');
        }
    });
    r.post('/d/:id/edit', express.urlencoded({ extended: false, limit: '16kb' }), async (req, res) => {
        if (!writeAllowed(req, config)) return res.status(403).send('Open this form on openvibe.design.');
        const key = req.body.key || '';
        try {
            await ctx.designs.chatEdit({ id: req.params.id, instruction: req.body.instruction,
                owner: subjectOf(req), key, subject: subjectOf(req) });
            return backToCanvas(req, res, key);
        } catch (err) {
            return res.status(err.status || 500).type('text/plain').send(err.detail || 'Could not edit that frame.');
        }
    });
    // Publish the working frame on openvibe.space (open item D8): the owner, signed in, from openvibe.design itself.
    r.post('/d/:id/publish', express.urlencoded({ extended: false, limit: '4kb' }), async (req, res) => {
        if (!writeAllowed(req, config)) return res.status(403).send('Open this form on openvibe.design.');
        const back = (q) => res.redirect(303, `/d/${encodeURIComponent(req.params.id)}?${q}#dv-publish`);
        try {
            await ctx.designs.publish({ id: req.params.id, owner: subjectOf(req), name: req.body.name || '', publisher: ctx.publisher });
            return back('published=1');
        } catch (err) {
            if (!err.status) throw err;
            return back(`publish_error=${encodeURIComponent(err.detail || 'That did not publish.')}`);
        }
    });
    for (const action of ['undo', 'redo']) {
        r.post(`/d/:id/${action}`, express.urlencoded({ extended: false, limit: '8kb' }), async (req, res) => {
            if (!writeAllowed(req, config)) return res.status(403).send('Open this form on openvibe.design.');
            const key = req.body.key || '';
            try {
                await ctx.designs[action](req.params.id, subjectOf(req), key);
                return backToCanvas(req, res, key);
            } catch (err) {
                return res.status(err.status || 500).type('text/plain').send(err.detail || `Could not ${action} that edit.`);
            }
        });
    }

    r.get('/', async (req, res) => {
        const list = await safe(() => catalog.list());
        return page(res, 200, views.home({ themes: list ? list.themes : null }), req.viewer);
    });

    r.get('/themes', async (req, res) => {
        const list = await safe(() => catalog.list());
        return page(res, 200, views.studio({ themes: list ? list.themes : null, me: meOf(req.viewer) }), req.viewer);
    });
    // The theme editor was /studio until 2026-11-09; openvibe.studio is a separate product (photo, video, sound), so
    // Design's page is named for what it holds.
    r.get('/studio', (req, res) => {
        const q = req.originalUrl.indexOf('?');
        return res.redirect(301, `/themes${q === -1 ? '' : req.originalUrl.slice(q)}`);
    });

    // The decision register and the system map.
    const rulesView = require('../views/rules');
    // "Proposed from research": only the owner sees the rules a deep dive proposes, and only the owner decides.
    // An approval opens a pull request on the register; the register itself is never written by this page.
    const ruleNotice = (req) => ({ notice: req.query.notice ? String(req.query.notice).slice(0, 300) : null,
        error: req.query.error ? String(req.query.error).slice(0, 300) : null });
    // Watch mode: every site's home page held to the rules daily (server/review/watch.js, server/views/watch.js).
    r.get('/watch', async (req, res) => {
        const rows = ctx.watch ? await ctx.watch.list().catch((err) => { log.warn('[OpenVibe.Design] watch:', err.message); return []; }) : [];
        return page(res, 200, require('../views/watch').watchPage(rows), req.viewer);
    });
    r.get('/rules', async (req, res) => {
        const owner = Boolean(ctx.proposals && ctx.proposals.isOwner(req.viewer));
        const proposals = owner ? await ctx.proposals.list({ state: null }).catch((err) => { log.warn('[OpenVibe.Design] rule proposals:', err.message); return []; }) : [];
        const { notice, error } = ruleNotice(req);
        return page(res, 200, rulesView.rulesPage({ proposals, owner, notice, error }), req.viewer);
    });
    for (const action of ['approve', 'dismiss']) {
        r.post(`/rules/proposals/:id/${action}`, express.urlencoded({ extended: false, limit: '4kb' }), async (req, res) => {
            if (!writeAllowed(req, config)) return res.status(403).send('Approve a rule from openvibe.design itself.');
            try {
                const out = await ctx.proposals.decide(req.params.id, action, req.viewer);
                const q = action === 'approve' && out.pull && out.pull.url
                    ? `notice=${encodeURIComponent(`Approved: the pull request is open at ${out.pull.url}`)}`
                    : `notice=${encodeURIComponent(action === 'dismiss' ? 'Dismissed.' : 'Approved.')}`;
                return res.redirect(303, `/rules?${q}#proposal-${encodeURIComponent(req.params.id)}`);
            } catch (err) {
                return res.redirect(303, `/rules?error=${encodeURIComponent(String(err.detail || err.message || 'That decision could not be made.').slice(0, 300))}#proposal-${encodeURIComponent(req.params.id)}`);
            }
        });
    }
    // Every openvibe-shared release, read from the pinned package (server/changes.js).
    r.get('/changes/:version', (req, res) => {
        const html = changesView.releasePage(req.params.version);
        return html ? page(res, 200, html, req.viewer) : page(res, 404, views.notFound(), req.viewer);
    });
    r.get('/changes', (req, res) => page(res, 200, changesView.changesPage(), req.viewer));
    // The tokens of one built-in theme with !important: scripts/capture-release.js wears them for a light or dark plate.
    r.get('/scheme.css', (req, res) => {
        const css = require('../changes').schemeCss(req.query.scheme === 'light' ? 'light' : 'dark');
        res.set('Cache-Control', 'public, max-age=3600').type('text/css').send(css);
    });
    r.get('/system', async (req, res) => {
        const list = await safe(() => catalog.list());
        const n = list && Array.isArray(list.themes) ? list.themes.length : null;
        return page(res, 200, require('../views/system').systemPage({ themes: n }), req.viewer);
    });

    r.get('/t/:slug', async (req, res) => {
        let up;
        try {
            up = await catalog.get(req.params.slug);
        } catch (err) {
            log.warn('[OpenVibe.Design] theme page failed:', (err && err.message) || err);
            res.set('Cache-Control', 'no-store');
            return res.status(502).type('text/plain').send('OpenVibe.Network did not answer. Try again in a moment.');
        }
        if (up.status === 404) return page(res, 404, views.notFound(), req.viewer);
        if (!up.ok || !up.data || !up.data.theme) {
            res.set('Cache-Control', 'no-store');
            return res.status(502).type('text/plain').send('That theme could not be read right now. Try again in a moment.');
        }
        return page(res, 200, views.theme({ theme: up.data.theme }), req.viewer);
    });

    // ── Your look: the theme worn and the comfort settings, for every site (views/look.js) ──
    r.get('/look', async (req, res) => {
        const list = await safe(() => catalog.list());
        return page(res, 200, lookView.lookPage({ themes: list ? list.themes : [], me: meOf(req.viewer) }), req.viewer);
    });

    // ── Components: the design system's components for web, Android and iOS (views/components.js) ──
    // The OpenVibe Kit, part by part (plan L54 K3).
    r.get('/kit', (req, res) => page(res, 200, kitView.kitIndex(), req.viewer));
    r.get('/kit/layout', (req, res) => page(res, 200, kitView.kitLayout(), req.viewer));
    r.get('/kit/:id', (req, res) => {
        const html = kitView.kitPart(String(req.params.id || ''));
        return html ? page(res, 200, html, req.viewer) : page(res, 404, views.notFound(), req.viewer);
    });
    // /components is the registry as the plain list the owner asked for; the earlier designed kit-document page stays
    // on its deep links (?c=<id>&p=web|android|ios), so a link from /kit or an old page still lands on its component.
    r.get('/components', async (req, res) => {
        if (req.query.c || req.query.p) {
            return page(res, 200, componentsView.componentsPage({ id: String(req.query.c || ''), platform: String(req.query.p || 'web') }), req.viewer);
        }
        try {
            return page(res, 200, componentsListView.componentsListPage(await registry.list()), req.viewer);
        } catch (err) {
            log.error('[OpenVibe.Design] component registry list failed:', (err && err.message) || err);
            return page(res, 500, views.notFound(), req.viewer);
        }
    });
    r.get('/components/registry', (req, res) => page(res, 200, require('../views/component-registry').registryPage(), req.viewer));
    r.get('/components/inputs', (req, res) => page(res, 200, require('../views/inputs').inputsPage(), req.viewer));
    r.get('/components/:name', async (req, res) => {
        const designed = require('../views/component-registry').componentPage(req.params.name, { sort: req.query.sort, replyId: req.query.reply });
        if (designed) return page(res, 200, designed, req.viewer);
        const note = require('../views/component-notes').notePage(req.params.name);
        if (note) return page(res, 200, note, req.viewer);
        try {
            const entry = await registry.get(req.params.name);
            const findings = entry && ctx.deepDive && subjectOf(req) ? await ctx.deepDive.finds(entry.name, { limit: 6, owner: subjectOf(req) }).catch(() => null) : null;
            return entry ? page(res, 200, componentsListView.componentEntryPage(entry, { findings }), req.viewer)
                : page(res, 404, views.notFound(), req.viewer);
        } catch (err) {
            log.error('[OpenVibe.Design] component registry entry failed:', (err && err.message) || err);
            return page(res, 500, views.notFound(), req.viewer);
        }
    });

    // ── Tokens: any public theme as code (views/tokens.js) ──
    r.get('/tokens', async (req, res) => {
        const list = await safe(() => catalog.list());
        const themes = list ? list.themes : [];
        const want = String(req.query.theme || 'vibe');
        const flag = [].concat(req.query.both || []);
        const both = flag.length ? flag.includes('1') : true;
        const found = themeTokens.resolve(themes, want, { both }) || (req.query.theme ? null : themeTokens.resolve(themes, (themes[0] || {}).slug, { both }));
        const format = String(req.query.format || 'css');
        return page(res, found || !req.query.theme ? 200 : 404, tokensView.tokensPage({ themes, found, format, both }), req.viewer);
    });

    // ── Arena: a view of Bench's nine design kinds (plan L51 step 1) ──
    // Someone who has not signed in may judge too. Their voter is a random id in an httpOnly cookie that only the
    // arena reads; Bench gets a keyed hash of it (X-OV-Voter) and caps each voter a day. Bench does not cap the
    // address behind a relayed vote, so Design does: a count per day of a keyed hash of the address, in memory.
    const VOTER_COOKIE = 'ovd_voter';
    const voterKey = (config.oauth && config.oauth.clientSecret) ? `arena-voter:${config.oauth.clientSecret}` : nodeCrypto.randomBytes(32).toString('hex');
    const keyed = (v) => nodeCrypto.createHmac('sha256', voterKey).update(String(v)).digest('hex').slice(0, 40);
    const guestCap = Math.max(0, Number(config.arena && config.arena.guestVotesPerAddress) || 0);
    const voterOf = (req, res, { make = false } = {}) => {
        let raw = String((req.cookies && req.cookies[VOTER_COOKIE]) || '');
        if (!/^[0-9a-f]{32}$/.test(raw)) {
            if (!make) return null;
            raw = nodeCrypto.randomBytes(16).toString('hex');
            res.cookie(VOTER_COOKIE, raw, { httpOnly: true, sameSite: 'lax', secure: /^https:/.test(String(config.baseUrl || '')), maxAge: 365 * 86400 * 1000, path: '/arena' });
        }
        return keyed(raw);
    };
    const addressVotes = { day: '', counts: new Map() };
    const addressAllows = (req, { spend = false } = {}) => {
        const day = new Date().toISOString().slice(0, 10);
        if (addressVotes.day !== day) { addressVotes.day = day; addressVotes.counts.clear(); }
        const key = keyed(`${day}|${req.ip || ''}`);
        const used = addressVotes.counts.get(key) || 0;
        if (used >= guestCap) return false;
        if (spend) addressVotes.counts.set(key, used + 1);
        return true;
    };
    const votersOf = (q) => (q === 'people' || q === 'anon' ? q : null);
    const arenaBoards = async (voters) => {
        const [boards, cost] = await Promise.all([
            arena.boardsAll({ voters }).catch((err) => { log.warn('[OpenVibe.Design] arena boards failed:', (err && err.message) || err); return []; }),
            arena.costAll().catch(() => []),
        ]);
        return { boards, cost };
    };
    const arenaPage = (res, status, req, data) => page(res, status, views.arenaHome({
        me: meOf(req.viewer), guestVotes: guestCap > 0, benchUrl: config.bench && config.bench.publicUrl, ...data,
    }), req.viewer, { cacheControl: 'private, no-store' });

    r.get('/arena', async (req, res) => {
        const kind = arenaKinds.kindOf(req.query.kind);
        const voters = votersOf(req.query.voters);
        const token = tokenOf(req);
        let pair = null;
        let notice = null;
        if (token || guestCap > 0) {
            try {
                pair = await arena.pairFor(kind.id, token ? { token } : { voter: voterOf(req, res, { make: true }) });
            } catch (err) {
                if (err instanceof ArenaError) notice = err.detail;
                else {
                    log.warn('[OpenVibe.Design] picking a pair failed:', (err && err.message) || err);
                    notice = 'The next pair could not be read. Try again in a moment.';
                }
            }
        }
        return arenaPage(res, 200, req, { kind: kind.id, pair, notice, voters, ...(await arenaBoards(voters)) });
    });

    r.get('/arena/new', async (req, res) => {
        return page(res, 200, views.arenaNew({ me: meOf(req.viewer), limits: await aria(req.viewer), categories }), req.viewer);
    });

    r.post('/arena/new', express.urlencoded({ extended: false, limit: '64kb' }), async (req, res) => {
        const me = meOf(req.viewer);
        if (!subjectOf(req)) return res.redirect(303, '/auth/login?next=%2Farena%2Fnew');
        if (!writeAllowed(req, config)) return res.status(403).type('text/plain').send('A round must be started from openvibe.design itself.');
        const b = req.body || {};
        try {
            const round = await arena.createRound({ category: String(b.category || ''), prompt: b.prompt, subject: subjectOf(req), token: tokenOf(req) });
            return res.redirect(303, `/arena/r/${encodeURIComponent(round.id)}`);
        } catch (err) {
            const notice = err instanceof ArenaError ? err.detail : 'The round could not be started. Try again in a moment.';
            if (!(err instanceof ArenaError)) log.warn('[OpenVibe.Design] starting a round failed:', (err && err.message) || err);
            return page(res, err instanceof ArenaError ? err.status : 500,
                views.arenaNew({ me, limits: await aria(req.viewer), categories, notice }), req.viewer);
        }
    });

    // The old address of the vote: the vote is on /arena now, for every kind.
    r.get('/arena/vote', (req, res) => {
        const kind = req.query.category === 'logo' ? 'design.component' : arenaKinds.kindOf(req.query.kind).id;
        return res.redirect(302, `/arena?kind=${encodeURIComponent(kind)}#ar-pair`);
    });

    // One vote, as the signed-in person or as a voter Design relays. The answer is the arena with the two designs
    // revealed. A plain form post, so it works without JavaScript.
    r.post('/arena/vote', express.urlencoded({ extended: false, limit: '16kb' }), async (req, res) => {
        const b = req.body || {};
        const kind = arenaKinds.kindOf(b.kind || (b.category === 'logo' ? 'design.component' : null));
        const voters = votersOf(b.voters);
        const token = tokenOf(req);
        const again = (status, notice) => arenaBoards(voters).then((more) => arenaPage(res, status, req, { kind: kind.id, pair: null, notice, voters, ...more }));
        if (token) {
            if (!writeAllowed(req, config)) return res.status(403).type('text/plain').send('A vote must come from openvibe.design itself.');
        } else {
            if (!guestCap) return res.redirect(303, `/auth/login?next=${encodeURIComponent(`/arena?kind=${kind.id}`)}`);
            if (!sameOrigin(req, config)) return res.status(403).type('text/plain').send('Vote on openvibe.design itself.');
            if (!addressAllows(req)) return again(429, 'Sign in to keep voting today.');
        }
        const voter = token ? null : voterOf(req, res, { make: true });
        try {
            const result = await arena.judge({
                kind: kind.id,
                roundId: String(b.round_id || ''),
                left: String(b.left_output || ''),
                right: String(b.right_output || ''),
                outcome: String(b.winner || ''),
                ...(token ? { token } : { voter }),
            });
            if (!token) addressAllows(req, { spend: true });
            return arenaPage(res, 200, req, { kind: kind.id, reveal: result, voters, ...(await arenaBoards(voters)) });
        } catch (err) {
            if (!(err instanceof ArenaError)) log.warn('[OpenVibe.Design] vote failed:', (err && err.message) || err);
            return again(err instanceof ArenaError ? err.status : 500, err instanceof ArenaError ? err.detail : 'The vote could not be recorded. Try again in a moment.');
        }
    });

    r.get('/arena/r/:id', async (req, res) => {
        let round = null;
        try { round = await arena.getRound(String(req.params.id || ''), { token: tokenOf(req) }); } catch (err) {
            log.warn('[OpenVibe.Design] round page failed:', (err && err.message) || err);
        }
        if (!round) return page(res, 404, views.notFound(), req.viewer);
        return page(res, 200, views.arenaRound({ round, me: meOf(req.viewer) }), req.viewer);
    });

    // ── Elements and packs gallery (owner correction: on Design, beside /create) ──
    const galleryNext = (slug) => `/gallery/${encodeURIComponent(slug)}`;
    const galleryStaff = (req) => isStaff(req.viewer);
    async function addListingToChannel(listing, token, channel) {
        const docs = listing.kind === 'pack' ? (Array.isArray(listing.document.items) ? listing.document.items : []) : [listing.document];
        const items = [];
        for (const doc of docs) {
            try { items.push({ name: doc.name, ...(await ctx.elementHandoff.addToChannel({ element: doc, token })) }); }
            catch (err) { return { items, error: String(err.message || 'Live did not accept the element.').slice(0, 300) }; }
        }
        return { items };
    }
    async function galleryListing(req, res, { notice = null, error = null, status = 200 } = {}) {
        const listing = await ctx.gallery.get(req.params.slug);
        const who = req.viewer && req.viewer.kind === 'user' ? req.viewer : null;
        if (!listing || (listing.status !== 'published' && !galleryStaff(req) && !(who && who.subject === listing.author.subject))) return page(res, 404, views.notFound(), req.viewer);
        const [installed, myRating] = who ? await Promise.all([ctx.gallery.installedBy(listing.id, who.subject), ctx.gallery.ratingBy(listing.id, who.subject)]) : [null, null];
        return page(res, status, galleryView.listingPage({ listing, viewer: req.viewer || {}, installed, myRating, botUrl: config.bot.publicUrl,
            canRemix: Boolean(who && listing.author.subject !== who.subject && listing.status === 'published'), notice, error }), req.viewer,
        { cacheControl: status === 200 && listing.status === 'published' ? 'public, max-age=60' : 'private, no-store' });
    }
    r.get('/gallery', async (req, res) => {
        const q = typeof req.query.q === 'string' ? req.query.q.slice(0, 120) : '';
        const agentsOn = ctx.agentGallery.on;
        const kind = ['element', 'pack', 'mixer', 'game', ...(agentsOn ? ['agent'] : [])].includes(req.query.kind) ? req.query.kind : '';
        const sort = ['new', 'installs', 'rating'].includes(String(req.query.sort)) ? String(req.query.sort) : 'new';
        // The kind chips carry their counts (rule 134), so every one is read whichever one is open. Agents are Actor's
        // public blueprints (server/elements/agents.js), null when Actor is not read. Under All they share one order with
        // Design's own, so Newest, Most installed and Best rated rank every kind together; the page keeps the first 60,
        // which is exact because Design's own top 60 in that order are all read.
        const [local, all, element, pack, mixer, game, agents] = await Promise.all([kind === 'agent' ? [] : ctx.gallery.list({ q, kind, sort, limit: 60 }),
            ctx.gallery.count({ q }), ctx.gallery.count({ q, kind: 'element' }), ctx.gallery.count({ q, kind: 'pack' }), ctx.gallery.count({ q, kind: 'mixer' }),
            ctx.gallery.count({ q, kind: 'game' }), agentsOn ? ctx.agentGallery.list({ q, sort }) : null]);
        const agentCards = (agents || []).map((a) => ({ ...a, href: ctx.agentGallery.href(a) }));
        const listings = kind === 'agent' ? agentCards : kind ? local : inGalleryOrder(local, agentCards, sort).slice(0, 60);
        // When Actor is not read the Agents chip has no number (null), not a 0 that says there are none.
        const counts = { all: all + agentCards.length, element, pack, mixer, game, ...(agentsOn ? { agent: agents === null ? null : agentCards.length } : {}) };
        return page(res, 200, galleryView.galleryPage({ listings, count: kind ? counts[kind] : counts.all, counts, q, kind, sort, botUrl: config.bot.publicUrl,
            agentsUnread: agentsOn && agents === null, notice: req.query.published === '1' ? 'Published to the gallery.' : null }), req.viewer, { cacheControl: 'public, max-age=60' });
    });
    r.get('/gallery/moderation', async (req, res) => {
        if (!galleryStaff(req)) return page(res, 403, views.notFound(), req.viewer);
        const reports = await ctx.gallery.reports({ status: 'pending' });
        return page(res, 200, galleryView.moderationPage({ reports, notice: req.query.done ? 'Saved.' : null }), req.viewer, { cacheControl: 'private, no-store' });
    });
    r.post('/gallery/moderation/reports/:id', express.urlencoded({ extended: false, limit: '4kb' }), async (req, res) => {
        if (!galleryStaff(req)) return res.sendStatus(403);
        if (!writeAllowed(req, config)) return res.status(403).send('Open this form on openvibe.design.');
        const decision = (req.body || {}).decision === 'reject' ? 'rejected' : 'accepted';
        await ctx.gallery.reviewReport({ id: req.params.id, decision, reviewer: subjectOf(req) });
        return res.redirect(303, '/gallery/moderation?done=1');
    });
    r.post('/gallery/moderation/:id', express.urlencoded({ extended: false, limit: '4kb' }), async (req, res) => {
        if (!galleryStaff(req)) return res.sendStatus(403);
        if (!writeAllowed(req, config)) return res.status(403).send('Open this form on openvibe.design.');
        const listing = await ctx.gallery.get(req.params.id);
        if (!listing) return res.sendStatus(404);
        await ctx.gallery.setStatus({ id: listing.id, status: listing.status === 'published' ? 'hidden' : 'published', reviewer: subjectOf(req) });
        return res.redirect(303, galleryNext(listing.slug));
    });
    r.get('/gallery/:slug/try', async (req, res) => {
        const listing = await ctx.gallery.get(req.params.slug);
        if (!listing || listing.status !== 'published') return page(res, 404, views.notFound(), req.viewer);
        if (listing.kind === 'mixer' || listing.kind === 'game') return res.redirect(303, galleryNext(listing.slug));   // tried in Bot's replay
        // A pack tries one of its elements at a time: ?item=N (0 first), with the others one tap away.
        const packItems = listing.kind === 'pack' && Array.isArray(listing.document.items) ? listing.document.items : null;
        const item = packItems ? Math.max(0, Math.min(packItems.length - 1, parseInt(req.query.item, 10) || 0)) : 0;
        const doc = packItems ? packItems[item] : listing.document;
        if (!doc) return page(res, 404, views.notFound(), req.viewer);
        const sim = elementLib.simulateElement(doc);
        let price = null;
        try { price = await elementLib.priceOf(doc, ctx.ai); } catch { /* the price line says unknown */ }
        const tryPath = `/gallery/${encodeURIComponent(listing.slug)}/try`;
        return page(res, 200, elementPreviewView.elementPreview({ design: null, element: doc, sim, price, viewer: req.viewer, mode: 'try',
            listingId: listing.id, path: item ? `${tryPath}?item=${item}` : tryPath, listingUrl: galleryNext(listing.slug), listingName: listing.name,
            pack: packItems ? { items: packItems.map((it) => it.name || 'Element'), index: item, href: tryPath } : null }), req.viewer,
        { cacheControl: 'public, max-age=60' });
    });
    r.get('/gallery/:slug', (req, res) => galleryListing(req, res, {
        notice: req.query.installed === '1' ? 'Installed on your channel.'
            : req.query.rated === '1' ? 'Your rating is saved.'
                : req.query.remixed === '1' ? 'Your remix is open in the canvas.'
                    : req.query.reported === '1' ? 'Thank you. Staff will read the report.' : null,
        error: req.query.library_error ? String(req.query.library_error).slice(0, 300) : null,
    }));
    r.post('/gallery/:slug/install', express.urlencoded({ extended: false, limit: '4kb' }), async (req, res) => {
        if (!subjectOf(req)) return res.redirect(303, `/auth/login?next=${encodeURIComponent(galleryNext(req.params.slug))}`);
        if (!writeAllowed(req, config)) return res.status(403).send('Open this form on openvibe.design.');
        try {
            const listing = await ctx.gallery.get(req.params.slug);
            if (!listing) return res.sendStatus(404);
            // A mixer is used on a robot, from OpenVibe.Bot (the listing page's button), never put on a channel.
            if (listing.kind === 'mixer' || listing.kind === 'game') return res.redirect(303, galleryNext(listing.slug));
            const library = await addListingToChannel(listing, tokenOf(req), (req.viewer && req.viewer.username) || null);
            await ctx.gallery.install({ listingId: listing.id, subject: subjectOf(req), channel: (req.viewer && req.viewer.username) || null, library });
            const suffix = library.error ? `?installed=1&library_error=${encodeURIComponent(library.error)}` : '?installed=1';
            return res.redirect(303, galleryNext(req.params.slug) + suffix);
        } catch (err) { return galleryListing(req, res, { error: err.message, status: err.status || 422 }); }
    });
    r.post('/gallery/:slug/rating', express.urlencoded({ extended: false, limit: '4kb' }), async (req, res) => {
        if (!subjectOf(req)) return res.redirect(303, `/auth/login?next=${encodeURIComponent(galleryNext(req.params.slug))}`);
        if (!writeAllowed(req, config)) return res.status(403).send('Open this form on openvibe.design.');
        try { await ctx.gallery.rate({ listingId: req.params.slug, subject: subjectOf(req), stars: (req.body || {}).stars, note: (req.body || {}).note }); }
        catch (err) { return galleryListing(req, res, { error: err.message, status: err.status || 422 }); }
        return res.redirect(303, `${galleryNext(req.params.slug)}?rated=1`);
    });
    r.post('/gallery/:slug/remix', express.urlencoded({ extended: false, limit: '4kb' }), async (req, res) => {
        if (!subjectOf(req)) return res.redirect(303, `/auth/login?next=${encodeURIComponent(galleryNext(req.params.slug))}`);
        if (!writeAllowed(req, config)) return res.status(403).send('Open this form on openvibe.design.');
        try {
            const listing = await ctx.gallery.get(req.params.slug);
            if (!listing || listing.status !== 'published') return res.sendStatus(404);
            if (listing.kind === 'mixer' || listing.kind === 'game') return res.redirect(303, galleryNext(listing.slug));   // remixed in Bot, on a robot
            // An element remix opens as an editable copy in the canvas; a pack is copied as a pack listing that
            // credits the original (a pack's items are edited one at a time, after stage 2).
            if (listing.kind === 'pack') {
                const document = JSON.parse(JSON.stringify(listing.document));
                document.name = `${listing.name} (remix)`;
                const copy = await ctx.gallery.publish({ subject: subjectOf(req),
                    authorName: (req.viewer && (req.viewer.displayName || req.viewer.username)) || 'A maker',
                    authorUsername: (req.viewer && req.viewer.username) || null,
                    document, remixOf: listing.id });
                return res.redirect(303, galleryNext(copy.slug));
            }
            const out = await ctx.designs.importElement({ element: listing.document, owner: subjectOf(req), listing, remixOf: listing.id });
            return res.redirect(303, out.editUrl);
        } catch (err) { return galleryListing(req, res, { error: err.message, status: err.status || 422 }); }
    });
    r.post('/gallery/:slug/report', express.urlencoded({ extended: false, limit: '4kb' }), async (req, res) => {
        if (!subjectOf(req)) return res.redirect(303, `/auth/login?next=${encodeURIComponent(galleryNext(req.params.slug))}`);
        if (!writeAllowed(req, config)) return res.status(403).send('Open this form on openvibe.design.');
        try { await ctx.gallery.report({ listingId: req.params.slug, subject: subjectOf(req), reason: (req.body || {}).reason, detail: (req.body || {}).detail }); }
        catch (err) { return galleryListing(req, res, { error: err.message, status: err.status || 422 }); }
        return res.redirect(303, `${galleryNext(req.params.slug)}?reported=1`);
    });

    r.get('/developers', (req, res) => page(res, 200, views.developers(), req.viewer));

    r.use((req, res) => page(res, 404, views.notFound(), req.viewer));
    return r;
}

module.exports = { createPageRoutes, meOf };
