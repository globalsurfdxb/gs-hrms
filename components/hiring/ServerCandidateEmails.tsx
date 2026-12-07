'use client';

import { useEffect, useState } from 'react';
import { Card, CardHeader, Button } from '@/components/ui/Card';
import { Drawer } from '@/components/ui/Drawer';
import { Fg, TEXTAREA_STYLE } from '@/components/hiring/HiringBits';
import { errorMessage } from '@/lib/api';
import { EMAIL_RE } from '@/lib/options';
import { type MailField, type MailMessage, type MailTemplate, MAIL_STATUS_LABEL, PRIVATE_LINK_RE, TRIGGER_LABEL, mailApi } from '@/lib/mailApi';

/* A candidate's emails, from the backend (local development): GET /hiring/candidates/:id/emails, newest first. Emails
   waiting to send (a stage email in ASK mode, one with a field missing, or one that failed) can be sent as made, edited
   and sent, or skipped (POST /hiring/mail/messages/:id/send | skip). "Write email" sends one by hand (POST
   /hiring/candidates/:id/emails): plain text only — the server fills the {{fields}}, never the browser. Templates and
   the signature come from Operations (full hiring access); without it the email is written from scratch. Private
   links show as markers such as [offer link]: keep them where the link goes; such an email goes to the candidate alone. */

const STATUS_CLASS: Record<MailMessage['status'], string> = { DRAFT: '', QUEUED: 'ok', SENT: 'ok', FAILED: 'bad', SKIPPED: '' };

const stamp = (iso: string) => new Date(iso).toLocaleString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });

/** "a@x.com, b@y.com" → addresses, or the first one that is not an email. */
function addresses(text: string): { list: string[]; bad: string | null } {
  const list = text
    .split(/[,;\s]+/)
    .map((s) => s.trim())
    .filter(Boolean);
  return { list, bad: list.find((a) => !EMAIL_RE.test(a)) ?? null };
}

const waiting = (m: MailMessage) => m.status === 'DRAFT' || m.status === 'FAILED';

/** `applications`: the candidate's applications the caller sees (to choose which job an email is about).
    `canEdit`: Candidates → Edit. `refresh`: bump to load again (after an action made an email). */
