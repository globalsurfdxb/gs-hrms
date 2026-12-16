'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { PageHeader } from '@/components/ui/PageHeader';
import { Card, CardHeader, EmptyState, Button } from '@/components/ui/Card';
import { Drawer } from '@/components/ui/Drawer';
import { ArrowLeftIcon, HistoryIcon, SearchIcon } from '@/components/icons';
import { Banner } from '@/components/hiring/HiringBits';
import { EditDraftDrawer } from '@/components/hiring/ServerCandidateEmails';
import { errorMessage } from '@/lib/api';
import { can } from '@/lib/access';
import { usePermissions } from '@/lib/auth';
import { MAIL_STATUS_LABEL, type MailMessage, type MailStatus, type MailTrigger, TRIGGER_LABEL, mailApi } from '@/lib/mailApi';

/* Operations → Mail log, from the backend (local development). Two views:
   - Waiting to send (GET /hiring/mail/outbox): drafts from stage emails in ASK mode (or AUTO with a field missing) and
     emails that failed, oldest first — send, edit and send, or skip each (Candidates → Edit).
   - All emails (GET /hiring/mail/messages, Candidates → View and full hiring access): every email to candidates,
     newest first, searchable, by status and by what made it. Kept 24 months.
   Bodies are plain text; private links show as markers such as [offer link]. */

const PAGE_SIZE = 50;
const STATUS_CLASS: Record<MailStatus, string> = { DRAFT: '', QUEUED: 'ok', SENT: 'ok', FAILED: 'bad', SKIPPED: '' };
const stamp = (iso: string) => new Date(iso).toLocaleString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
const waiting = (m: MailMessage) => m.status === 'DRAFT' || m.status === 'FAILED';

