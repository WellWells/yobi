import * as path from 'node:path';
import { FlowUserError } from '../userError';

type PDFDocumentProxy = Awaited<ReturnType<typeof import('unpdf').getDocumentProxy>>;
type PDFPageProxy = Awaited<ReturnType<PDFDocumentProxy['getPage']>>;

export interface PdfLimits {
  maxPages: number;
  maxChars: number;
}

export const PDF_LIMITS: PdfLimits = { maxPages: 500, maxChars: 500_000 };

const PDF_MAGIC = '%PDF-';

export function isPdfFile(filePath: string, bytes: Uint8Array): boolean {
  if (path.extname(filePath).toLowerCase() === '.pdf') return true;
  return Buffer.from(bytes.subarray(0, PDF_MAGIC.length)).toString('latin1') === PDF_MAGIC;
}

export function pdfPageMarker(page: number): string {
  return `--- page ${page} ---`;
}

const KANGXI_RADICALS = /[⼀-⿕]/g;

function cleanPageText(text: string): string {
  return text
    .replace(KANGXI_RADICALS, (radical) => radical.normalize('NFKC'))
    .replace(/\0/g, '')
    .replace(/[^\S\n]+\n/g, '\n')
    .trim();
}

async function pageText(page: PDFPageProxy): Promise<string> {
  const content = await page.getTextContent();
  return content.items
    .map((item) => ('str' in item ? `${item.str}${item.hasEOL ? '\n' : ''}` : ''))
    .join('');
}

async function showsText(page: PDFPageProxy, textOps: ReadonlySet<number>): Promise<boolean> {
  const list = await page.getOperatorList();
  return list.fnArray.some((fn) => textOps.has(fn));
}

const TEXT_PROBE_PAGES = 3;

function pdfError(err: unknown, name: string): FlowUserError {
  const kind = err instanceof Error ? err.name : '';
  if (kind === 'PasswordException') {
    return new FlowUserError('flow.error.pdfPassword', { name }, `file_read: "${name}" is password-protected; it can't be opened without the password.`);
  }
  const detail = err instanceof Error ? err.message : String(err);
  return new FlowUserError('flow.error.pdfInvalid', { name }, `file_read: "${name}" is not a readable PDF (${detail}).`);
}

export async function readPdfText(bytes: Uint8Array, name: string, limits: PdfLimits = PDF_LIMITS): Promise<string> {
  const { getDocumentProxy, getResolvedPDFJS } = await import('unpdf');
  let pdf: PDFDocumentProxy;
  try {
    pdf = await getDocumentProxy(new Uint8Array(bytes), { verbosity: 0, disableFontFace: true });
  } catch (err) {
    throw pdfError(err, name);
  }
  try {
    const total = pdf.numPages;
    const sections: string[] = [];
    const emptyPages: number[] = [];
    let chars = 0;
    let lastPage = 0;
    let cut = false;
    for (let n = 1; n <= Math.min(total, limits.maxPages); n++) {
      const page = await pdf.getPage(n);
      let text = cleanPageText(await pageText(page));
      page.cleanup();
      if (!text) emptyPages.push(n);
      if (chars + text.length > limits.maxChars) {
        text = text.slice(0, Math.max(0, limits.maxChars - chars)).trimEnd();
        cut = true;
      }
      chars += text.length;
      lastPage = n;
      sections.push(text ? `${pdfPageMarker(n)}\n${text}` : pdfPageMarker(n));
      if (cut) break;
      await new Promise((resolve) => setImmediate(resolve));
    }
    if (chars === 0) {
      const { OPS } = await getResolvedPDFJS();
      const textOps = new Set<number>([OPS.showText, OPS.showSpacedText, OPS.nextLineShowText, OPS.nextLineSetSpacingShowText]);
      for (const n of emptyPages.slice(0, TEXT_PROBE_PAGES)) {
        if (await showsText(await pdf.getPage(n), textOps)) {
          throw new FlowUserError('flow.error.pdfFontUnreadable', { name }, `file_read: "${name}" draws its text with fonts that carry no character mapping, so the text can't be read.`);
        }
      }
      throw new FlowUserError('flow.error.pdfNoText', { name }, `file_read: "${name}" has no text layer — its pages are scanned images, so there is no text to read.`);
    }
    if (cut || lastPage < total) sections.push(`--- truncated: text ends at page ${lastPage} of ${total} ---`);
    return sections.join('\n\n');
  } catch (err) {
    throw err instanceof FlowUserError ? err : pdfError(err, name);
  } finally {
    await pdf.loadingTask.destroy();
  }
}
