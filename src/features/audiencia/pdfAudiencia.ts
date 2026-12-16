import type { jsPDF } from 'jspdf';
import type { GrupoAudiencia, ResultadoAudiencia } from '../../services/audiencia.service';
import { fmtEntero, fmtFrecuencia, LEYENDA_ALCANCE, leyendaFuente } from './formato';

type RGB = [number, number, number];
// jspdf-autotable se importa dinámico en las páginas; aquí solo su firma.
type AutoTable = (doc: jsPDF, opts: Record<string, unknown>) => void;

/**
 * Agrega al PDF automático una página "Audiencia": impactos (principal),
 * alcance acumulado y frecuencia, desglose por plaza y por circuito y la
 * leyenda de fuente. Solo presenta lo que regresó el servicio único.
 * No agrega nada si no hay caras.
 */
export function agregarPaginaAudiencia(doc: jsPDF, autoTable: AutoTable, data: ResultadoAudiencia | null | undefined, opts: {
  marginX: number; primario: RGB; acento: RGB; titulo?: string;
}) {
  if (!data || data.total.caras_totales === 0) return;
  const { marginX, primario, acento } = opts;
  const W = doc.internal.pageSize.getWidth();
  doc.addPage();
  let y = 22;

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(18);
  doc.setTextColor(...primario);
  doc.text(opts.titulo || 'Audiencia', marginX, y);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.setTextColor(110, 110, 110);
  doc.text(`${data.total.caras_con_dato} de ${data.total.caras_totales} caras con dato`, W - marginX, y, { align: 'right' });
  y += 8;

  // Tarjetas: impactos (principal), alcance acumulado, frecuencia.
  const gap = 6;
  const anchoUtil = W - marginX * 2;
  const wPrin = anchoUtil * 0.42;
  const wSec = (anchoUtil - wPrin - gap * 2) / 2;
  const h = 26;
  const tarjeta = (x: number, w: number, valor: string, etiqueta: string, principal: boolean) => {
    if (principal) doc.setFillColor(...acento); else doc.setFillColor(244, 242, 248);
    doc.roundedRect(x, y, w, h, 3, 3, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(principal ? 22 : 16);
    if (principal) doc.setTextColor(255, 255, 255); else doc.setTextColor(30, 30, 40);
    doc.text(valor, x + 6, y + 13);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9);
    if (principal) doc.setTextColor(255, 255, 255); else doc.setTextColor(110, 110, 110);
    doc.text(etiqueta, x + 6, y + 21);
  };
  tarjeta(marginX, wPrin, fmtEntero(data.total.impactos), 'Impactos', true);
  tarjeta(marginX + wPrin + gap, wSec, fmtEntero(data.total.alcance), 'Alcance acumulado', false);
  tarjeta(marginX + wPrin + gap + wSec + gap, wSec, fmtFrecuencia(data.total.frecuencia), 'Frecuencia', false);
  y += h + 10;

  const tabla = (titulo: string, grupos: GrupoAudiencia[]) => {
    if (!grupos.length) return;
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(11);
    doc.setTextColor(...primario);
    doc.text(titulo, marginX, y);
    autoTable(doc, {
      startY: y + 2,
      margin: { left: marginX, right: marginX, bottom: 18 },
      // Encabezados y datos con la MISMA alineación y ancho por columna (antes
      // los títulos iban a la izquierda y las cifras a la derecha: se veían desfasados).
      head: [[
        { content: (t => t.charAt(0).toUpperCase() + t.slice(1))(titulo.replace('Por ', '')), styles: { halign: 'left' } },
        { content: 'Impactos', styles: { halign: 'right' } },
        { content: 'Alcance acumulado', styles: { halign: 'right' } },
        { content: 'Frecuencia', styles: { halign: 'right' } },
        { content: 'Caras con dato', styles: { halign: 'right' } },
      ]],
      body: grupos.map((g) => [g.nombre, fmtEntero(g.impactos), fmtEntero(g.alcance), fmtFrecuencia(g.frecuencia), `${g.caras_con_dato}/${g.caras_totales}`]),
      styles: { fontSize: 8.5, cellPadding: { top: 1.8, bottom: 1.8, left: 3, right: 3 } },
      headStyles: { fillColor: primario, textColor: [255, 255, 255], fontStyle: 'bold' },
      columnStyles: {
        0: { halign: 'left' },
        1: { halign: 'right', cellWidth: anchoUtil * 0.15 },
        2: { halign: 'right', cellWidth: anchoUtil * 0.18 },
        3: { halign: 'right', cellWidth: anchoUtil * 0.12 },
        4: { halign: 'right', cellWidth: anchoUtil * 0.13 },
      },
    });
    // jspdf-autotable deja la posición final en doc.lastAutoTable.
    y = ((doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? y) + 10;
  };
  tabla('Por plaza', data.por_plaza);
  tabla('Por circuito', data.por_circuito);

  const H = doc.internal.pageSize.getHeight();
  if (y > H - 30) { doc.addPage(); y = 22; }
  doc.setFont('helvetica', 'italic');
  doc.setFontSize(8);
  doc.setTextColor(110, 110, 110);
  const txt = doc.splitTextToSize(`${leyendaFuente(data)} ${LEYENDA_ALCANCE}`, anchoUtil);
  doc.text(txt, marginX, y);
}
