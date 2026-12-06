import { type FormEvent, type ReactNode, useEffect, useRef, useState } from "react";
import { ArrowDownToLine, BookOpen, BookOpenText, Check, ChevronRight, CircleHelp, Columns2, FileText, Link2, List, LoaderCircle, Maximize, Minimize, PanelTop, Play, Upload, Users, X } from "lucide-react";
import { GuideControls, useGuidedReading } from "../components/guided-reading";
import { FolioBook, Ornament } from "../components/folio-book";
import { useFolio } from "../hooks/use-folio";
import { CHAPTERS } from "../lib/sample";
import "../folio.css";

function Modal({ title, kicker, children, onClose }: { title: string; kicker: string; children: ReactNode; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { ref.current?.setAttribute("closedby", "any"); ref.current?.showModal(); }, []);
  return <dialog className="folio-modal" ref={ref} aria-labelledby="dialog-title" onCancel={(e) => { e.preventDefault(); onClose(); }}>
    <button className="close-modal" onClick={onClose} aria-label="Close dialog"><X size={19}/></button>
    <span className="modal-kicker">{kicker}</span><h2 id="dialog-title">{title}</h2><Ornament/>{children}
  </dialog>;
}

export default function Index() {
  const [narrow, setNarrow] = useState(() => matchMedia("(max-width: 690px)").matches);
  const [layout, setLayout] = useState<"single"|"spread"|null>(null);
  const single = layout ? layout === "single" : narrow;
  const [focus, setFocus] = useState(false);
  const [dialog, setDialog] = useState<"share"|"contents"|"jump"|"help"|null>(null);
  const [jump, setJump] = useState("");
  const [copied, setCopied] = useState(false);
  const input = useRef<HTMLInputElement>(null), shareInput = useRef<HTMLInputElement>(null);
  const f = useFolio(single);
  const { book, status, page, flip, busy } = f;
  const first = single ? page : page - (page + 1) % 2;
  const last = Math.min(book.total, first + (single ? 0 : 1));
  const prev = first > 1, next = last < book.total;
  const spread = first === last ? String(first) : `${first}–${last}`;
  const progress = Math.round(last / book.total * 100);
  const connected = !f.room || status === "synced";
  const guide = useGuidedReading({ session: f.guided, page, total: book.total, doc: book.doc, connected, clock: f.guidedClock, advance: (rev) => void f.guide("advance", rev) });
  const enabled = (!f.room || status === "synced") && !f.guided;
  const onPrev = () => { if (enabled && prev) void f.turn(first - (single ? 1 : 2)); };
  const onNext = () => { if (enabled && next) void f.turn(first + (single ? 1 : 2)); };
  const close = () => setDialog(null);
  useEffect(() => { if (f.guided) setDialog(null); }, [f.guided]);
  useEffect(() => {
    const q = matchMedia("(max-width: 690px)");
    const update = () => { setNarrow(q.matches); setLayout(null); };
    q.addEventListener("change", update);
    return () => q.removeEventListener("change", update);
  }, []);
  useEffect(() => {
    const keys = (e: KeyboardEvent) => {
      if (dialog || f.guided || e.ctrlKey || e.metaKey || e.altKey || (e.target instanceof HTMLElement && e.target.closest("input,textarea,select,[contenteditable=true]"))) return;
      if (e.key === "ArrowLeft") { e.preventDefault(); onPrev(); }
      if (e.key === "ArrowRight") { e.preventDefault(); onNext(); }
      if (e.key === "f" || e.key === "F") setFocus((v) => !v);
      if (e.key === "Escape") setFocus(false);
    };
    window.addEventListener("keydown", keys);
    return () => window.removeEventListener("keydown", keys);
  });
  const jumpPage = (e: FormEvent) => { e.preventDefault(); const target = Number(jump); if (target >= 1 && target <= book.total && Number.isInteger(target)) { void f.turn(target); close(); } };
  async function copy() {
    try { await navigator.clipboard.writeText(location.href); }
    catch { shareInput.current?.select(); if (!document.execCommand("copy")) { f.setNotice("Select and copy the invitation link manually."); return; } }
    setCopied(true); window.setTimeout(() => setCopied(false), 2100);
  }

  return <div className={`folio ${focus ? "focus-mode" : ""}`}>
    <header className="topbar">
      <div className="identity"><span className="brand-icon"><BookOpen size={22} strokeWidth={1.45}/></span><span className="brand">Folio<span>.</span></span><span className="brand-rule"/><span className="brand-subtitle">THE READING ROOM</span></div>
      <div className="header-actions">
        <input type="file" aria-label="Choose a PDF file" ref={input} accept=".pdf,application/pdf" hidden onChange={(e) => { const file = e.currentTarget.files?.[0]; e.currentTarget.value = ""; if (file) void f.chooseFile(file); }}/>
        <button className="quiet-button" disabled={!!busy || !!guide} onClick={() => input.current?.click()}><Upload size={16}/><span>Open PDF</span></button>
        <button className="gold-button" disabled={!!guide} onClick={() => { setCopied(false); setDialog("share"); }}><Users size={17}/><span>{f.room ? "Invite Readers" : "Read Together"}</span></button>
      </div>
    </header>

    <main className="desk">
      <div className="book-heading">
        <div className="eyebrow"><i/><BookOpenText size={13} strokeWidth={1.7}/><span>NOW READING</span><i/></div>
        <h1 title={book.title}>{book.title}</h1>
        <div className="byline">{book.doc ? <><FileText size={13}/> PDF document</> : <>Lewis Carroll <span/> Illustrated by John Tenniel</>}</div>
      </div>
      <FolioBook guide={guide} page={first} flip={flip} doc={book.doc} total={book.total} single={single} previous={prev && enabled && !busy} next={next && enabled && !busy} onPrev={onPrev} onNext={onNext}/>
      <div className={`reader-controls ${guide ? "guide-controls" : ""}`} aria-label={guide ? "Commandes de lecture guidée" : "Reading controls"}>
        {guide ? <GuideControls guide={guide} paused={f.guided?.pausedAt != null} connected={connected} busy={f.guideBusy} notice={f.notice} stop={() => void f.guide("stop")} togglePause={() => void f.guide(f.guided?.pausedAt == null ? "pause" : "resume")}/> : <>
        <div className="tools-left">
          <button className="guide-play" title="Démarrer la lecture guidée" aria-label="Démarrer la lecture guidée" disabled={!enabled || !!busy || f.guideBusy} onClick={() => void f.guide("start")}>{f.guideBusy && !f.guided ? <LoaderCircle size={15} className="spin"/> : <Play size={15} fill="currentColor"/>}<span>Lecture guidée</span></button>
          <span className="control-rule"/>
          <button className="tool" title="Contents" aria-label="Contents" onClick={() => setDialog("contents")}><List size={18}/></button>
          <span className="control-rule"/>
          <button className="tool" title={single ? "Switch to two-page view" : "Switch to single-page view"} aria-label={single ? "Switch to two-page view" : "Switch to single-page view"} onClick={() => setLayout(single ? "spread" : "single")}>{single ? <PanelTop size={17}/> : <Columns2 size={17}/>}</button>
        </div>
        <div className="page-progress">
          <button className="page-label" disabled={!enabled || !!busy} aria-label={`Go to page; currently ${spread} of ${book.total}`} onClick={() => { setJump(String(page)); setDialog("jump"); }}><strong>{spread}</strong><span> / {book.total}</span></button>
          <input type="range" aria-label="Reading progress" min="1" max={book.total} value={page} disabled={!enabled || !!busy || book.total === 1} onChange={(e) => { if (!f.room) void f.turn(Number(e.currentTarget.value)); }} onPointerUp={(e) => { if (f.room) { const b=e.currentTarget.getBoundingClientRect(); const pct=Math.min(1,Math.max(0,(e.clientX-b.left)/b.width)); void f.turn(1+Math.round(pct*(book.total-1))); } }} onKeyDown={(e) => { if (!f.room || !["ArrowLeft","ArrowRight","Home","End"].includes(e.key)) return; e.preventDefault(); e.stopPropagation(); void f.turn(e.key === "Home" ? 1 : e.key === "End" ? book.total : page + (e.key === "ArrowLeft" ? -1 : 1)); }} style={{ "--read": `${progress}%` } as React.CSSProperties}/>
        </div>
        <div className="tools-right"><span className="percent">{progress}% read</span><span className="control-rule"/><button className="tool" title={focus ? "Exit focus mode (F)" : "Focus mode (F)"} aria-label={focus ? "Exit focus mode" : "Focus mode"} onClick={() => setFocus((v) => !v)}>{focus ? <Minimize size={17}/> : <Maximize size={17}/>}</button></div>
        </>}
      </div>
      <div className="reading-hint" style={guide ? { visibility: "hidden" } : undefined}><kbd>←</kbd><kbd>→</kbd><span className="desktop-hint">Use arrow keys to turn pages</span><span className="touch-hint">Swipe or tap a corner to turn a page</span></div>
    </main>

    <footer className="statusbar">
      <div className="presence" aria-live="polite"><span className={`presence-dot ${status}`}/><strong>{status === "solo" ? "Solo reading" : status === "synced" ? `${f.active} ${f.active === 1 ? "reader" : "readers"} in room` : status === "connecting" ? "Connecting to room…" : status === "missing" ? "Room unavailable" : "Reconnecting…"}</strong><span className="footer-sep"/><span className="presence-detail">{status === "solo" ? "Your private reading space" : status === "synced" ? "Pages synced" : "Shared reading"}</span></div>
      <button className="help-button" disabled={!!guide} aria-label="Reading shortcuts" onClick={() => setDialog("help")}><CircleHelp size={15}/><span>Reading shortcuts</span></button>
    </footer>

    {!dialog && !f.guided && (busy || f.notice) && <div className="reader-notice">{busy && <LoaderCircle size={17} className="spin"/>}<output>{busy || f.notice}</output>{!busy && <button aria-label="Dismiss message" onClick={() => f.setNotice("")}><X size={16}/></button>}</div>}
    {!f.guided && dialog === "share" && <Modal title="Read together" kicker="THE READING ROOM" onClose={close}>
      {status === "missing" ? <><p>This invitation is no longer available. Return to solo reading to start a new room.</p><button className="modal-primary" onClick={() => { f.leave(); close(); }}>Return to solo reading</button></> : f.room ? <>
        <p>Share the link with your reading companions. Anyone with the link can join and turn pages for the room.</p>
        <div className="invite-link"><Link2 size={17}/><input aria-label="Invitation link" ref={shareInput} value={location.href} readOnly onFocus={(e) => e.target.select()}/></div>
        <button className="modal-primary" onClick={() => void copy()}>{copied ? <Check size={17}/> : <Link2 size={17}/>} {copied ? "Link copied" : "Copy invitation link"}</button>
        <button className="modal-secondary" disabled={!!busy} onClick={() => { f.leave(); close(); }}>Leave shared room</button>
      </> : <><p>Make a room for this book and send the link to your friends. When anyone turns a page, everyone follows.</p>{book.doc && <p className="small-note">Your PDF will be available to anyone with the invitation link.</p>}<button className="modal-primary" disabled={!!busy} onClick={() => void f.create()}>{busy ? <LoaderCircle className="spin" size={17}/> : <Users size={17}/>} {busy || "Create a reading room"}</button></>}
      {f.notice && <output className="dialog-notice">{f.notice}</output>}
    </Modal>}
    {!f.guided && dialog === "contents" && <Modal title={book.doc ? "Pages" : "Table of contents"} kicker={book.doc ? "YOUR PDF" : "THE SAMPLE EDITION"} onClose={close}>
      {book.doc ? <><p>{book.title} · {book.total} {book.total === 1 ? "page" : "pages"}</p><button className="modal-primary" disabled={!enabled} onClick={() => { setJump(String(page)); setDialog("jump"); }}><ArrowDownToLine size={17}/> Go to a page</button></> : <><p>A sample edition featuring the first two chapters of Lewis Carroll’s novel.</p><ol className="chapter-list">{CHAPTERS.map((chapter) => <li key={chapter.page}><button disabled={!enabled} onClick={() => { void f.turn(chapter.page); close(); }}><span>{chapter.number}</span><strong>{chapter.title}</strong><small>{chapter.page}</small><ChevronRight size={15}/></button></li>)}</ol></>}
    </Modal>}
    {!f.guided && dialog === "jump" && <Modal title="Go to page" kicker="TURN TO A PAGE" onClose={close}><form className="jump-form" onSubmit={jumpPage}><label htmlFor="page-number">Page number <span>of {book.total}</span></label><input id="page-number" aria-label="Page number" type="number" value={jump} min={1} max={book.total} required onChange={(e) => setJump(e.target.value)}/><button className="modal-primary" type="submit" disabled={!enabled}>Turn to page <ChevronRight size={17}/></button></form></Modal>}
    {!f.guided && dialog === "help" && <Modal title="Reading shortcuts" kicker="MAKE YOURSELF AT HOME" onClose={close}><dl className="shortcut-list"><div><dt>Turn a page</dt><dd><kbd>←</kbd> <kbd>→</kbd></dd></div><div><dt>Toggle focus mode</dt><dd><kbd>F</kbd></dd></div><div><dt>Exit focus or close a dialog</dt><dd><kbd>Esc</kbd></dd></div></dl><p>You can also tap a page corner or swipe across the book on a touch screen.</p></Modal>}
  </div>;
}
