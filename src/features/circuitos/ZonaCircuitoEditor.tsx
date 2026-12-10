import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Autocomplete, Circle, GoogleMap, Marker, useLoadScript } from '@react-google-maps/api';
import { Crosshair, List, Loader2, MapPin, Plus, Trash2 } from 'lucide-react';
import { GOOGLE_MAPS_LOADER_OPTIONS } from '../../config/googleMaps';
import { PoiBuscadorMapa } from '../propuestas/PoiBuscadorMapa';
import type { POIEncontrado } from '../propuestas/poiBusqueda';
import { RANGOS_ZONA, parseZona, serializarZona, type PinZona } from './zonaMapa';

// Selector de zona del circuito: "Por campos" (plaza / ciudad / municipios,
// como siempre) o "Por mapa" (plaza + pines con radio). Los pines se crean
// con clic en el mapa, con el buscador de lugares (el mismo del Buscador de
// Formatos), con una dirección o con coordenadas. Controlado: `value` es el
// JSON de solicitudCaras.zona_mapa (null = por campos).

const PIN_PATH = 'M12,2C8.13,2 5,5.13 5,9c0,5.25 7,13 7,13s7-7.75 7-13C19,5.13 15.87,2 12,2z';
const GDL = { lat: 20.6767, lng: -103.3475 };
const COLOR = '#9333ea';

type Fuente = 'lugar' | 'direccion' | 'coordenadas';

interface Props {
  value: string | null | undefined;
  onChange: (zona: string | null) => void;
  /** Plaza elegida (centra el mapa y limita las caras). */
  plaza?: string | null;
  isDark?: boolean;
  disabled?: boolean;
}

const fmtRango = (m: number) => (m >= 1000 ? `${m / 1000} km` : `${m} m`);

