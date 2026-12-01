-- MP CM Helpline 181 — Grievance Root-Cause Intelligence
-- Complete PostgreSQL + pgvector Schema, Verified Auth Roles, RLS Policies, and RPC

CREATE EXTENSION IF NOT EXISTS pgcrypto;
CREATE EXTENSION IF NOT EXISTS vector;

-- 1. Verified User Profiles (linked to Supabase Auth)
CREATE TABLE IF NOT EXISTS public.user_profiles (
  id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  email text,
  full_name text,
  role text NOT NULL CHECK (role IN ('Department Officer', 'PSMD Analyst')),
  created_at timestamptz NOT NULL DEFAULT now()
);

-- 2. Root-Cause Clusters
CREATE TABLE IF NOT EXISTS public.clusters (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  district text NOT NULL,
  block_ward text NOT NULL,
  department text NOT NULL,
  title text NOT NULL,
  root_cause_en text NOT NULL,
  root_cause_hi text NOT NULL,
  recommended_action text NOT NULL,
  evidence_quotes text[] NOT NULL DEFAULT '{}',
  risk_score double precision NOT NULL DEFAULT 0,
  repeat_rate double precision NOT NULL DEFAULT 0,
  spike_pct double precision NOT NULL DEFAULT 0,
  false_closure_flag boolean NOT NULL DEFAULT false,
  review_status text NOT NULL DEFAULT 'pending',
  is_demo boolean NOT NULL DEFAULT false,
  lat double precision NOT NULL,
  lon double precision NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- 3. PII-Redacted Grievances with 768-dim Gemini Embeddings
CREATE TABLE IF NOT EXISTS public.grievances (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  ticket_code text NOT NULL UNIQUE,
  redacted_text text NOT NULL,
  language text NOT NULL,
  district text NOT NULL,
  block_ward text NOT NULL,
  department text NOT NULL,
  category text NOT NULL,
  status text NOT NULL DEFAULT 'Open',
  reopen_count integer NOT NULL DEFAULT 0,
  days_to_close integer,
  cluster_id uuid REFERENCES public.clusters(id) ON DELETE SET NULL,
  embedding vector(768),
  is_demo boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- 4. Departmental Preventive Interventions
CREATE TABLE IF NOT EXISTS public.interventions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  cluster_id uuid NOT NULL REFERENCES public.clusters(id) ON DELETE CASCADE,
  action_title text NOT NULL,
  assigned_dept text NOT NULL,
  status text NOT NULL DEFAULT 'PLANNED',
  officer_notes text,
  started_at timestamptz,
  completed_at timestamptz,
  is_demo boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- 5. Immutable Governance Audit Logs
CREATE TABLE IF NOT EXISTS public.audit_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  cluster_id uuid REFERENCES public.clusters(id) ON DELETE SET NULL,
  actor_id uuid REFERENCES auth.users(id),
  actor_role text NOT NULL,
  action_type text NOT NULL,
  details jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- Indexes for Dashboard Queries and pgvector Cosine Similarity
CREATE INDEX IF NOT EXISTS idx_clusters_risk_score
  ON public.clusters (risk_score DESC);

CREATE INDEX IF NOT EXISTS idx_grievances_cluster_id
  ON public.grievances (cluster_id);

CREATE INDEX IF NOT EXISTS idx_grievances_district_created
  ON public.grievances (district, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_grievances_embedding_hnsw
  ON public.grievances USING hnsw (embedding vector_cosine_ops);

CREATE INDEX IF NOT EXISTS idx_interventions_cluster_id
  ON public.interventions (cluster_id);

CREATE INDEX IF NOT EXISTS idx_audit_logs_created_at
  ON public.audit_logs (created_at DESC);

CREATE INDEX IF NOT EXISTS idx_clusters_is_demo
  ON public.clusters (is_demo);

CREATE INDEX IF NOT EXISTS idx_grievances_is_demo
  ON public.grievances (is_demo);

CREATE INDEX IF NOT EXISTS idx_interventions_is_demo
  ON public.interventions (is_demo);

-- Server-Verified Role Helper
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

-- Semantic Similarity Search RPC (768-dim cosine similarity)
CREATE OR REPLACE FUNCTION public.match_grievances(
  query_embedding vector(768),
  match_threshold double precision DEFAULT 0.70,
  match_count integer DEFAULT 5
)
RETURNS TABLE (
  id uuid,
  ticket_code text,
  redacted_text text,
  district text,
  block_ward text,
  department text,
  cluster_id uuid,
  similarity double precision
)
LANGUAGE sql
STABLE
AS $$
  SELECT
    g.id,
    g.ticket_code,
    g.redacted_text,
    g.district,
    g.block_ward,
    g.department,
    g.cluster_id,
    1 - (g.embedding <=> query_embedding) AS similarity
  FROM public.grievances AS g
  WHERE g.embedding IS NOT NULL
    AND 1 - (g.embedding <=> query_embedding) >= match_threshold
  ORDER BY g.embedding <=> query_embedding ASC
  LIMIT match_count;
$$;

-- Enable Row Level Security on All Tables
ALTER TABLE public.user_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.clusters ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.grievances ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.interventions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit_logs ENABLE ROW LEVEL SECURITY;

-- Revoke Broad Privileges & Grant Least Privilege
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

GRANT ALL ON TABLE
  public.user_profiles,
  public.clusters,
  public.grievances,
  public.interventions,
  public.audit_logs
TO service_role;

GRANT SELECT ON TABLE public.user_profiles TO authenticated;

GRANT SELECT, INSERT, UPDATE ON TABLE
  public.clusters,
  public.grievances,
  public.interventions
TO authenticated;

GRANT SELECT, INSERT ON TABLE public.audit_logs TO authenticated;

GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public
  TO authenticated, service_role;

GRANT EXECUTE ON FUNCTION public.current_user_role()
  TO authenticated, service_role;

GRANT EXECUTE ON FUNCTION public.match_grievances(vector, float, int)
  TO authenticated, service_role;

-- Row Level Security Policies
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

-- audit_logs (append-only for authenticated users; no UPDATE or DELETE policies)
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

-- Database-Level Append-Only Trigger on public.audit_logs
CREATE OR REPLACE FUNCTION public.prevent_audit_log_mutation()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'audit_logs is append-only: UPDATE and DELETE operations are prohibited';
END;
$$;

DROP TRIGGER IF EXISTS trg_prevent_audit_log_mutation ON public.audit_logs;
CREATE TRIGGER trg_prevent_audit_log_mutation
  BEFORE UPDATE OR DELETE ON public.audit_logs
  FOR EACH ROW
  EXECUTE FUNCTION public.prevent_audit_log_mutation();

-- Atomic Transactional RPCs (SECURITY INVOKER, Server-Derived Actor)
CREATE OR REPLACE FUNCTION public.review_cluster_with_audit(
  p_cluster_id uuid,
  p_review_status text,
  p_rationale text DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  v_actor_id uuid;
  v_actor_role text;
  v_title text;
  v_district text;
  v_block_ward text;
  v_clean_rationale text;
  v_action_label text;
  v_details text;
BEGIN
  v_actor_id := (SELECT auth.uid());
  v_actor_role := (SELECT public.current_user_role());

  IF v_actor_id IS NULL OR v_actor_role IS NULL OR v_actor_role NOT IN ('Department Officer', 'PSMD Analyst') THEN
    RAISE EXCEPTION 'Unauthorized: verified officer or analyst role required';
  END IF;

  IF p_review_status NOT IN ('accepted', 'modified', 'rejected') THEN
    RAISE EXCEPTION 'Invalid review_status: %', p_review_status;
  END IF;

  UPDATE public.clusters
  SET review_status = p_review_status
  WHERE id = p_cluster_id
  RETURNING title, district, block_ward INTO v_title, v_district, v_block_ward;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Cluster not found: %', p_cluster_id;
  END IF;

  v_action_label := CASE p_review_status
    WHEN 'accepted' THEN 'Accepted root cause'
    WHEN 'modified' THEN 'Marked modified'
    ELSE 'Rejected root cause'
  END;

  v_clean_rationale := NULLIF(btrim(COALESCE(p_rationale, '')), '');
  v_details := CASE
    WHEN v_clean_rationale IS NOT NULL THEN
      format('%s for "%s". Officer note: %s', v_action_label, v_title, v_clean_rationale)
    ELSE
      format('%s for "%s" (%s — %s).', v_action_label, v_title, v_district, v_block_ward)
  END;

  INSERT INTO public.audit_logs (cluster_id, actor_id, actor_role, action_type, details)
  VALUES (
    p_cluster_id,
    v_actor_id,
    v_actor_role,
    'root_cause_' || p_review_status,
    jsonb_build_object(
      'summary', v_details,
      'review_status', p_review_status,
      'rationale', v_clean_rationale
    )
  );

  RETURN p_cluster_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.save_intervention_with_audit(
  p_intervention_id uuid,
  p_cluster_id uuid,
  p_title text,
  p_description text,
  p_department text,
  p_status text,
  p_rationale text DEFAULT NULL,
  p_started_at timestamptz DEFAULT NULL,
  p_completed_at timestamptz DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  v_actor_id uuid;
  v_actor_role text;
  v_saved_id uuid;
  v_prev_status text;
  v_existing_cluster_id uuid;
  v_existing_title text;
  v_existing_started_at timestamptz;
  v_existing_completed_at timestamptz;
  v_norm_status text;
  v_notes text;
  v_started_at timestamptz;
  v_completed_at timestamptz;
  v_details text;
BEGIN
  v_actor_id := (SELECT auth.uid());
  v_actor_role := (SELECT public.current_user_role());

  IF v_actor_id IS NULL OR v_actor_role IS NULL OR v_actor_role NOT IN ('Department Officer', 'PSMD Analyst') THEN
    RAISE EXCEPTION 'Unauthorized: verified officer or analyst role required';
  END IF;

  v_norm_status := replace(upper(btrim(COALESCE(p_status, 'PLANNED'))), ' ', '_');
  IF v_norm_status NOT IN ('PLANNED', 'IN_PROGRESS', 'COMPLETED', 'VERIFIED') THEN
    RAISE EXCEPTION 'Invalid intervention status: %', p_status;
  END IF;

  v_notes := NULLIF(btrim(COALESCE(p_description, '')), '');

  IF p_intervention_id IS NULL THEN
    IF NULLIF(btrim(COALESCE(p_title, '')), '') IS NULL THEN
      RAISE EXCEPTION 'Action title is required';
    END IF;
    IF NULLIF(btrim(COALESCE(p_department, '')), '') IS NULL THEN
      RAISE EXCEPTION 'Assigned department is required';
    END IF;

    IF v_norm_status = 'IN_PROGRESS' THEN
      v_started_at := COALESCE(p_started_at, now());
      v_completed_at := p_completed_at;
    ELSIF v_norm_status IN ('COMPLETED', 'VERIFIED') THEN
      v_started_at := COALESCE(p_started_at, now());
      v_completed_at := COALESCE(p_completed_at, now());
    ELSE
      v_started_at := p_started_at;
      v_completed_at := p_completed_at;
    END IF;

    INSERT INTO public.interventions (
      cluster_id, action_title, assigned_dept, status, officer_notes, started_at, completed_at
    )
    VALUES (
      p_cluster_id, btrim(p_title), btrim(p_department), v_norm_status, v_notes, v_started_at, v_completed_at
    )
    RETURNING id INTO v_saved_id;

    v_details := format('Logged new %s intervention "%s" assigned to %s.', v_norm_status, btrim(p_title), btrim(p_department));
    IF v_started_at IS NOT NULL THEN
      v_details := v_details || format(' Started: %s.', to_char(v_started_at AT TIME ZONE 'UTC', 'YYYY-MM-DD'));
    END IF;
    IF v_completed_at IS NOT NULL THEN
      v_details := v_details || format(' Completed: %s.', to_char(v_completed_at AT TIME ZONE 'UTC', 'YYYY-MM-DD'));
    END IF;
    IF NULLIF(btrim(COALESCE(p_rationale, '')), '') IS NOT NULL THEN
      v_details := v_details || ' Note: ' || btrim(p_rationale);
    ELSIF v_notes IS NOT NULL THEN
      v_details := v_details || ' Note: ' || v_notes;
    END IF;

    INSERT INTO public.audit_logs (cluster_id, actor_id, actor_role, action_type, details)
    VALUES (
      p_cluster_id,
      v_actor_id,
      v_actor_role,
      'intervention_created',
      jsonb_build_object(
        'summary', v_details,
        'intervention_id', v_saved_id,
        'status', v_norm_status,
        'department', btrim(p_department)
      )
    );
  ELSE
    SELECT cluster_id, action_title, status, started_at, completed_at
    INTO v_existing_cluster_id, v_existing_title, v_prev_status, v_existing_started_at, v_existing_completed_at
    FROM public.interventions
    WHERE id = p_intervention_id;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'Intervention not found: %', p_intervention_id;
    END IF;

    IF v_norm_status = 'IN_PROGRESS' THEN
      v_started_at := COALESCE(p_started_at, v_existing_started_at, now());
      v_completed_at := COALESCE(p_completed_at, v_existing_completed_at);
    ELSIF v_norm_status IN ('COMPLETED', 'VERIFIED') THEN
      v_started_at := COALESCE(p_started_at, v_existing_started_at, now());
      v_completed_at := COALESCE(p_completed_at, v_existing_completed_at, now());
    ELSE
      v_started_at := COALESCE(p_started_at, v_existing_started_at);
      v_completed_at := COALESCE(p_completed_at, v_existing_completed_at);
    END IF;

    UPDATE public.interventions
    SET
      action_title = COALESCE(NULLIF(btrim(COALESCE(p_title, '')), ''), action_title),
      assigned_dept = COALESCE(NULLIF(btrim(COALESCE(p_department, '')), ''), assigned_dept),
      status = v_norm_status,
      officer_notes = COALESCE(v_notes, officer_notes),
      started_at = v_started_at,
      completed_at = v_completed_at
    WHERE id = p_intervention_id
    RETURNING id INTO v_saved_id;

    v_details := format('Updated intervention "%s" status from %s to %s.', v_existing_title, upper(v_prev_status), v_norm_status);
    IF v_started_at IS NOT NULL THEN
      v_details := v_details || format(' Started: %s.', to_char(v_started_at AT TIME ZONE 'UTC', 'YYYY-MM-DD'));
    END IF;
    IF v_completed_at IS NOT NULL THEN
      v_details := v_details || format(' Completed: %s.', to_char(v_completed_at AT TIME ZONE 'UTC', 'YYYY-MM-DD'));
    END IF;
    IF NULLIF(btrim(COALESCE(p_rationale, '')), '') IS NOT NULL THEN
      v_details := v_details || ' Rationale: ' || btrim(p_rationale);
    END IF;

    INSERT INTO public.audit_logs (cluster_id, actor_id, actor_role, action_type, details)
    VALUES (
      v_existing_cluster_id,
      v_actor_id,
      v_actor_role,
      'intervention_updated',
      jsonb_build_object(
        'summary', v_details,
        'intervention_id', v_saved_id,
        'previous_status', upper(v_prev_status),
        'status', v_norm_status
      )
    );
  END IF;

  RETURN v_saved_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.accept_discovery_hypothesis_with_audit(
  p_grievance_ids uuid[],
  p_district text,
  p_block_ward text,
  p_department text,
  p_title text,
  p_root_cause_en text,
  p_root_cause_hi text,
  p_recommended_action text,
  p_evidence_quotes text[],
  p_risk_score double precision,
  p_repeat_rate double precision,
  p_spike_pct double precision,
  p_false_closure_flag boolean,
  p_lat double precision,
  p_lon double precision,
  p_modified boolean DEFAULT false,
  p_mean_similarity double precision DEFAULT NULL,
  p_rationale text DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  v_actor_id uuid;
  v_actor_role text;
  v_new_cluster_id uuid;
  v_linked_count integer;
  v_ticket_codes text;
  v_action_type text;
  v_details text;
BEGIN
  v_actor_id := (SELECT auth.uid());
  v_actor_role := (SELECT public.current_user_role());

  IF v_actor_id IS NULL OR v_actor_role IS NULL OR v_actor_role NOT IN ('Department Officer', 'PSMD Analyst') THEN
    RAISE EXCEPTION 'Unauthorized: verified officer or analyst role required';
  END IF;

  IF p_grievance_ids IS NULL OR array_length(p_grievance_ids, 1) IS NULL OR array_length(p_grievance_ids, 1) < 2 THEN
    RAISE EXCEPTION 'At least 2 supporting grievance IDs are required to accept a discovered hypothesis';
  END IF;

  SELECT string_agg(ticket_code, ', ' ORDER BY ticket_code)
  INTO v_ticket_codes
  FROM public.grievances
  WHERE id = ANY(p_grievance_ids) AND cluster_id IS NULL;

  INSERT INTO public.clusters (
    district, block_ward, department, title, root_cause_en, root_cause_hi,
    recommended_action, evidence_quotes, risk_score, repeat_rate, spike_pct,
    false_closure_flag, review_status, lat, lon
  )
  VALUES (
    btrim(p_district), btrim(p_block_ward), btrim(p_department), btrim(p_title),
    btrim(p_root_cause_en), btrim(p_root_cause_hi), btrim(p_recommended_action),
    COALESCE(p_evidence_quotes, '{}'), p_risk_score, p_repeat_rate, p_spike_pct,
    COALESCE(p_false_closure_flag, false), 'accepted', p_lat, p_lon
  )
  RETURNING id INTO v_new_cluster_id;

  UPDATE public.grievances
  SET cluster_id = v_new_cluster_id
  WHERE id = ANY(p_grievance_ids)
    AND cluster_id IS NULL;

  GET DIAGNOSTICS v_linked_count = ROW_COUNT;

  IF v_linked_count = 0 THEN
    RAISE EXCEPTION 'No unassigned supporting grievances were available to link';
  END IF;

  v_action_type := CASE
    WHEN COALESCE(p_modified, false) THEN 'discovery_hypothesis_modified_and_accepted'
    ELSE 'discovery_hypothesis_accepted'
  END;

  v_details := format(
    '%s discovered root-cause cluster "%s" (%s) linking %s unassigned grievance(s) [%s]%s.',
    CASE WHEN COALESCE(p_modified, false) THEN 'Modified & accepted' ELSE 'Accepted' END,
    btrim(p_title),
    btrim(p_district),
    v_linked_count,
    COALESCE(v_ticket_codes, 'none'),
    CASE
      WHEN p_mean_similarity IS NOT NULL THEN
        format(' with %s%% mean similarity', round((p_mean_similarity * 100)::numeric, 1)::text)
      ELSE ''
    END
  );

  IF NULLIF(btrim(COALESCE(p_rationale, '')), '') IS NOT NULL THEN
    v_details := v_details || ' Rationale: ' || btrim(p_rationale);
  END IF;

  INSERT INTO public.audit_logs (cluster_id, actor_id, actor_role, action_type, details)
  VALUES (
    v_new_cluster_id,
    v_actor_id,
    v_actor_role,
    v_action_type,
    jsonb_build_object(
      'summary', v_details,
      'linked_count', v_linked_count,
      'mean_similarity', p_mean_similarity,
      'modified', COALESCE(p_modified, false)
    )
  );

  RETURN v_new_cluster_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.reject_discovery_hypothesis_with_audit(
  p_grievance_ids uuid[],
  p_hypothesis_title text,
  p_rationale text DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  v_actor_id uuid;
  v_actor_role text;
  v_ticket_codes text;
  v_reason text;
  v_details text;
  v_audit_id uuid;
BEGIN
  v_actor_id := (SELECT auth.uid());
  v_actor_role := (SELECT public.current_user_role());

  IF v_actor_id IS NULL OR v_actor_role IS NULL OR v_actor_role NOT IN ('Department Officer', 'PSMD Analyst') THEN
    RAISE EXCEPTION 'Unauthorized: verified officer or analyst role required';
  END IF;

  SELECT string_agg(ticket_code, ', ' ORDER BY ticket_code)
  INTO v_ticket_codes
  FROM public.grievances
  WHERE id = ANY(COALESCE(p_grievance_ids, '{}'));

  v_reason := COALESCE(NULLIF(btrim(COALESCE(p_rationale, '')), ''), 'Insufficient field corroboration');

  v_details := format(
    'Rejected AI root-cause hypothesis "%s" for unassigned tickets [%s]. Reason: %s. Grievances remain unassigned.',
    btrim(p_hypothesis_title),
    COALESCE(v_ticket_codes, 'none'),
    v_reason
  );

  INSERT INTO public.audit_logs (cluster_id, actor_id, actor_role, action_type, details)
  VALUES (
    NULL,
    v_actor_id,
    v_actor_role,
    'discovery_hypothesis_rejected',
    jsonb_build_object(
      'summary', v_details,
      'hypothesis_title', btrim(p_hypothesis_title),
      'reason', v_reason
    )
  )
  RETURNING id INTO v_audit_id;

  RETURN v_audit_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.intake_grievance_with_audit(
  p_ticket_code text,
  p_redacted_text text,
  p_language text,
  p_district text,
  p_block_ward text,
  p_department text,
  p_category text,
  p_status text DEFAULT 'Open',
  p_reopen_count integer DEFAULT 0,
  p_days_to_close integer DEFAULT NULL,
  p_cluster_id uuid DEFAULT NULL,
  p_embedding vector(768) DEFAULT NULL,
  p_created_at timestamptz DEFAULT NULL,
  p_similarity double precision DEFAULT NULL,
  p_threshold double precision DEFAULT NULL,
  p_redacted_count integer DEFAULT 0,
  p_audit_note text DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  v_actor_id uuid;
  v_actor_role text;
  v_new_grievance_id uuid;
  v_cluster_district text;
  v_cluster_ward text;
  v_action_type text;
  v_details text;
BEGIN
  v_actor_id := (SELECT auth.uid());
  v_actor_role := (SELECT public.current_user_role());

  IF v_actor_id IS NULL OR v_actor_role IS NULL OR v_actor_role NOT IN ('Department Officer', 'PSMD Analyst') THEN
    RAISE EXCEPTION 'Unauthorized: verified officer or analyst role required';
  END IF;

  IF p_cluster_id IS NOT NULL THEN
    SELECT district, block_ward
    INTO v_cluster_district, v_cluster_ward
    FROM public.clusters
    WHERE id = p_cluster_id;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'Target cluster not found: %', p_cluster_id;
    END IF;
  END IF;

  INSERT INTO public.grievances (
    ticket_code, redacted_text, language, district, block_ward, department,
    category, status, reopen_count, days_to_close, cluster_id, embedding, created_at
  )
  VALUES (
    btrim(p_ticket_code), p_redacted_text, p_language, p_district, p_block_ward, p_department,
    p_category, COALESCE(NULLIF(btrim(COALESCE(p_status, '')), ''), 'Open'),
    COALESCE(p_reopen_count, 0), p_days_to_close, p_cluster_id, p_embedding,
    COALESCE(p_created_at, now())
  )
  RETURNING id INTO v_new_grievance_id;

  IF p_cluster_id IS NOT NULL THEN
    v_action_type := 'matched_to_cluster';
    v_details := format(
      'Matched ticket %s (%s, %s) to cluster %s (%s — %s) with similarity %s (>= %s threshold). Redacted %s PII token(s).',
      btrim(p_ticket_code), p_language, p_department, p_cluster_id,
      v_cluster_district, v_cluster_ward,
      COALESCE(to_char(p_similarity, 'FM0.000'), 'n/a'),
      COALESCE(to_char(p_threshold, 'FM0.00'), '0.75'),
      COALESCE(p_redacted_count, 0)
    );
  ELSE
    v_action_type := 'queued_unassigned_review';
    v_details := format(
      'Queued ticket %s (%s, %s, %s) as unassigned pending review (cluster_id = null); top semantic similarity: %s vs %s%% threshold. Redacted %s PII token(s).',
      btrim(p_ticket_code), p_language, p_department, p_district,
      CASE
        WHEN p_similarity IS NOT NULL THEN
          format('%s%%', round((p_similarity * 100)::numeric, 1)::text)
        ELSE 'none'
      END,
      COALESCE(round((COALESCE(p_threshold, 0.75) * 100)::numeric, 0)::text, '75'),
      COALESCE(p_redacted_count, 0)
    );
  END IF;

  IF NULLIF(btrim(COALESCE(p_audit_note, '')), '') IS NOT NULL THEN
    v_details := v_details || ' ' || btrim(p_audit_note);
  END IF;

  INSERT INTO public.audit_logs (cluster_id, actor_id, actor_role, action_type, details)
  VALUES (
    p_cluster_id,
    v_actor_id,
    v_actor_role,
    v_action_type,
    jsonb_build_object(
      'summary', v_details,
      'ticket_code', btrim(p_ticket_code),
      'similarity', p_similarity,
      'threshold', p_threshold,
      'redacted_count', COALESCE(p_redacted_count, 0)
    )
  );

  RETURN v_new_grievance_id;
END;
$$;

REVOKE ALL ON FUNCTION public.review_cluster_with_audit(uuid, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.review_cluster_with_audit(uuid, text, text) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.save_intervention_with_audit(
  uuid, uuid, text, text, text, text, text, timestamptz, timestamptz
) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.save_intervention_with_audit(
  uuid, uuid, text, text, text, text, text, timestamptz, timestamptz
) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.accept_discovery_hypothesis_with_audit(
  uuid[], text, text, text, text, text, text, text, text[],
  double precision, double precision, double precision, boolean,
  double precision, double precision, boolean, double precision, text
) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.accept_discovery_hypothesis_with_audit(
  uuid[], text, text, text, text, text, text, text, text[],
  double precision, double precision, double precision, boolean,
  double precision, double precision, boolean, double precision, text
) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.reject_discovery_hypothesis_with_audit(uuid[], text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.reject_discovery_hypothesis_with_audit(uuid[], text, text) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.intake_grievance_with_audit(
  text, text, text, text, text, text, text, text, integer, integer,
  uuid, vector, timestamptz, double precision, double precision, integer, text
) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.intake_grievance_with_audit(
  text, text, text, text, text, text, text, text, integer, integer,
  uuid, vector, timestamptz, double precision, double precision, integer, text
) TO authenticated, service_role;
