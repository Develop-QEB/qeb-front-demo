import type { ZonaMapa } from '../features/circuitos/zonaMapa';
import api from '../lib/api';

// Switch de disponibilidad: con el switch encendido la propuesta no se reserva
// a mano; el cliente elige el inventario sobre la vista de compartir y su
// selección llega a la misma propuesta como reservado.

export type PiezaEnlace = 'mapa' | 'fichas' | 'lista';
export type DatoVisible = 'ubicacion' | 'tarifa' | 'flujo_nse' | 'coordenadas';
export type EstadoDisponibilidad = 'borrador' | 'enviada' | 'seleccion_recibida';

export const PIEZAS_ENLACE: { value: PiezaEnlace; label: string }[] = [
  { value: 'mapa', label: 'Mapa con pines' },
  { value: 'fichas', label: 'Fichas técnicas' },
  { value: 'lista', label: 'Listado' },
];

export const DATOS_VISIBLES: { value: DatoVisible; label: string }[] = [
  { value: 'ubicacion', label: 'Ubicación' },
  { value: 'tarifa', label: 'Tarifa' },
  { value: 'flujo_nse', label: 'Flujo / NSE' },
  { value: 'coordenadas', label: 'Coordenadas' },
];

export interface DisponibilidadConfig {
  activo: boolean;
  token: string;
  piezas: PiezaEnlace[];
  datos: DatoVisible[];
  estado: EstadoDisponibilidad;
  origen: 'cotizacion' | 'directo';
  enviada_at: string | null;
  seleccion_at: string | null;
}

export interface ReservaDisponibilidad {
  reserva_id: number;
  solicitudCaras_id: number;
  inventario_id: number | null;
  espacio_id: number;
  codigo_unico: string | null;
  ubicacion: string | null;
  plaza: string | null;
  estatus: string;
  ocupado: boolean;
  /** Cambiaron los pines del circuito y la pieza quedó fuera de la zona (no se libera sola). */
  fuera_zona?: boolean;
}

export interface CircuitoPanel {
  id: number;
  etiqueta: string;
  articulo: string | null;
  formato: string;
  tipo: string | null;
  nse: string;
  inicio_periodo: string;
  fin_periodo: string;
  cantidad_propuesta: number;
  cantidad: number;
  cantidad_original: number | null;
  disponibles: number;
  seleccionados: number;
  reservados: number;
  reservas: ReservaDisponibilidad[];
  /** Zona por mapa del circuito (null = por campos). */
  zona: ZonaMapa | null;
  /** Elegidas o reservadas que quedaron fuera de la zona. */
  fuera_zona: number;
}

export interface ChatMensaje {
  id: number;
  autor: 'cliente' | 'asesor';
  nombre: string | null;
  mensaje: string;
  created_at: string;
}

export interface PanelDisponibilidad {
  /** folio = el número que se ve en el listado (id de campaña si existe). */
  propuesta: { id: number; folio: number; status: string; cliente_id: number };
  /** La selección ya había llegado y se reabrió al cliente para ajustes. */
  ajuste: boolean;
  config: DisponibilidadConfig | null;
  recomendado: boolean;
  reservas_activas: number;
  hay_ocupados: boolean;
  cerrada: boolean;
  /** Campaña viva (ya pasó a ventas): la disponibilidad sigue abierta y lo que elija el cliente entra como vendido. */
  campania: { id: number; nombre: string; status: string } | null;
  circuitos: CircuitoPanel[];
  /** Todos los circuitos con su switch de disponibilidad (encendido = el cliente elige). */
  circuitos_todos: CircuitoSwitch[];
  chat: ChatMensaje[];
}

export interface CircuitoSwitch {
  id: number;
  etiqueta: string;
  articulo: string | null;
  formato: string | null;
  tipo: string | null;
  inicio_periodo: string;
  fin_periodo: string;
  cantidad: number;
  reservados: number;
  disponibilidad: boolean;
}

export interface AlternativaSustitucion {
  id: number;
  codigo_unico: string | null;
  ubicacion: string | null;
  plaza: string | null;
  tarifa_publica: number | null;
}

export interface DisponiblesPreviewInput {
  key: string;
  id?: number;
  articulo?: string;
  formato: string;
  tipo?: string;
  nivel_socioeconomico?: string;
  estados?: string;
  ciudad?: string;
  /** Zona por mapa (pines y radios), JSON. */
  zona_mapa?: string | null;
  inicio_periodo: string;
  fin_periodo: string;
}

/** Enlace público que recibe el cliente. */
export function enlaceDisponibilidad(token: string): string {
  return `${window.location.origin}/cliente/disponibilidad/${token}`;
}

