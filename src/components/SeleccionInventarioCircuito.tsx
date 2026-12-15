import { useEffect, useMemo, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { GoogleMap, Marker, useLoadScript } from '@react-google-maps/api';
import { Check, MapPin, Search, Sparkles } from 'lucide-react';
import { GOOGLE_MAPS_LOADER_OPTIONS } from '../config/googleMaps';
import {
  disponiblesDeCircuito,
  importeConDescuento,
  type CircuitoParaDisponibilidad,
  type PiezaLibre,
} from '../services/tarifaInventario.service';

export type ModoSeleccion = 'auto' | 'mapa';

interface Props {
  /** Circuito capturado; null si aún faltan formato o fechas. */
  circuito: CircuitoParaDisponibilidad | null;
  modo: ModoSeleccion;
  onModo: (modo: ModoSeleccion) => void;
  /** Caras pedidas (solo modo auto). */
  caras: number;
  descuento: number;
  seleccion: number[];
  /** Se llama con las caras apartadas y sus tarifas. */
  onSeleccion: (ids: number[], piezas: PiezaLibre[]) => void;
  isDark: boolean;
  /** Caras ya apartadas por otros circuitos de la misma propuesta (mismas fechas). */
  excluir?: number[];
}

/** Un sitio = un punto en el mapa (las caras A/B de un muro comparten coordenadas). */
interface Sitio {
  key: string;
  nombre: string;
  ubicacion: string;
  municipio: string;
  lat: number;
  lng: number;
  imagen: string | null;
  caras: PiezaLibre[];
}

const MORADO = '#8B3FD9';
const MORADO_CLARO = '#c084fc';
const fmt = (n: number) => n.toLocaleString('es-MX', { style: 'currency', currency: 'MXN', maximumFractionDigits: 0 });
const CENTRO_CDMX = { lat: 19.4, lng: -99.18 };

const MAPA_OSCURO: google.maps.MapTypeStyle[] = [
  { elementType: 'geometry', stylers: [{ color: '#1c1c1f' }] },
  { elementType: 'labels.icon', stylers: [{ visibility: 'off' }] },
  { elementType: 'labels.text.stroke', stylers: [{ color: '#1c1c1f' }] },
  { elementType: 'labels.text.fill', stylers: [{ color: '#8a8a93' }] },
  { featureType: 'administrative', elementType: 'geometry', stylers: [{ color: '#3a3a40' }] },
  { featureType: 'administrative.locality', elementType: 'labels.text.fill', stylers: [{ color: '#b9a3d6' }] },
  { featureType: 'poi', stylers: [{ visibility: 'off' }] },
  { featureType: 'road', elementType: 'geometry', stylers: [{ color: '#2c2c31' }] },
  { featureType: 'road.highway', elementType: 'geometry', stylers: [{ color: '#3b3346' }] },
  { featureType: 'road', elementType: 'labels.text.fill', stylers: [{ color: '#6f6f78' }] },
  { featureType: 'transit', stylers: [{ visibility: 'off' }] },
  { featureType: 'water', elementType: 'geometry', stylers: [{ color: '#121216' }] },
];
const MAPA_CLARO: google.maps.MapTypeStyle[] = [
  { elementType: 'geometry', stylers: [{ color: '#f4f4f6' }] },
  { elementType: 'labels.icon', stylers: [{ visibility: 'off' }] },
  { elementType: 'labels.text.fill', stylers: [{ color: '#6b6b75' }] },
  { featureType: 'poi', stylers: [{ visibility: 'off' }] },
  { featureType: 'road', elementType: 'geometry', stylers: [{ color: '#ffffff' }] },
  { featureType: 'road.highway', elementType: 'geometry', stylers: [{ color: '#e6def2' }] },
  { featureType: 'transit', stylers: [{ visibility: 'off' }] },
  { featureType: 'water', elementType: 'geometry', stylers: [{ color: '#dbe4f0' }] },
];

function agruparSitios(libres: PiezaLibre[]): Sitio[] {
  const m = new Map<string, Sitio>();
  for (const p of libres) {
    if (!p.latitud || !p.longitud) continue;
    const key = p.cto || `${Number(p.latitud).toFixed(5)},${Number(p.longitud).toFixed(5)}`;
    let s = m.get(key);
    if (!s) {
      s = {
        key,
        nombre: p.cto || p.codigo_unico || 'Sitio',
        ubicacion: p.ubicacion || '',
        municipio: p.municipio || '',
        lat: Number(p.latitud),
        lng: Number(p.longitud),
        imagen: p.imagen_url || null,
        caras: [],
      };
      m.set(key, s);
    }
    s.caras.push(p);
    if (!s.imagen && p.imagen_url) s.imagen = p.imagen_url;
  }
  return [...m.values()].sort((a, b) => a.nombre.localeCompare(b.nombre, 'es', { numeric: true }));
}

/** Letra/número de la cara dentro del sitio (MU-158-A → A). */
const etiquetaCara = (p: PiezaLibre, sitio: Sitio) => {
  const c = p.codigo_unico || '';
  return c.startsWith(`${sitio.nombre}-`) ? c.slice(sitio.nombre.length + 1) : c;
};

/**
 * Switch de disponibilidad al crear un circuito:
 *  - Autoseleccionar: se apartan las primeras caras libres que cumplen el circuito
 *    (si pides 10 y solo hay 1, se aparta 1).
 *  - Elegir en el mapa: lista de sitios + mapa; tú eliges cuáles.
 */
export function SeleccionInventarioCircuito({ circuito, modo, onModo, caras, descuento, seleccion, onSeleccion, isDark, excluir = [] }: Props) {
  const clave = circuito ? JSON.stringify(circuito) : '';
  const { data: libresTodas = [], isFetching } = useQuery({
    queryKey: ['disponibles-circuito', clave],
    queryFn: () => disponiblesDeCircuito(circuito!),
    enabled: !!circuito,
    staleTime: 30_000,
  });
  const claveExcluir = excluir.join(',');
  const libres = useMemo(() => {
    const fuera = new Set(excluir);
    return libresTodas.filter((p) => !fuera.has(p.id));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [libresTodas, claveExcluir]);

  // Autoselección: las primeras N libres. Se avisa hacia arriba solo si cambia.
  const onSeleccionRef = useRef(onSeleccion);
  useEffect(() => { onSeleccionRef.current = onSeleccion; });
  const autoIds = useMemo(() => libres.slice(0, Math.max(0, caras)).map((p) => p.id), [libres, caras]);
  const autoKey = autoIds.join(',');
  useEffect(() => {
    if (modo !== 'auto' || !circuito) return;
    if (autoKey === seleccion.join(',')) return;
    onSeleccionRef.current(autoIds, libres.filter((p) => autoIds.includes(p.id)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [modo, autoKey, clave]);

  const seleccionadas = useMemo(() => libres.filter((p) => seleccion.includes(p.id)), [libres, seleccion]);
  const { bruto, neto } = importeConDescuento(seleccionadas.map((p) => Number(p.tarifa_publica) || 0), descuento);

  const fijar = (ids: number[]) => onSeleccion(ids, libres.filter((x) => ids.includes(x.id)));

  const boton = (activo: boolean) =>
    `flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium rounded-md transition-colors ${
      activo ? 'bg-purple-600 text-white shadow-sm shadow-purple-900/40' : isDark ? 'text-zinc-400 hover:text-white hover:bg-zinc-800' : 'text-gray-500 hover:text-gray-900 hover:bg-white'
    }`;
  const tenue = isDark ? 'text-zinc-500' : 'text-gray-500';

  return (
    <div>
      <label className={`text-xs ${tenue}`}>Disponibilidad</label>
      <div className={`mt-1 flex gap-1 p-1 rounded-lg border ${isDark ? 'bg-zinc-900 border-zinc-700' : 'bg-gray-50 border-gray-200'}`} role="radiogroup" aria-label="Cómo se eligen las caras">
        <button type="button" role="radio" aria-checked={modo === 'auto'} className={boton(modo === 'auto')} onClick={() => onModo('auto')}>
          <Sparkles className="h-3.5 w-3.5" /> Autoseleccionar
        </button>
        <button type="button" role="radio" aria-checked={modo === 'mapa'} className={boton(modo === 'mapa')} onClick={() => onModo('mapa')}>
          <MapPin className="h-3.5 w-3.5" /> Elegir en el mapa
        </button>
      </div>

      {!circuito ? (
        <p className={`text-[11px] mt-1.5 ${tenue}`}>Elige formato y fechas para ver qué caras están libres.</p>
      ) : modo === 'auto' ? (
        <p className={`text-[11px] mt-1.5 ${tenue}`}>
          {isFetching && libres.length === 0
            ? 'Buscando caras libres…'
            : <>
                {libres.length} {libres.length === 1 ? 'cara libre' : 'caras libres'} en el periodo.{' '}
                {caras > libres.length && caras > 0
                  ? <span className="text-amber-400">Pediste {caras}; se apartan las {libres.length} que hay.</span>
                  : caras > 0 ? <>Se apartan {Math.min(caras, libres.length)}.</> : 'Escribe cuántas caras quieres.'}
              </>}
        </p>
      ) : (
        <SelectorMapa
          libres={libres}
          cargando={isFetching && libres.length === 0}
          seleccion={seleccion}
          onFijar={fijar}
          isDark={isDark}
        />
      )}

      {circuito && seleccionadas.length > 0 && (
        <div className={`mt-2 flex flex-wrap items-center justify-between gap-2 rounded-lg border px-3 py-2 text-xs ${isDark ? 'border-purple-500/25 bg-purple-500/[0.06]' : 'border-purple-200 bg-purple-50/60'}`}>
          <div className="flex flex-wrap gap-1">
            {seleccionadas.map((p) => (
              <span key={p.id} className={`px-1.5 py-0.5 rounded font-medium ${isDark ? 'bg-purple-500/15 text-purple-200' : 'bg-white text-purple-700 border border-purple-200'}`}>
                {p.codigo_unico}
              </span>
            ))}
          </div>
          <div className={`whitespace-nowrap ${tenue}`}>
            {seleccionadas.length} {seleccionadas.length === 1 ? 'cara' : 'caras'} · {fmt(bruto)}
            {descuento > 0 && <> · −{descuento}% = <span className="text-emerald-400 font-semibold">{fmt(neto)}</span></>}
          </div>
        </div>
      )}
    </div>
  );
}

function SelectorMapa({ libres, cargando, seleccion, onFijar, isDark }: {
  libres: PiezaLibre[]; cargando: boolean; seleccion: number[]; onFijar: (ids: number[]) => void; isDark: boolean;
}) {
  const { isLoaded } = useLoadScript(GOOGLE_MAPS_LOADER_OPTIONS);
  const [mapa, setMapa] = useState<google.maps.Map | null>(null);
  const [busqueda, setBusqueda] = useState('');
  const [resaltado, setResaltado] = useState<string | null>(null);
  const filas = useRef(new Map<string, HTMLDivElement>());
  const lista = useRef<HTMLDivElement>(null);

  const sitios = useMemo(() => agruparSitios(libres), [libres]);
  const visibles = useMemo(() => {
    const q = busqueda.trim().toLowerCase();
    if (!q) return sitios;
    return sitios.filter((s) => `${s.nombre} ${s.ubicacion} ${s.municipio}`.toLowerCase().includes(q));
  }, [sitios, busqueda]);
  const sel = useMemo(() => new Set(seleccion), [seleccion]);

  // Encuadre: al cambiar el universo de sitios.
  const claveSitios = sitios.map((s) => s.key).join('|');
  useEffect(() => {
    if (!mapa || sitios.length === 0) return;
    if (sitios.length === 1) { mapa.setCenter({ lat: sitios[0].lat, lng: sitios[0].lng }); mapa.setZoom(15); return; }
    const b = new google.maps.LatLngBounds();
    sitios.forEach((s) => b.extend({ lat: s.lat, lng: s.lng }));
    mapa.fitBounds(b, 48);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mapa, claveSitios]);

  const toggleCara = (id: number) => onFijar(sel.has(id) ? seleccion.filter((x) => x !== id) : [...seleccion, id]);
  const toggleSitio = (s: Sitio) => {
    const ids = s.caras.map((c) => c.id);
    const todas = ids.every((id) => sel.has(id));
    onFijar(todas ? seleccion.filter((x) => !ids.includes(x)) : [...new Set([...seleccion, ...ids])]);
  };
  const clickPin = (s: Sitio) => {
    toggleSitio(s);
    setResaltado(s.key);
    // Solo se desplaza la lista (scrollIntoView movía también el formulario).
    const fila = filas.current.get(s.key);
    const cont = lista.current;
    if (fila && cont) {
      const arriba = fila.offsetTop - cont.offsetTop;
      if (arriba < cont.scrollTop || arriba + fila.offsetHeight > cont.scrollTop + cont.clientHeight) {
        cont.scrollTo({ top: Math.max(0, arriba - 8), behavior: 'smooth' });
      }
    }
  };
  const enfocar = (s: Sitio) => {
    setResaltado(s.key);
    mapa?.panTo({ lat: s.lat, lng: s.lng });
  };

  const total = libres.length;
  const todasIds = visibles.flatMap((s) => s.caras.map((c) => c.id));
  const borde = isDark ? 'border-zinc-700/70' : 'border-gray-200';
  const tenue = isDark ? 'text-zinc-500' : 'text-gray-500';

  return (
    <div className={`mt-2 grid grid-cols-1 lg:grid-cols-[340px_1fr] rounded-xl border overflow-hidden ${borde} ${isDark ? 'bg-zinc-900' : 'bg-white'}`}>
      {/* Lista de sitios */}
      <div className={`flex flex-col min-h-0 h-[440px] lg:border-r ${borde}`}>
        <div className={`px-3 pt-3 pb-2 border-b ${borde}`}>
          <div className="flex items-baseline justify-between">
            <span className={`text-sm font-semibold ${isDark ? 'text-white' : 'text-gray-900'}`}>
              {cargando ? 'Buscando…' : `${total} ${total === 1 ? 'cara libre' : 'caras libres'}`}
            </span>
            <span className={`text-[11px] ${tenue}`}>{sitios.length} {sitios.length === 1 ? 'sitio' : 'sitios'}</span>
          </div>
          <div className="relative mt-2">
            <Search className={`absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 ${tenue}`} />
            <input
              value={busqueda}
              onChange={(e) => setBusqueda(e.target.value)}
              placeholder="Buscar sitio, calle o alcaldía"
              className={`w-full pl-8 pr-2 py-1.5 rounded-md text-xs border focus:outline-none focus:ring-2 focus:ring-purple-500/40 ${isDark ? 'bg-zinc-800 border-zinc-700 text-white placeholder:text-zinc-500' : 'bg-gray-50 border-gray-200 text-gray-900'}`}
            />
          </div>
          <div className="mt-2 flex items-center gap-3 text-[11px]">
            <button type="button" className="text-purple-400 hover:text-purple-300 font-medium disabled:opacity-40" disabled={todasIds.length === 0}
              onClick={() => onFijar([...new Set([...seleccion, ...todasIds])])}>
              Elegir {busqueda ? 'las visibles' : 'todas'}
            </button>
            <button type="button" className={`${tenue} hover:text-red-400 disabled:opacity-40`} disabled={seleccion.length === 0} onClick={() => onFijar([])}>
              Quitar todas
            </button>
          </div>
        </div>

        <div ref={lista} className="relative flex-1 overflow-y-auto p-2 space-y-1.5">
          {!cargando && visibles.length === 0 && (
            <p className={`text-xs text-center py-8 ${tenue}`}>
              {total === 0 ? 'No hay caras libres con estos filtros. Prueba quitar la ciudad o cambiar las fechas.' : 'Ningún sitio coincide con la búsqueda.'}
            </p>
          )}
          {visibles.map((s) => {
            const elegidas = s.caras.filter((c) => sel.has(c.id)).length;
            const todas = elegidas === s.caras.length;
            const activo = resaltado === s.key;
            return (
              <div
                key={s.key}
                ref={(el) => { if (el) filas.current.set(s.key, el); else filas.current.delete(s.key); }}
                onMouseEnter={() => setResaltado(s.key)}
                className={`rounded-lg border p-2 transition-colors cursor-pointer ${
                  elegidas > 0
                    ? isDark ? 'border-purple-500/50 bg-purple-500/10' : 'border-purple-300 bg-purple-50'
                    : activo
                      ? isDark ? 'border-zinc-600 bg-zinc-800/70' : 'border-gray-300 bg-gray-50'
                      : isDark ? 'border-zinc-800 bg-zinc-900 hover:bg-zinc-800/50' : 'border-gray-100 hover:bg-gray-50'
                }`}
                onClick={() => enfocar(s)}
              >
                <div className="flex gap-2">
                  <div className={`h-12 w-14 shrink-0 rounded-md overflow-hidden ${isDark ? 'bg-zinc-800' : 'bg-gray-100'}`}>
                    {s.imagen
                      ? <img src={s.imagen} alt="" loading="lazy" className="h-full w-full object-cover" />
                      : <div className="h-full w-full flex items-center justify-center"><MapPin className={`h-4 w-4 ${tenue}`} /></div>}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-start justify-between gap-2">
                      <span className={`text-xs font-semibold truncate ${isDark ? 'text-white' : 'text-gray-900'}`}>{s.nombre}</span>
                      <button
                        type="button"
                        onClick={(e) => { e.stopPropagation(); toggleSitio(s); }}
                        aria-label={todas ? `Quitar ${s.nombre}` : `Elegir ${s.nombre}`}
                        className={`h-5 w-5 shrink-0 rounded-md border flex items-center justify-center transition-colors ${
                          todas ? 'bg-purple-600 border-purple-600 text-white'
                            : elegidas > 0 ? 'bg-purple-600/40 border-purple-500 text-white'
                              : isDark ? 'border-zinc-600 hover:border-purple-400' : 'border-gray-300 hover:border-purple-400'
                        }`}
                      >
                        {elegidas > 0 && <Check className="h-3 w-3" />}
                      </button>
                    </div>
                    <div className={`text-[11px] truncate ${tenue}`} title={s.ubicacion}>{s.ubicacion || s.municipio}</div>
                    <div className="mt-1 flex flex-wrap gap-1">
                      {s.caras.map((c) => {
                        const on = sel.has(c.id);
                        return (
                          <button
                            key={c.id}
                            type="button"
                            onClick={(e) => { e.stopPropagation(); toggleCara(c.id); }}
                            title={`${c.codigo_unico} · ${c.tarifa_publica ? fmt(Number(c.tarifa_publica)) : 'sin tarifa'}`}
                            className={`px-1.5 py-0.5 rounded text-[10px] font-medium border transition-colors ${
                              on ? 'bg-purple-600 border-purple-600 text-white'
                                : isDark ? 'border-zinc-700 text-zinc-300 hover:border-purple-400' : 'border-gray-200 text-gray-600 hover:border-purple-400'
                            }`}
                          >
                            Cara {etiquetaCara(c, s)}{c.tarifa_publica ? ` · ${fmt(Number(c.tarifa_publica))}` : ''}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Mapa */}
      <div className="relative h-[440px]">
        {!isLoaded ? (
          <div className={`h-full w-full animate-pulse ${isDark ? 'bg-zinc-800' : 'bg-gray-100'}`} />
        ) : (
          <GoogleMap
            mapContainerStyle={{ width: '100%', height: '100%' }}
            center={CENTRO_CDMX}
            zoom={11}
            onLoad={setMapa}
            options={{ styles: isDark ? MAPA_OSCURO : MAPA_CLARO, disableDefaultUI: true, zoomControl: true, clickableIcons: false, gestureHandling: 'cooperative' }}
          >
            {sitios.map((s) => {
              const elegidas = s.caras.filter((c) => sel.has(c.id)).length;
              const activo = resaltado === s.key;
              const lleno = elegidas > 0;
              return (
                <Marker
                  key={s.key}
                  position={{ lat: s.lat, lng: s.lng }}
                  title={`${s.nombre} · ${s.caras.length} ${s.caras.length === 1 ? 'cara' : 'caras'}${lleno ? ` (${elegidas} elegida${elegidas === 1 ? '' : 's'})` : ''}`}
                  onClick={() => clickPin(s)}
                  onMouseOver={() => setResaltado(s.key)}
                  zIndex={activo ? 1000 : lleno ? 500 : 100}
                  label={{
                    text: String(lleno ? elegidas : s.caras.length),
                    color: lleno ? '#ffffff' : MORADO,
                    fontSize: '11px',
                    fontWeight: '700',
                  }}
                  icon={{
                    path: google.maps.SymbolPath.CIRCLE,
                    scale: activo ? 15 : 12,
                    fillColor: lleno ? (elegidas === s.caras.length ? MORADO : MORADO_CLARO) : '#ffffff',
                    fillOpacity: 1,
                    strokeColor: lleno ? '#ffffff' : MORADO,
                    strokeWeight: activo ? 4 : 3,
                  }}
                />
              );
            })}
          </GoogleMap>
        )}
        <div className={`pointer-events-none absolute left-3 top-3 flex items-center gap-3 rounded-lg px-2.5 py-1.5 text-[11px] shadow-lg ${isDark ? 'bg-zinc-900/90 text-zinc-300' : 'bg-white/95 text-gray-600'}`}>
          <span className="flex items-center gap-1.5"><span className="h-3 w-3 rounded-full border-[3px] bg-white" style={{ borderColor: MORADO }} /> Libre</span>
          <span className="flex items-center gap-1.5"><span className="h-3 w-3 rounded-full border-2 border-white" style={{ background: MORADO }} /> Elegida</span>
          <span className={tenue}>Toca un pin para elegir el sitio</span>
        </div>
      </div>
    </div>
  );
}
