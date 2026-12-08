'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { Button } from '@/components/ui/Card';
import { Drawer } from '@/components/ui/Drawer';
import { ShieldIcon } from '@/components/icons';
import { useOrg } from '@/context/OrgContext';
import { ApiError, errorMessage } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { ONBOARDING_STATUS_LABEL, type OnboardingCase, type OnboardingEvent, onboardingApi } from '@/lib/onboardingApi';

/* Deciding on a submitted onboarding, and a case's history (backend, local development).
   ReviewDrawer is the demo's "Review & approve" drawer over POST /onboarding/:id/approve and /send-back: who is joining,
   the role they get on approval, the history, and a note (required to send back). The server's viewer says who may
   decide: `decide` (send back: Onboarding → Edit, not the person who submitted it) and `approve` (also not anyone who
   saved the case, BR-ONB-014). The buttons follow it and say why when they are off. A joiner who will be HR or Super
   Admin needs a Super Admin to approve (BR-ONB-013); a custom role needs an approver who holds all of its permissions
   (BR-IAM-006), which only the server can tell.
   OnboardingHistory lists the history newest first. The wizard saves a moment after each change, so a run of saves by
   one person is shown as one entry with the steps it touched. */

const NOTE_MAX = 500;
const PRIVILEGED_ROLES = ['Super Admin', 'HR'];

const ACTION_LABEL: Record<string, string> = {
  started: 'Started',
  saved: 'Saved',
  submitted: 'Submitted for approval',
  resubmitted: 'Sent for approval again',
  approved: 'Approved',
  sent_back: 'Sent back',
  discarded: 'Discarded',
};

const when = (iso: string) => new Date(iso).toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
const clock = (iso: string) => new Date(iso).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
const sameDay = (a: string, b: string) => new Date(a).toDateString() === new Date(b).toDateString();
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

interface Entry {
  key: string;
  action: string;
  by: string;
  first: string;
  last: string;
  count: number;
  note: string | null;
  /** Saves only: the sections changed and the furthest step ("Step 2 of 10"). */
  steps: string[];
  reached: string;
}

/** A save's note, "Steps: personal, employment · Step 2 of 10", as its sections and step. */
function saveNote(note: string | null): { steps: string[]; reached: string } {
  const parts = (note ?? '').split(' · ');
  const steps = parts.find((p) => p.startsWith('Steps: '))?.slice('Steps: '.length).split(', ').filter(Boolean) ?? [];
  return { steps, reached: parts.find((p) => /^Step \d+ of \d+$/.test(p)) ?? '' };
}

/** Newest first; saves in a row by the same person become one entry. */
export function groupHistory(history: OnboardingEvent[]): Entry[] {
  const out: Entry[] = [];
  for (const e of history) {
    const prev = out[out.length - 1];
    const save = e.action === 'saved' ? saveNote(e.note) : { steps: [], reached: '' };
    if (prev && e.action === 'saved' && prev.action === 'saved' && prev.by === e.by) {
      prev.count += 1;
      prev.last = e.at;
      for (const s of save.steps) if (!prev.steps.includes(s)) prev.steps.push(s);
      if (save.reached) prev.reached = save.reached;
      continue;
    }
    out.push({ key: e.id, action: e.action, by: e.by, first: e.at, last: e.at, count: 1, note: e.note, ...save });
  }
  return out.reverse();
}

function describe(e: Entry): { title: string; sub: string } {
  if (e.action === 'saved') {
    return { title: e.count > 1 ? `Saved ${e.count} times` : 'Saved', sub: [e.steps.map(cap).join(', '), e.reached].filter(Boolean).join(' · ') };
  }
  const title = ACTION_LABEL[e.action] ?? cap(e.action.replace(/_/g, ' '));
  const decision = e.action === 'approved' || e.action === 'sent_back';
  return { title, sub: e.note ? (decision ? `“${e.note}”` : e.note) : '' };
}

const span = (e: Entry) => (e.count === 1 ? when(e.first) : sameDay(e.first, e.last) ? `${when(e.first)}–${clock(e.last)}` : `${when(e.first)} – ${when(e.last)}`);

