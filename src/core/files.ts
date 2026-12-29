import type { Company, Dispatch, Order, Payment } from './types';
import type { Cell, Column } from './reports';
import { date, num, today, ugx } from './format';
import { balance } from './flows/sales';
import { noteFile } from './note';

const BLUE: [number, number, number] = [35, 62, 133];
export const show = (c: Cell, t?: Column['t']) =>
  t === 'date' ? date(String(c)) : t === 'ugx' ? Math.round(+c).toLocaleString('en-UG') : t === 'pct' ? `${(+c * 100).toFixed(1)}%` : t === 'n' ? num(+c) : String(c);

export function save(blob: Blob, name: string) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = name; a.click(); noteFile(name);
  setTimeout(() => URL.revokeObjectURL(a.href), 30_000);
}

export async function reportXlsx(title: string, note: string, columns: Column[], rows: Cell[][]): Promise<Blob> {
  const { default: write } = await import('write-excel-file/browser');
  const fmt = (t?: Column['t']) => (t === 'ugx' ? '#,##0' : t === 'pct' ? '0.0%' : t === 'n' ? '#,##0.###' : undefined);
  const cell = (v: Cell, c: Column): any => typeof v === 'number' ? { value: v, type: Number, format: fmt(c.t) } : c.t === 'date' && v ? { value: new Date(`${v}T00:00:00Z`), type: Date, format: 'dd mmm yyyy' } : { value: String(v), type: String, wrap: true };
  const last = rows.length + 4;
  const letter = (i: number) => (i >= 26 ? String.fromCharCode(64 + Math.floor(i / 26)) : '') + String.fromCharCode(65 + (i % 26));
  const data: any[][] = [
    [{ value: `Nile Tropical Industries Ltd. ${title}`, fontWeight: 'bold', fontSize: 14 }],
    [{ value: note, textColor: '#5A6478' }],
    [],
    columns.map((c) => ({ value: c.t === 'ugx' ? `${c.h} (UGX)` : c.h, fontWeight: 'bold', backgroundColor: '#233E85', textColor: '#FFFFFF', wrap: true, align: c.t && c.t !== 'date' ? 'right' : 'left' })),
    ...rows.map((r) => r.map((v, i) => cell(v, columns[i]))),
  ];
  if (rows.length && columns.some((c) => c.total)) {
    data.push(columns.map((c, i) => c.total ? { value: `SUM(${letter(i)}5:${letter(i)}${last})`, type: 'Formula', format: fmt(c.t), fontWeight: 'bold', topBorderStyle: 'thin' } : i === 0 ? { value: 'Total', fontWeight: 'bold', topBorderStyle: 'thin' } : { value: '', topBorderStyle: 'thin' }));
  }
  return (write as any)(data, { columns: columns.map((c) => ({ width: c.w ?? 15 })), stickyRowsCount: 4, sheet: title.slice(0, 31) }).toBlob();
}

let logo: Promise<string | null> | null = null;
const loadLogo = () => (logo ??= fetch('logo.png').then((r) => r.blob()).then((b) => new Promise<string>((ok) => { const f = new FileReader(); f.onload = () => ok(f.result as string); f.readAsDataURL(b); })).catch(() => null));

async function page(landscape = false) {
  const [{ jsPDF }, { default: autoTable }, img] = await Promise.all([import('jspdf'), import('jspdf-autotable'), loadLogo()]);
  const pdf = new jsPDF({ orientation: landscape ? 'landscape' : 'portrait', unit: 'mm', format: 'a4' });
  if (img) pdf.addImage(img, 'PNG', 14, 10, 20, 20);
  return { pdf, autoTable, w: pdf.internal.pageSize.getWidth(), h: pdf.internal.pageSize.getHeight() };
}
function footer(pdf: any, w: number, h: number) {
  const n = pdf.getNumberOfPages();
  for (let i = 1; i <= n; i++) {
    pdf.setPage(i); pdf.setFontSize(8); pdf.setTextColor(110);
    pdf.text(`Printed ${date(today())} from NT-IMS`, 14, h - 8); pdf.text(`Page ${i} of ${n}`, w - 14, h - 8, { align: 'right' });
  }
}

