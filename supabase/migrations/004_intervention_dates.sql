-- Migration 004: Intervention Start & Completion Dates + Backfill + Updated Atomic RPC
-- Safe & idempotent: can be re-run in the Supabase SQL Editor after 003_atomic_audit_rpcs.sql.

-- 1. Add started_at and completed_at columns to public.interventions
ALTER TABLE public.interventions
  ADD COLUMN IF NOT EXISTS started_at timestamptz,
  ADD COLUMN IF NOT EXISTS completed_at timestamptz;

-- 2. Backfill existing rows safely (only when columns are currently NULL)
UPDATE public.interventions
SET started_at = COALESCE(started_at, created_at)
WHERE replace(upper(btrim(status)), ' ', '_') = 'IN_PROGRESS'
  AND started_at IS NULL;

UPDATE public.interventions
SET
  started_at = COALESCE(started_at, created_at),
  completed_at = COALESCE(completed_at, created_at)
WHERE replace(upper(btrim(status)), ' ', '_') IN ('COMPLETED', 'VERIFIED')
  AND (started_at IS NULL OR completed_at IS NULL);

-- 3. Replace save_intervention_with_audit with date-aware atomic implementation
DROP FUNCTION IF EXISTS public.save_intervention_with_audit(
  uuid, uuid, text, text, text, text, text
);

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

    v_details := format(
      'Logged new %s intervention "%s" assigned to %s.',
      v_norm_status, btrim(p_title), btrim(p_department)
    );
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
    VALUES (p_cluster_id, v_actor_id, v_actor_role, 'intervention_created', to_jsonb(v_details));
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

    v_details := format(
      'Updated intervention "%s" status from %s to %s.',
      v_existing_title, upper(v_prev_status), v_norm_status
    );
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
    VALUES (v_existing_cluster_id, v_actor_id, v_actor_role, 'intervention_updated', to_jsonb(v_details));
  END IF;

  RETURN v_saved_id;
END;
$$;

REVOKE ALL ON FUNCTION public.save_intervention_with_audit(
  uuid, uuid, text, text, text, text, text, timestamptz, timestamptz
) FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.save_intervention_with_audit(
  uuid, uuid, text, text, text, text, text, timestamptz, timestamptz
) TO authenticated, service_role;
