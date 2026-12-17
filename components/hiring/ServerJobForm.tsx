'use client';

import { useEffect, useMemo, useState } from 'react';
import { useOrg } from '@/context/OrgContext';
import { errorMessage } from '@/lib/api';
import { addDays, todayISO } from '@/lib/dates';
import { type JobCandidateFeedback, PickPerson, RecruiterPool, ServerJob, ServerJobDetail, type UpdateJobBody, jobsApi } from '@/lib/jobsApi';
import { ROUND_OF, type ServerRound } from '@/lib/candidatesApi';
import { type FeedbackFormOption, candidateFeedbackApi } from '@/lib/candidateFeedbackApi';
import { ServerRequisition } from '@/lib/requisitionsApi';
import { Drawer } from '@/components/ui/Drawer';
import { Button } from '@/components/ui/Card';
import { DateField } from '@/components/ui/DateField';
import { SearchSelect } from '@/components/ui/SearchSelect';
import { XIcon } from '@/components/icons';
import { Fg, TEXTAREA_STYLE } from '@/components/hiring/HiringBits';

/* Job drawers against the backend (local development): "Create job" from an approved requisition, "Edit job"
   (BR-HIR-048) and "Choose / Change recruiter". People to pick come from GET /hiring/people and the Talent Acquisition team from
   GET /hiring/recruiters (BR-HIR-021); the server repeats every check and its message is shown when it refuses. */

const option = (p: PickPerson) => ({ value: p.id, label: p.name, meta: [p.employeeCode, p.designation].filter(Boolean).join(' · ') });

/** Active employees to pick from, loaded once per drawer. */
function usePeople() {
  const [people, setPeople] = useState<PickPerson[] | null>(null);
  useEffect(() => {
    let live = true;
    jobsApi
      .people()
      .then((p) => live && setPeople(p))
      .catch(() => live && setPeople([]));
    return () => {
      live = false;
    };
  }, []);
  return people;
}

/** Picks several employees: a search box to add, chips to remove. `known` names people already chosen. */
/** Q29 (BR-HIR-067): the job on the public careers page while it is open and before its closing date. What it shows
    there is public: title, company, department, location, type, experience, description, skills and qualifications —
    never the budget or any names. */
function CareersSwitch({ on, onChange }: { on: boolean; onChange: (on: boolean) => void }) {
  return (
    <label className="hm-check">
      <input type="checkbox" checked={on} onChange={(e) => onChange(e.target.checked)} />
      <span>
        Show on careers page
        <small className="hm-check-hint">While the job is open, anyone can see its title, description, skills and requirements there. Never the budget or names.</small>
      </span>
    </label>
  );
}

export function ServerPanelPicker({ people, value, onChange, known = [], label = 'Add panel member…' }: { people: PickPerson[] | null; value: string[]; onChange: (v: string[]) => void; known?: { id: string; name: string }[]; label?: string }) {
  const options = (people ?? []).filter((p) => !value.includes(p.id)).map(option);
  const nameOf = (id: string) => people?.find((p) => p.id === id)?.name ?? known.find((p) => p.id === id)?.name ?? '…';
  return (
    <div>
      <SearchSelect options={options} value="" onChange={(v) => v && onChange([...value, v])} placeholder={people ? label : 'Loading…'} emptyText="Everyone is already added" disabled={!people} />
      {value.length > 0 && (
        <div className="hm-chips">
          {value.map((id) => (
            <span key={id} className="hm-chip">
              {nameOf(id)}
              <button type="button" aria-label={`Remove ${nameOf(id)}`} onClick={() => onChange(value.filter((x) => x !== id))}>
                <XIcon />
              </button>
            </span>
          ))}
        </div>
      )}
    </div>
  );
}

/* ---------------------------------------------------------------------- candidate feedback (Q28, BR-HIR-059) */

