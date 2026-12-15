import api from '../lib/api';
import { ApiResponse } from '../types';

/**
 * Demo SANKOFA — cómo se cobra un circuito (idea de Jos, 15-dic-2026):
 *  - 'inventario': sin tarifa de circuito; cada cara reservada cobra su tarifa
 *    del inventario y el back recalcula el costo al reservar o liberar.
 *  - 'articulo': tarifa fija de un artículo del catálogo (formatos cuyo
 *    inventario tiene una sola tarifa, p. ej. las pantallas).
 */
export type ModoTarifa = 'inventario' | 'articulo';

export interface ArticuloTarifa {
  clave: string;
  nombre: string;
  formato: string;
  tipo: string;
  tarifa: number;
  caras: number;
  plazas: string[];
}

export interface RangoTarifas {
  min: number;
  max: number;
  caras: number;
}

export function modoTarifaDe(v: unknown): ModoTarifa | null {
  return v === 'inventario' || v === 'articulo' ? v : null;
}

export const tarifaInventarioService = {
  async getArticulos(): Promise<ArticuloTarifa[]> {
    const r = await api.get<ApiResponse<ArticuloTarifa[]>>('/inventarios/articulos-tarifa');
    return r.data.data || [];
  },
  async getRango(params: { plaza?: string; formato?: string; tipo?: string }): Promise<RangoTarifas> {
    const r = await api.get<ApiResponse<RangoTarifas>>('/inventarios/rango-tarifas', { params });
    return r.data.data || { min: 0, max: 0, caras: 0 };
  },
};

/** Cara libre de un circuito todavía sin guardar (POST /solicitudes/disponibilidad-lista). */
export interface PiezaLibre {
  id: number;
  codigo_unico: string | null;
  ubicacion: string | null;
  mueble: string | null;
  municipio: string | null;
  plaza: string | null;
  tradicional_digital: string | null;
  latitud: number;
  longitud: number;
  tarifa_publica: number | null;
  cto: string | null;
  imagen_url: string | null;
  aud_impactos: number | null;
}

export interface CircuitoParaDisponibilidad {
  formato: string;
  tipo?: string;
  nivel_socioeconomico?: string;
  estados?: string;
  ciudad?: string;
  zona_mapa?: string | null;
  inicio_periodo: string;
  fin_periodo: string;
}

export async function disponiblesDeCircuito(cara: CircuitoParaDisponibilidad): Promise<PiezaLibre[]> {
  const r = await api.post<ApiResponse<PiezaLibre[]>>('/solicitudes/disponibilidad-lista', { cara });
  return r.data.data || [];
}

/** Importe de un circuito: suma de tarifas de sus caras con el descuento (%) aplicado. */
export function importeConDescuento(tarifas: number[], descuentoPct: number): { bruto: number; neto: number } {
  const bruto = tarifas.reduce((s, t) => s + (Number(t) || 0), 0);
  const d = Math.min(Math.max(Number(descuentoPct) || 0, 0), 100);
  return { bruto, neto: Math.round(bruto * (1 - d / 100) * 100) / 100 };
}
