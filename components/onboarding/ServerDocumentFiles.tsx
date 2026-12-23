'use client';

import { useRef, useState } from 'react';
import { Button } from '@/components/ui/Card';
import { errorMessage } from '@/lib/api';
import { type DocumentSlot, type DocumentSlots, type PreOfferFile, onboardingDocsApi } from '@/lib/onboardingApi';

/* The wizard's document files (O3, /onboarding/:id/documents/:slot): one file per slot of the location's list, uploaded,
   downloaded and removed through the API (never a storage link). A case started from an offer also lists what the
   candidate sent before the offer letter (hiring step 5a-ii): verified files with an obvious slot were filled when the
   case started; HR puts the others into an empty slot with "Use for this slot". Such a file is linked, not copied, so
   removing it from a slot only unlinks it. Files are saved at once and never conflict with saving the wizard. The
   buttons follow each slot's `canChange` / `canDownload` and each file's `canUse`; the server re-checks them. */

const MAX_BYTES = 10 * 1024 * 1024;
const ANY_TYPES = '.pdf,.png,.jpg,.jpeg,.doc,.docx';
const IMAGE_TYPES = '.png,.jpg,.jpeg';

const size = (n: number) => (n >= 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);

export function ServerDocumentFiles({ caseId, initial }: { caseId: string; initial: DocumentSlots }) {
  const [docs, setDocs] = useState<DocumentSlots>(initial);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  // The pre-offer file being placed, and the slot chosen for it.
  const [placing, setPlacing] = useState<{ fileId: string; slot: string } | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const target = useRef<DocumentSlot | null>(null);

  // Which slot each pre-offer file fills, so a filled slot can say where its file came from.
  const fromPreOffer = new Map<string, PreOfferFile>();
  for (const it of docs.preOffer?.items ?? []) for (const f of it.files) if (f.usedIn) fromPreOffer.set(f.usedIn, f);
  const emptySlots = docs.slots.filter((s) => !s.uploaded && s.canChange);

  const run = async (key: string, call: () => Promise<DocumentSlots>, done: string) => {
    if (busy) return false;
    setBusy(key);
    try {
      setDocs(await call());
      setError('');
      setNotice(done);
      return true;
    } catch (e) {
      setError(errorMessage(e));
      setNotice('');
      return false;
    } finally {
      setBusy(null);
    }
  };

  const pick = (s: DocumentSlot) => {
    target.current = s;
    if (input.current) {
      input.current.accept = s.imageOnly ? IMAGE_TYPES : ANY_TYPES;
      input.current.value = '';
      input.current.click();
    }
  };
  const upload = (file: File | undefined) => {
    const s = target.current;
    if (!file || !s) return;
    if (file.size > MAX_BYTES) return setError(`${file.name} is larger than 10 MB.`);
    void run(s.slot, () => onboardingDocsApi.upload(caseId, s.slot, file), `${s.label}: ${file.name} attached.`);
  };
  const remove = (s: DocumentSlot) => {
    const reused = fromPreOffer.has(s.slot);
    void run(s.slot, () => onboardingDocsApi.remove(caseId, s.slot), reused ? `${s.label}: unlinked. The file stays with the pre-offer documents and can be used again.` : `${s.label}: file removed.`);
  };
  const download = async (s: DocumentSlot) => {
    try {
      await onboardingDocsApi.download(caseId, s);
    } catch (e) {
      setError(errorMessage(e));
    }
  };
  const place = async () => {
    if (!placing?.slot) return;
    const s = docs.slots.find((x) => x.slot === placing.slot);
    if (await run(placing.fileId, () => onboardingDocsApi.usePreOffer(caseId, placing.slot, placing.fileId), `${s?.label ?? 'Slot'}: filled from the pre-offer documents.`)) setPlacing(null);
  };

  const pre = docs.preOffer;

  return (
    <div style={{ marginBottom: 16 }}>
      <div className="subhd">Document files</div>
      <p className="desc">
        One file per document: PDF, PNG, JPG, DOC or DOCX up to 10 MB (photos PNG or JPG). {docs.required.uploaded} of {docs.required.total} required documents attached
        {docs.required.missing.length ? ` · missing: ${docs.required.missing.join(', ')}` : ''}. A missing document is a warning only.
      </p>

      {pre && (
        <div className="note-box" style={{ display: 'block', marginBottom: 12 }}>
          <b>Collected before the offer letter.</b> Verified files with an obvious place were attached when onboarding started. Use the others for an empty slot below. They are linked, not copied:
          removing one from a slot keeps it here.
          <div className="dc-rows" style={{ marginTop: 10 }}>
            {pre.items.map((it) => (
              <div key={it.key} className={`dc-hr ${it.verified ? 'verified' : ''}`}>
                <div className="dc-hr-main">
                  <div className="dc-hr-t">
                    <b>{it.label}</b>
                    <em className={`dc-st ${it.verified ? 'verified' : 'received'}`}>{it.verified ? 'Verified' : 'Not verified'}</em>
                  </div>
                  {it.files.length ? (
                    <ul className="dc-hr-files">
                      {it.files.map((f) => {
                        const used = f.usedIn ? docs.slots.find((s) => s.slot === f.usedIn) : null;
                        return (
                          <li key={f.fileId}>
                            {f.fileName} <small>{size(f.sizeBytes)}</small>
                            {used && <small> · in {used.label}</small>}
                            {!f.usedIn && f.canUse && emptySlots.length > 0 && placing?.fileId !== f.fileId && (
                              <>
                                {' '}
                                <button type="button" className="lnk" onClick={() => setPlacing({ fileId: f.fileId, slot: '' })} disabled={!!busy}>
                                  Use for a slot…
                                </button>
                              </>
                            )}
                            {placing?.fileId === f.fileId && (
                              <div className="dc-hr-back" style={{ marginTop: 6 }}>
                                <select value={placing.slot} onChange={(e) => setPlacing({ fileId: f.fileId, slot: e.target.value })} aria-label={`Slot for ${f.fileName}`}>
                                  <option value="">Choose an empty slot…</option>
                                  {emptySlots.map((s) => (
                                    <option key={s.slot} value={s.slot}>
                                      {s.label}
                                    </option>
                                  ))}
                                </select>
                                <Button size="sm" variant="primary" onClick={() => void place()} disabled={!placing.slot || !!busy}>
                                  Use for this slot
                                </Button>
                                <Button size="sm" variant="ghost" onClick={() => setPlacing(null)} disabled={!!busy}>
                                  Cancel
                                </Button>
                              </div>
                            )}
                          </li>
                        );
                      })}
                    </ul>
                  ) : (
                    <div className="dc-hr-none">
                      {it.fileCount} file{it.fileCount === 1 ? '' : 's'}: {it.needs === 'salary' ? 'Salary → View' : 'Identity & bank → View'} is needed to see them.
                    </div>
                  )}
                </div>
              </div>
            ))}
            {pre.referral && (
              <div className={`dc-hr ${pre.referral.verified ? 'verified' : ''}`}>
                <div className="dc-hr-main">
                  <div className="dc-hr-t">
                    <b>Background verification referral</b>
                    <em className={`dc-st ${pre.referral.verified ? 'verified' : 'received'}`}>{pre.referral.verified ? 'Verified' : 'Not verified'}</em>
                  </div>
                  <div className="dc-hr-ref">{[pre.referral.name, pre.referral.designation, pre.referral.phone].filter(Boolean).join(' · ')}</div>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      <input ref={input} type="file" hidden onChange={(e) => upload(e.target.files?.[0])} />
      <div className="dc-rows">
        {docs.slots.map((s) => {
          const reused = fromPreOffer.get(s.slot);
          return (
            <div key={s.slot} className={`dc-hr ${s.uploaded ? 'verified' : ''}`}>
              <div className="dc-hr-main">
                <div className="dc-hr-t">
                  <b>{s.label}</b>
                  {!s.required && <span className="dc-opt-tag">Optional</span>}
                  <em className={`dc-st ${s.uploaded ? 'verified' : ''}`}>{s.uploaded ? 'Attached' : 'Not attached'}</em>
                </div>
                {s.file ? (
                  <ul className="dc-hr-files">
                    <li>
                      {s.file.fileName} <small>{size(s.file.sizeBytes)}</small>
                      {s.canDownload && (
                        <>
                          {' · '}
                          <button type="button" className="lnk" onClick={() => void download(s)} aria-label={`Download ${s.file.fileName}`}>
                            Download
                          </button>
                        </>
                      )}
                    </li>
                  </ul>
                ) : (
                  s.uploaded && <div className="dc-hr-none">Attached. {s.needs === 'salary' ? 'Salary → View' : 'Identity & bank → View'} is needed to see it.</div>
                )}
                {reused && <div className="dc-hr-by">From the pre-offer documents (verified before the offer). Removing it only unlinks it.</div>}
                {s.file?.fromJoiner && <div className="dc-hr-by">Attached by the joiner on their joining form.</div>}
              </div>
              {s.canChange && (
                <div className="dc-hr-act">
                  {s.uploaded ? (
                    <Button size="sm" variant="ghost" onClick={() => remove(s)} disabled={!!busy}>
                      {busy === s.slot ? 'Working…' : reused ? 'Unlink' : 'Remove'}
                    </Button>
                  ) : (
                    <Button size="sm" variant="primary" onClick={() => pick(s)} disabled={!!busy}>
                      {busy === s.slot ? 'Uploading…' : 'Upload'}
                    </Button>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>
      {notice && !error && (
        <div className="tx-s" role="status" style={{ marginTop: 8 }}>
          {notice}
        </div>
      )}
      {error && (
        <div className="tx-err" role="alert" style={{ marginTop: 8 }}>
          {error}
        </div>
      )}
    </div>
  );
}
