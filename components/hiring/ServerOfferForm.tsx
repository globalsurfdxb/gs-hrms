'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { Button } from '@/components/ui/Card';
import { Drawer } from '@/components/ui/Drawer';
import { DateField } from '@/components/ui/DateField';
import { Fg, OfferBadge, money, payUnit, useHiringLocation } from '@/components/hiring/HiringBits';
import { errorMessage } from '@/lib/api';
import { addDays, todayISO } from '@/lib/dates';
import { INDIA_OFFER_LINES, UAE_OFFER_LINES } from '@/lib/hiringTypes';
import { type ServerJobDetail, jobsApi } from '@/lib/jobsApi';
import {
  type ApplicationDocuments,
  OFFER_STATUS_OF,
  PROBATION_MONTHS,
  type ServerOffer,
  type ServerOfferDetail,
  docsLabel,
  documentsApi,
  offersApi,
} from '@/lib/offersApi';

/* Create an offer from the backend (local development), as OfferDrawer in HiringForms.tsx:
   POST /hiring/applications/:id/offer. Opened from the Offers page, a candidate's profile or a pipeline card. It first
   checks what the server would refuse — an offer already made (one per application) and the pre-offer documents
   (VERIFIED or WAIVED, BR-HIR-011) — and says so instead of showing the form. Company, location and currency come from
   the job on the server, which also works out the total and flags an offer above the budget. */

export interface OfferTarget {
  applicationId: string;
  candidateId: string;
  candidateName: string;
  jobId: string;
  jobTitle: string;
  /** The job's location id, e.g. Dubai. */
  locationId: string;
}

const AMOUNT = /^\d{1,12}(\.\d{1,2})?$/;

export function ServerOfferDrawer({ target, onClose, onDone }: { target: OfferTarget | null; onClose: () => void; onDone: (offer: ServerOfferDetail) => void }) {
  return target ? <OfferForm key={target.applicationId} target={target} onClose={onClose} onDone={onDone} /> : null;
}

interface Check {
  /** Null without Jobs → View: the budget is then not shown. */
  job: ServerJobDetail | null;
  docs: ApplicationDocuments;
  offer: ServerOffer | null;
}

