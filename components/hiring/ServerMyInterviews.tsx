'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { PageHeader } from '@/components/ui/PageHeader';
import { Card, CardHeader, EmptyState } from '@/components/ui/Card';
import { StatStrip } from '@/components/ui/StatStrip';
import { CheckIcon, ClockIcon, UserIcon } from '@/components/icons';
import { Banner, InterviewBadge, TZ_LABEL, fmtDate } from '@/components/hiring/HiringBits';
import { errorMessage } from '@/lib/api';
import { ROUND_OF } from '@/lib/candidatesApi';
import { MODE_OF, STATUS_OF } from '@/lib/interviewsApi';
import { type MyInterview, myHiringApi } from '@/lib/myHiringApi';

/* My Interviews from the backend (local development), as app/my/interviews/page.tsx: the interviews the signed-in person
   is on the panel for, whatever their role (GET /api/me/interviews). The server splits upcoming (scheduled and not yet
   over) from past and closed. A candidate's name opens their read-only profile (/my/interviews/<candidateId>,
   BR-HIR-049). */

/** Today at the interview's location (its own calendar). */
const todayAt = (timezone: string) => new Date().toLocaleDateString('en-CA', { timeZone: timezone });

export function ServerMyInterviews() {
  const [data, setData] = useState<{ upcoming: MyInterview[]; past: MyInterview[] } | null>(null);
  const [loadError, setLoadError] = useState('');
  const [reload, setReload] = useState(0);

  useEffect(() => {
    let live = true;
    myHiringApi
      .interviews()
      .then((d) => {
        if (!live) return;
        setData(d);
        setLoadError('');
      })
      .catch((e) => live && setLoadError(errorMessage(e)));
    return () => {
      live = false;
    };
  }, [reload]);

  const upcoming = data?.upcoming ?? [];
  const past = data?.past ?? [];
  const completed = [...upcoming, ...past].filter((i) => i.status === 'COMPLETED').length;

  const rows = (list: MyInterview[]) => (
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
          {list.map((i) => (
            <tr key={i.id}>
              <td>
                <Link href={`/my/interviews/${i.candidateId}`} className="hm-link">
                  <div style={{ fontWeight: 600 }}>{i.candidateName}</div>
                  <div className="tx-s faint">{i.jobTitle}</div>
                </Link>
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
                  {i.time} · {TZ_LABEL[i.location.id] ?? i.timezone}
                </div>
              </td>
              <td>{i.otherPanel.map((p) => p.name).join(', ') || 'Just you'}</td>
              <td>
                <InterviewBadge status={STATUS_OF[i.status]} />
              </td>
              <td style={{ textAlign: 'right' }}>
                {i.status === 'SCHEDULED' && i.link && (
                  <a href={i.link} target="_blank" rel="noreferrer" className="btn sm primary">
                    Join
                  </a>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );

  return (
    <div className="hm-page">
      <PageHeader eyebrow="My Space" title="My Interviews" description="Interviews you are on the panel for. Open a candidate to see their profile." />
      {loadError && (
        <Banner tone="warn">
          Your interviews could not be loaded: {loadError}{' '}
          <button type="button" className="btn sm ghost" onClick={() => setReload((n) => n + 1)}>
            Try again
          </button>
        </Banner>
      )}
      <StatStrip
        items={[
          { label: 'Today', value: data ? upcoming.filter((i) => i.date === todayAt(i.timezone)).length : '—', icon: <ClockIcon />, tone: 'amber', hint: 'Scheduled today' },
          { label: 'Upcoming', value: data ? upcoming.length : '—', icon: <UserIcon />, tone: 'blue', hint: 'Still to do' },
          { label: 'Completed', value: data ? completed : '—', icon: <CheckIcon />, tone: 'green', hint: 'Done so far' },
        ]}
      />
      <Card>
        <CardHeader title="Upcoming" sub={data ? `${upcoming.length} interview${upcoming.length === 1 ? '' : 's'}` : 'Loading…'} />
        {!data ? (
          !loadError && <div className="hm-col-empty" style={{ padding: '4px 20px 18px' }}>Loading…</div>
        ) : upcoming.length ? (
          rows(upcoming)
        ) : (
          <EmptyState icon={<ClockIcon />} title="Nothing scheduled" description="Interviews you are assigned to appear here." />
        )}
      </Card>
      {past.length > 0 && (
        <Card className="row-gap">
          <CardHeader title="Past and closed" sub={`${past.length} interview${past.length === 1 ? '' : 's'}`} />
          {rows(past)}
        </Card>
      )}
    </div>
  );
}
