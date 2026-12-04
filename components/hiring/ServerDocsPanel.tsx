'use client';

import { useState } from 'react';
import { Card, CardHeader, Button } from '@/components/ui/Card';
import { Drawer } from '@/components/ui/Drawer';
import { DateField } from '@/components/ui/DateField';
import { Fg, TEXTAREA_STYLE, fmtDate } from '@/components/hiring/HiringBits';
import { errorMessage } from '@/lib/api';
import { addDays, todayISO } from '@/lib/dates';
import { type ApplicationDocuments, docsLabel, documentsApi } from '@/lib/offersApi';

/* Pre-offer documents for one application, from the backend (local development), as DocsPanel in DocCollection.tsx:
   GET/POST /hiring/applications/:id/documents (step 5a-i). HR records the request with a send-by date, asks again,
   skips the check with a reason, or reopens a skipped or declined request; the buttons follow `viewer`. The server
   does not take files yet (step 5a-ii): no email or upload link goes out, so HR tells the candidate what to send, and
   until files can be checked here only a skipped check clears the way to the offer (BR-HIR-011). */

const WAIVE_REASON_MAX = 500;

const ITEM_STATUS: Record<string, string> = { PENDING: 'Not sent', RECEIVED: 'Received', VERIFIED: 'Verified', REJECTED: 'Sent back' };

type Notify = (text: string, tone?: 'info' | 'warn') => void;