export function ServerCandidateEmails({
  candidate,
  applications,
  canEdit,
  refresh,
  notify,
}: {
  candidate: { id: string; name: string; email: string; location: { id: string } };
  applications: { id: string; job: { title: string } }[];
  canEdit: boolean;
  refresh: number;
  notify: (text: string, tone?: 'info' | 'warn') => void;
}) {
  const [list, setList] = useState<MailMessage[] | null>(null);
  const [loadError, setLoadError] = useState('');
  const [again, setAgain] = useState(0);
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState<MailMessage | null>(null);
  const [composing, setComposing] = useState(false);

  useEffect(() => {
    let live = true;
    mailApi
      .forCandidate(candidate.id)
      .then((l) => {
        if (!live) return;
        setList(l);
        setLoadError('');
      })
      .catch((e) => live && setLoadError(errorMessage(e)));
    return () => {
      live = false;
    };
  }, [candidate.id, refresh, again]);

  const replace = (m: MailMessage) => setList((l) => (l ? l.map((x) => (x.id === m.id ? m : x)) : l));

  const act = async (m: MailMessage, call: () => Promise<MailMessage>, done: string) => {
    if (busy) return;
    setBusy(true);
    try {
      replace(await call());
      notify(done);
    } catch (e) {
      notify(errorMessage(e), 'warn');
      setAgain((n) => n + 1);
    } finally {
      setBusy(false);
    }
  };

  const waitingCount = (list ?? []).filter(waiting).length;

  return (
    <Card>
      <CardHeader
        title="Emails"
        sub={!list ? 'Loading…' : waitingCount ? `${waitingCount} waiting to send · ${list.length} in all` : `${list.length} in all`}
        action={
          canEdit ? (
            <button type="button" className="lnk" onClick={() => setComposing(true)}>
              Write email →
            </button>
          ) : undefined
        }
      />
      {loadError && (
        <div className="hm-col-empty" style={{ padding: '4px 20px 18px' }}>
          The emails could not be loaded: {loadError}{' '}
          <button type="button" className="btn sm ghost" onClick={() => setAgain((n) => n + 1)}>
            Try again
          </button>
        </div>
      )}
      {list && !list.length && (
        <div className="hm-col-empty" style={{ padding: '4px 20px 18px' }}>
          No emails to this candidate yet.
        </div>
      )}
      {list && list.length > 0 && (
        <div className="hm-mails">
          {list.map((m) => (
            <details key={m.id} open={waiting(m) || undefined}>
              <summary>
                <span className="hm-mail-sub">{m.subject || '(no subject)'}</span>
                <span className="hm-mail-meta">
                  {TRIGGER_LABEL[m.trigger]}
                  {m.application ? ` · ${m.application.jobTitle}` : ''} · {stamp(m.sentAt ?? m.createdAt)}
                </span>
                <span className={`hm-mail-st ${STATUS_CLASS[m.status]}`}>{MAIL_STATUS_LABEL[m.status]}</span>
              </summary>
              <div className="hm-mail-body">
                <div className="hm-mail-row">
                  <span>From</span>
                  {m.from.name} &lt;{m.from.address}&gt;
                </div>
                <div className="hm-mail-row">
                  <span>To</span>
                  {m.to.address}
                  {m.cc.length ? ` · cc ${m.cc.join(', ')}` : ''}
                  {m.bcc.length ? ` · bcc ${m.bcc.join(', ')}` : ''}
                </div>
                <div className="hm-mail-row">
                  <span>By</span>
                  {m.template ? `${m.template.name} · ` : ''}
                  {m.decidedBy ? `${m.status === 'SKIPPED' ? 'skipped' : 'sent'} by ${m.decidedBy.name}` : m.createdBy.id ? `written by ${m.createdBy.name}` : 'made by the system'}
                </div>
                {m.status === 'FAILED' && (
                  <div className="hm-mail-row">
                    <span>Error</span>
                    Not delivered after {m.attempts} attempt{m.attempts === 1 ? '' : 's'}
                    {m.errorCode ? ` (${m.errorCode})` : ''}. Send it again, or skip it.
                  </div>
                )}
                {m.missing.length > 0 && waiting(m) && (
                  <div className="note-box hm-warn" style={{ margin: '8px 0' }}>
                    <div>
                      Fields with no value: <b>{m.missing.map((k) => `{{${k}}}`).join(', ')}</b>. Edit the email to fill them in before sending.
                    </div>
                  </div>
                )}
                <pre>{m.body}</pre>
                {canEdit && waiting(m) && (
                  <div className="hm-rowact" style={{ justifyContent: 'flex-start', marginTop: 8 }}>
                    {!m.missing.length && (
                      <Button size="sm" variant="primary" disabled={busy} onClick={() => act(m, () => mailApi.send(m), `“${m.subject}” is on its way to ${candidate.name}.`)}>
                        {m.status === 'FAILED' ? 'Send again' : 'Send'}
                      </Button>
                    )}
                    <Button size="sm" disabled={busy} onClick={() => setEditing(m)}>
                      Edit and send
                    </Button>
                    {m.status === 'DRAFT' && (
                      <Button size="sm" variant="ghost" disabled={busy} onClick={() => act(m, () => mailApi.skip(m), `“${m.subject}” skipped — nothing was sent.`)}>
                        Skip
                      </Button>
                    )}
                  </div>
                )}
              </div>
            </details>
          ))}
        </div>
      )}

      {editing && (
        <EditDraftDrawer
          key={editing.id + editing.updatedAt}
          message={editing}
          onClose={() => setEditing(null)}
          onSent={(m) => {
            setEditing(null);
            replace(m);
            notify(`“${m.subject}” is on its way to ${candidate.name}.`);
          }}
        />
      )}
      {composing && (
        <ComposeDrawer
          candidate={candidate}
          applications={applications}
          onClose={() => setComposing(false)}
          onSent={(m) => {
            setComposing(false);
            setList((l) => [m, ...(l ?? [])]);
            notify(`“${m.subject}” is on its way to ${candidate.name}.`);
          }}
        />
      )}
    </Card>
  );
}

/* ---------------------------------------------------------------------- edit a waiting email */

