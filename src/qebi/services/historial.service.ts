/**
 * Historial de acciones e impacto (Variaciones) con los datos vivos del demo
 * (`/api/qebi/historial/*`, `/api/qebi/impacto`). Mismas firmas que el servicio
 * de bi-back. El tiempo real usa el socket del demo y, como respaldo, revisa
 * cada 15 s si hubo cambios (no todos los movimientos emiten evento).
 */
import { io, type Socket } from 'socket.io-client';
import type { ContextoHistorial, EventoHistorial, FiltrosHistorial, ResumenHistorial } from '../types/historial';
import type { Impacto } from '../types/reportes';
import { anioActividad, qebiGet } from '../lib/demoApi';

export function getEventos(f: Partial<FiltrosHistorial>): Promise<EventoHistorial[]> {
  return qebiGet<EventoHistorial[]>('/historial/eventos', {
    categoria: f.categoria, campaniaId: f.campaniaId, usuario: f.usuario,
    soloImpacto: f.soloImpacto || null, desde: f.desde, hasta: f.hasta, limit: f.limit,
  });
}

export function getResumenHistorial(f: Partial<FiltrosHistorial> = {}): Promise<ResumenHistorial> {
  return qebiGet<ResumenHistorial>('/historial/resumen', { desde: f.desde, hasta: f.hasta });
}

export function getContexto(refId: number): Promise<ContextoHistorial> {
  return qebiGet<ContextoHistorial>(`/historial/contexto/${refId}`);
}

export function getImpacto(anio?: number): Promise<Impacto> {
  return qebiGet<Impacto>('/impacto', { anio: anio ?? anioActividad() });
}

export type EstadoWS = 'conectado' | 'desconectado';

const SOCKET_URL = import.meta.env.VITE_API_URL?.replace('/api', '') || 'http://localhost:3000';
// Salas del demo que emiten cambios de cotizaciones, propuestas, campañas, reservas e historial.
const SALAS = ['join-historial', 'join-solicitudes', 'join-propuestas', 'join-campanas', 'join-dashboard', 'join-inventario'];

/**
 * Avisa cuando algo cambia en el demo (reservas, propuestas, campañas, historial…).
 * `onEventos` recibe los eventos nuevos del historial (puede venir vacío si el
 * cambio no dejó historial, p. ej. una reserva).
 */
export function suscribirEventos(
  onEventos: (eventos: EventoHistorial[]) => void,
  onEstado: (estado: EstadoWS) => void
): () => void {
  let activo = true;
  let ultimoId = 0;
  let version: string | null = null;

  const avisar = async () => {
    if (!activo) return;
    const nuevos = await getEventos({ limit: 50 }).catch(() => [] as EventoHistorial[]);
    const frescos = nuevos.filter((e) => e.id > ultimoId);
    if (nuevos.length) ultimoId = Math.max(ultimoId, ...nuevos.map((e) => e.id));
    if (activo) onEventos(frescos);
  };

  // Línea base (sin disparar recarga).
  getEventos({ limit: 1 }).then((e) => { ultimoId = e[0]?.id ?? 0; }).catch(() => {});

  const socket: Socket = io(SOCKET_URL, { transports: ['websocket', 'polling'], reconnection: true });
  socket.on('connect', () => { SALAS.forEach((s) => socket.emit(s)); onEstado('conectado'); });
  socket.on('disconnect', () => onEstado('desconectado'));
  socket.onAny(() => { void avisar(); });

  const revisar = async () => {
    const v = await qebiGet<string>('/version').catch(() => null);
    if (v == null || !activo) return;
    if (version != null && v !== version) void avisar();
    version = v;
  };
  void revisar();
  const timer = setInterval(() => { void revisar(); }, 15_000);

  return () => {
    activo = false;
    clearInterval(timer);
    socket.offAny();
    socket.disconnect();
  };
}
