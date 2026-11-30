'use client';

export type ExpectedReportType = 'pdf' | 'excel';

export interface SafeDownloadOptions {
  url: string;
  key?: string;
  fallbackFilename: string;
  expectedType: ExpectedReportType;
  lang?: 'rw' | 'en';
  invalidContentMessage?: string;
  genericErrorMessage?: string;
  onStart?: () => void;
  onSuccess?: (filename: string) => void;
  onError?: (message: string) => void;
  onFinally?: () => void;
}

export interface SafeDownloadResult {
  ok: boolean;
  duplicate?: boolean;
  filename?: string;
  error?: string;
}

const activeDownloadKeys = new Set<string>();
const issuedDownloadCounts = new Map<string, number>();

function pad2(value: number): string {
  return String(value).padStart(2, '0');
}

export function buildTimestampSuffix(date = new Date()): string {
  return [
    date.getFullYear(),
    pad2(date.getMonth() + 1),
    pad2(date.getDate()),
  ].join('') + '-' + [
    pad2(date.getHours()),
    pad2(date.getMinutes()),
    pad2(date.getSeconds()),
  ].join('') + String(date.getMilliseconds()).padStart(3, '0');
}

export function extractFilenameFromDisposition(disposition: string | null, fallbackFilename: string): string {
  if (!disposition) return fallbackFilename;
  const utf8Match = /filename\*\s*=\s*UTF-8''([^;]+)/i.exec(disposition);
  if (utf8Match?.[1]) {
    try {
      const decoded = decodeURIComponent(utf8Match[1].trim().replace(/^["']|["']$/g, ''));
      if (decoded) return decoded;
    } catch {
      // ignore malformed URI sequence
    }
  }
  const basicMatch = /filename\s*=\s*"?([^";]+)"?/i.exec(disposition);
  if (basicMatch?.[1]?.trim()) {
    return basicMatch[1].trim();
  }
  return fallbackFilename;
}

export function buildUniqueDownloadFilename(rawFilename: string, expectedType: ExpectedReportType, date = new Date()): string {
  const sanitized = (rawFilename || '')
    .replace(/[\\/:*?"<>|]+/g, '_')
    .replace(/\s+/g, '-')
    .trim();

  const defaultExt = expectedType === 'pdf' ? '.pdf' : '.xlsx';
  const extMatch = /\.([a-z0-9]+)$/i.exec(sanitized);
  const ext = extMatch ? `.${extMatch[1].toLowerCase()}` : defaultExt;
  const rawBase = (extMatch ? sanitized.slice(0, extMatch.index) : sanitized) || `report-${expectedType}`;
  const timestamp = buildTimestampSuffix(date);
  const candidateBase = `${rawBase}-${timestamp}`;
  const seenCount = (issuedDownloadCounts.get(candidateBase) || 0) + 1;
  issuedDownloadCounts.set(candidateBase, seenCount);

  return seenCount === 1 ? `${candidateBase}${ext}` : `${candidateBase}-${seenCount}${ext}`;
}

export function resetDownloadTrackingForTests(): void {
  activeDownloadKeys.clear();
  issuedDownloadCounts.clear();
}

export async function downloadReportFile(options: SafeDownloadOptions): Promise<SafeDownloadResult> {
  const {
    url,
    key = url,
    fallbackFilename,
    expectedType,
    lang = 'rw',
    invalidContentMessage,
    genericErrorMessage,
    onStart,
    onSuccess,
    onError,
    onFinally,
  } = options;

  if (activeDownloadKeys.has(key)) {
    return { ok: false, duplicate: true };
  }

  activeDownloadKeys.add(key);
  onStart?.();

  const defaultError = genericErrorMessage || (
    lang === 'en'
      ? 'Could not generate document. Please try again.'
      : 'Dosiye ntiyashoboye gukorwa. Ongera ugerageze.'
  );
  const defaultInvalid = invalidContentMessage || (
    lang === 'en'
      ? 'The downloaded file format was invalid.'
      : 'Ubwoko bwa dosiye bwasohotse ntibwemewe.'
  );

  try {
    const response = await fetch(url, {
      credentials: 'include',
      cache: 'no-store',
    });

    if (!response.ok) {
      const body = await response.json().catch(() => null);
      throw new Error(body?.message || defaultError);
    }

    const contentType = (response.headers.get('content-type') || '').toLowerCase();
    if (expectedType === 'pdf' && !contentType.includes('application/pdf')) {
      throw new Error(defaultInvalid);
    }
    if (
      expectedType === 'excel'
      && !contentType.includes('spreadsheetml')
      && !contentType.includes('ms-excel')
      && !contentType.includes('octet-stream')
    ) {
      throw new Error(defaultInvalid);
    }

    const blob = await response.blob();
    const head = new Uint8Array(await blob.slice(0, 5).arrayBuffer());

    if (expectedType === 'pdf') {
      if (head.length !== 5 || String.fromCharCode(...head) !== '%PDF-') {
        throw new Error(defaultInvalid);
      }
    } else if (blob.size < 4 || head[0] !== 0x50 || head[1] !== 0x4b) {
      throw new Error(defaultInvalid);
    }

    const baseFilename = extractFilenameFromDisposition(
      response.headers.get('content-disposition'),
      fallbackFilename,
    );
    const uniqueFilename = buildUniqueDownloadFilename(baseFilename, expectedType);

    const objectUrl = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = objectUrl;
    link.download = uniqueFilename;
    link.rel = 'noopener';
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(objectUrl), 5000);

    onSuccess?.(uniqueFilename);
    return { ok: true, filename: uniqueFilename };
  } catch (reason) {
    const message = reason instanceof Error && !(reason instanceof TypeError) && reason.message
      ? reason.message
      : defaultError;
    onError?.(message);
    return { ok: false, error: message };
  } finally {
    activeDownloadKeys.delete(key);
    onFinally?.();
  }
}
