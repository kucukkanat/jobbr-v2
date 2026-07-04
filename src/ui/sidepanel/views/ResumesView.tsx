import { useEffect, useState } from 'preact/hooks';
import { Button, Badge, Field, EmptyState, ConfirmDialog, Modal, Skeleton } from '@/ui/components/primitives';
import { useToast } from '@/ui/components/toast';
import { IconPlus, IconTrash, IconCopy, IconDoc, IconUpload, IconUser, IconStar } from '@/ui/components/Icon';
import { useLiveQuery } from '@/ui/hooks/useLiveQuery';
import { resumeRepo } from '@/lib/storage/repos';
import { configStore } from '@/lib/storage/store';
import { emptyResumeDocument, uid } from '@/lib/domain/factories';
import { callWorker } from '@/lib/messaging/client';
import { ACCEPT } from '@/lib/files/extractText';
import { ViewHeader } from './shared';
import { ResumeDocumentPanel } from '@/ui/components/resume';
import type { ID, ResumeDocument, ResumeMaster } from '@/lib/domain/types';

/** The standalone Résumés manager: create/duplicate/delete named résumés and edit
 *  them with the same reusable component used across the extension. */
export function ResumesView() {
  const toast = useToast();
  // No initial value: `undefined` means "still loading", so we can show a skeleton
  // instead of flashing the empty state before the first query resolves.
  const masters = useLiveQuery(() => resumeRepo.listMasters(), []);
  const [editingId, setEditingId] = useState<ID | null>(null);
  const [deletingId, setDeletingId] = useState<ID | null>(null);
  const [importing, setImporting] = useState(false);
  // The résumé used by picker-less surfaces (on-page autofill, pill fit-check).
  const [defaultId, setDefaultId] = useState<ID | null>(null);

  // Re-read the pinned default whenever the list changes (a delete may clear it).
  useEffect(() => {
    void configStore.getUi().then((ui) => setDefaultId(ui.defaultResumeId ?? null));
  }, [masters]);

  if (editingId != null) return <ResumeMasterEditor id={editingId} onBack={() => setEditingId(null)} />;

  const makeDefault = async (id: ID) => {
    await resumeRepo.setDefault(id);
    setDefaultId(id);
    toast.success('Set as your default résumé.');
  };

  const createBlank = async () => setEditingId(await resumeRepo.createMaster());
  const createFromFile = async (doc: ResumeDocument) => {
    setEditingId(await resumeRepo.createMaster(resumeNameFrom(doc), doc));
    setImporting(false);
    toast.success('Imported — review and save.');
  };
  const duplicate = async (id: ID) => {
    const copyId = await resumeRepo.duplicateMaster(id);
    if (copyId == null) return;
    setEditingId(copyId);
    toast.success('Duplicated — editing the copy.');
  };
  const open = (id: ID | undefined) => {
    if (id != null) setEditingId(id);
  };

  return (
    <div style={{ padding: 20, maxWidth: 720, margin: '0 auto' }} data-testid="resumes-view">
      <ViewHeader
        title="Résumés"
        subtitle="Reusable résumés you can tailor per application. Star one as your default for autofill and fit checks."
        actions={
          <>
            <Button size="sm" variant="ghost" onClick={() => setImporting(true)} data-testid="resumes-import-from-file">
              <IconUpload size={15} /> From File
            </Button>
            <Button size="sm" variant="primary" onClick={createBlank} data-testid="resumes-create-blank">
              <IconPlus size={15} /> New résumé
            </Button>
          </>
        }
      />

      {!masters && (
        <div data-testid="resumes-loading">
          <Skeleton block lines={3} />
        </div>
      )}

      {masters && masters.length === 0 && (
        <EmptyState
          icon={<IconDoc size={32} />}
          title="No résumés yet"
          hint="Start from scratch or import an existing résumé file, then tailor per application."
          action={
            <Button variant="primary" onClick={() => setImporting(true)} data-testid="resumes-empty-import-from-file">
              <IconUpload size={15} /> Import from file
            </Button>
          }
        />
      )}

      <div class="col" style={{ gap: 10 }} data-testid="resumes-list">
        {masters?.map((m) => {
          const id = m.id ?? 'new';
          return (
            <div
              key={m.id}
              class="card card-hover"
              role="button"
              tabIndex={0}
              onClick={() => open(m.id)}
              onKeyDown={(e) => {
                // Only the card itself: Enter on the inner icon buttons must not also open the editor.
                if (e.target !== e.currentTarget) return;
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  open(m.id);
                }
              }}
              data-testid={`resume-card-${id}`}
            >
              <div class="spread" data-testid={`resume-card-${id}-header`}>
                <div class="row" style={{ gap: 8, minWidth: 0 }}>
                  <strong data-testid={`resume-card-${id}-name`}>{m.name || 'Untitled résumé'}</strong>
                  {m.id != null && m.id === defaultId && (
                    <Badge tone="var(--accent)" data-testid={`resume-card-${id}-default-badge`}>
                      Default
                    </Badge>
                  )}
                </div>
                <div class="row" style={{ gap: 6 }} data-testid={`resume-card-${id}-actions`}>
                  <Button
                    variant="ghost"
                    size="sm"
                    class="btn-icon"
                    title={m.id === defaultId ? 'Default résumé' : 'Set as default'}
                    aria-pressed={m.id === defaultId}
                    style={{ color: m.id === defaultId ? 'var(--accent)' : undefined }}
                    onClick={(e) => {
                      e.stopPropagation();
                      if (m.id != null && m.id !== defaultId) void makeDefault(m.id);
                    }}
                    data-testid={`resume-card-${id}-make-default`}
                  >
                    <IconStar size={15} />
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    class="btn-icon"
                    title="Duplicate"
                    onClick={(e) => {
                      e.stopPropagation();
                      if (m.id != null) void duplicate(m.id);
                    }}
                    data-testid={`resume-card-${id}-duplicate`}
                  >
                    <IconCopy size={15} />
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    class="btn-icon"
                    title="Delete"
                    onClick={(e) => {
                      e.stopPropagation();
                      if (m.id != null) setDeletingId(m.id);
                    }}
                    data-testid={`resume-card-${id}-delete`}
                  >
                    <IconTrash size={15} />
                  </Button>
                </div>
              </div>
              <p class="muted" style={{ margin: '6px 0 0', fontSize: 'var(--fs-sm)' }} data-testid={`resume-card-${id}-summary`}>
                {summarize(m)}
              </p>
            </div>
          );
        })}
      </div>

      {deletingId != null && (
        <ConfirmDialog
          title="Delete résumé"
          message="Delete this résumé? This can't be undone."
          confirmLabel="Delete"
          danger
          onConfirm={() => {
            void resumeRepo.removeMaster(deletingId);
            setDeletingId(null);
          }}
          onCancel={() => setDeletingId(null)}
        />
      )}

      {importing && <ImportResumeModal onClose={() => setImporting(false)} onImported={createFromFile} />}
    </div>
  );
}

