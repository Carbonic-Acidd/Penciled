import { extractText, getDocumentProxy } from 'unpdf';

/** Plain text of a PDF, one line per text line where the PDF marks line ends. */
export async function pdfText(bytes: Uint8Array): Promise<string> {
  const pdf = await getDocumentProxy(new Uint8Array(bytes));
  const { text } = await extractText(pdf, { mergePages: true });
  return text;
}
