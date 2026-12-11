'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { PageHeader } from '@/components/ui/PageHeader';
import { Card, CardHeader, EmptyState, Button } from '@/components/ui/Card';
import { Badge } from '@/components/ui/Badge';
import { Drawer } from '@/components/ui/Drawer';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { ArrowLeftIcon, FileTextIcon, PlusIcon } from '@/components/icons';
import { Banner, Fg, fmtDate } from '@/components/hiring/HiringBits';
import { FeedbackQuestions, type FeedbackPicks } from '@/components/hiring/FeedbackQuestions';
import { ApiError, errorMessage } from '@/lib/api';
import { can } from '@/lib/access';
import { usePermissions } from '@/lib/auth';
import {
  FORM_LIMITS as L,
  QUESTION_TYPE_LABEL,
  type FeedbackForm,
  type FeedbackFormSummary,
  type FeedbackVersion,
  type QuestionType,
  type SaveFeedbackForm,
  candidateFeedbackApi,
} from '@/lib/candidateFeedbackApi';

/* Operations → Candidate feedback forms, from the backend (Q28 F1; BR-HIR-057/058). The candidate's review of their
   interview — never the interviewer's scorecard. Operations → Settings to see the forms, Edit to change them (the server
   checks the same and its message is shown when it refuses). Every save is the next version: answers already given keep
   the questions they were asked. One default form (pre-selected on new jobs), never archived. A form nothing used can
   be deleted; anything else is archived instead. Plain text only. */

const FEATURE = 'hiring:operations:settings';
const REMARKS_MAX = 1000;
const DEFAULT_REMARKS_LABEL = 'Final remarks';

let seq = 0;
const key = () => `k${++seq}`;

interface ChoiceDraft {
  key: string;
  text: string;
}
interface QuestionDraft {
  key: string;
  text: string;
  type: QuestionType;
  required: boolean;
  /** '' = no limit. */
  minPicks: string;
  maxPicks: string;
  choices: ChoiceDraft[];
}
interface Draft {
  name: string;
  remarksLabel: string;
  questions: QuestionDraft[];
}

const blankQuestion = (): QuestionDraft => ({
  key: key(),
  text: '',
  type: 'SINGLE_CHOICE',
  required: true,
  minPicks: '',
  maxPicks: '',
  choices: [
    { key: key(), text: '' },
    { key: key(), text: '' },
  ],
});
const blank = (): Draft => ({ name: '', remarksLabel: DEFAULT_REMARKS_LABEL, questions: [blankQuestion()] });
const draftOf = (f: FeedbackForm): Draft => ({
  name: f.name,
  remarksLabel: f.current.remarksLabel,
  questions: f.current.questions.map((q) => ({
    key: key(),
    text: q.text,
    type: q.type,
    required: q.required,
    minPicks: q.minPicks?.toString() ?? '',
    maxPicks: q.maxPicks?.toString() ?? '',
    choices: q.choices.map((c) => ({ key: key(), text: c.text })),
  })),
});

/** One line, as the server keeps it. */
const oneLine = (s: string) => s.replace(/\s+/g, ' ').trim();
const picksOf = (s: string) => (s.trim() === '' ? null : Number(s));

