'use client';

import { useState } from 'react';
import { Card, CardHeader, Button } from '@/components/ui/Card';
import { Drawer } from '@/components/ui/Drawer';
import { DateField } from '@/components/ui/DateField';
import { Fg, TEXTAREA_STYLE, fmtDate } from '@/components/hiring/HiringBits';
import { ApiError, errorMessage } from '@/lib/api';
import { addDays, todayISO } from '@/lib/dates';
import type { StageMail } from '@/lib/mailApi';
import { type ApplicationDocuments, type DocFile, type DocItem, docsLabel, documentsApi } from '@/lib/offersApi';

/* Pre-offer documents for one application, from the backend (local development), as DocsPanel in DocCollection.tsx:
   /hiring/applications/:id/documents (steps 5a-i, 5a-ii). HR requests the documents (a private link for the candidate,
   shown once, and the "Documents requested" email), asks again, skips the check with a reason, or reopens a skipped or
   declined request. Once the candidate submits, HR downloads each file, verifies or sends back each item and the
   referral, then completes the review: everything verified → the offer can be created; anything sent back → a new
   link and the "Documents sent back" email. Emails a DRAFT opens Send / Edit / Skip through `onMail`. The buttons
   follow `viewer`; the server re-checks every rule. */

const WAIVE_REASON_MAX = 500;
const NOTE_MAX = 500;

const ITEM_STATUS: Record<string, string> = {
  PENDING: 'Not sent',
  RECEIVED: 'Received',
  VERIFIED: 'Verified',
  REJECTED: 'Sent back',
};
const REFERRAL_STATUS: Record<string, string> = {
  PENDING: 'Not checked',
  VERIFIED: 'Verified',
  REJECTED: 'Sent back',
};
const OPEN = ['REQUESTED', 'OPENED', 'SUBMITTED', 'NEEDS_CHANGES'];

const size = (n: number) => (n >= 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);
const day = (iso: string) => fmtDate(new Date(iso).toLocaleDateString('en-CA'));

type Notify = (text: string, tone?: 'info' | 'warn') => void;

