import { api, apiBlob, saveBlob } from '@/lib/api';
import type { Money, ServerExit, ServerStage } from '@/lib/candidatesApi';
import type { StageMail } from '@/lib/mailApi';
import type { OfferStatus } from '@/lib/hiringTypes';
import type { PersonRef, Ref } from '@/lib/requisitionsApi';

/* Offers and pre-offer documents from the backend (/api/hiring/offers, /api/hiring/applications/:id/offer,
   /api/hiring/applications/:id/documents). Scoped like the rest of hiring: without full access only offers on your own
   jobs (BR-HIR-022); another one is "not found". Salary (total, lines, the letter, the PDF) only comes with salary
   access — the fields are left out, not empty. Local development only — see API_ENABLED. */

/** EXPIRED (BR-HIR-050): set by the system the day after the expiry date when the candidate has not answered. It is
    still out with the candidate for HR — record a late answer, withdraw the link, or extend it (BR-HIR-052: re-issued with a new date and link); send itself refuses it. */
export type ServerOfferStatus = 'DRAFT' | 'SENT' | 'EXPIRED' | 'ACCEPTED' | 'DECLINED';

export const OFFER_STATUS_OF: Record<ServerOfferStatus, OfferStatus> = { DRAFT: 'Draft', SENT: 'Sent', EXPIRED: 'Expired', ACCEPTED: 'Accepted', DECLINED: 'Declined' };

/** SENT or EXPIRED: the offer is out with the candidate (blocks taking them out of the pipeline). */
export const isOut = (s: ServerOfferStatus) => s === 'SENT' || s === 'EXPIRED';

/** The buttons an offer allows, by its status and the caller's Offers → Edit. */
export type OfferAction = 'PREPARE_LETTER' | 'SEND' | 'WITHDRAW_LINK' | 'RECORD_RESPONSE' | 'WITHDRAW_ACCEPTANCE' | 'EXTEND';

export interface ServerOffer {
  id: string;
  code: string;
  status: ServerOfferStatus;
  candidate: Ref;
  job: { id: string; code: string; title: string };
  application: { id: string; stage: ServerStage; exit: ServerExit | null };
  /** The issuing company. */
  company: Ref;
  /** `id` is the location id, e.g. Dubai. */
  location: Ref;
  currency: string;
  /** UAE amounts are per month, India per year (CTC). */
  payPeriod: 'MONTH' | 'YEAR';
  /** Only with salary access. */
  total?: Money;
  /** Above the requisition's maximum budget. Only with salary access. */
  overBudget?: boolean;
  /** YYYY-MM-DD */
  joiningDate: string;
  probationMonths: number;
  /** YYYY-MM-DD */
  expiryDate: string;
  /** The expiry date has passed in the location's timezone. */
  expired: boolean;
  letterPrepared: boolean;
  letterAt: string | null;
  sentAt: string | null;
  sentBy: PersonRef | null;
  /** The candidate's link: issued on send, cleared on withdraw. */
  link: { active: boolean; issuedAt: string | null; viewedAt: string | null; downloadedAt: string | null };
  /** The e-signature when the candidate accepted on the link. */
  signed: { name: string; at: string } | null;
  respondedAt: string | null;
  /** LINK = the candidate; HR = recorded by HR. */
  respondedVia: 'LINK' | 'HR' | null;
  responseNote: string | null;
  declineReason: string | null;
  /** Set once onboarding creates the employee. */
  employeeId: string | null;
  /** The employee onboarding created from this offer (BR-HIR-018), for the "Employee record" link. */
  employee: PersonRef | null;
  createdBy: PersonRef;
  createdAt: string;
  updatedAt: string;
  viewer: { actions: OfferAction[]; canSeeSalary: boolean };
}

/** Monthly India breakup (BR-HIR-016), decimals as strings. */
export interface IndiaBreakup {
  basic: string;
  hra: string;
  other: string;
  gross: string;
  epf: string;
  professionalTax: string;
  takeHome: string;
  employerPf: string;
  ctcExGratuity: string;
  gratuity: string;
  ctc: string;
}