/** Edit a waiting email and send it (also used by Operations → Mail log). */
export function EditDraftDrawer({ message: m, onClose, onSent }: { message: MailMessage; onClose: () => void; onSent: (m: MailMessage) => void }) {
  const [v, setV] = useState({ subject: m.subject, body: m.body, cc: m.cc.join(', '), bcc: m.bcc.join(', ') });
  const [attempted, setAttempted] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const privateLink = PRIVATE_LINK_RE.test(m.body);
  const cc = addresses(v.cc);
  const bcc = addresses(v.bcc);
  const left = [...`${v.subject}\n${v.body}`.matchAll(/\{\{\s*([\w.]+)\s*\}\}/g)].map((x) => x[1]);

  const errors: Record<string, string> = {};
  if (!v.subject.trim()) errors.subject = 'Add a subject.';
  if (!v.body.trim()) errors.body = 'Write the message.';
  if (left.length) errors.body = `Fill in or remove: ${[...new Set(left)].map((k) => `{{${k}}}`).join(', ')}`;
  if (cc.bad) errors.cc = `${cc.bad} is not an email address.`;
  else if (cc.list.length > 5) errors.cc = 'At most 5 addresses.';
  if (bcc.bad) errors.bcc = `${bcc.bad} is not an email address.`;
  else if (bcc.list.length > 5) errors.bcc = 'At most 5 addresses.';
  const shown = (k: string) => (attempted ? errors[k] : undefined);

  const send = async () => {
    setAttempted(true);
    if (Object.keys(errors).length || busy) return;
    setBusy(true);
    setError('');
    try {
      onSent(
        await mailApi.send(m, {
          subject: v.subject.trim() === m.subject ? undefined : v.subject.trim(),
          body: v.body === m.body ? undefined : v.body,
          cc: privateLink ? undefined : cc.list,
          bcc: privateLink ? undefined : bcc.list,
        }),
      );
    } catch (e) {
      setError(errorMessage(e));
      setBusy(false);
    }
  };

  return (
    <Drawer
      open
      onClose={onClose}
      title="Edit and send"
      description={`To ${m.to.name} <${m.to.address}>${m.application ? ` · ${m.application.jobTitle}` : ''}`}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" disabled={busy} onClick={send}>
            {busy ? 'Sending…' : 'Send email'}
          </Button>
        </>
      }
    >
      {error && (
        <div className="tx-err" style={{ marginBottom: 12 }}>
          {error}
        </div>
      )}
      <div className="form-grid hm-form">
        {privateLink ? (
          <div className="fg full">
            <span className="hint">This email carries the candidate’s private link, so it goes to the candidate alone (no CC or BCC). Keep the marker such as [offer link] where the link should go.</span>
          </div>
        ) : (
          <>
            <Fg label="CC" error={shown('cc')} hint="Up to 5, separated by commas.">
              <input value={v.cc} onChange={(e) => setV((x) => ({ ...x, cc: e.target.value }))} />
            </Fg>
            <Fg label="BCC" error={shown('bcc')}>
              <input value={v.bcc} onChange={(e) => setV((x) => ({ ...x, bcc: e.target.value }))} />
            </Fg>
          </>
        )}
        <Fg label="Subject" required error={shown('subject')} full>
          <input value={v.subject} maxLength={300} onChange={(e) => setV((x) => ({ ...x, subject: e.target.value }))} />
        </Fg>
        <Fg label="Message" required error={shown('body')} hint="Plain text." full>
          <textarea rows={14} maxLength={10000} value={v.body} onChange={(e) => setV((x) => ({ ...x, body: e.target.value }))} style={TEXTAREA_STYLE} />
        </Fg>
      </div>
    </Drawer>
  );
}

/* ---------------------------------------------------------------------- write an email */

