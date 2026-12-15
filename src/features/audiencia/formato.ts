import type { PeriodoBase, ResultadoAudiencia } from '../../services/audiencia.service';

// Solo formato de presentación. Los cálculos los hace el back (servicio único).

export const fmtEntero = (v: number | null | undefined) => (v == null ? 'Sin dato' : Math.round(v).toLocaleString('es-MX'));
export const fmtCorto = (v: number | null | undefined) => {
  if (v == null) return '—';
  if (v >= 1_000_000) return `${(v / 1_000_000).toLocaleString('es-MX', { maximumFractionDigits: 1 })} M`;
  if (v >= 10_000) return `${Math.round(v / 1000).toLocaleString('es-MX')} mil`;
  return Math.round(v).toLocaleString('es-MX');
};
export const fmtFrecuencia = (v: number | string | null | undefined) =>
  v == null || v === '' ? 'Sin dato' : Number(v).toLocaleString('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export const PERIODO_LABEL: Record<PeriodoBase, string> = {
  mensual: 'mensual', catorcenal: 'catorcenal', semanal: 'semanal', diario: 'diaria',
};

export const LEYENDA_ALCANCE = 'El alcance acumulado suma el alcance de cada inventario y no descuenta a las personas que ven varios.';

export function leyendaFuente(r: Pick<ResultadoAudiencia, 'fuentes' | 'periodo_base'>): string {
  const fuente = r.fuentes.length ? r.fuentes.join(', ') : 'datos del operador';
  return `Fuente: ${fuente}. Métrica base ${PERIODO_LABEL[r.periodo_base]}, prorrateada a los días y horas reservados.`;
}

/** Color de un pin según sus impactos (escala de 5 pasos, de menos a más). */
export const ESCALA_IMPACTOS = ['#c4b5fd', '#a78bfa', '#8b5cf6', '#7c3aed', '#4c1d95'];
export function colorImpactos(v: number | null | undefined, max: number): string | null {
  if (v == null || !(max > 0)) return null;
  const k = Math.min(ESCALA_IMPACTOS.length - 1, Math.floor((v / max) * ESCALA_IMPACTOS.length));
  return ESCALA_IMPACTOS[k];
}
