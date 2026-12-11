import { ApiError } from '@/lib/api';

/* The candidate's pre-offer documents link, from the backend (/api/public/documents*, hiring step 5a-ii). No sign-in:
   the token from /offer/documents/<token> goes in the X-Docs-Token header, never in an API URL (so it stays out of
   server and proxy logs). Every invalid, replaced or closed link (verified, waived, declined, the application ended,
   an offer made) is the same 404 docs_link.invalid. The candidate never downloads a file (D7): names and sizes only. */

export type DocsLinkStatus = 'REQUESTED' | 'OPENED' | 'SUBMITTED' | 'NEEDS_CHANGES';
export type DocsItemStatus = 'PENDING' | 'RECEIVED' | 'VERIFIED' | 'REJECTED';

export interface DocsLinkFile {
  id: string;
  name: string;
  sizeBytes: number;
  contentType: string;
  uploadedAt: string;
}

export interface DocsLinkItem {
  key: string;
  label: string;
  hint: string;
  required: boolean;
  /** REJECTED = HR sent it back (see `note`); VERIFIED = locked. */
  status: DocsItemStatus;
  note: string | null;
  files: DocsLinkFile[];
}

export interface DocsLink {
  status: DocsLinkStatus;
  /** false once submitted (until HR sends something back). */
  canEdit: boolean;
  firstName: string;
  jobTitle: string;
  company: string;
  /** The work location's name, e.g. "United Arab Emirates" or "India". */
  location: string;
  /** YYYY-MM-DD, shown only. */
  dueDate: string;
  /** L1: the last day this link works. */
  linkLastDay: string;
  willing: boolean;
  submittedAt: string | null;
  items: DocsLinkItem[];
  referral: { name: string | null; designation: string | null; phone: string | null; status: DocsItemStatus; note: string | null };
  limits: { filesPerItem: number; fileBytes: number; types: string[] };
}

export interface DocsDraft {
  willing?: boolean;
  referralName?: string;
  referralDesignation?: string;
  referralPhone?: string;
}

async function call(token: string, method: 'GET' | 'PUT' | 'POST' | 'DELETE', path: string, body?: unknown): Promise<Response> {
  let res: Response;
  try {
    res = await fetch(`/api/public/documents${path}`, {
      method,
      credentials: 'omit',
      cache: 'no-store',
      referrerPolicy: 'no-referrer',
      headers: { 'X-Docs-Token': token, ...(body === undefined || body instanceof FormData ? {} : { 'Content-Type': 'application/json' }) },
      body: body === undefined ? undefined : body instanceof FormData ? body : JSON.stringify(body),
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

const json = async (r: Promise<Response>) => (await r).json() as Promise<DocsLink>;

/** One file at a time, with upload progress (fetch has none). Errors come back as ApiError like the other calls. */
function upload(token: string, itemKey: string, file: File, onProgress?: (fraction: number) => void): Promise<DocsLink> {
  return new Promise((resolve, reject) => {
    const form = new FormData();
    form.append('itemKey', itemKey);
    form.append('file', file);
    const xhr = new XMLHttpRequest();
    xhr.open('POST', '/api/public/documents/files');
    xhr.withCredentials = false;
    xhr.setRequestHeader('X-Docs-Token', token);
    xhr.upload.onprogress = (e) => e.lengthComputable && onProgress?.(e.loaded / e.total);
    xhr.onerror = () => reject(new ApiError(0, 'network.unreachable', 'We could not reach the server. Check your connection and try again.'));
    xhr.onload = () => {
      let data: unknown;
      try {
        data = JSON.parse(xhr.responseText);
      } catch {
        data = undefined;
      }
      if (xhr.status >= 200 && xhr.status < 300) return resolve(data as DocsLink);
      const e = (data ?? {}) as { code?: string; message?: string; details?: Record<string, unknown>; requestId?: string };
      reject(
        new ApiError(
          xhr.status,
          e.code ?? (xhr.status === 413 ? 'file.too_large' : xhr.status === 429 ? 'rate_limited' : 'server.error'),
          e.message ?? (xhr.status === 413 ? 'This file is larger than 10 MB.' : 'Something went wrong. Please try again.'),
          e.details,
          e.requestId,
        ),
      );
    };
    xhr.send(form);
  });
}

export const publicDocsApi = {
  get: (token: string) => json(call(token, 'GET', '')),
  /** Answers saved as they are typed; only the fields sent change. */
  saveDraft: (token: string, draft: DocsDraft) => json(call(token, 'PUT', '/draft', draft)),
  upload,
  removeFile: (token: string, fileId: string) => json(call(token, 'DELETE', `/files/${encodeURIComponent(fileId)}`)),
  /** 400 docs_link.incomplete with details.problems (one line each) when something is missing. */
  submit: (token: string) => json(call(token, 'POST', '/submit')),
  decline: async (token: string, reason: string) => {
    await call(token, 'POST', '/decline', { reason: reason.trim() || undefined });
  },
};

/** The problems a refused submit lists (400 docs_link.incomplete). */
export const submitProblems = (e: unknown): string[] => (e instanceof ApiError && Array.isArray(e.details?.problems) ? (e.details.problems as string[]) : []);
