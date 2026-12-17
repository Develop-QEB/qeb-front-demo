import { Eye, Info, Loader2, Users } from 'lucide-react';
import type { GrupoAudiencia, ResultadoAudiencia } from '../../services/audiencia.service';
import { fmtCorto, fmtEntero, fmtFrecuencia, LEYENDA_ALCANCE, leyendaFuente } from './formato';

/**
 * Sección "Audiencia": impactos como cifra principal, alcance acumulado y
 * frecuencia como secundarias, cobertura de datos (caras con dato / totales),
 * desglose por plaza y circuito, y la leyenda de fuente y alcance acumulado.
 * Solo presenta lo que regresa el servicio único (no calcula nada).
 */
export function AudienciaSeccion({ data, cargando, isDark = false, titulo = 'Audiencia', subtitulo, variante = 'completa', vacio, className = '', apilado = false }: {
  data: ResultadoAudiencia | null | undefined;
  cargando?: boolean;
  isDark?: boolean;
  titulo?: string;
  subtitulo?: string;
  /** compacta = paneles en vivo (sin tablas de desglose). */
  variante?: 'completa' | 'compacta';
  vacio?: string;
  className?: string;
  /** Tablas de desglose una debajo de otra (modales angostos). */
  apilado?: boolean;
}) {
  const t = data?.total;
  const sinNada = !t || t.caras_totales === 0;
  const tx = isDark ? 'text-white' : 'text-zinc-900';
  const sub = isDark ? 'text-zinc-400' : 'text-zinc-500';
  const tenue = isDark ? 'text-zinc-500' : 'text-zinc-400';
  const card = isDark ? 'bg-zinc-900/60 border-zinc-700/60' : 'bg-white border-zinc-200';
  const caja = isDark ? 'bg-zinc-800/70' : 'bg-zinc-50';
  const completa = variante === 'completa';

  return (
    <section className={`rounded-2xl border ${completa ? 'p-4 sm:p-5' : 'p-3.5'} ${card} ${className}`} aria-busy={cargando || undefined}>
      <div className="flex flex-wrap items-baseline justify-between gap-2 mb-3">
        <h3 className={`flex items-center gap-2 text-sm font-semibold ${tx}`}>
          <Eye className="h-4 w-4 text-violet-500" />{titulo}
          {cargando && <Loader2 className="h-3.5 w-3.5 animate-spin text-violet-400" />}
        </h3>
        {(subtitulo || t) && (
          <span className={`text-xs ${sub}`}>
            {subtitulo}{subtitulo && t ? ' · ' : ''}
            {t && <>{t.caras_con_dato} de {t.caras_totales} caras con dato</>}
          </span>
        )}
      </div>

      {sinNada ? (
        <p className={`text-sm ${sub}`}>{data?.motivo || vacio || 'Sin inventario reservado.'}</p>
      ) : (
        <>
          <div className={`grid gap-2 ${completa ? 'sm:grid-cols-[1.4fr_1fr_1fr]' : 'grid-cols-[1.3fr_1fr_1fr]'}`}>
            <div className={`rounded-xl ${completa ? 'px-4 py-3' : 'px-3 py-2'} bg-marca-primario text-white`}>
              <p className={`${completa ? 'text-3xl' : 'text-xl'} font-bold tabular-nums leading-tight`}>{fmtEntero(t.impactos)}</p>
              <p className="text-[11px] font-medium text-white/80">Impactos</p>
            </div>
            <div className={`rounded-xl ${completa ? 'px-4 py-3' : 'px-3 py-2'} ${caja}`}>
              <p className={`${completa ? 'text-xl' : 'text-base'} font-bold tabular-nums leading-tight ${tx}`}>{completa ? fmtEntero(t.alcance) : fmtCorto(t.alcance)}</p>
              <p className={`text-[11px] font-medium ${sub}`}>Alcance acumulado</p>
            </div>
            <div className={`rounded-xl ${completa ? 'px-4 py-3' : 'px-3 py-2'} ${caja}`}>
              <p className={`${completa ? 'text-xl' : 'text-base'} font-bold tabular-nums leading-tight ${tx}`}>{fmtFrecuencia(t.frecuencia)}</p>
              <p className={`text-[11px] font-medium ${sub}`}>Frecuencia</p>
            </div>
          </div>

          {completa && (data!.por_plaza.length > 1 || data!.por_circuito.length > 0) && (
            <div className={`mt-4 grid gap-4 ${apilado ? '' : 'lg:grid-cols-2'}`}>
              {data!.por_plaza.length > 0 && <TablaDesglose titulo="Por plaza" grupos={data!.por_plaza} isDark={isDark} />}
              {data!.por_circuito.length > 0 && <TablaDesglose titulo="Por circuito" grupos={data!.por_circuito} isDark={isDark} />}
            </div>
          )}

          <p className={`mt-3 flex gap-1.5 text-[10px] leading-snug ${tenue}`}>
            <Info className="h-3 w-3 shrink-0 mt-px" />
            <span>{leyendaFuente(data!)} {LEYENDA_ALCANCE}</span>
          </p>
        </>
      )}
    </section>
  );
}

