/**
 * Resumen de ventas (venta por mes/semana/catorcena vs año anterior) con los
 * datos vivos del demo (`/api/qebi/resumen-ventas`). Mantiene firmas.
 */
import type { FiltrosResumen, ResumenVentas } from '../types/bi';
import { qebiGet } from '../lib/demoApi';

export function getResumenVentas(filtros: FiltrosResumen): Promise<ResumenVentas> {
  return qebiGet<ResumenVentas>('/resumen-ventas', {
    anio: filtros.anio, mes: filtros.mes, asesor: filtros.asesor, cliente: filtros.cliente,
  });
}

export function getAsesores(): Promise<string[]> {
  return qebiGet<string[]>('/asesores');
}

export function getClientes(): Promise<string[]> {
  return qebiGet<string[]>('/clientes');
}
