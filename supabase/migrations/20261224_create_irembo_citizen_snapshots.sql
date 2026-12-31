-- Migration: Create irembo_citizen_snapshots table
-- Purpose:
--   1. Preserve every useful field, image, license, category, exam code, and exam score
--      ever retrieved from Irembo for a 16-digit National ID.
--   2. Recover previously retrieved data whenever Irembo later restricts or omits it.
--   3. Support incremental, field-level updates so only newly added or changed fields
--      are written on subsequent checks while all unchanged data stays intact.
-- Created: 2026-12-24

CREATE TABLE IF NOT EXISTS public.irembo_citizen_snapshots (
    national_id TEXT PRIMARY KEY CHECK (national_id ~ '^[0-9]{16}$'),
    citizen_profile JSONB NOT NULL DEFAULT '{}'::jsonb,
    dl_info JSONB,
    theory_exam_info JSONB,
    exam_codes JSONB NOT NULL DEFAULT '{"practical":[],"theory":[]}'::jsonb,
    exam_results JSONB NOT NULL DEFAULT '{}'::jsonb,
    field_history JSONB NOT NULL DEFAULT '[]'::jsonb,
    last_diagnostics JSONB,
    sync_count INTEGER NOT NULL DEFAULT 1 CHECK (sync_count >= 1),
    first_synced_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    last_synced_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    last_changed_at TIMESTAMPTZ,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_irembo_citizen_snapshots_last_synced_at
    ON public.irembo_citizen_snapshots (last_synced_at DESC);

CREATE INDEX IF NOT EXISTS idx_irembo_citizen_snapshots_last_changed_at
    ON public.irembo_citizen_snapshots (last_changed_at DESC NULLS LAST);

-- Keep strict Row Level Security: only trusted server-side routes (service_role)
-- may read or write citizen snapshots containing sensitive NIDA records.
ALTER TABLE public.irembo_citizen_snapshots ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Service role manages irembo_citizen_snapshots" ON public.irembo_citizen_snapshots;
CREATE POLICY "Service role manages irembo_citizen_snapshots"
    ON public.irembo_citizen_snapshots
    FOR ALL
    TO service_role
    USING (true)
    WITH CHECK (true);

REVOKE ALL ON TABLE public.irembo_citizen_snapshots FROM anon, authenticated;
GRANT ALL ON TABLE public.irembo_citizen_snapshots TO service_role;

COMMENT ON TABLE public.irembo_citizen_snapshots IS
    'Incremental per-National-ID snapshot of available Irembo/NIDA data, license details, exam codes, and exam scores. Only changed or newly added fields are updated on re-sync; missing upstream fields are recovered from the saved snapshot.';
