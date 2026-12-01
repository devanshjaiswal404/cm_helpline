# MP CM Helpline 181 — Grievance Root-Cause Intelligence Platform

An advisory decision-support platform for **Madhya Pradesh CM Helpline 181** that detects systemic civic failures behind repeat citizen complaints, surfaces premature ("false") ticket closures, and tracks departmental preventive interventions with full human-in-the-loop governance.

---

## The Problem
CM Helpline 181 processes high-volume citizen grievances across districts in **Devanagari Hindi, Hinglish, and English**. Traditional ticket-by-ticket disposal faces three systemic gaps:
1. **Repeat-Complaint Blindness:** Dozens of individual tickets (e.g., muddy water in one ward or evening voltage drops on one feeder) are closed independently without surfacing the shared infrastructure root cause.
2. **Premature / Force-Closure Loops:** Tickets closed within `< 2 days` without on-ground resolution trigger repeated citizen reopens and erode trust.
3. **Language & PII Friction:** Free-text complaints mix Hindi, Hinglish, and personal identifiers (phone numbers, Aadhaar-length IDs, names), complicating safe AI analysis.

## Key Novelty
- **Cluster-First Root-Cause Intelligence:** Groups semantically similar grievances using 768-dim `pgvector` embeddings and synthesizes **bilingual (`English` / `हिंदी`)** root-cause briefs with redacted citizen evidence quotes.
- **Force-Closure Signal Detection:** Highlights clusters with high reopen rates and `< 2 day` closure anomalies directly on the Madhya Pradesh command map and workspace.
- **Live 4-Step Intake Simulator:** Demonstrates client-side PII scrubbing → Gemini multilingual classification → `pgvector` semantic matching (`match_grievances`) → cluster linkage & audit logging in real time.
- **Human-in-the-Loop Intervention Loop:** Role-aware workflow (`Department Officer` | `PSMD Analyst`) for accepting/modifying/rejecting AI root causes and advancing preventive actions (`PLANNED` → `IN_PROGRESS` → `COMPLETED`) with an immutable audit trail.

---

## Tech Stack
| Layer | Technologies |
| --- | --- |
| **Frontend** | React 19, TypeScript, Vite 8, Tailwind CSS v4 |
| **Maps & Charts** | Leaflet (`react-leaflet`), OpenStreetMap tiles, Recharts, Lucide Icons |
| **Database & Vector Search** | Supabase (PostgreSQL + `pgvector` HNSW cosine similarity via `match_grievances`) |
| **AI & Embeddings** | Google GenAI SDK (`gemini-3.5-flash-lite` structured JSON triage via `/api/gemini`, `gemini-embedding-2` at 768 dims) |

---

## Privacy & Governance Guardrails
- **Local Pre-LLM PII Redaction (`src/lib/privacy.ts`):** Normalizes Devanagari numerals (`०–९`) and strips emails (`[REDACTED_EMAIL]`), Indian government/utility IDs including 12-digit Aadhaar, PAN, Voter EPIC, and labelled Samagra/Ration/Consumer/Account numbers (`[REDACTED_ID]`), 10-digit Indian mobile numbers (`[REDACTED_PHONE]`), residential door/house/flat/plot numbers & 6-digit PIN codes (`[REDACTED_ADDRESS]`), and English/Hindi/Hinglish name & kinship labels (`[REDACTED_NAME]`) while preserving civic wards and road landmarks *before* any text is sent to Gemini or saved to Supabase. Pattern-based limitations are transparently disclosed in the UI.
- **Advisory-Only Mandate:** Persistent governance banner across the dashboard enforces that analytics are strictly advisory—no automated adverse action is taken against complainants or officers without departmental review.
- **Immutable Audit Trail:** Every cluster review, intervention status update, and simulated intake writes a timestamped, role-attributed record to `audit_logs`.

---

## Local Setup

### 1. Configure Supabase Schema, RLS & Verified Users
> **Important:** Editing `.sql` files in Git does **not** automatically update your live Supabase database. You must apply SQL migrations manually in the Supabase SQL Editor.

