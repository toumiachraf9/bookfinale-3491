import type { PDFDocumentProxy } from "pdfjs-dist";
export type PdfDocument = PDFDocumentProxy;
export async function openPdf(source: Uint8Array | string) {
  const pdf = await import("pdfjs-dist");
  const worker = await import("pdfjs-dist/build/pdf.worker.min.mjs?url");
  pdf.GlobalWorkerOptions.workerSrc = worker.default;
  const task = pdf.getDocument({ ...(typeof source === "string" ? { url: source } : { data: source }), isEvalSupported: false });
  try { return await task.promise; }
  catch (error) { void task.destroy(); throw error; }
}
