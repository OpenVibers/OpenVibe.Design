-- phase: expand
-- Stage games on the gallery (the stage plan's "a gallery: install and remix"): a listing may be a bot.stage-game@1
-- document (kind 'game'), handed over by OpenVibe.Bot (source 'bot'): a stream game's code, its options and looks, and
-- the pictures and sounds it uses (by their sha256, kept by Bot). Only the kind check widens; older releases never
-- write it.
ALTER TABLE design_element_listings DROP CONSTRAINT IF EXISTS design_element_listings_kind;
ALTER TABLE design_element_listings ADD CONSTRAINT design_element_listings_kind CHECK (kind IN ('element', 'pack', 'mixer', 'game'));