export function ServerDocsPanel({ docs, candidateName, jobTitle, onChange, notify }: { docs: ApplicationDocuments; candidateName: string; jobTitle: string; onChange: (d: ApplicationDocuments) => void; notify: Notify }) {
  const appId = docs.applicationId;
  const req = docs.request;
  const v = docs.viewer;
  const label = docsLabel(docs);
  const [asking, setAsking] = useState(false);
  const [due, setDue] = useState(() => addDays(todayISO(), 5));
  const [waiving, setWaiving] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const run = async (call: () => Promise<ApplicationDocuments>, done: string) => {
    if (busy) return false;
    setBusy(true);
    try {
      onChange(await call());
      setError('');
      notify(done);
      return true;
    } catch (e) {
      setError(errorMessage(e));
      return false;
    } finally {
      setBusy(false);
    }
  };

  const request = async () => {
    if (await run(() => documentsApi.request(appId, due), `Document request recorded for ${candidateName}, to send by ${fmtDate(due)}. Email ${candidateName} the list yourself: no email goes out from here yet.`)) setAsking(false);
  };
  const reopen = () => run(() => documentsApi.reopen(appId), `The document request for ${candidateName} is open again.`);

  const askForm = (
    <div className="dc-btns" style={{ alignItems: 'flex-end', flexWrap: 'wrap' }}>
      <Fg label="Send by">
        <DateField value={due} min={todayISO()} onChange={(e) => setDue(e.target.value)} />
      </Fg>
      <Button variant="primary" onClick={() => void request()} disabled={busy || !due}>
        {req ? 'Ask again' : 'Record the request'}
      </Button>
      <Button variant="ghost" onClick={() => setAsking(false)} disabled={busy}>
        Cancel
      </Button>
    </div>
  );

  return (
    <Card>
      <CardHeader title="Pre-offer documents" sub={`${jobTitle} · before the offer letter`} action={<span className={`dc-chip tone-${label.tone}`}>{label.text}</span>} />
      <div className="dc-panel">
        {!req && (
          <>
            <p className="dc-lead">
              Before the offer, ask {candidateName} to confirm they want to proceed and to send: {docs.checklist.filter((i) => i.required).map((i) => i.label).join(', ')}
              {docs.checklist.some((i) => !i.required) ? ` (optional: ${docs.checklist.filter((i) => !i.required).map((i) => i.label).join(', ')})` : ''}.
            </p>
            {asking
              ? askForm
              : (v.canRequest || v.canWaive) && (
                  <div className="dc-btns">
                    {v.canRequest && (
                      <Button variant="primary" onClick={() => setAsking(true)} disabled={busy}>
                        Request documents
                      </Button>
                    )}
                    {v.canWaive && (
                      <Button variant="ghost" onClick={() => setWaiving(true)} disabled={busy}>
                        Skip the check…
                      </Button>
                    )}
                  </div>
                )}
          </>
        )}

        {req && (
          <>
            <div className="dc-meta">
              <span>
                Requested {fmtDate(new Date(req.sentAt).toLocaleDateString('en-CA'))} by {req.sentBy.name} · send by {fmtDate(req.dueDate)}
              </span>
            </div>
            {asking && askForm}

            {req.status === 'DECLINED' && (
              <div className="note-box warn">
                <div>
                  <b>{candidateName} does not want to proceed.</b> You can close the application from the pipeline, or reopen the request if they change their mind.
                  {v.canReopen && (
                    <div style={{ marginTop: 8 }}>
                      <Button size="sm" variant="ghost" onClick={() => void reopen()} disabled={busy}>
                        Reopen the request
                      </Button>
                    </div>
                  )}
                </div>
              </div>
            )}

            {req.status === 'WAIVED' && req.waived && (
              <div className="note-box">
                <div>
                  <b>Document check skipped</b> by {req.waived.by.name}: {req.waived.reason}. The offer can be created.
                  {v.canReopen && (
                    <div style={{ marginTop: 8 }}>
                      <Button size="sm" variant="ghost" onClick={() => void reopen()} disabled={busy}>
                        Collect the documents instead
                      </Button>
                    </div>
                  )}
                </div>
              </div>
            )}

            {req.status !== 'DECLINED' && req.status !== 'WAIVED' && (
              <>
                <div className="dc-rows">
                  {req.items.map((it) => (
                    <div key={it.key} className={`dc-hr ${it.status.toLowerCase()}`}>
                      <div className="dc-hr-main">
                        <div className="dc-hr-t">
                          <b>{it.label}</b>
                          {!it.required && <span className="dc-opt-tag">Optional</span>}
                          <em className={`dc-st ${it.status.toLowerCase()}`}>{ITEM_STATUS[it.status] ?? it.status}</em>
                        </div>
                        <div className="dc-hr-none">{it.hint}</div>
                        {it.status === 'REJECTED' && it.note && <div className="dc-hr-note">Sent back: {it.note}</div>}
                      </div>
                    </div>
                  ))}
                </div>
                {req.status !== 'VERIFIED' && (
                  <div className="dc-foot">
                    <span>
                      Receiving and checking the files here is not connected yet, so {candidateName} sends them to you directly.{' '}
                      {v.canWaive ? 'Once you have checked them, skip the check with a reason to create the offer.' : 'Someone with Offers → Edit can skip the check once the files are checked.'}
                    </span>
                  </div>
                )}
                {(v.canWaive || v.canRequest) && !asking && (
                  <div className="dc-btns" style={{ marginTop: 12 }}>
                    {v.canWaive && (
                      <Button size="sm" variant="primary" onClick={() => setWaiving(true)} disabled={busy}>
                        Skip the check…
                      </Button>
                    )}
                    {v.canRequest && (
                      <Button size="sm" variant="ghost" onClick={() => setAsking(true)} disabled={busy}>
                        Ask again
                      </Button>
                    )}
                  </div>
                )}
              </>
            )}
          </>
        )}
        {error && (
          <div className="tx-err" role="alert" style={{ marginTop: 10 }}>
            {error}
          </div>
        )}
      </div>
      {waiving && (
        <WaiveDrawer
          candidateName={candidateName}
          jobTitle={jobTitle}
          onClose={() => setWaiving(false)}
          onWaive={async (reason) => {
            if (await run(() => documentsApi.waive(appId, reason), `Document check skipped for ${candidateName}. The offer can now be created.`)) setWaiving(false);
          }}
        />
      )}
    </Card>
  );
}

function WaiveDrawer({ candidateName, jobTitle, onClose, onWaive }: { candidateName: string; jobTitle: string; onClose: () => void; onWaive: (reason: string) => Promise<void> }) {
  const [reason, setReason] = useState('');
  const [attempted, setAttempted] = useState(false);
  const save = () => {
    setAttempted(true);
    if (reason.trim()) void onWaive(reason.trim());
  };
  return (
    <Drawer
      open
      onClose={onClose}
      title="Skip the document check"
      description={`${candidateName} · ${jobTitle}`}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" onClick={save}>
            Skip the check
          </Button>
        </>
      }
    >
      <div className="note-box warn" style={{ marginBottom: 14 }}>
        <div>The offer can be created without the documents being checked here. Use this when the papers were checked another way or are already on file, for example an internal move. The reason is kept with the request and in the audit log.</div>
      </div>
      <Fg label="Reason" required full error={attempted && !reason.trim() ? 'Give a reason.' : undefined}>
        <textarea rows={4} value={reason} maxLength={WAIVE_REASON_MAX} onChange={(e) => setReason(e.target.value)} style={TEXTAREA_STYLE} placeholder="For example: documents checked by email, internal transfer" />
      </Fg>
    </Drawer>
  );
}
