'use client';

import { useEffect, useState } from 'react';
import { Button, Card, CardHeader } from '@/components/ui/Card';
import { DateField } from '@/components/ui/DateField';
import { DownloadIcon } from '@/components/icons';
import { Banner } from '@/components/hiring/HiringBits';
import { errorMessage, saveBlob } from '@/lib/api';
import { type FeedbackFormOption, type FeedbackResultsQuery, type FeedbackSummary, candidateFeedbackApi, feedbackResultsApi } from '@/lib/candidateFeedbackApi';

/* Candidate feedback results (Q28 F4; backend BR-HIR-063/066), shared by the job's card and Hiring reports. Anonymous:
   no names and never the remarks. Per form version, newest first; a version with fewer than 3 answers shows no counts,
   because small numbers point at a person. */

const pct = (n: number, of: number) => (of ? Math.round((n / of) * 100) : 0);

/** Requests, answered and the response rate in one line. */
export function feedbackHeadline(s: FeedbackSummary): string {
  if (!s.requests) return 'No candidate has been asked yet.';
  const rate = s.responseRate === null ? '' : ` · ${s.responseRate}% response rate`;
  return `${s.answered} of ${s.requests} asked answered${rate}${s.open ? ` · ${s.open} waiting` : ''}${s.skipped ? ` · ${s.skipped} not asked` : ''}`;
}

