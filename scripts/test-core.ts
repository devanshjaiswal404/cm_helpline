import assert from 'node:assert/strict';
import type { IncomingMessage, ServerResponse } from 'node:http';
import {
  handleGeminiRequest,
  normalizeSupabaseKey,
  normalizeSupabaseUrl,
} from '../api/gemini.ts';
import { discoverUnassignedCandidateGroups } from '../src/lib/discovery.ts';
import {
  canonicalizeCategory,
  canonicalizeDepartment,
  computeClassificationMetrics,
  computeLinkageMetrics,
} from '../src/lib/evaluation.ts';
import { computeInterventionImpact } from '../src/lib/interventionImpact.ts';
import {
  CLUSTER_MATCH_THRESHOLD,
  selectQualifiedClusterMatch,
} from '../src/lib/matching.ts';
import type { Cluster, Grievance, Intervention } from '../src/types/index.ts';

const SAMPLE_CLUSTER: Cluster = {
  id: 'cluster-bpl-1',
  district: 'Bhopal',
  block_ward: 'Ward 80 Kolar Road',
  department: 'Public Health Engineering (PHE)',
  title: 'Kolar Road Muddy Water Surge',
  root_cause_en: 'Leaking feeder valve',
  root_cause_hi: 'लीक फीडर वाल्व',
  recommended_action: 'Replace valve',
  evidence_quotes: [],
  risk_score: 90,
  repeat_rate: 45,
  spike_pct: 180,
  false_closure_flag: false,
  review_status: 'accepted',
  lat: 23.2,
  lon: 77.4,
  created_at: '2026-11-01T00:00:00Z',
};

function makeGrievance(overrides: Partial<Grievance>): Grievance {
  return {
    id: 'g-1',
    ticket_code: 'CM181-TEST-1',
    redacted_text: 'Muddy tap water supply disruption in Kolar Road Ward 80',
    language: 'English',
    district: 'Bhopal',
    block_ward: 'Ward 80',
    department: 'Public Health Engineering (PHE)',
    category: 'Water Supply',
    status: 'Open',
    reopen_count: 0,
    days_to_close: null,
    cluster_id: null,
    created_at: '2026-11-15T10:00:00Z',
    ...overrides,
  };
}

let passed = 0;
let failed = 0;

function runTest(name: string, fn: () => void): void {
  try {
    fn();
    passed += 1;
    console.log(`PASS: ${name}`);
  } catch (err) {
    failed += 1;
    console.error(`FAIL: ${name}`);
    console.error(err);
  }
}

runTest('1. selectQualifiedClusterMatch never falls back below threshold', () => {
  const decision = selectQualifiedClusterMatch(
    [
      {
        id: 'm-1',
        ticket_code: 'T-1',
        redacted_text: 'Unrelated complaint',
        district: 'Bhopal',
        department: 'Public Health Engineering (PHE)',
        cluster_id: SAMPLE_CLUSTER.id,
        similarity: 0.62,
      },
    ],
    [SAMPLE_CLUSTER],
    'Bhopal',
    'Public Health Engineering (PHE)',
    0.75
  );

  assert.equal(decision.matchedClusterId, null);
  assert.equal(decision.matchedCluster, null);
  assert.equal(decision.qualifyingMatch, null);
  assert.equal(decision.topObservedSimilarity, 0.62);
  assert.ok(CLUSTER_MATCH_THRESHOLD >= 0.5 && CLUSTER_MATCH_THRESHOLD <= 0.95);
});

runTest('2. selectQualifiedClusterMatch exposes unassigned high-similarity topMatch without fabricating cluster', () => {
  const decision = selectQualifiedClusterMatch(
    [
      {
        id: 'm-unassigned',
        ticket_code: 'T-GWL-1',
        redacted_text: 'Broken culvert slab in Gwalior',
        district: 'Gwalior',
        cluster_id: null,
        similarity: 0.847,
      },
    ],
    [SAMPLE_CLUSTER],
    'Gwalior',
    'Public Works (PWD)',
    0.75
  );

  assert.equal(decision.matchedClusterId, null);
  assert.equal(decision.qualifyingMatch, null);
  assert.equal(decision.topObservedSimilarity, 0.847);
  assert.equal(decision.topMatch?.cluster_id, null);
});

runTest('3. discoverUnassignedCandidateGroups separates Sufficient vs Insufficient evidence cleanly', () => {
  const g1 = makeGrievance({
    id: 'g-1',
    ticket_code: 'T-101',
    district: 'Gwalior',
    redacted_text: 'Broken storm culvert potholes Gwalior Thatipur road',
  });
  const g2 = makeGrievance({
    id: 'g-2',
    ticket_code: 'T-102',
    district: 'Gwalior',
    redacted_text: 'Severe culvert collapse potholes Gwalior Thatipur main road',
  });
  const g3 = makeGrievance({
    id: 'g-3',
    ticket_code: 'T-103',
    district: 'Sagar',
    redacted_text: 'Scholarship portal pending bank verification',
  });

  const embeddingMap = new Map<string, number[]>([
    ['g-1', [1, 0, 0]],
    ['g-2', [0.98, 0.19, 0]],
    ['g-3', [0, 0, 1]],
  ]);

  const result = discoverUnassignedCandidateGroups([g1, g2, g3], embeddingMap);
  assert.equal(result.sufficientGroups.length, 1);
  assert.equal(result.sufficientGroups[0].complaintCount, 2);
  assert.ok(result.sufficientGroups[0].recurringKeywords.includes('culvert'));
  assert.equal(result.insufficientGroups.length, 1);
  assert.equal(result.insufficientGroups[0].sufficiencyStatus, 'Insufficient evidence');
});

