import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { GoogleMap, useLoadScript, Marker } from '@react-google-maps/api';
import { Check, Minus, Plus, Send, MessageSquare, AlertTriangle, Loader2, MapPin, Ruler, CheckCircle2, X } from 'lucide-react';
import { GOOGLE_MAPS_LOADER_OPTIONS } from '../../config/googleMaps';
import { MARCA } from '../../config/marca';
import { formatCurrency } from '../../lib/utils';
import { useSocketDisponibilidad } from '../../hooks/useSocket';
import {
  disponibilidadPublicService as svc,
  type VistaCliente, type CircuitoCliente, type ItemCliente,
} from '../../services/disponibilidad.service';

const COLOR_PRIMARIO = MARCA.colores.primario;
const MAPA_ESTILOS = [
  { elementType: 'geometry', stylers: [{ color: '#f5f5f5' }] },
  { elementType: 'labels.icon', stylers: [{ visibility: 'off' }] },
  { elementType: 'labels.text.fill', stylers: [{ color: '#616161' }] },
  { featureType: 'road', elementType: 'geometry', stylers: [{ color: '#ffffff' }] },
  { featureType: 'road.highway', elementType: 'geometry', stylers: [{ color: '#dadada' }] },
  { featureType: 'water', elementType: 'geometry', stylers: [{ color: '#c9e4f5' }] },
  { featureType: 'poi.park', elementType: 'geometry', stylers: [{ color: '#c5e8c5' }] },
];

const fecha = (s?: string | null) => (s ? new Date(s).toLocaleDateString('es-MX', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'UTC' }) : '');

type Aviso = { tipo: 'ok' | 'error' | 'info'; texto: string } | null;

/**
 * Vista del cliente con el switch de disponibilidad: todo lo disponible de cada
 * circuito, en tiempo real. El cliente elige por circuito (partiendo de la
 * cantidad de la propuesta, que puede subir o bajar), platica con su asesor y
 * envía su selección, que llega a la propuesta como reservado.
 */
/** Municipio si aporta (p. ej. ZAPOPAN dentro de la plaza GUADALAJARA); si no, la plaza. */
const lugar = (it: { plaza: string | null; municipio: string | null }) =>
  it.municipio && it.municipio !== it.plaza ? it.municipio : it.plaza;

