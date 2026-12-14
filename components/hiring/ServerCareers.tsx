'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { CareersFrame } from '@/components/hiring/Careers';
import { fmtDate } from '@/components/hiring/HiringBits';
import { ApiError, errorMessage } from '@/lib/api';
import { type CareersJob, type CareersJobSummary, TURNSTILE_SITE_KEY, careersApi } from '@/lib/careersApi';
import { ServerApplyForm } from '@/components/hiring/ServerApplyForm';
import { daysBetween, todayISO } from '@/lib/dates';
import { EMPLOYMENT } from '@/lib/requisitionsApi';

/* The careers pages from the backend (Q29 F1, BR-HIR-067), as app/careers/page.tsx and app/careers/[code]/page.tsx in
   the demo build. Public, no sign-in: the open jobs HR left listed, public fields only. Job boards link to
   /careers/<code>. The online apply form (F2) shows while the backend says applyOpen and a Turnstile site key is set;
   otherwise the job page says how to apply by email. */

const ACCENTS = ['#2f6fd6', '#7a4bd0', '#0e8fa8', '#1f9d63', '#c6851b', '#d5493f'];
const accentOf = (dept: string) => ACCENTS[[...dept].reduce((n, c) => n + c.charCodeAt(0), 0) % ACCENTS.length];
const fresh = (j: CareersJobSummary) => daysBetween(j.postedOn, todayISO()) <= 7;
const HR_MAIL = 'hr@globalsurf.ae';
/** "Dubai, United Arab Emirates"; the city alone where it is the same as the location's name. */
const placeOf = (l: CareersJobSummary['location']) => (l.city && l.city !== l.name ? `${l.city}, ${l.name}` : l.name);
const cityOf = (l: CareersJobSummary['location']) => l.city || l.name;

const PinIcon = () => (
  <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    <path d="M12 21s-7-6.2-7-11a7 7 0 0 1 14 0c0 4.8-7 11-7 11Z" />
    <circle cx="12" cy="10" r="2.5" />
  </svg>
);
const BagIcon = () => (
  <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    <rect x="3" y="7" width="18" height="13" rx="2" />
    <path d="M9 7V5a2 2 0 0 1 2-2h2a2 2 0 0 1 2 2v2M3 13h18" />
  </svg>
);
const ClockIcon = () => (
  <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    <circle cx="12" cy="12" r="9" />
    <path d="M12 7v5l3 2" />
  </svg>
);
const Icon = ({ d, extra }: { d: string; extra?: string }) => (
  <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    <path d={d} />
    {extra && <path d={extra} />}
  </svg>
);

const STEPS = [
  { n: '1', t: 'Apply', d: 'Send your details and CV for the role you like. It takes a few minutes.' },
  { n: '2', t: 'Screening', d: 'Our team reads every application and replies, whatever the outcome.' },
  { n: '3', t: 'Technical interview', d: 'A conversation with the people you would work with, about the role itself.' },
  { n: '4', t: 'HR interview', d: 'We talk about expectations, the team and your questions.' },
  { n: '5', t: 'Offer', d: 'If it is a fit, you get an offer letter by email and answer it online.' },
];

function useOpenJobs() {
  const [jobs, setJobs] = useState<CareersJobSummary[] | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    let live = true;
    careersApi
      .list()
      .then((r) => live && setJobs(r.jobs))
      .catch((e) => live && setError(errorMessage(e)));
    return () => {
      live = false;
    };
  }, []);
  return { jobs, error };
}