function ComposeDrawer({
  candidate,
  applications,
  onClose,
  onSent,
}: {
  candidate: { id: string; name: string; email: string; location: { id: string } };
  applications: { id: string; job: { title: string } }[];
  onClose: () => void;
  onSent: (m: MailMessage) => void;
}) {
  const [appId, setAppId] = useState(applications.length === 1 ? applications[0].id : '');
  // Templates and the signature: full hiring access only; without it (403) the email is written from scratch.
  const [templates, setTemplates] = useState<MailTemplate[] | null>(null);
  const [fields, setFields] = useState<MailField[]>([]);
  const [signature, setSignature] = useState('');
  const [tplId, setTplId] = useState('');
  const [v, setV] = useState({ cc: '', bcc: '', subject: '', body: '' });
  const [attempted, setAttempted] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    let live = true;
    Promise.all([mailApi.templates(), mailApi.settings().catch(() => null)])
      .then(([t, s]) => {
        if (!live) return;
        setTemplates(t.templates.filter((x) => !x.location || x.location.id === candidate.location.id));
        setFields(t.fields);
        setSignature(s?.signature ?? '');
      })
      .catch(() => live && setTemplates([]));
    return () => {
      live = false;
    };
  }, [candidate.location.id]);

  const choose = (id: string) => {
    setTplId(id);
    const t = templates?.find((x) => x.id === id);
    if (t) setV((x) => ({ ...x, subject: t.subject, body: signature.trim() ? `${t.body.trimEnd()}\n\n${signature.trim()}` : t.body }));
  };

  const cc = addresses(v.cc);
  const bcc = addresses(v.bcc);
  const tpl = templates?.find((t) => t.id === tplId);
  const markers = fields.filter((f) => f.marker).map((f) => f.key);
  const usesPrivateLink = markers.some((k) => `${v.subject}\n${v.body}`.includes(`{{${k}}}`));

  const errors: Record<string, string> = {};
  if (applications.length > 1 && !appId) errors.appId = 'Choose which job this email is about.';
  if (!v.subject.trim()) errors.subject = 'Add a subject.';
  else if (v.subject.includes('\n')) errors.subject = 'Keep the subject to one line.';
  if (!v.body.trim()) errors.body = 'Write the message.';
  if (cc.bad) errors.cc = `${cc.bad} is not an email address.`;
  else if (cc.list.length > 5) errors.cc = 'At most 5 addresses.';
  if (bcc.bad) errors.bcc = `${bcc.bad} is not an email address.`;
  else if (bcc.list.length > 5) errors.bcc = 'At most 5 addresses.';
  if (usesPrivateLink && (cc.list.length || bcc.list.length)) errors.cc = 'An email with the candidate’s private link goes to them alone: remove CC and BCC.';
  const shown = (k: string) => (attempted ? errors[k] : undefined);

  const send = async () => {
    setAttempted(true);
    if (Object.keys(errors).length || busy) return;
    setBusy(true);
    setError('');
    try {
      onSent(
        await mailApi.compose(candidate.id, {
          subject: v.subject.trim(),
          body: v.body,
          applicationId: appId || undefined,
          templateId: tplId || undefined,
          cc: cc.list.length ? cc.list : undefined,
          bcc: bcc.list.length ? bcc.list : undefined,
        }),
      );
    } catch (e) {
      setError(errorMessage(e));
      setBusy(false);
    }
  };

  return (
    <Drawer
      open
      onClose={onClose}
      title={`Email ${candidate.name}`}
      description="Sent at once from the hiring mailbox. {{fields}} are filled in by the server from the candidate and the job."
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" disabled={busy} onClick={send}>
            {busy ? 'Sending…' : 'Send email'}
          </Button>
        </>
      }
    >
      {error && (
        <div className="tx-err" style={{ marginBottom: 12 }}>
          {error}
        </div>
      )}
      <div className="form-grid hm-form">
        <Fg label="To" full>
          <input value={candidate.email} readOnly style={{ background: 'var(--bg)' }} />
        </Fg>
        <Fg label="CC" error={shown('cc')} hint="Up to 5, separated by commas.">
          <input value={v.cc} onChange={(e) => setV((x) => ({ ...x, cc: e.target.value }))} />
        </Fg>
        <Fg label="BCC" error={shown('bcc')}>
          <input value={v.bcc} onChange={(e) => setV((x) => ({ ...x, bcc: e.target.value }))} />
        </Fg>
        {applications.length > 1 && (
          <Fg label="About which job" required error={shown('appId')} full>
            <select value={appId} onChange={(e) => setAppId(e.target.value)}>
              <option value="">Choose a job…</option>
              {applications.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.job.title}
                </option>
              ))}
            </select>
          </Fg>
        )}
        <Fg label="Template" hint={templates && !templates.length ? 'No templates available to you: write the email yourself.' : 'Pick one to fill in the subject and message, then edit as you like.'} full>
          <select value={tplId} disabled={!templates?.length} onChange={(e) => choose(e.target.value)}>
            <option value="">{templates === null ? 'Loading…' : 'No template'}</option>
            {(templates ?? []).map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </select>
        </Fg>
        <Fg label="Subject" required error={shown('subject')} full>
          <input value={v.subject} maxLength={200} onChange={(e) => setV((x) => ({ ...x, subject: e.target.value }))} />
        </Fg>
        <Fg label="Message" required error={shown('body')} hint="Plain text. Fields such as {{candidate.firstName}} are filled in when it is sent; one that cannot be filled is refused." full>
          <textarea rows={12} maxLength={10000} value={v.body} onChange={(e) => setV((x) => ({ ...x, body: e.target.value }))} style={TEXTAREA_STYLE} />
        </Fg>
        {tpl && tpl.attachments.length > 0 && (
          <div className="fg full">
            <span className="hint">This template lists attachments ({tpl.attachments.join(', ')}); they are not sent yet.</span>
          </div>
        )}
      </div>
    </Drawer>
  );
}
