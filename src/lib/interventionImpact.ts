import type { Grievance, Intervention } from '../types';

export const MAX_IMPACT_WINDOW_DAYS = 30;
const MS_PER_DAY = 1000 * 60 * 60 * 24;

export interface InterventionImpactResult {
  status: 'sufficient_data' | 'insufficient_data';
  reason: string | null;
  windowDays: number;
  baselineBoundary: string | null;
  postWindowStart: string | null;
  beforeCount: number;
  afterCount: number;
  beforeDailyRate: number;
  afterDailyRate: number;
  deltaCount: number;
  percentChange: number | null;
  trend: 'decreased' | 'increased' | 'stable' | null;
}

function parseTimestamp(value: string | null | undefined): number | null {
  if (!value) return null;
  const parsed = Date.parse(value);
  return Number.isNaN(parsed) ? null : parsed;
}

/**
 * Computes transparent before/after grievance counts and daily rates over equal-duration
 * windows anchored on `started_at` and `completed_at` using only actual linked grievances.
 */
export function computeInterventionImpact(
  intervention: Intervention,
  clusterGrievances: Grievance[],
  now: Date = new Date()
): InterventionImpactResult {
  const startedMs = parseTimestamp(intervention.started_at);
  const completedMs = parseTimestamp(intervention.completed_at);

  if (startedMs === null && completedMs === null) {
    return {
      status: 'insufficient_data',
      reason:
        'Insufficient data: intervention has not started yet (no start or completion date recorded).',
      windowDays: 0,
      baselineBoundary: null,
      postWindowStart: null,
      beforeCount: 0,
      afterCount: 0,
      beforeDailyRate: 0,
      afterDailyRate: 0,
      deltaCount: 0,
      percentChange: null,
      trend: null,
    };
  }

  const baselineBoundaryMs = startedMs !== null ? startedMs : completedMs!;
  const postWindowStartMs = completedMs !== null ? completedMs : startedMs!;
  const elapsedPostDays = Math.floor(
    (now.getTime() - postWindowStartMs) / MS_PER_DAY
  );

  if (elapsedPostDays < 1) {
    return {
      status: 'insufficient_data',
      reason:
        'Insufficient data: less than 24 hours have elapsed since intervention start/completion to form a comparable post-intervention window.',
      windowDays: 0,
      baselineBoundary: new Date(baselineBoundaryMs).toISOString(),
      postWindowStart: new Date(postWindowStartMs).toISOString(),
      beforeCount: 0,
      afterCount: 0,
      beforeDailyRate: 0,
      afterDailyRate: 0,
      deltaCount: 0,
      percentChange: null,
      trend: null,
    };
  }

  const windowDays = Math.min(MAX_IMPACT_WINDOW_DAYS, elapsedPostDays);
  const windowMs = windowDays * MS_PER_DAY;
  const beforeStartMs = baselineBoundaryMs - windowMs;
  const afterEndMs = postWindowStartMs + windowMs;

  let beforeCount = 0;
  let afterCount = 0;

  for (const grievance of clusterGrievances) {
    if (grievance.cluster_id !== intervention.cluster_id) continue;
    const createdMs = parseTimestamp(grievance.created_at);
    if (createdMs === null) continue;

    if (createdMs >= beforeStartMs && createdMs < baselineBoundaryMs) {
      beforeCount += 1;
    } else if (createdMs >= postWindowStartMs && createdMs <= afterEndMs) {
      afterCount += 1;
    }
  }

  if (beforeCount === 0 && afterCount === 0) {
    return {
      status: 'insufficient_data',
      reason: `Insufficient data: 0 recorded grievances in both the ${windowDays}-day pre-window and ${windowDays}-day post-window.`,
      windowDays,
      baselineBoundary: new Date(baselineBoundaryMs).toISOString(),
      postWindowStart: new Date(postWindowStartMs).toISOString(),
      beforeCount: 0,
      afterCount: 0,
      beforeDailyRate: 0,
      afterDailyRate: 0,
      deltaCount: 0,
      percentChange: null,
      trend: null,
    };
  }

  const beforeDailyRate = beforeCount / windowDays;
  const afterDailyRate = afterCount / windowDays;
  const deltaCount = afterCount - beforeCount;
  const percentChange =
    beforeCount > 0 ? ((afterCount - beforeCount) / beforeCount) * 100 : null;

  const trend: InterventionImpactResult['trend'] =
    afterCount < beforeCount
      ? 'decreased'
      : afterCount > beforeCount
        ? 'increased'
        : 'stable';

  return {
    status: 'sufficient_data',
    reason: null,
    windowDays,
    baselineBoundary: new Date(baselineBoundaryMs).toISOString(),
    postWindowStart: new Date(postWindowStartMs).toISOString(),
    beforeCount,
    afterCount,
    beforeDailyRate,
    afterDailyRate,
    deltaCount,
    percentChange,
    trend,
  };
}
