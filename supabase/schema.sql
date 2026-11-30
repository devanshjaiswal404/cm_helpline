-- MP CM Helpline 181 — Grievance Root-Cause Intelligence
-- Complete PostgreSQL + pgvector Schema, RPC, and Role Grants

CREATE EXTENSION IF NOT EXISTS pgcrypto;
CREATE EXTENSION IF NOT EXISTS vector;

-- 1. Root-Cause Clusters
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
  lat double precision NOT NULL,
  lon double precision NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- 2. PII-Redacted Grievances with 768-dim Gemini Embeddings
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
  created_at timestamptz NOT NULL DEFAULT now()
);

-- 3. Departmental Preventive Interventions
CREATE TABLE IF NOT EXISTS public.interventions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  cluster_id uuid NOT NULL REFERENCES public.clusters(id) ON DELETE CASCADE,
  action_title text NOT NULL,
  assigned_dept text NOT NULL,
  status text NOT NULL DEFAULT 'PLANNED',
  officer_notes text,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- 4. Immutable Governance Audit Logs
CREATE TABLE IF NOT EXISTS public.audit_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  cluster_id uuid REFERENCES public.clusters(id) ON DELETE SET NULL,
  actor_role text NOT NULL,
  action_type text NOT NULL,
  details text NOT NULL,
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

-- Public Schema, Table, Sequence, and Function Privileges
GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;

GRANT ALL ON TABLE
  public.clusters,
  public.grievances,
  public.interventions,
  public.audit_logs
TO service_role;

GRANT SELECT, INSERT, UPDATE ON TABLE
  public.clusters,
  public.grievances,
  public.interventions,
  public.audit_logs
TO anon, authenticated;

GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public
  TO anon, authenticated, service_role;

GRANT EXECUTE ON FUNCTION public.match_grievances(vector(768), double precision, integer)
  TO anon, authenticated, service_role;