/** The list of open roles. */
export function ServerCareersPage() {
  const { jobs, error } = useOpenJobs();
  const open = useMemo(() => jobs ?? [], [jobs]);
  const [q, setQ] = useState('');
  const [place, setPlace] = useState('All');
  const [dept, setDept] = useState('All');

  const departments = [...new Set(open.map((j) => j.department.name))].sort();
  const places = [...new Map(open.map((j) => [j.location.id, cityOf(j.location)])).entries()];
  const needle = q.trim().toLowerCase();
  const rows = open.filter(
    (j) =>
      (place === 'All' || j.location.id === place) &&
      (dept === 'All' || j.department.name === dept) &&
      (!needle || `${j.title} ${j.department.name} ${j.company.name} ${placeOf(j.location)}`.toLowerCase().includes(needle)),
  );
  const companies = new Set(open.map((j) => j.company.name)).size;
  const filtered = needle || place !== 'All' || dept !== 'All';

  return (
    <CareersFrame
      landing
      hero={
        <section className="cr2-hero">
          <div className="cr2-blob b1" aria-hidden />
          <div className="cr2-blob b2" aria-hidden />
          <div className="cr2-wrap cr2-hero-grid">
            <div className="cr2-hero-copy">
              <span className="cr2-pill">
                <i /> {open.length ? `Hiring now in ${places.map(([, n]) => n).join(' and ')}` : 'Join our talent list'}
              </span>
              <h1>
                Build your career with <em>Global Surf IT</em>
              </h1>
              <p>We run managed IT, cloud and network services for customers across the UAE and India. See what is open and apply in a few minutes.</p>
              <div className="cr2-cta">
                <a href="#roles" className="cr2-btn primary">
                  See open roles
                </a>
                <a href="#process" className="cr2-btn ghost">
                  How we hire
                </a>
              </div>
              {jobs && (
                <dl className="cr2-stats">
                  <div>
                    <dt>{open.length}</dt>
                    <dd>open role{open.length === 1 ? '' : 's'}</dd>
                  </div>
                  <div>
                    <dt>{departments.length}</dt>
                    <dd>team{departments.length === 1 ? '' : 's'} hiring</dd>
                  </div>
                  <div>
                    <dt>{places.length || 2}</dt>
                    <dd>offices</dd>
                  </div>
                  <div>
                    <dt>{companies || 1}</dt>
                    <dd>group compan{companies === 1 ? 'y' : 'ies'} hiring</dd>
                  </div>
                </dl>
              )}
            </div>
            <div className="cr2-hero-art" aria-hidden>
              {open.slice(0, 3).map((j, i) => (
                <div key={j.code} className={`cr2-float f${i + 1}`} style={{ ['--a' as string]: accentOf(j.department.name) }}>
                  <span className="dot" />
                  <b>{j.title}</b>
                  <small>
                    {j.department.name} · {cityOf(j.location)}
                  </small>
                </div>
              ))}
              <div className="cr2-orb" />
            </div>
          </div>
        </section>
      }
    >
      <section id="roles" className="cr2-section">
        <div className="cr2-wrap">
          <div className="cr2-head">
            <div>
              <span className="cr2-eyebrow">Open roles</span>
              <h2>Find your next role</h2>
            </div>
            <div className="cr2-search">
              <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden>
                <circle cx="11" cy="11" r="7" />
                <path d="m20 20-3.5-3.5" />
              </svg>
              <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search by role, team or location" aria-label="Search roles" />
            </div>
          </div>

          {open.length > 0 && (
            <div className="cr2-filters">
              <div className="cr2-seg" role="group" aria-label="Location">
                <button type="button" className={place === 'All' ? 'on' : ''} onClick={() => setPlace('All')}>
                  Everywhere <b>{open.length}</b>
                </button>
                {places.map(([id, name]) => (
                  <button key={id} type="button" className={place === id ? 'on' : ''} onClick={() => setPlace(id)}>
                    {name} <b>{open.filter((j) => j.location.id === id).length}</b>
                  </button>
                ))}
              </div>
              <div className="cr2-chips" role="group" aria-label="Department">
                <button type="button" className={dept === 'All' ? 'on' : ''} onClick={() => setDept('All')}>
                  All teams
                </button>
                {departments.map((d) => (
                  <button key={d} type="button" className={dept === d ? 'on' : ''} onClick={() => setDept(d)} style={{ ['--a' as string]: accentOf(d) }}>
                    <i /> {d}
                  </button>
                ))}
              </div>
            </div>
          )}

          {error ? (
            <div className="cr2-empty" role="alert">
              <h3>The open roles could not be loaded</h3>
              <p>{error}</p>
            </div>
          ) : !jobs ? (
            <div className="cr2-empty">
              <p>Loading the open roles…</p>
            </div>
          ) : !open.length ? (
            <div className="cr2-empty">
              <h3>No open roles right now</h3>
              <p>We are not hiring at the moment. Please check back soon, or write to us at {HR_MAIL}.</p>
            </div>
          ) : (
            <>
              <div className="cr2-count" role="status">
                {rows.length} role{rows.length === 1 ? '' : 's'}
                {filtered && (
                  <button
                    type="button"
                    onClick={() => {
                      setQ('');
                      setPlace('All');
                      setDept('All');
                    }}
                  >
                    Clear filters
                  </button>
                )}
              </div>
              {!rows.length ? (
                <div className="cr2-empty">
                  <h3>No roles match</h3>
                  <p>Try a different search or remove a filter.</p>
                </div>
              ) : (
                <div className="cr2-grid">
                  {rows.map((j) => (
                    <Link key={j.code} href={`/careers/${j.code}`} className="cr2-role" style={{ ['--a' as string]: accentOf(j.department.name) }}>
                      <div className="cr2-role-top">
                        <span className="cr2-co">{j.company.name}</span>
                        {fresh(j) && <span className="cr2-new">New</span>}
                      </div>
                      <h3>{j.title}</h3>
                      <div className="cr2-team">
                        <i /> {j.department.name}
                      </div>
                      <ul className="cr2-meta">
                        <li>
                          <PinIcon /> {placeOf(j.location)}
                        </li>
                        <li>
                          <BagIcon /> {EMPLOYMENT[j.employmentType]}
                        </li>
                        <li>
                          <ClockIcon /> {j.expMin}–{j.expMax} yrs
                        </li>
                      </ul>
                      <div className="cr2-role-foot">
                        <small>Apply by {fmtDate(j.closingDate)}</small>
                        <span className="cr2-go" aria-hidden>
                          →
                        </span>
                      </div>
                    </Link>
                  ))}
                </div>
              )}
            </>
          )}
        </div>
      </section>

      <section id="process" className="cr2-section alt">
        <div className="cr2-wrap">
          <div className="cr2-head single">
            <div>
              <span className="cr2-eyebrow">How we hire</span>
              <h2>Five steps, and you always hear back</h2>
            </div>
          </div>
          <ol className="cr2-steps">
            {STEPS.map((x) => (
              <li key={x.n}>
                <span className="n">{x.n}</span>
                <h3>{x.t}</h3>
                <p>{x.d}</p>
              </li>
            ))}
          </ol>
        </div>
      </section>
    </CareersFrame>
  );
}

