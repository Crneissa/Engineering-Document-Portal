// Client-only dynamic loader for pdfjs-dist. pdfjs touches DOMMatrix at
// module init, which crashes during SSR. Importing it lazily from the browser
// avoids the SSR evaluation.
import type * as PdfJs from "pdfjs-dist";

export type PdfjsLib = typeof PdfJs;
export type PdfDocumentProxy = PdfJs.PDFDocumentProxy;

let pdfjsPromise: Promise<PdfjsLib> | undefined;

export function getPdfjs(): Promise<PdfjsLib> {
  if (typeof window === "undefined") {
    return Promise.reject(new Error("pdfjs is client-only"));
  }
  if (!pdfjsPromise) {
    pdfjsPromise = (async () => {
      const [pdfjsLib, workerUrl] = await Promise.all([
        import("pdfjs-dist"),
        import("pdfjs-dist/build/pdf.worker.min.mjs?url"),
      ]);
      pdfjsLib.GlobalWorkerOptions.workerSrc = workerUrl.default;
      return pdfjsLib;
    })();
  }
  return pdfjsPromise;
}
