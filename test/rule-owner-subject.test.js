'use strict';
const assert = require('node:assert/strict');
const { createRuleProposals } = require('../server/deepdive/proposals');

(async () => {
    const subject = 'usr_01ARZ3NDEKTSV4RRFFQ69G5FAV';
    let decision;
    const options = { store: {
        proposal: async () => ({ id: 'proposal', state: 'proposed' }),
        decideProposal: async (_, data) => (decision = data),
        publicProposal: async (record) => record,
    } };
    const auth = createRuleProposals({ ...options, config: { ownerSubject: subject } });
    const owner = { kind: 'user', subject, username: 'newname' };
    assert.equal(auth.isOwner(owner), true);
    assert.equal(auth.isOwner({ kind: 'guest', subject }), false);
    assert.equal(createRuleProposals(options).isOwner(owner), false);
    await auth.decide('proposal', 'dismiss', owner);
    assert.equal(decision.by, subject, 'the record is keyed by account, not presentation');
    console.log('rule owner subject: ok');
})().catch((err) => { console.error(err); process.exit(1); });
