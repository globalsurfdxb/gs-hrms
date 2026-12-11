'use client';

import { useEffect, useState } from 'react';
import { Card, CardHeader, Button } from '@/components/ui/Card';
import { Badge } from '@/components/ui/Badge';
import { Drawer } from '@/components/ui/Drawer';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { fmtDate } from '@/components/hiring/HiringBits';
import { errorMessage } from '@/lib/api';
import { ROUND_OF } from '@/lib/candidatesApi';
import { FEEDBACK_STATE_LABEL, type FeedbackRequest, type FeedbackRequestDetail, type FeedbackRequestState, feedbackRequestsApi } from '@/lib/candidateFeedbackApi';
import type { StageMail } from '@/lib/mailApi';

/* Candidate feedback on a candidate's profile (Q28 F3; backend BR-HIR-060…064): the candidate's review of each interview
   their job asks about — not the interviewers' scorecard. One row per completed interview asked: status, the link's last
   day, opened / answered. Send a new link (until 30 days after the interview; the old link stops) and Stop asking need
   Interviews → Edit (viewer). The answers and remarks come only with full hiring access (the server leaves them out
   otherwise). A link is shown once, when it is made; only the server's hash of it is kept. */

const TONE: Record<FeedbackRequestState, 'pending' | 'expired' | 'active' | 'inactive'> = {
  WAITING: 'pending',
  EXPIRED: 'expired',
  ANSWERED: 'active',
  SKIPPED: 'inactive',
  CLOSED: 'inactive',
};

export const FeedbackStateBadge = ({ state }: { state: FeedbackRequestState }) => <Badge tone={TONE[state]}>{FEEDBACK_STATE_LABEL[state]}</Badge>;

/** A private link, shown only now: copy it, or let the feedback email carry it. */
export function FeedbackLinkOnce({ linkUrl, lastDay }: { linkUrl: string; lastDay: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="note-box" style={{ display: 'block' }}>
      <b>The candidate&apos;s feedback link.</b> It is shown only now and works until {fmtDate(lastDay)}: copy it if you need it. The feedback email carries it; if you skip that email, send the
      link yourself. A new link stops this one.
      <div style={{ display: 'flex', gap: 6, marginTop: 8 }}>
        <input readOnly value={linkUrl} aria-label="Candidate feedback link" onFocus={(e) => e.target.select()} style={{ flex: 1, minWidth: 0, fontSize: 12 }} />
        <Button size="sm" onClick={() => void navigator.clipboard?.writeText(linkUrl).then(() => setCopied(true))}>
          {copied ? 'Copied' : 'Copy'}
        </Button>
      </div>
    </div>
  );
}

