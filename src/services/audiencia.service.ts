import api from '../lib/api';

// Métricas de audiencia: el back tiene el SERVICIO ÚNICO de cálculo
// (POST /audiencia/calcular). Ninguna vista suma, prorratea ni divide por su
// cuenta: todas muestran lo que regresa este servicio.

export type PeriodoBase = 'mensual' | 'catorcenal' | 'semanal' | 'diario';
export type TratamientoUbicacion = 'ubicacion' | 'dividir' | 'cara';
export type TipoRegistro = 'solicitud' | 'propuesta' | 'campania';

export interface EntradaCaraAudiencia {
  inventario_id: number;
  inicio?: string | null;
  fin?: string | null;
  spots?: number | null;
  hora_inicio?: string | null;
  hora_fin?: string | null;
  circuito_id?: number | null;
  circuito?: string | null;
}

export interface GrupoAudiencia {
  clave: string;
  nombre: string;
  impactos: number | null;
  /** Alcance ACUMULADO (suma el de cada inventario, no descuenta repetidos). */
  alcance: number | null;
  frecuencia: number | null;
  caras_con_dato: number;
  caras_totales: number;
  ubicaciones: number;
}

export interface CaraAudiencia {
  inventario_id: number;
  codigo_unico: string | null;
  circuito_id: number | null;
  impactos: number | null;
  alcance: number | null;
  contada: boolean;
  con_dato: boolean;
  nivel: 'cara' | 'ubicacion' | null;
}

export interface ResultadoAudiencia {
  total: GrupoAudiencia;
  por_plaza: GrupoAudiencia[];
  por_circuito: GrupoAudiencia[];
  por_formato: GrupoAudiencia[];
  por_cara: CaraAudiencia[];
  periodo_base: PeriodoBase;
  tratamiento_ubicacion: TratamientoUbicacion;
  fuentes: string[];
  motivo?: string;
}

export interface ConfigAudiencia {
  periodo_base: PeriodoBase;
  tratamiento_ubicacion: TratamientoUbicacion;
  horas_operacion_digital: number;
  spots_por_pantalla: number;
  mostrar_en_compartir: boolean;
}

/** Datos del operador por cara (vienen con el inventario; se muestran, no se suman en el front). */
export interface MetricasCara {
  aud_impactos?: number | null;
  aud_alcance?: number | null;
  aud_frecuencia?: number | string | null;
  aud_nivel?: 'cara' | 'ubicacion' | string | null;
}

type Resp<T> = { success: boolean; data: T; error?: string };

export const audienciaService = {
  async calcularCaras(caras: EntradaCaraAudiencia[], signal?: AbortSignal): Promise<ResultadoAudiencia> {
    const r = await api.post<Resp<ResultadoAudiencia>>('/audiencia/calcular', { caras }, { signal });
    return r.data.data;
  },
  async calcularRegistro(tipo: TipoRegistro, id: number): Promise<ResultadoAudiencia> {
    const r = await api.post<Resp<ResultadoAudiencia>>('/audiencia/calcular', { tipo, id });
    return r.data.data;
  },
  async getConfig(): Promise<ConfigAudiencia> {
    return (await api.get<Resp<ConfigAudiencia>>('/audiencia/config')).data.data;
  },
  async getVisibilidad(propuestaId: number): Promise<boolean> {
    return (await api.get<Resp<{ mostrar: boolean }>>(`/audiencia/propuesta/${propuestaId}/visibilidad`)).data.data.mostrar;
  },
  async setVisibilidad(propuestaId: number, mostrar: boolean): Promise<boolean> {
    return (await api.put<Resp<{ mostrar: boolean }>>(`/audiencia/propuesta/${propuestaId}/visibilidad`, { mostrar })).data.data.mostrar;
  },
};

/** Vista pública de disponibilidad: la selección en vivo del cliente. */
export async function audienciaDisponibilidadPublica(
  token: string, seleccion: { circuito_id: number; inventario_ids: number[] }[], signal?: AbortSignal,
): Promise<ResultadoAudiencia> {
  const API_URL = import.meta.env.VITE_API_URL || 'http://localhost:3000';
  const r = await fetch(`${API_URL}/public/disponibilidad/${token}/audiencia`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ seleccion }), signal,
  });
  const j = await r.json();
  if (!j.success) throw new Error(j.error || 'No se pudieron calcular las métricas');
  return j.data;
}