export function ClienteDisponibilidadPage() {
  const { token = '' } = useParams<{ token: string }>();
  const qc = useQueryClient();
  const key = ['disponibilidad-publica', token];
  const [tab, setTab] = useState<number | null>(null);
  const [hl, setHl] = useState<number | null>(null);
  const [aviso, setAviso] = useState<Aviso>(null);
  const [ocupado, setOcupado] = useState(false);
  const [enviado, setEnviado] = useState<{ creadas: number; cambios: string[]; at: number } | null>(null);

  const { data, isLoading, error, dataUpdatedAt } = useQuery({
    queryKey: key,
    queryFn: () => svc.getVista(token),
    refetchInterval: 15000,
    retry: false,
  });
  const refrescar = useCallback(() => { qc.invalidateQueries({ queryKey: ['disponibilidad-publica', token] }); }, [qc, token]);
  useSocketDisponibilidad({ token }, refrescar, refrescar);

  useEffect(() => {
    if (data && (tab == null || !data.circuitos.some((c) => c.id === tab))) setTab(data.circuitos[0]?.id ?? null);
  }, [data, tab]);
  // El asesor reabrió la selección después de enviarla: volver a la vista de elegir.
  useEffect(() => {
    if (enviado && data?.ajuste && dataUpdatedAt > enviado.at) setEnviado(null);
  }, [enviado, data?.ajuste, dataUpdatedAt]);
  useEffect(() => { if (data) document.title = `Disponibilidad · ${data.campania}`; }, [data]);
  useEffect(() => { if (!aviso) return; const t = setTimeout(() => setAviso(null), 4500); return () => clearTimeout(t); }, [aviso]);

  const accion = async (fn: () => Promise<unknown>, ok?: string) => {
    setOcupado(true);
    try {
      await fn();
      if (ok) setAviso({ tipo: 'ok', texto: ok });
    } catch (e) {
      setAviso({ tipo: 'error', texto: (e as Error).message });
    } finally {
      setOcupado(false);
      refrescar();
    }
  };

  if (isLoading) {
    return <Pantalla><Loader2 className="h-8 w-8 animate-spin text-marca-primario" /></Pantalla>;
  }
  if (error || !data) {
    return (
      <Pantalla>
        <img src={MARCA.logoUrl} alt={MARCA.nombre} className="h-14 w-auto mb-4" />
        <p className="text-gray-700 font-medium">{(error as Error)?.message || 'Este enlace ya no está disponible.'}</p>
        <p className="text-sm text-gray-500 mt-1">Pídele a tu asesor un enlace nuevo.</p>
      </Pantalla>
    );
  }

  const recibida = data.estado === 'seleccion_recibida' || !!enviado;
  const circuito = data.circuitos.find((c) => c.id === tab) || data.circuitos[0];

  const vigentes = (c: CircuitoCliente) => c.seleccion.filter((k) => c.items.some((i) => i.id === k && !i.vendido)).length;
  const hayVendidos = data.circuitos.some((c) => c.items.some((i) => i.vendido && c.seleccion.includes(i.id)));
  // Si un circuito tiene menos disponibles que la cantidad, basta con elegir lo que hay.
  const meta = (c: CircuitoCliente) => Math.min(c.cantidad, c.max_cantidad);
  const completo = data.circuitos.every((c) => vigentes(c) >= meta(c));
  const faltan = data.circuitos.filter((c) => vigentes(c) < meta(c));

  // Selección optimista: se pinta al instante y el back valida; si rechaza,
  // el refetch devuelve el estado real. Así los clics rápidos no se pierden.
  const toggle = (c: CircuitoCliente, item: ItemCliente) => {
    if (recibida) return;
    const sel = c.seleccion.includes(item.id);
    if (item.vendido && !sel) return;
    if (!sel && vigentes(c) >= c.cantidad) {
      setAviso({ tipo: 'info', texto: `Ya elegiste ${c.cantidad} en este circuito. Sube la cantidad si quieres más.` });
      return;
    }
    setHl(item.id);
    qc.setQueryData<VistaCliente>(key, (prev) => prev && {
      ...prev,
      circuitos: prev.circuitos.map((x) => (x.id !== c.id ? x : {
        ...x, seleccion: sel ? x.seleccion.filter((k) => k !== item.id) : [...x.seleccion, item.id],
      })),
    });
    svc.seleccionar(token, c.id, item.id, !sel)
      .catch((e) => setAviso({ tipo: 'error', texto: (e as Error).message }))
      .finally(refrescar);
  };

  return (
    <div className="min-h-screen bg-gradient-to-br from-white via-marca-claro/30 to-marca-acento-claro/30 text-gray-800">
      <header className="sticky top-0 z-40 backdrop-blur bg-white/95 border-b border-gray-200 shadow-sm">
        <div className="max-w-7xl mx-auto px-4 py-3 flex items-center justify-between gap-4">
          <div className="flex items-center gap-4 min-w-0">
            <img src={MARCA.logoUrl} alt={MARCA.nombre} className="h-11 w-auto object-contain shrink-0" />
            <div className="border-l border-gray-300 pl-4 min-w-0">
              <h1 className="text-lg font-bold text-marca-primario truncate">{data.campania}</h1>
              <p className="text-xs text-gray-500 truncate">
                Disponibilidad en tiempo real{data.fecha_inicio ? ` · ${fecha(data.fecha_inicio)} – ${fecha(data.fecha_fin)}` : ''}
              </p>
            </div>
          </div>
          {data.asesor && <p className="hidden sm:block text-sm text-gray-500 shrink-0">Tu asesor: <span className="font-medium text-gray-800">{data.asesor}</span></p>}
        </div>
      </header>

      {aviso && (
        <div className="fixed top-20 left-1/2 -translate-x-1/2 z-50 px-4 w-full max-w-md">
          <div className={`flex items-start gap-2 rounded-xl px-4 py-3 text-sm shadow-lg border ${aviso.tipo === 'error' ? 'bg-red-50 border-red-200 text-red-700' : aviso.tipo === 'ok' ? 'bg-emerald-50 border-emerald-200 text-emerald-700' : 'bg-white border-gray-200 text-gray-700'}`}>
            {aviso.tipo === 'error' ? <AlertTriangle className="h-4 w-4 mt-0.5 shrink-0" /> : <Check className="h-4 w-4 mt-0.5 shrink-0" />}
            <span className="flex-1">{aviso.texto}</span>
            <button onClick={() => setAviso(null)} className="opacity-60 hover:opacity-100"><X className="h-3.5 w-3.5" /></button>
          </div>
        </div>
      )}

      <main className="max-w-7xl mx-auto px-4 py-5 grid lg:grid-cols-[1fr_320px] gap-5">
        <div className="min-w-0 space-y-4">
          {recibida ? (
            <Confirmacion data={data} enviado={enviado} />
          ) : (
            <>
              {data.ajuste && (
                <div className="flex items-start gap-3 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
                  <AlertTriangle className="h-4 w-4 mt-0.5 shrink-0" />
                  <p>
                    <span className="font-semibold">Tu asesor ajustó la propuesta.</span>{' '}
                    Lo que ya tenías sigue marcado. Completa lo que falta{faltan.length ? ` (${faltan.map((c) => `${c.etiqueta}: ${meta(c) - vigentes(c)}`).join(', ')})` : ''} y vuelve a enviar.
                  </p>
                </div>
              )}
              {/* Tabs por circuito */}
              <div className="flex gap-2 overflow-x-auto pb-1">
                {data.circuitos.map((c) => {
                  const v = vigentes(c);
                  const ok = v >= meta(c);
                  return (
                    <button key={c.id} onClick={() => { setTab(c.id); setHl(null); }}
                      className={`shrink-0 rounded-xl border px-3.5 py-2 text-left transition-all ${c.id === circuito?.id ? 'border-marca-primario bg-marca-primario/5 ring-1 ring-marca-primario/40' : 'border-gray-200 bg-white hover:border-gray-300'}`}>
                      <span className="block text-sm font-semibold">{c.etiqueta}</span>
                      <span className={`text-xs ${ok ? 'text-emerald-600' : 'text-gray-500'}`}>{ok && <Check className="inline h-3 w-3 mr-0.5" />}{v} de {c.cantidad} elegidos</span>
                      <span className="text-xs text-gray-400"> · {c.items.filter((i) => !i.vendido).length} disponibles</span>
                    </button>
                  );
                })}
              </div>

              {circuito && (
                <CircuitoVista
                  c={circuito} data={data} hl={hl} setHl={setHl} ocupado={ocupado}
                  vigentes={vigentes(circuito)}
                  onToggle={(it) => toggle(circuito, it)}
                  onCantidad={(n) => {
                    if (n < vigentes(circuito)) {
                      setAviso({ tipo: 'info', texto: `Tienes ${vigentes(circuito)} elegidos. Quita uno para bajar la cantidad.` });
                      return;
                    }
                    const id = circuito.id;
                    qc.setQueryData<VistaCliente>(key, (prev) => prev && {
                      ...prev, circuitos: prev.circuitos.map((x) => (x.id === id ? { ...x, cantidad: n } : x)),
                    });
                    svc.cantidad(token, id, n)
                      .catch((e) => setAviso({ tipo: 'error', texto: (e as Error).message }))
                      .finally(refrescar);
                  }}
                />
              )}

              {/* Barra de envío */}
              <div className="sticky bottom-3 z-30">
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-gray-200 bg-white/95 backdrop-blur px-4 py-3 shadow-lg">
                  <p className={`text-sm ${hayVendidos ? 'text-red-600' : 'text-gray-600'}`}>
                    {hayVendidos ? 'Algo que elegiste ya se vendió: cámbialo para poder enviar.'
                      : completo ? 'Todo listo. Envía tu selección a tu asesor.'
                        : `Completa ${faltan.map((c) => c.etiqueta).join(', ')}.`}
                  </p>
                  <button
                    disabled={!completo || hayVendidos || ocupado || data.cerrada}
                    onClick={() => accion(async () => {
                      const r = await svc.enviar(token);
                      setEnviado({ creadas: r.creadas, cambios: r.cambios, at: Date.now() });
                    }, data.ajuste ? 'Tu ajuste se envió a tu asesor.' : 'Tu selección se envió a tu asesor.')}
                    className="flex items-center gap-2 px-5 py-2.5 rounded-xl text-sm font-semibold text-white bg-marca-primario hover:bg-marca-oscuro disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
                  >
                    {ocupado ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />} {data.ajuste ? 'Enviar ajuste' : 'Enviar selección'}
                  </button>
                </div>
              </div>
            </>
          )}
        </div>

        <Chat data={data} token={token} onError={(t) => setAviso({ tipo: 'error', texto: t })} onEnviado={refrescar} />
      </main>
    </div>
  );
}