1. Open your Supabase project's **SQL Editor**.
2. For a fresh database, execute [`supabase/schema.sql`](./supabase/schema.sql). For an existing database that already has the base tables, execute [`supabase/migrations/002_rls_and_roles.sql`](./supabase/migrations/002_rls_and_roles.sql), [`supabase/migrations/003_atomic_audit_rpcs.sql`](./supabase/migrations/003_atomic_audit_rpcs.sql), [`supabase/migrations/004_intervention_dates.sql`](./supabase/migrations/004_intervention_dates.sql), [`supabase/migrations/005_demo_data_flag.sql`](./supabase/migrations/005_demo_data_flag.sql), [`supabase/migrations/006_fix_audit_details_jsonb.sql`](./supabase/migrations/006_fix_audit_details_jsonb.sql), and [`supabase/migrations/007_fix_pg_format_specifiers.sql`](./supabase/migrations/007_fix_pg_format_specifiers.sql) in order to enable Row Level Security, least-privilege grants, `public.user_profiles`, the append-only `audit_logs` trigger, atomic `jsonb`-safe audit RPCs, intervention impact date tracking, `is_demo` isolation, and PostgreSQL-safe `format()` specifiers.
3. Create test accounts in **Supabase Dashboard → Authentication → Users → Add User**:
   - Create one user for `Department Officer` (e.g. `officer@mp181.gov.in`)
   - Create one user for `PSMD Analyst` (e.g. `analyst@mp181.gov.in`)
4. Assign their server-verified roles by running the commented `INSERT INTO public.user_profiles` template at the bottom of [`supabase/migrations/002_rls_and_roles.sql`](./supabase/migrations/002_rls_and_roles.sql) in the SQL Editor.

### 2. Configure Environment Variables
Copy `.env.example` to `.env.local` and fill in your credentials:
```bash
cp .env.example .env.local
```
Required variables (see [`.env.example`](./.env.example)):
- `VITE_SUPABASE_URL` *(client-safe public URL)*
- `VITE_SUPABASE_ANON_KEY` *(client-safe anon/publishable key)*
- `GEMINI_API_KEY` *(server-only secret used by `/api/gemini` and `scripts/seed.ts`)*
- `SUPABASE_SERVICE_ROLE_KEY` *(server-only secret used by `scripts/seed.ts`)*

### 3. Install Dependencies & Safe Demo Seeding
```bash
npm install
npm run seed
```
The default `npm run seed` command performs a **non-destructive idempotent upsert** of 4 MP root-cause clusters (`is_demo = true`), 48 PII-redacted synthetic grievances with 768-dim Gemini embeddings, and 2 starter interventions—deleting **zero** rows.

#### Safe Demo Seeding & Reset Guide
> **Reminder:** Apply [`supabase/migrations/005_demo_data_flag.sql`](./supabase/migrations/005_demo_data_flag.sql) in the Supabase SQL Editor before running the updated seed script.

- **Data Isolation (`is_demo = true`):** All seeded sample records in `clusters`, `grievances`, and `interventions` are tagged with `is_demo = true`, while live-submitted operational grievances and officer-created clusters default to `is_demo = false`.
- **Safe Default Re-Seeding (`npm run seed`):** Uses deterministic UUIDs and `upsert` so re-running refreshes demo records without duplicating rows or deleting any operational records.
- **Explicit Demo-Only Reset (Dual Safeguard):** Destructive demo resets refuse to run in production (`NODE_ENV=production` / `VERCEL_ENV=production`) and require **both** `--reset-demo` and `ALLOW_DEMO_RESET=true`. In PowerShell:
  ```powershell
  $env:ALLOW_DEMO_RESET="true"; npm run seed:reset
  ```
  This deletes **only** `is_demo = true` rows from `interventions`, `grievances`, and `clusters`, preserves all `is_demo = false` operational records and append-only `audit_logs`, restores the demo dataset, and appends a `demo_environment_reset` audit entry.

### 4. Run, Test & Build
```bash
npm run dev     # Start local dev server
npm test        # Run PII redaction & core logic unit tests
npm run lint    # Run oxlint checks
npm run build   # Type-check and create production bundle
```

---

## 8–12 Week Shadow-Mode Pilot Plan
1. **Weeks 1–2 — Data & Taxonomy:** Deploy client-side PII redaction rules, align 181 departmental taxonomy, and backfill the 768-dim `pgvector` index.
2. **Weeks 3–6 — Historical Validation:** Run the live labelled benchmark in **Pilot Metrics & Audit** against PRD design targets (`Macro F1 ≥ 0.85` department classification, `Macro F1 ≥ 0.80` category classification, `Precision ≥ 90.0%` semantic linkage) and audit bilingual synthesis quality.
3. **Weeks 7–10 — Shadow-Mode Trial:** Run parallel advisory clustering across **3–5 MP districts** (e.g., Bhopal, Indore, Jabalpur, Ujjain) with Department Officers and PSMD Analysts logging review decisions.
4. **Weeks 11–12 — Evaluation:** Measure live root-cause acceptance rate, action closure rate, repeat-complaint reduction, and false-closure containment prior to state-wide rollout sign-off.
