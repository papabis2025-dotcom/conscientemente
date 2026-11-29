BEGIN;

ALTER TABLE public.flashcard_decks
  ADD COLUMN IF NOT EXISTS subject_ids TEXT[],
  ADD COLUMN IF NOT EXISTS topic_ids TEXT[];

-- Os registros anteriores mantêm NULL até a configuração explícita dos vínculos.
ALTER TABLE public.flashcard_decks
  ALTER COLUMN subject_ids SET DEFAULT '{}',
  ALTER COLUMN topic_ids SET DEFAULT '{}';

NOTIFY pgrst, 'reload schema';
COMMIT;
