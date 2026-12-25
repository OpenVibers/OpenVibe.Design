'use strict';
// The test boot keeps an idle connection open as long as production does (server/index.js, KEEP_ALIVE_MS). With
// Node's 5 s default, a request a test sent after more than 5 s off HTTP could reuse the socket just as the server
// closed it, and fetch failed with ECONNRESET (icons.test.js went red on main this way, 12-24).
//   node test/boot-keep-alive.test.js
const assert = require('node:assert/strict');
const net = require('node:net');
const { boot, check, done } = require('./helpers/boot');
const { startNetwork } = require('./helpers/network');
const { startBench } = require('./helpers/bench');
const { KEEP_ALIVE_MS } = require('../server/index');

const ask = (socket) => new Promise((resolve, reject) => {
    let got = '';
    const onData = (chunk) => { got += chunk; if (/\r\n\r\n/.test(got)) { off(); resolve(got); } };
    const onEnd = () => { off(); reject(new Error('the server closed the connection')); };
    const off = () => { socket.off('data', onData); socket.off('end', onEnd); socket.off('error', onEnd); };
    socket.on('data', onData); socket.once('end', onEnd); socket.once('error', onEnd);
    socket.write('GET /api/health HTTP/1.1\r\nHost: 127.0.0.1\r\nConnection: keep-alive\r\n\r\n');
});

// A request still open when the server is closed: the head is in (the server answered 100 Continue), the body is not.
// close() is called, then the body is sent. The server must answer it and then let the connection go, so close()
// ends with that request, not after the 65 s idle limit (a test file's budget is 90 s, test/run.js).
async function closesWithTheRequest(url, close) {
    const { port } = new URL(url);
    const socket = net.connect(Number(port), '127.0.0.1');
    socket.setEncoding('utf8');
    let got = '';
    const ended = new Promise((resolve) => { socket.once('end', resolve); socket.once('close', resolve); });
    const continued = new Promise((resolve, reject) => {
        socket.on('data', (chunk) => { got += chunk; if (/100 Continue/.test(got)) resolve(); });
        socket.once('error', reject);
    });
    socket.write('POST /api/health HTTP/1.1\r\nHost: 127.0.0.1\r\nContent-Type: application/json\r\nContent-Length: 2\r\nExpect: 100-continue\r\n\r\n');
    let limit;
    try {
        await continued;
        const closed = close();
        socket.write('{}');
        const late = new Promise((resolve) => { limit = setTimeout(resolve, 3_000, 'late'); });
        assert.notEqual(await Promise.race([Promise.all([closed, ended]), late]), 'late', 'close() ends with the request, not after the idle limit');
        assert.match(got, /100 Continue\r\n\r\nHTTP\/1\.1 \d{3} /, 'the open request was answered');
    } finally { clearTimeout(limit); socket.destroy(); }
}

(async () => {
    await check('the Bench stand-in closes once a request open at close is answered', async () => {
        const network = await startNetwork();
        try {
            const bench = await startBench({ network });
            await closesWithTheRequest(bench.url, () => bench.close());
        } finally { await network.close(); }
    });
    await check('the boot closes once a request open at close is answered', async () => {
        const t = await boot();
        await closesWithTheRequest(t.base, () => t.close());
    });
    const t = await boot();
    try {
        await check('an idle connection outlives Node\'s 5 s default, as in production', async () => {
            assert.ok(KEEP_ALIVE_MS > 5_000);
            const { port } = new URL(t.base);
            const socket = net.connect(Number(port), '127.0.0.1');
            socket.setEncoding('utf8');
            try {
                const first = await ask(socket);
                assert.match(first, new RegExp(`keep-alive: timeout=${KEEP_ALIVE_MS / 1000}`, 'i'), 'the server names production\'s idle limit');
                await new Promise((r) => setTimeout(r, 6_000));
                assert.ok(!socket.destroyed && socket.readyState === 'open', 'still open after 6 s idle');
                assert.match(await ask(socket), /^HTTP\/1\.1 /, 'the reused connection answers');
            } finally { socket.destroy(); }
        });
    } finally { await t.close(); }
    done();
})().catch((err) => { console.error(err); process.exit(1); });
