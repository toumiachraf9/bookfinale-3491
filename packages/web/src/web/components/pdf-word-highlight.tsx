import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";
import type { TextLayer } from "pdfjs-dist";
import { pdfReading, type PdfWordPart } from "../lib/guided";
import type { PdfDocument } from "../lib/pdf";

type Layer = { width: number; height: number; divs: HTMLElement[]; parts: PdfWordPart[][] };
type Box = { left: number; top: number; width: number; height: number };

export function PdfWordHighlight({ doc, page, index, canvas }: { doc: PdfDocument; page: number; index: number; canvas: RefObject<HTMLCanvasElement | null> }) {
  const layerHost = useRef<HTMLDivElement>(null), overlay = useRef<HTMLDivElement>(null);
  const [layer, setLayer] = useState<Layer | null>(null);
  const [box, setBox] = useState({ width: 0, height: 0 });
  const [marks, setMarks] = useState<{ index: number; boxes: Box[] } | null>(null);

  useEffect(() => {
    let alive = true, task: TextLayer | undefined;
    const host = layerHost.current!;
    const container = document.createElement("div");
    container.className = "pdf-text-layer";
    host.append(container);
    void Promise.all([pdfReading(doc, page), import("pdfjs-dist")]).then(async ([source, pdf]) => {
      if (!alive || !source.parts.length) return;
      const viewport = source.pdfPage.getViewport({ scale: 1 });
      container.style.setProperty("--total-scale-factor", String(viewport.userUnit));
      task = new pdf.TextLayer({ textContentSource: source.content, viewport, container });
      await task.render();
      if (alive) setLayer({ width: viewport.width, height: viewport.height, divs: task.textDivs, parts: source.parts });
    }).catch(() => {});
    return () => { alive = false; task?.cancel(); container.remove(); };
  }, [doc, page]);

  useLayoutEffect(() => {
    const el = canvas.current;
    if (!el || !layer) return;
    const observer = new ResizeObserver(([entry]) => {
      if (!entry) return;
      const { width, height } = entry.contentRect;
      const scale = Math.min(width / el.width, height / el.height);
      setBox({ width: el.width * scale, height: el.height * scale });
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, [canvas, layer]);

  useLayoutEffect(() => {
    const parts = layer?.parts[index];
    if (!layer || !parts || !box.width || !box.height) { setMarks(null); return; }
    const area = overlay.current!.getBoundingClientRect();
    if (!area.width || !area.height) return;
    const range = document.createRange();
    const boxes: Box[] = [];
    for (const { item, start, end } of parts) {
      const node = layer.divs[item]?.firstChild;
      if (!node?.textContent || end > node.textContent.length) continue;
      range.setStart(node, start);
      range.setEnd(node, end);
      for (const rect of range.getClientRects()) {
        if (!rect.width || !rect.height) continue;
        boxes.push({ left: (rect.left - area.left) / area.width * 100, top: (rect.top - area.top) / area.height * 100,
          width: rect.width / area.width * 100, height: rect.height / area.height * 100 });
      }
    }
    setMarks({ index, boxes });
  }, [box, index, layer]);

  return <div ref={overlay} className="pdf-word-overlay" aria-hidden="true" style={box}>
    <div ref={layerHost} className="pdf-layer-host" style={layer ? { transform: `scale(${box.width / layer.width}, ${box.height / layer.height})` } : undefined}/>
    {marks?.index === index && marks.boxes.map((rect, i) => <i key={i} className="pdf-word-mark" data-word-index={index}
      style={{ left: `${rect.left}%`, top: `${rect.top}%`, width: `${rect.width}%`, height: `${rect.height}%` }}/>) }
  </div>;
}
