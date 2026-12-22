import { api } from '@/lib/api';

/* Candidate email from the backend (/api/hiring/mail, /api/hiring/candidates/:id/emails): the email an action made
   (a stage email), a candidate's emails, writing one, and sending (as made or edited) or skipping a draft. Templates
   and the sender settings are for full hiring access only (403 otherwise); the rest is scoped like the candidate. The bodies are plain text filled by the server;
   private links show as markers such as [offer link] or [feedback link] and are put back only when the email goes out. Local development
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
  | 'DOCS_REQUESTED'
  | 'DOCS_NEEDS_CHANGES'
  | 'DOCS_VERIFIED'
  | 'FEEDBACK_REQUESTED'
  | 'FEEDBACK_REMINDER'
  | 'MANUAL'
  /** Q29 B2c: the careers page confirmation — a rule only; no message in the log has it. */
  | 'APPLICATION_RECEIVED'
  /** O2 (BR-ONB-024): the joining form email, made from the onboarding case — never a stage rule. */
  | 'JOINING_FORM';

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
  DOCS_REQUESTED: 'Documents requested',
  DOCS_NEEDS_CHANGES: 'Documents sent back',
  DOCS_VERIFIED: 'Documents verified',
  FEEDBACK_REQUESTED: 'Interview feedback request',
  FEEDBACK_REMINDER: 'Interview feedback reminder',
  MANUAL: 'Written by hand',
  APPLICATION_RECEIVED: 'Careers page application received',
  JOINING_FORM: 'Joining form',
};

/** Q29 B2c: the careers page confirmation goes to someone who is not a candidate yet, so it cannot wait as a draft —
    Send automatically or No email only (the server refuses ASK). */
export const AUTO_OR_OFF: ReadonlySet<RuleKey> = new Set<RuleKey>(['APPLICATION_RECEIVED']);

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

export type MailCategory = 'APPLICATION' | 'SCREENING' | 'INTERVIEW' | 'REJECTION' | 'OFFER' | 'DOCUMENTS' | 'ONBOARDING' | 'OTHER';

export const CATEGORY_LABEL: Record<MailCategory, string> = {
  APPLICATION: 'Application',
  SCREENING: 'Screening',
  INTERVIEW: 'Interview',
  REJECTION: 'Rejection',
  OFFER: 'Offer',
  DOCUMENTS: 'Documents',
  ONBOARDING: 'Onboarding',
  OTHER: 'Other',
};

/** The events that can email the candidate (stage emails). */
export type RuleKey = Exclude<MailTrigger, 'MANUAL' | 'JOINING_FORM'>;

/** An email template (Operations → Email templates). Plain text with {{fields}}. */
export interface MailTemplate {
  id: string;
  /** Built in: can be edited and reset, never deleted. */
  builtIn: boolean;
  /** A built-in someone changed (Reset brings back the default). */
  edited: boolean;
  name: string;
  category: MailCategory;
  subject: string;
  body: string;
  /** null = every location. */
  location: { id: string; name: string } | null;
  /** Labels only — nothing is attached yet. */
  attachments: string[];
  /** Stage emails that send it (not off). */
  usedBy: RuleKey[];
  updatedAt: string | null;
  updatedBy: { id: string; name: string } | null;
}

export interface MailTemplateList {
  templates: MailTemplate[];
  fields: MailField[];
  categories: MailCategory[];
  attachmentOptions: string[];
}

export interface SaveMailTemplateBody {
  name: string;
  category: MailCategory;
  /** One line. */
  subject: string;
  body: string;
  /** null = every location. */
  locationId: string | null;
  attachments: string[];
  /** On a change: the updatedAt read. */
  updatedAt?: string;
}

export interface MailPreview {
  subject: string;
  /** The plain-text email, filled with sample values and the signature. */
  text: string;
  /** The email's HTML as it would be sent. */
  html: string;
  /** Fields the system cannot fill — saving is refused. */
  unknownFields: string[];
}

