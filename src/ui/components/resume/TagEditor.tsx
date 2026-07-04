import { useState } from 'preact/hooks';

/** A chip-style editor for a list of free-text tags (skills, story tags, …). */
export function TagEditor({
  tags,
  onChange,
  placeholder,
  testId = 'tag-editor',
}: {
  tags: string[];
  onChange: (t: string[]) => void;
  placeholder?: string;
  testId?: string;
}) {
  const [draft, setDraft] = useState('');
  const add = () => {
    const v = draft.trim();
    if (v && !tags.includes(v)) onChange([...tags, v]);
    setDraft('');
  };
  return (
    <div data-testid={testId}>
      <div class="row wrap" style={{ gap: 6, marginBottom: 8 }} data-testid={`${testId}-tags`}>
        {tags.map((t, i) => (
          <span key={t} class="chip" data-testid={`${testId}-tag-${i}`}>
            {t}
            <button
              class="btn btn-ghost"
              style={{ padding: 0, height: 14, color: 'inherit' }}
              onClick={() => onChange(tags.filter((x) => x !== t))}
              data-testid={`${testId}-tag-${i}-remove`}
            >
              ×
            </button>
          </span>
        ))}
      </div>
      <input
        class="input"
        value={draft}
        placeholder={placeholder}
        onInput={(e) => setDraft(e.currentTarget.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            add();
          }
        }}
        onBlur={add}
        data-testid={`${testId}-input`}
      />
    </div>
  );
}
