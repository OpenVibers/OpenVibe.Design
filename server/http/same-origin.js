'use strict';

/**
 * Same-origin writes (CSRF). A write authenticated by the httpOnly session cookie must come from this
 * site: `Sec-Fetch-Site: same-origin`, or an `Origin` equal to BASE_URL's origin. A missing header is
 * refused on a cookie write. A write carrying a Bearer token is not cookie-authenticated and is left
 * alone (a browser never attaches Authorization cross-site by itself); an anonymous request passes
 * through to the route's own 401.
 */
const { http } = require('openvibe-contracts');
const { COOKIES } = require('openvibe-sdk/sso');
const { ACCESS_COOKIE, REFRESH_COOKIE } = require('../auth/sso');

// Every cookie a session is read from: the SDK's own (ov_token, and ov_refresh, which signs the person in again when
// the access token is gone) and this site's old ones (design_at, design_rt). Checking only design_at let a session in
// ov_token, the cookie every sign-in and refresh now writes, make a write from any origin.
const SESSION_COOKIES = [COOKIES.access, COOKIES.refresh, ACCESS_COOKIE, REFRESH_COOKIE].filter(Boolean);

function ownOrigin(config) {
    try { return new URL(config.baseUrl).origin; } catch { return null; }
}

function bearer(req) {
    const h = String(req.get('authorization') || '');
    return /^Bearer\s+\S/i.test(h) ? h.replace(/^Bearer\s+/i, '').trim() : null;
}

/** A session cookie came with the request, or the person it signed in came from one (no Bearer was sent). */
function cookieAuthenticated(req) {
    const c = req.cookies || {};
    if (SESSION_COOKIES.some((name) => Boolean(c[name]))) return true;
    return Boolean(req.viewer && req.viewer.kind === 'user' && !bearer(req));
}

/** `Sec-Fetch-Site: same-origin`, else an Origin equal to this site's; both absent is not same-origin. */
function sameOrigin(req, config) {
    const site = String(req.get('sec-fetch-site') || '').trim().toLowerCase();
    if (site === 'same-origin') return true;
    const sent = String(req.get('origin') || '');
    const own = ownOrigin(config);
    return Boolean(sent) && Boolean(own) && sent === own;
}

/** A cookie write needs a same-origin signal; Bearer and anonymous writes are not cookie writes. */
function writeAllowed(req, config) {
    if (bearer(req)) return true;
    if (!cookieAuthenticated(req)) return true;
    return sameOrigin(req, config);
}

function requireSameOrigin(config, { detail = 'A change must come from this site itself.', code = 'design.cross_site' } = {}) {
    return (req, res, next) => {
        if (writeAllowed(req, config)) return next();
        return http.sendProblem(res, 403, code, { detail, ctx: req.ov });
    };
}

module.exports = { ownOrigin, bearer, cookieAuthenticated, sameOrigin, writeAllowed, requireSameOrigin };
