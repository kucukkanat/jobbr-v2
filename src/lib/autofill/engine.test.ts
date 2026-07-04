import { describe, it, expect } from 'vitest';
import { runAutofill, detectFillable } from './engine';
import { setValueReactSafe, scanForm } from './dom';
import { resolveField } from './fields';
import { emptyResumeDocument } from '@/lib/domain/factories';
import type { ResumeDocument } from '@/lib/domain/types';

function profile(): ResumeDocument {
  const p = emptyResumeDocument();
  p.contact = { fullName: 'Ada Lovelace', email: 'ada@example.com', phone: '+1 555 0100', location: 'London, UK', headline: 'Engineer' };
  p.links = [
    { label: 'LinkedIn', url: 'https://linkedin.com/in/ada' },
    { label: 'GitHub', url: 'https://github.com/ada' },
  ];
  p.work = [
    { id: 'w1', company: 'Analytical Engines', title: 'Lead', location: 'London', startDate: '2020-01', endDate: null, bullets: [] },
  ];
  p.eeo = { workAuthorization: 'Authorized to work in the UK', requiresSponsorship: 'no' };
  return p;
}

describe('resolveField', () => {
  it('splits names and resolves links/current role and EEO', () => {
    const p = profile();
    expect(resolveField(p, 'firstName')).toBe('Ada');
    expect(resolveField(p, 'lastName')).toBe('Lovelace');
    expect(resolveField(p, 'city')).toBe('London');
    expect(resolveField(p, 'linkedin')).toContain('linkedin.com/in/ada');
    expect(resolveField(p, 'github')).toContain('github.com/ada');
    expect(resolveField(p, 'currentCompany')).toBe('Analytical Engines');
    expect(resolveField(p, 'workAuthorization')).toBe('Authorized to work in the UK');
    expect(resolveField(p, 'requiresSponsorship')).toBe('no');
  });
});

describe('setValueReactSafe', () => {
  it('sets value and dispatches input + change', () => {
    document.body.innerHTML = '<input id="x" />';
    const el = document.getElementById('x') as HTMLInputElement;
    const events: string[] = [];
    el.addEventListener('input', () => events.push('input'));
    el.addEventListener('change', () => events.push('change'));
    const ok = setValueReactSafe(el, 'hello');
    expect(ok).toBe(true);
    expect(el.value).toBe('hello');
    expect(events).toEqual(['input', 'change']);
  });
});

describe('runAutofill (heuristics only)', () => {
  it('fills a standard form from the profile', async () => {
    document.body.innerHTML = `
      <form>
        <label for="e">Email</label><input id="e" />
        <label for="p">Phone</label><input id="p" />
        <label for="fn">First Name</label><input id="fn" />
        <label for="ln">Last Name</label><input id="ln" />
        <label for="li">LinkedIn</label><input id="li" />
        <label for="x">Favorite color</label><input id="x" />
      </form>`;
    const report = await runAutofill(profile());
    expect((document.getElementById('e') as HTMLInputElement).value).toBe('ada@example.com');
    expect((document.getElementById('fn') as HTMLInputElement).value).toBe('Ada');
    expect((document.getElementById('ln') as HTMLInputElement).value).toBe('Lovelace');
    expect((document.getElementById('li') as HTMLInputElement).value).toContain('linkedin');
    expect((document.getElementById('x') as HTMLInputElement).value).toBe(''); // unknown, untouched
    expect(report.filled).toBeGreaterThanOrEqual(4);
    expect(report.aiCount).toBe(0);
  });

  it('uses the AI fallback for ambiguous fields', async () => {
    document.body.innerHTML = `<form><label for="weird">Where can we reach you electronically?</label><input id="weird" /></form>`;
    const report = await runAutofill(profile(), {
      aiMapper: async (skeleton) => {
        // model decides this odd field is the email
        const ref = skeleton[0]?.ref ?? 'f0';
        return { [ref]: 'email' };
      },
    });
    expect((document.getElementById('weird') as HTMLInputElement).value).toBe('ada@example.com');
    expect(report.aiCount).toBe(1);
  });

  it('ignores AI suggestions outside the closed vocabulary', async () => {
    document.body.innerHTML = `<form><label for="weird">Mystery</label><input id="weird" /></form>`;
    const report = await runAutofill(profile(), {
      aiMapper: async (skeleton) => ({ [skeleton[0]?.ref ?? 'f0']: 'ssn' }),
    });
    expect(report.aiCount).toBe(0);
    expect((document.getElementById('weird') as HTMLInputElement).value).toBe('');
  });

  it('survives an AI mapper that throws', async () => {
    document.body.innerHTML = `<form><label for="weird">Mystery</label><input id="weird" /></form>`;
    const report = await runAutofill(profile(), {
      aiMapper: async () => {
        throw new Error('boom');
      },
    });
    expect(report.aiCount).toBe(0);
  });

  it('keeps heuristic fills when the AI fallback rejects (key-less autofill)', async () => {
    document.body.innerHTML = `
      <form>
        <label for="e">Email</label><input id="e" />
        <label for="weird">Mystery</label><input id="weird" />
      </form>`;
    const report = await runAutofill(profile(), {
      // Mirrors the worker's rejection when no key is configured.
      aiMapper: async () => {
        throw new Error('No API key configured');
      },
    });
    expect((document.getElementById('e') as HTMLInputElement).value).toBe('ada@example.com');
    expect(report.filled).toBe(1);
    expect(report.heuristicCount).toBe(1);
    expect(report.aiCount).toBe(0);
  });
});

describe('scanForm / detectFillable', () => {
  it('skips hidden, submit, password and disabled controls', () => {
    document.body.innerHTML = `
      <form>
        <input type="text" />
        <input type="hidden" />
        <input type="submit" />
        <input type="password" />
        <input type="text" disabled />
        <textarea></textarea>
      </form>`;
    expect(detectFillable()).toBe(2); // text + textarea
    expect(scanForm().descriptors).toHaveLength(2);
  });
});
