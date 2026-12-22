'use client';

import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { PageHeader } from '@/components/ui/PageHeader';
import { Card, CardHeader, Button } from '@/components/ui/Card';
import { Badge } from '@/components/ui/Badge';
import { Avatar } from '@/components/ui/Avatar';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { DateField } from '@/components/ui/DateField';
import { SearchSelect } from '@/components/ui/SearchSelect';
import { CheckIcon, ClockIcon, ShieldIcon } from '@/components/icons';
import {
  ADDRESS,
  ASSET_OPTIONS,
  ChipToggle,
  DOC_TEXT,
  EXPIRING_DOCS,
  Fg,
  INDIA_DED,
  INDIA_EARN,
  Input,
  PhoneInput,
  REMINDER_DAYS,
  REMINDER_TO,
  Repeatable,
  STEPS,
  Select,
  TextArea,
  UAE_EARN,
  anyFilled,
  initialsOf,
} from '@/components/onboarding/WizardFields';
import { HistoryDrawer, OnboardingHistory, ReviewDrawer } from '@/components/onboarding/ServerOnboardingReview';
import { ServerDocumentFiles } from '@/components/onboarding/ServerDocumentFiles';
import { JoiningFormPanel } from '@/components/onboarding/ServerJoiningForm';
import { useOrg } from '@/context/OrgContext';
import { ApiError, errorMessage } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { type ServerEmployee, employeesApi } from '@/lib/employeesApi';
import { type ApiRole, rolesApi } from '@/lib/rolesApi';
import { EMERGENCY_GROUPS } from '@/lib/profilesApi';
import { REQUIRED_DOCS } from '@/lib/profiles';
import { todayISO } from '@/lib/dates';
import { BLOOD_GROUPS, EMAIL_RE, EMPLOYMENT_TYPES, GENDERS, MARITAL_STATUSES, NATIONALITIES, WORK_MODES, ibanError, ifscError, indiaAccountError, phoneOk } from '@/lib/options';
import {
  AMOUNT_RE,
  BANK_SECRETS,
  type Bank,
  type EducationRow,
  type EmergencyContact,
  type Employment,
  type ExperienceRow,
  type FamilyRow,
  IDENTITY_SECRETS,
  type Identity,
  type MoneyLine,
  ONBOARDING_STATUS_LABEL,
  type OnboardingCase,
  type OnboardingSave,
  type OnboardingStatus,
  type Personal,
  type SalaryPreview,
  onboardingApi,
  submitProblems,
} from '@/lib/onboardingApi';

/* One onboarding case from the backend in the 10-step wizard (local development), as the demo wizard in
   app/onboarding/page.tsx. What is typed is saved to the case a moment after each change (PATCH, guarded by the
   version read: someone else's save stops autosave and asks for a reload). Each section is sent whole; secrets
   (passport, Emirates ID, Aadhaar, PAN, account number, UAN, document details) are shown masked and sent only when
   typed again. Identity and bank need Identity & bank (View to see them masked, Edit to change them); salary needs
   Salary. The statutory salary figures come from the server's preview. "Create employee" (a DRAFT, Onboarding → Add)
   or "Send for approval again" (SENT_BACK) is checked on the server: the problems it finds come back on their steps.
   A case that cannot be changed (awaiting approval, approved, discarded) opens as a summary with its history; one
   awaiting approval is reviewed there (ServerOnboardingReview) by someone who may decide. The joiner's own joining
   form (send, stop, fill the case from it) sits above the steps (ServerJoiningForm).
   Photos and the visa stage tracker are not stored by the backend yet, so they are not shown. */

export function OnboardingStatusBadge({ status }: { status: OnboardingStatus }) {
  const tone = status === 'APPROVED' ? 'active' : status === 'PENDING_APPROVAL' ? 'pending' : status === 'SENT_BACK' ? 'soon' : status === 'DISCARDED' ? 'inactive' : 'info';
  return <Badge tone={tone}>{ONBOARDING_STATUS_LABEL[status]}</Badge>;
}

/** Loads the case, then shows it in the wizard (a fresh wizard when the case is replaced: reload, new location). */
export function ServerOnboardingWizard({ id }: { id: string }) {
  // `notice`: a decision just made here. The case stays on its summary page to say so, also when it can now be edited.
  const [loaded, setLoaded] = useState<{ c: OnboardingCase; n: number; notice?: string } | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    let live = true;
    onboardingApi
      .get(id)
      .then((c) => live && setLoaded({ c, n: 0 }))
      .catch((e) => live && setError(errorMessage(e)));
    return () => {
      live = false;
    };
  }, [id]);
  if (error)
    return (
      <div>
        <PageHeader eyebrow="Onboarding" title="Onboarding not available" />
        <div className="note-box" role="alert">
          <ShieldIcon />
          <div style={{ flex: 1 }}>
            {error}{' '}
            <Link href="/onboarding" className="lnk">
              Back to onboarding
            </Link>
          </div>
        </div>
      </div>
    );
  if (!loaded) return <div style={{ padding: 24, color: 'var(--muted)' }}>Loading the onboarding…</div>;
  const replace = (c: OnboardingCase, notice?: string) => setLoaded((l) => ({ c, n: (l?.n ?? 0) + 1, notice }));
  if (!loaded.c.viewer.edit || loaded.notice)
    return <CaseSummary key={loaded.n} c={loaded.c} notice={loaded.notice} onReplace={replace} onEdit={() => setLoaded((l) => l && { ...l, n: l.n + 1, notice: undefined })} />;
  return <Wizard key={loaded.n} initial={loaded.c} onReplace={replace} />;
}

/* ------------------------------------------------------------------ helpers */

type Str<T> = { [K in keyof T]-?: string };
type Section = 'personal' | 'employment' | 'identity' | 'emergency' | 'experience' | 'education' | 'family' | 'bank' | 'salary' | 'documents' | 'assets';
const SECTIONS: Section[] = ['personal', 'employment', 'identity', 'emergency', 'experience', 'education', 'family', 'bank', 'salary', 'documents', 'assets'];
/** The draft sections each wizard step fills in (0-based). */
const STEP_SECTIONS: Section[][] = [['personal'], ['employment'], ['identity'], ['emergency'], ['experience', 'education'], ['family'], ['bank'], ['salary'], ['documents'], ['assets']];

const PERSONAL_KEYS = ['fullName', 'firstName', 'middleName', 'lastName', 'personalMobile', 'personalEmail', 'dob', 'nationality', 'nationalityOther', 'gender', 'maritalStatus', 'bloodGroup', 'currentAddress', 'permanentAddress'] as const satisfies readonly (keyof Personal)[];
const EMPLOYMENT_KEYS = ['companyId', 'departmentId', 'designationId', 'managerId', 'employmentType', 'roleId', 'workEmail', 'joiningDate', 'seating', 'workPhone', 'extension'] as const satisfies readonly (keyof Employment)[];
const IDENTITY_KEYS = ['passportName', 'passportNumber', 'passportExpiry', 'emiratesId', 'emiratesIdExpiry', 'visaExpiry', 'labourCardIssue', 'labourCardExpiry', 'aadhaarName', 'aadhaar', 'panName', 'pan'] as const satisfies readonly (keyof Identity)[];
const BANK_KEYS = ['paymentMode', 'bankName', 'accountName', 'accountNumber', 'branchCode', 'branchName', 'pfEnrolled', 'uan', 'uanMobile', 'pfMemberId', 'epsEligibility'] as const satisfies readonly (keyof Bank)[];

/** Every key as a string ('' when missing). */
function fill<T>(keys: readonly (keyof T & string)[], src: object | null | undefined): Str<T> {
  const s = (src ?? {}) as Record<string, unknown>;
  return Object.fromEntries(keys.map((k) => [k, typeof s[k] === 'string' ? s[k] : ''])) as Str<T>;
}

/** A section without the secrets that were not typed again (left out, the server keeps them). */
function withoutUntyped<T extends Record<string, string>>(o: T, secrets: readonly string[]): T {
  return Object.fromEntries(Object.entries(o).filter(([k, v]) => !secrets.includes(k) || v.trim() !== '')) as T;
}

/** Local digits of a phone number: the country code and a leading 0 dropped, the last `digits` kept. */
function localDigits(phone: string, phoneCode: string, digits: number): string {
  let d = phone.replace(/\D/g, '');
  const code = phoneCode.replace(/\D/g, '');
  if (d.length > digits && code && d.startsWith(code)) d = d.slice(code.length);
  if (d.length > digits && d.startsWith('0')) d = d.slice(1);
  return d.length > digits ? d.slice(-digits) : d;
}
const withCode = (code: string, digits: string) => (digits ? `${code} ${digits}` : '');

/** BR-ONB-012 (as the server): joining + 6 months, clamped to the month's last day. */
function probationEnd(joining: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(joining)) return '';
  const [y, m, d] = joining.split('-').map(Number);
  const target = new Date(Date.UTC(y, m - 1 + 6, 1));
  const last = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate();
  target.setUTCDate(Math.min(d, last));
  return target.toISOString().slice(0, 10);
}
function ageOn(dob: string, day: string): number {
  const [by, bm, bd] = dob.split('-').map(Number);
  const [y, m, d] = day.split('-').map(Number);
  return y - by - (m < bm || (m === bm && d < bd) ? 1 : 0);
}

const DAY = /^\d{4}-\d{2}-\d{2}$/;
/** Names: letters, spaces and . ' - only (as the server). */
const NAME = /^[\p{L}][\p{L} .'-]*$/u;
const daysUntil = (date: string, today: string) => {
  const [y, m, d] = date.split('-').map(Number);
  const [ty, tm, td] = today.split('-').map(Number);
  return Math.round((Date.UTC(y, m - 1, d) - Date.UTC(ty, tm - 1, td)) / 86400000);
};
const clockTime = (iso: string) => new Date(iso).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
const fmtDay = (iso: string) => new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });

const blankContact = (group: string): EmergencyContact => ({ group, name: '', relationship: '', mobile: '' });
const blankExperience = (): ExperienceRow => ({ company: '', title: '', location: '', from: '', to: '', mode: 'Onsite' });
const blankEducation = (): EducationRow => ({ qualification: '', institution: '', course: '', field: '', startYear: '', endYear: '' });
const blankFamily = (): FamilyRow => ({ name: '', relationship: '', occupation: '', dob: '' });
const splitName = (full: string) => {
  const w = full.trim().split(/\s+/).filter(Boolean);
  return { firstName: w[0] ?? '', lastName: w.length > 1 ? w[w.length - 1] : '', middleName: w.length > 2 ? w.slice(1, -1).join(' ') : '' };
};
const yearOnly = (v: string) => v.replace(/\D/g, '').slice(0, 4);

interface Problem {
  key: string;
  /** 0-based wizard step. */
  step: number;
  msg: string;
}

/* ------------------------------------------------------------------ the wizard */