/** The case's history, newest first; the first `limit` entries until "Show all". */
export function OnboardingHistory({ history, limit = 8 }: { history: OnboardingEvent[]; limit?: number }) {
  const [all, setAll] = useState(false);
  const entries = groupHistory(history);
  if (!entries.length) return <div style={{ fontSize: 12.5, color: 'var(--muted)' }}>Nothing recorded yet.</div>;
  const shown = all ? entries : entries.slice(0, limit);
  return (
    <>
      <div className="tl">
        {shown.map((e) => {
          const d = describe(e);
          return (
            <div key={e.key} className="tl-item">
              <span className="tl-dot">
                <i />
              </span>
              <div className="tl-t">{d.title}</div>
              {d.sub && <div className="tl-s">{d.sub}</div>}
              <div className="tl-time">
                {e.by} · {span(e)}
              </div>
            </div>
          );
        })}
      </div>
      {entries.length > limit && (
        <Button size="sm" style={{ marginTop: 12 }} onClick={() => setAll((v) => !v)}>
          {all ? 'Show fewer' : `Show all ${entries.length}`}
        </Button>
      )}
    </>
  );
}

/** A case's history in a drawer, loaded when it opens (the wizard's own copy is from when the page was opened). */
export function HistoryDrawer({ id, title, onClose }: { id: string; title: string; onClose: () => void }) {
  const [history, setHistory] = useState<OnboardingEvent[] | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    let live = true;
    onboardingApi
      .get(id)
      .then((c) => live && setHistory(c.history))
      .catch((e) => live && setError(errorMessage(e)));
    return () => {
      live = false;
    };
  }, [id]);
  return (
    <Drawer open onClose={onClose} title="History" description={title}>
      {error ? (
        <div className="note-box" role="alert">
          <ShieldIcon />
          <div>The history could not be loaded: {error}</div>
        </div>
      ) : !history ? (
        <div style={{ color: 'var(--muted)' }}>Loading…</div>
      ) : (
        <OnboardingHistory history={history} limit={20} />
      )}
    </Drawer>
  );
}

/** Approve or send back an onboarding that is waiting for approval. Opened from the list (`id` only: the case is
    loaded) or from the case page (`initial`). `onDone` gets the case as the server returned it. */
