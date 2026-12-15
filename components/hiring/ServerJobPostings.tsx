'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { Card, CardHeader, EmptyState, Button } from '@/components/ui/Card';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { DateField } from '@/components/ui/DateField';
import { Drawer } from '@/components/ui/Drawer';
import { ChevronRightIcon, JoinIcon, WarnIcon } from '@/components/icons';
import { Fg, fmtDate } from '@/components/hiring/HiringBits';
import { LinkBox } from '@/components/hiring/ShareJob';
import { ApiError, errorMessage } from '@/lib/api';
import { todayISO } from '@/lib/dates';
import { JOB_STATUS, type ServerJobDetail as JobData } from '@/lib/jobsApi';
import { EMPLOYMENT } from '@/lib/requisitionsApi';
import { type JobPosting, POSTING_BOARDS, type PostingBoard, type PostingRemoval, REMOVAL_LABEL, type TakeDownPosting, jobPostingsApi } from '@/lib/jobPostingsApi';

/* Where a job is posted (Q29 B3/F3, BR-HIR-070): the job boards it was put on by hand, with the apply link to use on
   each board and the job text to paste. A record only — nothing here posts to or removes from a board. Everyone with
   Jobs → View sees it (the server scopes the job); recording, correcting and marking removed need Jobs → Edit and full
   hiring access (`canEdit`), as the server checks. A new posting needs an OPEN job; a removed one is final. Dates are
   checked again by the server in the job's location, so the browser's "today" can differ around midnight. */

const RED = { color: '#B91C1C', fontSize: 13, fontWeight: 600 } as const;

/** The board's address without the path, for the row; the full address is the link's title. */
function host(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
}

