/**
 * Programmatic text extraction from uploaded résumé files (PRD §10 onboarding):
 * PDF via pdf.js, DOCX via mammoth, legacy DOC via a best-effort fallback.
 * The extracted text is then sent to the AI (profileExtract) to build a profile.
 *
 * Runs in a page context (options / side panel) where File + Workers exist.
 * Heavy parsers are dynamically imported so they only load when a file is
 * actually picked (keeps the popup/side-panel bundles light).
 */

export type SupportedExt = 'pdf' | 'docx' | 'doc';

export const ACCEPT = '.pdf,.docx,.doc,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document';

export interface ExtractResult {
  text: string;
  kind: SupportedExt | 'unknown';
  /** Set when extraction was lossy/limited (legacy .doc). */
  warning?: string;
}

export function extKind(file: File): SupportedExt | 'unknown' {
  const n = file.name.toLowerCase();
  if (n.endsWith('.pdf') || file.type === 'application/pdf') return 'pdf';
  if (n.endsWith('.docx')) return 'docx';
  if (n.endsWith('.doc')) return 'doc';
  return 'unknown';
}

export async function extractFileText(file: File): Promise<ExtractResult> {
  const kind = extKind(file);
  switch (kind) {
    case 'pdf':
      return { text: await extractPdf(file), kind };
    case 'docx':
      return { text: await extractDocx(file), kind };
    case 'doc':
      return {
        text: await extractDocBestEffort(file),
        kind,
        warning: 'Legacy .doc support is limited — for best results, upload a PDF or DOCX.',
      };
    default:
      return { text: (await file.text()).trim(), kind: 'unknown' };
  }
}

async function extractPdf(file: File): Promise<string> {
  const pdfjs = await import('pdfjs-dist');
  // Bundled worker asset URL (same-origin → allowed by the extension CSP).
  const workerUrl = (await import('pdfjs-dist/build/pdf.worker.min.mjs?url')).default;
  pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;

  const data = new Uint8Array(await file.arrayBuffer());
  const pdf = await pdfjs.getDocument({ data }).promise;
  const pages: string[] = [];
  for (let i = 1; i <= pdf.numPages; i++) {
    const page = await pdf.getPage(i);
    const content = await page.getTextContent();
    // pdf.js emits text as positioned runs with an `hasEOL` flag at line ends;
    // break on it so résumé lines/bullets survive instead of collapsing into a
    // single run-on paragraph per page.
    const lines: string[] = [];
    let parts: string[] = [];
    for (const it of content.items) {
      if (!('str' in it)) continue;
      parts.push(it.str);
      if (it.hasEOL) {
        lines.push(parts.join(' '));
        parts = [];
      }
    }
    if (parts.length) lines.push(parts.join(' '));
    pages.push(lines.join('\n'));
  }
  await pdf.destroy();
  return pages
    .join('\n')
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

async function extractDocx(file: File): Promise<string> {
  const mammoth = await import('mammoth/mammoth.browser');
  const { value } = await mammoth.extractRawText({ arrayBuffer: await file.arrayBuffer() });
  return value.trim();
}

/**
 * Legacy binary .doc (OLE compound) has no good browser parser. Best-effort:
 * pull printable runs from both latin1 and UTF-16LE encodings and keep whichever
 * yields more readable text. Lossy by nature — the UI warns the user.
 */
async function extractDocBestEffort(file: File): Promise<string> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  const latin = printableRuns(bytes, 1);
  const utf16 = printableRuns(bytes, 2);
  const best = utf16.length > latin.length ? utf16 : latin;
  return best.replace(/\s+/g, ' ').trim();
}

function printableRuns(bytes: Uint8Array, step: 1 | 2): string {
  let out = '';
  let run = '';
  for (let i = 0; i < bytes.length; i += step) {
    const code = step === 2 ? (bytes[i] ?? 0) | ((bytes[i + 1] ?? 0) << 8) : (bytes[i] ?? 0);
    const printable = (code >= 32 && code < 127) || code === 9 || code === 10 || code === 13;
    if (printable) run += String.fromCharCode(code);
    else {
      if (run.trim().length >= 4) out += run + ' ';
      run = '';
    }
  }
  if (run.trim().length >= 4) out += run;
  return out;
}
