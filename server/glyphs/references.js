'use strict';

// Icon references for the glyph drafter. OpenVibe.Exchange is the network's own search (the Exchange platform API,
// POST /v1/search/icons at api.openvibe.exchange, served by OpenVibe.AI). Design asks with its own Network
// client-credentials token (audience openvibe.ai, scope exchange.search.icons) and no Exchange key; an
// EXCHANGE_SEARCH_KEY override still wins when the owner sets one. Iconify is the fallback when neither answers. The
// model receives names and concepts only; SVG paths are never sent to it.
const { serviceAuth } = require('openvibe-contracts');

const EXCHANGE_API = 'https://api.openvibe.exchange';
const ICONIFY_API = 'https://api.iconify.design';

const clean = (value, max) => String(value == null ? '' : value).trim().slice(0, max);

// What each licence lets OpenVibe do with an icon drawn under it (plan 291: never assume a public icon is free to
// relicense). credit: the licence asks for the author's name; commercial: use in something sold; changes: a changed
// copy may be shared under any licence ('allowed'), only under the same one ('same licence'), or not at all. Only a
// reference that needs no more than credit, allows commercial use and allows changes may inform an OpenVibe glyph
// (MIT); the rest stay on the review list as look-only. A licence not in this list is "rights unknown", never a
// broad open licence. Rights are read from the licence name each time, so a changed entry here applies to old drafts.
const PERMISSIVE = { credit: 'required', commercial: 'allowed', changes: 'allowed' };
const NO_CREDIT = { credit: 'not required', commercial: 'allowed', changes: 'allowed' };
const SAME = { credit: 'required', commercial: 'allowed', changes: 'same licence' };
const NON_COMMERCIAL = { credit: 'required', commercial: 'not allowed', changes: 'same licence' };
const NO_CHANGES = { credit: 'required', commercial: 'allowed', changes: 'not allowed' };
const LICENSES = {
    MIT: PERMISSIVE, ISC: PERMISSIVE, 'APACHE-2.0': PERMISSIVE, 'BSD-2-CLAUSE': PERMISSIVE, 'BSD-3-CLAUSE': PERMISSIVE,
    'CC-BY-3.0': PERMISSIVE, 'CC-BY-4.0': PERMISSIVE,
    'CC0-1.0': NO_CREDIT, UNLICENSE: NO_CREDIT,
    'CC-BY-SA-3.0': SAME, 'CC-BY-SA-4.0': SAME, 'OFL-1.1': SAME, 'MPL-2.0': SAME,
    'GPL-2.0': SAME, 'GPL-2.0-ONLY': SAME, 'GPL-2.0-OR-LATER': SAME, 'GPL-3.0': SAME, 'GPL-3.0-ONLY': SAME, 'GPL-3.0-OR-LATER': SAME,
    'CC-BY-NC-3.0': NON_COMMERCIAL, 'CC-BY-NC-4.0': NON_COMMERCIAL, 'CC-BY-NC-SA-3.0': NON_COMMERCIAL, 'CC-BY-NC-SA-4.0': NON_COMMERCIAL,
    'CC-BY-ND-3.0': NO_CHANGES, 'CC-BY-ND-4.0': NO_CHANGES,
};

/** A licence name → { known, license, credit, commercial, changes, informs }; anything not listed is unknown. */
function rightsOf(license) {
    const spdx = clean(license, 80);
    const terms = Object.prototype.hasOwnProperty.call(LICENSES, spdx.toUpperCase()) ? LICENSES[spdx.toUpperCase()] : null;
    if (!terms) return { known: false, license: spdx, credit: 'unknown', commercial: 'unknown', changes: 'unknown', informs: false };
    return { known: true, license: spdx, ...terms, informs: terms.commercial === 'allowed' && terms.changes === 'allowed' };
}
const nameOf = (icon) => String(icon || '').split(':').pop().replace(/[^a-z0-9-]/gi, '');

/** Exchange's /v1/search/icons answer → the drafter's reference shape; entries without a licence are dropped. */
function fromExchange(body, limit) { return fromExchangeCounted(body, limit).references; }

/** The same, with how many results were left out because they named no licence (withheld rights). */
function fromExchangeCounted(body, limit) {
    const items = (Array.isArray(body && body.results) ? body.results : []).slice(0, limit);
    const references = items.flatMap((item) => {
        const name = nameOf(item && item.name);
        const set = clean(item && item.set, 60);
        const license = clean(item && item.license, 80);
        if (!name || !set || !license) return [];
        return [{ name, set, setName: clean(item.title || item.name || set, 100).replace(/^[^:]+:\s*/, ''),
            author: clean(item.author, 100), license, source: 'exchange',
            licenseUrl: clean(item.license_url, 300), preview: clean(item.url || item.thumbnail, 500) }];
    });
    return { references, withheld: items.length - references.length };
}

async function searchExchange(query, { fetchImpl, limit, authorization, baseUrl, timeoutMs }) {
    const response = await fetchImpl(`${String(baseUrl || EXCHANGE_API).replace(/\/+$/, '')}/v1/search/icons`, {
        method: 'POST',
        headers: { accept: 'application/json', 'content-type': 'application/json', authorization },
        body: JSON.stringify({ q: query, limit }),
        signal: AbortSignal.timeout(timeoutMs || 5000),
    });
    if (!response.ok) throw new Error(`Exchange icon references returned ${response.status}`);
    const body = await response.json();
    // A reply without its list is a failure, not "none found".
    if (!Array.isArray(body && body.results)) throw new Error('Exchange icon references answered without results');
    return fromExchangeCounted(body, limit);
}

