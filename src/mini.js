// The small window: time left, the cue, and Pause / Next, nothing else.
//
// In Chrome and Edge it is a Document Picture-in-Picture window, which
// floats above every other app, so it stays visible while sharing a screen
// or presenting. Other desktop browsers get an ordinary small popup. In the
// Windows app the app window itself shrinks into a compact, always-on-top
// window in the top-right corner, showing the same layout.

const SIZE = { width: 320, height: 210 };

export function createMini({ template, compactHost, desktop, onAction, onKey, onClose }) {
  let win = null; // picture-in-picture or popup window
  let parts = null; // elements of the open small window
  let compact = false;

  const isOpen = () => compact || Boolean(win && !win.closed);

  function build(doc) {
    const root = doc.importNode(template.content, true);
    const found = {};
    root.querySelectorAll("[data-part]").forEach((el) => (found[el.dataset.part] = el));
    for (const name of ["pause", "next", "expand"]) {
      found[name].addEventListener("click", () => onAction(name));
    }
    return { root, found };
  }

  async function open() {
    if (isOpen()) {
      win?.focus();
      return true;
    }
    if (desktop) {
      const { root, found } = build(document);
      compactHost.replaceChildren(root);
      compactHost.hidden = false;
      document.body.classList.add("compact");
      parts = found;
      compact = true;
      await desktop.setCompact(true);
      return true;
    }
    try {
      win = "documentPictureInPicture" in window
        ? await window.documentPictureInPicture.requestWindow(SIZE)
        : window.open("", "meeting-timer-mini", `popup,width=${SIZE.width},height=${SIZE.height}`);
    } catch {
      win = null;
    }
    if (!win) return false;
    const doc = win.document;
    doc.title = "Meeting Timer";
    const meta = doc.createElement("meta");
    meta.name = "viewport";
    meta.content = "width=device-width, initial-scale=1";
    const link = doc.createElement("link");
    link.rel = "stylesheet";
    link.href = new URL("styles.css", document.baseURI).href;
    doc.head.append(meta, link);
    doc.body.className = "mini-window";
    const { root, found } = build(doc);
    doc.body.replaceChildren(root);
    parts = found;
    win.addEventListener("keydown", onKey);
    win.addEventListener("pagehide", () => close());
    return true;
  }

  function close() {
    if (!isOpen() && !win) return;
    if (compact) {
      compact = false;
      document.body.classList.remove("compact");
      compactHost.hidden = true;
      compactHost.replaceChildren();
      desktop.setCompact(false);
    } else {
      const w = win;
      win = null;
      if (w && !w.closed) w.close();
    }
    parts = null;
    onClose();
  }

  function body() {
    if (compact) return document.body;
    return win && !win.closed ? win.document.body : null;
  }

  function render(snap, text) {
    if (win && win.closed) close(); // in case pagehide was missed
    if (!parts) return;
    parts.label.textContent = text.label;
    parts.clock.textContent = text.clock;
    parts.line.textContent = text.miniLine;
    parts.fill.style.width = `${snap.progress * 100}%`;
    parts.pause.textContent = snap.started ? text.pause : "Start";
    parts.next.textContent = text.miniNext;
    parts.next.hidden = !snap.turn;
    if (!compact && win) {
      const b = win.document.body;
      b.dataset.phase = document.body.dataset.phase;
      b.classList.toggle("final", snap.final);
      b.classList.toggle("over", snap.over);
      win.document.title = text.title;
    }
  }

  return { open, close, isOpen, render, body, get compact() { return compact; } };
}
