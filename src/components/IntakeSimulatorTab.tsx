import { useState, type FormEvent } from 'react';
import {
  ArrowRight,
  CheckCircle2,
  Cpu,
  Database,
  FileSearch,
  Loader2,
  Radio,
  ShieldCheck,
  Sparkles,
  XCircle,
} from 'lucide-react';
import type { UserRole } from '../App';
import {
  analyzeIncomingGrievance,
  getEmbedding,
  type GrievanceAnalysis,
} from '../lib/gemini';
import { redactPII, type RedactPIIResult } from '../lib/privacy';
import { supabase } from '../lib/supabase';
import type { Cluster } from '../types';

export interface IntakeSimulatorTabProps {
  clusters: Cluster[];
  actorRole: UserRole;
  actorId: string;
  refreshData: () => Promise<void>;
  onOpenCluster?: (clusterId: string) => void;
}

interface MatchedGrievanceRow {
  id: string;
  ticket_code?: string;
  redacted_text: string;
  district?: string;
  block_ward?: string;
  department?: string;
  cluster_id: string | null;
  similarity: number;
}

type StepStatus = 'idle' | 'running' | 'done' | 'error';

interface PipelineState {
  step1: StepStatus;
  step2: StepStatus;
  step3: StepStatus;
  step4: StepStatus;
  redaction: RedactPIIResult | null;
  analysis: GrievanceAnalysis | null;
  matches: MatchedGrievanceRow[];
  linkedCluster: Cluster | null;
  createdTicketCode: string | null;
  errorMessage: string | null;
}

const INITIAL_PIPELINE: PipelineState = {
  step1: 'idle',
  step2: 'idle',
  step3: 'idle',
  step4: 'idle',
  redaction: null,
  analysis: null,
  matches: [],
  linkedCluster: null,
  createdTicketCode: null,
  errorMessage: null,
};

const SAMPLE_BHOPAL_HINGLISH = {
  district: 'Bhopal',
  text: 'Name: Rohit Sahu, Mob: +91 98261 45099, ID: 4512 8890 1234. Kolar Road Ward 80 Lane 6 mein subah se bahut ganda aur mitti wala pani aa raha hai. Booster valve ke paas leakage ki wajah se pressure bhi bilkul kam hai.',
};

const SAMPLE_JABALPUR_HINDI = {
  district: 'Jabalpur',
  text: 'नाम: मीना देवी, मोबाइल: 9425166700। सिविल लाइंस राशन दुकान पर ई-पॉस मशीन अंगूठा नहीं ले रही है और बिना राशन दिए मेरी 181 शिकायत 1 दिन में बंद कर दी गई।',
};

function StepBadge({ status }: { status: StepStatus }) {
  if (status === 'running') {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-indigo-50 px-2.5 py-0.5 text-[11px] font-semibold text-indigo-700 ring-1 ring-indigo-200">
        <Loader2 className="h-3 w-3 animate-spin" />
        Running
      </span>
    );
  }
  if (status === 'done') {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-700 ring-1 ring-emerald-200">
        <CheckCircle2 className="h-3 w-3" />
        Completed
      </span>
    );
  }
  if (status === 'error') {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-rose-50 px-2.5 py-0.5 text-[11px] font-semibold text-rose-700 ring-1 ring-rose-200">
        <XCircle className="h-3 w-3" />
        Failed
      </span>
    );
  }
  return (
    <span className="inline-flex items-center rounded-full bg-slate-100 px-2.5 py-0.5 text-[11px] font-medium text-slate-600 ring-1 ring-slate-200">
      Waiting
    </span>
  );
}

