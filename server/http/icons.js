'use strict';
/**
 * The OpenVibe glyphs on openvibe.design (plan L32):
 *   GET  /icons                         the set, what is still Font Awesome, "Draw an icon" and the review list
 *   GET  /icons/<name>                  one glyph's own page: every export, the PNG maker, its Font Awesome names
 *   GET  /icons/<name>.svg              one glyph as a standalone SVG (anyone may fetch it); with the PNG maker's
 *                                       choices in the query (size, color, stroke, pad, ground, rounding, bg), drawn
 *                                       with them
 *   GET  /icons/<name>.png              the same as a PNG (resvg), any size up to 1024 at 1-3x
 *   GET  /icons/<name>.mjs              an ES module with the line and solid drawings (L50)
 *   GET  /icons/<name>.xml              an Android VectorDrawable, with the maker's colour and style
 *   GET  /icons/<name>/favicon.zip      a favicon set from the maker's choices: SVG, PNGs, manifest, the <head> lines
 *   GET  /ov-icon.js (also /icons.js)   the <ov-icon name="…"> web component: any page, no sign-in (L50 step 2)
 *   GET  /icons.css[?names=a,b]        every glyph as a CSS class (icon-<name>, is-solid for the solid), through a mask
 *   GET  /icons/pack/<file>             the fonts (ov-glyphs-<style>.<woff2|ttf|otf> for thin, light, regular, bold, solid;
 *                                       the regular also ov-glyphs.<ext>), the sprite, the CSS, the code points, and
 *                                       ov-glyphs-svg.zip with every glyph
 *   GET  /icons/font-awesome-alternative  how to switch, and what keeps working
 *   GET  /icons/marks                   each live site's ring mark, glyph and solid twin (plan 292); as data at
 *                                       GET /api/v1/glyphs/marks
 *   GET  /icons/migrate, POST /icons/migrate   paste a page or code: every Font Awesome, Lucide, Material or MUI icon in
 *                                       it with its OpenVibe twin (L50 step 4); POST /api/v1/glyphs/migrate as data
 *   GET  /icons/kit, POST /icons/kit    pick glyphs, get a font with only those (WOFF2, TTF, CSS, code points) as a ZIP
 *   GET  /icons/kit.zip?names=&name=&fa=  the same kit from a link
 *   POST /icons/draft                   OpenVibe.AI drafts candidates (same-origin form); signed out too, inside the
 *                                       guest caps (L50 step 5), behind Cloudflare Turnstile when it is configured
 *   POST /icons/drafts/:id/review       an admin approves or rejects one (same-origin form)
 *   GET  /api/v1/glyphs                 the registry as data; ?names=a,b,fa-c (up to 120) for just those, with solids
 *   GET  /api/v1/glyphs/parity          every font file (WOFF2, TTF, OTF) checked against each glyph's code point and outline, from its bytes
 *   GET  /api/v1/glyphs/parity/web      /icons.css, <ov-icon> and the favicon PNGs checked against the same code points
 *   GET  /api/v1/glyphs/parity/exports  the npm packages, Android file, favicon SVG and sprite checked against the code
 *                                       points (server/glyphs/export-parity.js); open, cached for a day
 *   GET  /api/v1/glyphs/drafts          approved drafts, for openvibe-shared to take in (an admin may ask for others)
 *   GET  /icons/<brand|ai|site>/<name>.<svg|png>  a brand's logo, an AI maker's mark or one of our sites' marks, with the
 *                                       same choices as a glyph (color=brand: its own colour); server/glyphs/marks.js
 *   GET  /api/v1/marks?q=&set=&limit=   one search over every set, nearest first, each with its addresses and how a post
 *                                       names it ([[icon:twitch]]); open, cached
 *   GET  /icons?q=&set=                 the same search on the page (part=results: the list alone, for the finder)
 *   GET  /icons/<brand|ai|site>/<name>  a logo's page: source, guidelines, licence, a file maker and "Use it";
 *                                       ?part=use (also /icons/icon/<name>) is "Use it" alone, for the sheet on /icons
 */
const express = require('express');
const { http, serviceAuth, capabilities } = require('openvibe-contracts');
const glyphs = require('openvibe-shared/glyphs');
const { asyncRouter } = require('./router');
const { send, baseUrl } = require('../render/layout');
const { writeAllowed, sameOrigin } = require('./same-origin');
const nodeCrypto = require('crypto');
const { iconsPage, glyphsJson } = require('../views/icons');
const { glyphPage, faAlternativePage, kitPage, migratePage } = require('../views/icon-page');
const aliases = require('../glyphs/aliases');
const kits = require('../glyphs/kits');
const ex = require('../glyphs/export');
const { createGlyphDrafts } = require('../glyphs/drafts');
const { createReferenceSearch, rightsOf } = require('../glyphs/references');
const { suggest } = require('../glyphs/suggest');
const { createGlyphPrice } = require('../glyphs/price');
const formats = require('../glyphs/formats');
const webParity = require('../glyphs/web-parity');
const { siteMarks } = require('../glyphs/site-marks');
const { siteMarksPage } = require('../views/site-marks');
const marks = require('../glyphs/marks');
const markUse = require('../glyphs/use');
const { resultsHtml, usePanel, markPage } = require('../views/mark-use');
const SHARED_VERSION = require('openvibe-shared/package.json').version;
const CONTRACTS_VERSION = require('openvibe-contracts/package.json').version;
const fs = require('fs');

