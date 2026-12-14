import { useEffect, useState } from 'react';
import { BarChart3, Expand, X } from 'lucide-react';
import { fmtFrec, fmtNum, type FilaMetricas, type GrupoMetricas, type Metricas } from './metricasProveedor';

/** Componentes de fichas y métricas del proveedor. La lógica vive en metricasProveedor.ts. */

// ─── Lightbox ─────────────────────────────────────────────────────────────────

/** Ficha técnica en grande. Esc o clic fuera la cierra. */
export function FichaLightbox({ url, titulo, onClose }: { url: string | null; titulo?: string | null; onClose: () => void }) {
  useEffect(() => {
    if (!url) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [url, onClose]);
  if (!url) return null;
  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/85 p-4 sm:p-8 animate-fadeIn" onClick={onClose} role="dialog" aria-modal="true" aria-label={titulo || 'Ficha técnica'}>
      <button type="button" onClick={onClose} className="absolute top-4 right-4 flex h-10 w-10 items-center justify-center rounded-full bg-white/10 text-white hover:bg-white/20" aria-label="Cerrar">
        <X className="h-5 w-5" />
      </button>
      <figure className="max-w-6xl w-full" onClick={(e) => e.stopPropagation()}>
        <img src={url} alt={titulo || 'Ficha técnica'} className="w-full h-auto max-h-[85vh] object-contain rounded-lg shadow-2xl bg-white" />
        {titulo && <figcaption className="mt-3 text-center text-sm text-white/70">{titulo}</figcaption>}
      </figure>
    </div>
  );
}

// ─── Miniatura ────────────────────────────────────────────────────────────────

/**
 * Miniatura del sitio. Si la imagen no existe o falla, no deja un hueco roto:
 * no pinta nada. Al hacer clic abre la ficha (o la foto, si no hay ficha).
 */
export function MiniaturaSitio({ fila, onAbrir, className = 'h-10 w-16' }: {
  fila: FilaMetricas; onAbrir: (url: string | null | undefined, titulo?: string | null) => void; className?: string;
}) {
  const [rota, setRota] = useState(false);
  const src = fila.imagen_url;
  if (!src || rota) return null;
  return (
    <span
      role="button" tabIndex={0}
      onClick={(e) => { e.stopPropagation(); onAbrir(fila.ficha_url || src, fila.codigo_unico); }}
      onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); e.stopPropagation(); onAbrir(fila.ficha_url || src, fila.codigo_unico); } }}
      title="Ver ficha técnica"
      className={`group/mini relative inline-block shrink-0 overflow-hidden rounded-md ring-1 ring-black/10 cursor-zoom-in ${className}`}
    >
      <img src={src} alt={fila.codigo_unico || 'Foto del sitio'} loading="lazy" onError={() => setRota(true)} className="h-full w-full object-cover transition-transform duration-200 group-hover/mini:scale-105" />
      <span className="absolute inset-0 flex items-center justify-center bg-black/0 text-transparent transition-colors group-hover/mini:bg-black/35 group-hover/mini:text-white">
        <Expand className="h-3.5 w-3.5" />
      </span>
    </span>
  );
}

// ─── Bloque de métricas ───────────────────────────────────────────────────────