export interface ServerOfferDetail extends ServerOffer {
  /** In order; only with salary access. */
  lines?: { label: string; amount: string }[];
  /** The prepared letter body (no letterhead); null before it is prepared or without salary access. */
  letterHtml: string | null;
  /** BUILT_IN:<country> or TEMPLATE:<version id>. */
  letterTemplate: string | null;
  /** HR changed the merged letter for this candidate. */
  letterEdited: boolean;
  letterSignatory: { name: string; title: string } | null;
  /** Oldest first. */
  events: { id: string; at: string; by: string; text: string }[];
  indiaBreakup?: IndiaBreakup;
}

/** Send / send again: the offer and the candidate's link, shown this once. */
export interface ServerOfferSent extends ServerOfferDetail {
  linkUrl: string;
  /** The "Offer sent" email: a DRAFT to send or skip, one already on its way, or null when that email is off. */
  mail: StageMail | null;
}

export interface OfferSummary {
  total: number;
  /** Awaiting reply. */
  sent: number;
  /** Expired with no answer, still to be closed by HR (record a late answer or withdraw the link). */
  expired: number;
  accepted: number;
  /** Accepted, no employee yet. */
  acceptedNotOnboarded: number;
  /** Candidates at the Offer stage without an offer. */
  waitingForOffer: number;
}

export type OfferListQuery = {
  status?: ServerOfferStatus;
  locationId?: string;
  jobId?: string;
  applicationId?: string;
  /** Candidate name or offer code. */
  q?: string;
  page: number;
  /** At most 100. */
  pageSize: number;
};

export interface CreateOfferBody {
  /** The first is Basic, above zero. Amounts like "9000" or "9000.50". */
  lines: { label: string; amount: string }[];
  joiningDate: string;
  probationMonths: number;
  expiryDate: string;
}

export const PROBATION_MONTHS = [0, 1, 2, 3, 6] as const;

/** Common reasons, as the frontend's backed-out dialog. */
export const BACK_OUT_REASONS = ['Accepted another offer', 'Changed their mind', 'Counter-offer from current employer', 'Personal or family reasons', 'Could not agree on joining date', 'Other'];

/** Which template made the letter, in words. */
export function letterSource(t: string | null): string {
  if (!t) return '—';
  if (t.startsWith('BUILT_IN:')) return `Built-in ${t.slice(9) === 'INDIA' ? 'India' : 'UAE'} letter`;
  return 'Letter template (Operations → Offer letter)';
}

