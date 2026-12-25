'use strict';
/**
 * The overlay lint on OpenVibe.Live's own overlay pages (plan 288), for Live's dashboard to show beside each scene link:
 *
 *   GET /api/v1/overlays/lint?kind=scene|alert&theme=<built-in theme>   the page's contrast over the synthetic scene and
 *                                                                       its motion budget, in that theme
 *
 * Open to any origin and cached five minutes. 400 overlay.kind_unknown, 404 overlay.theme_unknown, and 503
 * overlay.page_unreadable when Live's page could not be read: a report is only ever about a page that was read.
 */
const { http } = require('openvibe-contracts');
const { asyncRouter } = require('./router');

const STATUS = { 'overlay.kind_unknown': 400, 'overlay.theme_unknown': 404, 'overlay.page_unreadable': 503 };

function createOverlaysApi(ctx) {
    const { overlayLint, log } = ctx;
    const r = asyncRouter();
    r.get('/lint', async (req, res) => {
        res.set('Access-Control-Allow-Origin', '*');
        try {
            const report = await overlayLint.report(String(req.query.kind || ''), String(req.query.theme || ''));
            res.set('Cache-Control', 'public, max-age=300');
            return res.json(report);
        } catch (err) {
            const status = err && STATUS[err.code];
            if (!status) throw err;
            if (status === 503 && log) log.warn('[OpenVibe.Design] overlay lint:', err.message);
            res.set('Cache-Control', 'no-store');
            return http.sendProblem(res, status, err.code, { detail: err.message, ctx: req.ov });
        }
    });
    return r;
}

module.exports = { createOverlaysApi };