export function ServerMailLog() {
  const perms = usePermissions() ?? [];
  const canEdit = can(perms, 'hiring:recruiting:candidates', 'edit');
  const [view, setView] = useState<'outbox' | 'log'>('outbox');
  const [outbox, setOutbox] = useState<MailMessage[] | null>(null);
  // Waiting emails beyond the oldest 200 the server returns: shown as a count, reached by sending or skipping older ones.
  const [notShown, setNotShown] = useState(0);
  const [log, setLog] = useState<{ items: MailMessage[]; total: number } | null>(null);
  const [q, setQ] = useState('');
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState<MailStatus | ''>('');
  const [trigger, setTrigger] = useState<MailTrigger | ''>('');
  const [page, setPage] = useState(1);
  const [reload, setReload] = useState(0);
  const [loadError, setLoadError] = useState('');
  const [open, setOpen] = useState<MailMessage | null>(null);
  const [editing, setEditing] = useState<MailMessage | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ text: string; tone: 'info' | 'warn' } | null>(null);

  // The search is sent once typing pauses.
  useEffect(() => {
    const t = setTimeout(() => {
      setSearch(q.trim());
      setPage(1);
    }, 350);
    return () => clearTimeout(t);
  }, [q]);

  useEffect(() => {
    let live = true;
    mailApi
      .outbox()
      .then((o) => {
        if (!live) return;
        setOutbox(o.items);
        setNotShown(Math.max(0, o.total - o.items.length));
      })
      .catch((e) => live && setLoadError(errorMessage(e)));
    return () => {
      live = false;
    };
  }, [reload]);

  useEffect(() => {
    if (view !== 'log') return;
    let live = true;
    mailApi
      .log({ q: search || undefined, status: status || undefined, trigger: trigger || undefined, page, pageSize: PAGE_SIZE })
      .then((r) => {
        if (!live) return;
        setLog(r);
        setLoadError('');
      })
      .catch((e) => live && setLoadError(errorMessage(e)));
    return () => {
      live = false;
    };
  }, [view, search, status, trigger, page, reload]);

  /** A changed email replaces itself in both lists; one no longer waiting leaves the outbox. */
  const changed = (m: MailMessage) => {
    setOutbox((o) => (o ? (waiting(m) ? o.map((x) => (x.id === m.id ? m : x)) : o.filter((x) => x.id !== m.id)) : o));
    setLog((l) => (l ? { ...l, items: l.items.map((x) => (x.id === m.id ? m : x)) } : l));
    setOpen((x) => (x?.id === m.id ? m : x));
  };

  const act = async (call: () => Promise<MailMessage>, done: (m: MailMessage) => string) => {
    if (busy) return;
    setBusy(true);
    try {
      const m = await call();
      changed(m);
      setNotice({ text: done(m), tone: 'info' });
    } catch (e) {
      setNotice({ text: errorMessage(e), tone: 'warn' });
      setReload((n) => n + 1);
    } finally {
      setBusy(false);
    }
  };

  const actions = (m: MailMessage) =>
    canEdit && waiting(m) ? (
      <div className="hm-rowact">
        {!m.missing.length && (
          <Button size="sm" variant="primary" disabled={busy} onClick={() => act(() => mailApi.send(m), (x) => `“${x.subject}” is on its way to ${x.candidate.name}.`)}>
            {m.status === 'FAILED' ? 'Send again' : 'Send'}
          </Button>
        )}
        <Button size="sm" disabled={busy} onClick={() => setEditing(m)}>
          Edit and send
        </Button>
        {m.status === 'DRAFT' && (
          <Button size="sm" variant="ghost" disabled={busy} onClick={() => act(() => mailApi.skip(m), (x) => `“${x.subject}” skipped — nothing was sent.`)}>
            Skip
          </Button>
        )}
      </div>
    ) : null;

  const table = (rows: MailMessage[], withActions: boolean) => (
    <div className="tx-scroll wide">
      <table>
        <thead>
          <tr>
            <th>Subject</th>
            <th>To</th>
            <th>Made by</th>
            <th>When</th>
            <th>Status</th>
            {withActions && <th />}
          </tr>
        </thead>
        <tbody>
          {rows.map((m) => (
            <tr key={m.id}>
              <td>
                <button type="button" className="hm-linkbtn" onClick={() => setOpen(m)}>
                  <b>{m.subject || '(no subject)'}</b>
                  <span className="tx-s faint">{m.template?.name ?? 'Written by hand'}</span>
                </button>
              </td>
              <td>
                <Link href={`/hiring/candidates/${m.candidate.id}`} className="lnk">
                  {m.candidate.name}
                </Link>
                <div className="tx-s faint">{m.application ? `${m.application.jobCode} · ${m.application.jobTitle}` : m.to.address}</div>
              </td>
              <td>
                {TRIGGER_LABEL[m.trigger]}
                <div className="tx-s faint">{m.decidedBy ? `${m.status === 'SKIPPED' ? 'Skipped' : 'Sent'} by ${m.decidedBy.name}` : m.createdBy.id ? m.createdBy.name : 'System'}</div>
              </td>
              <td className="mono">{stamp(m.sentAt ?? m.createdAt)}</td>
              <td>
                <span className={`hm-mail-st ${STATUS_CLASS[m.status]}`}>{MAIL_STATUS_LABEL[m.status]}</span>
                {m.missing.length > 0 && waiting(m) && <div className="tx-s" style={{ color: '#B45309' }}>Fields missing</div>}
              </td>
              {withActions && <td style={{ textAlign: 'right' }}>{actions(m)}</td>}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );

  const pages = log ? Math.max(1, Math.ceil(log.total / PAGE_SIZE)) : 1;

  return (
    <div className="hm-page">
      <Link href="/hiring/operations" className="hub-back">
        <ArrowLeftIcon />
        Back to Operations
      </Link>
      <PageHeader eyebrow="Operations" title="Mail log" description="Emails waiting for the hiring team, and every email sent to candidates: who it went to, why, and who sent it." />
      {notice && (
        <Banner tone={notice.tone} onClose={() => setNotice(null)}>
          {notice.text}
        </Banner>
      )}
      {loadError && (
        <Banner tone="warn">
          The emails could not be loaded: {loadError}{' '}
          <button type="button" className="btn sm ghost" onClick={() => setReload((n) => n + 1)}>
            Try again
          </button>
        </Banner>
      )}

      <div className="tbar" style={{ padding: 0, marginBottom: 12 }}>
        <button type="button" className={`chip ${view === 'outbox' ? 'tx-chip-on' : ''}`} onClick={() => setView('outbox')}>
          Waiting to send{outbox ? ` (${outbox.length + notShown})` : ''}
        </button>
        <button type="button" className={`chip ${view === 'log' ? 'tx-chip-on' : ''}`} onClick={() => setView('log')}>
          All emails
        </button>
      </div>

      {view === 'outbox' ? (
        <Card>
          <CardHeader title="Waiting to send" sub={outbox ? (notShown ? `${outbox.length + notShown} emails, oldest first: showing the oldest ${outbox.length}. Send or skip some, then reload, to see the rest.` : `${outbox.length} email${outbox.length === 1 ? '' : 's'}, oldest first`) : 'Loading…'} />
          {outbox && !outbox.length ? <EmptyState icon={<HistoryIcon />} title="Nothing waiting" description="Stage emails set to “Ask me first”, emails with a field missing and emails that failed appear here." /> : table(outbox ?? [], true)}
        </Card>
      ) : (
        <Card>
          <CardHeader title="All emails" sub={log ? `${log.total} in all · kept 24 months` : 'Loading…'} />
          <div className="tbar">
            <div className="tsearch">
              <SearchIcon />
              <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search subject or candidate…" />
            </div>
            <select
              value={status}
              aria-label="Status"
              onChange={(e) => {
                setStatus(e.target.value as MailStatus | '');
                setPage(1);
              }}
            >
              <option value="">Every status</option>
              {(Object.keys(MAIL_STATUS_LABEL) as MailStatus[]).map((s) => (
                <option key={s} value={s}>
                  {MAIL_STATUS_LABEL[s]}
                </option>
              ))}
            </select>
            <select
              value={trigger}
              aria-label="Made by"
              onChange={(e) => {
                setTrigger(e.target.value as MailTrigger | '');
                setPage(1);
              }}
            >
              <option value="">Anything</option>
              {(Object.keys(TRIGGER_LABEL) as MailTrigger[]).filter((t) => t !== 'APPLICATION_RECEIVED').map((t) => (
                <option key={t} value={t}>
                  {TRIGGER_LABEL[t]}
                </option>
              ))}
            </select>
          </div>
          {log && !log.items.length ? <EmptyState icon={<HistoryIcon />} title={search || status || trigger ? 'No emails match' : 'No emails yet'} description={search || status || trigger ? 'Try a different search or filter.' : 'Emails appear here once a stage email or a recruiter makes one.'} /> : table(log?.items ?? [], false)}
          {log && log.total > PAGE_SIZE && (
            <div className="tfoot">
              <span>
                Page {page} of {pages}
              </span>
              <div className="hm-rowact">
                <Button size="sm" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>
                  Previous
                </Button>
                <Button size="sm" disabled={page >= pages} onClick={() => setPage((p) => p + 1)}>
                  Next
                </Button>
              </div>
            </div>
          )}
        </Card>
      )}

      <Drawer open={!!open} onClose={() => setOpen(null)} title={open?.subject || '(no subject)'} description={open ? `${TRIGGER_LABEL[open.trigger]} · ${MAIL_STATUS_LABEL[open.status]} · ${stamp(open.sentAt ?? open.createdAt)}` : undefined} footer={open ? actions(open) : undefined}>
        {open && (
          <div className="hm-mail-prev" style={{ margin: 0 }}>
            <div className="hm-mail-row">
              <span>From</span>
              {open.from.name} &lt;{open.from.address}&gt;
            </div>
            <div className="hm-mail-row">
              <span>To</span>
              {open.to.name} &lt;{open.to.address}&gt;
              {open.cc.length ? ` · cc ${open.cc.join(', ')}` : ''}
              {open.bcc.length ? ` · bcc ${open.bcc.join(', ')}` : ''}
            </div>
            {open.application && (
              <div className="hm-mail-row">
                <span>Job</span>
                {open.application.jobCode} · {open.application.jobTitle}
              </div>
            )}
            {open.status === 'FAILED' && (
              <div className="hm-mail-row">
                <span>Error</span>
                Not delivered after {open.attempts} attempt{open.attempts === 1 ? '' : 's'}
                {open.errorCode ? ` (${open.errorCode})` : ''}
              </div>
            )}
            {open.missing.length > 0 && waiting(open) && (
              <div className="hm-mail-row">
                <span>Missing</span>
                {open.missing.map((k) => `{{${k}}}`).join(', ')} — edit the email to fill them in
              </div>
            )}
            <pre>{open.body}</pre>
          </div>
        )}
      </Drawer>

      {editing && (
        <EditDraftDrawer
          key={editing.id + editing.updatedAt}
          message={editing}
          onClose={() => setEditing(null)}
          onSent={(m) => {
            setEditing(null);
            changed(m);
            setNotice({ text: `“${m.subject}” is on its way to ${m.candidate.name}.`, tone: 'info' });
          }}
        />
      )}
    </div>
  );
}
