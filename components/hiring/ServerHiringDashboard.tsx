'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { Card, CardHeader, EmptyState, Button } from '@/components/ui/Card';
import { StatStrip } from '@/components/ui/StatStrip';
import { ChevronRightIcon, ClockIcon, FileTextIcon, InboxIcon, JoinIcon, PeopleIcon, PlusIcon, ReportsIcon, StarIcon } from '@/components/icons';
import { Banner, HiringHeader, InterviewBadge, StageBadge, fmtDate, useHiringLocation } from '@/components/hiring/HiringBits';
import { type InterviewTarget, ServerInterviewDrawer } from '@/components/hiring/ServerInterviewForm';
import { TakeDownCard } from '@/components/hiring/ServerJobPostings';
import { ApiError, errorMessage } from '@/lib/api';
import { can } from '@/lib/access';
import { usePermissions } from '@/lib/auth';
import { EXIT_OF, ROUND_OF, STAGE_OF, type ServerStage, stepLabel } from '@/lib/candidatesApi';
import { MODE_OF, STATUS_OF } from '@/lib/interviewsApi';
import { type HiringDashboard, type StageCount, hiringReportsApi } from '@/lib/hiringReportsApi';

/* The hiring dashboard from the backend (local development), as app/hiring/dashboard/page.tsx: one call
   (GET /hiring/dashboard) for the chosen location, all time. Each section comes only with its page's permission —
   approvals (Requisitions), jobs, pipeline (Candidates), interviews, offers — and is left out without it; without full
   hiring access every figure covers your own jobs only (BR-HIR-022). The figures follow BR-HIR-044/045 and are worked
   out on the server. The header buttons follow Requisitions / Candidates / Interviews → Add. */

const STAGES: readonly ServerStage[] = ['APPLIED', 'SCREENING', 'TECHNICAL_INTERVIEW', 'HR_INTERVIEW', 'OFFER', 'HIRED'];
const STAGE_SHORT: Record<ServerStage, string> = { APPLIED: 'Applied', SCREENING: 'Screening', TECHNICAL_INTERVIEW: 'Technical', HR_INTERVIEW: 'HR round', OFFER: 'Offer', HIRED: 'Hired' };

const countOf = (list: StageCount[], st: ServerStage) => list.find((x) => x.stage === st)?.count ?? 0;
/** Today at a location (its own calendar). */
const todayAt = (timezone: string) => new Date().toLocaleDateString('en-CA', { timeZone: timezone });
/** Server instants, in the viewer's local time. */
const stamp = (iso: string) => `${fmtDate(new Date(iso).toLocaleDateString('en-CA'))}, ${new Date(iso).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}`;
const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;
/** Open jobs shown on the dashboard; the rest are on the Jobs page. */
const JOBS_SHOWN = 10;

type Tone = 'amber' | 'blue' | 'red' | 'green';

export function ServerHiringDashboard() {
  const { loc } = useHiringLocation();
  // Another location has other figures: start afresh.
  return <Dashboard key={loc} loc={loc} />;
}

