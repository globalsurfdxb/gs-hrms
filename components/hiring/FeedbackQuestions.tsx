'use client';

import { useId } from 'react';

/* The candidate feedback form as the candidate answers it (Q28): one fieldset per question — radio buttons for one
   answer, checkboxes for several — then the optional final remarks with a counter. Used by the builder's preview (F1)
   and the candidate's page (F3), so HR see exactly what the candidate will. Plain text only: React escapes it. */

export interface AskedChoice {
  id: string;
  text: string;
}

export interface AskedQuestion {
  id: string;
  text: string;
  type: 'SINGLE_CHOICE' | 'MULTI_CHOICE';
  required: boolean;
  minPicks: number | null;
  maxPicks: number | null;
  choices: AskedChoice[];
}

/** Picked choice ids per question id. */
export type FeedbackPicks = Record<string, string[]>;

/** What a question asks of a multiple choice, e.g. "Choose 2 to 3". */
export function picksHint(q: Pick<AskedQuestion, 'type' | 'minPicks' | 'maxPicks'>): string {
  if (q.type === 'SINGLE_CHOICE') return 'Choose one';
  const { minPicks: min, maxPicks: max } = q;
  if (min && max) return min === max ? `Choose ${min}` : `Choose ${min} to ${max}`;
  if (min) return `Choose at least ${min}`;
  if (max) return `Choose up to ${max}`;
  return 'Choose all that apply';
}

/** BR-HIR-062 as the candidate sees it: a message per question that needs another look. */
export function checkPicks(questions: readonly AskedQuestion[], picks: FeedbackPicks): Record<string, string> {
  const errors: Record<string, string> = {};
  for (const q of questions) {
    const n = (picks[q.id] ?? []).length;
    if (!n) {
      if (q.required) errors[q.id] = 'Please answer this question.';
      continue;
    }
    if (q.type === 'MULTI_CHOICE') {
      if (q.minPicks && n < q.minPicks) errors[q.id] = `Choose at least ${q.minPicks}.`;
      else if (q.maxPicks && n > q.maxPicks) errors[q.id] = `Choose no more than ${q.maxPicks}.`;
    }
  }
  return errors;
}

export function FeedbackQuestions({
  questions,
  picks,
  onPick,
  remarksLabel,
  remarksMax,
  remarks,
  onRemarks,
  errors = {},
  disabled,
}: {
  questions: readonly AskedQuestion[];
  picks: FeedbackPicks;
  onPick: (questionId: string, choiceIds: string[]) => void;
  remarksLabel: string;
  remarksMax: number;
  remarks: string;
  onRemarks: (text: string) => void;
  /** Per question id. */
  errors?: Record<string, string>;
  disabled?: boolean;
}) {
  const base = useId();
  return (
    <div className="cf-questions">
      {questions.map((q, i) => {
        const chosen = picks[q.id] ?? [];
        const errId = `${base}-e${i}`;
        const toggle = (id: string, on: boolean) => {
          if (q.type === 'SINGLE_CHOICE') onPick(q.id, on ? [id] : []);
          else onPick(q.id, on ? [...chosen, id] : chosen.filter((c) => c !== id));
        };
        return (
          <fieldset key={q.id} className="cf-q" disabled={disabled} aria-describedby={errors[q.id] ? errId : undefined} aria-invalid={errors[q.id] ? true : undefined}>
            <legend>
              <span className="cf-q-n">{i + 1}.</span> {q.text}
              {q.required ? <span className="req"> *</span> : <span className="cf-opt"> (optional)</span>}
            </legend>
            <div className="cf-q-hint">{picksHint(q)}</div>
            <div className="cf-choices">
              {q.choices.map((c) => (
                <label key={c.id} className="hm-check cf-choice">
                  <input
                    type={q.type === 'SINGLE_CHOICE' ? 'radio' : 'checkbox'}
                    name={`${base}-q${i}`}
                    checked={chosen.includes(c.id)}
                    onChange={(e) => toggle(c.id, e.target.checked)}
                  />
                  <span>{c.text}</span>
                </label>
              ))}
            </div>
            {errors[q.id] && (
              <div id={errId} className="tx-err" role="alert">
                {errors[q.id]}
              </div>
            )}
          </fieldset>
        );
      })}
      <div className="fg full cf-remarks">
        <label htmlFor={`${base}-remarks`}>
          {remarksLabel} <span className="cf-opt">(optional)</span>
        </label>
        <textarea
          id={`${base}-remarks`}
          rows={4}
          maxLength={remarksMax}
          value={remarks}
          disabled={disabled}
          onChange={(e) => onRemarks(e.target.value)}
          aria-describedby={`${base}-count`}
        />
        <span id={`${base}-count`} className="hint">
          {remarks.length} / {remarksMax}
        </span>
      </div>
    </div>
  );
}