async function copy(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

const applyLink = (origin: string, code: string, src?: string) => `${origin}/careers/${code}${src ? `?src=${encodeURIComponent(src)}` : ''}`;

/** Plain text to paste into a board's "Post a job" form. */
function jobText(job: JobData, apply: string): string {
  return [
    job.title,
    `${job.location.name} · ${EMPLOYMENT[job.employmentType]}`,
    '',
    'About the role',
    job.description,
    '',
    job.skills.length ? `Key skills: ${job.skills.join(', ')}` : '',
    `Experience: ${job.expMin}–${job.expMax} years`,
    job.qualifications ? `Qualifications: ${job.qualifications}` : '',
    '',
    `Apply: ${apply}`,
  ]
    .filter((l, i, a) => l !== '' || (i > 0 && a[i - 1] !== ''))
    .join('\n');
}

function StatusBadge({ p }: { p: JobPosting }) {
  if (p.status === 'LIVE') return <span className="badge b-active">Live</span>;
  return (
    <span className="badge b-archived" title={p.removedBy ? `By ${p.removedBy.name}` : undefined}>
      {p.removedReason ? REMOVAL_LABEL[p.removedReason] : 'Removed'}
      {p.removedOn ? ` · ${fmtDate(p.removedOn)}` : ''}
    </span>
  );
}

export function JobPostingsCard({ job, canEdit, notify }: { job: JobData; canEdit: boolean; notify: (text: string, tone?: 'info' | 'warn') => void }) {
  const [items, setItems] = useState<JobPosting[] | null>(null);
  const [loadError, setLoadError] = useState('');
  const [reload, setReload] = useState(0);
  const [form, setForm] = useState<{ posting?: JobPosting; board?: PostingBoard; boardName?: string } | null>(null);
  const [removing, setRemoving] = useState<JobPosting | null>(null);
  const [origin, setOrigin] = useState('');
  const [copied, setCopied] = useState<'' | 'copied' | 'manual'>('');

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setOrigin(window.location.origin);
  }, []);

  // A status change on the job changes `takeDown` and `repost`: read again.
  useEffect(() => {
    let live = true;
    jobPostingsApi
      .list(job.id)
      .then((r) => {
        if (!live) return;
        setItems(r.items);
        setLoadError('');
      })
      .catch((e) => live && setLoadError(errorMessage(e)));
    return () => {
      live = false;
    };
  }, [job.id, job.status, reload]);

  const open = job.status === 'OPEN';
  const canRecord = canEdit && open;
  const liveCount = items?.filter((p) => p.status === 'LIVE').length ?? 0;
  const toTakeDown = items?.filter((p) => p.takeDown) ?? [];
  const done = (text: string) => {
    notify(text);
    setReload((n) => n + 1);
  };

  return (
    <Card>
      <CardHeader
        title="Where it's posted"
        sub={items ? (liveCount ? `Live on ${liveCount} board${liveCount === 1 ? '' : 's'}` : 'Not live on any job board') : undefined}
        action={
          canRecord ? (
            <Button size="sm" variant="primary" onClick={() => setForm({})}>
              Record a posting
            </Button>
          ) : undefined
        }
      />
      <div style={{ padding: '0 20px 18px', display: 'grid', gap: 14 }}>
        {loadError && (
          <div className="tx-err">
            The postings could not be loaded: {loadError}{' '}
            <button type="button" className="btn sm ghost" onClick={() => setReload((n) => n + 1)}>
              Try again
            </button>
          </div>
        )}
        {toTakeDown.length > 0 && (
          <div className="note-box hm-warn">
            <div>
              This job is {JOB_STATUS[job.status].toLowerCase()}, but {toTakeDown.length === 1 ? 'one posting is' : `${toTakeDown.length} postings are`} still live. Take{' '}
              {toTakeDown.length === 1 ? 'it' : 'them'} down on the board, then mark {toTakeDown.length === 1 ? 'it' : 'them'} removed here.
            </div>
          </div>
        )}

        {!items ? (
          !loadError && <div className="hm-col-empty">Loading…</div>
        ) : !items.length ? (
          <EmptyState
            icon={<JoinIcon />}
            title="Not recorded on any board"
            description={canRecord ? 'After you post the job on a board, record it here with the posting’s web address.' : 'Postings appear here once someone with Jobs → Edit records them.'}
          />
        ) : (
          <div className="hm-att">
            {items.map((p) => (
              <div key={p.id} className="hm-att-row" style={{ alignItems: 'flex-start', flexWrap: 'wrap' }}>
                <span className="hm-att-tx">
                  <b>
                    {p.label}{' '}
                    <a href={p.url} target="_blank" rel="noopener noreferrer" className="lnk" title={p.url} style={{ fontWeight: 500 }}>
                      {host(p.url)}
                    </a>
                  </b>
                  <small>
                    Posted {fmtDate(p.postedOn)} · recorded by {p.createdBy.name}
                  </small>
                </span>
                <span style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
                  <StatusBadge p={p} />
                  {p.takeDown && <span className="badge b-expired">Take down</span>}
                  {p.repost && (
                    <span className="badge b-info" title="The job is open again and nothing is live on this board">
                      Post again?
                    </span>
                  )}
                  {canEdit && p.status === 'LIVE' && (
                    <>
                      <Button size="sm" onClick={() => setForm({ posting: p })}>
                        Correct
                      </Button>
                      <Button size="sm" onClick={() => setRemoving(p)}>
                        Mark removed
                      </Button>
                    </>
                  )}
                  {canRecord && p.repost && (
                    <Button size="sm" variant="primary" onClick={() => setForm({ board: p.board, boardName: p.boardName ?? undefined })}>
                      Record new posting
                    </Button>
                  )}
                </span>
              </div>
            ))}
          </div>
        )}

        <div className="form-grid hm-form" style={{ marginTop: 4 }}>
          <div className="fg full">
            <label>Apply links for job boards</label>
            {!job.listed ? (
              <span className="hint">This job is not shown on the careers page, so applicants cannot apply from a board. Turn on “Show on careers page” in Edit job first.</span>
            ) : (
              <span className="hint">
                {open ? '' : `The job is ${JOB_STATUS[job.status].toLowerCase()}: these links show “no longer accepting applications” until it opens again. `}
                Use the board’s own link as the apply link, so applicants who come through it are labelled with that board.
              </span>
            )}
          </div>
          {job.listed &&
            POSTING_BOARDS.filter((b) => b.src).map((b) => <LinkBox key={b.id} label={`${b.label} apply link`} url={applyLink(origin, job.code, b.src)} />)}
          {job.listed && <LinkBox label="Other boards" url={applyLink(origin, job.code)} hint="Applicants through this link are labelled Careers Page." />}
          <div className="fg full">
            <div className="hm-share">
              <Button size="sm" onClick={async () => setCopied((await copy(jobText(job, applyLink(origin, job.code)))) ? 'copied' : 'manual')}>
                {copied === 'copied' ? 'Job text copied' : 'Copy job text for a job board'}
              </Button>
            </div>
            {copied === 'manual' && <span className="hint">Copy is blocked here: use the job description on the Details tab.</span>}
          </div>
        </div>
      </div>

      {form && (
        <PostingDrawer
          job={job}
          posting={form.posting}
          board={form.board}
          boardName={form.boardName}
          onClose={() => setForm(null)}
          onDone={(p, created) => {
            setForm(null);
            done(created ? `${p.label} posting recorded.` : `${p.label} posting corrected.`);
          }}
          onStale={() => {
            setForm(null);
            notify('Someone changed this posting a moment ago. It has been reloaded: check it and try again.', 'warn');
            setReload((n) => n + 1);
          }}
        />
      )}
      {removing && (
        <RemoveDialog
          job={job}
          posting={removing}
          onClose={() => setRemoving(null)}
          onDone={(p) => {
            setRemoving(null);
            done(`${p.label} posting marked ${p.removedReason === 'MISTAKE' ? 'as recorded by mistake' : 'taken down'}.`);
          }}
          onStale={() => {
            setRemoving(null);
            notify('Someone changed this posting a moment ago. It has been reloaded: check it and try again.', 'warn');
            setReload((n) => n + 1);
          }}
        />
      )}
    </Card>
  );
}

