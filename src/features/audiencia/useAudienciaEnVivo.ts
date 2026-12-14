import { useEffect, useRef, useState } from 'react';
import type { ResultadoAudiencia } from '../../services/audiencia.service';

/**
 * Pide las métricas al servicio único con debounce (300 ms) cada vez que cambia
 * la selección. `clave` identifica la selección (p. ej. ids ordenados): si no
 * cambia, no se repite el request. Cancela el request anterior si llega uno nuevo.
 */
export function useAudienciaEnVivo<T>(
  entrada: T, clave: string, pedir: (e: T, signal: AbortSignal) => Promise<ResultadoAudiencia>, activo = true, esperaMs = 300,
) {
  const [res, setRes] = useState<{ clave: string; data: ResultadoAudiencia | null; error: string | null } | null>(null);
  // Lo último que se pidió: se lee al disparar el request (no en el render).
  const ref = useRef({ entrada, pedir });
  useEffect(() => { ref.current = { entrada, pedir }; });

  useEffect(() => {
    if (!activo) return;
    const ctrl = new AbortController();
    const t = setTimeout(() => {
      ref.current.pedir(ref.current.entrada, ctrl.signal)
        .then((data) => setRes({ clave, data, error: null }))
        .catch((e) => { if (!ctrl.signal.aborted) setRes((prev) => ({ clave, data: prev?.data ?? null, error: (e as Error).message })); });
    }, esperaMs);
    return () => { clearTimeout(t); ctrl.abort(); };
  }, [clave, activo, esperaMs]);

  return {
    // Mientras llega lo nuevo se queda lo anterior (no parpadea a vacío).
    data: activo ? res?.data ?? null : null,
    cargando: activo && res?.clave !== clave,
    error: activo ? res?.error ?? null : null,
  };
}
