import { ApiError } from '@/lib/api';
import type { EMPLOYMENT } from '@/lib/requisitionsApi';

type ServerEmploymentType = keyof typeof EMPLOYMENT;

/* The public careers page from the backend (/api/public/careers, Q29 B1, BR-HIR-067). No sign-in and no cookies: open
   jobs HR left listed, before their closing date, with public fields only — never the budget or any names. A job that
   is not shown (unlisted, not open, past its closing date) is the same 404 careers.job_not_found as an unknown code.

   Applying (Q29 F2, BR-HIR-068): multipart to /api/public/careers/<code>/apply with the Cloudflare Turnstile token in
   X-Turnstile-Token. Open only while the job page says applyOpen (the backend has a malware scanner and the bot check).
   Every accepted request gets the same 202 — the answer never says whether someone applied before. */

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
  /** The apply form is open: the backend has a malware scanner and the bot check. Otherwise apply by email. */
  applyOpen: boolean;
}

/** The privacy notice and consent text the form shows, and its version — sent with every application. The backend
    refuses any other version (400 careers.consent_outdated). Change the text and the version together, in step with
    CAREERS_CONSENT_VERSION in the backend (Legal's text, JOB_DISTRIBUTION_PLAN.md). */
export const CAREERS_CONSENT_VERSION = '2026-12-14';

/** What the backend takes (BR-HIR-068). */
export const CAREERS_CV_TYPES = ['.pdf', '.docx'];
export const CAREERS_CV_MAX_BYTES = 5 * 1024 * 1024;
export const CAREERS_MESSAGE_MAX = 1000;

export interface CareersApplication {
  name: string;
  email: string;
  phone: string;
  currentCity: string;
  experienceYears: number;
  noticeDays: number;
  message: string;
}

/** The Cloudflare Turnstile site key (public). Without it the form stays closed, whatever the backend says. */
export const TURNSTILE_SITE_KEY = process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY ?? '';

async function failure(res: Response): Promise<ApiError> {
  const e = ((await res.json().catch(() => undefined)) ?? {}) as { code?: string; message?: string; details?: Record<string, unknown>; requestId?: string };
  return new ApiError(res.status, e.code ?? (res.status === 429 ? 'rate_limited' : 'server.error'), e.message ?? 'Something went wrong. Please try again.', e.details, e.requestId);
}

async function get<T>(path: string): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`/api/public/careers${path}`, { credentials: 'omit', cache: 'no-store' });
  } catch {
    throw new ApiError(0, 'network.unreachable', 'We could not reach the server. Check your connection and try again.');
  }
  if (!res.ok) throw await failure(res);
  return res.json() as Promise<T>;
}

/** 202 when received. 400 careers.bot_check_failed (the token is used once: get a new one), 400 request.invalid /
    careers.* for the form, 404 careers.job_not_found, 413 file.too_large, 415 for the CV's type, 429, 503
    careers.apply_closed. */
async function apply(code: string, form: CareersApplication, cv: File, token: string, src: string | null): Promise<void> {
  const body = new FormData();
  body.set('name', form.name);
  body.set('email', form.email);
  body.set('phone', form.phone);
  body.set('currentCity', form.currentCity);
  body.set('experienceYears', String(form.experienceYears));
  body.set('noticeDays', String(form.noticeDays));
  body.set('message', form.message);
  body.set('consent', 'true');
  body.set('consentVersion', CAREERS_CONSENT_VERSION);
  body.set('file', cv, cv.name);
  const qs = src ? `?src=${encodeURIComponent(src)}` : '';
  let res: Response;
  try {
    res = await fetch(`/api/public/careers/${encodeURIComponent(code)}/apply${qs}`, {
      method: 'POST',
      credentials: 'omit',
      cache: 'no-store',
      headers: { 'X-Turnstile-Token': token },
      body,
    });
  } catch {
    throw new ApiError(0, 'network.unreachable', 'We could not reach the server. Check your connection and try again.');
  }
  if (!res.ok) throw await failure(res);
}

export const careersApi = {
  list: () => get<{ jobs: CareersJobSummary[] }>(''),
  /** 404 careers.job_not_found when the job is not shown. */
  job: (code: string) => get<CareersJob>(`/${encodeURIComponent(code)}`),
  apply,
};
