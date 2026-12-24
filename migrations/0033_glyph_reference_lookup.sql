-- phase: expand
-- How a glyph draft's reference lookup went (plan 291): { status: found | empty | withheld | unavailable | not_asked,
-- source, fallback, withheld }. Drafts made before this have none (NULL): their lookup was not recorded.
ALTER TABLE glyph_drafts ADD COLUMN IF NOT EXISTS references_lookup jsonb;