/** BR-HIR-057, as the server checks it: errors keyed by the server's paths (questions.0.choices.1 …). */
function checkDraft(d: Draft): Record<string, string> {
  const e: Record<string, string> = {};
  const name = oneLine(d.name);
  if (name.length < L.nameMin || name.length > L.nameMax) e.name = `Use ${L.nameMin}–${L.nameMax} characters.`;
  const label = oneLine(d.remarksLabel);
  if (label.length < L.remarksLabelMin || label.length > L.remarksLabelMax) e.remarksLabel = `Use ${L.remarksLabelMin}–${L.remarksLabelMax} characters.`;
  if (d.questions.length < L.questionsMin) e.questions = 'Add at least one question.';
  if (d.questions.length > L.questionsMax) e.questions = `A form has at most ${L.questionsMax} questions.`;
  const seenQ = new Set<string>();
  d.questions.forEach((q, i) => {
    const at = `questions.${i}`;
    const text = oneLine(q.text);
    if (text.length < L.questionMin || text.length > L.questionMax) e[`${at}.text`] = `Use ${L.questionMin}–${L.questionMax} characters.`;
    else if (seenQ.has(text.toLowerCase())) e[`${at}.text`] = 'This question is already on the form.';
    seenQ.add(text.toLowerCase());
    if (q.choices.length < L.choicesMin || q.choices.length > L.choicesMax) e[`${at}.choices`] = `Give ${L.choicesMin}–${L.choicesMax} choices.`;
    const seenC = new Set<string>();
    q.choices.forEach((c, j) => {
      const t = oneLine(c.text);
      if (t.length < 1 || t.length > L.choiceMax) e[`${at}.choices.${j}`] = t ? `At most ${L.choiceMax} characters.` : 'Write the choice.';
      else if (seenC.has(t.toLowerCase())) e[`${at}.choices.${j}`] = 'This choice is already there.';
      seenC.add(t.toLowerCase());
    });
    if (q.type === 'MULTI_CHOICE') {
      const min = picksOf(q.minPicks);
      const max = picksOf(q.maxPicks);
      for (const [v, k] of [
        [min, 'minPicks'],
        [max, 'maxPicks'],
      ] as const) {
        if (v !== null && (!Number.isInteger(v) || v < 1 || v > q.choices.length)) e[`${at}.${k}`] = `A whole number from 1 to ${q.choices.length}.`;
      }
      if (min !== null && max !== null && !e[`${at}.minPicks`] && !e[`${at}.maxPicks`] && min > max) e[`${at}.minPicks`] = 'More than the maximum.';
    }
  });
  return e;
}

const bodyOf = (d: Draft): SaveFeedbackForm => ({
  name: oneLine(d.name),
  remarksLabel: oneLine(d.remarksLabel),
  questions: d.questions.map((q) => ({
    text: oneLine(q.text),
    type: q.type,
    required: q.required,
    minPicks: q.type === 'MULTI_CHOICE' ? picksOf(q.minPicks) : null,
    maxPicks: q.type === 'MULTI_CHOICE' ? picksOf(q.maxPicks) : null,
    choices: q.choices.map((c) => oneLine(c.text)),
  })),
});

const move = <T,>(list: T[], i: number, by: number): T[] => {
  const j = i + by;
  if (j < 0 || j >= list.length) return list;
  const next = [...list];
  [next[i], next[j]] = [next[j], next[i]];
  return next;
};

