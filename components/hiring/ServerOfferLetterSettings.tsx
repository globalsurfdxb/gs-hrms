'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { PageHeader } from '@/components/ui/PageHeader';
import { Card, CardHeader, Button } from '@/components/ui/Card';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { Badge } from '@/components/ui/Badge';
import { ArrowLeftIcon } from '@/components/icons';
import { Banner, Fg, TEXTAREA_STYLE, fmtDateTime } from '@/components/hiring/HiringBits';
import { errorMessage } from '@/lib/api';
import { can } from '@/lib/access';
import { usePermissions } from '@/lib/auth';
import { type LetterLocation, type LetterOverview, type LetterPreview, type LetterTemplate, type SlotRef, SOURCE_LABEL, VERSION_LABEL, lettersApi } from '@/lib/lettersApi';

/* Operations → Offer letter, from the backend (local development). One template per location, or per company where the
   location keeps letters per company (BR-HIR-029): upload a .docx / HTML / text file, edit the HTML, go back to the
   built-in letter; every change is a version. The server sanitises and converts, and fills the preview with sample
   values. The location's letter settings (per company, signatory, legal entity, footer) sit beside it. Offers → Edit
   and full hiring access to change anything, as the server checks. Letters already prepared keep their text. */

const FIELD = /\{\{\s*([\w.]+)\s*\}\}/g;

