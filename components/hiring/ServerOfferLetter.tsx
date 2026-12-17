'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { Button } from '@/components/ui/Card';
import { WarnIcon, XIcon } from '@/components/icons';
import { LetterFrame, formatEdited, readEditedBody } from '@/components/hiring/LetterFrame';
import { PagedLetter } from '@/components/hiring/PagedLetter';
import { OfferBadge, fmtDate, money, payUnit } from '@/components/hiring/HiringBits';
import { errorMessage } from '@/lib/api';
import { can } from '@/lib/access';
import { usePermissions } from '@/lib/auth';
import { useOrg } from '@/context/OrgContext';
import { cleanHtml } from '@/lib/hiringLetters';
import { addDays, todayISO } from '@/lib/dates';
import { type MailMessage, type MailStatus, type StageMail, mailApi } from '@/lib/mailApi';
import { OFFER_STATUS_OF, isOut, type ServerOffer, type ServerOfferDetail, letterSource, offersApi } from '@/lib/offersApi';

/* One offer's letter from the backend (local development), in the same workspace as OfferLetterDrawer.tsx: the letter
   on the right as pages, and on the left the offer, the letter, the candidate's link and the activity. The server
   fills in the template (POST /offers/:id/letter), keeps HR's own wording when the letter is edited by hand (it cleans
   the HTML), makes the PDF and sends. Sending shows the candidate's private link once — only its hash is kept — and the
   "Offer sent" email the server made with it: a draft to send or skip here, or one already on its way. The buttons
   follow viewer.actions. The letter carries the salary, so without salary access it is not shown. */

const FIELD = /\{\{\s*([\w.]+)\s*\}\}/g;

/** Server instants, in the viewer's local time. */
const stamp = (iso: string) => `${fmtDate(new Date(iso).toLocaleDateString('en-CA'))}, ${new Date(iso).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}`;

type Notify = (text: string, tone?: 'info' | 'warn') => void;

export function ServerOfferLetter({ offerId, onClose, onChanged, notify }: { offerId: string | null; onClose: () => void; onChanged: (offer: ServerOffer) => void; notify: Notify }) {
  const open = !!offerId;
  useEffect(() => {
    if (!open) return;
    // Escape closes the workspace, but not from inside a field: there it only leaves the field (a second Escape
    // closes), so HR does not lose a half-filled panel such as the extension's new date. A control that used the key
    // itself (an open date picker, a dialog) has already stopped or claimed it.
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return;
      const field = (e.target as HTMLElement | null)?.closest?.('input, textarea, select, [contenteditable="true"]');
      if (field) {
        (field as HTMLElement).blur();
        return;
      }
      onClose();
    };
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      document.body.style.overflow = prev;
    };
  }, [open, onClose]);

  if (!offerId) return null;
  return <Workspace key={offerId} offerId={offerId} onClose={onClose} onChanged={onChanged} notify={notify} />;
}

