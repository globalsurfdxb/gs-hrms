'use client';

import { useState } from 'react';
import { Drawer } from '@/components/ui/Drawer';
import { Button } from '@/components/ui/Card';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { DateField } from '@/components/ui/DateField';
import { useStageMailPrompt } from '@/components/hiring/StageMailPrompt';
import { ApiError, errorMessage } from '@/lib/api';
import { todayISO } from '@/lib/dates';
import type { MailMessage, StageMail } from '@/lib/mailApi';
import { JOINING_FORM_STATUS_LABEL, type JoiningFormStatus, type JoiningFormSummary, type OnboardingCase, defaultJoiningDue, joiningFormApi } from '@/lib/onboardingApi';

/* The joiner's joining form on a backend case (O2): HR makes a private link, the joiner fills in their own details
   without signing in (/onboarding/form/<token>), and HR fills the case from them. On a case from an offer the link can
   go in the joining email: a draft from the "Joining form" template to the candidate's email on file, which HR sends,
   edits or skips like a stage email. Otherwise (or on "Skip email") the link is shown once to copy. Making a link
   needs Identity & bank → View; filling the case from it needs Identity & bank → Edit. Making or stopping a link does
   not change the case's version, so it never interrupts saving the wizard. Uploads on the form come later. */

const CHIP_STYLE: Record<JoiningFormStatus, React.CSSProperties | undefined> = {
  SENT: { background: '#e7f0fc', color: '#2f6fd6' },
  OPENED: { background: '#fdf3df', color: '#B45309' },
  SUBMITTED: undefined,
  REVOKED: { background: '#eef1f6', color: '#4b5563' },
};

export function JoiningFormChip({ status }: { status: JoiningFormStatus }) {
  return (
    <span className={`hm-chip${status === 'SUBMITTED' ? ' on' : ''}`} style={CHIP_STYLE[status]}>
      {JOINING_FORM_STATUS_LABEL[status]}
    </span>
  );
}

const fmtStamp = (iso: string) => new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
const fmtDay = (day: string) => fmtStamp(`${day}T00:00:00`);

/** The decided email, in words. */
function mailOutcome(m: MailMessage): string {
  if (m.status === 'SKIPPED') return 'The joining email was skipped. To share the form another way, make a new link and copy it.';
  if (m.status === 'FAILED') return 'The joining email could not be sent. Look at it in Waiting to send, or make a new link and copy it.';
  return 'The joining email is on its way to the candidate.';
}

/** The link, shown once, to copy. */
function LinkBox({ url }: { url: string }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  };
  return (
    <div className="fg full">
      <label htmlFor="jf-link">Joining form link</label>
      <div style={{ display: 'flex', gap: 8 }}>
        <input id="jf-link" readOnly value={url} onFocus={(e) => e.currentTarget.select()} style={{ flex: 1, minWidth: 0 }} />
        <Button size="sm" variant="primary" onClick={() => void copy()}>
          {copied ? 'Copied' : 'Copy'}
        </Button>
      </div>
      <span className="hint">Shown only now. Share it with the joiner only: anyone with it can fill in their form. If it is lost, make a new link (their answers are kept).</span>
    </div>
  );
}

export interface SendTarget {
  name: string;
  /** Shown under the title, e.g. "QA Engineer · ONB-0004". */
  sub: string;
  joiningDate: string | null;
  /** A case from an offer: the link can go in the joining email to the candidate's email on file. */
  fromOffer: boolean;
  /** A link is already out: a new one stops it. */
  replaces: boolean;
  /** Makes the link (starting the case first, from the accepted offers). */
  make: (body: { dueDate: string; email: boolean }) => Promise<{ linkUrl: string; onboarding: OnboardingCase; mail: StageMail | null }>;
}

/** Due date, then "Send form" (the joining email, as a draft to look at) or "Skip email: just copy the link". `onMade`
    runs on every link made; with an email draft the drawer closes and the caller opens it (useStageMailPrompt). */
