import { useLayoutEffect, useRef } from 'preact/hooks';
import type { JSX } from 'preact';
import { Button, Field } from '@/ui/components/primitives';
import { Section } from '@/ui/components/layout';
import { IconChevronDown, IconChevronUp, IconPlus, IconTrash, IconX } from '@/ui/components/Icon';
import { blankEdu, blankWork } from '@/lib/domain/factories';
import type { Contact, EeoAnswers, Education, Link, ResumeDocument, WorkExperience } from '@/lib/domain/types';

type EditableProps = {
  value: string;
  onChange: (value: string) => void;
  placeholder: string;
  label: string;
  testId: string;
  class?: string;
  multiline?: boolean;
};

/**
 * Small uncontrolled contenteditable bridge. While focused, the DOM owns text so
 * the caret does not jump; external value changes still resync through the ref.
 */
function EditableText({ value, onChange, placeholder, label, testId, class: className, multiline = false }: EditableProps) {
  const ref = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const current = readEditableText(el, multiline);
    if (el.ownerDocument.activeElement === el && current === value) return;
    if (current !== value) el.textContent = value;
  }, [multiline, value]);

  const handleInput = (event: JSX.TargetedInputEvent<HTMLDivElement>) => onChange(readEditableText(event.currentTarget, multiline));
  const handleKeyDown = (event: JSX.TargetedKeyboardEvent<HTMLDivElement>) => {
    if (!multiline && event.key === 'Enter') {
      event.preventDefault();
      event.currentTarget.blur();
    }
  };
  const handlePaste = (event: JSX.TargetedClipboardEvent<HTMLDivElement>) => {
    const text = event.clipboardData?.getData('text/plain');
    if (text == null) return;
    event.preventDefault();
    insertPlainText(event.currentTarget, normalizeEditableText(text, multiline));
    onChange(readEditableText(event.currentTarget, multiline));
  };

  return (
    <div
      ref={ref}
      class={['editable-text', multiline && 'editable-text-multiline', className].filter(Boolean).join(' ')}
      contentEditable="plaintext-only"
      role="textbox"
      aria-label={label}
      aria-multiline={multiline}
      data-placeholder={placeholder}
      data-testid={testId}
      spellcheck
      onInput={handleInput}
      onKeyDown={handleKeyDown}
      onPaste={handlePaste}
    />
  );
}

/**
 * THE reusable resume editor -- one structured `ResumeDocument`, used by the
 * Resumes manager and the per-application Resume tab.
 */