export function ServerOfferLetterSettings() {
  const perms = usePermissions() ?? [];
  const canEdit = can(perms, 'hiring:recruiting:offers', 'edit');
  const fileRef = useRef<HTMLInputElement>(null);
  const [ov, setOv] = useState<LetterOverview | null>(null);
  const [loadError, setLoadError] = useState('');
  const [reload, setReload] = useState(0);
  const [locId, setLocId] = useState('');
  const [coId, setCoId] = useState('');
  // The template (or the error) loaded for a slot, keyed by it, so a slot never shows another's.
  const [loaded, setLoaded] = useState<{ key: string; tpl?: LetterTemplate; error?: string } | null>(null);
  const [edit, setEdit] = useState<string | null>(null);
  const [preview, setPreview] = useState<LetterPreview | null>(null);
  const [previewError, setPreviewError] = useState('');
  const [busy, setBusy] = useState(false);
  const [resetting, setResetting] = useState(false);
  const [notice, setNotice] = useState<{ text: string; tone: 'info' | 'warn' } | null>(null);

  useEffect(() => {
    let live = true;
    lettersApi
      .overview()
      .then((x) => {
        if (!live) return;
        setOv(x);
        setLoadError('');
        setLocId((cur) => (x.locations.some((l) => l.id === cur) ? cur : (x.locations[0]?.id ?? '')));
      })
      .catch((e) => live && setLoadError(errorMessage(e)));
    return () => {
      live = false;
    };
  }, [reload]);

  const loc: LetterLocation | undefined = ov?.locations.find((l) => l.id === locId);
  const perCo = !!loc?.settings.perCompany;
  const companySlots = perCo ? (loc?.slots.filter((s) => s.company) ?? []) : [];
  // Per company: the chosen company (the first when none is chosen yet); otherwise the location's own slot.
  const company = perCo ? (companySlots.find((s) => s.company!.id === coId) ?? companySlots[0])?.company : null;
  const slotRef: SlotRef | null = loc ? { locationId: loc.id, ...(company ? { companyId: company.id } : {}) } : null;
  const slotKey = slotRef ? `${slotRef.locationId}/${slotRef.companyId ?? ''}` : '';
  const slot = loc?.slots.find((s) => (s.company?.id ?? '') === (company?.id ?? ''));
  const target = company ? `${company.name} (${loc?.name})` : (loc?.name ?? '');
  const tpl = loaded?.key === slotKey ? (loaded.tpl ?? null) : null;
  const tplError = loaded?.key === slotKey ? (loaded.error ?? '') : '';
  const setTpl = (t: LetterTemplate) => setLoaded({ key: slotKey, tpl: t });

  // The slot's template in use.
  useEffect(() => {
    if (!slotKey) return;
    const [locationId, companyId] = slotKey.split('/');
    let live = true;
    lettersApi
      .current({ locationId, ...(companyId ? { companyId } : {}) })
      .then((x) => live && setLoaded({ key: slotKey, tpl: x }))
      .catch((e) => live && setLoaded({ key: slotKey, error: errorMessage(e) }));
    return () => {
      live = false;
    };
  }, [slotKey, reload]);

  // The preview: the saved template, or the text being edited (after a pause in typing).
  useEffect(() => {
    if (!slotKey || !tpl) return;
    const [locationId, companyId] = slotKey.split('/');
    let live = true;
    const t = setTimeout(
      () => {
        lettersApi
          .preview({ locationId, ...(companyId ? { companyId } : {}) }, edit ?? undefined)
          .then((p) => {
            if (!live) return;
            setPreview(p);
            setPreviewError('');
          })
          .catch((e) => live && setPreviewError(errorMessage(e)));
      },
      edit === null ? 0 : 700,
    );
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [slotKey, tpl, edit]);

  const known = new Set(ov?.fields.map((f) => f.key) ?? []);
  const unknown = edit === null ? (tpl?.unknownFields ?? []) : [...new Set([...edit.matchAll(FIELD)].map((m) => m[1]))].filter((k) => !known.has(k));

  /** One change at a time; the answer is the slot's template now, and the overview refreshes its status. */
  const change = async (call: () => Promise<LetterTemplate>, done: (t: LetterTemplate) => string) => {
    if (busy) return;
    setBusy(true);
    try {
      const t = await call();
      setTpl(t);
      setEdit(null);
      setNotice({ text: done(t) + (t.unknownFields.length ? ` Fields the system cannot fill (they block sending): ${t.unknownFields.map((k) => `{{${k}}}`).join(', ')}.` : ''), tone: t.unknownFields.length ? 'warn' : 'info' });
      lettersApi.overview().then(setOv).catch(() => undefined);
    } catch (e) {
      setNotice({ text: errorMessage(e), tone: 'warn' });
    } finally {
      setBusy(false);
    }
  };

  const upload = (file: File | undefined) => {
    if (fileRef.current) fileRef.current.value = '';
    if (!file || !slotRef) return;
    if (file.size > 5 * 1024 * 1024) return setNotice({ text: `${file.name} is larger than 5 MB.`, tone: 'warn' });
    void change(
      () => lettersApi.upload(slotRef, file),
      (t) => `${file.name} is now the offer letter for ${target}.${t.notes.length ? ` ${t.notes.join(' ')}` : ''} Check the preview.`,
    );
  };

  const copy = (key: string) => {
    void navigator.clipboard?.writeText(`{{${key}}}`);
    setNotice({ text: `{{${key}}} copied. Paste it where the letter should show that detail.`, tone: 'info' });
  };

  return (
    <div className="hm-page">
      <Link href="/hiring/operations" className="hub-back">
        <ArrowLeftIcon />
        Back to Operations
      </Link>
      <PageHeader eyebrow="Operations" title="Offer letter" description="The offer letter template for each location, or each company where a location keeps letters per company. Every offer is filled in from it, then shared by an emailed link." />
      {notice && (
        <Banner tone={notice.tone} onClose={() => setNotice(null)}>
          {notice.text}
        </Banner>
      )}
      {loadError && (
        <Banner tone="warn">
          The letter templates could not be loaded: {loadError}{' '}
          <button type="button" className="btn sm ghost" onClick={() => setReload((n) => n + 1)}>
            Try again
          </button>
        </Banner>
      )}

      <div className="hm-lt-grid">
        <Card>
          <CardHeader title="Letter template" sub={!loc ? 'Loading…' : perCo ? `Each company in ${loc.name} has its own letter` : `One letter for ${loc.name}`} />
          <div className="hm-lt-slots" role="tablist" aria-label="Location">
            {(ov?.locations ?? []).map((l) => (
              <button
                key={l.id}
                type="button"
                role="tab"
                aria-selected={locId === l.id}
                className={`hm-lt-slot ${locId === l.id ? 'on' : ''}`}
                onClick={() => {
                  setLocId(l.id);
                  setCoId('');
                  setEdit(null);
                }}
              >
                {l.name}
                {l.slots.some((s) => s.custom && (l.settings.perCompany ? s.company : !s.company)) ? ' ●' : ''}
              </button>
            ))}
          </div>
          {perCo && companySlots.length > 0 && (
            <div className="hm-lt-cos" role="tablist" aria-label="Company">
              <span>Company</span>
              {companySlots.map((s) => (
                <button
                  key={s.company!.id}
                  type="button"
                  role="tab"
                  aria-selected={company?.id === s.company!.id}
                  className={`hm-lt-co ${company?.id === s.company!.id ? 'on' : ''}`}
                  onClick={() => {
                    setCoId(s.company!.id);
                    setEdit(null);
                  }}
                  title={s.custom ? 'Has its own letter' : `Uses ${SOURCE_LABEL[s.usedSource].toLowerCase()}`}
                >
                  {s.company!.name}
                  {s.custom ? ' ●' : ''}
                </button>
              ))}
            </div>
          )}
          <div className="hm-lt-body">
            {tplError && <div className="tx-err">The template could not be loaded: {tplError}</div>}
            {tpl && (
              <div className="hm-lt-meta">
                <span>
                  <b>{SOURCE_LABEL[tpl.source]}</b>
                  {slot?.latest && slot.custom && (
                    <>
                      {' '}
                      · v{slot.latest.version} saved {fmtDateTime(slot.latest.createdAt)} by {slot.latest.createdBy.name}
                    </>
                  )}
                </span>
                <Badge tone={slot?.custom ? 'active' : 'inactive'}>{slot?.custom && slot.latest ? VERSION_LABEL[slot.latest.source] : 'Not its own'}</Badge>
              </div>
            )}

            {canEdit && tpl && (
              <div className="hm-lt-act">
                <input ref={fileRef} type="file" accept=".docx,.html,.htm,.txt" hidden onChange={(e) => upload(e.target.files?.[0])} />
                <Button variant="primary" disabled={busy || edit !== null} onClick={() => fileRef.current?.click()}>
                  {busy ? 'Working…' : slot?.custom ? 'Upload a new file' : company ? `Upload ${company.name} letter` : 'Upload template'}
                </Button>
                {edit === null ? (
                  <Button disabled={busy} onClick={() => setEdit(tpl.html)}>
                    Edit the text
                  </Button>
                ) : (
                  <>
                    <Button variant="primary" disabled={busy || edit === tpl.html || !edit.trim()} onClick={() => slotRef && void change(() => lettersApi.save(slotRef, edit), () => `Template for ${target} saved. New letters use it; letters already prepared keep their text.`)}>
                      {busy ? 'Saving…' : 'Save changes'}
                    </Button>
                    <Button variant="ghost" disabled={busy} onClick={() => setEdit(null)}>
                      Cancel
                    </Button>
                  </>
                )}
                {slot?.custom && edit === null && (
                  <Button variant="ghost" disabled={busy} onClick={() => setResetting(true)}>
                    Back to the built-in letter
                  </Button>
                )}
              </div>
            )}
            <div className="tx-s faint">
              Accepted: Word (.docx), HTML and text files up to 5 MB. A PDF cannot be filled in per candidate, so keep the Word version for the template. Word layout such as text boxes and headers is not carried over; the letterhead and footer come from the settings. Put merge fields such as {'{{candidate.fullName}}'} where each detail belongs.
            </div>

            {edit !== null && <textarea className="hm-lt-code" value={edit} onChange={(e) => setEdit(e.target.value)} spellCheck={false} aria-label="Letter template HTML" />}

            {unknown.length > 0 && (
              <div className="note-box hm-warn" role="status">
                <div>
                  These fields cannot be filled in and would block sending: <b>{unknown.map((k) => `{{${k}}}`).join(', ')}</b>. Check the spelling against the field list.
                </div>
              </div>
            )}

            <div>
              <div className="tx-s faint" style={{ marginBottom: 6 }}>
                Preview with sample details{edit !== null ? ' (your unsaved changes)' : ''}
              </div>
              {previewError ? (
                <div className="tx-err">The preview could not be made: {previewError}</div>
              ) : preview ? (
                <iframe className="hm-letter" title="Offer letter preview" sandbox="" srcDoc={preview.html} style={{ height: 640 }} />
              ) : (
                <div className="hm-col-empty">Loading…</div>
              )}
            </div>

            {tpl && tpl.history.length > 0 && (
              <div>
                <div className="tx-s faint" style={{ marginBottom: 6 }}>
                  Versions of this template
                </div>
                <ul className="hm-lt-log">
                  {tpl.history.map((h) => (
                    <li key={h.id}>
                      v{h.version} · {VERSION_LABEL[h.source]}
                      {h.fileName ? ` (${h.fileName})` : ''} · {h.createdBy.name}, {fmtDateTime(h.createdAt)}
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        </Card>

        <div style={{ display: 'grid', gap: 16, alignContent: 'start' }}>
          {loc && <SettingsCard key={`${loc.id}-${loc.settings.updatedAt ?? ''}`} loc={loc} canEdit={canEdit} onSaved={(text) => {
            setNotice({ text, tone: 'info' });
            setReload((n) => n + 1);
          }} />}
          <Card>
            <CardHeader title="Merge fields" sub="Click one to copy it" />
            <div className="hm-lt-fields">
              {(ov?.fields ?? []).map((f) => (
                <button key={f.key} type="button" className="hm-lt-field" onClick={() => copy(f.key)} title={f.html ? 'Inserts a table or list' : f.label}>
                  <span>{f.label}</span>
                  <code>{`{{${f.key}}}`}</code>
                </button>
              ))}
            </div>
          </Card>
        </div>
      </div>

      <ConfirmDialog
        open={resetting}
        title="Back to the built-in letter?"
        message={`The template for ${target} goes back to ${company ? 'the location’s or the built-in letter' : 'the built-in letter'} for new offers. Its versions are kept, and letters already prepared are not changed.`}
        confirmLabel="Go back"
        onCancel={() => setResetting(false)}
        onConfirm={() => {
          setResetting(false);
          if (slotRef) void change(() => lettersApi.reset(slotRef), (t) => `${target} now uses ${SOURCE_LABEL[t.source].toLowerCase()}.`);
        }}
      />
    </div>
  );
}

/** The location's letter settings: per-company letters, signatory, legal entity and footer. */
function SettingsCard({ loc, canEdit, onSaved }: { loc: LetterLocation; canEdit: boolean; onSaved: (text: string) => void }) {
  const s = loc.settings;
  const [v, setV] = useState({ perCompany: s.perCompany, signatoryName: s.signatoryName, signatoryTitle: s.signatoryTitle, legalEntity: s.legalEntity, footer: s.footer });
  const [attempted, setAttempted] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const errors: Record<string, string> = {};
  if (!v.signatoryName.trim()) errors.signatoryName = 'Enter the signatory’s name.';
  if (!v.signatoryTitle.trim()) errors.signatoryTitle = 'Enter the signatory’s title.';
  if (!v.legalEntity.trim()) errors.legalEntity = 'Enter the registered company name.';
  const shown = (k: string) => (attempted ? errors[k] : undefined);
  const changed = v.perCompany !== s.perCompany || v.signatoryName.trim() !== s.signatoryName || v.signatoryTitle.trim() !== s.signatoryTitle || v.legalEntity.trim() !== s.legalEntity || v.footer !== s.footer;

  const save = async () => {
    setAttempted(true);
    if (Object.keys(errors).length || busy) return;
    setBusy(true);
    try {
      await lettersApi.saveSettings(loc.id, {
        perCompany: v.perCompany,
        signatoryName: v.signatoryName.trim(),
        signatoryTitle: v.signatoryTitle.trim(),
        legalEntity: v.legalEntity.trim(),
        footer: v.footer,
        ...(s.updatedAt ? { updatedAt: s.updatedAt } : {}),
      });
      setError('');
      onSaved(`Letter settings for ${loc.name} saved. New letters use them; letters already prepared keep theirs.`);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card>
      <CardHeader title={`Letter settings · ${loc.name}`} sub={s.saved ? `Saved${s.updatedBy ? ` by ${s.updatedBy.name}` : ''}${s.updatedAt ? `, ${fmtDateTime(s.updatedAt)}` : ''}` : 'Defaults, not saved yet'} />
      <fieldset disabled={!canEdit || busy} className="hm-lt-body" style={{ border: 0, margin: 0 }}>
        <label style={{ display: 'flex', gap: 8, alignItems: 'flex-start' }}>
          <input type="checkbox" checked={v.perCompany} onChange={(e) => setV({ ...v, perCompany: e.target.checked })} />
          <span>
            Each company keeps its own letter
            <div className="tx-s faint">A company without one uses the {loc.name} letter, then the built-in one.</div>
          </span>
        </label>
        <Fg label="Signatory name" required error={shown('signatoryName')}>
          <input value={v.signatoryName} maxLength={100} onChange={(e) => setV({ ...v, signatoryName: e.target.value })} />
        </Fg>
        <Fg label="Signatory title" required error={shown('signatoryTitle')}>
          <input value={v.signatoryTitle} maxLength={100} onChange={(e) => setV({ ...v, signatoryTitle: e.target.value })} />
        </Fg>
        <Fg label="Legal entity" required error={shown('legalEntity')} hint="The parent company’s registered name here.">
          <input value={v.legalEntity} maxLength={200} onChange={(e) => setV({ ...v, legalEntity: e.target.value })} />
        </Fg>
        <Fg label="Footer" hint="Plain text, one line each. Empty: the issuing company’s name.">
          <textarea rows={3} maxLength={600} value={v.footer} onChange={(e) => setV({ ...v, footer: e.target.value })} style={TEXTAREA_STYLE} />
        </Fg>
        {error && <div className="tx-err">{error}</div>}
        {canEdit && (
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
            <Button variant="ghost" size="sm" disabled={!changed || busy} onClick={() => setV({ perCompany: s.perCompany, signatoryName: s.signatoryName, signatoryTitle: s.signatoryTitle, legalEntity: s.legalEntity, footer: s.footer })}>
              Undo changes
            </Button>
            <Button variant="primary" size="sm" disabled={!changed || busy} onClick={save}>
              {busy ? 'Saving…' : 'Save'}
            </Button>
          </div>
        )}
      </fieldset>
    </Card>
  );
}
