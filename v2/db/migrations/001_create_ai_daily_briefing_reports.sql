-- =============================================================================
-- MARKET ENGINE 2.0 — AI Daily Briefing (Phase 1)
-- Migration: 001_create_ai_daily_briefing_reports.sql
--
-- Design Principles:
-- 1. Strictly separated from RAW_HISTORY / market raw data tables.
-- 2. Separates report_date / generated_at from market_observation_date / engine_last_updated_at.
-- 3. Supports full continuous-reading reports, structured 6-section JSONB,
--    source traceability, freshness audit, historical queries, and versioning.
-- 4. Enforces valid engine_data_status (FRESH / STALE / INCOMPLETE / UNAVAILABLE)
--    and report_status at the database constraint level.
-- 5. Ready for Supabase PostgreSQL with Row Level Security (RLS).
-- =============================================================================

CREATE TABLE IF NOT EXISTS public.ai_daily_briefing_reports (
  id                      TEXT PRIMARY KEY,
  report_date             DATE NOT NULL,
  report_title            TEXT NOT NULL,
  report_type             TEXT NOT NULL DEFAULT 'DAILY_BRIEFING'
                          CHECK (report_type IN ('DAILY_BRIEFING', 'SPECIAL_BRIEFING', 'PRE_MARKET_BRIEFING')),
  report_version          TEXT NOT NULL DEFAULT 'briefing-v1.0.0',
  executive_conclusion    TEXT NOT NULL,
  report_body             TEXT NOT NULL,
  report_sections         JSONB NOT NULL,
  market_observation_date DATE,
  generated_at            TIMESTAMPTZ NOT NULL,
  source_metadata         JSONB NOT NULL DEFAULT '[]'::jsonb,
  engine_data_status      TEXT NOT NULL
                          CHECK (engine_data_status IN ('FRESH', 'STALE', 'INCOMPLETE', 'UNAVAILABLE')),
  engine_last_updated_at  TIMESTAMPTZ,
  report_status           TEXT NOT NULL DEFAULT 'PUBLISHED'
                          CHECK (report_status IN ('DRAFT', 'PUBLISHED', 'ARCHIVED', 'SUPERSEDED')),
  policy_compliance       JSONB NOT NULL DEFAULT '{"passed": true, "policy_version": "me2-policy-v1.0.0"}'::jsonb,
  created_at              TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at              TIMESTAMPTZ NOT NULL DEFAULT NOW(),

  CONSTRAINT uq_briefing_date_type_version UNIQUE (report_date, report_type, report_version),
  CONSTRAINT chk_report_sections_is_object CHECK (jsonb_typeof(report_sections) = 'object'),
  CONSTRAINT chk_source_metadata_is_array  CHECK (jsonb_typeof(source_metadata) = 'array')
);

-- Historical query & latest-report lookup indexes
CREATE INDEX IF NOT EXISTS idx_ai_briefing_report_date_desc
  ON public.ai_daily_briefing_reports (report_date DESC, generated_at DESC);

CREATE INDEX IF NOT EXISTS idx_ai_briefing_status_date
  ON public.ai_daily_briefing_reports (report_status, report_date DESC);

CREATE INDEX IF NOT EXISTS idx_ai_briefing_obs_date
  ON public.ai_daily_briefing_reports (market_observation_date DESC);

-- Automatic updated_at maintenance trigger
CREATE OR REPLACE FUNCTION public.set_ai_briefing_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_ai_briefing_updated_at ON public.ai_daily_briefing_reports;
CREATE TRIGGER trg_ai_briefing_updated_at
  BEFORE UPDATE ON public.ai_daily_briefing_reports
  FOR EACH ROW
  EXECUTE FUNCTION public.set_ai_briefing_updated_at();

-- Row Level Security (Supabase convention: authenticated/public read of PUBLISHED reports, service_role write)
ALTER TABLE public.ai_daily_briefing_reports ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Allow read published briefings" ON public.ai_daily_briefing_reports;
CREATE POLICY "Allow read published briefings"
  ON public.ai_daily_briefing_reports
  FOR SELECT
  USING (report_status IN ('PUBLISHED', 'ARCHIVED'));

DROP POLICY IF EXISTS "Allow service role full access on briefings" ON public.ai_daily_briefing_reports;
CREATE POLICY "Allow service role full access on briefings"
  ON public.ai_daily_briefing_reports
  FOR ALL
  USING (auth.role() = 'service_role')
  WITH CHECK (auth.role() = 'service_role');

COMMENT ON TABLE public.ai_daily_briefing_reports IS
  'MARKET ENGINE 2.0 AI Daily Briefing reports. Isolated from RAW_HISTORY and quantitative market tables.';
