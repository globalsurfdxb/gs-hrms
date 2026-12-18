'use client';

import { Caveat, Dancing_Script, Great_Vibes } from 'next/font/google';
import { useEffect, useRef, useState } from 'react';
import { SignaturePad } from '@/components/hiring/SignaturePad';
import type { SignatureMethod } from '@/lib/hiringTypes';

/* The candidate's signature on the offer page (BR-HIR-014): drawn on the pad, their name typed in a script style, or
   an uploaded picture of their signature. Each becomes a PNG made here in the browser — the uploaded file itself is
   never sent — and the server checks that PNG the same way whichever it was (at most 150 kB and 2000 × 2000 px). */

export interface Signature {
  /** A PNG data URL. */
  png: string;
  method: SignatureMethod;
}

const dancing = Dancing_Script({ subsets: ['latin', 'latin-ext'], display: 'swap', preload: false });
const vibes = Great_Vibes({ weight: '400', subsets: ['latin', 'latin-ext'], display: 'swap', preload: false });
const caveat = Caveat({ subsets: ['latin', 'latin-ext'], display: 'swap', preload: false });
const STYLES = [dancing, vibes, caveat];

const TABS: { id: SignatureMethod; label: string }[] = [
  { id: 'DRAWN', label: 'Draw' },
  { id: 'TYPED', label: 'Type' },
  { id: 'UPLOADED', label: 'Upload' },
];

/** The signature box, as the pad. */
const W = 640;
const H = 200;
const INK = '#111827';
/** The server keeps at most 150 kB (backend MAX_SIGNATURE_BYTES). */
const MAX_PNG_BYTES = 150_000;
const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;
const UPLOAD_TYPES = ['image/png', 'image/jpeg'];

/** A problem with the chosen picture, worded for the candidate. */
class UploadProblem extends Error {}

const pngBytes = (dataUrl: string) => Math.ceil(((dataUrl.length - dataUrl.indexOf(',') - 1) * 3) / 4);

/** The typed name in the chosen script style, as large as fits the box. */
async function typedPng(text: string, family: string): Promise<string> {
  try {
    await document.fonts.load(`64px ${family}`, text);
  } catch {
    // The fallback font is used.
  }
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';
  let size = 76;
  const fits = () => {
    ctx.font = `${size}px ${family}`;
    return ctx.measureText(text).width <= W - 48;
  };
  while (!fits() && size > 18) size -= 2;
  ctx.fillStyle = INK;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, W / 2, H / 2, W - 48);
  return canvas.toDataURL('image/png');
}

/** An uploaded PNG or JPG → the signature as a PNG: the light background made transparent, cropped to the ink and
    fitted into the box, small enough for the server. */
async function uploadedPng(file: File): Promise<string> {
  if (!UPLOAD_TYPES.includes(file.type)) throw new UploadProblem('Choose a PNG or JPG image.');
  if (file.size > MAX_UPLOAD_BYTES) throw new UploadProblem('That image is larger than 10 MB. Choose a smaller one.');
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    try {
      await img.decode();
    } catch {
      throw new UploadProblem('That image could not be read. Try another PNG or JPG.');
    }
    return inkOnly(img);
  } finally {
    URL.revokeObjectURL(url);
  }
}

