import { useEffect, useRef, useState } from "react";
import { BookOpenText, LoaderCircle, Square, Users } from "lucide-react";
import type { GuidedState } from "../hooks/use-folio";
import { prepareReading, readingText, wordAt } from "../lib/guided";
import type { PdfDocument } from "../lib/pdf";
import { Ornament } from "./folio-book";

type TextState = ReturnType<typeof prepareReading>;

export function GuidedReading({ session, page, total, doc, title, shared, connected, clock, advance, stop, busy, notice }: {
  session: GuidedState; page: number; total: number; doc: PdfDocument | null; title: string; shared: boolean; connected: boolean;
  clock: () => number; advance: (revision: number) => void; stop: () => void; busy: boolean; notice: string;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => { dialog.current?.showModal(); }, []);
  return <dialog ref={dialog} className="folio-modal guide-modal" aria-labelledby="guided-title" onCancel={(event) => event.preventDefault()}>
    <header className="guide-header">
      <div><span className="modal-kicker"><BookOpenText size={14}/> LECTURE GUIDÉE</span><h2 id="guided-title" title={title}>{title}</h2></div>
      {shared && <span className="guide-sync"><Users size={14}/><span>{connected ? "Synchronisée" : "Reconnexion…"}</span></span>}
    </header>
    <Ornament/>
    <GuidePage key={session.revision} {...{ session, page, total, doc, connected, clock, advance }}/>
    <footer className="guide-footer"><span>Page {page} / {total}</span><button className="guide-stop" type="button" disabled={busy || !connected} onClick={stop}>{busy ? <LoaderCircle size={15} className="spin"/> : <Square size={13}/>} Arrêter</button></footer>
    {notice && <output className="dialog-notice">{notice}</output>}
  </dialog>;
}

function GuidePage({ session, page, total, doc, connected, clock, advance }: { session: GuidedState; page: number; total: number; doc: PdfDocument | null; connected: boolean; clock: () => number; advance: (revision: number) => void }) {
  const [elapsed, setElapsed] = useState(() => clock() - session.at);
  const [text, setText] = useState<TextState | null>(null);
  const [failed, setFailed] = useState(false);
  const advanceRef = useRef(advance);
  advanceRef.current = advance;
  const scroller = useRef<HTMLDivElement>(null), highlight = useRef<HTMLElement>(null);

  useEffect(() => {
    let current = true;
    void readingText(doc, page).then((paragraphs) => { if (current) setText(prepareReading(paragraphs, !doc)); }).catch(() => { if (current) setFailed(true); });
    if (page < total) void readingText(doc, page+1).catch(() => {});
    return () => { current = false; };
  }, [doc, page, total]);

  useEffect(() => {
    let timer: number | undefined, attempted = -Infinity;
    const tick = () => {
      const now = clock();
      const time = now - session.at;
      setElapsed(time);
      const duration = text?.length || (text || failed ? 2300 : Infinity);
      if (connected && time >= duration && now - attempted > 1800) {
        attempted = now;
        advanceRef.current(session.revision);
      }
      timer = window.setTimeout(tick, 46);
    };
    tick();
    return () => window.clearTimeout(timer);
  }, [session, text, failed, clock, connected]);

  const count = Math.ceil(-elapsed / 1000);
  const index = !text || elapsed < 0 ? -1 : Math.min(wordAt(text.ends, elapsed), text.ends.length - 1);
  useEffect(() => {
    const target = highlight.current, area = scroller.current;
    if (!target || !area) return;
    const a = area.getBoundingClientRect(), w = target.getBoundingClientRect();
    if (w.bottom > a.bottom - 32 || w.top < a.top + 12) area.scrollTo({ top: area.scrollTop + w.top - a.top - a.height*.36, behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth" });
  }, [index]);

  let offset = 0;
  const countdown = session.countdown && elapsed < 0;
  return <>
    <div className="guide-paper" aria-busy={!text && !failed}>
      {countdown ? <div className="guide-center guide-countdown">
        <span>LA LECTURE COMMENCE DANS</span>
        <output className="guide-count" key={count}>{count <= 3 ? count : "·"}</output>
        <div className="guide-dots" aria-hidden="true">{[1,2,3].map((n) => <i key={n} className={n <= count ? "lit" : ""}/>)}</div>
      </div> : !text && !failed ? <div className="guide-center"><LoaderCircle className="spin" size={25}/><span>PRÉPARATION DU TEXTE</span></div> : !text?.length ? <div className="guide-center"><BookOpenText size={28}/><p>{failed ? "Impossible d’extraire le texte de cette page." : "Cette page ne contient pas de texte sélectionnable."}</p><span>{page < total ? "PASSAGE À LA PAGE SUIVANTE" : "DERNIÈRE PAGE"}</span></div> :
        <div className="guide-text" lang={text.lang} ref={scroller}>
          {text.lines.map((line, row) => <p key={row}>{line.map((word) => {
            const position = offset++;
            return <span key={position}>{position === index ? <mark ref={highlight} data-word-index={position}>{word}</mark> : word}{" "}</span>;
          })}</p>)}
        </div>}
    </div>
    <div className="guided-progress" aria-hidden="true"><span style={{ width: `${text?.ends.length && index >= 0 ? (index + 1) / text.ends.length * 100 : 0}%` }}/></div>
  </>;
}
