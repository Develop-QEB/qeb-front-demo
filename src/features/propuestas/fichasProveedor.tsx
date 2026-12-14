import { useEffect, useState } from 'react';
import { Expand, X } from 'lucide-react';

/**
 * Fichas del proveedor (foto y ficha técnica) en las vistas que se comparten.
 * Las métricas de audiencia NO se calculan aquí: ver features/audiencia y el
 * servicio único del back (POST /audiencia/calcular).
 */

/** Lo mínimo de una cara para mostrar su foto/ficha. */
export interface FilaFicha {
  codigo_unico?: string | null;
  imagen_url?: string | null;
  ficha_url?: string | null;
}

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
  fila: FilaFicha; onAbrir: (url: string | null | undefined, titulo?: string | null) => void; className?: string;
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
