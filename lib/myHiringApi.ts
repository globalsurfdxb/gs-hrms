import { api } from '@/lib/api';
import type { ServerRound } from '@/lib/candidatesApi';
import type { ServerInterviewStatus, ServerMode } from '@/lib/interviewsApi';
import type { PersonRef, Ref } from '@/lib/requisitionsApi';

/* My Space hiring pages from the backend (/api/me/interviews, /api/me/referrals). Any signed-in employee, always about
   the caller: the interviews they are on the panel for and the people they referred. No candidate contact details,
   salary or stage history. Local development only — see API_ENABLED. */

/** An interview I am on the panel for. date and time are the job location's local day and time. */
export interface MyInterview {
  id: string;
  candidateName: string;
  jobTitle: string;
  /** `id` is the location id, e.g. Dubai. */
  location: Ref;
  round: ServerRound;
  mode: ServerMode;
  /** The panel without me. */
  otherPanel: PersonRef[];
  /** Empty when none. */
  link: string;
  notes: string;
  status: ServerInterviewStatus;
  /** YYYY-MM-DD, local at the location. */
  date: string;
  /** HH:mm, local at the location. */
  time: string;
  timezone: string;
  startsAt: string;
  endsAt: string;
  durationMin: number;
}

export type ReferralStatus = 'RECEIVED' | 'IN_PROCESS' | 'OFFER_STAGE' | 'HIRED' | 'NOT_SELECTED' | 'CLOSED';

/** Where a referral stands, in plain words (as statusOf on the local page). */
export const REFERRAL_STATUS: Record<ReferralStatus, string> = {
  RECEIVED: 'Received',
  IN_PROCESS: 'In process',
  OFFER_STAGE: 'Offer stage',
  HIRED: 'Hired',
  NOT_SELECTED: 'Not selected',
  CLOSED: 'Closed',
};

export interface MyReferrals {
  /** Open jobs that take referrals and have not passed their closing date, closing soonest first. */
  openRoles: { jobId: string; code: string; title: string; department: string; location: Ref; closingDate: string }[];
  /** One row per application of someone I referred (the application id). */
  referrals: { id: string; candidateName: string; jobTitle: string; referredOn: string; status: ReferralStatus }[];
  /** People I referred who were hired. */
  hired: number;
}

export const myHiringApi = {
  /** Upcoming: scheduled and not yet over, soonest first. Past: completed, cancelled or over, latest first. */
  interviews: () => api<{ upcoming: MyInterview[]; past: MyInterview[] }>('GET', '/me/interviews'),
  referrals: () => api<MyReferrals>('GET', '/me/referrals'),
};
