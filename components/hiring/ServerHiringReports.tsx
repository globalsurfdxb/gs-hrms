'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { Card, CardHeader, EmptyState, Button } from '@/components/ui/Card';
import { StatStrip } from '@/components/ui/StatStrip';
import { ClockIcon, DownloadIcon, PeopleIcon, ReportsIcon, StarIcon, UserXIcon } from '@/components/icons';
import { Banner, HiringHeader, useHiringLocation } from '@/components/hiring/HiringBits';
import { FeedbackReportSection } from '@/components/hiring/FeedbackResults';
import { ApiError, errorMessage, saveBlob } from '@/lib/api';
import { SOURCE_OF, STAGE_OF, type ServerStage } from '@/lib/candidatesApi';
import { type HiringReport, hiringReportsApi } from '@/lib/hiringReportsApi';

/* The Reports page from the backend (local development), as app/hiring/reports/page.tsx: GET /hiring/reports for the
   chosen location, all time, worked out on the server (BR-HIR-044/046). Choosing a recruiter narrows everything but
   the recruiter table to that recruiter's jobs. Needs Hiring reports and full hiring access; anyone else gets a short
   note. "Export CSV" downloads the server's file (Section, Item, Count, Detail), which is audited and limited to 10 a
   minute. Counts and names only: no contact details or amounts. */

const STAGES: readonly ServerStage[] = ['APPLIED', 'SCREENING', 'TECHNICAL_INTERVIEW', 'HR_INTERVIEW', 'OFFER', 'HIRED'];

export function ServerHiringReports() {
  const { loc } = useHiringLocation();
  // Another location has other figures and other recruiters: start afresh.
  return <Reports key={loc} loc={loc} />;
}

