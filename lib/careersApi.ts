import { ApiError } from '@/lib/api';
import type { EMPLOYMENT } from '@/lib/requisitionsApi';

type ServerEmploymentType = keyof typeof EMPLOYMENT;

/* The public careers page from the backend (/api/public/careers, Q29 B1, BR-HIR-067). No sign-in and no cookies: open
   jobs HR left listed, before their closing date, with public fields only — never the budget or any names. A job that
   is not shown (unlisted, not open, past its closing date) is the same 404 careers.job_not_found as an unknown code. */

export interface CareersJobSummary {
  /** Also the page address: /careers/<code>. */
  code: string;
  title: string;
  company: { name: string };
  department: { name: string };
  location: { id: string; name: string; city: string };
  employmentType: ServerEmploymentType;
  expMin: number;
  expMax: number;
  /** YYYY-MM-DD, the last day to apply. */
  closingDate: string;
  /** YYYY-MM-DD, the day the job was created. */
  postedOn: string;
}

export interface CareersJob extends CareersJobSummary {
  /** Plain text; line breaks kept. */
  description: string;
  skills: string[];
  qualifications: string;
}

async function get<T>(path: string): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`/api/public/careers${path}`, { credentials: 'omit', cache: 'no-store' });
  } catch {
    throw new ApiError(0, 'network.unreachable', 'We could not reach the server. Check your connection and try again.');
  }
  if (!res.ok) {
    const e = ((await res.json().catch(() => undefined)) ?? {}) as { code?: string; message?: string; requestId?: string };
    throw new ApiError(res.status, e.code ?? (res.status === 429 ? 'rate_limited' : 'server.error'), e.message ?? 'Something went wrong. Please try again.', undefined, e.requestId);
  }
  return res.json() as Promise<T>;
}

export const careersApi = {
  list: () => get<{ jobs: CareersJobSummary[] }>(''),
  /** 404 careers.job_not_found when the job is not shown. */
  job: (code: string) => get<CareersJob>(`/${encodeURIComponent(code)}`),
};