export const disponibilidadService = {
  async getPanel(propuestaId: number): Promise<PanelDisponibilidad> {
    const r = await api.get(`/propuestas/${propuestaId}/disponibilidad`);
    return r.data.data;
  },
  async updateConfig(propuestaId: number, body: Partial<{ activo: boolean; piezas: PiezaEnlace[]; datos: DatoVisible[]; origen: 'cotizacion' | 'directo' }>) {
    const r = await api.put(`/propuestas/${propuestaId}/disponibilidad`, body);
    return r.data.data as DisponibilidadConfig;
  },
  /** Switch por circuito. */
  async updateCircuitos(propuestaId: number, ids: number[], activo: boolean) {
    const r = await api.put(`/propuestas/${propuestaId}/disponibilidad/circuitos`, { ids, activo });
    return r.data.data as DisponibilidadConfig | null;
  },
  async enviar(propuestaId: number): Promise<{ token: string; estado: EstadoDisponibilidad }> {
    const r = await api.post(`/propuestas/${propuestaId}/disponibilidad/enviar`);
    return r.data.data;
  },
  async alternativas(propuestaId: number, caraId: number): Promise<AlternativaSustitucion[]> {
    const r = await api.get(`/propuestas/${propuestaId}/disponibilidad/alternativas/${caraId}`);
    return r.data.data;
  },
  async sustituir(propuestaId: number, reservaId: number, inventarioId: number): Promise<{ anterior: string; nueva: string }> {
    const r = await api.post(`/propuestas/${propuestaId}/disponibilidad/sustituir`, { reservaId, inventarioId });
    return r.data.data;
  },
  /** Devuelve la vista al cliente para que complete o cambie su selección. */
  async reabrir(propuestaId: number, mensaje?: string): Promise<void> {
    await api.post(`/propuestas/${propuestaId}/disponibilidad/reabrir`, mensaje ? { mensaje } : {});
  },
  /** Disponibles por circuito mientras se captura la cotización (aún sin propuesta). */
  async preview(caras: DisponiblesPreviewInput[]): Promise<{ key: string; disponibles: number | null }[]> {
    const r = await api.post('/solicitudes/disponibilidad-preview', { caras });
    return r.data.data;
  },
  async enviarMensaje(propuestaId: number, mensaje: string): Promise<ChatMensaje> {
    const r = await api.post(`/propuestas/${propuestaId}/chat`, { mensaje });
    return r.data.data;
  },
};

// ─── Vista pública del cliente (sin sesión, por token) ───────────────────────

export interface ItemCliente {
  id: number;
  codigo_unico: string | null;
  mueble: string | null;
  plaza: string | null;
  tradicional_digital: string | null;
  medidas: string | null;
  latitud: number;
  longitud: number;
  ubicacion: string | null;
  municipio: string | null;
  entre_calles: string | null;
  orientacion: string | null;
  tarifa_publica: number | null;
  tipo_de_cara: string | null;
  nivel_socioeconomico: string | null;
  vendido: boolean;
  fuera_zona?: boolean;
  // Ficha y métricas del proveedor (por sitio = cto). Ver features/propuestas/fichasProveedor.tsx.
  cto?: string | null;
  imagen_url?: string | null;
  ficha_url?: string | null;
  aud_impactos?: number | null;
  aud_alcance?: number | null;
  aud_frecuencia?: number | string | null;
  aud_nivel?: string | null;
}

export interface CircuitoCliente {
  id: number;
  etiqueta: string;
  articulo: string | null;
  formato: string;
  tipo: string | null;
  inicio_periodo: string;
  fin_periodo: string;
  bonificado: boolean;
  cantidad_propuesta: number;
  cantidad: number;
  max_cantidad: number;
  seleccion: number[];
  zona: ZonaMapa | null;
  items: ItemCliente[];
}

export interface VistaCliente {
  propuesta: { id: number; folio: number; status: string };
  campania: string;
  cliente: string | null;
  asesor: string | null;
  fecha_inicio: string | null;
  fecha_fin: string | null;
  piezas: PiezaEnlace[];
  datos: DatoVisible[];
  estado: EstadoDisponibilidad;
  seleccion_at: string | null;
  /** Tu asesor reabrió la selección: lo ya reservado viene marcado. */
  ajuste: boolean;
  cerrada: boolean;
  /** La propuesta muestra métricas de audiencia (interruptor al compartir). */
  audiencia_visible?: boolean;
  /** La vista se abrió desde una campaña en curso. */
  en_campania?: boolean;
  circuitos: CircuitoCliente[];
  reservado: { solicitudCaras_id: number; inventario_id: number | null; codigo_unico: string | null; ubicacion: string | null; plaza: string | null }[];
  chat: ChatMensaje[];
}

const PUBLIC_API = (import.meta.env.VITE_API_URL || 'http://localhost:3000/api') as string;

async function publicFetch<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${PUBLIC_API}/public/disponibilidad/${path}`, {
    ...init,
    headers: { 'Content-Type': 'application/json', ...(init?.headers || {}) },
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok || body.success === false) {
    const e = new Error(body.error || 'No se pudo completar la acción') as Error & { code?: string; status?: number };
    e.code = body.code;
    e.status = res.status;
    throw e;
  }
  return body.data as T;
}

export const disponibilidadPublicService = {
  getVista: (token: string) => publicFetch<VistaCliente>(token),
  seleccionar: (token: string, caraId: number, inventarioId: number, seleccionado: boolean) =>
    publicFetch<void>(`${token}/seleccion`, { method: 'PUT', body: JSON.stringify({ caraId, inventarioId, seleccionado }) }),
  cantidad: (token: string, caraId: number, cantidad: number) =>
    publicFetch<void>(`${token}/cantidad`, { method: 'PUT', body: JSON.stringify({ caraId, cantidad }) }),
  chat: (token: string, mensaje: string) =>
    publicFetch<ChatMensaje>(`${token}/chat`, { method: 'POST', body: JSON.stringify({ mensaje }) }),
  enviar: (token: string) =>
    publicFetch<{ creadas: number; fallidos: string[]; cambios: string[] }>(`${token}/enviar`, { method: 'POST' }),
};
