'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { Card, CardHeader, EmptyState, Button } from '@/components/ui/Card';
import { StatStrip } from '@/components/ui/StatStrip';
import { CheckIcon, ClockIcon, PlusIcon, UserIcon } from '@/components/icons';
import { Banner, HiringHeader, InterviewBadge, TZ_LABEL, fmtDate, useHiringLocation } from '@/components/hiring/HiringBits';
import { ServerInterviewDrawer } from '@/components/hiring/ServerInterviewForm';
import { FeedbackLinkOnce } from '@/components/hiring/ServerCandidateFeedback';
import { useStageMailPrompt } from '@/components/hiring/StageMailPrompt';
import { Drawer } from '@/components/ui/Drawer';
import type { CompletedFeedbackRequest } from '@/lib/candidateFeedbackApi';
import type { StageMail } from '@/lib/mailApi';
import { errorMessage } from '@/lib/api';
import { can } from '@/lib/access';
import { usePermissions } from '@/lib/auth';
import { ROUND_OF } from '@/lib/candidatesApi';
import { type InterviewSummary, type InterviewWhen, MODE_OF, STATUS_OF, type ServerInterview, interviewsApi } from '@/lib/interviewsApi';

/* The Interviews page from the backend (local development). The same screen as app/hiring/interviews/page.tsx, but the
   server filters (upcoming = scheduled and not yet over; awaiting = still scheduled but over), sorts and pages the list and counts the strip at the top, over
   the interviews the caller may see in the chosen location: every one with full hiring access, otherwise those on
   their own jobs (BR-HIR-022). Reschedule, Mark done and Cancel follow each row's viewer.canEdit. */

const PAGE_SIZE = 50;
const FILTERS: { when: InterviewWhen; label: string }[] = [
  { when: 'upcoming', label: 'Upcoming' },
  { when: 'awaiting', label: 'Waiting for an outcome' },
  { when: 'past', label: 'Past & closed' },
  { when: 'all', label: 'All' },
];

export function ServerInterviews() {
  const { loc } = useHiringLocation();
  // Another location has other interviews: start afresh.
  return <InterviewList key={loc} loc={loc} />;
}

