import { Button } from '@/ui/components/primitives';
import { IconTrash } from '@/ui/components/Icon';
import type { Link } from '@/lib/domain/types';

/** Edit the list of profile/résumé links (label + url). Add is owned by the caller. */
export function LinksEditor({ links, onChange }: { links: Link[]; onChange: (l: Link[]) => void }) {
  const setAt = (i: number, patch: Partial<Link>) => onChange(links.map((l, j) => (j === i ? { ...l, ...patch } : l)));
  return (
    <div data-testid="resume-editor-links">
      {links.length === 0 && (
        <p class="hint" data-testid="resume-editor-links-empty">
          Add LinkedIn, GitHub, portfolio…
        </p>
      )}
      {links.map((l, i) => (
        <div key={i} class="row" style={{ marginBottom: 8 }} data-testid={`resume-editor-link-${i}`}>
          <input
            class="input"
            style={{ maxWidth: 140 }}
            placeholder="Label"
            value={l.label}
            onInput={(e) => setAt(i, { label: e.currentTarget.value })}
            data-testid={`resume-editor-link-${i}-label`}
          />
          <input
            class="input grow"
            placeholder="https://…"
            value={l.url}
            onInput={(e) => setAt(i, { url: e.currentTarget.value })}
            data-testid={`resume-editor-link-${i}-url`}
          />
          <Button
            variant="ghost"
            size="sm"
            class="btn-icon"
            onClick={() => onChange(links.filter((_, j) => j !== i))}
            data-testid={`resume-editor-link-${i}-remove`}
          >
            <IconTrash size={15} />
          </Button>
        </div>
      ))}
    </div>
  );
}
