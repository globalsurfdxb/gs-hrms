import { ApiError } from '@/lib/api';

/* The candidate's interview feedback page, from the backend (/api/public/candidate-feedback, Q28 B3). No sign-in: the
   token from /feedback/<token> goes in the X-Feedback-Token header, never in an API URL (so it stays out of server and
   proxy logs). Every invalid, replaced, answered, skipped, expired or closed link is the same 404 feedback_link.invalid.
   The candidate answers once. */

export interface FeedbackLinkQuestion {
  id: string;
  text: string;
  type: 'SINGLE_CHOICE' | 'MULTI_CHOICE';
  required: boolean;
  minPicks: number | null;
  maxPicks: number | null;
  choices: { id: string; text: string }[];
}

export interface FeedbackLink {
  company: string;
  jobTitle: string;
  roundLabel: string;
  /** The interview's local day, YYYY-MM-DD. */
  interviewDate: string;
  /** The last day the link works, YYYY-MM-DD. */
  lastDay: string;
  questions: FeedbackLinkQuestion[];
  remarks: { label: string; maxLength: number };
}

export interface FeedbackAnswers {
  answers: { questionId: string; choiceIds: string[] }[];
  remarks?: string | null;
}

async function call(token: string, method: 'GET' | 'POST', body?: unknown): Promise<Response> {
  let res: Response;
  try {
    res = await fetch('/api/public/candidate-feedback', {
      method,
      credentials: 'omit',
      cache: 'no-store',
      referrerPolicy: 'no-referrer',
      headers: { 'X-Feedback-Token': token, ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) },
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

export const publicFeedbackApi = {
  get: async (token: string) => (await call(token, 'GET')).json() as Promise<FeedbackLink>,
  /** 204. 400 feedback_link.invalid_answers (details.questions: { questionId, problem }[]); 404 once answered. */
  submit: async (token: string, body: FeedbackAnswers) => {
    await call(token, 'POST', body);
  },
};
