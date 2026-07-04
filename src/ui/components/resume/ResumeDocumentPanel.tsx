import type { ComponentChildren } from 'preact';
import { Button } from '@/ui/components/primitives';
import { IconPencil, IconEye } from '@/ui/components/Icon';
import { ResumeEditor } from './ResumeEditor';
import { ResumePreview } from './ResumePreview';
import { ResumeExportBar } from './ResumeExportBar';
import type { ResumeDocument } from '@/lib/domain/types';

/**
 * The full view⇄edit résumé surface: a controlled toggle between the read-only
 * preview and the structured editor, with a shared export bar. `leftActions` /
 * `rightActions` let callers inject context-specific controls (Tailor, Save,
 * Rename, …) around the standard chrome.
 */
export function ResumeDocumentPanel({
  value,
  editing,
  onEditingChange,
  onChange,
  fileBase,
  title,
  leftActions,
  rightActions,
}: {
  value: ResumeDocument;
  editing: boolean;
  onEditingChange: (editing: boolean) => void;
  onChange: (d: ResumeDocument) => void;
  fileBase: string;
  title?: string;
  leftActions?: ComponentChildren;
  rightActions?: ComponentChildren;
}) {
  return (
    <div data-testid="resume-document-panel">
      <div class="spread wrap" style={{ marginBottom: 16, gap: 10 }} data-testid="resume-document-panel-toolbar">
        <div class="row" style={{ gap: 8, flexWrap: 'wrap' }} data-testid="resume-document-panel-left-actions">
          {leftActions}
        </div>
        <div class="row" style={{ gap: 6 }} data-testid="resume-document-panel-right-actions">
          <ResumeExportBar doc={value} fileBase={fileBase} />
          {editing ? (
            <Button size="sm" variant="ghost" onClick={() => onEditingChange(false)} data-testid="resume-document-panel-preview">
              <IconEye size={14} /> Preview
            </Button>
          ) : (
            <Button size="sm" variant="ghost" onClick={() => onEditingChange(true)} data-testid="resume-document-panel-edit">
              <IconPencil size={14} /> Edit
            </Button>
          )}
          {rightActions}
        </div>
      </div>
      {title && (
        <h4 style={{ marginBottom: 10 }} data-testid="resume-document-panel-title">
          {title}
        </h4>
      )}
      <div data-testid="resume-document-panel-body">
        {editing ? <ResumeEditor value={value} onChange={onChange} /> : <ResumePreview doc={value} />}
      </div>
    </div>
  );
}
