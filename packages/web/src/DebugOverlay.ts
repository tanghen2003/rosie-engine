// A small debug panel over the page for any game run by a ReplaySession: frame, state
// hash, frames per second, work time per animation frame (median and p95), record size,
// how far rewind can go, and replay progress. A key (default `) shows and hides it, and a
// tape file dropped on the page goes to `onTapeDrop` (the host decodes and plays it).
//
// It only reads the session, so Verify and replays are unaffected. Hidden, it costs one
// number pushed per frame. Call `frame(now, workMs)` once per animation frame.
type OverlaySession = {
  readonly harness: { readonly frame: number };
  readonly lastHash: string | undefined;
  readonly recordBytes: number;
  readonly rewindable: number;
  readonly replaying: { frame: number; hash: string } | null;
};

type OverlayElement = {
  textContent: string | null;
  hidden: boolean;
  style: { cssText: string };
  setAttribute(name: string, value: string): void;
  remove(): void;
};
type OverlayDocument = {
  createElement(tag: string): OverlayElement;
  body: { appendChild(e: OverlayElement): unknown } | null;
  addEventListener(type: string, f: (e: Event) => void): void;
  removeEventListener(type: string, f: (e: Event) => void): void;
};

type DebugOverlayOptions = {
  session: () => OverlaySession;
  // Key code (KeyboardEvent.code) that toggles the panel; null for none. Default Backquote.
  toggleKey?: string | null;
  visible?: boolean;
  // Receives the text and name of a file dropped on the page.
  onTapeDrop?: (text: string, name: string) => void;
  // Extra lines from the game (e.g. its scene), shown under the engine's.
  extra?: () => readonly string[];
  // How often the text is rewritten (ms). Default 250.
  updateMs?: number;
  document?: OverlayDocument;
};

const STYLE =
  'position:fixed;top:8px;right:8px;z-index:2147483647;margin:0;padding:6px 8px;' +
  'font:12px/1.4 ui-monospace,monospace;color:#e8f0ff;background:rgba(6,10,30,.82);' +
  'border-radius:4px;pointer-events:none;white-space:pre';
const SAMPLES = 120;

const kB = (n: number) => `${(n / 1024).toFixed(1)} kB`;

class DebugOverlay {
  private readonly el: OverlayElement;
  private readonly doc: OverlayDocument;
  private readonly work: number[] = [];
  private readonly stamps: number[] = [];
  private last = -Infinity;
  private readonly listeners: [string, (e: Event) => void][] = [];

  constructor(private readonly o: DebugOverlayOptions) {
    const doc = o.document ?? (globalThis.document as unknown as OverlayDocument);
    this.doc = doc;
    this.el = doc.createElement('pre');
    this.el.style.cssText = STYLE;
    this.el.setAttribute('aria-hidden', 'true'); // a live readout, not page content
    this.el.hidden = !(o.visible ?? false);
    doc.body?.appendChild(this.el);
    const key = o.toggleKey === undefined ? 'Backquote' : o.toggleKey;
    if (key !== null)
      this.listen('keydown', (e) => {
        const k = e as KeyboardEvent;
        if (k.code !== key || k.repeat) return;
        k.preventDefault();
        this.toggle();
      });
    const drop = o.onTapeDrop;
    if (drop) {
      this.listen('dragover', (e) => e.preventDefault());
      this.listen('drop', (e) => {
        const file = (e as DragEvent).dataTransfer?.files?.[0];
        if (!file) return;
        e.preventDefault();
        void file.text().then((text) => drop(text, file.name));
      });
    }
  }

  private listen(type: string, f: (e: Event) => void) {
    this.doc.addEventListener(type, f);
    this.listeners.push([type, f]);
  }

  get visible(): boolean {
    return !this.el.hidden;
  }
  set visible(on: boolean) {
    this.el.hidden = !on;
    this.last = -Infinity; // redraw at the next frame
  }
  toggle(): void {
    this.visible = !this.visible;
  }

  // Call once per animation frame, with the time the frame's work took (input, step,
  // present, draw) if the host measures it.
  frame(now: number, workMs?: number): void {
    this.stamps.push(now);
    if (this.stamps.length > SAMPLES) this.stamps.shift();
    if (workMs !== undefined) {
      this.work.push(workMs);
      if (this.work.length > SAMPLES) this.work.shift();
    }
    if (this.el.hidden || now - this.last < (this.o.updateMs ?? 250)) return;
    this.last = now;
    this.el.textContent = this.lines(now).join('\n');
  }

  // The text the panel shows (also for tests and logs).
  lines(now: number): string[] {
    const s = this.o.session();
    const out = [`frame ${s.harness.frame} · hash ${s.lastHash ?? '—'}`];
    const recent = this.stamps.filter((t) => now - t < 1000);
    const span = recent.length > 1 ? recent[recent.length - 1]! - recent[0]! : 0;
    const fps = span > 0 ? Math.round(((recent.length - 1) * 1000) / span) : 0;
    let perf = `${fps} fps`;
    if (this.work.length) {
      const sorted = [...this.work].sort((a, b) => a - b);
      const at = (q: number) => sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))]!;
      perf += ` · work ${at(0.5).toFixed(2)} ms, p95 ${at(0.95).toFixed(2)} ms`;
    }
    out.push(perf);
    out.push(`records ${kB(s.recordBytes)} · rewind ${s.rewindable} frames`);
    const r = s.replaying;
    if (r) out.push(`replay frame ${r.frame} · hash ${r.hash}`);
    if (this.o.extra) out.push(...this.o.extra());
    return out;
  }

  dispose(): void {
    for (const [type, f] of this.listeners) this.doc.removeEventListener(type, f);
    this.listeners.length = 0;
    this.el.remove();
  }
}

export { DebugOverlay, DebugOverlayOptions, OverlaySession, OverlayDocument, OverlayElement };