/** A friendly default name for an imported résumé — the person's name if we got one. */
function resumeNameFrom(doc: ResumeDocument): string {
  const name = doc.contact.fullName.trim();
  return name ? `${name} — résumé` : 'Imported résumé';
}

function summarize(m: ResumeMaster): string {
  if (m.summary.trim()) return m.summary;
  const roles = `${m.work.length} role${m.work.length === 1 ? '' : 's'}`;
  const skills = `${m.skills.length} skill${m.skills.length === 1 ? '' : 's'}`;
  return `${roles} · ${skills}`;
}

/**
 * Upload a résumé file (or paste text), read it locally, then have the user's AI
 * extract structured fields — yielding a `ResumeDocument` to seed a new master.
 */
function ImportResumeModal({ onClose, onImported }: { onClose: () => void; onImported: (doc: ResumeDocument) => void }) {
  const toast = useToast();
  const [text, setText] = useState('');
  const [busy, setBusy] = useState<'parsing' | 'extracting' | null>(null);
  const [fileName, setFileName] = useState('');

  const onFile = async (file: File | undefined) => {
    if (!file) return;
    setBusy('parsing');
    setFileName(file.name);
    try {
      const { extractFileText } = await import('@/lib/files/extractText');
      const res = await extractFileText(file);
      setText(res.text);
      if (res.warning) toast.info(res.warning);
      if (!res.text.trim()) toast.error("Couldn't read text from that file. Try a PDF or DOCX, or paste below.");
      else toast.success('File parsed — extract to build your résumé.');
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Could not read that file');
    } finally {
      setBusy(null);
    }
  };

  const run = async () => {
    if (!text.trim()) return;
    setBusy('extracting');
    try {
      const raw = await callWorker({ type: 'extractProfile', scope: { resumeText: text } });
      onImported(extractedToDocument(raw));
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Extraction failed');
    } finally {
      setBusy(null);
    }
  };

  return (
    <Modal
      title="Import from file"
      onClose={onClose}
      footer={
        <>
          <Button variant="ghost" onClick={onClose} data-testid="resumes-import-cancel">
            Cancel
          </Button>
          <Button
            variant="primary"
            loading={busy === 'extracting'}
            disabled={!text.trim() || busy != null}
            onClick={run}
            data-testid="resumes-import-extract"
          >
            <IconUser size={15} /> Extract with AI
          </Button>
        </>
      }
    >
      <p class="hint" style={{ marginTop: 0 }} data-testid="resumes-import-copy">
        Upload your résumé (PDF, DOCX, or DOC) — we read the text on your machine, then your AI extracts structured fields for you to
        review.
      </p>
      <label
        class="card card-hover"
        style={{
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          gap: 8,
          padding: 24,
          cursor: 'pointer',
          borderStyle: 'dashed',
          textAlign: 'center',
        }}
        data-testid="resumes-import-file-dropzone"
      >
        <IconUpload size={22} />
        <div style={{ fontWeight: 600 }} data-testid="resumes-import-file-name">
          {busy === 'parsing' ? 'Reading file…' : fileName || 'Choose a résumé file'}
        </div>
        <div class="hint" data-testid="resumes-import-file-types">
          PDF · DOCX · DOC
        </div>
        <input
          type="file"
          accept={ACCEPT}
          style={{ display: 'none' }}
          onChange={(e) => void onFile(e.currentTarget.files?.[0] ?? undefined)}
          data-testid="resumes-import-file-input"
        />
      </label>
      <div class="row" style={{ gap: 8, margin: '14px 0 8px', color: 'var(--text-faint)' }} data-testid="resumes-import-divider">
        <div class="grow divider" style={{ margin: 0 }} /> or paste text <div class="grow divider" style={{ margin: 0 }} />
      </div>
      <textarea
        class="textarea"
        rows={10}
        placeholder="Paste résumé text here…"
        style={{ minHeight: 220, lineHeight: 1.6, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}
        value={text}
        onInput={(e) => setText(e.currentTarget.value)}
        data-testid="resumes-import-text"
      />
    </Modal>
  );
}

/** Map the AI's raw extraction into the structured résumé-document core. */
function extractedToDocument(raw: Record<string, unknown>): ResumeDocument {
  const c = (raw.contact ?? {}) as Record<string, string>;
  const arr = <T,>(v: unknown): T[] => (Array.isArray(v) ? (v as T[]) : []);
  const base = emptyResumeDocument();
  return {
    contact: {
      fullName: c.fullName || base.contact.fullName,
      email: c.email || base.contact.email,
      phone: c.phone || base.contact.phone,
      location: c.location || base.contact.location,
      headline: c.headline || base.contact.headline,
    },
    summary: typeof raw.summary === 'string' ? raw.summary : base.summary,
    links: arr<{ label: string; url: string }>(raw.links),
    skills: arr<string>(raw.skills),
    work: arr<Record<string, unknown>>(raw.work).map((w) => ({
      id: uid('w'),
      company: String(w.company ?? ''),
      title: String(w.title ?? ''),
      location: String(w.location ?? ''),
      startDate: String(w.startDate ?? ''),
      endDate: w.endDate == null ? null : String(w.endDate),
      bullets: arr<string>(w.bullets),
    })),
    education: arr<Record<string, unknown>>(raw.education).map((ed) => ({
      id: uid('e'),
      school: String(ed.school ?? ''),
      degree: String(ed.degree ?? ''),
      field: String(ed.field ?? ''),
      startDate: String(ed.startDate ?? ''),
      endDate: ed.endDate == null ? null : String(ed.endDate),
      notes: String(ed.notes ?? ''),
    })),
    // EEO isn't extracted from résumé text — start blank, editable afterward.
    eeo: base.eeo,
  };
}

/** Exported for tests: the list view owns navigation into it. */
export function ResumeMasterEditor({ id, onBack }: { id: ID; onBack: () => void }) {
  const toast = useToast();
  // undefined = loading, null = the master was deleted or the id is stale.
  const [master, setMaster] = useState<ResumeMaster | null>();
  const [editing, setEditing] = useState(true);
  const [dirty, setDirty] = useState(false);

  useEffect(() => {
    void resumeRepo.getMaster(id).then((m) => setMaster(m ?? null));
  }, [id]);

  if (master === undefined)
    return (
      <div style={{ padding: 20, maxWidth: 760, margin: '0 auto' }} data-testid="resume-master-loading">
        <Skeleton block lines={4} />
      </div>
    );

  if (master === null)
    return (
      <div style={{ padding: 20, maxWidth: 760, margin: '0 auto' }} data-testid="resume-master-missing">
        <EmptyState
          icon={<IconDoc size={32} />}
          title="This résumé no longer exists"
          hint="It may have been deleted."
          action={
            <Button variant="primary" onClick={onBack} data-testid="resume-master-missing-back">
              Back to résumés
            </Button>
          }
        />
      </div>
    );

  const patch = (p: Partial<ResumeMaster>) => {
    setMaster({ ...master, ...p });
    setDirty(true);
  };
  const setDoc = (doc: ResumeDocument) => patch(doc);
  const save = async () => {
    await resumeRepo.updateMaster(id, master);
    setDirty(false);
    toast.success('Résumé saved.');
  };

  return (
    <div style={{ padding: 20, maxWidth: 760, margin: '0 auto' }} data-testid={`resume-master-editor-${id}`}>
      <ViewHeader
        title={master.name || 'Untitled résumé'}
        onBack={onBack}
        actions={
          <Button size="sm" variant="primary" disabled={!dirty} onClick={save} data-testid="resume-master-save">
            Save
          </Button>
        }
      />
      <div style={{ marginBottom: 16 }} data-testid="resume-master-name-field">
        <Field label="Résumé name">
          <input
            class="input"
            value={master.name}
            onInput={(e) => patch({ name: e.currentTarget.value })}
            data-testid="resume-master-name"
          />
        </Field>
      </div>
      <ResumeDocumentPanel
        value={master}
        editing={editing}
        onEditingChange={setEditing}
        onChange={setDoc}
        fileBase={master.name || 'resume'}
      />
    </div>
  );
}
