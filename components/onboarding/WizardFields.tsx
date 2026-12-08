'use client';

import { useEffect, useId, useRef } from 'react';
import { DateField } from '@/components/ui/DateField';
import { XIcon } from '@/components/icons';
import type { LocationDef } from '@/lib/types';

/* The onboarding wizard's form pieces and step lists, shared by the demo wizard (app/onboarding/page.tsx) and the one
   connected to the backend (components/onboarding/ServerOnboardingWizard.tsx). */

export const STEPS = ['Personal', 'Employment', 'Passport / Visa / EID', 'Emergency', 'Experience & Education', 'Family', 'Bank & PF', 'Salary', 'Documents', 'Assets & Approval'];

export const ASSET_OPTIONS = ['Laptop', 'Monitor', 'Phone', 'Access card', 'SIM', 'Headset', 'Software licence'];

export const INDIA_EARN = ['Basic', 'House Rent Allowance', 'Fixed Allowance', 'Other Allowance'];
/** Deductions HR types in. EPF, ESI and professional tax are worked out by the law, not typed. */
export const INDIA_DED = ['Advance Amount', 'Other Deductions'];
export const UAE_EARN = ['Basic Salary', 'Transportation Allowance', 'Accommodation Allowance'];

/** A labelled field. With an error, the message shows under it and the control inside is marked aria-invalid and
    pointed at the message (set on the DOM node so it works for any control, SearchSelect included). `full` spans the
    whole row of the form grid. */
export function Fg({ label, required, error, full, children }: { label: string; required?: boolean; error?: string; full?: boolean; children: React.ReactNode }) {
  const errId = useId();
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = box.current?.querySelector<HTMLElement>('input:not([type=hidden]), select, textarea');
    if (!el) return;
    if (error) {
      el.setAttribute('aria-invalid', 'true');
      el.setAttribute('aria-describedby', errId);
    } else {
      el.removeAttribute('aria-invalid');
      el.removeAttribute('aria-describedby');
    }
  }, [error, errId]);
  return (
    <div ref={box} className={full ? 'fg full' : 'fg'}>
      <label>
        {label} {required && <span className="req">*</span>}
      </label>
      {children}
      {error && (
        <span id={errId} className="hint" style={{ color: 'var(--danger)' }}>
          {error}
        </span>
      )}
    </div>
  );
}

export function Input({ type = 'text', placeholder, value, onChange, readOnly }: { type?: string; placeholder?: string; value?: string; onChange?: (v: string) => void; readOnly?: boolean }) {
  if (type === 'date' && !readOnly) return <DateField value={value} onChange={onChange ? (e) => onChange(e.target.value) : undefined} />;
  return <input type={type} placeholder={placeholder} value={value} onChange={onChange ? (e) => onChange(e.target.value) : undefined} readOnly={readOnly} style={readOnly ? { background: 'var(--bg)', color: 'var(--text)' } : undefined} />;
}

export function Select({ options, value, onChange, placeholder }: { options: string[]; value?: string; onChange?: (v: string) => void; placeholder?: string }) {
  return (
    <select value={value} onChange={onChange ? (e) => onChange(e.target.value) : undefined}>
      {placeholder !== undefined && <option value="">{placeholder}</option>}
      {options.map((o) => (
        <option key={o}>{o}</option>
      ))}
    </select>
  );
}

export function TextArea({ label, placeholder, value, onChange }: { label: string; placeholder: string; value: string; onChange: (v: string) => void }) {
  return (
    <div className="fg full">
      <label>{label}</label>
      <textarea rows={5} placeholder={placeholder} value={value} onChange={(e) => onChange(e.target.value)} style={{ padding: '9px 12px', border: '1px solid var(--border)', borderRadius: 'var(--r-sm)', fontSize: 13, fontFamily: 'inherit', resize: 'vertical' }} />
    </div>
  );
}

/** A phone number typed as digits only, behind a fixed country code. The value is the digits. */
export function PhoneInput({ code, digits, placeholder, value, onChange }: { code: string; digits: number; placeholder: string; value: string; onChange: (v: string) => void }) {
  return (
    <>
      <div style={{ display: 'flex' }}>
        <span style={{ display: 'grid', placeItems: 'center', padding: '0 12px', border: '1px solid var(--border)', borderRight: 'none', borderRadius: 'var(--r-sm) 0 0 var(--r-sm)', background: 'var(--bg)', fontSize: 13, fontWeight: 600, color: 'var(--text-2)' }}>{code}</span>
        <input
          type="tel"
          inputMode="numeric"
          value={value}
          placeholder={placeholder}
          onChange={(e) => onChange(e.target.value.replace(/\D/g, '').slice(0, digits))}
          style={{ flex: 1, minWidth: 0, borderTopLeftRadius: 0, borderBottomLeftRadius: 0 }}
        />
      </div>
      <span className="hint">{digits}-digit number without the country code</span>
    </>
  );
}

