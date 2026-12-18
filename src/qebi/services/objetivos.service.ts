/**
 * Objetivos del demo. El demo no tiene tabla de objetivos: el back responde
 * vacío y lo que se captura vive solo en esta sesión del navegador (se pierde
 * al recargar). Mismas firmas que el servicio de bi-back.
 */
import { qebiGet } from '../lib/demoApi';

export interface ObjetivosData {
  anio: number;
  mensual: Record<number, number>;
  asesores: Record<string, number>;
}

// Lo capturado en la sesión, por año.
const sesion = new Map<number, { mensual: Record<number, number>; asesores: Record<string, number> }>();
const deAnio = (anio: number) => {
  if (!sesion.has(anio)) sesion.set(anio, { mensual: {}, asesores: {} });
  return sesion.get(anio)!;
};

export const getObjetivos = async (anio: number): Promise<ObjetivosData> => {
  const back = await qebiGet<ObjetivosData>('/objetivos', { anio }).catch(() => null);
  const s = deAnio(anio);
  return { anio, mensual: { ...(back?.mensual ?? {}), ...s.mensual }, asesores: { ...(back?.asesores ?? {}), ...s.asesores } };
};

export const putMensual = (anio: number, mes: number, monto: number) => {
  deAnio(anio).mensual[mes] = monto;
  return Promise.resolve();
};
export const putMensualBulk = (anio: number, montos: number[]) => {
  const s = deAnio(anio);
  montos.forEach((m, i) => { s.mensual[i + 1] = m; });
  return Promise.resolve();
};
export const putAsesor = (anio: number, asesor: string, monto: number) => {
  deAnio(anio).asesores[asesor] = monto;
  return Promise.resolve();
};
export const delMensual = (anio: number) => {
  deAnio(anio).mensual = {};
  return Promise.resolve();
};
export const delAsesores = (anio: number) => {
  deAnio(anio).asesores = {};
  return Promise.resolve();
};
