'use strict';
// Many requests per test file: the per-address limits would answer 429 part-way.
process.env.DESIGN_RATE_LIMIT_PER_MIN = process.env.DESIGN_RATE_LIMIT_PER_MIN || '100000';
/**
 * Boots OpenVibe.Design on a temp database with mock Network and Bench, captures log lines, and returns a small
 * HTTP client. Every test file gets its own process, database, Network, Bench and app.
 *
 *   const t = await boot();
 *   t.get(path, { as: user, json, headers, method, origin })
 *   t.signIn(user) → cookie header value (design_at = a Network user token, as after /auth/callback)
 *   await t.tick() → drive the fake Bench generation loop once
 *   t.logs(), t.dbDump()
 */
const http = require('http');
const { startNetwork } = require('./network');
const { startBench } = require('./bench');
const { keepAlive } = require('./keep-alive');

async function boot(opts = {}) {
    const network = await startNetwork(opts.network || {});
    const bench = opts.bench || await startBench({ network });
    const env = {
        NODE_ENV: 'test', PORT: '0', BASE_URL: 'https://openvibe.design', TRUST_PROXY: '1',
        OV_NETWORK_URL: network.url, OV_NETWORK_INTERNAL_URL: network.url, OV_NETWORK_ISSUER: network.url,
        OV_OAUTH_CLIENT_ID: 'design', OV_OAUTH_CLIENT_SECRET: 'design-secret', COOKIE_SECURE: 'false',
        OV_BENCH_INTERNAL_URL: bench.url,
        OV_CODES_URL: network.url,
        OV_BENCH_URL: bench.url,
        DESIGN_RATE_LIMIT_PER_MIN: '100000',
        DESIGN_DRILL: '1',
        DESIGN_AI_POLL_MS: '10',
        DESIGN_AI_WAIT_MS: '5000',
        DESIGN_ARENA_JOB_INTERVAL_MS: '100000',
        DESIGN_DEEP_DIVE_POLL_MS: '10',
        ...(opts.ai && opts.ai.url ? { DESIGN_DEEP_DIVE_URL: opts.ai.url } : {}),
        ...(opts.env || {}),
    };
    for (const [k, v] of Object.entries(opts.env || {})) if (v === null) delete env[k];

    const logLines = [];
    const log = {
        log: (...a) => logLines.push(a.map(String).join(' ')),
        info: (...a) => logLines.push(a.map(String).join(' ')),
        warn: (...a) => logLines.push(a.map(String).join(' ')),
        error: (...a) => logLines.push(a.map(String).join(' ')),
    };

    const configLib = require('../../server/config');
    const { createApp } = require('../../server/app');
    const { createStore } = require('../../server/db');
    const config = configLib.load(env);
    const testdb = opts.store ? null : await require('./db').testDb({ store: opts.testStore });
    const store = opts.store || createStore(testdb.db, { now: opts.now });
    const built = await createApp({ config, store, log, now: opts.now, accountSend: opts.accountSend, random: opts.random, ai: opts.ai, publisher: opts.publisher, balance: opts.balance, createOptions: opts.createOptions,
        deepDive: opts.deepDive, deepDiveStore: opts.deepDiveStore, deepDiveAi: opts.deepDiveAi, proposals: opts.proposals, rulePr: opts.rulePr, overlayLint: opts.overlayLint });
    await built.ctx.keys.ensure();
    // Idle connections stay open as long as in production (server/index.js). With Node's 5 s default, a request sent
    // after a test spent over 5 s off HTTP (PGlite blocks the event loop) could reuse a socket just as the server
    // closed it, and fetch failed with ECONNRESET (icons.test.js on main, 12-24).
    // It still closes once a request open at close is answered (helpers/keep-alive.js).
    let closeServer;
    const server = await new Promise((resolve) => { const s = http.createServer(built.app); closeServer = keepAlive(s); s.listen(0, '127.0.0.1', () => resolve(s)); });
    const base = `http://127.0.0.1:${server.address().port}`;

    const signIn = (user) => `design_at=${network.userToken(user)}`;

    async function get(p, o = {}) {
        const headers = { ...(o.headers || {}) };
        if (o.as) headers.cookie = [signIn(o.as), headers.cookie].filter(Boolean).join('; ');
        if (o.cookie) headers.cookie = o.cookie;
        let body = o.body;
        if (o.json !== undefined) { body = JSON.stringify(o.json); headers['content-type'] = 'application/json'; }
        const method = o.method || (body ? 'POST' : 'GET');
        if (o.origin) headers.origin = o.origin;
        const res = await fetch(base + p, { method, headers, body, redirect: 'manual' });
        const buf = Buffer.from(await res.arrayBuffer());
        const text = buf.toString('utf8');
        return {
            status: res.status,
            headers: res.headers,
            text,
            buffer: buf,
            json() { return JSON.parse(text); },
        };
    }

    async function dbDump() {
        const db = built.ctx.s.db;
        const tables = (await db.many("SELECT table_name AS name FROM information_schema.tables WHERE table_schema = current_schema()")).map((r) => r.name);
        return (await Promise.all(tables.map(async (tname) => JSON.stringify(await db.many(`SELECT * FROM "${tname}"`))))).join('\n');
    }

    return {
        base, network, bench, config, ctx: built.ctx, store: built.ctx.s, get, signIn, dbDump,
        tick: () => bench.tick(),
        logs: () => logLines.join('\n'),
        async close() {
            built.ctx.jobs.stop();
            await closeServer();
            built.ctx.keys.client.stop();
            if (testdb) await testdb.close();
            await network.close();
            if (!opts.bench) await bench.close();
        },
    };
}

let failures = 0;
async function check(name, fn) {
    try {
        await fn();
        process.stdout.write(`  ✓ ${name}\n`);
    } catch (e) {
        failures++;
        process.stdout.write(`  ✗ ${name}\n      ${(e.stack || String(e)).split('\n').slice(0, 10).join('\n      ')}\n`);
    }
}
function done() {
    process.stdout.write(failures ? `\n${failures} failed\n` : '\nall passed\n');
    process.exit(failures ? 1 : 0);
}

module.exports = { boot, check, done };
