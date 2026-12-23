'use strict';
// The whole brand in one ZIP (plan 149): /brand links openvibe-brand-<version>.zip next to family.json. The ZIP holds
// every file family.json lists, byte for byte, plus family.json itself and a README; its name is the family version,
// so it is kept for good. An old version answers 404 with the current name; openvibe-brand.zip leads to the current one.
const assert = require('node:assert/strict');
const crypto = require('crypto');
const zlib = require('zlib');
const { boot, check, done } = require('./helpers/boot');

const BASE = 'https://openvibe.design';
const rev = (buf) => crypto.createHash('sha256').update(buf).digest('hex').slice(0, 10);

/** The entries of a ZIP the export writer made: { name: Buffer }. */
function unzip(buf) {
    const out = {};
    const end = buf.length - 22;
    assert.equal(buf.readUInt32LE(end), 0x06054b50, 'a ZIP ends with its directory');
    let at = buf.readUInt32LE(end + 16);
    const n = buf.readUInt16LE(end + 10);
    for (let i = 0; i < n; i++) {
        const nameLen = buf.readUInt16LE(at + 28), size = buf.readUInt32LE(at + 20), local = buf.readUInt32LE(at + 42);
        const name = buf.subarray(at + 46, at + 46 + nameLen).toString();
        const lnl = buf.readUInt16LE(local + 26);
        out[name] = zlib.inflateRawSync(buf.subarray(local + 30 + lnl, local + 30 + lnl + size));
        at += 46 + nameLen;
    }
    return out;
}

(async () => {
    const t = await boot();
    try {
        const fam = (await t.get('/brand/family.json')).json();
        const name = `openvibe-brand-${fam.version}.zip`;
        const dir = name.replace(/\.zip$/, '');

        await check('/brand links the ZIP named after the version, next to family.json', async () => {
            assert.deepEqual(fam.zip, { name, url: `${BASE}/brand/${name}` });
            const html = (await t.get('/brand')).text;
            const acts = html.match(/<div class="br-family-acts">([\s\S]*?)<\/div>/);
            assert.ok(acts, 'a row of the two downloads');
            assert.ok(acts[1].includes(`href="/brand/${name}"`), 'the ZIP at its version');
            assert.ok(acts[1].includes('href="/brand/family.json"'), 'beside family.json');
            assert.match(acts[1], /Download all · ZIP, [\d.]+ (MB|KB)/, 'its size, in words');
        });

        await check('the ZIP holds every family file, byte for byte, with family.json and a README', async () => {
            const res = await t.get(`/brand/${name}`);
            assert.equal(res.status, 200);
            assert.equal(res.headers.get('content-type'), 'application/zip');
            assert.ok(res.headers.get('content-disposition').includes(`filename="${name}"`), 'it saves under its version');
            assert.equal(res.headers.get('cache-control'), 'public, max-age=31536000, immutable', 'the name means these bytes');
            assert.equal(res.headers.get('access-control-allow-origin'), '*');
            const files = unzip(res.buffer);
            assert.deepEqual(JSON.parse(files[`${dir}/family.json`].toString()), fam, 'the same list the site serves');
            const readme = files[`${dir}/README.txt`].toString();
            assert.ok(readme.includes(fam.version) && readme.includes(fam.shared), 'the README names the version');
            assert.equal(Object.keys(files).length, fam.files.length + 2, 'nothing else in it');
            for (const f of fam.files) {
                const got = files[`${dir}/${f.kind}/${f.name}`];
                assert.ok(got, `${f.name} is in ${f.kind}/`);
                assert.equal(got.length, f.bytes, `${f.name}: the size listed`);
                if (f.kind !== 'font' && f.kind !== 'icon') assert.equal(rev(got), f.rev, `${f.name}: the bytes listed`);
                else assert.ok((await t.get(f.url.slice(BASE.length))).buffer.equals(got), `${f.name}: the bytes the site serves`);
            }
            const again = await t.get(`/brand/${name}`);
            assert.ok(again.buffer.equals(res.buffer), 'the same version gives the same bytes');
        });

        await check('an old version is gone, and the plain name leads to the current one', async () => {
            const old = await t.get('/brand/openvibe-brand-0000000000.zip');
            assert.equal(old.status, 404);
            const body = old.json();
            assert.equal(body.code, 'brand_version_gone');
            assert.equal(body.current, name);
            const latest = await t.get('/brand/openvibe-brand.zip');
            assert.equal(latest.status, 302);
            assert.equal(latest.headers.get('location'), `/brand/${name}`);
        });
    } finally {
        await t.close();
    }
    done();
})().catch((err) => { console.error(err); process.exit(1); });
