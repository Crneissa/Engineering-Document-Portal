import { useEffect, useRef, useState } from "react";
import { getPdfjs, type PdfDocumentProxy, type PdfjsLib } from "@/lib/pdf-worker";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ZoomIn, ZoomOut, ChevronLeft, ChevronRight } from "lucide-react";

export interface ViewerProps {
  blob: Blob | null;
  page: number;
  onPageChange: (p: number) => void;
  searchTerm: string;
}

export function PdfViewer({ blob, page, onPageChange, searchTerm }: ViewerProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const textLayerRef = useRef<HTMLDivElement>(null);
  const [doc, setDoc] = useState<PdfDocumentProxy | null>(null);
  const pdfjsRef = useRef<PdfjsLib | null>(null);
  const [zoom, setZoom] = useState(1.2);
  const [pageInput, setPageInput] = useState(String(page));

  useEffect(() => setPageInput(String(page)), [page]);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      setDoc(null);
      if (!blob) return;
      const buf = await blob.arrayBuffer();
      const pdfjsLib = await getPdfjs();
      pdfjsRef.current = pdfjsLib;
      const task = pdfjsLib.getDocument({ data: buf });
      const d = await task.promise;
      if (!cancelled) setDoc(d);
    }
    load();
    return () => {
      cancelled = true;
    };
  }, [blob]);

  useEffect(() => {
    if (!doc) return;
    let cancelled = false;
    async function render() {
      const pageNum = Math.min(Math.max(1, page), doc!.numPages);
      const pdfPage = await doc!.getPage(pageNum);
      if (cancelled) return;
      const viewport = pdfPage.getViewport({ scale: zoom });
      const canvas = canvasRef.current!;
      const ctx = canvas.getContext("2d")!;
      const dpr = window.devicePixelRatio || 1;
      canvas.width = viewport.width * dpr;
      canvas.height = viewport.height * dpr;
      canvas.style.width = `${viewport.width}px`;
      canvas.style.height = `${viewport.height}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      await pdfPage.render({ canvasContext: ctx, viewport, canvas }).promise;

      // text layer for highlights
      const tl = textLayerRef.current!;
      tl.innerHTML = "";
      tl.style.width = `${viewport.width}px`;
      tl.style.height = `${viewport.height}px`;
      const textContent = await pdfPage.getTextContent();
      const term = searchTerm.trim().toLowerCase();
      for (const item of textContent.items as Array<{
        str: string;
        transform: number[];
        width: number;
        height: number;
      }>) {
        if (!item.str) continue;
        const isMatch = term && item.str.toLowerCase().includes(term);
        if (!isMatch) continue;
        const tx = pdfjsRef.current!.Util.transform(viewport.transform, item.transform);
        const fontHeight = Math.hypot(tx[2], tx[3]);
        const left = tx[4];
        const top = tx[5] - fontHeight;
        const span = document.createElement("span");
        span.className = "pdf-highlight";
        span.style.position = "absolute";
        span.style.left = `${left}px`;
        span.style.top = `${top}px`;
        span.style.height = `${fontHeight}px`;
        span.style.width = `${item.width * viewport.scale}px`;
        tl.appendChild(span);
      }
    }
    render();
    return () => {
      cancelled = true;
    };
  }, [doc, page, zoom, searchTerm]);

  const total = doc?.numPages ?? 0;

  return (
    <div className="flex h-full flex-col bg-muted/30">
      {/* Toolbar — wraps on narrow screens */}
      <div className="flex flex-wrap items-center gap-2 border-b bg-card px-3 py-2">
        <Button
          size="icon"
          variant="ghost"
          onClick={() => onPageChange(Math.max(1, page - 1))}
          disabled={!doc || page <= 1}
          aria-label="Previous page"
          className="min-h-11 min-w-11"
        >
          <ChevronLeft className="size-5" />
        </Button>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            const n = parseInt(pageInput, 10);
            if (!isNaN(n)) onPageChange(Math.min(Math.max(1, n), total));
          }}
          className="flex items-center gap-1"
        >
          <Input
            value={pageInput}
            onChange={(e) => setPageInput(e.target.value)}
            className="h-9 w-14 text-center"
            aria-label="Page number"
          />
          <span className="text-sm text-muted-foreground whitespace-nowrap">/ {total || "—"}</span>
        </form>
        <Button
          size="icon"
          variant="ghost"
          onClick={() => onPageChange(Math.min(total, page + 1))}
          disabled={!doc || page >= total}
          aria-label="Next page"
          className="min-h-11 min-w-11"
        >
          <ChevronRight className="size-5" />
        </Button>
        <div className="mx-1 h-5 w-px bg-border hidden sm:block" />
        <Button size="icon" variant="ghost" onClick={() => setZoom((z) => Math.max(0.5, z - 0.2))} aria-label="Zoom out" className="min-h-11 min-w-11">
          <ZoomOut className="size-5" />
        </Button>
        <span className="w-12 text-center text-xs tabular-nums text-muted-foreground hidden sm:inline">
          {Math.round(zoom * 100)}%
        </span>
        <Button size="icon" variant="ghost" onClick={() => setZoom((z) => Math.min(3, z + 0.2))} aria-label="Zoom in" className="min-h-11 min-w-11">
          <ZoomIn className="size-5" />
        </Button>
      </div>
      <div ref={containerRef} className="scroll-thin flex-1 overflow-auto p-3 sm:p-6">
        {!blob ? (
          <div className="flex h-full items-center justify-center text-sm text-muted-foreground">
            Select or upload a document to begin.
          </div>
        ) : (
          <div className="relative mx-auto inline-block max-w-full rounded-md bg-white shadow-[var(--shadow-elevated)]">
            <canvas ref={canvasRef} className="block max-w-full rounded-md" />
            <div ref={textLayerRef} className="pointer-events-none absolute left-0 top-0" />
          </div>
        )}
      </div>
    </div>
  );
}