function TablaDesglose({ titulo, grupos, isDark }: { titulo: string; grupos: GrupoAudiencia[]; isDark: boolean }) {
  const th = `px-2 py-1.5 text-[10px] font-semibold uppercase tracking-wider ${isDark ? 'text-zinc-400' : 'text-zinc-500'}`;
  const td = `px-2 py-1.5 tabular-nums ${isDark ? 'text-zinc-200' : 'text-zinc-700'}`;
  return (
    <div className="min-w-0 overflow-x-auto">
      <p className={`mb-1.5 text-[11px] font-semibold uppercase tracking-wider ${isDark ? 'text-zinc-400' : 'text-zinc-500'}`}>{titulo}</p>
      <table className="w-full text-xs">
        <thead>
          <tr className={isDark ? 'border-b border-zinc-700' : 'border-b border-zinc-200'}>
            <th className={`${th} text-left`}>{(t => t.charAt(0).toUpperCase() + t.slice(1))(titulo.replace('Por ', ''))}</th>
            <th className={`${th} text-right`}>Impactos</th>
            <th className={`${th} text-right`}>Alcance acumulado</th>
            <th className={`${th} text-right`}>Frecuencia</th>
            <th className={`${th} text-right`}>Caras con dato</th>
          </tr>
        </thead>
        <tbody>
          {grupos.map((g) => (
            <tr key={g.clave} className={isDark ? 'border-b border-zinc-800' : 'border-b border-zinc-100'}>
              <td className={`${td} max-w-[220px] truncate font-medium`} title={g.nombre}>{g.nombre}</td>
              <td className={`${td} text-right font-semibold`}>{fmtEntero(g.impactos)}</td>
              <td className={`${td} text-right`}>{fmtEntero(g.alcance)}</td>
              <td className={`${td} text-right`}>{fmtFrecuencia(g.frecuencia)}</td>
              <td className={`${td} text-right ${isDark ? 'text-zinc-400' : 'text-zinc-500'}`}>{g.caras_con_dato}/{g.caras_totales}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Insignia "Por ubicación": la cifra es de toda la ubicación y se cuenta una vez. */
export function InsigniaUbicacion({ nivel, isDark = false }: { nivel?: string | null; isDark?: boolean }) {
  if (nivel !== 'ubicacion') return null;
  return (
    <span title="La cifra es de toda la ubicación; si se reservan varias de sus caras, cuenta una sola vez."
      className={`inline-flex items-center gap-0.5 rounded px-1 py-px text-[9px] font-semibold uppercase tracking-wide ${isDark ? 'bg-violet-500/15 text-violet-300' : 'bg-violet-50 text-violet-700'}`}>
      <Users className="h-2.5 w-2.5" />Por ubicación
    </span>
  );
}
