import { syllable } from "syllable";
import type { PdfDocument } from "./pdf";
import { SAMPLE_PAGES } from "./sample";

const french = /^(les|des|une|est|que|qui|dans|pour|avec|elle|vous|nous|sont|mais|aux|cette|comme|tout|il|du|sur|par|pas|leur|été|était|être)$/iu;
const english = /^(the|and|you|was|were|with|that|what|which|this|for|from|she|they|her|his|not|there|have|has|are|but|would|could|of|to|it)$/i;

export function frenchSyllables(word: string) {
  const normalized = word.toLowerCase().replace(/^.*[’']/u, "").replace(/qu/g, "q").replace(/([gq])u(?=[aeiouéèê])/gu, "$1");
  const stem = normalized.replace(/(?:es?|e?s)$/u, (suffix, index) => index > 2 && /e/.test(suffix) ? "" : suffix);
  return Math.max(1, (stem.match(/[aeiouyàâäéèêëîïôöùûüÿœæ]+/gu) || []).reduce((n, vowels) => n + (/[ïüë]/u.test(vowels) && vowels.length > 1 ? 2 : 1), 0));
}

export function wordDuration(token: string, language: "fr" | "en") {
  const words = token.match(/[\p{L}\p{N}]+(?:[’'-][\p{L}\p{N}]+)*/gu) ?? [];
  const count = Math.max(1, words.reduce((sum, word) => sum + (language === "fr" ? frenchSyllables(word) : syllable(word)), 0));
  const punctuation = /[.!?…][»”’"')\]]*$/u.test(token) ? 310 : /[,;:—][»”’"')\]]*$/u.test(token) ? 145 : 0;
  return Math.round(1.30 * (140 + Math.min(count, 15)*96 + punctuation));
}

export type PdfWordPart = { item: number; start: number; end: number };

async function extractPdfReading(doc: PdfDocument, page: number) {
  const pdfPage = await doc.getPage(page);
  const content = await pdfPage.getTextContent();
  const runs: { item: number; start: number; end: number }[] = [];
  let raw = "", itemIndex = -1, prevY: number | null = null;
  let last: { x: number; w: number } | null = null;
  const breakLine = () => { if (raw && !/\s$/.test(raw)) raw += " "; last = null; };
  for (const item of content.items) {
    if (!("str" in item)) continue;
    itemIndex++;
    const x = item.transform[4] ?? 0, y = item.transform[5] ?? 0;
    if (prevY !== null && Math.abs(y - prevY) > Math.max(item.height * .38, 2)) breakLine();
    if (item.str && last && x - last.x - last.w > Math.max(1.1, item.height*.13) && !/\s$/.test(raw) && !/^\s/.test(item.str)) raw += " ";
    if (item.str) {
      runs.push({ item: itemIndex, start: raw.length, end: raw.length + item.str.length });
      raw += item.str;
    }
    last = { x, w: item.width }; prevY = y;
    if (item.hasEOL) breakLine();
  }
  const words: string[] = [], parts: PdfWordPart[][] = [];
  let runIndex = 0, previous = "";
  for (const token of raw.matchAll(/\S+/g)) {
    const start = token.index, end = start + token[0].length;
    const wordParts: PdfWordPart[] = [];
    while (runs[runIndex] && runs[runIndex]!.end <= start) runIndex++;
    for (let i = runIndex; runs[i] && runs[i]!.start < end; i++) {
      const run = runs[i]!;
      wordParts.push({ item: run.item, start: Math.max(0, start - run.start), end: Math.min(end, run.end) - run.start });
    }
    // Keep both printed fragments when a hyphenated word is read as one token.
    if (/\p{L}-$/u.test(previous) && /^\p{Ll}/u.test(token[0])) {
      words[words.length - 1] = words[words.length - 1]!.slice(0, -1) + token[0];
      parts[parts.length - 1]!.push(...wordParts);
    } else { words.push(token[0]); parts.push(wordParts); }
    previous = token[0];
  }
  return { pdfPage, content, parts, paragraphs: words.length ? [words.join(" ")] : [] };
}

const cache = new WeakMap<PdfDocument, Map<number, ReturnType<typeof extractPdfReading>>>();
export function pdfReading(doc: PdfDocument, page: number) {
  let pages = cache.get(doc);
  if (!pages) { pages = new Map(); cache.set(doc, pages); }
  const existing = pages.get(page);
  if (existing) return existing;
  if (pages.size >= 8) pages.delete(pages.keys().next().value!);
  const load = extractPdfReading(doc, page).catch((error) => { pages.delete(page); throw error; });
  pages.set(page, load);
  return load;
}

export async function readingText(doc: PdfDocument | null, page: number): Promise<string[]> {
  if (!doc) return SAMPLE_PAGES[page-1]?.map((p) => p.replace(/_/g, "")) ?? [];
  return (await pdfReading(doc, page)).paragraphs;
}

export function prepareReading(paragraphs: string[], sample: boolean) {
  const lines = paragraphs.map((p) => p.match(/\S+/g) ?? []).filter((p) => p.length);
  const words = lines.flat();
  const vocabulary = words.map((w) => w.replace(/[^\p{L}]/gu, ""));
  const fr = vocabulary.filter((word) => french.test(word)).length;
  const en = vocabulary.filter((word) => english.test(word)).length;
  const accented = vocabulary.filter((word) => /[àâçéèêîôùœ]/iu.test(word)).length;
  const lang = sample ? "en" : fr + accented*.75 > en ? "fr" : "en";
  let length = 0;
  const ends = words.map((word) => length += wordDuration(word, lang));
  return { lines, ends, length, lang };
}

export function wordAt(ends: number[], elapsed: number) {
  let left = 0, right = ends.length;
  while (left < right) {
    const middle = (left + right) >>> 1;
    if (elapsed < ends[middle]!) right = middle;
    else left = middle + 1;
  }
  return left;
}
