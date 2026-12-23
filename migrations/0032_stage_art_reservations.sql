-- phase: expand
-- Generated Stage art's reservations (server/stage-art.js): one row per picture's price set aside, so each is settled
-- or released exactly once. design_stage_art_spend.spent_nano_usd is the sum of the day's open reservations' prices
-- and its settled ones' charges; a reservation's row and the day's total change together in one statement.
CREATE TABLE IF NOT EXISTS design_stage_art_reservation (
    id                text        PRIMARY KEY,
    day               date        NOT NULL,
    model             text        NOT NULL,
    reserved_nano_usd bigint      NOT NULL CHECK (reserved_nano_usd >= 0),
    state             text        NOT NULL DEFAULT 'reserved' CHECK (state IN ('reserved', 'settled', 'released')),
    charged_nano_usd  bigint      CHECK (charged_nano_usd >= 0),
    created_at        timestamptz NOT NULL DEFAULT now(),
    settled_at        timestamptz
);
CREATE INDEX IF NOT EXISTS design_stage_art_reservation_day ON design_stage_art_reservation (day, state);
