'use strict';
/**
 * ADR-033: every table in this service with a person column is either in the account-data map, keyed under the
 * row that owns it, or exempted with a reason. A new table with one fails here until it is answered for.
 */
const assert = require('assert');
const { uncovered } = require('openvibe-sdk/account-data');
const { TABLES, create } = require('../server/identity/account-data');
const { testDb } = require('./helpers/db');

(async () => {
    const d = await testDb();
    try {
        const missing = await uncovered(d.db, {
            tables: TABLES,
            // versions belong to the design and cascade with it; the person who made one (created_by) is in TABLES
            taskKeyed: [{ table: 'design_versions', key: 'design_id', parent: 'designs' }],
            exempt: {
                config_snapshots: 'D11 owner settings: created_by/activated_by is the acting administrator (usr_...) for the config audit trail; the values are network configuration, not the person\'s account data, and are kept for rollback/history',
                account_data_events: 'the ledger of requests itself: which export and deletion design applied',
                design_index_revisions: 'the Search index sequencer: owner is the service (design), the rows are icon and theme pages, never a person',
                share_members: 'who a design is shared with: exported as shared_with_me.json, and erased by extraErase',
                share_access_requests: 'pending access requests: transient, erased by extraErase',
                share_transfers: 'pending ownership transfers: transient, erased by extraErase',
                share_deliveries: 'the delivery queue for share events/notifications; rows carry ids and are delivered once',
                share_log: 'the append-only sharing audit trail; rows carry subject ids, never titles or content',
                shares: 'the share.v1 row of a design: exported as shares.json (owned) or shared_with_me.json, erased by extraErase',

            },
        });
        assert.deepStrictEqual(missing, [], `a table with a person column is neither covered nor exempted: ${missing.join(', ')}`);
        console.log('  ✓ every table that names a person is covered or exempted with a reason');

        // A share editor's version on someone else's design: what they asked for is theirs to export, and the
        // deletion stops the version naming them while the owner's history stays; their own design goes whole.
        const ED = 'usr_01JZ0000000000000000000EDT';
        const OWN = 'usr_01JZ0000000000000000000OWN';
        await d.db.exec("INSERT INTO designs (id, prompt, kind, owner) VALUES ('dsn_owner', 'an owner page', 'page', $1), ('dsn_editor', 'an editor page', 'page', $2)", [OWN, ED]);
        await d.db.exec(`INSERT INTO design_versions (design_id, seq, variant_index, variant_id, kind, html, instruction, created_by) VALUES
            ('dsn_owner', 1, 0, 'v0', 'generated', '<h1>owner frame</h1>', NULL, $1),
            ('dsn_owner', 2, 0, 'v0', 'chat', '<h1>edited frame</h1>', 'make the title blue', $2),
            ('dsn_editor', 1, 0, 'v0', 'generated', '<h1>editor frame</h1>', NULL, $2)`, [OWN, ED]);
        const accountData = create({ db: d.db, log: { warn() {}, info() {}, error() {} } });
        const part = await accountData.exportPart(ED);
        const versions = part.files.find((f) => f.name === 'design_versions.json');
        assert.ok(versions, 'the editor\'s versions are exported');
        assert.deepStrictEqual(versions.content.map((v) => `${v.design_id}#${v.seq}`).sort(), ['dsn_editor#1', 'dsn_owner#2']);
        assert.ok(versions.content.some((v) => v.instruction === 'make the title blue'));
        assert.ok(!JSON.stringify(versions.content).includes('frame</h1>'), 'the frame HTML is not exported');
        assert.ok(!JSON.stringify(part).includes(OWN), 'the design owner is never named');
        await accountData.erase([ED]);
        assert.strictEqual(Number(await d.db.value("SELECT COUNT(*) FROM design_versions WHERE design_id = 'dsn_editor'")), 0, 'the editor\'s own design takes its versions with it');
        const kept = await d.db.many("SELECT seq, created_by FROM design_versions WHERE design_id = 'dsn_owner' ORDER BY seq");
        assert.deepStrictEqual(kept.map((v) => [v.seq, v.created_by]), [[1, OWN], [2, null]], 'the owner\'s history stays and no longer names the editor');
        assert.strictEqual(Number(await d.db.value('SELECT COUNT(*) FROM design_versions WHERE created_by = $1', [ED])), 0);
        console.log('  ✓ a share editor\'s versions are exported without the frame and stop naming them on deletion');
    } finally { await d.close(); }
})();
