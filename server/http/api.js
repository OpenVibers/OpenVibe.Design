'use strict';

/**
 * The theme API proxy: OpenVibe.Design signs the person in and forwards their theme calls to OpenVibe.Network's
 * /api/themes, with the access token from the httpOnly design_at cookie as a Bearer. The token is never logged,
 * echoed, put in a URL or sent anywhere but the configured Network.
 *
 *   GET  /api/themes                              public catalogue, cached in memory for 5 minutes
 *   GET  /api/themes/:idOrSlug                    one public theme
 *   GET  /api/me/theme                            Network GET /api/themes/me/active → { theme_id, theme, custom_variables }
 *   PUT  /api/me/theme                            Network PUT /api/themes/me with source 'studio'
 *   GET  /api/me/theme/history                    Network GET /api/themes/me/history
 *   POST /api/me/theme/history/:id/restore        Network's restore (id a positive integer)
 *   POST /api/themes/submit                       Network POST /api/themes
 *   GET  /api/me/theme/overrides                  Network GET /api/themes/me/overrides (a theme for one site)
 *   PUT|DELETE /api/me/theme/overrides/:service   Network's PUT|DELETE /api/themes/me/overrides/:service
 *   GET  /api/v1/tokens                           the export targets and the token names (OpenVibe Tokens)
 *   GET  /api/v1/components                       design.component@1 entries from the component registry
 *   GET  /api/v1/components/:name                 one entry, with its default example's markup
 *   POST /api/v1/components/validate              { doc } → { ok, errors }: a kit document checked against it
 *   GET  /api/v1/tokens/:idOrSlug?format=&both=&download=   a theme as code: css, tailwind, compose, swiftui, flutter,
 *                                                 figma or json (DTCG); both=0 leaves out its other half; download=1
 *                                                 names a file
 *
 * Writes need the request's Origin to be this site's own origin (CSRF), otherwise 403 design.cross_site. A Network
 * 4xx answer is passed through with its status and body; a Network failure is 502. Everything under /api/me is
 * private, no-store.
 */
const { http } = require('openvibe-contracts');
const { asyncRouter } = require('./router');
const { ACCESS_COOKIE } = require('../auth/sso');
const { ownOrigin, bearer, requireSameOrigin } = require('./same-origin');
const themeTokens = require('../tokens');
const components = require('openvibe-shared/components');
const legacyRegistry = require('../components/registry');
const changesView = require('../views/changes');

/** A Network 4xx answer, with its own status and body. A 2xx answer is passed through the same way. */
function passThrough(res, r) {
    res.status(r.status);
    if (r.contentType) res.set('Content-Type', r.contentType);
    if (r.status === 204 || (!r.text && r.data == null)) return res.end();
    return res.send(r.text || JSON.stringify(r.data));
}

function failure(res, req, err) {
    const r = err && err.response;
    if (r && r.status >= 400 && r.status < 500) return passThrough(res, r);
    return http.sendProblem(res, 502, 'network.unavailable', {
        detail: 'OpenVibe.Network did not answer. Try again in a moment.',
        ctx: req.ov,
    });
}

/** A Network answer: its 4xx status and body pass through; a 5xx (or no answer) is this service's 502. */
function forward(res, req, up) {
    if (up.status >= 500) return failure(res, req, { response: up });
    return passThrough(res, up);
}