export function ReviewDrawer({ id, initial, onClose, onDone }: { id: string; initial?: OnboardingCase; onClose: () => void; onDone: (c: OnboardingCase, message: string) => void }) {
  const me = useAuth().user;
  const { companies, departments, designations } = useOrg();
  const [c, setC] = useState<OnboardingCase | null>(initial ?? null);
  const [loadError, setLoadError] = useState('');
  const [note, setNote] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState<'' | 'approve' | 'send-back'>('');

  useEffect(() => {
    if (initial) return;
    let live = true;
    onboardingApi
      .get(id)
      .then((x) => live && setC(x))
      .catch((e) => live && setLoadError(errorMessage(e)));
    return () => {
      live = false;
    };
  }, [id, initial]);

  const role = c?.requestedRole?.name ?? 'Employee';
  const pending = c?.status === 'PENDING_APPROVAL';
  const mine = !!c?.submittedBy && c.submittedBy.id === me?.employeeId;
  const blocker = !c
    ? ''
    : !pending
      ? `This onboarding is ${ONBOARDING_STATUS_LABEL[c.status].toLowerCase()}: there is nothing to decide.`
      : !c.viewer.decide
        ? mine
          ? 'You submitted this onboarding, so someone else with Onboarding → Edit approves it or sends it back.'
          : 'Approving or sending back an onboarding needs Onboarding → Edit.'
        : !c.viewer.approve
          ? 'You filled in part of this onboarding, so someone else must approve it. You can still send it back with a note.'
          : '';
  // BR-ONB-013: the server refuses it too (403 onboarding.privileged_role).
  const privileged = !!c && pending && c.viewer.approve && PRIVILEGED_ROLES.includes(role) && me?.role !== 'Super Admin';

  const decide = async (to: 'approve' | 'send-back') => {
    if (!c) return;
    const text = note.trim();
    if (to === 'send-back' && !text) return setError('Say what needs to change, so the person who prepared it knows what to fix.');
    setBusy(to);
    setError('');
    try {
      const next = to === 'approve' ? await onboardingApi.approve(c.id, c.updatedAt, text || undefined) : await onboardingApi.sendBack(c.id, c.updatedAt, text);
      onDone(
        next,
        to === 'approve'
          ? `${next.name} is approved${next.employee ? `: ${next.employee.employeeCode} is now active with the ${role} role` : ''}.`
          : `${next.name} was sent back${c.submittedBy ? ` to ${c.submittedBy.name}` : ''} with your note.`,
      );
    } catch (e) {
      if (e instanceof ApiError && (e.code === 'onboarding.changed' || e.code === 'onboarding.not_pending')) {
        setError(e.code === 'onboarding.not_pending' ? 'Someone else already approved it or sent it back. It has been loaded again.' : 'This onboarding changed since you opened it. It has been loaded again: look it over before deciding.');
        try {
          setC(await onboardingApi.get(c.id));
        } catch {
          /* keep the copy on screen; the message says what happened */
        }
      } else setError(errorMessage(e));
    } finally {
      setBusy('');
    }
  };

  const e = c?.employment;
  const position = [designations.find((d) => d.id === e?.designationId)?.title, departments.find((d) => d.id === e?.departmentId)?.name].filter(Boolean).join(' · ');
  const rows: [string, string][] = c
    ? [
        ['Employee ID', c.employee?.employeeCode ?? '—'],
        ['Role on approval', role],
        ['Position', position || '—'],
        ['Company', companies.find((x) => x.id === e?.companyId)?.name ?? '—'],
        ['Work location', c.location.name],
        ['Joining date', e?.joiningDate || c.joiningDate || '—'],
        ['Work email', e?.workEmail || '—'],
        ['From', c.offer ? `Offer ${c.offer.code}` : 'Started by hand'],
        ['Submitted by', c.submittedBy ? `${c.submittedBy.name}${c.submittedAt ? ` · ${when(c.submittedAt)}` : ''}` : '—'],
      ]
    : [];

  return (
    <Drawer
      open
      onClose={onClose}
      title="Review onboarding"
      description={c ? `${c.name} · ${c.code}` : undefined}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="ghost" disabled={!c?.viewer.decide || !!busy} onClick={() => void decide('send-back')} title="Return it to the person who prepared it, with a note on what to fix">
            {busy === 'send-back' ? 'Sending back…' : 'Send back'}
          </Button>
          <Button variant="primary" disabled={!c?.viewer.approve || privileged || !!busy} onClick={() => void decide('approve')} title={`Make the employee active with the ${role} role`}>
            {busy === 'approve' ? 'Approving…' : 'Approve'}
          </Button>
        </>
      }
    >
      {loadError ? (
        <div className="note-box" role="alert">
          <ShieldIcon />
          <div>The onboarding could not be loaded: {loadError}</div>
        </div>
      ) : !c ? (
        <div style={{ color: 'var(--muted)' }}>Loading…</div>
      ) : (
        <>
          {(blocker || privileged) && (
            <div className="note-box" style={{ marginBottom: 14 }}>
              <ShieldIcon />
              <div>{blocker || `Only a Super Admin can approve a joiner who will be ${role}. You can still send it back with a note.`}</div>
            </div>
          )}
          {error && !c.viewer.decide && (
            <div className="note-box" style={{ marginBottom: 14 }} role="alert">
              <ShieldIcon />
              <div>{error}</div>
            </div>
          )}

          <div className="subhd">Who is joining</div>
          <div className="ap-facts">
            {rows.map(([k, v]) => (
              <div key={k}>
                <span>{k}</span>
                <b>{v}</b>
              </div>
            ))}
          </div>
          {c.employee && (
            <div style={{ marginTop: 8 }}>
              <Link href={`/directory/${c.employee.employeeCode}`} className="btn sm ghost">
                Open the full employee record
              </Link>
            </div>
          )}
          {pending && (
            <p style={{ fontSize: 12.5, color: 'var(--muted)', marginTop: 12 }}>
              Approving makes {c.name} active with the {role} role. Sending back returns the onboarding{c.submittedBy ? ` to ${c.submittedBy.name}` : ''} to correct; the employee stays Onboarding until it is approved.
            </p>
          )}

          {c.viewer.decide && (
            <div className="fg full" style={{ marginTop: 14 }}>
              <label htmlFor="onb-decision-note">Note (needed when sending back)</label>
              <textarea
                id="onb-decision-note"
                rows={4}
                maxLength={NOTE_MAX}
                value={note}
                onChange={(ev) => {
                  setNote(ev.target.value);
                  setError('');
                }}
                placeholder="For example: the bank branch is missing, or the passport expiry looks wrong."
                aria-invalid={!!error || undefined}
                style={{ padding: '9px 12px', border: '1px solid var(--border)', borderRadius: 'var(--r-sm)', fontSize: 13, fontFamily: 'inherit', resize: 'vertical' }}
              />
              {error && (
                <span className="tx-err" role="alert">
                  {error}
                </span>
              )}
            </div>
          )}

          <div className="subhd" style={{ marginTop: 18 }}>
            History
          </div>
          <OnboardingHistory history={c.history} limit={6} />
        </>
      )}
    </Drawer>
  );
}
