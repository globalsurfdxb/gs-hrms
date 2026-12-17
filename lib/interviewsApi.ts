import { api } from '@/lib/api';
import type { CompletedFeedbackRequest } from '@/lib/candidateFeedbackApi';
import type { StageMail } from '@/lib/mailApi';
import type { InterviewMode, InterviewStatus } from '@/lib/hiringTypes';
import type { ServerExit, ServerRound, ServerStage } from '@/lib/candidatesApi';
import type { PersonRef, Ref } from '@/lib/requisitionsApi';

/* Interviews from the backend (/api/hiring/interviews). Needs Interviews → View; without full hiring access only the
   interviews on your own jobs (BR-HIR-022). date and time are the job location's local day and time; startsAt and
   endsAt are the instants. Local development only — see API_ENABLED. */

export type ServerMode = 'IN_PERSON' | 'TEAMS' | 'PHONE';
export type ServerInterviewStatus = 'SCHEDULED' | 'COMPLETED' | 'CANCELLED';
/** upcoming = scheduled and not yet over (soonest first); past = the rest (latest first). */
/** awaiting = still scheduled but already over: waiting for Mark done or Cancel. */
export type InterviewWhen = 'upcoming' | 'awaiting' | 'past' | 'all';

export const MODE_OF: Record<ServerMode, InterviewMode> = { IN_PERSON: 'In-person', TEAMS: 'Teams', PHONE: 'Phone' };
export const STATUS_OF: Record<ServerInterviewStatus, InterviewStatus> = { SCHEDULED: 'Scheduled', COMPLETED: 'Completed', CANCELLED: 'Cancelled' };

export interface ServerInterview {
  id: string;
  /** On schedule / reschedule only: the invitation email it made (a DRAFT to send / edit / skip), or null. */
  mail?: StageMail | null;
  application: { id: string; stage: ServerStage; exit: ServerExit | null };
  /** The candidate (id and name). */
  candidate: Ref;
  job: { id: string; code: string; title: string };
  /** `id` is the location id, e.g. Dubai. */
  location: Ref;
  round: ServerRound;
  mode: ServerMode;
  panel: PersonRef[];
  /** Empty when none. */
  link: string;
  notes: string;
  status: ServerInterviewStatus;
  /** How many times it was moved. */
  rescheduleCount: number;
  scheduledBy: PersonRef;
  /** YYYY-MM-DD, local at the location. */
  date: string;
  /** HH:mm, local at the location. */
  time: string;
  timezone: string;
  startsAt: string;
  endsAt: string;
  durationMin: number;
  createdAt: string;
  updatedAt: string;
  /** Reschedule, complete or cancel (Interviews → Edit, still scheduled). */
  viewer: { canEdit: boolean };
}

/** The counts on the Interviews page. Today and this week follow the location's own calendar. */
export interface InterviewSummary {
  /** Scheduled, not yet over, starting today. */
  today: number;
  /** The same, today and the next six days. */
  thisWeek: number;
  /** Scheduled and not yet over. */
  upcoming: number;
  /** Still scheduled but already over: nobody marked it done or cancelled it yet. */
  awaitingOutcome: number;
  completed: number;
}

export interface ScheduleInterviewBody {
  /** An application still in the pipeline. A screening call, technical or HR round moves it forward to that stage. */
  applicationId: string;
  round: ServerRound;
  /** YYYY-MM-DD, local at the job's location; not in the past. */
  date: string;
  /** HH:mm (24-hour), local at the job's location. */
  time: string;
  /** 30, 45, 60, 90 or 120. */
  durationMin: number;
  mode: ServerMode;
  /** 1–10 active employees. */
  panelIds: string[];
  /** https only. */
  link?: string;
  notes?: string;
}

/** A new time and, optionally, the other details. The round stays; an empty link removes it. */
export type RescheduleInterviewBody = Pick<ScheduleInterviewBody, 'date' | 'time'> & Partial<Pick<ScheduleInterviewBody, 'durationMin' | 'mode' | 'panelIds' | 'link'>>;

const PAGE = 100; // the server's maximum

export const interviewsApi = {
  /** One page, scoped to the caller (BR-HIR-022). */
  list: (query: { when: InterviewWhen; locationId?: string; jobId?: string; page: number; pageSize: number }) =>
    api<{ items: ServerInterview[]; total: number }>('GET', '/hiring/interviews', undefined, query),
  /** The Interviews page counts for a location, over the same interviews as the list. */
  summary: (locationId: string) => api<InterviewSummary>('GET', '/hiring/interviews/summary', undefined, { locationId }),
  /** Every interview of one application, whatever its status (candidate profile). */
  async forApplication(applicationId: string): Promise<ServerInterview[]> {
    const items: ServerInterview[] = [];
    for (let page = 1; ; page++) {
      const r = await api<{ items: ServerInterview[]; total: number }>('GET', '/hiring/interviews', undefined, { applicationId, when: 'all', page, pageSize: PAGE });
      items.push(...r.items);
      if (items.length >= r.total || !r.items.length) return items;
    }
  },
  /** Panelists already booked at an overlapping time: a warning, names only (Interviews → Add). */
  clashes: async (q: { applicationId: string; date: string; time: string; durationMin: number; panelIds: string[]; excludeId?: string }) =>
    (await api<{ clashes: PersonRef[] }>('GET', '/hiring/interviews/clashes', undefined, { ...q, panelIds: q.panelIds.join(',') })).clashes,
  schedule: (body: ScheduleInterviewBody) => api<ServerInterview>('POST', '/hiring/interviews', body),
  /** Only a scheduled interview of a candidate still in the pipeline. Counts the move. */
  reschedule: (id: string, body: RescheduleInterviewBody) => api<ServerInterview>('PUT', `/hiring/interviews/${id}`, body),
  /** Only once it has started (409 interview.not_started). When the job asks for candidate feedback after this round, the
      request it made with the link shown once, and the feedback request email (Q28). */
  complete: (id: string) =>
    api<ServerInterview & { candidateFeedback: CompletedFeedbackRequest | null; mail: StageMail | null }>('POST', `/hiring/interviews/${id}/complete`),
  cancel: (id: string) => api<ServerInterview>('POST', `/hiring/interviews/${id}/cancel`),
};