function Reports({ loc }: { loc: string }) {
  const [recruiterId, setRecruiterId] = useState('');
  const [r, setR] = useState<HiringReport | null>(null);
  const [loadError, setLoadError] = useState('');
  const [denied, setDenied] = useState(false);
  const [reload, setReload] = useState(0);
  const [msg, setMsg] = useState<{ text: string; tone: 'info' | 'warn' } | null>(null);
  const [exporting, setExporting] = useState(false);

  useEffect(() => {
    let live = true;
    hiringReportsApi
      .report(loc, recruiterId || undefined)
      .then((x) => {
        if (!live) return;
        setR(x);
        setLoadError('');
      })
      .catch((e) => {
        if (!live) return;
        if (e instanceof ApiError && e.status === 403) setDenied(true);
        else setLoadError(errorMessage(e));
      });
    return () => {
      live = false;
    };
  }, [loc, recruiterId, reload]);

  const picked = r?.recruiters.find((x) => x.recruiter.id === recruiterId)?.recruiter;

  const exportCsv = async () => {
    if (exporting) return;
    setExporting(true);
    try {
      const { text, filename } = await hiringReportsApi.export(loc, recruiterId || undefined);
      saveBlob(new Blob([text], { type: 'text/csv;charset=utf-8' }), filename ?? `hiring-report-${loc}.csv`);
    } catch (e) {
      setMsg({ text: `The export did not work: ${errorMessage(e)}`, tone: 'warn' });
    } finally {
      setExporting(false);
    }
  };

  if (denied) {
    return (
      <div className="hm-page">
        <HiringHeader title="Reports" />
        <Card>
          <EmptyState icon={<ReportsIcon />} title="Reports are for the hiring leads" description="They need Hiring reports and full hiring access (Jobs and Requisitions). Your own jobs are on the hiring dashboard." />
        </Card>
      </div>
    );
  }

  const t = r?.totals;
  const funnel = r?.funnel ?? [];
  const count = (st: ServerStage) => funnel.find((f) => f.stage === st)?.count ?? 0;
  const top = Math.max(1, count('APPLIED'));
  const reasons = r?.rejectionReasons ?? [];

  return (
    <div className="hm-page">
      <HiringHeader
        title="Reports"
        description={picked ? `Showing only the jobs recruited by ${picked.name}.` : 'How the pipeline converts, where candidates come from and why they leave.'}
        actions={
          <>
            {!!r?.recruiters.length && (
              <select className="hm-rsel" value={recruiterId} onChange={(e) => setRecruiterId(e.target.value)} aria-label="Recruiter">
                <option value="">All recruiters</option>
                {r.recruiters.map((x) => (
                  <option key={x.recruiter.id} value={x.recruiter.id}>
                    {x.recruiter.name}
                  </option>
                ))}
              </select>
            )}
            <Button onClick={exportCsv} disabled={!t?.applications || exporting}>
              <DownloadIcon /> {exporting ? 'Exporting…' : 'Export CSV'}
            </Button>
          </>
        }
      />
      {msg && (
        <Banner tone={msg.tone} onClose={() => setMsg(null)}>
          {msg.text}
        </Banner>
      )}
      {loadError && (
        <Banner tone="warn">
          The report could not be loaded: {loadError}{' '}
          <button type="button" className="btn sm ghost" onClick={() => setReload((n) => n + 1)}>
            Try again
          </button>
        </Banner>
      )}

      <StatStrip
        items={[
          { label: 'Applications', value: t?.applications ?? '—', icon: <PeopleIcon />, tone: 'blue', hint: 'All time, this location' },
          { label: 'Reached interview', value: t?.reachedInterview ?? '—', icon: <StarIcon />, tone: 'purple', hint: t ? `${t.applications ? Math.round((t.reachedInterview / t.applications) * 100) : 0}% of applicants` : '' },
          { label: 'Rejected', value: t?.rejected ?? '—', icon: <UserXIcon />, tone: 'red', hint: 'With a recorded reason' },
          { label: 'Open > 30 days', value: t?.openOver30Days ?? '—', icon: <ClockIcon />, tone: 'amber', hint: 'Positions that need attention' },
        ]}
      />

      {!r ? (
        !loadError && (
          <Card>
            <div className="hm-col-empty" style={{ padding: '18px 20px' }}>
              Loading…
            </div>
          </Card>
        )
      ) : (
        <>
          <Card>
            <CardHeader title="Recruiters" sub="Each recruiter's jobs and results. Choose one to see the whole report for their jobs only." />
            {!r.recruiters.length ? (
              <EmptyState icon={<PeopleIcon />} title="No recruiters yet" description="Recruiters appear once a job has one." />
            ) : (
              <div className="tx-scroll wide">
                <table>
                  <thead>
                    <tr>
                      <th>Recruiter</th>
                      <th>Jobs</th>
                      <th>Active candidates</th>
                      <th>Interviewed</th>
                      <th>Offers</th>
                      <th>Hired</th>
                      <th />
                    </tr>
                  </thead>
                  <tbody>
                    {r.recruiters.map((x) => {
                      const on = recruiterId === x.recruiter.id;
                      return (
                        <tr key={x.recruiter.id} className={on ? 'hm-row-on' : ''}>
                          <td>
                            <b>{x.recruiter.name}</b>
                            <div className="tx-s faint">
                              {x.openJobs} open · {x.jobs.length} in total
                            </div>
                          </td>
                          <td>
                            <div className="hm-chips">
                              {x.jobs.map((j) => (
                                <Link key={j.id} href={`/hiring/jobs/${j.id}`} className="hm-chip on" title={`${j.title} · ${j.status.replace('_', ' ').toLowerCase()}`}>
                                  {j.code} {j.title}
                                </Link>
                              ))}
                            </div>
                          </td>
                          <td className="mono">{x.activeCandidates}</td>
                          <td className="mono">{x.interviewed}</td>
                          <td className="mono">{x.offers}</td>
                          <td className="mono">{x.hired}</td>
                          <td style={{ textAlign: 'right' }}>
                            <Button size="sm" variant={on ? 'primary' : 'ghost'} onClick={() => setRecruiterId(on ? '' : x.recruiter.id)}>
                              {on ? 'Show all' : 'Filter report'}
                            </Button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </Card>

          <div className="hm-grid hm-grid-wide row-gap">
            <Card>
              <CardHeader title="Funnel conversion" sub="Candidates who reached each stage" />
              {!count('APPLIED') ? (
                <EmptyState icon={<ReportsIcon />} title="No applications yet" description="The funnel fills in as candidates are added." />
              ) : (
                <div className="hm-funnel">
                  {STAGES.map((st, i) => {
                    const n = count(st);
                    const before = i ? count(STAGES[i - 1]) : 0;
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

            <Card>
              <CardHeader title="Source effectiveness" sub="Applicants, interviews and accepted offers" />
              {!r.sources.length ? (
                <EmptyState icon={<ReportsIcon />} title="No data" description="Sources appear once candidates are added." />
              ) : (
                <div className="tx-scroll">
                  <table>
                    <thead>
                      <tr>
                        <th>Source</th>
                        <th>Applied</th>
                        <th>Interviewed</th>
                        <th>Hired</th>
                      </tr>
                    </thead>
                    <tbody>
                      {r.sources.map((s) => (
                        <tr key={s.source}>
                          <td>{SOURCE_OF[s.source] ?? s.source}</td>
                          <td className="mono">{s.applied}</td>
                          <td className="mono">{s.interviewed}</td>
                          <td className="mono">{s.hired}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </Card>
          </div>

          <div className="hm-grid hm-grid-wide row-gap">
            <Card>
              <CardHeader title="Rejection reasons" />
              {!reasons.length ? (
                <EmptyState icon={<UserXIcon />} title="No rejections" description="Reasons are recorded whenever a candidate is rejected." />
              ) : (
                <div className="hm-funnel">
                  {reasons.map((x) => (
                    <div key={x.reason} className="hm-funnel-row">
                      <span className="l wide">{x.reason}</span>
                      <span className="bar">
                        <i style={{ width: `${(x.count / reasons[0].count) * 100}%` }} />
                      </span>
                      <span className="n">{x.count}</span>
                    </div>
                  ))}
                </div>
              )}
            </Card>

            <Card>
              <CardHeader title="Time to hire by department" sub="Days from applying to offer accepted" />
              {!r.timeToHire.length ? (
                <EmptyState icon={<ClockIcon />} title="No accepted offers yet" description="Appears after the first offer is accepted." />
              ) : (
                <div className="tx-scroll">
                  <table>
                    <thead>
                      <tr>
                        <th>Department</th>
                        <th>Hires</th>
                        <th>Average days</th>
                      </tr>
                    </thead>
                    <tbody>
                      {r.timeToHire.map((x) => (
                        <tr key={x.department}>
                          <td>{x.department}</td>
                          <td className="mono">{x.hires}</td>
                          <td className="mono">{x.averageDays}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </Card>
          </div>

          <div className="hm-grid hm-grid-wide row-gap">
            <Card>
              <CardHeader title="Open position ageing" sub="Days since each open job was created" />
              {!r.ageing.length ? (
                <EmptyState icon={<ClockIcon />} title="No open jobs" description="Open jobs and how long they have been open show here." />
              ) : (
                <div className="tx-scroll">
                  <table>
                    <thead>
                      <tr>
                        <th>Job</th>
                        <th>Days open</th>
                        <th>Active candidates</th>
                      </tr>
                    </thead>
                    <tbody>
                      {r.ageing.map((a) => (
                        <tr key={a.job.id}>
                          <td>
                            <Link href={`/hiring/jobs/${a.job.id}`} className="hm-link">
                              <div>{a.job.title}</div>
                              <div className="tx-s faint">
                                {a.job.code}
                                {a.job.status === 'ON_HOLD' ? ' · on hold' : ''}
                              </div>
                            </Link>
                          </td>
                          <td className="mono">{a.daysOpen}</td>
                          <td className="mono">{a.activeCandidates}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </Card>
            <Card>
              <CardHeader title="Hiring manager workload" sub="Open jobs and active candidates" />
              {!r.workload.length ? (
                <EmptyState icon={<PeopleIcon />} title="No open jobs" description="Workload appears when jobs are open." />
              ) : (
                <div className="tx-scroll">
                  <table>
                    <thead>
                      <tr>
                        <th>Hiring manager</th>
                        <th>Open jobs</th>
                        <th>Active candidates</th>
                      </tr>
                    </thead>
                    <tbody>
                      {r.workload.map((w) => (
                        <tr key={w.hiringManager.id}>
                          <td>{w.hiringManager.name}</td>
                          <td className="mono">{w.openJobs}</td>
                          <td className="mono">{w.activeCandidates}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </Card>
          </div>

          <div className="row-gap">
            <FeedbackReportSection loc={loc} recruiterId={recruiterId} jobs={[...new Map(r.recruiters.flatMap((x) => x.jobs).map((j) => [j.id, j])).values()]} />
          </div>
        </>
      )}
    </div>
  );
}
