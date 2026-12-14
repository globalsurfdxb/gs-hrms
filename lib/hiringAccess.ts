import { Company, Department, Employee, Role } from '@/lib/types';
import { can } from '@/lib/access';

/* Who works with Hiring Management. Kept apart from the data store so the route guard and the module switcher can
   ask without loading the hiring data. A backend must enforce the same rules on every request. */

/** HR, Office Admin, Super Admin and the Talent Acquisition Manager run the module. A Team Lead (hiring manager) and a
    Recruiter work with their own jobs. Everyone else has no module access (they can still see interviews they are on the
    panel for, under My Space). */
export type HiringLevel = 'full' | 'manager' | 'none';

export const hiringLevel = (role: Role): HiringLevel =>
  role === 'Super Admin' || role === 'HR' || role === 'Office Admin' || role === 'Talent Acquisition Manager' ? 'full' : role === 'Team Lead' || role === 'Recruiter' ? 'manager' : 'none';

/* Connected to the backend, access follows the granted permissions as the server decides (Q22), not the role name:
   full hiring access = Jobs → View AND Requisitions → View; otherwise any hiring permission works with the caller's own
   requisitions and jobs. The demo build keeps the role rules above. */

export const HIRING_FEATURES = {
  requisitions: 'hiring:requisitions:requisitions',
  jobs: 'hiring:recruiting:jobs',
  candidates: 'hiring:recruiting:candidates',
  interviews: 'hiring:recruiting:interviews',
  offers: 'hiring:recruiting:offers',
  reports: 'hiring:reports:hiring-reports',
  settings: 'hiring:operations:settings',
} as const;

/** The hiring level: by permission when connected (`perms` given), by role in the demo. */
export function hiringLevelFor(role: Role, perms: string[] | null): HiringLevel {
  if (!perms) return hiringLevel(role);
  if (can(perms, HIRING_FEATURES.jobs) && can(perms, HIRING_FEATURES.requisitions)) return 'full';
  return perms.some((p) => p.startsWith('hiring:')) ? 'manager' : 'none';
}

/** Connected: may this hiring page open? Each page follows the feature it shows, as the server checks its calls. */
export function hiringPageAllowed(path: string, perms: string[]): boolean {
  const full = hiringLevelFor('Employee', perms) === 'full';
  const has = (id: string) => can(perms, id);
  // The careers inbox (Q29 F2): Candidates → View, as the server checks.
  if (path === '/hiring/candidates/inbox') return has(HIRING_FEATURES.candidates);
  // An interviewer may open the profile of a candidate they are assigned to (the server checks the assignment).
  if (/^\/hiring\/candidates\/[^/]+$/.test(path)) return true;
  if (path === '/hiring' || path === '/hiring/dashboard') return hiringLevelFor('Employee', perms) !== 'none';
  if (path.startsWith('/hiring/requisitions')) return has(HIRING_FEATURES.requisitions);
  if (path.startsWith('/hiring/jobs')) return has(HIRING_FEATURES.jobs);
  if (path === '/hiring/candidates') return has(HIRING_FEATURES.candidates);
  if (path === '/hiring/interviews') return has(HIRING_FEATURES.interviews);
  if (path === '/hiring/offers') return has(HIRING_FEATURES.offers);
  // Reports: Hiring reports and full access (D2). The mail log: full access. Settings pages: Operations → Settings.
  if (path === '/hiring/reports') return has(HIRING_FEATURES.reports) && full;
  if (path === '/hiring/operations/mail-log') return full;
  if (path === '/hiring/operations') return has(HIRING_FEATURES.settings) || full;
  if (path.startsWith('/hiring/operations/')) return has(HIRING_FEATURES.settings);
  return hiringLevelFor('Employee', perms) !== 'none';
}

/** A Team Lead asks for headcount only for their own team: the departments they head, plus the one they sit in, each
    with its own company. This finds them in the organisation set-up; the first one is their own department when it is set up. */
export function teamLeadScope(me: Pick<Employee, 'name' | 'company' | 'department'>, companies: Company[], departments: Department[]) {
  const ownCompany = companies.find((c) => c.name === me.company);
  const own = ownCompany ? departments.find((d) => d.companyId === ownCompany.id && d.name === me.department) : undefined;
  const headed = departments.filter((d) => d.head === me.name && d.id !== own?.id);
  return { departments: own ? [own, ...headed] : headed };
}

/* The Talent Acquisition team. A new job goes to the Talent Acquisition Manager, who chooses the recruiter from the team. */

export const TA_MANAGER_TITLE = 'Talent Acquisition Manager';
export const RECRUITER_TITLE = 'Recruiter';

export const isTalentManager = (e: Pick<Employee, 'designation'> | undefined) => e?.designation === TA_MANAGER_TITLE;

/** The active Talent Acquisition Manager, if the company has one. */
export const talentManager = (employees: Employee[]) => employees.find((e) => e.employmentStatus === 'Active' && isTalentManager(e));

/** Who can be chosen as a job's recruiter: the Talent Acquisition recruiters, and the manager. */
export const recruiterPool = (employees: Employee[]) => employees.filter((e) => e.employmentStatus === 'Active' && (e.designation === RECRUITER_TITLE || isTalentManager(e)));

/** Choosing or changing a job's recruiter is the Talent Acquisition Manager's call (and a Super Admin's). A job made before
    the team existed has no manager on it, so HR and Office Admin can still change its recruiter. */
export function canChooseRecruiter(actor: { id: string; role: Role }, job: { taManagerId?: string }, employees: Employee[]) {
  if (actor.role === 'Super Admin' || actor.role === 'Talent Acquisition Manager') return true;
  if (isTalentManager(employees.find((e) => e.id === actor.id)) || job.taManagerId === actor.id) return true;
  return !job.taManagerId && (actor.role === 'HR' || actor.role === 'Office Admin');
}

/** Current, expected and offered pay is visible to HR/Admin and to the hiring manager and recruiter of that job only. */
export const canSeeSalary = (level: HiringLevel, meId: string, hiringManagerId: string, recruiterId?: string) => level === 'full' || hiringManagerId === meId || recruiterId === meId;
