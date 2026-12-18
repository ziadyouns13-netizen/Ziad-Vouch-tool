// Offline set-up of the PDF reader and the OCR engine. Their worker files are inside the HTML
// (<script type="text/plain"> blocks written by vite.config.ts), so nothing is fetched from the internet.
// Works when the HTML is opened by double-click (file://): there the page's origin is opaque, so a worker
// cannot load a second blob: URL made by the page. Each worker therefore gets everything in its own script,
// and the OCR language data is passed as a data: URL, which any origin can read.

const take = (id: string): string | null => {
  const el = document.getElementById(id);
  const t = el && el.textContent;
  if (!t) return null;
  el.textContent = ''; // free the copy held by the page
  return t;
};
const jsUrl = (...parts: string[]) => URL.createObjectURL(new Blob(parts, { type: 'text/javascript' }));

/** Points PDF.js at its built-in worker. Falls back to the CDN only in a dev page that has no inlined copy. */
export function setupPdf(): void {
  if (typeof pdfjsLib === 'undefined') return;
  const w = take('lib-pdf-worker');
  pdfjsLib.GlobalWorkerOptions.workerSrc = w ? jsUrl(w) : 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';
}

let ocr: Record<string, unknown> | null = null;
/** Options for Tesseract.createWorker that use the built-in engine and English data (no download, no browser cache). */
export function ocrOptions(): Record<string, unknown> {
  if (ocr) return ocr;
  const core = take('lib-ocr-core'), worker = take('lib-ocr-worker'), eng = take('lib-ocr-eng');
  if (!core || !worker || !eng) return {}; // dev page without inlined copies: Tesseract's own defaults
  ocr = {
    // the engine core first: it defines TesseractCore, so the worker never tries to download it
    workerPath: jsUrl(core, '\n;\n', worker), workerBlobURL: false,
    // Tesseract appends "/eng.traineddata.gz"; after "#" that part is ignored when the data: URL is read
    langPath: 'data:application/octet-stream;base64,' + eng.trim() + '#', gzip: true, cacheMethod: 'none',
  };
  return ocr;
}
