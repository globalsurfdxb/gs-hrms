'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { Drawer } from '@/components/ui/Drawer';
import { Button } from '@/components/ui/Card';
import { EditDraftDrawer } from '@/components/hiring/ServerCandidateEmails';
import { errorMessage } from '@/lib/api';
import { can } from '@/lib/access';
import { usePermissions } from '@/lib/auth';
import { type MailMessage, type StageMail, mailApi } from '@/lib/mailApi';

/* After an action that emails the candidate (a move, an exit, an interview scheduled or moved — HIRING_PLAN §3.4), the
   server answers with the email it made. A DRAFT (the stage email is set to "Ask me first", or a field is missing)
   opens here: Send, Edit and send, Skip, or Later (it stays in "Waiting to send" and in the Emails card on the candidate's page).
   The action itself is already saved — there is no "cancel change": skip the email, or move the candidate back.
   Sending needs Candidates → Edit, as the server checks; without it the email waits for the hiring team. */

/** `prompt(mail)` after an action opens the dialog for a draft (anything else is ignored); render `dialog` once.
    `lead` replaces "The change is saved." for an email that did not come from a change, such as the joining form's. */
export function useStageMailPrompt(onDecided?: (m: MailMessage) => void, opts?: { lead?: string }) {
  const lead = opts?.lead;
  const [mail, setMail] = useState<StageMail | null>(null);
  const prompt = useCallback((m: StageMail | null | undefined) => {
    if (m?.status === 'DRAFT') setMail(m);
  }, []);
  const dialog = mail ? (
    <StageMailDialog
      key={mail.id}
      mail={mail}
      lead={lead}
      onClose={() => setMail(null)}
      onDecided={(m) => {
        setMail(null);
        onDecided?.(m);
      }}
    />
  ) : null;
  return { prompt, dialog };
}

function StageMailDialog({ mail, lead = 'The change is saved.', onClose, onDecided }: { mail: StageMail; lead?: string; onClose: () => void; onDecided: (m: MailMessage) => void }) {
  const perms = usePermissions() ?? [];
  const canSend = can(perms, 'hiring:recruiting:candidates', 'edit');
  const [msg, setMsg] = useState<MailMessage | null>(null);
  const [loadError, setLoadError] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState(false);

  useEffect(() => {
    let live = true;
    mailApi
      .message(mail.id)
      .then((m) => live && setMsg(m))
      .catch((e) => live && setLoadError(errorMessage(e)));
    return () => {
      live = false;
    };
  }, [mail.id]);

  const act = async (what: 'send' | 'skip') => {
    if (!msg || busy) return;
    setBusy(true);
    try {
      onDecided(await mailApi[what](msg));
    } catch (e) {
      setError(errorMessage(e));
      setBusy(false);
    }
  };

  if (editing && msg) return <EditDraftDrawer message={msg} onClose={() => setEditing(false)} onSent={onDecided} />;

  const missing = msg?.missing ?? mail.missing;
  return (
    <Drawer
      open
      variant="modal"
      onClose={onClose}
      title="Email the candidate?"
      description={msg ? `To ${msg.to.name} <${msg.to.address}>${msg.application ? ` · ${msg.application.jobTitle}` : ''}` : 'Loading the email…'}
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={busy}>
            Later
          </Button>
          {canSend && (
            <>
              <Button variant="ghost" onClick={() => void act('skip')} disabled={!msg || busy}>
                Skip
              </Button>
              <Button onClick={() => setEditing(true)} disabled={!msg || busy}>
                Edit
              </Button>
              <Button variant="primary" onClick={() => void act('send')} disabled={!msg || busy || missing.length > 0} title={missing.length ? 'Fill the empty fields first: Edit' : undefined}>
                {busy ? 'Working…' : 'Send'}
              </Button>
            </>
          )}
        </>
      }
    >
      <p className="tx-s" style={{ marginTop: 0 }}>
        {lead} This email is waiting for you: send it as it is, edit it first, or skip it. <b>Later</b> keeps it in{' '}
        <Link href="/hiring/operations/mail-log" className="lnk">
          Waiting to send
        </Link>{' '}
        and in the Emails card on the candidate&apos;s page.
      </p>
      {!canSend && <p className="tx-s">Sending it needs permission to edit candidates; the hiring team will see it waiting.</p>}
      {loadError && <div className="tx-err">The email could not be loaded: {loadError}</div>}
      {msg && (
        <div style={{ border: '1px solid var(--border)', borderRadius: 8, background: '#fff', padding: '10px 12px', maxHeight: 280, overflow: 'auto' }}>
          <b>{msg.subject}</b>
          <div style={{ whiteSpace: 'pre-wrap', marginTop: 8 }}>{msg.body}</div>
        </div>
      )}
      {missing.length > 0 && (
        <p className="tx-s" style={{ color: '#B45309' }}>
          It cannot go out as it is: {missing.map((k) => `{{${k}}}`).join(', ')} {missing.length === 1 ? 'is' : 'are'} empty. Edit it, or skip it.
        </p>
      )}
      {error && <div className="tx-err">{error}</div>}
    </Drawer>
  );
}