export function FeedbackResults({ summary, empty }: { summary: FeedbackSummary; empty: string }) {
  if (!summary.requests) return <p className="tx-s faint cf-results-empty">{empty}</p>;
  return (
    <div className="cf-results">
      <div className="cf-results-head">
        <div>
          <b>{summary.responseRate === null ? '—' : `${summary.responseRate}%`}</b>
          <span>response rate</span>
        </div>
        <div>
          <b>{summary.answered}</b>
          <span>answered</span>
        </div>
        <div>
          <b>{summary.requests}</b>
          <span>asked</span>
        </div>
        <div>
          <b>{summary.open}</b>
          <span>waiting</span>
        </div>
      </div>
      {summary.versions.map((v) => (
        <section key={v.versionId} className="cf-results-version">
          <h4>
            {v.form.name} <span className="faint">· version {v.version} · {v.answered} answer{v.answered === 1 ? '' : 's'}</span>
          </h4>
          {!v.shown ? (
            <p className="tx-s faint">Not enough answers yet: the counts show from 3 answers, so no one can be recognised from them.</p>
          ) : (
            v.questions.map((q) => {
              const of = q.answered ?? 0;
              return (
                <div key={q.id} className="cf-results-q">
                  <div className="cf-results-qt">
                    {q.position + 1}. {q.text}
                    <span className="faint"> · {of} answered{q.type === 'MULTI_CHOICE' ? ', several answers allowed' : ''}</span>
                  </div>
                  <div className="hm-funnel">
                    {q.choices.map((c) => (
                      <div key={c.id} className="hm-funnel-row">
                        <span className="l">{c.text}</span>
                        <span className="bar">
                          <i style={{ width: `${pct(c.count ?? 0, of)}%` }} />
                        </span>
                        <span className="n">
                          {c.count ?? 0}
                          <small>{pct(c.count ?? 0, of)}%</small>
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              );
            })
          )}
        </section>
      ))}
    </div>
  );
}

/** The job's totals, on its Job details tab (GET /hiring/jobs/:id/candidate-feedback). */
export function JobFeedbackCard({ jobId }: { jobId: string }) {
  const [summary, setSummary] = useState<FeedbackSummary | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    let live = true;
    feedbackResultsApi
      .job(jobId)
      .then((s) => live && setSummary(s))
      .catch((e) => live && setError(errorMessage(e)));
    return () => {
      live = false;
    };
  }, [jobId]);
  return (
    <Card>
      <CardHeader title="Candidate feedback" sub={summary ? feedbackHeadline(summary) : 'What candidates said about their interviews. Anonymous: no names, no remarks.'} />
      <div className="cf-results-body">
        {error ? (
          <Banner tone="warn">The feedback could not be loaded: {error}</Banner>
        ) : !summary ? (
          <p className="sb">Loading…</p>
        ) : (
          <FeedbackResults summary={summary} empty="No candidate on this job has been asked for feedback yet." />
        )}
      </div>
    </Card>
  );
}

/** The "Candidate feedback" section of Hiring reports: the page's location and recruiter, plus a job, a form and an
    interview date range. "Export CSV" downloads the anonymous rows (audited, at most 10 a minute). */
export function FeedbackReportSection({ loc, recruiterId, jobs }: { loc: string; recruiterId: string; jobs: { id: string; code: string; title: string }[] }) {
  const [jobId, setJobId] = useState('');
  const [formId, setFormId] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [forms, setForms] = useState<FeedbackFormOption[]>([]);
  const [summary, setSummary] = useState<FeedbackSummary | null>(null);
  const [error, setError] = useState('');
  const [exportError, setExportError] = useState('');
  const [exporting, setExporting] = useState(false);
  const backwards = !!from && !!to && from > to;
  // A job from another recruiter is no longer in the list: leave it out rather than ask for nothing.
  const job = jobs.some((j) => j.id === jobId) ? jobId : '';
  const query: FeedbackResultsQuery = { locationId: loc, recruiterId: recruiterId || undefined, jobId: job || undefined, formId: formId || undefined, from: from || undefined, to: to || undefined };
  const key = JSON.stringify(query);

  useEffect(() => {
    let live = true;
    candidateFeedbackApi
      .options()
      .then((o) => live && setForms(o.forms))
      .catch(() => live && setForms([]));
    return () => {
      live = false;
    };
  }, []);

  useEffect(() => {
    if (backwards) return;
    let live = true;
    feedbackResultsApi
      .summary(JSON.parse(key) as FeedbackResultsQuery)
      .then((s) => {
        if (!live) return;
        setSummary(s);
        setError('');
      })
      .catch((e) => live && setError(errorMessage(e)));
    return () => {
      live = false;
    };
  }, [key, backwards]);

  const exportCsv = async () => {
    if (exporting) return;
    setExporting(true);
    setExportError('');
    try {
      const { text, filename } = await feedbackResultsApi.export(query);
      saveBlob(new Blob([text], { type: 'text/csv;charset=utf-8' }), filename ?? 'candidate-feedback.csv');
    } catch (e) {
      setExportError(`The export did not work: ${errorMessage(e)}`);
    } finally {
      setExporting(false);
    }
  };

  return (
    <Card>
      <CardHeader
        title="Candidate feedback"
        sub={summary && !backwards ? feedbackHeadline(summary) : 'What candidates said about their interviews. Anonymous: no names, no remarks.'}
        action={
          // The file leaves out versions with fewer than 3 answers, as the counts do: nothing to download until one shows.
          <Button size="sm" onClick={exportCsv} disabled={exporting || backwards || !summary?.versions.some((v) => v.shown)} title={summary?.versions.some((v) => v.shown) ? undefined : 'The file has rows once a form version has 3 answers'}>
            <DownloadIcon /> {exporting ? 'Exporting…' : 'Export CSV'}
          </Button>
        }
      />
      <div className="cf-results-body">
        <div className="cf-filters">
          <div className="fg">
            <label htmlFor="cf-job">Job</label>
            <select id="cf-job" value={job} onChange={(e) => setJobId(e.target.value)}>
              <option value="">All jobs</option>
              {jobs.map((j) => (
                <option key={j.id} value={j.id}>
                  {j.code} {j.title}
                </option>
              ))}
            </select>
          </div>
          <div className="fg">
            <label htmlFor="cf-form">Form</label>
            <select id="cf-form" value={formId} onChange={(e) => setFormId(e.target.value)}>
              <option value="">All forms</option>
              {forms.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.name}
                </option>
              ))}
            </select>
          </div>
          <div className="fg">
            <label htmlFor="cf-from">Interviews from</label>
            <DateField id="cf-from" value={from} max={to || undefined} onChange={(e) => setFrom(e.target.value)} />
          </div>
          <div className="fg">
            <label htmlFor="cf-to">to</label>
            <DateField id="cf-to" value={to} min={from || undefined} onChange={(e) => setTo(e.target.value)} />
          </div>
          {(job || formId || from || to) && (
            <Button
              size="sm"
              variant="ghost"
              onClick={() => {
                setJobId('');
                setFormId('');
                setFrom('');
                setTo('');
              }}
            >
              Clear
            </Button>
          )}
        </div>
        {exportError && (
          <Banner tone="warn" onClose={() => setExportError('')}>
            {exportError}
          </Banner>
        )}
        {backwards ? (
          <p className="tx-s faint">The start date is after the end date.</p>
        ) : error ? (
          <Banner tone="warn">The feedback could not be loaded: {error}</Banner>
        ) : !summary ? (
          <p className="sb">Loading…</p>
        ) : (
          <FeedbackResults summary={summary} empty={job || formId || from || to ? 'No candidate was asked for feedback with these filters.' : 'No candidate has been asked for feedback yet.'} />
        )}
      </div>
    </Card>
  );
}
