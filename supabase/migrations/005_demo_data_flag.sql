-- Migration 005: Separate Demo Sample Data from Real Operational Records
-- Safe & idempotent: can be re-run in the Supabase SQL Editor after 004_intervention_dates.sql.

-- 1. Add is_demo flag (defaults to false so all live-submitted rows are operational)
ALTER TABLE public.clusters
  ADD COLUMN IF NOT EXISTS is_demo boolean NOT NULL DEFAULT false;

ALTER TABLE public.grievances
  ADD COLUMN IF NOT EXISTS is_demo boolean NOT NULL DEFAULT false;

ALTER TABLE public.interventions
  ADD COLUMN IF NOT EXISTS is_demo boolean NOT NULL DEFAULT false;

-- 2. Indexes for demo vs. operational filtering
CREATE INDEX IF NOT EXISTS idx_clusters_is_demo
  ON public.clusters (is_demo);

CREATE INDEX IF NOT EXISTS idx_grievances_is_demo
  ON public.grievances (is_demo);

CREATE INDEX IF NOT EXISTS idx_interventions_is_demo
  ON public.interventions (is_demo);

-- 3. Backfill existing initial seeded demo rows without touching live-submitted records
UPDATE public.clusters
SET is_demo = true
WHERE is_demo = false
  AND title IN (
    'Kolar Road Ward 80 Muddy Water & Low Pressure Surge',
    'Vijay Nagar Zone 7 Evening Voltage Drops & Transformer Tripping',
    'Civil Lines Ration PoS Biometric Failures & False Ticket Closures',
    'Freeganj Storm Drain Overflow & Corridor Streetlight Outages'
  );

UPDATE public.grievances
SET is_demo = true
WHERE is_demo = false
  AND (
    ticket_code LIKE 'CM181-SEED-%'
    OR ticket_code LIKE 'CM181-2026-%'
  );

UPDATE public.interventions
SET is_demo = true
WHERE is_demo = false
  AND action_title IN (
    'Replace Kolar Sector-B Booster Feeder Valve & Flush Ward 80 Mains',
    'Rebalance Vijay Nagar Zone 7 Feeder-4 Evening Commercial Load'
  );
