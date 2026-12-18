import { ApiError } from '@/lib/api';
import type { SignatureMethod } from '@/lib/hiringTypes';

/* The candidate's offer link, from the backend (/api/public/offer*). No sign-in: the token from /offer/respond/<token>
   goes in the X-Offer-Token header, never in an API URL (so it stays out of server and proxy logs). Every invalid,
   mistyped or withdrawn link is the same 404 offer_link.invalid. */

export type OfferLinkState = 'OPEN' | 'EXPIRED' | 'ACCEPTED' | 'DECLINED';

export interface OfferLink {
  state: OfferLinkState;
  /** To mention when writing to HR. */
  code: string;
  firstName: string;
  /** The issuing company. */
  company: string;
  job: { title: string; department: string };
  location: { city: string; country: 'UAE' | 'INDIA' };
  joiningDate: string;
  expiryDate: string;
  probationMonths: number;
  /** The letter was downloaded on this link: the answer is unlocked. */
  downloaded: boolean;
  /** The letter body (sanitised HTML). Only while OPEN. */
  letterHtml: string | null;
  respondedAt: string | null;
  /** Accepted on the link: the name it was signed with. */
  signedName: string | null;
  /** Accepted on the link: the signed PDF can be downloaded until this date. */
  signedCopyUntil: string | null;
}

async function call(token: string, method: 'GET' | 'POST', path: string, body?: unknown): Promise<Response> {
  let res: Response;
  try {
    res = await fetch(`/api/public/offer${path}`, {
      method,
      credentials: 'omit',
      cache: 'no-store',
      referrerPolicy: 'no-referrer',
      headers: { 'X-Offer-Token': token, ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) },
      body: body === undefined ? undefined : JSON.stringify(body),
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

export const publicOfferApi = {
  get: async (token: string) => (await call(token, 'GET', '')).json() as Promise<OfferLink>,
  /** While OPEN the letter (the first download unlocks the answer); after accepting, the signed copy. */
  pdf: async (token: string) => (await call(token, 'GET', '/letter.pdf')).blob(),
  /** `signature` is the PNG data URL; `signatureMethod` says how it was made (kept in the offer history and the audit). */
  accept: async (token: string, body: { name: string; signature: string; signatureMethod: SignatureMethod; agree: boolean }) =>
    (await call(token, 'POST', '/accept', body)).json() as Promise<OfferLink>,
  decline: async (token: string, reason: string) => (await call(token, 'POST', '/decline', { reason })).json() as Promise<OfferLink>,
};
