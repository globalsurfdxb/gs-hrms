'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { PageHeader } from '@/components/ui/PageHeader';
import { Card, CardHeader, EmptyState, Button } from '@/components/ui/Card';
import { Drawer } from '@/components/ui/Drawer';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { ArrowLeftIcon, FileTextIcon, PlusIcon, SearchIcon } from '@/components/icons';
import { Banner, Fg, TEXTAREA_STYLE, fmtDate, useHiringLocation } from '@/components/hiring/HiringBits';
import { ApiError, errorMessage } from '@/lib/api';
import { can } from '@/lib/access';
import { usePermissions } from '@/lib/auth';
import {
  CATEGORY_LABEL,
  type MailCategory,
  type MailPreview,
  type MailTemplate,
  type MailTemplateList,
  type SaveMailTemplateBody,
  TRIGGER_LABEL,
  mailApi,
} from '@/lib/mailApi';

/* Operations → Email templates, from the backend (local development): GET/POST/PUT/DELETE /hiring/mail/templates,
   reset and preview (BR-HIR-036/037). Operations → Settings to see them and Edit to add, change or delete (Q3; the server
   checks the same and its message is shown when it refuses). Plain text with
   {{fields}}: the preview is made by the server with sample values and the signature, and lists any field it cannot
   fill — saving is refused then. Built-ins can be edited and reset, never deleted; a template a stage email sends
   cannot be deleted. */

// Operations → Settings (Q3): it has only Edit beyond View, which covers adding and deleting templates too.
const FEATURE = 'hiring:operations:settings';
type Draft = { name: string; category: MailCategory; subject: string; body: string; locationId: string; attachments: string[] };
const blank = (): Draft => ({ name: '', category: 'OTHER', subject: '', body: '', locationId: '', attachments: [] });
const draftOf = (t: MailTemplate): Draft => ({ name: t.name, category: t.category, subject: t.subject, body: t.body, locationId: t.location?.id ?? '', attachments: t.attachments });

