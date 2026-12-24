'use strict';

/**
 * Agents on the gallery (plan 254: "Actor owns store/runs/editor, Design hosts discovery/remix gallery"). The public,
 * published agent blueprints come from OpenVibe.Actor's signed-out list (GET /api/v1/gallery, the one openvibe.expert
 * reads), and each card opens that exact version on Actor: /experts/<id>?version=N, where Try it, Install and Remix all
 * stay on the version the card showed. Design stores none of them, runs none and never installs one.
 *
 * Off unless DESIGN_GALLERY_AGENTS=1. What Actor answers is data: every card is checked and cut to what the gallery
 * draws, and a card that does not fit is left out. The list is kept a minute (Actor keeps its own a minute too); when
 * Actor does not answer, the last good list stays for at most five minutes after it was read (an agent its maker deleted
 * or made private must not stay listed for as long as Actor is down), then the Agents tab says it could not be read.
 * An answer with cards of which not one can be read is a failed read, not "no agents". The rest of the gallery is
 * unchanged either way.
 */
// Actor's own blueprint id (server/agents/blueprints.js): a stock slug (bp_budget_coach) or a maker's bp_ + ULID, whose
// Crockford letters are upper case (bp_01KD2X7M…). Every character stays the same through encodeURIComponent and esc.
const ID = /^bp_[A-Za-z0-9_-]{3,40}$/;
const GLYPH = /^[a-z0-9-]{1,40}$/;
const KEEP_MS = 60_000;
const RETRY_MS = 15_000;
const STALE_MS = 5 * 60_000;   // the longest a list read from Actor is shown while Actor does not answer
const MAX_CARDS = 200;

const words = (v, max) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '');
const count = (v) => (Number.isSafeInteger(Number(v)) && Number(v) > 0 ? Number(v) : 0);
const msOf = (v) => { const t = v ? new Date(v).getTime() : NaN; return Number.isFinite(t) ? t : 0; };

/**
 * One order for Design's listings and Actor's agents together, the same as the gallery's SQL (server/elements/gallery.js
 * list): Newest by when it was published, Most installed by installs, Best rated by the average then the number of
 * ratings (none counts as 0, as an unrated listing does). Agents carry no rating on Actor, so they rank as unrated.
 */
const whenOf = (x) => (x.kind === 'agent' ? x.at : msOf(x.created_at));
const ratingOf = (x) => (x.kind !== 'agent' && x.rating && x.rating.count > 0 ? [Number(x.rating.average) || 0, Number(x.rating.count) || 0] : [0, 0]);
function byOrder(sort) {
    if (sort === 'installs') return (a, b) => count(b.installs) - count(a.installs) || whenOf(b) - whenOf(a);
    if (sort === 'rating') {
        return (a, b) => { const [ra, na] = ratingOf(a); const [rb, nb] = ratingOf(b); return rb - ra || nb - na || whenOf(b) - whenOf(a); };
    }
    return (a, b) => whenOf(b) - whenOf(a);
}
/** The agents in that order (a stable sort: equal ones keep Actor's order). */
const ordered = (items, sort) => items.slice().sort(byOrder(sort));
/**
 * Design's listings (already in the SQL's order, which is kept exactly) and the agents (in that order) as one list: an
 * agent goes before a listing only when it ranks strictly higher, so ties keep Design's own first.
 */
function merged(local, agents, sort) {
    const cmp = byOrder(sort);
    const out = [];
    let i = 0;
    let j = 0;
    while (i < local.length || j < agents.length) {
        if (j < agents.length && (i >= local.length || cmp(agents[j], local[i]) < 0)) out.push(agents[j++]);
        else out.push(local[i++]);
    }
    return out;
}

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
        at: msOf(c.updated_at), // when its latest version was published on Actor; 0 when Actor does not say
    };
}

function createAgentGallery({ config, fetchImpl = globalThis.fetch, log = console, now = () => Date.now() } = {}) {
    const actor = (config && config.actor) || {};
    const on = actor.galleryAgents === true;
    const base = String(actor.url || '').replace(/\/+$/, '');
    const site = String(actor.publicUrl || 'https://openvibe.actor').replace(/\/+$/, '');
    let kept = null;        // { at, cards }
    let failedAt = -Infinity;
    let reading = null;     // the one read in flight: requests that come while it runs wait on it, not on Actor again

    async function read() {
        const r = await fetchImpl(`${base}/api/v1/gallery`, { headers: { accept: 'application/json' }, signal: AbortSignal.timeout(actor.timeoutMs || 3000) });
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        const body = await r.json();
        if (!body || !Array.isArray(body.experts)) throw new Error('no experts list');
        const seen = new Set();
        // Checked first, then cut: cards that do not fit never take the place of ones that do.
        const cards = body.experts.map(cardOf).filter((c) => c && !seen.has(c.id) && seen.add(c.id)).slice(0, MAX_CARDS);
        // Cards of which not one fits is an answer Design cannot read (another shape), not an empty gallery.
        if (body.experts.length && !cards.length) throw new Error(`none of ${body.experts.length} cards could be read`);
        return cards;
    }

    /** The last good list while it is young enough to show, else null. */
    const usable = (t) => (kept && t - kept.at < STALE_MS ? kept.cards : null);

    async function refresh(t) {
        try {
            kept = { at: t, cards: await read() };
        } catch (err) {
            failedAt = t;
            log.warn(`[OpenVibe.Design] agents: Actor's gallery could not be read: ${String((err && err.message) || err).slice(0, 120)}`);
            return usable(t);
        }
        return kept.cards;
    }

    /** All public agents, or null when Actor could not be read and no list young enough is kept. [] when the switch is off. */
    async function all() {
        if (!on) return [];
        const t = now();
        if (kept && t - kept.at < KEEP_MS) return kept.cards;
        if (t - failedAt < RETRY_MS) return usable(t);
        if (!reading) reading = refresh(t).finally(() => { reading = null; });
        return reading;
    }

    /** The agents matching the search words, in the order asked for; null when they could not be read. */
    async function list({ q = '', sort = 'new' } = {}) {
        const cards = await all();
        if (!cards) return null;
        const needle = String(q || '').trim().toLowerCase();
        const shown = needle ? cards.filter((c) => [c.name, c.summary, c.who, ...c.tags].some((s) => s.toLowerCase().includes(needle))) : cards;
        return ordered(shown, sort);
    }

    /** The exact version on Actor: its page, Try it, Install and Remix all stay on it. */
    const href = (c) => `${site}/experts/${encodeURIComponent(c.id)}?version=${c.version}`;

    return { on, all, list, href };
}

module.exports = { createAgentGallery, cardOf, ordered, merged, STALE_MS };
