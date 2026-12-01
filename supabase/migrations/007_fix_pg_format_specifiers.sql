-- Migration 007: Replace non-PostgreSQL format() specifiers (e.g. %.1f) with %s + round(...::numeric, 1)::text
-- and store structured jsonb objects in public.audit_logs.details via jsonb_build_object(...).
-- Safe & idempotent: can be re-run in the Supabase SQL Editor at any time.

-- 1. review_cluster_with_audit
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

-- 2. save_intervention_with_audit (drop legacy 7-arg overload if still present)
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

-- 3. accept_discovery_hypothesis_with_audit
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

-- 4. reject_discovery_hypothesis_with_audit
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

-- 5. intake_grievance_with_audit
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

-- 6. Preserve Least-Privilege Execution Grants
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