function OfferForm({ target, onClose, onDone }: { target: OfferTarget; onClose: () => void; onDone: (offer: ServerOfferDetail) => void }) {
  const { locations } = useHiringLocation();
  const [check, setCheck] = useState<Check | null>(null);
  const [loadError, setLoadError] = useState('');
  const [lines, setLines] = useState<Record<string, string>>({});
  const [joining, setJoining] = useState(addDays(todayISO(), 30));
  const [probation, setProbation] = useState<number>(6);
  const [expiry, setExpiry] = useState(addDays(todayISO(), 7));
  const [attempted, setAttempted] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let live = true;
    Promise.all([jobsApi.get(target.jobId).catch(() => null), documentsApi.get(target.applicationId), offersApi.forApplication(target.applicationId)])
      .then(([job, docs, offer]) => live && setCheck({ job, docs, offer }))
      .catch((e) => live && setLoadError(errorMessage(e)));
    return () => {
      live = false;
    };
  }, [target.jobId, target.applicationId]);

  const job = check?.job ?? null;
  const cur = job?.budgetMax.currency ?? locations.find((l) => l.id === target.locationId)?.currency ?? 'AED';
  const labels = cur === 'INR' ? INDIA_OFFER_LINES : UAE_OFFER_LINES;
  const amount = (l: string) => (lines[l] ?? '').trim();
  const total = labels.reduce((n, l) => n + (Number(amount(l)) || 0), 0);
  const over = !!job && total > Number(job.budgetMax.amount);

  const errors: Record<string, string> = {};
  if (!(Number(amount(labels[0])) > 0)) errors.basic = `${labels[0]} is required.`;
  for (const l of labels) if (amount(l) && !AMOUNT.test(amount(l))) errors[l] = 'Use an amount like 9000 or 9000.50.';
  if (!joining) errors.joining = 'Choose a joining date.';
  else if (joining < todayISO()) errors.joining = 'The joining date is in the past.';
  if (!expiry) errors.expiry = 'Choose when the offer expires.';
  else if (joining && expiry > joining) errors.expiry = 'The offer should expire on or before the joining date.';
  const shown = (k: string) => (attempted ? errors[k] : undefined);

  const save = async () => {
    setAttempted(true);
    if (Object.keys(errors).length || busy) return;
    setBusy(true);
    setError('');
    try {
      // Basic always; the other lines only when they have an amount.
      const body = labels.filter((l, i) => i === 0 || Number(amount(l)) > 0).map((l) => ({ label: l, amount: amount(l) }));
      onDone(await offersApi.create(target.applicationId, { lines: body, joiningDate: joining, probationMonths: probation, expiryDate: expiry }));
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  const ready = !!check && !check.offer && check.docs.cleared;
  const budget = job ? `${job.code} · ${job.title} · budget ${money(Number(job.budgetMin.amount), cur)} – ${money(Number(job.budgetMax.amount), cur)} ${payUnit(cur)}` : target.jobTitle;

  return (
    <Drawer
      open
      onClose={onClose}
      title={`Offer for ${target.candidateName}`}
      description={budget}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {ready ? 'Cancel' : 'Close'}
          </Button>
          {ready && (
            <Button variant="primary" onClick={save} disabled={busy}>
              {busy ? 'Saving…' : 'Save offer'}
            </Button>
          )}
        </>
      }
    >
      {loadError ? (
        <div className="tx-err" role="alert">
          The offer cannot be started: {loadError}
        </div>
      ) : !check ? (
        <div className="hm-col-empty">Checking the pre-offer documents…</div>
      ) : check.offer ? (
        <div className="note-box">
          <div>
            {target.candidateName} already has offer <b>{check.offer.code}</b> <OfferBadge status={OFFER_STATUS_OF[check.offer.status]} /> for this job. There is one offer per application.{' '}
            <Link href="/hiring/offers" style={{ color: 'var(--primary)', fontWeight: 600, textDecoration: 'none' }}>
              Open the Offers page
            </Link>
          </div>
        </div>
      ) : !check.docs.cleared ? (
        <div className="note-box warn">
          <div>
            <b>Pre-offer documents first.</b> {docsLabel(check.docs).text}. An offer can be created once the documents are verified or the check is skipped with a reason.{' '}
            <Link href={`/hiring/candidates/${target.candidateId}`} style={{ color: 'var(--primary)', fontWeight: 600, textDecoration: 'none' }} onClick={onClose}>
              Open {target.candidateName}&apos;s documents
            </Link>
          </div>
        </div>
      ) : (
        <>
          {error && (
            <div className="tx-err" role="alert" style={{ marginBottom: 12 }}>
              {error}
            </div>
          )}
          <div className="form-grid hm-form">
            <div className="fg full">
              <label>{cur === 'INR' ? 'Compensation breakdown (INR per year)' : `Salary breakdown (${cur} per month)`}</label>
            </div>
            {labels.map((l, i) => (
              <Fg key={l} label={l} required={i === 0} error={i === 0 ? (shown('basic') ?? shown(l)) : shown(l)}>
                <input type="number" min={0} step="0.01" inputMode="decimal" value={lines[l] ?? ''} onChange={(e) => setLines((p) => ({ ...p, [l]: e.target.value }))} />
              </Fg>
            ))}
            <div className="fg full">
              <div className={`hm-total ${over ? 'over' : ''}`}>
                <span>Total {payUnit(cur)}</span>
                <b>{money(total, cur)}</b>
              </div>
              {over && <span className="hint" style={{ color: '#B45309' }}>Above the requisition budget maximum. The offer is flagged, not refused.</span>}
            </div>
            <Fg label="Joining date" required error={shown('joining')}>
              <DateField value={joining} min={todayISO()} onChange={(e) => setJoining(e.target.value)} />
            </Fg>
            <Fg label="Probation (months)">
              <select value={probation} onChange={(e) => setProbation(Number(e.target.value))}>
                {PROBATION_MONTHS.map((m) => (
                  <option key={m} value={m}>
                    {m === 0 ? 'None' : m}
                  </option>
                ))}
              </select>
            </Fg>
            <Fg label="Offer expires on" required error={shown('expiry')} hint="The candidate can answer until the end of this day, local time.">
              <DateField value={expiry} min={todayISO()} max={joining || undefined} onChange={(e) => setExpiry(e.target.value)} />
            </Fg>
          </div>
        </>
      )}
    </Drawer>
  );
}
