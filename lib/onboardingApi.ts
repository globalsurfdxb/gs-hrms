import { ApiError, api, apiBlob, saveBlob } from '@/lib/api';

/* The backend onboarding cases (GET/POST/PATCH/DELETE /api/onboarding, Onboarding → View/Add/Edit/Delete, every
   location). A case holds the wizard's answers by step as a draft; saves are lenient and every rule is checked at
   submit (400 onboarding.incomplete with the problems placed on wizard steps). Secrets (passport, Emirates ID,
   Aadhaar, PAN, account number, UAN, document details) come back masked: a secret left out of a save keeps its value.
   Identity and bank need Identity & bank (null without View), salary needs Salary. A submitted case is approved or
   sent back by someone else with Onboarding → Edit (BR-ONB-014: not who submitted it; approving, also not anyone who
   saved it). Local development only — see API_ENABLED. */

export type OnboardingStatus = 'DRAFT' | 'PENDING_APPROVAL' | 'SENT_BACK' | 'APPROVED' | 'DISCARDED';

export const ONBOARDING_STATUS_LABEL: Record<OnboardingStatus, string> = {
  DRAFT: 'In progress',
  PENDING_APPROVAL: 'Awaiting approval',
  SENT_BACK: 'Sent back',
  APPROVED: 'Approved',
  DISCARDED: 'Discarded',
};

interface Person {
  id: string;
  employeeCode: string;
  name: string;
}

export interface OnboardingRow {
  id: string;
  /** ONB-0001 */
  code: string;
  status: OnboardingStatus;
  /** The furthest wizard step reached, 1–10. */
  step: number;
  progress: number;
  name: string;
  locationId: string;
  /** YYYY-MM-DD */
  joiningDate: string | null;
  /** null = started by hand. */
  offer: { id: string; code: string } | null;
  createdBy: Person;
  updatedAt: string;
}

export interface OnboardingSummary {
  inProgress: number;
  awaitingApproval: number;
  startingIn30Days: number;
  averageProgress: number | null;
}

export interface ReadyOffer {
  offerId: string;
  code: string;
  candidateName: string;
  jobTitle: string;
  locationId: string;
  joiningDate: string;
}

export interface MoneyLine {
  label: string;
  /** Monthly; a decimal as a string, at most 2 places. */
  amount: string;
}

