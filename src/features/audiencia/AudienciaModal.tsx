import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { useQuery } from '@tanstack/react-query';
import { BarChart3, X } from 'lucide-react';
import { audienciaService, type TipoRegistro } from '../../services/audiencia.service';
import { AudienciaSeccion } from './AudienciaSeccion';
import { fmtEntero, fmtFrecuencia } from './formato';

const SUBTITULO: Record<TipoRegistro, string> = {
  solicitud: 'Inventario reservado',
  propuesta: 'Inventario reservado',
  campania: 'Inventario vendido',
};

/**
 * Icono de estadísticas para los listados (junto a tarifas y caras). Abre un
 * modal con las métricas de audiencia del registro. Solo se activa si el
 * registro tiene inventario reservado; el cálculo es el del servicio único.
 */
export function AudienciaIcono({ tipo, id, titulo, activo, isDark = false }: {
  tipo: TipoRegistro; id: number; titulo: string; activo: boolean; isDark?: boolean;
}) {
  const [abierto, setAbierto] = useState(false);
  return (
    <>
      <button
        type="button"
        disabled={!activo}
        onClick={(e) => { e.stopPropagation(); setAbierto(true); }}
        title={activo ? 'Ver métricas de audiencia' : 'Sin inventario reservado: no hay métricas de audiencia'}
        aria-label="Ver métricas de audiencia"
        className={`inline-flex h-7 w-7 items-center justify-center rounded-lg transition-colors ${
          activo
            ? (isDark ? 'text-violet-300 hover:bg-violet-500/15' : 'text-violet-600 hover:bg-violet-50')
            : (isDark ? 'text-zinc-700 cursor-not-allowed' : 'text-gray-300 cursor-not-allowed')
        }`}
      >
        <BarChart3 className="h-4 w-4" />
      </button>
      {abierto && <AudienciaModal tipo={tipo} id={id} titulo={titulo} isDark={isDark} onClose={() => setAbierto(false)} />}
    </>
  );
}

export function AudienciaModal({ tipo, id, titulo, isDark = false, onClose }: {
  tipo: TipoRegistro; id: number; titulo: string; isDark?: boolean; onClose: () => void;
}) {
  const { data, isLoading } = useQuery({
    queryKey: ['audiencia-registro', tipo, id],
    queryFn: () => audienciaService.calcularRegistro(tipo, id),
    staleTime: 30_000,
  });

  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [onClose]);

  const tx = isDark ? 'text-white' : 'text-zinc-900';
  const sub = isDark ? 'text-zinc-400' : 'text-zinc-500';
  const formatos = data?.por_formato || [];

  return createPortal(
    <div className="fixed inset-0 z-[9999] flex items-center justify-center bg-black/50 p-4" onClick={onClose}>
      <div
        role="dialog" aria-modal="true" aria-label={`Métricas de audiencia · ${titulo}`}
        className={`w-full max-w-3xl max-h-[90vh] overflow-y-auto rounded-2xl shadow-2xl ${isDark ? 'bg-zinc-900 border border-zinc-800' : 'bg-white'}`}
        onClick={(e) => e.stopPropagation()}
      >
        <div className={`sticky top-0 z-10 flex items-center justify-between gap-3 px-5 py-4 border-b ${isDark ? 'bg-zinc-900 border-zinc-800' : 'bg-white border-zinc-200'}`}>
          <div className="min-w-0">
            <p className={`text-xs font-medium uppercase tracking-wide text-violet-500`}>Métricas de audiencia</p>
            <h2 className={`truncate text-base font-semibold ${tx}`}>{titulo}</h2>
          </div>
          <button onClick={onClose} aria-label="Cerrar" className={`rounded-lg p-1.5 ${isDark ? 'text-zinc-400 hover:bg-zinc-800' : 'text-zinc-500 hover:bg-zinc-100'}`}>
            <X className="h-5 w-5" />
          </button>
        </div>
        <div className="p-5 space-y-4">
          <AudienciaSeccion data={data} cargando={isLoading} isDark={isDark} subtitulo={SUBTITULO[tipo]} apilado />
          {formatos.length > 0 && (data?.total.caras_totales ?? 0) > 0 && (
            <div className={`rounded-2xl border p-4 ${isDark ? 'border-zinc-700/60' : 'border-zinc-200'}`}>
              <h4 className={`mb-2 text-sm font-semibold ${tx}`}>Por formato</h4>
              <table className="w-full text-sm">
                <thead>
                  <tr className={`text-xs ${sub}`}>
                    <th className="py-1.5 pr-3 text-left font-medium">Formato</th>
                    <th className="py-1.5 px-3 text-right font-medium">Impactos</th>
                    <th className="py-1.5 px-3 text-right font-medium">Alcance acumulado</th>
                    <th className="py-1.5 px-3 text-right font-medium">Frecuencia</th>
                    <th className="py-1.5 pl-3 text-right font-medium">Caras con dato</th>
                  </tr>
                </thead>
                <tbody>
                  {formatos.map((g) => (
                    <tr key={g.clave} className={`border-t ${isDark ? 'border-zinc-800' : 'border-zinc-100'}`}>
                      <td className={`py-1.5 pr-3 ${tx}`}>{g.nombre}</td>
                      <td className={`py-1.5 px-3 text-right tabular-nums ${tx}`}>{fmtEntero(g.impactos)}</td>
                      <td className={`py-1.5 px-3 text-right tabular-nums ${sub}`}>{fmtEntero(g.alcance)}</td>
                      <td className={`py-1.5 px-3 text-right tabular-nums ${sub}`}>{fmtFrecuencia(g.frecuencia)}</td>
                      <td className={`py-1.5 pl-3 text-right tabular-nums ${sub}`}>{g.caras_con_dato}/{g.caras_totales}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </div>,
    document.body,
  );
}