export function ResumeEditor({ value, onChange }: { value: ResumeDocument; onChange: (d: ResumeDocument) => void }) {
  const set = (patch: Partial<ResumeDocument>) => onChange({ ...value, ...patch });
  const setContact = (patch: Partial<Contact>) => set({ contact: { ...value.contact, ...patch } });
  const setEeo = (patch: Partial<EeoAnswers>) => set({ eeo: { ...value.eeo, ...patch } });
  const setLinkAt = (i: number, link: Link) => set({ links: replaceAt(value.links, i, link) });
  const setWorkAt = (i: number, work: WorkExperience) => set({ work: replaceAt(value.work, i, work) });
  const setEduAt = (i: number, edu: Education) => set({ education: replaceAt(value.education, i, edu) });
  const moveWork = (i: number, dir: -1 | 1) => {
    const next = swapAt(value.work, i, i + dir);
    if (next) set({ work: next });
  };

  return (
    <div class="resume-editor-document" data-testid="resume-editor">
      <Section title="Contact">
        <div class="resume-inline-contact" data-testid="resume-editor-contact-fields">
          <EditableText
            class="resume-inline-name"
            value={value.contact.fullName}
            onChange={(fullName) => setContact({ fullName })}
            placeholder="Full name"
            label="Full name"
            testId="resume-editor-contact-full-name"
          />
          <EditableText
            class="resume-inline-headline"
            value={value.contact.headline}
            onChange={(headline) => setContact({ headline })}
            placeholder="Headline"
            label="Headline"
            testId="resume-editor-contact-headline"
          />
          <div class="resume-inline-meta" data-testid="resume-editor-contact-meta">
            <EditableText
              value={value.contact.email}
              onChange={(email) => setContact({ email })}
              placeholder="email@example.com"
              label="Email"
              testId="resume-editor-contact-email"
            />
            <EditableText
              value={value.contact.phone}
              onChange={(phone) => setContact({ phone })}
              placeholder="Phone"
              label="Phone"
              testId="resume-editor-contact-phone"
            />
            <EditableText
              value={value.contact.location}
              onChange={(location) => setContact({ location })}
              placeholder="Location"
              label="Location"
              testId="resume-editor-contact-location"
            />
          </div>
        </div>
      </Section>

      <Section
        title="Links"
        action={
          <Button
            size="sm"
            variant="ghost"
            onClick={() => set({ links: [...value.links, { label: '', url: '' }] })}
            data-testid="resume-editor-add-link"
          >
            <IconPlus size={14} /> Add
          </Button>
        }
      >
        <div class="resume-inline-list" data-testid="resume-editor-links">
          {value.links.length === 0 && <p class="hint resume-inline-empty">No links yet.</p>}
          {value.links.map((link, i) => (
            <div key={i} class="resume-inline-row" data-testid={`resume-editor-link-${i}`}>
              <EditableText
                class="resume-inline-link-label"
                value={link.label}
                onChange={(label) => setLinkAt(i, { ...link, label })}
                placeholder="Label"
                label={`Link ${i + 1} label`}
                testId={`resume-editor-link-${i}-label`}
              />
              <EditableText
                class="grow"
                value={link.url}
                onChange={(url) => setLinkAt(i, { ...link, url })}
                placeholder="https://..."
                label={`Link ${i + 1} URL`}
                testId={`resume-editor-link-${i}-url`}
              />
              <IconButton
                label="Remove link"
                testId={`resume-editor-link-${i}-remove`}
                onClick={() => set({ links: removeAt(value.links, i) })}
              >
                <IconX size={14} />
              </IconButton>
            </div>
          ))}
        </div>
      </Section>

      <Section title="Summary">
        <EditableText
          class="resume-inline-summary"
          value={value.summary}
          onChange={(summary) => set({ summary })}
          placeholder="A short professional summary."
          label="Summary"
          testId="resume-editor-summary"
          multiline
        />
      </Section>

      <Section
        title="Work experience"
        action={
          <Button
            size="sm"
            variant="ghost"
            onClick={() => set({ work: [...value.work, blankWork()] })}
            data-testid="resume-editor-add-work"
          >
            <IconPlus size={14} /> Add role
          </Button>
        }
      >
        <div class="resume-inline-list" data-testid="resume-editor-work-list">
          {value.work.length === 0 && <p class="hint resume-inline-empty">No roles yet.</p>}
          {value.work.map((work, i) => (
            <WorkBlock
              key={work.id}
              work={work}
              onChange={(next) => setWorkAt(i, next)}
              onRemove={() => set({ work: removeAt(value.work, i) })}
              onMoveUp={() => moveWork(i, -1)}
              onMoveDown={() => moveWork(i, 1)}
              disableUp={i === 0}
              disableDown={i === value.work.length - 1}
            />
          ))}
        </div>
      </Section>

      <Section
        title="Education"
        action={
          <Button
            size="sm"
            variant="ghost"
            onClick={() => set({ education: [...value.education, blankEdu()] })}
            data-testid="resume-editor-add-education"
          >
            <IconPlus size={14} /> Add
          </Button>
        }
      >
        <div class="resume-inline-list" data-testid="resume-editor-education-list">
          {value.education.length === 0 && <p class="hint resume-inline-empty">No education yet.</p>}
          {value.education.map((edu, i) => (
            <EducationBlock
              key={edu.id}
              edu={edu}
              onChange={(next) => setEduAt(i, next)}
              onRemove={() => set({ education: removeAt(value.education, i) })}
            />
          ))}
        </div>
      </Section>

      <Section
        title="Skills"
        action={
          <Button size="sm" variant="ghost" onClick={() => set({ skills: [...value.skills, ''] })} data-testid="resume-editor-skills-add">
            <IconPlus size={14} /> Add skill
          </Button>
        }
      >
        <div class="resume-inline-skills" data-testid="resume-editor-skills">
          {value.skills.length === 0 && <p class="hint resume-inline-empty">No skills yet.</p>}
          {value.skills.map((skill, i) => (
            <span key={i} class="resume-inline-skill" data-testid={`resume-editor-skills-chip-${i}`}>
              <EditableText
                class="resume-inline-skill-text"
                value={skill}
                onChange={(next) => set({ skills: replaceAt(value.skills, i, next) })}
                placeholder="Skill"
                label={`Skill ${i + 1}`}
                testId={`resume-editor-skills-chip-${i}-text`}
              />
              <button
                class="resume-inline-skill-remove"
                type="button"
                title="Remove skill"
                aria-label="Remove skill"
                onClick={() => set({ skills: removeAt(value.skills, i) })}
                data-testid={`resume-editor-skills-chip-${i}-remove`}
              >
                <IconX size={12} />
              </button>
            </span>
          ))}
        </div>
      </Section>

      <Section title="Voluntary disclosures (EEO)">
        <p class="hint" style={{ marginTop: 0 }} data-testid="resume-editor-eeo-copy">
          Used only to autofill voluntary fields on application forms — never guessed.
        </p>
        <div class="grid-2" data-testid="resume-editor-eeo-fields">
          <Field label="Work authorization">
            <input
              class="input"
              value={value.eeo.workAuthorization}
              placeholder="Authorized to work in the EU"
              onInput={(e) => setEeo({ workAuthorization: e.currentTarget.value })}
              data-testid="resume-editor-eeo-work-authorization"
            />
          </Field>
          <Field label="Requires sponsorship">
            <select
              class="select"
              value={value.eeo.requiresSponsorship}
              onChange={(e) => setEeo({ requiresSponsorship: e.currentTarget.value as EeoAnswers['requiresSponsorship'] })}
              data-testid="resume-editor-eeo-requires-sponsorship"
            >
              <option value="">—</option>
              <option value="no">No</option>
              <option value="yes">Yes</option>
            </select>
          </Field>
        </div>
      </Section>
    </div>
  );
}