const ROUNDS = Object.keys(ROUND_OF) as ServerRound[];
/** In interview order, as the server keeps them. */
const inOrder = (rounds: ServerRound[]) => ROUNDS.filter((r) => rounds.includes(r));
/** The create form before the forms have loaded: nothing is sent, so the server uses the default form. */
const SERVER_DEFAULT = '__default__';

/** The forms a job can pick (not archived), loaded once per drawer; null while loading. */
function useFeedbackForms() {
  const [forms, setForms] = useState<FeedbackFormOption[] | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    let live = true;
    candidateFeedbackApi
      .options()
      .then((r) => live && setForms(r.forms))
      .catch((e) => {
        if (!live) return;
        setForms([]);
        setError(errorMessage(e));
      });
    return () => {
      live = false;
    };
  }, []);
  return { forms, error };
}

/** What a job asks: the form (or none) and the rounds after which the candidate is asked. */
export const feedbackSummary = (fb: JobCandidateFeedback): string =>
  fb.form ? `${fb.form.name}${fb.form.archived ? ' (archived)' : ''} · after ${fb.rounds.map((r) => ROUND_OF[r]).join(', ') || 'no round'}` : 'Not asked';

/** The candidate feedback form on a job and the rounds that ask for it. `kept` is a form the job already has that can no
    longer be chosen anew (archived): it stays listed while it is the job's form. */
function FeedbackSetting({
  forms,
  loadError,
  formId,
  rounds,
  kept,
  error,
  onForm,
  onRounds,
}: {
  forms: FeedbackFormOption[] | null;
  loadError: string;
  formId: string;
  rounds: ServerRound[];
  kept?: { id: string; name: string } | null;
  error?: string;
  onForm: (id: string) => void;
  onRounds: (r: ServerRound[]) => void;
}) {
  const loading = !forms || formId === SERVER_DEFAULT;
  return (
    <>
      <Fg
        label="Candidate feedback form"
        hint={loadError ? `The forms could not be loaded (${loadError}): the default form is used.` : 'Candidates are asked how the interview went for them after the rounds you tick. Not the interviewers’ scorecard.'}
        full
      >
        <select value={loading ? '' : formId} disabled={loading} onChange={(e) => onForm(e.target.value)}>
          {loading ? (
            <option value="">Loading…</option>
          ) : (
            <>
              <option value="">None: do not ask for feedback</option>
              {kept && !forms.some((f) => f.id === kept.id) && (
                <option value={kept.id}>
                  {kept.name} (archived)
                </option>
              )}
              {forms.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.name}
                  {f.isDefault ? ' (default)' : ''}
                </option>
              ))}
            </>
          )}
        </select>
      </Fg>
      {formId && formId !== SERVER_DEFAULT && (
        <Fg label="Ask after these rounds" required error={error} hint="Changes apply to interviews completed from now on." full>
          <div className="hm-checks cf-rounds">
            {ROUNDS.map((r) => (
              <label key={r} className="hm-check">
                <input type="checkbox" checked={rounds.includes(r)} onChange={(e) => onRounds(inOrder(e.target.checked ? [...rounds, r] : rounds.filter((x) => x !== r)))} /> {ROUND_OF[r]}
              </label>
            ))}
          </div>
        </Fg>
      )}
    </>
  );
}

/* ---------------------------------------------------------------------- create job */

export function ServerJobDrawer({ requisition, onClose, onDone }: { requisition: ServerRequisition | null; onClose: () => void; onDone: (j: ServerJobDetail) => void }) {
  return requisition ? <JobForm key={requisition.id} requisition={requisition} onClose={onClose} onDone={onDone} /> : null;
}

