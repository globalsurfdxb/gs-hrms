import { api } from '@/lib/api';

/* Candidate email from the backend (/api/hiring/mail). Only what the Offers screens need so far: the email an action
   made (a stage email), reading one, and sending or skipping a draft. The bodies are plain text filled by the server;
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

export interface MailMessage {
  id: string;
  candidate: { id: string; name: string };
  status: MailStatus;
  from: { name: string; address: string };
  to: { name: string; address: string };
  cc: string[];
  bcc: string[];
  subject: string;
  /** Plain text; private links show as markers such as [offer link]. */
  body: string;
  missing: string[];
  errorCode: string | null;
  sentAt: string | null;
  updatedAt: string;
}

export const mailApi = {
  /** Candidates → View, scoped through the application. */
  message: (id: string) => api<MailMessage>('GET', `/hiring/mail/messages/${id}`),
  /** Sends a DRAFT as it is (or a FAILED one again). Candidates → Edit. 409 when someone else acted on it first. */
  send: (m: Pick<MailMessage, 'id' | 'updatedAt'>) => api<MailMessage>('POST', `/hiring/mail/messages/${m.id}/send`, { updatedAt: m.updatedAt }),
  /** Nothing is sent; the draft stays in the log as skipped. */
  skip: (m: Pick<MailMessage, 'id' | 'updatedAt'>) => api<MailMessage>('POST', `/hiring/mail/messages/${m.id}/skip`, { updatedAt: m.updatedAt }),
};
