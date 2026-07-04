import { Button, Field } from '@/ui/components/primitives';
import { IconTrash, IconChevronUp, IconChevronDown } from '@/ui/components/Icon';
import type { WorkExperience } from '@/lib/domain/types';

/** Edit one structured work experience (the shared role card used everywhere). */
export function ExperienceCard({
  work,
  onChange,
  onRemove,
  onMoveUp,
  onMoveDown,
  disableUp,
  disableDown,
}: {
  work: WorkExperience;
  onChange: (w: WorkExperience) => void;
  onRemove: () => void;
  onMoveUp: () => void;
  onMoveDown: () => void;
  disableUp: boolean;
  disableDown: boolean;
}) {
  const set = (patch: Partial<WorkExperience>) => onChange({ ...work, ...patch });
  const id = `resume-editor-work-${work.id}`;
  return (
    <div class="card col" style={{ gap: 8 }} data-testid={id}>
      <div class="grid-2" style={{ gap: 10 }} data-testid={`${id}-identity`}>
        <input
          class="input"
          placeholder="Title"
          value={work.title}
          onInput={(e) => set({ title: e.currentTarget.value })}
          data-testid={`${id}-title`}
        />
        <input
          class="input"
          placeholder="Company"
          value={work.company}
          onInput={(e) => set({ company: e.currentTarget.value })}
          data-testid={`${id}-company`}
        />
      </div>
      <div class="grid-2" style={{ gap: 10 }} data-testid={`${id}-dates`}>
        <input
          class="input"
          placeholder="Start (YYYY-MM)"
          value={work.startDate}
          onInput={(e) => set({ startDate: e.currentTarget.value })}
          data-testid={`${id}-start-date`}
        />
        <input
          class="input"
          placeholder="End (YYYY-MM or blank)"
          value={work.endDate ?? ''}
          onInput={(e) => set({ endDate: e.currentTarget.value || null })}
          data-testid={`${id}-end-date`}
        />
      </div>
      <input
        class="input"
        placeholder="Location"
        value={work.location}
        onInput={(e) => set({ location: e.currentTarget.value })}
        data-testid={`${id}-location`}
      />
      <Field label="Bullets (one per line)">
        <textarea
          class="textarea"
          rows={4}
          value={work.bullets.join('\n')}
          onInput={(e) => set({ bullets: e.currentTarget.value.split('\n').filter((b) => b.trim()) })}
          data-testid={`${id}-bullets`}
        />
      </Field>
      <div class="row" style={{ justifyContent: 'flex-end', gap: 6 }} data-testid={`${id}-actions`}>
        <Button
          size="sm"
          variant="ghost"
          class="btn-icon"
          title="Move up"
          disabled={disableUp}
          onClick={onMoveUp}
          data-testid={`${id}-move-up`}
        >
          <IconChevronUp size={15} />
        </Button>
        <Button
          size="sm"
          variant="ghost"
          class="btn-icon"
          title="Move down"
          disabled={disableDown}
          onClick={onMoveDown}
          data-testid={`${id}-move-down`}
        >
          <IconChevronDown size={15} />
        </Button>
        <Button size="sm" variant="ghost" onClick={onRemove} data-testid={`${id}-remove`}>
          <IconTrash size={14} /> Remove
        </Button>
      </div>
    </div>
  );
}
