'use strict';
// The brand as one versioned family (plan 149): /brand/family.json lists every file /brand offers to download, each
// at an address that carries its own revision, and those addresses answer with exactly the bytes listed, cached for
// good. The page links the same addresses and shows the same family version.
const assert = require('node:assert/strict');
const crypto = require('crypto');
const { boot, check, done } = require('./helpers/boot');
const { FILES, KIT, MOTION } = require('../server/views/brand');

const BASE = 'https://openvibe.design';
const rev = (buf) => crypto.createHash('sha256').update(buf).digest('hex').slice(0, 10);
const IMMUTABLE = 'public, max-age=31536000, immutable';

(async () => {
    const t = await boot();
    try {
        const res = await t.get('/brand/family.json');
        const fam = res.json();

        await check('the family lists every brand file once, with a version for the whole', async () => {
            assert.equal(res.status, 200);
            assert.equal(res.headers.get('access-control-allow-origin'), '*', 'any site or script may read it');
            assert.match(res.headers.get('cache-control'), /max-age=300\b/, 'a short window: the list itself is not pinned');
            assert.equal(fam.family, 'openvibe-brand');
            assert.match(fam.version, /^[0-9a-f]{10}$/);
            assert.equal(fam.shared, require('openvibe-shared/package.json').version);
            assert.deepEqual(fam.mark.colors, { ...require('openvibe-shared/mark').COLORS });
            assert.equal(fam.type.names.family, 'Nunito');
            const names = fam.files.map((f) => f.name);
            assert.equal(new Set(names).size, names.length, 'no file twice');
            for (const n of [...FILES.map((f) => f.name), ...KIT.map((k) => k[0]), ...MOTION.map((m) => m.name), 'ov-brand.woff2', 'openvibe-app-icon-512.png']) {
                assert.ok(names.includes(n), `${n} is in the family`);
            }
            for (const k of ['mark', 'kit', 'motion', 'font', 'icon']) assert.ok(fam.files.some((f) => f.kind === k), `a ${k} file`);
            const again = (await t.get('/brand/family.json')).json();
            assert.equal(again.version, fam.version, 'the same bytes give the same version');
        });

        await check('each address answers with exactly the bytes listed, kept for good', async () => {
            for (const f of fam.files) {
                assert.ok(f.url.startsWith(BASE + '/'), `${f.name}: an absolute address`);
                assert.match(f.url, new RegExp(`[?&]v=${f.rev}$`), `${f.name}: the address carries its revision`);
                const got = await t.get(f.url.slice(BASE.length));
                assert.equal(got.status, 200, f.name);
                assert.equal(got.buffer.length, f.bytes, `${f.name}: the size listed`);
                assert.equal(got.headers.get('cache-control'), IMMUTABLE, `${f.name}: a pinned address never goes stale`);
                if (f.kind !== 'font' && f.kind !== 'icon') assert.equal(rev(got.buffer), f.rev, `${f.name}: the revision is its bytes`);
            }
        });

        await check('an SVG at an old or no revision is a day\'s copy, not pinned', async () => {
            for (const p of ['/brand/openvibe-mark.svg', '/brand/openvibe-mark.svg?v=0000000000']) {
                const got = await t.get(p);
                assert.equal(got.status, 200, p);
                assert.equal(got.headers.get('cache-control'), 'public, max-age=86400', p);
            }
        });

        await check('the page links the same addresses and shows the same version', async () => {
            const html = (await t.get('/brand')).text;
            assert.ok(html.includes(`Brand version <code>${fam.version}</code>`), 'the version, in words');
            assert.ok(html.includes('href="/brand/family.json"'), 'a link to the list');
            assert.ok((await t.get('/llms.txt')).text.includes('/brand/family.json'), 'and agents can find it');
            const downloads = [...html.matchAll(/href="([^"]+)" download=/g)].map((m) => m[1].replace(/&amp;/g, '&'));
            assert.ok(downloads.length >= 20, `the page offers its downloads, saw ${downloads.length}`);
            const listed = new Set(fam.files.map((f) => f.url.slice(BASE.length)));
            for (const d of downloads) assert.ok(listed.has(d), `${d} is a family address`);
        });
    } finally {
        await t.close();
    }
    done();
})().catch((err) => { console.error(err); process.exit(1); });