export function Phone({ def, value, onChange }: { def: LocationDef; value: string; onChange: (v: string) => void }) {
  return <PhoneInput key={def.id} code={def.phoneCode} digits={def.phoneDigits} placeholder={def.phoneExample ?? '0'.repeat(def.phoneDigits)} value={value} onChange={onChange} />;
}

export const ADDRESS: Record<LocationDef['template'], string> = {
  uae: 'Flat / Villa Number:\nBuilding Name:\nArea / Community:\nEmirate:\nPO Box:',
  india: 'House / Flat Number:\nBuilding / House Name:\nStreet / Locality:\nDistrict / City:\nState:\nPIN Code:',
};

/** Documents that can carry typed details next to the upload: the name and number printed on the paper. */
export const DOC_TEXT: Record<string, { label: string; placeholder: string }> = {
  'Passport Copy': { label: 'Passport details', placeholder: 'Passport number and the name as printed' },
  'Aadhaar Card': { label: 'Aadhaar details', placeholder: 'Aadhaar number and the name as printed' },
  'Highest Educational Certificate': { label: 'Certificate details', placeholder: 'Qualification, institution and year' },
  'Attested Educational Certificate': { label: 'Certificate details', placeholder: 'Qualification, institution and year' },
};

export const EXPIRING_DOCS = ['Passport Copy', 'Residence Visa', 'Emirates ID', 'Labour Card', 'UAE Driving Licence', 'Medical Insurance E-Card', 'Insurance Document'];
export const REMINDER_DAYS = ['90', '60', '30', '7'];
export const REMINDER_TO = ['Employee', 'HR', 'Reporting manager'];

export function ChipToggle({ items, selected, onToggle, format = (x) => x }: { items: string[]; selected: Set<string>; onToggle: (v: string) => void; format?: (v: string) => string }) {
  return (
    <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 2 }}>
      {items.map((x) => (
        <button
          key={x}
          type="button"
          className="chip"
          onClick={() => onToggle(x)}
          style={selected.has(x) ? { background: 'var(--primary-50)', borderColor: 'var(--primary-100)', color: 'var(--primary)' } : undefined}
        >
          {format(x)}
        </button>
      ))}
    </div>
  );
}

export function AddNew({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button className="addnew" type="button" onClick={onClick}>
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2}>
        <path d="M12 5v14M5 12h14" />
      </svg>
      Add another {label}
    </button>
  );
}

/** A list of repeatable entries whose values live in the page, so they are saved with the record. */
export function Repeatable<T extends object>({ label, title, rows, onChange, blank, render }: { label: string; title: string; rows: T[]; onChange: (rows: T[]) => void; blank: () => T; render: (row: T, patch: (p: Partial<T>) => void, i: number) => React.ReactNode }) {
  const many = rows.length > 1;
  return (
    <>
      {rows.map((row, i) => (
        <div key={i} style={i > 0 ? { marginTop: 14, paddingTop: 12, borderTop: '1px dashed var(--border)' } : undefined}>
          {many && (
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 }}>
              <span style={{ fontSize: 12.5, fontWeight: 700, color: 'var(--muted)' }}>
                {title} #{i + 1}
              </span>
              <button type="button" className="rep-del" title={`Delete ${title.toLowerCase()} #${i + 1}`} aria-label={`Delete ${title.toLowerCase()} #${i + 1}`} onClick={() => onChange(rows.filter((_, j) => j !== i))}>
                <XIcon /> Delete
              </button>
            </div>
          )}
          {render(row, (p) => onChange(rows.map((r, j) => (j === i ? { ...r, ...p } : r))), i)}
        </div>
      ))}
      <AddNew label={label} onClick={() => onChange([...rows, blank()])} />
    </>
  );
}

export const initialsOf = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .map((w) => w[0])
    .slice(0, 2)
    .join('')
    .toUpperCase();

export const anyFilled = (r: object, ignore: string[] = []) => Object.entries(r).some(([k, x]) => !ignore.includes(k) && String(x).trim() !== '');
