'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { CareersFrame } from '@/components/hiring/Careers';
import { Fg } from '@/components/hiring/HiringBits';
import { ApiError } from '@/lib/api';
import { ENTITY_NAME } from '@/lib/org';
import { type DocsDraft, type DocsLink, type DocsLinkItem, publicDocsApi, submitProblems } from '@/lib/publicDocsApi';

/* The candidate's pre-offer documents page from the backend (hiring step 5a-ii), reached from the emailed link. No
   sign-in: the link token is the key, sent in a header (lib/publicDocsApi.ts). They confirm they want to proceed,
   upload the documents (one request per file, with progress), give a background-verification referral and submit — or
   say they do not want to proceed. Answers save about 2 s after typing stops and when a field is left. The server
   checks everything again; its messages are shown as they come. Every invalid link shows the same message, as the
   server answers the same 404 (also once the documents are verified or the link was replaced). */

const long = (iso: string) => new Date(`${iso.slice(0, 10)}T00:00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });
const size = (n: number) => (n >= 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);
const TYPES = /\.(pdf|jpe?g|png)$/i;

/** What the candidate reads for an error: the server's message, except where it should not say more. */
const say = (e: unknown) => {
  if (!(e instanceof ApiError)) return 'Something went wrong. Please try again.';
  if (e.status === 429) return 'Too many attempts from this connection. Please wait a minute and try again.';
  if (e.status >= 500 || e.status === 0) return e.status === 0 ? e.message : 'The server could not do that just now. Please try again in a moment.';
  return e.message;
};

type Referral = { name: string; designation: string; phone: string };
const referralOf = (d: DocsLink): Referral => ({ name: d.referral.name ?? '', designation: d.referral.designation ?? '', phone: d.referral.phone ?? '' });

export function ServerDocsLink({ token }: { token: string }) {
  const [doc, setDoc] = useState<DocsLink | null>(null);
  const [problem, setProblem] = useState<'invalid' | 'error' | null>(null);
  const [loadError, setLoadError] = useState('');
  const [reload, setReload] = useState(0);
  const [declined, setDeclined] = useState(false);

  useEffect(() => {
    let live = true;
    publicDocsApi
      .get(token)
      .then((d) => {
        if (!live) return;
        setDoc(d);
        setProblem(null);
      })
      .catch((e) => {
        if (!live) return;
        setProblem(e instanceof ApiError && e.status === 404 ? 'invalid' : 'error');
        setLoadError(say(e));
      });
    return () => {
      live = false;
    };
  }, [token, reload]);

  const foot = `${doc?.company ?? ENTITY_NAME} · This page is private to you. Please do not forward the link.`;
  const plain = (children: React.ReactNode) => (
    <CareersFrame minimal title="Your documents" foot={foot}>
      {children}
    </CareersFrame>
  );

  if (declined)
    return plain(
      <div className="cr-card cr-done">
        <div className="cr-done-ic" aria-hidden>
          ✓
        </div>
        <h2>Thank you for letting us know{doc ? `, ${doc.firstName}` : ''}</h2>
        <p>We have noted that you do not want to proceed{doc ? ` with the ${doc.jobTitle} role` : ''}. If you change your mind, please contact the HR team and we will be glad to continue.</p>
      </div>,
    );
  if (problem === 'invalid')
    return plain(
      <div className="cr-card cr-empty">
        <h2>This link is not valid</h2>
        <p>It may be mistyped, replaced by a newer link, expired or no longer needed. Please use the latest email from the HR team, or contact them for a new link.</p>
      </div>,
    );
  if (problem === 'error')
    return plain(
      <div className="cr-card cr-empty">
        <h2>We could not open your documents</h2>
        <p>{loadError}</p>
        <button type="button" className="btn primary" onClick={() => setReload((n) => n + 1)}>
          Try again
        </button>
      </div>,
    );
  if (!doc) return plain(null);

  if (!doc.canEdit)
    return plain(
      <div className="cr-card cr-done">
        <div className="cr-done-ic" aria-hidden>
          ✓
        </div>
        <h2>Thank you, {doc.firstName}. We have your documents</h2>
        <p>Our HR team will check them and write to you. If anything needs to be sent again we will email you a new link.</p>
        <ul className="dc-recv">
          {doc.items.map((i) => (
            <li key={i.key}>
              <span>{i.label}</span>
              <em className={`dc-st ${i.status === 'VERIFIED' ? 'verified' : 'received'}`}>
                {i.files.length ? `${i.files.length} file${i.files.length === 1 ? '' : 's'} · ${i.status === 'VERIFIED' ? 'Verified' : 'Received'}` : 'Not sent'}
              </em>
            </li>
          ))}
        </ul>
      </div>,
    );

  return <DocsForm token={token} doc={doc} foot={foot} onChange={setDoc} onReload={() => setReload((n) => n + 1)} onDeclined={() => setDeclined(true)} />;
}

function DocsForm({ token, doc, foot, onChange, onReload, onDeclined }: { token: string; doc: DocsLink; foot: string; onChange: (d: DocsLink) => void; onReload: () => void; onDeclined: () => void }) {
  const [willing, setWilling] = useState<'yes' | 'no' | undefined>(doc.willing ? 'yes' : undefined);
  const [ref, setRef] = useState<Referral>(() => referralOf(doc));
  const [reason, setReason] = useState('');
  const [error, setError] = useState('');
  const [problems, setProblems] = useState<string[]>([]);
  const [phoneError, setPhoneError] = useState('');
  const [fileError, setFileError] = useState<Record<string, string>>({});
  const [progress, setProgress] = useState<Record<string, number>>({});
  const [busy, setBusy] = useState(false);
  const [savedAt, setSavedAt] = useState<string | null>(null);
  // The work location's name as the server sends it (e.g. "United Arab Emirates", "India"); only the phone example depends on it.
  const india = /\b(india|kochi)\b/i.test(doc.location);
  const refLocked = doc.referral.status === 'VERIFIED';

  /** A refused action: a request that changed meanwhile (submitted, sent back, closed) is loaded again. */
  const failed = (e: unknown) => {
    setError(say(e));
    if (e instanceof ApiError && (e.status === 404 || e.status === 409)) onReload();
  };
  // The latest callbacks, for the debounced save (so the timer does not restart on every render).
  const latest = useRef({ failed, onChange });
  useEffect(() => {
    latest.current = { failed, onChange };
  });

  /* ------------------------------------------------------------ the referral: saved ~2 s after typing, and on blur */
  const saved = useRef<Referral>(referralOf(doc));
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const flush = useCallback(async (): Promise<boolean> => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    if (refLocked) return true;
    const next = ref;
    const change: DocsDraft = {};
    if (next.name !== saved.current.name) change.referralName = next.name;
    if (next.designation !== saved.current.designation) change.referralDesignation = next.designation;
    if (next.phone !== saved.current.phone) change.referralPhone = next.phone;
    if (!Object.keys(change).length) return true;
    try {
      const d = await publicDocsApi.saveDraft(token, change);
      saved.current = next;
      setPhoneError('');
      setSavedAt(new Date().toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }));
      latest.current.onChange(d);
      return true;
    } catch (e) {
      if (e instanceof ApiError && e.code === 'docs_link.phone_invalid') setPhoneError(e.message);
      else latest.current.failed(e);
      return false;
    }
  }, [ref, refLocked, token]);
  useEffect(() => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => void flush(), 2000);
    return () => {
      if (timer.current) clearTimeout(timer.current);
    };
  }, [flush]);
  const setField = (k: keyof Referral, v: string) => setRef((p) => ({ ...p, [k]: v }));

  /* ------------------------------------------------------------ answers and files */
  const chooseWilling = async (v: 'yes' | 'no') => {
    setWilling(v);
    setError('');
    if (v === 'yes' && !doc.willing) {
      try {
        onChange(await publicDocsApi.saveDraft(token, { willing: true }));
      } catch (e) {
        failed(e);
      }
    }
  };

  const add = async (item: DocsLinkItem, picked: FileList | null) => {
    if (!picked?.length) return;
    const files = [...picked];
    setFileError((x) => ({ ...x, [item.key]: '' }));
    const room = doc.limits.filesPerItem - item.files.length;
    if (files.length > room) {
      setFileError((x) => ({ ...x, [item.key]: `You can attach up to ${doc.limits.filesPerItem} files here${room > 0 ? ` — ${room} more` : ''}. Remove one first.` }));
      if (room <= 0) return;
    }
    for (const f of files.slice(0, Math.max(0, room))) {
      if (!TYPES.test(f.name)) {
        setFileError((x) => ({ ...x, [item.key]: `${f.name}: please use a PDF, JPG or PNG.` }));
        continue;
      }
      if (f.size > doc.limits.fileBytes) {
        setFileError((x) => ({ ...x, [item.key]: `${f.name}: larger than ${size(doc.limits.fileBytes)}.` }));
        continue;
      }
      setProgress((p) => ({ ...p, [item.key]: 0 }));
      try {
        onChange(await publicDocsApi.upload(token, item.key, f, (n) => setProgress((p) => ({ ...p, [item.key]: n }))));
      } catch (e) {
        setFileError((x) => ({ ...x, [item.key]: `${f.name}: ${say(e)}` }));
        if (e instanceof ApiError && (e.status === 404 || (e.status === 409 && e.code !== 'docs_link.too_many_files'))) onReload();
        break;
      } finally {
        setProgress((p) => {
          const rest = { ...p };
          delete rest[item.key];
          return rest;
        });
      }
    }
  };

  const remove = async (item: DocsLinkItem, fileId: string) => {
    setFileError((x) => ({ ...x, [item.key]: '' }));
    try {
      onChange(await publicDocsApi.removeFile(token, fileId));
    } catch (e) {
      setFileError((x) => ({ ...x, [item.key]: say(e) }));
      if (e instanceof ApiError && (e.status === 404 || e.status === 409)) onReload();
    }
  };

  const submit = async () => {
    if (busy) return;
    setError('');
    setProblems([]);
    if (willing !== 'yes') return setError('Please confirm that you want to proceed.');
    setBusy(true);
    try {
      if (!(await flush())) return;
      onChange(await publicDocsApi.submit(token));
    } catch (e) {
      const p = submitProblems(e);
      if (p.length) setProblems(p);
      else failed(e);
    } finally {
      setBusy(false);
    }
  };

  const decline = async () => {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      await publicDocsApi.decline(token, reason);
      onDeclined();
    } catch (e) {
      failed(e);
    } finally {
      setBusy(false);
    }
  };

  const sentBack = doc.items.filter((i) => i.status === 'REJECTED').length + (doc.referral.status === 'REJECTED' ? 1 : 0);

  return (
    <CareersFrame
      wide
      minimal
      title="Your documents"
      foot={foot}
      hero={
        <section className="jh">
          <span className="cr2-blob b1" aria-hidden />
          <span className="cr2-blob b2" aria-hidden />
          <div className="jh-in">
            <div className="jh-copy">
              <span className="cr2-pill">
                <i /> Next step · {doc.jobTitle}
              </span>
              <h1>
                Confirm and share your documents, <em>{doc.firstName}</em>
              </h1>
              <p>Tell us you want to proceed, then send the papers we need to prepare your offer letter. Your answers save as you go, so you can come back to this same link.</p>
            </div>
            <dl className="jh-facts">
              <div>
                <dt>Role</dt>
                <dd>{doc.jobTitle}</dd>
              </div>
              <div>
                <dt>Please send by</dt>
                <dd>{long(doc.dueDate)}</dd>
              </div>
              <div>
                <dt>This link works until</dt>
                <dd>{long(doc.linkLastDay)}</dd>
              </div>
              <div>
                <dt>Work location</dt>
                <dd>{doc.location}</dd>
              </div>
            </dl>
          </div>
        </section>
      }
    >
      <div className="jf dc">
        {sentBack > 0 && (
          <div className="tx-err" role="alert">
            <b>
              HR needs {sentBack} thing{sentBack === 1 ? '' : 's'} sent again.
            </b>{' '}
            They are marked below with what to fix.
          </div>
        )}
        {error && (
          <div className="tx-err" role="alert">
            {error}
          </div>
        )}
        {!!problems.length && (
          <div className="tx-err" role="alert">
            <b>Before you can send, please:</b>
            <ul style={{ margin: '6px 0 0', paddingLeft: 18 }}>
              {problems.map((p) => (
                <li key={p}>{p}</li>
              ))}
            </ul>
          </div>
        )}

        <section className="cr-card jf-sec">
          <h2>Do you want to proceed?</h2>
          <p className="cr-sub">Please confirm your willingness to proceed with this opportunity.</p>
          <div className="dc-choice" role="radiogroup" aria-label="Willingness to proceed">
            <button type="button" role="radio" aria-checked={willing === 'yes'} className={`dc-opt yes ${willing === 'yes' ? 'on' : ''}`} onClick={() => void chooseWilling('yes')}>
              <b>Yes, I want to proceed</b>
              <small>I will share my documents</small>
            </button>
            <button type="button" role="radio" aria-checked={willing === 'no'} className={`dc-opt no ${willing === 'no' ? 'on' : ''}`} onClick={() => void chooseWilling('no')}>
              <b>No, I am not interested</b>
              <small>Let the team know</small>
            </button>
          </div>
          {willing === 'no' && (
            <div className="dc-decline">
              <Fg label="Would you like to tell us why? (optional)" full>
                <textarea rows={3} maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="For example: I accepted another offer" />
              </Fg>
              <button type="button" className="btn primary" disabled={busy} onClick={() => void decline()}>
                Confirm and close
              </button>
            </div>
          )}
        </section>

        {willing === 'yes' && (
          <>
            <section className="cr-card jf-sec">
              <h2>Your documents</h2>
              <p className="cr-sub">
                Attach clear copies (PDF, JPG or PNG, up to {size(doc.limits.fileBytes)} each, at most {doc.limits.filesPerItem} per document).
              </p>
              <div className="dc-docs">
                {doc.items.map((it) => {
                  const locked = it.status === 'VERIFIED';
                  const uploading = progress[it.key];
                  return (
                    <div key={it.key} className={`dc-doc ${locked ? 'ok' : ''} ${it.status === 'REJECTED' ? 'back' : ''}`}>
                      <div className="dc-dh">
                        <div>
                          <b>{it.label}</b>
                          {it.required ? <span className="dc-req">Required</span> : <span className="dc-opt-tag">Optional</span>}
                          <small>{it.hint}</small>
                        </div>
                        {locked && <span className="dc-st verified">✓ Verified</span>}
                      </div>
                      {it.status === 'REJECTED' && it.note && (
                        <div className="dc-note">
                          <b>HR asked for this again:</b> {it.note}
                        </div>
                      )}
                      {!!it.files.length && (
                        <ul className="dc-files">
                          {it.files.map((f) => (
                            <li key={f.id}>
                              <span>{f.name}</span>
                              <small>{size(f.sizeBytes)}</small>
                              {!locked && (
                                <button type="button" aria-label={`Remove ${f.name}`} onClick={() => void remove(it, f.id)}>
                                  ×
                                </button>
                              )}
                            </li>
                          ))}
                        </ul>
                      )}
                      {uploading !== undefined && (
                        <div className="dc-progress" role="progressbar" aria-label={`Uploading to ${it.label}`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(uploading * 100)}>
                          <span style={{ width: `${Math.round(uploading * 100)}%` }} />
                        </div>
                      )}
                      {!locked && uploading === undefined && it.files.length < doc.limits.filesPerItem && (
                        <label className="dc-up">
                          <input type="file" multiple accept=".pdf,.jpg,.jpeg,.png" onChange={(e) => (void add(it, e.target.files), (e.target.value = ''))} />
                          <span>{it.status === 'REJECTED' ? 'Choose the corrected file' : it.files.length ? '+ Add another file' : 'Choose file'}</span>
                        </label>
                      )}
                      {fileError[it.key] && <div className="dc-err">{fileError[it.key]}</div>}
                    </div>
                  );
                })}
              </div>
            </section>

            <section className="cr-card jf-sec">
              <h2>Background verification referral</h2>
              <p className="cr-sub">Someone who can confirm your employment, such as a manager or HR contact at your current or last company. We will only contact them for background verification.</p>
              {doc.referral.status === 'REJECTED' && doc.referral.note && (
                <div className="dc-note" style={{ marginBottom: 14 }}>
                  <b>HR asked for this again:</b> {doc.referral.note}
                </div>
              )}
              {refLocked && <p className="cr-sub">✓ Verified by the HR team.</p>}
              <div className="form-grid hm-form">
                <Fg label="Contact person name" required>
                  <input value={ref.name} maxLength={120} disabled={refLocked} onChange={(e) => setField('name', e.target.value)} onBlur={() => void flush()} autoComplete="off" />
                </Fg>
                <Fg label="Designation" required>
                  <input value={ref.designation} maxLength={120} disabled={refLocked} onChange={(e) => setField('designation', e.target.value)} onBlur={() => void flush()} autoComplete="off" />
                </Fg>
                <Fg label="Contact number" required error={phoneError || undefined} hint={india ? 'e.g. +91 98765 43210' : 'e.g. +971 50 123 4567'}>
                  <input type="tel" value={ref.phone} maxLength={25} disabled={refLocked} onChange={(e) => setField('phone', e.target.value)} onBlur={() => void flush()} autoComplete="off" />
                </Fg>
              </div>
            </section>

            <section className="cr-card jf-sec jf-confirm">
              <h2>Send to HR</h2>
              <p className="cr-sub">{savedAt ? `Saved automatically at ${savedAt}. ` : ''}When you press send, our HR team will check your documents and email you the next step.</p>
              <button type="button" className="btn primary" style={{ marginTop: 8 }} disabled={busy || Object.keys(progress).length > 0} onClick={() => void submit()}>
                {busy ? 'Sending…' : 'Send my documents'}
              </button>
            </section>
          </>
        )}
      </div>
    </CareersFrame>
  );
}