function JobForm({ requisition: r, onClose, onDone }: { requisition: ServerRequisition; onClose: () => void; onDone: (j: ServerJobDetail) => void }) {
  const { designations } = useOrg();
  const people = usePeople();
  const feedback = useFeedbackForms();
  const [pool, setPool] = useState<RecruiterPool | null>(null);
  const [loadError, setLoadError] = useState('');
  useEffect(() => {
    let live = true;
    jobsApi
      .recruiters()
      .then((p) => live && setPool(p))
      .catch((e) => live && setLoadError(errorMessage(e)));
    return () => {
      live = false;
    };
  }, []);

  const desigs = designations.filter((d) => d.departmentId === r.department.id);
  const [v, setV] = useState({
    designationId: r.designation?.id ?? '',
    description: '',
    skills: '',
    expMin: '2',
    expMax: '6',
    qualifications: '',
    panelIds: [r.hiringManager.id],
    recruiterId: '',
    referralEligible: true,
    listed: true,
    closingDate: addDays(todayISO(), 30),
    publish: true,
    feedbackFormId: SERVER_DEFAULT,
    feedbackRounds: ROUNDS,
  });
  // Until a form is chosen, the default is pre-selected once the forms are known (BR-HIR-059); None stays possible.
  // While they are loading, or could not be read, nothing is sent and the server uses the default.
  const formId =
    v.feedbackFormId !== SERVER_DEFAULT || !feedback.forms || feedback.error ? v.feedbackFormId : (feedback.forms.find((f) => f.isDefault)?.id ?? '');
  const [attempted, setAttempted] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const set = <K extends keyof typeof v>(k: K, val: (typeof v)[K]) => setV((p) => ({ ...p, [k]: val }));

  const handOver = !!pool?.handsOver;
  const recruiterOptions = pool ? (pool.taManager ? pool.pool : (people ?? [])).map(option) : [];
  const expMin = Number(v.expMin);
  const expMax = Number(v.expMax);
  const skills = [...new Set(v.skills.split(',').map((s) => s.trim()).filter(Boolean))];

  const errors: Record<string, string> = {};
  if (!v.description.trim()) errors.description = 'Add a job description.';
  if (!skills.length) errors.skills = 'List at least one key skill.';
  else if (skills.length > 30 || skills.some((s) => s.length > 60)) errors.skills = 'Up to 30 skills of 60 characters each.';
  if (!Number.isInteger(expMin) || expMin < 0 || expMin > 50 || v.expMin.trim() === '') errors.expMin = 'Enter the minimum years (0–50).';
  if (!Number.isInteger(expMax) || expMax > 50 || v.expMax.trim() === '' || expMax < expMin) errors.expMax = 'Maximum is below the minimum.';
  if (pool && !handOver && !v.recruiterId) errors.recruiterId = 'Choose the recruiter who will run this job.';
  if (!v.panelIds.length) errors.panelIds = 'Add at least one interviewer.';
  else if (v.panelIds.length > 20) errors.panelIds = 'Up to 20 interviewers.';
  if (!v.closingDate) errors.closingDate = 'Choose a closing date.';
  if (formId && formId !== SERVER_DEFAULT && !v.feedbackRounds.length) errors.feedbackRounds = 'Tick at least one round, or choose None.';
  const shown = (k: string) => (attempted ? errors[k] : undefined);

  const submit = async () => {
    setAttempted(true);
    if (!pool || Object.keys(errors).length || busy) return;
    setBusy(true);
    setError('');
    try {
      onDone(
        await jobsApi.create(r.id, {
          ...(v.designationId && { designationId: v.designationId }),
          description: v.description.trim(),
          skills,
          expMin,
          expMax,
          qualifications: v.qualifications.trim() || undefined,
          panelIds: v.panelIds,
          ...(!handOver && { recruiterId: v.recruiterId }),
          referralEligible: v.referralEligible,
          listed: v.listed,
          closingDate: v.closingDate,
          publish: v.publish,
          // Left out while the forms could not be read: the server then uses the default form.
          ...(formId !== SERVER_DEFAULT && {
            candidateFeedbackFormId: formId || null,
            ...(formId && { candidateFeedbackRounds: v.feedbackRounds }),
          }),
        }),
      );
    } catch (e) {
      setError(errorMessage(e));
      setBusy(false);
    }
  };

  return (
    <Drawer
      open
      onClose={onClose}
      title={`Create job from ${r.code}`}
      description={`${r.title} · ${r.department.name} · ${r.positions} position${r.positions === 1 ? '' : 's'}`}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" disabled={busy || !pool} onClick={submit}>
            {v.publish ? 'Create and open job' : 'Save as draft'}
          </Button>
        </>
      }
    >
      {(error || loadError) && (
        <div className="tx-err" style={{ marginBottom: 12 }}>
          {error || loadError}
        </div>
      )}
      <div className="form-grid hm-form">
        <Fg label="Designation" hint="Used to prefill onboarding for the hire." full>
          <select value={v.designationId} onChange={(e) => set('designationId', e.target.value)}>
            {!v.designationId && <option value="">From the requisition</option>}
            {desigs.map((d) => (
              <option key={d.id} value={d.id}>
                {d.title}
              </option>
            ))}
          </select>
        </Fg>
        <Fg label="Job description" required error={shown('description')} full hint="One responsibility per line.">
          <textarea rows={6} maxLength={5000} value={v.description} onChange={(e) => set('description', e.target.value)} style={TEXTAREA_STYLE} />
        </Fg>
        <Fg label="Key skills" required error={shown('skills')} hint="Separate with commas." full>
          <input value={v.skills} onChange={(e) => set('skills', e.target.value)} placeholder="Cisco, Fortinet, SD-WAN" />
        </Fg>
        <Fg label="Experience from (years)" required error={shown('expMin')}>
          <input type="number" min={0} max={50} value={v.expMin} onChange={(e) => set('expMin', e.target.value)} />
        </Fg>
        <Fg label="Experience to (years)" required error={shown('expMax')}>
          <input type="number" min={0} max={50} value={v.expMax} onChange={(e) => set('expMax', e.target.value)} />
        </Fg>
        <Fg label="Qualifications" full>
          <input value={v.qualifications} maxLength={500} onChange={(e) => set('qualifications', e.target.value)} placeholder="e.g. CCNA or higher" />
        </Fg>
        {!pool ? (
          <Fg label="Recruiter" full>
            <p className="sb">{loadError ? '—' : 'Loading…'}</p>
          </Fg>
        ) : handOver && pool.taManager ? (
          <Fg label="Recruiter" hint="The job goes to the Talent Acquisition Manager, who is its recruiter until they choose someone from their team." full>
            <div className="hm-scope">
              <strong>{pool.taManager.name}</strong>
              <span>Talent Acquisition Manager</span>
              <span>recruiter until they choose another</span>
            </div>
          </Fg>
        ) : (
          <Fg label="Recruiter" required error={shown('recruiterId')} hint="Runs this job: screening, scheduling and offers. Reports can be filtered by recruiter." full>
            <SearchSelect options={recruiterOptions} value={v.recruiterId} onChange={(x) => set('recruiterId', x)} placeholder="Search recruiter…" />
          </Fg>
        )}
        <Fg label="Interview panel" required error={shown('panelIds')} full>
          <ServerPanelPicker people={people} value={v.panelIds} onChange={(x) => set('panelIds', x)} known={[r.hiringManager]} />
        </Fg>
        <Fg label="Closing date" required error={shown('closingDate')}>
          <DateField value={v.closingDate} min={todayISO()} onChange={(e) => set('closingDate', e.target.value)} />
        </Fg>
        <FeedbackSetting
          forms={feedback.forms}
          loadError={feedback.error}
          formId={feedback.error ? SERVER_DEFAULT : formId}
          rounds={v.feedbackRounds}
          error={shown('feedbackRounds')}
          onForm={(id) => set('feedbackFormId', id)}
          onRounds={(x) => set('feedbackRounds', x)}
        />
        <div className="fg hm-checks">
          <label className="hm-check">
            <input type="checkbox" checked={v.referralEligible} onChange={(e) => set('referralEligible', e.target.checked)} /> Open to employee referrals
          </label>
          <CareersSwitch on={v.listed} onChange={(x) => set('listed', x)} />
          <label className="hm-check">
            <input type="checkbox" checked={v.publish} onChange={(e) => set('publish', e.target.checked)} /> Open for applications now
          </label>
        </div>
      </div>
    </Drawer>
  );
}

