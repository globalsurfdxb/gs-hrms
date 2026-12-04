'use client';

import { useState } from 'react';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { TEXTAREA_STYLE } from '@/components/hiring/HiringBits';
import { errorMessage } from '@/lib/api';
import { BACK_OUT_REASONS, type ServerOffer, type ServerOfferDetail, offersApi } from '@/lib/offersApi';

/* The Offers page's answer dialogs, from the backend (local development). HR records the candidate's answer on a SENT
   offer when it came by phone or email (POST /offers/:id/response, BR-HIR-013/028): accepting hires the candidate and
   fills a position, declining withdraws them. "Candidate backed out" closes an accepted offer that has no employee yet
   (POST /offers/:id/withdraw-acceptance), as WithdrawOfferDialog.tsx. Each mounts afresh per offer. */

const REASON_MAX = 500;
const NOTE_MAX = 1000;

const LABEL: React.CSSProperties = { display: 'grid', gap: 4, fontSize: 13, fontWeight: 600 };
const ERROR: React.CSSProperties = { color: '#B91C1C', fontSize: 13, fontWeight: 600 };

export type Answer = { offer: ServerOffer; decision: 'ACCEPTED' | 'DECLINED' };

export function RecordAnswerDialog({ answer, onClose, onDone }: { answer: Answer | null; onClose: () => void; onDone: (offer: ServerOfferDetail, text: string) => void }) {
  return answer ? <RecordAnswer key={`${answer.offer.id}:${answer.decision}`} answer={answer} onClose={onClose} onDone={onDone} /> : null;
}

function RecordAnswer({ answer, onClose, onDone }: { answer: Answer; onClose: () => void; onDone: (offer: ServerOfferDetail, text: string) => void }) {
  const { offer, decision } = answer;
  const name = offer.candidate.name;
  const accepted = decision === 'ACCEPTED';
  const [reason, setReason] = useState('');
  const [note, setNote] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const confirm = async () => {
    if (busy) return;
    setBusy(true);
    try {
      const o = await offersApi.respond(offer.id, { decision, reason: accepted ? undefined : reason.trim() || undefined, note: note.trim() || undefined });
      onDone(o, accepted ? `${name} accepted ${offer.code} and is now hired for ${offer.job.title}.` : `${name} declined ${offer.code} and was withdrawn from the pipeline.`);
    } catch (e) {
      setError(errorMessage(e));
      setBusy(false);
    }
  };

  return (
    <ConfirmDialog
      open
      title={accepted ? `Record that ${name} accepted?` : `Record that ${name} declined?`}
      confirmLabel={busy ? 'Saving…' : accepted ? 'Record accepted' : 'Record declined'}
      danger={!accepted}
      onCancel={onClose}
      onConfirm={() => void confirm()}
      message={
        <div style={{ display: 'grid', gap: 10, textAlign: 'left' }}>
          <span>
            {accepted
              ? `Use this when ${name} accepted ${offer.code} by phone or email. They move to Hired, a position on ${offer.job.title} is filled, and the job closes as filled once every position is. Their link then shows the offer as accepted.`
              : `Use this when ${name} turned down ${offer.code} by phone or email. They are withdrawn from the pipeline as "Offer declined" and their link shows the offer as declined.`}
            {offer.expired ? ' The offer is past its expiry date; an answer can still be recorded.' : ''}
          </span>
          {!accepted && (
            <label style={LABEL}>
              Why they declined (optional)
              <input value={reason} maxLength={REASON_MAX} onChange={(e) => setReason(e.target.value)} placeholder="For example: accepted a counter-offer" />
            </label>
          )}
          <label style={LABEL}>
            How the answer came (optional)
            <textarea rows={2} value={note} maxLength={NOTE_MAX} onChange={(e) => setNote(e.target.value)} style={TEXTAREA_STYLE} placeholder="For example: confirmed by phone on 3 Dec, email to follow" />
          </label>
          {error && <span style={ERROR}>{error}</span>}
        </div>
      }
    />
  );
}

export function BackedOutDialog({ offer, onClose, onDone }: { offer: ServerOffer | null; onClose: () => void; onDone: (offer: ServerOfferDetail, text: string) => void }) {
  return offer ? <BackedOut key={offer.id} offer={offer} onClose={onClose} onDone={onDone} /> : null;
}

function BackedOut({ offer, onClose, onDone }: { offer: ServerOffer; onClose: () => void; onDone: (offer: ServerOfferDetail, text: string) => void }) {
  const name = offer.candidate.name;
  const [reason, setReason] = useState(BACK_OUT_REASONS[0]);
  const [note, setNote] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const confirm = async () => {
    const text = (reason === 'Other' ? note.trim() : note.trim() ? `${reason}: ${note.trim()}` : reason).slice(0, REASON_MAX);
    if (!text) return setError('Say why they backed out.');
    if (busy) return;
    setBusy(true);
    try {
      const o = await offersApi.withdrawAcceptance(offer.id, text);
      onDone(o, `${name} was taken off ${offer.code}. The offer is closed as declined and the position is open again.`);
    } catch (e) {
      setError(errorMessage(e));
      setBusy(false);
    }
  };

  return (
    <ConfirmDialog
      open
      title="Candidate backed out?"
      confirmLabel={busy ? 'Saving…' : 'Close the offer'}
      danger
      onCancel={onClose}
      onConfirm={() => void confirm()}
      message={
        <div style={{ display: 'grid', gap: 10, textAlign: 'left' }}>
          <span>
            {name} accepted {offer.code}, then decided not to join. The offer is closed as declined, they leave the Hired column as withdrawn, and the position counts as open again.
          </span>
          <label style={LABEL}>
            Reason
            <select value={reason} onChange={(e) => setReason(e.target.value)}>
              {BACK_OUT_REASONS.map((r) => (
                <option key={r}>{r}</option>
              ))}
            </select>
          </label>
          <label style={LABEL}>
            {reason === 'Other' ? 'Details (required)' : 'Details (optional)'}
            <textarea rows={2} value={note} maxLength={REASON_MAX} onChange={(e) => setNote(e.target.value)} style={TEXTAREA_STYLE} />
          </label>
          {error && <span style={ERROR}>{error}</span>}
        </div>
      }
    />
  );
}