export function IntakeSimulatorTab({
  clusters,
  actorRole,
  actorId,
  refreshData,
  onOpenCluster,
}: IntakeSimulatorTabProps) {
  const [rawText, setRawText] = useState('');
  const [district, setDistrict] = useState('Bhopal');
  const [isRunning, setIsRunning] = useState(false);
  const [pipeline, setPipeline] = useState<PipelineState>(INITIAL_PIPELINE);

  const districtOptions = Array.from(
    new Set([
      'Bhopal',
      'Indore',
      'Jabalpur',
      'Ujjain',
      ...clusters.map((c) => c.district).filter(Boolean),
    ])
  );

  const loadSample = (sample: { district: string; text: string }) => {
    setDistrict(sample.district);
    setRawText(sample.text);
    setPipeline(INITIAL_PIPELINE);
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const trimmed = rawText.trim();
    if (!trimmed) return;

    setIsRunning(true);
    setPipeline({
      ...INITIAL_PIPELINE,
      step1: 'running',
    });

    let activeStep: 1 | 2 | 3 | 4 = 1;

    try {
      // Step 1: Local PII Redaction
      const redaction = redactPII(trimmed);
      setPipeline((prev) => ({
        ...prev,
        step1: 'done',
        step2: 'running',
        redaction,
      }));

      // Step 2: Gemini Taxonomy Mapping
      activeStep = 2;
      const analysis = await analyzeIncomingGrievance(redaction.redactedText);
      setPipeline((prev) => ({
        ...prev,
        step2: 'done',
        step3: 'running',
        analysis,
      }));

      // Step 3: pgvector Semantic Match
      activeStep = 3;
      const embedding = await getEmbedding(redaction.redactedText);
      const { data: rpcData, error: rpcError } = await supabase.rpc(
        'match_grievances',
        {
          query_embedding: embedding,
          match_threshold: 0.7,
          match_count: 5,
        }
      );

      if (rpcError) {
        throw new Error(`match_grievances RPC failed: ${rpcError.message}`);
      }

      const matches = (rpcData ?? []) as MatchedGrievanceRow[];
      setPipeline((prev) => ({
        ...prev,
        step3: 'done',
        step4: 'running',
        matches,
      }));

      // Step 4: Cluster Linkage & Audit
      activeStep = 4;
      const matchedClusterId =
        matches.find((m) => Boolean(m.cluster_id))?.cluster_id ??
        clusters.find((c) => c.district === district)?.id ??
        clusters[0]?.id ??
        null;

      const linkedCluster =
        clusters.find((c) => c.id === matchedClusterId) ?? null;

      const ticketCode = `CM181-SIM-${Date.now().toString().slice(-6)}`;

      const { error: insertGrievanceError } = await supabase
        .from('grievances')
        .insert({
          ticket_code: ticketCode,
          redacted_text: redaction.redactedText,
          language: analysis.language,
          district,
          block_ward: linkedCluster?.block_ward ?? `${district} Central`,
          department: analysis.department,
          category: analysis.category,
          status: 'Open',
          reopen_count: 0,
          days_to_close: null,
          cluster_id: matchedClusterId,
          embedding,
        });

      if (insertGrievanceError) {
        throw new Error(
          `Failed inserting grievance: ${insertGrievanceError.message}`
        );
      }

      const { error: auditError } = await supabase.from('audit_logs').insert({
        cluster_id: matchedClusterId,
        actor_id: actorId,
        actor_role: actorRole,
        action_type: 'intake_simulated',
        details: `Simulated intake ${ticketCode} (${analysis.language}, ${analysis.department}): redacted ${redaction.redactedItems.length} PII token(s), matched ${matches.length} vector neighbor(s), linked to ${linkedCluster ? `${linkedCluster.district} — ${linkedCluster.block_ward}` : 'unassigned queue'}.`,
      });

      if (auditError) {
        throw new Error(`Audit log insert failed: ${auditError.message}`);
      }

      await refreshData();

      setPipeline((prev) => ({
        ...prev,
        step4: 'done',
        linkedCluster,
        createdTicketCode: ticketCode,
      }));
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'Intake pipeline failed.';
      setPipeline((prev) => ({
        ...prev,
        step1: activeStep === 1 ? 'error' : prev.step1,
        step2: activeStep === 2 ? 'error' : prev.step2,
        step3: activeStep === 3 ? 'error' : prev.step3,
        step4: activeStep === 4 ? 'error' : prev.step4,
        errorMessage: message,
      }));
    } finally {
      setIsRunning(false);
    }
  };

  return (
    <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
      {/* Left Column: Intake Form & Sample Presets */}
      <section className="space-y-4 xl:col-span-5">
        <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-xs">
          <div className="flex items-center gap-2">
            <Radio className="h-4 w-4 text-indigo-600" />
            <h2 className="text-base font-semibold text-slate-900">
              Live 181 Citizen Intake Simulator
            </h2>
          </div>
          <p className="mt-1 text-xs text-slate-600">
            Test client-side PII stripping, Gemini bilingual triage, pgvector
            similarity matching, and automated cluster linkage.
          </p>

          <div className="mt-4">
            <div className="text-[11px] font-semibold tracking-wide text-slate-500 uppercase">
              One-Click Sample Citizens
            </div>
            <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2 xl:grid-cols-1">
              <button
                type="button"
                disabled={isRunning}
                onClick={() => loadSample(SAMPLE_BHOPAL_HINGLISH)}
                className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-left text-xs transition-colors hover:border-indigo-300 hover:bg-indigo-50/40 disabled:opacity-60"
              >
                <div className="font-semibold text-slate-900">
                  Sample 1: Bhopal Muddy Water (Hinglish + PII)
                </div>
                <div className="mt-0.5 text-[11px] text-slate-500">
                  Includes Name, +91 phone & 12-digit ID
                </div>
              </button>

              <button
                type="button"
                disabled={isRunning}
                onClick={() => loadSample(SAMPLE_JABALPUR_HINDI)}
                className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-left text-xs transition-colors hover:border-indigo-300 hover:bg-indigo-50/40 disabled:opacity-60"
              >
                <div className="font-semibold text-slate-900">
                  Sample 2: Jabalpur Ration PoS (Hindi + PII)
                </div>
                <div className="mt-0.5 text-[11px] text-slate-500">
                  Includes नाम & 10-digit mobile number
                </div>
              </button>
            </div>
          </div>

          <form onSubmit={(e) => void handleSubmit(e)} className="mt-5 space-y-4">
            <div>
              <label
                htmlFor="sim-district"
                className="block text-xs font-medium text-slate-700"
              >
                District
              </label>
              <select
                id="sim-district"
                value={district}
                onChange={(e) => setDistrict(e.target.value)}
                disabled={isRunning}
                className="mt-1 w-full rounded-lg border border-slate-300 bg-slate-50 px-3 py-2 text-sm text-slate-800 focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20 focus:outline-none"
              >
                {districtOptions.map((d) => (
                  <option key={d} value={d}>
                    {d}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label
                htmlFor="sim-grievance-text"
                className="block text-xs font-medium text-slate-700"
              >
                Grievance Text (Hindi, Hinglish, or English)
              </label>
              <textarea
                id="sim-grievance-text"
                rows={5}
                required
                disabled={isRunning}
                value={rawText}
                onChange={(e) => setRawText(e.target.value)}
                placeholder="Enter raw citizen complaint text (PII like phone numbers, 12-digit IDs, emails, and Name:/नाम: will be scrubbed before AI processing)..."
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-800 placeholder:text-slate-400 focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20 focus:outline-none"
              />
            </div>

            <button
              type="submit"
              disabled={isRunning || !rawText.trim()}
              className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white shadow-2xs transition-colors hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {isRunning ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  <span>Running 4-Step Intake Pipeline...</span>
                </>
              ) : (
                <>
                  <Sparkles className="h-4 w-4" />
                  <span>Run Redaction, Triage & Vector Linkage</span>
                </>
              )}
            </button>
          </form>
        </div>
      </section>

      {/* Right Column: 4-Step Visual Pipeline */}
      <section className="space-y-4 xl:col-span-7">
        {pipeline.errorMessage && (
          <div className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-xs text-rose-900">
            <span className="font-semibold">Pipeline Error: </span>
            <span className="font-mono">{pipeline.errorMessage}</span>
          </div>
        )}

        {/* Step 1: PII Redaction */}
        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <ShieldCheck className="h-4 w-4 text-emerald-600" />
              <h3 className="text-sm font-semibold text-slate-900">
                Step 1: Local PII Redaction
              </h3>
            </div>
            <StepBadge status={pipeline.step1} />
          </div>

          {pipeline.redaction ? (
            <div className="mt-3 space-y-3">
              <div className="flex flex-wrap items-center gap-1.5">
                {pipeline.redaction.redactedItems.length === 0 ? (
                  <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-[11px] font-medium text-slate-600">
                    No PII patterns detected
                  </span>
                ) : (
                  pipeline.redaction.redactedItems.map((item, idx) => (
                    <span
                      key={`${item.type}-${idx}`}
                      className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2.5 py-0.5 text-[11px] font-semibold text-amber-800 ring-1 ring-amber-200"
                    >
                      {item.type} &rarr; {item.placeholder}
                    </span>
                  ))
                )}
              </div>

              <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
                  <div className="text-[11px] font-semibold text-slate-500 uppercase">
                    Original Input (Local Only)
                  </div>
                  <p className="mt-1 text-xs leading-relaxed text-slate-700">
                    {rawText}
                  </p>
                </div>
                <div className="rounded-lg border border-emerald-200 bg-emerald-50/40 p-3">
                  <div className="text-[11px] font-semibold text-emerald-700 uppercase">
                    Sanitized Text Sent to AI & DB
                  </div>
                  <p className="mt-1 text-xs leading-relaxed text-slate-900">
                    {pipeline.redaction.redactedText}
                  </p>
                </div>
              </div>
            </div>
          ) : (
            <p className="mt-2 text-xs text-slate-500">
              Strips 12-digit IDs, 10-digit Indian phone numbers, emails, and
              Name:/नाम: labels locally before external API calls.
            </p>
          )}
        </div>

        {/* Step 2: Gemini Taxonomy Mapping */}
        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Cpu className="h-4 w-4 text-indigo-600" />
              <h3 className="text-sm font-semibold text-slate-900">
                Step 2: Gemini Taxonomy & Bilingual Triage
              </h3>
            </div>
            <StepBadge status={pipeline.step2} />
          </div>

          {pipeline.analysis ? (
            <div className="mt-3 space-y-3">
              <div className="flex flex-wrap gap-2">
                <span className="rounded-md bg-slate-100 px-2.5 py-1 text-xs font-medium text-slate-800">
                  Language: <strong>{pipeline.analysis.language}</strong>
                </span>
                <span className="rounded-md bg-indigo-50 px-2.5 py-1 text-xs font-medium text-indigo-800">
                  Department: <strong>{pipeline.analysis.department}</strong>
                </span>
                <span className="rounded-md bg-sky-50 px-2.5 py-1 text-xs font-medium text-sky-800">
                  Category: <strong>{pipeline.analysis.category}</strong>
                </span>
              </div>

              <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
                  <div className="text-[11px] font-semibold text-slate-500 uppercase">
                    Summary (English)
                  </div>
                  <p className="mt-1 text-xs leading-relaxed text-slate-800">
                    {pipeline.analysis.summary_en}
                  </p>
                </div>
                <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
                  <div className="text-[11px] font-semibold text-slate-500 uppercase">
                    सारांश (हिंदी)
                  </div>
                  <p className="mt-1 text-xs leading-relaxed text-slate-800">
                    {pipeline.analysis.summary_hi}
                  </p>
                </div>
              </div>
            </div>
          ) : (
            <p className="mt-2 text-xs text-slate-500">
              Uses <code className="rounded bg-slate-100 px-1">gemini-2.5-flash</code>{' '}
              to classify language, department, category, and bilingual summary.
            </p>
          )}
        </div>

        {/* Step 3: pgvector Semantic Match */}
        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <FileSearch className="h-4 w-4 text-sky-600" />
              <h3 className="text-sm font-semibold text-slate-900">
                Step 3: pgvector Semantic Match (threshold &ge; 0.70)
              </h3>
            </div>
            <StepBadge status={pipeline.step3} />
          </div>

          {pipeline.step3 === 'done' ? (
            pipeline.matches.length === 0 ? (
              <p className="mt-2 text-xs text-slate-600">
                No historical grievances exceeded 70% cosine similarity; Step 4
                falls back to matching by jurisdiction ({district}).
              </p>
            ) : (
              <div className="mt-3 space-y-2">
                {pipeline.matches.map((match, idx) => (
                  <div
                    key={match.id ?? idx}
                    className="flex items-start justify-between gap-3 rounded-lg border border-slate-200 bg-slate-50 p-3"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2 text-[11px] font-semibold text-slate-700">
                        <span>{match.ticket_code ?? `Match #${idx + 1}`}</span>
                        {match.district && (
                          <span className="text-slate-400">
                            • {match.district}
                          </span>
                        )}
                      </div>
                      <p className="mt-1 line-clamp-2 text-xs text-slate-600">
                        {match.redacted_text}
                      </p>
                    </div>
                    <span className="shrink-0 rounded-full bg-sky-100 px-2.5 py-0.5 text-xs font-bold text-sky-800">
                      {(match.similarity * 100).toFixed(1)}%
                    </span>
                  </div>
                ))}
              </div>
            )
          ) : (
            <p className="mt-2 text-xs text-slate-500">
              Generates a 768-dim <code className="rounded bg-slate-100 px-1">gemini-embedding-2</code>{' '}
              vector and queries <code className="rounded bg-slate-100 px-1">match_grievances</code>.
            </p>
          )}
        </div>

        {/* Step 4: Cluster Linkage & Audit */}
        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Database className="h-4 w-4 text-emerald-600" />
              <h3 className="text-sm font-semibold text-slate-900">
                Step 4: Cluster Linkage, Persistence & Audit Log
              </h3>
            </div>
            <StepBadge status={pipeline.step4} />
          </div>

          {pipeline.step4 === 'done' ? (
            <div className="mt-3 flex flex-col gap-3 rounded-lg border border-emerald-200 bg-emerald-50/40 p-4 sm:flex-row sm:items-center sm:justify-between">
              <div className="space-y-1 text-xs">
                <div className="font-semibold text-emerald-950">
                  Saved Ticket: <span className="font-mono">{pipeline.createdTicketCode}</span>
                </div>
                <div className="text-emerald-900">
                  Linked Cluster:{' '}
                  <strong>
                    {pipeline.linkedCluster
                      ? `${pipeline.linkedCluster.district} — ${pipeline.linkedCluster.block_ward} (${pipeline.linkedCluster.title})`
                      : 'Unassigned'}
                  </strong>
                </div>
                <div className="text-emerald-800">
                  Audit event recorded under role <strong>{actorRole}</strong> and
                  dashboard state refreshed.
                </div>
              </div>

              {pipeline.linkedCluster && onOpenCluster && (
                <button
                  type="button"
                  onClick={() => onOpenCluster(pipeline.linkedCluster!.id)}
                  className="inline-flex shrink-0 items-center gap-1.5 self-start rounded-lg bg-emerald-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-800 sm:self-center"
                >
                  <span>Open Cluster</span>
                  <ArrowRight className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          ) : (
            <p className="mt-2 text-xs text-slate-500">
              Persists the redacted ticket + embedding to{' '}
              <code className="rounded bg-slate-100 px-1">grievances</code>, logs
              audit provenance, and refreshes the live dashboard.
            </p>
          )}
        </div>
      </section>
    </div>
  );
}

export default IntakeSimulatorTab;
