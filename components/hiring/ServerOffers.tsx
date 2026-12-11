'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { Card, CardHeader, EmptyState, Button } from '@/components/ui/Card';
import { StatStrip } from '@/components/ui/StatStrip';
import { Drawer } from '@/components/ui/Drawer';
import { CheckIcon, ClockIcon, FileTextIcon, JoinIcon, PlusIcon, SearchIcon, WarnIcon } from '@/components/icons';
import { Banner, HiringHeader, OfferBadge, fmtDate, money, payUnit, useHiringLocation } from '@/components/hiring/HiringBits';
import { type OfferTarget, ServerOfferDrawer } from '@/components/hiring/ServerOfferForm';
import { ServerOfferLetter } from '@/components/hiring/ServerOfferLetter';
import { type Answer, BackedOutDialog, RecordAnswerDialog } from '@/components/hiring/ServerOfferDialogs';
import { errorMessage } from '@/lib/api';
import { can } from '@/lib/access';
import { usePermissions } from '@/lib/auth';
import { daysBetween, todayISO } from '@/lib/dates';
import { candidatesApi } from '@/lib/candidatesApi';
import {
  type ApplicationDocuments,
  OFFER_STATUS_OF,
  isOut,
  type OfferSummary,
  type ServerOffer,
  type ServerOfferStatus,
  docsLabel,
  documentsApi,
  offersApi,
} from '@/lib/offersApi';

/* The Offers page from the backend (local development), as app/hiring/offers/page.tsx. The server filters, sorts
   (newest first) and pages the offers in the chosen location and counts the strip at the top, over what the caller may
   see: every offer with full hiring access, otherwise those on their own jobs (BR-HIR-022). The package shows only
   with salary access. The buttons follow each offer's viewer.actions; "New offer" needs Offers → Add. An accepted offer
   with no employee yet shows "Start onboarding" to those with Onboarding → Add: it opens the onboarding prefilled from
   the offer, or the one already open for it. */

const PAGE_SIZE = 50;
const FILTERS: { status: ServerOfferStatus | 'ALL'; label: string }[] = [
  { status: 'ALL', label: 'All' },
  { status: 'DRAFT', label: 'Draft' },
  { status: 'SENT', label: 'Awaiting reply' },
  { status: 'EXPIRED', label: 'Expired' },
  { status: 'ACCEPTED', label: 'Accepted' },
  { status: 'DECLINED', label: 'Declined' },
];

export function ServerOffers() {
  const { loc } = useHiringLocation();
  // Another location has other offers: start afresh.
  return <OfferList key={loc} loc={loc} />;
}

