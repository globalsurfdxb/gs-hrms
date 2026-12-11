import { api, apiText } from '@/lib/api';
import type { StageMail } from '@/lib/mailApi';

/* Candidate interview feedback from the backend (Q28, INTERVIEW_FEEDBACK_PLAN.md). The candidate's review of their
   interview experience — never the interviewer's scorecard of the candidate. F1: the forms library
   (/api/hiring/candidate-feedback/forms, Operations → Settings; Edit to change). Every save is a new version: answers
   already given keep the questions they were asked. Plain text only. Local development only — see API_ENABLED. */

export type QuestionType = 'SINGLE_CHOICE' | 'MULTI_CHOICE';

export const QUESTION_TYPE_LABEL: Record<QuestionType, string> = {
  SINGLE_CHOICE: 'One answer',
  MULTI_CHOICE: 'Several answers',
};

/** The server's limits (BR-HIR-057): the builder checks the same before saving. */
export const FORM_LIMITS = {
  nameMin: 3,
  nameMax: 80,
  questionsMin: 1,
  questionsMax: 15,
  questionMin: 3,
  questionMax: 200,
  choicesMin: 2,
  choicesMax: 10,
  choiceMax: 100,
  remarksLabelMin: 3,
  remarksLabelMax: 100,
} as const;

export interface PersonRef {
  id: string;
  employeeCode: string;
  name: string;
}

export interface FeedbackChoice {
  id: string;
  position: number;
  text: string;
}

export interface FeedbackQuestion {
  id: string;
  position: number;
  text: string;
  type: QuestionType;
  required: boolean;
  /** Several answers only: null = no limit. */
  minPicks: number | null;
  maxPicks: number | null;
  choices: FeedbackChoice[];
}

export interface FeedbackVersionHead {
  id: string;
  version: number;
  createdAt: string;
  createdBy: PersonRef;
}

export interface FeedbackVersion extends FeedbackVersionHead {
  /** The label of the optional free-text box that always ends the form. */
  remarksLabel: string;
  /** The longest final remarks a candidate may write. */
  remarksMax: number;
  questions: FeedbackQuestion[];
}

export interface FeedbackFormSummary {
  id: string;
  name: string;
  isDefault: boolean;
  /** Set while archived: it cannot be picked on a job. */
  archivedAt: string | null;
  /** The current (newest) version. */
  version: number;
  questions: number;
  /** Jobs that ask with this form. */
  jobs: number;
  updatedAt: string;
  updatedBy: PersonRef;
}

export interface FeedbackForm {
  id: string;
  name: string;
  isDefault: boolean;
  archivedAt: string | null;
  createdAt: string;
  createdBy: PersonRef;
  /** Send it back when changing the form (409 candidate_feedback_form.changed when someone else changed it). */
  updatedAt: string;
  updatedBy: PersonRef;
  /** The newest version: what new requests use. */
  current: FeedbackVersion;
  /** Every version, newest first. */
  versions: FeedbackVersionHead[];
  usage: { jobs: number; requests: number };
  viewer: { canEdit: boolean; canDelete: boolean };
}

export interface FeedbackFormOption {
  id: string;
  name: string;
  /** Pre-selected on a new job. */
  isDefault: boolean;
}

export interface SaveFeedbackQuestion {
  text: string;
  type: QuestionType;
  required: boolean;
  minPicks?: number | null;
  maxPicks?: number | null;
  choices: string[];
}

export interface SaveFeedbackForm {
  name: string;
  remarksLabel: string;
  questions: SaveFeedbackQuestion[];
}

const BASE = '/hiring/candidate-feedback/forms';

export const candidateFeedbackApi = {
  /** Every form, archived ones too, by name. */
  forms: () => api<{ forms: FeedbackFormSummary[] }>('GET', BASE),
  /** Forms a job can pick (not archived), by name: the job form's select. */
  options: () => api<{ forms: FeedbackFormOption[] }>('GET', `${BASE}/options`),
  form: (id: string) => api<FeedbackForm>('GET', `${BASE}/${id}`),
  /** An older version, to read the answers given to it. */
  version: (id: string, version: number) => api<FeedbackVersion>('GET', `${BASE}/${id}/versions/${version}`),
  /** Version 1. */
  create: (body: SaveFeedbackForm & { isDefault?: boolean }) => api<FeedbackForm>('POST', BASE, body),
  /** The whole form again: the next version. */
  save: (id: string, body: SaveFeedbackForm & { updatedAt: string }) => api<FeedbackForm>('PUT', `${BASE}/${id}`, body),
  makeDefault: (id: string, updatedAt: string) => api<FeedbackForm>('POST', `${BASE}/${id}/default`, { updatedAt }),
  archive: (id: string, updatedAt: string) => api<FeedbackForm>('POST', `${BASE}/${id}/archive`, { updatedAt }),
  restore: (id: string, updatedAt: string) => api<FeedbackForm>('POST', `${BASE}/${id}/restore`, { updatedAt }),
  /** Only a form nothing used and not the default (409 candidate_feedback_form.in_use: archive it instead). */
  remove: (id: string) => api<void>('DELETE', `${BASE}/${id}`),
};

/* ---------------------------------------------------------------- requests (F3; backend B3/B4, BR-HIR-060…064) */

