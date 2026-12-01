-- phase: expand
-- Robot crowd mixers on the gallery (plan §H2 stage 3: "Mixers are shared on Design's gallery and remixed"): a listing
-- may be a bot.crowd-mixer@1 document (kind 'mixer'), handed over by OpenVibe.Bot (source 'bot'). Only the checks
-- widen; older releases never write either value.
ALTER TABLE design_element_listings DROP CONSTRAINT IF EXISTS design_element_listings_kind;
ALTER TABLE design_element_listings ADD CONSTRAINT design_element_listings_kind CHECK (kind IN ('element', 'pack', 'mixer'));
ALTER TABLE design_element_listings DROP CONSTRAINT IF EXISTS design_element_listings_source;
ALTER TABLE design_element_listings ADD CONSTRAINT design_element_listings_source CHECK (source IN ('design', 'gallery', 'remix', 'official', 'live', 'bot'));