export function ServerCandidateFeedbackForms() {
  const perms = usePermissions() ?? [];
  const canEdit = can(perms, FEATURE, 'edit');
  const [forms, setForms] = useState<FeedbackFormSummary[] | null>(null);
  const [loadError, setLoadError] = useState('');
  const [reload, setReload] = useState(0);
  const [editing, setEditing] = useState<{ form: FeedbackForm | null } | null>(null);
  const [opening, setOpening] = useState('');
  const [confirm, setConfirm] = useState<{ kind: 'archive' | 'delete'; form: FeedbackFormSummary } | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ text: string; tone: 'info' | 'warn' } | null>(null);

  useEffect(() => {
    let live = true;
    candidateFeedbackApi
      .forms()
      .then((d) => {
        if (!live) return;
        setForms(d.forms);
        setLoadError('');
      })
      .catch((e) => live && setLoadError(errorMessage(e)));
    return () => {
      live = false;
    };
  }, [reload]);

  const refresh = () => setReload((n) => n + 1);

  const open = async (id: string) => {
    if (opening) return;
    setOpening(id);
    try {
      setEditing({ form: await candidateFeedbackApi.form(id) });
    } catch (e) {
      setNotice({ text: errorMessage(e), tone: 'warn' });
    } finally {
      setOpening('');
    }
  };

  /** Default, archive, restore: the server answers with the form; the list is read again (the default moves). */
  const act = async (f: FeedbackFormSummary, kind: 'default' | 'archive' | 'restore') => {
    if (busy) return;
    setBusy(true);
    try {
      const call = kind === 'default' ? candidateFeedbackApi.makeDefault : kind === 'archive' ? candidateFeedbackApi.archive : candidateFeedbackApi.restore;
      await call(f.id, f.updatedAt);
      setNotice({
        text: kind === 'default' ? `“${f.name}” is now the default: it is chosen for new jobs.` : kind === 'archive' ? `“${f.name}” archived. Jobs already using it keep it.` : `“${f.name}” restored.`,
        tone: 'info',
      });
    } catch (e) {
      setNotice({ text: changedMessage(e), tone: 'warn' });
    } finally {
      setBusy(false);
      refresh();
    }
  };

  const remove = async (f: FeedbackFormSummary) => {
    if (busy) return;
    setBusy(true);
    try {
      await candidateFeedbackApi.remove(f.id);
      setNotice({ text: `“${f.name}” deleted.`, tone: 'info' });
    } catch (e) {
      const inUse = e instanceof ApiError && e.code === 'candidate_feedback_form.in_use';
      setNotice({ text: inUse ? `“${f.name}” was already used, so it cannot be deleted. Archive it instead: answers already given stay.` : errorMessage(e), tone: 'warn' });
    } finally {
      setBusy(false);
      refresh();
    }
  };

  const rows = forms ?? [];
  const active = rows.filter((f) => !f.archivedAt);
  const archived = rows.filter((f) => f.archivedAt);

  return (
    <div className="hm-page">
      <Link href="/hiring/operations" className="hub-back">
        <ArrowLeftIcon />
        Back to Operations
      </Link>
      <PageHeader
        eyebrow="Operations"
        title="Candidate feedback forms"
        description="The short form a candidate can fill in after an interview, about how the interview went for them. This is the candidate’s view of the process, not the interviewers’ scorecard."
        actions={
          canEdit ? (
            <Button variant="primary" disabled={!forms} onClick={() => setEditing({ form: null })}>
              <PlusIcon /> New form
            </Button>
          ) : undefined
        }
      />
      {notice && (
        <Banner tone={notice.tone} onClose={() => setNotice(null)}>
          {notice.text}
        </Banner>
      )}
      {loadError && (
        <Banner tone="warn">
          The forms could not be loaded: {loadError}{' '}
          <button type="button" className="btn sm ghost" onClick={refresh}>
            Try again
          </button>
        </Banner>
      )}

      <Card>
        <CardHeader title="Forms" sub={forms ? `${active.length} in use${archived.length ? ` · ${archived.length} archived` : ''}` : 'Loading…'} />
        {forms && !rows.length ? (
          <EmptyState icon={<FileTextIcon />} title="No feedback forms yet" description={canEdit ? 'Add a form, then choose it on a job to ask candidates after their interviews.' : 'No form has been set up yet.'} />
        ) : (
          <div className="tx-scroll wide">
            <table>
              <thead>
                <tr>
                  <th>Form</th>
                  <th>Version</th>
                  <th>Questions</th>
                  <th>Jobs using it</th>
                  <th>Updated</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {[...active, ...archived].map((f) => (
                  <tr key={f.id}>
                    <td>
                      <button type="button" className="hm-linkbtn" onClick={() => open(f.id)} disabled={!!opening}>
                        <b>{f.name}</b>
                      </button>{' '}
                      {f.isDefault && <Badge tone="active">Default</Badge>}
                      {f.archivedAt && <Badge tone="inactive">Archived</Badge>}
                    </td>
                    <td className="mono">v{f.version}</td>
                    <td>{f.questions}</td>
                    <td>{f.jobs}</td>
                    <td className="mono">
                      {fmtDate(f.updatedAt)}
                      <div className="tx-s faint">{f.updatedBy.name}</div>
                    </td>
                    <td style={{ textAlign: 'right' }}>
                      <div className="hm-rowact">
                        <Button size="sm" variant={canEdit && !f.archivedAt ? 'primary' : 'ghost'} onClick={() => open(f.id)} disabled={!!opening}>
                          {canEdit && !f.archivedAt ? 'Edit' : 'View'}
                        </Button>
                        {canEdit && !f.archivedAt && !f.isDefault && (
                          <Button size="sm" disabled={busy} onClick={() => act(f, 'default')}>
                            Make default
                          </Button>
                        )}
                        {canEdit && !f.archivedAt && !f.isDefault && (
                          <Button size="sm" variant="ghost" disabled={busy} onClick={() => setConfirm({ kind: 'archive', form: f })}>
                            Archive
                          </Button>
                        )}
                        {canEdit && f.archivedAt && (
                          <Button size="sm" disabled={busy} onClick={() => act(f, 'restore')}>
                            Restore
                          </Button>
                        )}
                        {canEdit && !f.isDefault && f.jobs === 0 && (
                          <Button size="sm" variant="ghost" disabled={busy} onClick={() => setConfirm({ kind: 'delete', form: f })}>
                            Delete
                          </Button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <div className="tfoot">
          <span>The default form is chosen for new jobs; a job can pick another form or none. A form that was used cannot be deleted, only archived.</span>
        </div>
      </Card>

      {editing && (
        <FormEditor
          key={editing.form?.id ?? 'new'}
          form={editing.form}
          canEdit={canEdit && !editing.form?.archivedAt}
          onClose={() => setEditing(null)}
          onSaved={(f, isNew) => {
            setEditing(null);
            setNotice({ text: isNew ? `Form “${f.name}” added.` : `Form “${f.name}” saved as version ${f.current.version}.`, tone: 'info' });
            refresh();
          }}
        />
      )}

      <ConfirmDialog
        open={!!confirm}
        danger={confirm?.kind === 'delete'}
        title={confirm?.kind === 'delete' ? 'Delete form?' : 'Archive form?'}
        message={
          confirm?.kind === 'delete'
            ? `“${confirm.form.name}” and its versions will be removed. Only a form no candidate was ever asked with can be deleted.`
            : `“${confirm?.form.name}” can no longer be chosen on a job. Jobs already using it keep it until changed, and answers already given stay. You can restore it later.`
        }
        confirmLabel={confirm?.kind === 'delete' ? 'Delete' : 'Archive'}
        onCancel={() => setConfirm(null)}
        onConfirm={() => {
          const c = confirm;
          setConfirm(null);
          if (!c) return;
          if (c.kind === 'delete') void remove(c.form);
          else void act(c.form, 'archive');
        }}
      />
    </div>
  );
}

/** A refusal because someone else changed the form first reads better as advice. */
function changedMessage(e: unknown): string {
  if (e instanceof ApiError && e.code === 'candidate_feedback_form.changed') return 'Someone else changed this form a moment ago. The list has been refreshed; try again.';
  return errorMessage(e);
}

function FormEditor({ form, canEdit, onClose, onSaved }: { form: FeedbackForm | null; canEdit: boolean; onClose: () => void; onSaved: (f: FeedbackForm, isNew: boolean) => void }) {
  const [v, setV] = useState<Draft>(() => (form ? draftOf(form) : blank()));
  const [isDefault, setIsDefault] = useState(false);
  const [tab, setTab] = useState<'edit' | 'preview' | 'versions'>(canEdit ? 'edit' : 'preview');
  const [attempted, setAttempted] = useState(false);
  const [serverErrors, setServerErrors] = useState<Record<string, string>>({});
  const [saveError, setSaveError] = useState('');
  const [saving, setSaving] = useState(false);
  const [older, setOlder] = useState<FeedbackVersion | null>(null);
  const [olderError, setOlderError] = useState('');

  const errors = { ...(attempted ? checkDraft(v) : {}), ...serverErrors };
  const err = (path: string) => errors[path];
  const update = (fn: (d: Draft) => Draft) => {
    setV(fn);
    setServerErrors({});
  };
  const setQ = (i: number, patch: Partial<QuestionDraft>) => update((d) => ({ ...d, questions: d.questions.map((q, k) => (k === i ? { ...q, ...patch } : q)) }));
  const setChoices = (i: number, fn: (c: ChoiceDraft[]) => ChoiceDraft[]) => update((d) => ({ ...d, questions: d.questions.map((q, k) => (k === i ? { ...q, choices: fn(q.choices) } : q)) }));

  const nextVersion = form ? form.current.version + 1 : 1;

  const save = async () => {
    setAttempted(true);
    setSaveError('');
    if (Object.keys(checkDraft(v)).length) {
      setTab('edit');
      return;
    }
    setSaving(true);
    try {
      const body = bodyOf(v);
      const saved = form ? await candidateFeedbackApi.save(form.id, { ...body, updatedAt: form.updatedAt }) : await candidateFeedbackApi.create({ ...body, isDefault });
      onSaved(saved, !form);
    } catch (e) {
      if (e instanceof ApiError && e.code === 'candidate_feedback_form.invalid' && typeof e.details?.path === 'string') {
        setServerErrors({ [e.details.path]: e.message });
        setTab('edit');
      } else if (e instanceof ApiError && e.code === 'candidate_feedback_form.name_taken') {
        setServerErrors({ name: 'Another form already has this name.' });
        setTab('edit');
      } else if (e instanceof ApiError && e.code === 'candidate_feedback_form.changed') {
        setSaveError('Someone else saved this form after you opened it. Close it and open it again to see their changes, then make yours.');
      } else {
        setSaveError(errorMessage(e));
      }
    } finally {
      setSaving(false);
    }
  };

  const showVersion = async (n: number) => {
    if (!form) return;
    setOlderError('');
    if (n === form.current.version) {
      setOlder(form.current);
      return;
    }
    try {
      setOlder(await candidateFeedbackApi.version(form.id, n));
    } catch (e) {
      setOlderError(errorMessage(e));
    }
  };

  const title = form ? (canEdit ? `Edit “${form.name}”` : form.name) : 'New feedback form';
  return (
    <Drawer
      open
      wide
      onClose={onClose}
      title={title}
      description={form ? `Version ${form.current.version} · used by ${form.usage.jobs} job${form.usage.jobs === 1 ? '' : 's'} · ${form.usage.requests} candidate${form.usage.requests === 1 ? '' : 's'} asked` : 'Questions with set choices, and a free-text box at the end.'}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {canEdit ? 'Cancel' : 'Close'}
          </Button>
          {canEdit && (
            <Button variant="primary" onClick={save} disabled={saving}>
              {saving ? 'Saving…' : form ? `Save as version ${nextVersion}` : 'Add form'}
            </Button>
          )}
        </>
      }
    >
      <div className="subseg" role="tablist" aria-label="Form">
        {canEdit && (
          <button type="button" role="tab" aria-selected={tab === 'edit'} className={tab === 'edit' ? 'on' : ''} onClick={() => setTab('edit')}>
            Questions
          </button>
        )}
        <button type="button" role="tab" aria-selected={tab === 'preview'} className={tab === 'preview' ? 'on' : ''} onClick={() => setTab('preview')}>
          Preview
        </button>
        {form && (
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'versions'}
            className={tab === 'versions' ? 'on' : ''}
            onClick={() => {
              setTab('versions');
              setOlder(null);
            }}
          >
            Versions ({form.versions.length})
          </button>
        )}
      </div>

      {saveError && <Banner tone="warn">{saveError}</Banner>}
      {form?.archivedAt && <Banner tone="info">This form is archived. Restore it to change it or choose it on a job.</Banner>}

      {tab === 'edit' && canEdit && (
        <div className="form-grid hm-form">
          {form && (
            <div className="fg full">
              <div className="hm-sandbox" role="note">
                Saving makes <b>version {nextVersion}</b>. Candidates who already answered keep the questions they were asked; candidates asked from now on get the new version.
              </div>
            </div>
          )}
          <Fg label="Form name" required error={err('name')} full>
            <input value={v.name} maxLength={L.nameMax} onChange={(e) => update((d) => ({ ...d, name: e.target.value }))} />
          </Fg>
          {!form && (
            <div className="fg full">
              <label className="hm-check">
                <input type="checkbox" checked={isDefault} onChange={(e) => setIsDefault(e.target.checked)} />
                <span>Make it the default form, chosen for new jobs</span>
              </label>
            </div>
          )}

          {err('questions') && <div className="fg full tx-err">{err('questions')}</div>}
          {v.questions.map((q, i) => (
            <div key={q.key} className="fg full cf-builder-q">
              <div className="cf-builder-head">
                <b>Question {i + 1}</b>
                <div className="hm-rowact">
                  <Button size="sm" variant="ghost" aria-label={`Move question ${i + 1} up`} disabled={i === 0} onClick={() => update((d) => ({ ...d, questions: move(d.questions, i, -1) }))}>
                    ↑
                  </Button>
                  <Button size="sm" variant="ghost" aria-label={`Move question ${i + 1} down`} disabled={i === v.questions.length - 1} onClick={() => update((d) => ({ ...d, questions: move(d.questions, i, 1) }))}>
                    ↓
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    disabled={v.questions.length >= L.questionsMax}
                    onClick={() => update((d) => ({ ...d, questions: [...d.questions.slice(0, i + 1), { ...q, key: key(), text: `${q.text} (copy)`.slice(0, L.questionMax), choices: q.choices.map((c) => ({ key: key(), text: c.text })) }, ...d.questions.slice(i + 1)] }))}
                  >
                    Duplicate
                  </Button>
                  <Button size="sm" variant="ghost" disabled={v.questions.length <= 1} onClick={() => update((d) => ({ ...d, questions: d.questions.filter((_, k) => k !== i) }))}>
                    Remove
                  </Button>
                </div>
              </div>
              <div className="form-grid">
                <Fg label="Question" required error={err(`questions.${i}.text`)} full>
                  <input value={q.text} maxLength={L.questionMax} onChange={(e) => setQ(i, { text: e.target.value })} />
                </Fg>
                <Fg label="Answers allowed">
                  <select value={q.type} onChange={(e) => setQ(i, { type: e.target.value as QuestionType, minPicks: '', maxPicks: '' })}>
                    {(Object.keys(QUESTION_TYPE_LABEL) as QuestionType[]).map((t) => (
                      <option key={t} value={t}>
                        {QUESTION_TYPE_LABEL[t]}
                      </option>
                    ))}
                  </select>
                </Fg>
                <div className="fg hm-checks">
                  <label className="hm-check">
                    <input type="checkbox" checked={q.required} onChange={(e) => setQ(i, { required: e.target.checked })} />
                    <span>The candidate must answer it</span>
                  </label>
                </div>
                {q.type === 'MULTI_CHOICE' && (
                  <>
                    <Fg label="At least" hint="Leave empty for no minimum." error={err(`questions.${i}.minPicks`)}>
                      <input type="number" min={1} max={q.choices.length} value={q.minPicks} onChange={(e) => setQ(i, { minPicks: e.target.value })} />
                    </Fg>
                    <Fg label="At most" hint="Leave empty for no maximum." error={err(`questions.${i}.maxPicks`)}>
                      <input type="number" min={1} max={q.choices.length} value={q.maxPicks} onChange={(e) => setQ(i, { maxPicks: e.target.value })} />
                    </Fg>
                  </>
                )}
                <div className="fg full">
                  <label>
                    Choices <span className="req">*</span>
                  </label>
                  {q.choices.map((c, j) => (
                    <div key={c.key} className="cf-builder-choice">
                      <Fg label={`Choice ${j + 1}`} error={err(`questions.${i}.choices.${j}`)}>
                        <input value={c.text} maxLength={L.choiceMax} onChange={(e) => setChoices(i, (cs) => cs.map((x, k) => (k === j ? { ...x, text: e.target.value } : x)))} />
                      </Fg>
                      <div className="hm-rowact">
                        <Button size="sm" variant="ghost" aria-label={`Move choice ${j + 1} up`} disabled={j === 0} onClick={() => setChoices(i, (cs) => move(cs, j, -1))}>
                          ↑
                        </Button>
                        <Button size="sm" variant="ghost" aria-label={`Move choice ${j + 1} down`} disabled={j === q.choices.length - 1} onClick={() => setChoices(i, (cs) => move(cs, j, 1))}>
                          ↓
                        </Button>
                        <Button size="sm" variant="ghost" aria-label={`Remove choice ${j + 1}`} disabled={q.choices.length <= L.choicesMin} onClick={() => setChoices(i, (cs) => cs.filter((_, k) => k !== j))}>
                          ×
                        </Button>
                      </div>
                    </div>
                  ))}
                  {err(`questions.${i}.choices`) && <div className="tx-err">{err(`questions.${i}.choices`)}</div>}
                  <div>
                    <Button size="sm" disabled={q.choices.length >= L.choicesMax} onClick={() => setChoices(i, (cs) => [...cs, { key: key(), text: '' }])}>
                      <PlusIcon /> Add a choice
                    </Button>
                  </div>
                </div>
              </div>
            </div>
          ))}
          <div className="fg full">
            <div>
              <Button disabled={v.questions.length >= L.questionsMax} onClick={() => update((d) => ({ ...d, questions: [...d.questions, blankQuestion()] }))}>
                <PlusIcon /> Add a question
              </Button>{' '}
              <span className="tx-s faint">
                {v.questions.length} of {L.questionsMax}
              </span>
            </div>
          </div>
          <Fg label="Final free-text box" required hint="Always last and optional for the candidate (up to 1,000 characters)." error={err('remarksLabel')} full>
            <input value={v.remarksLabel} maxLength={L.remarksLabelMax} onChange={(e) => update((d) => ({ ...d, remarksLabel: e.target.value }))} />
          </Fg>
        </div>
      )}

      {tab === 'preview' && <Preview draft={v} />}

      {tab === 'versions' && form && (
        <div>
          <div className="tx-scroll">
            <table>
              <thead>
                <tr>
                  <th>Version</th>
                  <th>Saved</th>
                  <th>By</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {form.versions.map((h) => (
                  <tr key={h.id}>
                    <td className="mono">
                      v{h.version} {h.version === form.current.version && <Badge tone="active">Current</Badge>}
                    </td>
                    <td className="mono">{fmtDate(h.createdAt)}</td>
                    <td>{h.createdBy.name}</td>
                    <td style={{ textAlign: 'right' }}>
                      <Button size="sm" onClick={() => showVersion(h.version)}>
                        See questions
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {olderError && <Banner tone="warn">{olderError}</Banner>}
          {older && (
            <div className="cf-older">
              <h4>Version {older.version}</h4>
              <ol className="cf-older-list">
                {older.questions.map((q) => (
                  <li key={q.id}>
                    <b>{q.text}</b> <span className="tx-s faint">· {QUESTION_TYPE_LABEL[q.type]}{q.required ? '' : ' · optional'}</span>
                    <div className="tx-s">{q.choices.map((c) => c.text).join(' · ')}</div>
                  </li>
                ))}
              </ol>
              <div className="tx-s faint">Final box: {older.remarksLabel}</div>
            </div>
          )}
        </div>
      )}
    </Drawer>
  );
}

/** The draft as the candidate will see it — the same component as the candidate's page; answers here are not kept. */
function Preview({ draft }: { draft: Draft }) {
  const [picks, setPicks] = useState<FeedbackPicks>({});
  const [remarks, setRemarks] = useState('');
  const questions = draft.questions.map((q) => ({
    id: q.key,
    text: oneLine(q.text) || 'Your question',
    type: q.type,
    required: q.required,
    minPicks: q.type === 'MULTI_CHOICE' ? picksOf(q.minPicks) : null,
    maxPicks: q.type === 'MULTI_CHOICE' ? picksOf(q.maxPicks) : null,
    choices: q.choices.map((c, j) => ({ id: c.key, text: oneLine(c.text) || `Choice ${j + 1}` })),
  }));
  return (
    <div className="cf-preview">
      <div className="hm-sandbox" role="note">
        This is how the candidate sees the form. You can try it; nothing here is saved.
      </div>
      <FeedbackQuestions
        questions={questions}
        picks={picks}
        onPick={(id, choiceIds) => setPicks((p) => ({ ...p, [id]: choiceIds }))}
        remarksLabel={oneLine(draft.remarksLabel) || DEFAULT_REMARKS_LABEL}
        remarksMax={REMARKS_MAX}
        remarks={remarks}
        onRemarks={setRemarks}
      />
    </div>
  );
}
