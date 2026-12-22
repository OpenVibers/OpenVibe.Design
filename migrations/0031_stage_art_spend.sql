-- phase: expand
-- Generated Stage art's daily budget (server/stage-art.js): what was set aside for pictures on each UTC day, in
-- nano-USD. A reservation only lands while the day's total stays within the owner's cap; nothing else writes here.
CREATE TABLE IF NOT EXISTS design_stage_art_spend (
    day            date        PRIMARY KEY,
    spent_nano_usd bigint      NOT NULL DEFAULT 0 CHECK (spent_nano_usd >= 0),
    updated_at     timestamptz NOT NULL DEFAULT now()
);