function WorkBlock({
  work,
  onChange,
  onRemove,
  onMoveUp,
  onMoveDown,
  disableUp,
  disableDown,
}: {
  work: WorkExperience;
  onChange: (work: WorkExperience) => void;
  onRemove: () => void;
  onMoveUp: () => void;
  onMoveDown: () => void;
  disableUp: boolean;
  disableDown: boolean;
}) {
  const id = `resume-editor-work-${work.id}`;
  const set = (patch: Partial<WorkExperience>) => onChange({ ...work, ...patch });
  const setBulletAt = (i: number, bullet: string) => set({ bullets: replaceAt(work.bullets, i, bullet) });

  return (
    <article class="resume-inline-card" data-testid={id}>
      <div class="resume-inline-card-actions" data-testid={`${id}-actions`}>
        <IconButton label="Move up" testId={`${id}-move-up`} disabled={disableUp} onClick={onMoveUp}>
          <IconChevronUp size={15} />
        </IconButton>
        <IconButton label="Move down" testId={`${id}-move-down`} disabled={disableDown} onClick={onMoveDown}>
          <IconChevronDown size={15} />
        </IconButton>
        <IconButton label="Remove role" testId={`${id}-remove`} onClick={onRemove}>
          <IconTrash size={14} />
        </IconButton>
      </div>
      <div class="resume-inline-role-heading" data-testid={`${id}-identity`}>
        <EditableText
          class="resume-inline-role-title"
          value={work.title}
          onChange={(title) => set({ title })}
          placeholder="Title"
          label="Role title"
          testId={`${id}-title`}
        />
        <EditableText
          class="resume-inline-role-company"
          value={work.company}
          onChange={(company) => set({ company })}
          placeholder="Company"
          label="Company"
          testId={`${id}-company`}
        />
      </div>
      <div class="resume-inline-meta" data-testid={`${id}-dates`}>
        <EditableText
          value={work.startDate}
          onChange={(startDate) => set({ startDate })}
          placeholder="Start"
          label="Start date"
          testId={`${id}-start-date`}
        />
        <EditableText
          value={work.endDate ?? ''}
          onChange={(endDate) => set({ endDate: endDate.trim() ? endDate : null })}
          placeholder="Present"
          label="End date"
          testId={`${id}-end-date`}
        />
        <EditableText
          value={work.location}
          onChange={(location) => set({ location })}
          placeholder="Location"
          label="Role location"
          testId={`${id}-location`}
        />
      </div>
      <ul class="resume-inline-bullets" data-testid={`${id}-bullets`}>
        {work.bullets.map((bullet, i) => (
          <li key={i} class="resume-inline-bullet" data-testid={`${id}-bullet-${i}`}>
            <EditableText
              class="grow"
              value={bullet}
              onChange={(next) => setBulletAt(i, next)}
              placeholder="Impact bullet"
              label={`Bullet ${i + 1}`}
              testId={`${id}-bullet-${i}-text`}
            />
            <IconButton
              label="Remove bullet"
              testId={`${id}-bullet-${i}-remove`}
              onClick={() => set({ bullets: removeAt(work.bullets, i) })}
            >
              <IconX size={14} />
            </IconButton>
          </li>
        ))}
      </ul>
      <Button size="sm" variant="ghost" onClick={() => set({ bullets: [...work.bullets, ''] })} data-testid={`${id}-add-bullet`}>
        <IconPlus size={14} /> Add bullet
      </Button>
    </article>
  );
}