function Missing() {
  return (
    <CareersFrame landing>
      <div className="cr2-wrap cr3-missing">
        <div className="cr2-empty">
          <h3>This job is no longer open</h3>
          <p>The link may be wrong, or the role is no longer listed. Here is everything that is open right now.</p>
          <Link href="/careers#roles" className="cr2-btn primary" style={{ marginTop: 18 }}>
            See open roles
          </Link>
        </div>
      </div>
    </CareersFrame>
  );
}

/** One open role. Job boards link here; ?src=<board> goes with the application as its source. */
export function ServerCareersJob({ code, src = null }: { code: string; src?: string | null }) {
  const [job, setJob] = useState<CareersJob | null>(null);
  const [missing, setMissing] = useState(false);
  const [error, setError] = useState('');
  const { jobs } = useOpenJobs();
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    let live = true;
    careersApi
      .job(code)
      .then((j) => live && setJob(j))
      .catch((e) => {
        if (!live) return;
        if (e instanceof ApiError && e.status === 404) setMissing(true);
        else setError(errorMessage(e));
      });
    return () => {
      live = false;
    };
  }, [code]);

  if (missing) return <Missing />;
  if (!job) {
    return (
      <CareersFrame landing>
        <div className="cr2-wrap cr3-missing">
          <div className="cr2-empty" role={error ? 'alert' : undefined}>
            {error ? (
              <>
                <h3>This role could not be loaded</h3>
                <p>{error}</p>
              </>
            ) : (
              <p>Loading…</p>
            )}
          </div>
        </div>
      </CareersFrame>
    );
  }

  const accent = accentOf(job.department.name);
  const lines = job.description
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  // One long paragraph is easier to scan as a list, so split it into its sentences.
  const sentences = lines.length === 1 ? (lines[0].match(/[^.!?]+[.!?]+(?:\s|$)/g) ?? []).map((x) => x.trim()).filter(Boolean) : [];
  const duties = lines.length > 1 ? lines : sentences.length >= 3 ? sentences : lines;
  const daysLeft = daysBetween(todayISO(), job.closingDate);
  // The form needs the backend's scanner and bot check (applyOpen) and this site's Turnstile key.
  const online = job.applyOpen && !!TURNSTILE_SITE_KEY;
  const others = (jobs ?? [])
    .filter((j) => j.code !== job.code)
    .sort((a, b) => Number(b.department.name === job.department.name) - Number(a.department.name === job.department.name))
    .slice(0, 3);
  const pageUrl = typeof window === 'undefined' ? '' : window.location.href.split('?')[0];
  const share = () => {
    void navigator.clipboard?.writeText(pageUrl);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };
  const text = encodeURIComponent(`${job.title} at ${job.company.name}`);
  const link = encodeURIComponent(pageUrl);
  const urgent = daysLeft >= 0 && daysLeft <= 7;

  return (
    <CareersFrame
      landing
      hero={
        <section className="cr3-hero" style={{ ['--a' as string]: accent }}>
          <div className="cr2-blob b1" aria-hidden />
          <div className="cr2-wrap">
            <nav className="cr3-crumbs" aria-label="Breadcrumb">
              <Link href="/careers">Careers</Link>
              <span aria-hidden>/</span>
              <Link href="/careers#roles">Open roles</Link>
              <span aria-hidden>/</span>
              <b>{job.title}</b>
            </nav>
            <div className="cr3-hero-row">
              <div>
                <div className="cr3-badges">
                  <span className="cr2-co">{job.company.name}</span>
                  <span className="cr3-dept">
                    <i /> {job.department.name}
                  </span>
                  {fresh(job) && <span className="cr2-new">New</span>}
                </div>
                <h1>{job.title}</h1>
                <p className="cr3-sub">
                  {placeOf(job.location)} · {EMPLOYMENT[job.employmentType]}
                  {urgent && <b className="cr3-urgent"> · {daysLeft === 0 ? 'closes today' : `${daysLeft} day${daysLeft === 1 ? '' : 's'} left`}</b>}
                </p>
              </div>
              <div className="cr3-hero-cta">
                <a href="#apply" className="cr2-btn primary">
                  {online ? 'Apply now' : 'How to apply'}
                </a>
                <button type="button" className="cr2-btn ghost" onClick={share}>
                  {copied ? 'Link copied' : 'Copy link'}
                </button>
              </div>
            </div>
          </div>
        </section>
      }
    >
      <div className="cr2-wrap cr3-facts" style={{ ['--a' as string]: accent }}>
        <div className="cr3-fact">
          <span>
            <Icon d="M12 21s-7-6.2-7-11a7 7 0 0 1 14 0c0 4.8-7 11-7 11Z" extra="M12 12.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5Z" />
          </span>
          <div>
            <small>Location</small>
            <b>{placeOf(job.location)}</b>
          </div>
        </div>
        <div className="cr3-fact">
          <span>
            <Icon d="M3 7h18v13H3zM9 7V5a2 2 0 0 1 2-2h2a2 2 0 0 1 2 2v2M3 13h18" />
          </span>
          <div>
            <small>Employment</small>
            <b>{EMPLOYMENT[job.employmentType]}</b>
          </div>
        </div>
        <div className="cr3-fact">
          <span>
            <Icon d="M12 3 2 8l10 5 10-5-10-5ZM6 10.5V16c0 1.5 2.7 3 6 3s6-1.5 6-3v-5.5" />
          </span>
          <div>
            <small>Experience</small>
            <b>
              {job.expMin}–{job.expMax} years
            </b>
          </div>
        </div>
        <div className="cr3-fact">
          <span>
            <Icon d="M8 2v4M16 2v4M3 10h18M5 5h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2Z" />
          </span>
          <div>
            <small>Apply by</small>
            <b>{fmtDate(job.closingDate)}</b>
          </div>
        </div>
      </div>

      <div className="cr2-wrap cr3-layout">
        <div className="cr3-main">
          <section className="cr3-sec" id="about">
            <h2>About the role</h2>
            {duties.length > 1 ? (
              <ul className="cr3-duties">
                {duties.map((d) => (
                  <li key={d}>
                    <i aria-hidden>✓</i>
                    <span>{d}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="cr3-lead">{job.description}</p>
            )}
          </section>

          <section className="cr3-sec" id="requirements">
            <h2>What we are looking for</h2>
            <div className="cr3-req">
              <div>
                <small>Experience</small>
                <b>
                  {job.expMin}–{job.expMax} years in a similar role
                </b>
              </div>
              {job.qualifications && (
                <div>
                  <small>Qualifications</small>
                  <b>{job.qualifications}</b>
                </div>
              )}
            </div>
            {job.skills.length > 0 && (
              <>
                <h3 className="cr3-h3">Skills that matter</h3>
                <div className="cr3-skills">
                  {job.skills.map((k) => (
                    <span key={k}>{k}</span>
                  ))}
                </div>
              </>
            )}
          </section>

          {online ? (
            <div id="apply" className="cr-anchor">
              <ServerApplyForm job={job} src={src} />
            </div>
          ) : (
            <section className="cr3-sec cr-anchor" id="apply">
              <h2>How to apply</h2>
              <p className="cr3-lead">
                Online applications open soon. Until then, email your CV to <a href={`mailto:${HR_MAIL}?subject=${encodeURIComponent(`${job.code} ${job.title}`)}`}>{HR_MAIL}</a> with{' '}
                <b>{job.code}</b> in the subject, by {fmtDate(job.closingDate)}.
              </p>
            </section>
          )}
        </div>

        <aside className="cr3-aside" aria-label="Apply and share">
          <div className="cr3-card cr3-apply">
            <h3>Ready to apply?</h3>
            <p className={daysLeft <= 7 ? 'warn' : ''}>{daysLeft <= 0 ? 'Closes today' : daysLeft === 1 ? '1 day left to apply' : `${daysLeft} days left to apply`}</p>
            <a href="#apply" className="cr2-btn primary">
              {online ? 'Apply for this role' : 'How to apply'}
            </a>
          </div>

          <div className="cr3-card">
            <h3>Share this role</h3>
            <div className="cr3-share">
              <button type="button" onClick={share}>
                {copied ? '✓ Copied' : 'Copy link'}
              </button>
              <a href={`https://www.linkedin.com/sharing/share-offsite/?url=${link}`} target="_blank" rel="noopener noreferrer">
                LinkedIn
              </a>
              <a href={`https://wa.me/?text=${text}%20${link}`} target="_blank" rel="noopener noreferrer">
                WhatsApp
              </a>
              <a href={`mailto:?subject=${text}&body=${link}`}>Email</a>
            </div>
          </div>

          {others.length > 0 && (
            <div className="cr3-card">
              <h3>More open roles</h3>
              <ul className="cr3-more">
                {others.map((j) => (
                  <li key={j.code}>
                    <Link href={`/careers/${j.code}`} style={{ ['--a' as string]: accentOf(j.department.name) }}>
                      <i aria-hidden />
                      <span>
                        <b>{j.title}</b>
                        <small>
                          {j.department.name} · {cityOf(j.location)}
                        </small>
                      </span>
                      <em aria-hidden>→</em>
                    </Link>
                  </li>
                ))}
              </ul>
              <Link href="/careers#roles" className="cr3-all">
                See all open roles
              </Link>
            </div>
          )}

          <div className="cr3-card cr3-help">
            <h3>Questions?</h3>
            <p>
              Write to <a href={`mailto:${HR_MAIL}`}>{HR_MAIL}</a> and mention {job.code}.
            </p>
          </div>
        </aside>
      </div>
    </CareersFrame>
  );
}
