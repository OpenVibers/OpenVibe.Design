-- phase: expand
-- Where a typeface drawn from an open face came from (plan 289: is it ready?): the font catalog's entry as it was when
-- it was drawn ({ id, family, license, version }), so its licence can be vouched for later and a base that changed or
-- left the catalog since is said to be unknown rather than passed. NULL for a face drawn from a description, and for
-- faces drawn before this (their base was never recorded, so their licence is unknown). Older releases ignore it.
ALTER TABLE ai_typefaces ADD COLUMN IF NOT EXISTS base_source jsonb;