/* ---------------------------------------------------------------------- edit job */

/** BR-HIR-048: change a job's details while it is a draft, open or on hold. Title, company, department, location,
    positions, budget and hiring manager stay with the requisition; the recruiter and the status have their own
    buttons. Only the fields that changed are sent, with the updatedAt read (409 job.changed when someone else saved
    first). The designation is fixed once someone was hired on the job. */
export function ServerEditJobDrawer({ job, onClose, onDone }: { job: ServerJobDetail | null; onClose: () => void; onDone: (j: ServerJobDetail) => void }) {
  return job ? <EditJobForm key={job.updatedAt} job={job} onClose={onClose} onDone={onDone} /> : null;
}

function EditJobForm({ job, onClose, onDone }: { job: ServerJobDetail; onClose: () => void; onDone: (j: ServerJobDetail) => void }) {
  const { designations } = useOrg();
  const people = usePeople();
  const feedback = useFeedbackForms();
  const desigs = designations.filter((d) => d.departmentId === job.department.id);
  const [v, setV] = useState({
    designationId: job.designation?.id ?? '',
    description: job.description,
    skills: job.skills.join(', '),
    expMin: String(job.expMin),
    expMax: String(job.expMax),
    qualifications: job.qualifications,
    panelIds: job.panel.map((p) => p.id),
    referralEligible: job.referralEligible,
    listed: job.listed,
    closingDate: job.closingDate,
    feedbackFormId: job.candidateFeedback.form?.id ?? '',
    feedbackRounds: job.candidateFeedback.rounds.length ? job.candidateFeedback.rounds : ROUNDS,
  });
  const [attempted, setAttempted] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const set = <K extends keyof typeof v>(k: K, val: (typeof v)[K]) => setV((p) => ({ ...p, [k]: val }));

  const locked = job.filled > 0;
  const today = todayISO();
  const expMin = Number(v.expMin);
  const expMax = Number(v.expMax);
  const skills = [...new Set(v.skills.split(',').map((s) => s.trim()).filter(Boolean))];

  const errors: Record<string, string> = {};
  if (!v.description.trim()) errors.description = 'Add a job description.';
  if (!skills.length) errors.skills = 'List at least one key skill.';
  else if (skills.length > 30 || skills.some((s) => s.length > 60)) errors.skills = 'Up to 30 skills of 60 characters each.';
  if (!Number.isInteger(expMin) || expMin < 0 || expMin > 50 || v.expMin.trim() === '') errors.expMin = 'Enter the minimum years (0–50).';
  if (!Number.isInteger(expMax) || expMax > 50 || v.expMax.trim() === '' || expMax < expMin) errors.expMax = 'Maximum is below the minimum.';
  if (!v.panelIds.length) errors.panelIds = 'Add at least one interviewer.';
  else if (v.panelIds.length > 20) errors.panelIds = 'Up to 20 interviewers.';
  if (!v.closingDate) errors.closingDate = 'Choose a closing date.';
  else if (v.closingDate !== job.closingDate && v.closingDate < today) errors.closingDate = 'Choose today or a later date.';
  if (v.feedbackFormId && !v.feedbackRounds.length) errors.feedbackRounds = 'Tick at least one round, or choose None.';
  const shown = (k: string) => (attempted ? errors[k] : undefined);

  // Only what changed goes to the server (left out = unchanged).
  const sameSet = (a: string[], b: string[]) => a.length === b.length && [...a].sort().join() === [...b].sort().join();
  const body: UpdateJobBody = { updatedAt: job.updatedAt };
  if (v.designationId && v.designationId !== (job.designation?.id ?? '')) body.designationId = v.designationId;
  if (v.description.trim() !== job.description) body.description = v.description.trim();
  if (skills.join('\n') !== job.skills.join('\n')) body.skills = skills;
  if (expMin !== job.expMin) body.expMin = expMin;
  if (expMax !== job.expMax) body.expMax = expMax;
  if (v.qualifications.trim() !== job.qualifications) body.qualifications = v.qualifications.trim();
  if (!sameSet(v.panelIds, job.panel.map((p) => p.id))) body.panelIds = v.panelIds;
  if (v.referralEligible !== job.referralEligible) body.referralEligible = v.referralEligible;
  if (v.listed !== job.listed) body.listed = v.listed;
  if (v.closingDate !== job.closingDate) body.closingDate = v.closingDate;
  if (v.feedbackFormId !== (job.candidateFeedback.form?.id ?? '')) body.candidateFeedbackFormId = v.feedbackFormId || null;
  if (v.feedbackFormId && v.feedbackRounds.join() !== job.candidateFeedback.rounds.join()) body.candidateFeedbackRounds = v.feedbackRounds;
  const changed = Object.keys(body).length > 1;
  const passed = job.closingDate < today && v.closingDate === job.closingDate;

  const submit = async () => {
    setAttempted(true);
    if (Object.keys(errors).length || busy) return;
    if (!changed) return onClose();
    setBusy(true);
    setError('');
    try {
      onDone(await jobsApi.update(job.id, body));
    } catch (e) {
      setError(errorMessage(e));
      setBusy(false);
    }
  };

  return (
    <Drawer
      open
      onClose={onClose}
      title={`Edit ${job.code}`}
      description={`${job.title} · ${job.department.name} · title, positions, budget and hiring manager come from ${job.requisition.code}`}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" disabled={busy} onClick={submit}>
            {busy ? 'Saving…' : 'Save changes'}
          </Button>
        </>
      }
    >
      {error && (
        <div className="tx-err" style={{ marginBottom: 12 }}>
          {error}
        </div>
      )}
      <div className="form-grid hm-form">
        <Fg label="Designation" hint={locked ? 'Fixed: someone was already hired on this job.' : 'Used to prefill onboarding for the hire.'} full>
          <select value={v.designationId} disabled={locked} onChange={(e) => set('designationId', e.target.value)}>
            {!v.designationId && <option value="">From the requisition</option>}
            {job.designation && !desigs.some((d) => d.id === job.designation!.id) && <option value={job.designation.id}>{job.designation.name}</option>}
            {desigs.map((d) => (
              <option key={d.id} value={d.id}>
                {d.title}
              </option>
            ))}
          </select>
        </Fg>
        <Fg label="Job description" required error={shown('description')} full hint="One responsibility per line.">
          <textarea rows={6} maxLength={5000} value={v.description} onChange={(e) => set('description', e.target.value)} style={TEXTAREA_STYLE} />
        </Fg>
        <Fg label="Key skills" required error={shown('skills')} hint="Separate with commas." full>
          <input value={v.skills} onChange={(e) => set('skills', e.target.value)} placeholder="Cisco, Fortinet, SD-WAN" />
        </Fg>
        <Fg label="Experience from (years)" required error={shown('expMin')}>
          <input type="number" min={0} max={50} value={v.expMin} onChange={(e) => set('expMin', e.target.value)} />
        </Fg>
        <Fg label="Experience to (years)" required error={shown('expMax')}>
          <input type="number" min={0} max={50} value={v.expMax} onChange={(e) => set('expMax', e.target.value)} />
        </Fg>
        <Fg label="Qualifications" full>
          <input value={v.qualifications} maxLength={500} onChange={(e) => set('qualifications', e.target.value)} placeholder="e.g. CCNA or higher" />
        </Fg>
        <Fg label="Interview panel" required error={shown('panelIds')} hint="Interviews already scheduled keep their panel." full>
          <ServerPanelPicker people={people} value={v.panelIds} onChange={(x) => set('panelIds', x)} known={job.panel} />
        </Fg>
        <Fg
          label="Closing date"
          required
          error={shown('closingDate')}
          hint={passed ? 'This date has passed: choose a new one before opening or resuming the job.' : 'The job closes by itself the day after this date.'}
        >
          <DateField value={v.closingDate} min={today} onChange={(e) => set('closingDate', e.target.value)} />
        </Fg>
        <div className="fg hm-checks">
          <label className="hm-check">
            <input type="checkbox" checked={v.referralEligible} onChange={(e) => set('referralEligible', e.target.checked)} /> Open to employee referrals
          </label>
          <CareersSwitch on={v.listed} onChange={(x) => set('listed', x)} />
        </div>
        <FeedbackSetting
          forms={feedback.forms}
          loadError={feedback.error}
          formId={v.feedbackFormId}
          rounds={v.feedbackRounds}
          kept={job.candidateFeedback.form?.archived ? job.candidateFeedback.form : null}
          error={shown('feedbackRounds')}
          onForm={(id) => set('feedbackFormId', id)}
          onRounds={(x) => set('feedbackRounds', x)}
        />
      </div>
    </Drawer>
  );
}

