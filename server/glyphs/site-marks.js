'use strict';

/**
 * The site mark receipt (plan 292): for every live OpenVibe site, what the packages this build pins draw for it.
 * Old release tags do not prove a site has its own mark; this reads the installed Shared and Contracts instead.
 *
 *   - the ring mark (Shared's ov-icons.js, <span class="ov-icon" data-icon="<id>">): its own, a near one until it has
 *     its own (Shared's ALIASES), another site's (two sites look the same), or the bare "V" fallback;
 *   - the glyph for its buttons and links (Shared's glyphs.forApp, by id, then by its openvibe.<name> address), and
 *     whether that glyph has a solid twin (a glyph without one is made of lines and thickens when small instead);
 *   - another live site with the same glyph.
 *
 *   siteMarks({ manifests?, icons?, glyphs? }) → { counts, sites: [{ id, name, origin, mark, glyph, notes, ok }] }
 *
 * The sites are Contracts' service manifests that are live with a public site; none at all throws. Nothing is fetched.
 */

const contracts = require('openvibe-contracts');
const sharedIcons = require('openvibe-shared/icons');
const sharedGlyphs = require('openvibe-shared/glyphs');

const FALLBACK = 'ov';

/** "https://openvibe.email" → "email"; any other address → null. */
function addressName(origin) {
    const m = /^https:\/\/(?:www\.)?openvibe\.([a-z]+)\/?$/i.exec(String(origin || ''));
    return m ? m[1].toLowerCase() : null;
}

/** The live services with a public site, in id order. */
function liveSites(manifests) {
    return Object.values(manifests || {})
        .filter((m) => m && typeof m.id === 'string' && m.publicOrigin && m.exposure
            && m.exposure.state === 'live' && m.exposure.publicSite === 'service')
        .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}

function siteMarks({ manifests = contracts.services.manifests, icons = sharedIcons, glyphs = sharedGlyphs } = {}) {
    const live = liveSites(manifests);
    // No site list is a broken pin, not a clean receipt: "0 of 0 fine" would read as all fine.
    if (!live.length) throw new Error('site marks: Contracts lists no live sites');
    const nameOf = new Map(live.map((m) => [m.id, String(m.name || m.id)]));
    const rows = live.map((m) => {
        const drawn = String(icons.resolve(m.id) || FALLBACK).toLowerCase();
        const kind = drawn === FALLBACK ? 'fallback' : drawn === m.id ? 'own' : nameOf.has(drawn) ? 'borrowed' : 'near';
        const address = addressName(m.publicOrigin);
        const glyph = glyphs.forApp(m.id) || (address && address !== m.id ? glyphs.forApp(address) : null) || null;
        return {
            id: m.id, name: nameOf.get(m.id), origin: m.publicOrigin,
            mark: { drawn, kind, ...(kind === 'borrowed' ? { from: drawn } : {}) },
            glyph: glyph ? { name: glyph, solid: !!glyphs.solid(glyph) } : null,
        };
    });
    const byGlyph = new Map();
    for (const r of rows) if (r.glyph) byGlyph.set(r.glyph.name, [...(byGlyph.get(r.glyph.name) || []), r.id]);
    const sites = rows.map((r) => {
        const notes = [];
        const sameGlyph = r.glyph ? byGlyph.get(r.glyph.name).filter((id) => id !== r.id) : [];
        if (r.mark.kind === 'fallback') notes.push('The ring draws the bare "V": it has no mark.');
        if (r.mark.kind === 'borrowed') notes.push(`The ring draws ${nameOf.get(r.mark.from)}'s mark.`);
        if (!r.glyph) notes.push('No glyph of its own for buttons and links.');
        if (sameGlyph.length) notes.push(`Same glyph as ${sameGlyph.map((id) => nameOf.get(id)).join(', ')}.`);
        const ok = notes.length === 0;
        if (r.mark.kind === 'near') notes.push(`The ring uses the "${r.mark.drawn}" mark until it has its own.`);
        if (r.glyph && !r.glyph.solid) notes.push('A line glyph: it thickens when small.');
        return { ...r, sameGlyph, notes, ok };
    });
    const count = (f) => sites.filter(f).length;
    return {
        counts: {
            sites: sites.length, ok: count((s) => s.ok), own: count((s) => s.mark.kind === 'own'), near: count((s) => s.mark.kind === 'near'),
            borrowed: count((s) => s.mark.kind === 'borrowed'), fallback: count((s) => s.mark.kind === 'fallback'),
            noGlyph: count((s) => !s.glyph), sameGlyph: count((s) => s.sameGlyph.length > 0), solid: count((s) => s.glyph && s.glyph.solid),
        },
        sites,
    };
}

module.exports = { siteMarks, liveSites, addressName };
