'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { Fg, TEXTAREA_STYLE } from '@/components/hiring/HiringBits';
import { ApiError, errorMessage } from '@/lib/api';
import { CAREERS_CV_MAX_BYTES, CAREERS_CV_TYPES, CAREERS_MESSAGE_MAX, type CareersJob, TURNSTILE_SITE_KEY, careersApi } from '@/lib/careersApi';
import { EMAIL_RE } from '@/lib/options';
import { CAREERS_PRIVACY_PATH } from '@/lib/careersPrivacy';

/* The careers page's apply form, sent to the backend (Q29 F2, BR-HIR-068). Shown only while the job page says
   applyOpen and a Turnstile site key is set (ServerCareersJob decides). What the person sends waits in HR's careers
   inbox; it is not a candidate until HR accepts it. The answer is always the same "Thank you" — never whether they
   applied before. The CV is checked for viruses before anyone can open it while the backend has a scanner; until the
   move to Azure it may be taken unscanned (accepted risk, 2026-12-15), and the privacy notice says no more than that.

   The consent wording goes with the privacy notice and CAREERS_CONSENT_VERSION (lib/careersPrivacy.ts): change them
   together. */

interface Turnstile {
  render: (el: HTMLElement, opts: Record<string, unknown>) => string;
  reset: (id: string) => void;
  remove: (id: string) => void;
}
declare global {
  interface Window {
    turnstile?: Turnstile;
  }
}

const TURNSTILE_SRC = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
let turnstileLoading: Promise<Turnstile> | null = null;

/** Loads Cloudflare's Turnstile script once per page. */
function loadTurnstile(): Promise<Turnstile> {
  if (window.turnstile) return Promise.resolve(window.turnstile);
  turnstileLoading ??= new Promise<Turnstile>((resolve, reject) => {
    const s = document.createElement('script');
    s.src = TURNSTILE_SRC;
    s.async = true;
    s.onload = () => (window.turnstile ? resolve(window.turnstile) : reject(new Error('turnstile')));
    s.onerror = () => {
      turnstileLoading = null;
      reject(new Error('turnstile'));
    };
    document.head.appendChild(s);
  });
  return turnstileLoading;
}

/** The bot check. `onToken('')` when it expires or fails; `resetKey` changes → a new check (a token is used once). */
function TurnstileBox({ onToken, resetKey }: { onToken: (t: string) => void; resetKey: number }) {
  const box = useRef<HTMLDivElement>(null);
  const widget = useRef<string | null>(null);
  const [failed, setFailed] = useState(false);
  const latest = useRef(onToken);
  useEffect(() => {
    latest.current = onToken;
  }, [onToken]);

  useEffect(() => {
    let live = true;
    loadTurnstile()
      .then((t) => {
        if (!live || !box.current) return;
        widget.current = t.render(box.current, {
          sitekey: TURNSTILE_SITE_KEY,
          action: 'careers-apply',
          callback: (token: string) => latest.current(token),
          'expired-callback': () => latest.current(''),
          'error-callback': () => latest.current(''),
        });
      })
      .catch(() => live && setFailed(true));
    return () => {
      live = false;
      if (widget.current) window.turnstile?.remove(widget.current);
      widget.current = null;
    };
  }, []);

  useEffect(() => {
    if (resetKey && widget.current) {
      latest.current('');
      window.turnstile?.reset(widget.current);
    }
  }, [resetKey]);

  return (
    <div className="ap-bot">
      <div ref={box} />
      {failed && <div className="tx-err">The security check could not load. Turn off any blocker for this page and reload it.</div>}
    </div>
  );
}

const extOf = (name: string) => (name.match(/\.[^.]+$/)?.[0] ?? '').toLowerCase();

