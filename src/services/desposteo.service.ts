import { AxiosError } from 'axios';
import api from '../lib/api';

// Filtro Autorizacion "Quitar Posteo" — cliente HTTP.

export type EstatusDesposteo =
  | 'solicitado'
  | 'filtro_aprobado'
  | 'aprobado'
  | 'rechazado'
  | 'ejecutado';

export type TipoNota =
  | 'inicio'
  | 'ajuste'
  | 'aprobacion_gerente'
  | 'rechazo_gerente'
  | 'aprobacion_facturacion'
  | 'rechazo_facturacion'
  | 'ejecucion';

export interface SnapshotAPS {
  aps: number;
  campania_id: number;
  campania_nombre: string;
  cliente_nombre: string | null;
  razon_social: string | null;
  post_log_id: number | null;
  posted_at: string | null;
  doc_entry: number | null;
  doc_num: number | null;
  monto_estimado: number;
  circuitos: Array<{
    id: number;
    articulo: string | null;
    formato: string | null;
    ciudad: string | null;
    costo: number;
  }>;
}

export interface DesposteoSolicitud {
  id: number;
  campania_id: number;
  aps: number;
  post_log_id: number | null;
  snapshot_aps: string | null;
  estatus: EstatusDesposteo;
  solicitado_por_id: number;
  solicitado_por_nombre: string;
  filtro_gc_id: number | null;
  filtro_gc_nombre: string | null;
  filtro_gc_at: string | null;
  facturacion_id: number | null;
  facturacion_nombre: string | null;
  facturacion_at: string | null;
  ti_ejecutor_id: number | null;
  ti_ejecutor_nombre: string | null;
  ti_ejecutor_at: string | null;
  sin_autorizacion: boolean;
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
}

export interface DesposteoNota {
  id: number;
  desposteo_id: number;
  usuario_id: number;
  usuario_nombre: string;
  tipo: TipoNota;
  nota: string;
  created_at: string;
}

export interface DesposteoDetalle {
  solicitud: DesposteoSolicitud;
  notas: DesposteoNota[];
}

export interface VerificarResult {
  ok: boolean;
  solicitudId?: number;
  motivo?: string;
}

// Desglose enriquecido del APS (catorcena -> plaza/formato -> articulos)
export interface DesgloseArticulo {
  id: number;
  articulo: string | null;
  grupo_masivo_id: number | null;
  tipo: string | null;
  caras: number;
  tarifa_publica: number;
  inversion: number;
  costo: number;
}
export interface DesglosePlazaFormato {
  plaza: string;
  formato: string;
  caras_total: number;
  inversion_total: number;
  articulos: DesgloseArticulo[];
}
export interface DesgloseCatorcena {
  numero: number | null;
  anio: number | null;
  inicio_periodo: string | null;
  caras_total: number;
  inversion_total: number;
  plazas: DesglosePlazaFormato[];
}
export interface DesgloseAps {
  campania_id: number;
  campania_nombre: string;
  aps: number;
  razon_social: string | null;
  cliente_nombre: string | null;
  cuic: number | null;
  marca: string | null;
  post_log_id: number | null;
  posted_at: string | null;
  doc_entry: number | null;
  doc_num: number | null;
  caras_total: number;
  inversion_total: number;
  catorcenas: DesgloseCatorcena[];
}

// Estado de desposteo por APS (para badges en el listado)
export type EstadoAps = {
  estatus: 'solicitado' | 'filtro_aprobado' | 'aprobado' | 'ejecutado' | 'rechazado';
  solicitud_id: number;
};
export type EstadosApsMap = Record<number, EstadoAps>;

function extractApiError(err: unknown, fallback: string): Error {
  if (err instanceof AxiosError) {
    const serverError = err.response?.data as { error?: string; detalles?: unknown } | undefined;
    if (serverError?.error) return new Error(serverError.error);
  }
  if (err instanceof Error) return err;
  return new Error(fallback);
}

