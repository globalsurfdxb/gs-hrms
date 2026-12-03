'use client';

import { useEffect, useState } from 'react';
import { PageHeader } from '@/components/ui/PageHeader';
import { Card, CardHeader, EmptyState } from '@/components/ui/Card';
import { StatStrip } from '@/components/ui/StatStrip';
import { Badge } from '@/components/ui/Badge';
import { CheckIcon, JoinIcon, PeopleIcon } from '@/components/icons';
import { Banner, fmtDate } from '@/components/hiring/HiringBits';
import { errorMessage } from '@/lib/api';
import { type MyReferrals, REFERRAL_STATUS, type ReferralStatus, myHiringApi } from '@/lib/myHiringApi';

/* Referrals from the backend (local development), as app/my/referrals/page.tsx (GET /api/me/referrals): the open roles
   that take referrals and where each person I referred stands, in plain words only. The backend has no public careers
   page (nothing is public, spec §1), so there is no personal referral link: the hiring team adds the candidate with you
   as the referrer, and the referral shows up here. */

const TONE: Record<ReferralStatus, 'active' | 'expired' | 'inactive' | 'info'> = {
  RECEIVED: 'info',
  IN_PROCESS: 'info',
  OFFER_STAGE: 'info',
  HIRED: 'active',
  NOT_SELECTED: 'expired',
  CLOSED: 'inactive',
};

export function ServerMyReferrals() {
  const [data, setData] = useState<MyReferrals | null>(null);
  const [loadError, setLoadError] = useState('');
  const [reload, setReload] = useState(0);

  useEffect(() => {
    let live = true;
    myHiringApi
      .referrals()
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

  const roles = data?.openRoles ?? [];
  const referrals = data?.referrals ?? [];

  return (
    <div className="hm-page">
      <PageHeader eyebrow="My Space" title="Referrals" description="Know someone for an open role? Send their CV to the hiring team and ask them to add you as the referrer. The referral is credited to you." />
      {loadError && (
        <Banner tone="warn">
          Your referrals could not be loaded: {loadError}{' '}
          <button type="button" className="btn sm ghost" onClick={() => setReload((n) => n + 1)}>
            Try again
          </button>
        </Banner>
      )}
      <StatStrip
        items={[
          { label: 'Open roles', value: data ? roles.length : '—', icon: <JoinIcon />, tone: 'blue', hint: 'Taking referrals' },
          { label: 'My referrals', value: data ? referrals.length : '—', icon: <PeopleIcon />, tone: 'purple', hint: 'Applications you referred' },
          { label: 'Hired', value: data ? data.hired : '—', icon: <CheckIcon />, tone: 'green', hint: 'Joined the company' },
        ]}
      />

      <Card>
        <CardHeader title="Roles you can refer for" sub="Closing soonest first." />
        {!data ? (
          !loadError && <div className="hm-col-empty" style={{ padding: '4px 20px 18px' }}>Loading…</div>
        ) : !roles.length ? (
          <EmptyState icon={<JoinIcon />} title="No open roles right now" description="Roles open for referrals appear here." />
        ) : (
          <div className="hm-refs">
            {roles.map((j) => (
              <div key={j.jobId} className="hm-ref">
                <div className="hm-ref-top">
                  <div>
                    <b>{j.title}</b>
                    <small>
                      {j.department} · {j.location.id === 'Kochi' ? 'Kochi, India' : 'Dubai, UAE'} · closes {fmtDate(j.closingDate)}
                    </small>
                  </div>
                  <span className="tx-s faint mono">{j.code}</span>
                </div>
              </div>
            ))}
          </div>
        )}
      </Card>

      <Card className="row-gap">
        <CardHeader title="My referrals" sub="Status only. The hiring team keeps candidate details private." />
        {data && !referrals.length ? (
          <EmptyState icon={<PeopleIcon />} title="No referrals yet" description="People the hiring team adds with you as the referrer show up here." />
        ) : (
          referrals.length > 0 && (
            <div className="tx-scroll">
              <table>
                <thead>
                  <tr>
                    <th>Candidate</th>
                    <th>Role</th>
                    <th>Referred on</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {referrals.map((r) => (
                    <tr key={r.id}>
                      <td>{r.candidateName}</td>
                      <td>{r.jobTitle}</td>
                      <td className="mono">{fmtDate(r.referredOn)}</td>
                      <td>
                        <Badge tone={TONE[r.status]}>{REFERRAL_STATUS[r.status]}</Badge>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )
        )}
      </Card>
    </div>
  );
}