export type RuleMode = 'ASK' | 'AUTO' | 'OFF';

/** A stage email: which template goes out on the event, and how. */
export interface MailRule {
  key: RuleKey;
  label: string;
  /** e.g. "When an offer is marked as sent". */
  when: string;
  mode: RuleMode;
  template: { id: string; name: string } | null;
  /** The template needs values this event does not have. */
  warnings: string[];
  updatedAt: string | null;
  updatedBy: { id: string; name: string } | null;
}

export interface MailSettings {
  fromName: string;
  fromAddress: string;
  /** Plain text, under templated emails. */
  signature: string;
  /** false = never saved: these are the defaults. */
  saved: boolean;
  updatedAt: string | null;
  updatedBy: { id: string; name: string } | null;
  /** Server configuration, not a screen (M4). */
  sending: { configured: boolean; transport: 'SMTP' | 'NONE'; teamsLinks: boolean };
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
  /** The mail log (Candidates → View and full hiring access), newest first. */
  log: (query: { q?: string; status?: MailStatus; trigger?: MailTrigger; page: number; pageSize: number }) =>
    api<{ items: MailMessage[]; total: number; page: number; pageSize: number }>('GET', '/hiring/mail/messages', undefined, query),
  /** Drafts and failed emails waiting for HR, oldest first; scoped to your own jobs without full access. */
  /** The oldest 200 waiting emails; `total` counts all of them (more than items = not all shown). */
  outbox: () => api<{ items: MailMessage[]; total: number }>('GET', '/hiring/mail/outbox'),
  /** The profile's Emails card, newest first (at most 100). Candidates → View; interviewers do not see them. */
  forCandidate: async (candidateId: string) => (await api<{ items: MailMessage[] }>('GET', `/hiring/candidates/${candidateId}/emails`)).items,
  /** Email the candidate (Candidates → Edit). The server fills the {{fields}}; queued at once. */
  compose: (candidateId: string, body: ComposeMailBody) => api<MailMessage>('POST', `/hiring/candidates/${candidateId}/emails`, body),
  /* Operations (Offers permission + full hiring access; 403 otherwise). */
  /** Every template, the merge fields, categories and attachment labels. */
  templates: () => api<MailTemplateList>('GET', '/hiring/mail/templates'),
  /** 400 mail_template.unknown_fields (details.fields); 409 mail_template.name_taken. */
  createTemplate: (body: SaveMailTemplateBody) => api<MailTemplate>('POST', '/hiring/mail/templates', body),
  /** Same checks; send the updatedAt read. Emails already made keep their text. */
  updateTemplate: (id: string, body: SaveMailTemplateBody) => api<MailTemplate>('PUT', `/hiring/mail/templates/${id}`, body),
  /** Offers → Delete. 409 mail_template.built_in / mail_template.in_use. */
  deleteTemplate: (id: string) => api<void>('DELETE', `/hiring/mail/templates/${id}`),
  /** A built-in back to its default text. */
  resetTemplate: (id: string) => api<MailTemplate>('POST', `/hiring/mail/templates/${id}/reset`),
  /** Unsaved text filled with sample values and the signature. Nothing is saved. */
  preview: (subject: string, body: string) => api<MailPreview>('POST', '/hiring/mail/templates/preview', { subject, body }),
  rules: () => api<MailRule[]>('GET', '/hiring/mail/rules'),
  /** ASK or AUTO needs a template (400 mail_rule.template_required). */
  setRule: (key: RuleKey, body: { templateId: string | null; mode: RuleMode; updatedAt?: string | null }) => api<MailRule>('PUT', `/hiring/mail/rules/${key}`, body),
  /** Also the signature the compose form puts under a template. */
  settings: () => api<MailSettings>('GET', '/hiring/mail/settings'),
  /** 409 mail_settings.changed; the address must be one the mail account may send from. */
  saveSettings: (body: { fromName: string; fromAddress: string; signature: string; updatedAt?: string }) => api<MailSettings>('PUT', '/hiring/mail/settings', body),
};
