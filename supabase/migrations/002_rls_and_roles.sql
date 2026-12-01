-- Migration 002: Verified Auth Roles, Least-Privilege Grants, and Row Level Security
-- Safe & idempotent: can be re-run in the Supabase SQL Editor on existing databases.

-- 1. Create public.user_profiles linked to auth.users
CREATE TABLE IF NOT EXISTS public.user_profiles (
  id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  email text,
  full_name text,
  role text NOT NULL CHECK (role IN ('Department Officer', 'PSMD Analyst')),
  created_at timestamptz NOT NULL DEFAULT now()
);

-- 2. Add nullable actor_id to public.audit_logs for verified actor attribution
ALTER TABLE public.audit_logs
  ADD COLUMN IF NOT EXISTS actor_id uuid REFERENCES auth.users(id);

-- 3. Server-verified role lookup helper (SECURITY DEFINER with locked search_path)
CREATE OR REPLACE FUNCTION public.current_user_role()
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT role
  FROM public.user_profiles
  WHERE id = (SELECT auth.uid());
$$;

-- 4. Enable Row Level Security on all 5 tables
ALTER TABLE public.user_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.clusters ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.grievances ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.interventions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit_logs ENABLE ROW LEVEL SECURITY;

-- 5. Revoke broad privileges and grant least privilege
REVOKE ALL ON TABLE
  public.user_profiles,
  public.clusters,
  public.grievances,
  public.interventions,
  public.audit_logs
FROM PUBLIC, anon, authenticated;

REVOKE ALL ON FUNCTION public.current_user_role() FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.match_grievances(vector, float, int) FROM PUBLIC, anon;

GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;

-- Preserve full service_role access for scripts/seed.ts
GRANT ALL ON TABLE
  public.user_profiles,
  public.clusters,
  public.grievances,
  public.interventions,
  public.audit_logs
TO service_role;

-- Authenticated users can only read their own profile (cannot self-update role)
GRANT SELECT ON TABLE public.user_profiles TO authenticated;

-- Operational tables: SELECT, INSERT, UPDATE only (no client DELETE)
GRANT SELECT, INSERT, UPDATE ON TABLE
  public.clusters,
  public.grievances,
  public.interventions
TO authenticated;

-- Audit logs: append-only for authenticated users (explicitly NO UPDATE or DELETE)
GRANT SELECT, INSERT ON TABLE public.audit_logs TO authenticated;

GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public
  TO authenticated, service_role;

GRANT EXECUTE ON FUNCTION public.current_user_role()
  TO authenticated, service_role;

GRANT EXECUTE ON FUNCTION public.match_grievances(vector, float, int)
  TO authenticated, service_role;

-- 6. Explicit Row Level Security Policies

-- user_profiles: users can read only their own profile row
DROP POLICY IF EXISTS "user_profiles_select_own" ON public.user_profiles;
CREATE POLICY "user_profiles_select_own"
  ON public.user_profiles
  FOR SELECT
  TO authenticated
  USING ((SELECT auth.uid()) = id);

-- clusters
DROP POLICY IF EXISTS "clusters_select_verified" ON public.clusters;
CREATE POLICY "clusters_select_verified"
  ON public.clusters
  FOR SELECT
  TO authenticated
  USING ((SELECT public.current_user_role()) IN ('Department Officer', 'PSMD Analyst'));

DROP POLICY IF EXISTS "clusters_insert_verified" ON public.clusters;
CREATE POLICY "clusters_insert_verified"
  ON public.clusters
  FOR INSERT
  TO authenticated
  WITH CHECK ((SELECT public.current_user_role()) IN ('Department Officer', 'PSMD Analyst'));

DROP POLICY IF EXISTS "clusters_update_verified" ON public.clusters;
CREATE POLICY "clusters_update_verified"
  ON public.clusters
  FOR UPDATE
  TO authenticated
  USING ((SELECT public.current_user_role()) IN ('Department Officer', 'PSMD Analyst'))
  WITH CHECK ((SELECT public.current_user_role()) IN ('Department Officer', 'PSMD Analyst'));

