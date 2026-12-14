import { useMemo, useState } from 'react';
import { FichaLightbox } from './fichasProveedor';

/** Estado del lightbox: `abrir(url, titulo)` y el nodo a montar. */
export function useFichaLightbox() {
  const [abierta, setAbierta] = useState<{ url: string; titulo?: string | null } | null>(null);
  const cerrar = useMemo(() => () => setAbierta(null), []);
  const abrir = useMemo(() => (url: string | null | undefined, titulo?: string | null) => { if (url) setAbierta({ url, titulo }); }, []);
  const nodo = <FichaLightbox url={abierta?.url ?? null} titulo={abierta?.titulo} onClose={cerrar} />;
  return { abrir, nodo };
}
