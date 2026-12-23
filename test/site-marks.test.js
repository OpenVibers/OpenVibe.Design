'use strict';
// The site mark receipt (plan 292): each live OpenVibe site's ring mark, glyph and solid twin, read from the Shared and
// Contracts this build pins, at /api/v1/glyphs/marks and on /icons/marks (no script needed). A stand-in set of sites
// and icons pins each verdict; the installed packages pin that the receipt says what they really draw.
const assert = require('node:assert/strict');
const { boot, check, done } = require('./helpers/boot');
const contracts = require('openvibe-contracts');
const icons = require('openvibe-shared/icons');
const glyphs = require('openvibe-shared/glyphs');
const { siteMarks, liveSites } = require('../server/glyphs/site-marks');

const site = (id, origin, exposure = { state: 'live', publicSite: 'service' }) => ({ id, name: `OpenVibe.${id[0].toUpperCase()}${id.slice(1)}`, publicOrigin: origin, exposure });
const MANIFESTS = {
    live: site('live', 'https://openvibe.live'),
    mail: site('mail', 'https://openvibe.email'),
    compare: site('compare', 'https://openvibe.compare'),
    bench: site('bench', 'https://bench.openvibe.services'),
    nebula: site('nebula', 'https://openvibe.nebula'),
    locker: site('locker', 'https://openvibe.locker'),
    watch: site('watch', 'https://openvibe.watch'),
    vision: site('vision', 'https://openvibe.vision'),
    codes: site('codes', 'https://openvibe.codes'),
    sources: site('sources', 'https://sources.openvibe.network', { state: 'live', publicSite: 'internal' }),
    sites: site('sites', '', { state: 'retired', publicSite: 'service' }),
    shared: { id: 'shared', name: 'openvibe-shared', exposure: { state: 'library' } },
};
const RING = { live: 'live', mail: 'mail', compare: 'bench', bench: 'bench', locker: 'lock', watch: 'watch', vision: 'vision', codes: 'codes' };
const fakeIcons = { resolve: (n) => RING[n] || 'ov' };
const APP = { live: 'live', email: 'mail', bench: 'gauge', watch: 'eye', vision: 'eye', codes: 'code' };
const SOLIDS = new Set(['live', 'mail', 'gauge', 'eye']);
const fakeGlyphs = { forApp: (k) => APP[k] || null, solid: (n) => (SOLIDS.has(n) ? '<path d="M0 0h1"/>' : '') };

(async () => {
    await check('each verdict: own, near, borrowed, the bare V, no glyph, a shared glyph, a line glyph', () => {
        const r = siteMarks({ manifests: MANIFESTS, icons: fakeIcons, glyphs: fakeGlyphs });
        const by = Object.fromEntries(r.sites.map((s) => [s.id, s]));
        assert.deepEqual(Object.keys(by).sort(), ['bench', 'codes', 'compare', 'live', 'locker', 'mail', 'nebula', 'vision', 'watch'],
            'only live sites with a public site: not internal, retired or a library');
        assert.equal(by.live.mark.kind, 'own');
        assert.equal(by.live.ok, true);
        assert.deepEqual(by.live.notes, []);
        assert.deepEqual(by.mail.glyph, { name: 'mail', solid: true }, 'found by its openvibe.email address when the id has no glyph');
        assert.equal(by.compare.mark.kind, 'borrowed');
        assert.equal(by.compare.mark.from, 'bench');
        assert.equal(by.compare.ok, false);
        assert.match(by.compare.notes.join(' '), /OpenVibe\.Bench's mark/);
        assert.equal(by.nebula.mark.kind, 'fallback');
        assert.equal(by.nebula.ok, false);
        assert.match(by.nebula.notes[0], /bare "V"/);
        assert.equal(by.locker.mark.kind, 'near');
        assert.equal(by.locker.glyph, null);
        assert.match(by.locker.notes.join(' '), /No glyph of its own.*"lock" mark/);
        assert.deepEqual([by.watch.sameGlyph, by.vision.sameGlyph], [['vision'], ['watch']]);
        assert.equal(by.watch.ok, false);
        assert.deepEqual(by.codes.glyph, { name: 'code', solid: false });
        assert.equal(by.codes.ok, true, 'a line glyph thickens when small: a note, not a fault');
        assert.match(by.codes.notes.join(' '), /line glyph/);
        assert.deepEqual(r.counts, { sites: 9, ok: 4, own: 6, near: 1, borrowed: 1, fallback: 1, noGlyph: 3, sameGlyph: 2, solid: 5 });
    });

    await check('no site list is an error, not "0 of 0 fine"', () => {
        assert.throws(() => siteMarks({ manifests: {}, icons: fakeIcons, glyphs: fakeGlyphs }), /no live sites/);
        assert.throws(() => siteMarks({ manifests: { shared: MANIFESTS.shared }, icons: fakeIcons, glyphs: fakeGlyphs }), /no live sites/);
    });

    await check('the installed packages: every live site is listed, with what Shared really draws for it', () => {
        const r = siteMarks();
        const live = liveSites(contracts.services.manifests);
        assert.ok(live.length >= 40, 'Contracts lists the live sites');
        assert.deepEqual(r.sites.map((s) => s.id), live.map((m) => m.id));
        for (const s of r.sites) {
            assert.equal(s.mark.drawn, icons.resolve(s.id), s.id);
            assert.equal(s.mark.kind === 'own', icons.resolve(s.id) === s.id, s.id);
            if (s.glyph) assert.ok(glyphs.path(s.glyph.name), `${s.id}: ${s.glyph.name} is a real glyph`);
            if (s.glyph) assert.equal(s.glyph.solid, !!glyphs.solid(s.glyph.name), s.id);
        }
        assert.deepEqual(r.sites.filter((s) => s.mark.kind === 'fallback').map((s) => s.id), [], 'no live site draws the bare "V"');
    });

    const t = await boot();
    try {
        await check('GET /api/v1/glyphs/marks: the receipt as data, with the versions it was read from', async () => {
            const res = await t.get('/api/v1/glyphs/marks');
            assert.equal(res.status, 200);
            assert.equal(res.headers.get('access-control-allow-origin'), '*');
            const j = res.json();
            assert.equal(j.shared, require('openvibe-shared/package.json').version);
            assert.equal(j.contracts, require('openvibe-contracts/package.json').version);
            assert.deepEqual(j, { shared: j.shared, contracts: j.contracts, ...siteMarks() });
        });

        await check('GET /icons/marks: every site drawn on the server, the ones to look at first, no script', async () => {
            const res = await t.get('/icons/marks');
            assert.equal(res.status, 200);
            const r = siteMarks();
            const rows = [...res.text.matchAll(/<div role="row" data-site="([a-z0-9-]+)">/g)].map((m) => m[1]);
            assert.equal(rows.length, r.sites.length);
            const firstFine = rows.findIndex((id) => r.sites.find((s) => s.id === id).ok);
            assert.ok(rows.slice(firstFine).every((id) => r.sites.find((s) => s.id === id).ok), 'sites to look at come first');
            assert.match(res.text, /<symbol id="ovi-live"/, 'the ring marks are a sprite drawn on the server');
            assert.match(res.text, /<h2 id="sm-list">\d+ of \d+ fine<\/h2>/);
            assert.doesNotMatch(res.text, /site-marks\.js/, 'no page script');
        });
    } finally {
        await t.close();
    }
    done();
})();
