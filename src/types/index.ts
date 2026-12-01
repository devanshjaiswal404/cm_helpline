export type UserRole = 'Department Officer' | 'PSMD Analyst';

export interface UserProfile {
  id: string;
  email: string | null;
  full_name: string | null;
  role: UserRole;
  created_at: string;
}

export interface Cluster {
  id: string;
  district: string;
  block_ward: string;
  department: string;
  title: string;
  root_cause_en: string;
  root_cause_hi: string;
  recommended_action: string;
  evidence_quotes: string[];
  risk_score: number;
  repeat_rate: number;
  spike_pct: number;
  false_closure_flag: boolean;
  review_status: string;
  is_demo?: boolean;
  lat: number;
  lon: number;
  created_at: string;
}

export interface Grievance {
  id: string;
  ticket_code: string;
  redacted_text: string;
  language: string;
  district: string;
  block_ward: string;
  department: string;
  category: string;
  status: string;
  reopen_count: number;
  days_to_close: number | null;
  cluster_id: string | null;
  embedding?: number[] | null;
  is_demo?: boolean;
  created_at: string;
}

export interface Intervention {
  id: string;
  cluster_id: string;
  action_title: string;
  assigned_dept: string;
  status: string;
  officer_notes: string | null;
  started_at?: string | null;
  completed_at?: string | null;
  is_demo?: boolean;
  created_at: string;
}

export type AuditLogDetails =
  | string
  | {
      summary?: string;
      [key: string]: unknown;
    };

export interface AuditLog {
  id: string;
  cluster_id: string | null;
  actor_id: string | null;
  actor_role: string;
  action_type: string;
  details: AuditLogDetails;
  created_at: string;
}