runTest('4. computeInterventionImpact enforces before/after windows and insufficient data checks', () => {
  const intervention: Intervention = {
    id: 'int-1',
    cluster_id: SAMPLE_CLUSTER.id,
    action_title: 'Replace valve',
    assigned_dept: 'PHE',
    status: 'COMPLETED',
    officer_notes: null,
    started_at: '2026-11-10T00:00:00Z',
    completed_at: '2026-11-12T00:00:00Z',
    created_at: '2026-11-10T00:00:00Z',
  };

  const linked = [
    makeGrievance({ id: 'b-1', cluster_id: SAMPLE_CLUSTER.id, created_at: '2026-11-02T00:00:00Z' }),
    makeGrievance({ id: 'b-2', cluster_id: SAMPLE_CLUSTER.id, created_at: '2026-11-05T00:00:00Z' }),
    makeGrievance({ id: 'b-3', cluster_id: SAMPLE_CLUSTER.id, created_at: '2026-11-08T00:00:00Z' }),
    makeGrievance({ id: 'a-1', cluster_id: SAMPLE_CLUSTER.id, created_at: '2026-11-15T00:00:00Z' }),
  ];

  const impact = computeInterventionImpact(
    intervention,
    linked,
    new Date('2026-11-22T00:00:00Z')
  );
  assert.equal(impact.status, 'sufficient_data');
  assert.equal(impact.windowDays, 10);
  assert.equal(impact.beforeCount, 3);
  assert.equal(impact.afterCount, 1);
  assert.equal(impact.trend, 'decreased');

  const planned: Intervention = {
    ...intervention,
    status: 'PLANNED',
    started_at: null,
    completed_at: null,
  };
  const noDates = computeInterventionImpact(planned, linked, new Date('2026-11-22T00:00:00Z'));
  assert.equal(noDates.status, 'insufficient_data');
});

runTest('5. evaluation metrics and canonicalizers compute exact Precision/Recall/F1', () => {
  assert.equal(canonicalizeDepartment('PHE Bhopal'), 'Public Health Engineering (PHE)');
  assert.equal(canonicalizeCategory('Transformer failure'), 'Electricity / Power Outage');

  const cls = computeClassificationMetrics(['A', 'B', 'A'], ['A', 'A', 'A']);
  assert.equal(cls.accuracy, 2 / 3);
  assert.ok(cls.f1 > 0 && cls.f1 < 1);

  const link = computeLinkageMetrics([true, false, true, false], [true, false, false, false]);
  assert.equal(link.tp, 1);
  assert.equal(link.fp, 1);
  assert.equal(link.tn, 2);
  assert.equal(link.fn, 0);
  assert.equal(link.precision, 0.5);
  assert.equal(link.recall, 1);
});

runTest('7. normalizeSupabaseUrl and normalizeSupabaseKey strip quotes, slashes, and /auth/v1 or /rest/v1 suffixes', () => {
  assert.equal(
    normalizeSupabaseUrl('  "https://abcxyz.supabase.co/auth/v1/" \n '),
    'https://abcxyz.supabase.co'
  );
  assert.equal(
    normalizeSupabaseUrl("'https://abcxyz.supabase.co/rest/v1'"),
    'https://abcxyz.supabase.co'
  );
  assert.equal(normalizeSupabaseKey('  "sb_publishable_key\n"  '), 'sb_publishable_key');
  assert.equal(normalizeSupabaseUrl('   '), undefined);
});

async function runAsyncTests(): Promise<void> {
  try {
    let statusCode = 0;
    let body = '';
    const mockReq = {
      method: 'POST',
      headers: {},
    } as IncomingMessage;
    const mockRes = {
      statusCode: 200,
      setHeader: () => mockRes,
      end: (chunk?: unknown) => {
        statusCode = mockRes.statusCode;
        body = String(chunk ?? '');
        return mockRes;
      },
    } as unknown as ServerResponse;

    await handleGeminiRequest(mockReq, mockRes, {
      apiKey: 'dummy',
      supabaseUrl: 'https://example.supabase.co',
      supabaseKey: 'dummy-key',
    });

    assert.equal(statusCode, 401);
    assert.ok(body.includes('Unauthorized'));
    passed += 1;
    console.log('PASS: 6. /api/gemini rejects unauthenticated POST requests with 401');
  } catch (err) {
    failed += 1;
    console.error('FAIL: 6. /api/gemini rejects unauthenticated POST requests with 401');
    console.error(err);
  }
}

await runAsyncTests();

console.log(`\nCore unit test summary: ${passed}/${passed + failed} passed.`);
if (failed > 0) {
  process.exit(1);
}
