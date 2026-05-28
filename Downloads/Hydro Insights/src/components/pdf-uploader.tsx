import { useCallback, useState } from "react";
import { useDropzone } from "react-dropzone";
import { getPdfjs } from "@/lib/pdf-worker";
import { saveDocument, type PageText, type StoredDocument } from "@/lib/storage";
import { UploadCloud, FileText, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";

interface Props {
  onUploaded: (doc: StoredDocument) => void;
  compact?: boolean;
}

const MAX_BYTES = 100 * 1024 * 1024;

export function PdfUploader({ onUploaded, compact }: Props) {
  const [progress, setProgress] = useState<{ name: string; pct: number } | null>(null);
  const [error, setError] = useState<string | null>(null);

  const handleFiles = useCallback(
    async (files: File[]) => {
      setError(null);
      for (const file of files) {
        if (file.type !== "application/pdf" && !file.name.toLowerCase().endsWith(".pdf")) {
          setError(`${file.name}: not a PDF`);
          continue;
        }
        if (file.size > MAX_BYTES) {
          setError(`${file.name}: exceeds 100MB`);
          continue;
        }
        setProgress({ name: file.name, pct: 5 });
        try {
          const buf = await file.arrayBuffer();
          setProgress({ name: file.name, pct: 25 });
          const pdfjsLib = await getPdfjs();
          const doc = await pdfjsLib.getDocument({ data: buf }).promise;
          const pages: PageText[] = [];
          const n = doc.numPages;
          for (let i = 1; i <= n; i++) {
            const p = await doc.getPage(i);
            const tc = await p.getTextContent();
            const text = tc.items
              .map((it: unknown) => (it && typeof it === "object" && "str" in it ? (it as { str: string }).str : ""))
              .join(" ");
            pages.push({ page: i, text });
            setProgress({ name: file.name, pct: 25 + Math.round((i / n) * 70) });
          }
          const stored: StoredDocument = {
            id: crypto.randomUUID(),
            name: file.name,
            size: file.size,
            uploadedAt: Date.now(),
            pageCount: n,
          };
          await saveDocument(stored, file, pages);
          setProgress({ name: file.name, pct: 100 });
          onUploaded(stored);
        } catch (e) {
          setError(`${file.name}: ${(e as Error).message}`);
        } finally {
          setTimeout(() => setProgress(null), 800);
        }
      }
    },
    [onUploaded],
  );

  const { getRootProps, getInputProps, isDragActive, open } = useDropzone({
    onDrop: handleFiles,
    accept: { "application/pdf": [".pdf"] },
    multiple: true,
    noClick: compact,
  });

  if (compact) {
    return (
      <div {...getRootProps()} className="contents">
        <input {...getInputProps()} />
        <Button variant="default" onClick={open} className="w-full justify-start gap-2">
          <UploadCloud className="size-4" /> Upload Document
        </Button>
        {progress && (
          <div className="mt-2 rounded-md border bg-muted/50 px-2 py-1.5 text-xs">
            <div className="flex items-center gap-1.5">
              <Loader2 className="size-3 animate-spin" />
              <span className="truncate">{progress.name}</span>
            </div>
            <div className="mt-1 h-1 overflow-hidden rounded-full bg-border">
              <div className="h-full bg-primary transition-all" style={{ width: `${progress.pct}%` }} />
            </div>
          </div>
        )}
        {error && <p className="mt-1 text-xs text-destructive">{error}</p>}
      </div>
    );
  }

  return (
    <div>
      <div
        {...getRootProps()}
        className={`group flex cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed bg-card p-10 text-center transition-colors ${
          isDragActive ? "border-primary bg-primary/5" : "border-border hover:border-primary/50"
        }`}
      >
        <input {...getInputProps()} />
        <div
          className="mb-4 grid size-14 place-items-center rounded-full text-primary-foreground"
          style={{ background: "var(--gradient-brand)" }}
        >
          {progress ? <Loader2 className="size-6 animate-spin" /> : <UploadCloud className="size-6" />}
        </div>
        <p className="text-base font-semibold">
          {progress ? `Processing ${progress.name}…` : "Drop PDFs here or click to upload"}
        </p>
        <p className="mt-1 text-sm text-muted-foreground">
          PDF only · up to 100MB · processed locally in your browser
        </p>
        {progress && (
          <div className="mt-4 h-1.5 w-64 overflow-hidden rounded-full bg-muted">
            <div className="h-full bg-primary transition-all" style={{ width: `${progress.pct}%` }} />
          </div>
        )}
      </div>
      {error && (
        <div className="mt-3 flex items-center gap-2 rounded-md border border-destructive/40 bg-destructive/5 px-3 py-2 text-sm text-destructive">
          <FileText className="size-4" /> {error}
        </div>
      )}
    </div>
  );
}
