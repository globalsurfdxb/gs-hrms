import { ApiError } from '@/lib/api';
import type { EducationRow, EmergencyContact, ExperienceRow, FamilyRow } from '@/lib/onboardingApi';

/* The joiner's joining form, from the backend (/api/public/joining-form, onboarding O2). No sign-in: the token from
   /onboarding/form/<token> goes in the X-Joining-Token header, never in an API URL (so it stays out of server and proxy
   logs). Every invalid, replaced, stopped or closed link is the same 404 joining_form.invalid. Secrets (passport,
   Emirates ID, Aadhaar, PAN, account number, UAN) never come back, not even masked: `saved` says which hold a value.
   Saves are lenient; the rules are checked at submit (400 joining_form.incomplete). The joiner's papers (BR-ONB-025)
   go straight into the onboarding's document slots: PDF, PNG or JPG up to 10 MB, never downloaded from the link. */

export interface JoinerPersonal {
  firstName?: string;
  middleName?: string;
  lastName?: string;
  personalMobile?: string;
  personalEmail?: string;
  dob?: string;
  nationality?: string;
  nationalityOther?: string;
  gender?: string;
  maritalStatus?: string;
  bloodGroup?: string;
  currentAddress?: string;
  permanentAddress?: string;
}

export interface JoinerIdentity {
  passportName?: string;
  passportNumber?: string;
  passportExpiry?: string;
  emiratesId?: string;
  aadhaarName?: string;
  aadhaar?: string;
  panName?: string;
  pan?: string;
}

export interface JoinerBank {
  bankName?: string;
  accountName?: string;
  accountNumber?: string;
  branchCode?: string;
  branchName?: string;
  pfEnrolled?: string;
  uan?: string;
  uanMobile?: string;
}

export const JOINER_SECRETS = ['passportNumber', 'emiratesId', 'aadhaar', 'pan', 'accountNumber', 'uan'] as const;
export type JoinerSecret = (typeof JOINER_SECRETS)[number];

export interface JoinerAnswers {
  personal: JoinerPersonal;
  /** Without the secrets. */
  identity: JoinerIdentity;
  /** Without the secrets. */
  bank: JoinerBank;
  emergency: EmergencyContact[];
  education: EducationRow[];
  /** `from` / `to`: a calendar day (YYYY-MM-DD) or "". */
  experience: ExperienceRow[];
  family: FamilyRow[];
  declared: boolean;
}

/** One of the onboarding's document slots the joiner may fill. */
export interface JoinerDocumentSlot {
  /** e.g. passport-front, aadhaar-back, passport-photo — the key in /documents/:slot. */
  slot: string;
  label: string;
  /** Needed before the form can be sent (only the passport size photo). */
  required: boolean;
  /** PNG or JPG only (photos). */
  imageOnly: boolean;
  /** UPLOADED: the joiner's own file (replace or remove until submit). RECEIVED: the HR team already has it. */
  state: 'EMPTY' | 'UPLOADED' | 'RECEIVED';
  /** Only when UPLOADED. */
  file: { fileName: string; contentType: string; sizeBytes: number; uploadedAt: string } | null;
}

export interface JoiningFormPage {
  /** SUBMITTED: no answers — show the thank-you page. */
  status: 'OPEN' | 'SUBMITTED';
  name: string;
  company: string | null;
  jobTitle: string | null;
  joiningDate: string | null;
  dueDate: string;
  location: { name: string; template: 'UAE' | 'INDIA'; phoneCode: string; phoneDigits: number };
  answers: JoinerAnswers;
  /** Which secrets hold a saved value. */
  saved: Record<JoinerSecret, boolean>;
  /** The papers the joiner may attach, in the onboarding list's order; empty once submitted (absent from a backend before BR-ONB-025). */
  documents?: JoinerDocumentSlot[];
  submittedAt: string | null;
}

/** A save: each section sent replaces the saved one; a secret left out keeps its value, "" clears it. */
export type JoinerSave = Partial<JoinerAnswers>;

/** One reason a submit was refused. `field` is a path such as `personal.dob`, `bank.accountNumber` or
    `emergency.0.mobile` (row indexes count the rows as sent). */
export interface JoinerProblem {
  field: string;
  message: string;
}

/** The problems of a 400 joining_form.incomplete, or null for any other error. */
export function joinerProblems(e: unknown): JoinerProblem[] | null {
  if (!(e instanceof ApiError) || e.code !== 'joining_form.incomplete') return null;
  const p = e.details?.problems;
  return Array.isArray(p) ? (p as JoinerProblem[]) : [];
}

async function call(token: string, method: 'GET' | 'PUT' | 'POST' | 'DELETE', path: string, body?: unknown): Promise<Response> {
  let res: Response;
  // A file goes as multipart (the browser sets the boundary); anything else as JSON.
  const form = body instanceof FormData;
  try {
    res = await fetch(`/api/public/joining-form${path}`, {
      method,
      credentials: 'omit',
      cache: 'no-store',
      referrerPolicy: 'no-referrer',
      headers: { 'X-Joining-Token': token, ...(body === undefined || form ? {} : { 'Content-Type': 'application/json' }) },
      body: body === undefined ? undefined : form ? body : JSON.stringify(body),
    });
  } catch {
    throw new ApiError(0, 'network.unreachable', 'We could not reach the server. Check your connection and try again.');
  }
  if (!res.ok) {
    const e = ((await res.json().catch(() => undefined)) ?? {}) as { code?: string; message?: string; details?: Record<string, unknown>; requestId?: string };
    throw new ApiError(res.status, e.code ?? (res.status === 429 ? 'rate_limited' : 'server.error'), e.message ?? 'Something went wrong. Please try again.', e.details, e.requestId);
  }
  return res;
}

export const publicJoiningFormApi = {
  /** The form and the answers saved so far. The first open marks it opened for HR. */
  open: async (token: string) => (await call(token, 'GET', '')).json() as Promise<JoiningFormPage>,
  /** Rate limit 40 a minute: save after a pause, not on every key. 409 joining_form.submitted once submitted. */
  save: async (token: string, body: JoinerSave) => {
    await call(token, 'PUT', '', body);
  },
  /** Saves the sections sent (kept even when refused), then checks every answer: 400 joining_form.incomplete. */
  submit: async (token: string, body: JoinerSave) => {
    await call(token, 'POST', '/submit', body);
  },
  /** Into one of the joiner's slots, replacing their own earlier file: PDF, PNG or JPG up to 10 MB (photos PNG or JPG).
      409 joining_form.document_received when the HR team already has it; rate limit 20 a minute. */
  uploadDocument: async (token: string, slot: string, file: File) => {
    const body = new FormData();
    body.append('file', file);
    return ((await call(token, 'POST', `/documents/${encodeURIComponent(slot)}`, body)).json() as Promise<{ documents: JoinerDocumentSlot[] }>);
  },
  /** A file the joiner attached; 404 document.not_found when the slot is empty. */
  removeDocument: async (token: string, slot: string) =>
    (await call(token, 'DELETE', `/documents/${encodeURIComponent(slot)}`)).json() as Promise<{ documents: JoinerDocumentSlot[] }>,
};
