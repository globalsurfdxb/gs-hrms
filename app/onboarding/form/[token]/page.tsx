'use client';

import { DateField } from '@/components/ui/DateField';
import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import { useParams } from 'next/navigation';
import { CareersFrame } from '@/components/hiring/Careers';
import { Fg, TEXTAREA_STYLE } from '@/components/hiring/HiringBits';
import { API_ENABLED, ApiError, errorMessage } from '@/lib/api';
import { BLOOD_GROUPS, EMAIL_RE, GENDERS, MARITAL_STATUSES, NATIONALITIES, ibanError, ifscError, indiaAccountError, phoneOk } from '@/lib/options';
import { ENTITY_NAME } from '@/lib/org';
import { COMPANIES } from '@/lib/data';
import { companyOfOffer } from '@/lib/hiringLetters';
import { useHiring } from '@/lib/hiringStore';
import type { EducationRow, EmergencyRow, ExperienceRow, FamilyRow } from '@/lib/employeeStore';
import { todayISO } from '@/lib/dates';
import { docRequestFor, receivedForJoining, useDocRequests } from '@/lib/hiringDocs';
import { JoiningForm, blankJoiningForm, inviteByToken, markOpened, saveFormDraft, submitForm, useInvites } from '@/lib/onboardingForms';
import { EMERGENCY_GROUPS } from '@/lib/profilesApi';
import { JOINER_SECRETS, type JoinerDocumentSlot, type JoinerSave, type JoiningFormPage as ServerPage, joinerProblems, publicJoiningFormApi } from '@/lib/publicJoiningFormApi';

