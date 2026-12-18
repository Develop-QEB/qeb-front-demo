/**
 * Reportes de QEBI (Embudo, distribución, ventas por periodo, ciclo…) calculados
 * por el back del demo con los datos vivos (`/api/qebi/*`). Mismas firmas que el
 * servicio de bi-back.
 */
import type {
  CampaniaDetalle, Ciclo, CicloTendenciaMes, ConteoMonto, ConteoPeriodo,
  Dimension, Embudo, FiltrosReporte, OpcionesReporte, Periodo, PropuestasAutMes,
} from '../types/reportes';
import { anioVentas, qebiGet } from '../lib/demoApi';

/** Filtros → query params (año por defecto: el que tiene venta). */
function q(f: Partial<FiltrosReporte> = {}) {
  return {
    anio: f.anio ?? anioVentas(),
    mes: f.mes ?? null,
    plaza: f.plaza ?? null,
    formato: f.formato ?? null,
    mueble: f.mueble ?? null,
    cliente: f.cliente ?? null,
    asesor: f.asesor ?? null,
    meses: f.meses,
    catorcenas: f.catorcenas,
    semanas: f.semanas,
    bases: f.bases,
    tipos: f.tipos,
    muebles: f.muebles,
    digital: f.digital,
    plazas: f.plazas,
    clientes: f.clientes,
    asesores: f.asesores,
  };
}

export function getEmbudo(f: Partial<FiltrosReporte> = {}): Promise<Embudo> {
  return qebiGet<Embudo>('/embudo', q(f));
}

export function getDistribucion(dim: Dimension, f: Partial<FiltrosReporte> = {}): Promise<ConteoMonto[]> {
  return qebiGet<ConteoMonto[]>(`/distribucion/${dim}`, q(f));
}

export function getVentasPeriodo(periodo: Periodo, f: Partial<FiltrosReporte> = {}): Promise<ConteoPeriodo[]> {
  return qebiGet<ConteoPeriodo[]>(`/ventas-periodo/${periodo}`, q(f));
}

export function getCiclo(f: Partial<FiltrosReporte> = {}): Promise<Ciclo> {
  return qebiGet<Ciclo>('/ciclo', q(f));
}

export function getCicloTendencia(f: Partial<FiltrosReporte> = {}): Promise<CicloTendenciaMes[]> {
  return qebiGet<CicloTendenciaMes[]>('/ciclo-tendencia', q(f));
}

export function getCampanias(limit = 120, f: Partial<FiltrosReporte> = {}): Promise<CampaniaDetalle[]> {
  return qebiGet<CampaniaDetalle[]>('/campanias', { ...q(f), limit });
}

export function getPropuestasAutorizacion(f: Partial<FiltrosReporte> = {}): Promise<PropuestasAutMes[]> {
  return qebiGet<PropuestasAutMes[]>('/propuestas-autorizacion', q(f));
}

export function getOpciones(anio = anioVentas()): Promise<OpcionesReporte> {
  return qebiGet<OpcionesReporte>('/opciones', { anio });
}

export function getVentaTotal(f: Partial<FiltrosReporte>): Promise<number> {
  return qebiGet<number>('/venta-total', q(f)).then((n) => Number(n) || 0);
}

export interface CatorcenaCal { catorcena: number; ini: string | null; fin: string | null; etiqueta: string }
export function getCatorcenas(anio = anioVentas()): Promise<CatorcenaCal[]> {
  return qebiGet<CatorcenaCal[]>('/catorcenas', { anio });
}

export interface Tarifas { efectiva: number; publica: number; descuentoPct: number; caras: number; monto: number }
export function getTarifas(f: Partial<FiltrosReporte>): Promise<Tarifas> {
  return qebiGet<Tarifas>('/tarifas', q(f));
}
