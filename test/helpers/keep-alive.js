'use strict';
/**
 * A test server that keeps idle connections as long as production (server/index.js, KEEP_ALIVE_MS) and still closes
 * promptly. close() alone only drops the connections idle at that moment: one whose request was still open then
 * (its head or body still arriving, or its answer not yet sent) was kept for the whole 65 s idle limit after it was
 * answered. Once closing, every request that ends lets its idle connection go at once.
 *
 *   const close = keepAlive(server);  … await close();
 */
const { KEEP_ALIVE_MS } = require('../../server/index');

function keepAlive(server) {
    server.keepAliveTimeout = KEEP_ALIVE_MS;
    let closing = false;
    const letGo = () => { if (closing) setImmediate(() => server.closeIdleConnections()); };
    server.on('request', (req, res) => { res.on('finish', letGo); req.on('end', letGo); });
    return () => new Promise((resolve) => { closing = true; server.close(() => resolve()); });
}

module.exports = { keepAlive, KEEP_ALIVE_MS };