export function ZonaCircuitoEditor({ value, onChange, plaza, isDark = false, disabled = false }: Props) {
  const zona = useMemo(() => parseZona(value), [value]);
  const modoMapa = zona !== null;
  const pines = useMemo(() => zona?.pines ?? [], [zona]);

  const emitir = (lista: PinZona[]) => onChange(serializarZona({ pines: lista }));

  const muted = isDark ? 'text-zinc-400' : 'text-gray-500';
  const input = `px-2.5 py-1.5 text-xs rounded-lg border focus:outline-none focus:ring-2 focus:ring-purple-500 ${isDark ? 'bg-zinc-800 border-zinc-700 text-white placeholder:text-zinc-500' : 'bg-white border-gray-300 text-gray-800 placeholder:text-gray-400'}`;

  return (
    <div className="space-y-2">
      <div className={`inline-flex rounded-lg border p-0.5 text-xs ${isDark ? 'border-zinc-700 bg-zinc-900' : 'border-gray-200 bg-gray-50'}`} role="radiogroup" aria-label="Zona del circuito">
        {([
          { k: false, t: 'Por campos', I: List },
          { k: true, t: 'Por mapa (pines y radios)', I: MapPin },
        ] as const).map(({ k, t, I }) => (
          <button
            key={t}
            type="button"
            role="radio"
            aria-checked={modoMapa === k}
            disabled={disabled}
            onClick={() => { if (modoMapa !== k) onChange(k ? serializarZona({ pines: [] }) : null); }}
            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-md font-medium transition-colors disabled:opacity-50 ${modoMapa === k
              ? 'bg-purple-600 text-white shadow-sm'
              : isDark ? 'text-zinc-300 hover:bg-zinc-800' : 'text-gray-600 hover:bg-white'}`}
          >
            <I className="h-3.5 w-3.5" /> {t}
          </button>
        ))}
      </div>

      {modoMapa && (
        <EditorMapa
          pines={pines}
          onPines={emitir}
          plaza={plaza}
          isDark={isDark}
          disabled={disabled}
          muted={muted}
          input={input}
        />
      )}
    </div>
  );
}

function EditorMapa({ pines, onPines, plaza, isDark, disabled, muted, input }: {
  pines: PinZona[]; onPines: (p: PinZona[]) => void; plaza?: string | null; isDark: boolean; disabled: boolean; muted: string; input: string;
}) {
  const { isLoaded, loadError } = useLoadScript(GOOGLE_MAPS_LOADER_OPTIONS);
  const mapRef = useRef<google.maps.Map | null>(null);
  const autoRef = useRef<google.maps.places.Autocomplete | null>(null);
  const [rango, setRango] = useState(500);
  const [fuente, setFuente] = useState<Fuente>('lugar');
  const [lat, setLat] = useState('');
  const [lng, setLng] = useState('');
  const [direccion, setDireccion] = useState('');
  const [aviso, setAviso] = useState<string | null>(null);
  const [activo, setActivo] = useState<number | null>(null);

  const agregar = useCallback((p: PinZona | PinZona[]) => {
    const nuevos = Array.isArray(p) ? p : [p];
    onPines([...pines, ...nuevos]);
    setAviso(null);
  }, [pines, onPines]);

  // Centrar: con pines, a los pines; sin pines, a la plaza (geocodificada una vez).
  const centrado = useRef<string | null>(null);
  useEffect(() => {
    const map = mapRef.current;
    if (!isLoaded || !map) return;
    if (pines.length) {
      const clave = `p${pines.length}`;
      if (centrado.current === clave) return;
      centrado.current = clave;
      const b = new google.maps.LatLngBounds();
      pines.forEach((p) => {
        const c = new google.maps.Circle({ center: p, radius: p.range });
        const cb = c.getBounds();
        if (cb) b.union(cb);
      });
      map.fitBounds(b, 32);
      return;
    }
    const clave = `z${plaza || ''}`;
    if (centrado.current === clave) return;
    centrado.current = clave;
    if (!plaza) { map.setCenter(GDL); map.setZoom(11); return; }
    new google.maps.Geocoder().geocode({ address: `${plaza}, México` }, (res, status) => {
      if (status === 'OK' && res?.[0]?.geometry?.location) {
        map.setCenter(res[0].geometry.location);
        map.setZoom(12);
      }
    });
  }, [isLoaded, pines, plaza]);

  const onClickMapa = (e: google.maps.MapMouseEvent) => {
    if (disabled || !e.latLng) return;
    agregar({ lat: e.latLng.lat(), lng: e.latLng.lng(), range: rango, name: `Pin ${pines.length + 1}` });
  };

  const agregarCoordenadas = () => {
    const la = Number(lat);
    const ln = Number(lng);
    if (!Number.isFinite(la) || !Number.isFinite(ln) || Math.abs(la) > 90 || Math.abs(ln) > 180) {
      setAviso('Coordenadas inválidas. Ejemplo: 20.6767, -103.3475');
      return;
    }
    agregar({ lat: la, lng: ln, range: rango, name: `${la.toFixed(5)}, ${ln.toFixed(5)}` });
    setLat(''); setLng('');
    mapRef.current?.panTo({ lat: la, lng: ln });
  };

  const agregarDireccion = () => {
    const q = direccion.trim();
    if (!q) return;
    new google.maps.Geocoder().geocode({ address: `${q}${plaza ? `, ${plaza}` : ''}, México` }, (res, status) => {
      const loc = status === 'OK' ? res?.[0]?.geometry?.location : null;
      if (!loc) { setAviso('No encontré esa dirección.'); return; }
      agregar({ lat: loc.lat(), lng: loc.lng(), range: rango, name: res?.[0]?.formatted_address?.split(',')[0] || q });
      setDireccion('');
      mapRef.current?.panTo(loc);
    });
  };

  const onLugarElegido = () => {
    const place = autoRef.current?.getPlace();
    const loc = place?.geometry?.location;
    if (!loc) return;
    agregar({ lat: loc.lat(), lng: loc.lng(), range: rango, name: place?.name || place?.formatted_address || 'Lugar' });
    setDireccion('');
    mapRef.current?.panTo(loc);
  };

  // Puente con el buscador de lugares del Buscador de Formatos: le paso como
  // "pois" solo los que él mismo agregó para que "Limpiar" no borre los demás.
  const poisDeBuscador: POIEncontrado[] = useMemo(() => pines
    .map((p, i) => ({ p, i }))
    .filter(({ p }) => p.name?.startsWith('· '))
    .map(({ p, i }) => ({ id: `z${i}`, position: { lat: p.lat, lng: p.lng }, name: p.name!.slice(2), range: p.range, type: 'poi' as const })), [pines]);
  const onPoisBuscador = (lista: POIEncontrado[]) => {
    const otros = pines.filter((p) => !p.name?.startsWith('· '));
    onPines([...otros, ...lista.map((x) => ({ lat: x.position.lat, lng: x.position.lng, range: x.range, name: `· ${x.name}` }))]);
  };

  const cambiarRango = (i: number, r: number) => onPines(pines.map((p, k) => (k === i ? { ...p, range: r } : p)));
  const quitar = (i: number) => { onPines(pines.filter((_, k) => k !== i)); setActivo(null); };

  if (loadError) return <p className="text-xs text-red-500">No se pudo cargar Google Maps.</p>;

  return (
    <div className={`rounded-xl border overflow-hidden ${isDark ? 'border-zinc-700 bg-zinc-900/60' : 'border-gray-200 bg-white'}`}>
      <div className={`px-3 py-2 text-[11px] leading-relaxed border-b ${isDark ? 'border-zinc-700 text-zinc-400' : 'border-gray-100 text-gray-500'}`}>
        La plaza sigue siendo obligatoria. Los pines <b>sustituyen a los municipios</b>: el radio puede cruzar municipios, pero solo entran caras de esta plaza que caigan en al menos un radio. Para otra ciudad, crea otro circuito.
      </div>

      {/* Herramientas */}
      <div className={`flex flex-wrap items-center gap-2 px-3 py-2 border-b ${isDark ? 'border-zinc-700' : 'border-gray-100'}`}>
        <label className={`flex items-center gap-1.5 text-xs ${muted}`}>
          Radio
          <select value={rango} onChange={(e) => setRango(Number(e.target.value))} className={input} disabled={disabled}>
            {RANGOS_ZONA.map((r) => <option key={r} value={r}>{fmtRango(r)}</option>)}
          </select>
        </label>
        <div className={`inline-flex rounded-lg border p-0.5 text-[11px] ${isDark ? 'border-zinc-700' : 'border-gray-200'}`}>
          {([['lugar', 'Lugares'], ['direccion', 'Dirección'], ['coordenadas', 'Coordenadas']] as [Fuente, string][]).map(([k, t]) => (
            <button key={k} type="button" onClick={() => setFuente(k)}
              className={`px-2.5 py-1 rounded-md ${fuente === k ? 'bg-purple-600 text-white' : isDark ? 'text-zinc-300 hover:bg-zinc-800' : 'text-gray-600 hover:bg-gray-100'}`}>{t}</button>
          ))}
        </div>
        <span className={`text-[11px] ${muted} flex items-center gap-1`}><Crosshair className="h-3 w-3" /> o haz clic en el mapa</span>
      </div>

      <div className="px-3 py-2">
        {!isLoaded ? (
          <div className="flex items-center gap-2 text-xs text-gray-500"><Loader2 className="h-3.5 w-3.5 animate-spin" /> Cargando mapa…</div>
        ) : fuente === 'lugar' ? (
          <PoiBuscadorMapa
            getMap={() => mapRef.current}
            isLoaded={isLoaded}
            pois={poisDeBuscador}
            onChange={onPoisBuscador}
            range={rango}
            onRangeChange={setRango}
            isDark={isDark}
          />
        ) : fuente === 'direccion' ? (
          <div className="flex gap-2">
            <Autocomplete onLoad={(a) => { autoRef.current = a; }} onPlaceChanged={onLugarElegido} options={{ componentRestrictions: { country: 'mx' } }} className="flex-1">
              <input value={direccion} onChange={(e) => setDireccion(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); agregarDireccion(); } }}
                placeholder="Calle y número, colonia…" className={`${input} w-full`} disabled={disabled} />
            </Autocomplete>
            <button type="button" onClick={agregarDireccion} disabled={disabled} className="flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-medium bg-purple-600 text-white hover:bg-purple-700 disabled:opacity-50"><Plus className="h-3.5 w-3.5" /> Agregar</button>
          </div>
        ) : (
          <div className="flex flex-wrap gap-2">
            <input value={lat} onChange={(e) => setLat(e.target.value)} placeholder="Latitud (20.6767)" className={`${input} w-36`} disabled={disabled}
              onPaste={(e) => {
                const t = e.clipboardData.getData('text');
                const m = t.match(/(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)/);
                if (m) { e.preventDefault(); setLat(m[1]); setLng(m[2]); }
              }} />
            <input value={lng} onChange={(e) => setLng(e.target.value)} placeholder="Longitud (-103.3475)" className={`${input} w-36`} disabled={disabled}
              onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); agregarCoordenadas(); } }} />
            <button type="button" onClick={agregarCoordenadas} disabled={disabled} className="flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-medium bg-purple-600 text-white hover:bg-purple-700 disabled:opacity-50"><Plus className="h-3.5 w-3.5" /> Agregar</button>
          </div>
        )}
        {aviso && <p className="mt-1 text-[11px] text-red-500">{aviso}</p>}
      </div>

      <div className="h-64 w-full">
        {isLoaded && (
          <GoogleMap
            mapContainerStyle={{ width: '100%', height: '100%' }}
            center={GDL}
            zoom={11}
            onLoad={(m) => { mapRef.current = m; centrado.current = null; }}
            onUnmount={() => { mapRef.current = null; }}
            onClick={onClickMapa}
            options={{ streetViewControl: false, mapTypeControl: false, fullscreenControl: true, clickableIcons: false, draggableCursor: disabled ? undefined : 'crosshair' }}
          >
            {pines.map((p, i) => (
              <Fragment key={`${i}-${p.lat}-${p.lng}`}>
                <Circle center={p} radius={p.range} options={{ strokeColor: COLOR, strokeOpacity: activo === i ? 1 : 0.7, strokeWeight: activo === i ? 3 : 2, fillColor: COLOR, fillOpacity: 0.14, clickable: false }} />
                <Marker position={p} title={`${p.name || 'Pin'} · ${fmtRango(p.range)}`} zIndex={600} onClick={() => setActivo(i)}
                  icon={{ path: PIN_PATH, fillColor: COLOR, fillOpacity: 1, strokeColor: '#ffffff', strokeWeight: 1.5, scale: 1.2, anchor: new google.maps.Point(12, 24) }} />
              </Fragment>
            ))}
          </GoogleMap>
        )}
      </div>

      {/* Lista de pines */}
      <div className={`border-t ${isDark ? 'border-zinc-700' : 'border-gray-100'}`}>
        {pines.length === 0 ? (
          <p className="px-3 py-2.5 text-xs text-amber-600">Agrega al menos un pin para definir la zona.</p>
        ) : (
          <ul className="max-h-40 overflow-y-auto divide-y divide-gray-100 dark:divide-zinc-800">
            {pines.map((p, i) => (
              <li key={`${i}-${p.lat}`} className={`flex items-center gap-2 px-3 py-1.5 text-xs ${activo === i ? (isDark ? 'bg-purple-500/10' : 'bg-purple-50') : ''}`}>
                <MapPin className="h-3.5 w-3.5 shrink-0 text-purple-500" />
                <button type="button" onClick={() => { setActivo(i); mapRef.current?.panTo(p); }} className="min-w-0 flex-1 text-left truncate" title={`${p.lat}, ${p.lng}`}>
                  {(p.name || `Pin ${i + 1}`).replace(/^· /, '')}
                </button>
                <select value={p.range} onChange={(e) => cambiarRango(i, Number(e.target.value))} className={input} disabled={disabled} aria-label="Radio del pin">
                  {[...new Set([...RANGOS_ZONA, p.range])].sort((a, b) => a - b).map((r) => <option key={r} value={r}>{fmtRango(r)}</option>)}
                </select>
                <button type="button" onClick={() => quitar(i)} disabled={disabled} className="p-1 rounded text-red-500 hover:bg-red-500/10 disabled:opacity-50" title="Quitar pin"><Trash2 className="h-3.5 w-3.5" /></button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