function Dashboard({ loc }: { loc: string }) {
  const perms = usePermissions() ?? [];
  const full = can(perms, 'hiring:recruiting:jobs') && can(perms, 'hiring:requisitions:requisitions');
  const canSchedule = can(perms, 'hiring:recruiting:interviews', 'add');
  const canAddCandidate = can(perms, 'hiring:recruiting:candidates', 'add');
  const canRaise = can(perms, 'hiring:requisitions:requisitions', 'add');
  const seesReports = full && can(perms, 'hiring:reports:hiring-reports');
  const [d, setD] = useState<HiringDashboard | null>(null);
  const [loadError, setLoadError] = useState('');
  const [noAccess, setNoAccess] = useState(false);
  const [reload, setReload] = useState(0);
  const [msg, setMsg] = useState('');
  const [scheduling, setScheduling] = useState<{ target?: InterviewTarget } | null>(null);

  useEffect(() => {
    let live = true;
    hiringReportsApi
      .dashboard(loc)
      .then((x) => {
        if (!live) return;
        setD(x);
        setLoadError('');
      })
      .catch((e) => {
        if (!live) return;
        if (e instanceof ApiError && e.status === 403) setNoAccess(true);
        else setLoadError(errorMessage(e));
      });
    return () => {
      live = false;
    };
  }, [loc, reload]);

  const header = (
    <div className="hm-banner">
      <HiringHeader
        title="Hiring dashboard"
        description="Headcount approved, candidates in the pipeline, interviews and offers, in one place."
        actions={
          <>
            {canSchedule && (
              <Button onClick={() => setScheduling({})}>
                <ClockIcon /> Schedule interview
              </Button>
            )}
            {canAddCandidate && (
              <Link href="/hiring/candidates?add=1">
                <Button>
                  <PlusIcon /> Add candidate
                </Button>
              </Link>
            )}
            {canRaise && (
              <Link href="/hiring/requisitions?new=1">
                <Button variant="primary">
                  <PlusIcon /> New requisition
                </Button>
              </Link>
            )}
          </>
        }
        bar={!full ? <span className="hm-foot-inline">Showing your own requisitions and jobs</span> : undefined}
      />
    </div>
  );

  if (noAccess) {
    return (
      <div className="hm-page hm-dash">
        {header}
        <Card>
          <EmptyState icon={<InboxIcon />} title="No hiring access" description="The hiring dashboard is for people who work on requisitions, jobs, candidates, interviews or offers." />
        </Card>
      </div>
    );
  }

  const { approvals, jobs, pipeline, interviews, offers } = d ?? { approvals: null, jobs: null, pipeline: null, interviews: null, offers: null };

  const attention: { key: string; icon: React.ReactNode; title: string; sub: string; href: string; tone: Tone }[] = [
    ...(approvals?.items ?? []).map((r) => ({
      key: r.id,
      icon: <InboxIcon />,
      title: `${r.code} awaits your approval`,
      sub: `${r.title} · ${plural(r.positions, 'position')} · ${r.department.name}`,
      href: `/hiring/requisitions/${r.id}`,
      tone: 'amber' as const,
    })),
    ...(interviews?.upcoming ?? [])
      .filter((i) => i.date === todayAt(i.timezone))
      .map((i) => ({ key: i.id, icon: <ClockIcon />, title: `Interview today at ${i.time}`, sub: `${i.candidate.name} · ${ROUND_OF[i.round]} · ${MODE_OF[i.mode]}`, href: '/hiring/interviews', tone: 'blue' as const })),
    ...(offers?.expiring ?? []).map((o) => {
      const left = o.daysLeft ?? 0;
      return {
        key: o.offerId,
        icon: <FileTextIcon />,
        title: left < 0 ? `${o.code} expired yesterday` : `${o.code} expires ${left === 0 ? 'today' : `in ${plural(left, 'day')}`}`,
        sub: `${o.candidate.name} · offer sent, no answer yet`,
        href: '/hiring/offers',
        tone: 'red' as const,
      };
    }),
    ...(offers?.readyToOnboard ?? []).map((o) => ({ key: `r-${o.offerId}`, icon: <JoinIcon />, title: 'Accepted offer ready for onboarding', sub: `${o.candidate.name} · joins ${fmtDate(o.date)}`, href: '/hiring/offers', tone: 'green' as const })),
  ];
  const moreApprovals = approvals ? approvals.total - approvals.items.length : 0;
  const funnel = pipeline?.funnel ?? [];
  const top = Math.max(1, countOf(funnel, 'APPLIED'));

  return (
    <div className="hm-page hm-dash">
      {header}
      {msg && <Banner onClose={() => setMsg('')}>{msg}</Banner>}
      {loadError && (
        <Banner tone="warn">
          The dashboard could not be loaded: {loadError}{' '}
          <button type="button" className="btn sm ghost" onClick={() => setReload((n) => n + 1)}>
            Try again
          </button>
        </Banner>
      )}

      {d && (
        <StatStrip
          items={[
            ...(jobs ? [{ label: 'Open positions', value: jobs.openPositions, icon: <JoinIcon />, tone: 'blue' as const, hint: plural(jobs.openJobs, 'open job'), href: '/hiring/jobs' }] : []),
            ...(pipeline ? [{ label: 'Active candidates', value: pipeline.activeCandidates, icon: <PeopleIcon />, tone: 'purple' as const, hint: 'In the pipeline now', href: '/hiring/candidates' }] : []),
            ...(interviews ? [{ label: 'Interviews this week', value: interviews.thisWeek, icon: <ClockIcon />, tone: 'amber' as const, hint: `${interviews.today} today`, href: '/hiring/interviews' }] : []),
            ...(offers
              ? [
                  { label: 'Offers pending', value: offers.pending, icon: <FileTextIcon />, tone: 'teal' as const, hint: 'Draft or awaiting reply', href: '/hiring/offers' },
                  { label: 'Avg. time-to-hire', value: offers.averageDaysToHire === null ? '—' : `${offers.averageDaysToHire} days`, icon: <StarIcon />, tone: 'green' as const, hint: 'Applied to offer accepted' },
                  { label: 'Offer acceptance', value: offers.acceptanceRate === null ? '—' : `${offers.acceptanceRate}%`, icon: <ReportsIcon />, tone: 'gray' as const, hint: plural(offers.answered, 'answered offer') },
                ]
              : []),
          ]}
        />
      )}

      {!d ? (
        !loadError && (
          <Card>
            <div className="hm-col-empty" style={{ padding: '18px 20px' }}>
              Loading…
            </div>
          </Card>
        )
      ) : (
        <>
          <div className="hm-grid">
            <Card>
              <CardHeader title="Needs attention" sub={attention.length ? plural(attention.length + moreApprovals, 'item') : 'Nothing is waiting on you'} />
              {!attention.length ? (
                <EmptyState icon={<StarIcon />} title="All clear" description="No approvals, interviews or offers need action right now." />
              ) : (
                <div className="hm-att">
                  {attention.map((a) => (
                    <Link key={a.key} href={a.href} className="hm-att-row">
                      <span className={`hm-att-ic ${a.tone}`}>{a.icon}</span>
                      <span className="hm-att-tx">
                        <b>{a.title}</b>
                        <small>{a.sub}</small>
                      </span>
                      <ChevronRightIcon />
                    </Link>
                  ))}
                  {moreApprovals > 0 && (
                    <Link href="/hiring/requisitions" className="hm-att-row">
                      <span className="hm-att-ic amber">
                        <InboxIcon />
                      </span>
                      <span className="hm-att-tx">
                        <b>{plural(moreApprovals, 'more requisition')} awaiting your approval</b>
                        <small>Open Requisitions to see them all</small>
                      </span>
                      <ChevronRightIcon />
                    </Link>
                  )}
                </div>
              )}
            </Card>

            {interviews && (
              <Card>
                <CardHeader title="Upcoming interviews" sub={`Next ${interviews.upcoming.length} scheduled`} action={<Link href="/hiring/interviews" className="lnk">All interviews →</Link>} />
                {!interviews.upcoming.length ? (
                  <EmptyState icon={<ClockIcon />} title="No interviews scheduled" description="Schedule one from a candidate or the pipeline." />
                ) : (
                  <div className="hm-att">
                    {interviews.upcoming.map((i) => (
                      <Link key={i.id} href={pipeline ? `/hiring/candidates/${i.candidate.id}` : '/hiring/interviews'} className="hm-att-row">
                        <span className="hm-att-ic blue">
                          <ClockIcon />
                        </span>
                        <span className="hm-att-tx">
                          <b>{i.candidate.name}</b>
                          <small>
                            {ROUND_OF[i.round]} · {fmtDate(i.date)} {i.time} · {i.panel.map((p) => p.name).join(', ')}
                          </small>
                        </span>
                        <InterviewBadge status={STATUS_OF[i.status]} />
                      </Link>
                    ))}
                  </div>
                )}
              </Card>
            )}
          </div>

          {jobs && <TakeDownCard />}

          {pipeline && (
            <Card>
              <CardHeader
                title="Waiting for an interview"
                sub={pipeline.waitingForInterviewTotal ? `${plural(pipeline.waitingForInterviewTotal, 'candidate')} with no interview booked` : 'Everyone past screening has an interview booked'}
              />
              {!pipeline.waitingForInterview.length ? (
                <EmptyState icon={<ClockIcon />} title="Nobody is waiting" description="Candidates you move to Screening, Technical or HR interview appear here until an interview is booked." />
              ) : (
                <div className="hm-att">
                  {pipeline.waitingForInterview.map((w) => (
                    <div key={w.applicationId} className="hm-att-row">
                      <span className="hm-att-ic blue">
                        <ClockIcon />
                      </span>
                      <Link href={`/hiring/candidates/${w.candidate.id}`} className="hm-att-tx">
                        <b>{w.candidate.name}</b>
                        <small>
                          {w.job.title} · {STAGE_OF[w.stage]}
                        </small>
                      </Link>
                      {canSchedule && (
                        <Button
                          size="sm"
                          variant="primary"
                          onClick={() => setScheduling({ target: { applicationId: w.applicationId, candidateName: w.candidate.name, jobId: w.job.id, jobTitle: w.job.title, stage: w.stage, locationId: loc } })}
                        >
                          Schedule
                        </Button>
                      )}
                    </div>
                  ))}
                  {pipeline.waitingForInterviewTotal > pipeline.waitingForInterview.length && canSchedule && (
                    <Button variant="ghost" onClick={() => setScheduling({})} style={{ margin: '8px 18px' }}>
                      {pipeline.waitingForInterviewTotal - pipeline.waitingForInterview.length} more: choose from the list
                    </Button>
                  )}
                </div>
              )}
            </Card>
          )}

          {(jobs || pipeline) && (
            <div className="hm-grid hm-grid-wide">
              {jobs && (
                <Card>
                  <CardHeader title="Open jobs" sub={`${jobs.openJobs} in ${loc === 'Kochi' ? 'India' : 'the UAE'}`} action={<Link href="/hiring/jobs" className="lnk">All jobs →</Link>} />
                  {!jobs.items.length ? (
                    <EmptyState icon={<JoinIcon />} title="No open jobs" description="Approve a requisition and create a job from it to start hiring." />
                  ) : (
                    <div className="hm-jobs one">
                      {jobs.items.slice(0, JOBS_SHOWN).map((j) => (
                        <Link key={j.id} href={`/hiring/jobs/${j.id}`} className="hm-job">
                          <div className="hm-job-top">
                            <div>
                              <div className="nm">{j.title}</div>
                              <div className="sb">
                                {j.code} · {j.department}
                              </div>
                            </div>
                            <span className="hm-fill">
                              {j.filled}/{j.positions} filled
                            </span>
                          </div>
                          <div className="hm-stages" aria-label="Candidates per stage">
                            {STAGES.map((st) => {
                              const n = countOf(j.byStage, st);
                              return (
                                <span key={st} className={n ? 'on' : ''} title={`${STAGE_OF[st]}: ${n}`}>
                                  <b>{n}</b>
                                  <small>{STAGE_SHORT[st]}</small>
                                </span>
                              );
                            })}
                          </div>
                        </Link>
                      ))}
                      {jobs.items.length > JOBS_SHOWN && (
                        <Link href="/hiring/jobs" style={{ color: 'var(--primary)', fontWeight: 600, textDecoration: 'none', padding: '4px 2px' }}>
                          {plural(jobs.items.length - JOBS_SHOWN, 'more open job')} on the Jobs page →
                        </Link>
                      )}
                    </div>
                  )}
                </Card>
              )}

              {pipeline && (
                <Card>
                  <CardHeader title="Pipeline funnel" sub="Candidates who reached each stage" action={seesReports ? <Link href="/hiring/reports" className="lnk">Reports →</Link> : undefined} />
                  {!countOf(funnel, 'APPLIED') ? (
                    <EmptyState icon={<ReportsIcon />} title="No applications yet" description="The funnel fills in as candidates are added." />
                  ) : (
                    <div className="hm-funnel">
                      {STAGES.map((st, i) => {
                        const n = countOf(funnel, st);
                        const before = i ? countOf(funnel, STAGES[i - 1]) : 0;
                        return (
                          <div key={st} className="hm-funnel-row">
                            <span className="l">{STAGE_OF[st]}</span>
                            <span className="bar">
                              <i style={{ width: `${(n / top) * 100}%` }} />
                            </span>
                            <span className="n">
                              {n}
                              <small>{i === 0 ? '' : before ? `${Math.round((n / before) * 100)}%` : '—'}</small>
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </Card>
              )}
            </div>
          )}

          {pipeline && (
            <Card className="row-gap">
              <CardHeader title="Recent pipeline activity" sub="Latest stage changes" />
              {!pipeline.activity.length ? (
                <EmptyState icon={<StarIcon />} title="No activity yet" description="Stage changes appear here as candidates move." />
              ) : (
                <div className="hm-feed">
                  {pipeline.activity.map((h) => (
                    <div key={h.id} className="hm-feed-row">
                      <span className="dotm" />
                      <div>
                        <b>{h.candidate.name}</b> {stepLabel(h.from)} → <b>{stepLabel(h.to)}</b>
                        <small>
                          {h.job.title} · by {h.by} · {stamp(h.at)}
                        </small>
                      </div>
                      <StageBadge stage={STAGE_OF[h.stage]} exit={h.exit ? EXIT_OF[h.exit] : undefined} />
                    </div>
                  ))}
                </div>
              )}
            </Card>
          )}
        </>
      )}

      <ServerInterviewDrawer
        open={!!scheduling}
        target={scheduling?.target}
        onClose={() => setScheduling(null)}
        onDone={(i) => {
          setScheduling(null);
          setMsg(`${ROUND_OF[i.round]} scheduled for ${i.candidate.name} on ${fmtDate(i.date)} at ${i.time}.`);
          setReload((n) => n + 1);
        }}
      />
    </div>
  );
}