function EducationBlock({ edu, onChange, onRemove }: { edu: Education; onChange: (edu: Education) => void; onRemove: () => void }) {
  const id = `resume-editor-education-${edu.id}`;
  const set = (patch: Partial<Education>) => onChange({ ...edu, ...patch });

  return (
    <article class="resume-inline-card" data-testid={id}>
      <div class="resume-inline-card-actions" data-testid={`${id}-actions`}>
        <IconButton label="Remove education" testId={`${id}-remove`} onClick={onRemove}>
          <IconTrash size={14} />
        </IconButton>
      </div>
      <div class="resume-inline-education" data-testid={`${id}-fields`}>
        <EditableText
          class="resume-inline-school"
          value={edu.school}
          onChange={(school) => set({ school })}
          placeholder="School"
          label="School"
          testId={`${id}-school`}
        />
        <EditableText
          value={edu.degree}
          onChange={(degree) => set({ degree })}
          placeholder="Degree"
          label="Degree"
          testId={`${id}-degree`}
        />
        <EditableText value={edu.field} onChange={(field) => set({ field })} placeholder="Field" label="Field" testId={`${id}-field`} />
      </div>
    </article>
  );
}

function IconButton({
  label,
  testId,
  onClick,
  disabled,
  children,
}: {
  label: string;
  testId: string;
  onClick: () => void;
  disabled?: boolean;
  children: JSX.Element;
}) {
  return (
    <Button
      size="sm"
      variant="ghost"
      class="btn-icon"
      title={label}
      aria-label={label}
      disabled={disabled}
      onClick={onClick}
      data-testid={testId}
    >
      {children}
    </Button>
  );
}

function replaceAt<T>(items: T[], index: number, item: T): T[] {
  return items.map((current, i) => (i === index ? item : current));
}

function removeAt<T>(items: T[], index: number): T[] {
  return items.filter((_, i) => i !== index);
}

function swapAt<T>(items: T[], a: number, b: number): T[] | null {
  const left = items[a];
  const right = items[b];
  if (left === undefined || right === undefined) return null;
  const next = [...items];
  next[a] = right;
  next[b] = left;
  return next;
}

function readEditableText(el: HTMLElement, multiline: boolean): string {
  const text = el.innerText || el.textContent || '';
  return normalizeEditableText(text, multiline);
}

function normalizeEditableText(value: string, multiline: boolean): string {
  const normalized = value.replace(/\u00a0/g, ' ').replace(/\r\n?/g, '\n');
  return multiline ? normalized : normalized.replace(/\n+/g, ' ');
}

function insertPlainText(el: HTMLElement, text: string): void {
  const selection = el.ownerDocument.getSelection();
  if (!selection || selection.rangeCount === 0) {
    el.append(el.ownerDocument.createTextNode(text));
    return;
  }
  const range = selection.getRangeAt(0);
  if (!el.contains(range.commonAncestorContainer)) {
    el.append(el.ownerDocument.createTextNode(text));
    return;
  }
  range.deleteContents();
  range.insertNode(el.ownerDocument.createTextNode(text));
  range.collapse(false);
  selection.removeAllRanges();
  selection.addRange(range);
}
