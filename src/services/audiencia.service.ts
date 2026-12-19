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
  por_tipo?: GrupoAudiencia[];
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

export interface RankingUbicacion {
  ubicacion: string;
  plaza: string | null;
  formato: string | null;
  caras: number;
  impactos: number | null;
  alcance: number | null;
  frecuencia: number | null;
}

export type AudienciaDashboard = ResultadoAudiencia & { ranking: RankingUbicacion[] };

/** Filtros del dashboard de inventarios que aplican a la audiencia. */
export interface FiltrosAudienciaDashboard {
  estado?: string[]; ciudad?: string[]; formato?: string[]; nse?: string[]; tipo?: string[];
  micromacro?: string;
  catorcena_id?: number;
  fecha_inicio?: string;
  fecha_fin?: string;
  /** Disponible | Reservado | Vendido | Bloqueado. Sin valor = todo el inventario. */
  estatus?: string;
}

export interface FilaCargaAudiencia {
  codigo: string;
  impactos?: number | string | null;
  alcance?: number | string | null;
  frecuencia?: number | string | null;
  nivel?: string | null;
}

export interface ResultadoCargaAudiencia {
  aplicado: boolean;
  filas: number;
  caras_actualizadas: number;
  detalle: Array<{
    fila: number; codigo: string; estado: 'ok' | 'no_encontrado' | 'invalido' | 'duplicado';
    caras: string[]; impactos: number | null; alcance: number | null; frecuencia: number | null; nivel: 'cara' | 'ubicacion' | null;
    antes?: { impactos: number | null; alcance: number | null } | null; motivo?: string;
  }>;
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
  /**
   * Dashboard de inventarios: audiencia del inventario con los filtros del dashboard
   * (plaza, formato, tipo, periodo y estatus), los mismos que Inventario Detallado.
   */
  async dashboard(f: FiltrosAudienciaDashboard): Promise<AudienciaDashboard> {
    const params = new URLSearchParams();
    (['estado', 'ciudad', 'formato', 'nse', 'tipo'] as const).forEach((k) => { if (f[k]?.length) params.append(k, f[k]!.join(',')); });
    if (f.micromacro) params.append('micromacro', f.micromacro);
    if (f.catorcena_id) params.append('catorcena_id', String(f.catorcena_id));
    if (f.fecha_inicio) params.append('fecha_inicio', f.fecha_inicio);
    if (f.fecha_fin) params.append('fecha_fin', f.fecha_fin);
    if (f.estatus) params.append('estatus', f.estatus);
    return (await api.get<Resp<AudienciaDashboard>>(`/audiencia/dashboard?${params}`)).data.data;
  },
  /** Carga masiva por Excel: aplicar=false regresa la vista previa del cruce. */
  async cargaExcel(filas: FilaCargaAudiencia[], fuente: string, aplicar: boolean): Promise<ResultadoCargaAudiencia> {
    try {
      return (await api.post<Resp<ResultadoCargaAudiencia>>('/audiencia/carga', { filas, fuente, aplicar })).data.data;
    } catch (e) {
      const msg = (e as { response?: { data?: { error?: string } } })?.response?.data?.error;
      throw new Error(msg || 'No se pudo procesar la carga de métricas');
    }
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