function Desglose({ titulo, grupos, isDark }: { titulo: string; grupos: GrupoMetricas[]; isDark: boolean }) {
  if (!grupos.length) return null;
  const max = Math.max(1, ...grupos.map((g) => g.impactos));
  return (
    <div className="min-w-0">
      <p className={`text-[11px] font-semibold uppercase tracking-wider mb-2 ${isDark ? 'text-zinc-400' : 'text-zinc-500'}`}>{titulo}</p>
      <div className="space-y-1.5">
        {grupos.map((g) => (
          <div key={g.nombre} className="text-xs">
            <div className="flex items-baseline justify-between gap-3">
              <span className={`truncate font-medium ${isDark ? 'text-zinc-200' : 'text-zinc-800'}`}>{g.nombre}</span>
              <span className={`shrink-0 tabular-nums ${isDark ? 'text-zinc-400' : 'text-zinc-500'}`}>
                {g.sitios} {g.sitios === 1 ? 'sitio' : 'sitios'} · {g.caras} {g.caras === 1 ? 'cara' : 'caras'} · {fmtNum(g.impactos)} imp.
              </span>
            </div>
            <div className={`mt-1 h-1 rounded-full overflow-hidden ${isDark ? 'bg-zinc-800' : 'bg-zinc-100'}`}>
              <div className="h-full rounded-full bg-gradient-to-r from-fuchsia-500 to-violet-600" style={{ width: `${(g.impactos / max) * 100}%` }} />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

/**
 * Métricas de una selección: sitios, caras, alcance, impactos, frecuencia
 * promedio, CPM (si hay inversión) y desglose por formato y alcaldía.
 */
export function MetricasProveedor({ m, titulo = 'Métricas de audiencia', subtitulo, inversion, isDark = false, vacio }: {
  m: Metricas; titulo?: string; subtitulo?: string; inversion?: number | null; isDark?: boolean; vacio?: string;
}) {
  const cpm = inversion && m.impactos > 0 ? (inversion / m.impactos) * 1000 : null;
  const kpis: { etiqueta: string; valor: string; nota?: string }[] = [
    { etiqueta: 'Sitios', valor: fmtNum(m.sitios) },
    { etiqueta: 'Caras', valor: fmtNum(m.caras) },
    { etiqueta: 'Alcance', valor: m.sitiosConMetricas ? fmtNum(m.alcance) : '—', nota: 'personas únicas' },
    { etiqueta: 'Impactos', valor: m.sitiosConMetricas ? fmtNum(m.impactos) : '—' },
    { etiqueta: 'Frecuencia prom.', valor: fmtFrec(m.frecuencia), nota: 'veces por persona' },
  ];
  if (cpm != null) kpis.push({ etiqueta: 'CPM', valor: cpm.toLocaleString('es-MX', { style: 'currency', currency: 'MXN', maximumFractionDigits: 2 }), nota: 'por mil impactos' });
  const card = isDark ? 'bg-zinc-900/60 border-zinc-700/60' : 'bg-white border-zinc-200';
  return (
    <section className={`rounded-2xl border p-4 sm:p-5 ${card}`}>
      <div className="flex flex-wrap items-baseline justify-between gap-2 mb-4">
        <h3 className={`flex items-center gap-2 text-sm font-semibold ${isDark ? 'text-white' : 'text-zinc-900'}`}>
          <BarChart3 className="h-4 w-4 text-violet-500" />{titulo}
        </h3>
        {subtitulo && <span className={`text-xs ${isDark ? 'text-zinc-400' : 'text-zinc-500'}`}>{subtitulo}</span>}
      </div>
      {m.sitios === 0 ? (
        <p className={`text-sm ${isDark ? 'text-zinc-400' : 'text-zinc-500'}`}>{vacio || 'Sin espacios.'}</p>
      ) : (
        <>
          <div className={`grid grid-cols-2 sm:grid-cols-3 ${kpis.length > 5 ? 'lg:grid-cols-6' : 'lg:grid-cols-5'} gap-2`}>
            {kpis.map((k) => (
              <div key={k.etiqueta} className={`rounded-xl px-3 py-2.5 ${isDark ? 'bg-zinc-800/70' : 'bg-zinc-50'}`}>
                <p className={`text-lg font-bold tabular-nums leading-tight transition-all ${isDark ? 'text-white' : 'text-zinc-900'}`}>{k.valor}</p>
                <p className={`text-[11px] font-medium ${isDark ? 'text-zinc-400' : 'text-zinc-500'}`}>{k.etiqueta}</p>
                {k.nota && <p className={`text-[10px] ${isDark ? 'text-zinc-500' : 'text-zinc-400'}`}>{k.nota}</p>}
              </div>
            ))}
          </div>
          {(m.porFormato.length > 0 || m.porAlcaldia.length > 0) && (
            <div className="mt-4 grid gap-5 md:grid-cols-2">
              <Desglose titulo="Por formato" grupos={m.porFormato} isDark={isDark} />
              <Desglose titulo="Por alcaldía" grupos={m.porAlcaldia} isDark={isDark} />
            </div>
          )}
        </>
      )}
      <p className={`mt-4 text-[10px] leading-snug ${isDark ? 'text-zinc-500' : 'text-zinc-400'}`}>
        Cifras de alcance, frecuencia e impactos proporcionadas por el proveedor (SANKOFA), por sitio: las caras de un mismo sitio se cuentan una sola vez.
        {m.sitiosConMetricas < m.sitios && ` ${m.sitios - m.sitiosConMetricas} sitio(s) sin métricas no entran en los totales.`}
      </p>
    </section>
  );
}
