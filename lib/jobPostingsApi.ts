import { api } from '@/lib/api';

/* Where a job is posted, from the backend (/api/hiring/jobs/:jobId/postings, Q29 B3, BR-HIR-070). A record only: the
   app never posts to a board. Jobs → View (without full hiring access only your own jobs) to see; Jobs → Edit and full
   hiring access to record one (OPEN job), correct it while LIVE, or mark it removed (final). Nothing is ever deleted.
   `takeDown` (LIVE on a job no longer open) and `repost` (taken down, job open again, nothing live on that board) are
   worked out by the server. The url is http(s) only, checked by the server and the database. */

export type PostingBoard = 'LINKEDIN' | 'NAUKRI' | 'BAYT' | 'INDEED' | 'OTHER';
export type PostingStatus = 'LIVE' | 'REMOVED';
export type PostingRemoval = 'TAKEN_DOWN' | 'MISTAKE';

export const POSTING_BOARDS: { id: PostingBoard; label: string; src?: string }[] = [
  { id: 'LINKEDIN', label: 'LinkedIn', src: 'linkedin' },
  { id: 'NAUKRI', label: 'Naukri', src: 'naukri' },
  { id: 'BAYT', label: 'Bayt', src: 'bayt' },
  { id: 'INDEED', label: 'Indeed', src: 'indeed' },
  { id: 'OTHER', label: 'Another board' },
];

export const REMOVAL_LABEL: Record<PostingRemoval, string> = { TAKEN_DOWN: 'Taken down', MISTAKE: 'Recorded by mistake' };

export interface JobPosting {
  id: string;
  board: PostingBoard;
  /** OTHER only. */
  boardName: string | null;
  /** The board's name to show. */
  label: string;
  url: string;
  /** YYYY-MM-DD */
  postedOn: string;
  status: PostingStatus;
  removedOn: string | null;
  removedReason: PostingRemoval | null;
  /** LIVE while the job is not open: take it down on the board. */
  takeDown: boolean;
  /** Taken down, the job is open again and nothing is live on that board: offer to post it again. */
  repost: boolean;
  createdBy: { id: string; name: string };
  removedBy: { id: string; name: string } | null;
  createdAt: string;
  updatedAt: string;
}

export interface TakeDownPosting extends JobPosting {
  job: { id: string; code: string; title: string; status: 'DRAFT' | 'ON_HOLD' | 'CLOSED' | 'FILLED' };
}

export interface CreatePostingBody {
  board: PostingBoard;
  /** Required for OTHER, refused otherwise (job_posting.board_name). At most 60 characters. */
  boardName?: string;
  /** http(s), at most 2048 characters. */
  url: string;
  /** YYYY-MM-DD, not after today in the job's location (job_posting.posted_in_future). */
  postedOn: string;
}

/** LIVE only (409 job_posting.removed). Send the updatedAt you read (409 job_posting.changed). */
export interface UpdatePostingBody {
  updatedAt: string;
  boardName?: string;
  url?: string;
  postedOn?: string;
}

export interface RemovePostingBody {
  updatedAt: string;
  reason: PostingRemoval;
  /** Left out = today in the job's location. Not before the posting day, not in the future (job_posting.removed_on). */
  removedOn?: string;
}

export const jobPostingsApi = {
  /** Newest posting date first. */
  list: (jobId: string) => api<{ items: JobPosting[] }>('GET', `/hiring/jobs/${jobId}/postings`),
  /** 409 job_posting.job_not_open. */
  create: (jobId: string, body: CreatePostingBody) => api<JobPosting>('POST', `/hiring/jobs/${jobId}/postings`, body),
  update: (jobId: string, id: string, body: UpdatePostingBody) => api<JobPosting>('PATCH', `/hiring/jobs/${jobId}/postings/${id}`, body),
  remove: (jobId: string, id: string, body: RemovePostingBody) => api<JobPosting>('POST', `/hiring/jobs/${jobId}/postings/${id}/remove`, body),
  /** Every LIVE posting on a job that is no longer open, in your scope. Oldest posting first, at most 500. */
  takeDown: () => api<{ items: TakeDownPosting[] }>('GET', '/hiring/job-postings/take-down'),
};
