import { useEffect, useMemo, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { GoogleMap, Marker, useLoadScript } from '@react-google-maps/api';
import { MapPin, Sparkles } from 'lucide-react';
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
}

const fmt = (n: number) => n.toLocaleString('es-MX', { style: 'currency', currency: 'MXN', maximumFractionDigits: 0 });
const CENTRO_CDMX = { lat: 19.4, lng: -99.18 };

/**
 * Switch de disponibilidad al crear un circuito:
 *  - Autoseleccionar: se apartan las primeras caras libres que cumplen el circuito
 *    (si pides 10 y solo hay 1, se aparta 1).
 *  - Elegir en el mapa: aparecen las caras libres y tú eliges cuáles.
 */
export function SeleccionInventarioCircuito({ circuito, modo, onModo, caras, descuento, seleccion, onSeleccion, isDark }: Props) {
  const clave = circuito ? JSON.stringify(circuito) : '';
  const { data: libres = [], isFetching } = useQuery({
    queryKey: ['disponibles-circuito', clave],
    queryFn: () => disponiblesDeCircuito(circuito!),
    enabled: !!circuito,
    staleTime: 30_000,
  });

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

  const toggle = (p: PiezaLibre) => {
    const ids = seleccion.includes(p.id) ? seleccion.filter((x) => x !== p.id) : [...seleccion, p.id];
    onSeleccion(ids, libres.filter((x) => ids.includes(x.id)));
  };

  const boton = (activo: boolean) =>
    `flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium rounded-md transition-colors ${
      activo ? 'bg-purple-600 text-white' : isDark ? 'text-zinc-400 hover:text-white' : 'text-gray-500 hover:text-gray-900'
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
      ) : (
        <>
          <p className={`text-[11px] mt-1.5 ${tenue}`}>
            {isFetching && libres.length === 0
              ? 'Buscando caras libres…'
              : modo === 'auto'
                ? <>
                    {libres.length} {libres.length === 1 ? 'cara libre' : 'caras libres'} en el periodo.{' '}
                    {caras > libres.length && caras > 0
                      ? <span className="text-amber-400">Pediste {caras}; se apartan las {libres.length} que hay.</span>
                      : caras > 0 ? <>Se apartan {Math.min(caras, libres.length)}.</> : 'Escribe cuántas caras quieres.'}
                  </>
                : <>{libres.length} {libres.length === 1 ? 'cara libre' : 'caras libres'}: toca un pin para apartarlo o soltarlo.</>}
          </p>

          {modo === 'mapa' && <MapaSeleccion libres={libres} seleccion={seleccion} onToggle={toggle} isDark={isDark} />}

          {seleccionadas.length > 0 && (
            <div className={`mt-2 rounded-lg border px-3 py-2 text-xs ${isDark ? 'border-zinc-700 bg-zinc-900/60' : 'border-gray-200 bg-gray-50'}`}>
              <div className="flex flex-wrap gap-1">
                {seleccionadas.map((p) => (
                  <span key={p.id} className={`px-1.5 py-0.5 rounded ${isDark ? 'bg-zinc-800 text-zinc-300' : 'bg-white text-gray-700 border border-gray-200'}`} title={`${p.ubicacion || ''} · ${p.tarifa_publica ? fmt(Number(p.tarifa_publica)) : 'sin tarifa'}`}>
                    {p.codigo_unico}
                  </span>
                ))}
              </div>
              <div className={`mt-1.5 ${tenue}`}>
                {seleccionadas.length} {seleccionadas.length === 1 ? 'cara' : 'caras'} · tarifas {fmt(bruto)}
                {descuento > 0 && <> · con {descuento}% de descuento <span className="text-emerald-400 font-medium">{fmt(neto)}</span></>}
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}

function MapaSeleccion({ libres, seleccion, onToggle, isDark }: {
  libres: PiezaLibre[]; seleccion: number[]; onToggle: (p: PiezaLibre) => void; isDark: boolean;
}) {
  const { isLoaded } = useLoadScript(GOOGLE_MAPS_LOADER_OPTIONS);
  const [mapa, setMapa] = useState<google.maps.Map | null>(null);
  const conCoords = useMemo(() => libres.filter((p) => p.latitud && p.longitud), [libres]);

  useEffect(() => {
    if (!mapa || conCoords.length === 0) return;
    const b = new google.maps.LatLngBounds();
    conCoords.forEach((p) => b.extend({ lat: Number(p.latitud), lng: Number(p.longitud) }));
    mapa.fitBounds(b, 40);
  }, [mapa, conCoords]);

  if (!isLoaded) return <div className={`mt-2 h-72 rounded-lg ${isDark ? 'bg-zinc-800' : 'bg-gray-100'} animate-pulse`} />;
  return (
    <div className="mt-2 h-72 rounded-lg overflow-hidden border border-zinc-700/50">
      <GoogleMap
        mapContainerStyle={{ width: '100%', height: '100%' }}
        center={CENTRO_CDMX}
        zoom={11}
        onLoad={setMapa}
        options={{ disableDefaultUI: true, zoomControl: true, clickableIcons: false }}
      >
        {conCoords.map((p) => {
          const elegida = seleccion.includes(p.id);
          return (
            <Marker
              key={p.id}
              position={{ lat: Number(p.latitud), lng: Number(p.longitud) }}
              title={`${p.codigo_unico} · ${p.ubicacion || ''}${p.tarifa_publica ? ` · ${fmt(Number(p.tarifa_publica))}` : ''}${elegida ? ' (apartada)' : ''}`}
              onClick={() => onToggle(p)}
              icon={{
                path: google.maps.SymbolPath.CIRCLE,
                scale: elegida ? 9 : 7,
                fillColor: elegida ? '#8B3FD9' : '#a1a1aa',
                fillOpacity: 1,
                strokeColor: '#ffffff',
                strokeWeight: 2,
              }}
            />
          );
        })}
      </GoogleMap>
    </div>
  );
}
