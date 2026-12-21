import { useEffect, useRef, useState } from "preact/hooks";
import type { Citation } from "../../src/core/types";

interface Props {
  url: string | null;
  mime: string;
  citations: Citation[];
  active: number | null;
  onHover: (n: number | null) => void;
  scanning: boolean;
}

/** Renders the invoice (image, or PDF pages via pdf.js) with numbered citation boxes where each value was read. */
export function DocView({ url, mime, citations, active, onHover, scanning }: Props) {
  const [pages, setPages] = useState<{ src: string; w: number; h: number }[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const alive = useRef(true);

  useEffect(() => {
    alive.current = true;
    setPages(null); setErr(null);
    if (!url) return;
    if (!mime.includes("pdf")) { setPages([{ src: url, w: 0, h: 0 }]); return; }
    (async () => {
      try {
        const pdfjs = await import("pdfjs-dist");
        const worker = (await import("pdfjs-dist/build/pdf.worker.min.mjs?url")).default;
        pdfjs.GlobalWorkerOptions.workerSrc = worker;
        const doc = await pdfjs.getDocument({ url, isEvalSupported: false }).promise;
        const out: { src: string; w: number; h: number }[] = [];
        for (let i = 1; i <= Math.min(doc.numPages, 4); i++) {
          const page = await doc.getPage(i);
          const vp = page.getViewport({ scale: 2 });
          const c = document.createElement("canvas");
          c.width = vp.width; c.height = vp.height;
          await page.render({ canvasContext: c.getContext("2d")!, viewport: vp }).promise;
          out.push({ src: c.toDataURL("image/jpeg", 0.88), w: vp.width, h: vp.height });
        }
        if (alive.current) setPages(out);
      } catch {
        if (alive.current) setErr("This PDF could not be drawn here, but it was still read.");
      }
    })();
    return () => { alive.current = false; };
  }, [url, mime]);

  if (!url) {
    return (
      <div class="paper"><div class="nodoc">
        The original file is not kept on the server. It shows here only in the tab that uploaded it.<br />Fields, citations and the audit log are below.
      </div></div>
    );
  }

  return (
    <div class="paper" aria-label="Invoice with citations">
      {err && <div class="nodoc">{err}</div>}
      {!pages && !err && <div class="nodoc">Drawing the document…</div>}
      {pages?.map((p, i) => (
        <div class="pg" key={i}>
          <img src={p.src} alt={`Invoice page ${i + 1}`} />
          {citations.filter((c) => c.source.page === i + 1 && c.source.box).map((c) => {
            const [x1, y1, x2, y2] = c.source.box!;
            return (
              <div
                key={`${c.field}-${c.n}`}
                class={`hl ${c.tone === "warn" ? "w" : ""} ${active === c.n ? "on" : ""}`}
                style={{ left: `${x1 * 100}%`, top: `${y1 * 100}%`, width: `${(x2 - x1) * 100}%`, height: `${(y2 - y1) * 100}%` }}
                title={`${c.n} · ${c.label}`}
                onMouseEnter={() => onHover(c.n)}
                onMouseLeave={() => onHover(null)}
              >
                <i>{c.n}</i>
              </div>
            );
          })}
          {scanning && i === 0 && <div class="scan" />}
        </div>
      ))}
    </div>
  );
}
