import { useCallback, useEffect, useState } from 'react';
import { supabase } from '../lib/supabase';
import type { AuditLog, Cluster, Grievance, Intervention } from '../types';

export interface DashboardDataState {
  clusters: Cluster[];
  grievances: Grievance[];
  interventions: Intervention[];
  auditLogs: AuditLog[];
  loading: boolean;
  refreshing: boolean;
  error: string | null;
  lastSyncedAt: string | null;
  refreshData: () => Promise<void>;
}

interface FetchResult {
  clusters: Cluster[];
  grievances: Grievance[];
  interventions: Intervention[];
  auditLogs: AuditLog[];
  error: string | null;
}

const CLUSTER_SELECT_COLUMNS =
  'id, district, block_ward, department, title, root_cause_en, root_cause_hi, recommended_action, evidence_quotes, risk_score, repeat_rate, spike_pct, false_closure_flag, review_status, lat, lon, created_at';

const GRIEVANCE_SELECT_COLUMNS =
  'id, ticket_code, redacted_text, language, district, block_ward, department, category, status, reopen_count, days_to_close, cluster_id, created_at';

const INTERVENTION_SELECT_COLUMNS =
  'id, cluster_id, action_title, assigned_dept, status, officer_notes, started_at, completed_at, created_at';

const AUDIT_LOG_SELECT_COLUMNS =
  'id, cluster_id, actor_id, actor_role, action_type, details, created_at';

async function fetchAllDashboardData(): Promise<FetchResult> {
  const [clustersRes, grievancesRes, interventionsRes, auditLogsRes] =
    await Promise.all([
      supabase
        .from('clusters')
        .select(CLUSTER_SELECT_COLUMNS)
        .eq('is_demo', false)
        .order('risk_score', { ascending: false }),
      supabase
        .from('grievances')
        .select(GRIEVANCE_SELECT_COLUMNS)
        .eq('is_demo', false)
        .order('created_at', { ascending: false }),
      supabase
        .from('interventions')
        .select(INTERVENTION_SELECT_COLUMNS)
        .eq('is_demo', false)
        .order('created_at', { ascending: false }),
      supabase
        .from('audit_logs')
        .select(AUDIT_LOG_SELECT_COLUMNS)
        .order('created_at', { ascending: false }),
    ]);

  const errors = [
    clustersRes.error ? `clusters: ${clustersRes.error.message}` : null,
    grievancesRes.error ? `grievances: ${grievancesRes.error.message}` : null,
    interventionsRes.error
      ? `interventions: ${interventionsRes.error.message}`
      : null,
    auditLogsRes.error ? `audit_logs: ${auditLogsRes.error.message}` : null,
  ].filter((msg): msg is string => Boolean(msg));

  if (errors.length > 0) {
    return {
      clusters: [],
      grievances: [],
      interventions: [],
      auditLogs: [],
      error: errors.join(' | '),
    };
  }

  return {
    clusters: (clustersRes.data ?? []) as Cluster[],
    grievances: (grievancesRes.data ?? []) as Grievance[],
    interventions: (interventionsRes.data ?? []) as Intervention[],
    auditLogs: (auditLogsRes.data ?? []) as AuditLog[],
    error: null,
  };
}

export function useDashboardData(isAuthenticated: boolean): DashboardDataState {
  const [clusters, setClusters] = useState<Cluster[]>([]);
  const [grievances, setGrievances] = useState<Grievance[]>([]);
  const [interventions, setInterventions] = useState<Intervention[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLog[]>([]);
  const [loading, setLoading] = useState<boolean>(isAuthenticated);
  const [refreshing, setRefreshing] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null);

  const applyResult = useCallback((result: FetchResult) => {
    if (result.error) {
      setError(result.error);
      return;
    }

    setClusters(result.clusters);
    setGrievances(result.grievances);
    setInterventions(result.interventions);
    setAuditLogs(result.auditLogs);
    setLastSyncedAt(new Date().toISOString());
    setError(null);
  }, []);

  const clearData = useCallback(() => {
    setClusters([]);
    setGrievances([]);
    setInterventions([]);
    setAuditLogs([]);
    setLastSyncedAt(null);
    setError(null);
    setLoading(false);
    setRefreshing(false);
  }, []);

  const refreshData = useCallback(async () => {
    if (!isAuthenticated) {
      clearData();
      return;
    }

    setRefreshing(true);
    setError(null);

    try {
      const result = await fetchAllDashboardData();
      applyResult(result);
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'Unexpected error fetching Supabase data.';
      setError(message);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [applyResult, clearData, isAuthenticated]);

  useEffect(() => {
    let active = true;

    if (!isAuthenticated) {
      Promise.resolve().then(() => {
        if (active) {
          clearData();
        }
      });
      return () => {
        active = false;
      };
    }

    fetchAllDashboardData()
      .then((result) => {
        if (!active) return;
        applyResult(result);
      })
      .catch((err) => {
        if (!active) return;
        const message =
          err instanceof Error
            ? err.message
            : 'Unexpected error fetching Supabase data.';
        setError(message);
      })
      .finally(() => {
        if (active) {
          setLoading(false);
        }
      });

    return () => {
      active = false;
    };
  }, [applyResult, clearData, isAuthenticated]);

  return {
    clusters: isAuthenticated ? clusters : [],
    grievances: isAuthenticated ? grievances : [],
    interventions: isAuthenticated ? interventions : [],
    auditLogs: isAuthenticated ? auditLogs : [],
    loading: isAuthenticated ? loading : false,
    refreshing: isAuthenticated ? refreshing : false,
    error: isAuthenticated ? error : null,
    lastSyncedAt: isAuthenticated ? lastSyncedAt : null,
    refreshData,
  };
}