function OfferList({ loc }: { loc: string }) {
  const perms = usePermissions() ?? [];
  const canAdd = can(perms, 'hiring:recruiting:offers', 'add');
  const seesCandidates = can(perms, 'hiring:recruiting:candidates');
  const mayOnboard = can(perms, 'employee:ops:onboarding', 'add');
  const [status, setStatus] = useState<ServerOfferStatus | 'ALL'>('ALL');
  const [text, setText] = useState('');
  const [q, setQ] = useState('');
  const [page, setPage] = useState(1);
  const [rows, setRows] = useState<{ items: ServerOffer[]; total: number } | null>(null);
  const [summary, setSummary] = useState<OfferSummary | null>(null);
  const [loadError, setLoadError] = useState('');
  const [reload, setReload] = useState(0);
  const [msg, setMsg] = useState<{ text: string; tone: 'info' | 'warn' } | null>(null);
  const [picker, setPicker] = useState(false);
  const [offerFor, setOfferFor] = useState<OfferTarget | null>(null);
  const [letterId, setLetterId] = useState<string | null>(null);
  const [answer, setAnswer] = useState<Answer | null>(null);
  const [backedOut, setBackedOut] = useState<ServerOffer | null>(null);
  const today = todayISO();

  // Search as you type, once the typing stops.
  useEffect(() => {
    const t = setTimeout(() => {
      setQ(text.trim());
      setPage(1);
    }, 300);
    return () => clearTimeout(t);
  }, [text]);

  useEffect(() => {
    let live = true;
    offersApi
      .list({ status: status === 'ALL' ? undefined : status, q: q || undefined, locationId: loc, page, pageSize: PAGE_SIZE })
      .then((r) => {
        if (!live) return;
        // The last row of the last page moved on: show the page before.
        if (!r.items.length && page > 1) return setPage(page - 1);
        setRows(r);
        setLoadError('');
      })
      .catch((e) => live && setLoadError(errorMessage(e)));
    return () => {
      live = false;
    };
  }, [loc, status, q, page, reload]);

  useEffect(() => {
    let live = true;
    offersApi
      .summary(loc)
      .then((s) => live && setSummary(s))
      .catch(() => live && setSummary(null));
    return () => {
      live = false;
    };
  }, [loc, reload]);

  const refresh = (note?: string, tone: 'info' | 'warn' = 'info') => {
    if (note) setMsg({ text: note, tone });
    setReload((n) => n + 1);
  };

  const lastPage = rows ? Math.max(1, Math.ceil(rows.total / PAGE_SIZE)) : 1;

  return (
    <div className="hm-page">
      <HiringHeader
        title="Offers"
        description="Salary offers for candidates at the Offer stage. Prepare the letter from the template, send the candidate their link, and follow what they do with it."
        actions={
          canAdd ? (
            <Button variant="primary" onClick={() => setPicker(true)}>
              <PlusIcon /> New offer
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
          Offers could not be loaded: {loadError}{' '}
          <button type="button" className="btn sm ghost" onClick={() => setReload((n) => n + 1)}>
            Try again
          </button>
        </Banner>
      )}

      <StatStrip
        items={[
          { label: 'Offers', value: summary?.total ?? '—', icon: <FileTextIcon />, tone: 'blue', hint: 'In this location' },
          { label: 'Awaiting reply', value: summary?.sent ?? '—', icon: <ClockIcon />, tone: 'amber', hint: 'Sent to candidates' },
          { label: 'Expired', value: summary?.expired ?? '—', icon: <ClockIcon />, tone: 'red', hint: 'No answer by the expiry date' },
          { label: 'Accepted', value: summary?.accepted ?? '—', icon: <CheckIcon />, tone: 'green', hint: summary ? `${summary.acceptedNotOnboarded} ready for onboarding` : 'Ready for onboarding' },
          { label: 'Waiting for an offer', value: summary?.waitingForOffer ?? '—', icon: <JoinIcon />, tone: 'purple', hint: 'At the Offer stage' },
        ]}
      />

      <Card>
        <CardHeader title="All offers" sub={rows ? `${rows.total} offer${rows.total === 1 ? '' : 's'}` : 'Loading…'} />
        <div className="tbar">
          <div className="tsearch">
            <SearchIcon />
            <input value={text} onChange={(e) => setText(e.target.value)} placeholder="Search candidate or offer code…" aria-label="Search offers" maxLength={100} />
          </div>
          {FILTERS.map((f) => (
            <button
              key={f.status}
              type="button"
              className={`chip ${status === f.status ? 'tx-chip-on' : ''}`}
              onClick={() => {
                setStatus(f.status);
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
          <EmptyState icon={<FileTextIcon />} title={q || status !== 'ALL' ? 'No offers match' : 'No offers yet'} description="Move a candidate to the Offer stage, clear their pre-offer documents, then create their offer." />
        ) : (
          <>
            <div className="tx-scroll wide">
              <table>
                <thead>
                  <tr>
                    <th>Candidate</th>
                    <th>Package</th>
                    <th>Joining</th>
                    <th>Expires</th>
                    <th>Status</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {rows.items.map((o) => {
                    const left = daysBetween(today, o.expiryDate);
                    const acts = o.viewer.actions;
                    const who = (
                      <>
                        <div style={{ fontWeight: 600 }}>{o.candidate.name}</div>
                        <div className="tx-s faint">
                          {o.code} · {o.job.title}
                        </div>
                      </>
                    );
                    const letterButton = acts.includes('PREPARE_LETTER') ? (
                      <Button size="sm" variant="primary" onClick={() => setLetterId(o.id)}>
                        {o.letterPrepared ? 'Review and send' : 'Prepare letter'}
                      </Button>
                    ) : acts.includes('SEND') || acts.includes('WITHDRAW_LINK') ? (
                      <Button size="sm" variant="primary" onClick={() => setLetterId(o.id)}>
                        Letter and link
                      </Button>
                    ) : o.letterPrepared && o.viewer.canSeeSalary ? (
                      <Button size="sm" variant="ghost" onClick={() => setLetterId(o.id)}>
                        Letter
                      </Button>
                    ) : null;
                    return (
                      <tr key={o.id}>
                        <td>
                          {seesCandidates ? (
                            <Link href={`/hiring/candidates/${o.candidate.id}`} className="hm-link">
                              {who}
                            </Link>
                          ) : (
                            who
                          )}
                        </td>
                        <td className="mono">
                          {o.total ? money(Number(o.total.amount), o.currency) : <span className="faint">Hidden</span>}
                          <div className="tx-s faint">{payUnit(o.currency)}</div>
                          {o.overBudget && <div className="tx-s" style={{ color: '#B45309' }}>Above budget</div>}
                        </td>
                        <td className="mono">
                          {fmtDate(o.joiningDate)}
                          <div className="tx-s faint">{o.probationMonths ? `${o.probationMonths}-month probation` : 'No probation'}</div>
                        </td>
                        <td className="mono">
                          {fmtDate(o.expiryDate)}
                          {o.status === 'EXPIRED' && (
                            <div className="tx-s" style={{ color: '#B91C1C' }}>
                              No answer — extend, record it or withdraw
                            </div>
                          )}
                          {o.status === 'SENT' && (o.expired || left <= 3) && (
                            <div className="tx-s" style={{ color: o.expired ? '#B91C1C' : '#B45309' }}>
                              {o.expired ? 'Past expiry' : left <= 0 ? 'Expires today' : `${left} day${left === 1 ? '' : 's'} left`}
                            </div>
                          )}
                        </td>
                        <td>
                          <OfferBadge status={OFFER_STATUS_OF[o.status]} />
                          {isOut(o.status) && (
                            <div className="hm-chips">
                              <span className={`hm-chip ${o.link.viewedAt ? 'on' : ''}`}>{o.link.viewedAt ? 'Opened' : 'Not opened'}</span>
                              <span className={`hm-chip ${o.link.downloadedAt ? 'on' : ''}`}>{o.link.downloadedAt ? 'Downloaded' : 'Not downloaded'}</span>
                            </div>
                          )}
                          {o.status === 'ACCEPTED' && o.signed && <div className="tx-s faint">E-signed by {o.signed.name}</div>}
                          {o.respondedVia === 'HR' && <div className="tx-s faint">Recorded by HR</div>}
                          {o.status === 'ACCEPTED' && !o.employeeId && <div className="tx-s faint">Ready for onboarding</div>}
                          {o.employee && (
                            <div className="tx-s faint">
                              Joined as {o.employee.employeeCode} · {o.employee.name}
                            </div>
                          )}
                          {o.status === 'DECLINED' && o.declineReason && <div className="tx-s faint">“{o.declineReason}”</div>}
                        </td>
                        <td style={{ textAlign: 'right' }}>
                          <div className="hm-rowact">
                            {letterButton}
                            {acts.includes('RECORD_RESPONSE') && (
                              <>
                                <Button size="sm" variant="ghost" title="Use when the candidate answered by phone or email" onClick={() => setAnswer({ offer: o, decision: 'ACCEPTED' })}>
                                  Record accepted
                                </Button>
                                <Button size="sm" variant="ghost" title="Use when the candidate answered by phone or email" onClick={() => setAnswer({ offer: o, decision: 'DECLINED' })}>
                                  Record declined
                                </Button>
                              </>
                            )}
                            {acts.includes('WITHDRAW_ACCEPTANCE') && (
                              <Button size="sm" variant="ghost" title="The candidate backed out after accepting" onClick={() => setBackedOut(o)}>
                                Candidate backed out
                              </Button>
                            )}
                            {mayOnboard && o.status === 'ACCEPTED' && !o.employeeId && (
                              <Link href={`/onboarding?hire=${o.id}`} className="btn sm primary">
                                Start onboarding
                              </Link>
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
        <div className="tfoot">
          <span>Prepare the letter from the template, send the candidate their link, and the offer updates when they open, download and answer it.</span>
        </div>
      </Card>

      {picker && canAdd && (
        <NewOfferPicker
          loc={loc}
          onClose={() => setPicker(false)}
          onPick={(t) => {
            setPicker(false);
            setOfferFor(t);
          }}
        />
      )}
      <ServerOfferDrawer
        target={offerFor}
        onClose={() => setOfferFor(null)}
        onDone={(o) => {
          setOfferFor(null);
          refresh(`Offer ${o.code} saved as a draft. Prepare its letter, then send the candidate their link.`);
          setLetterId(o.id);
        }}
      />
      <ServerOfferLetter offerId={letterId} onClose={() => setLetterId(null)} onChanged={() => refresh()} notify={(t, tone) => setMsg({ text: t, tone: tone ?? 'info' })} />
      <RecordAnswerDialog
        answer={answer}
        onClose={() => setAnswer(null)}
        onDone={(_, t) => {
          setAnswer(null);
          refresh(t);
        }}
      />
      <BackedOutDialog
        offer={backedOut}
        onClose={() => setBackedOut(null)}
        onDone={(_, t) => {
          setBackedOut(null);
          refresh(t);
        }}
      />
    </div>
  );
}

interface Waiting {
  target: OfferTarget;
  docs: ApplicationDocuments | null;
}

/** Candidates at the Offer stage in this location with no offer yet, and whether their documents are cleared. */
function NewOfferPicker({ loc, onClose, onPick }: { loc: string; onClose: () => void; onPick: (t: OfferTarget) => void }) {
  const [list, setList] = useState<Waiting[] | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    let live = true;
    (async () => {
      const [cands, drafts, sent, expired] = await Promise.all([
        candidatesApi.list({ stage: 'OFFER', locationId: loc, page: 1, pageSize: 100 }),
        offersApi.list({ status: 'DRAFT', locationId: loc, page: 1, pageSize: 100 }),
        offersApi.list({ status: 'SENT', locationId: loc, page: 1, pageSize: 100 }),
        offersApi.list({ status: 'EXPIRED', locationId: loc, page: 1, pageSize: 100 }),
      ]);
      // An accepted offer moves the candidate to Hired and a declined one closes them out, so only these count.
      const offered = new Set([...drafts.items, ...sent.items, ...expired.items].map((o) => o.application.id));
      const targets = cands.items.flatMap((c) =>
        c.applications
          .filter((a) => a.stage === 'OFFER' && !a.exit && !offered.has(a.id))
          .map<OfferTarget>((a) => ({ applicationId: a.id, candidateId: c.id, candidateName: c.name, jobId: a.job.id, jobTitle: a.job.title, locationId: c.location.id })),
      );
      const docs = await Promise.all(targets.map((t) => documentsApi.get(t.applicationId).catch(() => null)));
      if (live) setList(targets.map((target, n) => ({ target, docs: docs[n] })));
    })().catch((e) => live && setError(errorMessage(e)));
    return () => {
      live = false;
    };
  }, [loc]);

  return (
    <Drawer open onClose={onClose} title="New offer" description="Choose a candidate who is at the Offer stage.">
      {error ? (
        <div className="tx-err" role="alert">
          The candidates could not be loaded: {error}
        </div>
      ) : !list ? (
        <div className="hm-col-empty">Loading…</div>
      ) : !list.length ? (
        <div className="note-box">
          <WarnIcon />
          <div>No candidate is waiting for an offer. Move a candidate to the Offer stage on a job&apos;s pipeline first.</div>
        </div>
      ) : (
        <div className="hm-pick">
          {list.map(({ target: t, docs }) => {
            const label = docsLabel(docs);
            return docs?.cleared ? (
              <button key={t.applicationId} type="button" className="hm-pick-row" onClick={() => onPick(t)}>
                <span>
                  <b>{t.candidateName}</b>
                  <small>{t.jobTitle}</small>
                </span>
                <span className="lnk">Create →</span>
              </button>
            ) : (
              <Link key={t.applicationId} href={`/hiring/candidates/${t.candidateId}`} className="hm-pick-row" onClick={onClose}>
                <span>
                  <b>{t.candidateName}</b>
                  <small>{t.jobTitle}</small>
                  <span className={`dc-chip tone-${label.tone}`}>{label.text}</span>
                </span>
                <span className="lnk">Collect documents →</span>
              </Link>
            );
          })}
        </div>
      )}
    </Drawer>
  );
}