export const offersApi = {
  /** Newest first, one page. */
  list: (query: OfferListQuery) => api<{ items: ServerOffer[]; total: number; page: number; pageSize: number }>('GET', '/hiring/offers', undefined, query),
  /** The Offers page tiles for a location. */
  summary: (locationId: string) => api<OfferSummary>('GET', '/hiring/offers/summary', undefined, { locationId }),
  /** 404 when it does not exist or is not yours to see. A view with salary is audited. */
  get: (id: string) => api<ServerOfferDetail>('GET', `/hiring/offers/${id}`),
  /** The application's offer (one per application), or null. */
  forApplication: async (applicationId: string) => (await api<{ items: ServerOffer[] }>('GET', '/hiring/offers', undefined, { applicationId, page: 1, pageSize: 1 })).items[0] ?? null,
  /** A DRAFT offer. 409 offer.documents_not_cleared / offer.exists / offer.wrong_stage / offer.job_closed. */
  create: (applicationId: string, body: CreateOfferBody) => api<ServerOfferDetail>('POST', `/hiring/applications/${applicationId}/offer`, body),
  /** From the template (optionally another company of the location), or HR's own wording (`html`). DRAFT only. */
  prepareLetter: (id: string, body: { companyId?: string; html?: string } = {}) => api<ServerOfferDetail>('POST', `/hiring/offers/${id}/letter`, body),
  /** Saves the letter (with the e-signature once signed) as a PDF. Needs salary access; audited. */
  async downloadLetter(id: string, fallbackName: string) {
    const { blob, filename } = await apiBlob(`/hiring/offers/${id}/letter.pdf`);
    saveBlob(blob, filename ?? fallbackName);
  },
  /** DRAFT → SENT, or send again (a new link; the earlier one stops working). */
  send: (id: string) => api<ServerOfferSent>('POST', `/hiring/offers/${id}/send`),
  /** BR-HIR-052: a new expiry date for a SENT or EXPIRED offer. Re-issues it: the letter is prepared again with the
      date, sent with a new link (the earlier one stops working) and the Offer sent email is made again. */
  /** replaceEditedLetter: HR agreed to replace a hand-edited letter with the template (BR-HIR-052). */
  extend: (id: string, expiryDate: string, replaceEditedLetter = false) =>
    api<ServerOfferSent>('POST', `/hiring/offers/${id}/extend`, replaceEditedLetter ? { expiryDate, replaceEditedLetter } : { expiryDate }),
  /** SENT → DRAFT; the candidate's link stops working. */
  withdrawLink: (id: string) => api<ServerOfferDetail>('POST', `/hiring/offers/${id}/withdraw-link`),
  /** HR records the candidate's answer on a SENT offer. Accepting hires; declining withdraws the candidate. */
  respond: (id: string, body: { decision: 'ACCEPTED' | 'DECLINED'; reason?: string; note?: string }) => api<ServerOfferDetail>('POST', `/hiring/offers/${id}/response`, body),
  /** The candidate backed out after accepting: DECLINED, position open again. */
  withdrawAcceptance: (id: string, reason: string) => api<ServerOfferDetail>('POST', `/hiring/offers/${id}/withdraw-acceptance`, { reason }),
};

/* ---------------------------------------------------------------------- pre-offer documents */

export type DocRequestStatus = 'REQUESTED' | 'OPENED' | 'SUBMITTED' | 'NEEDS_CHANGES' | 'VERIFIED' | 'DECLINED' | 'WAIVED';

export interface DocChecklistItem {
  key: string;
  label: string;
  hint: string;
  required: boolean;
}

export type DocItemStatus = 'PENDING' | 'RECEIVED' | 'VERIFIED' | 'REJECTED';

/** A file the candidate attached to an item. HR downloads it through the API (documentsApi.download). */
export interface DocFile {
  id: string;
  name: string;
  sizeBytes: number;
  contentType: string;
  uploadedAt: string;
}

export interface DocVerified {
  by: PersonRef;
  at: string;
}

export interface DocItem extends DocChecklistItem {
  status: DocItemStatus;
  /** Why it was sent back, shown to the candidate. */
  note: string | null;
  files: DocFile[];
  verified: DocVerified | null;
}

export interface ApplicationDocuments {
  applicationId: string;
  request: {
    id: string;
    status: DocRequestStatus;
    /** YYYY-MM-DD, shown to the candidate. */
    dueDate: string;
    sentAt: string;
    sentBy: PersonRef;
    waived: { reason: string; by: PersonRef; at: string } | null;
    /** The candidate's link works (only its hash is kept: the link itself is shown once, as `linkUrl`). */
    linkActive: boolean;
    linkIssuedAt: string | null;
    /** L1: the last day the current link works (14 days from issue, never before the send-by day); null without one. */
    linkLastDay: string | null;
    /** L1: the current link passed its last day: request again for a new one. */
    linkExpired: boolean;
    openedAt: string | null;
    submittedAt: string | null;
    /** The candidate confirmed they want to go ahead. */
    willing: boolean;
    declined: { reason: string | null; at: string } | null;
    /** The background-verification referral (a work contact). */
    referral: { name: string | null; designation: string | null; phone: string | null; status: 'PENDING' | 'VERIFIED' | 'REJECTED'; note: string | null; verified: DocVerified | null };
    /** VERIFIED: who completed the review. */
    verified: DocVerified | null;
    /** The files were deleted after the application closed (90 days); the request stays. */
    filesDeletedAt: string | null;
    items: DocItem[];
    createdAt: string;
    updatedAt: string;
  } | null;
  /** Documents VERIFIED or the check WAIVED: an offer may be created (BR-HIR-011). */
  cleared: boolean;
  /** What the candidate will be asked for (the country's list). */
  checklist: DocChecklistItem[];
  viewer: { canRequest: boolean; canWaive: boolean; canReopen: boolean; canReview: boolean; canDownload: boolean };
  /** The candidate's private link, only in the response that issued it (request, ask again, reopen, a review with items sent back). */
  linkUrl: string | null;
  /** The documents email the action made (a DRAFT opens Send / Edit / Skip), or null. */
  mail: StageMail | null;
}

