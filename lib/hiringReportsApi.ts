import { api, apiText } from '@/lib/api';
import type { ServerSource, ServerStage } from '@/lib/candidatesApi';
import type { ServerInterview } from '@/lib/interviewsApi';
import type { PersonRef, ServerRequisition } from '@/lib/requisitionsApi';

/* The hiring dashboard and reports from the backend (/api/hiring/dashboard, /api/hiring/reports). Counts and short
   lists only: no contact details, salary or offer amounts. All time, for one location. The dashboard is for anyone
   with a hiring permission, each section only with its page's permission (null otherwise) and, without full hiring
   access, over their own jobs only (BR-HIR-022). Reports need Hiring reports and full access. Definitions:
   BR-HIR-044 in the backend's docs/modules/hiring.md. Local development only — see API_ENABLED. */

export interface StageCount {
  stage: ServerStage;
  count: number;
}

export interface JobRef {
  id: string;
  code: string;
  title: string;
}

export interface ReportJob extends JobRef {
  status: 'OPEN' | 'ON_HOLD' | 'CLOSED' | 'FILLED';
}

export interface HiringDashboard {
  /** Requisitions whose current step you decide (at most 10). Needs Requisitions → View. */
  approvals: { items: ServerRequisition[]; total: number } | null;
  /** Needs Jobs → View. */
  jobs: {
    openJobs: number;
    /** Unfilled places on open jobs. */
    openPositions: number;
    items: (ReportJob & { department: string; positions: number; filled: number; byStage: StageCount[] })[];
  } | null;
  /** Needs Candidates → View. */
  pipeline: {
    /** People with an application still in the pipeline. */
    activeCandidates: number;
    /** Applications that reached each stage. */
    funnel: StageCount[];
    waitingForInterviewTotal: number;
    /** Past screening with no interview booked, furthest along first (at most 6). */
    waitingForInterview: { applicationId: string; candidate: { id: string; name: string }; job: JobRef; stage: ServerStage }[];
    /** The 6 latest stage changes. `to` is a stage or an exit. */
    activity: { id: string; at: string; by: string; from: string; to: string; applicationId: string; candidate: { id: string; name: string }; job: JobRef; stage: ServerStage; exit: 'REJECTED' | 'WITHDRAWN' | 'ON_HOLD' | null }[];
  } | null;
  /** Needs Interviews → View. */
  interviews: { today: number; thisWeek: number; upcoming: ServerInterview[] } | null;
  /** Needs Offers → View. */
  offers: {
    /** DRAFT or SENT. */
    pending: number;
    /** Accepted, declined, expired, or sent and past expiry. */
    answered: number;
    accepted: number;
    /** Whole percent; null with nothing answered. */
    acceptanceRate: number | null;
    averageDaysToHire: number | null;
    /** Sent or expired, 3 days or less left (from yesterday on). */
    expiring: OfferRow[];
    /** Accepted, no employee yet, soonest joining first. */
    readyToOnboard: OfferRow[];
  } | null;
}

export interface OfferRow {
  offerId: string;
  code: string;
  applicationId: string;
  candidate: { id: string; name: string };
  /** Expiry date (expiring) or joining date (ready to onboard). */
  date: string;
  /** Days left until expiry; null for ready to onboard. */
  daysLeft: number | null;
}

export interface HiringReport {
  /** Every recruiter, whatever the recruiter filter says. */
  recruiters: { recruiter: PersonRef; jobs: ReportJob[]; openJobs: number; activeCandidates: number; applied: number; interviewed: number; offers: number; hired: number }[];
  totals: { applications: number; reachedInterview: number; rejected: number; openOver30Days: number };
  funnel: StageCount[];
  /** Sources with at least one application. */
  sources: { source: ServerSource; applied: number; interviewed: number; hired: number }[];
  /** Most frequent first. */
  rejectionReasons: { reason: string; count: number }[];
  timeToHire: { department: string; hires: number; averageDays: number }[];
  /** Open and on-hold jobs, longest open first. */
  ageing: { job: ReportJob; daysOpen: number; activeCandidates: number }[];
  workload: { hiringManager: PersonRef; openJobs: number; activeCandidates: number }[];
}

export const hiringReportsApi = {
  /** 403 hiring.no_access without any hiring permission. */
  dashboard: (locationId: string) => api<HiringDashboard>('GET', '/hiring/dashboard', undefined, { locationId }),
  /** Hiring reports + full access. `recruiterId`: only that recruiter's jobs (the recruiter table still lists everyone). */
  report: (locationId: string, recruiterId?: string) => api<HiringReport>('GET', '/hiring/reports', undefined, { locationId, recruiterId }),
  /** Section, Item, Count, Detail. Audited on the server; at most 10 a minute (429). */
  export: (locationId: string, recruiterId?: string) => apiText('/hiring/reports/export', { locationId, recruiterId }),
};