function Workspace({ offerId, onClose, onChanged, notify }: { offerId: string; onClose: () => void; onChanged: (offer: ServerOffer) => void; notify: Notify }) {
  const perms = usePermissions() ?? [];
  const { companies } = useOrg();
  const canSendMail = can(perms, 'hiring:recruiting:candidates', 'edit');
  const [o, setO] = useState<ServerOfferDetail | null>(null);
  const [loadError, setLoadError] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState(false);
  // BR-HIR-052: the new expiry date while the extend panel is open.
  const [extendTo, setExtendTo] = useState<string | null>(null);
  const [sent, setSent] = useState<{ linkUrl: string; mail: StageMail | null } | null>(null);
  const frame = useRef<HTMLIFrameElement>(null);

  useEffect(() => {
    let live = true;
    offersApi
      .get(offerId)
      .then((x) => live && setO(x))
      .catch((e) => live && setLoadError(errorMessage(e)));
    return () => {
      live = false;
    };
  }, [offerId]);

  const title = o ? `Offer letter · ${o.code}` : 'Offer letter';
  if (!o) {
    return (
      <Shell title={title} sub={loadError ? '' : 'Loading…'} onClose={onClose}>
        <div className="olm-body">
          <div style={{ padding: 24 }}>{loadError ? <div className="tx-err">The offer could not be loaded: {loadError}</div> : <div className="hm-col-empty">Loading…</div>}</div>
        </div>
      </Shell>
    );
  }

  const allows = (a: ServerOffer['viewer']['actions'][number]) => o.viewer.actions.includes(a);
  const canPrepare = allows('PREPARE_LETTER');
  // The issuing company: another active company of the offer's location (or one in both), chosen while DRAFT.
  const issuers = companies.filter((c) => c.status === 'Active' && (c.location === o.location.id || c.location === 'Both'));
  const missing = o.status === 'DRAFT' && o.letterHtml ? [...new Set([...o.letterHtml.matchAll(FIELD)].map((m) => m[1]))] : [];
  const unit = payUnit(o.currency);

  /** One call at a time; the answer replaces the offer on screen and on the page behind. */
  const run = async (call: () => Promise<ServerOfferDetail>, done?: string): Promise<boolean> => {
    if (busy) return false;
    setBusy(true);
    try {
      const next = await call();
      setO(next);
      onChanged(next);
      setError('');
      if (done) notify(done);
      return true;
    } catch (e) {
      setError(errorMessage(e));
      return false;
    } finally {
      setBusy(false);
    }
  };

  const prepare = () => {
    if (o.letterEdited && !window.confirm('Preparing the letter again from the template replaces the text you edited for this candidate. Continue?')) return;
    void run(() => offersApi.prepareLetter(o.id), o.letterPrepared ? `Letter for ${o.code} prepared again from the template.` : undefined);
  };

  const issueFrom = (companyId: string) => {
    const c = issuers.find((x) => x.id === companyId);
    if (!c || companyId === o.company.id) return;
    if (o.letterEdited && !window.confirm(`Issuing from ${c.name} prepares the letter again from its template, replacing the text you edited. Continue?`)) return;
    void run(() => offersApi.prepareLetter(o.id, { companyId }), `${o.code} is now issued by ${c.name}; the letter was prepared from its template.`);
  };

  const saveEdit = async () => {
    const body = readEditedBody(frame.current);
    const next = body === null ? null : cleanHtml(body);
    if (!next || next === o.letterHtml) return setEditing(false);
    if (await run(() => offersApi.prepareLetter(o.id, { html: next }))) setEditing(false);
  };

  const send = async () => {
    if (missing.length) return setError(`The letter still has fields without a value: ${missing.map((k) => `{{${k}}}`).join(', ')}. Edit the letter, or fix the template.`);
    if (o.status === 'SENT' && !window.confirm(`Send ${o.code} again? The candidate gets a new link and the one they have stops working.`)) return;
    if (busy) return;
    setBusy(true);
    try {
      const r = await offersApi.send(o.id);
      setO(r);
      onChanged(r);
      setError('');
      setSent({ linkUrl: r.linkUrl, mail: r.mail });
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  // The new date: today or later, after the current expiry date, on or before joining (the server checks the same in
  // the location's calendar).
  const extendMin = [todayISO(), addDays(o.expiryDate.slice(0, 10), 1)].sort().at(-1)!;
  const extendMax = o.joiningDate.slice(0, 10);
  const extendProblem = !extendTo ? 'Choose the new expiry date.' : extendTo < extendMin ? `Choose ${fmtDate(extendMin)} or later.` : extendTo > extendMax ? 'The offer must expire on or before the joining date.' : '';

  // BR-HIR-052: extending prepares the letter again from the template, so ask before replacing HR's hand edits.
  const openExtend = () => {
    if (o.letterEdited && !window.confirm('This letter was edited for this candidate. Extending prepares it again from the template with the new date, replacing the text you edited. Continue?')) return;
    setExtendTo(extendTo ?? '');
  };

  const extend = async () => {
    if (!extendTo || extendProblem || busy) return;
    setBusy(true);
    try {
      const r = await offersApi.extend(o.id, extendTo, o.letterEdited);
      setO(r);
      onChanged(r);
      setError('');
      setExtendTo(null);
      setSent({ linkUrl: r.linkUrl, mail: r.mail });
      notify(`${o.code} now expires on ${fmtDate(extendTo)}. The letter was prepared again and sent with a new link.`);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  const withdraw = () => {
    if (!window.confirm(`Withdraw ${o.code}? The candidate's link stops working at once and the offer goes back to Draft.`)) return;
    void run(() => offersApi.withdrawLink(o.id), `The link for ${o.code} no longer works. The offer is back to Draft.`).then((ok) => ok && setSent(null));
  };

  const download = async () => {
    if (busy) return;
    setBusy(true);
    try {
      await offersApi.downloadLetter(o.id, `${o.signed ? 'Signed offer letter' : 'Offer letter'} ${o.code}.pdf`);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Shell
      title={
        <>
          {title} <OfferBadge status={OFFER_STATUS_OF[o.status]} />
        </>
      }
      sub={`${o.candidate.name} · ${o.job.title} · ${o.company.name}`}
      onClose={onClose}
    >
      <div className="olm-body">
        <aside className="olm-side">
          {error && (
            <div className="note-box hm-warn" role="alert">
              <WarnIcon />
              <div>{error}</div>
            </div>
          )}

          {extendTo !== null && (
            <section className="olm-card" aria-label="Extend the offer">
              <h4>Extend the offer</h4>
              <p className="tx-s">
                The letter is prepared again from the template with the new date and sent with a new link. The candidate&apos;s current link stops working, they download the new letter before answering, and the Offer sent email is made again.
              </p>
              {o.letterEdited && (
                <div className="note-box hm-warn" role="status">
                  <WarnIcon />
                  <div>This letter was edited for this candidate. Extending replaces those changes with the template.</div>
                </div>
              )}
              <label className="tx-s" style={{ display: 'grid', gap: 4, maxWidth: 220 }}>
                New expiry date
                <input type="date" value={extendTo} min={extendMin} max={extendMax} onChange={(e) => setExtendTo(e.target.value)} disabled={busy} />
              </label>
              {extendTo && extendProblem && <div className="tx-err">{extendProblem}</div>}
              <div style={{ display: 'flex', gap: 8, marginTop: 10 }}>
                <Button size="sm" variant="primary" onClick={extend} disabled={busy || !!extendProblem}>
                  {busy ? 'Extending…' : 'Extend and send'}
                </Button>
                <Button size="sm" variant="ghost" onClick={() => setExtendTo(null)} disabled={busy}>
                  Cancel
                </Button>
              </div>
            </section>
          )}

          {sent && <SentCard key={sent.linkUrl} offer={o} linkUrl={sent.linkUrl} mail={sent.mail} canSendMail={canSendMail} />}

          {o.status === 'EXPIRED' && (
            <div className="note-box hm-warn" role="status">
              <WarnIcon />
              <div>
                <b>Expired</b> — the candidate did not answer by {fmtDate(o.expiryDate)}. If they answered by phone or email,
                record it. To give them more time, extend the offer: it goes out again with a new date and link. Otherwise withdraw the link to take them out of the pipeline.
              </div>
            </div>
          )}

          <section className="olm-card">
            <h4>Offer</h4>
            <dl className="olm-dl">
              <div>
                <dt>Candidate</dt>
                <dd>{o.candidate.name}</dd>
              </div>
              <div>
                <dt>Role</dt>
                <dd>
                  {o.job.title}
                  <small> · {o.job.code}</small>
                </dd>
              </div>
              <div>
                <dt>Company</dt>
                <dd>
                  {canPrepare && o.status === 'DRAFT' && issuers.length > 1 && !editing ? (
                    <select value={o.company.id} disabled={busy} aria-label="Issuing company" onChange={(e) => issueFrom(e.target.value)}>
                      {!issuers.some((c) => c.id === o.company.id) && <option value={o.company.id}>{o.company.name}</option>}
                      {issuers.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name}
                        </option>
                      ))}
                    </select>
                  ) : (
                    o.company.name
                  )}
                </dd>
              </div>
              {o.total && (
                <div>
                  <dt>Package</dt>
                  <dd>
                    {money(Number(o.total.amount), o.currency)} <small>{unit}</small>
                    {o.overBudget && <small style={{ color: '#B45309' }}> · above budget</small>}
                  </dd>
                </div>
              )}
              {o.lines?.map((l) => (
                <div key={l.label}>
                  <dt>{l.label}</dt>
                  <dd className="mono">{money(Number(l.amount), o.currency)}</dd>
                </div>
              ))}
              {o.indiaBreakup && (
                <div>
                  <dt>Monthly CTC</dt>
                  <dd>
                    {money(Number(o.indiaBreakup.ctc), o.currency)} <small>· take-home {money(Number(o.indiaBreakup.takeHome), o.currency)}</small>
                  </dd>
                </div>
              )}
              <div>
                <dt>Joining</dt>
                <dd>{fmtDate(o.joiningDate)}</dd>
              </div>
              <div>
                <dt>Probation</dt>
                <dd>{o.probationMonths ? `${o.probationMonths} months` : 'None'}</dd>
              </div>
              <div>
                <dt>Valid until</dt>
                <dd>
                  {fmtDate(o.expiryDate)}
                  {o.expired && isOut(o.status) && <small style={{ color: '#B91C1C' }}> · {o.status === 'EXPIRED' ? 'expired' : 'past expiry'}</small>}
                </dd>
              </div>
            </dl>
          </section>

          <section className="olm-card">
            <h4>Letter</h4>
            <dl className="olm-dl">
              <div>
                <dt>Template</dt>
                <dd>{letterSource(o.letterTemplate)}</dd>
              </div>
              <div>
                <dt>Prepared</dt>
                <dd>{o.letterAt ? stamp(o.letterAt) : 'Not yet'}</dd>
              </div>
              {o.letterSignatory && (
                <div>
                  <dt>Signed for the company by</dt>
                  <dd>
                    {o.letterSignatory.name}
                    <small> · {o.letterSignatory.title}</small>
                  </dd>
                </div>
              )}
            </dl>
            {o.letterEdited && o.status === 'DRAFT' && (
              <div className="note-box" role="status">
                <div>This letter was edited for this candidate. Preparing it again from the template replaces those changes.</div>
              </div>
            )}
            {missing.length > 0 && (
              <div className="note-box hm-warn" role="status">
                <WarnIcon />
                <div>
                  These fields are still empty in the letter: <b>{missing.map((k) => `{{${k}}}`).join(', ')}</b>. Edit the letter to fill or remove them, or{' '}
                  <Link href="/hiring/operations/offer-letter" style={{ color: 'var(--primary)', fontWeight: 600, textDecoration: 'none' }}>
                    fix the template
                  </Link>
                  .
                </div>
              </div>
            )}
          </section>

          {(o.status !== 'DRAFT' || o.sentAt) && (
            <section className="olm-card">
              <h4>Candidate</h4>
              <dl className="olm-dl">
                {o.sentAt && (
                  <div>
                    <dt>Sent</dt>
                    <dd>
                      {stamp(o.sentAt)}
                      {o.sentBy ? <small> · {o.sentBy.name}</small> : null}
                    </dd>
                  </div>
                )}
                {isOut(o.status) && (
                  <>
                    <div>
                      <dt>Link</dt>
                      <dd>{!o.link.active ? 'Withdrawn' : o.status === 'EXPIRED' ? 'Shows the candidate it has expired' : `Works until ${fmtDate(o.expiryDate)}`}</dd>
                    </div>
                    <div>
                      <dt>Opened</dt>
                      <dd>{o.link.viewedAt ? stamp(o.link.viewedAt) : 'Not yet'}</dd>
                    </div>
                    <div>
                      <dt>Downloaded</dt>
                      <dd>{o.link.downloadedAt ? stamp(o.link.downloadedAt) : 'Not yet'}</dd>
                    </div>
                  </>
                )}
                {o.signed && (
                  <div>
                    <dt>E-signed</dt>
                    <dd>
                      {o.signed.name}
                      <small> · {stamp(o.signed.at)}</small>
                    </dd>
                  </div>
                )}
                {o.respondedAt && (
                  <div>
                    <dt>{o.status === 'ACCEPTED' ? 'Accepted' : 'Declined'}</dt>
                    <dd>
                      {stamp(o.respondedAt)}
                      <small> · {o.respondedVia === 'HR' ? 'recorded by HR' : 'on the link'}</small>
                    </dd>
                  </div>
                )}
                {o.declineReason && (
                  <div>
                    <dt>Reason</dt>
                    <dd>{o.declineReason}</dd>
                  </div>
                )}
                {o.responseNote && (
                  <div>
                    <dt>Note</dt>
                    <dd>{o.responseNote}</dd>
                  </div>
                )}
              </dl>
            </section>
          )}

          {o.events.length > 0 && (
            <section className="olm-card">
              <h4>Activity</h4>
              <ul className="hm-lt-log">
                {[...o.events].reverse().map((e) => (
                  <li key={e.id}>
                    <span>{e.text}</span>
                    <span className="faint">{stamp(e.at)}</span>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </aside>

        <section className="olm-main" aria-label="Letter preview">
          <div className="olm-toolbar">
            {editing ? (
              <>
                <div className="olm-tools" role="toolbar" aria-label="Formatting">
                  {(
                    [
                      ['bold', <b key="b">B</b>, 'Bold'],
                      ['italic', <i key="i">I</i>, 'Italic'],
                      ['underline', <u key="u">U</u>, 'Underline'],
                      ['insertUnorderedList', '• List', 'Bulleted list'],
                      ['undo', 'Undo', 'Undo'],
                      ['redo', 'Redo', 'Redo'],
                    ] as const
                  ).map(([cmd, label, hint]) => (
                    <button key={cmd} type="button" title={hint} onMouseDown={(e) => e.preventDefault()} onClick={() => formatEdited(frame.current, cmd)}>
                      {label}
                    </button>
                  ))}
                </div>
                <span className="sp" />
                <Button size="sm" variant="ghost" onClick={() => setEditing(false)} disabled={busy}>
                  Cancel
                </Button>
                <Button size="sm" variant="primary" onClick={saveEdit} disabled={busy}>
                  {busy ? 'Saving…' : 'Save my changes'}
                </Button>
              </>
            ) : (
              <>
                <span>{o.status === 'DRAFT' ? 'Preview, page by page: this is what the candidate will read' : 'The letter as sent, page by page'}</span>
                <span className="sp" />
                {canPrepare && o.letterHtml && (
                  <Button size="sm" variant="primary" onClick={() => setEditing(true)} disabled={busy}>
                    Edit letter
                  </Button>
                )}
                {o.letterPrepared && o.viewer.canSeeSalary && (
                  <Button size="sm" onClick={download} disabled={busy}>
                    {o.signed ? 'Download signed PDF' : 'Download PDF'}
                  </Button>
                )}
              </>
            )}
          </div>
          <div className="olm-stage">
            {editing && o.letterHtml ? (
              <div className="olm-paper">
                <LetterFrame key="edit" frameRef={frame} html={o.letterHtml} title={title} autoHeight editable location={o.location.id} />
              </div>
            ) : o.letterHtml ? (
              <PagedLetter html={o.letterHtml} title={title} location={o.location.id} />
            ) : (
              <div className="olm-paper" style={{ padding: 32 }}>
                {!o.viewer.canSeeSalary ? (
                  <p className="faint">The letter shows the salary, so only people who may see salary can open it.</p>
                ) : canPrepare ? (
                  <>
                    <p>No letter yet. The server fills in the offer letter template for {o.location.name} with this offer and the location&apos;s signatory. You can then read it here, edit it for this candidate and send it.</p>
                    <Button variant="primary" onClick={prepare} disabled={busy}>
                      {busy ? 'Preparing…' : 'Prepare the letter'}
                    </Button>
                  </>
                ) : (
                  <p className="faint">No letter has been prepared yet.</p>
                )}
              </div>
            )}
          </div>
        </section>
      </div>

      <footer className="olm-foot">
        <Button variant="ghost" onClick={onClose}>
          Close
        </Button>
        <span className="sp" />
        {canPrepare && o.letterPrepared && (
          <Button variant="ghost" onClick={prepare} disabled={busy || editing}>
            Prepare again from the template
          </Button>
        )}
        {allows('WITHDRAW_LINK') && (
          <Button variant="ghost" onClick={withdraw} disabled={busy}>
            Withdraw link
          </Button>
        )}
        {allows('EXTEND') && (
          <Button variant={o.status === 'EXPIRED' ? 'primary' : undefined} onClick={openExtend} disabled={busy || editing || extendTo !== null}>
            Extend expiry
          </Button>
        )}
        {allows('SEND') && (
          <Button variant={o.status === 'DRAFT' ? 'primary' : undefined} onClick={send} disabled={busy || editing || missing.length > 0} title={missing.length ? 'Fill the empty fields first' : editing ? 'Finish editing first' : undefined}>
            {o.status === 'DRAFT' ? 'Send to candidate' : 'Send again with a new link'}
          </Button>
        )}
      </footer>
    </Shell>
  );
}

function Shell({ title, sub, onClose, children }: { title: React.ReactNode; sub: string; onClose: () => void; children: React.ReactNode }) {
  return (
    <div className="olm-scrim" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="olm" role="dialog" aria-modal="true" aria-label="Offer letter">
        <header className="olm-head">
          <div>
            <h3>{title}</h3>
            <p>{sub}</p>
          </div>
          <button type="button" className="drawer-close" onClick={onClose} aria-label="Close">
            <XIcon />
          </button>
        </header>
        {children}
      </div>
    </div>
  );
}

/** Right after sending: the candidate's link (shown this once) and the "Offer sent" email that carries it. */
function SentCard({ offer, linkUrl, mail, canSendMail }: { offer: ServerOfferDetail; linkUrl: string; mail: StageMail | null; canSendMail: boolean }) {
  const [msg, setMsg] = useState<MailMessage | null>(null);
  const [status, setStatus] = useState<MailStatus | null>(mail?.status ?? null);
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const name = offer.candidate.name;

  useEffect(() => {
    if (mail?.status !== 'DRAFT') return;
    let live = true;
    mailApi
      .message(mail.id)
      .then((m) => live && setMsg(m))
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [mail]);

  const act = async (what: 'send' | 'skip') => {
    if (!msg || busy) return;
    setBusy(true);
    try {
      const m = await mailApi[what](msg);
      setMsg(m);
      setStatus(m.status);
      setError('');
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  const copy = () => {
    void navigator.clipboard?.writeText(linkUrl).then(() => setCopied(true));
  };

  return (
    <section className="olm-card" style={{ borderColor: '#bfe8cf', background: '#effaf3' }}>
      <h4>Sent to {name}</h4>
      <small>The candidate&apos;s private link. It is shown only now: copy it if you need it.</small>
      <div style={{ display: 'flex', gap: 6, margin: '8px 0' }}>
        <input readOnly value={linkUrl} aria-label="Candidate link" onFocus={(e) => e.target.select()} style={{ flex: 1, minWidth: 0, fontSize: 12 }} />
        <Button size="sm" onClick={copy}>
          {copied ? 'Copied' : 'Copy'}
        </Button>
      </div>
      {status === null && <p className="tx-s">The &quot;Offer sent&quot; email is turned off. Email {name} the link yourself.</p>}
      {(status === 'QUEUED' || status === 'SENT') && <p className="tx-s">The &quot;Offer sent&quot; email with this link is on its way to {name}.</p>}
      {status === 'SKIPPED' && <p className="tx-s">Email skipped. Send {name} the link yourself.</p>}
      {status === 'FAILED' && <p className="tx-s">The email could not be sent. Send {name} the link yourself.</p>}
      {status === 'DRAFT' && (
        <div className="tx-s" style={{ display: 'grid', gap: 6 }}>
          <span>The &quot;Offer sent&quot; email is waiting for you. [offer link] becomes the link above when it goes out.</span>
          {msg && (
            <div style={{ border: '1px solid var(--border)', borderRadius: 8, background: '#fff', padding: '8px 10px', maxHeight: 180, overflow: 'auto' }}>
              <b>{msg.subject}</b>
              <div className="faint">To {msg.to.name} &lt;{msg.to.address}&gt;</div>
              <div style={{ whiteSpace: 'pre-wrap', marginTop: 6 }}>{msg.body}</div>
            </div>
          )}
          {msg && msg.missing.length > 0 && <span style={{ color: '#B45309' }}>It cannot go out as it is: {msg.missing.map((k) => `{{${k}}}`).join(', ')} is empty. Skip it and email the link yourself.</span>}
          {error && <span className="tx-err">{error}</span>}
          {canSendMail ? (
            <div style={{ display: 'flex', gap: 6 }}>
              <Button size="sm" variant="primary" onClick={() => act('send')} disabled={!msg || busy || msg.missing.length > 0}>
                Send email
              </Button>
              <Button size="sm" variant="ghost" onClick={() => act('skip')} disabled={!msg || busy}>
                Skip it
              </Button>
            </div>
          ) : (
            <span className="faint">Someone with Candidates → Edit sends or skips it.</span>
          )}
        </div>
      )}
    </section>
  );
}
