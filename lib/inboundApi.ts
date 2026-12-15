import { api, apiBlob, saveBlob } from '@/lib/api';
import type { ServerSource } from '@/lib/candidatesApi';

/* HR's inbox of careers page applications, from the backend (/api/hiring/inbound-applications, Q29 B2b, BR-HIR-069).
   Candidates → View to see (without full hiring access only applications to your own jobs), Candidates → Add to accept
   or discard. Everything here was typed by someone without an account: show it as plain text. An application becomes
   a candidate only when accepted — a new one, or the person already on file added to the job with their details
   unchanged. Discarded and accepted ones are deleted 30 days after the decision (BR-HIR-071). */

export type InboundStatus = 'NEW' | 'ACCEPTED' | 'DISCARDED';
/** NOT_SCANNED: taken while the backend has no virus scanner (accepted risk until the move to Azure, 2026-12-15) —
    HR can open and accept it, with a warning. */
export type CvScan = 'PENDING' | 'CLEAN' | 'INFECTED' | 'NOT_SCANNED';

export interface InboundApplication {
  id: string;
  job: { id: string; code: string; title: string };
  source: ServerSource;
  name: string;
  email: string;
  phone: string;
  currentCity: string;
  experienceYears: number;
  noticeDays: number;
  message: string;
  consentAt: string;
  cv: { fileName: string; contentType: string; sizeBytes: number; scan: CvScan };
  status: InboundStatus;
  /** NEW only: someone on file with the same email or phone. `candidateId` null = not one you may see. */
  match: { candidateId: string | null; name: string | null; alreadyOnJob: boolean } | null;
  candidateId: string | null;
  applicationId: string | null;
  decidedBy: { id: string; name: string } | null;
  decidedAt: string | null;
  createdAt: string;
}

export interface InboundListQuery {
  jobId?: string;
  status?: InboundStatus;
  page?: number;
  pageSize?: number;
}

export const inboundApi = {
  /** Newest first. NEW by default. */
  list: (query: InboundListQuery) =>
    api<{ items: InboundApplication[]; total: number }>('GET', '/hiring/inbound-applications', undefined, { ...query }),
  get: (id: string) => api<InboundApplication>('GET', `/hiring/inbound-applications/${id}`),
  /** Saves the CV (streamed, audited). 409 file.scan_pending while it is being checked, file.infected once deleted. */
  downloadCv: async (a: InboundApplication) => {
    const { blob, filename } = await apiBlob(`/hiring/inbound-applications/${a.id}/cv`);
    saveBlob(blob, filename ?? a.cv.fileName);
  },
  /** 409 inbound.decided, inbound.cv_pending / inbound.cv_infected, application.job_not_open,
      application.already_applied, candidate.duplicate (someone on file you may not see). */
  accept: (id: string) => api<InboundApplication>('POST', `/hiring/inbound-applications/${id}/accept`),
  discard: (id: string) => api<InboundApplication>('POST', `/hiring/inbound-applications/${id}/discard`),
};