/** OPEN until the candidate answers (ANSWERED), HR stops asking (SKIPPED) or the candidate's data is removed (CLOSED). */
export type FeedbackRequestStatus = 'OPEN' | 'ANSWERED' | 'SKIPPED' | 'CLOSED';
/** The status, with an OPEN request past its link's last day shown as EXPIRED. */
export type FeedbackRequestState = 'WAITING' | 'EXPIRED' | 'ANSWERED' | 'SKIPPED' | 'CLOSED';

export const FEEDBACK_STATE_LABEL: Record<FeedbackRequestState, string> = {
  WAITING: 'Waiting for the candidate',
  EXPIRED: 'Link expired',
  ANSWERED: 'Answered',
  SKIPPED: 'Not asked',
  CLOSED: 'Closed',
};

export interface FeedbackRequest {
  id: string;
  status: FeedbackRequestStatus;
  state: FeedbackRequestState;
  /** `date` is the local day at the location. */
  interview: { id: string; round: 'SCREENING_CALL' | 'TECHNICAL' | 'HR' | 'FINAL'; date: string; startsAt: string };
  /** "Removed candidate" once their data is removed. */
  candidate: { id: string; name: string };
  applicationId: string;
  job: { id: string; code: string; title: string };
  /** `version`: the version the candidate was asked. */
  form: { id: string; name: string; version: number };
  linkIssuedAt: string;
  /** While OPEN: the link's last day (YYYY-MM-DD). */
  linkLastDay: string | null;
  resendCount: number;
  openedAt: string | null;
  submittedAt: string | null;
  skippedAt: string | null;
  skippedBy: PersonRef | null;
  /** The remarks were blanked after 12 months. */
  remarksCleared: boolean;
  /** Full hiring access only (left out otherwise). */
  answers?: { questionId: string; choiceIds: string[] }[];
  remarks?: string | null;
  viewer: { canResend: boolean; canSkip: boolean; canSeeAnswers: boolean };
  /** Only on resend: the new link, shown once. */
  linkUrl?: string;
  /** Only on resend: the feedback request email it made (a DRAFT while the rule is Ask; null when off). */
  mail?: StageMail | null;
}

export interface AskedQuestionText {
  id: string;
  text: string;
  type: QuestionType;
  required: boolean;
  minPicks: number | null;
  maxPicks: number | null;
  choices: { id: string; text: string }[];
}

export interface FeedbackRequestDetail extends FeedbackRequest {
  /** The questions of the version asked, to read the answers against. */
  questions: AskedQuestionText[];
  remarksBox: { label: string; maxLength: number };
}

/** On completing an interview: the request it made, with the link once (null when the job asks none). */
export interface CompletedFeedbackRequest {
  id: string;
  status: FeedbackRequestStatus;
  linkUrl: string;
  linkLastDay: string;
}

const REQUESTS = '/hiring/candidate-feedback/requests';

export const feedbackRequestsApi = {
  /** Candidates → View, scoped to your jobs. */
  list: (q: { candidateId?: string; applicationId?: string; interviewId?: string; jobId?: string }) => api<{ items: FeedbackRequest[] }>('GET', REQUESTS, undefined, q),
  get: (id: string) => api<FeedbackRequestDetail>('GET', `${REQUESTS}/${id}`),
  /** Interviews → Edit: a new link (the old one stops), until 30 days after the interview. */
  resend: (id: string) => api<FeedbackRequestDetail>('POST', `${REQUESTS}/${id}/resend`),
  /** Interviews → Edit: stop asking; the link stops working. */
  skip: (id: string) => api<FeedbackRequestDetail>('POST', `${REQUESTS}/${id}/skip`),
};

/* ---------------------------------------------------------------- results (F4; backend B5, BR-HIR-063/066) */

/** Anonymous: no names, never the remarks. Counts are per form version; while a version has fewer than 3 answers its
    counts are null (`shown` false) — small numbers identify people. */
export interface FeedbackSummary {
  requests: number;
  /** Still OPEN (waiting or expired). */
  open: number;
  answered: number;
  skipped: number;
  /** Closed when the candidate's data was removed. */
  closed: number;
  /** Answered ÷ (requests − skipped), a whole percent; null when nothing is left to answer. */
  responseRate: number | null;
  /** Per form version asked, newest first. */
  versions: {
    form: { id: string; name: string };
    versionId: string;
    version: number;
    answered: number;
    shown: boolean;
    questions: {
      id: string;
      position: number;
      text: string;
      type: QuestionType;
      /** Answers that answered it; null while hidden. */
      answered: number | null;
      choices: { id: string; text: string; count: number | null }[];
    }[];
  }[];
}

export interface FeedbackResultsQuery {
  jobId?: string;
  locationId?: string;
  recruiterId?: string;
  formId?: string;
  /** YYYY-MM-DD, interview days in the location's calendar. */
  from?: string;
  to?: string;
}

export const feedbackResultsApi = {
  /** Hiring reports + full hiring access (403 otherwise). */
  summary: (q: FeedbackResultsQuery) => api<FeedbackSummary>('GET', '/hiring/candidate-feedback/summary', undefined, { ...q }),
  /** Jobs → View: full access, or the job's recruiter or hiring manager (404 otherwise). */
  job: (jobId: string) => api<FeedbackSummary>('GET', `/hiring/jobs/${jobId}/candidate-feedback`),
  /** The CSV: one anonymous row per answered request. Audited; at most 10 a minute (429). */
  export: (q: FeedbackResultsQuery) => apiText('/hiring/candidate-feedback/export', { ...q }),
};