export const desposteoService = {
  async solicitar(input: { campania_id: number; aps: number; nota: string }): Promise<DesposteoSolicitud> {
    try {
      const { data } = await api.post('/desposteo/solicitar', input);
      if (!data.success) throw new Error(data.error || 'Error al solicitar la cancelación de facturado');
      return data.data as DesposteoSolicitud;
    } catch (err) {
      throw extractApiError(err, 'Error al solicitar la cancelación de facturado');
    }
  },

  async listar(params: { campania_id?: number; estatus?: EstatusDesposteo; incluir_ejecutados?: boolean }): Promise<DesposteoSolicitud[]> {
    try {
      const q = new URLSearchParams();
      if (params.campania_id) q.set('campania_id', String(params.campania_id));
      if (params.estatus) q.set('estatus', params.estatus);
      if (params.incluir_ejecutados) q.set('incluir_ejecutados', '1');
      const { data } = await api.get(`/desposteo?${q.toString()}`);
      if (!data.success) throw new Error(data.error || 'Error al listar');
      return data.data as DesposteoSolicitud[];
    } catch (err) {
      throw extractApiError(err, 'Error al listar solicitudes de cancelación de facturado');
    }
  },

  async detalle(id: number): Promise<DesposteoDetalle> {
    try {
      const { data } = await api.get(`/desposteo/${id}`);
      if (!data.success) throw new Error(data.error || 'Error al obtener detalle');
      return data.data as DesposteoDetalle;
    } catch (err) {
      throw extractApiError(err, 'Error al obtener detalle de cancelación de facturado');
    }
  },

  async historial(campania_id: number, aps: number): Promise<DesposteoNota[]> {
    try {
      const { data } = await api.get(`/desposteo/historial?campania_id=${campania_id}&aps=${aps}`);
      if (!data.success) throw new Error(data.error || 'Error al obtener historial');
      return data.data as DesposteoNota[];
    } catch (err) {
      throw extractApiError(err, 'Error al obtener historial de notas');
    }
  },

  async apsDetalle(campania_id: number, aps: number): Promise<DesgloseAps> {
    try {
      const { data } = await api.get(`/desposteo/aps-detalle?campania_id=${campania_id}&aps=${aps}`);
      if (!data.success) throw new Error(data.error || 'Error al obtener desglose');
      return data.data as DesgloseAps;
    } catch (err) {
      throw extractApiError(err, 'Error al obtener desglose de ODC');
    }
  },

  async estadosAps(campania_id: number): Promise<EstadosApsMap> {
    try {
      const { data } = await api.get(`/desposteo/estados-aps?campania_id=${campania_id}`);
      if (!data.success) throw new Error(data.error || 'Error al obtener estados');
      return data.data as EstadosApsMap;
    } catch (err) {
      throw extractApiError(err, 'Error al obtener estados de ODC');
    }
  },

  async verificar(campania_id: number, aps: number): Promise<VerificarResult> {
    try {
      const { data } = await api.get(`/desposteo/verificar?campania_id=${campania_id}&aps=${aps}`);
      if (!data.success) throw new Error(data.error || 'Error al verificar');
      return data.data as VerificarResult;
    } catch (err) {
      throw extractApiError(err, 'Error al verificar autorizacion de cancelación de facturado');
    }
  },

  async filtroAprobar(id: number, nota?: string): Promise<DesposteoSolicitud> {
    try {
      const { data } = await api.post(`/desposteo/${id}/filtro/aprobar`, { nota });
      if (!data.success) throw new Error(data.error || 'Error al aprobar filtro');
      return data.data as DesposteoSolicitud;
    } catch (err) {
      throw extractApiError(err, 'Error al aprobar filtro');
    }
  },

  async filtroRechazar(id: number, nota: string): Promise<DesposteoSolicitud> {
    try {
      const { data } = await api.post(`/desposteo/${id}/filtro/rechazar`, { nota });
      if (!data.success) throw new Error(data.error || 'Error al rechazar filtro');
      return data.data as DesposteoSolicitud;
    } catch (err) {
      throw extractApiError(err, 'Error al rechazar filtro');
    }
  },

  async aprobar(id: number, nota?: string): Promise<DesposteoSolicitud> {
    try {
      const { data } = await api.post(`/desposteo/${id}/aprobar`, { nota });
      if (!data.success) throw new Error(data.error || 'Error al aprobar');
      return data.data as DesposteoSolicitud;
    } catch (err) {
      throw extractApiError(err, 'Error al aprobar la cancelación de facturado');
    }
  },

  async rechazar(id: number, nota: string): Promise<DesposteoSolicitud> {
    try {
      const { data } = await api.post(`/desposteo/${id}/rechazar`, { nota });
      if (!data.success) throw new Error(data.error || 'Error al rechazar');
      return data.data as DesposteoSolicitud;
    } catch (err) {
      throw extractApiError(err, 'Error al rechazar la cancelación de facturado');
    }
  },
};