export function ServerMailTemplates() {
  const perms = usePermissions() ?? [];
  const canAdd = can(perms, FEATURE, 'edit');
  const canEdit = can(perms, FEATURE, 'edit');
  const canDelete = can(perms, FEATURE, 'edit');
  const [data, setData] = useState<MailTemplateList | null>(null);
  const [loadError, setLoadError] = useState('');
  const [reload, setReload] = useState(0);
  const [q, setQ] = useState('');
  const [cat, setCat] = useState<'ALL' | MailCategory>('ALL');
  const [editing, setEditing] = useState<{ template: MailTemplate | null; draft: Draft } | null>(null);
  const [removing, setRemoving] = useState<MailTemplate | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ text: string; tone: 'info' | 'warn' } | null>(null);

  useEffect(() => {
    let live = true;
    mailApi
      .templates()
      .then((d) => {
        if (!live) return;
        setData(d);
        setLoadError('');
      })
      .catch((e) => live && setLoadError(errorMessage(e)));
    return () => {
      live = false;
    };
  }, [reload]);

  const all = data?.templates ?? [];
  const needle = q.trim().toLowerCase();
  const rows = all.filter((t) => (cat === 'ALL' || t.category === cat) && (!needle || `${t.name} ${t.subject}`.toLowerCase().includes(needle)));
  const put = (t: MailTemplate) => setData((d) => (d ? { ...d, templates: d.templates.some((x) => x.id === t.id) ? d.templates.map((x) => (x.id === t.id ? t : x)) : [...d.templates, t] } : d));

  const duplicate = async (t: MailTemplate) => {
    if (busy) return;
    setBusy(true);
    try {
      const copy = await mailApi.createTemplate({ ...draftOf(t), name: `${t.name} (copy)`.slice(0, 80), locationId: t.location?.id ?? null });
      put(copy);
      setNotice({ text: `Duplicated as “${copy.name}”.`, tone: 'info' });
    } catch (e) {
      setNotice({ text: errorMessage(e), tone: 'warn' });
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    const t = removing;
    setRemoving(null);
    if (!t || busy) return;
    setBusy(true);
    try {
      await mailApi.deleteTemplate(t.id);
      setData((d) => (d ? { ...d, templates: d.templates.filter((x) => x.id !== t.id) } : d));
      setNotice({ text: `Template “${t.name}” deleted.`, tone: 'info' });
    } catch (e) {
      setNotice({ text: errorMessage(e), tone: 'warn' });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="hm-page">
      <Link href="/hiring/operations" className="hub-back">
        <ArrowLeftIcon />
        Back to Operations
      </Link>
      <PageHeader
        eyebrow="Operations"
        title="Email templates"
        description="The emails the hiring team sends to candidates. Merge fields such as {{candidate.firstName}} are filled in for each candidate when the email is made."
        actions={
          canAdd ? (
            <Button variant="primary" disabled={!data} onClick={() => setEditing({ template: null, draft: blank() })}>
              <PlusIcon /> New template
            </Button>
          ) : undefined
        }
      />
      {notice && (
        <Banner tone={notice.tone} onClose={() => setNotice(null)}>
          {notice.text}
        </Banner>
      )}
      {loadError && (
        <Banner tone="warn">
          The templates could not be loaded: {loadError}{' '}
          <button type="button" className="btn sm ghost" onClick={() => setReload((n) => n + 1)}>
            Try again
          </button>
        </Banner>
      )}

      <Card>
        <CardHeader title="All templates" sub={data ? `${rows.length} of ${all.length}` : 'Loading…'} />
        <div className="tbar">
          <div className="tsearch">
            <SearchIcon />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search name or subject…" />
          </div>
          {(['ALL', ...(data?.categories ?? [])] as const).map((c) => (
            <button key={c} type="button" className={`chip ${cat === c ? 'tx-chip-on' : ''}`} onClick={() => setCat(c)}>
              {c === 'ALL' ? 'All' : CATEGORY_LABEL[c]}
            </button>
          ))}
        </div>
        {data && !rows.length ? (
          <EmptyState icon={<FileTextIcon />} title="No templates match" description="Try a different search or category." />
        ) : (
          <div className="tx-scroll wide">
            <table>
              <thead>
                <tr>
                  <th>Template</th>
                  <th>Category</th>
                  <th>Location</th>
                  <th>Sent when</th>
                  <th>Updated</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {rows.map((t) => (
                  <tr key={t.id}>
                    <td>
                      <button type="button" className="hm-linkbtn" onClick={() => setEditing({ template: t, draft: draftOf(t) })}>
                        <b>{t.name}</b>
                        <span className="tx-s faint">{t.subject}</span>
                      </button>
                    </td>
                    <td>
                      {CATEGORY_LABEL[t.category]}
                      {t.builtIn && <div className="tx-s faint">{t.edited ? 'Built in · edited' : 'Built in'}</div>}
                    </td>
                    <td>{t.location?.name ?? 'Every location'}</td>
                    <td>{t.usedBy.length ? t.usedBy.map((k) => TRIGGER_LABEL[k]).join(', ') : <span className="faint">Written by hand only</span>}</td>
                    <td className="mono">
                      {t.updatedAt ? fmtDate(t.updatedAt.slice(0, 10)) : 'Default'}
                      {t.updatedBy && <div className="tx-s faint">{t.updatedBy.name}</div>}
                    </td>
                    <td style={{ textAlign: 'right' }}>
                      <div className="hm-rowact">
                        <Button size="sm" variant="primary" onClick={() => setEditing({ template: t, draft: draftOf(t) })}>
                          {canEdit ? 'Edit' : 'View'}
                        </Button>
                        {canAdd && (
                          <Button size="sm" disabled={busy} onClick={() => duplicate(t)}>
                            Duplicate
                          </Button>
                        )}
                        {canDelete && !t.builtIn && (
                          <Button size="sm" variant="ghost" disabled={busy || t.usedBy.length > 0} title={t.usedBy.length ? 'A stage email sends it: choose another template there first' : undefined} onClick={() => setRemoving(t)}>
                            Delete
                          </Button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <div className="tfoot">
          <span>Built-in templates can be edited and reset to their original wording but not deleted. Emails already made keep their text.</span>
        </div>
      </Card>

      {editing && data && (
        <TemplateEditor
          key={editing.template?.id ?? 'new'}
          template={editing.template}
          initial={editing.draft}
          list={data}
          readOnly={editing.template ? !canEdit : !canAdd}
          onClose={() => setEditing(null)}
          onSaved={(t, text) => {
            put(t);
            setEditing(null);
            setNotice({ text, tone: 'info' });
          }}
        />
      )}

      <ConfirmDialog
        open={!!removing}
        danger
        title="Delete template?"
        message={`“${removing?.name}” will be removed. Emails already sent keep their text, and stage emails that are off lose it.`}
        confirmLabel="Delete"
        onCancel={() => setRemoving(null)}
        onConfirm={() => void remove()}
      />
    </div>
  );
}

function TemplateEditor({
  template: t,
  initial,
  list,
  readOnly,
  onClose,
  onSaved,
}: {
  template: MailTemplate | null;
  initial: Draft;
  list: MailTemplateList;
  readOnly: boolean;
  onClose: () => void;
  onSaved: (t: MailTemplate, text: string) => void;
}) {
  const { locations } = useHiringLocation();
  const [v, setV] = useState<Draft>(initial);
  const [current, setCurrent] = useState(t);
  const [attempted, setAttempted] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [target, setTarget] = useState<'subject' | 'body'>('body');
  const [preview, setPreview] = useState<MailPreview | null>(null);
  const [previewError, setPreviewError] = useState('');
  const subj = useRef<HTMLInputElement>(null);
  const bodyRef = useRef<HTMLTextAreaElement>(null);
  const set = <K extends keyof Draft>(k: K, val: Draft[K]) => setV((p) => ({ ...p, [k]: val }));

  // The server's preview (sample values + signature), asked once typing pauses; it also names unknown fields.
  useEffect(() => {
    if (!v.subject.trim() && !v.body.trim()) return;
    let live = true;
    const timer = setTimeout(() => {
      mailApi
        .preview(v.subject, v.body)
        .then((p) => {
          if (!live) return;
          setPreview(p);
          setPreviewError('');
        })
        .catch((e) => live && setPreviewError(errorMessage(e)));
    }, 400);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [v.subject, v.body]);

  const known = new Set(list.fields.map((f) => f.key));
  const used = [...new Set([...`${v.subject}\n${v.body}`.matchAll(/\{\{\s*([\w.]+)\s*\}\}/g)].map((m) => m[1]))];
  const unknown = used.filter((k) => !known.has(k));
  const taken = list.templates.some((x) => x.id !== current?.id && x.name.toLowerCase() === v.name.trim().toLowerCase());

  const errors: Record<string, string> = {};
  if (!v.name.trim()) errors.name = 'Name the template.';
  else if (taken) errors.name = 'Another template already has this name.';
  if (!v.subject.trim()) errors.subject = 'Add a subject.';
  else if (/[\r\n]/.test(v.subject)) errors.subject = 'Keep the subject to one line.';
  if (!v.body.trim()) errors.body = 'Write the message.';
  if (unknown.length) errors.body = `Unknown merge field${unknown.length === 1 ? '' : 's'}: ${unknown.map((k) => `{{${k}}}`).join(', ')}.`;
  const shown = (k: string) => (attempted ? errors[k] : undefined);

  const insert = (key: string) => {
    const token = `{{${key}}}`;
    const el = target === 'subject' ? subj.current : bodyRef.current;
    const value = target === 'subject' ? v.subject : v.body;
    if (!el) return;
    const a = el.selectionStart ?? value.length;
    const b = el.selectionEnd ?? a;
    set(target, value.slice(0, a) + token + value.slice(b));
    setTimeout(() => {
      el.focus();
      el.setSelectionRange(a + token.length, a + token.length);
    }, 0);
  };

  const save = async () => {
    setAttempted(true);
    if (readOnly || Object.keys(errors).length || busy) return;
    setBusy(true);
    setError('');
    const body: SaveMailTemplateBody = {
      name: v.name.trim(),
      category: v.category,
      subject: v.subject.trim(),
      body: v.body,
      locationId: v.locationId || null,
      attachments: v.attachments,
      ...(current?.updatedAt ? { updatedAt: current.updatedAt } : {}),
    };
    try {
      const saved = current ? await mailApi.updateTemplate(current.id, body) : await mailApi.createTemplate(body);
      onSaved(saved, current ? `Template “${saved.name}” saved.` : `Template “${saved.name}” created.`);
    } catch (e) {
      setError(e instanceof ApiError && Array.isArray(e.details?.fields) ? `${e.message}: ${(e.details.fields as string[]).map((k) => `{{${k}}}`).join(', ')}` : errorMessage(e));
      setBusy(false);
    }
  };

  const reset = async () => {
    if (!current || busy) return;
    setBusy(true);
    setError('');
    try {
      const r = await mailApi.resetTemplate(current.id);
      setCurrent(r);
      setV(draftOf(r));
      onSaved(r, `“${r.name}” is back to its original wording.`);
    } catch (e) {
      setError(errorMessage(e));
      setBusy(false);
    }
  };

  return (
    <Drawer
      open
      onClose={onClose}
      title={current ? (readOnly ? `“${current.name}”` : `Edit “${current.name}”`) : 'New template'}
      description={current?.builtIn ? 'Built-in template. You can change the wording and reset it later.' : 'Merge fields are filled in for each candidate when the email is made.'}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {readOnly ? 'Close' : 'Cancel'}
          </Button>
          {!readOnly && current?.builtIn && (
            <Button disabled={busy || !current.edited} title={current.edited ? undefined : 'It already has the original wording'} onClick={reset}>
              Reset to original
            </Button>
          )}
          {!readOnly && (
            <Button variant="primary" disabled={busy} onClick={save}>
              {busy ? 'Saving…' : 'Save template'}
            </Button>
          )}
        </>
      }
    >
      {error && (
        <div className="tx-err" style={{ marginBottom: 12 }}>
          {error}
        </div>
      )}
      <fieldset disabled={readOnly} style={{ border: 0, padding: 0, margin: 0 }}>
        <div className="form-grid hm-form">
          <Fg label="Template name" required error={shown('name')}>
            <input value={v.name} maxLength={80} onChange={(e) => set('name', e.target.value)} />
          </Fg>
          <Fg label="Category">
            <select value={v.category} onChange={(e) => set('category', e.target.value as MailCategory)}>
              {list.categories.map((c) => (
                <option key={c} value={c}>
                  {CATEGORY_LABEL[c]}
                </option>
              ))}
            </select>
          </Fg>
          <Fg label="Location" hint="Offered for candidates of this location.">
            <select value={v.locationId} onChange={(e) => set('locationId', e.target.value)}>
              <option value="">Every location</option>
              {locations.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.name}
                </option>
              ))}
            </select>
          </Fg>
          <Fg label="Default attachments" hint="Labels only: nothing is attached yet.">
            <select
              value=""
              onChange={(e) => {
                if (e.target.value && !v.attachments.includes(e.target.value)) set('attachments', [...v.attachments, e.target.value]);
              }}
            >
              <option value="">Add an attachment…</option>
              {list.attachmentOptions
                .filter((a) => !v.attachments.includes(a))
                .map((a) => (
                  <option key={a}>{a}</option>
                ))}
            </select>
          </Fg>
          {v.attachments.length > 0 && (
            <div className="fg full">
              <div className="hm-chips" style={{ marginTop: 0 }}>
                {v.attachments.map((a) => (
                  <span key={a} className="hm-chip">
                    {a}
                    <button type="button" aria-label={`Remove ${a}`} onClick={() => set('attachments', v.attachments.filter((x) => x !== a))}>
                      ×
                    </button>
                  </span>
                ))}
              </div>
            </div>
          )}
          <Fg label="Subject" required error={shown('subject')} full>
            <input ref={subj} value={v.subject} maxLength={200} onFocus={() => setTarget('subject')} onChange={(e) => set('subject', e.target.value)} />
          </Fg>
          <Fg label="Message" required error={shown('body')} hint="Plain text; a blank line starts a new paragraph." full>
            <textarea ref={bodyRef} rows={12} maxLength={10000} value={v.body} onFocus={() => setTarget('body')} onChange={(e) => set('body', e.target.value)} style={TEXTAREA_STYLE} />
          </Fg>
          {!readOnly && (
            <div className="fg full">
              <label>Insert a merge field into the {target}</label>
              <div className="hm-fields">
                {list.fields.map((f) => (
                  <button key={f.key} type="button" title={f.marker ? `${f.label}: a private link, shown as ${f.marker} in the log` : `${f.label}, for example “${f.sample}”`} onClick={() => insert(f.key)}>
                    {`{{${f.key}}}`}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      </fieldset>
      <div className="fg full" style={{ marginTop: 12 }}>
        <label>Preview with sample details and the signature</label>
        <div className="hm-mail-prev">
          {previewError ? (
            <div className="tx-err">{previewError}</div>
          ) : (
            <>
              <div className="hm-mail-row">
                <span>Subject</span>
                {preview?.subject || '—'}
              </div>
              {preview && preview.unknownFields.length > 0 && (
                <div className="tx-err">Cannot be filled: {preview.unknownFields.map((k) => `{{${k}}}`).join(', ')}</div>
              )}
              <pre>{preview?.text || 'Your message appears here.'}</pre>
            </>
          )}
        </div>
      </div>
    </Drawer>
  );
}
