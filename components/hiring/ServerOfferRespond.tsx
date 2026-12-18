'use client';

import { useEffect, useState } from 'react';
import { CareersFrame } from '@/components/hiring/Careers';
import { PagedLetter } from '@/components/hiring/PagedLetter';
import { SignatureInput, type Signature } from '@/components/hiring/SignatureInput';
import { ApiError, saveBlob } from '@/lib/api';
import { ENTITY_NAME } from '@/lib/org';
import { type OfferLink, publicOfferApi } from '@/lib/publicOfferApi';

/* The candidate's offer page from the backend (local development), reached from the emailed link. No sign-in: the
   link token is the key, sent in a header (lib/publicOfferApi.ts). OPEN: read the letter, download it (that unlocks the
   answer, BR-HIR-014), then accept with the typed name, a drawn signature and the agreement, or decline with a reason.
   EXPIRED, ACCEPTED and DECLINED show the outcome; after accepting, the signed copy can be downloaded until the
   joining date (BR-HIR-034). Every invalid link shows the same message, as the server answers the same 404. */

const long = (iso: string) => new Date(`${iso.slice(0, 10)}T00:00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });
const daysUntil = (iso: string) => Math.round((new Date(`${iso.slice(0, 10)}T00:00:00`).getTime() - new Date(new Date().toDateString()).getTime()) / 86_400_000);
const COUNTRY = { UAE: 'UAE', INDIA: 'India' } as const;

/** What the candidate reads for an error: the server's message, except where it should not say more. */
const say = (e: unknown) => {
  if (!(e instanceof ApiError)) return 'Something went wrong. Please try again.';
  if (e.status === 429) return 'Too many attempts from this connection. Please wait a few minutes and try again.';
  if (e.status >= 500 || e.status === 0) return e.status === 0 ? e.message : 'The server could not do that just now. Please try again in a moment.';
  return e.message;
};

export function ServerOfferRespond({ token }: { token: string }) {
  const [offer, setOffer] = useState<OfferLink | null>(null);
  const [problem, setProblem] = useState<'invalid' | 'error' | null>(null);
  const [loadError, setLoadError] = useState('');
  const [reload, setReload] = useState(0);
  const [busy, setBusy] = useState(false);
  const [mode, setMode] = useState<'accept' | 'decline' | null>(null);
  const [name, setName] = useState('');
  const [agree, setAgree] = useState(false);
  const [reason, setReason] = useState('');
  const [signature, setSignature] = useState<Signature | null>(null);
  const [error, setError] = useState('');
  const [nameError, setNameError] = useState('');

  useEffect(() => {
    let live = true;
    publicOfferApi
      .get(token)
      .then((o) => {
        if (!live) return;
        setOffer(o);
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

  const foot = `${ENTITY_NAME} · This page is private to you. Please do not forward the link.`;
  const plain = (children: React.ReactNode) => (
    <CareersFrame landing minimal title="Your offer" foot={foot}>
      <div className="cr2-wrap of2-center">{children}</div>
    </CareersFrame>
  );

  /** A refused action: an offer that changed meanwhile (expired, answered, withdrawn) is loaded again. */
  const failed = (e: unknown) => {
    setError(say(e));
    if (e instanceof ApiError && (e.status === 404 || (e.status === 409 && e.code !== 'offer_link.download_first'))) setReload((n) => n + 1);
  };

  const download = async (signed: boolean) => {
    if (!offer || busy) return;
    setBusy(true);
    setError('');
    try {
      const blob = await publicOfferApi.pdf(token);
      saveBlob(blob, `${signed ? 'Signed offer letter' : 'Offer letter'} ${offer.code}.pdf`);
      if (!signed && !offer.downloaded) setOffer({ ...offer, downloaded: true });
    } catch (e) {
      failed(e);
    } finally {
      setBusy(false);
    }
  };

  const answer = async (call: () => Promise<OfferLink>) => {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      setOffer(await call());
      setMode(null);
    } catch (e) {
      if (e instanceof ApiError && e.code === 'offer_link.name_mismatch') setNameError(e.message);
      failed(e);
    } finally {
      setBusy(false);
    }
  };

  if (problem === 'invalid') {
    return plain(
      <div className="cr2-empty">
        <h3>This offer link is not valid</h3>
        <p>The link may have been withdrawn or mistyped. Please contact the HR team at {ENTITY_NAME}, who can send you a new one.</p>
      </div>,
    );
  }
  if (problem === 'error') {
    return plain(
      <div className="cr2-empty">
        <h3>Your offer could not be opened</h3>
        <p>{loadError}</p>
        <button type="button" className="cr2-btn primary" onClick={() => setReload((n) => n + 1)}>
          Try again
        </button>
      </div>,
    );
  }
  if (!offer) return <CareersFrame landing minimal title="Your offer" foot={foot}>{null}</CareersFrame>;

  if (offer.state === 'ACCEPTED' || offer.state === 'DECLINED') {
    const yes = offer.state === 'ACCEPTED';
    const copy = yes && offer.signedCopyUntil && daysUntil(offer.signedCopyUntil) >= 0;
    return plain(
      <div className="of2-done">
        <div className={`of2-done-ic ${yes ? 'yes' : 'no'}`} aria-hidden>
          {yes ? '✓' : '–'}
        </div>
        <h1>{yes ? `Welcome aboard, ${offer.firstName}` : 'You have declined the offer'}</h1>
        <p>
          {yes
            ? `Thank you for accepting. Your acceptance${offer.signedName ? `, signed by ${offer.signedName},` : ''} was recorded${offer.respondedAt ? ` on ${long(offer.respondedAt)}` : ''}. Our HR team will contact you about the joining formalities for ${long(offer.joiningDate)}.`
            : `We are sorry it is not the right moment, ${offer.firstName}. Your reply was recorded${offer.respondedAt ? ` on ${long(offer.respondedAt)}` : ''}, and we wish you every success.`}
        </p>
        {copy ? (
          <>
            <button type="button" className="cr2-btn primary" disabled={busy} onClick={() => void download(true)}>
              {busy ? 'Preparing your PDF…' : 'Download your signed copy (PDF)'}
            </button>
            <p className="of-once">You can download it from this link until {long(offer.signedCopyUntil!)}. Please save a copy.</p>
          </>
        ) : (
          <p className="of-once">This link is now closed. If you need a copy of your letter, please ask the HR team and mention {offer.code}.</p>
        )}
        {error && (
          <div className="of-err" role="alert">
            {error}
          </div>
        )}
      </div>,
    );
  }

  if (offer.state === 'EXPIRED' || !offer.letterHtml) {
    return plain(
      <div className="cr2-empty">
        <h3>This offer has expired</h3>
        <p>
          The offer was valid until {long(offer.expiryDate)}. If you are still interested, please contact the HR team at {offer.company} and mention {offer.code}; they can arrange a fresh offer.
        </p>
      </div>,
    );
  }

  const downloaded = offer.downloaded;
  const daysLeft = daysUntil(offer.expiryDate);
  const place = `${offer.location.city}, ${COUNTRY[offer.location.country]}`;
  const steps = [
    { t: 'Read your letter', d: 'Scroll through every page.', done: true },
    { t: 'Download your copy', d: 'Keep the terms in hand.', done: downloaded },
    { t: 'Sign and respond', d: 'Accept with your signature, or decline.', done: false },
  ];
  const current = downloaded ? 2 : 1;

  return (
    <CareersFrame
      landing
      minimal
      title="Your offer"
      foot={foot}
      hero={
        <section className="cr3-hero" style={{ ['--a' as string]: '#28469a' }}>
          <div className="cr2-blob b1" aria-hidden />
          <div className="cr2-wrap">
            <div className="cr3-badges">
              <span className="cr2-co">{offer.company}</span>
              <span className="cr3-dept">
                <i /> Offer of employment
              </span>
            </div>
            <h1 style={{ marginTop: 14 }}>Your offer, {offer.firstName}</h1>
            <p className="cr3-sub">
              {offer.job.title} · {offer.job.department} · {place}
              {daysLeft >= 0 && daysLeft <= 7 && <b className="cr3-urgent"> · {daysLeft === 0 ? 'valid until today' : `${daysLeft} day${daysLeft === 1 ? '' : 's'} left to respond`}</b>}
            </p>
          </div>
        </section>
      }
    >
      <div className="cr2-wrap cr3-facts" style={{ ['--a' as string]: '#28469a' }}>
        <Fact label="Role" value={offer.job.title} d="M3 7h18v13H3zM9 7V5a2 2 0 0 1 2-2h2a2 2 0 0 1 2 2v2M3 13h18" />
        <Fact label="Location" value={place} d="M12 21s-7-6.2-7-11a7 7 0 0 1 14 0c0 4.8-7 11-7 11Z" extra="M12 12.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5Z" />
        <Fact label="Joining date" value={long(offer.joiningDate)} d="M8 2v4M16 2v4M3 10h18M5 5h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2Z" />
        <Fact label="Respond by" value={long(offer.expiryDate)} d="M12 8v5l3 2M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18Z" />
      </div>

      <div className="cr2-wrap cr3-layout">
        <div className="cr3-main">
          <section className="of2-letter" id="letter">
            <header>
              <div>
                <h2>Your offer letter</h2>
                <p>Read it in full, then download your copy to unlock your answer.</p>
              </div>
              <button type="button" className="cr2-btn primary" disabled={busy} onClick={() => void download(false)}>
                {busy && !mode ? 'Preparing your PDF…' : downloaded ? '✓ Download again' : 'Download (PDF)'}
              </button>
            </header>
            {!downloaded && error && (
              <div className="of-err" role="alert" style={{ padding: '0 24px 12px' }}>
                {error}
              </div>
            )}
            <div className="of2-stage">
              <PagedLetter fit html={offer.letterHtml} title={`Offer letter ${offer.code}`} location={offer.location.city} />
            </div>
          </section>

          <section className={`of2-answer ${downloaded ? '' : 'locked'}`} id="answer">
            <h2>Your answer</h2>
            {!downloaded ? (
              <div className="of2-lock">
                <span aria-hidden>🔒</span>
                <p>Download the letter above first. Your answer unlocks as soon as you have your copy, so you always have the terms in hand.</p>
              </div>
            ) : (
              <>
                <div className="of-choice" role="group" aria-label="Your answer">
                  <button
                    type="button"
                    className={`of-pick yes ${mode === 'accept' ? 'on' : ''}`}
                    onClick={() => {
                      setMode('accept');
                      setError('');
                    }}
                  >
                    <b>I accept this offer</b>
                    <small>Sign and confirm</small>
                  </button>
                  <button
                    type="button"
                    className={`of-pick no ${mode === 'decline' ? 'on' : ''}`}
                    onClick={() => {
                      setMode('decline');
                      setError('');
                    }}
                  >
                    <b>I decline this offer</b>
                    <small>Tell us why</small>
                  </button>
                </div>

                {mode === 'accept' && (
                  <form
                    className="of-form"
                    onSubmit={(e) => {
                      e.preventDefault();
                      const typed = name.replace(/\s+/g, ' ').trim();
                      if (typed.split(' ').length < 2) {
                        setNameError('Type your first and last name, as on the letter.');
                        return setError('Type your first and last name, as on the letter.');
                      }
                      if (!signature) return setError('Please add your signature.');
                      if (!agree) return setError('Please tick the box to confirm you have read the letter.');
                      void answer(() =>
                        publicOfferApi.accept(token, { name: typed, signature: signature.png, signatureMethod: signature.method, agree }),
                      );
                    }}
                  >
                    <label>
                      Your full name
                      <input
                        value={name}
                        maxLength={200}
                        onChange={(e) => {
                          setName(e.target.value);
                          setNameError('');
                        }}
                        autoComplete="name"
                        aria-invalid={!!nameError}
                        style={nameError ? { borderColor: '#b3281d' } : undefined}
                      />
                      <small className={nameError ? 'of-name-bad' : 'of-name-hint'}>{nameError || 'As it appears on your offer letter.'}</small>
                    </label>
                    <div>
                      <div className="of-lbl">Your signature</div>
                      <SignatureInput name={name} onChange={setSignature} />
                    </div>
                    <label className="of-check">
                      <input type="checkbox" checked={agree} onChange={(e) => setAgree(e.target.checked)} />
                      <span>I have read the offer letter and accept the position and terms in it, with a joining date of {long(offer.joiningDate)}.</span>
                    </label>
                    {error && (
                      <div className="of-err" role="alert">
                        {error}
                      </div>
                    )}
                    <button type="submit" className="cr2-btn primary of2-submit" disabled={busy}>
                      {busy ? 'Recording your answer…' : 'Sign and accept the offer'}
                    </button>
                  </form>
                )}

                {mode === 'decline' && (
                  <form
                    className="of-form"
                    onSubmit={(e) => {
                      e.preventDefault();
                      if (!reason.trim()) return setError('Tell us briefly why you are declining.');
                      if (!window.confirm('Decline this offer? You cannot change your answer on this link afterwards.')) return;
                      void answer(() => publicOfferApi.decline(token, reason.trim()));
                    }}
                  >
                    <label>
                      Reason for declining
                      <textarea rows={3} maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="For example, I accepted another offer" />
                    </label>
                    {error && (
                      <div className="of-err" role="alert">
                        {error}
                      </div>
                    )}
                    <button type="submit" className="btn danger of2-submit" disabled={busy}>
                      {busy ? 'Recording your answer…' : 'Confirm decline'}
                    </button>
                  </form>
                )}
              </>
            )}
          </section>
        </div>

        <aside className="cr3-aside of2-aside" aria-label="Progress">
          <div className="cr3-card">
            <h3>Where you are</h3>
            <ol className="of2-steps">
              {steps.map((st, i) => (
                <li key={st.t} className={st.done ? 'done' : i === current ? 'now' : ''}>
                  <span>{st.done ? '✓' : i + 1}</span>
                  <div>
                    <b>{st.t}</b>
                    <small>{st.d}</small>
                  </div>
                </li>
              ))}
            </ol>
          </div>
          <div className="cr3-card">
            <h3>Key dates</h3>
            <dl className="cr3-keyd">
              <div>
                <dt>Respond by</dt>
                <dd>{long(offer.expiryDate)}</dd>
              </div>
              <div>
                <dt>Joining</dt>
                <dd>{long(offer.joiningDate)}</dd>
              </div>
              <div>
                <dt>Probation</dt>
                <dd>{offer.probationMonths ? `${offer.probationMonths} months` : 'None'}</dd>
              </div>
            </dl>
          </div>
          <div className="cr3-card cr3-help">
            <h3>Questions about the offer?</h3>
            <p>Reply to the email that brought you this link and mention {offer.code}.</p>
          </div>
        </aside>
      </div>

      {/* Leads to the answer; once a choice is open it would only cover the form (and the signature pad). */}
      {!mode && (
        <div className="cr3-bar">
          <span>
            <b>{downloaded ? 'Ready to answer' : 'Your offer letter'}</b>
            <small>{downloaded ? 'Sign to accept, or decline' : 'Download it to unlock your answer'}</small>
          </span>
          {downloaded ? (
            <a href="#answer" className="cr2-btn primary">
              Answer
            </a>
          ) : (
            <button type="button" className="cr2-btn primary" disabled={busy} onClick={() => void download(false)}>
              Download
            </button>
          )}
        </div>
      )}
    </CareersFrame>
  );
}

function Fact({ label, value, d, extra }: { label: string; value: string; d: string; extra?: string }) {
  return (
    <div className="cr3-fact">
      <span>
        <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
          <path d={d} />
          {extra && <path d={extra} />}
        </svg>
      </span>
      <div>
        <small>{label}</small>
        <b>{value}</b>
      </div>
    </div>
  );
}
