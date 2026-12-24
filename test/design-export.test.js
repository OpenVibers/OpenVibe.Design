'use strict';

/**
 * Download HTML: the working frame (or any kept version) as the person's own plain file. Only whoever may edit the
 * design gets it, it is a download and never a page on this origin, it follows undo, it opens without a request,
 * and a pick saved before versions were kept still downloads. The AI is the in-process fake; nothing spends money.
 */
const assert = require('assert');
const { boot, check, done } = require('./helpers/boot');

const slots = [{ provider: 'alpha', model: 'one' }, { provider: 'beta', model: 'two' }, { provider: 'gamma', model: 'three' }];
const page = (title) => `<!doctype html><html><head><meta charset="windows-1252"><style>body{background:#ffffff;color:#222222}</style></head><body><section><h1>${title}</h1><p>Body copy é</p><script>alert(1)</script></section></body></html>`;
// A frame with text before its own <head> tag, a remote image and a form that posts to another server.
const beforeHead = '<!doctype html><html lang="en"><p>A note first</p><head><title>T</title></head><body><img src="https://tracker.example/p.gif">'
    + '<form action="https://collect.example/join" method="post"><input name="email"><button>Join</button></form></body></html>';
const FILE_POLICY = "default-src 'none'; img-src data:; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'";
const ai = {
    slotPlan: async () => ({ slots }),
    generate: async ({ slot, prompt }) => ({ html: String(prompt).startsWith('Text before the head') ? beforeHead : page('Generated'),
        provider: slot.provider, model: slot.model, cost_usd: 0.001, ms: 50 }),
};
const pause = (ms) => new Promise(resolve => setTimeout(resolve, ms));
const H1 = 'body > section:nth-of-type(1) > h1:nth-of-type(1)';

