'use client';

import { useEffect, useState } from 'react';
import { CareersFrame } from '@/components/hiring/Careers';
import { FeedbackQuestions, checkPicks, type FeedbackPicks } from '@/components/hiring/FeedbackQuestions';
import { ApiError } from '@/lib/api';
import { ENTITY_NAME } from '@/lib/org';
import { type FeedbackLink, publicFeedbackApi } from '@/lib/publicFeedbackApi';

/* The candidate's interview feedback page from the backend (Q28 F3, BR-HIR-061/062), reached from the emailed link. No
   sign-in: the link token is the key, sent in a header (lib/publicFeedbackApi.ts). The candidate answers once; the server
   checks everything again and its messages are shown on the questions. Every invalid link shows the same message, as
   the server answers the same 404 — also once answered, skipped, expired or replaced. Only the company, job, round and
   date are shown: nothing about the panel or the candidate's application. */

const TITLE = 'Your interview feedback';
const long = (iso: string) => new Date(`${iso.slice(0, 10)}T00:00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });

/** What the candidate reads for an error: the server's message, except where it should not say more. */
const say = (e: unknown) => {
  if (!(e instanceof ApiError)) return 'Something went wrong. Please try again.';
  if (e.status === 429) return 'Too many attempts from this connection. Please wait a minute and try again.';
  if (e.status >= 500 || e.status === 0) return e.status === 0 ? e.message : 'The server could not do that just now. Please try again in a moment.';
  return e.message;
};

/** The server's problem codes for a question (BR-HIR-062), as the candidate reads them. */
const PROBLEM: Record<string, string> = {
  required: 'Please answer this question.',
  one_choice: 'Choose one answer.',
  too_few: 'Choose more answers.',
  too_many: 'Choose fewer answers.',
  unknown_choice: 'Choose from the answers shown.',
  unknown_question: 'This question is not on the form.',
  answered_twice: 'Answer each question once.',
};

export function ServerFeedbackLink({ token }: { token: string }) {
  const [form, setForm] = useState<FeedbackLink | null>(null);
  const [problem, setProblem] = useState<'invalid' | 'error' | null>(null);
  const [loadError, setLoadError] = useState('');
  const [reload, setReload] = useState(0);
  const [done, setDone] = useState(false);

  useEffect(() => {
    let live = true;
    publicFeedbackApi
      .get(token)
      .then((f) => {
        if (!live) return;
        setForm(f);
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

  const foot = `${form?.company ?? ENTITY_NAME} · This page is private to you. Please do not forward the link.`;
  const plain = (children: React.ReactNode) => (
    <CareersFrame minimal title={TITLE} foot={foot}>
      {children}
    </CareersFrame>
  );

  if (done)
    return plain(
      <div className="cr-card cr-done">
        <div className="cr-done-ic" aria-hidden>
          ✓
        </div>
        <h2>Thank you for your feedback</h2>
        <p>It helps us make interviews at {form?.company ?? ENTITY_NAME} better for everyone. There is nothing more to do; you can close this page.</p>
      </div>,
    );
  if (problem === 'invalid')
    return plain(
      <div className="cr-card cr-empty">
        <h2>This link is no longer active</h2>
        <p>It may have been answered already, replaced by a newer link, or expired. Thank you for your time; if you would still like to share your feedback, please reply to the email you received.</p>
      </div>,
    );
  if (problem === 'error')
    return plain(
      <div className="cr-card cr-empty">
        <h2>We could not open the form</h2>
        <p>{loadError}</p>
        <button type="button" className="btn primary" onClick={() => setReload((n) => n + 1)}>
          Try again
        </button>
      </div>,
    );
  if (!form) return plain(null);

  return <FeedbackForm token={token} form={form} foot={foot} onDone={() => setDone(true)} onGone={() => setProblem('invalid')} />;
}

function FeedbackForm({ token, form, foot, onDone, onGone }: { token: string; form: FeedbackLink; foot: string; onDone: () => void; onGone: () => void }) {
  const [picks, setPicks] = useState<FeedbackPicks>({});
  const [remarks, setRemarks] = useState('');
  const [attempted, setAttempted] = useState(false);
  const [serverErrors, setServerErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const errors = { ...(attempted ? checkPicks(form.questions, picks) : {}), ...serverErrors };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setAttempted(true);
    setError('');
    if (Object.keys(checkPicks(form.questions, picks)).length) {
      setError('Some answers need another look. They are marked below.');
      document.querySelector('.cf-q[aria-invalid="true"]')?.scrollIntoView({ block: 'center', behavior: 'smooth' });
      return;
    }
    if (busy) return;
    setBusy(true);
    try {
      await publicFeedbackApi.submit(token, {
        answers: form.questions.filter((q) => (picks[q.id] ?? []).length).map((q) => ({ questionId: q.id, choiceIds: picks[q.id] })),
        remarks: remarks.trim() || null,
      });
      onDone();
    } catch (x) {
      if (x instanceof ApiError && x.status === 404) return onGone();
      if (x instanceof ApiError && Array.isArray(x.details?.questions)) {
        const list = x.details.questions as { questionId: string; problem: string }[];
        setServerErrors(Object.fromEntries(list.map((p) => [p.questionId, PROBLEM[p.problem] ?? 'Please check this answer.'])));
      }
      setError(say(x));
      setBusy(false);
    }
  };

  return (
    <CareersFrame
      wide
      minimal
      title={TITLE}
      foot={foot}
      hero={
        <section className="jh">
          <span className="cr2-blob b1" aria-hidden />
          <span className="cr2-blob b2" aria-hidden />
          <div className="jh-in">
            <div className="jh-copy">
              <span className="cr2-pill">
                <i /> {form.roundLabel} · {form.jobTitle}
              </span>
              <h1>
                How was your <em>interview</em>?
              </h1>
              <p>A few quick questions about your interview with {form.company}. Your answers help us improve how we interview; they do not affect your application.</p>
            </div>
            <dl className="jh-facts">
              <div>
                <dt>Role</dt>
                <dd>{form.jobTitle}</dd>
              </div>
              <div>
                <dt>Interview</dt>
                <dd>{long(form.interviewDate)}</dd>
              </div>
              <div>
                <dt>Please answer by</dt>
                <dd>{long(form.lastDay)}</dd>
              </div>
            </dl>
          </div>
        </section>
      }
    >
      <form className="jf" onSubmit={submit} noValidate>
        {error && (
          <div className="tx-err" role="alert">
            {error}
          </div>
        )}
        <section className="cr-card jf-sec">
          <FeedbackQuestions
            questions={form.questions}
            picks={picks}
            onPick={(id, choiceIds) => {
              setPicks((p) => ({ ...p, [id]: choiceIds }));
              setServerErrors((s) => {
                const next = { ...s };
                delete next[id];
                return next;
              });
            }}
            remarksLabel={form.remarks.label}
            remarksMax={form.remarks.maxLength}
            remarks={remarks}
            onRemarks={setRemarks}
            errors={errors}
            disabled={busy}
          />
        </section>
        <section className="cr-card jf-sec jf-confirm">
          <p className="cr-sub">You can send your answers once. Questions marked * need an answer.</p>
          <button type="submit" className="btn primary" style={{ marginTop: 8 }} disabled={busy}>
            {busy ? 'Sending…' : 'Send my feedback'}
          </button>
        </section>
      </form>
    </CareersFrame>
  );
}