function Pantalla({ children }: { children: React.ReactNode }) {
  return <div className="min-h-screen flex flex-col items-center justify-center bg-gradient-to-br from-white via-marca-claro to-marca-acento-claro text-center px-6">{children}</div>;
}

function CircuitoVista({ c, data, hl, setHl, ocupado, vigentes, onToggle, onCantidad }: {
  c: CircuitoCliente; data: VistaCliente; hl: number | null; setHl: (k: number | null) => void; ocupado: boolean;
  vigentes: number; onToggle: (it: ItemCliente) => void; onCantidad: (n: number) => void;
}) {
  const piezas = data.piezas.length ? data.piezas : ['fichas'];
  const sel = new Set(c.seleccion);
  const fichasRef = useRef<HTMLDivElement>(null);

  // Pin → ficha: al resaltar desde el mapa, la ficha se trae a la vista.
  useEffect(() => {
    if (hl == null) return;
    fichasRef.current?.querySelector(`[data-k="${hl}"]`)?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }, [hl]);

  const pct = c.cantidad ? Math.min(100, (vigentes / c.cantidad) * 100) : 0;

  return (
    <section className="rounded-2xl border border-gray-200 bg-white shadow-sm overflow-hidden">
      <div className="px-4 py-3 border-b border-gray-100 flex flex-wrap items-center gap-x-4 gap-y-2">
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold">{c.etiqueta}{c.bonificado && <span className="ml-2 text-[11px] font-medium px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700">Bonificado</span>}</p>
          <p className="text-xs text-gray-500">{fecha(c.inicio_periodo)} – {fecha(c.fin_periodo)} · Datos en tiempo real</p>
        </div>
        {(() => {
          const libres = c.items.filter((i) => !i.vendido).length;
          const sinElegir = Math.max(0, libres - vigentes);
          const poco = libres <= c.cantidad;
          return (
            <div className={`flex items-baseline gap-1.5 rounded-xl border px-3 py-1.5 ${poco ? 'border-amber-200 bg-amber-50' : 'border-emerald-200 bg-emerald-50'}`}
              title="Espacios libres que cumplen este circuito en tu periodo. Lo que se vende desaparece al momento.">
              <span className={`text-xl font-bold tabular-nums leading-none ${poco ? 'text-amber-700' : 'text-emerald-700'}`}>{libres}</span>
              <span className={`text-xs font-medium ${poco ? 'text-amber-700' : 'text-emerald-700'}`}>disponibles</span>
              <span className="text-[11px] text-gray-500">· quedan {sinElegir} sin elegir</span>
            </div>
          );
        })()}
        <div className="flex items-center gap-2 text-sm">
          <span className="font-semibold">{vigentes}</span> de
          <div className="inline-flex items-center rounded-lg border border-gray-300 overflow-hidden">
            <button aria-label="Menos" disabled={ocupado || c.cantidad <= 1} onClick={() => onCantidad(c.cantidad - 1)} className="px-2 py-1 hover:bg-gray-50 disabled:opacity-40"><Minus className="h-3.5 w-3.5" /></button>
            <span className="px-2 font-semibold min-w-[28px] text-center tabular-nums">{c.cantidad}</span>
            <button aria-label="Más" disabled={ocupado || c.cantidad >= c.max_cantidad} onClick={() => onCantidad(c.cantidad + 1)} className="px-2 py-1 hover:bg-gray-50 disabled:opacity-40"><Plus className="h-3.5 w-3.5" /></button>
          </div>
          elegidos
          {c.cantidad !== c.cantidad_propuesta && <span className="text-[11px] font-medium px-2 py-0.5 rounded-full bg-amber-50 text-amber-700 border border-amber-200">Propuesta: {c.cantidad_propuesta}</span>}
        </div>
        <div className="w-full h-1.5 rounded-full bg-gray-100 overflow-hidden">
          <div className={`h-full transition-all duration-300 ${vigentes === c.cantidad ? 'bg-emerald-500' : 'bg-marca-primario'}`} style={{ width: `${pct}%` }} />
        </div>
      </div>

      <div className={`grid gap-0 ${piezas.includes('mapa') && piezas.length > 1 ? 'xl:grid-cols-2' : ''}`}>
        {piezas.includes('mapa') && (
          <div className="h-[380px] xl:h-[520px] border-b xl:border-b-0 xl:border-r border-gray-100">
            <Mapa items={c.items} sel={sel} hl={hl} onPin={(it) => { setHl(it.id); onToggle(it); }} />
          </div>
        )}
        {(piezas.includes('fichas') || piezas.includes('lista')) && (
          <div ref={fichasRef} className="max-h-[520px] overflow-y-auto p-3 space-y-3">
            {piezas.includes('fichas') && (
              <div className="grid grid-cols-[repeat(auto-fill,minmax(190px,1fr))] gap-3">
                {c.items.map((it) => (
                  <Ficha key={it.id} it={it} sel={sel.has(it.id)} hl={hl === it.id} datos={data.datos}
                    onClick={() => onToggle(it)} onHover={(on) => setHl(on ? it.id : null)} />
                ))}
              </div>
            )}
            {piezas.includes('lista') && <Lista items={c.items} sel={sel} hl={hl} datos={data.datos} onToggle={onToggle} setHl={setHl} />}
            {c.items.length === 0 && <p className="text-sm text-gray-500 p-4 text-center">No hay espacios disponibles en este circuito por ahora. Tu asesor te propondrá opciones por el chat.</p>}
            {c.items.length > 0 && c.max_cantidad < c.cantidad && (
              <p className="text-xs text-amber-700 px-4 pt-2">Solo hay {c.max_cantidad} disponible(s) para {c.cantidad}: elige los que hay y tu asesor te propondrá opciones para el resto.</p>
            )}
          </div>
        )}
      </div>
    </section>
  );
}