export async function reportPdf(title: string, note: string, columns: Column[], rows: Cell[][]): Promise<Blob> {
  const { pdf, autoTable, w, h } = await page(columns.length > 7);
  pdf.setFont('helvetica', 'bold').setFontSize(16).setTextColor(...BLUE); pdf.text(title, 38, 19);
  pdf.setFont('helvetica', 'normal').setFontSize(9).setTextColor(90); pdf.text(`Nile Tropical Industries Ltd. ${note}`, 38, 25);
  const total = rows.length && columns.some((c) => c.total) ? [columns.map((c, i) => c.total ? show(rows.reduce((a, r) => a + +r[i], 0), c.t) : i === 0 ? 'Total' : '')] : undefined;
  autoTable(pdf, {
    startY: 35, head: [columns.map((c) => (c.t === 'ugx' ? `${c.h} (UGX)` : c.h))], body: rows.map((r) => r.map((c, i) => show(c, columns[i].t))), foot: total, showFoot: 'lastPage',
    styles: { fontSize: columns.length > 10 ? 6.5 : 8, cellPadding: 1.6, overflow: 'linebreak' }, headStyles: { fillColor: BLUE }, footStyles: { fillColor: [232, 238, 248], textColor: 20 },
    alternateRowStyles: { fillColor: [247, 249, 252] }, margin: { left: 14, right: 14, bottom: 16 },
    columnStyles: Object.fromEntries(columns.map((c, i) => [i, { halign: c.t && c.t !== 'date' ? 'right' : 'left' }])),
  });
  footer(pdf, w, h);
  return pdf.output('blob');
}

async function letterhead(co: Company | null, title: string, no: string, day: string) {
  const p = await page();
  const { pdf, w } = p;
  pdf.setFont('helvetica', 'bold').setFontSize(13).setTextColor(...BLUE); pdf.text(co?.name || 'Nile Tropical Industries Ltd', 38, 17);
  pdf.setFont('helvetica', 'normal').setFontSize(9).setTextColor(70);
  pdf.text([co?.address, [co?.phone, co?.email].filter(Boolean).join('  '), co?.tin ? `TIN ${co.tin}` : ''].filter(Boolean) as string[], 38, 22);
  pdf.setFont('helvetica', 'bold').setFontSize(18).setTextColor(20); pdf.text(title, w - 14, 18, { align: 'right' });
  pdf.setFont('helvetica', 'normal').setFontSize(10); pdf.text([no, date(day)], w - 14, 24, { align: 'right' });
  pdf.setDrawColor(...BLUE).setLineWidth(0.6).line(14, 34, w - 14, 34);
  return p;
}
const table = { headStyles: { fillColor: BLUE }, styles: { fontSize: 9.5, cellPadding: 2.2 }, margin: { left: 14, right: 14 } } as const;

export async function invoicePdf(co: Company | null, o: Order): Promise<Blob> {
  const { pdf, autoTable, w, h } = await letterhead(co, 'Invoice', o.id.replace('SO-', 'INV-'), o.date);
  pdf.setFontSize(10).setTextColor(20); pdf.text(['Bill to', o.customerName, o.destination ?? ''], 14, 43);
  if (o.due) pdf.text(`Payment due ${date(o.due)}`, w - 14, 43, { align: 'right' });
  autoTable(pdf, { ...table, startY: 60, head: [['Product', 'Quantity', 'Price (UGX)', 'Amount (UGX)']], body: o.lines.map((l) => [l.name, num(l.qty), num(l.price), num(l.qty * l.price)]), columnStyles: { 1: { halign: 'right' }, 2: { halign: 'right' }, 3: { halign: 'right' } }, didParseCell: (c: any) => { if (c.section === 'head' && c.column.index) c.cell.styles.halign = 'right'; } });
  let y = (pdf as any).lastAutoTable.finalY + 9;
  const line = (a: string, b: string, bold = false) => { pdf.setFont('helvetica', bold ? 'bold' : 'normal'); pdf.text(a, w - 80, y); pdf.text(b, w - 16, y, { align: 'right' }); y += 6; };
  line('Subtotal', ugx(o.subtotal)); if (o.discount) line('Discount', `- ${ugx(o.discount)}`); line('Total', ugx(o.total), true);
  if (o.returnsValue) line('Goods returned', `- ${ugx(o.returnsValue)}`); if (o.paid) line('Paid', `- ${ugx(o.paid)}`); line('Balance due', ugx(balance(o)), true);
  if (co?.payTo) { pdf.setFont('helvetica', 'bold').text('How to pay', 14, y + 6); pdf.setFont('helvetica', 'normal').text(pdf.splitTextToSize(co.payTo, w - 28), 14, y + 12); }
  footer(pdf, w, h); return pdf.output('blob');
}

