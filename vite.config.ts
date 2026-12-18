import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { defineConfig, type Plugin } from 'vite';
import { viteSingleFile } from 'vite-plugin-singlefile';

// Builds one self-contained HTML file (dist/index.html); scripts/publish.mjs copies it to GL_Sample_Tracer.html.
// Nothing is loaded from the internet: the libraries, the OCR engine, its English data and the fonts are all inside the file.

const nm = (p: string) => readFileSync(resolve(__dirname, 'node_modules', p));
const text = (p: string) => {
  const t = nm(p).toString('utf8');
  if (/<\/script|<!--\s*<script/i.test(t)) throw new Error(p + ' cannot be inlined in a <script> tag');
  return t;
};

/** The libraries index.html used to load from cdnjs (same files, same versions), now inlined. */
const LIBS: Record<string, string> = {
  'xlsx.full.min.js': 'xlsx/dist/xlsx.full.min.js',
  'pdf.min.js': 'pdfjs-dist/build/pdf.min.js',
  'exceljs.min.js': 'exceljs/dist/exceljs.min.js',
  'tesseract.min.js': 'tesseract.js/dist/tesseract.min.js',
};
/** Files the libraries start as their own workers; kept as text and turned into blob: URLs by src/ui/libs.ts. */
const WORKER_TEXT: Record<string, string> = {
  'lib-pdf-worker': 'pdfjs-dist/build/pdf.worker.min.js',
  'lib-ocr-worker': 'tesseract.js/dist/worker.min.js',
  'lib-ocr-core': 'tesseract.js-core/tesseract-core-simd-lstm.wasm.js',
};
const OCR_ENG = '@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz';
const FONTS: [string, number, string][] = [
  ['Inter', 400, '@fontsource/inter/files/inter-latin-400-normal.woff2'],
  ['Inter', 500, '@fontsource/inter/files/inter-latin-500-normal.woff2'],
  ['Space Grotesk', 400, '@fontsource/space-grotesk/files/space-grotesk-latin-400-normal.woff2'],
  ['Space Grotesk', 500, '@fontsource/space-grotesk/files/space-grotesk-latin-500-normal.woff2'],
  ['Space Grotesk', 700, '@fontsource/space-grotesk/files/space-grotesk-latin-700-normal.woff2'],
];

function offlineLibs(): Plugin {
  return {
    name: 'offline-libs',
    transformIndexHtml(html) {
      // worker blocks first: the inlined libraries contain "</body>" in their own code
      const blocks = Object.entries(WORKER_TEXT).map(([id, p]) => '<script type="text/plain" id="' + id + '">' + text(p) + '</script>').join('')
        + '<script type="text/plain" id="lib-ocr-eng">' + nm(OCR_ENG).toString('base64') + '</script>';
      if (html.split('</body>').length !== 2) throw new Error('index.html must have exactly one </body>');
      let out = html.replace('</body>', () => blocks + '</body>');
      out = out.replace(/<script src="https:\/\/cdnjs\.cloudflare\.com\/[^"]*\/([^/"]+)"><\/script>/g, (m, file: string) => {
        const p = LIBS[file];
        if (!p) throw new Error('No local copy for ' + file);
        return '<script>' + text(p) + '</script>';
      });
      if (/<script[^>]+src="https?:/.test(out)) throw new Error('index.html still loads a script from the internet');
      const fonts = FONTS.map(([fam, w, p]) => "@font-face{font-family:'" + fam + "';font-style:normal;font-weight:" + w + ';font-display:swap;src:url(data:font/woff2;base64,' + nm(p).toString('base64') + ") format('woff2')}").join('');
      out = out.replace(/<link rel="preconnect"[^>]*>\s*<link href="https:\/\/fonts\.googleapis\.com[^>]*>/, () => '<style>' + fonts + '</style>');
      if (/<link[^>]+href="https?:/.test(out)) throw new Error('index.html still loads a file from the internet');
      return out;
    },
  };
}

export default defineConfig({
  plugins: [offlineLibs(), viteSingleFile()],
  build: { target: 'es2020', minify: true, outDir: 'dist', emptyOutDir: true, chunkSizeWarningLimit: 20000 },
  worker: { format: 'iife' },
  test: { include: ['tests/**/*.test.ts'], testTimeout: 120000 },
});
