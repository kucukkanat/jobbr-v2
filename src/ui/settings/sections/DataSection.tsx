import { useState } from 'preact/hooks';
import { Button, ConfirmDialog, Field } from '@/ui/components/primitives';
import { useToast } from '@/ui/components/toast';
import { IconDownload, IconUpload, IconShield } from '@/ui/components/Icon';
import { exportEncrypted, importEncrypted } from '@/lib/storage/backup';
import { isEncryptedBundle } from '@/lib/storage/crypto';
import { SectionHeader } from './SectionHeader';

const APP_VERSION = '0.1.0';

export function DataSection() {
  const toast = useToast();
  const [exportPass, setExportPass] = useState('');
  const [importPass, setImportPass] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);

  const doExport = async () => {
    if (exportPass.length < 6) {
      toast.error('Use a passphrase of at least 6 characters.');
      return;
    }
    setBusy(true);
    try {
      const bundle = await exportEncrypted(APP_VERSION, exportPass);
      const blob = new Blob([JSON.stringify(bundle, null, 2)], { type: 'application/json' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = `copilot-backup-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      URL.revokeObjectURL(a.href);
      setExportPass('');
      toast.success('Encrypted backup downloaded.');
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Export failed');
    } finally {
      setBusy(false);
    }
  };

  // Parsed bundle awaiting the user's replace-all confirmation (renders ConfirmDialog).
  const [pendingImport, setPendingImport] = useState<Parameters<typeof importEncrypted>[0] | null>(null);

  const doImport = async () => {
    if (!file) return toast.error('Choose a backup file.');
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      if (!isEncryptedBundle(parsed)) throw new Error('Not a valid Copilot backup file.');
      setPendingImport(parsed);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Import failed');
    }
  };

  const confirmImport = async (bundle: NonNullable<typeof pendingImport>) => {
    setPendingImport(null);
    setBusy(true);
    try {
      await importEncrypted(bundle, importPass);
      setImportPass('');
      setFile(null);
      toast.success('Backup restored — reloading this page. Refresh other open Copilot views to see it.');
      // window.location.reload over chrome.runtime.reload: restarting the whole extension
      // would close the side panel and this tab. Config re-syncs everywhere via storage
      // listeners; only Dexie-backed views need a refresh. Delay so the toast is readable.
      setTimeout(() => window.location.reload(), 1200);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Import failed');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div data-testid="settings-data-section">
      <SectionHeader
        icon={<IconDownload />}
        title="Backup & data"
        subtitle="Single-device by design. Export an encrypted bundle to move machines or keep a backup."
      />

      <div
        class="card"
        style={{ marginBottom: 16, background: 'var(--surface-2)', fontSize: 'var(--fs-sm)' }}
        data-testid="settings-data-security-note"
      >
        <div class="row" style={{ gap: 8, color: 'var(--text-muted)' }} data-testid="settings-data-security-note-copy">
          <IconShield size={15} /> Backups are encrypted with AES-256-GCM using a key derived from your passphrase (PBKDF2). Your API key is
          never included.
        </div>
      </div>

      <div class="grid-2" style={{ gap: 24 }} data-testid="settings-data-panels">
        <div data-testid="settings-data-export-panel">
          <h3 style={{ marginBottom: 12 }} data-testid="settings-data-export-title">
            Export
          </h3>
          <Field label="Encryption passphrase" hint="You'll need this exact passphrase to restore.">
            <input
              class="input"
              type="password"
              value={exportPass}
              placeholder="Choose a strong passphrase"
              onInput={(e) => setExportPass(e.currentTarget.value)}
              data-testid="settings-data-export-passphrase"
            />
          </Field>
          <Button variant="primary" class="btn-block" loading={busy} onClick={doExport} data-testid="settings-data-export">
            <IconDownload size={15} /> Export encrypted backup
          </Button>
        </div>

        <div data-testid="settings-data-import-panel">
          <h3 style={{ marginBottom: 12 }} data-testid="settings-data-import-title">
            Import
          </h3>
          <Field label="Backup file">
            <input
              class="input"
              type="file"
              accept="application/json,.json"
              onChange={(e) => setFile(e.currentTarget.files?.[0] ?? null)}
              data-testid="settings-data-import-file"
            />
          </Field>
          <Field label="Passphrase">
            <input
              class="input"
              type="password"
              value={importPass}
              placeholder="The passphrase used to export"
              onInput={(e) => setImportPass(e.currentTarget.value)}
              data-testid="settings-data-import-passphrase"
            />
          </Field>
          <Button variant="default" class="btn-block" loading={busy} onClick={doImport} data-testid="settings-data-import">
            <IconUpload size={15} /> Restore from backup
          </Button>
        </div>
      </div>

      {pendingImport && (
        <ConfirmDialog
          title="Replace all data?"
          message="Importing will replace every application, résumé, letter, and setting on this machine with the backup's contents."
          confirmLabel="Replace & restore"
          danger
          onConfirm={() => void confirmImport(pendingImport)}
          onCancel={() => setPendingImport(null)}
        />
      )}
    </div>
  );
}