/** Where the documents stand, for a chip (as docsLabel in lib/hiringDocs.ts). */
export function docsLabel(d: ApplicationDocuments | null | undefined): { text: string; tone: 'none' | 'wait' | 'review' | 'ok' | 'bad' } {
  const r = d?.request;
  if (!r) return { text: 'Documents not requested', tone: 'none' };
  switch (r.status) {
    case 'VERIFIED':
      return { text: 'Documents verified', tone: 'ok' };
    case 'WAIVED':
      return { text: 'Document check waived', tone: 'ok' };
    case 'DECLINED':
      return { text: 'Not interested', tone: 'bad' };
    case 'SUBMITTED':
      return { text: 'Documents to verify', tone: 'review' };
    case 'NEEDS_CHANGES':
      return { text: 'Waiting for corrected documents', tone: 'wait' };
    default:
      return { text: 'Waiting for documents', tone: 'wait' };
  }
}

export const documentsApi = {
  /** Offers → View, scoped through the application. */
  get: (applicationId: string) => api<ApplicationDocuments>('GET', `/hiring/applications/${applicationId}/documents`),
  /** Request, or request again; `dueDate` defaults to five days ahead. Issues a new link (`linkUrl`) and the "Documents requested" email (`mail`). */
  request: (applicationId: string, dueDate?: string) => api<ApplicationDocuments>('POST', `/hiring/applications/${applicationId}/documents`, { dueDate }),
  /** Skip the check with a reason (creates the request when none). */
  waive: (applicationId: string, reason: string) => api<ApplicationDocuments>('POST', `/hiring/applications/${applicationId}/documents/waive`, { reason }),
  /** Reopen a waived or declined request, before any offer: a new link and email, as a request. */
  reopen: (applicationId: string) => api<ApplicationDocuments>('POST', `/hiring/applications/${applicationId}/documents/reopen`),
  /** Review (Offers → Edit, request SUBMITTED): verify an item that has files. */
  verifyItem: (applicationId: string, key: string) => api<ApplicationDocuments>('POST', `/hiring/applications/${applicationId}/documents/items/${encodeURIComponent(key)}/verify`),
  /** Send an item back with a note the candidate sees (1–500 characters). */
  sendBackItem: (applicationId: string, key: string, note: string) => api<ApplicationDocuments>('POST', `/hiring/applications/${applicationId}/documents/items/${encodeURIComponent(key)}/send-back`, { note }),
  verifyReferral: (applicationId: string) => api<ApplicationDocuments>('POST', `/hiring/applications/${applicationId}/documents/referral/verify`),
  sendBackReferral: (applicationId: string, note: string) => api<ApplicationDocuments>('POST', `/hiring/applications/${applicationId}/documents/referral/send-back`, { note }),
  /** Everything decided → VERIFIED (+ email), or NEEDS_CHANGES with a new link (+ email). 409 documents.review_incomplete lists `details.undecided`. */
  completeReview: (applicationId: string) => api<ApplicationDocuments>('POST', `/hiring/applications/${applicationId}/documents/review/complete`),
  /** Saves one of the candidate's files (streamed by the API, audited). */
  download: async (applicationId: string, file: DocFile) => {
    const { blob, filename } = await apiBlob(`/hiring/applications/${applicationId}/documents/files/${file.id}`);
    saveBlob(blob, filename ?? file.name);
  },
};