function InterviewList({ loc }: { loc: string }) {
  const perms = usePermissions() ?? [];
  const canAdd = can(perms, 'hiring:recruiting:interviews', 'add');
  const seesCandidates = can(perms, 'hiring:recruiting:candidates');
  const full = can(perms, 'hiring:recruiting:jobs') && can(perms, 'hiring:requisitions:requisitions');
  const [when, setWhen] = useState<InterviewWhen>('upcoming');
  const [page, setPage] = useState(1);
  const [rows, setRows] = useState<{ items: ServerInterview[]; total: number } | null>(null);
  const [summary, setSummary] = useState<InterviewSummary | null>(null);
  const [loadError, setLoadError] = useState('');
  const [reload, setReload] = useState(0);
  const [msg, setMsg] = useState<{ text: string; tone: 'info' | 'warn' } | null>(null);
  const [scheduling, setScheduling] = useState(false);
  const [editing, setEditing] = useState<ServerInterview | null>(null);
  const [busy, setBusy] = useState(false);
  // Q28: completing an interview may ask the candidate for feedback — the link is shown once, then its email.
  const [asked, setAsked] = useState<{ name: string; round: string; request: CompletedFeedbackRequest; mail: StageMail | null } | null>(null);
  const mail = useStageMailPrompt();

  useEffect(() => {
    let live = true;
    interviewsApi
      .list({ when, locationId: loc, page, pageSize: PAGE_SIZE })
      .then((r) => {
        if (!live) return;
        // The last row of the last page was closed: show the page before.
        if (!r.items.length && page > 1) return setPage(page - 1);
        setRows(r);
        setLoadError('');
      })
      .catch((e) => live && setLoadError(errorMessage(e)));
    return () => {
      live = false;
    };
  }, [loc, when, page, reload]);

  useEffect(() => {
    let live = true;
    interviewsApi
      .summary(loc)
      .then((s) => live && setSummary(s))
      .catch(() => live && setSummary(null));
    return () => {
      live = false;
    };
  }, [loc, reload]);

  const refresh = (text: string, tone: 'info' | 'warn' = 'info') => {
    setMsg({ text, tone });
    setReload((n) => n + 1);
  };

  const close = async (i: ServerInterview, action: 'complete' | 'cancel') => {
    if (busy) return;
    setBusy(true);
    try {
      let request: CompletedFeedbackRequest | null = null;
      let made: StageMail | null = null;
      if (action === 'complete') {
        const done = await interviewsApi.complete(i.id);
        request = done.candidateFeedback;
        made = done.mail;
      } else await interviewsApi.cancel(i.id);
      refresh(
        `${i.candidate.name}'s ${ROUND_OF[i.round].toLowerCase()} was ${action === 'complete' ? 'marked completed' : 'cancelled'}.${request ? ' The candidate is asked for feedback on it.' : ''}`,
      );
      if (request) setAsked({ name: i.candidate.name, round: ROUND_OF[i.round], request, mail: made });
    } catch (e) {
      // Someone else may have changed it: show the list as it is now.
      refresh(errorMessage(e), 'warn');
    } finally {
      setBusy(false);
    }
  };

  const lastPage = rows ? Math.max(1, Math.ceil(rows.total / PAGE_SIZE)) : 1;

  return (
    <div className="hm-page">
      <HiringHeader
        title="Interviews"
        description={`${full ? 'Every interview for this location' : 'Interviews for your jobs'}. Times are in ${TZ_LABEL[loc] ?? 'the local time zone'}.`}
        actions={
          canAdd ? (
            <Button variant="primary" onClick={() => setScheduling(true)}>
              <PlusIcon /> Schedule interview
            </Button>
          ) : undefined
        }
      />
      {msg && (
        <Banner tone={msg.tone} onClose={() => setMsg(null)}>
          {msg.text}
        </Banner>
      )}
      {loadError && (
        <Banner tone="warn">
          Interviews could not be loaded: {loadError}{' '}
          <button type="button" className="btn sm ghost" onClick={() => setReload((n) => n + 1)}>
            Try again
          </button>
        </Banner>
      )}

      {!!summary?.awaitingOutcome && when !== 'awaiting' && (
        <Banner tone="warn">
          {summary.awaitingOutcome === 1 ? '1 interview is over but still scheduled' : `${summary.awaitingOutcome} interviews are over but still scheduled`}. {summary.awaitingOutcome === 1 ? 'Mark it done or cancel it' : 'Mark each one done or cancel it'}: the
          candidate&apos;s feedback request (when the job asks for one) goes out only once it is marked done.{' '}
          <button
            type="button"
            className="btn sm ghost"
            onClick={() => {
              setWhen('awaiting');
              setPage(1);
            }}
          >
            Show {summary.awaitingOutcome === 1 ? 'it' : 'them'}
          </button>
        </Banner>
      )}

      <StatStrip
        items={[
          { label: 'Today', value: summary?.today ?? '—', icon: <ClockIcon />, tone: 'amber', hint: 'Scheduled today' },
          { label: 'This week', value: summary?.thisWeek ?? '—', icon: <UserIcon />, tone: 'blue', hint: 'Next 7 days' },
          { label: 'Upcoming', value: summary?.upcoming ?? '—', icon: <ClockIcon />, tone: 'purple', hint: 'All scheduled' },
          { label: 'Completed', value: summary?.completed ?? '—', icon: <CheckIcon />, tone: 'green', hint: 'Done so far' },
        ]}
      />

      <Card>
        <CardHeader title="Interview schedule" sub={rows ? `${rows.total} shown` : 'Loading…'} />
        <div className="tbar">
          {FILTERS.map((f) => (
            <button
              key={f.when}
              type="button"
              className={`chip ${when === f.when ? 'tx-chip-on' : ''}`}
              onClick={() => {
                setWhen(f.when);
                setPage(1);
              }}
            >
              {f.label}
            </button>
          ))}
        </div>
        {!rows ? (
          !loadError && <div className="hm-col-empty" style={{ padding: '4px 20px 18px' }}>Loading…</div>
        ) : !rows.items.length ? (
          <EmptyState icon={<ClockIcon />} title="No interviews here" description="Schedule one from a candidate, the pipeline, or the button above." />
        ) : (
          <>
            <div className="tx-scroll wide">
              <table>
                <thead>
                  <tr>
                    <th>Candidate</th>
                    <th>Round</th>
                    <th>When</th>
                    <th>Panel</th>
                    <th>Status</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {rows.items.map((i) => {
                    const live = i.status === 'SCHEDULED';
                    const who = (
                      <>
                        <div style={{ fontWeight: 600 }}>{i.candidate.name}</div>
                        <div className="tx-s faint">{i.job.title}</div>
                      </>
                    );
                    return (
                      <tr key={i.id}>
                        <td>
                          {seesCandidates ? (
                            <Link href={`/hiring/candidates/${i.candidate.id}`} className="hm-link">
                              {who}
                            </Link>
                          ) : (
                            who
                          )}
                        </td>
                        <td>
                          {ROUND_OF[i.round]}
                          <div className="tx-s faint">
                            {MODE_OF[i.mode]} · {i.durationMin} min
                          </div>
                        </td>
                        <td className="mono">
                          {fmtDate(i.date)}
                          <div className="tx-s faint">
                            {i.time}
                            {i.rescheduleCount ? ` · moved ${i.rescheduleCount}×` : ''}
                          </div>
                        </td>
                        <td>{i.panel.map((p) => p.name).join(', ')}</td>
                        <td>
                          <InterviewBadge status={STATUS_OF[i.status]} />
                        </td>
                        <td style={{ textAlign: 'right' }}>
                          <div className="hm-rowact">
                            {live && i.link && (
                              <a href={i.link} target="_blank" rel="noreferrer" className="btn sm ghost">
                                Join
                              </a>
                            )}
                            {i.viewer.canEdit && (
                              <>
                                <Button size="sm" onClick={() => setEditing(i)} disabled={busy}>
                                  Reschedule
                                </Button>
                                <Button size="sm" onClick={() => close(i, 'complete')} disabled={busy}>
                                  Mark done
                                </Button>
                                <Button size="sm" variant="ghost" onClick={() => close(i, 'cancel')} disabled={busy}>
                                  Cancel
                                </Button>
                              </>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            {rows.total > PAGE_SIZE && (
              <div className="pl-pager">
                <span className="tx-s faint">
                  {(page - 1) * PAGE_SIZE + 1}–{Math.min(rows.total, page * PAGE_SIZE)} of {rows.total}
                </span>
                <span className="sp" />
                <button type="button" className="chip" disabled={page <= 1} onClick={() => setPage(page - 1)}>
                  ← Previous
                </button>
                <span className="tx-s">
                  Page {page} of {lastPage}
                </span>
                <button type="button" className="chip" disabled={page >= lastPage} onClick={() => setPage(page + 1)}>
                  Next →
                </button>
              </div>
            )}
          </>
        )}
      </Card>

      {asked && (
        <Drawer
          open
          variant="modal"
          title="Candidate feedback"
          description={`${asked.name} is asked how the ${asked.round.toLowerCase()} went for them.`}
          onClose={() => {
            const m = asked.mail;
            setAsked(null);
            mail.prompt(m);
          }}
          footer={
            <Button
              variant="primary"
              onClick={() => {
                const m = asked.mail;
                setAsked(null);
                mail.prompt(m);
              }}
            >
              {asked.mail?.status === 'DRAFT' ? 'Next: the email' : 'Done'}
            </Button>
          }
        >
          <FeedbackLinkOnce linkUrl={asked.request.linkUrl} lastDay={asked.request.linkLastDay} />
          {!asked.mail && <p className="tx-s faint">No feedback email is made while that stage email is off: send the link yourself.</p>}
        </Drawer>
      )}
      {mail.dialog}

      <ServerInterviewDrawer
        open={(scheduling && canAdd) || !!editing}
        interview={editing ?? undefined}
        onClose={() => {
          setScheduling(false);
          setEditing(null);
        }}
        onDone={(i, rescheduled) => {
          setScheduling(false);
          setEditing(null);
          refresh(rescheduled ? `Interview moved to ${fmtDate(i.date)} at ${i.time}.` : `${ROUND_OF[i.round]} scheduled for ${fmtDate(i.date)} at ${i.time}.`);
        }}
      />
    </div>
  );
}
