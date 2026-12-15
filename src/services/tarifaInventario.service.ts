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
