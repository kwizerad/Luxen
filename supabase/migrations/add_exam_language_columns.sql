-- Persist explicit exam language across solo, group, and module exam histories
ALTER TABLE public.exam_attempts
  ADD COLUMN IF NOT EXISTS exam_language TEXT;

ALTER TABLE public.module_exam_attempts
  ADD COLUMN IF NOT EXISTS exam_language TEXT;

ALTER TABLE public.exam_challenges
  ADD COLUMN IF NOT EXISTS language TEXT;

-- Backfill exam_attempts.exam_language from group/solo challenge metadata when available
UPDATE public.exam_attempts AS ea
SET exam_language = CASE
  WHEN lower(ec.language) IN ('en', 'english') OR lower(ec.language) LIKE '%english%' THEN 'English'
  WHEN lower(ec.language) IN ('fr', 'french', 'français', 'francais') OR lower(ec.language) LIKE '%french%' OR lower(ec.language) LIKE '%français%' THEN 'French'
  WHEN lower(ec.language) IN ('rw', 'kinyarwanda', 'ikinyarwanda') OR lower(ec.language) LIKE '%kinyarwanda%' THEN 'Kinyarwanda'
  ELSE NULL
END
FROM public.exam_challenge_participants AS ecp
JOIN public.exam_challenges AS ec ON ec.id = ecp.challenge_id
WHERE ecp.exam_attempt_id = ea.id
  AND ea.exam_language IS NULL
  AND ec.language IS NOT NULL
  AND btrim(ec.language) <> '';

-- Backfill exam_attempts.exam_language from explicit language labels stored in category_name
UPDATE public.exam_attempts
SET exam_language = CASE
  WHEN lower(category_name) IN ('en', 'english') OR lower(category_name) LIKE '%english%' OR lower(category_name) LIKE '%official traffic rules%' THEN 'English'
  WHEN lower(category_name) IN ('fr', 'french', 'français', 'francais') OR lower(category_name) LIKE '%french%' OR lower(category_name) LIKE '%français%' OR lower(category_name) LIKE '%examen blanc officiel%' THEN 'French'
  WHEN lower(category_name) IN ('rw', 'kinyarwanda', 'ikinyarwanda') OR lower(category_name) LIKE '%kinyarwanda%' OR lower(category_name) LIKE '%ikizamini%' THEN 'Kinyarwanda'
  ELSE NULL
END
WHERE exam_language IS NULL
  AND category_name IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_exam_attempts_exam_language
  ON public.exam_attempts (exam_language);

CREATE INDEX IF NOT EXISTS idx_module_exam_attempts_exam_language
  ON public.module_exam_attempts (exam_language);

NOTIFY pgrst, 'reload schema';
