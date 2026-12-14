/**
 * Fichas y métricas del proveedor (SANKOFA) para las vistas que se comparten
 * con el cliente: Compartir propuesta y Disponibilidad del cliente.
 *
 * Las rutas de imagen y las métricas vienen de `inventarios` (imagen_url,
 * ficha_url, alcance, frecuencia, impactos). Son POR SITIO (`cto`): todas las
 * caras de un sitio traen los mismos valores, así que al sumar se agrupa por
 * sitio para no contar dos veces el mismo.
 */

export interface FilaMetricas {
  cto?: string | null;
  codigo_unico?: string | null;
  imagen_url?: string | null;
  ficha_url?: string | null;
  alcance?: number | string | null;
  frecuencia?: number | string | null;
  impactos?: number | string | null;
  mueble?: string | null;
  municipio?: string | null;
}

export interface GrupoMetricas {
  nombre: string;
  sitios: number;
  caras: number;
  alcance: number;
  impactos: number;
}

export interface Metricas {
  sitios: number;
  caras: number;
  /** Sitios que sí traen métricas (los demás se excluyen de los totales). */
  sitiosConMetricas: number;
  alcance: number;
  impactos: number;
  /** Ponderada por alcance: Σ(alcance·frecuencia) / Σ alcance. */
  frecuencia: number | null;
  porFormato: GrupoMetricas[];
  porAlcaldia: GrupoMetricas[];
}

const n = (v: unknown): number | null => {
  if (v === null || v === undefined || v === '') return null;
  const x = Number(v);
  return Number.isFinite(x) ? x : null;
};

/** Sitio de una cara: `cto`, o el código sin el sufijo de cara (MU-158-A → MU-158). */
export function sitioDe(f: FilaMetricas): string {
  if (f.cto) return f.cto;
  const c = f.codigo_unico || '';
  return c.replace(/[-_ ][A-Z]$/i, '') || c;
}

/**
 * Totales de una selección. `carasDe` permite contar más de una cara por fila
 * (la vista Compartir agrupa reservas: caras_totales).
 */
export function calcularMetricas<T extends FilaMetricas>(filas: T[], carasDe: (f: T) => number = () => 1): Metricas {
  type Acum = { caras: number; alcance: number | null; frecuencia: number | null; impactos: number | null; formato: string; alcaldia: string | null };
  const sitios = new Map<string, Acum>();
  for (const f of filas) {
    const k = sitioDe(f);
    const prev = sitios.get(k);
    if (prev) { prev.caras += carasDe(f); continue; }
    sitios.set(k, {
      caras: carasDe(f),
      alcance: n(f.alcance),
      frecuencia: n(f.frecuencia),
      impactos: n(f.impactos),
      formato: (f.mueble || 'Sin formato').toUpperCase(),
      alcaldia: f.municipio ? f.municipio.toUpperCase() : null,
    });
  }

  let alcance = 0, impactos = 0, pond = 0, baseFrec = 0, conMetricas = 0, caras = 0;
  const porFormato = new Map<string, GrupoMetricas>();
  const porAlcaldia = new Map<string, GrupoMetricas>();
  const sumar = (m: Map<string, GrupoMetricas>, nombre: string, s: Acum) => {
    const g = m.get(nombre) || { nombre, sitios: 0, caras: 0, alcance: 0, impactos: 0 };
    g.sitios += 1;
    g.caras += s.caras;
    g.alcance += s.alcance ?? 0;
    g.impactos += s.impactos ?? 0;
    m.set(nombre, g);
  };
  for (const s of sitios.values()) {
    caras += s.caras;
    if (s.alcance != null || s.impactos != null) conMetricas += 1;
    alcance += s.alcance ?? 0;
    impactos += s.impactos ?? 0;
    if (s.alcance != null && s.frecuencia != null) { pond += s.alcance * s.frecuencia; baseFrec += s.alcance; }
    sumar(porFormato, s.formato, s);
    if (s.alcaldia) sumar(porAlcaldia, s.alcaldia, s);
  }
  const orden = (a: GrupoMetricas, b: GrupoMetricas) => b.impactos - a.impactos || b.caras - a.caras;
  return {
    sitios: sitios.size,
    caras,
    sitiosConMetricas: conMetricas,
    alcance,
    impactos,
    frecuencia: baseFrec > 0 ? pond / baseFrec : null,
    porFormato: [...porFormato.values()].sort(orden),
    porAlcaldia: [...porAlcaldia.values()].sort(orden),
  };
}

export const fmtNum = (v: number | null | undefined) => (v == null ? '—' : Math.round(v).toLocaleString('es-MX'));
export const fmtFrec = (v: number | null | undefined) =>
  v == null ? '—' : v.toLocaleString('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** ¿Alguna fila trae métricas o imágenes del proveedor? Si no, las vistas no muestran nada nuevo. */
export const hayMetricas = (filas: FilaMetricas[]) => filas.some((f) => n(f.alcance) != null || n(f.impactos) != null);
