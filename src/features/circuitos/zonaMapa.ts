/**
 * Zona de un circuito por mapa (solicitudCaras.zona_mapa).
 *
 * null = zona por campos (plaza / ciudad / municipios, como siempre).
 * Con zona: la plaza sigue obligatoria y los municipios se sustituyen por
 * pines con radio. Una cara entra si está dentro de al menos un radio (una
 * sola vez aunque caiga en varios). Formato, periodo y NSE siguen aplicando.
 * Se guarda en el circuito, así viaja de solicitud a propuesta y campaña.
 */
export interface PinZona { lat: number; lng: number; range: number; name?: string }
export interface ZonaMapa { pines: PinZona[] }

export const RANGOS_ZONA = [100, 200, 300, 500, 1000, 2000, 3000, 5000];

/** JSON guardado → objeto. Una zona "en mapa" sin pines todavía es válida mientras se edita. */
export function parseZona(raw: string | null | undefined): ZonaMapa | null {
  if (!raw) return null;
  try {
    const z = JSON.parse(raw) as ZonaMapa;
    return Array.isArray(z?.pines) ? { pines: z.pines } : null;
  } catch {
    return null;
  }
}

export const serializarZona = (z: ZonaMapa | null): string | null => (z ? JSON.stringify({ pines: z.pines }) : null);

/** ¿El circuito está en modo mapa? (aunque aún no tenga pines). */
export const esZonaMapa = (raw: string | null | undefined): boolean => parseZona(raw) !== null;

/** En modo mapa sin ningún pin: no se puede guardar así. */
export const zonaIncompleta = (raw: string | null | undefined): boolean => {
  const z = parseZona(raw);
  return !!z && z.pines.length === 0;
};

/** Para el payload: modo mapa sin pines no se manda (el back lo guardaría como "por campos"). */
export const zonaParaGuardar = (raw: string | null | undefined): string | null => {
  const z = parseZona(raw);
  return z && z.pines.length ? serializarZona(z) : null;
};

export function resumenZona(raw: string | null | undefined): string | null {
  const z = parseZona(raw);
  if (!z) return null;
  const n = z.pines.length;
  return n === 1 ? `Mapa · 1 pin (${z.pines[0].range} m)` : `Mapa · ${n} pines`;
}

const R = 6_371_000;
const rad = (g: number) => (g * Math.PI) / 180;

export function distanciaM(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const dLat = rad(lat2 - lat1);
  const dLng = rad(lng2 - lng1);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(rad(lat1)) * Math.cos(rad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(a));
}

/** Sin zona (o sin pines) todo entra. */
export function dentroDeZona(lat: number | null | undefined, lng: number | null | undefined, zona: ZonaMapa | null): boolean {
  if (!zona || !zona.pines.length) return true;
  const la = Number(lat);
  const ln = Number(lng);
  if (!Number.isFinite(la) || !Number.isFinite(ln)) return false;
  return zona.pines.some((p) => distanciaM(la, ln, p.lat, p.lng) <= p.range);
}

/**
 * Buscador de formatos: deja solo lo que cae en la zona del circuito. Lo ya
 * reservado para el circuito se conserva aunque quede fuera (cambiaron los
 * pines): no se libera en automático.
 */
export function filtrarPorZona<T extends { latitud: number | null; longitud: number | null; ya_reservado_para_cara?: boolean }>(
  rows: T[], raw: string | null | undefined,
): T[] {
  const z = parseZona(raw);
  if (!z || !z.pines.length) return rows;
  return rows.filter((r) => r.ya_reservado_para_cara || dentroDeZona(r.latitud, r.longitud, z));
}
