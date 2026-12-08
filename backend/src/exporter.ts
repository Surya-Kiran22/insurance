import type { Response } from "express";
import ExcelJS from "exceljs";
import { Document, Packer, Paragraph, Table, TableCell, TableRow, TextRun, WidthType, PageOrientation } from "docx";
import PDFDocument from "pdfkit";

export type Col = { header: string; key: string; width?: number };
export type Format = "xlsx" | "docx" | "pdf";

const TYPES: Record<Format, string> = {
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  pdf: "application/pdf",
};

export const istStamp = (d: Date | string = new Date()) =>
  new Date(d).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: true });

const clip = (s: unknown, n = 400) => { const t = String(s ?? ""); return t.length > n ? `${t.slice(0, n)}...` : t; };

// One function for every report, so every export looks and behaves the same.
export async function sendExport(res: Response, format: Format, title: string, cols: Col[], rows: Array<Record<string, unknown>>, baseName: string) {
  const stamp = `Generated ${istStamp()} IST`;
  res.setHeader("Content-Type", TYPES[format]);
  res.setHeader("Content-Disposition", `attachment; filename="${baseName}.${format}"`);
  res.setHeader("Cache-Control", "no-store");

  if (format === "xlsx") {
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet(title.slice(0, 30));
    ws.columns = cols.map((c) => ({ header: c.header, key: c.key, width: c.width ?? 18 }));
    ws.getRow(1).font = { bold: true };
    ws.views = [{ state: "frozen", ySplit: 1 }];
    rows.forEach((r) => ws.addRow(Object.fromEntries(cols.map((c) => [c.key, clip(r[c.key], 2000)]))));
    res.send(Buffer.from(await wb.xlsx.writeBuffer()));
    return;
  }

  if (format === "docx") {
    const total = cols.reduce((s, c) => s + (c.width ?? 18), 0);
    const cell = (t: string, w: number, bold = false) =>
      new TableCell({ width: { size: Math.round((w / total) * 100), type: WidthType.PERCENTAGE }, children: [new Paragraph({ children: [new TextRun({ text: clip(t), bold, size: 16 })] })] });
    const doc = new Document({
      sections: [{
        properties: { page: { size: { orientation: PageOrientation.LANDSCAPE } } },
        children: [
          new Paragraph({ children: [new TextRun({ text: title, bold: true, size: 30 })] }),
          new Paragraph({ children: [new TextRun({ text: stamp, size: 18, color: "666666" })] }),
          new Paragraph({ text: "" }),
          new Table({
            width: { size: 100, type: WidthType.PERCENTAGE },
            rows: [
              new TableRow({ tableHeader: true, children: cols.map((c) => cell(c.header, c.width ?? 18, true)) }),
              ...rows.map((r) => new TableRow({ children: cols.map((c) => cell(String(r[c.key] ?? ""), c.width ?? 18)) })),
            ],
          }),
        ],
      }],
    });
    res.send(await Packer.toBuffer(doc));
    return;
  }

  // PDF
  const doc = new PDFDocument({ size: "A4", layout: "landscape", margin: 28 });
  doc.pipe(res);
  const left = 28;
  const usable = doc.page.width - left * 2;
  const total = cols.reduce((s, c) => s + (c.width ?? 18), 0);
  const widths = cols.map((c) => ((c.width ?? 18) / total) * usable);

  const drawRow = (vals: string[], bold: boolean) => {
    doc.font(bold ? "Helvetica-Bold" : "Helvetica").fontSize(7.5).fillColor("#111");
    const h = Math.max(...vals.map((v, i) => doc.heightOfString(v, { width: widths[i] - 4 })), 10) + 5;
    if (doc.y + h > doc.page.height - 36) {
      doc.addPage();
      if (!bold) drawRow(cols.map((c) => c.header), true);
    }
    const y = doc.y;
    let x = left;
    vals.forEach((v, i) => { doc.text(v, x, y, { width: widths[i] - 4 }); x += widths[i]; });
    doc.y = y + h;
    doc.x = left;
    doc.moveTo(left, doc.y - 2).lineTo(left + usable, doc.y - 2).strokeColor("#dddddd").lineWidth(0.5).stroke();
  };

  doc.font("Helvetica-Bold").fontSize(15).text(title, left, 28);
  doc.font("Helvetica").fontSize(8).fillColor("#666").text(stamp, left);
  doc.moveDown(0.6);
  drawRow(cols.map((c) => c.header), true);
  rows.forEach((r) => drawRow(cols.map((c) => clip(r[c.key], 300)), false));
  doc.end();
}
