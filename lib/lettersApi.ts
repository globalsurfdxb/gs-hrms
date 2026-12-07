import { api } from '@/lib/api';

/* Offer letter templates and letter settings from the backend (/api/hiring/letter-templates, /letter-settings).
   Offers permission and full hiring access, as the server checks. Templates are HTML with {{fields}}; the server
   sanitises what is saved or uploaded, converts .docx, and fills a preview with sample values. */

export interface PersonRef {
  id: string;
  employeeCode: string;
  name: string;
}

export type LetterSource = 'COMPANY' | 'LOCATION' | 'BUILT_IN';
export type LetterVersionSource = 'UPLOAD' | 'EDITED' | 'RESET';

export const SOURCE_LABEL: Record<LetterSource, string> = {
  COMPANY: 'The company’s own letter',
  LOCATION: 'The location’s letter',
  BUILT_IN: 'The built-in letter',
};

export const VERSION_LABEL: Record<LetterVersionSource, string> = { UPLOAD: 'Uploaded', EDITED: 'Edited', RESET: 'Back to built-in' };

export interface LetterSettings {
  locationId: string;
  /** Each company of the location keeps its own letter. */
  perCompany: boolean;
  signatoryName: string;
  signatoryTitle: string;
  legalEntity: string;
  footer: string;
  /** false: never saved, these are the defaults. */
  saved: boolean;
  updatedAt: string | null;
  updatedBy: PersonRef | null;
}

export interface LetterVersion {
  id: string;
  version: number;
  source: LetterVersionSource;
  fileName: string | null;
  createdBy: PersonRef;
  createdAt: string;
}

export interface LetterSlot {
  locationId: string;
  /** null: the location's own template. */
  company: { id: string; name: string } | null;
  /** A saved template (not the built-in letter) is in this slot. */
  custom: boolean;
  latest: LetterVersion | null;
  /** Which template a letter from this slot uses now. */
  usedSource: LetterSource;
}

export interface LetterLocation {
  id: string;
  name: string;
  country: 'UAE' | 'INDIA';
  settings: LetterSettings;
  /** The location slot first, then one per company. */
  slots: LetterSlot[];
}

export interface LetterField {
  key: string;
  label: string;
  /** Inserts a table or list. */
  html: boolean;
}

export interface LetterOverview {
  locations: LetterLocation[];
  fields: LetterField[];
}

export interface LetterTemplate {
  locationId: string;
  company: { id: string; name: string } | null;
  source: LetterSource;
  /** The template in use for this slot (sanitised), with {{fields}}. */
  html: string;
  /** Fields the system cannot fill: they block sending. */
  unknownFields: string[];
  /** Conversion notes after an upload. */
  notes: string[];
  /** Newest first. */
  history: LetterVersion[];
}

export interface LetterPreview {
  /** A complete HTML page (letterhead, body, footer) filled in with sample values. */
  html: string;
  missing: string[];
}

export interface SaveLetterSettingsBody {
  perCompany: boolean;
  signatoryName: string;
  signatoryTitle: string;
  legalEntity: string;
  footer: string;
  updatedAt?: string;
}

/** A slot: a location, and a company when the location keeps letters per company. */
export interface SlotRef {
  locationId: string;
  companyId?: string;
}

export const lettersApi = {
  overview: () => api<LetterOverview>('GET', '/hiring/letter-templates'),
  current: (s: SlotRef) => api<LetterTemplate>('GET', '/hiring/letter-templates/current', undefined, { locationId: s.locationId, companyId: s.companyId }),
  save: (s: SlotRef, html: string) => api<LetterTemplate>('PUT', '/hiring/letter-templates', { ...s, html }),
  /** Back to the built-in letter (409 letter_template.not_custom when the slot has none of its own). */
  reset: (s: SlotRef) => api<LetterTemplate>('DELETE', '/hiring/letter-templates', undefined, { locationId: s.locationId, companyId: s.companyId }),
  /** A .docx, HTML or text file up to 5 MB; the answer's `notes` say what the conversion changed. */
  upload: (s: SlotRef, file: File) => {
    const form = new FormData();
    form.append('locationId', s.locationId);
    if (s.companyId) form.append('companyId', s.companyId);
    form.append('file', file);
    return api<LetterTemplate>('POST', '/hiring/letter-templates/upload', form);
  },
  /** The slot's template in use, or unsaved `html`, filled in with sample values. */
  preview: (s: SlotRef, html?: string) => api<LetterPreview>('POST', '/hiring/letter-templates/preview', { ...s, ...(html === undefined ? {} : { html }), format: 'html' }),
  saveSettings: (locationId: string, body: SaveLetterSettingsBody) => api<LetterSettings>('PUT', `/hiring/letter-settings/${encodeURIComponent(locationId)}`, body),
};
