'use strict';

/**
 * Agents on the gallery (plan 254: "Actor owns store/runs/editor, Design hosts discovery/remix gallery"). The public,
 * published agent blueprints come from OpenVibe.Actor's signed-out list (GET /api/v1/gallery, the one openvibe.expert
 * reads), and each card opens that exact version on Actor: /experts/<id>?version=N, where Try it, Install and Remix all
 * stay on the version the card showed. Design stores none of them, runs none and never installs one.
 *
 * Off unless DESIGN_GALLERY_AGENTS=1. What Actor answers is data: every card is checked and cut to what the gallery
 * draws, and a card that does not fit is left out. The list is kept a minute (Actor keeps its own a minute too); when
 * Actor does not answer, the last good list stays, or the Agents tab says it could not be read, and the rest of the
 * gallery is unchanged.
 */
const ID = /^bp_[a-z0-9_]{1,80}$/;
const GLYPH = /^[a-z0-9-]{1,40}$/;
const KEEP_MS = 60_000;
const RETRY_MS = 15_000;
const MAX_CARDS = 200;

const words = (v, max) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '');
const count = (v) => (Number.isSafeInteger(Number(v)) && Number(v) > 0 ? Number(v) : 0);

/** One of Actor's cards as the gallery draws it, or null. Never the author's account id: only "OpenVibe" or nothing. */
function cardOf(c) {
    if (!c || typeof c !== 'object') return null;
    const id = typeof c.id === 'string' && ID.test(c.id) ? c.id : null;
    const version = Number(c.version);
    const name = words(c.name, 80);
    if (!id || !Number.isSafeInteger(version) || version < 1 || version > 999999 || !name) return null;
    const glyph = c.face && typeof c.face.glyph === 'string' && GLYPH.test(c.face.glyph) ? c.face.glyph : null;
    return {
        kind: 'agent', id, version, name, summary: words(c.summary, 300), who: words(c.who, 200), glyph,
        official: c.official === true, tags: (Array.isArray(c.tags) ? c.tags : []).map((t) => words(t, 30)).filter(Boolean).slice(0, 8),
        installs: count(c.installs), remixes: count(c.remixes), remix: typeof c.forked_from === 'string' && c.forked_from !== '',
    };
}

function createAgentGallery({ config, fetchImpl = globalThis.fetch, log = console, now = () => Date.now() } = {}) {
    const actor = (config && config.actor) || {};
    const on = actor.galleryAgents === true;
    const base = String(actor.url || '').replace(/\/+$/, '');
    const site = String(actor.publicUrl || 'https://openvibe.actor').replace(/\/+$/, '');
    let kept = null;        // { at, cards }
    let failedAt = -Infinity;

    async function read() {
        const r = await fetchImpl(`${base}/api/v1/gallery`, { headers: { accept: 'application/json' }, signal: AbortSignal.timeout(actor.timeoutMs || 3000) });
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        const body = await r.json();
        if (!body || !Array.isArray(body.experts)) throw new Error('no experts list');
        const seen = new Set();
        return body.experts.slice(0, MAX_CARDS).map(cardOf).filter((c) => c && !seen.has(c.id) && seen.add(c.id));
    }

    /** All public agents, or null when Actor could not be read and nothing is kept. [] when the switch is off. */
    async function all() {
        if (!on) return [];
        const t = now();
        if (kept && t - kept.at < KEEP_MS) return kept.cards;
        if (t - failedAt < RETRY_MS) return kept ? kept.cards : null;
        try {
            kept = { at: t, cards: await read() };
        } catch (err) {
            failedAt = t;
            log.warn(`[OpenVibe.Design] agents: Actor's gallery could not be read: ${String((err && err.message) || err).slice(0, 120)}`);
        }
        return kept ? kept.cards : null;
    }

    /** The agents matching the search words, in the order asked for; null when they could not be read. */
    async function list({ q = '', sort = 'new' } = {}) {
        const cards = await all();
        if (!cards) return null;
        const needle = String(q || '').trim().toLowerCase();
        const shown = needle ? cards.filter((c) => [c.name, c.summary, c.who, ...c.tags].some((s) => s.toLowerCase().includes(needle))) : cards.slice();
        if (sort === 'installs') shown.sort((a, b) => b.installs - a.installs);
        return shown;
    }

    /** The exact version on Actor: its page, Try it, Install and Remix all stay on it. */
    const href = (c) => `${site}/experts/${encodeURIComponent(c.id)}?version=${c.version}`;

    return { on, all, list, href };
}

module.exports = { createAgentGallery, cardOf };
