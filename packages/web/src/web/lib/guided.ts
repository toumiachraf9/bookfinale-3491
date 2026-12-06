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
  return 140 + Math.min(count, 15)*96 + punctuation;
}

const cache = new WeakMap<PdfDocument, Map<number, Promise<string[]>>>();
async function pdfText(doc: PdfDocument, page: number) {
  const pdfPage = await doc.getPage(page);
  const content = await pdfPage.getTextContent();
  const lines: string[] = [];
  let line = "", prevY: number | null = null, last: { x: number; w: number } | null = null;
  for (const item of content.items) {
    if (!("str" in item)) continue;
    const x = item.transform[4] ?? 0, y = item.transform[5] ?? 0;
    const shifted = prevY !== null && Math.abs(y - prevY) > Math.max(item.height * .38, 2);
    if (shifted && line.trim()) { lines.push(line.trim()); line = ""; last = null; }
    if (item.str && line && last && x - last.x - last.w > Math.max(1.1, item.height*.13) && !/\s$/.test(line) && !/^\s/.test(item.str)) line += " ";
    line += item.str;
    last = { x, w: item.width }; prevY = y;
    if (item.hasEOL && line.trim()) { lines.push(line.trim()); line = ""; last = null; }
  }
  if (line.trim()) lines.push(line.trim());
  return [lines.join(" ").replace(/(\p{L})-\s+(?=\p{Ll})/gu, "$1").replace(/\s+/g," ").trim()].filter(Boolean);
}

export function readingText(doc: PdfDocument | null, page: number): Promise<string[]> {
  if (!doc) return Promise.resolve(SAMPLE_PAGES[page-1]?.map((p) => p.replace(/_/g, "")) ?? []);
  let pages = cache.get(doc);
  if (!pages) { pages = new Map(); cache.set(doc, pages); }
  const existing = pages.get(page);
  if (existing) return existing;
  if (pages.size >= 8) pages.delete(pages.keys().next().value!);
  const load = pdfText(doc, page).catch((error) => { pages.delete(page); throw error; });
  pages.set(page, load);
  return load;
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
