import { api } from '@/lib/api';
import type { JobStatus } from '@/lib/hiringTypes';
import type { ServerRound } from '@/lib/candidatesApi';
import type { PersonRef, Ref } from '@/lib/requisitionsApi';

/* Jobs from the backend (/api/hiring/jobs, /api/hiring/requisitions/:id/job, /api/hiring/recruiters, /api/hiring/people).
   Everyone with Jobs → View reaches them; without full hiring access only their own jobs (BR-HIR-022). Title, department,
   positions, budget and hiring manager come from the requisition. What the caller may do comes back in `viewer`.
   Local development only — see API_ENABLED. */

export type ServerJobStatus = 'DRAFT' | 'OPEN' | 'ON_HOLD' | 'CLOSED' | 'FILLED';
export type JobAction = 'open' | 'hold' | 'resume' | 'close' | 'reopen';

export interface ServerJob {
  id: string;
  code: string;
  requisition: { id: string; code: string };
  title: string;
  company: Ref;
  department: Ref;
  /** `name` is the designation title. */
  designation: Ref | null;
  location: Ref;
  positions: number;
  filled: number;
  employmentType: 'FULL_TIME' | 'CONTRACT' | 'INTERN';
  budgetMin: { amount: string; currency: string };
  budgetMax: { amount: string; currency: string };
  hiringManager: PersonRef;
  /** Null while the Talent Acquisition Manager has yet to choose (BR-HIR-021). */
  recruiter: PersonRef | null;
  taManager: PersonRef | null;
  description: string;
  skills: string[];
  expMin: number;
  expMax: number;
  qualifications: string;
  panel: PersonRef[];
  /** Everyone who applied, and those still in the pipeline (not exited, not hired). */
  candidates: { active: number; total: number };
  referralEligible: boolean;
  /** Q29 (BR-HIR-067): shown on the public careers page while OPEN and before the closing date. Off for jobs made before it. */
  listed: boolean;
  /** YYYY-MM-DD */
  closingDate: string;
  /** Q28 (BR-HIR-059): the form candidates are asked after an interview, and the rounds that ask. form null = none. */
  candidateFeedback: JobCandidateFeedback;
  status: ServerJobStatus;
  createdBy: PersonRef;
  createdAt: string;
  updatedAt: string;
  viewer: { actions: JobAction[]; canChangeRecruiter: boolean };
}

export interface JobCandidateFeedback {
  /** `archived`: the job keeps it, but it cannot be chosen anew. */
  form: { id: string; name: string; archived: boolean } | null;
  /** In interview order. */
  rounds: ServerRound[];
}

export interface ServerJobDetail extends ServerJob {
  /** Oldest first. */
  history: { id: string; at: string; by: string; text: string }[];
}

/** Someone to pick: name, code and designation only. */
export interface PickPerson extends PersonRef {
  designation: string | null;
}

/** BR-HIR-021: who a new job goes to, and the Talent Acquisition team to choose from. */
export interface RecruiterPool {
  taManager: PersonRef | null;
  /** A job you create now goes to the TA Manager: leave the recruiter out. */
  handsOver: boolean;
  /** Empty when there is no TA Manager: then any active employee may be chosen. */
  pool: PickPerson[];
}

export interface CreateJobBody {
  designationId?: string;
  description: string;
  skills: string[];
  expMin: number;
  expMax: number;
  qualifications?: string;
  panelIds: string[];
  /** Leave out when the job is handed to the TA Manager. */
  recruiterId?: string;
  referralEligible: boolean;
  /** Left out = shown on the careers page (D3). */
  listed?: boolean;
  /** YYYY-MM-DD */
  closingDate: string;
  /** true = OPEN now; false = DRAFT. */
  publish: boolean;
  /** Left out = the default form (none without a default); null = no feedback asked. */
  candidateFeedbackFormId?: string | null;
  /** At least one while a form is set; left out = every round. */
  candidateFeedbackRounds?: ServerRound[];
}

/** BR-HIR-048: what can change after creation. Send the updatedAt you read (409 job.changed); left out = unchanged. */
export interface UpdateJobBody {
  updatedAt: string;
  designationId?: string;
  description?: string;
  skills?: string[];
  expMin?: number;
  expMax?: number;
  qualifications?: string;
  /** The whole panel. */
  panelIds?: string[];
  referralEligible?: boolean;
  listed?: boolean;
  /** YYYY-MM-DD */
  closingDate?: string;
  /** null = stop asking. Only a form that is not archived (409 job.invalid_feedback_form). */
  candidateFeedbackFormId?: string | null;
  /** At least one while a form is set (job.feedback_rounds_required). */
  candidateFeedbackRounds?: ServerRound[];
}

export const JOB_STATUS: Record<ServerJobStatus, JobStatus> = { DRAFT: 'Draft', OPEN: 'Open', ON_HOLD: 'On Hold', CLOSED: 'Closed', FILLED: 'Filled' };

export const JOB_ACTION_LABEL: Record<JobAction, string> = {
  open: 'Open for applications',
  hold: 'Put on hold',
  resume: 'Resume',
  close: 'Close job',
  reopen: 'Reopen',
};

const PAGE = 100; // the server's maximum

export const jobsApi = {
  /** Every job the caller may see in a location. */
  async all(locationId: string): Promise<ServerJob[]> {
    const items: ServerJob[] = [];
    for (let page = 1; ; page++) {
      const r = await api<{ items: ServerJob[]; total: number }>('GET', '/hiring/jobs', undefined, { locationId, page, pageSize: PAGE });
      items.push(...r.items);
      if (items.length >= r.total || !r.items.length) return items;
    }
  },
  /** Every OPEN job the caller may see, in one location or all of them (to add a candidate to). */
  async open(locationId?: string): Promise<ServerJob[]> {
    const items: ServerJob[] = [];
    for (let page = 1; ; page++) {
      const r = await api<{ items: ServerJob[]; total: number }>('GET', '/hiring/jobs', undefined, { status: 'OPEN', locationId, page, pageSize: PAGE });
      items.push(...r.items);
      if (items.length >= r.total || !r.items.length) return items;
    }
  },
  /** 404 when it does not exist or is not yours to see. */
  get: (id: string) => api<ServerJobDetail>('GET', `/hiring/jobs/${id}`),
  create: (requisitionId: string, body: CreateJobBody) => api<ServerJobDetail>('POST', `/hiring/requisitions/${requisitionId}/job`, body),
  /** Open / resume / reopen need a closing date of today or later in the job's location (409 job.closing_date_passed,
      BR-HIR-051) — the system closes a job the day after it. */
  act: (id: string, action: JobAction) => api<ServerJobDetail>('POST', `/hiring/jobs/${id}/${action}`),
  /** Reopen a closed job, optionally with a new closing date (YYYY-MM-DD). */
  reopen: (id: string, closingDate?: string) => api<ServerJobDetail>('POST', `/hiring/jobs/${id}/reopen`, closingDate ? { closingDate } : {}),
  /** Change the details (BR-HIR-048): DRAFT / OPEN / ON_HOLD only, Jobs → Edit and full hiring access. 409 job.not_editable /
      job.designation_locked / job.changed. */
  update: (id: string, body: UpdateJobBody) => api<ServerJobDetail>('PATCH', `/hiring/jobs/${id}`, body),
  setRecruiter: (id: string, recruiterId: string) => api<ServerJobDetail>('PUT', `/hiring/jobs/${id}/recruiter`, { recruiterId }),
  recruiters: () => api<RecruiterPool>('GET', '/hiring/recruiters'),
  people: () => api<PickPerson[]>('GET', '/hiring/people'),
};
