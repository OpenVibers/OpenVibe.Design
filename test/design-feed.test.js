'use strict';
// 12-11 (the owner: the feed "is missing stuff and missing some sites"): openvibe.design publishes its design decisions
// and openvibe-shared's releases for the one feed (openvibe-shared/feed-source at /api/v1/feed/public).
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { normaliseItem } = require('openvibe-shared/feed-source');
const { RULES } = require('../server/rules/register');

const src = fs.readFileSync(path.join(__dirname, '..', 'server', 'app.js'), 'utf8');
assert.ok(/app\.get\(FEED_PATH, createFeedSource\(\{ site: 'design'/.test(src), 'the feed is served');
const rule = RULES.find((r) => r.id === 'copy-works-in-the-tap');
const item = normaliseItem({ id: rule.id, type: 'rule', kind: 'update', title: `Design rule ${rule.n}: ${rule.rule}`, text: rule.why,
    url: `https://openvibe.design/rules#${rule.id}`, at: `${rule.decided}T00:00:00.000Z` }, { origin: 'https://openvibe.design' });
assert.ok(item && item.title.startsWith('Design rule ') && item.at === '2026-12-11T00:00:00.000Z', 'a rule is a feed item on the day it was decided');
assert.ok(RULES.every((r) => /^[A-Za-z0-9._:~-]{1,160}$/.test(r.id)), 'every rule id names a feed item');
assert.ok(/replace\(\/\[`\*_\]\/g, ''\)\.replace\(\/\[:;,\\s\]\+\$\/, ''\)/.test(src), 'a release title is words: no Markdown marks, no trailing colon');
assert.ok(/releases\.filter\(\(x\) => x\.at >= since\(14\)\)\.slice\(0, 12\)/.test(src), 'not a flood: 12 releases of the last 14 days');
console.log('design-feed: decisions and releases in the one feed');