function inkOnly(img: HTMLImageElement): string {
  const k = Math.min(1, 1600 / Math.max(img.naturalWidth, img.naturalHeight));
  const w = Math.max(1, Math.round(img.naturalWidth * k));
  const h = Math.max(1, Math.round(img.naturalHeight * k));
  const work = document.createElement('canvas');
  work.width = w;
  work.height = h;
  const ctx = work.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new UploadProblem('That image could not be read. Try another PNG or JPG.');
  ctx.drawImage(img, 0, 0, w, h);
  const data = ctx.getImageData(0, 0, w, h);
  const px = data.data;
  const lum = (i: number) => 0.299 * px[i] + 0.587 * px[i + 1] + 0.114 * px[i + 2];

  // Where the ink ends: a picture already cut out (mostly transparent) keeps all but near-white; a photo or scan
  // takes the paper's brightness (most of the picture) and keeps only what is clearly darker.
  let clear = 0;
  let opaque = 0;
  const hist = new Uint32Array(256);
  for (let i = 0; i < px.length; i += 4) {
    if (px[i + 3] < 40) clear++;
    else {
      hist[Math.round(lum(i))]++;
      opaque++;
    }
  }
  let cut = 230;
  if (clear < (w * h) / 5) {
    let seen = 0;
    let paper = 255;
    for (let v = 0; v < 256; v++) {
      seen += hist[v];
      if (seen >= opaque * 0.6) {
        paper = v;
        break;
      }
    }
    cut = Math.min(230, paper - 40);
  }

  let minX = w;
  let minY = h;
  let maxX = -1;
  let maxY = -1;
  let ink = 0;
  for (let p = 0, i = 0; i < px.length; p++, i += 4) {
    // A soft edge around the cut keeps the strokes smooth.
    const a = px[i + 3] < 40 ? 0 : Math.max(0, Math.min(1, (cut + 15 - lum(i)) / 30));
    px[i + 3] = Math.round(a * px[i + 3]);
    if (a > 0.5) {
      ink++;
      const x = p % w;
      const y = (p - x) / w;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
  }
  if (cut < 30 || ink < 60 || maxX - minX < 20) {
    throw new UploadProblem(
      'We could not find a signature in that image. Use a clear photo or scan of a dark signature on light paper.',
    );
  }
  ctx.putImageData(data, 0, 0);

  const pad = 8;
  const sx = Math.max(0, minX - pad);
  const sy = Math.max(0, minY - pad);
  const sw = Math.min(w, maxX + pad + 1) - sx;
  const sh = Math.min(h, maxY + pad + 1) - sy;
  for (let box = 1; box > 0.2; box *= 0.75) {
    const s = Math.min((W * box) / sw, (H * box) / sh, 2);
    const out = document.createElement('canvas');
    out.width = Math.max(1, Math.round(sw * s));
    out.height = Math.max(1, Math.round(sh * s));
    out.getContext('2d')?.drawImage(work, sx, sy, sw, sh, 0, 0, out.width, out.height);
    const png = out.toDataURL('image/png');
    if (pngBytes(png) <= MAX_PNG_BYTES) return png;
  }
  throw new UploadProblem('That image has too much detail to use. Try a plainer photo or scan of your signature.');
}

/** Draw, Type or Upload. Reports the chosen tab's signature, or null while it has none. `onChange` should keep its
    identity between renders (a state setter). The typed signature uses `name`, the full name typed on the form. */
export function SignatureInput({ name, onChange }: { name: string; onChange: (signature: Signature | null) => void }) {
  const [tab, setTab] = useState<SignatureMethod>('DRAWN');
  const [drawn, setDrawn] = useState('');
  const [typed, setTyped] = useState('');
  const [uploaded, setUploaded] = useState('');
  const [style, setStyle] = useState(0);
  const [reading, setReading] = useState(false);
  const [uploadError, setUploadError] = useState('');
  const file = useRef<HTMLInputElement>(null);
  const text = name.replace(/\s+/g, ' ').trim();
  const family = STYLES[style].style.fontFamily;

  // The typed signature follows the name and the chosen style.
  useEffect(() => {
    if (tab !== 'TYPED') return;
    let live = true;
    void (async () => {
      const png = text ? await typedPng(text, family) : '';
      if (live) setTyped(png);
    })();
    return () => {
      live = false;
    };
  }, [tab, text, family]);

  const current = tab === 'DRAWN' ? drawn : tab === 'TYPED' ? typed : uploaded;
  useEffect(() => {
    onChange(current ? { png: current, method: tab } : null);
  }, [current, tab, onChange]);

  const choose = async (f: File | undefined) => {
    if (!f) return;
    setUploadError('');
    setReading(true);
    try {
      setUploaded(await uploadedPng(f));
    } catch (e) {
      setUploaded('');
      setUploadError(e instanceof UploadProblem ? e.message : 'That image could not be used. Try another PNG or JPG.');
    } finally {
      setReading(false);
      if (file.current) file.current.value = '';
    }
  };

  return (
    <div className="sig">
      <div className="sig-tabs" role="tablist" aria-label="How you sign">
        {TABS.map((t) => (
          <button
            key={t.id}
            type="button"
            role="tab"
            aria-selected={tab === t.id}
            className={tab === t.id ? 'on' : ''}
            onClick={() => setTab(t.id)}
          >
            {t.label}
          </button>
        ))}
      </div>

      {/* The pad stays mounted while hidden, so a drawing survives a look at the other tabs. */}
      <div role="tabpanel" aria-label="Draw your signature" hidden={tab !== 'DRAWN'}>
        <SignaturePad onChange={setDrawn} />
      </div>

      <div role="tabpanel" aria-label="Type your signature" hidden={tab !== 'TYPED'}>
        <div className="sig-type">
          <div className="sig-box sig-img">
            {text && typed ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={typed} alt={`Your typed signature: ${text}`} />
            ) : (
              <span className="sig-empty">Type your full name above to see your signature.</span>
            )}
          </div>
          <div className="sig-styles" role="radiogroup" aria-label="Signature style">
            {STYLES.map((f, i) => (
              <button
                key={i}
                type="button"
                role="radio"
                aria-checked={style === i}
                className={`${f.className}${style === i ? ' on' : ''}`}
                onClick={() => setStyle(i)}
              >
                {text || 'Your name'}
              </button>
            ))}
          </div>
          <div className="sig-foot">
            <span>By choosing this signature you agree it is your legal signature on this offer.</span>
          </div>
        </div>
      </div>

      <div role="tabpanel" aria-label="Upload your signature" hidden={tab !== 'UPLOADED'}>
        <div className="sig-type">
          <button
            type="button"
            className="sig-box sig-img sig-drop"
            onClick={() => file.current?.click()}
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => {
              e.preventDefault();
              void choose(e.dataTransfer.files[0]);
            }}
            disabled={reading}
            aria-label={uploaded ? 'Choose another picture of your signature' : 'Choose a picture of your signature'}
          >
            {reading ? (
              <span className="sig-empty">Preparing your signature…</span>
            ) : uploaded ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={uploaded} alt="Your uploaded signature" />
            ) : (
              <span className="sig-drop-text">
                <b>Choose a picture of your signature</b>
                <small>PNG or JPG, up to 10 MB, or drop it here</small>
              </span>
            )}
          </button>
          <input
            ref={file}
            type="file"
            accept="image/png,image/jpeg"
            hidden
            onChange={(e) => void choose(e.target.files?.[0])}
          />
          {uploadError && (
            <div className="of-err" role="alert">
              {uploadError}
            </div>
          )}
          <div className="sig-foot">
            <span>
              Sign on plain white paper and take a clear photo or scan; the light background is removed. By using it you
              agree it is your legal signature on this offer.
            </span>
            {uploaded && (
              <button
                type="button"
                className="lnk"
                onClick={() => {
                  setUploaded('');
                  setUploadError('');
                }}
              >
                Remove
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