function Mapa({ items, sel, hl, onPin }: { items: ItemCliente[]; sel: Set<number>; hl: number | null; onPin: (it: ItemCliente) => void }) {
  const { isLoaded } = useLoadScript(GOOGLE_MAPS_LOADER_OPTIONS);
  const mapRef = useRef<google.maps.Map | null>(null);
  const claveItems = items.map((i) => i.id).join(',');
  const centro = useMemo(() => (items[0] ? { lat: items[0].latitud, lng: items[0].longitud } : { lat: 20.67, lng: -103.35 }), [claveItems]); // eslint-disable-line react-hooks/exhaustive-deps

  const encuadrar = useCallback(() => {
    const map = mapRef.current;
    if (!map || !items.length) return;
    const b = new google.maps.LatLngBounds();
    items.forEach((i) => b.extend({ lat: i.latitud, lng: i.longitud }));
    map.fitBounds(b, 60);
    if (items.length === 1) map.setZoom(15);
  }, [claveItems]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { encuadrar(); }, [encuadrar]);

  if (!isLoaded) return <div className="h-full flex items-center justify-center bg-gray-50"><Loader2 className="h-5 w-5 animate-spin text-gray-400" /></div>;
  return (
    <GoogleMap
      mapContainerStyle={{ width: '100%', height: '100%' }}
      center={centro} zoom={12}
      options={{ styles: MAPA_ESTILOS, disableDefaultUI: true, zoomControl: true, clickableIcons: false }}
      onLoad={(m) => { mapRef.current = m; encuadrar(); }}
    >
      {items.map((it) => {
        const on = sel.has(it.id);
        const h = hl === it.id;
        return (
          <Marker
            key={it.id}
            position={{ lat: it.latitud, lng: it.longitud }}
            title={`${it.codigo_unico ?? ''}${it.ubicacion ? ` · ${it.ubicacion}` : ''}`}
            onClick={() => onPin(it)}
            zIndex={h ? 1000 : on ? 500 : 1}
            label={on || h ? { text: it.codigo_unico || '', color: '#111827', fontSize: '11px', fontWeight: '600', className: 'disp-pin-label' } : undefined}
            icon={{
              path: google.maps.SymbolPath.CIRCLE,
              scale: h ? 12 : on ? 10 : 8,
              fillColor: it.vendido ? '#9ca3af' : on ? COLOR_PRIMARIO : '#ffffff',
              fillOpacity: 1,
              strokeColor: h ? '#f59e0b' : it.vendido ? '#6b7280' : COLOR_PRIMARIO,
              strokeWeight: h ? 4 : 2.5,
              labelOrigin: new google.maps.Point(0, -2.6),
            }}
          />
        );
      })}
    </GoogleMap>
  );
}

