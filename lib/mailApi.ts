import { api } from '@/lib/api';

/* Candidate email from the backend (/api/hiring/mail, /api/hiring/candidates/:id/emails): the email an action made
   (a stage email), a candidate's emails, writing one, and sending (as made or edited) or skipping a draft. Templates
   and the sender settings are for full hiring access only (403 otherwise); the rest is scoped like the candidate. The bodies are plain text filled by the server;
   private links show as markers such as [offer link] and are put back only when the email goes out. Local development
   only — see API_ENABLED. */

export type MailStatus = 'DRAFT' | 'QUEUED' | 'SENT' | 'FAILED' | 'SKIPPED';

/** The email an action made (in its response as `mail`). */
export interface StageMail {
  id: string;
  /** The stage email, e.g. OFFER_SENT. */
  key: string;
  status: MailStatus;
  /** Fields it could not fill: a draft with any cannot be sent as it is. */
  missing: string[];
}

/** What made the email: a stage email, an interview, the offer, or MANUAL (written by hand). */
export type MailTrigger =
  | 'APPLIED'
  | 'SCREENING'
  | 'TECHNICAL_INTERVIEW'
  | 'HR_INTERVIEW'
  | 'OFFER'
  | 'OFFER_SENT'
  | 'HIRED'
  | 'REJECTED'
  | 'INTERVIEW_SCHEDULED'
  | 'INTERVIEW_RESCHEDULED'
  | 'MANUAL';

export const TRIGGER_LABEL: Record<MailTrigger, string> = {
  APPLIED: 'Applied',
  SCREENING: 'Moved to Screening',
  TECHNICAL_INTERVIEW: 'Moved to Technical Interview',
  HR_INTERVIEW: 'Moved to HR Interview',
  OFFER: 'Moved to Offer',
  OFFER_SENT: 'Offer sent',
  HIRED: 'Hired',
  REJECTED: 'Rejected',
  INTERVIEW_SCHEDULED: 'Interview scheduled',
  INTERVIEW_RESCHEDULED: 'Interview rescheduled',
  MANUAL: 'Written by hand',
};

export const MAIL_STATUS_LABEL: Record<MailStatus, string> = { DRAFT: 'Waiting to send', QUEUED: 'Sending', SENT: 'Sent', FAILED: 'Failed', SKIPPED: 'Skipped' };

export interface MailMessage {
  id: string;
  candidate: { id: string; name: string };
  /** The job it is about, if any. */
  application: { id: string; jobCode: string; jobTitle: string } | null;
  /** null = written by hand. */
  template: { id: string; name: string } | null;
  trigger: MailTrigger;
  status: MailStatus;
  from: { name: string; address: string };
  to: { name: string; address: string };
  cc: string[];
  bcc: string[];
  subject: string;
  /** Plain text; private links show as markers such as [offer link]. */
  body: string;
  missing: string[];
  attempts: number;
  errorCode: string | null;
  /** id null = the system. */
  createdBy: { id: string | null; name: string };
  createdAt: string;
  /** Who sent or skipped the draft. */
  decidedBy: { id: string; name: string } | null;
  sentAt: string | null;
  updatedAt: string;
}

/** An email template (Operations → Email templates). Plain text with {{fields}}. */
export interface MailTemplate {
  id: string;
  builtIn: boolean;
  edited: boolean;
  name: string;
  category: string;
  subject: string;
  body: string;
  /** null = every location. */
  location: { id: string; name: string } | null;
  attachments: string[];
}

export interface MailField {
  key: string;
  label: string;
  sample: string;
  /** A private link: shown as this marker (e.g. [offer link]) in the log; the real address only in the email. */
  marker: string | null;
}

export interface ComposeMailBody {
  subject: string;
  body: string;
  /** Needed when the candidate has more than one application you can see. */
  applicationId?: string;
  /** The template it started from (log only). */
  templateId?: string;
  cc?: string[];
  bcc?: string[];
}

/** Changes to a draft before it is sent; left out = as made. */
export interface DraftEdit {
  subject?: string;
  body?: string;
  cc?: string[];
  bcc?: string[];
}

/** Matches a private-link marker such as [offer link] in a stored body: such an email goes to the candidate alone. */
export const PRIVATE_LINK_RE = /\[[a-z ]+ link\]/i;

export const mailApi = {
  /** Candidates → View, scoped through the application. */
  message: (id: string) => api<MailMessage>('GET', `/hiring/mail/messages/${id}`),
  /** Sends a DRAFT as it is or with HR's edits (or a FAILED one again). Candidates → Edit. 409 when someone else acted on
      it first; 400 mail.missing_fields while {{…}} is left, mail.private_link_copies for CC / BCC on a private link. */
  send: (m: Pick<MailMessage, 'id' | 'updatedAt'>, edit: DraftEdit = {}) => api<MailMessage>('POST', `/hiring/mail/messages/${m.id}/send`, { ...edit, updatedAt: m.updatedAt }),
  /** Nothing is sent; the draft stays in the log as skipped. */
  skip: (m: Pick<MailMessage, 'id' | 'updatedAt'>) => api<MailMessage>('POST', `/hiring/mail/messages/${m.id}/skip`, { updatedAt: m.updatedAt }),
  /** The profile's Emails card, newest first (at most 100). Candidates → View; interviewers do not see them. */
  forCandidate: async (candidateId: string) => (await api<{ items: MailMessage[] }>('GET', `/hiring/candidates/${candidateId}/emails`)).items,
  /** Email the candidate (Candidates → Edit). The server fills the {{fields}}; queued at once. */
  compose: (candidateId: string, body: ComposeMailBody) => api<MailMessage>('POST', `/hiring/candidates/${candidateId}/emails`, body),
  /** Full hiring access only (403 otherwise). */
  templates: () => api<{ templates: MailTemplate[]; fields: MailField[] }>('GET', '/hiring/mail/templates'),
  /** Full hiring access only (403 otherwise): the signature the compose form puts under a template. */
  settings: () => api<{ fromName: string; fromAddress: string; signature: string }>('GET', '/hiring/mail/settings'),
};
