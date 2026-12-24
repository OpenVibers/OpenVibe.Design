'use strict';

/**
 * What one person may ask Create for: the one place these numbers live. designs.create() enforces them,
 * GET /api/create/options answers them, and /create shows them in its limits table (Shared's showcase.limits),
 * so the page can never promise more than the server allows.
 *
 *   prompt            characters in one prompt
 *   models            models chosen by hand in one run
 *   takes_per_model   takes from each of them
 *   takes_total       takes in one run
 *   designs_per_day   designs started in any 24 hours: guest (counted by address) and account (counted by account)
 */
const LIMITS = Object.freeze({
    prompt: 4000,
    models: 4,
    takes_per_model: 4,
    takes_total: 8,
    designs_per_day: Object.freeze({ guest: 2, account: 10 }),
});

/** A copy a caller may hand out or change without touching the source. */
function limits() {
    return { ...LIMITS, designs_per_day: { ...LIMITS.designs_per_day } };
}

module.exports = { LIMITS, limits };
