'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { Card, CardHeader, EmptyState } from '@/components/ui/Card';
import { Avatar } from '@/components/ui/Avatar';
import { ArrowLeftIcon, PeopleIcon } from '@/components/icons';
import { Banner, Hero, InterviewBadge, StageBadge, TZ_LABEL, fmtDate } from '@/components/hiring/HiringBits';
import { ApiError, errorMessage } from '@/lib/api';
import { EXIT_OF, ROUND_OF, STAGE_OF } from '@/lib/candidatesApi';
import { MODE_OF, STATUS_OF } from '@/lib/interviewsApi';
import { type PanelCandidate, myHiringApi } from '@/lib/myHiringApi';
import { CandidateCvField } from '@/components/hiring/CandidateCv';

/* A candidate I interview, from the backend (local development): GET /api/me/candidates/:id (BR-HIR-049). Any
   signed-in employee on the panel of one of the candidate's interviews, whatever their role. Read-only, and only what
   the server returns: current role, experience, notice, visa, CV name, links, tags, and only the applications and
   interviews the caller is on. No contact details, salary, source, notes or stage history — never add them here. Any
   other candidate (or once the caller is taken off the panel) is "not found". */

const initials = (n: string) =>
  n
    .split(/\s+/)
    .map((w) => w[0])
    .slice(0, 2)
    .join('')
    .toUpperCase();

/** A link the candidate gave (often without https://): only ever opened as http(s). */
const safeHref = (l: string) => (/^https?:\/\//i.test(l) ? l : `https://${l.replace(/^\/+/, '')}`);

export function ServerPanelCandidate({ id }: { id: string }) {
  const [c, setC] = useState<PanelCandidate | null>(null);
  const [missing, setMissing] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [reload, setReload] = useState(0);
  const [cvError, setCvError] = useState('');

  useEffect(() => {
    let live = true;
    myHiringApi
      .candidate(id)
      .then((x) => {
        if (!live) return;
        setC(x);
        setLoadError('');
      })
      .catch((e) => {
        if (!live) return;
        if (e instanceof ApiError && (e.status === 404 || e.status === 400)) setMissing(true);
        else setLoadError(errorMessage(e));
      });
    return () => {
      live = false;
    };
  }, [id, reload]);

  const back = (
    <Link href="/my/interviews" className="hub-back">
      <ArrowLeftIcon />
      Back to my interviews
    </Link>
  );

  if (missing) {
    return (
      <div className="hm-page">
        {back}
        <Card>
          <EmptyState icon={<PeopleIcon />} title="Candidate not available" description="You can open a candidate while you are on the panel of one of their interviews. You may have been taken off the panel." />
        </Card>
      </div>
    );
  }

  if (!c) {
    return (
      <div className="hm-page">
        {back}
        {loadError ? (
          <Banner tone="warn">
            The candidate could not be loaded: {loadError}{' '}
            <button type="button" className="btn sm ghost" onClick={() => setReload((n) => n + 1)}>
              Try again
            </button>
          </Banner>
        ) : (
          <Card>
            <div className="hm-col-empty" style={{ padding: '18px 20px' }}>
              Loading…
            </div>
          </Card>
        )}
      </div>
    );
  }

  const links = c.links
    .split(/[\s,]+/)
    .map((l) => l.trim())
    .filter(Boolean);

  return (
    <div className="hm-page">
      {back}
      <Hero
        icon={<Avatar initials={initials(c.name)} seed={c.name} size={56} />}
        title={c.name}
        badges={
          <>
            {c.applications.slice(0, 3).map((a) => (
              <StageBadge key={a.id} stage={STAGE_OF[a.stage]} exit={a.exit ? EXIT_OF[a.exit] : undefined} />
            ))}
          </>
        }
        meta={[c.currentTitle || 'No current title', c.currentCompany, c.currentCity, `Considered for ${c.location.name}`].filter(Boolean)}
        stats={[
          { label: 'Experience', value: `${c.experienceYears} yrs` },
          { label: 'Notice period', value: `${c.noticeDays} days` },
          { label: 'Your interviews', value: c.applications.reduce((n, a) => n + a.interviews.length, 0) },
        ]}
      />
      <Banner>You see this profile because you are on the interview panel. Contact details, salary and the recruiter’s notes stay with the hiring team.</Banner>

      <div className="hm-grid hm-grid-wide">
        <div className="hm-stack">
          {c.applications.map((a) => (
            <Card key={a.id}>
              <CardHeader title={`${a.jobTitle}`} sub={`${a.jobCode} · applied ${fmtDate(a.appliedOn)}`} />
              <div style={{ padding: '0 20px 6px' }}>
                <StageBadge stage={STAGE_OF[a.stage]} exit={a.exit ? EXIT_OF[a.exit] : undefined} />
              </div>
              <div className="tx-scroll wide">
                <table>
                  <thead>
                    <tr>
                      <th>Round</th>
                      <th>When</th>
                      <th>Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {a.interviews.map((i) => (
                      <tr key={i.id}>
                        <td>
                          {ROUND_OF[i.round]}
                          <div className="tx-s faint">
                            {MODE_OF[i.mode]} · {i.durationMin} min
                          </div>
                        </td>
                        <td className="mono">
                          {fmtDate(i.date)}
                          <div className="tx-s faint">
                            {i.time} · {TZ_LABEL[c.location.id] ?? i.timezone}
                          </div>
                        </td>
                        <td>
                          <InterviewBadge status={STATUS_OF[i.status]} />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Card>
          ))}
        </div>

        <div className="hm-stack">
          <Card>
            <CardHeader title="Profile" />
            <div style={{ padding: '0 20px 18px' }}>
              {c.visaStatus && (
                <div className="tx-read">
                  <div className="l">Visa / work permit</div>
                  <div className="v">{c.visaStatus}</div>
                </div>
              )}
              <div className="tx-read">
                <div className="l">CV</div>
                <div className="v">
                  <CandidateCvField
                    cv={c.cv}
                    legacyName={c.cvName}
                    onDownload={async () => {
                      setCvError('');
                      if (c.cv) await myHiringApi.downloadCv(c.id, c.cv);
                    }}
                    onError={setCvError}
                  />
                  {cvError && (
                    <div role="alert" style={{ color: 'var(--danger)', fontSize: 12.5, marginTop: 4 }}>
                      {cvError}
                    </div>
                  )}
                </div>
              </div>
              <div className="tx-read">
                <div className="l">Links</div>
                <div className="v">
                  {links.length ? (
                    links.map((l) => (
                      <div key={l}>
                        <a href={safeHref(l)} target="_blank" rel="noopener noreferrer" className="hm-link">
                          {l}
                        </a>
                      </div>
                    ))
                  ) : (
                    <span className="faint">None</span>
                  )}
                </div>
              </div>
              {c.tags.length > 0 && (
                <div className="tx-read">
                  <div className="l">Tags</div>
                  <div className="v">
                    <div className="hm-chips">
                      {c.tags.map((t) => (
                        <span key={t} className="hm-chip">
                          {t}
                        </span>
                      ))}
                    </div>
                  </div>
                </div>
              )}
            </div>
          </Card>
        </div>
      </div>
    </div>
  );
}