/* ---------------------------------------------------------------------- recruiter */

export function ServerRecruiterDrawer({ job, onClose, onDone }: { job: ServerJob | null; onClose: () => void; onDone: (j: ServerJobDetail) => void }) {
  return job ? <RecruiterForm key={job.id} job={job} onClose={onClose} onDone={onDone} /> : null;
}

function RecruiterForm({ job, onClose, onDone }: { job: ServerJob; onClose: () => void; onDone: (j: ServerJobDetail) => void }) {
  const people = usePeople();
  const [pool, setPool] = useState<RecruiterPool | null>(null);
  const [who, setWho] = useState(job.recruiter?.id ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    let live = true;
    jobsApi
      .recruiters()
      .then((p) => live && setPool(p))
      .catch((e) => live && setError(errorMessage(e)));
    return () => {
      live = false;
    };
  }, []);
  // From the Talent Acquisition team once there is one; otherwise anyone active. The current recruiter stays listed.
  const options = useMemo(() => {
    const list = (pool?.pool.length ? pool.pool : (people ?? [])).map(option);
    if (job.recruiter && !list.some((o) => o.value === job.recruiter!.id)) list.unshift({ value: job.recruiter.id, label: job.recruiter.name, meta: job.recruiter.employeeCode });
    return list;
  }, [pool, people, job.recruiter]);

  const save = async () => {
    if (!who) return setError('Choose a recruiter.');
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      onDone(await jobsApi.setRecruiter(job.id, who));
    } catch (e) {
      setError(errorMessage(e));
      setBusy(false);
    }
  };

  return (
    <Drawer
      open
      onClose={onClose}
      title={job.recruiter ? 'Change recruiter' : 'Choose recruiter'}
      description={`${job.code} · ${job.title}`}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" disabled={busy || !pool} onClick={save}>
            Save
          </Button>
        </>
      }
    >
      {error && <div className="tx-err" style={{ marginBottom: 12 }}>{error}</div>}
      <div className="form-grid hm-form">
        <Fg label="Recruiter" required hint="Runs this job: screening, scheduling and offers." full>
          <SearchSelect options={options} value={who} onChange={setWho} placeholder={pool ? 'Search recruiter…' : 'Loading…'} />
        </Fg>
      </div>
    </Drawer>
  );
}