const stale = (e: unknown) => e instanceof ApiError && e.status === 409 && (e.code === 'job_posting.changed' || e.code === 'job_posting.removed');

/** Record a posting, or correct one while it is live. The board itself never changes: a posting on another board is a new record. */
function PostingDrawer({
  job,
  posting,
  board: startBoard,
  boardName: startName,
  onClose,
  onDone,
  onStale,
}: {
  job: JobData;
  posting?: JobPosting;
  board?: PostingBoard;
  boardName?: string;
  onClose: () => void;
  onDone: (p: JobPosting, created: boolean) => void;
  onStale: () => void;
}) {
  const today = todayISO();
  const [board, setBoard] = useState<PostingBoard | ''>(posting?.board ?? startBoard ?? '');
  const [boardName, setBoardName] = useState(posting?.boardName ?? startName ?? '');
  const [url, setUrl] = useState(posting?.url ?? '');
  const [postedOn, setPostedOn] = useState(posting?.postedOn ?? today);
  const [errors, setErrors] = useState<Partial<Record<'board' | 'boardName' | 'url' | 'postedOn', string>>>({});
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    if (busy) return;
    const name = boardName.trim();
    const address = url.trim();
    const e: typeof errors = {};
    if (!board) e.board = 'Choose the board.';
    if (board === 'OTHER' && !name) e.boardName = 'Name the board.';
    if (!/^https?:\/\/\S+$/i.test(address)) e.url = 'Paste the posting’s web address, starting with https://';
    else if (address.length > 2048) e.url = 'The address is too long.';
    if (!postedOn) e.postedOn = 'Choose the day it was posted.';
    else if (postedOn > today) e.postedOn = 'The day it was posted cannot be in the future.';
    setErrors(e);
    if (Object.keys(e).length || !board) return;
    setBusy(true);
    setError('');
    try {
      if (posting) {
        onDone(
          await jobPostingsApi.update(job.id, posting.id, {
            updatedAt: posting.updatedAt,
            ...(board === 'OTHER' && name !== posting.boardName ? { boardName: name } : {}),
            ...(address !== posting.url ? { url: address } : {}),
            ...(postedOn !== posting.postedOn ? { postedOn } : {}),
          }),
          false,
        );
      } else {
        onDone(await jobPostingsApi.create(job.id, { board, ...(board === 'OTHER' ? { boardName: name } : {}), url: address, postedOn }), true);
      }
    } catch (err) {
      if (stale(err)) return onStale();
      setError(errorMessage(err));
      setBusy(false);
    }
  };

  return (
    <Drawer
      open
      onClose={onClose}
      title={posting ? `Correct the ${posting.label} posting` : 'Record a posting'}
      description={`${job.code} · ${job.title} · a record of where the job is posted; nothing is sent to the board.`}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" disabled={busy} onClick={() => void submit()}>
            {busy ? 'Saving…' : posting ? 'Save correction' : 'Record posting'}
          </Button>
        </>
      }
    >
      {error && (
        <div className="tx-err" style={{ marginBottom: 12 }}>
          {error}
        </div>
      )}
      <div className="form-grid hm-form">
        <Fg label="Board" required error={errors.board} hint={posting ? 'Fixed: a posting on another board is a new record.' : undefined} full>
          <select value={board} disabled={!!posting} onChange={(e) => setBoard(e.target.value as PostingBoard)}>
            <option value="">Choose…</option>
            {POSTING_BOARDS.map((b) => (
              <option key={b.id} value={b.id}>
                {b.label}
              </option>
            ))}
          </select>
        </Fg>
        {board === 'OTHER' && (
          <Fg label="Board name" required error={errors.boardName} full>
            <input value={boardName} maxLength={60} onChange={(e) => setBoardName(e.target.value)} placeholder="e.g. GulfTalent" />
          </Fg>
        )}
        <Fg label="Posting address" required error={errors.url} hint="The job's page on the board, so anyone can open it." full>
          <input type="url" value={url} maxLength={2048} onChange={(e) => setUrl(e.target.value)} placeholder="https://" />
        </Fg>
        <Fg label="Posted on" required error={errors.postedOn}>
          <DateField value={postedOn} max={today} onChange={(e) => setPostedOn(e.target.value)} />
        </Fg>
      </div>
    </Drawer>
  );
}