function Ficha({ it, sel, hl, datos, onClick, onHover }: {
  it: ItemCliente; sel: boolean; hl: boolean; datos: string[]; onClick: () => void; onHover: (on: boolean) => void;
}) {
  const vendidoSel = it.vendido && sel;
  return (
    <button
      type="button" data-k={it.id} onClick={onClick}
      onMouseEnter={() => onHover(true)} onMouseLeave={() => onHover(false)}
      className={`relative text-left rounded-xl border p-3 text-xs transition-all ${vendidoSel ? 'border-red-300 bg-red-50/60'
        : sel ? 'border-marca-primario ring-2 ring-marca-primario/50 bg-marca-primario/5'
          : hl ? 'border-amber-300 bg-amber-50/50' : 'border-gray-200 bg-white hover:border-gray-300 hover:shadow-sm'}`}
    >
      {sel && !it.vendido && <span className="absolute top-2 right-2 flex h-5 w-5 items-center justify-center rounded-full bg-marca-primario text-white"><Check className="h-3 w-3" /></span>}
      <div className="h-16 rounded-lg mb-2 flex flex-col items-center justify-center bg-[repeating-linear-gradient(45deg,#f9fafb,#f9fafb_8px,#f3f4f6_8px,#f3f4f6_16px)] text-gray-500">
        <span className="text-[11px] font-semibold uppercase tracking-wide">{it.mueble}</span>
        {it.medidas && <span className="flex items-center gap-1 text-[10px]"><Ruler className="h-3 w-3" />{it.medidas}</span>}
      </div>
      <p className="font-mono text-[13px] font-semibold text-gray-900">{it.codigo_unico}</p>
      {it.ubicacion && <p className="text-gray-700 mt-0.5 line-clamp-2">{it.ubicacion}</p>}
      <p className="text-gray-500 mt-0.5">{[lugar(it), it.tipo_de_cara, it.nivel_socioeconomico && `NSE ${it.nivel_socioeconomico}`].filter(Boolean).join(' · ')}</p>
      {it.entre_calles && <p className="text-gray-400 mt-0.5 line-clamp-1">Entre {it.entre_calles}</p>}
      {it.tarifa_publica != null && <p className="mt-1"><span className="font-semibold text-gray-900">{formatCurrency(it.tarifa_publica)}</span> <span className="text-gray-400">por periodo</span></p>}
      {datos.includes('coordenadas') && <p className="mt-1 font-mono text-[10px] text-gray-400 flex items-center gap-1"><MapPin className="h-3 w-3" />{it.latitud.toFixed(5)}, {it.longitud.toFixed(5)}</p>}
      {vendidoSel && <p className="mt-2 text-[11px] font-medium text-red-600">Ya se vendió · tócala para quitarla</p>}
    </button>
  );
}

