/** A tiny one-page PDF with the given ASCII lines (Helvetica), for syllabus tests. */
export function makePdf(lines: string[]): Uint8Array {
  const esc = (s: string) => s.replace(/[\\()]/g, (m) => `\\${m}`);
  const content = ['BT', '/F1 11 Tf', '14 TL', '50 760 Td', ...lines.map((l) => `(${esc(l)}) Tj T*`), 'ET'].join('\n');
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>',
    `<< /Length ${content.length} >>\nstream\n${content}\nendstream`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  ];
  let out = '%PDF-1.4\n';
  const offsets: number[] = [];
  objects.forEach((o, i) => {
    offsets.push(out.length);
    out += `${i + 1} 0 obj\n${o}\nendobj\n`;
  });
  const xref = out.length;
  out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  out += offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('');
  out += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return new TextEncoder().encode(out);
}

export const SAMPLE_SYLLABUS = [
  'PHYS 1151 Physics for Engineering - Spring 2027',
  'Instructor: Dr. Priya Patel',
  'Email: p.patel@northeastern.edu    Phone: (617) 373-2000',
  'Office Hours: Mondays and Wednesdays 2:00-3:30pm in Dana 210',
  'Grading: homework 30%, midterms 40%, final 30%',
  'Midterm 1: Thursday, February 18 at 6:00pm (90 minutes)',
  'Midterm 2: March 25, 6-7:30pm',
  'Final Exam: April 27, 2027 10:30am - 12:30pm',
  'Homework 3: due Friday, February 5 at 11:59pm',
  'Quiz 2: March 4',
  'Project proposal: due April 9',
  'Reminder: office hours are Mondays and Wednesdays 2:00-3:30pm in Dana 210',
];