export function ServerCandidateFeedback({
  candidateId,
  refresh,
  onMail,
  notify,
}: {
  candidateId: string;
  /** Changes when an interview was completed here, so the list is read again. */
  refresh?: number;
  /** The feedback email a new link made (a DRAFT opens Send / Edit / Skip). */
  onMail: (m: StageMail | null | undefined) => void;
  notify: (text: string, tone?: 'info' | 'warn') => void;
}) {
  const [items, setItems] = useState<FeedbackRequest[] | null>(null);
  const [loadError, setLoadError] = useState('');
  const [reload, setReload] = useState(0);
  const [link, setLink] = useState<{ id: string; linkUrl: string; lastDay: string } | null>(null);
  const [skipping, setSkipping] = useState<FeedbackRequest | null>(null);
  const [viewing, setViewing] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let live = true;
    feedbackRequestsApi
      .list({ candidateId })
      .then((r) => {
        if (!live) return;
        setItems(r.items);
        setLoadError('');
      })
      .catch((e) => live && setLoadError(errorMessage(e)));
    return () => {
      live = false;
    };
  }, [candidateId, refresh, reload]);

  const put = (r: FeedbackRequest) => setItems((list) => (list ? list.map((x) => (x.id === r.id ? r : x)) : list));

  const resend = async (r: FeedbackRequest) => {
    if (busy) return;
    setBusy(true);
    try {
      const after = await feedbackRequestsApi.resend(r.id);
      put(after);
      if (after.linkUrl && after.linkLastDay) setLink({ id: r.id, linkUrl: after.linkUrl, lastDay: after.linkLastDay });
      notify(`A new feedback link was made for the ${ROUND_OF[r.interview.round].toLowerCase()}. The old link no longer works.`);
      onMail(after.mail);
    } catch (e) {
      notify(errorMessage(e), 'warn');
      setReload((n) => n + 1);
    } finally {
      setBusy(false);
    }
  };

  const skip = async () => {
    const r = skipping;
    setSkipping(null);
    if (!r || busy) return;
    setBusy(true);
    try {
      put(await feedbackRequestsApi.skip(r.id));
      if (link?.id === r.id) setLink(null);
      notify('The candidate will not be asked for feedback on this interview. Their link no longer works.');
    } catch (e) {
      notify(errorMessage(e), 'warn');
      setReload((n) => n + 1);
    } finally {
      setBusy(false);
    }
  };

  // Nothing to show until a job asks this candidate for feedback.
  if (!loadError && (!items || !items.length)) return null;

  return (
    <Card>
      <CardHeader title="Candidate feedback" sub="How the interviews went for the candidate (their own view)" />
      {loadError && (
        <div className="note-box warn">
          The feedback could not be loaded: {loadError}{' '}
          <button type="button" className="lnk" onClick={() => setReload((n) => n + 1)}>
            Try again
          </button>
        </div>
      )}
      <div className="hm-appcards">
        {(items ?? []).map((r) => (
          <div key={r.id} className="hm-appcard">
            <div className="hm-appcard-top">
              <div>
                <b>
                  {ROUND_OF[r.interview.round]} · {fmtDate(r.interview.date)}
                </b>
                <div className="sb">
                  {r.job.code} · {r.job.title} · {r.form.name} (v{r.form.version})
                </div>
              </div>
              <FeedbackStateBadge state={r.state} />
            </div>
            <div className="hm-card-note">
              {r.state === 'WAITING' && r.linkLastDay && `The link works until ${fmtDate(r.linkLastDay)}. `}
              {r.state === 'EXPIRED' && 'The link has expired. '}
              {r.openedAt && !r.submittedAt && `Opened ${fmtDate(r.openedAt)}. `}
              {r.submittedAt && `Answered ${fmtDate(r.submittedAt)}. `}
              {r.skippedAt && `Stopped ${fmtDate(r.skippedAt)}${r.skippedBy ? ` by ${r.skippedBy.name}` : ''}. `}
              {r.resendCount > 0 && `New link sent ${r.resendCount}×.`}
            </div>
            {link?.id === r.id && r.status === 'OPEN' && <FeedbackLinkOnce linkUrl={link.linkUrl} lastDay={link.lastDay} />}
            {(r.viewer.canResend || r.viewer.canSkip || (r.viewer.canSeeAnswers && r.status === 'ANSWERED')) && (
              <div className="hm-card-act" style={{ marginTop: 10 }}>
                {r.viewer.canSeeAnswers && r.status === 'ANSWERED' && (
                  <button type="button" className="hm-mini" onClick={() => setViewing(r.id)}>
                    See answers
                  </button>
                )}
                {r.viewer.canResend && (
                  <button type="button" className="hm-mini" onClick={() => resend(r)} disabled={busy}>
                    Send a new link
                  </button>
                )}
                {r.viewer.canSkip && (
                  <button type="button" className="hm-mini" onClick={() => setSkipping(r)} disabled={busy}>
                    Stop asking
                  </button>
                )}
              </div>
            )}
          </div>
        ))}
      </div>

      <ConfirmDialog
        open={!!skipping}
        title="Stop asking for feedback?"
        message={`The candidate's link for the ${skipping ? ROUND_OF[skipping.interview.round].toLowerCase() : ''} stops working and a feedback email still waiting is not sent. This cannot be undone.`}
        confirmLabel="Stop asking"
        onCancel={() => setSkipping(null)}
        onConfirm={() => void skip()}
      />
      {viewing && <AnswersDrawer id={viewing} onClose={() => setViewing(null)} />}
    </Card>
  );
}

/** Full hiring access only: the candidate's answers against the questions of the version they were asked. */
function AnswersDrawer({ id, onClose }: { id: string; onClose: () => void }) {
  const [r, setR] = useState<FeedbackRequestDetail | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    let live = true;
    feedbackRequestsApi
      .get(id)
      .then((x) => live && setR(x))
      .catch((e) => live && setError(errorMessage(e)));
    return () => {
      live = false;
    };
  }, [id]);

  const picked = new Map((r?.answers ?? []).map((a) => [a.questionId, new Set(a.choiceIds)]));
  return (
    <Drawer
      open
      onClose={onClose}
      title="Candidate feedback"
      description={r ? `${ROUND_OF[r.interview.round]} on ${fmtDate(r.interview.date)} · ${r.form.name} (v${r.form.version})${r.submittedAt ? ` · answered ${fmtDate(r.submittedAt)}` : ''}` : 'Loading…'}
      footer={
        <Button variant="ghost" onClick={onClose}>
          Close
        </Button>
      }
    >
      {error && <div className="tx-err">{error}</div>}
      {r && (
        <div className="cf-answers">
          <ol className="cf-older-list">
            {r.questions.map((q) => {
              const mine = picked.get(q.id);
              return (
                <li key={q.id}>
                  <b>{q.text}</b>
                  <div className="tx-s">{mine?.size ? q.choices.filter((c) => mine.has(c.id)).map((c) => c.text).join(' · ') : <span className="faint">Not answered</span>}</div>
                </li>
              );
            })}
          </ol>
          <div className="fg full">
            <label>{r.remarksBox.label}</label>
            {r.remarksCleared ? (
              <p className="tx-s faint">Removed after 12 months, as the retention rules require.</p>
            ) : r.remarks ? (
              <p className="cf-remarks-text">{r.remarks}</p>
            ) : (
              <p className="tx-s faint">Nothing written.</p>
            )}
          </div>
        </div>
      )}
    </Drawer>
  );
}
