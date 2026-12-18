import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { getDocument, GlobalWorkerOptions, TextLayer, type PDFDocumentProxy, type PDFPageProxy } from "pdfjs-dist/legacy/build/pdf.mjs";
import workerUrl from "pdfjs-dist/legacy/build/pdf.worker.min.mjs?url";
import "./pdfPages.css";

GlobalWorkerOptions.workerSrc = workerUrl;

const MAX_PAGE_WIDTH = 880;

interface Size {
  width: number;
  height: number;
}

/** One page, drawn when it is about to be seen. Its real text goes on top, invisible: it can be
 *  selected, searched with Ctrl+F and read by a screen reader. */
function PdfPage({ pdf, number, size, scale }: { pdf: PDFDocumentProxy; number: number; size: Size; scale: number }) {
  const boxRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const textRef = useRef<HTMLDivElement>(null);
  const [near, setNear] = useState(false);

  useEffect(() => {
    const observer = new IntersectionObserver(([entry]) => setNear(entry.isIntersecting), { rootMargin: "800px 0px" });
    observer.observe(boxRef.current!);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (!near) return;
    let cancelled = false;
    let stop: (() => void) | null = null;
    const text = textRef.current!;
    const canvas = canvasRef.current!;
    (async () => {
      const page: PDFPageProxy = await pdf.getPage(number);
      if (cancelled) return;
      const density = Math.min(window.devicePixelRatio || 1, 2);
      const viewport = page.getViewport({ scale: scale * density });
      canvas.width = Math.floor(viewport.width);
      canvas.height = Math.floor(viewport.height);
      const drawing = page.render({ canvas, viewport });
      text.replaceChildren();
      const layer = new TextLayer({
        textContentSource: page.streamTextContent(),
        container: text,
        viewport: page.getViewport({ scale }),
      });
      stop = () => {
        drawing.cancel();
        layer.cancel();
      };
      await Promise.all([drawing.promise, layer.render()]);
    })().catch(() => {}); // cancelled: it went off screen or the zoom changed
    return () => {
      cancelled = true;
      stop?.();
    };
  }, [near, pdf, number, scale]);

  return (
    <div
      ref={boxRef}
      data-page={number}
      role="region"
      aria-label={`Página ${number}`}
      className="pdf-page relative mx-auto bg-white shadow-pop"
      style={{ width: size.width * scale, height: size.height * scale, "--total-scale-factor": scale } as React.CSSProperties}
    >
      <canvas ref={canvasRef} aria-hidden="true" className="block h-full w-full" />
      <div ref={textRef} className="pdf-text" />
    </div>
  );
}

/** The pages of a PDF, one under the other, at the width of the window times `zoom`. */
export default function PdfPages({
  data,
  zoom,
  onPage,
  onError,
}: {
  data: Blob;
  zoom: number;
  onPage: (page: number, total: number) => void;
  onError: (message: string) => void;
}) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const [document, setDocument] = useState<{ pdf: PDFDocumentProxy; sizes: Size[] } | null>(null);
  const [available, setAvailable] = useState(0);

  useEffect(() => {
    let cancelled = false;
    let task: ReturnType<typeof getDocument> | null = null;
    (async () => {
      const bytes = new Uint8Array(await data.arrayBuffer());
      if (cancelled) return;
      task = getDocument({ data: bytes, enableXfa: false });
      const pdf = await task.promise;
      const sizes = await Promise.all(
        Array.from({ length: pdf.numPages }, async (_, i) => {
          const { width, height } = (await pdf.getPage(i + 1)).getViewport({ scale: 1 });
          return { width, height };
        }),
      );
      if (cancelled) return;
      setDocument({ pdf, sizes });
      onPage(1, pdf.numPages);
    })().catch(() => !cancelled && onError("No se pudo mostrar el documento. Descárgalo para revisarlo."));
    return () => {
      cancelled = true;
      task?.destroy();
    };
  }, [data, onPage, onError]);

  useEffect(() => {
    const observer = new ResizeObserver(([entry]) => setAvailable(entry.contentRect.width));
    observer.observe(scrollRef.current!);
    return () => observer.disconnect();
  }, []);

  function trackPage() {
    const box = scrollRef.current;
    if (!box || !document) return;
    const middle = box.getBoundingClientRect().top + box.clientHeight / 2;
    let current = 1;
    for (const page of box.querySelectorAll<HTMLElement>("[data-page]")) {
      if (page.getBoundingClientRect().top <= middle) current = Number(page.dataset.page);
    }
    onPage(current, document.sizes.length);
  }

  const widest = Math.max(1, ...(document?.sizes.map((s) => s.width) ?? []));
  const scale = (Math.min(available, MAX_PAGE_WIDTH) / widest) * zoom;

  // changing the size keeps in the middle what was being read
  const shownScale = useRef(scale);
  useLayoutEffect(() => {
    const box = scrollRef.current!;
    const half = box.clientHeight / 2;
    if (shownScale.current > 0) box.scrollTop = (box.scrollTop + half) * (scale / shownScale.current) - half;
    box.scrollLeft = (box.scrollWidth - box.clientWidth) / 2;
    shownScale.current = scale;
  }, [scale]);

  return (
    // focusable so that the arrow and page keys scroll it
    <div ref={scrollRef} onScroll={trackPage} tabIndex={0} aria-label="Documento" role="document" className="h-full overflow-auto px-3 py-4 outline-none sm:px-6 sm:py-6">
      {document && available > 0 && (
        <div className="space-y-4" style={{ minWidth: widest * scale }}>
          {document.sizes.map((size, i) => (
            <PdfPage key={i} pdf={document.pdf} number={i + 1} size={size} scale={scale} />
          ))}
        </div>
      )}
    </div>
  );
}
