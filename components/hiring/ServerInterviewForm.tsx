'use client';

import { useEffect, useState } from 'react';
import { DateField } from '@/components/ui/DateField';
import { Drawer } from '@/components/ui/Drawer';
import { Button } from '@/components/ui/Card';
import { SearchSelect } from '@/components/ui/SearchSelect';
import { Fg, TEXTAREA_STYLE, TZ_LABEL, useHiringLocation } from '@/components/hiring/HiringBits';
import { ServerPanelPicker } from '@/components/hiring/ServerJobForm';
import { errorMessage } from '@/lib/api';
import { can } from '@/lib/access';
import { usePermissions } from '@/lib/auth';
import { addDays, todayISO } from '@/lib/dates';
import { type PickPerson, jobsApi } from '@/lib/jobsApi';
import type { PersonRef } from '@/lib/requisitionsApi';
import { ROUND_OF, STAGE_OF, type ServerRound, type ServerStage, candidatesApi } from '@/lib/candidatesApi';
import { useStageMailPrompt } from '@/components/hiring/StageMailPrompt';
import { MODE_OF, type ServerInterview, type ServerMode, interviewsApi } from '@/lib/interviewsApi';

/* Schedule or reschedule an interview against the backend (local development), as InterviewDrawer in
   HiringForms.tsx. The time is typed in the job location's local time. The server refuses a time in the past, an empty
   panel, a link that is not https and a candidate who left the pipeline, and its message is shown. A panel clash is
   only a warning (GET /hiring/interviews/clashes, names only). Creating Teams meetings and the invitation email are
   not connected yet: paste the meeting link. */

/** The application to schedule for, when it is already known (pipeline, candidate profile). */
export interface InterviewTarget {
  applicationId: string;
  candidateName: string;
  jobId: string;
  jobTitle: string;
  stage: ServerStage;
  /** Location id, e.g. Dubai: the time is its local time. */
  locationId: string;
}

const ROUNDS = Object.keys(ROUND_OF) as ServerRound[];
const MODES = Object.keys(MODE_OF) as ServerMode[];
const DURATIONS = [30, 45, 60, 90, 120];
const PANEL_MAX = 10;
const NOTES_MAX = 2000;
/** Candidates per stage in the picker. */
const SEARCH_SIZE = 10;
/** Still before the offer: an interview can be scheduled. */
const SCHEDULABLE: ServerStage[] = ['APPLIED', 'SCREENING', 'TECHNICAL_INTERVIEW', 'HR_INTERVIEW'];
const WAITING_FIRST = [...SCHEDULABLE].reverse();

export const canScheduleFor = (a: { stage: ServerStage; exit: string | null }) => !a.exit && SCHEDULABLE.includes(a.stage);
const defaultRound = (stage?: ServerStage): ServerRound => (stage === 'HR_INTERVIEW' ? 'HR' : 'TECHNICAL');
const targetOf = (i: ServerInterview): InterviewTarget => ({
  applicationId: i.application.id,
  candidateName: i.candidate.name,
  jobId: i.job.id,
  jobTitle: i.job.title,
  stage: i.application.stage,
  locationId: i.location.id,
});

export function ServerInterviewDrawer({ open, target, interview, onClose, onDone }: { open: boolean; target?: InterviewTarget; interview?: ServerInterview; onClose: () => void; onDone: (i: ServerInterview, rescheduled: boolean) => void }) {
  // The invitation email waiting to be confirmed opens after the drawer closes (HIRING_PLAN §3.4).
  const mail = useStageMailPrompt();
  return (
    <>
      {open && (
        <InterviewForm
          key={interview?.id ?? target?.applicationId ?? 'new'}
          target={interview ? targetOf(interview) : target}
          interview={interview}
          onClose={onClose}
          onDone={(i, rescheduled) => {
            onDone(i, rescheduled);
            mail.prompt(i.mail);
          }}
        />
      )}
      {mail.dialog}
    </>
  );
}