async function searchIconify(query, { fetchImpl, limit, timeoutMs, iconifyUrl }) {
    const base = String(iconifyUrl || ICONIFY_API).replace(/\/+$/, '');
    const url = new URL(`${base}/search`);
    url.searchParams.set('query', query);
    url.searchParams.set('limit', String(limit));
    const response = await fetchImpl(url, { headers: { accept: 'application/json' }, signal: AbortSignal.timeout(timeoutMs || 5000) });
    if (!response.ok) throw new Error(`Icon references returned ${response.status}`);
    const body = await response.json();
    if (!Array.isArray(body && body.icons)) throw new Error('Icon references answered without icons');
    const icons = body.icons.slice(0, 8);
    const references = icons.flatMap((fullName) => {
        const [prefix, name] = String(fullName).split(':');
        const collection = body.collections && body.collections[prefix];
        const license = collection && collection.license;
        if (!/^[a-z0-9-]+$/.test(prefix || '') || !/^[a-z0-9-]+$/.test(name || '') || !license || !license.spdx) return [];
        return [{ name, set: prefix, setName: String(collection.name || prefix).slice(0, 100),
            author: String((collection.author && collection.author.name) || '').slice(0, 100),
            license: String(license.spdx).slice(0, 80), licenseUrl: String(license.url || '').slice(0, 300),
            source: 'iconify', preview: `${base}/${prefix}/${name}.svg` }];
    });
    return { references, withheld: icons.length - references.length };
}

/**
 * Reference icons for a glyph name and sentence, and how the lookup went:
 *   { status, source, fallback, withheld, references }
 * status is 'found'; 'empty' (the search answered and found nothing); 'withheld' (it found icons, but none named its
 * licence, so none is kept); or 'unavailable' (no search answered: never read as "none found"). Exchange answers when
 * this service holds an Exchange key (EXCHANGE_SEARCH_KEY, the owner's override) or a Network service token can be
 * minted for exchange.search.icons; Iconify answers otherwise, and after any Exchange failure (fallback: true).
 */
async function lookupReferences(query, {
    fetchImpl = globalThis.fetch,
    limit = 5,
    key = process.env.EXCHANGE_SEARCH_KEY,
    getToken,
    baseUrl = process.env.EXCHANGE_API_URL,
    iconifyUrl,
    timeoutMs = 5000,
} = {}) {
    const q = String(query || '').trim().slice(0, 120);
    const n = Math.min(Math.max(Number(limit) || 5, 1), 8);
    const answer = (source, fallback, got) => ({ status: got.references.length ? 'found' : got.withheld ? 'withheld' : 'empty',
        source, fallback, withheld: got.withheld, references: got.references });
    if (!q) return { status: 'empty', source: null, fallback: false, withheld: 0, references: [] };
    let fallback = false;
    if (key || getToken) {
        try {
            const authorization = key ? `Bearer ${key}` : `Bearer ${await getToken()}`;
            return answer('exchange', false, await searchExchange(q, { fetchImpl, limit: n, authorization, baseUrl, timeoutMs }));
        } catch { fallback = true; /* the fallback keeps a draft working while Exchange is unreachable */ }
    }
    try {
        return answer('iconify', fallback, await searchIconify(q, { fetchImpl, limit: n, timeoutMs, iconifyUrl }));
    } catch (err) {
        return { status: 'unavailable', source: null, fallback, withheld: 0, references: [], error: clean(err && err.message, 200) };
    }
}

/** The references alone (the direct-test form); throws when no search answered, as it always has. */
async function searchReferences(query, opts) {
    const out = await lookupReferences(query, opts);
    if (out.status === 'unavailable') throw new Error(out.error || 'Icon references are unavailable');
    return out.references;
}

/**
 * The service's reference search, bound to its own Network token. EXCHANGE_SEARCH_KEY, when the owner sets it,
 * replaces the token; with no secret the service cannot mint one and Iconify answers. It answers lookupReferences'
 * shape ({ status, references, … }), so the drafter can tell a failed search from an empty one.
 */
function createReferenceSearch({ config = {}, fetchImpl = globalThis.fetch, tokenClient } = {}) {
    const exchange = config.exchange || {};
    const key = String(exchange.key || '');
    const tokens = key ? null : (tokenClient || (config.oauth && config.oauth.clientSecret
        ? serviceAuth.createTokenClient({
            tokenUrl: `${config.networkInternalUrl || config.networkUrl || 'http://127.0.0.1:4000'}/oauth/token`,
            clientId: config.oauth.clientId || 'design',
            clientSecret: config.oauth.clientSecret,
            audience: exchange.audience || 'openvibe.ai',
            scope: exchange.scope || 'exchange.search.icons',
            fetchImpl,
        })
        : null));
    return (query, opts = {}) => lookupReferences(query, {
        fetchImpl,
        ...opts,
        key: opts.key !== undefined ? opts.key : key,
        baseUrl: opts.baseUrl || exchange.url,
        iconifyUrl: opts.iconifyUrl || exchange.iconifyUrl,
        getToken: opts.getToken || (tokens ? () => tokens.getToken() : undefined),
        timeoutMs: opts.timeoutMs || exchange.timeoutMs || 5000,
    });
}

module.exports = { searchReferences, lookupReferences, createReferenceSearch, fromExchange, rightsOf };