export function ServerDocsPanel({
  docs,
  candidateName,
  jobTitle,
  onChange,
  onMail,
  notify,
}: {
  docs: ApplicationDocuments;
  candidateName: string;
  jobTitle: string;
  onChange: (d: ApplicationDocuments) => void;
  /** The documents email an action made: a DRAFT opens Send / Edit / Skip. */
  onMail: (m: StageMail | null) => void;
  notify: Notify;
}) {
  const appId = docs.applicationId;
  const req = docs.request;
  const v = docs.viewer;
  const label = docsLabel(docs);
  const [asking, setAsking] = useState(false);
  const [due, setDue] = useState(() => addDays(todayISO(), 5));
  const [waiving, setWaiving] = useState(false);
  // A send-back note being written: an item key, or '__ref' for the referral.
  const [back, setBack] = useState<{ key: string; note: string } | null>(null);
  // The candidate's link from the last response that issued one — only its hash is kept, so it is shown only now.
  const [link, setLink] = useState<string | null>(docs.linkUrl);
  const [copied, setCopied] = useState(false);
  const [undecided, setUndecided] = useState<string[]>([]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const run = async (call: () => Promise<ApplicationDocuments>, done: string | ((d: ApplicationDocuments) => string)) => {
    if (busy) return false;
    setBusy(true);
    try {
      const d = await call();
      onChange(d);
      if (d.linkUrl) {
        setLink(d.linkUrl);
        setCopied(false);
      } else if (!d.request?.linkActive) setLink(null);
      setError('');
      setUndecided([]);
      notify(typeof done === 'string' ? done : done(d));
      onMail(d.mail);
      return true;
    } catch (e) {
      if (e instanceof ApiError && e.code === 'documents.review_incomplete' && Array.isArray(e.details?.undecided)) {
        setUndecided(e.details.undecided as string[]);
        setError('');
      } else setError(errorMessage(e));
      return false;
    } finally {
      setBusy(false);
    }
  };

  // A DRAFT opens Send / Edit / Skip (onMail); otherwise say where the email stands.
  const emailNote = (d: ApplicationDocuments, what: string, yourself = `send ${candidateName} the link yourself`) =>
    !d.mail ? ` The "${what}" email is turned off: ${yourself}.` : d.mail.status === 'DRAFT' ? '' : ` The "${what}" email is on its way.`;

  const request = async () => {
    const again = !!req;
    if (
      await run(
        () => documentsApi.request(appId, due),
        (d) => `Documents ${again ? 'requested again' : 'requested'} from ${candidateName}, to send by ${fmtDate(due)}.${emailNote(d, 'Documents requested')}`,
      )
    )
      setAsking(false);
  };
  const reopen = () =>
    run(
      () => documentsApi.reopen(appId),
      (d) => `The document request for ${candidateName} is open again with a new link.${emailNote(d, 'Documents requested')}`,
    );
  const download = async (f: DocFile) => {
    try {
      await documentsApi.download(appId, f);
    } catch (e) {
      setError(errorMessage(e));
    }
  };
  const sendBack = async () => {
    if (!back) return;
    const note = back.note.trim();
    if (!note) return setError('Tell the candidate what to fix.');
    const ok = await run(
      () => (back.key === '__ref' ? documentsApi.sendBackReferral(appId, note) : documentsApi.sendBackItem(appId, back.key, note)),
      'Sent back. The candidate sees your note once you complete the review.',
    );
    if (ok) setBack(null);
  };
  const complete = () =>
    run(
      () => documentsApi.completeReview(appId),
      (d) =>
        d.request?.status === 'VERIFIED'
          ? `Documents verified for ${candidateName}. The offer can now be created.${emailNote(d, 'Documents verified', 'let them know yourself')}`
          : `Review completed: ${candidateName} gets a new link to fix what was sent back.${emailNote(d, 'Documents sent back')}`,
    );

  const askForm = (
    <div className="dc-btns" style={{ alignItems: 'flex-end', flexWrap: 'wrap' }}>
      <Fg label="Send by">
        <DateField value={due} min={todayISO()} onChange={(e) => setDue(e.target.value)} />
      </Fg>
      <Button variant="primary" onClick={() => void request()} disabled={busy || !due}>
        {req ? 'Ask again' : 'Send the request'}
      </Button>
      <Button variant="ghost" onClick={() => setAsking(false)} disabled={busy}>
        Cancel
      </Button>
    </div>
  );

  const backForm = (key: string, placeholder: string) =>
    back?.key === key && (
      <div className="dc-hr-back">
        <input
          autoFocus
          value={back.note}
          maxLength={NOTE_MAX}
          onChange={(e) => setBack({ key, note: e.target.value })}
          onKeyDown={(e) => e.key === 'Enter' && void sendBack()}
          placeholder={placeholder}
          aria-label="What should the candidate fix"
        />
        <Button size="sm" variant="primary" onClick={() => void sendBack()} disabled={busy || !back.note.trim()}>
          Send back
        </Button>
        <Button size="sm" variant="ghost" onClick={() => setBack(null)} disabled={busy}>
          Cancel
        </Button>
      </div>
    );

  const reviewing = !!req && req.status === 'SUBMITTED' && v.canReview;
  const filesGone = !!req?.filesDeletedAt;

  const row = (it: DocItem) => (
    <div key={it.key} className={`dc-hr ${it.status.toLowerCase()}`}>
      <div className="dc-hr-main">
        <div className="dc-hr-t">
          <b>{it.label}</b>
          {!it.required && <span className="dc-opt-tag">Optional</span>}
          <em className={`dc-st ${it.status.toLowerCase()}`}>{ITEM_STATUS[it.status] ?? it.status}</em>
        </div>
        {it.files.length > 0 ? (
          <ul className="dc-hr-files">
            {it.files.map((f) => (
              <li key={f.id}>
                {f.name} <small>{size(f.sizeBytes)}</small>
                {v.canDownload && !filesGone && (
                  <>
                    {' · '}
                    <button type="button" className="lnk" onClick={() => void download(f)} aria-label={`Download ${f.name}`}>
                      Download
                    </button>
                  </>
                )}
              </li>
            ))}
          </ul>
        ) : (
          <div className="dc-hr-none">{it.hint}</div>
        )}
        {it.status === 'REJECTED' && it.note && <div className="dc-hr-note">Sent back: {it.note}</div>}
        {it.status === 'VERIFIED' && it.verified && (
          <div className="dc-hr-by">
            Verified by {it.verified.by.name}, {day(it.verified.at)}
          </div>
        )}
      </div>
      {reviewing && it.files.length > 0 && back?.key !== it.key && (
        <div className="dc-hr-act">
          {it.status !== 'VERIFIED' && (
            <Button size="sm" variant="success" onClick={() => void run(() => documentsApi.verifyItem(appId, it.key), `${it.label} verified.`)} disabled={busy}>
              Verify
            </Button>
          )}
          {it.status !== 'REJECTED' && (
            <Button size="sm" variant="ghost" onClick={() => setBack({ key: it.key, note: '' })} disabled={busy}>
              Send back
            </Button>
          )}
        </div>
      )}
      {backForm(it.key, 'What is wrong? For example: the copy is blurred')}
    </div>
  );

  const ref = req?.referral;
  const refGiven = !!(ref?.name || ref?.designation || ref?.phone);

  return (
    <Card>
      <CardHeader title="Pre-offer documents" sub={`${jobTitle} · before the offer letter`} action={<span className={`dc-chip tone-${label.tone}`}>{label.text}</span>} />
      <div className="dc-panel">
        {!req && (
          <>
            <p className="dc-lead">
              Before the offer, ask {candidateName} to confirm they want to proceed and to send:{' '}
              {docs.checklist
                .filter((i) => i.required)
                .map((i) => i.label)
                .join(', ')}
              {docs.checklist.some((i) => !i.required)
                ? ` (optional: ${docs.checklist
                    .filter((i) => !i.required)
                    .map((i) => i.label)
                    .join(', ')})`
                : ''}
              , with a background-verification referral. They upload them through a private link; you verify each one here.
            </p>
            {asking
              ? askForm
              : (v.canRequest || v.canWaive) && (
                  <div className="dc-btns">
                    {v.canRequest && (
                      <Button variant="primary" onClick={() => setAsking(true)} disabled={busy}>
                        Request documents
                      </Button>
                    )}
                    {v.canWaive && (
                      <Button variant="ghost" onClick={() => setWaiving(true)} disabled={busy}>
                        Skip the check…
                      </Button>
                    )}
                  </div>
                )}
          </>
        )}

        {req && (
          <>
            <div className="dc-meta">
              <span>
                Requested {day(req.sentAt)} by {req.sentBy.name} · send by {fmtDate(req.dueDate)}
                {OPEN.includes(req.status) &&
                  // L1: an expired link matters only while the candidate still has something to send.
                  (req.linkExpired && req.linkLastDay
                    ? req.status === 'SUBMITTED'
                      ? ''
                      : ` · link expired after ${fmtDate(req.linkLastDay)}: use Ask again for a new one`
                    : req.linkActive
                      ? `${req.openedAt ? ` · link opened ${day(req.openedAt)}` : ' · link not opened yet'}${req.linkLastDay ? `, works until ${fmtDate(req.linkLastDay)}` : ''}`
                      : ' · no working link')}
                {req.submittedAt && ` · submitted ${day(req.submittedAt)}`}
              </span>
              {v.canRequest && OPEN.includes(req.status) && !asking && (
                <span className="dc-meta-act">
                  <button type="button" className="lnk" onClick={() => setAsking(true)} disabled={busy}>
                    Ask again (new link)
                  </button>
                </span>
              )}
            </div>
            {asking && askForm}

            {link && OPEN.includes(req.status) && (
              <div className="note-box" style={{ display: 'block' }}>
                <b>The candidate&apos;s private link.</b> It is shown only now: copy it if you need it. The documents email carries it; if you skip that email, send the link yourself. Asking again
                makes a new link and stops this one.
                <div style={{ display: 'flex', gap: 6, marginTop: 8 }}>
                  <input readOnly value={link} aria-label="Candidate documents link" onFocus={(e) => e.target.select()} style={{ flex: 1, minWidth: 0, fontSize: 12 }} />
                  <Button size="sm" onClick={() => void navigator.clipboard?.writeText(link).then(() => setCopied(true))}>
                    {copied ? 'Copied' : 'Copy'}
                  </Button>
                </div>
              </div>
            )}

            {filesGone && (
              <div className="note-box">
                <div>The candidate&apos;s files were deleted on {day(req.filesDeletedAt!)}, 90 days after the application closed. The request and its decisions stay on record.</div>
              </div>
            )}

            {req.status === 'DECLINED' && (
              <div className="note-box warn">
                <div>
                  <b>{candidateName} does not want to proceed.</b>
                  {req.declined?.reason ? ` “${req.declined.reason}”` : ''} You can close the application from the pipeline, or reopen the request if they change their mind.
                  {v.canReopen && (
                    <div style={{ marginTop: 8 }}>
                      <Button size="sm" variant="ghost" onClick={() => void reopen()} disabled={busy}>
                        Reopen the request
                      </Button>
                    </div>
                  )}
                </div>
              </div>
            )}

            {req.status === 'WAIVED' && req.waived && (
              <div className="note-box">
                <div>
                  <b>Document check skipped</b> by {req.waived.by.name}: {req.waived.reason.replace(/[.!?]+$/, '')}. The offer can be created.
                  {v.canReopen && (
                    <div style={{ marginTop: 8 }}>
                      <Button size="sm" variant="ghost" onClick={() => void reopen()} disabled={busy}>
                        Collect the documents instead
                      </Button>
                    </div>
                  )}
                </div>
              </div>
            )}

            {req.status !== 'DECLINED' && req.status !== 'WAIVED' && (
              <>
                <div className="dc-willing">
                  <b>Willing to proceed:</b> {req.willing ? 'Yes' : 'Not confirmed yet'}
                </div>
                <div className="dc-rows">
                  {req.items.map(row)}
                  {ref && (
                    <div className={`dc-hr ${ref.status.toLowerCase()}`}>
                      <div className="dc-hr-main">
                        <div className="dc-hr-t">
                          <b>Background verification referral</b>
                          <em className={`dc-st ${ref.status.toLowerCase()}`}>{refGiven || ref.status !== 'PENDING' ? REFERRAL_STATUS[ref.status] : 'Not sent'}</em>
                        </div>
                        {refGiven ? (
                          <div className="dc-hr-ref">
                            {[ref.name, ref.designation].filter(Boolean).join(' · ')}
                            {ref.phone && (
                              <>
                                {' · '}
                                <a href={`tel:${ref.phone}`}>{ref.phone}</a>
                              </>
                            )}
                          </div>
                        ) : (
                          <div className="dc-hr-none">Contact person name, designation and number.</div>
                        )}
                        {ref.status === 'REJECTED' && ref.note && <div className="dc-hr-note">Sent back: {ref.note}</div>}
                        {ref.status === 'VERIFIED' && ref.verified && (
                          <div className="dc-hr-by">
                            Verified by {ref.verified.by.name}, {day(ref.verified.at)}
                          </div>
                        )}
                      </div>
                      {reviewing && back?.key !== '__ref' && (
                        <div className="dc-hr-act">
                          {ref.status !== 'VERIFIED' && (
                            <Button size="sm" variant="success" onClick={() => void run(() => documentsApi.verifyReferral(appId), 'Referral verified.')} disabled={busy}>
                              Verify
                            </Button>
                          )}
                          {ref.status !== 'REJECTED' && (
                            <Button size="sm" variant="ghost" onClick={() => setBack({ key: '__ref', note: '' })} disabled={busy}>
                              Send back
                            </Button>
                          )}
                        </div>
                      )}
                      {backForm('__ref', 'What should they correct?')}
                    </div>
                  )}
                </div>

                {undecided.length > 0 && (
                  <div className="note-box warn" role="alert" style={{ marginTop: 10 }}>
                    <div>
                      <b>Not decided yet:</b> {undecided.join(', ')}. Verify or send back each of them, then complete the review.
                    </div>
                  </div>
                )}

                {req.status === 'VERIFIED' ? (
                  req.verified && (
                    <div className="dc-foot">
                      <span>
                        Review completed by <b>{req.verified.by.name}</b>, {day(req.verified.at)}. The offer can be created.
                      </span>
                    </div>
                  )
                ) : (
                  <div className="dc-foot">
                    <span>
                      {req.status === 'SUBMITTED'
                        ? v.canReview
                          ? 'Check each file, verify or send back each item and the referral, then complete the review. The candidate hears once, with everything to fix.'
                          : `${candidateName} has submitted. Someone with Offers → Edit reviews the documents.`
                        : req.status === 'NEEDS_CHANGES'
                          ? `Waiting for ${candidateName} to fix what was sent back and submit again.`
                          : `Waiting for ${candidateName} to upload their documents and submit.`}
                    </span>
                    <span className="dc-meta-act">
                      {reviewing && (
                        <Button size="sm" variant="primary" onClick={() => void complete()} disabled={busy}>
                          Complete the review
                        </Button>
                      )}
                      {v.canWaive && (
                        <button type="button" className="lnk" onClick={() => setWaiving(true)} disabled={busy}>
                          Skip the check…
                        </button>
                      )}
                    </span>
                  </div>
                )}
              </>
            )}
          </>
        )}
        {error && (
          <div className="tx-err" role="alert" style={{ marginTop: 10 }}>
            {error}
          </div>
        )}
      </div>
      {waiving && (
        <WaiveDrawer
          candidateName={candidateName}
          jobTitle={jobTitle}
          onClose={() => setWaiving(false)}
          onWaive={async (reason) => {
            if (await run(() => documentsApi.waive(appId, reason), `Document check skipped for ${candidateName}. The offer can now be created.`)) setWaiving(false);
          }}
        />
      )}
    </Card>
  );
}

function WaiveDrawer({ candidateName, jobTitle, onClose, onWaive }: { candidateName: string; jobTitle: string; onClose: () => void; onWaive: (reason: string) => Promise<void> }) {
  const [reason, setReason] = useState('');
  const [attempted, setAttempted] = useState(false);
  const save = () => {
    setAttempted(true);
    if (reason.trim()) void onWaive(reason.trim());
  };
  return (
    <Drawer
      open
      onClose={onClose}
      title="Skip the document check"
      description={`${candidateName} · ${jobTitle}`}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" onClick={save}>
            Skip the check
          </Button>
        </>
      }
    >
      <div className="note-box warn" style={{ marginBottom: 14 }}>
        <div>
          The offer can be created without the documents being checked here. Use this when the papers were checked another way or are already on file, for example an internal move. The reason is kept
          with the request and in the audit log. The candidate&apos;s link stops working.
        </div>
      </div>
      <Fg label="Reason" required full error={attempted && !reason.trim() ? 'Give a reason.' : undefined}>
        <textarea
          rows={4}
          value={reason}
          maxLength={WAIVE_REASON_MAX}
          onChange={(e) => setReason(e.target.value)}
          style={TEXTAREA_STYLE}
          placeholder="For example: documents checked by email, internal transfer"
        />
      </Fg>
    </Drawer>
  );
}
