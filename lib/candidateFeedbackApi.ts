import { api } from '@/lib/api';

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