-- grievances
DROP POLICY IF EXISTS "grievances_select_verified" ON public.grievances;
CREATE POLICY "grievances_select_verified"
  ON public.grievances
  FOR SELECT
  TO authenticated
  USING ((SELECT public.current_user_role()) IN ('Department Officer', 'PSMD Analyst'));

DROP POLICY IF EXISTS "grievances_insert_verified" ON public.grievances;
CREATE POLICY "grievances_insert_verified"
  ON public.grievances
  FOR INSERT
  TO authenticated
  WITH CHECK ((SELECT public.current_user_role()) IN ('Department Officer', 'PSMD Analyst'));

DROP POLICY IF EXISTS "grievances_update_verified" ON public.grievances;
CREATE POLICY "grievances_update_verified"
  ON public.grievances
  FOR UPDATE
  TO authenticated
  USING ((SELECT public.current_user_role()) IN ('Department Officer', 'PSMD Analyst'))
  WITH CHECK ((SELECT public.current_user_role()) IN ('Department Officer', 'PSMD Analyst'));

-- interventions
DROP POLICY IF EXISTS "interventions_select_verified" ON public.interventions;
CREATE POLICY "interventions_select_verified"
  ON public.interventions
  FOR SELECT
  TO authenticated
  USING ((SELECT public.current_user_role()) IN ('Department Officer', 'PSMD Analyst'));

DROP POLICY IF EXISTS "interventions_insert_verified" ON public.interventions;
CREATE POLICY "interventions_insert_verified"
  ON public.interventions
  FOR INSERT
  TO authenticated
  WITH CHECK ((SELECT public.current_user_role()) IN ('Department Officer', 'PSMD Analyst'));

DROP POLICY IF EXISTS "interventions_update_verified" ON public.interventions;
CREATE POLICY "interventions_update_verified"
  ON public.interventions
  FOR UPDATE
  TO authenticated
  USING ((SELECT public.current_user_role()) IN ('Department Officer', 'PSMD Analyst'))
  WITH CHECK ((SELECT public.current_user_role()) IN ('Department Officer', 'PSMD Analyst'));

-- audit_logs: SELECT + INSERT only (role spoofing blocked; no UPDATE or DELETE policies)
DROP POLICY IF EXISTS "audit_logs_select_verified" ON public.audit_logs;
CREATE POLICY "audit_logs_select_verified"
  ON public.audit_logs
  FOR SELECT
  TO authenticated
  USING ((SELECT public.current_user_role()) IN ('Department Officer', 'PSMD Analyst'));

DROP POLICY IF EXISTS "audit_logs_insert_verified" ON public.audit_logs;
CREATE POLICY "audit_logs_insert_verified"
  ON public.audit_logs
  FOR INSERT
  TO authenticated
  WITH CHECK (
    (SELECT public.current_user_role()) IN ('Department Officer', 'PSMD Analyst')
    AND actor_role = (SELECT public.current_user_role())
    AND (actor_id IS NULL OR actor_id = (SELECT auth.uid()))
  );

-- ============================================================================
-- Template: Assign Roles After Creating Users in Supabase Authentication -> Users
-- ============================================================================
-- INSERT INTO public.user_profiles (id, email, full_name, role)
-- SELECT id, email, 'Bhopal PHE Officer', 'Department Officer'
-- FROM auth.users
-- WHERE email = 'officer@mp181.gov.in'
-- ON CONFLICT (id) DO UPDATE SET role = EXCLUDED.role, full_name = EXCLUDED.full_name;
--
-- INSERT INTO public.user_profiles (id, email, full_name, role)
-- SELECT id, email, 'PSMD State Analyst', 'PSMD Analyst'
-- FROM auth.users
-- WHERE email = 'analyst@mp181.gov.in'
-- ON CONFLICT (id) DO UPDATE SET role = EXCLUDED.role, full_name = EXCLUDED.full_name;
