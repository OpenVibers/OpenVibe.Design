'use strict';
/**
 * The overlay lint (./lint.js) on OpenVibe.Live's real overlay pages, so Live can show a streamer the report beside each
 * scene link (plan 288). The page OBS loads is read from Live (config.live.url) through Design's guarded reader, held
 * ten minutes, and linted in the theme asked for. The scene page is the same file for Starting soon, Be right back and
 * Thanks for watching (Live's /obs/scene/<kind>/<name>), and its look comes from ?theme=, so one read serves every theme.
 *
 *   createLivePageLint({ liveUrl, readPage?, now? }).report(kind, themeId)
 *     → { page, read_at, kind, theme, mode, ok, verdict, scene, contrast, motion }
 *     throws { code: 'overlay.kind_unknown' | 'overlay.theme_unknown' | 'overlay.page_unreadable' }
 *
 * A page that could not be read is an error, never an empty pass; the failure is held 30 s so a flood of dashboards
 * does not become a flood of reads on Live. Two reports asked for at once share one read.
 */
const { lint } = require('./lint');
const { findTheme } = require('../tokens/exports');

// The text parts of Live's /obs pages (OpenVibe.Live public/obs), by the selectors they draw with.
const PARTS = {
    scene: [
        { label: 'The heading', text: '.sc-h', on: ['body'], large: true },
        { label: 'The line under it', text: '.sc-sub', on: ['body'] },
        { label: 'The name pill', text: '.sc-who|body', on: ['.sc-who', 'body'] },
        { label: 'The countdown', text: '.sc-chip|body', on: ['.sc-chip', 'body'] },
        { label: 'The footer', text: '.sc-foot', on: ['body'] },
    ],
    alert: [
        { label: 'What happened', text: '.al-what', on: ['.al', 'body'] },
        { label: 'The name in it', text: '.al-what em', on: ['.al', 'body'] },
        { label: 'The message', text: '.al-msg', on: ['.al', 'body'] },
    ],
    stinger: [],
};
// The address OBS loads for each kind Live has. Any channel name gets the same file.
const PAGES = { scene: '/obs/scene/starting/openvibe', alert: '/obs/alerts/openvibe' };
const HOLD_MS = 10 * 60 * 1000;
const RETRY_MS = 30 * 1000;

function fail(code, detail) { return Object.assign(new Error(detail), { code }); }

function createLivePageLint({ liveUrl, readPage, now = Date.now } = {}) {
    const base = String(liveUrl || '').replace(/\/+$/, '');
    const read = readPage || ((url) => require('../create/egress').fetchPageHtml(url, { timeoutMs: 8000, maxRedirects: 2 }));
    const held = new Map();
    const reading = new Map();

    function source(kind) {
        const got = held.get(kind);
        if (got && now() - got.at < (got.error ? RETRY_MS : HOLD_MS)) return got.error ? Promise.reject(got.error) : Promise.resolve(got);
        if (reading.has(kind)) return reading.get(kind);
        const url = base + PAGES[kind];
        // .then first, so the read is registered before it can settle, even when the reader throws at once.
        const p = Promise.resolve().then(() => read(url)).then((out) => {
            const html = out && typeof out.html === 'string' ? out.html : '';
            if (!html.trim()) throw new Error('it answered an empty page');
            return { at: now(), html, url: (out && out.url) || url };
        }).then((page) => { held.set(kind, page); return page; }, (err) => {
            const why = err && err.message ? String(err.message).slice(0, 120) : 'it did not answer';
            const error = fail('overlay.page_unreadable', `Live's ${kind} page could not be read: ${why}`);
            held.set(kind, { at: now(), error });
            throw error;
        }).finally(() => { reading.delete(kind); });
        reading.set(kind, p);
        return p;
    }

    async function report(kind, themeId) {
        if (!Object.prototype.hasOwnProperty.call(PAGES, kind)) throw fail('overlay.kind_unknown', `Live has overlay pages for ${Object.keys(PAGES).join(' and ')}.`);
        const id = String(themeId || '');
        const found = /^[A-Za-z0-9_-]{1,64}$/.test(id) ? findTheme([], id) : null;
        if (!found) throw fail('overlay.theme_unknown', 'No built-in theme by that name.');
        const page = await source(kind);
        return { page: page.url, read_at: new Date(page.at).toISOString(), ...lint({ kind, source: page.html, theme: found.theme, parts: PARTS[kind] }) };
    }

    return { report, PAGES };
}

module.exports = { createLivePageLint, PARTS, PAGES, HOLD_MS, RETRY_MS };