export function SendJoiningFormDrawer({ target, onClose, onMade }: { target: SendTarget; onClose: () => void; onMade: (c: OnboardingCase, mail: StageMail | null) => void }) {
  const today = todayISO();
  const maxDue = target.joiningDate && target.joiningDate >= today ? target.joiningDate : undefined;
  const [due, setDue] = useState(() => defaultJoiningDue(today, target.joiningDate));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [made, setMade] = useState<{ url: string; warning: string } | null>(null);

  const go = async (email: boolean) => {
    if (busy) return;
    if (!due || due < today) return setError('Choose a complete-by date from today on.');
    if (maxDue && due > maxDue) return setError('The complete-by date cannot be after the joining date.');
    setBusy(true);
    setError('');
    try {
      const r = await target.make({ dueDate: due, email });
      onMade(r.onboarding, r.mail);
      if (email && r.mail) return onClose();
      setMade({
        url: r.linkUrl,
        warning: email ? 'The joining email could not be made. Check the “Joining form” template under Hiring → Operations → Email templates. Copy the link and share it yourself for now.' : '',
      });
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Drawer
      open
      onClose={onClose}
      title={made ? 'Joining form link' : target.replaces ? 'Send a new joining form link' : 'Send joining form'}
      description={`${target.name} · ${target.sub}`}
      footer={
        made ? (
          <Button variant="primary" onClick={onClose}>
            Done
          </Button>
        ) : (
          <>
            <Button variant="ghost" onClick={onClose} disabled={busy}>
              Cancel
            </Button>
            {target.fromOffer ? (
              <>
                <Button variant="ghost" onClick={() => void go(false)} disabled={busy} title="Do not email anything. Make the link and copy it, to share it another way">
                  Skip email: just copy the link
                </Button>
                <Button variant="primary" onClick={() => void go(true)} disabled={busy}>
                  {busy ? 'Working…' : 'Send form'}
                </Button>
              </>
            ) : (
              <Button variant="primary" onClick={() => void go(false)} disabled={busy}>
                {busy ? 'Working…' : 'Make the link'}
              </Button>
            )}
          </>
        )
      }
    >
      {error && (
        <div className="tx-err" style={{ marginBottom: 12 }} role="alert">
          {error}
        </div>
      )}
      {made ? (
        <div className="form-grid hm-form">
          {made.warning && (
            <div className="fg full tx-s" style={{ color: '#B45309' }} role="status">
              {made.warning}
            </div>
          )}
          <LinkBox url={made.url} />
        </div>
      ) : (
        <>
          <div className="form-grid hm-form">
            <div className="fg full">
              <label htmlFor="jf-due">Complete by</label>
              <DateField id="jf-due" value={due} min={today} max={maxDue} onChange={(e) => setDue(e.target.value)} />
              <span className="hint">The link keeps working for 7 days after this, but never after the joining date{target.joiningDate ? ` (${fmtDay(target.joiningDate)})` : ''}.</span>
            </div>
          </div>
          <div className="note-box" style={{ marginTop: 14 }}>
            <div>
              {target.fromOffer ? (
                <>
                  <b>Send form</b> makes the joining email from the “Joining form” template, to the candidate’s email address in Hiring. You see it before it goes, and can edit or skip it. <b>Skip email</b> only makes the link, for you to copy.
                </>
              ) : (
                'This onboarding was started by hand, so there is no candidate email to send it to. Make the link, copy it and share it with the joiner yourself.'
              )}
              {target.replaces && <div style={{ marginTop: 6 }}>The link out now stops working. The answers the joiner saved are kept.</div>}
            </div>
          </div>
        </>
      )}
    </Drawer>
  );
}

/** The joining form on the wizard: its state, a link to send (or a new one), stop it, and fill the case from it. */
export function JoiningFormPanel({ c, saveFirst, updatedAt, onReplace }: { c: OnboardingCase; saveFirst: () => Promise<boolean>; updatedAt: () => string; onReplace: (c: OnboardingCase) => void }) {
  const [form, setForm] = useState<JoiningFormSummary | null>(c.joiningForm);
  const [sending, setSending] = useState(false);
  const [confirm, setConfirm] = useState<'' | 'stop' | 'import'>('');
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');
  const [error, setError] = useState('');
  const { prompt, dialog } = useStageMailPrompt((m) => setNote(mailOutcome(m)), { lead: 'The joining form link is made.' });
  const v = c.viewer;
  if (!form && !v.sendJoiningForm) return null;

  const name = c.personal.firstName || c.name || 'the joiner';
  const open = !!form && form.linkWorks && (form.status === 'SENT' || form.status === 'OPENED');
  const line = !form
    ? 'Let the joiner fill in their own details: about them, identity, bank, emergency contacts, education, experience and family. Their answers can then fill this wizard.'
    : form.status === 'SUBMITTED'
      ? `Submitted ${form.submittedAt ? fmtStamp(form.submittedAt) : ''}. ${form.importedAt ? `Filled into this onboarding ${fmtStamp(form.importedAt)}.` : 'Not filled into this onboarding yet.'}`
      : form.status === 'REVOKED'
        ? `The link was stopped${form.revokedAt ? ` on ${fmtStamp(form.revokedAt)}` : ''}. Their saved answers are kept; a new link opens them again.`
        : [
            `Sent ${fmtStamp(form.sentAt)} by ${form.sentBy.name}`,
            form.openedAt ? `opened ${fmtStamp(form.openedAt)}` : 'not opened yet',
            form.savedAt ? `last saved ${fmtStamp(form.savedAt)}` : '',
            `complete by ${fmtDay(form.dueDate)}`,
            form.linkWorks ? `the link works until ${fmtDay(form.lastDay)}` : 'the link has expired: send a new one',
          ]
            .filter(Boolean)
            .join(' · ');

  const stop = async () => {
    setConfirm('');
    setBusy(true);
    setError('');
    try {
      setForm((await joiningFormApi.revoke(c.id)).joiningForm);
      setNote('The link was stopped. Their saved answers are kept.');
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  const fill = async () => {
    setConfirm('');
    setBusy(true);
    setError('');
    try {
      if (!(await saveFirst())) {
        setError('Your changes here could not be saved, so nothing was filled in. Fix what the wizard says first.');
        return;
      }
      onReplace(await joiningFormApi.importInto(c.id, updatedAt()));
    } catch (e) {
      setError(e instanceof ApiError && e.code === 'onboarding.changed' ? 'Someone else saved this onboarding since you opened it. Reload it, then fill it from the form.' : errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="note-box" style={{ marginBottom: 14, alignItems: 'flex-start' }}>
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} aria-hidden>
        <path d="M10 14a3.5 3.5 0 0 0 5 0l3-3a3.5 3.5 0 0 0-5-5l-1 1M14 10a3.5 3.5 0 0 0-5 0l-3 3a3.5 3.5 0 0 0 5 5l1-1" />
      </svg>
      <div style={{ flex: 1 }}>
        <b>Joining form</b>
        <div style={{ fontSize: 12.5, color: 'var(--muted)', marginTop: 2 }}>{line}</div>
        <div className="jf-acts">
          {form && <JoiningFormChip status={form.status} />}
          {form?.status === 'SUBMITTED' && v.importJoiningForm && (
            <Button size="sm" variant="primary" disabled={busy} onClick={() => setConfirm('import')}>
              {form.importedAt ? 'Fill from their form again' : 'Fill this onboarding from their form'}
            </Button>
          )}
          {v.sendJoiningForm && (
            <Button size="sm" variant={form ? 'ghost' : 'primary'} disabled={busy} onClick={() => setSending(true)}>
              {form ? 'Send a new link' : 'Send joining form'}
            </Button>
          )}
          {open && v.edit && (
            <Button size="sm" variant="ghost" disabled={busy} onClick={() => setConfirm('stop')}>
              Stop the link
            </Button>
          )}
        </div>
        {form?.status === 'SUBMITTED' && !v.importJoiningForm && (
          <div className="tx-s" style={{ marginTop: 8 }}>
            Filling this onboarding from it needs Identity &amp; bank → Edit.
          </div>
        )}
        {note && (
          <div role="status" style={{ marginTop: 8, fontSize: 12.5, color: '#15803d', fontWeight: 600 }}>
            {note}
          </div>
        )}
        {error && (
          <div className="tx-err" role="alert" style={{ marginTop: 8 }}>
            {error}
          </div>
        )}
      </div>
      {sending && (
        <SendJoiningFormDrawer
          target={{
            name: c.personal.firstName ? [c.personal.firstName, c.personal.lastName].filter(Boolean).join(' ') : c.name,
            sub: c.code,
            joiningDate: c.employment.joiningDate || c.joiningDate,
            fromOffer: !!c.offer,
            replaces: open,
            make: (body) => joiningFormApi.makeLink(c.id, body),
          }}
          onClose={() => setSending(false)}
          onMade={(next, mail) => {
            setForm(next.joiningForm);
            setError('');
            setNote(mail ? 'The link is made. The joining email is waiting for you to send it.' : '');
            prompt(mail);
          }}
        />
      )}
      {dialog}
      <ConfirmDialog
        open={confirm === 'stop'}
        title="Stop the joining form link?"
        message={`${name} can no longer open the form. What they saved is kept, and a new link opens it again.`}
        confirmLabel="Stop the link"
        danger
        onConfirm={() => void stop()}
        onCancel={() => setConfirm('')}
      />
      <ConfirmDialog
        open={confirm === 'import'}
        title="Fill this onboarding from their form?"
        message={`Every answer ${name} gave replaces what is in these steps; what they left empty keeps what is here. Employment, salary, documents and settings do not change. Look over each step afterwards.`}
        confirmLabel="Fill it in"
        onConfirm={() => void fill()}
        onCancel={() => setConfirm('')}
      />
    </div>
  );
}

/** "Send joining form" on an accepted offer: starts the onboarding (or uses the one open for it), then the drawer. */
export function readyOfferTarget(o: { candidateName: string; jobTitle: string; code: string; joiningDate: string }, start: () => Promise<string>): SendTarget {
  return {
    name: o.candidateName,
    sub: `${o.jobTitle} · ${o.code}`,
    joiningDate: o.joiningDate,
    fromOffer: true,
    replaces: false,
    make: async (body) => joiningFormApi.makeLink(await start(), body),
  };
}
