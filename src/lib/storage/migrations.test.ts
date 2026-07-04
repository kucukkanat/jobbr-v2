import { describe, it, expect } from 'vitest';
import { overlayContentToDocument, legacyMasterToDocument } from './migrations';
import type { ResumeContent } from '@/lib/domain/types';

describe('overlayContentToDocument', () => {
  it('recovers contact, links, structured work and education from a flat snapshot', () => {
    const ec: ResumeContent = {
      name: 'Ada',
      headline: 'Engineer',
      contactLine: 'ada@x.com  •  +1 555  •  Berlin, Germany  •  https://gh.com/ada  •  www.ada.dev',
      summary: 'Hi',
      experiences: [{ id: 'w1', title: 'Eng', company: 'Acme', location: 'NYC', dates: '2020 – Present', bullets: ['b1', 'b2'] }],
      education: ['BSc CS, MIT'],
      skills: ['TS', 'Go'],
    };
    const d = overlayContentToDocument(ec);
    expect(d.contact).toEqual({ fullName: 'Ada', email: 'ada@x.com', phone: '+1 555', location: 'Berlin, Germany', headline: 'Engineer' });
    expect(d.links.map((l) => l.url)).toEqual(['https://gh.com/ada', 'www.ada.dev']);
    expect(d.work[0]).toMatchObject({ id: 'w1', company: 'Acme', startDate: '2020 – Present', endDate: null, bullets: ['b1', 'b2'] });
    expect(d.education[0]).toMatchObject({ school: 'BSc CS, MIT', degree: '', field: '' });
    expect(d.skills).toEqual(['TS', 'Go']);
  });

  it('fills defaults for every missing field on a malformed snapshot', () => {
    const d = overlayContentToDocument({ experiences: [{}] } as unknown as ResumeContent);
    expect(d.contact).toEqual({ fullName: '', email: '', phone: '', location: '', headline: '' });
    expect(d.summary).toBe('');
    expect(d.links).toEqual([]);
    expect(d.education).toEqual([]);
    expect(d.skills).toEqual([]);
    expect(d.work[0]).toMatchObject({ company: '', title: '', location: '', startDate: '', endDate: null, bullets: [] });
    expect(d.work[0]?.id).toBeTruthy();
  });

  it('synthesizes an id for experiences without one and tolerates empties', () => {
    const ec: ResumeContent = {
      name: '',
      headline: '',
      contactLine: '',
      summary: '',
      experiences: [{ id: '', title: 'X', company: '', location: '', dates: '', bullets: [] }],
      education: [],
      skills: [],
    };
    const d = overlayContentToDocument(ec);
    expect(d.work[0]?.id).toBeTruthy();
    expect(d.contact.email).toBe('');
    expect(d.links).toEqual([]);
  });
});

describe('legacyMasterToDocument', () => {
  it('keeps the summary and defaults the rest of the document', () => {
    const d = legacyMasterToDocument('Old summary');
    expect(d.summary).toBe('Old summary');
    expect(d.contact.fullName).toBe('');
    expect(d.work).toEqual([]);
  });
  it('coerces a non-string summary to empty', () => {
    expect(legacyMasterToDocument(undefined).summary).toBe('');
  });
});
