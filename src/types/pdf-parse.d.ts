/**
 * pdf-parse@1.x ships no TypeScript types, and its entrypoint (index.js) runs
 * debug code when imported bare. We import the library implementation directly
 * (`pdf-parse/lib/pdf-parse.js`) and declare its shape here.
 */
declare module "pdf-parse/lib/pdf-parse.js" {
  export interface PdfParseResult {
    numpages: number;
    numrender: number;
    info: unknown;
    metadata: unknown;
    version: string;
    text: string;
  }

  export interface PdfParseOptions {
    pagerender?: (pageData: unknown) => unknown;
    max?: number;
    version?: string;
  }

  function pdfParse(
    dataBuffer: Buffer,
    options?: PdfParseOptions,
  ): Promise<PdfParseResult>;

  export default pdfParse;
}