(async () => {
    const t = await boot({ ai });
    const kim = t.network.addUser('kim');
    const bob = t.network.addUser('bob');
    const POST = { origin: 'https://openvibe.design' };
    let ip = 0;
    async function make(prompt, as) {
        const created = await t.get('/api/v1/designs', { ...POST, as, headers: { 'x-forwarded-for': `203.0.113.${++ip}` }, json: { prompt, kind: 'page' } });
        assert.equal(created.status, 201, created.text);
        const { id } = created.json().design;
        const key = created.json().editKey || null;
        for (let i = 0; i < 80; i++) {
            const r = await t.get(`/api/v1/designs/${id}${key ? `?key=${encodeURIComponent(key)}` : ''}`, { as });
            if (r.json().design.status === 'done') return { id, key };
            await pause(20);
        }
        throw new Error('design generation did not finish');
    }
    const withKey = (key) => (key ? { headers: { 'x-design-key': key } } : {});
    const pick = (id, { key, as } = {}) => t.get(`/api/v1/designs/${id}/pick`, { ...POST, as, ...withKey(key), json: { variantIndex: 1 } });
    const click = (id, body, { key, as } = {}) => t.get(`/api/v1/designs/${id}/click`, { ...POST, as, ...withKey(key), json: body });
    const download = (id, { key, as, seq } = {}) => {
        const q = new URLSearchParams();
        if (key) q.set('key', key);
        if (seq != null) q.set('seq', String(seq));
        return t.get(`/api/v1/designs/${id}/export.html${q.toString() ? `?${q}` : ''}`, { as });
    };

    try {
        await check('the working frame downloads as one sandboxed, self-contained file', async () => {
            const { id, key } = await make('A bakery landing page');
            assert.equal((await download(id, { key })).status, 409, 'nothing to download before a pick');
            const before = await t.get(`/d/${id}?key=${encodeURIComponent(key)}`);
            assert.doesNotMatch(before.text, /Download HTML/, 'no link before there is a working frame');
            assert.equal((await pick(id, { key })).status, 201);

            const r = await download(id, { key });
            assert.equal(r.status, 200, r.text);
            assert.match(r.headers.get('content-type'), /^text\/html; charset=utf-8/);
            assert.equal(r.headers.get('content-disposition'), `attachment; filename="openvibe-design-${id}-v1.html"`);
            assert.equal(r.headers.get('cache-control'), 'private, no-store');
            assert.equal(r.headers.get('x-content-type-options'), 'nosniff');
            assert.equal(r.headers.get('content-security-policy'), `sandbox; ${FILE_POLICY}`);
            const file = r.text;
            assert.match(file, /^<!doctype html>/);
            assert.match(file, /<h1>Generated<\/h1>/);
            assert.match(file, /<style id="design-tokens">:root\{--/, 'the look travels with the file');
            assert.ok(file.startsWith(`<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${FILE_POLICY}">`),
                'the charset and the policy come before any tag of the frame');
            assert.equal((file.match(/<meta charset/gi) || []).length, 1, 'one charset, and it is utf-8');
            assert.equal((file.match(/http-equiv="Content-Security-Policy"/gi) || []).length, 1, 'one policy');
            assert.doesNotMatch(file, /<script\b/i);

            const canvas = await t.get(`/d/${id}?key=${encodeURIComponent(key)}`);
            assert.match(canvas.text, new RegExp(`href="/api/v1/designs/${id}/export\\.html\\?key=${encodeURIComponent(key)}" download>Download HTML</a>`));
        });

        await check('text before the frame\'s own <head> cannot push the policy out of <head>, and a form cannot post anywhere', async () => {
            // A browser starts <body> at the text, so a meta written after the frame's <head> tag would sit in <body>,
            // where a CSP meta is ignored and the remote image loads. Before any tag, the parser puts it in <head>.
            const { id, key } = await make('Text before the head, please');
            assert.equal((await pick(id, { key })).status, 201);
            const r = await download(id, { key });
            assert.equal(r.status, 200, r.text);
            const file = r.text;
            const policy = `<meta http-equiv="Content-Security-Policy" content="${FILE_POLICY}">`;
            assert.ok(file.startsWith(`<!doctype html><meta charset="utf-8">${policy}`), file.slice(0, 200));
            assert.ok(file.indexOf(policy) < file.indexOf('<p>A note first</p>'), 'the policy is read before the first content');
            assert.match(file, /<html lang="en">/, 'the frame\'s own document follows unchanged');
            assert.match(file, /form-action 'none'/, 'a form in the file posts nowhere, as on the canvas');
        });

        await check('it follows edits and undo, and any kept version can be asked for by number', async () => {
            const { id, key } = await make('A versioned page');
            assert.equal((await pick(id, { key })).status, 201);
            assert.equal((await click(id, { path: H1, text: 'Second take' }, { key })).status, 201);
            const now = await download(id, { key });
            assert.match(now.text, /<h1[^>]*>Second take<\/h1>/);
            assert.match(now.headers.get('content-disposition'), /-v2\.html"$/);
            const first = await download(id, { key, seq: 1 });
            assert.equal(first.status, 200);
            assert.match(first.text, /<h1>Generated<\/h1>/);
            assert.match(first.headers.get('content-disposition'), /-v1\.html"$/);

            const undo = await t.get(`/api/v1/designs/${id}/undo`, { ...POST, ...withKey(key), json: {} });
            assert.equal(undo.json().pick.currentSeq, 1);
            assert.match((await download(id, { key })).text, /<h1>Generated<\/h1>/, 'the download is what the canvas shows now');

            assert.equal((await download(id, { key, seq: 9 })).status, 404);
            for (const seq of ['0', 'abc', '-1', '1.5', '1e3']) assert.equal((await download(id, { key, seq })).status, 422, seq);
        });

        await check('only whoever may edit it gets the file', async () => {
            const guest = await make('A guest secret page');
            assert.equal((await pick(guest.id, { key: guest.key })).status, 201);
            assert.equal((await download(guest.id, { key: 'not-the-key' })).status, 403);
            assert.equal((await download(guest.id)).status, 403);
            assert.equal((await download(guest.id, { as: bob })).status, 403);

            const mine = await make('Kim only', kim);
            assert.equal((await pick(mine.id, { as: kim })).status, 201);
            assert.equal((await download(mine.id, { as: kim })).status, 200, 'the owner downloads with the session, no key');
            assert.equal((await download(mine.id, { as: bob })).status, 403);
            const share = await t.get(`/api/v1/design/${mine.id}/share`, { method: 'PUT', as: kim, headers: { 'sec-fetch-site': 'same-origin' }, json: { audience: 'public' } });
            assert.equal(share.status, 200, share.text);
            assert.equal((await t.get(`/api/v1/designs/${mine.id}`, { as: bob })).status, 200, 'Everyone may look');
            assert.equal((await download(mine.id, { as: bob })).status, 403, 'looking is not owning the file');
            assert.equal((await download(mine.id)).status, 403);
        });

        await check('a pick saved before versions were kept still downloads its working frame', async () => {
            const { id, key } = await make('An older pick');
            assert.equal((await pick(id, { key })).status, 201);
            await t.store.db.exec('DELETE FROM design_versions WHERE design_id=$1', [id]);
            const r = await download(id, { key });
            assert.equal(r.status, 200, r.text);
            assert.match(r.text, /<h1>Generated<\/h1>/);
            assert.equal((await download(id, { key, seq: 1 })).status, 404, 'a version that was never kept is not invented');
            const rows = await t.store.db.many('SELECT seq FROM design_versions WHERE design_id=$1', [id]);
            assert.equal(rows.length, 0, 'a download writes nothing');
        });
    } finally {
        await t.close();
    }
    done();
})().catch(err => { console.error(err); process.exit(1); });
