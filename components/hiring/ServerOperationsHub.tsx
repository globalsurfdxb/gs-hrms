'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { PageHeader } from '@/components/ui/PageHeader';
import { Card } from '@/components/ui/Card';
import { ChevronRightIcon, FileTextIcon, FlowIcon, GridIcon, HistoryIcon } from '@/components/icons';
import { Banner } from '@/components/hiring/HiringBits';
import { errorMessage } from '@/lib/api';
import { type MailRule, type MailSettings, mailApi } from '@/lib/mailApi';
import { usePermissions } from '@/lib/auth';
import { HIRING_FEATURES, hiringLevelFor } from '@/lib/hiringAccess';
import { can } from '@/lib/access';

/* Operations from the backend (local development): the settings behind candidate email. The tiles' status lines come
   from the server (templates, stage emails, sender). The settings tiles need Operations → Settings (Q3) and the mail
   log full hiring access, as the server checks; a tile the caller cannot open is not shown. */

export function ServerOperationsHub() {
  const perms = usePermissions() ?? [];
  const settingsOk = can(perms, HIRING_FEATURES.settings);
  const full = hiringLevelFor('Employee', perms) === 'full';
  const [counts, setCounts] = useState<{ templates: number; rules: MailRule[]; settings: MailSettings } | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!settingsOk) return;
    let live = true;
    Promise.all([mailApi.templates(), mailApi.rules(), mailApi.settings()])
      .then(([t, rules, settings]) => live && setCounts({ templates: t.templates.length, rules, settings }))
      .catch((e) => live && setError(errorMessage(e)));
    return () => {
      live = false;
    };
  }, [settingsOk]);

  const active = counts?.rules.filter((r) => r.mode !== 'OFF' && r.template).length ?? 0;
  const sending = counts?.settings.sending;
  const all = [
    { href: '/hiring/operations/templates', icon: <FileTextIcon />, tone: 'blue', title: 'Email templates', desc: 'See, edit and add the emails sent to candidates: subject, message, merge fields and attachments.', status: counts ? `${counts.templates} templates` : '…', cta: 'See all templates' },
    { href: '/hiring/operations/offer-letter', icon: <FileTextIcon />, tone: 'green', title: 'Offer letter', desc: 'The offer letter template for each location and company, and the signatory.', status: 'Letter templates and settings', cta: 'Manage the letter' },
    { href: '/hiring/operations/stage-emails', icon: <FlowIcon />, tone: 'purple', title: 'Stage emails', desc: 'Choose which email goes out at each stage, and whether it is sent automatically or you confirm it first.', status: counts ? `${active} of ${counts.rules.length} moments send an email` : '…', cta: 'Set up stage emails' },
    { href: '/hiring/operations/candidate-feedback', icon: <FileTextIcon />, tone: 'green', title: 'Candidate feedback forms', desc: 'The short form candidates fill in after an interview about how it went for them. Choose the default form; each job picks its own.', status: 'Forms and versions', cta: 'Manage the forms' },
    { href: '/hiring/operations/integrations', icon: <GridIcon />, tone: 'teal', title: 'Sender and sending', desc: 'The name and address emails come from, the signature, and whether the server can send email.', status: !sending ? '…' : sending.configured ? `Sending set up · from ${counts?.settings.fromAddress}` : 'Sending not set up on the server', cta: 'Open settings' },
    { href: '/hiring/operations/mail-log', icon: <HistoryIcon />, tone: 'amber', title: 'Mail log', desc: 'Emails waiting for the hiring team (send, edit or skip), and every email sent to candidates.', status: 'Waiting to send and all emails', cta: 'Open the log' },
  ];
  const tiles = all.filter((t) => (t.href.endsWith('/mail-log') ? full : settingsOk));

  return (
    <div className="hm-page">
      <PageHeader eyebrow="Hiring Management" title="Operations" description="Set up how the hiring team emails candidates." />
      {error && <Banner tone="warn">The settings could not be loaded: {error}</Banner>}
      {sending && !sending.configured && (
        <div className="hm-sandbox" role="note">
          <b>No mail account on the server.</b> Emails are made and logged, but they wait and then fail until the administrator configures sending.
        </div>
      )}
      <div className="hm-ops">
        {tiles.map((t) => (
          <Link key={t.href} href={t.href} className="hm-ops-card">
            <Card>
              <div className="hm-ops-in">
                <span className={`hm-ops-ic ${t.tone}`}>{t.icon}</span>
                <div>
                  <b>{t.title}</b>
                  <p>{t.desc}</p>
                  <span className="hm-ops-st">{t.status}</span>
                </div>
                <span className="hm-ops-go">
                  {t.cta} <ChevronRightIcon />
                </span>
              </div>
            </Card>
          </Link>
        ))}
      </div>
    </div>
  );
}
