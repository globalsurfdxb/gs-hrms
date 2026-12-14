'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { PageHeader } from '@/components/ui/PageHeader';
import { Card, CardHeader } from '@/components/ui/Card';
import { ArrowLeftIcon } from '@/components/icons';
import { Banner } from '@/components/hiring/HiringBits';
import { errorMessage } from '@/lib/api';
import { can } from '@/lib/access';
import { usePermissions } from '@/lib/auth';
import { type MailRule, type MailTemplate, type RuleMode, mailApi, AUTO_OR_OFF } from '@/lib/mailApi';

/* Operations → Stage emails, from the backend (local development): GET /hiring/mail/rules and PUT /hiring/mail/rules/:key
   (BR-HIR-038). The events that can email the candidate (16 with the documents and candidate feedback emails and the careers page confirmation, which is Send automatically or No email only), each with its template and mode: ASK (a draft waits for the
   recruiter to send, edit or skip), AUTO (sent at once; a draft if a field is missing) or OFF. Changing one needs
   Operations → Settings → Edit (Q3); the server's warnings say when a template needs values the event does not have. */

const MODES: { id: RuleMode; label: string }[] = [
  { id: 'ASK', label: 'Ask me first (Send / Edit / Skip)' },
  { id: 'AUTO', label: 'Send automatically' },
  { id: 'OFF', label: 'No email' },
];

export function ServerStageEmails() {
  const perms = usePermissions() ?? [];
  const canEdit = can(perms, 'hiring:operations:settings', 'edit');
  const [rules, setRules] = useState<MailRule[] | null>(null);
  const [templates, setTemplates] = useState<MailTemplate[]>([]);
  const [loadError, setLoadError] = useState('');
  const [reload, setReload] = useState(0);
  const [saving, setSaving] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ text: string; tone: 'info' | 'warn' } | null>(null);

  useEffect(() => {
    let live = true;
    Promise.all([mailApi.rules(), mailApi.templates()])
      .then(([r, t]) => {
        if (!live) return;
        setRules(r);
        setTemplates(t.templates);
        setLoadError('');
      })
      .catch((e) => live && setLoadError(errorMessage(e)));
    return () => {
      live = false;
    };
  }, [reload]);

  const change = async (r: MailRule, next: { templateId: string | null; mode: RuleMode }) => {
    if (saving) return;
    setSaving(r.key);
    try {
      const saved = await mailApi.setRule(r.key, { ...next, updatedAt: r.updatedAt });
      setRules((list) => (list ? list.map((x) => (x.key === saved.key ? saved : x)) : list));
      setNotice({
        text: saved.mode === 'OFF' ? `${saved.label}: no email.` : `${saved.label}: “${saved.template?.name}”, ${saved.mode === 'AUTO' ? 'sent automatically' : 'the recruiter confirms it first'}.`,
        tone: saved.warnings.length ? 'warn' : 'info',
      });
    } catch (e) {
      setNotice({ text: errorMessage(e), tone: 'warn' });
      setReload((n) => n + 1);
    } finally {
      setSaving(null);
    }
  };

  return (
    <div className="hm-page">
      <Link href="/hiring/operations" className="hub-back">
        <ArrowLeftIcon />
        Back to Operations
      </Link>
      <PageHeader eyebrow="Operations" title="Stage emails" description="Pick the email for each moment. When it happens, the recruiter either confirms the email first or it is sent automatically." />
      {notice && (
        <Banner tone={notice.tone} onClose={() => setNotice(null)}>
          {notice.text}
        </Banner>
      )}
      {loadError && (
        <Banner tone="warn">
          The stage emails could not be loaded: {loadError}{' '}
          <button type="button" className="btn sm ghost" onClick={() => setReload((n) => n + 1)}>
            Try again
          </button>
        </Banner>
      )}
      <Card>
        <CardHeader title="Email for each moment" sub={rules ? 'Changes apply from the next time it happens' : 'Loading…'} />
        <div className="tx-scroll wide">
          <table>
            <thead>
              <tr>
                <th>When</th>
                <th>Email template</th>
                <th>How it is sent</th>
              </tr>
            </thead>
            <tbody>
              {(rules ?? []).map((r) => (
                <tr key={r.key}>
                  <td>
                    <b>{r.label}</b>
                    <div className="tx-s faint">{r.when}</div>
                    {r.updatedBy && r.updatedAt && (
                      <div className="tx-s faint">
                        Changed by {r.updatedBy.name}, {new Date(r.updatedAt).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' })}
                      </div>
                    )}
                  </td>
                  <td>
                    <select
                      value={r.template?.id ?? ''}
                      disabled={!canEdit || saving !== null}
                      aria-label={`Template for ${r.label}`}
                      onChange={(e) => {
                        const id = e.target.value || null;
                        void change(r, { templateId: id, mode: id ? (r.mode === 'OFF' ? (AUTO_OR_OFF.has(r.key) ? 'AUTO' : 'ASK') : r.mode) : 'OFF' });
                      }}
                    >
                      <option value="">No email</option>
                      {r.template && !templates.some((t) => t.id === r.template!.id) && <option value={r.template.id}>{r.template.name}</option>}
                      {templates.map((t) => (
                        <option key={t.id} value={t.id}>
                          {t.name}
                        </option>
                      ))}
                    </select>
                    {r.mode !== 'OFF' &&
                      r.warnings.map((w) => (
                        <div key={w} className="tx-s" style={{ color: '#B45309', marginTop: 4 }}>
                          {w}
                        </div>
                      ))}
                  </td>
                  <td>
                    <select value={r.mode} disabled={!canEdit || !r.template || saving !== null} aria-label={`How ${r.label} is sent`} onChange={(e) => void change(r, { templateId: r.template?.id ?? null, mode: e.target.value as RuleMode })}>
                      {MODES.filter((m) => m.id !== 'ASK' || !AUTO_OR_OFF.has(r.key)).map((m) => (
                        <option key={m.id} value={m.id}>
                          {m.label}
                        </option>
                      ))}
                    </select>
                    {saving === r.key && <div className="tx-s faint">Saving…</div>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="tfoot">
          <span>
            Rejection emails are best confirmed first, so a recruiter can change their mind: choose “Ask me first”. Emails waiting to be confirmed are on each candidate’s profile under Emails. To change the wording, open{' '}
            <Link href="/hiring/operations/templates" className="lnk">
              Email templates
            </Link>
            .
          </span>
        </div>
      </Card>
    </div>
  );
}
