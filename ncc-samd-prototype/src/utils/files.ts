/**
 * Browser-side helpers for the "upload locally" features (visit photos / videos, call recordings).
 * Nothing is sent anywhere. Small files are kept in LocalStorage as data: URLs; larger ones are saved as file details only,
 * because LocalStorage holds only a few MB in total.
 */
import type { Attachment } from '../types';

export interface AttachmentDraft {
  fileName: string;
  mimeType: string;
  sizeKb: number;
  kind: Attachment['kind'];
  dataUrl?: string;
  contentStored: boolean;
  note?: string;
}

/** Raw files above this size are never read (keeps the UI responsive). */
export const MAX_ACCEPTED_MB = 50;
/** Largest non-image file whose content is kept in LocalStorage. */
export const MAX_STORED_KB = 300;
/** Longest image edge after the automatic downscale. */
const IMAGE_EDGE = 960;
/** Largest data URL kept for an image (characters). */
const MAX_IMAGE_CHARS = 380_000;

export function kindOf(mime: string): Attachment['kind'] {
  if (mime.startsWith('image/')) return 'image';
  if (mime.startsWith('video/')) return 'video';
  if (mime.startsWith('audio/')) return 'audio';
  return 'other';
}

export const formatSize = (kb: number) => (kb >= 1024 ? `${(kb / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(kb))} KB`);

function readAsDataUrl(file: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result));
    r.onerror = () => reject(new Error('The file could not be read.'));
    r.readAsDataURL(file);
  });
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('The image could not be decoded.'));
    img.src = src;
  });
}

async function downscale(file: File): Promise<string | undefined> {
  const src = await readAsDataUrl(file);
  const img = await loadImage(src);
  for (const [edge, quality] of [[IMAGE_EDGE, 0.72], [720, 0.6], [480, 0.5]] as const) {
    const scale = Math.min(1, edge / Math.max(img.width, img.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(img.width * scale));
    canvas.height = Math.max(1, Math.round(img.height * scale));
    const ctx = canvas.getContext('2d');
    if (!ctx) return undefined;
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    const out = canvas.toDataURL('image/jpeg', quality);
    if (out.length <= MAX_IMAGE_CHARS) return out;
  }
  return undefined;
}

/**
 * Turn a chosen file into an attachment draft. `accept` is a list of allowed kinds (e.g. ['image', 'video']).
 * Throws an Error with a user-readable message when the file type or size is not acceptable.
 */
export function isPdfFile(file: { name?: string; type?: string; fileName?: string; mimeType?: string }): boolean {
  const name = (file.fileName ?? file.name ?? '').toLowerCase();
  const mime = (file.mimeType ?? file.type ?? '').toLowerCase();
  return mime === 'application/pdf' || name.endsWith('.pdf');
}

export async function readFileAsDraft(file: File, accept: Attachment['kind'][], opts?: { pdfOnly?: boolean }): Promise<AttachmentDraft> {
  const mime = file.type || (file.name.toLowerCase().endsWith('.pdf') ? 'application/pdf' : 'application/octet-stream');
  const kind = kindOf(mime);
  if (opts?.pdfOnly) {
    if (!isPdfFile(file) && mime !== 'application/pdf') throw new Error(`"${file.name}" must be a PDF file.`);
  } else if (!accept.includes(kind)) {
    throw new Error(`"${file.name}" is not a supported file type. Allowed: ${accept.join(' / ')}.`);
  }
  if (file.size > MAX_ACCEPTED_MB * 1024 * 1024) throw new Error(`"${file.name}" is larger than ${MAX_ACCEPTED_MB} MB.`);
  const base = { fileName: file.name, mimeType: mime === 'application/octet-stream' && file.name.toLowerCase().endsWith('.pdf') ? 'application/pdf' : mime, sizeKb: Math.max(1, Math.round(file.size / 1024)), kind: opts?.pdfOnly ? 'other' as const : kind };

  if (kind === 'image') {
    try {
      const url = await downscale(file);
      if (url) return { ...base, dataUrl: url, contentStored: true, note: 'Image resized and stored locally.' };
    } catch {
      /* fall through to details only */
    }
    return { ...base, contentStored: false, note: 'Image could not be stored in LocalStorage – file details only.' };
  }
  if (file.size <= MAX_STORED_KB * 1024) {
    return { ...base, dataUrl: await readAsDataUrl(file), contentStored: true, note: 'Stored locally.' };
  }
  return { ...base, contentStored: false, note: `Larger than ${MAX_STORED_KB} KB – LocalStorage keeps the file details only (this app does not upload files anywhere).` };
}
