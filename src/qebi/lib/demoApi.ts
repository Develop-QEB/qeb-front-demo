/**
 * Cliente de QEBI del demo: llama a `/api/qebi/*` del back del demo (con el
 * token de la sesión, vía el cliente principal). Todos los reportes salen de la
 * BD viva del demo; no hay datos de ejemplo.
 */
import api from '../../lib/api';

type Param = string | number | boolean | null | undefined | (string | number)[];

/** Arma los query params: listas como CSV, vacíos fuera. */
function params(p: Record<string, Param>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(p)) {
    if (v == null || v === '') continue;
    if (Array.isArray(v)) { if (v.length) out[k] = v.join(','); continue; }
    out[k] = String(v);
  }
  return out;
}

export async function qebiGet<T>(ruta: string, p: Record<string, Param> = {}): Promise<T> {
  const res = await api.get<{ success: boolean; data: T }>(`/qebi${ruta}`, { params: params(p) });
  return res.data.data;
}

// ── Año por defecto ─────────────────────────────────────────────
// QebiApp lo resuelve al abrir (años con datos en el demo) antes de pintar las vistas.
export interface AniosQebi { anios: number[]; ventas: number; actividad: number }
const actual = new Date().getFullYear();
let anios: AniosQebi = { anios: [actual + 1, actual, actual - 1], ventas: actual, actividad: actual };

export async function cargarAnios(): Promise<void> {
  try {
    const a = await qebiGet<AniosQebi>('/anios');
    if (a?.anios?.length) anios = a;
  } catch {
    /* sin back: se queda el año en curso */
  }
}
/** Año con venta (Embudo y Objetivos). */
export const anioVentas = () => anios.ventas;
/** Año con movimientos en el historial (Variaciones). */
export const anioActividad = () => anios.actividad;
/** Años seleccionables. */
export const aniosDisponibles = () => anios.anios;
