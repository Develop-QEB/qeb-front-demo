import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ChevronDown, ChevronUp, Eye, Info, Loader2, Trophy } from 'lucide-react';
import { audienciaService, type FiltrosAudienciaDashboard, type GrupoAudiencia } from '../../services/audiencia.service';
import { fmtEntero, fmtFrecuencia, LEYENDA_ALCANCE, PERIODO_LABEL } from './formato';

// Nombre en pantalla del estatus activo (el valor 'Bloqueado' se muestra como No Disponible).
const ESTATUS_LABEL: Record<string, string> = { Bloqueado: 'No Disponible' };

/**
 * Dashboard de inventarios · Audiencia: impactos totales del inventario (cifra
 * del operador en su periodo base), cobertura de datos, desglose por plaza,
 * formato y tipo, y ranking de ubicaciones. Todo sale del servicio único.
 *
 * Responde a los mismos filtros que Inventario Detallado: plaza, formato, tipo,
 * periodo y la tarjeta de estatus activa (Disponible / Reservado / Vendido / No
 * Disponible). Se contrae y expande desde su encabezado, igual que esa tabla.
 */
export function AudienciaDashboard({ filtros, estatus, enabled = true, isDark }: {
  filtros: Omit<FiltrosAudienciaDashboard, 'estatus'>;
  /** Estatus activo del dashboard; 'total' o vacío = todo el inventario. */
  estatus?: string;
  /** false mientras el dashboard todavía no resuelve su periodo inicial. */
  enabled?: boolean;
  isDark: boolean;
}) {
  const [expanded, setExpanded] = useState(true);
  const estatusFiltro = estatus && estatus !== 'total' ? estatus : undefined;
  const { data, isLoading, isFetching } = useQuery({
    queryKey: ['dashboard', 'audiencia', filtros, estatusFiltro],
    queryFn: () => audienciaService.dashboard({ ...filtros, estatus: estatusFiltro }),
    staleTime: 60_000,
    enabled,
    // Al cambiar un filtro se conservan las cifras anteriores hasta que llegan las nuevas.
    placeholderData: (prev) => prev,
  });
  const cargando = isLoading || isFetching || !enabled;

  const tx = isDark ? 'text-white' : 'text-gray-900';
  const sub = isDark ? 'text-zinc-400' : 'text-gray-500';
  const tenue = isDark ? 'text-zinc-500' : 'text-gray-400';
  const card = `rounded-2xl border backdrop-blur-xl ${isDark ? 'border-purple-900/30 bg-[#1a1025]/90' : 'border-purple-200/50 bg-white/90'} shadow-xl`;
  const caja = isDark ? 'bg-zinc-800/60' : 'bg-gray-50';

  const t = data?.total;
  const cobertura = t && t.caras_totales > 0 ? Math.round((t.caras_con_dato / t.caras_totales) * 100) : 0;
  const top = (data?.ranking || []).slice(0, 10);
  const maxTop = Math.max(1, ...top.map((r) => r.impactos || 0));

  return (
    <section className={`${card} overflow-hidden`} aria-busy={cargando || undefined}>
      <button
        type="button"
        onClick={() => setExpanded((v) => !v)}
        aria-expanded={expanded}
        className={`flex w-full flex-wrap items-center justify-between gap-3 p-3 text-left transition-colors md:p-4 ${isDark ? 'hover:bg-purple-500/10' : 'hover:bg-purple-50/50'} ${expanded ? `border-b ${isDark ? 'border-purple-900/30' : 'border-purple-200/50'}` : ''}`}
      >
        <span className="flex min-w-0 items-center gap-3">
          <span className={`flex-shrink-0 rounded-lg p-2 ${isDark ? 'bg-violet-500/10' : 'bg-violet-50'}`}>
            <Eye className={`h-4 w-4 ${isDark ? 'text-violet-300' : 'text-violet-600'}`} />
          </span>
          <span className="min-w-0">
            <span className={`flex items-center gap-2 text-sm font-medium ${isDark ? 'text-white' : 'text-gray-800'}`}>
              Audiencia del inventario
              {estatusFiltro && (
                <span className={`rounded-full border px-2 py-0.5 text-[11px] font-medium ${isDark ? 'border-pink-500/30 bg-pink-500/20 text-pink-300' : 'border-pink-200 bg-pink-50 text-pink-600'}`}>
                  {ESTATUS_LABEL[estatusFiltro] || estatusFiltro}
                </span>
              )}
              {cargando && <Loader2 className="h-4 w-4 animate-spin text-violet-400" />}
            </span>
            <span className={`block text-xs ${tenue}`}>
              {t ? `${fmtEntero(t.impactos)} impactos · ${t.caras_totales.toLocaleString()} caras` : 'Calculando...'}
            </span>
          </span>
        </span>
        <span className="flex items-center gap-3">
          {data && <span className={`hidden text-xs md:inline ${sub}`}>Cifras del operador, base {PERIODO_LABEL[data.periodo_base]} · cada ubicación cuenta una vez</span>}
          {expanded ? <ChevronUp className={`h-5 w-5 ${isDark ? 'text-purple-400' : 'text-purple-500'}`} /> : <ChevronDown className={`h-5 w-5 ${isDark ? 'text-purple-400' : 'text-purple-500'}`} />}
        </span>
      </button>

      {expanded && (!cargando && (!t || t.caras_totales === 0) ? (
        <p className={`p-4 text-sm md:p-5 ${sub}`}>No hay inventario con estos filtros.</p>
      ) : (
        <div className={`p-4 transition-opacity md:p-5 ${isFetching && data ? 'opacity-60' : ''}`}>
          {/* Cifras principales */}
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-[1.4fr_1fr_1fr_1.2fr]">
            <div className="col-span-2 rounded-xl bg-marca-primario px-4 py-3 text-white lg:col-span-1">
              <p className="text-3xl font-bold tabular-nums leading-tight">{t ? fmtEntero(t.impactos) : '—'}</p>
              <p className="text-xs font-medium text-white/80">Impactos totales</p>
            </div>
            <div className={`rounded-xl px-4 py-3 ${caja}`}>
              <p className={`text-xl font-bold tabular-nums leading-tight ${tx}`}>{t ? fmtEntero(t.alcance) : '—'}</p>
              <p className={`text-xs font-medium ${sub}`}>Alcance acumulado</p>
            </div>
            <div className={`rounded-xl px-4 py-3 ${caja}`}>
              <p className={`text-xl font-bold tabular-nums leading-tight ${tx}`}>{t ? fmtFrecuencia(t.frecuencia) : '—'}</p>
              <p className={`text-xs font-medium ${sub}`}>Frecuencia</p>
            </div>
            <div className={`col-span-2 rounded-xl px-4 py-3 lg:col-span-1 ${caja}`}>
              <div className="flex items-baseline justify-between gap-2">
                <p className={`text-xl font-bold tabular-nums leading-tight ${tx}`}>{cobertura}%</p>
                <p className={`text-xs tabular-nums ${sub}`}>{t?.caras_con_dato ?? 0} de {t?.caras_totales ?? 0} caras</p>
              </div>
              <div className={`mt-1.5 h-1.5 overflow-hidden rounded-full ${isDark ? 'bg-zinc-700' : 'bg-gray-200'}`}>
                <div className="h-full rounded-full bg-violet-500" style={{ width: `${cobertura}%` }} />
              </div>
              <p className={`mt-1 text-xs font-medium ${sub}`}>Cobertura de datos · {t?.ubicaciones ?? 0} ubicaciones</p>
            </div>
          </div>

          {/* Desgloses */}
          <div className="mt-5 grid gap-5 lg:grid-cols-3">
            <Desglose titulo="Por plaza" grupos={data?.por_plaza || []} isDark={isDark} />
            <Desglose titulo="Por formato" grupos={data?.por_formato || []} isDark={isDark} />
            <Desglose titulo="Por tipo" grupos={data?.por_tipo || []} isDark={isDark} />
          </div>

          {/* Ranking de ubicaciones */}
          {top.length > 0 && (
            <div className="mt-5">
              <p className={`mb-2 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider ${sub}`}>
                <Trophy className="h-3.5 w-3.5 text-violet-500" />Ubicaciones con más impactos
              </p>
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className={`text-xs ${sub} ${isDark ? 'border-b border-zinc-700' : 'border-b border-gray-200'}`}>
                      <th className="w-8 py-1.5 pr-2 text-left font-medium">#</th>
                      <th className="py-1.5 pr-3 text-left font-medium">Ubicación</th>
                      <th className="py-1.5 px-3 text-left font-medium">Formato</th>
                      <th className="py-1.5 px-3 text-right font-medium">Caras</th>
                      <th className="w-[34%] py-1.5 px-3 text-right font-medium">Impactos</th>
                      <th className="py-1.5 px-3 text-right font-medium">Alcance acumulado</th>
                      <th className="py-1.5 pl-3 text-right font-medium">Frecuencia</th>
                    </tr>
                  </thead>
                  <tbody>
                    {top.map((r, i) => (
                      <tr key={r.ubicacion} className={isDark ? 'border-b border-zinc-800' : 'border-b border-gray-100'}>
                        <td className={`py-1.5 pr-2 tabular-nums ${tenue}`}>{i + 1}</td>
                        <td className={`py-1.5 pr-3 font-medium ${tx}`}>{r.ubicacion}</td>
                        <td className={`py-1.5 px-3 text-xs ${sub}`}>{r.formato || '—'}</td>
                        <td className={`py-1.5 px-3 text-right tabular-nums ${sub}`}>{r.caras}</td>
                        <td className="py-1.5 px-3">
                          <div className="flex items-center justify-end gap-2">
                            <div className={`hidden h-1.5 flex-1 overflow-hidden rounded-full sm:block ${isDark ? 'bg-zinc-800' : 'bg-gray-100'}`}>
                              <div className="ml-auto h-full rounded-full bg-violet-500" style={{ width: `${((r.impactos || 0) / maxTop) * 100}%` }} />
                            </div>
                            <span className={`tabular-nums font-semibold ${tx}`}>{fmtEntero(r.impactos)}</span>
                          </div>
                        </td>
                        <td className={`py-1.5 px-3 text-right tabular-nums ${sub}`}>{fmtEntero(r.alcance)}</td>
                        <td className={`py-1.5 pl-3 text-right tabular-nums ${sub}`}>{fmtFrecuencia(r.frecuencia)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          <p className={`mt-4 flex gap-1.5 text-[11px] leading-snug ${tenue}`}>
            <Info className="mt-px h-3 w-3 shrink-0" />
            <span>Fuente: {data?.fuentes.length ? data.fuentes.join(', ') : 'datos del operador'}. Cifra de un periodo base completo, sin prorratear: el periodo y el estatus del dashboard definen qué inventario entra, no cuántos días se suman. {LEYENDA_ALCANCE}</span>
          </p>
        </div>
      ))}
    </section>
  );
}

function Desglose({ titulo, grupos, isDark }: { titulo: string; grupos: GrupoAudiencia[]; isDark: boolean }) {
  const max = Math.max(1, ...grupos.map((g) => g.impactos || 0));
  const tx = isDark ? 'text-zinc-200' : 'text-gray-800';
  const sub = isDark ? 'text-zinc-400' : 'text-gray-500';
  const orden = [...grupos].sort((a, b) => (b.impactos || 0) - (a.impactos || 0));
  return (
    <div className="min-w-0">
      <p className={`mb-2 text-xs font-semibold uppercase tracking-wider ${sub}`}>{titulo}</p>
      {orden.length === 0 ? <p className={`text-sm ${sub}`}>—</p> : (
        <ul className="space-y-2">
          {orden.map((g) => (
            <li key={g.clave}>
              <div className="flex items-baseline justify-between gap-2 text-sm">
                <span className={`truncate ${tx}`} title={g.nombre}>{g.nombre}</span>
                <span className={`shrink-0 tabular-nums font-semibold ${tx}`}>{fmtEntero(g.impactos)}</span>
              </div>
              <div className={`mt-1 h-1.5 overflow-hidden rounded-full ${isDark ? 'bg-zinc-800' : 'bg-gray-100'}`}>
                <div className="h-full rounded-full bg-violet-500" style={{ width: `${((g.impactos || 0) / max) * 100}%` }} />
              </div>
              <p className={`mt-0.5 text-[11px] tabular-nums ${sub}`}>
                Alcance acumulado {fmtEntero(g.alcance)} · Frecuencia {fmtFrecuencia(g.frecuencia)} · {g.caras_con_dato}/{g.caras_totales} caras con dato
              </p>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
