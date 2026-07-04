import { useState } from 'preact/hooks';
import { Button } from '@/ui/components/primitives';
import { useToast } from '@/ui/components/toast';
import { IconCopy, IconDownload } from '@/ui/components/Icon';
import { deriveContent, renderText, renderMarkdown } from '@/lib/resume/render';
import type { ResumeDocument } from '@/lib/domain/types';

/** Trigger a browser download for in-memory bytes/text. */
export function downloadBlob(filename: string, blob: Blob) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

/** Copy / .md / PDF export handlers for a résumé document — shared by the
 *  inline bar below and the Résumé tab's Export menu. */
export function useResumeExport(doc: ResumeDocument, fileBase: string) {
  const toast = useToast();
  const [exporting, setExporting] = useState(false);
  const content = deriveContent(doc);
  const base = (fileBase || 'resume').replace(/\s+/g, '-');

  const copyText = async () => {
    await navigator.clipboard.writeText(renderText(content));
    toast.success('Copied as plain text.');
  };
  const downloadMd = () => downloadBlob(`${base}.md`, new Blob([renderMarkdown(content)], { type: 'text/markdown' }));
  const exportPdf = async () => {
    setExporting(true);
    try {
      // Lazy-load pdf-lib (~365 kB) only when the user actually exports.
      const { renderResumePdf } = await import('@/lib/resume/pdf');
      const bytes = await renderResumePdf(content);
      // Copy into an ArrayBuffer-backed view so the Blob ctor accepts it (TS 5.7 typed-array generics).
      downloadBlob(`${base}.pdf`, new Blob([Uint8Array.from(bytes)], { type: 'application/pdf' }));
      toast.success('PDF downloaded.');
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'PDF export failed');
    } finally {
      setExporting(false);
    }
  };

  return { copyText, downloadMd, exportPdf, exporting };
}

/** Copy / .md / PDF export actions for a résumé document (shared everywhere). */
export function ResumeExportBar({ doc, fileBase }: { doc: ResumeDocument; fileBase: string }) {
  const { copyText, downloadMd, exportPdf, exporting } = useResumeExport(doc, fileBase);

  return (
    <div class="row" style={{ gap: 6 }} data-testid="resume-export-bar">
      <Button size="sm" variant="ghost" onClick={copyText} data-testid="resume-export-copy">
        <IconCopy size={14} /> Copy
      </Button>
      <Button size="sm" variant="ghost" onClick={downloadMd} data-testid="resume-export-markdown">
        <IconDownload size={14} /> .md
      </Button>
      <Button size="sm" variant="ghost" loading={exporting} onClick={exportPdf} data-testid="resume-export-pdf">
        <IconDownload size={14} /> PDF
      </Button>
    </div>
  );
}
