'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { Card, CardHeader, EmptyState, Button } from '@/components/ui/Card';
import { Drawer } from '@/components/ui/Drawer';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { PageHeader } from '@/components/ui/PageHeader';
import { PeopleIcon } from '@/components/icons';
import { Banner, fmtDate, useHiringLocation } from '@/components/hiring/HiringBits';
import { errorMessage } from '@/lib/api';
import { can } from '@/lib/access';
import { usePermissions } from '@/lib/auth';
import { SOURCE_OF } from '@/lib/candidatesApi';
import { type CvScan, type InboundApplication, type InboundStatus, inboundApi } from '@/lib/inboundApi';
import { type ServerJob, jobsApi } from '@/lib/jobsApi';

/* HR's careers inbox, from the backend (Q29 F2, BR-HIR-069): applications sent on the public careers page. Candidates →
   View to see them (without full hiring access only those to your own jobs), Candidates → Add to accept or discard.
   The CV opens only once the virus check passed it. Accept makes a candidate on the job — or adds the person already
   on file, without changing their details; Discard drops it. Both are deleted 30 days after the decision
   (BR-HIR-071). Everything shown was typed by someone without an account, so it is rendered as plain text. */

const PAGE_SIZE = 50;
const STATUS_TABS: { id: InboundStatus; label: string }[] = [
  { id: 'NEW', label: 'New' },
  { id: 'ACCEPTED', label: 'Accepted' },
  { id: 'DISCARDED', label: 'Discarded' },
];
const SCAN: Record<CvScan, { label: string; tone: string }> = {
  PENDING: { label: 'Being checked', tone: 'b-pending' },
  CLEAN: { label: 'Checked', tone: 'b-active' },
  INFECTED: { label: 'Virus found — deleted', tone: 'b-expired' },
  NOT_SCANNED: { label: 'Not scanned', tone: 'b-soon' },
};
/** The CV can be opened and the application accepted: checked clean, or taken without a scan (no scanner yet). */
const cvUsable = (scan: CvScan) => scan === 'CLEAN' || scan === 'NOT_SCANNED';
const day = (iso: string) => fmtDate(new Date(iso).toLocaleDateString('en-CA'));
const kb = (n: number) => (n >= 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);

function ScanBadge({ scan }: { scan: CvScan }) {
  const s = SCAN[scan];
  return (
    <span className={`badge ${s.tone}`}>
      <span className="d" />
      {s.label}
    </span>
  );
}

