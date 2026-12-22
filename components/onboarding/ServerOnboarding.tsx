'use client';

import { Suspense, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { PageHeader } from '@/components/ui/PageHeader';
import { Card, CardHeader, Button, EmptyState } from '@/components/ui/Card';
import { StatStrip } from '@/components/ui/StatStrip';
import { Avatar } from '@/components/ui/Avatar';
import { Drawer } from '@/components/ui/Drawer';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { CheckIcon, ClockIcon, JoinIcon, SearchIcon, ShieldIcon, XIcon } from '@/components/icons';
import { STEPS, initialsOf } from '@/components/onboarding/WizardFields';
import { OnboardingStatusBadge, ServerOnboardingWizard } from '@/components/onboarding/ServerOnboardingWizard';
import { ReviewDrawer } from '@/components/onboarding/ServerOnboardingReview';
import { JoiningFormChip, SendJoiningFormDrawer, readyOfferTarget } from '@/components/onboarding/ServerJoiningForm';
import { useStageMailPrompt } from '@/components/hiring/StageMailPrompt';
import { useOrg } from '@/context/OrgContext';
import { ApiError, errorMessage } from '@/lib/api';
import { can } from '@/lib/access';
import { useAuth, usePermissions } from '@/lib/auth';
import { daysBetween, todayISO } from '@/lib/dates';
import { type OnboardingRow, type OnboardingStatus, type OnboardingSummary, type ReadyOffer, onboardingApi } from '@/lib/onboardingApi';

/* Onboarding from the backend (local development), as app/onboarding/page.tsx. The list, tiles and accepted offers
   come from the server for every location (Onboarding → View). /onboarding?case=<id> opens a case in the wizard;
   /onboarding?hire=<offerId> (Start onboarding on an accepted offer) starts one prefilled from the offer, or opens the
   one already open for it. Starting from an offer needs Offers → View and full hiring access, so the accepted offers
   card shows only to those who may. A case awaiting approval is reviewed in a drawer (Review & approve: approve, or
   send back with a note) by someone with Onboarding → Edit other than its submitter; any case that cannot be changed
   opens read-only with its history (View). "Send joining form" on an accepted offer starts the onboarding and makes the
   joiner's form link in one go (sending starts the case; needs Onboarding → Add and Edit, and Identity & bank → View);
   each open case shows where its joining form stands. */

const FEATURE = 'employee:ops:onboarding';
const PAGE_SIZE = 50;
const FILTERS: { status: OnboardingStatus | 'OPEN'; label: string }[] = [
  { status: 'OPEN', label: 'All statuses' },
  { status: 'DRAFT', label: 'In progress' },
  { status: 'SENT_BACK', label: 'Sent back' },
  { status: 'PENDING_APPROVAL', label: 'Awaiting approval' },
  { status: 'APPROVED', label: 'Approved' },
  { status: 'DISCARDED', label: 'Discarded' },
];

export function ServerOnboarding() {
  return (
    <Suspense fallback={null}>
      <Routed />
    </Suspense>
  );
}

function Routed() {
  const params = useSearchParams();
  const caseId = params.get('case');
  const hire = params.get('hire');
  if (caseId) return <ServerOnboardingWizard key={caseId} id={caseId} />;
  if (hire) return <StartFromOffer key={hire} offerId={hire} />;
  return <OnboardingList />;
}

// One start per offer, also when React runs the effect twice in development.
const starting = new Map<string, Promise<string>>();
function startFor(offerId: string): Promise<string> {
  let p = starting.get(offerId);
  if (!p) {
    p = onboardingApi
      .start({ offerId })
      .then((c) => c.id)
      .catch((e: unknown) => {
        // Someone already started it: open that one.
        const open = e instanceof ApiError && e.code === 'onboarding.exists' ? e.details?.onboardingId : undefined;
        if (typeof open === 'string') return open;
        throw e;
      })
      .finally(() => setTimeout(() => starting.delete(offerId), 2000));
    starting.set(offerId, p);
  }
  return p;
}

/** Starts (or reopens) the onboarding of an accepted offer, then shows it in the wizard. */
function StartFromOffer({ offerId }: { offerId: string }) {
  const router = useRouter();
  const [problem, setProblem] = useState('');
  useEffect(() => {
    let live = true;
    startFor(offerId)
      .then((id) => live && router.replace(`/onboarding?case=${id}`))
      .catch((e) => live && setProblem(errorMessage(e)));
    return () => {
      live = false;
    };
  }, [offerId, router]);
  return (
    <div>
      <PageHeader eyebrow="Employee Lifecycle" title="Onboarding" description="Starting the onboarding from the accepted offer…" />
      {problem ? (
        <div className="note-box" role="alert">
          <ShieldIcon />
          <div style={{ flex: 1 }}>
            The onboarding could not be started: {problem}{' '}
            <Link href="/onboarding" className="lnk">
              Back to onboarding
            </Link>
          </div>
        </div>
      ) : (
        <div className="note-box" role="status">
          <ClockIcon />
          <div>Filling in the wizard from the offer…</div>
        </div>
      )}
    </div>
  );
}

function OnboardingList() {
  const router = useRouter();
  const perms = usePermissions() ?? [];
  const me = useAuth().user;
  const { locations, locationDef } = useOrg();
  const canAdd = can(perms, FEATURE, 'add');
  const canEdit = can(perms, FEATURE, 'edit');
  const canDelete = can(perms, FEATURE, 'delete');
  // The joining form link shows the joiner's identity and bank answers (all but the numbers): Identity & bank → View.
  const canLink = canAdd && canEdit && can(perms, 'employee:sensitive:identity-bank', 'view');
  const [sendFor, setSendFor] = useState<ReadyOffer | null>(null);
  const [status, setStatus] = useState<OnboardingStatus | 'OPEN'>('OPEN');
  const [text, setText] = useState('');
  const [q, setQ] = useState('');
  const [page, setPage] = useState(1);
  const [rows, setRows] = useState<{ items: OnboardingRow[]; total: number } | null>(null);
  const [summary, setSummary] = useState<OnboardingSummary | null>(null);
  const [ready, setReady] = useState<ReadyOffer[] | null>(null);
  const [loadError, setLoadError] = useState('');
  const [reload, setReload] = useState(0);
  const [note, setNote] = useState('');
  const [newOpen, setNewOpen] = useState(false);
  const [discarding, setDiscarding] = useState<OnboardingRow | null>(null);
  const [reviewing, setReviewing] = useState<OnboardingRow | null>(null);
  const { prompt: promptMail, dialog: mailDialog } = useStageMailPrompt(
    (m) => setNote(m.status === 'SKIPPED' ? 'The joining email was skipped. Open the onboarding to make a new link and copy it.' : m.status === 'FAILED' ? 'The joining email could not be sent. Look at it in Waiting to send.' : 'The joining email is on its way to the candidate.'),
    { lead: 'The onboarding is started and the joining form link is made.' },
  );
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
    onboardingApi
      .list({ status: status === 'OPEN' ? undefined : status, q: q || undefined, page, pageSize: PAGE_SIZE })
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
  }, [status, q, page, reload]);

  useEffect(() => {
    let live = true;
    onboardingApi
      .summary()
      .then((s) => live && setSummary(s))
      .catch(() => live && setSummary(null));
    return () => {
      live = false;
    };
  }, [reload]);

  // Accepted offers need Onboarding → Add, Offers → View and full hiring access: anyone else does not see the card.
  useEffect(() => {
    let live = true;
    if (!canAdd) return;
    onboardingApi
      .readyOffers()
      .then((r) => live && setReady(r.items))
      .catch(() => live && setReady(null));
    return () => {
      live = false;
    };
  }, [canAdd, reload]);

  const locName = (id: string) => locationDef(id)?.name ?? id;
  const startLabel = (iso: string) => {
    const d = daysBetween(today, iso);
    return d === 0 ? 'Starts today' : d > 0 ? `Starts in ${d} day${d === 1 ? '' : 's'}` : `Started ${-d} day${d === -1 ? '' : 's'} ago`;
  };
  const mayDiscard = (r: OnboardingRow) => r.status === 'DRAFT' && (canDelete || (canEdit && r.createdBy.id === me?.employeeId));
  const lastPage = rows ? Math.max(1, Math.ceil(rows.total / PAGE_SIZE)) : 1;
  const filtered = !!q || status !== 'OPEN';

  const discard = async (r: OnboardingRow) => {
    setDiscarding(null);
    try {
      await onboardingApi.discard(r.id, r.updatedAt);
      setNote(`The onboarding of ${r.name} was discarded. It stays in the list under Discarded.`);
    } catch (e) {
      setNote(e instanceof ApiError && e.code === 'onboarding.changed' ? `${r.name}'s onboarding was changed by someone else. Look at it again before discarding.` : `It could not be discarded: ${errorMessage(e)}`);
    }
    setReload((n) => n + 1);
  };

  return (
    <div>
      <PageHeader
        eyebrow="Employee Lifecycle"
        title="Onboarding"
        description="A guided 10-step wizard capturing the full employee record. Creates the employee as Onboarding and sends the request for approval."
        actions={
          canAdd ? (
            <Button variant="primary" onClick={() => setNewOpen(true)}>
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2}>
                <path d="M12 5v14M5 12h14" />
              </svg>
              New onboarding
            </Button>
          ) : undefined
        }
      />

      <StatStrip
        items={[
          { label: 'In progress', value: summary?.inProgress ?? '—', icon: <JoinIcon />, tone: 'blue', hint: 'Being filled in or sent back' },
          { label: 'Awaiting approval', value: summary?.awaitingApproval ?? '—', icon: <ShieldIcon />, tone: 'amber', hint: 'Ready for sign-off' },
          { label: 'Starting in 30 days', value: summary?.startingIn30Days ?? '—', icon: <ClockIcon />, tone: 'purple', hint: 'Joining date approaching' },
          { label: 'Average progress', value: summary ? (summary.averageProgress === null ? '—' : `${summary.averageProgress}%`) : '—', icon: <CheckIcon />, tone: 'green', hint: `Of ${STEPS.length} wizard steps` },
        ]}
      />

      {note && (
        <div className="note-box" style={{ marginBottom: 14 }} role="status">
          <CheckIcon />
          <div style={{ flex: 1 }}>{note}</div>
          <button type="button" className="icon-act" aria-label="Dismiss" onClick={() => setNote('')}>
            <XIcon />
          </button>
        </div>
      )}
      {loadError && (
        <div className="note-box" style={{ marginBottom: 14 }} role="alert">
          <ShieldIcon />
          <div style={{ flex: 1 }}>Onboardings could not be loaded: {loadError}</div>
          <Button size="sm" onClick={() => setReload((n) => n + 1)}>
            Try again
          </Button>
        </div>
      )}

      {!!ready?.length && (
        <Card className="row-gap">
          <CardHeader title="Accepted offers" sub="From Hiring Management. Start onboarding with the candidate's details already filled in." />
          <div className="lc-list">
            {ready.map((o) => (
              <div key={o.offerId} className="doc">
                <div className="lc-onb-row" style={{ flex: 1, minWidth: 0 }}>
                  <Avatar initials={initialsOf(o.candidateName)} seed={o.jobTitle} size={42} />
                  <div className="grow">
                    <div className="nm">{o.candidateName}</div>
                    <div className="mt">
                      {o.jobTitle} · {locName(o.locationId)} · {o.code}
                    </div>
                    <div className="mt" style={{ marginTop: 2 }}>
                      Joins {o.joiningDate}
                    </div>
                  </div>
                  {canLink && (
                    <Button size="sm" title="Start the onboarding and send the joiner a form for their own details" onClick={() => setSendFor(o)}>
                      Send joining form
                    </Button>
                  )}
                  <Link href={`/onboarding?hire=${o.offerId}`} className="btn sm primary">
                    Start onboarding
                  </Link>
                </div>
              </div>
            ))}
          </div>
        </Card>
      )}

      <Card className="row-gap">
        <CardHeader title="Onboardings" sub="Across all locations, latest change first" />
        <div className="tbar">
          <div className="tsearch" style={{ width: 260 }}>
            <SearchIcon />
            <input value={text} onChange={(e) => setText(e.target.value)} placeholder="Search name or ONB code…" aria-label="Search onboardings" />
          </div>
          <select
            value={status}
            onChange={(e) => {
              setStatus(e.target.value as typeof status);
              setPage(1);
            }}
            className="chip"
            aria-label="Status"
          >
            {FILTERS.map((f) => (
              <option key={f.status} value={f.status}>
                {f.label}
              </option>
            ))}
          </select>
          {filtered && (
            <button
              type="button"
              className="chip"
              onClick={() => {
                setText('');
                setQ('');
                setStatus('OPEN');
                setPage(1);
              }}
            >
              <XIcon /> Clear filters
            </button>
          )}
          <span className="sp" />
          {rows && <span className="lc-count">{rows.total} onboarding{rows.total === 1 ? '' : 's'}</span>}
        </div>

        {!rows ? (
          !loadError && <div style={{ padding: 20, color: 'var(--muted)' }}>Loading…</div>
        ) : !rows.items.length ? (
          <div>
            <EmptyState
              icon={<JoinIcon />}
              title={filtered ? 'No matching onboardings' : 'No onboardings yet'}
              description={filtered ? 'Try a different search or status.' : 'Start a new onboarding to capture a joiner’s record and provision their assets.'}
            />
            {!filtered && canAdd && (
              <div style={{ padding: '0 0 20px', textAlign: 'center' }}>
                <Button variant="primary" onClick={() => setNewOpen(true)}>
                  New onboarding
                </Button>
              </div>
            )}
          </div>
        ) : (
          <div className="lc-list">
            {rows.items.map((r) => {
              const open = r.status === 'DRAFT' || r.status === 'SENT_BACK';
              return (
                <div key={r.id} className="doc">
                  <div className="lc-onb-row" style={{ flex: 1, minWidth: 0 }}>
                    <Avatar initials={initialsOf(r.name)} seed={r.name} size={42} />
                    <div className="grow">
                      <div className="nm">{r.name}</div>
                      <div className="mt">
                        {r.code} · {r.offer ? `Offer ${r.offer.code}` : 'Started by hand'} · {locName(r.locationId)}
                      </div>
                      <div className="mt" style={{ marginTop: 2 }}>
                        {r.joiningDate ? `${startLabel(r.joiningDate)} · ${r.joiningDate}` : 'Joining date not set'} · started by {r.createdBy.name}
                      </div>
                    </div>
                    {r.status !== 'DISCARDED' && (
                      <div className="lc-onb-prog">
                        <div className="lc-prog">
                          <i style={{ width: `${(Math.min(r.step, STEPS.length) / STEPS.length) * 100}%` }} />
                        </div>
                        <span>
                          Step {Math.min(r.step, STEPS.length)}/{STEPS.length}
                        </span>
                      </div>
                    )}
                    {open && r.joiningFormStatus && <JoiningFormChip status={r.joiningFormStatus} />}
                    <OnboardingStatusBadge status={r.status} />
                    {r.status === 'PENDING_APPROVAL' &&
                      (canEdit ? (
                        <Button size="sm" variant="primary" title="Look over this joiner and approve the onboarding, or send it back" onClick={() => setReviewing(r)}>
                          Review &amp; approve
                        </Button>
                      ) : (
                        <span className="faint" style={{ fontSize: 12 }}>
                          Waiting for approval
                        </span>
                      ))}
                    {open && canEdit ? (
                      <Button size="sm" variant="primary" onClick={() => router.push(`/onboarding?case=${r.id}`)}>
                        {r.status === 'SENT_BACK' ? 'Correct' : 'Continue'}
                      </Button>
                    ) : (
                      !(r.status === 'PENDING_APPROVAL' && canEdit) && (
                        <Link href={`/onboarding?case=${r.id}`} className="btn sm ghost">
                          View
                        </Link>
                      )
                    )}
                    {mayDiscard(r) && (
                      <Button size="sm" variant="ghost" onClick={() => setDiscarding(r)}>
                        Discard
                      </Button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {rows && rows.total > PAGE_SIZE && (
          <div className="tfoot lc-foot">
            <span>
              {(page - 1) * PAGE_SIZE + 1}–{Math.min(rows.total, page * PAGE_SIZE)} of {rows.total}
            </span>
            <span style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
              <button type="button" className="chip" disabled={page <= 1} onClick={() => setPage(page - 1)}>
                ← Previous
              </button>
              Page {page} of {lastPage}
              <button type="button" className="chip" disabled={page >= lastPage} onClick={() => setPage(page + 1)}>
                Next →
              </button>
            </span>
          </div>
        )}
      </Card>

      {reviewing && (
        <ReviewDrawer
          id={reviewing.id}
          onClose={() => setReviewing(null)}
          onDone={(_c, message) => {
            setReviewing(null);
            setNote(message);
            setReload((n) => n + 1);
          }}
        />
      )}
      {newOpen && <NewOnboarding locations={locations} onClose={() => setNewOpen(false)} onStarted={(id) => router.push(`/onboarding?case=${id}`)} />}
      {sendFor && (
        <SendJoiningFormDrawer
          key={sendFor.offerId}
          target={readyOfferTarget(sendFor, () => startFor(sendFor.offerId))}
          onClose={() => setSendFor(null)}
          onMade={(c, mail) => {
            setNote(`${c.name}'s onboarding (${c.code}) is started and the joining form link is made.${mail ? ' The joining email is waiting for you to send it.' : ''} Open the onboarding to follow the form or fill in the rest.`);
            setReload((n) => n + 1);
            promptMail(mail);
          }}
        />
      )}
      {mailDialog}
      <ConfirmDialog
        open={!!discarding}
        title="Discard this onboarding?"
        message={discarding ? `${discarding.name}'s answers are wiped. The case stays in the list under Discarded.${discarding.offer ? ' The accepted offer can be onboarded again.' : ''}` : ''}
        confirmLabel="Discard"
        danger
        onConfirm={() => discarding && void discard(discarding)}
        onCancel={() => setDiscarding(null)}
      />
    </div>
  );
}

/** Starts an onboarding by hand: the work location (it decides the form) and the joiner's name. */
function NewOnboarding({ locations, onClose, onStarted }: { locations: { id: string; name: string }[]; onClose: () => void; onStarted: (id: string) => void }) {
  const [locationId, setLocationId] = useState(locations[0]?.id ?? '');
  const [name, setName] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const start = async () => {
    if (!locationId) return setError('Choose a work location.');
    if (name.trim().length < 2) return setError('Enter the joiner’s name.');
    setBusy(true);
    try {
      const c = await onboardingApi.start({ locationId, name: name.trim() });
      onStarted(c.id);
    } catch (e) {
      setError(errorMessage(e));
      setBusy(false);
    }
  };
  return (
    <Drawer
      open
      onClose={onClose}
      title="New onboarding"
      description="For a joiner without an accepted offer in Hiring Management. Accepted offers start from the Accepted offers card, already filled in."
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" onClick={() => void start()} disabled={busy}>
            {busy ? 'Starting…' : 'Start onboarding'}
          </Button>
        </>
      }
    >
      <div className="fg full" style={{ marginBottom: 14 }}>
        <label>
          Work location <span className="req">*</span>
        </label>
        <div className="subseg" style={{ marginBottom: 0, flexWrap: 'wrap' }}>
          {locations.map((l) => (
            <button key={l.id} type="button" className={l.id === locationId ? 'on' : ''} onClick={() => setLocationId(l.id)}>
              {l.name}
            </button>
          ))}
        </div>
        <span className="hint">Phone format, identity documents, bank, salary and document lists follow the location. It can be changed in step 1 until the onboarding is submitted.</span>
      </div>
      <div className="fg full">
        <label>
          Joiner&apos;s name <span className="req">*</span>
        </label>
        <input
          value={name}
          onChange={(e) => {
            setName(e.target.value);
            setError('');
          }}
          placeholder="e.g. Zayd Rahman"
          maxLength={150}
          autoFocus
        />
      </div>
      {error && (
        <div className="tx-err" role="alert" style={{ marginTop: 10 }}>
          {error}
        </div>
      )}
    </Drawer>
  );
}