export function ServerApplyForm({ job, src }: { job: CareersJob; src: string | null }) {
  const [v, setV] = useState({ name: '', email: '', phone: '', city: '', years: '', notice: '', message: '', consent: false });
  const [cv, setCv] = useState<File | null>(null);
  const [token, setToken] = useState('');
  const [resetKey, setResetKey] = useState(0);
  const [attempted, setAttempted] = useState(false);
  const [error, setError] = useState('');
  const [closed, setClosed] = useState(false);
  const [sending, setSending] = useState(false);
  const [done, setDone] = useState(false);
  const set = <K extends keyof typeof v>(k: K, val: (typeof v)[K]) => setV((p) => ({ ...p, [k]: val }));
  const onToken = useCallback((t: string) => setToken(t), []);

  const errors: Record<string, string> = {};
  const name = v.name.trim();
  if (name.length < 2) errors.name = 'Please enter your full name.';
  if (!v.email.trim()) errors.email = 'Please enter your email.';
  else if (!EMAIL_RE.test(v.email.trim())) errors.email = 'That does not look like an email address.';
  const digits = v.phone.replace(/\D/g, '').length;
  if (!v.phone.trim()) errors.phone = 'Please enter your phone number.';
  else if (digits < 7 || digits > 15) errors.phone = 'Enter a phone number with its country code (7 to 15 digits).';
  const years = Number(v.years);
  if (v.years === '' || !(years >= 0 && years <= 60) || Math.round(years * 10) !== years * 10) errors.years = 'Enter your total experience in years (0 to 60, e.g. 4.5).';
  const notice = Number(v.notice);
  if (v.notice === '' || !Number.isInteger(notice) || notice < 0 || notice > 365) errors.notice = 'Enter your notice period in days (0 to 365; 0 if you can start now).';
  if (v.message.length > CAREERS_MESSAGE_MAX) errors.message = `Please keep it to ${CAREERS_MESSAGE_MAX.toLocaleString('en-GB')} characters.`;
  if (!cv) errors.cv = 'Please attach your CV.';
  else if (!CAREERS_CV_TYPES.includes(extOf(cv.name))) errors.cv = 'The CV must be a PDF or a Word (.docx) file.';
  else if (cv.size > CAREERS_CV_MAX_BYTES) errors.cv = 'The CV must be 5 MB or smaller.';
  if (!v.consent) errors.consent = 'Please confirm you agree to us storing your details.';
  const shown = (k: string) => (attempted ? errors[k] : undefined);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setAttempted(true);
    setError('');
    if (Object.keys(errors).length || !cv) return;
    if (!token) return setError('Please complete the security check above the button.');
    setSending(true);
    try {
      await careersApi.apply(
        job.code,
        { name, email: v.email.trim(), phone: v.phone.trim(), currentCity: v.city.trim(), experienceYears: years, noticeDays: notice, message: v.message.trim() },
        cv,
        token,
        src,
      );
      setDone(true);
      window.scrollTo({ top: document.getElementById('apply')?.offsetTop ?? 0, behavior: 'smooth' });
    } catch (err) {
      // A token works once: every failure needs a new check.
      setResetKey((k) => k + 1);
      if (err instanceof ApiError && err.code === 'careers.apply_closed') setClosed(true);
      else if (err instanceof ApiError && err.code === 'careers.job_not_found') setError('This role is no longer accepting applications.');
      else if (err instanceof ApiError && err.code === 'careers.bot_check_failed') setError('The security check did not pass. Please try it again.');
      else if (err instanceof ApiError && err.code === 'careers.consent_outdated') setError('Our privacy notice has changed. Please reload the page and read it again before applying.');
      else if (err instanceof ApiError && err.status === 429) setError('Too many attempts from your connection. Please wait a minute and try again.');
      else setError(errorMessage(err));
    } finally {
      setSending(false);
    }
  };

  if (done)
    return (
      <div className="cr-card cr-done">
        <div className="cr-done-ic">✓</div>
        <h2>Thank you, {name.split(/\s+/)[0]}</h2>
        <p>
          We received your application for <b>{job.title}</b>. Our hiring team reviews every application and will contact you at {v.email.trim()} if your profile is a fit.
        </p>
        <Link href="/careers" className="btn ghost">
          See other openings
        </Link>
      </div>
    );

  if (closed)
    return (
      <div className="cr2-empty">
        <h3>Online applications are paused</h3>
        <p>Please email your CV to hr@globalsurf.ae with {job.code} in the subject.</p>
      </div>
    );

  return (
    <form className="cr-card cr-apply" onSubmit={submit} noValidate>
      <div className="ap-head">
        <h2>Apply for this role</h2>
        <p>It takes about three minutes. Fields marked * are required.</p>
      </div>
      {error && (
        <div className="tx-err" role="alert" style={{ marginBottom: 12 }}>
          {error}
        </div>
      )}

      <div className="ap-group">
        <h3>
          <span>1</span> About you
        </h3>
        <div className="form-grid hm-form">
          <Fg label="Full name" required error={shown('name')}>
            <input value={v.name} maxLength={120} onChange={(e) => set('name', e.target.value)} autoComplete="name" />
          </Fg>
          <Fg label="Email" required error={shown('email')}>
            <input type="email" value={v.email} maxLength={254} onChange={(e) => set('email', e.target.value)} autoComplete="email" />
          </Fg>
          <Fg label="Phone" required error={shown('phone')} hint="Include the country code.">
            <input type="tel" value={v.phone} maxLength={30} onChange={(e) => set('phone', e.target.value)} placeholder="+971 50 123 4567" autoComplete="tel" />
          </Fg>
          <Fg label="Current city">
            <input value={v.city} maxLength={120} onChange={(e) => set('city', e.target.value)} autoComplete="address-level2" />
          </Fg>
        </div>
      </div>

      <div className="ap-group">
        <h3>
          <span>2</span> Your experience
        </h3>
        <div className="form-grid hm-form">
          <Fg label="Total experience (years)" required error={shown('years')}>
            <input type="number" min={0} max={60} step="0.5" inputMode="decimal" value={v.years} onChange={(e) => set('years', e.target.value)} />
          </Fg>
          <Fg label="Notice period (days)" required error={shown('notice')} hint="0 if you can start now.">
            <input type="number" min={0} max={365} step="1" inputMode="numeric" value={v.notice} onChange={(e) => set('notice', e.target.value)} />
          </Fg>
        </div>
      </div>

      <div className="ap-group">
        <h3>
          <span>3</span> CV and anything else
        </h3>
        <div className="form-grid hm-form">
          <Fg label="CV" required error={shown('cv')} full>
            <label className={`ap-drop ${cv ? 'has' : ''}`}>
              <input type="file" accept=".pdf,.docx,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document" onChange={(e) => setCv(e.target.files?.[0] ?? null)} />
              <span className="ap-drop-ic" aria-hidden>
                {cv ? '✓' : '↑'}
              </span>
              <span className="ap-drop-tx">
                <b>{cv?.name || 'Choose your CV'}</b>
                <small>{cv ? 'Click to choose a different file' : 'PDF or Word (.docx), up to 5 MB'}</small>
              </span>
            </label>
          </Fg>
          <Fg label="Anything you would like us to know" full error={shown('message')} hint={`${v.message.length} / ${CAREERS_MESSAGE_MAX.toLocaleString('en-GB')}`}>
            <textarea rows={3} value={v.message} onChange={(e) => set('message', e.target.value)} style={TEXTAREA_STYLE} />
          </Fg>
        </div>
      </div>

      <div className="ap-consent">
        <label className="hm-check">
          <input type="checkbox" checked={v.consent} onChange={(e) => set('consent', e.target.checked)} />
          <span>
            I have read the{' '}
            <a href={CAREERS_PRIVACY_PATH} target="_blank" rel="noopener noreferrer">
              privacy notice
            </a>{' '}
            and agree that the Global Surf company hiring for this job may store and use the details and CV I send here to consider me for this job. I understand that if my application is
            not taken forward, it is deleted within the periods the notice sets out, and that I can ask for my details to be deleted at any time.
          </span>
        </label>
        {shown('consent') && <div className="tx-err">{shown('consent')}</div>}
      </div>
      <TurnstileBox onToken={onToken} resetKey={resetKey} />
      <button type="submit" className="btn primary ap-submit" disabled={sending}>
        {sending ? 'Sending…' : 'Submit application'}
      </button>
    </form>
  );
}