function createApi(ctx) {
    const { config, catalog, log, registry } = ctx;
    const r = asyncRouter();
    // A cookie write needs a same-origin signal; a Bearer write is not cookie-authenticated and is left alone.
    const requireOrigin = requireSameOrigin(config, { detail: 'A change to a theme must come from openvibe.design itself.' });

    /**
     * The person's Network access token: the Bearer they sent, else the session the sign-in middleware verified (and
     * refreshed) for this request, else the old cookie. 12-08, the config agent's walk: "Use this theme" said "Sign in
     * again" to a signed-in person: a refreshed session writes the SDK's cookie and clears design_at, the only one read here.
     */
    function requireToken(req, res, next) {
        const token = bearer(req) || req.token || (req.cookies && req.cookies[ACCESS_COOKIE]);
        if (!token) {
            return http.sendProblem(res, 401, 'token.required', {
                detail: 'Sign in at openvibe.design to use your theme.',
                ctx: req.ov,
            });
        }
        req.themeToken = token;
        return next();
    }

    // /api/me/* is a person's own setting: no shared cache, no browser cache.
    r.use('/me', (_req, res, next) => { res.set('Cache-Control', 'private, no-store'); next(); });

    // ── Public catalogue ────────────────────────────────────
    r.get('/themes', async (req, res) => {
        try {
            const data = await catalog.list();
            res.set('Cache-Control', 'public, max-age=120');
            return res.json(data);
        } catch (err) {
            log.warn('[OpenVibe.Design] theme catalogue failed:', (err && err.message) || err);
            return failure(res, req, err);
        }
    });

    // ── OpenVibe Tokens: any public theme as code for every platform (public, cacheable) ──
    r.get('/v1/tokens', (req, res) => {
        res.set('Cache-Control', 'public, max-age=3600');
        return res.json({ targets: themeTokens.TARGETS.map(({ id, label, ext, lang }) => ({ id, label, ext, lang })), docs: 'https://openvibe.design/tokens' });
    });
    r.get('/v1/tokens/:idOrSlug', async (req, res) => {
        const format = String(req.query.format || 'json');
        const target = themeTokens.TARGETS.find((t) => t.id === format);
        if (!target) return http.sendProblem(res, 400, 'tokens.format', { detail: `format is one of ${themeTokens.TARGETS.map((t) => t.id).join(', ')}.`, ctx: req.ov });
        let list;
        try { list = await catalog.list(); } catch (err) { return failure(res, req, err); }
        const found = themeTokens.resolve(list.themes, req.params.idOrSlug, { both: req.query.both !== '0' });
        if (!found) return http.sendProblem(res, 404, 'theme.not_found', { detail: 'No public theme by that name.', ctx: req.ov });
        const body = themeTokens.compile(found.docs.length > 1 ? found.docs : found.docs[0], target.id);
        res.set('Cache-Control', 'public, max-age=600');
        res.type(`${target.type}; charset=utf-8`);
        if (req.query.download === '1') res.set('Content-Disposition', `attachment; filename="${themeTokens.fileName(found.docs[0], target.id)}"`);
        return res.send(body);
    });

    // ── Components: the registry as JSON, and a kit document checked against it (public; read-only) ──
    // Every release in the pinned openvibe-shared, with the pages and rules it touches (server/changes.js).
    r.get('/v1/changes', (req, res) => {
        res.set('Cache-Control', 'public, max-age=3600');
        res.set('Access-Control-Allow-Origin', '*');
        return res.json(changesView.changesJson(req.query));
    });

    r.get('/v1/components', async (req, res) => {
        const entries = await registry.list();
        res.set('Cache-Control', 'public, max-age=3600');
        return res.json({
            schema: 'design.component@1',
            version: 1,
            components: entries.map((entry) => entry.definition),
            examples: Object.fromEntries(entries.map((entry) => [entry.name, entry.examples])),
            kitComponents: components.SPECS,
            limits: components.LIMITS,
            preamble: components.PREAMBLE,
            docs: 'https://openvibe.design/components',
            llms: 'https://openvibe.design/llms.txt',
        });
    });
    // ── Suggestions for the one search field (ov-searchbox): components, rules and themes whose names match ──
    r.get('/v1/suggest', async (req, res) => {
        const q = String(req.query.q || '').trim().toLowerCase().slice(0, 80);
        const limit = Math.max(1, Math.min(12, Number(req.query.limit) || 8));
        res.set('Cache-Control', 'public, max-age=300');
        if (!q) return res.json({ sections: [] });
        const hit = (...words) => words.some((w) => String(w || '').toLowerCase().includes(q));
        const starts = (w) => (String(w || '').toLowerCase().startsWith(q) ? 0 : 1);
        const parts = legacyRegistry.COMPONENTS.filter((c) => hit(c.title, c.name, c.summary))
            .sort((a, b) => starts(a.title) - starts(b.title)).slice(0, limit)
            .map((c) => ({ label: c.title, url: `/components/${c.name}`, sub: c.summary.slice(0, 90), icon: 'page' }));
        const { RULES } = require('../rules/register');
        const rules = RULES.filter((x) => hit(x.rule, x.id)).slice(-limit).reverse()
            .map((x) => ({ label: x.rule.length > 70 ? `${x.rule.slice(0, 68)}…` : x.rule, url: `/rules#${x.id}`, sub: `Rule ${x.n} · ${x.decided}`, icon: 'page' }));
        let themes = [];
        try {
            const list = await catalog.list();
            themes = ((list && list.themes) || []).filter((t) => hit(t.name, t.slug)).slice(0, 4)
                .map((t) => ({ label: t.name, url: `/themes/${encodeURIComponent(t.slug)}`, sub: 'Theme', icon: 'place' }));
        } catch { /* the themes catalogue is away: components and rules still answer */ }
        return res.json({ sections: [
            { id: 'components', label: 'Components', items: parts },
            { id: 'rules', label: 'Rules', items: rules.slice(0, Math.max(2, limit - parts.length)) },
            { id: 'themes', label: 'Themes', items: themes },
        ].filter((s) => s.items.length) });
    });
    r.get('/v1/components/:name', async (req, res) => {
        const entry = await registry.get(req.params.name);
        if (entry) {
            res.set('Cache-Control', 'public, max-age=3600');
            return res.json({ schema: entry.definition.schema, component: entry.definition, examples: entry.examples });
        }
        // The designed interface pages shipped before the registry had storage; their definitions stay readable.
        const component = legacyRegistry.get(req.params.name);
        if (!component) return http.sendProblem(res, 404, 'design.component_not_found', { detail: 'No component by that name.', ctx: req.ov });
        res.set('Cache-Control', 'public, max-age=3600');
        return res.json({ schema: component.schema, component, examples: component.examples });
    });
    r.post('/v1/components/validate', (req, res) => {
        const doc = req.body && req.body.doc;
        const out = components.validate(doc);
        res.set('Cache-Control', 'no-store');
        return res.status(out.ok ? 200 : 422).json(out);
    });

    // A submission is a write: same-origin, signed in, and the same body Network expects.
    r.post('/themes/submit', requireOrigin, requireToken, async (req, res) => {
        const b = req.body && typeof req.body === 'object' ? req.body : {};
        const body = { name: b.name, slug: b.slug, description: b.description, mode: b.mode, variables: b.variables, tags: b.tags };
        try {
            const up = await catalog.request('', { method: 'POST', token: req.themeToken, body });
            return forward(res, req, up);
        } catch (err) {
            log.warn('[OpenVibe.Design] theme submission failed:', (err && err.message) || err);
            return failure(res, req, err);
        }
    });

    r.get('/themes/:idOrSlug', async (req, res) => {
        try {
            const up = await catalog.get(req.params.idOrSlug);
            if (up.ok) res.set('Cache-Control', 'public, max-age=120');
            return forward(res, req, up);
        } catch (err) {
            log.warn('[OpenVibe.Design] theme lookup failed:', (err && err.message) || err);
            return failure(res, req, err);
        }
    });

    // ── The signed-in person's theme ────────────────────────
    r.get('/me/theme', requireToken, async (req, res) => {
        try {
            const up = await catalog.request('/me/active', { token: req.themeToken });
            if (up.status >= 400) return forward(res, req, up);
            if (!up.ok) return failure(res, req, { response: up });
            const d = up.data || {};
            const out = {
                theme_id: d.theme_id === undefined ? null : d.theme_id,
                theme: d.theme === undefined ? null : d.theme,
                custom_variables: d.custom_variables === undefined ? null : d.custom_variables,
            };
            // Network's active answer names the theme; the page wants what it is. Ask the catalogue/detail only
            // when the answer did not carry the object itself, and never fail the read because of it.
            if (!out.theme && out.theme_id) {
                try {
                    const found = await catalog.get(out.theme_id, { token: req.themeToken });
                    if (found.ok && found.data && found.data.theme) out.theme = found.data.theme;
                } catch { /* the id is still useful without the object */ }
            }
            return res.json(out);
        } catch (err) {
            log.warn('[OpenVibe.Design] active theme failed:', (err && err.message) || err);
            return failure(res, req, err);
        }
    });

    r.put('/me/theme', requireOrigin, requireToken, async (req, res) => {
        const b = req.body && typeof req.body === 'object' ? req.body : {};
        const body = { theme_id: b.theme_id, custom_variables: b.custom_variables, source: 'studio' };
        try {
            const up = await catalog.request('/me', { method: 'PUT', token: req.themeToken, body });
            return forward(res, req, up);
        } catch (err) {
            log.warn('[OpenVibe.Design] saving the theme failed:', (err && err.message) || err);
            return failure(res, req, err);
        }
    });

    // A theme for one site (Network#419): list, set, remove. The service is a short lowercase id.
    const SITE = /^[a-z][a-z0-9-]{1,31}$/;
    r.get('/me/theme/overrides', requireToken, async (req, res) => {
        try { return forward(res, req, await catalog.request('/me/overrides', { token: req.themeToken })); } catch (err) { return failure(res, req, err); }
    });
    r.put('/me/theme/overrides/:service', requireOrigin, requireToken, async (req, res) => {
        if (!SITE.test(req.params.service)) return http.sendProblem(res, 400, 'theme.site', { detail: 'Not a site OpenVibe knows.', ctx: req.ov });
        const b = req.body && typeof req.body === 'object' ? req.body : {};
        try { return forward(res, req, await catalog.request(`/me/overrides/${req.params.service}`, { method: 'PUT', token: req.themeToken, body: { theme_id: b.theme_id } })); } catch (err) { return failure(res, req, err); }
    });
    r.delete('/me/theme/overrides/:service', requireOrigin, requireToken, async (req, res) => {
        if (!SITE.test(req.params.service)) return http.sendProblem(res, 400, 'theme.site', { detail: 'Not a site OpenVibe knows.', ctx: req.ov });
        try { return forward(res, req, await catalog.request(`/me/overrides/${req.params.service}`, { method: 'DELETE', token: req.themeToken })); } catch (err) { return failure(res, req, err); }
    });

    r.get('/me/theme/history', requireToken, async (req, res) => {
        try {
            const up = await catalog.request('/me/history', { token: req.themeToken });
            return forward(res, req, up);
        } catch (err) {
            log.warn('[OpenVibe.Design] theme history failed:', (err && err.message) || err);
            return failure(res, req, err);
        }
    });

    r.post('/me/theme/history/:id/restore', requireOrigin, requireToken, async (req, res) => {
        const id = String(req.params.id || '');
        const n = Number(id);
        if (!/^\d+$/.test(id) || !Number.isSafeInteger(n) || n < 1) {
            return http.sendProblem(res, 400, 'design.invalid_history_id', {
                detail: 'The history id must be a positive integer.',
                ctx: req.ov,
            });
        }
        try {
            const up = await catalog.request(`/me/history/${n}/restore`, { method: 'POST', token: req.themeToken });
            return forward(res, req, up);
        } catch (err) {
            log.warn('[OpenVibe.Design] restoring a theme failed:', (err && err.message) || err);
            return failure(res, req, err);
        }
    });

    return r;
}

module.exports = { createApi, ownOrigin };