export async function receiptPdf(co: Company | null, p: Payment, o: Order): Promise<Blob> {
  const { pdf, w, h } = await letterhead(co, 'Receipt', p.id, p.date);
  pdf.setFontSize(11).setTextColor(20);
  [['Received from', p.customerName], ['Amount', ugx(p.amount)], ['Paid by', p.method + (p.ref ? `, reference ${p.ref}` : '')], ['For order', p.orderId], ['Order total', ugx(o.total)], ['Balance now', ugx(balance(o))]].forEach(([a, b], i) => {
    pdf.setFont('helvetica', 'normal').text(a, 14, 48 + i * 9); pdf.setFont('helvetica', 'bold').text(b, 60, 48 + i * 9);
  });
  pdf.setFont('helvetica', 'normal').text(`Received by ${p.createdByName ?? ''}`, 14, 112); pdf.line(14, 130, 80, 130); pdf.setFontSize(9).text('Signature', 14, 135);
  footer(pdf, w, h); return pdf.output('blob');
}

export async function deliveryNotePdf(co: Company | null, d: Dispatch): Promise<Blob> {
  const { pdf, autoTable, w, h } = await letterhead(co, 'Delivery note', d.id, d.date);
  pdf.setFontSize(10).setTextColor(20);
  pdf.text(['Deliver to', d.customerName, d.destination, d.phone ?? ''], 14, 43);
  pdf.text([d.orderId ? `Order ${d.orderId}` : '', `Sent by ${d.method || 'hand'}`, [d.driver, d.vehicle].filter(Boolean).join(', '), d.parcelRef ? `Parcel ${d.parcelRef}` : ''].filter(Boolean), w - 14, 43, { align: 'right' });
  autoTable(pdf, { ...table, startY: 64, head: [['Product', 'Batch', 'Expires', 'No']], body: d.lines.flatMap((l) => (l.lots.length ? l.lots.map((b) => [l.name, b.no, date(b.exp), num(b.qty)]) : [[l.name, '', '', num(l.qty)]])), foot: [['Total', '', '', num(d.lines.reduce((a, l) => a + l.qty, 0))]], footStyles: { fillColor: [232, 238, 248], textColor: 20 }, columnStyles: { 3: { halign: 'right' } }, didParseCell: (c: any) => { if (c.section !== 'body' && c.column.index === 3) c.cell.styles.halign = 'right'; } });
  const y = Math.max((pdf as any).lastAutoTable.finalY + 25, 150);
  [['Authorized by', d.authorizedBy ?? d.signedBy ?? ''], ['Carried by', d.driver ?? ''], ['Received by', d.recipient ?? '']].forEach(([a, b], i) => { const x = 14 + i * 62; pdf.text(b, x, y - 2); pdf.setLineWidth(0.2).line(x, y, x + 54, y); pdf.setFontSize(9).text([a, 'Name, signature and date'], x, y + 5); pdf.setFontSize(10); });
  footer(pdf, w, h); return pdf.output('blob');
}

/** Shrinks a phone photo to roughly 150 KB before it is stored. */
export async function shrinkPhoto(file: File): Promise<string> {
  const img = await createImageBitmap(file);
  const k = Math.min(1, 1280 / Math.max(img.width, img.height));
  const c = document.createElement('canvas');
  c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
  c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height);
  let q = 0.72, out = c.toDataURL('image/jpeg', q);
  while (out.length > 400_000 && q > 0.3) out = c.toDataURL('image/jpeg', (q -= 0.12));
  return out;
}
/** A small square copy for lists, with the whole picture in it. Any space at the sides is off-white. */
export async function thumbnail(dataUrl: string): Promise<string> {
  const img = await createImageBitmap(await (await fetch(dataUrl)).blob());
  const N = 280, k = N / Math.max(img.width, img.height), w = img.width * k, h = img.height * k, c = document.createElement('canvas');
  c.width = c.height = N;
  const g = c.getContext('2d')!;
  g.fillStyle = '#f6f5f1'; g.fillRect(0, 0, N, N); g.imageSmoothingQuality = 'high';
  g.drawImage(img, (N - w) / 2, (N - h) / 2, w, h);
  let q = 0.8, out = c.toDataURL('image/jpeg', q);
  while (out.length > 28_000 && q > 0.2) out = c.toDataURL('image/jpeg', (q -= 0.1));
  return out;
}
