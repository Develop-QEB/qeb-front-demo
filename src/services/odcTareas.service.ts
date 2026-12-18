import api from '../lib/api';
import { ApiResponse } from '../types';

// Tareas de facturación por ODC. El alta viaja en campanasService.assignAPS y
// finalizar/reabrir usa notificacionesService.update (estatus Atendido/Pendiente).

export const TIPO_TAREA_ODC = 'Facturación ODC';
export const TIPO_SEGUIMIENTO_ODC = 'Seguimiento ODC';
export const ESTATUS_ODC_COMPLETADA = 'ODC completada';
export const ESTATUS_ODC_CANCELADA = 'ODC cancelada';

export function esTareaOdc(tipo?: string | null): boolean {
  return tipo === TIPO_TAREA_ODC || tipo === TIPO_SEGUIMIENTO_ODC;
}

export interface ConfigTareaOdc {
  titulo: string;
  asignados: number[];
  notas?: string;
  /** null = fecha específica (solo entrega); con valor = rango. */
  fecha_inicio: string | null;
  fecha_fin: string;
}

export interface UsuarioAsignableOdc {
  id: number;
  nombre: string;
  rol: string;
}

export interface InventarioOdc {
  rsv_id: number;
  codigo_unico: string | null;
  ubicacion: string | null;
  plaza: string | null;
  mueble: string | null;
  tipo_de_cara: string | null;
  bonificada: boolean;
  cancelado?: boolean;
}

export interface CircuitoOdc {
  id: number;
  articulo: string | null;
  formato: string | null;
  ciudad: string | null;
  tipo: string | null;
  inicio_periodo: string | null;
  fin_periodo: string | null;
  caras: number;
  caras_bonificadas: number;
  tarifa_publica: number;
  descuento: number | null;
  monto: number;
  cancelado?: boolean;
  inventarios: InventarioOdc[];
}

export interface PeriodoOdc {
  inicio: string | null;
  fin: string | null;
  caras: number;
  monto: number;
  circuitos: CircuitoOdc[];
}

export interface DetalleOdc {
  odc: number;
  estatus: 'pendiente' | 'completada' | 'cancelada';
  notas: string | null;
  creado_por: string | null;
  asignado: string | null;
  completada_por: string | null;
  completada_at: string | null;
  cancelada_por: string | null;
  cancelada_at: string | null;
  cliente: {
    nombre: string | null;
    id_cliente: number | string | null;
    razon_social: string | null;
    marca: string | null;
    producto: string | null;
    categoria: string | null;
    agencia: string | null;
    asesor: string | null;
    unidad_negocio: string | null;
  };
  campana: {
    id: number;
    nombre: string | null;
    fecha_inicio: string | null;
    fecha_fin: string | null;
    propuesta_id: number | null;
    solicitud_id: number | null;
  };
  periodos: PeriodoOdc[];
  totales: { circuitos: number; circuitos_cancelados: number; caras: number; monto: number };
  puede_cambiar_estatus: boolean;
}

/** Mensaje legible de un error de la API (axios) o genérico. */
export function mensajeDeError(error: unknown, porDefecto: string): string {
  const e = error as { response?: { data?: { error?: string; message?: string } }; message?: string };
  return e?.response?.data?.error || e?.response?.data?.message || e?.message || porDefecto;
}

export const odcTareasService = {
  async getAsignables(): Promise<{ usuarios: UsuarioAsignableOdc[]; solo_facturacion: boolean }> {
    const response = await api.get<ApiResponse<{ usuarios: UsuarioAsignableOdc[]; solo_facturacion: boolean }>>('/odc-tareas/asignables');
    if (!response.data.success || !response.data.data) {
      throw new Error(response.data.error || 'Error al obtener las personas asignables');
    }
    return response.data.data;
  },

  async getDetalle(tareaId: number): Promise<DetalleOdc> {
    const response = await api.get<ApiResponse<DetalleOdc>>(`/odc-tareas/tarea/${tareaId}`);
    if (!response.data.success || !response.data.data) {
      throw new Error(response.data.error || 'Error al obtener el detalle de la ODC');
    }
    return response.data.data;
  },
};
