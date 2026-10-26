/** Helvetica metrics for anchoring text in the PDF (and fitting it in the title block). */
/** Helvetica advance widths (1/1000 em) for text-anchor; approximate for non-ASCII. */
const HW = '278,278,355,556,556,889,667,191,333,333,389,584,278,333,278,278,556,556,556,556,556,556,556,556,556,556,278,278,584,584,584,556,1015,667,667,722,722,667,611,778,722,278,500,667,556,833,722,778,667,778,722,667,611,722,667,944,667,667,611,278,278,278,469,556,333,556,556,500,556,556,278,556,556,222,222,500,222,833,556,556,556,556,333,500,278,556,500,722,500,500,500,334,260,334,584'.split(',').map(Number);
export function textWidth(s: string, h: number, bold = false): number {
  let w = 0;
  for (const ch of s) { const c = ch.codePointAt(0)!; w += c >= 32 && c < 127 ? HW[c - 32] : 600; }
  return (w / 1000) * h * 1.38 * (bold ? 1.06 : 1);
}
