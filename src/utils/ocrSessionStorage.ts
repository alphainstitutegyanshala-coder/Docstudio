import type { OcrAlign, OcrExportFormat, OcrFigure, OcrFontId, OcrLanguage } from './ocrStudio';
import type {
  PdfMargin,
  PdfPageSize,
  ScanCornerPoints,
  ScanDocMode,
  ScanEnhancePreset,
  ScanFilterSettings,
  ScanPageRotation,
  ScanPageSide,
} from './scanEnhancer';

export interface StoredOcrPage {
  id: string;
  name: string;
  mimeType: string;
  width: number;
  height: number;
  size: number;
  blob?: Blob;
  dataUrl?: string;
  corners?: ScanCornerPoints;
  rotation?: ScanPageRotation;
  side?: ScanPageSide;
}

export interface StoredOcrSession {
  version: 1;
  savedAt: number;
  pages: StoredOcrPage[];
  activePageId: string | null;
  mode: 'scan' | 'ocr';
  docMode?: ScanDocMode;
  scanPreset: ScanEnhancePreset;
  filterSettings?: ScanFilterSettings;
  pdfPageSize?: PdfPageSize;
  pdfMargin?: PdfMargin;
  language: OcrLanguage;
  text: string;
  figures: OcrFigure[];
  fontFamily: OcrFontId;
  fontSizePt: number;
  lineSpacing: number;
  textColor: string;
  align: OcrAlign;
  fileName: string;
  exportFormat: OcrExportFormat;
}

const DB_NAME = 'docstudio-ocr-session';
const DB_VERSION = 1;
const STORE_NAME = 'state';
const SESSION_KEY = 'active';
const LS_FALLBACK_KEY = 'docstudio-ocr-session-fallback-v1';

function openSessionDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('Failed to open IndexedDB'));
  });
}

function saveToLocalStorageFallback(session: StoredOcrSession): void {
  try {
    // Store text/figures/settings metadata safely without overflowing ~5MB quota
    const compact: StoredOcrSession = {
      ...session,
      pages: session.pages.map((p) => ({
        id: p.id,
        name: p.name,
        mimeType: p.mimeType,
        width: p.width,
        height: p.height,
        size: p.size,
        dataUrl: p.dataUrl && p.dataUrl.length < 250_000 ? p.dataUrl : undefined,
      })),
      figures: session.figures.filter(
        (f) => f.cleanDataUrl.length + f.origDataUrl.length < 400_000
      ),
    };
    localStorage.setItem(LS_FALLBACK_KEY, JSON.stringify(compact));
  } catch {
    // Ignore storage quota errors silently
  }
}

export async function saveOcrSession(session: StoredOcrSession): Promise<void> {
  try {
    const db = await openSessionDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      store.put(session, SESSION_KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error('IndexedDB write failed'));
      tx.onabort = () => reject(tx.error ?? new Error('IndexedDB write aborted'));
    });
    db.close();
  } catch {
    saveToLocalStorageFallback(session);
  }
}

export async function loadOcrSession(): Promise<StoredOcrSession | null> {
  try {
    const db = await openSessionDb();
    const record = await new Promise<StoredOcrSession | undefined>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.get(SESSION_KEY);
      req.onsuccess = () => resolve(req.result as StoredOcrSession | undefined);
      req.onerror = () => reject(req.error ?? new Error('IndexedDB read failed'));
    });
    db.close();
    if (record && record.version === 1) {
      return record;
    }
  } catch {
    // Fall through to localStorage fallback
  }

  try {
    const raw = localStorage.getItem(LS_FALLBACK_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as StoredOcrSession;
    return parsed?.version === 1 ? parsed : null;
  } catch {
    return null;
  }
}

export async function clearOcrSession(): Promise<void> {
  try {
    const db = await openSessionDb();
    await new Promise<void>((resolve) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).delete(SESSION_KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
    db.close();
  } catch {
    // Ignore
  }
  try {
    localStorage.removeItem(LS_FALLBACK_KEY);
  } catch {
    // Ignore
  }
}
