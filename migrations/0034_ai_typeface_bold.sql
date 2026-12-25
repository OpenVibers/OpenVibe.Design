-- phase: expand
-- The Bold of a typeface a person made (plan 289: consistent variants). New columns with defaults; an older
-- release ignores them.
--
-- The Bold's outlines sit beside the Regular's, in the same font units, and are compiled into their own files on
-- request, like the Regular. An empty list is a face with no Bold yet.
ALTER TABLE ai_typefaces ADD COLUMN IF NOT EXISTS bold_glyphs jsonb NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE ai_typefaces ADD COLUMN IF NOT EXISTS bold_model text COLLATE "C";
ALTER TABLE ai_typefaces ADD CONSTRAINT ai_typefaces_bold_glyphs_array CHECK (jsonb_typeof(bold_glyphs) = 'array');
