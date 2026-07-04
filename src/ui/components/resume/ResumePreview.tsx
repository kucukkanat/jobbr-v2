import { deriveContent, renderText } from '@/lib/resume/render';
import type { ResumeDocument } from '@/lib/domain/types';

/** Read-only ATS-safe plain-text preview of a résumé document. */
export function ResumePreview({ doc }: { doc: ResumeDocument }) {
  return (
    <pre
      class="card"
      style={{ whiteSpace: 'pre-wrap', fontFamily: 'var(--font-sans)', fontSize: 'var(--fs-sm)', lineHeight: 1.6, margin: 0 }}
      data-testid="resume-preview"
    >
      {renderText(deriveContent(doc))}
    </pre>
  );
}
