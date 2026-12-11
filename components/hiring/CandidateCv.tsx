'use client';

import { useRef, useState } from 'react';
import { Button } from '@/components/ui/Card';
import { fmtDate } from '@/components/hiring/HiringBits';
import { errorMessage } from '@/lib/api';
import type { CandidateCv } from '@/lib/candidatesApi';

/* A candidate's CV (hiring step 7, BR-HIR-053): one current file, PDF or DOCX up to 10 MB, kept by the server and
   streamed through the API. Uploading a new one replaces it (the old file is deleted). The server checks the file by
   its content; the checks here only save a round trip. */

export const CV_ACCEPT = '.pdf,.docx,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document';
const CV_MAX_BYTES = 10 * 1024 * 1024;

/** Why this file cannot be a CV, or '' when it may be sent. */
export function cvFileProblem(file: File): string {
  if (!/\.(pdf|docx)$/i.test(file.name)) return 'A CV must be a PDF or DOCX file (older .doc files are not accepted: save it as .docx or PDF).';
  if (file.size > CV_MAX_BYTES) return 'A CV must be 10 MB or smaller.';
  if (file.size === 0) return 'This file is empty.';
  return '';
}

export const fileSize = (n: number) => (n >= 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);

/** The CV on a profile: download it, and with `onUpload` / `onRemove` (Candidates → Edit) replace or remove it.
    `legacyName` is a file name kept from before CV uploads, with no file behind it. */
export function CandidateCvField({
  cv,
  legacyName,
  onDownload,
  onUpload,
  onRemove,
  onError,
}: {
  cv: CandidateCv | null;
  legacyName?: string | null;
  onDownload: () => Promise<void>;
  onUpload?: (file: File) => Promise<void>;
  onRemove?: () => Promise<void>;
  onError: (text: string) => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState<'' | 'download' | 'upload' | 'remove'>('');
  const [confirming, setConfirming] = useState(false);

  const run = async (kind: 'download' | 'upload' | 'remove', call: () => Promise<void>) => {
    if (busy) return;
    setBusy(kind);
    try {
      await call();
    } catch (e) {
      onError(errorMessage(e));
    } finally {
      setBusy('');
      setConfirming(false);
    }
  };

  const picked = (file: File | undefined) => {
    if (input.current) input.current.value = '';
    if (!file || !onUpload) return;
    const problem = cvFileProblem(file);
    if (problem) return onError(problem);
    void run('upload', () => onUpload(file));
  };

  return (
    <div className="cv-field">
      {cv ? (
        <span className="cv-file">
          <button type="button" className="lnk" onClick={() => void run('download', onDownload)} disabled={!!busy} title="Download the CV">
            {busy === 'download' ? 'Downloading…' : cv.fileName}
          </button>
          <small>
            {fileSize(cv.sizeBytes)} · uploaded {fmtDate(cv.uploadedAt)}
          </small>
        </span>
      ) : legacyName ? (
        <span className="cv-file">
          <span className="hm-file">{legacyName}</span>
          <small>Name only: no file was uploaded.</small>
        </span>
      ) : (
        <span className="faint">Not attached</span>
      )}
      {onUpload && (
        <span className="cv-actions">
          <input ref={input} type="file" accept={CV_ACCEPT} hidden onChange={(e) => picked(e.target.files?.[0])} />
          {confirming ? (
            <>
              <span>Delete this CV?</span>
              <Button size="sm" variant="danger" onClick={() => onRemove && void run('remove', onRemove)} disabled={!!busy}>
                {busy === 'remove' ? 'Removing…' : 'Delete'}
              </Button>
              <Button size="sm" variant="ghost" onClick={() => setConfirming(false)} disabled={!!busy}>
                Cancel
              </Button>
            </>
          ) : (
            <>
              <Button size="sm" variant="ghost" onClick={() => input.current?.click()} disabled={!!busy}>
                {busy === 'upload' ? 'Uploading…' : cv ? 'Replace' : 'Upload CV'}
              </Button>
              {cv && onRemove && (
                <Button size="sm" variant="ghost" onClick={() => setConfirming(true)} disabled={!!busy}>
                  Remove
                </Button>
              )}
            </>
          )}
        </span>
      )}
    </div>
  );
}