// Etiquetas legibles.
export const ESTATUS_LABEL: Record<EstatusDesposteo, string> = {
  solicitado: 'Solicitado',
  filtro_aprobado: 'En facturacion',
  aprobado: 'Aprobado (pendiente TI)',
  rechazado: 'Rechazado',
  ejecutado: 'Ejecutado',
};

export const TIPO_NOTA_LABEL: Record<TipoNota, string> = {
  inicio: 'Inicio',
  ajuste: 'Ajuste',
  aprobacion_gerente: 'Check gerente',
  rechazo_gerente: 'Rechazo gerente',
  aprobacion_facturacion: 'Aprobado facturacion',
  rechazo_facturacion: 'Rechazado facturacion',
  ejecucion: 'Ejecutado',
};

// Feature flag: si false, oculta el boton de solicitar desposteo.
//
// PRENDIDO el 2026-09-17 junto con el del back (deben ir iguales): ya estan
// el drawer con finalizar tarea, el modal enriquecido, los badges por APS y
// la matriz de roles. Falta solo el escalado por tabulador, que mientras Jos
// no defina los rangos corre con el comportamiento actual (siempre pasa por
// el filtro del gerente comercial).
export const FEATURE_SOLICITAR_DESPOSTEO_ACTIVE = true;

// Roles con permisos (deben coincidir con back).
// Feedback Jos: Asesores + Analistas pueden iniciar; Admin/TI no.
const ROLES_ASESOR = ['Asesor Comercial', 'Asesor Comercial Aeropuerto'];
const ROLES_ANALISTA = ['Asesor Analista', 'Analista de Servicio al Cliente', 'Analista de Aeropuerto'];
const ROLES_SOLICITA = [...ROLES_ASESOR, ...ROLES_ANALISTA];
const ROLES_FILTRO_GC = [
  'Gerente Comercial Vía Pública',
  'Gerente Comercial Via Publica',
  'Gerente Comercial Plazas',
  'Gerente Comercial (Plazas)',
  'Gerente Comercial',
  'Administrador',
  'DEV',
];
// Fix 2026-09-17: faltaban 'Analista de Facturación y Cobranza' y
// 'Especialista de Facturación'. Con solo los coordinadores, un analista de
// facturación abría el modal en solo lectura y no podía aprobar. Los 4 roles
// son los que el resto del sistema ya trata como facturación.
const ROLES_FACTURACION = [
  'Coordinador de Facturación y Cobranza',
  'Coordinador de Facturación',
  'Analista de Facturación y Cobranza',
  'Especialista de Facturación',
  'Administrador',
  'DEV',
];
const ROLES_BYPASS = ['Administrador', 'DEV'];
const ROLES_TI = ['Gerente de TI', 'Especialista de TI', 'Analista de TI'];

/**
 * Compara roles sin depender de acentos ni mayúsculas.
 *
 * Los `user_role` de la BD no están normalizados y las dos bases difieren:
 * en PROD el coordinador de facturación está guardado SIN acento
 * ('Coordinador de Facturacion y Cobranza') y en PRUEBAS CON acento. Con una
 * comparación exacta, en producción no pasaba ningún guard de facturación.
 * Espejo de `rolEnLista()` del back (`utils/permissions.ts`).
 */
function normalizarRol(rol?: string | null): string {
  return (rol || '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

function rolEnLista(rol: string | null | undefined, lista: readonly string[]): boolean {
  const objetivo = normalizarRol(rol);
  if (!objetivo) return false;
  return lista.some(r => normalizarRol(r) === objetivo);
}

export function puedeSolicitarDesposteo(rol?: string | null): boolean {
  if (!FEATURE_SOLICITAR_DESPOSTEO_ACTIVE) return false;
  return rolEnLista(rol, ROLES_SOLICITA);
}
export function puedeFiltrarDesposteo(rol?: string | null): boolean {
  return rolEnLista(rol, ROLES_FILTRO_GC);
}
export function puedeAprobarDesposteoFacturacion(rol?: string | null): boolean {
  return rolEnLista(rol, ROLES_FACTURACION);
}
export function puedeBypassearDesposteo(rol?: string | null): boolean {
  return rolEnLista(rol, ROLES_BYPASS);
}
export function esRolTIDesposteo(rol?: string | null): boolean {
  return rolEnLista(rol, ROLES_TI);
}