const useMounted = () => useSyncExternalStore(() => () => {}, () => true, () => false);
const long = (iso: string) => new Date(`${iso.slice(0, 10)}T00:00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });

/** The new joiner's own page, reached from the email HR sent. No sign-in: the link is the key. They fill in their
    details, which HR then reviews and uses to fill the onboarding. With the backend (API_ENABLED) the form lives on
    the server (/api/public/joining-form, the token in a header); otherwise in this browser's demo store. */
export default function JoiningFormPage() {
  const { token } = useParams<{ token: string }>();
  return API_ENABLED ? <ServerJoiningForm token={token} /> : <LocalJoiningForm token={token} />;
}

/** Where the form's answers come from and go to: the demo store, or the backend. */
interface FormSource {
  name: string;
  company: string;
  joiningDate: string | null;
  dueDate: string;
  india: boolean;
  /** "Dubai, UAE", or the work location's name. */
  locationLabel: string;
  /** The personal email HR has, shown as the placeholder. */
  emailHint?: string;
  initial: JoiningForm;
  /** Papers HR verified before the offer, not asked for again. */
  received: Record<string, string[]>;
  /** File fields, the photo and the Documents section. */
  uploads: boolean;
  /** On the backend, the papers are stored at once in the onboarding's document slots; the demo records names only. */
  papers?: ServerPapers;
  /** Previous PF member id and EPS eligibility (on the backend HR fills those in). */
  pfHistory: boolean;
  /** Secrets that already hold a saved value: they are not shown again, and need typing only to change them. */
  saved: ReadonlySet<string>;
  /** Milliseconds after the last change before saving. */
  saveDelay: number;
  persist: (d: JoiningForm) => PersistResult | Promise<PersistResult>;
  /** The final answers (names filled in, phones as local digits). */
  submit: (d: JoiningForm) => SubmitOutcome | Promise<SubmitOutcome>;
}
type PersistResult = 'saved' | 'unchanged' | { error: string };

/** The joiner's papers on the backend (BR-ONB-025): each one goes into the onboarding's document slot as soon as it is
    picked. The joiner can replace or remove their own file until they submit; one the HR team has shows as received. */
interface ServerPapers {
  slots: JoinerDocumentSlot[];
  /** null when stored, else the reason it was not. */
  upload: (slot: string, file: File) => Promise<string | null>;
  remove: (slot: string) => Promise<string | null>;
}
/** `problems`: the server's reasons by field key of this form (`dob`, `emA.mobile`, `edu.0.institution`…). */
type SubmitOutcome = { ok: true } | { ok: false; error: string; problems?: Record<string, string> };

/** The demo: the invite and its answers live in this browser. */
function LocalJoiningForm({ token }: { token: string }) {
  const mounted = useMounted();
  const invites = useInvites();
  const hiring = useHiring();
  const docReqs = useDocRequests();
  const found = mounted ? inviteByToken(invites, token) : undefined;
  // The company the offer is from. Forms sent before it was recorded look it up from the offer.
  const offer = found ? hiring.offers.find((o) => o.id === found.offerId) : undefined;
  const company = found?.company ?? COMPANIES.find((c) => c.id === (offer ? companyOfOffer(hiring, offer) : undefined))?.name ?? ENTITY_NAME;
  const invite = found ? { ...found, company } : undefined;
  const foot = `${company} · This page is private to you. Your details are only used for your employment record.`;

  useEffect(() => {
    if (invite?.status === 'Sent') markOpened(token);
  }, [token, invite?.status]);

  if (!mounted) return <CareersFrame minimal title="Joining details" foot={foot}>{null}</CareersFrame>;
  if (!invite)
    return (
      <CareersFrame minimal title="Joining details" foot={foot}>
        <div className="cr-card cr-empty">
          <h2>This link is not valid</h2>
          <p>It may be mistyped or no longer active. Please contact the HR team at {ENTITY_NAME}, who can send you a new one.</p>
        </div>
      </CareersFrame>
    );
  if (invite.status === 'Submitted')
    return (
      <CareersFrame minimal title="Joining details" foot={foot}>
        <div className="cr-card cr-done">
          <div className="cr-done-ic" aria-hidden>
            ✓
          </div>
          <h2>Thank you, {invite.name.split(' ')[0]}</h2>
          <p>Your details were received{invite.submittedAt ? ` on ${long(invite.submittedAt)}` : ''}. Our HR team will review them and be in touch about your first day{invite.joiningDate ? ` on ${long(invite.joiningDate)}` : ''}.</p>
        </div>
      </CareersFrame>
    );
  // Papers HR already verified before the offer are not asked for again.
  const received = receivedForJoining(offer ? docRequestFor(docReqs, offer.applicationId) : undefined);
  const india = invite.location === 'Kochi';
  const source: FormSource = {
    name: invite.name,
    company: invite.company,
    joiningDate: invite.joiningDate || null,
    dueDate: invite.dueDate,
    india,
    locationLabel: india ? 'Kochi, India' : 'Dubai, UAE',
    emailHint: invite.toPersonal,
    initial: (() => {
      const base = invite.data ?? blankJoiningForm();
      return base.fv.personalEmail === undefined && invite.toPersonal ? { ...base, fv: { ...base.fv, personalEmail: invite.toPersonal } } : base;
    })(),
    received,
    uploads: true,
    pfHistory: true,
    saved: NONE_SAVED,
    saveDelay: 700,
    persist: (d) => {
      saveFormDraft(invite.token, d);
      return 'saved';
    },
    submit: (d) => {
      const r = submitForm(invite.token, d);
      return r.ok ? { ok: true } : { ok: false, error: r.error };
    },
  };
  return <FormBody key={invite.id} source={source} foot={foot} />;
}

const NONE_SAVED: ReadonlySet<string> = new Set();

/* ------------------------------------------------------------------------------------------------ the backend */

type ServerState =
  | { kind: 'loading' }
  | { kind: 'invalid' }
  | { kind: 'error'; message: string }
  | { kind: 'done'; name: string; company: string | null; submittedAt: string | null; joiningDate: string | null }
  | { kind: 'open'; page: ServerPage };

const PRIVATE = 'This page is private to you. Your details are only used for your employment record.';

/** The joiner's form on the backend. Every invalid, replaced, stopped or closed link is the same "not valid" page. */
function ServerJoiningForm({ token }: { token: string }) {
  const [state, setState] = useState<ServerState>({ kind: 'loading' });
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let live = true;
    publicJoiningFormApi
      .open(token)
      .then((p) => {
        if (!live) return;
        setState(p.status === 'SUBMITTED' ? { kind: 'done', name: p.name, company: p.company, submittedAt: p.submittedAt, joiningDate: p.joiningDate } : { kind: 'open', page: p });
      })
      .catch((e: unknown) => live && setState(goneState(e) ?? { kind: 'error', message: e instanceof ApiError && e.status === 429 ? 'Too many attempts in a short time. Wait a minute, then try again.' : errorMessage(e) }));
    return () => {
      live = false;
    };
  }, [token, attempt]);

  const company = state.kind === 'open' ? state.page.company : state.kind === 'done' ? state.company : null;
  const foot = company ? `${company} · ${PRIVATE}` : PRIVATE;
  if (state.kind === 'loading') return <CareersFrame minimal title="Joining details" foot={foot}>{null}</CareersFrame>;
  if (state.kind === 'invalid')
    return (
      <CareersFrame minimal title="Joining details" foot={foot}>
        <div className="cr-card cr-empty">
          <h2>This link is not valid</h2>
          <p>It may be mistyped, replaced by a newer link, or no longer active. Please contact the HR team who sent it; they can send you a new one.</p>
        </div>
      </CareersFrame>
    );
  if (state.kind === 'error')
    return (
      <CareersFrame minimal title="Joining details" foot={foot}>
        <div className="cr-card cr-empty">
          <h2>The form could not be opened</h2>
          <p>{state.message}</p>
          <button type="button" className="btn primary" onClick={() => setAttempt((n) => n + 1)}>
            Try again
          </button>
        </div>
      </CareersFrame>
    );
  if (state.kind === 'done')
    return (
      <CareersFrame minimal title="Joining details" foot={foot}>
        <div className="cr-card cr-done">
          <div className="cr-done-ic" aria-hidden>
            ✓
          </div>
          <h2>Thank you{state.name ? `, ${state.name.split(' ')[0]}` : ''}</h2>
          <p>Your details were received{state.submittedAt ? ` on ${long(state.submittedAt)}` : ''}. Our HR team will review them and be in touch about your first day{state.joiningDate ? ` on ${long(state.joiningDate)}` : ''}.</p>
        </div>
      </CareersFrame>
    );
  const p = state.page;
  return (
    <ServerFormBody
      page={p}
      token={token}
      foot={foot}
      onGone={(next) => setState(next.kind === 'done' ? { ...next, name: p.name, company: p.company, joiningDate: p.joiningDate } : next)}
    />
  );
}

/** A dead link (404) or a form already submitted (409), as the page to show; null for any other error. */
function goneState(e: unknown): ServerState | null {
  if (!(e instanceof ApiError)) return null;
  if (e.status === 404) return { kind: 'invalid' };
  if (e.code === 'joining_form.submitted') return { kind: 'done', name: '', company: null, submittedAt: null, joiningDate: null };
  return null;
}

const PERSONAL_KEYS = ['firstName', 'middleName', 'lastName', 'personalMobile', 'personalEmail', 'nationality', 'nationalityOther', 'gender', 'maritalStatus', 'bloodGroup', 'currentAddress', 'permanentAddress'] as const;
const IDENTITY_TEXT = ['passportName', 'aadhaarName', 'panName'] as const;
const IDENTITY_SECRETS = ['passportNumber', 'emiratesId', 'aadhaar', 'pan'] as const;
const BANK_TEXT = ['bankName', 'accountName', 'branchCode', 'branchName', 'pfEnrolled', 'uanMobile'] as const;
const BANK_SECRETS = ['accountNumber', 'uan'] as const;

const strings = (o: object | undefined) => Object.fromEntries(Object.entries(o ?? {}).filter(([, v]) => typeof v === 'string' && v !== '')) as Record<string, string>;
const someFilled = (r: object, ignore: string[] = []) => Object.entries(r).some(([k, x]) => !ignore.includes(k) && String(x ?? '').trim() !== '');
/** The form picks months for jobs; the server keeps days. */
const toDay = (month: string) => (/^\d{4}-\d{2}$/.test(month) ? `${month}-01` : month);
const toMonth = (day: string) => (/^\d{4}-\d{2}-\d{2}$/.test(day) ? day.slice(0, 7) : day);

/** The server's answers as this form's state. Secrets never come back: their fields start empty. */
function fromServer(p: ServerPage): JoiningForm {
  const a = p.answers;
  const blank = blankJoiningForm();
  const row = (r: EmergencyRow | undefined): EmergencyRow[] => [r ? { group: r.group, name: r.name, relationship: r.relationship, mobile: r.mobile } : { group: '', name: '', relationship: '', mobile: '' }];
  return {
    dob: a.personal.dob ?? '',
    fv: { maritalStatus: 'Single', ...strings({ ...a.personal, dob: undefined }), ...strings({ ...a.identity, passportExpiry: undefined }), ...strings(a.bank) },
    emA: row(a.emergency[0]),
    emB: row(a.emergency[1]),
    edu: a.education.length ? a.education.map((r) => ({ qualification: r.qualification, institution: r.institution, course: r.course, field: r.field, startYear: r.startYear, endYear: r.endYear })) : blank.edu,
    exp: a.experience.map((r) => ({ company: r.company, title: r.title, location: r.location, from: toMonth(r.from), to: toMonth(r.to), mode: r.mode || 'Onsite' })),
    fam: a.family.length ? a.family.map((r) => ({ name: r.name, relationship: r.relationship, occupation: r.occupation, dob: r.dob })) : undefined,
    passportExpiry: a.identity.passportExpiry ?? '',
    docs: {},
    declared: a.declared,
  };
}

/** This form's state as the server's sections: only the fields the joiner fills in (unknown keys are refused), and a
    secret only when typed (left out, the saved value stays). The second emergency contact goes only once started, so
    the server's row indexes match this form's. */
function toServer(d: JoiningForm, india: boolean) {
  const pick = (keys: readonly string[]) => Object.fromEntries(keys.filter((k) => d.fv[k] !== undefined).map((k) => [k, d.fv[k]]));
  const typed = (keys: readonly string[]) => Object.fromEntries(keys.filter((k) => (d.fv[k] ?? '').trim() !== '').map((k) => [k, d.fv[k]]));
  const groups = EMERGENCY_GROUPS[india ? 'india' : 'uae'];
  const contact = (r: EmergencyRow | undefined, i: number) => ({ group: groups[i], name: r?.name ?? '', relationship: r?.relationship ?? '', mobile: r?.mobile ?? '' });
  const second = d.emB[0];
  return {
    personal: { ...pick(PERSONAL_KEYS), dob: d.dob },
    identity: { ...pick(IDENTITY_TEXT), ...typed(IDENTITY_SECRETS), passportExpiry: d.passportExpiry },
    bank: { ...pick(BANK_TEXT), ...typed(BANK_SECRETS) },
    emergency: [contact(d.emA[0], 0), ...(second && someFilled(second, ['group']) ? [contact(second, 1)] : [])],
    education: d.edu.map((r) => ({ qualification: r.qualification, institution: r.institution, course: r.course, field: r.field ?? '', startYear: r.startYear, endYear: r.endYear })),
    experience: d.exp.map((r) => ({ company: r.company, title: r.title, location: r.location, from: toDay(r.from), to: toDay(r.to), mode: r.mode || 'Onsite' })),
    family: (d.fam ?? []).map((r) => ({ name: r.name, relationship: r.relationship, occupation: r.occupation, dob: r.dob ?? '' })),
    declared: d.declared,
  } satisfies Required<JoinerSave>;
}

/** A server problem's field (`personal.dob`, `emergency.1.mobile`, `education.0.institution`) as this form's key. */
function formKey(field: string): string | null {
  const [section, a, b] = field.split('.');
  if (section === 'declared') return 'declared';
  if (section === 'documents') return ({ passport: 'passportSides', aadhaar: 'aadhaarSides', 'passport-photo': 'photo' } as Record<string, string>)[a ?? ''] ?? null;
  if (section === 'emergency') return a === '0' || a === '1' ? `${a === '0' ? 'emA' : 'emB'}.${b}` : null;
  const rows: Record<string, string> = { education: 'edu', experience: 'exp', family: 'fam' };
  if (rows[section]) return b ? `${rows[section]}.${a}.${b}` : null;
  return section === 'personal' || section === 'identity' || section === 'bank' ? (a ?? null) : null;
}

/** Saves only the sections that changed since the last save, one save at a time. */
function ServerFormBody({ page, token, foot, onGone }: { page: ServerPage; token: string; foot: string; onGone: (s: ServerState) => void }) {
  const india = page.location.template === 'INDIA';
  const [initial] = useState(() => fromServer(page));
  const [saved, setSaved] = useState<ReadonlySet<string>>(() => new Set(JOINER_SECRETS.filter((k) => page.saved[k])));
  // Each section as last sent; it starts as the form opened, so opening the page saves nothing.
  const [opened] = useState(() => Object.fromEntries(Object.entries(toServer(initial, india)).map(([k, v]) => [k, JSON.stringify(v)])));
  const last = useRef<Record<string, string>>(opened);
  const queue = useRef<Promise<unknown>>(Promise.resolve());
  // A backend without the joiner's papers (before BR-ONB-025) sends no list: the form then takes no files, as before.
  const takesPapers = Array.isArray(page.documents);
  const [slots, setSlots] = useState<JoinerDocumentSlot[]>(page.documents ?? []);

  /** One paper at a time per slot; the answer is the joiner's slots as they are now. */
  const paperCall = async (call: () => Promise<{ documents: JoinerDocumentSlot[] }>): Promise<string | null> => {
    try {
      setSlots((await call()).documents);
      return null;
    } catch (e) {
      const gone = goneState(e);
      if (gone && !(e instanceof ApiError && e.code === 'document.not_found')) {
        onGone(gone);
        return null;
      }
      if (e instanceof ApiError && e.code === 'joining_form.document_received') {
        // The HR team filled it meanwhile: show it as received.
        void publicJoiningFormApi.open(token).then((p) => setSlots(p.documents ?? []), () => undefined);
      }
      if (e instanceof ApiError && e.status === 429) return 'Too many files in a short time. Wait a minute, then try again.';
      return errorMessage(e);
    }
  };
  const papers: ServerPapers = {
    slots,
    upload: (slot, file) => paperCall(() => publicJoiningFormApi.uploadDocument(token, slot, file)),
    remove: (slot) => paperCall(() => publicJoiningFormApi.removeDocument(token, slot)),
  };

  const persist = (d: JoiningForm): Promise<PersistResult> => {
    const run = queue.current.then(async (): Promise<PersistResult> => {
      const all = toServer(d, india);
      const changed = Object.entries(all).filter(([k, v]) => JSON.stringify(v) !== last.current[k]);
      if (!changed.length) return 'unchanged';
      try {
        await publicJoiningFormApi.save(token, Object.fromEntries(changed) as JoinerSave);
      } catch (e) {
        const gone = goneState(e);
        if (gone) onGone(gone);
        return { error: e instanceof ApiError && e.status === 429 ? 'Saving is paused for a moment (too many saves in a row). It will try again shortly.' : `Not saved yet: ${errorMessage(e)}` };
      }
      for (const [k, v] of changed) last.current[k] = JSON.stringify(v);
      // A secret just saved stays saved when its field is cleared later (left out of a save, it keeps its value).
      const typedNow = [...Object.keys(all.identity), ...Object.keys(all.bank)].filter((k) => (JOINER_SECRETS as readonly string[]).includes(k));
      if (typedNow.length) setSaved((s) => (typedNow.every((k) => s.has(k)) ? s : new Set([...s, ...typedNow])));
      return 'saved';
    });
    queue.current = run.catch(() => undefined);
    return run;
  };

  const submit = async (d: JoiningForm): Promise<SubmitOutcome> => {
    await queue.current;
    try {
      await publicJoiningFormApi.submit(token, toServer(d, india));
      onGone({ kind: 'done', name: page.name, company: page.company, submittedAt: new Date().toISOString(), joiningDate: page.joiningDate });
      return { ok: true };
    } catch (e) {
      const problems = joinerProblems(e);
      if (problems) {
        const byKey: Record<string, string> = {};
        const other: string[] = [];
        for (const pr of problems) {
          const k = formKey(pr.field);
          if (k && !byKey[k]) byKey[k] = `${pr.message}.`;
          else if (!k) other.push(pr.message);
        }
        return { ok: false, error: other.length ? `Please check: ${other.join('; ')}.` : '', problems: byKey };
      }
      const gone = goneState(e);
      if (gone) {
        onGone(gone);
        return { ok: true };
      }
      return { ok: false, error: e instanceof ApiError && e.status === 429 ? 'Too many attempts in a short time. Wait a minute, then submit again.' : errorMessage(e) };
    }
  };

  const source: FormSource = {
    name: page.name,
    company: page.company ?? 'your new employer',
    joiningDate: page.joiningDate,
    dueDate: page.dueDate,
    india,
    locationLabel: page.location.name,
    initial,
    received: {},
    uploads: takesPapers,
    papers: takesPapers ? papers : undefined,
    pfHistory: false,
    saved,
    saveDelay: 2000,
    persist,
    submit,
  };
  return <FormBody source={source} foot={foot} />;
}

const blankEdu = (): EducationRow => ({ qualification: '', institution: '', course: '', field: '', startYear: '', endYear: '' });
const blankFam = (): FamilyRow => ({ name: '', relationship: '', occupation: '', dob: '' });

/** First, middle and last name from a full name: first word, last word, anything between. */
const splitName = (full: string) => {
  const w = full.trim().split(/\s+/).filter(Boolean);
  return { firstName: w[0] ?? '', lastName: w.length > 1 ? w[w.length - 1] : '', middleName: w.length > 2 ? w.slice(1, -1).join(' ') : '' };
};

/** Picks one document. Files are recorded by name only until file storage is connected. A paper HR already verified
    before the offer is shown as received instead. */
function FileField({ name, label, file, onFile, got, tag }: { name: string; label: string; file: string; onFile: (n: string) => void; got?: string[]; tag?: 'Required' | 'Optional' }) {
  const [problem, setProblem] = useState('');
  if (got)
    return (
      <div className="jf-doc got">
        <span>{label}</span>
        <small>✓ Received and verified: {got.join(', ')}</small>
      </div>
    );
  return (
    <label className="jf-doc" data-doc={name}>
      <span>
        {label}
        {tag && <i className={`ds-tag ${tag === 'Required' ? 'req' : ''}`}>{tag}</i>}
      </span>
      <input
        type="file"
        accept=".pdf,.jpg,.jpeg,.png"
        onChange={(e) => {
          const picked = e.target.files?.[0];
          e.target.value = '';
          if (!picked) return;
          if (!/\.(pdf|jpe?g|png)$/i.test(picked.name)) return setProblem('Use a PDF, JPG or PNG file.');
          if (picked.size > 10 * 1024 * 1024) return setProblem('The file is larger than 10 MB.');
          setProblem('');
          onFile(picked.name);
        }}
      />
      {file && <small>✓ {file}</small>}
      {problem && <small style={{ color: 'var(--danger)' }}>{problem}</small>}
    </label>
  );
}

const kb = (bytes: number) => (bytes >= 1024 * 1024 ? `${(bytes / (1024 * 1024)).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`);

/** One paper on the backend: stored in the onboarding as soon as it is picked (BR-ONB-025); the joiner can replace or
    remove their own file until they submit, never download it. A paper the HR team already has shows as received. */
function ServerFileField({ slot, label, tag, papers }: { slot: JoinerDocumentSlot; label: string; tag?: 'Required' | 'Optional'; papers: ServerPapers }) {
  const [busy, setBusy] = useState<'' | 'upload' | 'remove'>('');
  const [problem, setProblem] = useState('');
  if (slot.state === 'RECEIVED')
    return (
      <div className="jf-doc got" data-doc={slot.slot}>
        <span>{label}</span>
        <small>✓ The HR team already has this document</small>
      </div>
    );
  const types = slot.imageOnly ? 'JPG or PNG' : 'PDF, JPG or PNG';
  const run = async (what: 'upload' | 'remove', call: () => Promise<string | null>) => {
    setBusy(what);
    setProblem((await call()) ?? '');
    setBusy('');
  };
  return (
    <div className="jf-doc" data-doc={slot.slot}>
      <label style={{ display: 'grid', gap: 6, cursor: busy ? 'default' : 'pointer' }}>
        <span>
          {label}
          {tag && <i className={`ds-tag ${tag === 'Required' ? 'req' : ''}`}>{tag}</i>}
        </span>
        <input
          type="file"
          accept={slot.imageOnly ? '.jpg,.jpeg,.png' : '.pdf,.jpg,.jpeg,.png'}
          disabled={!!busy}
          aria-label={slot.file ? `${label}: replace the file` : `${label}: choose a file`}
          onChange={(e) => {
            const picked = e.target.files?.[0];
            e.target.value = '';
            if (!picked) return;
            if (!(slot.imageOnly ? /\.(jpe?g|png)$/i : /\.(pdf|jpe?g|png)$/i).test(picked.name)) return setProblem(`Use a ${types} file.`);
            if (picked.size > 10 * 1024 * 1024) return setProblem('The file is larger than 10 MB.');
            void run('upload', () => papers.upload(slot.slot, picked));
          }}
        />
      </label>
      {busy && <small style={{ color: 'var(--muted)' }}>{busy === 'upload' ? 'Uploading…' : 'Removing…'}</small>}
      {!busy && slot.file && (
        <small>
          ✓ {slot.file.fileName} · {kb(slot.file.sizeBytes)} ·{' '}
          <button type="button" className="lnk" onClick={() => void run('remove', () => papers.remove(slot.slot))} aria-label={`Remove ${slot.file.fileName}`}>
            Remove
          </button>
        </small>
      )}
      {problem && <small style={{ color: 'var(--danger)' }}>{problem}</small>}
    </div>
  );
}

const blankExp = (): ExperienceRow => ({ company: '', location: '', from: '', to: '', title: '', mode: 'Onsite' });

/** Rows per list the server keeps (education, jobs, family). */
const MAX_ROWS = 20;

function FormBody({ source, foot }: { source: FormSource; foot: string }) {
  const { india, received, uploads, papers } = source;
  const invite = { name: source.name, company: source.company, joiningDate: source.joiningDate, dueDate: source.dueDate };
  const [d, setD] = useState<JoiningForm>(source.initial);
  const [attempted, setAttempted] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [save, setSave] = useState<{ at: string | null; error: string; n: number }>({ at: null, error: '', n: 0 });
  const [retry, setRetry] = useState(0);
  /** The server's reasons from the last submit, while nothing has changed since. */
  const [serverErrs, setServerErrs] = useState<{ at: string; errors: Record<string, string> } | null>(null);

  const f = (k: string) => d.fv[k] ?? '';
  const setF = (k: string, v: string) => setD((p) => ({ ...p, fv: { ...p.fv, [k]: v } }));
  /** A secret with a saved value and nothing typed: the saved value stays. */
  const kept = (k: string) => source.saved.has(k) && !f(k).trim();
  const secretHint = (k: string, hint?: string) => (kept(k) ? 'Saved. Leave it empty to keep it, or type it again to change it.' : hint);
  const secretPlaceholder = (k: string) => (kept(k) ? '•••••••• (saved)' : undefined);

  // Keep what they have typed, so they can close the page and come back to it.
  const snapshot = JSON.stringify(d);
  const src = useRef(source);
  const savedSnap = useRef(snapshot);
  const latest = useRef(d);
  useLayoutEffect(() => {
    src.current = source;
    latest.current = d;
  });
  useEffect(() => {
    let live = true;
    const t = setTimeout(async () => {
      const r = await src.current.persist(JSON.parse(snapshot) as JoiningForm);
      if (typeof r === 'object') {
        if (live) setSave((s) => ({ ...s, error: r.error, n: s.n + 1 }));
        return;
      }
      savedSnap.current = snapshot;
      if (r === 'saved') setSave((s) => ({ ...s, at: new Date().toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }), error: '' }));
      else setSave((s) => (s.error ? { ...s, error: '' } : s));
    }, src.current.saveDelay);
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [snapshot, retry]);
  // A save that failed is tried again a little later, also when nothing more is typed.
  useEffect(() => {
    if (!save.n) return;
    const t = setTimeout(() => setRetry((n) => n + 1), 15000);
    return () => clearTimeout(t);
  }, [save.n]);
  // Leaving before the last change is saved asks first.
  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => {
      if (savedSnap.current !== JSON.stringify(latest.current)) e.preventDefault();
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, []);

  const fam = d.fam ?? [blankFam()];
  /** The names HR's earlier document check uses for the papers that have their own place in this form. */
  const eduDoc = india ? 'Highest Educational Certificate' : 'Attested Educational Certificate';
  const expDoc = india ? 'Experience / Relieving Letters' : 'Experience Letters';
  /** Papers that have no place of their own above. Passport, Aadhaar, PAN, certificates and letters are attached there. */
  const docs: { name: string; required?: boolean }[] = india
    ? [{ name: 'Passport Size Photo', required: true }, { name: 'Casual Photo' }, { name: 'Passbook / Bank Statement' }, { name: 'Insurance Document' }]
    : [{ name: 'Passport Size Photo', required: true }, { name: 'Casual Photo' }, { name: 'Emirates ID' }, { name: 'Residence Visa' }, { name: 'Medical Insurance E-Card' }];
  /** The backend's slots that have no place of their own above (BR-ONB-025). */
  const PLACED = ['passport-front', 'passport-back', 'aadhaar-front', 'aadhaar-back', 'pan-card', 'education-certificate'];
  const slotOf = (slot: string) => papers?.slots.find((x) => x.slot === slot);
  /** A paper's upload box: the demo records the file's name (`name`), the backend stores it in the slot (`slot`). */
  const paper = (name: string, slot: string, label: string, got?: string[], tag?: 'Required' | 'Optional') => {
    if (!papers) return <FileField name={name} label={label} file={f(`docFile.${name}`)} onFile={(n) => setF(`docFile.${name}`, n)} got={got} tag={tag} />;
    const s = slotOf(slot);
    return s ? <ServerFileField slot={s} label={label} tag={tag} papers={papers} /> : null;
  };
  const hasPaper = (name: string, slot: string) => (papers ? (slotOf(slot)?.state ?? 'EMPTY') !== 'EMPTY' : !!f(`docFile.${name}`));
  // India names are asked in three parts; they start from the name HR has on record.
  const split = splitName(invite.name);
  const nm = (k: 'firstName' | 'middleName' | 'lastName') => (d.fv[k] !== undefined ? d.fv[k] : split[k]);
  const fullNow = india ? [nm('firstName'), nm('middleName'), nm('lastName')].map((t) => t.trim()).filter(Boolean).join(' ') : invite.name;
  /** Name as per passport / Aadhaar / PAN: suggested from the name above until it is edited. */
  const idName = (k: 'passportName' | 'aadhaarName' | 'panName' | 'accountName') => (d.fv[k] !== undefined ? d.fv[k] : fullNow);

  /* Everything the onboarding wizard needs from the joiner is required here too: personal email, identity numbers, the
     bank account (typed twice) with IFSC and branch for India or a valid IBAN for the UAE, and PF details for India.
     A field left empty is flagged once they try to submit; a wrong format is flagged as soon as it is typed. */
  const errors: Record<string, string> = {};
  const blank = new Set<string>();
  const need = (k: string, msg: string) => {
    errors[k] = msg;
    blank.add(k);
  };
  const bad = (k: string, msg: string) => {
    errors[k] = msg;
  };
  const today = todayISO();
  const hasDigit = (s: string) => /\d/.test(s);
  const filled = (r: object, ignore: string[] = []) => Object.entries(r).some(([k, x]) => !ignore.includes(k) && String(x ?? '').trim() !== '');
  // The wizard keeps local numbers (10 digits in India, 9 in the UAE). Joiners may type the country code or a leading 0.
  const digitsWanted = india ? 10 : 9;
  const countryCode = india ? '91' : '971';
  const localDigits = (raw: string) => {
    let x = raw.replace(/\D/g, '');
    if (x.length > digitsWanted && x.startsWith(countryCode)) x = x.slice(countryCode.length);
    if (x.length === digitsWanted + 1 && x.startsWith('0')) x = x.slice(1);
    return x;
  };
  const localOk = (raw: string) => /^[+\d][\d\s\-()]*$/.test(raw.trim()) && localDigits(raw).length === digitsWanted;
  const mobileMsg = `Enter a valid ${digitsWanted}-digit mobile number, with or without +${countryCode}.`;
  const ageOn = (iso: string) => {
    const [y, m, day] = iso.split('-').map(Number);
    const t = new Date();
    return t.getFullYear() - y - (t.getMonth() + 1 < m || (t.getMonth() + 1 === m && t.getDate() < day) ? 1 : 0);
  };

  // about you
  if (india) {
    if (!nm('firstName').trim()) need('firstName', 'Enter your first name.');
    else if (hasDigit(nm('firstName'))) bad('firstName', 'A name does not contain numbers.');
    if (hasDigit(nm('middleName'))) bad('middleName', 'A name does not contain numbers.');
    if (!nm('lastName').trim()) need('lastName', 'Enter your last name.');
    else if (hasDigit(nm('lastName'))) bad('lastName', 'A name does not contain numbers.');
  }
  if (!d.dob) need('dob', 'Enter your date of birth.');
  else if (d.dob > today) bad('dob', 'Your date of birth cannot be in the future.');
  else if (ageOn(d.dob) < 18) bad('dob', 'You must be at least 18 years old.');
  if (!f('gender')) need('gender', 'Choose one.');
  if (!f('nationality')) need('nationality', 'Choose your nationality.');
  if (f('nationality') === 'Other' && !f('nationalityOther').trim()) need('nationalityOther', 'Enter your nationality.');
  if (!f('personalMobile').trim()) need('personalMobile', 'Enter your mobile number.');
  else if (!localOk(f('personalMobile'))) bad('personalMobile', mobileMsg);
  if (!f('personalEmail').trim()) need('personalEmail', 'Enter your personal email address.');
  else if (!EMAIL_RE.test(f('personalEmail').trim())) bad('personalEmail', 'That does not look like an email address.');
  if (!f('currentAddress').trim()) need('currentAddress', 'Enter your current address.');
  else if (f('currentAddress').trim().length < 8) bad('currentAddress', 'Enter the full address.');

  // identity
  if (india) {
    if (!idName('aadhaarName').trim()) need('aadhaarName', 'Enter your name as printed on the Aadhaar card.');
    if (!f('aadhaar').trim()) {
      if (!kept('aadhaar')) need('aadhaar', 'Enter your Aadhaar number.');
    } else if (!/^\d{12}$/.test(f('aadhaar').replace(/\s/g, ''))) bad('aadhaar', 'An Aadhaar number has 12 digits.');
    if (!idName('panName').trim()) need('panName', 'Enter your name as printed on the PAN card.');
    if (!f('pan').trim()) {
      if (!kept('pan')) need('pan', 'Enter your PAN.');
    } else if (!/^[A-Z]{5}[0-9]{4}[A-Z]$/.test(f('pan').trim().toUpperCase())) bad('pan', 'A PAN looks like ABCDE1234F.');
    if (uploads && !received['Aadhaar Card'] && hasPaper('Aadhaar Card', 'aadhaar-front') !== hasPaper('Aadhaar Card (Back)', 'aadhaar-back')) bad('aadhaarSides', 'Attach both sides of the Aadhaar card.');
  } else {
    if (!f('passportNumber').trim() && !kept('passportNumber')) need('passportNumber', 'Enter your passport number.');
    if (f('emiratesId').trim() && !/^784-\d{4}-\d{7}-\d$/.test(f('emiratesId').trim())) bad('emiratesId', 'The format is 784-YYYY-NNNNNNN-N.');
  }
  const hasPassport = !!f('passportNumber').trim() || kept('passportNumber');
  if (hasPassport) {
    if (f('passportNumber').trim() && !/^[A-Za-z0-9]{6,9}$/.test(f('passportNumber').trim())) bad('passportNumber', 'A passport number has 6 to 9 letters and digits.');
    if (!d.passportExpiry) need('passportExpiry', 'Enter the passport expiry date.');
  }
  if (d.passportExpiry && d.passportExpiry < today) bad('passportExpiry', 'This passport has expired.');
  if (uploads && !received['Passport Copy'] && hasPaper('Passport Copy', 'passport-front') !== hasPaper('Passport Copy (Back)', 'passport-back')) bad('passportSides', india ? 'Attach both the front and the back page of the passport.' : 'Attach both the photo page and the last page of the passport.');

  // bank
  if (!f('bankName').trim()) need('bankName', 'Enter your bank name.');
  if (!idName('accountName').trim()) need('accountName', 'Enter the account holder name.');
  const squash = (x: string) => x.replace(/\s/g, '').toUpperCase();
  if (!f('accountNumber').trim()) {
    if (!kept('accountNumber')) need('accountNumber', india ? 'Enter your account number.' : 'Enter your IBAN.');
  } else {
    const e = india ? indiaAccountError(f('accountNumber')) : ibanError(f('accountNumber'));
    if (e) bad('accountNumber', e);
  }
  // A saved account number needs no second entry until it is typed again.
  const confirmTyped = f('accountNumberConfirm').trim() !== '';
  const accountMatches = confirmTyped && squash(f('accountNumberConfirm')) === squash(f('accountNumber'));
  if (!confirmTyped && !kept('accountNumber')) need('accountConfirm', india ? 'Type the account number again to confirm it.' : 'Type the IBAN again to confirm it.');
  else if (confirmTyped && !accountMatches) bad('accountConfirm', india ? 'The two account numbers do not match.' : 'The two IBANs do not match.');
  if (india) {
    if (!f('branchCode').trim()) need('branchCode', 'Enter the IFSC code.');
    else {
      const e = ifscError(f('branchCode'));
      if (e) bad('branchCode', e);
    }
    if (!f('branchName').trim()) need('branchName', 'Enter the branch name.');
    if (!f('pfEnrolled')) need('pfEnrolled', 'Choose Yes or No.');
    if (f('pfEnrolled') === 'Yes') {
      if (!f('uan').trim()) {
        if (!kept('uan')) need('uan', 'Enter your UAN, since you are already enrolled in PF.');
      } else if (!/^\d{12}$/.test(f('uan').replace(/\s/g, ''))) bad('uan', 'A UAN has 12 digits.');
      if (!f('uanMobile').trim()) need('uanMobile', 'Enter the mobile number linked to your UAN.');
      else if (!localOk(f('uanMobile'))) bad('uanMobile', mobileMsg);
    }
  }

  // emergency contacts: the first is required; the second only needs to be complete when started
  (['emA', 'emB'] as const).forEach((key) => {
    const r = d[key][0] ?? { group: '', name: '', relationship: '', mobile: '' };
    if (key === 'emB' && !filled(r, ['group'])) return;
    if (!r.name.trim()) need(`${key}.name`, 'Enter the contact’s name.');
    else if (hasDigit(r.name)) bad(`${key}.name`, 'A name does not contain numbers.');
    if (!r.relationship.trim()) need(`${key}.relationship`, 'Enter how they are related to you.');
    if (!r.mobile.trim()) need(`${key}.mobile`, 'Enter the contact’s mobile number.');
    else if (key === 'emA' || india ? !localOk(r.mobile) : !phoneOk(r.mobile)) bad(`${key}.mobile`, key === 'emA' || india ? mobileMsg : 'Enter a valid mobile number, 7 to 15 digits, with the country code.');
    else if (localOk(f('personalMobile')) && localDigits(r.mobile) === localDigits(f('personalMobile'))) bad(`${key}.mobile`, 'Give a number other than your own.');
  });

  // education, experience and family: optional, but a started entry must be complete and sensible
  const thisYear = new Date().getFullYear();
  d.edu.forEach((r, i) => {
    if (!filled(r)) return;
    if (!r.qualification.trim()) need(`edu.${i}.qualification`, 'Enter the qualification.');
    if (!r.institution.trim()) need(`edu.${i}.institution`, 'Enter the school or university.');
    const yearBad = (y: string) => !/^\d{4}$/.test(y) || Number(y) < 1950 || Number(y) > thisYear + 6;
    if (r.startYear.trim() && yearBad(r.startYear.trim())) bad(`edu.${i}.startYear`, 'Enter a 4-digit year.');
    if (r.endYear.trim() && yearBad(r.endYear.trim())) bad(`edu.${i}.endYear`, 'Enter a 4-digit year.');
    else if (r.startYear.trim() && r.endYear.trim() && Number(r.endYear) < Number(r.startYear)) bad(`edu.${i}.endYear`, 'The end year is before the start year.');
  });
  d.exp.forEach((r, i) => {
    if (!filled(r, ['mode'])) return;
    if (!r.company.trim()) need(`exp.${i}.company`, 'Enter the company name.');
    if (!r.title.trim()) need(`exp.${i}.title`, 'Enter your job title.');
    if (!r.from) need(`exp.${i}.from`, 'Enter when you started.');
    else if (r.from.slice(0, 7) > today.slice(0, 7)) bad(`exp.${i}.from`, 'The start date is in the future.');
    if (r.from && r.to && r.to < r.from) bad(`exp.${i}.to`, 'The end date is before the start date.');
  });
  fam.forEach((r, i) => {
    if (!filled(r)) return;
    if (!r.name.trim()) need(`fam.${i}.name`, 'Enter the name.');
    else if (hasDigit(r.name)) bad(`fam.${i}.name`, 'A name does not contain numbers.');
    if (!r.relationship.trim()) need(`fam.${i}.relationship`, 'Enter the relationship.');
    if (r.dob && r.dob > today) bad(`fam.${i}.dob`, 'The date of birth cannot be in the future.');
  });

  if (uploads && !hasPaper('Passport Size Photo', 'passport-photo') && !d.docs['Passport Size Photo']) need('photo', 'Attach a passport size photo.');
  if (!d.declared) need('declared', 'Please confirm the details are correct.');
  // What the server found at the last submit, on the fields that still hold what was sent.
  if (serverErrs?.at === snapshot) for (const [k, m] of Object.entries(serverErrs.errors)) errors[k] ??= m;
  const invalid = Object.keys(errors).length;
  const shown = (k: string) => (attempted || !blank.has(k) ? errors[k] : undefined);
  const has = (...keys: string[]) => Object.keys(errors).some((k) => keys.some((p) => k === p || k.startsWith(`${p}.`)));
  const steps: { id: string; label: string; done: boolean; optional?: boolean }[] = [
    { id: 'about', label: 'About you', done: !has('firstName', 'middleName', 'lastName', 'dob', 'gender', 'nationality', 'nationalityOther', 'personalMobile', 'personalEmail', 'currentAddress') },
    // Required in both locations: India needs Aadhaar and PAN, the UAE a passport (number and expiry date).
    { id: 'identity', label: 'Identity', done: !has('aadhaarName', 'panName', 'aadhaar', 'pan', 'aadhaarSides', 'passportSides', 'passportNumber', 'passportExpiry', 'emiratesId') && (india || hasPassport) },
    { id: 'bank', label: 'Bank details', done: !has('bankName', 'accountName', 'accountNumber', 'accountConfirm', 'branchName', 'branchCode', 'pfEnrolled', 'uan', 'uanMobile') },
    { id: 'emergency', label: 'Emergency contacts', done: !has('emA', 'emB') },
    { id: 'education', label: 'Education', optional: true, done: d.edu.some((r) => r.qualification.trim() || r.institution.trim()) && !has('edu') },
    { id: 'experience', label: 'Work experience', optional: true, done: d.exp.some((r) => r.company.trim()) && !has('exp') },
    { id: 'family', label: 'Family', optional: true, done: fam.some((r) => r.name.trim()) && !has('fam') },
    ...(uploads ? [{ id: 'documents', label: 'Documents', done: !errors.photo }] : []),
    { id: 'confirm', label: 'Confirm and submit', done: !errors.declared },
  ];
  const banner = attempted && invalid ? `${invalid} ${invalid === 1 ? 'detail needs' : 'details need'} your attention. ${invalid === 1 ? 'It is' : 'They are'} marked below.${error ? ` ${error}` : ''}` : error;
  const required = steps.filter((st) => !st.optional);
  const doneCount = required.filter((st) => st.done).length;
  const pct = Math.round((doneCount / required.length) * 100);

  const toFirstProblem = () => setTimeout(() => document.querySelector('[aria-invalid="true"], .fm-err')?.scrollIntoView({ block: 'center', behavior: 'smooth' }), 0);
  const submit = async () => {
    if (busy) return;
    setAttempted(true);
    if (Object.keys(errors).length) {
      setError('');
      toFirstProblem();
      return;
    }
    const earlier = Object.fromEntries(Object.entries(received).map(([k, v]) => [k, `${v.join(', ')} (verified earlier)`]));
    const names: Record<string, string> = { accountName: idName('accountName').trim(), ...(india ? { aadhaarName: idName('aadhaarName').trim(), panName: idName('panName').trim(), ...(hasPassport || d.fv.passportName !== undefined ? { passportName: idName('passportName').trim() } : {}) } : {}) };
    const parts: Record<string, string> = india ? { firstName: nm('firstName').trim(), middleName: nm('middleName').trim(), lastName: nm('lastName').trim() } : {};
    const phones: Record<string, string> = { personalMobile: localDigits(f('personalMobile')), ...(f('uanMobile').trim() ? { uanMobile: localDigits(f('uanMobile')) } : {}) };
    const contact = (row: EmergencyRow | undefined, local: boolean): EmergencyRow[] => (row ? [{ ...row, mobile: local ? localDigits(row.mobile) : row.mobile.trim() }] : []);
    setBusy(true);
    setError('');
    const r = await source.submit({ ...d, fv: { ...d.fv, ...names, ...parts, ...phones }, emA: contact(d.emA[0], true), emB: contact(d.emB[0], india), fam, docs: { ...d.docs, ...earlier } });
    setBusy(false);
    if (r.ok) return;
    setError(r.error || (r.problems && Object.keys(r.problems).length ? '' : 'Your details could not be sent. Please try again.'));
    if (r.problems && Object.keys(r.problems).length) {
      setServerErrs({ at: snapshot, errors: r.problems });
      toFirstProblem();
    }
  };

  const setRow = <T extends object>(rows: T[], i: number, patch: Partial<T>) => rows.map((r, n) => (n === i ? { ...r, ...patch } : r));

  return (
    <CareersFrame
      wide
      minimal
      title="Joining details"
      foot={foot}
      hero={
        <section className="jh">
          <span className="cr2-blob b1" aria-hidden />
          <span className="cr2-blob b2" aria-hidden />
          <div className="jh-in">
            <div className="jh-copy">
              <span className="cr2-pill">
                <i /> Welcome to {invite.company}
              </span>
              <h1>
                Complete your joining details, <em>{invite.name.split(' ')[0]}</em>
              </h1>
              <p>This takes about 10 minutes. Your answers save as you type, so you can pause and return to this same link at any time.</p>
            </div>
            <dl className="jh-facts">
              <div>
                <dt>Joining date</dt>
                <dd>{invite.joiningDate ? long(invite.joiningDate) : 'To be confirmed'}</dd>
              </div>
              <div>
                <dt>Please finish by</dt>
                <dd>{long(invite.dueDate)}</dd>
              </div>
              <div>
                <dt>Work location</dt>
                <dd>{source.locationLabel}</dd>
              </div>
            </dl>
          </div>
        </section>
      }
    >
      <div className="jf-layout">
        <aside className="jf-side" aria-label="Form progress">
          <div className="jf-prog">
            <div className="jf-prog-top">
              <b>{pct}%</b>
              <span>
                {doneCount} of {required.length} required sections done
              </span>
            </div>
            <div className="jf-bar" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}>
              <i style={{ width: `${pct}%` }} />
            </div>
          </div>
          <nav className="jf-steps">
            {steps.map((st, i) => (
              <a key={st.id} href={`#jf-${st.id}`} className={st.done ? 'done' : ''}>
                <span className="jf-dot">{st.done ? '✓' : i + 1}</span>
                <span className="jf-st-t">
                  {st.label}
                  {st.optional && <small>Optional</small>}
                </span>
              </a>
            ))}
          </nav>
          <p className="jf-saved" role="status" style={save.error ? { color: 'var(--danger)' } : undefined}>
            {save.error || (save.at ? `Saved automatically at ${save.at}` : 'Saved automatically as you type')}
          </p>
        </aside>
      <div className="jf">
        <p className="jf-note">
          Fill in what you can now. Your answers are saved as you type, so you can close this page and come back to the same link. Fields marked * are required.
        </p>
        {banner && (
          <div className="tx-err" role="alert" style={{ marginBottom: 12 }}>
            {banner}
          </div>
        )}

        <section className="cr-card jf-sec" id="jf-about">
          <h2>About you</h2>
          <div className="form-grid hm-form">
            {india ? (
              <>
                <Fg label="First name" required error={shown('firstName')}>
                  <input value={nm('firstName')} onChange={(e) => setF('firstName', e.target.value)} autoComplete="given-name" />
                </Fg>
                <Fg label="Middle name" error={shown('middleName')}>
                  <input value={nm('middleName')} onChange={(e) => setF('middleName', e.target.value)} autoComplete="additional-name" />
                </Fg>
                <Fg label="Last name" required error={shown('lastName')}>
                  <input value={nm('lastName')} onChange={(e) => setF('lastName', e.target.value)} autoComplete="family-name" />
                </Fg>
              </>
            ) : (
              <Fg label="Full name">
                <input value={invite.name} readOnly style={{ background: 'var(--bg)' }} />
              </Fg>
            )}
            <Fg label="Date of birth" required error={shown('dob')}>
              <DateField value={d.dob} onChange={(e) => setD({ ...d, dob: e.target.value })} />
            </Fg>
            <Fg label="Gender" required error={shown('gender')}>
              <select value={f('gender')} onChange={(e) => setF('gender', e.target.value)}>
                <option value="">Select…</option>
                {GENDERS.map((g) => (
                  <option key={g}>{g}</option>
                ))}
              </select>
            </Fg>
            <Fg label="Marital status">
              <select value={f('maritalStatus')} onChange={(e) => setF('maritalStatus', e.target.value)}>
                {MARITAL_STATUSES.map((g) => (
                  <option key={g}>{g}</option>
                ))}
              </select>
            </Fg>
            <Fg label="Blood group">
              <select value={f('bloodGroup')} onChange={(e) => setF('bloodGroup', e.target.value)}>
                <option value="">Select…</option>
                {BLOOD_GROUPS.map((g) => (
                  <option key={g}>{g}</option>
                ))}
              </select>
            </Fg>
            <Fg label="Nationality" required error={shown('nationality')}>
              <select value={f('nationality')} onChange={(e) => setD({ ...d, fv: { ...d.fv, nationality: e.target.value, nationalityOther: e.target.value === 'Other' ? f('nationalityOther') : '' } })}>
                <option value="">Select nationality…</option>
                {NATIONALITIES.map((g) => (
                  <option key={g}>{g}</option>
                ))}
              </select>
            </Fg>
            {f('nationality') === 'Other' && (
              <Fg label="Your nationality" required error={shown('nationalityOther')}>
                <input value={f('nationalityOther')} onChange={(e) => setF('nationalityOther', e.target.value)} placeholder="e.g. Ethiopian" />
              </Fg>
            )}
            <Fg label="Mobile number" required error={shown('personalMobile')} hint={india ? 'e.g. +91 98765 43210' : 'e.g. +971 50 123 4567'}>
              <input type="tel" value={f('personalMobile')} onChange={(e) => setF('personalMobile', e.target.value)} autoComplete="tel" />
            </Fg>
            <Fg label="Personal email" required error={shown('personalEmail')}>
              <input type="email" value={f('personalEmail')} onChange={(e) => setF('personalEmail', e.target.value)} placeholder={source.emailHint || 'name@email.com'} autoComplete="email" />
            </Fg>
            <Fg label="Current address" required error={shown('currentAddress')} full>
              <textarea rows={2} value={f('currentAddress')} onChange={(e) => setF('currentAddress', e.target.value)} style={TEXTAREA_STYLE} />
            </Fg>
            <Fg label="Permanent address" full hint="Leave empty if it is the same as your current address.">
              <textarea rows={2} value={f('permanentAddress')} onChange={(e) => setF('permanentAddress', e.target.value)} style={TEXTAREA_STYLE} />
            </Fg>
          </div>
        </section>

        <section className="cr-card jf-sec" id="jf-identity">
          <h2>Identity</h2>
          {india ? (
            <>
              <p className="cr-sub" style={{ marginTop: 0 }}>
                Your passport (if you have one), Aadhaar and PAN.{uploads ? ' Upload both sides of the passport and the Aadhaar card.' : ''} Payroll, PF and tax filing use these.
              </p>
              <div className="id-cols">
                <div className="id-col">
                  <div className="id-h">Passport (optional)</div>
                  <Fg label="Name as per passport" hint="Exactly as printed on the passport.">
                    <input value={idName('passportName')} onChange={(e) => setF('passportName', e.target.value)} autoComplete="off" />
                  </Fg>
                  <Fg label="Passport number" required={!india} error={shown('passportNumber')} hint={secretHint('passportNumber')}>
                    <input value={f('passportNumber')} onChange={(e) => setF('passportNumber', e.target.value.toUpperCase())} placeholder={secretPlaceholder('passportNumber')} autoComplete="off" />
                  </Fg>
                  <Fg label="Passport expiry date" error={shown('passportExpiry')}>
                    <DateField value={d.passportExpiry} onChange={(e) => setD({ ...d, passportExpiry: e.target.value })} />
                  </Fg>
                  {uploads && (
                    <>
                      {paper('Passport Copy', 'passport-front', 'Passport: front page', received['Passport Copy'])}
                      {!received['Passport Copy'] && paper('Passport Copy (Back)', 'passport-back', 'Passport: back page')}
                    </>
                  )}
                  {shown('passportSides') && <div className="tx-err">{shown('passportSides')}</div>}
                </div>
                <div className="id-col">
                  <div className="id-h">Aadhaar</div>
                  <Fg label="Name as per Aadhaar" required error={shown('aadhaarName')} hint="Exactly as printed on the Aadhaar card.">
                    <input value={idName('aadhaarName')} onChange={(e) => setF('aadhaarName', e.target.value)} autoComplete="off" />
                  </Fg>
                  <Fg label="Aadhaar number" required error={shown('aadhaar')} hint={secretHint('aadhaar', '12 digits.')}>
                    <input value={f('aadhaar')} onChange={(e) => setF('aadhaar', e.target.value)} placeholder={secretPlaceholder('aadhaar')} inputMode="numeric" autoComplete="off" />
                  </Fg>
                  {uploads && (
                    <>
                      {paper('Aadhaar Card', 'aadhaar-front', 'Aadhaar card: front side', received['Aadhaar Card'])}
                      {!received['Aadhaar Card'] && paper('Aadhaar Card (Back)', 'aadhaar-back', 'Aadhaar card: back side')}
                    </>
                  )}
                  {shown('aadhaarSides') && <div className="tx-err">{shown('aadhaarSides')}</div>}
                </div>
                <div className="id-col id-pan">
                  <div className="id-h">PAN</div>
                  <Fg label="Name as per PAN" required error={shown('panName')} hint="Exactly as printed on the PAN card.">
                    <input value={idName('panName')} onChange={(e) => setF('panName', e.target.value)} autoComplete="off" />
                  </Fg>
                  <Fg label="PAN number" required error={shown('pan')} hint={secretHint('pan', 'For example ABCDE1234F.')}>
                    <input value={f('pan')} onChange={(e) => setF('pan', e.target.value.toUpperCase())} placeholder={secretPlaceholder('pan')} autoComplete="off" />
                  </Fg>
                  {uploads && paper('PAN Card', 'pan-card', 'PAN card', received['PAN Card'])}
                </div>
              </div>
            </>
          ) : (
            <div className="form-grid hm-form">
              <Fg label="Passport number" required={!india} error={shown('passportNumber')} hint={secretHint('passportNumber')}>
                <input value={f('passportNumber')} onChange={(e) => setF('passportNumber', e.target.value.toUpperCase())} placeholder={secretPlaceholder('passportNumber')} autoComplete="off" />
              </Fg>
              <Fg label="Passport expiry date" required error={shown('passportExpiry')}>
                <DateField value={d.passportExpiry} onChange={(e) => setD({ ...d, passportExpiry: e.target.value })} />
              </Fg>
              <Fg label="Emirates ID number (if you have one)" error={shown('emiratesId')} hint={secretHint('emiratesId', 'Format 784-YYYY-NNNNNNN-N.')}>
                <input value={f('emiratesId')} onChange={(e) => setF('emiratesId', e.target.value)} placeholder={secretPlaceholder('emiratesId')} autoComplete="off" />
              </Fg>
              {uploads && (
                <>
                  <div className="fg">{paper('Passport Copy', 'passport-front', 'Passport: photo page', received['Passport Copy'])}</div>
                  {!received['Passport Copy'] && <div className="fg">{paper('Passport Copy (Back)', 'passport-back', 'Passport: last page')}</div>}
                </>
              )}
              {shown('passportSides') && <div className="tx-err" style={{ gridColumn: '1 / -1' }}>{shown('passportSides')}</div>}
            </div>
          )}
        </section>

        <section className="cr-card jf-sec" id="jf-bank">
          <h2>Bank details</h2>
          <p className="cr-sub" style={{ marginTop: 0 }}>
            For your salary. {india ? 'Savings account in your own name.' : 'Your own account; an IBAN is preferred.'}
          </p>
          <div className="form-grid hm-form">
            <Fg label="Bank name" required error={shown('bankName')}>
              <input value={f('bankName')} onChange={(e) => setF('bankName', e.target.value)} />
            </Fg>
            <Fg label="Account holder name" required error={shown('accountName')} hint="Exactly as on the bank account.">
              <input value={idName('accountName')} onChange={(e) => setF('accountName', e.target.value)} autoComplete="off" />
            </Fg>
            <Fg label={india ? 'Account number' : 'IBAN / account number'} required error={shown('accountNumber')} hint={secretHint('accountNumber', india ? '9 to 18 digits, as on your passbook or cheque book.' : 'An IBAN starts with AE and has 23 characters.')}>
              <input value={f('accountNumber')} onChange={(e) => setF('accountNumber', e.target.value)} placeholder={secretPlaceholder('accountNumber')} autoComplete="off" inputMode={india ? 'numeric' : undefined} />
            </Fg>
            <Fg
              label={india ? 'Confirm account number' : 'Confirm IBAN / account number'}
              required
              error={shown('accountConfirm') ?? (confirmTyped && !accountMatches ? 'The two account numbers do not match.' : undefined)}
              hint={accountMatches && !errors.accountNumber ? '✓ Both entries match.' : 'Type it again. Pasting is turned off so we know both were typed.'}
            >
              <input
                value={f('accountNumberConfirm')}
                onChange={(e) => setF('accountNumberConfirm', e.target.value)}
                onPaste={(e) => e.preventDefault()}
                onDrop={(e) => e.preventDefault()}
                autoComplete="off"
                inputMode={india ? 'numeric' : undefined}
              />
            </Fg>
            {india && (
              <Fg label="Branch name" required error={shown('branchName')}>
                <input value={f('branchName')} onChange={(e) => setF('branchName', e.target.value)} autoComplete="off" />
              </Fg>
            )}
            <Fg label={india ? 'IFSC code' : 'SWIFT / branch code'} required={india} error={shown('branchCode')} hint={india ? 'For example HDFC0001234.' : undefined}>
              <input value={f('branchCode')} onChange={(e) => setF('branchCode', india ? e.target.value.toUpperCase() : e.target.value)} autoComplete="off" />
            </Fg>
          </div>
          {india && (
            <>
              <h3 style={{ margin: '20px 0 10px' }}>PF details</h3>
              <div className="form-grid hm-form">
                <Fg label="Already enrolled in PF?" required error={shown('pfEnrolled')}>
                  <select value={f('pfEnrolled')} onChange={(e) => setF('pfEnrolled', e.target.value)}>
                    <option value="">Select…</option>
                    <option>Yes</option>
                    <option>No</option>
                  </select>
                </Fg>
                {f('pfEnrolled') === 'Yes' && (
                  <>
                    <Fg label="UAN number" required error={shown('uan')} hint={secretHint('uan', '12 digits.')}>
                      <input value={f('uan')} onChange={(e) => setF('uan', e.target.value)} placeholder={secretPlaceholder('uan')} inputMode="numeric" autoComplete="off" />
                    </Fg>
                    <Fg label="Registered mobile number linked to UAN" required error={shown('uanMobile')}>
                      <input type="tel" value={f('uanMobile')} onChange={(e) => setF('uanMobile', e.target.value)} autoComplete="off" />
                    </Fg>
                    {source.pfHistory && (
                      <>
                        <Fg label="Previous PF member ID" hint="If available">
                          <input value={f('pfMemberId')} onChange={(e) => setF('pfMemberId', e.target.value.toUpperCase())} autoComplete="off" />
                        </Fg>
                        <Fg label="EPS eligibility" hint="If applicable">
                          <select value={f('epsEligibility')} onChange={(e) => setF('epsEligibility', e.target.value)}>
                            <option value="">Select…</option>
                            <option>Eligible</option>
                            <option>Not eligible</option>
                            <option>Not sure</option>
                          </select>
                        </Fg>
                      </>
                    )}
                  </>
                )}
              </div>
            </>
          )}
        </section>

        <section className="cr-card jf-sec" id="jf-emergency">
          <h2>Emergency contacts</h2>
          {[
            { key: 'emA' as const, title: india ? 'Primary contact' : 'Contact in the UAE', required: true },
            { key: 'emB' as const, title: india ? 'Alternate contact' : 'Contact in your home country', required: false },
          ].map(({ key, title, required }) => (
            <div key={key} className="jf-group">
              <h3>
                {title}
                {required ? ' *' : ''}
              </h3>
              <div className="form-grid hm-form">
                <Fg label="Name" required={required} error={shown(`${key}.name`)}>
                  <input value={d[key][0]?.name ?? ''} onChange={(e) => setD({ ...d, [key]: setRow<EmergencyRow>(d[key], 0, { name: e.target.value }) })} />
                </Fg>
                <Fg label="Relationship" required={required} error={shown(`${key}.relationship`)}>
                  <input value={d[key][0]?.relationship ?? ''} onChange={(e) => setD({ ...d, [key]: setRow<EmergencyRow>(d[key], 0, { relationship: e.target.value }) })} />
                </Fg>
                <Fg label="Mobile number" required={required} error={shown(`${key}.mobile`)}>
                  <input type="tel" value={d[key][0]?.mobile ?? ''} onChange={(e) => setD({ ...d, [key]: setRow<EmergencyRow>(d[key], 0, { mobile: e.target.value }) })} />
                </Fg>
              </div>
            </div>
          ))}
        </section>

        <section className="cr-card jf-sec" id="jf-education">
          <h2>Education</h2>
          {received[eduDoc] && (
            <div className="note-box" style={{ marginBottom: 14, background: '#effaf3', borderColor: '#bfe8cf' }}>
              <div>
                <b>We already have your certificates.</b> You shared and HR verified them before your offer: {received[eduDoc].join(', ')}. You can still list your qualifications below.
              </div>
            </div>
          )}
          {d.edu.map((r, i) => (
            <div key={i} className="jf-group">
              <div className="jf-row">
                <h3>Qualification {i + 1}</h3>
                {d.edu.length > 1 && (
                  <button type="button" className="lnk" onClick={() => setD({ ...d, edu: d.edu.filter((_, n) => n !== i) })}>
                    Delete
                  </button>
                )}
              </div>
              <div className="form-grid hm-form">
                <Fg label="Qualification" error={shown(`edu.${i}.qualification`)}>
                  <input value={r.qualification} onChange={(e) => setD({ ...d, edu: setRow<EducationRow>(d.edu, i, { qualification: e.target.value }) })} placeholder="e.g. Bachelor's degree" />
                </Fg>
                <Fg label="Institution" error={shown(`edu.${i}.institution`)}>
                  <input value={r.institution} onChange={(e) => setD({ ...d, edu: setRow<EducationRow>(d.edu, i, { institution: e.target.value }) })} />
                </Fg>
                <Fg label="Course / field of study">
                  <input value={r.course} onChange={(e) => setD({ ...d, edu: setRow<EducationRow>(d.edu, i, { course: e.target.value }) })} />
                </Fg>
                <Fg label="Start year" error={shown(`edu.${i}.startYear`)}>
                  <input value={r.startYear} inputMode="numeric" maxLength={4} onChange={(e) => setD({ ...d, edu: setRow<EducationRow>(d.edu, i, { startYear: e.target.value }) })} />
                </Fg>
                <Fg label="End year" error={shown(`edu.${i}.endYear`)}>
                  <input value={r.endYear} inputMode="numeric" maxLength={4} onChange={(e) => setD({ ...d, edu: setRow<EducationRow>(d.edu, i, { endYear: e.target.value }) })} />
                </Fg>
                {uploads && !papers && !received[eduDoc] && (
                  <div className="fg">
                    <FileField name={`Education certificate ${i + 1}`} label="Certificate" file={r.document ?? ''} onFile={(n) => setD({ ...d, edu: setRow<EducationRow>(d.edu, i, { document: n }) })} />
                  </div>
                )}
              </div>
            </div>
          ))}
          {papers && <div className="jf-docs" style={{ marginBottom: 12 }}>{paper(eduDoc, 'education-certificate', india ? 'Highest educational certificate' : 'Educational certificate (attested)')}</div>}
          {d.edu.length < MAX_ROWS && (
            <button type="button" className="btn ghost" onClick={() => setD({ ...d, edu: [...d.edu, blankEdu()] })}>
              + Add another qualification
            </button>
          )}
        </section>

        <section className="cr-card jf-sec" id="jf-experience">
          <h2>Work experience</h2>
          <p className="cr-sub" style={{ marginTop: 0 }}>
            Your previous jobs, latest first. Skip this if it is your first job.
          </p>
          {received[expDoc] && (
            <div className="note-box" style={{ marginBottom: 14, background: '#effaf3', borderColor: '#bfe8cf' }}>
              <div>
                <b>We already have your experience letters.</b> You shared and HR verified them before your offer: {received[expDoc].join(', ')}.
              </div>
            </div>
          )}
          {d.exp.map((r, i) => (
            <div key={i} className="jf-group">
              <div className="jf-row">
                <h3>Job {i + 1}</h3>
                <button type="button" className="lnk" onClick={() => setD({ ...d, exp: d.exp.filter((_, n) => n !== i) })}>
                  Delete
                </button>
              </div>
              <div className="form-grid hm-form">
                <Fg label="Company" error={shown(`exp.${i}.company`)}>
                  <input value={r.company} onChange={(e) => setD({ ...d, exp: setRow<ExperienceRow>(d.exp, i, { company: e.target.value }) })} />
                </Fg>
                <Fg label="Job title" error={shown(`exp.${i}.title`)}>
                  <input value={r.title} onChange={(e) => setD({ ...d, exp: setRow<ExperienceRow>(d.exp, i, { title: e.target.value }) })} />
                </Fg>
                <Fg label="From" error={shown(`exp.${i}.from`)}>
                  <DateField mode="month" value={r.from} onChange={(e) => setD({ ...d, exp: setRow<ExperienceRow>(d.exp, i, { from: e.target.value }) })} />
                </Fg>
                <Fg label="To" error={shown(`exp.${i}.to`)}>
                  <DateField mode="month" value={r.to} onChange={(e) => setD({ ...d, exp: setRow<ExperienceRow>(d.exp, i, { to: e.target.value }) })} />
                </Fg>
                <Fg label="City / country">
                  <input value={r.location} onChange={(e) => setD({ ...d, exp: setRow<ExperienceRow>(d.exp, i, { location: e.target.value }) })} />
                </Fg>
                {uploads && !papers && !received[expDoc] && (
                  <div className="fg">
                    <FileField name={`Experience letter ${i + 1}`} label="Experience / relieving letter" file={r.document ?? ''} onFile={(n) => setD({ ...d, exp: setRow<ExperienceRow>(d.exp, i, { document: n }) })} />
                  </div>
                )}
              </div>
            </div>
          ))}
          {d.exp.length < MAX_ROWS && (
            <button type="button" className="btn ghost" onClick={() => setD({ ...d, exp: [...d.exp, blankExp()] })}>
              + Add a job
            </button>
          )}
        </section>

        <section className="cr-card jf-sec" id="jf-family">
          <h2>Family</h2>
          <p className="cr-sub" style={{ marginTop: 0 }}>
            Your spouse, children and parents, if you would like them on record. Add as many as you need.
          </p>
          {fam.map((r, i) => (
            <div key={i} className="jf-group">
              <div className="jf-row">
                <h3>Family member {i + 1}</h3>
                {fam.length > 1 && (
                  <button type="button" className="lnk" onClick={() => setD({ ...d, fam: fam.filter((_, n) => n !== i) })}>
                    Delete
                  </button>
                )}
              </div>
              <div className="form-grid hm-form">
                <Fg label="Name" error={shown(`fam.${i}.name`)}>
                  <input value={r.name} onChange={(e) => setD({ ...d, fam: setRow<FamilyRow>(fam, i, { name: e.target.value }) })} />
                </Fg>
                <Fg label="Relationship" error={shown(`fam.${i}.relationship`)}>
                  <input value={r.relationship} onChange={(e) => setD({ ...d, fam: setRow<FamilyRow>(fam, i, { relationship: e.target.value }) })} />
                </Fg>
                <Fg label="Date of birth" error={shown(`fam.${i}.dob`)}>
                  <DateField value={r.dob ?? ''} max={todayISO()} onChange={(e) => setD({ ...d, fam: setRow<FamilyRow>(fam, i, { dob: e.target.value }) })} />
                </Fg>
                <Fg label="Occupation">
                  <input value={r.occupation} onChange={(e) => setD({ ...d, fam: setRow<FamilyRow>(fam, i, { occupation: e.target.value }) })} />
                </Fg>
              </div>
            </div>
          ))}
          {fam.length < MAX_ROWS && (
            <button type="button" className="btn ghost" onClick={() => setD({ ...d, fam: [...fam, blankFam()] })}>
              + Add a family member
            </button>
          )}
        </section>

        {uploads && (
          <section className="cr-card jf-sec" id="jf-documents">
            <h2>Documents</h2>
            <p className="cr-sub" style={{ marginTop: 0 }}>
              {papers
                ? `Your passport${india ? ', Aadhaar, PAN' : ''} and educational certificate are attached in the sections above, so they are not asked for again here. Each file is saved as soon as you choose it (PDF, JPG or PNG, up to 10 MB). Attach clear copies and bring the originals on your first day.`
                : 'Your passport, Aadhaar, PAN, certificates and experience letters are attached in the sections above, so they are not asked for again here. Attach clear copies (PDF or image) and bring the originals on your first day.'}
            </p>
            {shown('photo') && <div className="tx-err">{shown('photo')}</div>}
            <div className="jf-docs">
              {papers?.slots
                .filter((s) => !PLACED.includes(s.slot))
                .map((s) => <ServerFileField key={s.slot} slot={s} label={s.label} tag={s.required ? 'Required' : 'Optional'} papers={papers} />)}
              {!papers &&
                docs.map((x) => {
                  const got = received[x.name];
                  return got ? (
                    <div key={x.name} className="jf-doc got">
                      <span>{x.name}</span>
                      <small>✓ Received and verified: {got.join(', ')}</small>
                    </div>
                  ) : (
                    <FileField key={x.name} name={x.name} label={x.name} tag={x.required ? 'Required' : 'Optional'} file={f(`docFile.${x.name}`)} onFile={(n) => setF(`docFile.${x.name}`, n)} />
                  );
                })}
            </div>
            {papers && (
              // Not .cr-sub: `.jf-sec .cr-sub` pulls its margin up with !important, onto the boxes above.
              <p style={{ margin: '14px 0 0', fontSize: 13.5, color: 'var(--muted)' }}>
                The HR team will ask you for experience or relieving letters if they need them.
              </p>
            )}
          </section>
        )}

        <section className="cr-card jf-sec jf-confirm" id="jf-confirm">
          <h2>Confirm and submit</h2>
          <label className="hm-check">
            <input type="checkbox" checked={d.declared} onChange={(e) => setD({ ...d, declared: e.target.checked })} />
            <span>I confirm the details above are true and complete, and I agree to {invite.company} storing them for my employment record.</span>
          </label>
          {shown('declared') && <div className="tx-err">{shown('declared')}</div>}
          {!uploads && <p className="cr-sub">HR will ask you separately for copies of your passport and other documents.</p>}
          <button type="button" className="btn primary" style={{ marginTop: 18 }} onClick={() => void submit()} disabled={busy}>
            {busy ? 'Sending…' : 'Submit my details'}
          </button>
        </section>
      </div>
      </div>
    </CareersFrame>
  );
}