export interface Personal {
  fullName?: string;
  firstName?: string;
  middleName?: string;
  lastName?: string;
  /** Local digits, without the location's phone code. */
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

export interface Employment {
  companyId?: string;
  departmentId?: string;
  designationId?: string;
  /** The reporting manager's employee id. */
  managerId?: string;
  employmentType?: string;
  /** The system role requested for the joiner; applied only on approval. */
  roleId?: string;
  workEmail?: string;
  joiningDate?: string;
  seating?: string;
  workPhone?: string;
  extension?: string;
}

export interface Identity {
  passportName?: string;
  passportNumber?: string;
  passportExpiry?: string;
  emiratesId?: string;
  emiratesIdExpiry?: string;
  visaExpiry?: string;
  labourCardIssue?: string;
  labourCardExpiry?: string;
  aadhaarName?: string;
  aadhaar?: string;
  panName?: string;
  pan?: string;
}

export interface Bank {
  paymentMode?: string;
  bankName?: string;
  accountName?: string;
  accountNumber?: string;
  branchCode?: string;
  branchName?: string;
  pfEnrolled?: string;
  uan?: string;
  uanMobile?: string;
  pfMemberId?: string;
  epsEligibility?: string;
}

/** Secrets: masked when read; left out of a save they keep their value. */
export const IDENTITY_SECRETS = ['passportNumber', 'emiratesId', 'aadhaar', 'pan'] as const;
export const BANK_SECRETS = ['accountNumber', 'uan'] as const;

export interface EmergencyContact {
  group: string;
  name: string;
  relationship: string;
  mobile: string;
}

export interface ExperienceRow {
  company: string;
  title: string;
  location: string;
  from: string;
  to: string;
  mode: string;
}

export interface EducationRow {
  qualification: string;
  institution: string;
  course: string;
  field: string;
  startYear: string;
  endYear: string;
}

export interface FamilyRow {
  name: string;
  relationship: string;
  occupation: string;
  dob: string;
}

export interface SalaryPreview {
  /** The employee's statutory deductions (saved at submit). */
  deductions: MoneyLine[];
  /** Display-only figures (India: gross, wages, epfEmployer, eps, edli, admin, esiEmployer, gratuity, monthlyCtc …;
      UAE: total, iloe, pensionEmployee, pensionEmployer, gratuityFirstFive, gratuityAfterFive, netPay). */
  figures: Record<string, number>;
  netPay: number;
}

export interface Salary {
  earnings: MoneyLine[];
  deductions: MoneyLine[];
  pfFullWage: boolean;
  /** Offer lines the prefill could not map to a salary line here. */
  unmapped: MoneyLine[];
  preview: SalaryPreview;
}

/** One document slot of the location's list (O3): one file each. */
export interface DocumentSlot {
  /** Used in the document routes, e.g. passport-front. */
  slot: string;
  /** The document's name in the list (the key of expiries and details). */
  document: string;
  label: string;
  required: boolean;
  /** Also needs Identity & bank or Salary (View to download, Edit to change). */
  needs: 'identityBank' | 'salary' | null;
  /** PNG or JPG only (photos). */
  imageOnly: boolean;
  uploaded: boolean;
  /** null when empty, or when you may not download it. */
  file: { fileName: string; contentType: string; sizeBytes: number; uploadedAt: string } | null;
  canDownload: boolean;
  canChange: boolean;
}

/** A file the candidate sent before the offer letter (hiring step 5a-ii), for a case started from an offer. */
export interface PreOfferFile {
  fileId: string;
  fileName: string;
  contentType: string;
  sizeBytes: number;
  uploadedAt: string;
  /** The slot it fills, if any. */
  usedIn: string | null;
  /** May go into an empty slot (verified, unused, case open, permissions). */
  canUse: boolean;
}

export interface PreOfferDocuments {
  items: { key: string; label: string; verified: boolean; needs: 'identityBank' | 'salary' | null; fileCount: number; files: PreOfferFile[] }[];
  referral: { name: string; designation: string; phone: string; verified: boolean } | null;
}

/** What every document-file route returns. */
export interface DocumentSlots {
  slots: DocumentSlot[];
  /** D10: a warning only — submit is never refused for a missing document. */
  required: { total: number; uploaded: number; missing: string[] };
  /** null for a case started by hand, or when nothing was collected before the offer. */
  preOffer: PreOfferDocuments | null;
}

export interface Documents extends DocumentSlots {
  /** Document → expiry date (YYYY-MM-DD). */
  expiries: Record<string, string>;
  /** Document → typed details, masked; null without Identity & bank → View. */
  details: Record<string, string> | null;
  notifyEmployee: boolean;
  reminderDays: number[];
  reminderTo: string[];
}

/** One entry of a case's history. Every save is one `saved` entry (note: "Steps: personal, employment · Step 2 of 10"). */
export interface OnboardingEvent {
  id: string;
  at: string;
  by: string;
  action: string;
  note: string | null;
}

export interface OnboardingViewer {
  editIdentityBank: boolean;
  editSalary: boolean;
  /** Onboarding → Edit, and the case is DRAFT or SENT_BACK. */
  edit: boolean;
  discard: boolean;
  submit: boolean;
  resubmit: boolean;
  decide: boolean;
  approve: boolean;
}

export interface OnboardingCase extends OnboardingRow {
  location: { id: string; name: string; template: 'UAE' | 'INDIA'; currency: string; phoneCode: string; phoneDigits: number };
  employeeId: string | null;
  employee: { id: string; employeeCode: string; status: 'ONBOARDING' | 'ACTIVE' | 'OFFBOARDING' | 'INACTIVE' } | null;
  /** null = Employee. */
  requestedRole: { id: string; name: string } | null;
  submittedBy: Person | null;
  submittedAt: string | null;
  decidedBy: Person | null;
  decidedAt: string | null;
  decisionNote: string | null;
  personal: Personal;
  employment: Employment;
  identity: Identity | null;
  emergency: EmergencyContact[];
  experience: { totalExperience: string; rows: ExperienceRow[] };
  education: EducationRow[];
  family: FamilyRow[];
  bank: Bank | null;
  salary: Salary | null;
  documents: Documents;
  assets: { flags: string[] };
  /** Oldest first. `action`: started, saved, submitted, resubmitted, approved, sent_back, discarded. */
  history: OnboardingEvent[];
  viewer: OnboardingViewer;
  createdAt: string;
}

/** A save: the version read, and each section to replace. */
export interface OnboardingSave {
  updatedAt: string;
  /** The step reached, 1–10 (never goes back). */
  step?: number;
  /** A new work location (cases started by hand only) clears what depends on it. */
  locationId?: string;
  personal?: Personal;
  employment?: Employment;
  identity?: Identity;
  emergency?: EmergencyContact[];
  experience?: { totalExperience: string; rows: ExperienceRow[] };
  education?: EducationRow[];
  family?: FamilyRow[];
  bank?: Bank;
  salary?: { earnings: MoneyLine[]; deductions: MoneyLine[]; pfFullWage: boolean };
  documents?: { expiries: Record<string, string>; details: Record<string, string>; notifyEmployee: boolean; reminderDays: number[]; reminderTo: string[] };
  assets?: { flags: string[] };
}

/** One reason a submit was refused, on the wizard step (1–10) that fixes it. `field` is a path in the draft, such as
    `personal.dob`, `identity.pan` or `emergency.0.mobile` (list indexes count the filled-in rows that were sent). */
export interface SubmitProblem {
  step: number;
  field: string;
  message: string;
}

/** The problems of a 400 onboarding.incomplete, or null for any other error. */
export function submitProblems(e: unknown): SubmitProblem[] | null {
  if (!(e instanceof ApiError) || e.code !== 'onboarding.incomplete') return null;
  const p = e.details?.problems;
  return Array.isArray(p) ? (p as SubmitProblem[]) : [];
}

/** A money amount the server takes: up to 12 digits, at most 2 decimals. */
export const AMOUNT_RE = /^\d{1,12}(\.\d{1,2})?$/;

export const onboardingApi = {
  list: (q: { status?: OnboardingStatus; locationId?: string; q?: string; page?: number; pageSize?: number }) =>
    api<{ items: OnboardingRow[]; total: number; page: number; pageSize: number }>('GET', '/onboarding', undefined, q),
  summary: () => api<OnboardingSummary>('GET', '/onboarding/summary'),
  /** Needs Onboarding → Add, Offers → View and full hiring access (403 onboarding.offers_required). */
  readyOffers: () => api<{ items: ReadyOffer[] }>('GET', '/onboarding/ready-offers'),
  /** From an accepted offer (prefilled; 409 onboarding.exists with details.onboardingId when one is open), or by
      hand with a work location and a name. */
  start: (body: { offerId: string } | { locationId: string; name: string }) => api<OnboardingCase>('POST', '/onboarding', body),
  get: (id: string) => api<OnboardingCase>('GET', `/onboarding/${id}`),
  /** 409 onboarding.changed when someone else saved since `updatedAt`; 409 onboarding.not_editable after submit. */
  save: (id: string, body: OnboardingSave) => api<OnboardingCase>('PATCH', `/onboarding/${id}`, body),
  /** Needs Salary → View. Nothing is saved. */
  salaryPreview: (id: string, body: { earnings: MoneyLine[]; deductions: MoneyLine[]; pfFullWage: boolean }) =>
    api<SalaryPreview>('POST', `/onboarding/${id}/salary-preview`, body),
  /** Creates the employee (status Onboarding) and sends the case for approval. */
  submit: (id: string, updatedAt: string) => api<OnboardingCase>('POST', `/onboarding/${id}/submit`, { updatedAt }),
  /** A sent-back case, corrected: replaces the employee's record and sends it for approval again. */
  resubmit: (id: string, updatedAt: string) => api<OnboardingCase>('POST', `/onboarding/${id}/resubmit`, { updatedAt }),
  /** PENDING_APPROVAL → APPROVED: the employee becomes Active with the requested role (viewer.approve). 403
      onboarding.own_submission / own_changes / privileged_role, role.assign_exceeds_own; 409 changed / not_pending. */
  approve: (id: string, updatedAt: string, note?: string) => api<OnboardingCase>('POST', `/onboarding/${id}/approve`, { updatedAt, ...(note ? { note } : {}) }),
  /** PENDING_APPROVAL → SENT_BACK with a note (required, up to 500 characters; viewer.decide). The employee stays
      Onboarding until the corrected case is approved. */
  sendBack: (id: string, updatedAt: string, note: string) => api<OnboardingCase>('POST', `/onboarding/${id}/send-back`, { updatedAt, note }),
  /** A DRAFT only; the case stays in the history with its answers wiped. */
  discard: (id: string, updatedAt: string) => api<void>('DELETE', `/onboarding/${id}`, undefined, { updatedAt }),
};

/* Document files (O3): one file per slot, streamed through the API. Uploading or removing does not change the case's
   updatedAt, so it never conflicts with saving the wizard; it counts as editing the case for who may approve it. */
export const onboardingDocsApi = {
  /** PDF, PNG, JPG, DOC or DOCX up to 10 MB (photos PNG / JPG). 409 onboarding.document_exists when the slot is taken. */
  upload: (id: string, slot: string, file: File) => {
    const form = new FormData();
    form.append('file', file);
    return api<DocumentSlots>('POST', `/onboarding/${id}/documents/${encodeURIComponent(slot)}`, form);
  },
  download: async (id: string, s: DocumentSlot) => {
    const { blob, filename } = await apiBlob(`/onboarding/${id}/documents/${encodeURIComponent(s.slot)}`);
    saveBlob(blob, filename ?? s.file?.fileName ?? s.slot);
  },
  /** Deletes the file — except a pre-offer file, which is only unlinked (hiring keeps it). */
  remove: (id: string, slot: string) => api<DocumentSlots>('DELETE', `/onboarding/${id}/documents/${encodeURIComponent(slot)}`),
  /** Puts a verified pre-offer file into an empty slot: linked, not copied. */
  usePreOffer: (id: string, slot: string, fileId: string) => api<DocumentSlots>('POST', `/onboarding/${id}/documents/${encodeURIComponent(slot)}/pre-offer`, { fileId }),
};
