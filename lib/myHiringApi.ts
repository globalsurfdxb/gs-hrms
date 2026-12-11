import { api, apiBlob, saveBlob } from '@/lib/api';
import type { CandidateCv, ServerExit, ServerRound, ServerStage } from '@/lib/candidatesApi';
import type { ServerInterviewStatus, ServerMode } from '@/lib/interviewsApi';
import type { PersonRef, Ref } from '@/lib/requisitionsApi';

/* My Space hiring pages from the backend (/api/me/interviews, /api/me/referrals, /api/me/candidates/:id). Any signed-in employee, always about
   the caller: the interviews they are on the panel for and the people they referred. No candidate contact details,
   salary or stage history. Local development only — see API_ENABLED. */

/** An interview I am on the panel for. date and time are the job location's local day and time. */
export interface MyInterview {
  id: string;
  /** Opens the read-only profile (GET /me/candidates/:id). */
  candidateId: string;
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

/** BR-HIR-049: a candidate I interview, read-only. No email, phone, salary, source, notes or stage history. */
export interface PanelCandidate {
  id: string;
  name: string;
  /** The hiring location they are considered for. */
  location: Ref;
  currentTitle: string;
  currentCompany: string;
  currentCity: string;
  experienceYears: number;
  noticeDays: number;
  /** Empty when not recorded. */
  visaStatus: string;
  /** The CV's file name, or null. */
  cvName: string | null;
  /** The uploaded CV, null when none (a cvName without a file is a name from before CV uploads). */
  cv: CandidateCv | null;
  /** Empty when none. */
  links: string;
  tags: string[];
  /** Only the applications with an interview I am on, newest first. */
  applications: {
    id: string;
    jobCode: string;
    jobTitle: string;
    stage: ServerStage;
    exit: ServerExit | null;
    /** YYYY-MM-DD */
    appliedOn: string;
    /** Only the interviews I am on, earliest first. */
    interviews: {
      id: string;
      round: ServerRound;
      mode: ServerMode;
      status: ServerInterviewStatus;
      /** Local day and time at the location. */
      date: string;
      time: string;
      timezone: string;
      startsAt: string;
      endsAt: string;
      durationMin: number;
    }[];
  }[];
}

export const myHiringApi = {
  /** Upcoming: scheduled and not yet over, soonest first. Past: completed, cancelled or over, latest first. */
  interviews: () => api<{ upcoming: MyInterview[]; past: MyInterview[] }>('GET', '/me/interviews'),
  referrals: () => api<MyReferrals>('GET', '/me/referrals'),
  /** 404 unless I am on the panel of one of the candidate's interviews. */
  candidate: (id: string) => api<PanelCandidate>('GET', `/me/candidates/${id}`),
  /** Saves the CV of a candidate I interview (streamed by the API, audited). */
  downloadCv: async (id: string, cv: CandidateCv) => {
    const { blob, filename } = await apiBlob(`/me/candidates/${id}/cv`);
    saveBlob(blob, filename ?? cv.fileName);
  },
};