function Wizard({ initial, onReplace }: { initial: OnboardingCase; onReplace: (c: OnboardingCase) => void }) {
  const router = useRouter();
  const { companies, departments, designations, locations, locationsLabel, locationDef } = useOrg();
  const today = todayISO();
  const loc = initial.location;
  const isIndia = loc.template === 'INDIA';
  const tpl = isIndia ? 'india' : 'uae';
  const orgLoc = locationDef(loc.id);
  const seats = orgLoc?.seating ?? [];
  const phonePlaceholder = orgLoc?.phoneExample ?? '0'.repeat(loc.phoneDigits);
  const groups = EMERGENCY_GROUPS[tpl];
  const country = loc.name;
  const v = initial.viewer;
  const idView = initial.identity !== null;
  const idEdit = idView && v.editIdentityBank;
  const salView = initial.salary !== null;
  const salEdit = salView && v.editSalary;
  const resubmitting = initial.status === 'SENT_BACK';
  const mayFinish = resubmitting ? v.resubmit : v.submit;

  /* ---------- the form, filled from the case ---------- */
  const [personal, setPersonal] = useState<Str<Personal>>(() => {
    const p = fill<Personal>(PERSONAL_KEYS, initial.personal);
    if (!p.maritalStatus) p.maritalStatus = 'Single';
    if (isIndia && !p.firstName && !p.lastName && p.fullName) Object.assign(p, splitName(p.fullName));
    return p;
  });
  const [employment, setEmployment] = useState<Str<Employment>>(() => {
    const e = fill<Employment>(EMPLOYMENT_KEYS, initial.employment);
    if (!e.employmentType) e.employmentType = 'Permanent';
    e.workPhone = localDigits(e.workPhone, loc.phoneCode, loc.phoneDigits);
    return e;
  });
  // Secrets start empty: what is stored shows masked next to the field and is kept unless typed again.
  const [identity, setIdentity] = useState<Str<Identity>>(() => {
    const i = fill<Identity>(IDENTITY_KEYS, initial.identity);
    for (const k of IDENTITY_SECRETS) i[k] = '';
    return i;
  });
  const [bank, setBank] = useState<Str<Bank>>(() => {
    const b = fill<Bank>(BANK_KEYS, initial.bank);
    for (const k of BANK_SECRETS) b[k] = '';
    b.uanMobile = localDigits(b.uanMobile, loc.phoneCode, loc.phoneDigits);
    return b;
  });
  const [accountConfirm, setAccountConfirm] = useState('');
  /** Name fields that follow the joiner's name until edited (holder, name as per passport / Aadhaar / PAN). */
  const [edited, setEdited] = useState<Set<string>>(
    () =>
      new Set([
        ...(['passportName', 'aadhaarName', 'panName'] as const).filter((k) => initial.identity?.[k]),
        ...(initial.bank?.accountName ? ['accountName'] : []),
      ]),
  );
  const contactsOf = (group: string, local: boolean) => {
    const rows = initial.emergency.filter((c) => c.group === group || (group === groups[0] && !(groups as readonly string[]).includes(c.group)));
    const out = rows.map((c) => ({ ...c, group, mobile: local ? localDigits(c.mobile, loc.phoneCode, loc.phoneDigits) : c.mobile }));
    return out.length ? out : [blankContact(group)];
  };
  const [emA, setEmA] = useState<EmergencyContact[]>(() => contactsOf(groups[0], true));
  const [emB, setEmB] = useState<EmergencyContact[]>(() => contactsOf(groups[1], isIndia));
  const [totalExperience, setTotalExperience] = useState(initial.experience.totalExperience);
  const [exp, setExp] = useState<ExperienceRow[]>(() => (initial.experience.rows.length ? initial.experience.rows : [blankExperience()]));
  const [edu, setEdu] = useState<EducationRow[]>(() => (initial.education.length ? initial.education : [blankEducation()]));
  const [fam, setFam] = useState<FamilyRow[]>(() => (initial.family.length ? initial.family : [blankFamily()]));
  const [sal, setSal] = useState<Record<string, string>>(() => Object.fromEntries([...(initial.salary?.earnings ?? []), ...(initial.salary?.deductions ?? [])].map((l) => [l.label, l.amount])));
  const [pfFullWage, setPfFullWage] = useState(initial.salary?.pfFullWage ?? false);
  const [preview, setPreview] = useState<SalaryPreview | null>(initial.salary?.preview ?? null);
  const [expiries, setExpiries] = useState<Record<string, string>>(initial.documents.expiries);
  const [details, setDetails] = useState<Record<string, string>>({});
  const [notify, setNotify] = useState(initial.documents.notifyEmployee);
  const [reminderDays, setReminderDays] = useState<Set<string>>(new Set(initial.documents.reminderDays.map(String)));
  const [reminderTo, setReminderTo] = useState<Set<string>>(new Set(initial.documents.reminderTo));
  const [assets, setAssets] = useState<Set<string>>(new Set(initial.assets.flags));

  const [step, setStep] = useState(Math.min(Math.max(initial.step, 1), STEPS.length) - 1);
  /** The furthest step reached, 1–10 (saved; never goes back). */
  const [reached, setReached] = useState(Math.max(initial.step, 1));
  const [attempted, setAttempted] = useState<number[]>([]);
  const [serverProblems, setServerProblems] = useState<(Problem & { at: string })[]>([]);
  const [finishError, setFinishError] = useState('');
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<OnboardingCase | null>(null);
  const [moveTo, setMoveTo] = useState<string | null>(null);
  const [historyOpen, setHistoryOpen] = useState(false);

  /* ---------- reference data ---------- */
  const [people, setPeople] = useState<ServerEmployee[]>([]);
  const [roles, setRoles] = useState<ApiRole[] | null>(null);
  useEffect(() => {
    let live = true;
    employeesApi
      .all()
      .then((r) => live && setPeople(r.items.filter((e) => e.status === 'ACTIVE')))
      .catch(() => live && setPeople([]));
    // The role list needs Roles & Permissions → View; without it the requested role is shown as it is.
    rolesApi
      .list()
      .then((r) => live && setRoles(r))
      .catch(() => live && setRoles(null));
    return () => {
      live = false;
    };
  }, []);

  /* ---------- derived ---------- */
  const nameParts = [personal.firstName, personal.middleName, personal.lastName].map((t) => t.trim()).filter(Boolean).join(' ');
  const displayName = (isIndia ? nameParts : personal.fullName.trim()) || '';
  const idName = (k: 'passportName' | 'aadhaarName' | 'panName') => (edited.has(k) ? identity[k] : displayName);
  const holder = edited.has('accountName') ? bank.accountName : displayName;
  const suggestedEmail = displayName ? `${displayName.split(/\s+/)[0].toLowerCase().replace(/[^a-z0-9]/g, '')}@gs-it.ae` : '';
  const signInEmail = (employment.workEmail.trim() || suggestedEmail).toLowerCase();
  const payModes = isIndia ? ['Bank Transfer', 'Cheque'] : ['WPS Transfer', 'Bank Transfer'];
  const payMode = bank.paymentMode || payModes[0];
  const seatValue = employment.seating || seats[0] || '';
  const pfYes = bank.pfEnrolled === 'Yes';
  const operatesHere = (c: { location: string }) => c.location === 'Both' || c.location === loc.id;
  const selectedCompany = companies.find((c) => c.id === employment.companyId);
  const orgOptions = companies.filter((c) => operatesHere(c) || c.id === employment.companyId);
  const orgElsewhere = !!selectedCompany && !operatesHere(selectedCompany);
  const companyDepts = selectedCompany ? departments.filter((d) => d.companyId === selectedCompany.id && d.locations.includes(loc.id)) : [];
  const selectedDept = companyDepts.find((d) => d.id === employment.departmentId);
  const deptDesigs = selectedDept ? designations.filter((x) => x.departmentId === selectedDept.id) : [];
  const designationTitle = designations.find((x) => x.id === employment.designationId)?.title;
  const employeeRole = roles?.find((r) => r.system && r.name === 'Employee');
  const roleValue = employment.roleId || employeeRole?.id || '';
  const roleName = roles?.find((r) => r.id === roleValue)?.name ?? initial.requestedRole?.name ?? 'Employee';
  const probationDate = probationEnd(employment.joiningDate);
  const age = DAY.test(personal.dob) && personal.dob < today ? String(ageOn(personal.dob, today)) : '';
  const earnLabels = isIndia ? INDIA_EARN : UAE_EARN;
  const dedLabels = isIndia ? INDIA_DED : [];
  const amt = (l: string) => (AMOUNT_RE.test((sal[l] ?? '').trim()) ? Number(sal[l]) : 0);
  const totalEarn = earnLabels.reduce((n, l) => n + amt(l), 0);
  const typedDed = dedLabels.reduce((n, l) => n + amt(l), 0);
  const fig = preview?.figures ?? {};
  const f = (k: string) => fig[k] ?? 0;
  const cur2 = (n: number) => `${isIndia ? '₹' : `${loc.currency} `}${n.toLocaleString(isIndia ? 'en-IN' : 'en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  const nationalityShown = personal.nationality === 'Other' ? personal.nationalityOther : personal.nationality;
  const steps = STEPS.map((s, i) => (i === 2 && isIndia ? 'Passport / Aadhaar / PAN' : s));
  const docList = isIndia
    ? ['Passport Copy', 'Signed Company Offer Letter', 'Highest Educational Certificate', 'PAN Card', 'Aadhaar Card', 'Passbook / Bank Statement', 'Signed NDA', 'Signed Employment Contract', 'Insurance Document', 'KPI', 'Passport Size Photo', 'Casual Photo']
    : ['Passport Copy', 'Signed Company Offer Letter', 'Attested Educational Certificate', 'Labour Card', 'Residence Visa', 'Emirates ID', 'Signed NDA', 'UAE Driving Licence', 'Medical Insurance E-Card', 'KPI', 'Passport Size Photo', 'Casual Photo'];
  const requiredList: string[] = isIndia ? REQUIRED_DOCS.india : REQUIRED_DOCS.uae;
  /** Expiry dates kept with the identity details (step 3), not typed again here. */
  const identityExpiry: Record<string, string> = isIndia
    ? { 'Passport Copy': identity.passportExpiry }
    : { 'Passport Copy': identity.passportExpiry, 'Residence Visa': identity.visaExpiry, 'Emirates ID': identity.emiratesIdExpiry, 'Labour Card': identity.labourCardExpiry };
  const expiringDocs = docList.filter((d) => EXPIRING_DOCS.includes(d));
  const expiryOf = (d: string) => (d in identityExpiry ? identityExpiry[d] : (expiries[d] ?? ''));
  const dated = expiringDocs.filter((d) => DAY.test(expiryOf(d)));
  const nearest = dated.length ? dated.reduce((a, b) => (expiryOf(a) <= expiryOf(b) ? a : b)) : null;
  const daysSorted = [...reminderDays].sort((x, y) => Number(y) - Number(x));

  // The filled-in rows, in the order they are sent: the server numbers its problems by them.
  const sentContacts = [
    ...emA.map((r, i) => ({ r, key: `emA.${i}`, local: true })),
    ...emB.map((r, i) => ({ r, key: `emB.${i}`, local: isIndia })),
  ].filter((x) => anyFilled(x.r, ['group']));
  const sentExp = exp.map((r, i) => ({ r, i })).filter((x) => anyFilled(x.r, ['mode']));
  const sentEdu = edu.map((r, i) => ({ r, i })).filter((x) => anyFilled(x.r));
  const sentFam = fam.map((r, i) => ({ r, i })).filter((x) => anyFilled(x.r));

  /* ---------- what is saved: each section as it is sent ---------- */
  const hasPassport = identity.passportNumber.trim() !== '' || !!initial.identity?.passportNumber;
  const moneyLines = (labels: string[]): MoneyLine[] => labels.filter((l) => AMOUNT_RE.test((sal[l] ?? '').trim())).map((l) => ({ label: l, amount: (sal[l] ?? '').trim() }));
  const payload: Record<Section, unknown> = {
    personal: { ...personal, fullName: isIndia ? nameParts : personal.fullName },
    employment: { ...employment, workEmail: signInEmail, roleId: employment.roleId || undefined, seating: seatValue, workPhone: withCode(loc.phoneCode, employment.workPhone) },
    identity: idEdit
      ? withoutUntyped(
          {
            ...identity,
            // India only (BR-EMP-001): the name as per passport, once there is a passport or it was typed.
            passportName: isIndia && (hasPassport || edited.has('passportName')) ? idName('passportName') : '',
            aadhaarName: isIndia ? idName('aadhaarName') : '',
            panName: isIndia ? idName('panName') : '',
          },
          IDENTITY_SECRETS,
        )
      : undefined,
    emergency: sentContacts.map(({ r, local }) => ({ ...r, name: r.name.trim(), mobile: local ? withCode(loc.phoneCode, r.mobile) : r.mobile.trim() })),
    experience: { totalExperience, rows: sentExp.map((x) => x.r) },
    education: sentEdu.map((x) => x.r),
    family: sentFam.map((x) => x.r),
    bank: idEdit
      ? {
          ...withoutUntyped(bank, BANK_SECRETS),
          paymentMode: payMode,
          accountName: holder,
          uanMobile: isIndia && pfYes ? withCode(loc.phoneCode, bank.uanMobile) : '',
          ...(isIndia && !pfYes ? { pfMemberId: '', epsEligibility: '', ...(initial.bank?.uan ? { uan: '' } : {}) } : {}),
        }
      : undefined,
    salary: salEdit ? { earnings: moneyLines(earnLabels), deductions: moneyLines(dedLabels), pfFullWage: isIndia && pfFullWage } : undefined,
    documents: {
      expiries: Object.fromEntries(Object.entries(expiries).filter(([d, x]) => !(d in identityExpiry) && DAY.test(x))),
      details: idEdit ? Object.fromEntries(Object.entries(details).filter(([, x]) => x.trim() !== '')) : {},
      notifyEmployee: notify,
      reminderDays: daysSorted.map(Number),
      reminderTo: [...reminderTo],
    },
    assets: { flags: [...assets] },
  };
  const json = Object.fromEntries(SECTIONS.map((s) => [s, JSON.stringify(payload[s] ?? null)])) as Record<Section, string>;
  const formKey = SECTIONS.map((s) => json[s]).join('|');

  /* ---------- autosave ---------- */
  const updatedAt = useRef(initial.updatedAt);
  const saved = useRef<Record<Section, string> | null>(null);
  const savedStep = useRef(initial.step);
  /** Sections saved even when unchanged (defaults the step showed, on Continue). */
  const forced = useRef(new Set<Section>());
  const inflight = useRef<Promise<boolean> | null>(null);
  const blocked = useRef(false);
  const latest = useRef({ json, reached });
  const [saveState, setSaveState] = useState<{ at: string | null; error: string }>({ at: null, error: '' });
  const [stale, setStale] = useState<'' | 'changed' | 'closed'>('');
  const [kick, setKick] = useState(0);

  // What was last saved starts as the form as loaded; the latest form is read when a save starts.
  useLayoutEffect(() => {
    if (!saved.current) saved.current = { ...json };
    latest.current = { json, reached };
  });

  const allowed = (s: Section) => payload[s] !== undefined;
  const flush = async (): Promise<boolean> => {
    while (inflight.current) await inflight.current;
    if (blocked.current || !saved.current) return !blocked.current;
    const now = latest.current;
    const sections = SECTIONS.filter((s) => now.json[s] !== 'null' && (forced.current.has(s) || now.json[s] !== saved.current![s]));
    const stepUp = now.reached > savedStep.current;
    if (!sections.length && !stepUp) return true;
    const body: OnboardingSave = { updatedAt: updatedAt.current, ...(stepUp ? { step: now.reached } : {}) };
    for (const s of sections) (body as unknown as Record<string, unknown>)[s] = JSON.parse(now.json[s]);
    const run = onboardingApi.save(initial.id, body).then(
      (res) => {
        updatedAt.current = res.updatedAt;
        for (const s of sections) {
          saved.current![s] = now.json[s];
          forced.current.delete(s);
        }
        savedStep.current = Math.max(savedStep.current, now.reached);
        setSaveState({ at: new Date().toISOString(), error: '' });
        return true;
      },
      (e: unknown) => {
        if (e instanceof ApiError && (e.code === 'onboarding.changed' || e.code === 'onboarding.not_editable')) {
          blocked.current = true;
          setStale(e.code === 'onboarding.changed' ? 'changed' : 'closed');
        }
        setSaveState((x) => ({ ...x, error: errorMessage(e) }));
        return false;
      },
    );
    inflight.current = run;
    try {
      return await run;
    } finally {
      inflight.current = null;
    }
  };
  const flushRef = useRef(flush);
  useLayoutEffect(() => {
    flushRef.current = flush;
  });

  // Save a moment after each change.
  useEffect(() => {
    const t = setTimeout(() => void flushRef.current(), 800);
    return () => clearTimeout(t);
  }, [formKey, reached, kick]);

  // Leaving with unsaved changes asks first.
  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => {
      const s = saved.current;
      if (blocked.current || !s) return;
      if (inflight.current || SECTIONS.some((k) => latest.current.json[k] !== 'null' && latest.current.json[k] !== s[k])) e.preventDefault();
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, []);

  // The statutory figures for the typed lines (Salary → View), refreshed after a save (the nationality decides the
  // UAE pension).
  const salKey = JSON.stringify([moneyLines(earnLabels), moneyLines(dedLabels), pfFullWage]);
  useEffect(() => {
    if (!salView || step !== 7) return;
    let live = true;
    const t = setTimeout(() => {
      const [earnings, deductions, pf] = JSON.parse(salKey) as [MoneyLine[], MoneyLine[], boolean];
      onboardingApi
        .salaryPreview(initial.id, { earnings, deductions, pfFullWage: isIndia && pf })
        .then((p) => live && setPreview(p))
        .catch(() => undefined);
    }, 400);
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [salKey, salView, step, saveState.at, initial.id, isIndia]);

  const reload = async () => {
    try {
      onReplace(await onboardingApi.get(initial.id));
    } catch (e) {
      setSaveState((x) => ({ ...x, error: errorMessage(e) }));
    }
  };

  /** A new work location (started by hand only): the server clears what depends on it, then the wizard reloads. */
  const changeLocation = async (to: string) => {
    setMoveTo(null);
    if (!(await flush())) return;
    try {
      onReplace(await onboardingApi.save(initial.id, { updatedAt: updatedAt.current, locationId: to }));
    } catch (e) {
      if (e instanceof ApiError && e.code === 'onboarding.changed') {
        blocked.current = true;
        setStale('changed');
      }
      setSaveState((x) => ({ ...x, error: errorMessage(e) }));
    }
  };

  /* ---------- setters ---------- */
  const setP = (k: keyof Personal, x: string) => setPersonal((p) => ({ ...p, [k]: x }));
  const setE = (k: keyof Employment, x: string) => setEmployment((p) => ({ ...p, [k]: x }));
  const setI = (k: keyof Identity, x: string) => setIdentity((p) => ({ ...p, [k]: x }));
  const setB = (k: keyof Bank, x: string) => setBank((p) => ({ ...p, [k]: x }));
  const setName = (k: 'passportName' | 'aadhaarName' | 'panName' | 'accountName', x: string) => {
    setEdited((s) => (s.has(k) ? s : new Set(s).add(k)));
    if (k === 'accountName') setB('accountName', x);
    else setI(k, x);
  };
  const toggle = (set: Set<string>, setSet: (s: Set<string>) => void, x: string) => {
    const n = new Set(set);
    if (n.has(x)) n.delete(x);
    else n.add(x);
    setSet(n);
  };

  /* ---------- checks: the required fields marked *, as the server checks them at submit ---------- */
  const problems: Problem[] = [];
  const add = (key: string, s: number, msg: string) => problems.push({ key, step: s, msg });
  const digitsMsg = `Enter all ${loc.phoneDigits} digits of the number.`;
  const storedId = initial.identity;
  const storedBank = initial.bank;
  const hasSecret = (typed: string, stored: string | undefined) => typed.trim() !== '' || !!stored;

  if (isIndia) {
    if (!personal.firstName.trim()) add('personal.firstName', 0, 'First name is required.');
    if (!personal.lastName.trim()) add('personal.lastName', 0, 'Last name is required.');
    for (const k of ['firstName', 'middleName', 'lastName'] as const) if (personal[k].trim() && !NAME.test(personal[k].trim())) add(`personal.${k}`, 0, 'Use letters, spaces, apostrophes, dots and hyphens only.');
  } else if (!personal.fullName.trim()) add('personal.fullName', 0, 'Full name is required.');
  else if (!NAME.test(personal.fullName.trim())) add('personal.fullName', 0, 'Use letters, spaces, apostrophes, dots and hyphens only.');
  if (!personal.personalMobile) add('personal.personalMobile', 0, 'Personal mobile number is required.');
  else if (personal.personalMobile.length !== loc.phoneDigits) add('personal.personalMobile', 0, digitsMsg);
  if (!personal.personalEmail.trim()) add('personal.personalEmail', 0, 'Personal email is required.');
  else if (!EMAIL_RE.test(personal.personalEmail.trim())) add('personal.personalEmail', 0, 'That doesn’t look like an email address.');
  if (!personal.dob) add('personal.dob', 0, 'Date of birth is required.');
  else if (personal.dob >= today) add('personal.dob', 0, 'Date of birth must be in the past.');
  else if (ageOn(personal.dob, today) < 18) add('personal.dob', 0, 'The joiner must be at least 18.');
  if (!personal.nationality) add('personal.nationality', 0, 'Choose a nationality.');
  else if (personal.nationality === 'Other' && !personal.nationalityOther.trim()) add('personal.nationalityOther', 0, 'Enter the nationality.');
  if (!personal.gender) add('personal.gender', 0, 'Choose a gender.');
  if (!personal.maritalStatus) add('personal.maritalStatus', 0, 'Choose a marital status.');
  if (!personal.currentAddress.trim()) add('personal.currentAddress', 0, 'Current address is required.');

  if (!employment.companyId) add('employment.companyId', 1, 'Choose an organization.');
  else if (orgElsewhere && selectedCompany) add('employment.companyId', 1, `${selectedCompany.name} does not operate in ${country}. Choose another organization.`);
  if (!employment.departmentId) add('employment.departmentId', 1, 'Choose a department.');
  if (!employment.designationId) add('employment.designationId', 1, 'Choose a designation.');
  if (!employment.employmentType) add('employment.employmentType', 1, 'Choose an employment type.');
  if (!employment.joiningDate) add('employment.joiningDate', 1, 'Joining date is required.');
  if (!signInEmail) add('employment.workEmail', 1, 'Work email is required (enter one, or enter the full name to get a suggestion).');
  else if (!EMAIL_RE.test(signInEmail)) add('employment.workEmail', 1, 'Enter a valid work email address.');
  if (employment.workPhone && employment.workPhone.length !== loc.phoneDigits) add('employment.workPhone', 1, digitsMsg);

  if (idEdit) {
    if (isIndia) {
      if (!idName('aadhaarName').trim()) add('identity.aadhaarName', 2, 'Name as per Aadhaar is required.');
      if (!idName('panName').trim()) add('identity.panName', 2, 'Name as per PAN is required.');
      if (!hasSecret(identity.aadhaar, storedId?.aadhaar)) add('identity.aadhaar', 2, 'Aadhaar number is required.');
      else if (identity.aadhaar.trim() && !/^\d{12}$/.test(identity.aadhaar.replace(/\s/g, ''))) add('identity.aadhaar', 2, 'Aadhaar is 12 digits.');
      if (!hasSecret(identity.pan, storedId?.pan)) add('identity.pan', 2, 'PAN number is required.');
      else if (identity.pan.trim() && !/^[A-Z]{5}[0-9]{4}[A-Z]$/.test(identity.pan.trim().toUpperCase())) add('identity.pan', 2, 'PAN looks like ABCDE1234F.');
    } else {
      if (!hasSecret(identity.passportNumber, storedId?.passportNumber)) add('identity.passportNumber', 2, 'Passport number is required.');
      if (identity.emiratesId.trim() && !/^784-\d{4}-\d{7}-\d$/.test(identity.emiratesId.trim())) add('identity.emiratesId', 2, 'Format: 784-YYYY-NNNNNNN-N.');
      if (identity.labourCardIssue && identity.labourCardExpiry && identity.labourCardExpiry < identity.labourCardIssue) add('identity.labourCardExpiry', 2, 'Expiry is before the issue date.');
    }
    if (hasSecret(identity.passportNumber, storedId?.passportNumber) && !identity.passportExpiry) add('identity.passportExpiry', 2, 'Passport expiry is required with a passport number.');
  }

  if (!sentContacts.length) add('emergency', 3, 'Add at least one emergency contact.');
  for (const { r, key, local } of sentContacts) {
    if (!r.name.trim()) add(`${key}.name`, 3, 'Name is required.');
    if (!r.relationship.trim()) add(`${key}.relationship`, 3, 'Relationship is required.');
    if (!r.mobile.trim()) add(`${key}.mobile`, 3, 'Mobile number is required.');
    else if (local ? r.mobile.length !== loc.phoneDigits : !phoneOk(r.mobile)) add(`${key}.mobile`, 3, local ? digitsMsg : 'Enter a valid mobile number (7 to 15 digits).');
  }
  for (const { r, i } of sentExp) {
    if (!r.company.trim()) add(`exp.${i}.company`, 4, 'Company is required.');
    if (r.from && r.to && r.to < r.from) add(`exp.${i}.to`, 4, 'End date is before the start date.');
  }
  for (const { r, i } of sentEdu) {
    if (!r.qualification.trim()) add(`edu.${i}.qualification`, 4, 'Qualification is required.');
    if (!r.institution.trim()) add(`edu.${i}.institution`, 4, 'School / university is required.');
    if (r.startYear && r.endYear && Number(r.endYear) < Number(r.startYear)) add(`edu.${i}.endYear`, 4, 'Ending year is before the starting year.');
  }
  for (const { r, i } of sentFam) if (!r.name.trim()) add(`fam.${i}.name`, 5, 'Name is required.');

  if (idEdit) {
    if (!bank.bankName.trim()) add('bank.bankName', 6, 'Bank name is required.');
    if (!holder.trim()) add('bank.accountName', 6, 'Account holder name is required.');
    const typedAccount = bank.accountNumber.trim() !== '';
    if (!hasSecret(bank.accountNumber, storedBank?.accountNumber)) add('bank.accountNumber', 6, isIndia ? 'Bank account number is required.' : 'IBAN is required.');
    else if (typedAccount) {
      const a = isIndia ? indiaAccountError(bank.accountNumber) : ibanError(bank.accountNumber);
      if (a) add('bank.accountNumber', 6, a);
    }
    if (isIndia) {
      if (typedAccount) {
        if (!accountConfirm.trim()) add('bank.accountNumberConfirm', 6, 'Type the account number again to confirm it.');
        else if (accountConfirm.replace(/\s/g, '') !== bank.accountNumber.replace(/\s/g, '')) add('bank.accountNumberConfirm', 6, 'The two account numbers do not match.');
      }
      const c = ifscError(bank.branchCode);
      if (c) add('bank.branchCode', 6, c);
      if (!bank.branchName.trim()) add('bank.branchName', 6, 'Branch name is required.');
      if (!bank.pfEnrolled) add('bank.pfEnrolled', 6, 'Choose Yes or No.');
      if (pfYes) {
        if (!hasSecret(bank.uan, storedBank?.uan)) add('bank.uan', 6, 'UAN is required when already enrolled in PF.');
        else if (bank.uan.trim() && !/^\d{12}$/.test(bank.uan.replace(/\s/g, ''))) add('bank.uan', 6, 'UAN is 12 digits.');
        if (!bank.uanMobile) add('bank.uanMobile', 6, 'Enter the mobile number linked to the UAN.');
        else if (bank.uanMobile.length !== loc.phoneDigits) add('bank.uanMobile', 6, digitsMsg);
      }
    }
  }

  if (salEdit) {
    for (const l of [...earnLabels, ...dedLabels]) if ((sal[l] ?? '').trim() && !AMOUNT_RE.test(sal[l].trim())) add(`salary.${l}`, 7, 'Enter an amount of 0 or more, with at most 2 decimals.');
    if (!(amt(earnLabels[0]) > 0)) add('salary.earnings', 7, `${earnLabels[0]} is required.`);
  }

  /* ---------- problems the server found (shown until the field changes) ---------- */
  const valueOf = (key: string): string => {
    const [a, b, c] = key.split('.');
    const lists: Record<string, object[]> = { emA, emB, exp, edu, fam };
    if (a in lists) return c ? String((lists[a][Number(b)] as Record<string, unknown> | undefined)?.[c] ?? '') : '';
    const secs: Record<string, Record<string, string>> = { personal, employment, identity, bank };
    if (a in secs && b) return secs[a][b] ?? '';
    if (a === 'emergency') return JSON.stringify([emA, emB]);
    if (a === 'salary') return JSON.stringify(sal);
    if (a === 'documents') return JSON.stringify([expiries, details]);
    return '';
  };
  const keyOfServer = (field: string): string => {
    const em = /^emergency\.(\d+)\.(\w+)$/.exec(field);
    if (em) return sentContacts[Number(em[1])] ? `${sentContacts[Number(em[1])].key}.${em[2]}` : 'emergency';
    const ex = /^experience\.rows\.(\d+)\.(\w+)$/.exec(field);
    if (ex) return `exp.${sentExp[Number(ex[1])]?.i ?? 0}.${ex[2]}`;
    const ed = /^education\.(\d+)\.(\w+)$/.exec(field);
    if (ed) return `edu.${sentEdu[Number(ed[1])]?.i ?? 0}.${ed[2]}`;
    const fa = /^family\.(\d+)\.(\w+)$/.exec(field);
    if (fa) return `fam.${sentFam[Number(fa[1])]?.i ?? 0}.${fa[2]}`;
    if (field === 'salary' || field.startsWith('salary.')) return 'salary.earnings';
    return field;
  };
  const serverShown = serverProblems.filter((p) => valueOf(p.key) === p.at && !problems.some((c) => c.key === p.key && attempted.includes(c.step)));
  const shownErr = (key: string) => problems.find((p) => p.key === key && attempted.includes(p.step))?.msg ?? serverShown.find((p) => p.key === key)?.msg;
  const summary = [...problems.filter((p) => attempted.includes(p.step)), ...serverShown];
  const stepHasProblems = (i: number) => summary.some((p) => p.step === i);

  const focusFirstInvalid = () => setTimeout(() => document.querySelector<HTMLElement>('.wizbody [aria-invalid="true"]')?.focus(), 60);
  const goTo = (i: number) => {
    setStep(i);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const finish = async () => {
    setFinishError('');
    setServerProblems([]);
    if (problems.length) {
      const bad = [...new Set(problems.map((p) => p.step))].sort((a, b) => a - b);
      setAttempted(bad);
      setStep(bad[0]);
      focusFirstInvalid();
      return;
    }
    // Everything the steps show is saved first, defaults included.
    SECTIONS.filter(allowed).forEach((s) => forced.current.add(s));
    setBusy(true);
    const ok = await flush();
    if (!ok) {
      setBusy(false);
      setFinishError('The latest changes could not be saved, so nothing was sent. See the message below.');
      return;
    }
    try {
      const res = resubmitting ? await onboardingApi.resubmit(initial.id, updatedAt.current) : await onboardingApi.submit(initial.id, updatedAt.current);
      blocked.current = true;
      setDone(res);
    } catch (e) {
      const found = submitProblems(e);
      if (found) {
        const mapped = found.map((p) => {
          const key = keyOfServer(p.field);
          return { key, step: Math.min(Math.max(p.step, 1), STEPS.length) - 1, msg: p.message, at: valueOf(key) };
        });
        setServerProblems(mapped);
        const bad = [...new Set(mapped.map((p) => p.step))].sort((a, b) => a - b);
        setAttempted(bad);
        if (bad.length) setStep(bad[0]);
        focusFirstInvalid();
      } else {
        if (e instanceof ApiError && (e.code === 'onboarding.changed' || e.code === 'onboarding.not_draft' || e.code === 'onboarding.not_sent_back')) {
          blocked.current = true;
          setStale(e.code === 'onboarding.changed' ? 'changed' : 'closed');
        }
        setFinishError(errorMessage(e));
      }
    } finally {
      setBusy(false);
    }
  };

  const next = () => {
    setFinishError('');
    const here = problems.filter((p) => p.step === step);
    if (here.length) {
      setAttempted((a) => (a.includes(step) ? a : [...a, step]));
      focusFirstInvalid();
      return;
    }
    // Continue keeps what the step shows, defaults included.
    STEP_SECTIONS[step].filter(allowed).forEach((s) => forced.current.add(s));
    setKick((n) => n + 1);
    if (step < STEPS.length - 1) {
      setReached((r) => Math.max(r, step + 2));
      goTo(step + 1);
      return;
    }
    void finish();
  };

  const saveAndClose = async () => {
    if (await flush()) router.push('/onboarding');
  };

  /* ---------- done ---------- */
  if (done)
    return (
      <div>
        <PageHeader eyebrow={`Onboarding ${done.code}`} title={done.name} />
        <Card className="lc-wiz">
          <div className="wizbody">
            <div className="lc-done">
              <div className="lc-done-ic">
                <CheckIcon style={{ width: 28, height: 28 }} />
              </div>
              <h3 style={{ marginTop: 16 }}>{resubmitting ? 'Sent for approval again' : 'Employee created'}</h3>
              <p style={{ marginTop: 4, color: 'var(--muted)', maxWidth: 480, marginLeft: 'auto', marginRight: 'auto' }}>
                {resubmitting
                  ? `${done.name}'s corrected record replaced the employee record${done.employee ? ` (ID ${done.employee.employeeCode})` : ''}. Someone else with Onboarding → Edit approves it now.`
                  : `${done.name}${done.employee ? ` (ID ${done.employee.employeeCode})` : ''} was added to the ${country} directory as Onboarding, with the ${roleName} role to apply on approval. Sign-in ID: ${signInEmail}. They cannot sign in until someone else with Onboarding → Edit approves it.`}
                {!resubmitting && assets.size ? ` Assets requested: ${[...assets].join(', ')}.` : ''}
              </p>
              <div style={{ display: 'flex', gap: 9, justifyContent: 'center', marginTop: 18 }}>
                {done.employee && (
                  <Link href={`/directory/${done.employee.employeeCode}`} className="btn ghost">
                    Open employee record
                  </Link>
                )}
                <Button variant="primary" onClick={() => router.push('/onboarding')}>
                  Back to onboarding list
                </Button>
              </div>
            </div>
          </div>
        </Card>
      </div>
    );

  /* ---------- the steps ---------- */
  const secretHint = (stored: string | undefined, typed: string) => (stored && !typed.trim() ? <span className="hint">Saved: {stored}. Type it again only to change it.</span> : null);
  const noAccess = (what: string, need: string) => (
    <div className="note-box" style={{ marginBottom: 14 }}>
      <ShieldIcon />
      <div>
        {what} need {need}. Someone with that access fills in this step before the onboarding is submitted.
      </div>
    </div>
  );
  const readOnlyNote = (what: string, need: string) => (
    <div className="note-box" style={{ marginBottom: 14 }}>
      <ShieldIcon />
      <div>
        You can see {what} but not change them ({need} is needed).
      </div>
    </div>
  );
  const fieldset = { border: 0, padding: 0, margin: 0, minWidth: 0 } as const;
  const phone = (value: string, onChange: (x: string) => void) => <PhoneInput key={loc.id} code={loc.phoneCode} digits={loc.phoneDigits} placeholder={phonePlaceholder} value={value} onChange={onChange} />;

  return (
    <div>
      <PageHeader
        eyebrow={`Onboarding ${initial.code}`}
        title={
          <>
            {displayName || initial.name || 'New joiner'}
            <span className="wz-country">{country}</span>
          </>
        }
        description="A guided 10-step wizard capturing the full employee record. Creates the employee as Onboarding and sends the request for approval."
        actions={
          <>
            <OnboardingStatusBadge status={initial.status} />
            <Button size="sm" onClick={() => setHistoryOpen(true)} title="Who started, saved, submitted or decided this onboarding">
              History
            </Button>
          </>
        }
      />
      {historyOpen && <HistoryDrawer id={initial.id} title={`${displayName || initial.name} · ${initial.code}`} onClose={() => setHistoryOpen(false)} />}

      {stale && (
        <div className="note-box" style={{ marginBottom: 14 }} role="alert">
          <ShieldIcon />
          <div style={{ flex: 1 }}>
            {stale === 'changed' ? 'Someone else saved this onboarding since you opened it, so your changes here are no longer saved. Reload to see theirs, then make yours again.' : 'This onboarding was submitted or closed elsewhere and can no longer be changed here.'}
          </div>
          <Button size="sm" variant="primary" onClick={() => void reload()}>
            Reload
          </Button>
        </div>
      )}
      {resubmitting && initial.decisionNote && (
        <div className="note-box" style={{ marginBottom: 14, background: '#fdf3df', borderColor: '#f3d9a4' }} role="status">
          <ShieldIcon />
          <div>
            <b>Sent back{initial.decidedBy ? ` by ${initial.decidedBy.name}` : ''}{initial.decidedAt ? ` on ${fmtDay(initial.decidedAt)}` : ''}:</b> “{initial.decisionNote}”
            <div style={{ fontSize: 12.5, color: 'var(--muted)', marginTop: 2 }}>Correct the steps, then send it for approval again. The employee record is replaced with the corrected one.</div>
          </div>
        </div>
      )}
      {!stale && <JoiningFormPanel c={initial} saveFirst={() => flushRef.current()} updatedAt={() => updatedAt.current} onReplace={onReplace} />}

      <Card className="lc-wiz">
        <div className="lc-wiz-top">
          <div className="t">
            Step <b>{step + 1}</b> of {steps.length} · {steps[step]}
          </div>
          <div className="lc-prog" role="progressbar" aria-valuemin={0} aria-valuemax={steps.length} aria-valuenow={step + 1}>
            <i style={{ width: `${((step + 1) / steps.length) * 100}%` }} />
          </div>
          <div className="p">{Math.round(((step + 1) / steps.length) * 100)}%</div>
        </div>
        <div className="stepper">
          {steps.map((s, i) => {
            const reachable = i < reached && i !== step;
            return (
              <div
                key={i}
                className={`step ${i < step ? 'done' : i === step ? 'active' : ''} ${stepHasProblems(i) ? 'fm-bad' : ''}`}
                role={reachable ? 'button' : undefined}
                tabIndex={reachable ? 0 : undefined}
                style={reachable ? { cursor: 'pointer' } : undefined}
                onClick={reachable ? () => goTo(i) : undefined}
                onKeyDown={
                  reachable
                    ? (e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          goTo(i);
                        }
                      }
                    : undefined
                }
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                  <div className={`num ${i < step ? 'done' : i === step ? 'active' : ''}`}>{i < step && !stepHasProblems(i) ? <CheckIcon style={{ width: 14, height: 14 }} /> : i + 1}</div>
                  <span className="lb" style={i <= step ? { color: 'var(--text)' } : undefined}>
                    <small>Step {i + 1}</small>
                    {s}
                  </span>
                </div>
                {i < steps.length - 1 && <div className={`step-line ${i < step ? 'done' : ''}`} />}
              </div>
            );
          })}
        </div>

        <div className="wizbody">
          {initial.offer && step === 0 && (
            <div className="note-box" style={{ marginBottom: 14 }}>
              <ShieldIcon />
              <div>
                <b>Started from Hiring Management.</b> Filled in from offer {initial.offer.code}: name, contact, organization, department, designation, reporting manager, joining date, employment type and salary. The work location comes from the offer. Date of birth, identity, bank and the other personal details are not captured while hiring, so complete them as you go.
                {!!initial.salary?.unmapped.length && <> {initial.salary.unmapped.map((u) => `${u.label} (${loc.currency} ${Number(u.amount).toLocaleString('en-US')})`).join(', ')} has no matching salary line here; add it if it applies.</>}
              </div>
            </div>
          )}

          {summary.length > 0 && (
            <div className="fm-errsum" role="alert">
              <div>
                <b>
                  Fix {summary.length} error{summary.length === 1 ? '' : 's'} to continue
                </b>
                <ul>
                  {summary.map((p) => (
                    <li key={`${p.key}-${p.msg}`}>
                      <button type="button" onClick={() => goTo(p.step)}>
                        {steps[p.step]}: {p.msg}
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          )}

          {step === 0 && (
            <>
              <h3>Personal details</h3>
              <p className="desc">Identity information for the new joiner. Age is worked out from the date of birth.</p>
              <div className="fg full" style={{ marginBottom: 18 }}>
                <label>
                  Work location <span className="req">*</span>
                </label>
                <div className="subseg" style={{ marginBottom: 0, flexWrap: 'wrap' }}>
                  {(initial.offer ? locations.filter((l) => l.id === loc.id) : locations).map((l) => (
                    <button key={l.id} type="button" className={l.id === loc.id ? 'on' : ''} onClick={() => l.id !== loc.id && setMoveTo(l.id)}>
                      {l.name}
                    </button>
                  ))}
                </div>
                <span className="hint">
                  {initial.offer
                    ? `Set by offer ${initial.offer.code}.`
                    : 'Phone format, address, identity documents, bank, salary and document lists follow the location. Changing it clears the details typed for the previous location.'}
                </span>
              </div>
              <div className="form-grid">
                {!isIndia && (
                  <Fg label="Full Name (as per passport)" required error={shownErr('personal.fullName')}>
                    <Input placeholder="e.g. Zayd Rahman" value={personal.fullName} onChange={(x) => setP('fullName', x)} />
                  </Fg>
                )}
                {isIndia && (
                  <>
                    <Fg label="First Name" required error={shownErr('personal.firstName')}>
                      <Input value={personal.firstName} onChange={(x) => setP('firstName', x)} />
                    </Fg>
                    <Fg label="Middle Name" error={shownErr('personal.middleName')}>
                      <Input value={personal.middleName} onChange={(x) => setP('middleName', x)} />
                    </Fg>
                    <Fg label="Last Name" required error={shownErr('personal.lastName')}>
                      <Input value={personal.lastName} onChange={(x) => setP('lastName', x)} />
                    </Fg>
                  </>
                )}
                <Fg label="Personal Mobile Number" required error={shownErr('personal.personalMobile')}>
                  {phone(personal.personalMobile, (x) => setP('personalMobile', x))}
                </Fg>
                <Fg label="Personal Email ID" required error={shownErr('personal.personalEmail')}>
                  <Input type="email" placeholder="name@email.com" value={personal.personalEmail} onChange={(x) => setP('personalEmail', x)} />
                </Fg>
                <Fg label="Date of birth" required error={shownErr('personal.dob')}>
                  <Input type="date" value={personal.dob} onChange={(x) => setP('dob', x)} />
                </Fg>
                <Fg label="Age">
                  <Input value={age} readOnly placeholder="from the date of birth" />
                </Fg>
                <Fg label="Nationality" required error={shownErr('personal.nationality')}>
                  <Select options={NATIONALITIES} placeholder="Select nationality…" value={personal.nationality} onChange={(x) => setPersonal((p) => ({ ...p, nationality: x, nationalityOther: x === 'Other' ? p.nationalityOther : '' }))} />
                </Fg>
                {personal.nationality === 'Other' && (
                  <Fg label="Specify nationality" required error={shownErr('personal.nationalityOther')}>
                    <Input placeholder="e.g. Ethiopian" value={personal.nationalityOther} onChange={(x) => setP('nationalityOther', x)} />
                  </Fg>
                )}
                <Fg label="Gender" required error={shownErr('personal.gender')}>
                  <Select options={GENDERS} placeholder="Select…" value={personal.gender} onChange={(x) => setP('gender', x)} />
                </Fg>
                <Fg label="Marital status" required error={shownErr('personal.maritalStatus')}>
                  <Select options={MARITAL_STATUSES} value={personal.maritalStatus} onChange={(x) => setP('maritalStatus', x)} />
                </Fg>
                <Fg label="Blood group">
                  <Select options={BLOOD_GROUPS} placeholder="Select…" value={personal.bloodGroup} onChange={(x) => setP('bloodGroup', x)} />
                </Fg>
                <Fg label={`Current address (${country})`} required full error={shownErr('personal.currentAddress')}>
                  <textarea rows={5} placeholder={ADDRESS[tpl]} value={personal.currentAddress} onChange={(e) => setP('currentAddress', e.target.value)} maxLength={500} style={{ padding: '9px 12px', border: '1px solid var(--border)', borderRadius: 'var(--r-sm)', fontSize: 13, fontFamily: 'inherit', resize: 'vertical' }} />
                </Fg>
                <TextArea label="Permanent address (home country)" placeholder={isIndia ? ADDRESS.india : 'House / Flat Number:\nBuilding / House Name:\nCity / District:\nState / Province:\nCountry:\nPostal Code:'} value={personal.permanentAddress} onChange={(x) => setP('permanentAddress', x.slice(0, 500))} />
              </div>
            </>
          )}

          {step === 1 && (
            <>
              <h3>Employment</h3>
              <p className="desc">Job details. Probation completion is 6 months after joining.</p>
              <div className="form-grid">
                <Fg label="Employee ID">
                  <Input readOnly value={initial.employee?.employeeCode ?? 'Assigned when the employee is created'} />
                </Fg>
                <Fg label="Organization" required error={shownErr('employment.companyId')}>
                  <SearchSelect
                    options={orgOptions.map((c) => ({ value: c.id, label: c.name, meta: !operatesHere(c) ? `Not in ${country}` : c.status === 'Inactive' ? `${c.shortCode} · Inactive` : c.shortCode }))}
                    value={employment.companyId}
                    onChange={(x) => setEmployment((p) => ({ ...p, companyId: x, departmentId: '', designationId: '' }))}
                    emptyText="No companies found"
                  />
                  {orgElsewhere && selectedCompany ? (
                    <span className="hint" style={{ color: 'var(--danger)' }}>
                      {selectedCompany.name} does not operate in {country}, so it has no departments here. Choose another organization.
                    </span>
                  ) : (
                    <span className="hint">Showing companies that operate in {country}.</span>
                  )}
                </Fg>
                <Fg label="Department" required error={shownErr('employment.departmentId')}>
                  <SearchSelect
                    options={companyDepts.map((d) => ({ value: d.id, label: d.name, meta: locationsLabel(d.locations) }))}
                    value={employment.departmentId}
                    onChange={(x) => setEmployment((p) => ({ ...p, departmentId: x, designationId: '' }))}
                    placeholder={selectedCompany ? 'Select department…' : 'Select an organization first'}
                    emptyText="No departments found"
                    disabled={!selectedCompany}
                  />
                  {selectedCompany && !companyDepts.length && <span className="hint">No departments for {selectedCompany.name} in {country}. Add them under Administration → Departments &amp; Designations.</span>}
                </Fg>
                <Fg label="Designation" required error={shownErr('employment.designationId')}>
                  <SearchSelect
                    options={deptDesigs.map((x) => ({ value: x.id, label: x.title }))}
                    value={employment.designationId}
                    onChange={(x) => setE('designationId', x)}
                    placeholder={selectedDept ? 'Select designation…' : 'Select a department first'}
                    emptyText="No designations found"
                    disabled={!selectedDept}
                  />
                </Fg>
                <Fg label="Reporting manager" error={shownErr('employment.managerId')}>
                  <SearchSelect options={people.map((e) => ({ value: e.id, label: e.name, meta: e.employeeCode }))} value={employment.managerId} onChange={(x) => setE('managerId', x)} placeholder="Search by name or employee ID…" emptyText="No employees found" />
                </Fg>
                <Fg label="Employment type" required error={shownErr('employment.employmentType')}>
                  <Select options={EMPLOYMENT_TYPES} value={employment.employmentType} onChange={(x) => setE('employmentType', x)} />
                </Fg>
                <Fg label="System role" required error={shownErr('employment.roleId')}>
                  {roles ? (
                    <select value={roleValue} onChange={(e) => setE('roleId', e.target.value)}>
                      {roles.map((r) => (
                        <option key={r.id} value={r.id}>
                          {r.name}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <Input readOnly value={roleName} />
                  )}
                  <span className="hint">{roles ? (roles.find((r) => r.id === roleValue)?.description ?? '') : 'Choosing another role needs Roles & Permissions → View.'}</span>
                  {(roleName === 'Super Admin' || roleName === 'HR') && (
                    <span className="hint" style={{ color: '#B45309' }}>
                      This role can see salary, bank and identity documents, so only a Super Admin can approve this onboarding.
                    </span>
                  )}
                  <span className="hint">Applied when the onboarding is approved.</span>
                </Fg>
                <Fg label="Work email (sign-in ID)" required error={shownErr('employment.workEmail')}>
                  <Input type="email" placeholder={suggestedEmail || 'name@gs-it.ae'} value={employment.workEmail} onChange={(x) => setE('workEmail', x)} />
                  <span className="hint">{signInEmail ? `Signs in as ${signInEmail}.` : 'Used to sign in.'} Leave blank to use the suggested address.</span>
                </Fg>
                <Fg label="Joining date" required error={shownErr('employment.joiningDate')}>
                  <Input type="date" value={employment.joiningDate} onChange={(x) => setE('joiningDate', x)} />
                </Fg>
                <Fg label="Probation Completion Date">
                  <Input readOnly value={probationDate} placeholder="6 months after joining" />
                </Fg>
                <Fg label="Work location">
                  <Input readOnly value={country} />
                  <span className="hint">Set in step 1</span>
                </Fg>
                <Fg label="Seating Location" error={shownErr('employment.seating')}>
                  <Select options={seats.length ? seats : ['No seating locations set']} value={seats.length ? seatValue : undefined} onChange={(x) => setE('seating', x)} />
                  {!seats.length && <span className="hint">Add seating locations for {country} under Administration → System Settings.</span>}
                </Fg>
                <Fg label="Work Phone (Official Mobile)" error={shownErr('employment.workPhone')}>
                  {phone(employment.workPhone, (x) => setE('workPhone', x))}
                </Fg>
                <Fg label="Extension" error={shownErr('employment.extension')}>
                  <Input placeholder="e.g. 712" value={employment.extension} onChange={(x) => setE('extension', x.slice(0, 20))} />
                </Fg>
              </div>
            </>
          )}

          {step === 2 && (
            <>
              <h3>{isIndia ? 'Passport / Aadhaar / PAN details' : 'Passport / Visa / EID details'}</h3>
              <p className="desc">{isIndia ? 'Statutory identity documents for India. Aadhaar and PAN are used for payroll, PF and tax filing.' : 'Statutory identity documents. Expiry dates flow into renewal reminders.'}</p>
              {!idView ? (
                noAccess('Identity details', 'Identity & bank → View and Edit')
              ) : (
                <>
                  {!idEdit && readOnlyNote('the identity details', 'Identity & bank → Edit')}
                  <fieldset disabled={!idEdit} style={fieldset}>
                    {isIndia ? (
                      <div className="id-cols">
                        <div className="id-col">
                          <div className="id-h">Passport</div>
                          <Fg label="Name as per Passport" error={shownErr('identity.passportName')}>
                            <Input placeholder="Exactly as printed on the passport" value={idName('passportName')} onChange={(x) => setName('passportName', x)} />
                          </Fg>
                          <Fg label="Passport Number" error={shownErr('identity.passportNumber')}>
                            <Input placeholder={storedId?.passportNumber ? 'Type to change' : 'e.g. K1234567 (if the employee has a passport)'} value={identity.passportNumber} onChange={(x) => setI('passportNumber', x)} />
                            {secretHint(storedId?.passportNumber, identity.passportNumber)}
                          </Fg>
                          <Fg label="Passport Expiry Date" error={shownErr('identity.passportExpiry')}>
                            <Input type="date" value={identity.passportExpiry} onChange={(x) => setI('passportExpiry', x)} />
                          </Fg>
                        </div>
                        <div className="id-col">
                          <div className="id-h">Aadhaar</div>
                          <Fg label="Name as per Aadhaar" required error={shownErr('identity.aadhaarName')}>
                            <Input placeholder="Exactly as printed on the Aadhaar card" value={idName('aadhaarName')} onChange={(x) => setName('aadhaarName', x)} />
                          </Fg>
                          <Fg label="Aadhaar Number" required error={shownErr('identity.aadhaar')}>
                            <Input placeholder={storedId?.aadhaar ? 'Type to change' : '12-digit Aadhaar'} value={identity.aadhaar} onChange={(x) => setI('aadhaar', x)} />
                            {secretHint(storedId?.aadhaar, identity.aadhaar)}
                          </Fg>
                        </div>
                        <div className="id-col id-pan">
                          <div className="id-h">PAN</div>
                          <Fg label="Name as per PAN" required error={shownErr('identity.panName')}>
                            <Input placeholder="Exactly as printed on the PAN card" value={idName('panName')} onChange={(x) => setName('panName', x)} />
                          </Fg>
                          <Fg label="PAN Number" required error={shownErr('identity.pan')}>
                            <Input placeholder={storedId?.pan ? 'Type to change' : 'e.g. ABCDE1234F'} value={identity.pan} onChange={(x) => setI('pan', x.toUpperCase())} />
                            {secretHint(storedId?.pan, identity.pan)}
                          </Fg>
                        </div>
                      </div>
                    ) : (
                      <div className="form-grid">
                        <Fg label="Passport Number" required error={shownErr('identity.passportNumber')}>
                          <Input placeholder={storedId?.passportNumber ? 'Type to change' : ''} value={identity.passportNumber} onChange={(x) => setI('passportNumber', x)} />
                          {secretHint(storedId?.passportNumber, identity.passportNumber)}
                        </Fg>
                        <Fg label="Emirates ID" error={shownErr('identity.emiratesId')}>
                          <Input placeholder={storedId?.emiratesId ? 'Type to change' : '784-YYYY-NNNNNNN-N'} value={identity.emiratesId} onChange={(x) => setI('emiratesId', x)} />
                          {secretHint(storedId?.emiratesId, identity.emiratesId)}
                        </Fg>
                        <Fg label="Passport Expiry Date" error={shownErr('identity.passportExpiry')}>
                          <Input type="date" value={identity.passportExpiry} onChange={(x) => setI('passportExpiry', x)} />
                        </Fg>
                        <Fg label="Visa Expiry Date" error={shownErr('identity.visaExpiry')}>
                          <Input type="date" value={identity.visaExpiry} onChange={(x) => setI('visaExpiry', x)} />
                        </Fg>
                        <Fg label="EID Expiry Date" error={shownErr('identity.emiratesIdExpiry')}>
                          <Input type="date" value={identity.emiratesIdExpiry} onChange={(x) => setI('emiratesIdExpiry', x)} />
                        </Fg>
                        <Fg label="Labour Card Issue Date" error={shownErr('identity.labourCardIssue')}>
                          <Input type="date" value={identity.labourCardIssue} onChange={(x) => setI('labourCardIssue', x)} />
                        </Fg>
                        <Fg label="Labour Card Expiry Date" error={shownErr('identity.labourCardExpiry')}>
                          <Input type="date" value={identity.labourCardExpiry} onChange={(x) => setI('labourCardExpiry', x)} />
                        </Fg>
                      </div>
                    )}
                  </fieldset>
                  <div className="note-box" style={{ marginTop: 10 }}>
                    <ShieldIcon />
                    <div>Numbers are stored encrypted and shown masked. {isIndia ? 'Passport is optional for India.' : 'Visa / EID / Labour Card apply to UAE employees.'} Attach copies of the documents in step 8.</div>
                  </div>
                </>
              )}
            </>
          )}

          {step === 3 && (
            <>
              <h3>Emergency contacts</h3>
              <p className="desc">{isIndia ? 'Emergency contacts in India. At least one is needed.' : 'Local (UAE) and home-country contacts. At least one is needed.'}</p>
              {shownErr('emergency') && (
                <div className="tx-err" role="alert" style={{ marginBottom: 10 }}>
                  {shownErr('emergency')}
                </div>
              )}
              {(
                [
                  [emA, setEmA, 'emA', groups[0], true],
                  [emB, setEmB, 'emB', groups[1], isIndia],
                ] as const
              ).map(([rows, setRows, tag, group, local], gi) => (
                <div key={tag}>
                  <div className="subhd" style={gi ? { marginTop: 16 } : undefined}>
                    {group}
                  </div>
                  <Repeatable<EmergencyContact>
                    label={isIndia ? (gi ? 'alternate contact' : 'primary contact') : gi ? 'home contact' : 'local contact'}
                    title={isIndia ? (gi ? 'Alternate contact' : 'Primary contact') : gi ? 'Home contact' : 'Local contact'}
                    rows={rows}
                    onChange={setRows}
                    blank={() => blankContact(group)}
                    render={(r, up, i) => (
                      <div className="form-grid">
                        <Fg label="Name" error={shownErr(`${tag}.${i}.name`)}>
                          <Input value={r.name} onChange={(x) => up({ name: x })} />
                        </Fg>
                        <Fg label="Relationship" error={shownErr(`${tag}.${i}.relationship`)}>
                          <Input value={r.relationship} onChange={(x) => up({ relationship: x })} />
                        </Fg>
                        <Fg label="Mobile Number" error={shownErr(`${tag}.${i}.mobile`)}>
                          {local ? phone(r.mobile, (x) => up({ mobile: x })) : <Input type="tel" placeholder="+ country code …" value={r.mobile} onChange={(x) => up({ mobile: x.slice(0, 30) })} />}
                        </Fg>
                      </div>
                    )}
                  />
                </div>
              ))}
            </>
          )}

          {step === 4 && (
            <>
              <h3>Work experience &amp; education</h3>
              <p className="desc">Prior experience and qualifications. Add multiple entries.</p>
              <div className="subhd">Work Experience</div>
              <div className="form-grid" style={{ marginBottom: 12 }}>
                <Fg label="Total Experience before joining">
                  <Input placeholder="e.g. 6 years" value={totalExperience} onChange={(x) => setTotalExperience(x.slice(0, 40))} />
                </Fg>
              </div>
              <Repeatable<ExperienceRow>
                label="experience"
                title="Experience"
                rows={exp}
                onChange={setExp}
                blank={blankExperience}
                render={(r, up, i) => (
                  <div className="form-grid">
                    <Fg label="Company Name" error={shownErr(`exp.${i}.company`)}>
                      <Input value={r.company} onChange={(x) => up({ company: x })} />
                    </Fg>
                    <Fg label="Location" error={shownErr(`exp.${i}.location`)}>
                      <Input value={r.location} onChange={(x) => up({ location: x })} />
                    </Fg>
                    <Fg label="From Date" error={shownErr(`exp.${i}.from`)}>
                      <Input type="date" value={r.from} onChange={(x) => up({ from: x })} />
                    </Fg>
                    <Fg label="To Date" error={shownErr(`exp.${i}.to`)}>
                      <Input type="date" value={r.to} onChange={(x) => up({ to: x })} />
                    </Fg>
                    <Fg label="Job Title" error={shownErr(`exp.${i}.title`)}>
                      <Input value={r.title} onChange={(x) => up({ title: x })} />
                    </Fg>
                    <Fg label="Mode of work" error={shownErr(`exp.${i}.mode`)}>
                      <Select options={WORK_MODES} value={r.mode} onChange={(x) => up({ mode: x })} />
                    </Fg>
                  </div>
                )}
              />
              <div className="subhd" style={{ marginTop: 16 }}>
                Education
              </div>
              <Repeatable<EducationRow>
                label="education"
                title="Education"
                rows={edu}
                onChange={setEdu}
                blank={blankEducation}
                render={(r, up, i) => (
                  <div className="form-grid">
                    <Fg label="Highest Educational Qualification" error={shownErr(`edu.${i}.qualification`)}>
                      <Input value={r.qualification} onChange={(x) => up({ qualification: x })} />
                    </Fg>
                    <Fg label="School / University" error={shownErr(`edu.${i}.institution`)}>
                      <Input value={r.institution} onChange={(x) => up({ institution: x })} />
                    </Fg>
                    <Fg label="Course Name" error={shownErr(`edu.${i}.course`)}>
                      <Input value={r.course} onChange={(x) => up({ course: x })} />
                    </Fg>
                    <Fg label="Field of study" error={shownErr(`edu.${i}.field`)}>
                      <Input value={r.field} onChange={(x) => up({ field: x })} />
                    </Fg>
                    <Fg label="Starting Year" error={shownErr(`edu.${i}.startYear`)}>
                      <Input placeholder="YYYY" value={r.startYear} onChange={(x) => up({ startYear: yearOnly(x) })} />
                    </Fg>
                    <Fg label="Ending Year" error={shownErr(`edu.${i}.endYear`)}>
                      <Input placeholder="YYYY" value={r.endYear} onChange={(x) => up({ endYear: yearOnly(x) })} />
                    </Fg>
                  </div>
                )}
              />
            </>
          )}

          {step === 5 && (
            <>
              <h3>Family</h3>
              <p className="desc">Family members. Add multiple entries.</p>
              <Repeatable<FamilyRow>
                label="family member"
                title="Family member"
                rows={fam}
                onChange={setFam}
                blank={blankFamily}
                render={(r, up, i) => (
                  <div className="form-grid">
                    <Fg label="Name" error={shownErr(`fam.${i}.name`)}>
                      <Input value={r.name} onChange={(x) => up({ name: x })} />
                    </Fg>
                    <Fg label="Relationship" error={shownErr(`fam.${i}.relationship`)}>
                      <Input value={r.relationship} onChange={(x) => up({ relationship: x })} />
                    </Fg>
                    <Fg label="Date of Birth" error={shownErr(`fam.${i}.dob`)}>
                      <DateField value={r.dob} max={today} onChange={(e) => up({ dob: e.target.value })} />
                    </Fg>
                    <Fg label="Occupation" error={shownErr(`fam.${i}.occupation`)}>
                      <Input value={r.occupation} onChange={(x) => up({ occupation: x })} />
                    </Fg>
                  </div>
                )}
              />
            </>
          )}

          {step === 6 && (
            <>
              <h3>Bank &amp; PF details</h3>
              <p className="desc">Salary account. This data is shared with Payroll once the onboarding is approved.</p>
              {!idView ? (
                noAccess('Bank details', 'Identity & bank → View and Edit')
              ) : (
                <>
                  {!idEdit && readOnlyNote('the bank details', 'Identity & bank → Edit')}
                  <fieldset disabled={!idEdit} style={fieldset}>
                    <div className="form-grid">
                      <Fg label="Payment Mode" required error={shownErr('bank.paymentMode')}>
                        <Select options={payModes} value={payMode} onChange={(x) => setB('paymentMode', x)} />
                      </Fg>
                      <Fg label="Bank Name" required error={shownErr('bank.bankName')}>
                        <Input value={bank.bankName} onChange={(x) => setB('bankName', x)} />
                      </Fg>
                      <Fg label="Account Holder Name" required error={shownErr('bank.accountName')}>
                        <Input value={holder} onChange={(x) => setName('accountName', x)} placeholder="As on the bank account" />
                      </Fg>
                      {isIndia ? (
                        <>
                          <Fg label="Bank Account Number" required error={shownErr('bank.accountNumber')}>
                            <Input value={bank.accountNumber} onChange={(x) => setB('accountNumber', x)} placeholder={storedBank?.accountNumber ? 'Type to change' : '9 to 18 digits'} />
                            {secretHint(storedBank?.accountNumber, bank.accountNumber)}
                          </Fg>
                          {bank.accountNumber.trim() !== '' && (
                            <Fg label="Confirm Bank Account Number" required error={shownErr('bank.accountNumberConfirm') ?? (accountConfirm.trim() && accountConfirm.replace(/\s/g, '') !== bank.accountNumber.replace(/\s/g, '') ? 'The two account numbers do not match.' : undefined)}>
                              <input value={accountConfirm} onChange={(e) => setAccountConfirm(e.target.value)} onPaste={(e) => e.preventDefault()} onDrop={(e) => e.preventDefault()} placeholder="Type the account number again" autoComplete="off" />
                              {accountConfirm.trim() !== '' && accountConfirm.replace(/\s/g, '') === bank.accountNumber.replace(/\s/g, '') && <span className="hint">✓ Both entries match. Pasting is turned off, so type it again.</span>}
                            </Fg>
                          )}
                          <Fg label="IFSC Code" required error={shownErr('bank.branchCode')}>
                            <Input value={bank.branchCode} onChange={(x) => setB('branchCode', x.toUpperCase())} placeholder="e.g. HDFC0001234" />
                          </Fg>
                          <Fg label="Branch Name" required error={shownErr('bank.branchName')}>
                            <Input value={bank.branchName} onChange={(x) => setB('branchName', x)} placeholder="e.g. Kakkanad, Kochi" />
                          </Fg>
                        </>
                      ) : (
                        <>
                          <Fg label="IBAN Number" required error={shownErr('bank.accountNumber')}>
                            <Input placeholder={storedBank?.accountNumber ? 'Type to change' : 'AE•• •••• •••• •••• •••• •••'} value={bank.accountNumber} onChange={(x) => setB('accountNumber', x)} />
                            {secretHint(storedBank?.accountNumber, bank.accountNumber) ?? <span className="hint">AE + 21 digits (23 characters). Spaces are ignored.</span>}
                          </Fg>
                          <Fg label="Routing Number" error={shownErr('bank.branchCode')}>
                            <Input placeholder="MOL-ENBD-…" value={bank.branchCode} onChange={(x) => setB('branchCode', x)} />
                          </Fg>
                        </>
                      )}
                    </div>
                    {isIndia && (
                      <>
                        <div className="subhd" style={{ marginTop: 14 }}>
                          PF Details (India)
                        </div>
                        <div className="form-grid">
                          <Fg label="Already enrolled in PF?" required error={shownErr('bank.pfEnrolled')}>
                            <Select options={['Yes', 'No']} placeholder="Select…" value={bank.pfEnrolled} onChange={(x) => setB('pfEnrolled', x)} />
                          </Fg>
                          {pfYes && (
                            <>
                              <Fg label="UAN Number" required error={shownErr('bank.uan')}>
                                <Input placeholder={storedBank?.uan ? 'Type to change' : '12-digit UAN'} value={bank.uan} onChange={(x) => setB('uan', x)} />
                                {secretHint(storedBank?.uan, bank.uan)}
                              </Fg>
                              <Fg label="Registered mobile number linked to UAN" required error={shownErr('bank.uanMobile')}>
                                {phone(bank.uanMobile, (x) => setB('uanMobile', x))}
                              </Fg>
                              <Fg label="Previous PF Member ID (if available)" error={shownErr('bank.pfMemberId')}>
                                <Input placeholder="e.g. KRKOC00123450000012345" value={bank.pfMemberId} onChange={(x) => setB('pfMemberId', x.toUpperCase().slice(0, 30))} />
                              </Fg>
                              <Fg label="EPS eligibility (if applicable)" error={shownErr('bank.epsEligibility')}>
                                <Select options={['Eligible', 'Not eligible', 'Not sure']} placeholder="Select…" value={bank.epsEligibility} onChange={(x) => setB('epsEligibility', x)} />
                              </Fg>
                            </>
                          )}
                        </div>
                        {bank.pfEnrolled === 'No' && (
                          <div className="hint" style={{ marginTop: 8 }}>
                            No existing PF account. Payroll will create a UAN for the employee after joining.
                          </div>
                        )}
                      </>
                    )}
                  </fieldset>
                </>
              )}
            </>
          )}

          {step === 7 && (
            <>
              <h3>Salary</h3>
              <p className="desc">Monthly salary structure. The statutory deductions and employer contributions are worked out for {country} on the server.</p>
              {!salView ? (
                noAccess('Salary details', 'Salary → View and Edit')
              ) : (
                <>
                  {!salEdit && readOnlyNote('the salary', 'Salary → Edit')}
                  {shownErr('salary.earnings') && (
                    <div className="tx-err" role="alert" style={{ marginBottom: 10 }}>
                      {shownErr('salary.earnings')}
                    </div>
                  )}
                  <fieldset disabled={!salEdit} style={fieldset}>
                    <div className="subhd">{isIndia ? 'Earnings (monthly)' : `Earnings (${country})`}</div>
                    <div className="form-grid">
                      {earnLabels.map((l, i) => (
                        <Fg key={l} label={l} required={i === 0} error={shownErr(`salary.${l}`)}>
                          <Input type="number" placeholder={isIndia ? undefined : loc.currency} value={sal[l] ?? ''} onChange={(x) => setSal((p) => ({ ...p, [l]: x }))} />
                        </Fg>
                      ))}
                      <Fg label={isIndia ? 'Total Earnings (Gross)' : 'Total Salary'}>
                        <Input readOnly value={cur2(totalEarn)} />
                      </Fg>
                    </div>
                    {isIndia && (
                      <>
                        <div className="subhd" style={{ marginTop: 14 }}>
                          Deductions (monthly)
                        </div>
                        <div className="form-grid">
                          <Fg label="EPF Contribution (employee, 12%)">
                            <Input readOnly value={cur2(f('epfEmployee'))} />
                          </Fg>
                          <Fg label={f('esiEmployee') > 0 ? 'ESI Contribution (employee, 0.75%)' : 'ESI Contribution (not applicable)'}>
                            <Input readOnly value={cur2(f('esiEmployee'))} />
                          </Fg>
                          <Fg label="Professional Tax (Kerala)">
                            <Input readOnly value={cur2(f('professionalTax'))} />
                          </Fg>
                          {INDIA_DED.map((l) => (
                            <Fg key={l} label={l} error={shownErr(`salary.${l}`)}>
                              <Input type="number" value={sal[l] ?? ''} onChange={(x) => setSal((p) => ({ ...p, [l]: x }))} />
                            </Fg>
                          ))}
                          <Fg label="Total Deductions">
                            <Input readOnly value={cur2(f('employeeStatutory') + typedDed)} />
                          </Fg>
                        </div>
                        <label className="notify-check" style={{ margin: '12px 0 0', cursor: 'pointer' }}>
                          <input type="checkbox" checked={pfFullWage} onChange={(e) => setPfFullWage(e.target.checked)} className="chk" style={{ width: 15, height: 15 }} />
                          Contribute to PF on the full wage, above the ₹15,000 ceiling (voluntary higher contribution)
                        </label>
                      </>
                    )}
                  </fieldset>
                  {isIndia ? (
                    <>
                      <div className="subhd" style={{ marginTop: 14 }}>
                        Take Home Salary
                      </div>
                      <div className="form-grid">
                        <Fg label="Take Home Salary Amount (Net Pay, before income tax)">
                          <Input readOnly value={cur2(preview?.netPay ?? 0)} />
                        </Fg>
                      </div>
                      <div className="subhd" style={{ marginTop: 16 }}>
                        Benefits Contribution Summary
                      </div>
                      <table style={{ border: '1px solid var(--border)', borderRadius: 'var(--r-sm)' }}>
                        <thead>
                          <tr>
                            <th>Benefits</th>
                            <th>Employee Contribution</th>
                            <th>Employer Contribution</th>
                          </tr>
                        </thead>
                        <tbody>
                          {(
                            [
                              ['EPF Contribution', f('epfEmployee'), f('epfEmployer')],
                              ['EPS Contribution (pension)', 0, f('eps')],
                              ['ESI Contribution', f('esiEmployee'), f('esiEmployer')],
                              ['Employer EDLI Contribution', 0, f('edli')],
                              ['Employer EPF Admin Charges', 0, f('admin')],
                              ['Professional Tax', f('professionalTax'), 0],
                              ['Total Contribution', f('employeeStatutory'), f('employerContributions')],
                              ['Gratuity provision (not paid out monthly)', 0, f('gratuity')],
                            ] as const
                          ).map((r, i) => (
                            <tr key={r[0]} style={i === 6 ? { fontWeight: 700, background: 'var(--bg)' } : undefined}>
                              <td>{r[0]}</td>
                              <td className="mono">{cur2(r[1])}</td>
                              <td className="mono">{cur2(r[2])}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                      <div className="note-box" style={{ marginTop: 12 }}>
                        <ClockIcon />
                        <div style={{ fontSize: 12.5, lineHeight: 1.55 }}>
                          <b>Monthly cost to company: {cur2(f('monthlyCtc'))}</b> ({cur2(f('monthlyCtc') * 12)} a year) = gross + employer contributions + gratuity provision. Wages for PF, ESI and gratuity are {cur2(f('wages'))} here (the Basic, never less than half of gross). Income tax (TDS) is not included: Payroll works it out each month. The figures are indicative; the deductions are saved with the employee.
                        </div>
                      </div>
                    </>
                  ) : (
                    <>
                      <div className="subhd" style={{ marginTop: 16 }}>
                        Statutory items and benefits (monthly)
                      </div>
                      <table style={{ border: '1px solid var(--border)', borderRadius: 'var(--r-sm)' }}>
                        <thead>
                          <tr>
                            <th>Item</th>
                            <th>Employee</th>
                            <th>Employer</th>
                          </tr>
                        </thead>
                        <tbody>
                          <tr>
                            <td>Income tax</td>
                            <td className="mono">Nil</td>
                            <td className="mono">—</td>
                          </tr>
                          <tr>
                            <td>Pension (GPSSA){f('pensionEmployee') > 0 ? '' : ': UAE nationals only'}</td>
                            <td className="mono">{f('pensionEmployee') > 0 ? cur2(f('pensionEmployee')) : 'Not applicable'}</td>
                            <td className="mono">{f('pensionEmployee') > 0 ? cur2(f('pensionEmployer')) : 'Not applicable'}</td>
                          </tr>
                          <tr>
                            <td>Unemployment insurance (ILOE)</td>
                            <td className="mono">{cur2(f('iloe'))}</td>
                            <td className="mono">—</td>
                          </tr>
                          <tr>
                            <td>End-of-service gratuity provision (years 1 to 5)</td>
                            <td className="mono">—</td>
                            <td className="mono">{cur2(f('gratuityFirstFive'))}</td>
                          </tr>
                          <tr>
                            <td>End-of-service gratuity provision (from year 6)</td>
                            <td className="mono">—</td>
                            <td className="mono">{cur2(f('gratuityAfterFive'))}</td>
                          </tr>
                          <tr style={{ fontWeight: 700, background: 'var(--bg)' }}>
                            <td>Net monthly pay (WPS)</td>
                            <td className="mono" colSpan={2}>
                              {cur2(preview?.netPay ?? 0)}
                            </td>
                          </tr>
                        </tbody>
                      </table>
                      <div className="note-box" style={{ marginTop: 12 }}>
                        <ClockIcon />
                        <div style={{ fontSize: 12.5, lineHeight: 1.55 }}>
                          The net pay flows into the WPS payroll file. The UAE has no personal income tax. Pension (GPSSA) applies to UAE nationals only{nationalityShown === 'UAE' ? '' : ' (the nationality in step 1 decides it, once saved)'}. ILOE is paid by the employee, so it is not taken off the net pay. Gratuity is the employer&apos;s liability, set aside and paid on exit. The figures are indicative.
                        </div>
                      </div>
                    </>
                  )}
                </>
              )}
            </>
          )}

          {step === 8 && (
            <>
              <h3>Documents</h3>
              <p className="desc">A copy of each document, expiry dates for the ones that run out (so reminders can be sent), and the details printed on them.</p>
              <ServerDocumentFiles key={initial.id} caseId={initial.id} initial={initial.documents} />
              <label className="notify-check" style={{ margin: '0 0 12px', cursor: 'pointer' }}>
                <input type="checkbox" checked={notify} onChange={(e) => setNotify(e.target.checked)} className="chk" style={{ width: 15, height: 15 }} />
                Notify employee when documents are uploaded
              </label>
              <div className="subhd">Expiry reminders</div>
              <p className="desc">Employees are notified automatically before any document with an expiry date runs out.</p>
              <div className="form-grid" style={{ marginBottom: 6 }}>
                <div className="fg">
                  <label>Remind before expiry</label>
                  <ChipToggle items={REMINDER_DAYS} selected={reminderDays} onToggle={(x) => toggle(reminderDays, setReminderDays, x)} format={(d) => `${d} days`} />
                </div>
                <div className="fg">
                  <label>Notify</label>
                  <ChipToggle items={REMINDER_TO} selected={reminderTo} onToggle={(x) => toggle(reminderTo, setReminderTo, x)} />
                </div>
              </div>
              <div className="note-box" style={{ marginBottom: 14 }}>
                <ClockIcon />
                <div>
                  {dated.length} of {expiringDocs.length} expiry dates entered
                  {nearest ? ` · nearest: ${nearest} on ${expiryOf(nearest)} (${daysUntil(expiryOf(nearest), today) < 0 ? 'already expired' : `${daysUntil(expiryOf(nearest), today)} days`})` : ''}.{' '}
                  {reminderDays.size && reminderTo.size ? `Reminders go to ${[...reminderTo].join(', ')} ${daysSorted.join(' / ')} days before each expiry.` : 'Select at least one reminder interval and one recipient to enable reminders.'}
                </div>
              </div>
              <div className="subhd">Documents for {country}</div>
              <div className="ds-grid">
                {docList.map((d) => {
                  const fromId = d in identityExpiry;
                  const expiring = EXPIRING_DOCS.includes(d);
                  const text = DOC_TEXT[d];
                  const stored = initial.documents.details?.[d];
                  return (
                    <div key={d} className="fg ds-card">
                      <label>
                        {d}
                        <span className={`ds-tag ${requiredList.includes(d) ? 'req' : ''}`}>{requiredList.includes(d) ? 'Required' : 'Optional'}</span>
                      </label>
                      {expiring &&
                        (fromId ? (
                          <span className="hint">{idView ? (identityExpiry[d] ? `Expires ${identityExpiry[d]} (step 3)` : 'Expiry date: enter it in step 3') : 'Expiry date is kept with the identity details'}</span>
                        ) : (
                          <div style={{ marginTop: 4 }}>
                            <label style={{ fontSize: 12, fontWeight: 600, color: 'var(--text-2)' }}>
                              Expiry date <span style={{ fontWeight: 400, color: 'var(--faint)' }}>· used for reminders</span>
                            </label>
                            <DateField value={expiries[d] ?? ''} onChange={(e) => setExpiries((p) => ({ ...p, [d]: e.target.value }))} style={{ width: '100%', marginTop: 4 }} />
                          </div>
                        ))}
                      {text && idView && (
                        <div style={{ marginTop: 8 }}>
                          <label style={{ fontSize: 12, fontWeight: 600, color: 'var(--text-2)' }}>
                            {text.label} <span style={{ fontWeight: 400, color: 'var(--faint)' }}>· optional</span>
                          </label>
                          <input
                            value={details[d] ?? ''}
                            onChange={(e) => setDetails((p) => ({ ...p, [d]: e.target.value.slice(0, 500) }))}
                            placeholder={stored ? `Saved: ${stored}. Type to change` : text.placeholder}
                            autoComplete="off"
                            disabled={!idEdit}
                            style={{ width: '100%', marginTop: 4 }}
                          />
                        </div>
                      )}
                      {!expiring && !text && <span className="hint">Collect a copy.</span>}
                    </div>
                  );
                })}
              </div>
            </>
          )}

          {step === 9 && (
            <>
              <h3>Assets &amp; approval</h3>
              <p className="desc">Pre-provision assets and send the request for approval.</p>
              <div className="subhd">Assets required</div>
              <div style={{ display: 'flex', gap: 9, flexWrap: 'wrap', marginBottom: 16 }}>
                {ASSET_OPTIONS.map((x) => (
                  <button key={x} type="button" className="chip" onClick={() => toggle(assets, setAssets, x)} style={assets.has(x) ? { background: 'var(--primary-50)', borderColor: 'var(--primary-100)', color: 'var(--primary)' } : undefined}>
                    {x}
                  </button>
                ))}
              </div>
              <div className="subhd">Review</div>
              <div className="lc-sum">
                <Avatar initials={displayName ? initialsOf(displayName) : '?'} seed={selectedDept?.name ?? ''} size={48} />
                <div>
                  <div className="lc-sum-n">{displayName || 'New joiner'}</div>
                  <div className="lc-sum-s">
                    {designationTitle ?? 'Designation not set'} · {selectedDept?.name ?? 'Department not set'}
                    {selectedCompany ? ` · ${selectedCompany.name}` : ''}
                  </div>
                </div>
                <div className="lc-sum-tags">
                  <span className="lc-pill">{country}</span>
                  <span className="lc-pill">{roleName}</span>
                  <span className="lc-pill">{employment.joiningDate ? `Joins ${employment.joiningDate}` : 'Joining date not set'}</span>
                </div>
              </div>
              <div className="g2 lc-review">
                <div>
                  <div className="field">
                    <span className="k">Employee ID</span>
                    <span className="v">{initial.employee?.employeeCode ?? 'Assigned on creation'}</span>
                  </div>
                  <div className="field">
                    <span className="k">Work location</span>
                    <span className="v">{country}</span>
                  </div>
                  <div className="field">
                    <span className="k">Department</span>
                    <span className="v">{selectedDept?.name ?? '—'}</span>
                  </div>
                  <div className="field">
                    <span className="k">System role</span>
                    <span className="v">{roleName}</span>
                  </div>
                  <div className="field">
                    <span className="k">Sign-in email</span>
                    <span className="v">{signInEmail || '—'}</span>
                  </div>
                  <div className="field">
                    <span className="k">Bank &amp; salary</span>
                    <span className="v">{`${loc.currency} · ${isIndia ? 'EPF/UAN' : 'WPS'}`}</span>
                  </div>
                </div>
                <div>
                  <div className="field">
                    <span className="k">Assets</span>
                    <span className="v">{assets.size ? [...assets].join(', ') : '—'}</span>
                  </div>
                  <div className="field">
                    <span className="k">After this step</span>
                    <span className="v">Pending approval</span>
                  </div>
                  <div className="field">
                    <span className="k">Expiry reminders</span>
                    <span className="v">{dated.length ? `${dated.length} document(s) · ${daysSorted.join('/')} days` : 'No expiry dates entered'}</span>
                  </div>
                  <div className="field">
                    <span className="k">Probation completion</span>
                    <span className="v">{probationDate || '6 months after joining'}</span>
                  </div>
                </div>
              </div>
              <div className="note-box row-gap">
                <CheckIcon />
                <div>
                  {resubmitting ? 'Sending it again replaces the employee record with the corrected one and puts it in front of an approver.' : 'Creating the employee adds the record with status Onboarding and sends the onboarding for approval.'} Someone else with Onboarding → Edit, who did not fill it in, approves it; a joiner who will be Super Admin or HR needs a Super Admin. The joiner cannot sign in until it is approved.
                </div>
              </div>
              {!mayFinish && <div className="hint" style={{ marginTop: 8 }}>{resubmitting ? 'Sending it for approval again needs Onboarding → Edit.' : 'Creating the employee needs Onboarding → Add. Ask someone who has it to finish this onboarding.'}</div>}
            </>
          )}
        </div>

        <div className="wizfoot">
          <div className="autosave">
            <span className="dot" /> {saveState.error ? <span style={{ color: '#B91C1C', fontWeight: 600 }}>Not saved: {saveState.error}</span> : saveState.at ? `Saved at ${clockTime(saveState.at)}` : 'Saved automatically as you type'}
            {finishError && <span style={{ marginLeft: 14, color: '#B91C1C', fontWeight: 600 }}>{finishError}</span>}
          </div>
          <div style={{ display: 'flex', gap: 9 }}>
            {step > 0 && (
              <Button variant="ghost" onClick={() => goTo(step - 1)}>
                Back
              </Button>
            )}
            <Button variant="ghost" onClick={() => void saveAndClose()}>
              Save and close
            </Button>
            <Button variant="primary" onClick={next} disabled={busy || !!stale || (step === STEPS.length - 1 && !mayFinish)}>
              {step === STEPS.length - 1 ? (busy ? 'Checking…' : resubmitting ? 'Send for approval again' : 'Create employee') : 'Continue'}
            </Button>
          </div>
        </div>
      </Card>

      <ConfirmDialog
        open={!!moveTo}
        title="Change the work location?"
        message={`The form changes to ${locations.find((l) => l.id === moveTo)?.name ?? 'the new location'}. Identity, bank, salary, document details, phone numbers and the organization typed for ${country} are cleared.`}
        confirmLabel="Change location"
        danger
        onConfirm={() => moveTo && void changeLocation(moveTo)}
        onCancel={() => setMoveTo(null)}
      />
    </div>
  );
}

/** A case that cannot be changed here (submitted, approved, discarded, or no Onboarding → Edit), with its history.
    One awaiting approval can be reviewed from here by someone who may decide. */
function CaseSummary({ c, notice, onReplace, onEdit }: { c: OnboardingCase; notice?: string; onReplace: (c: OnboardingCase, notice?: string) => void; onEdit: () => void }) {
  const me = useAuth().user;
  const [reviewing, setReviewing] = useState(false);
  const rows: [string, string][] = [
    ['Onboarding', c.code],
    ['Status', ONBOARDING_STATUS_LABEL[c.status]],
    ['Work location', c.location.name],
    ['Joining date', c.joiningDate ?? '—'],
    ['From', c.offer ? `Offer ${c.offer.code}` : 'Started by hand'],
    ['Started by', c.createdBy.name],
    ['Employee ID', c.employee?.employeeCode ?? '—'],
    ['Submitted', c.submittedBy && c.submittedAt ? `${c.submittedBy.name} · ${fmtDay(c.submittedAt)}` : '—'],
    ['Decided', c.decidedBy && c.decidedAt ? `${c.decidedBy.name} · ${fmtDay(c.decidedAt)}` : '—'],
  ];
  const why =
    c.status === 'PENDING_APPROVAL'
      ? `It is waiting for approval and cannot be changed until it is approved or sent back.${
          c.viewer.decide ? '' : c.submittedBy?.id === me?.employeeId ? ' You submitted it, so someone else with Onboarding → Edit decides.' : ' Deciding needs Onboarding → Edit.'
        }`
      : c.status === 'APPROVED'
        ? 'It is approved: the answers now live on the employee record.'
        : c.status === 'DISCARDED'
          ? 'It was discarded.'
          : c.status === 'SENT_BACK' && c.viewer.edit
            ? 'It was sent back: it is corrected in the wizard and sent for approval again.'
            : 'Changing it needs Onboarding → Edit.';
  return (
    <div>
      <PageHeader eyebrow={`Onboarding ${c.code}`} title={c.name} actions={<OnboardingStatusBadge status={c.status} />} />
      {notice && (
        <div className="note-box" style={{ marginBottom: 14 }} role="status">
          <CheckIcon />
          <div>{notice}</div>
        </div>
      )}
      <div className="note-box" style={{ marginBottom: 14 }}>
        <ShieldIcon />
        <div>{why}</div>
      </div>
      <Card className="row-gap">
        <div style={{ padding: 18 }}>
          <div className="ap-facts">
            {rows.map(([k, x]) => (
              <div key={k}>
                <span>{k}</span>
                <b>{x}</b>
              </div>
            ))}
          </div>
          {c.decisionNote && <p style={{ marginTop: 12 }}>Note: “{c.decisionNote}”</p>}
          <div style={{ display: 'flex', gap: 9, marginTop: 16 }}>
            {c.status === 'PENDING_APPROVAL' && c.viewer.decide && (
              <Button size="sm" variant="primary" onClick={() => setReviewing(true)}>
                Review &amp; approve
              </Button>
            )}
            {c.viewer.edit && (
              <Button size="sm" variant="primary" onClick={onEdit}>
                {c.status === 'SENT_BACK' ? 'Correct it' : 'Continue'}
              </Button>
            )}
            {c.employee && (
              <Link href={`/directory/${c.employee.employeeCode}`} className="btn sm ghost">
                Open employee record
              </Link>
            )}
            <Link href="/onboarding" className="btn sm ghost">
              Back to onboarding list
            </Link>
          </div>
        </div>
      </Card>
      <Card className="row-gap">
        <CardHeader title="History" sub="Newest first. Saves in a row by one person are shown together." />
        <div style={{ padding: '4px 20px 20px' }}>
          <OnboardingHistory history={c.history} />
        </div>
      </Card>
      {reviewing && (
        <ReviewDrawer
          id={c.id}
          initial={c}
          onClose={() => setReviewing(false)}
          onDone={(next, message) => {
            setReviewing(false);
            onReplace(next, message);
          }}
        />
      )}
    </div>
  );
}