function InterviewForm({ target, interview, onClose, onDone }: { target?: InterviewTarget; interview?: ServerInterview; onClose: () => void; onDone: (i: ServerInterview, rescheduled: boolean) => void }) {
  const perms = usePermissions() ?? [];
  const { loc } = useHiringLocation();
  const checksClashes = can(perms, 'hiring:recruiting:interviews', 'add');
  const [chosen, setChosen] = useState<InterviewTarget | undefined>(target);
  const [v, setV] = useState({
    round: interview?.round ?? defaultRound(target?.stage),
    date: interview?.date ?? addDays(todayISO(), 1),
    time: interview?.time ?? '10:00',
    durationMin: String(interview?.durationMin ?? 60),
    mode: interview?.mode ?? ('TEAMS' as ServerMode),
    panelIds: interview?.panel.map((p) => p.id) ?? [],
    link: interview?.link ?? '',
    notes: '',
  });
  // Names of people already on the panel, before the people list arrives.
  const [known, setKnown] = useState<PersonRef[]>(interview?.panel ?? []);
  const [people, setPeople] = useState<PickPerson[] | null>(null);
  const [peopleError, setPeopleError] = useState('');
  const [search, setSearch] = useState<string | null>(null);
  const [searching, setSearching] = useState(true);
  const [found, setFound] = useState<InterviewTarget[]>([]);
  const [clashes, setClashes] = useState<{ key: string; names: string[] }>({ key: '', names: [] });
  const [attempted, setAttempted] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const set = <K extends keyof typeof v>(k: K, val: (typeof v)[K]) => setV((p) => ({ ...p, [k]: val }));

  useEffect(() => {
    let live = true;
    jobsApi
      .people()
      .then((p) => live && setPeople(p))
      .catch((e) => {
        if (!live) return;
        setPeople([]);
        setPeopleError(errorMessage(e));
      });
    return () => {
      live = false;
    };
  }, []);

  // A new interview starts with the job's interview panel (as the local form does).
  const jobId = interview ? undefined : chosen?.jobId;
  useEffect(() => {
    if (!jobId) return;
    let live = true;
    jobsApi
      .get(jobId)
      .then((j) => {
        if (!live) return;
        setKnown((k) => [...k, ...j.panel]);
        setV((p) => ({ ...p, panelIds: j.panel.map((x) => x.id).slice(0, PANEL_MAX) }));
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [jobId]);

  // The candidate picker searches the server once the typing pauses. Only candidates waiting for an interview here: one
  // query per stage before the offer (the list filters one stage at a time), furthest stage first as the local form sorts.
  useEffect(() => {
    if (target || search === null) return;
    let live = true;
    const t = setTimeout(() => {
      Promise.all(
        WAITING_FIRST.map((stage) => candidatesApi.list({ q: search.trim() || undefined, stage, locationId: loc, page: 1, pageSize: SEARCH_SIZE })),
      )
        .then((lists) => {
          if (!live) return;
          const seen = new Set<string>();
          const out: InterviewTarget[] = [];
          for (const c of lists.flatMap((r) => r.items)) {
            for (const a of c.applications.filter(canScheduleFor)) {
              if (seen.has(a.id)) continue;
              seen.add(a.id);
              out.push({ applicationId: a.id, candidateName: c.name, jobId: a.job.id, jobTitle: a.job.title, stage: a.stage, locationId: c.location.id });
            }
          }
          setFound(out);
          setSearching(false);
        })
        .catch(() => {
          if (!live) return;
          setFound([]);
          setSearching(false);
        });
    }, 300);
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [search, target, loc]);

  // The clash warning, asked again when the time or the panel changes; an answer for other details is not shown.
  const panelKey = v.panelIds.join(',');
  const appId = chosen?.applicationId;
  const excludeId = interview?.id;
  const clashKey = checksClashes && appId && v.date && v.time && panelKey ? [appId, v.date, v.time, v.durationMin, panelKey].join('|') : '';
  useEffect(() => {
    if (!clashKey) return;
    const [applicationId, date, time, durationMin, ids] = clashKey.split('|');
    let live = true;
    const t = setTimeout(() => {
      interviewsApi
        .clashes({ applicationId, date, time, durationMin: Number(durationMin), panelIds: ids.split(','), excludeId })
        .then((c) => live && setClashes({ key: clashKey, names: c.map((p) => p.name) }))
        .catch(() => live && setClashes({ key: clashKey, names: [] }));
    }, 400);
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [clashKey, excludeId]);
  const clashNames = clashes.key === clashKey ? clashes.names : [];

  const options = [...(chosen && !found.some((f) => f.applicationId === chosen.applicationId) ? [chosen] : []), ...found].map((f) => ({
    value: f.applicationId,
    label: f.candidateName,
    meta: `${f.jobTitle} · ${STAGE_OF[f.stage]}`,
  }));

  const errors: Record<string, string> = {};
  if (!chosen) errors.app = 'Choose a candidate.';
  if (!v.date) errors.date = 'Choose a date.';
  else if (v.date < todayISO() && !interview) errors.date = 'The date is in the past.';
  if (!v.time) errors.time = 'Choose a time.';
  if (!v.panelIds.length) errors.panelIds = 'Add at least one panel member.';
  else if (v.panelIds.length > PANEL_MAX) errors.panelIds = `At most ${PANEL_MAX} panel members.`;
  if (v.link.trim() && !/^https:\/\/\S+$/i.test(v.link.trim())) errors.link = 'Enter a full meeting link starting with https://';
  const shown = (k: string) => (attempted ? errors[k] : undefined);

  const save = async () => {
    setAttempted(true);
    if (Object.keys(errors).length || !chosen || busy) return;
    setBusy(true);
    setError('');
    const when = { date: v.date, time: v.time, durationMin: Number(v.durationMin), mode: v.mode, panelIds: v.panelIds };
    try {
      if (interview) onDone(await interviewsApi.reschedule(interview.id, { ...when, link: v.link.trim() }), true);
      else onDone(await interviewsApi.schedule({ applicationId: chosen.applicationId, round: v.round, ...when, link: v.link.trim() || undefined, notes: v.notes.trim() || undefined }), false);
    } catch (e) {
      setError(errorMessage(e));
      setBusy(false);
    }
  };

  return (
    <Drawer
      open
      onClose={onClose}
      title={interview ? 'Reschedule interview' : 'Schedule interview'}
      description={chosen ? `${chosen.candidateName} · ${chosen.jobTitle}` : 'Pick the candidate, round and panel.'}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" onClick={save} disabled={busy}>
            {busy ? 'Saving…' : interview ? 'Save new time' : 'Schedule'}
          </Button>
        </>
      }
    >
      {error && <div className="tx-err" style={{ marginBottom: 12 }}>{error}</div>}
      <div className="form-grid hm-form">
        <Fg label="Candidate" required error={shown('app')} full>
          {target ? (
            <input value={`${target.candidateName} · ${target.jobTitle}`} readOnly style={{ background: 'var(--bg)' }} />
          ) : (
            <SearchSelect
              options={options}
              value={chosen?.applicationId ?? ''}
              onChange={(id) => {
                const f = found.find((x) => x.applicationId === id);
                if (!f) return;
                setChosen(f);
                set('round', defaultRound(f.stage));
              }}
              onSearch={(q) => {
                // The same text again (reopening the list) asks nothing new.
                if (q === search) return;
                setSearch(q);
                setSearching(true);
              }}
              placeholder="Search candidate or job…"
              emptyText={searching ? 'Searching…' : search?.trim() ? 'No waiting candidate matches' : `No candidate in ${loc} is waiting for an interview`}
            />
          )}
        </Fg>
        <Fg label="Round" required>
          <select value={v.round} disabled={!!interview} onChange={(e) => set('round', e.target.value as ServerRound)}>
            {ROUNDS.map((r) => (
              <option key={r} value={r}>
                {ROUND_OF[r]}
              </option>
            ))}
          </select>
        </Fg>
        <Fg label="Mode" required>
          <select value={v.mode} onChange={(e) => set('mode', e.target.value as ServerMode)}>
            {MODES.map((m) => (
              <option key={m} value={m}>
                {MODE_OF[m]}
              </option>
            ))}
          </select>
        </Fg>
        <Fg label="Date" required error={shown('date')}>
          <DateField value={v.date} min={interview ? undefined : todayISO()} onChange={(e) => set('date', e.target.value)} />
        </Fg>
        <Fg label="Time" required error={shown('time')} hint={chosen ? (TZ_LABEL[chosen.locationId] ?? 'Local time at the job’s location') : undefined}>
          <input type="time" value={v.time} onChange={(e) => set('time', e.target.value)} />
        </Fg>
        <Fg label="Duration">
          <select value={v.durationMin} onChange={(e) => set('durationMin', e.target.value)}>
            {DURATIONS.map((m) => (
              <option key={m} value={m}>
                {m} minutes
              </option>
            ))}
          </select>
        </Fg>
        <Fg label={v.mode === 'TEAMS' ? 'Meeting link' : 'Meeting link (optional)'} error={shown('link')} hint={v.mode === 'TEAMS' ? 'Paste the Teams meeting link from your calendar.' : undefined}>
          <input value={v.link} maxLength={500} onChange={(e) => set('link', e.target.value)} placeholder="https://" />
        </Fg>
        <Fg label="Panel" required error={shown('panelIds')} hint={peopleError ? `The people list could not be loaded: ${peopleError}` : undefined} full>
          <ServerPanelPicker people={people} value={v.panelIds} onChange={(x) => set('panelIds', x)} known={known} />
        </Fg>
        {clashNames.length > 0 && (
          <div className="fg full">
            <div className="note-box hm-warn">
              <div>
                {clashNames.join(', ')} {clashNames.length === 1 ? 'has' : 'have'} another interview at this time. You can still schedule it.
              </div>
            </div>
          </div>
        )}
        {!interview && (
          <Fg label="Notes for the panel" full>
            <textarea rows={3} value={v.notes} maxLength={NOTES_MAX} onChange={(e) => set('notes', e.target.value)} style={TEXTAREA_STYLE} />
          </Fg>
        )}
      </div>
    </Drawer>
  );
}