// The web component, read once: a stable address other sites put in a <script> tag, so a day's cache, not immutable.
let ovIconJs = null;
const ovIcon = () => (ovIconJs = ovIconJs || fs.readFileSync(webParity.SCRIPT, 'utf8'));
const OPEN = { 'Access-Control-Allow-Origin': '*', 'Cross-Origin-Resource-Policy': 'cross-origin' };

function createIconRoutes(ctx) {
    const { config, s, ai, log = console } = ctx;
    const guestCaps = config.glyphGuests || { perGuest: 2, perAddress: 4, daily: 25 };
    const referenceSearch = ctx.referenceSearch || createReferenceSearch({ config });
    // Each reference with what its licence allows (plan 291), the same in the list of drafts and in a new draft's answer.
    const referencesOut = (refs) => (Array.isArray(refs) ? refs : []).map((ref) => ({ ...ref, rights: rightsOf(ref && ref.license) }));
    const drafts = ctx.glyphDrafts || createGlyphDrafts({ db: s.db, ai, guests: guestCaps, referenceSearch, codes: config.codes || null });
    // The ways to draw (methods.js) and what each runs on: Exchange's models by kind and Codes' coding agents.
    const iconMethods = require('../glyphs/methods');
    const methodOptions = (token = null) => iconMethods.options({ ai, codes: config.codes || null, log, token }).catch(() => iconMethods.unreadOptions());
    const tokenOf = (req) => req.token || (req.viewer && req.viewer.token) || null;
    /** A request's way and picks, by id: each pick is looked up in the lists, never taken as given. The lists go with
     *  them (ways), so the draft is refused by the same lists the page offered from. */
    async function picksOf(body = {}, token = null) {
        const o = await methodOptions(token);
        const pick = (list, id) => (id ? list.find((m) => m.id === String(id)) || null : null);
        const method = iconMethods.METHOD_IDS.includes(String(body.method || '')) ? String(body.method) : 'auto';
        const harness = body.harness && o.harnesses.some((h) => h.id === String(body.harness)) ? String(body.harness) : null;
        return { method, model: pick(o.models.draw, body.model), image: pick(o.models.image, body.image), judge: pick(o.models.vision, body.judge), harness, ways: o };
    }
    const glyphPrice = ctx.glyphPrice || createGlyphPrice({ ai, log });
    // A guest (L50 step 5): a random id in an httpOnly cookie, stored only as a keyed hash; the address only as a hash
    // salted with the day. The key is the service's own secret (a new one each start where none is set: development).
    const GUEST_COOKIE = 'ovd_guest';
    const guestKey = (config.oauth && config.oauth.clientSecret) ? `glyph-guest:${config.oauth.clientSecret}` : nodeCrypto.randomBytes(32).toString('hex');
    const keyed = (v) => nodeCrypto.createHmac('sha256', guestKey).update(String(v)).digest('hex').slice(0, 40);
    const guestOf = (req, res, { make = false } = {}) => {
        let raw = String((req.cookies && req.cookies[GUEST_COOKIE]) || '');
        if (!/^[0-9a-f]{32}$/.test(raw)) {
            if (!make) return null;
            raw = nodeCrypto.randomBytes(16).toString('hex');
            res.cookie(GUEST_COOKIE, raw, { httpOnly: true, sameSite: 'lax', secure: /^https:/.test(String(config.baseUrl || '')), maxAge: 365 * 86400 * 1000, path: '/icons' });
        }
        // The caps count the last 24 hours, so the address counts under today's hash and yesterday's: with today's
        // alone, a connection's count went back to 0 at midnight UTC (main went red on a run that crossed it, 12-23).
        const t = Number((ctx.now || Date.now)());
        const at = (ms) => keyed(`${new Date(ms).toISOString().slice(0, 10)}|${req.ip || ''}`);
        return { id: keyed(raw), ipHash: at(t), ipHashes: [at(t), at(t - 86400000)] };
    };
    // Cloudflare Turnstile, when both keys are set: the guest form carries its widget and the token is checked here.
    const turnstileOn = !!(guestCaps.turnstileSiteKey && guestCaps.turnstileSecret);
    async function turnstileOk(req) {
        if (!turnstileOn) return true;
        const token = String((req.body || {})['cf-turnstile-response'] || '');
        if (!token || token.length > 2048) return false;
        try {
            const r = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
                method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' },
                body: new URLSearchParams({ secret: guestCaps.turnstileSecret, response: token, ...(req.ip ? { remoteip: req.ip } : {}) }).toString(),
                signal: AbortSignal.timeout(5000),
            });
            const j = await r.json().catch(() => ({}));
            return j.success === true;
        } catch { return false; }
    }
    const r = asyncRouter();
    const form = express.urlencoded({ extended: false, limit: '8kb' });
    const subjectOf = (req) => (req.viewer && req.viewer.kind === 'user' ? req.viewer.subject : null);
    const isAdmin = (req) => !!(req.viewer && req.viewer.kind === 'user' && req.viewer.role === 'admin');
    const problem = (res, req, status, code, detail) => http.sendProblem(res, status, code, { detail, ctx: req.ov });
    const back = (res, q) => res.redirect(303, `/icons?${new URLSearchParams(q)}#draw`);
    // The corner of the ground (AB.29): the four names, or the URL is refused with a plain message. Everything else
    // is clamped, but a corner that is not one of the four is a mistake worth saying so about.
    const badRounding = (req) => {
        const raw = req.query.rounding;
        if (raw == null || String(raw).trim() === '') return null;
        return ex.ROUNDINGS.includes(String(raw))
            ? null
            : `rounding must be one of: ${ex.ROUNDINGS.join(', ')}\n`;
    };
    const serviceDrafts = new Map();

    // First-party requests use the same staff review queue as the icon form.
    r.post('/api/v1/glyphs/drafts', express.json({ limit: '2kb' }), async (req, res) => {
        res.set('Cache-Control', 'no-store');
        const header = String(req.headers.authorization || '');
        if (!header.startsWith('Bearer ')) return problem(res, req, 401, 'token.required', 'A service token is required.');
        const publicKey = ctx.keys.get();
        if (!publicKey) return problem(res, req, 503, 'identity.unavailable', 'The Network signing key is unavailable.');
        const verified = serviceAuth.verifyServiceToken(header.slice(7).trim(), {
            publicKey, issuer: config.networkIssuer, audience: 'openvibe.design',
        });
        if (!verified.ok) return problem(res, req, 401, verified.code || 'token.invalid', 'The service token did not verify.');
        const claims = verified.claims;
        if (claims.actor_type !== 'service' || !/^svc:[a-z0-9_-]+$/.test(String(claims.sub || '')) ||
            !capabilities.grants(claims.cap, 'design.glyph.draft')) {
            return problem(res, req, 403, 'capability.denied', 'This service cannot request glyph drafts.');
        }
        const name = String(req.body?.name || '').trim().toLowerCase();
        const sentence = String(req.body?.sentence || '').trim();
        if (!req.body || typeof req.body !== 'object' || Object.keys(req.body).some((k) => !['name', 'sentence'].includes(k)) ||
            !/^[a-z][a-z0-9-]{1,31}$/.test(name) || sentence.length < 3 || sentence.length > 200) {
            return problem(res, req, 422, 'design.glyph_draft_invalid', 'Use a short glyph name and a sentence up to 200 characters.');
        }
        const subject = `service:${claims.sub.slice(4)}`;
        const key = `${subject}:${name}`;
        const run = async () => {
            const prior = await s.db.many("SELECT id,status FROM glyph_drafts WHERE subject=$1 AND name=$2 AND status IN ('draft','approved') ORDER BY created_at DESC LIMIT 8", [subject, name]);
            if (prior.length) return { name, status: prior.some((d) => d.status === 'approved') ? 'approved' : 'pending',
                draft_ids: prior.map((d) => d.id).sort(), created: false };
            // No ways passed: a service never picks one; Auto runs on AI's own route for design.icon (not on the page).
            const out = await drafts.draft({ subject, name, sentence, service: true });
            if (!out.kept.length) throw Object.assign(new Error('No candidate passed the glyph checks.'), { status: 503 });
            return { name, status: 'pending', draft_ids: out.kept.map((d) => d.id).sort(), created: true };
        };
        if (!serviceDrafts.has(key)) serviceDrafts.set(key, run().finally(() => serviceDrafts.delete(key)));
        try {
            const result = await serviceDrafts.get(key);
            return res.status(result.created ? 201 : 200).json(result);
        } catch (err) {
            if (!err.status || err.status >= 500) log.warn('[OpenVibe.Design] service glyph draft failed:', err && err.message);
            return problem(res, req, err.status && err.status < 500 ? err.status : 503,
                err.status === 429 ? 'design.glyph_draft_limit' : 'design.glyph_draft_unavailable',
                err.status && err.status < 500 ? err.message : 'The glyph draft is unavailable.');
        }
    });

    r.get('/icons', async (req, res) => {
        const q = String(req.query.q || '').slice(0, 100);
        // One search over every set (2027-01-02): ?q=&set= answers on the page itself, so it works without script;
        // part=results is the same list alone, for the finder as it types.
        const set = marks.SETS.includes(String(req.query.set || '')) ? String(req.query.set) : '';
        const searching = !!q.trim() || (set && set !== 'icon');
        const results = searching ? resultsHtml(marks.search(q, { set, limit: 60 }), { q: q.trim(), set }) : '';
        if (req.query.part === 'results') return res.set('Cache-Control', 'public, max-age=3600').set('X-Robots-Tag', 'noindex').type('html').send(results);
        const subject = subjectOf(req);
        const reviewer = isAdmin(req);
        const guest = subject ? null : guestOf(req, res);
        const [mine, waiting, price, ways] = await Promise.all([
            subject ? drafts.list({ subject, limit: 24 }).catch(() => []) : guest ? drafts.list({ subject: `guest:${guest.id}`, limit: 24 }).catch(() => []) : [],
            reviewer ? drafts.list({ status: 'draft', limit: 60 }).catch(() => []) : [],
            glyphPrice.get().catch(() => null),
            methodOptions(subject ? tokenOf(req) : null),
        ]);
        const notice = req.query.drafted != null ? (Number(req.query.drafted) ? `${Number(req.query.drafted)} candidate${Number(req.query.drafted) === 1 ? '' : 's'} drawn: they wait for review below.` : 'No candidate passed the checks this time: try saying more about it.') : req.query.reviewed ? `Draft ${String(req.query.reviewed).slice(0, 20)}.` : '';
        const draw = /^[a-z][a-z0-9-]{1,31}$/.test(String(req.query.draw || '')) ? String(req.query.draw) : '';
        const drawing = /^[A-Za-z0-9_-]{1,64}$/.test(String(req.query.drawing || '')) && subject ? String(req.query.drawing) : '';
        send(res, 200, iconsPage({ base: baseUrl(), mine, drafts: waiting, reviewer, notice, error: String(req.query.error || '').slice(0, 200), draw, q, set, results, price, ways, signedIn: !!subject, drawing, guest: !subject ? { perDay: guestCaps.perGuest, turnstile: turnstileOn ? guestCaps.turnstileSiteKey : '' } : null }), { viewer: req.viewer, ...(guest ? { cacheControl: 'private, no-store' } : {}) });
    });

    r.get('/icons/font-awesome-alternative', (req, res) => send(res, 200, faAlternativePage({ base: baseUrl() }), { viewer: req.viewer }));

    // The site mark receipt (plan 292): each live site's ring mark, glyph and solid twin in the packages this build pins.
    r.get('/icons/marks', (req, res) => send(res, 200, siteMarksPage({ receipt: siteMarks(), shared: SHARED_VERSION }), { viewer: req.viewer }));
    r.get('/api/v1/glyphs/marks', (req, res) => res.set(OPEN).set('Cache-Control', 'public, max-age=3600').json({ shared: SHARED_VERSION, contracts: CONTRACTS_VERSION, ...siteMarks() }));

    // Switching from another set (L50 step 4). The text is only read, never stored, fetched from or run.
    const bigForm = express.urlencoded({ extended: false, limit: '450kb' });
    r.get('/icons/migrate', (req, res) => send(res, 200, migratePage({ base: baseUrl() }), { viewer: req.viewer }));
    r.post('/icons/migrate', bigForm, (req, res) => {
        if (!writeAllowed(req, config)) return res.status(403).send('Open this form on openvibe.design.');
        const text = String((req.body || {}).text || '').slice(0, 400000);
        send(res, 200, migratePage({ base: baseUrl(), text, found: aliases.scan(text) }), { viewer: req.viewer, cacheControl: 'private, no-store' });
    });
    r.options('/api/v1/glyphs/migrate', (_req, res) => res.set(OPEN).set('Access-Control-Allow-Methods', 'POST, OPTIONS')
        .set('Access-Control-Allow-Headers', 'Content-Type').set('Access-Control-Max-Age', '86400').status(204).end());
    r.post('/api/v1/glyphs/migrate', (req, res) => {
        res.set(OPEN).set('Cache-Control', 'no-store');
        const text = req.body && typeof req.body.text === 'string' ? req.body.text : null;
        if (text == null) return problem(res, req, 422, 'design.invalid', 'Send { "text": "…" }: a page, a template or code, up to 64 KB.');
        const found = aliases.scan(text);
        res.json({ count: found.length, matched: found.filter((f) => f.glyph || f.brand).length, icons: found });
    });

    // Kits: a font with only the glyphs a site uses (L32 I5). The form posts the picks; the link form is for a build step.
    const sendKit = async (req, res, choice) => {
        let parsed;
        try { parsed = kits.parse(choice); } catch (err) {
            if (req.method === 'POST') return send(res, 422, kitPage({ picked: [], name: choice.name, fa: choice.fa != null, error: err.message }), { viewer: req.viewer });
            return res.status(422).type('text/plain').send(`${err.message}\n`);
        }
        const out = await kits.build(parsed);
        res.set('Cache-Control', req.method === 'GET' ? 'public, max-age=86400' : 'no-store').set('Access-Control-Allow-Origin', '*')
            .type('application/zip').attachment(`ov-glyphs-kit-${parsed.slug}.zip`).send(out.zip);
    };
    r.get('/icons/kit', (req, res) => {
        const picked = String(req.query.names || '').split(',').map((n) => n.trim()).filter((n) => glyphs.path(n));
        send(res, 200, kitPage({ picked, name: String(req.query.name || '').slice(0, 40) }), { viewer: req.viewer });
    });
    r.post('/icons/kit', form, (req, res) => sendKit(req, res, { names: (req.body || {}).names, name: (req.body || {}).name, fa: (req.body || {}).fa }));
    r.get('/icons/kit.zip', (req, res) => sendKit(req, res, { names: req.query.names, name: req.query.name, fa: req.query.fa }));

    r.get('/icons/pack/:file', (req, res, next) => {
        const file = req.params.file;
        res.set('Cache-Control', 'public, max-age=86400').set('Access-Control-Allow-Origin', '*');
        if (file === 'ov-glyphs-svg.zip') return res.type('application/zip').attachment(file).send(ex.zip());
        if (file === 'ov-icon-motion.css') return res.type('text/css').send(require('../glyphs/motion').CSS);
        const p = Object.prototype.hasOwnProperty.call(ex.PACK, file) && ex.PACK[file];
        if (!p) return next();
        res.type(p.type).attachment(file).sendFile(p.path, (err) => { if (err && !res.headersSent) next(); });
    });

    // Every export beside the fonts against the one code-point list: what each lacks, adds or draws differently.
    r.get('/api/v1/glyphs/parity/exports', (_req, res) => {
        res.set(OPEN).set('Cache-Control', 'public, max-age=86400').json(require('../glyphs/export-parity').current());
    });

    // The glyphs as npm packages (server/glyphs/npm.js): npm i https://openvibe.design/icons/npm/openvibe-icons-react.tgz
    r.get('/icons/npm/:file', (req, res, next) => {
        const body = require('../glyphs/npm').tarball(String(req.params.file || ''));
        if (!body) return next();
        res.set('Cache-Control', 'public, max-age=86400').set('Access-Control-Allow-Origin', '*').attachment(req.params.file).type('application/gzip').send(body);   // attachment() would type it by extension
    });

    // Every glyph as a CSS class (L50: "a CSS file of every mask class"): <i class="icon-search"></i> paints the glyph in
    // the text's colour through a mask, with no markup and no script; add "is-solid" for the solid drawing where there is
    // one. ?names=search,heart keeps the file to those. One rule carries the shape; each glyph only sets its picture.
    let iconsCss = null;
    r.get('/icons.css', (req, res) => {
        const want = String(req.query.names || '').split(',').map((x) => x.trim()).filter((x) => ex.NAME.test(x) && glyphs.path(x));
        const body = want.length ? formats.iconsCss([...new Set(want)]) : (iconsCss = iconsCss || formats.iconsCss(glyphs.NAMES));
        res.set(OPEN).set('Cache-Control', 'public, max-age=86400').type('text/css').send(body);
    });

    r.get(['/ov-icon.js', '/icons.js'], (_req, res) => {
        res.set(OPEN).set('Cache-Control', 'public, max-age=86400').type('application/javascript').send(ovIcon());
    });

    // The logos beside the icons (2027-01-02): one address per mark, the same choices as /icons/<name>.svg.
    r.get('/icons/:set/:file', (req, res, next) => {
        const m = /^([a-z0-9][a-z0-9-]{0,40})(?:\.(svg|png))?$/.exec(req.params.file);
        if (!m || !marks.SETS.includes(req.params.set)) return next();
        // No file type: the mark's page (a glyph has its own at /icons/<name>), or part=use, the "Use it" the sheet opens.
        if (!m[2]) {
            const entry = marks.one(req.params.set, m[1]);
            if (!entry) return next();
            const choice = markUse.choiceOf(req.query);
            if (req.query.part === 'use') {
                return res.set('Cache-Control', 'public, max-age=3600').set('X-Robots-Tag', 'noindex').type('html').send(usePanel({ entry, choice, base: baseUrl() }));
            }
            if (entry.set === 'icon') return res.redirect(301, `/icons/${entry.name}`);
            return send(res, 200, markPage({ entry, choice, opts: req.query, base: baseUrl() }), { viewer: req.viewer });
        }
        if (req.params.set === 'icon') return next();
        const bad = badRounding(req);
        if (bad) return res.status(400).type('text/plain').send(bad);
        const d = marks.draw(req.params.set, m[1], req.query);
        if (!d) return next();
        res.set('Cache-Control', 'public, max-age=86400').set(OPEN);
        if (m[2] === 'svg') return res.type('image/svg+xml').send(d.svg);
        try { res.type('image/png').send(marks.png(req.params.set, m[1], req.query)); } catch (err) {
            log.warn('[OpenVibe.Design] mark PNG failed:', err && err.message);
            res.status(500).set('Cache-Control', 'no-store').type('text/plain').send('That PNG could not be drawn.');
        }
    });
    // One search over every set: our glyphs, the brands, the AI makers and our sites. The same words give the same
    // answer until a release, so it is kept here as well as in caches.
    const found = new Map();
    r.get('/api/v1/marks', (req, res) => {
        const q = String(req.query.q || '').slice(0, 100), set = String(req.query.set || '').slice(0, 40);
        const limit = Math.min(Math.max(Number(req.query.limit) || 24, 1), 100);
        const key = `${q.trim().toLowerCase()}|${set}|${limit}`;
        if (!found.has(key)) {
            const base = baseUrl();
            const at = (e, ext) => `${base}/icons/${e.set === 'icon' ? '' : `${e.set}/`}${e.name}.${ext}`;
            found.set(key, { query: q, set: set || 'all', marks: marks.search(q, { set, limit }).map((e) => ({
                set: e.set, name: e.name, title: e.title, color: e.color, svg: at(e, 'svg'), png: at(e, 'png'), use: e.use,
                page: `${base}/icons/${e.set === 'icon' ? '' : `${e.set}/`}${e.name}`,
                ...(e.rights ? { source: e.rights.source, guidelines: e.rights.guidelines, licence: e.rights.licence } : {}),
            })) });
            if (found.size > 500) found.delete(found.keys().next().value);
        }
        res.set('Cache-Control', 'public, max-age=3600').set(OPEN).json(found.get(key));
    });

    r.get('/icons/:name/favicon.zip', (req, res, next) => {
        const name = req.params.name;
        if (!ex.NAME.test(name) || !glyphs.path(name)) return next();
        const bad = badRounding(req);
        if (bad) return res.status(400).type('text/plain').send(bad);
        const q = { ...formats.FAVICON, ...req.query };
        res.set(OPEN).set('Cache-Control', 'public, max-age=86400').type('application/zip').attachment(`${name}-favicon.zip`)
            .send(formats.faviconZip(name, ex.options(q)));
    });

    r.get('/icons/:file', (req, res, next) => {
        const m = /^([a-z][a-z0-9-]{0,40})(?:\.(svg|png|mjs|xml))?$/.exec(req.params.file);
        if (!m || !glyphs.path(m[1])) return next();
        const bad = badRounding(req);
        if (bad) return res.status(400).type('text/plain').send(bad);
        const [, name, kind] = m;
        const opts = ex.options(req.query);
        if (!kind) {
            const useIt = { entry: marks.one('icon', name), choice: markUse.choiceOf(req.query) };
            return send(res, 200, glyphPage({ base: baseUrl(), name, opts, useIt: useIt.entry ? useIt : null }), { viewer: req.viewer });
        }
        res.set('Cache-Control', 'public, max-age=86400').set(OPEN);
        if (kind === 'mjs') return res.type('text/javascript').send(formats.esModule(name));
        if (kind === 'xml') return res.type('application/xml').send(formats.vectorDrawable(name, ex.options({ size: 24, ...req.query })));
        if (kind === 'svg') return res.type('image/svg+xml').send(ex.isDefault(opts) ? glyphs.svg(name, { size: 24, title: name }) : ex.svg(name, opts));
        try { res.type('image/png').send(ex.png(name, opts)); } catch (err) {
            log.warn('[OpenVibe.Design] glyph PNG failed:', err && err.message);
            res.status(500).set('Cache-Control', 'no-store').type('text/plain').send('That PNG could not be drawn.');
        }
    });

    r.post('/icons/draft', form, async (req, res) => {
        if (!writeAllowed(req, config)) return res.status(403).send('Open this form on openvibe.design.');
        const subject = subjectOf(req);
        let guest = null;
        if (!subject) {
            // A guest's post must come from this site (a cross-site form could spend the guests' day), and pass
            // Turnstile when it is on.
            if (!sameOrigin(req, config)) return res.status(403).send('Open this form on openvibe.design.');
            if (!await turnstileOk(req)) return back(res, { error: 'The check that you are a person did not pass: try again.', draw: String((req.body || {}).name || '') });
            guest = guestOf(req, res, { make: true });
        }
        try {
            const picks = subject ? await picksOf(req.body || {}, tokenOf(req)) : { method: iconMethods.METHOD_IDS.includes(String((req.body || {}).method || '')) ? String(req.body.method) : 'auto', ways: await methodOptions(null) };
            const out = await drafts.draft({ subject, guest, name: (req.body || {}).name, sentence: (req.body || {}).sentence, choice: req.body.choice ? JSON.parse(req.body.choice) : null, ...picks, token: subject ? (req.token || (req.viewer && req.viewer.token) || null) : null });
            if (out.pending) return back(res, { drawing: out.pending.task, draw: String((req.body || {}).name || '') });
            back(res, { drafted: String(out.kept.length), draw: String((req.body || {}).name || '') });
        } catch (err) {
            if (!err.status || err.status >= 500) log.warn('[OpenVibe.Design] glyph draft failed:', err && err.message);
            back(res, { error: err.status && err.status < 500 ? err.message : 'Drawing did not work this time: try again in a minute.', draw: String((req.body || {}).name || '') });
        }
    });

    // SDK/API entry point for a full style family. API guests use the same-origin form and its Turnstile caps;
    // programmatic drafts require a signed-in Exchange/Network identity.
    r.post('/api/v1/glyphs/draft', express.json({ limit: '8kb' }), async (req, res) => {
        const subject = subjectOf(req);
        if (!subject) return problem(res, req, 401, 'design.sign_in_required', 'Sign in to draft glyphs through the API.');
        if (!writeAllowed(req, config)) return problem(res, req, 403, 'design.same_origin_required', 'Open this request from an authorized OpenVibe client.');
        try {
            const body = req.body || {};
            const picks = await picksOf(body, tokenOf(req));
            const out = await drafts.draft({ subject, name: body.name, sentence: body.sentence, styles: body.styles, sourceSvg: body.sourceSvg, choice: body.choice, ...picks, token: req.token || (req.viewer && req.viewer.token) || null });
            if (out.pending) return res.status(202).set('Cache-Control', 'private, no-store').json({ method: out.method, pending: out.pending });
            return res.status(201).set('Cache-Control', 'private, no-store').json({ method: out.method, kept: out.kept.map((d) => ({ ...d, references: referencesOut(d.references), references_lookup: d.references_lookup || null })), refused: out.refused });
        } catch (err) {
            if (!err.status || err.status >= 500) log.warn('[OpenVibe.Design] glyph API draft failed:', err && err.message);
            return problem(res, req, err.status || 500, /^design\./.test(String(err.code || '')) ? err.code : 'design.glyph_draft_failed', err.status && err.status < 500 ? err.message : 'The glyph could not be drafted.');
        }
    });

    // The ways to draw an icon and what each can run on (2026-11-16): Exchange's models by kind, Codes' coding agents.
    r.get('/api/v1/glyphs/methods', async (req, res) => {
        // Signed in, the lists carry the person's own keys and machines, so the answer is theirs alone.
        const token = subjectOf(req) ? tokenOf(req) : null;
        res.set('Cache-Control', token ? 'private, no-store' : 'public, max-age=120').set(OPEN).json(await methodOptions(token));
    });
    // A coding agent's drawing in progress: the page asks with the person's session; when the task has answered, its
    // drawings go through the gate and become drafts.
    r.get('/api/v1/glyphs/harness/:task', async (req, res) => {
        res.set('Cache-Control', 'private, no-store');
        const subject = subjectOf(req);
        const token = req.token || (req.viewer && req.viewer.token) || null;
        if (!subject || !token) return problem(res, req, 401, 'design.sign_in_required', 'Sign in to follow your drawing.');
        try {
            const out = await drafts.finishHarness({ subject, token, task: String(req.params.task || '').slice(0, 64) });
            return res.json({ state: out.state, done: !['queued', 'placed', 'running'].includes(out.state), kept: (out.kept || []).length, refused: out.refused || [] });
        } catch (err) { return problem(res, req, err.status || 502, 'design.harness_failed', err.message || 'The coding agent could not be reached.'); }
    });

    r.post('/icons/drafts/:id/review', form, async (req, res) => {
        if (!writeAllowed(req, config)) return res.status(403).send('Open this form on openvibe.design.');
        if (!isAdmin(req)) return res.status(403).send('Only an admin reviews drafts.');
        try {
            const row = await drafts.review({ id: req.params.id, action: (req.body || {}).action, reviewer: subjectOf(req) });
            back(res, { reviewed: row.status });
        } catch (err) { back(res, { error: err.message }); }
    });

    r.get('/api/v1/glyphs', (req, res) => {
        res.set('Cache-Control', 'public, max-age=300').set(OPEN);
        if (req.query.names == null) return res.json(glyphsJson());
        // Just the names asked for (<ov-icon> asks for a page's in one go), in any set's name (L50 step 4): "gear", its Font
        // Awesome name, "lucide:settings", "material:delete" or a bare "settings" (aliases.lookup).
        const out = aliases.lookup(req.query.names);
        res.json({ count: out.length, glyphs: out });
    });
    // Code-point parity (plan 147): every WOFF2, TTF and OTF this site serves, each Unicode map read from its bytes and
    // held to the glyph set and glyph-codepoints.json, each mapped glyph's outline read; a font that misses a glyph, maps one to
    // an empty outline or maps a stray code point is named, and a style with blanks is marked incomplete. The
    // files change only with a release, so a day's cache.
    r.get('/api/v1/glyphs/parity', (req, res) => {
        res.set('Cache-Control', 'public, max-age=86400').set(OPEN).json(require('../glyphs/parity').report());
    });
    // The same code points held to /icons.css, <ov-icon> (its script and the lookup it asks) and the PNGs in each
    // favicon set (glyphs/web-parity.js). Built once, off the event loop's back; a build that fails answers 503, not "ok".
    r.get('/api/v1/glyphs/parity/web', async (req, res) => {
        try {
            const out = await webParity.current();
            res.set('Cache-Control', 'public, max-age=86400').set(OPEN).json(out);
        } catch (err) {
            log.warn('[OpenVibe.Design] web export parity failed:', err && err.message);
            res.set(OPEN);
            return problem(res, req, 503, 'design.parity_unavailable', 'The web export check could not run just now.');
        }
    });
    // The icons for a button's words (plan L32 I2): free keyword ranking first; ?rank=1 asks a small model when the
    // words are new. The answer is cached for half an hour, so a page can ask as a person types.
    r.get('/api/v1/glyphs/suggest', async (req, res) => {
        const label = String(req.query.label || '').trim().slice(0, 120);
        if (!label) return problem(res, req, 422, 'design.suggest_label_required', 'Send ?label= the words on the button, up to 120 characters.');
        const context = String(req.query.context || '').trim().slice(0, 160);
        const limit = Math.min(Math.max(Number(req.query.limit) || 8, 1), 24);
        // A model call costs: only this site's own pages may ask for one (the free keyword answer stays public).
        const rank = (req.query.rank === '1' || req.query.rank === 'true') && sameOrigin(req, config);
        const person = subjectOf(req);
        try {
            const out = await suggest(label, { context, limit, rank, ai, person });
            const price = glyphPrice.peek();
            res.set('Cache-Control', rank || person ? 'private, no-store' : 'public, max-age=120').set(OPEN).json({ ...out, ...(price ? { draft_price: price } : {}) });
        } catch (err) {
            log.warn('[OpenVibe.Design] glyph suggest failed:', err && err.message);
            return problem(res, req, 503, 'design.suggest_unavailable', 'Suggestions are unavailable for a moment.');
        }
    });
    r.get('/api/v1/glyphs/search', (req, res) => {
        const q = String(req.query.q || '').slice(0, 100);
        const names = aliases.search(q, Math.min(Math.max(Number(req.query.limit) || 24, 1), 60));
        res.set('Cache-Control', 'public, max-age=300').set(OPEN).json({ query: q, glyphs: names.map((name) => ({ name, svg: glyphs.path(name), solid: glyphs.solid(name) || '' })) });
    });
    // How exact a drawing's geometry is (2026-11-16): POST { svg, name? } → its symmetry scores, the centre offset and
    // what a drawing of that name is meant to keep and does not. The drawing is checked and rebuilt first (validate.js).
    r.post('/api/v1/glyphs/check', express.json({ limit: '8kb' }), (req, res) => {
        const body = req.body && typeof req.body === 'object' ? req.body : {};
        const cleaned = require('../glyphs/validate').clean(String(body.svg || ''));
        if (!cleaned.ok) return problem(res, req, 422, 'design.glyph_invalid', cleaned.why);
        const geo = require('../glyphs/geometry');
        const name = String(body.name || '').toLowerCase().slice(0, 32);
        const report = geo.check(cleaned.svg, { expect: geo.expectFor(name) });
        // The mirror snap is offered only when it makes the drawing more symmetric (a side off by more than the snap's
        // reach can come out worse).
        const snapped = geo.snapMirror(cleaned.svg);
        const better = snapped.moved && geo.check(snapped.svg).scores['mirror ↔'] > report.scores['mirror ↔'];
        res.set('Cache-Control', 'no-store').set(OPEN).json({ ...report, expect: geo.expectFor(name), snap: better ? { svg: snapped.svg, moved: snapped.moved } : null });
    });
    // Exact shapes (2026-11-16): GET /api/v1/glyphs/shapes/gear?teeth=8 → { svg } computed point by point.
    r.get('/api/v1/glyphs/shapes/:shape', (req, res) => {
        const { SHAPES } = require('../glyphs/shapes');
        const make = SHAPES[String(req.params.shape || '').toLowerCase()];
        if (!make) return problem(res, req, 404, 'design.shape_unknown', `The shapes are ${Object.keys(SHAPES).join(', ')}.`);
        const q = Object.fromEntries(Object.entries(req.query || {}).map(([k, v]) => [k, String(v).slice(0, 12)]));
        res.set('Cache-Control', 'public, max-age=3600').set(OPEN).json({ shape: req.params.shape, svg: make(q) });
    });
    r.get('/api/v1/glyphs/:name', (req, res, next) => {
        const name = aliases.resolve(String(req.params.name || '').toLowerCase());
        if (!name) return next();
        const style = String(req.query.style || 'regular').toLowerCase();
        const widths = { thin: 1, light: 1.5, regular: 2, bold: 2.5, line: 2, solid: null, duotone: 2 };
        if (!Object.prototype.hasOwnProperty.call(widths, style)) return problem(res, req, 422, 'design.invalid_style', 'style is thin, light, regular, bold, solid or duotone.');
        const line = glyphs.path(name), solid = glyphs.solid(name) || '';
        if (style === 'solid' && !solid) return problem(res, req, 404, 'design.glyph_style_missing', 'This glyph does not have a solid drawing yet.');
        const drawing = style === 'solid' ? solid : line;
        res.set('Cache-Control', 'public, max-age=300').set(OPEN).json({ name, style, svg: drawing, solid,
            strokeWidth: widths[style], underlay: style === 'duotone' ? solid : '', underlayOpacity: style === 'duotone' && solid ? 0.2 : 0 });
    });
    r.get('/api/v1/glyphs/drafts', async (req, res) => {
        const status = String(req.query.status || 'approved');
        if (status !== 'approved' && !isAdmin(req)) return problem(res, req, 403, 'design.glyph_drafts_private', 'Only approved drafts are public.');
        if (!['approved', 'draft', 'rejected'].includes(status)) return problem(res, req, 422, 'design.invalid', 'status is approved, draft or rejected.');
        const rows = await drafts.list({ status, limit: 500 });
        res.set('Cache-Control', status === 'approved' ? 'public, max-age=300' : 'private, no-store').json({ drafts: rows.map((d) => ({ id: d.id, name: d.name, sentence: d.sentence, svg: d.svg, solid_svg: d.solid_svg || null, styles: d.styles_json || [], references: referencesOut(d.references_json), references_lookup: d.references_lookup || null, model: d.model, status: d.status, created_at: d.created_at, reviewed_at: d.reviewed_at })) });
    });
    return r;
}

module.exports = { createIconRoutes };