export function ServerCareersInbox() {
  const perms = usePermissions() ?? [];
  const canDecide = can(perms, 'hiring:recruiting:candidates', 'add');
  const seesJobs = can(perms, 'hiring:recruiting:jobs');
  const { locations } = useHiringLocation();
  const [status, setStatus] = useState<InboundStatus>('NEW');
  const [jobId, setJobId] = useState('All');
  const [page, setPage] = useState(1);
  const [rows, setRows] = useState<{ items: InboundApplication[]; total: number } | null>(null);
  const [jobs, setJobs] = useState<ServerJob[]>([]);
  const [loadError, setLoadError] = useState('');
  const [reload, setReload] = useState(0);
  const [open, setOpen] = useState<InboundApplication | null>(null);
  const [notice, setNotice] = useState<{ text: string; candidateId?: string } | null>(null);

  useEffect(() => {
    let live = true;
    inboundApi
      .list({ status, jobId: jobId === 'All' ? undefined : jobId, page, pageSize: PAGE_SIZE })
      .then((r) => {
        if (!live) return;
        setRows(r);
        setLoadError('');
      })
      .catch((e) => live && setLoadError(errorMessage(e)));
    return () => {
      live = false;
    };
  }, [status, jobId, page, reload]);

  // The job filter: the jobs the caller may see (Jobs → View), in every location.
  const locationIds = locations.map((l) => l.id).join(',');
  useEffect(() => {
    if (!seesJobs || !locationIds) return;
    let live = true;
    Promise.all(locationIds.split(',').map((id) => jobsApi.all(id)))
      .then((lists) => live && setJobs(lists.flat()))
      .catch(() => live && setJobs([]));
    return () => {
      live = false;
    };
  }, [seesJobs, locationIds]);

  const lastPage = rows ? Math.max(1, Math.ceil(rows.total / PAGE_SIZE)) : 1;
  const decided = (a: InboundApplication, text: string) => {
    setOpen(null);
    setNotice({ text, candidateId: a.status === 'ACCEPTED' ? (a.candidateId ?? undefined) : undefined });
    setReload((n) => n + 1);
  };

  return (
    <div className="hm-page">
      <PageHeader
        eyebrow="Hiring Management"
        title="Careers inbox"
        description="Applications sent on the careers page. They become candidates only when you accept them; discarded and accepted ones are deleted 30 days later."
        actions={
          <Link href="/hiring/candidates" className="btn ghost">
            Back to candidates
          </Link>
        }
      />
      {notice && (
        <Banner onClose={() => setNotice(null)}>
          {notice.text}{' '}
          {notice.candidateId && (
            <Link href={`/hiring/candidates/${notice.candidateId}`} style={{ color: 'var(--primary)', fontWeight: 600, textDecoration: 'underline' }}>
              Open the candidate
            </Link>
          )}
        </Banner>
      )}
      {loadError && (
        <Banner tone="warn">
          The inbox could not be loaded: {loadError}{' '}
          <button type="button" className="btn sm ghost" onClick={() => setReload((n) => n + 1)}>
            Try again
          </button>
        </Banner>
      )}

      <Card>
        <CardHeader title={STATUS_TABS.find((t) => t.id === status)!.label + ' applications'} sub={rows ? `${rows.total}` : 'Loading…'} />
        <div className="tbar">
          <div className="ci-tabs" role="tablist" aria-label="Status">
            {STATUS_TABS.map((t) => (
              <button
                key={t.id}
                type="button"
                role="tab"
                aria-selected={status === t.id}
                className={`chip ${status === t.id ? 'on' : ''}`}
                onClick={() => {
                  setStatus(t.id);
                  setPage(1);
                }}
              >
                {t.label}
              </button>
            ))}
          </div>
          {seesJobs && (
            <select
              value={jobId}
              onChange={(e) => {
                setJobId(e.target.value);
                setPage(1);
              }}
              className="chip"
              aria-label="Job"
            >
              <option value="All">All jobs</option>
              {jobs.map((j) => (
                <option key={j.id} value={j.id}>
                  {j.code} · {j.title}
                </option>
              ))}
            </select>
          )}
        </div>

        {!rows ? (
          !loadError && <div className="hm-col-empty" style={{ padding: '4px 20px 18px' }}>Loading…</div>
        ) : !rows.items.length ? (
          <EmptyState
            icon={<PeopleIcon />}
            title={status === 'NEW' ? 'No new applications' : status === 'ACCEPTED' ? 'Nothing accepted lately' : 'Nothing discarded lately'}
            description={status === 'NEW' ? 'Applications sent on the careers page appear here.' : 'Decided applications are kept for 30 days.'}
          />
        ) : (
          <>
            <div className="tx-scroll wide">
              <table>
                <thead>
                  <tr>
                    <th>Applicant</th>
                    <th>Job</th>
                    <th>Source</th>
                    <th>Experience</th>
                    <th>CV</th>
                    <th>Received</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.items.map((a) => (
                    <tr key={a.id} className="clickable" onClick={() => setOpen(a)}>
                      <td>
                        <button type="button" className="ci-open" onClick={() => setOpen(a)}>
                          {a.name}
                        </button>
                        <div className="sb tx-s faint">{a.currentCity || '—'}</div>
                        {a.match && <div className="tx-s">{a.match.alreadyOnJob ? 'Already on this job' : a.match.name ? `On file: ${a.match.name}` : 'Someone with these details is on file'}</div>}
                      </td>
                      <td>
                        <span className="mono">{a.job.code}</span> {a.job.title}
                      </td>
                      <td>{SOURCE_OF[a.source]}</td>
                      <td className="mono">
                        {a.experienceYears} yrs · {a.noticeDays} d notice
                      </td>
                      <td>
                        <ScanBadge scan={a.cv.scan} />
                      </td>
                      <td className="mono">{day(a.createdAt)}</td>
                    </tr>
                  ))}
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

      {open && <InboundDrawer key={open.id} application={open} canDecide={canDecide} onClose={() => setOpen(null)} onDecided={decided} />}
    </div>
  );
}

function InboundDrawer({
  application,
  canDecide,
  onClose,
  onDecided,
}: {
  application: InboundApplication;
  canDecide: boolean;
  onClose: () => void;
  onDecided: (a: InboundApplication, text: string) => void;
}) {
  const [a, setA] = useState(application);
  const [busy, setBusy] = useState<'' | 'accept' | 'discard' | 'cv'>('');
  const [error, setError] = useState('');
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const isNew = a.status === 'NEW';

  // The scan may have finished since the list was loaded.
  useEffect(() => {
    let live = true;
    inboundApi
      .get(application.id)
      .then((x) => live && setA(x))
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [application.id]);

  const run = async (what: 'accept' | 'discard') => {
    setBusy(what);
    setError('');
    try {
      const saved = what === 'accept' ? await inboundApi.accept(a.id) : await inboundApi.discard(a.id);
      onDecided(
        saved,
        what === 'accept'
          ? a.match?.candidateId
            ? `${a.match.name ?? 'The candidate on file'} was added to ${a.job.title}.`
            : `${a.name} is now a candidate on ${a.job.title}.`
          : `${a.name}'s application was discarded.`,
      );
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy('');
    }
  };

  const downloadCv = async () => {
    setBusy('cv');
    setError('');
    try {
      await inboundApi.downloadCv(a);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy('');
    }
  };

  const footer =
    canDecide && isNew ? (
      <>
        <Button variant="ghost" onClick={() => setConfirmDiscard(true)} disabled={!!busy}>
          Discard
        </Button>
        <Button variant="primary" onClick={() => void run('accept')} disabled={!!busy || !cvUsable(a.cv.scan) || !!a.match?.alreadyOnJob}>
          {busy === 'accept' ? 'Accepting…' : a.match?.candidateId ? 'Add to the job' : 'Accept as candidate'}
        </Button>
      </>
    ) : undefined;

  return (
    <Drawer open onClose={onClose} title={a.name} description={`${a.job.code} · ${a.job.title}`} footer={footer}>
      {error && (
        <div className="tx-err" role="alert" style={{ marginBottom: 12 }}>
          {error}
        </div>
      )}
      {isNew && a.match && (
        <Banner tone="warn">
          {a.match.alreadyOnJob
            ? 'This person is already a candidate on this job. Discard this application.'
            : a.match.candidateId
              ? `Someone on file has the same email or phone: ${a.match.name}. Accepting adds them to this job; their details stay as they are.`
              : 'Someone on file has the same email or phone, on a job you cannot see. Ask HR to add them to your job.'}
          {a.match.candidateId && (
            <>
              {' '}
              <Link href={`/hiring/candidates/${a.match.candidateId}`} style={{ color: 'var(--primary)', fontWeight: 600, textDecoration: 'underline' }}>
                Open the candidate
              </Link>
            </>
          )}
        </Banner>
      )}
      {isNew && a.cv.scan === 'PENDING' && <Banner>The CV is being checked for viruses. You can open and accept it once the check is done.</Banner>}
      {isNew && a.cv.scan === 'INFECTED' && <Banner tone="warn">A virus was found in the CV and the file was deleted. This application cannot be accepted — discard it.</Banner>}
      {a.cv.scan === 'NOT_SCANNED' && (
        <Banner tone="warn">This CV was not checked for viruses: there is no virus scanner yet. Open it only on a work computer with up-to-date antivirus, and never enable macros or editing.</Banner>
      )}

      <dl className="ci-dl">
        <dt>Email</dt>
        <dd>{a.email}</dd>
        <dt>Phone</dt>
        <dd>{a.phone}</dd>
        <dt>Current city</dt>
        <dd>{a.currentCity || '—'}</dd>
        <dt>Experience</dt>
        <dd>{a.experienceYears} years</dd>
        <dt>Notice period</dt>
        <dd>{a.noticeDays === 0 ? 'Can start now' : `${a.noticeDays} days`}</dd>
        <dt>Source</dt>
        <dd>{SOURCE_OF[a.source]}</dd>
        <dt>Received</dt>
        <dd>{new Date(a.createdAt).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' })}</dd>
        <dt>Consent</dt>
        <dd>{new Date(a.consentAt).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' })}</dd>
        <dt>CV</dt>
        <dd>
          {a.cv.fileName} <span className="faint">({kb(a.cv.sizeBytes)})</span> <ScanBadge scan={a.cv.scan} />
          {cvUsable(a.cv.scan) && (
            <div style={{ marginTop: 6 }}>
              <button type="button" className="btn sm ghost" onClick={() => void downloadCv()} disabled={!!busy}>
                {busy === 'cv' ? 'Downloading…' : 'Download CV'}
              </button>
            </div>
          )}
        </dd>
        {!isNew && (
          <>
            <dt>{a.status === 'ACCEPTED' ? 'Accepted' : 'Discarded'}</dt>
            <dd>
              {a.decidedBy?.name ?? '—'}
              {a.decidedAt ? `, ${day(a.decidedAt)}` : ''}
              {a.status === 'ACCEPTED' && a.candidateId && (
                <>
                  {' · '}
                  <Link href={`/hiring/candidates/${a.candidateId}`} style={{ color: 'var(--primary)', fontWeight: 600 }}>
                    Open the candidate
                  </Link>
                </>
              )}
            </dd>
          </>
        )}
      </dl>
      {a.message && (
        <>
          <h4 style={{ margin: '16px 0 6px' }}>Message</h4>
          <p style={{ whiteSpace: 'pre-wrap', margin: 0 }}>{a.message}</p>
        </>
      )}

      <ConfirmDialog
        open={confirmDiscard}
        title="Discard this application?"
        message={`${a.name}'s application for ${a.job.title} is moved to Discarded and deleted, with the CV, in 30 days. Nothing is sent to them.`}
        confirmLabel="Discard"
        danger
        onCancel={() => setConfirmDiscard(false)}
        onConfirm={() => {
          setConfirmDiscard(false);
          void run('discard');
        }}
      />
    </Drawer>
  );
}
