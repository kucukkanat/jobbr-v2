import { Button } from '@/ui/components/primitives';
import { IconTrash } from '@/ui/components/Icon';
import type { Education } from '@/lib/domain/types';

/** Edit one structured education entry. */
export function EducationCard({ edu, onChange, onRemove }: { edu: Education; onChange: (e: Education) => void; onRemove: () => void }) {
  const set = (patch: Partial<Education>) => onChange({ ...edu, ...patch });
  const id = `resume-editor-education-${edu.id}`;
  return (
    <div class="card" data-testid={id}>
      <div class="grid-2" style={{ gap: 10 }} data-testid={`${id}-fields`}>
        <input
          class="input"
          placeholder="School"
          value={edu.school}
          onInput={(e) => set({ school: e.currentTarget.value })}
          data-testid={`${id}-school`}
        />
        <input
          class="input"
          placeholder="Degree"
          value={edu.degree}
          onInput={(e) => set({ degree: e.currentTarget.value })}
          data-testid={`${id}-degree`}
        />
        <input
          class="input"
          placeholder="Field"
          value={edu.field}
          onInput={(e) => set({ field: e.currentTarget.value })}
          data-testid={`${id}-field`}
        />
      </div>
      <div class="row" style={{ justifyContent: 'flex-end', marginTop: 8 }} data-testid={`${id}-actions`}>
        <Button variant="ghost" size="sm" onClick={onRemove} data-testid={`${id}-remove`}>
          <IconTrash size={14} /> Remove
        </Button>
      </div>
    </div>
  );
}