function Lista({ items, sel, hl, datos, onToggle, setHl }: {
  items: ItemCliente[]; sel: Set<number>; hl: number | null; datos: string[]; onToggle: (it: ItemCliente) => void; setHl: (k: number | null) => void;
}) {
  const tarifa = datos.includes('tarifa');
  return (
    <div className="overflow-x-auto rounded-xl border border-gray-200">
      <table className="w-full text-sm">
        <thead className="bg-gray-50 text-xs text-gray-500">
          <tr>
            <th className="px-3 py-2 w-8" />
            <th className="px-3 py-2 text-left font-medium">ID</th>
            <th className="px-3 py-2 text-left font-medium">Ubicación</th>
            <th className="px-3 py-2 text-left font-medium">Plaza</th>
            {tarifa && <th className="px-3 py-2 text-right font-medium">Tarifa</th>}
          </tr>
        </thead>
        <tbody>
          {items.map((it) => {
            const on = sel.has(it.id);
            return (
              <tr key={it.id} data-k={it.id} onClick={() => onToggle(it)} onMouseEnter={() => setHl(it.id)} onMouseLeave={() => setHl(null)}
                className={`cursor-pointer border-t border-gray-100 ${on && !it.vendido ? 'bg-marca-primario/5' : hl === it.id ? 'bg-amber-50' : 'hover:bg-gray-50'}`}>
                <td className="px-3 py-2">
                  {it.vendido ? <span className="text-[10px] font-medium px-1.5 py-0.5 rounded bg-red-100 text-red-600">Vendido</span>
                    : on ? <CheckCircle2 className="h-4 w-4 text-marca-primario" /> : <span className="block h-4 w-4 rounded-full border border-gray-300" />}
                </td>
                <td className="px-3 py-2 font-mono text-xs">{it.codigo_unico}</td>
                <td className="px-3 py-2">{it.ubicacion ?? '—'}</td>
                <td className="px-3 py-2">{lugar(it)}</td>
                {tarifa && <td className="px-3 py-2 text-right tabular-nums">{it.tarifa_publica != null ? formatCurrency(it.tarifa_publica) : '—'}</td>}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function Confirmacion({ data, enviado }: { data: VistaCliente; enviado: { creadas: number; cambios: string[] } | null }) {
  const porCircuito = data.circuitos.map((c) => ({ c, filas: data.reservado.filter((r) => r.solicitudCaras_id === c.id) }));
  return (
    <section className="rounded-2xl border border-gray-200 bg-white shadow-sm p-6">
      <div className="flex items-start gap-3">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-emerald-100 text-emerald-600"><CheckCircle2 className="h-6 w-6" /></span>
        <div>
          <h2 className="text-lg font-semibold">Tu selección ya está con tu asesor</h2>
          <p className="text-sm text-gray-500">
            {data.seleccion_at ? `Enviada el ${new Date(data.seleccion_at).toLocaleString('es-MX', { dateStyle: 'medium', timeStyle: 'short' })}. ` : ''}
            Si algo se ocupa antes de confirmar la venta, tu asesor te propondrá un cambio por aquí.
          </p>
          {enviado?.cambios?.length ? <p className="text-xs text-amber-700 mt-1">Cambiaste cantidades: {enviado.cambios.join('; ')}.</p> : null}
        </div>
      </div>
      <div className="mt-5 space-y-4">
        {porCircuito.map(({ c, filas }) => (
          <div key={c.id}>
            <p className="text-sm font-semibold mb-1.5">{c.etiqueta} <span className="font-normal text-gray-500">· {filas.length} espacio(s)</span></p>
            <ul className="divide-y divide-gray-100 rounded-xl border border-gray-200">
              {filas.map((r, i) => (
                <li key={`${r.inventario_id}-${i}`} className="flex items-center gap-3 px-3 py-2 text-sm">
                  <span className="font-mono text-xs font-semibold">{r.codigo_unico}</span>
                  <span className="text-gray-600 truncate">{r.ubicacion ?? r.plaza}</span>
                </li>
              ))}
              {filas.length === 0 && <li className="px-3 py-2 text-sm text-gray-500">Tu asesor está actualizando este circuito.</li>}
            </ul>
          </div>
        ))}
      </div>
    </section>
  );
}

function Chat({ data, token, onError, onEnviado }: { data: VistaCliente; token: string; onError: (t: string) => void; onEnviado: () => void }) {
  const [texto, setTexto] = useState('');
  const [enviando, setEnviando] = useState(false);
  const fin = useRef<HTMLDivElement>(null);
  useEffect(() => { fin.current?.scrollIntoView({ block: 'end' }); }, [data.chat.length]);
  const enviar = async () => {
    const t = texto.trim();
    if (!t || enviando) return;
    setEnviando(true);
    try { await svc.chat(token, t); setTexto(''); onEnviado(); } catch (e) { onError((e as Error).message); } finally { setEnviando(false); }
  };
  return (
    <aside className="lg:sticky lg:top-20 h-fit rounded-2xl border border-gray-200 bg-white shadow-sm flex flex-col max-h-[calc(100vh-7rem)]">
      <div className="flex items-center gap-2 px-4 py-3 border-b border-gray-100 text-sm font-semibold">
        <MessageSquare className="h-4 w-4 text-marca-primario" /> Chat con tu asesor
      </div>
      <div className="flex-1 overflow-y-auto p-3 space-y-2 min-h-[200px]">
        {data.chat.length === 0 && <p className="text-xs text-center text-gray-400 mt-6">¿Dudas sobre algún espacio? Escríbele a tu asesor.</p>}
        {data.chat.map((m) => {
          const mio = m.autor === 'cliente';
          return (
            <div key={m.id} className={`flex ${mio ? 'justify-end' : 'justify-start'}`}>
              <div className={`max-w-[85%] rounded-2xl px-3 py-2 text-sm ${mio ? 'bg-marca-primario text-white rounded-br-sm' : 'bg-gray-100 text-gray-800 rounded-bl-sm'}`}>
                <p className={`text-[10px] mb-0.5 ${mio ? 'text-white/70' : 'text-gray-500'}`}>
                  {mio ? 'Tú' : (m.nombre || 'Asesor')} · {new Date(m.created_at).toLocaleTimeString('es-MX', { hour: '2-digit', minute: '2-digit' })}
                </p>
                <p className="whitespace-pre-wrap break-words">{m.mensaje}</p>
              </div>
            </div>
          );
        })}
        <div ref={fin} />
      </div>
      <div className="flex items-center gap-2 p-3 border-t border-gray-100">
        <input value={texto} onChange={(e) => setTexto(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') enviar(); }}
          placeholder="Escribe un mensaje…" maxLength={2000}
          className="flex-1 min-w-0 rounded-lg border border-gray-300 px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-marca-primario/30" />
        <button onClick={enviar} disabled={!texto.trim() || enviando} title="Enviar"
          className="p-2 rounded-lg text-white bg-marca-primario hover:bg-marca-oscuro disabled:opacity-40">
          {enviando ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
        </button>
      </div>
    </aside>
  );
}

export default ClienteDisponibilidadPage;
