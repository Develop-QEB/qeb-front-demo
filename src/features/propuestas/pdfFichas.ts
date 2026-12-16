import type { jsPDF } from 'jspdf';

type RGB = [number, number, number];

/** Lo mínimo de una cara reservada para armar su ficha. */
export interface CaraConFicha {
  codigo_unico: string | null;
  cto?: string | null;
  ubicacion?: string | null;
  mueble?: string | null;
  plaza?: string | null;
  ficha_url?: string | null;
  imagen_url?: string | null;
}

interface Sitio {
  url: string;
  nombre: string;
  ubicacion: string;
  formato: string;
  plaza: string;
  caras: string[];
}

function cargarImagen(url: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = url;
  });
}

/**
 * Agrega al PDF las fichas técnicas del inventario de la propuesta: una por
 * sitio (las caras A/B de un muro comparten ficha), una por página, con el
 * nombre del sitio, su ubicación y las caras que incluye la propuesta.
 * No agrega nada si ninguna cara tiene ficha.
 */
export async function agregarFichasInventario(doc: jsPDF, caras: CaraConFicha[], opts: {
  marginX: number; primario: RGB; acento: RGB;
}): Promise<void> {
  const { marginX, primario, acento } = opts;
  const porUrl = new Map<string, Sitio>();
  for (const c of caras) {
    const url = c.ficha_url || c.imagen_url;
    if (!url) continue;
    let s = porUrl.get(url);
    if (!s) {
      s = {
        url,
        nombre: c.cto || c.codigo_unico || 'Sitio',
        ubicacion: c.ubicacion || '',
        formato: c.mueble || '',
        plaza: c.plaza || '',
        caras: [],
      };
      porUrl.set(url, s);
    }
    if (c.codigo_unico && !s.caras.includes(c.codigo_unico)) s.caras.push(c.codigo_unico);
  }
  const sitios = [...porUrl.values()].sort((a, b) => a.nombre.localeCompare(b.nombre, 'es', { numeric: true }));
  if (!sitios.length) return;

  const imagenes = await Promise.all(sitios.map((s) => cargarImagen(s.url)));
  const W = doc.internal.pageSize.getWidth();
  const H = doc.internal.pageSize.getHeight();
  const anchoUtil = W - marginX * 2;

  sitios.forEach((s, i) => {
    doc.addPage();
    let y = 20;
    // Encabezado del sitio
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9);
    doc.setTextColor(...acento);
    doc.text(`FICHA TÉCNICA  ·  ${i + 1} DE ${sitios.length}`, marginX, y);
    y += 7;
    doc.setFontSize(16);
    doc.setTextColor(...primario);
    doc.text(s.nombre, marginX, y);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9);
    doc.setTextColor(90, 90, 90);
    y += 6;
    const sub = [s.ubicacion, s.formato, s.plaza].filter(Boolean).join('   ·   ');
    if (sub) doc.text(sub, marginX, y, { maxWidth: anchoUtil * 0.6 });
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(...primario);
    doc.text(`${s.caras.length === 1 ? 'Cara' : 'Caras'} en la propuesta: ${s.caras.join(', ')}`, W - marginX, y, { align: 'right' });
    doc.setFont('helvetica', 'normal');
    y += 5;

    // Ficha: lo más grande que quepa respetando su proporción.
    const img = imagenes[i];
    const altoMax = H - y - 20;
    const ratio = img && img.naturalWidth > 0 ? img.naturalWidth / img.naturalHeight : 16 / 9;
    let w = anchoUtil;
    let h = w / ratio;
    if (h > altoMax) { h = altoMax; w = h * ratio; }
    const x = marginX + (anchoUtil - w) / 2;
    if (img) {
      doc.addImage(img, 'JPEG', x, y, w, h, undefined, 'FAST');
      doc.setDrawColor(220, 220, 225);
      doc.rect(x, y, w, h);
    } else {
      doc.setFillColor(245, 245, 247);
      doc.rect(x, y, w, h, 'F');
      doc.setFontSize(10);
      doc.setTextColor(150, 150, 150);
      doc.text('Ficha técnica no disponible', x + w / 2, y + h / 2, { align: 'center' });
    }
  });
}