/** Mark a live posting removed: taken down on the board, or recorded by mistake. Final. */
function RemoveDialog({ job, posting, onClose, onDone, onStale }: { job: JobData; posting: JobPosting; onClose: () => void; onDone: (p: JobPosting) => void; onStale: () => void }) {
  const today = todayISO();
  const [reason, setReason] = useState<PostingRemoval>('TAKEN_DOWN');
  const [removedOn, setRemovedOn] = useState(today);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const confirm = async () => {
    if (busy) return;
    if (reason === 'TAKEN_DOWN') {
      if (!removedOn) return setError('Choose the day it was taken down.');
      if (removedOn > today) return setError('The day it was taken down cannot be in the future.');
      if (removedOn < posting.postedOn) return setError('The day it was taken down cannot be before the day it was posted.');
    }
    setBusy(true);
    try {
      onDone(await jobPostingsApi.remove(job.id, posting.id, { updatedAt: posting.updatedAt, reason, ...(reason === 'TAKEN_DOWN' ? { removedOn } : {}) }));
    } catch (e) {
      if (stale(e)) return onStale();
      setError(errorMessage(e));
      setBusy(false);
    }
  };

  return (
    <ConfirmDialog
      open
      danger
      title={`Mark the ${posting.label} posting removed?`}
      confirmLabel={busy ? 'Saving…' : 'Mark removed'}
      onCancel={onClose}
      onConfirm={() => void confirm()}
      message={
        <div style={{ display: 'grid', gap: 10, textAlign: 'left' }}>
          <span>This only updates the record: take the job down on {posting.label} yourself. A removed posting cannot be changed again.</span>
          <label style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: 13 }}>
            <input type="radio" name="removal" checked={reason === 'TAKEN_DOWN'} onChange={() => setReason('TAKEN_DOWN')} /> Taken down on the board
          </label>
          <label style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: 13 }}>
            <input type="radio" name="removal" checked={reason === 'MISTAKE'} onChange={() => setReason('MISTAKE')} /> Recorded by mistake (it was never posted there)
          </label>
          {reason === 'TAKEN_DOWN' && (
            <label style={{ display: 'grid', gap: 4, fontSize: 13, fontWeight: 600 }}>
              Taken down on
              <DateField
                value={removedOn}
                min={posting.postedOn}
                max={today}
                onChange={(e) => {
                  setRemovedOn(e.target.value);
                  setError('');
                }}
              />
            </label>
          )}
          {error && <span style={RED}>{error}</span>}
        </div>
      }
    />
  );
}

/** Dashboard: live postings on jobs that are no longer open, one row per job (Jobs → View, scoped by the server). */
export function TakeDownCard() {
  const [items, setItems] = useState<TakeDownPosting[] | null>(null);
  const [loadError, setLoadError] = useState('');

  useEffect(() => {
    let live = true;
    jobPostingsApi
      .takeDown()
      .then((r) => live && setItems(r.items))
      .catch((e) => {
        if (!live) return;
        // No Jobs access after all: leave the card out.
        if (e instanceof ApiError && e.status === 403) setItems([]);
        else setLoadError(errorMessage(e));
      });
    return () => {
      live = false;
    };
  }, []);

  if (loadError) {
    return (
      <Card>
        <CardHeader title="Postings to take down" />
        <div className="tx-err" style={{ margin: '0 20px 18px' }}>
          They could not be loaded: {loadError}
        </div>
      </Card>
    );
  }
  if (!items?.length) return null;

  const jobs = new Map<string, { job: TakeDownPosting['job']; boards: string[] }>();
  for (const p of items) {
    const j = jobs.get(p.job.id) ?? { job: p.job, boards: [] };
    j.boards.push(p.label);
    jobs.set(p.job.id, j);
  }

  return (
    <Card>
      <CardHeader title="Postings to take down" sub={`${items.length} live posting${items.length === 1 ? '' : 's'} on jobs no longer open, in every location`} />
      <div className="hm-att">
        {[...jobs.values()].map(({ job, boards }) => (
          <Link key={job.id} href={`/hiring/jobs/${job.id}`} className="hm-att-row">
            <span className="hm-att-ic red">
              <WarnIcon />
            </span>
            <span className="hm-att-tx">
              <b>
                {job.code} · {job.title}
              </b>
              <small>
                {JOB_STATUS[job.status]} · still live on {boards.join(', ')}
              </small>
            </span>
            <ChevronRightIcon />
          </Link>
        ))}
      </div>
    </Card>
  );
}
