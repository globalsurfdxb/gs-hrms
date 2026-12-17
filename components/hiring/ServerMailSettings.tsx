'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { PageHeader } from '@/components/ui/PageHeader';
import { Card, CardHeader, Button } from '@/components/ui/Card';
import { ArrowLeftIcon } from '@/components/icons';
import { Banner, Fg, TEXTAREA_STYLE } from '@/components/hiring/HiringBits';
import { errorMessage } from '@/lib/api';
import { can } from '@/lib/access';
import { usePermissions } from '@/lib/auth';
import { EMAIL_RE } from '@/lib/options';
import { type MailSettings, mailApi } from '@/lib/mailApi';

/* Operations → Sender and sending, from the backend (local development): GET/PUT /hiring/mail/settings. The name and
   address hiring emails come from and the signature under templated emails (Operations → Settings → Edit to change, Q3). Whether a mail
   account is set up is server configuration (M4: Outlook / Microsoft Graph comes later), shown here read-only — there
   is nothing to connect from the browser. Replaces the demo's "Outlook and Teams" page when the API is on. */

export function ServerMailSettings() {
  const perms = usePermissions() ?? [];
  const canEdit = can(perms, 'hiring:operations:settings', 'edit');
  const [s, setS] = useState<MailSettings | null>(null);
  const [v, setV] = useState({ fromName: '', fromAddress: '', signature: '' });
  const [loadError, setLoadError] = useState('');
  const [reload, setReload] = useState(0);
  const [attempted, setAttempted] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ text: string; tone: 'info' | 'warn' } | null>(null);

  useEffect(() => {
    let live = true;
    mailApi
      .settings()
      .then((x) => {
        if (!live) return;
        setS(x);
        setV({ fromName: x.fromName, fromAddress: x.fromAddress, signature: x.signature });
        setLoadError('');
      })
      .catch((e) => live && setLoadError(errorMessage(e)));
    return () => {
      live = false;
    };
  }, [reload]);

  const errors: Record<string, string> = {};
  if (!v.fromName.trim()) errors.fromName = 'Enter the sender name.';
  if (!EMAIL_RE.test(v.fromAddress.trim())) errors.fromAddress = 'Enter a valid email address.';
  const shown = (k: string) => (attempted ? errors[k] : undefined);
  const changed = !!s && (v.fromName.trim() !== s.fromName || v.fromAddress.trim() !== s.fromAddress || v.signature !== s.signature);

  const save = async () => {
    setAttempted(true);
    if (!s || Object.keys(errors).length || busy) return;
    setBusy(true);
    try {
      const x = await mailApi.saveSettings({ fromName: v.fromName.trim(), fromAddress: v.fromAddress.trim(), signature: v.signature, ...(s.updatedAt ? { updatedAt: s.updatedAt } : {}) });
      setS(x);
      setV({ fromName: x.fromName, fromAddress: x.fromAddress, signature: x.signature });
      setAttempted(false);
      setNotice({ text: 'Sender settings saved. Emails already made keep their sender.', tone: 'info' });
    } catch (e) {
      setNotice({ text: errorMessage(e), tone: 'warn' });
    } finally {
      setBusy(false);
    }
  };

  const sending = s?.sending;

  return (
    <div className="hm-page">
      <Link href="/hiring/operations" className="hub-back">
        <ArrowLeftIcon />
        Back to Operations
      </Link>
      <PageHeader eyebrow="Operations" title="Sender and sending" description="Who hiring emails come from, the signature under them, and whether the server can send email." />
      {notice && (
        <Banner tone={notice.tone} onClose={() => setNotice(null)}>
          {notice.text}
        </Banner>
      )}
      {loadError && (
        <Banner tone="warn">
          The settings could not be loaded: {loadError}{' '}
          <button type="button" className="btn sm ghost" onClick={() => setReload((n) => n + 1)}>
            Try again
          </button>
        </Banner>
      )}

      <Card>
        <CardHeader title="Sending" sub="Set up on the server" />
        <div style={{ padding: '0 20px 18px' }}>
          <div className="tx-read">
            <div className="l">Mail account</div>
            <div className="v">
              {!sending ? '—' : sending.configured ? `Connected (${sending.transport === 'SMTP' ? 'SMTP' : sending.transport})` : <span style={{ color: '#B45309' }}>Not set up: emails wait and then fail. Ask the administrator to configure the mail account.</span>}
            </div>
          </div>
          <div className="tx-read">
            <div className="l">Outlook and Teams</div>
            <div className="v">{sending?.teamsLinks ? 'Teams meeting links are created for interviews.' : 'Not connected yet: Outlook (Microsoft Graph) and Teams meeting links come later. Add meeting links to interviews by hand.'}</div>
          </div>
        </div>
      </Card>

      <Card className="row-gap">
        <CardHeader title="Sender" sub={s ? (s.saved ? `Saved${s.updatedBy ? ` by ${s.updatedBy.name}` : ''}` : 'Defaults, not saved yet') : 'Loading…'} />
        <fieldset disabled={!canEdit || !s} style={{ border: 0, padding: '0 20px 18px', margin: 0 }}>
          <div className="form-grid hm-form">
            <Fg label="Sender name" required error={shown('fromName')}>
              <input value={v.fromName} maxLength={100} onChange={(e) => setV({ ...v, fromName: e.target.value })} />
            </Fg>
            <Fg label="Sender address" required error={shown('fromAddress')} hint="Must be an address the mail account may send from.">
              <input type="email" value={v.fromAddress} onChange={(e) => setV({ ...v, fromAddress: e.target.value })} />
            </Fg>
            <Fg label="Email signature" hint="Plain text, added under every templated email. The built-in templates already end with a sign-off (&quot;Kind regards&quot;, the recruiter and the company), so leave this empty unless you want extra lines such as a phone number or a legal footer." full>
              <textarea rows={4} maxLength={1000} value={v.signature} onChange={(e) => setV({ ...v, signature: e.target.value })} style={TEXTAREA_STYLE} />
            </Fg>
          </div>
          {canEdit && (
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
              <Button variant="ghost" disabled={!changed || busy} onClick={() => s && setV({ fromName: s.fromName, fromAddress: s.fromAddress, signature: s.signature })}>
                Undo changes
              </Button>
              <Button variant="primary" disabled={!changed || busy} onClick={save}>
                {busy ? 'Saving…' : 'Save'}
              </Button>
            </div>
          )}
        </fieldset>
      </Card>
    </div>
  );
}
