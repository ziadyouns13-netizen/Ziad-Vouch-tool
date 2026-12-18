// Libraries loaded as classic <script> tags by index.html (inlined from node_modules at build time by vite.config.ts).
// Types come from the npm packages.
/// <reference types="vite/client" />
import type * as XLSXNS from 'xlsx';
import type * as ExcelJSNS from 'exceljs';

declare global {
  const XLSX: typeof XLSXNS;
  const ExcelJS: typeof ExcelJSNS;
  // PDF.js 3.11 and Tesseract.js 5.1: only the few calls the tool makes are used, so they stay loosely typed.
  const pdfjsLib: any; // eslint-disable-line @typescript-eslint/no-explicit-any
  const Tesseract: any; // eslint-disable-line @typescript-eslint/no-explicit-any
  interface Window { claude?: any } // eslint-disable-line @typescript-eslint/no-explicit-any
}
export {};
