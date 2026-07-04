/**
 * Real, downloadable PDF rendering for résumés (no browser print dialog).
 *
 * We lay out a single-column, ATS-safe résumé by hand with pdf-lib's standard
 * Helvetica (WinAnsi). That keeps the bundle small (no embedded font binary)
 * but means we can only draw WinAnsi-encodable glyphs — `sanitizePdfText`
 * transliterates everything else down to a renderable approximation so a name
 * like "Şahin" prints as "Sahin" instead of throwing or dropping characters.
 */

import { PDFDocument, StandardFonts, rgb, type PDFFont } from 'pdf-lib';
import type { ResumeContent, ResumeExperience } from '@/lib/domain/types';

// US Letter, in points. Margin ≈ 0.75in.
const PAGE_W = 612;
const PAGE_H = 792;
const MARGIN = 54;
const CONTENT_W = PAGE_W - MARGIN * 2;

const INK = rgb(0.1, 0.1, 0.1);
const MUTED = rgb(0.34, 0.34, 0.34);
const RULE = rgb(0.62, 0.62, 0.62);

/**
 * Reduce arbitrary user/AI text to glyphs Helvetica's WinAnsi encoding can draw.
 * Latin-1 (≤ U+00FF) is kept verbatim (é, ü, ñ all render); anything above is
 * decomposed to its ASCII base (ş→s, ğ→g) or dropped if it has no base. Common
 * "smart" punctuation is folded to ASCII first so it survives as itself.
 */
export function sanitizePdfText(input: string): string {
  return input
    .replace(/ı/g, 'i') // ı — dotless i has no decomposition
    .replace(/İ/g, 'I') // İ — folds to "I" + dot, normalize below would keep the dot
    .replace(/[–—−]/g, '-')
    .replace(/[‘’‚′]/g, "'")
    .replace(/[“”„″]/g, '"')
    .replace(/…/g, '...')
    .replace(/•/g, '-')
    .replace(/ /g, ' ')
    .replace(/[^\x20-\x7E\xA0-\xFF\n]/g, (ch) => ch.normalize('NFKD').replace(/[^\x20-\x7E\xA0-\xFF]/g, ''));
}

/** Render `content` as a single-column PDF and return its bytes. */
export async function renderResumePdf(content: ResumeContent): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  doc.setTitle(`${sanitizePdfText(content.name) || 'Résumé'} — Résumé`);
  const regular = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);

  let page = doc.addPage([PAGE_W, PAGE_H]);
  let y = PAGE_H - MARGIN;

  /** Move to a fresh page when `needed` points wouldn't fit above the margin. */
  const ensure = (needed: number): void => {
    if (y - needed < MARGIN) {
      page = doc.addPage([PAGE_W, PAGE_H]);
      y = PAGE_H - MARGIN;
    }
  };

  const wrap = (text: string, font: PDFFont, size: number, maxWidth: number): string[] => {
    const out: string[] = [];
    for (const rawLine of sanitizePdfText(text).split('\n')) {
      let line = '';
      for (const word of rawLine.split(/\s+/).filter(Boolean)) {
        const candidate = line ? `${line} ${word}` : word;
        if (!line || font.widthOfTextAtSize(candidate, size) <= maxWidth) line = candidate;
        else {
          out.push(line);
          line = word;
        }
      }
      if (line) out.push(line);
    }
    return out;
  };

  /** Draw wrapped body text, advancing the cursor. */
  const paragraph = (text: string, font: PDFFont, size: number, color = INK, indent = 0): void => {
    const lineHeight = size * 1.32;
    for (const line of wrap(text, font, size, CONTENT_W - indent)) {
      ensure(lineHeight);
      page.drawText(line, { x: MARGIN + indent, y: y - size, size, font, color });
      y -= lineHeight;
    }
  };

  const sectionTitle = (label: string): void => {
    ensure(26);
    y -= 6;
    page.drawText(sanitizePdfText(label.toUpperCase()), { x: MARGIN, y: y - 10, size: 10.5, font: bold, color: INK });
    y -= 14;
    page.drawLine({ start: { x: MARGIN, y }, end: { x: PAGE_W - MARGIN, y }, thickness: 0.6, color: RULE });
    y -= 9;
  };

  const bullet = (text: string): void => {
    const size = 10;
    const lineHeight = size * 1.3;
    wrap(text, regular, size, CONTENT_W - 14).forEach((line, i) => {
      ensure(lineHeight);
      if (i === 0) page.drawCircle({ x: MARGIN + 4, y: y - size + 3, size: 1.4, color: INK });
      page.drawText(line, { x: MARGIN + 14, y: y - size, size, font: regular, color: INK });
      y -= lineHeight;
    });
  };

  const experience = (e: ResumeExperience): void => {
    const heading = [e.title, e.company].filter(Boolean).join(', ');
    ensure(16);
    if (heading) page.drawText(sanitizePdfText(heading), { x: MARGIN, y: y - 11, size: 11, font: bold, color: INK });
    if (e.dates) {
      const dates = sanitizePdfText(e.dates);
      const w = regular.widthOfTextAtSize(dates, 9.5);
      page.drawText(dates, { x: PAGE_W - MARGIN - w, y: y - 10.5, size: 9.5, font: regular, color: MUTED });
    }
    y -= 15;
    for (const b of e.bullets) bullet(b);
    y -= 5;
  };

  // --- Header -------------------------------------------------------------
  if (content.name) {
    ensure(26);
    page.drawText(sanitizePdfText(content.name), { x: MARGIN, y: y - 20, size: 20, font: bold, color: INK });
    y -= 26;
  }
  if (content.headline) paragraph(content.headline, regular, 11, MUTED);
  if (content.contactLine) paragraph(content.contactLine, regular, 9.5, MUTED);
  y -= 8;

  // --- Body ---------------------------------------------------------------
  if (content.summary.trim()) {
    sectionTitle('Summary');
    paragraph(content.summary, regular, 10);
  }
  if (content.experiences.length) {
    sectionTitle('Experience');
    for (const e of content.experiences) experience(e);
  }
  if (content.education.length) {
    sectionTitle('Education');
    for (const ed of content.education) bullet(ed);
  }
  if (content.skills.length) {
    sectionTitle('Skills');
    paragraph(content.skills.join(', '), regular, 10);
  }

  return doc.save();
}
