import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Circle, GoogleMap, useLoadScript, Marker } from '@react-google-maps/api';
import {
  Check, Send, MessageSquare, AlertTriangle, Loader2, MapPin, Ruler, CheckCircle2, X,
  CalendarDays, Layers, Sparkles, MonitorPlay, Signpost, Expand,
} from 'lucide-react';
import { GOOGLE_MAPS_LOADER_OPTIONS } from '../../config/googleMaps';
import type { ZonaMapa } from '../circuitos/zonaMapa';
import { MiniaturaSitio } from './fichasProveedor';
import { useFichaLightbox } from './useFichaLightbox';
import { audienciaDisponibilidadPublica } from '../../services/audiencia.service';
import { AudienciaSeccion, InsigniaUbicacion } from '../audiencia/AudienciaSeccion';
import { useAudienciaEnVivo } from '../audiencia/useAudienciaEnVivo';
import { fmtCorto } from '../audiencia/formato';
import { MARCA } from '../../config/marca';
import { formatCurrency } from '../../lib/utils';
import { useSocketDisponibilidad } from '../../hooks/useSocket';
import {
  disponibilidadPublicService as svc,
  type VistaCliente, type CircuitoCliente, type ItemCliente,
} from '../../services/disponibilidad.service';

const COLOR_PRIMARIO = MARCA.colores.primario;
const COLOR_ACENTO = MARCA.colores.acento;
const MAPA_ESTILOS = [
  { elementType: 'geometry', stylers: [{ color: '#f4f3f6' }] },
  { elementType: 'labels.icon', stylers: [{ visibility: 'off' }] },
  { elementType: 'labels.text.fill', stylers: [{ color: '#6b6575' }] },
  { elementType: 'labels.text.stroke', stylers: [{ color: '#ffffff' }] },
  { featureType: 'road', elementType: 'geometry', stylers: [{ color: '#ffffff' }] },
  { featureType: 'road.highway', elementType: 'geometry', stylers: [{ color: '#e4dfea' }] },
  { featureType: 'water', elementType: 'geometry', stylers: [{ color: '#d9d3e6' }] },
  { featureType: 'poi', elementType: 'geometry', stylers: [{ color: '#ecebef' }] },
  { featureType: 'poi.park', elementType: 'geometry', stylers: [{ color: '#e3eedf' }] },
  { featureType: 'transit', stylers: [{ visibility: 'off' }] },
];

/** Degradado de la marca (magenta → violeta del logo de QEB). */
const DEGRADADO = 'bg-gradient-to-r from-marca-acento to-marca-primario';

const fecha = (s?: string | null) => (s ? new Date(s).toLocaleDateString('es-MX', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'UTC' }) : '');
const fechaCorta = (s?: string | null) => (s ? new Date(s).toLocaleDateString('es-MX', { day: '2-digit', month: 'short', timeZone: 'UTC' }) : '');
const iniciales = (n: string) => n.split(/\s+/).filter(Boolean).slice(0, 2).map((p) => p[0]?.toUpperCase()).join('');

type Aviso = { tipo: 'ok' | 'error' | 'info'; texto: string } | null;

/** Municipio si aporta (p. ej. ZAPOPAN dentro de la plaza GUADALAJARA); si no, la plaza. */
const lugar = (it: { plaza: string | null; municipio: string | null }) =>
  it.municipio && it.municipio !== it.plaza ? it.municipio : it.plaza;

/**
 * Vista del cliente con el switch de disponibilidad: todo lo disponible de cada
 * circuito, en tiempo real. El cliente elige por circuito (partiendo de la
 * cantidad de la propuesta, que puede subir o bajar), platica con su asesor y
 * envía su selección, que llega a la propuesta como reservado.
 */
export function ClienteDisponibilidadPage() {
  const { token = '' } = useParams<{ token: string }>();
  const qc = useQueryClient();
  const key = ['disponibilidad-publica', token];
  const [tab, setTab] = useState<number | null>(null);
  const [hl, setHl] = useState<number | null>(null);
  const [aviso, setAviso] = useState<Aviso>(null);
  const [ocupado, setOcupado] = useState(false);
  const [enviado, setEnviado] = useState<{ creadas: number; cambios: string[]; at: number } | null>(null);
  const { abrir: abrirFicha, nodo: lightboxFicha } = useFichaLightbox();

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

  // Audiencia de lo que el cliente lleva elegido (todos los circuitos), del
  // servicio único. La selección se pinta optimista y el request sale con
  // debounce de 300 ms; solo si la propuesta muestra métricas.
  const seleccionAud = useMemo(() => (data?.circuitos || []).map((c) => ({
    circuito_id: c.id,
    inventario_ids: c.items.filter((i) => !i.vendido && c.seleccion.includes(i.id)).map((i) => i.id),
  })), [data]);
  const claveAud = seleccionAud.map((s) => `${s.circuito_id}:${[...s.inventario_ids].sort((a, b) => a - b).join('.')}`).join('|');
  const { data: audiencia, cargando: cargandoAud } = useAudienciaEnVivo(
    seleccionAud, claveAud, (sel, signal) => audienciaDisponibilidadPublica(token, sel, signal), !!data?.audiencia_visible,
  );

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
    return <Pantalla><Loader2 className="h-8 w-8 animate-spin text-white/70" /></Pantalla>;
  }
  if (error || !data) {
    return (
      <Pantalla>
        <p className="text-white font-medium text-lg">{(error as Error)?.message || 'Este enlace ya no está disponible.'}</p>
        <p className="text-sm text-white/60 mt-1">Pídele a tu asesor un enlace nuevo.</p>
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

  const totalElegidos = data.circuitos.reduce((s, c) => s + vigentes(c), 0);
  const totalMeta = data.circuitos.reduce((s, c) => s + meta(c), 0);
  const totalDisponibles = data.circuitos.reduce((s, c) => s + c.items.filter((i) => !i.vendido).length, 0);
  const pctTotal = totalMeta ? Math.min(100, (totalElegidos / totalMeta) * 100) : 0;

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
    <div className="min-h-screen bg-[#F5F3F8] text-zinc-800">
      {lightboxFicha}
      {/* Encabezado QEB */}
      <header className="relative overflow-hidden bg-marca-oscuro text-white">
        <div className="absolute inset-0 bg-[url('/images/fondo.png')] bg-cover bg-center opacity-60" aria-hidden />
        <div className="absolute -top-32 -right-24 h-80 w-80 rounded-full bg-marca-primario/30 blur-3xl" aria-hidden />
        <div className="absolute -bottom-40 left-1/4 h-72 w-72 rounded-full bg-marca-acento/20 blur-3xl" aria-hidden />
        <div className={`absolute bottom-0 inset-x-0 h-[3px] ${DEGRADADO}`} aria-hidden />

        <div className="relative max-w-7xl mx-auto px-4 sm:px-6">
          <div className="flex items-center justify-between gap-4 py-4">
            <img src={MARCA.logoBlancoUrl} alt={MARCA.nombre} className="h-9 w-auto object-contain" />
            {data.asesor && (
              <div className="flex items-center gap-2.5 rounded-full bg-white/10 border border-white/10 pl-1 pr-3.5 py-1 backdrop-blur">
                <span className={`flex h-7 w-7 items-center justify-center rounded-full text-[11px] font-bold ${DEGRADADO}`}>{iniciales(data.asesor)}</span>
                <span className="text-xs leading-tight">
                  <span className="block text-white/55">Tu asesor</span>
                  <span className="block font-semibold">{data.asesor}</span>
                </span>
              </div>
            )}
          </div>

          <div className="pt-6 pb-8 sm:pt-8 sm:pb-10 grid gap-6 lg:grid-cols-[1fr_auto] lg:items-end">
            <div className="min-w-0">
              <p className="inline-flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.18em] text-white/70">
                <span className="relative flex h-2 w-2">
                  <span className="absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75 animate-ping" />
                  <span className="relative inline-flex h-2 w-2 rounded-full bg-emerald-400" />
                </span>
                {data.en_campania ? 'Tu campaña · disponibilidad en tiempo real' : 'Disponibilidad en tiempo real'}
              </p>
              <h1 className="mt-2 text-3xl sm:text-4xl font-bold tracking-tight text-balance">{data.campania}</h1>
              <p className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-white/65">
                {data.fecha_inicio && <span className="inline-flex items-center gap-1.5"><CalendarDays className="h-4 w-4" />{fecha(data.fecha_inicio)} – {fecha(data.fecha_fin)}</span>}
                {data.cliente && <span>{data.cliente}</span>}
              </p>
            </div>

            {!recibida && (
              <div className="grid grid-cols-3 gap-px overflow-hidden rounded-2xl border border-white/10 bg-white/10 backdrop-blur">
                <Stat valor={data.circuitos.length} etiqueta={data.circuitos.length === 1 ? 'circuito' : 'circuitos'} />
                <Stat valor={totalDisponibles} etiqueta="disponibles" />
                <Stat valor={`${totalElegidos}/${totalMeta}`} etiqueta="elegidos" />
              </div>
            )}
          </div>
        </div>
      </header>

      {aviso && (
        <div className="fixed top-5 left-1/2 -translate-x-1/2 z-50 px-4 w-full max-w-md animate-fadeIn">
          <div className={`flex items-start gap-2 rounded-xl px-4 py-3 text-sm shadow-xl border ${aviso.tipo === 'error' ? 'bg-red-50 border-red-200 text-red-700' : aviso.tipo === 'ok' ? 'bg-emerald-50 border-emerald-200 text-emerald-700' : 'bg-white border-zinc-200 text-zinc-700'}`}>
            {aviso.tipo === 'error' ? <AlertTriangle className="h-4 w-4 mt-0.5 shrink-0" /> : <Check className="h-4 w-4 mt-0.5 shrink-0" />}
            <span className="flex-1">{aviso.texto}</span>
            <button onClick={() => setAviso(null)} className="opacity-60 hover:opacity-100" aria-label="Cerrar"><X className="h-3.5 w-3.5" /></button>
          </div>
        </div>
      )}

      <main className="max-w-7xl mx-auto px-4 sm:px-6 py-6 grid lg:grid-cols-[1fr_340px] gap-6">
        <div className="min-w-0 space-y-5">
          {recibida ? (
            <Confirmacion data={data} enviado={enviado} />
          ) : (
            <>
              {data.ajuste && (
                <div className="flex items-start gap-3 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3.5 text-sm text-amber-900">
                  <Sparkles className="h-4 w-4 mt-0.5 shrink-0 text-amber-600" />
                  <p>
                    <span className="font-semibold">Tu asesor ajustó la propuesta.</span>{' '}
                    Lo que ya tenías sigue marcado. Completa lo que falta{faltan.length ? ` (${faltan.map((c) => `${c.etiqueta}: ${meta(c) - vigentes(c)}`).join(', ')})` : ''} y vuelve a enviar.
                  </p>
                </div>
              )}

              {/* Circuitos */}
              {data.circuitos.length > 1 && (
                <div className="flex gap-3 overflow-x-auto pb-1 -mx-1 px-1">
                  {data.circuitos.map((c, i) => {
                    const v = vigentes(c);
                    const m = meta(c);
                    const ok = v >= m;
                    const activo = c.id === circuito?.id;
                    const libres = c.items.filter((it) => !it.vendido).length;
                    return (
                      <button key={c.id} onClick={() => { setTab(c.id); setHl(null); }}
                        className={`group shrink-0 w-[230px] rounded-2xl border p-3.5 text-left transition-all ${activo
                          ? 'border-transparent bg-white shadow-lg shadow-marca-primario/10 ring-2 ring-marca-primario'
                          : 'border-zinc-200 bg-white/70 hover:bg-white hover:shadow-md'}`}>
                        <div className="flex items-center justify-between gap-2">
                          <span className={`text-[10px] font-bold tracking-wider px-1.5 py-0.5 rounded-md ${activo ? `${DEGRADADO} text-white` : 'bg-zinc-100 text-zinc-500'}`}>C{i + 1}</span>
                          {libres === 0 && v === 0
                            ? <span className="text-[11px] font-semibold text-amber-600">Sin disponibles</span>
                            : ok
                              ? <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-600"><CheckCircle2 className="h-3.5 w-3.5" />{v < c.cantidad ? 'Todo lo disponible' : 'Completo'}</span>
                              : <span className="text-[11px] text-zinc-400">{libres} disponibles</span>}
                        </div>
                        <p className="mt-2 text-sm font-semibold text-zinc-900 truncate">{c.etiqueta}</p>
                        <div className="mt-2.5 flex items-center gap-2">
                          <div className="h-1.5 flex-1 rounded-full bg-zinc-100 overflow-hidden">
                            <div className={`h-full rounded-full transition-all duration-500 ${ok ? 'bg-emerald-500' : DEGRADADO}`} style={{ width: `${c.cantidad ? Math.min(100, (v / c.cantidad) * 100) : 0}%` }} />
                          </div>
                          <span className="text-xs font-semibold tabular-nums text-zinc-600">{v}/{c.cantidad}</span>
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}

              {circuito && (
                <CircuitoVista
                  c={circuito} data={data} hl={hl} setHl={setHl} ocupado={ocupado}
                  vigentes={vigentes(circuito)}
                  onToggle={(it) => toggle(circuito, it)}
                  onFicha={abrirFicha}
                />
              )}

              {data.audiencia_visible && (
                <AudienciaSeccion data={audiencia} cargando={cargandoAud} titulo="Audiencia de tu selección"
                  subtitulo={data.circuitos.length > 1 ? 'Todos tus circuitos' : undefined}
                  vacio="Elige espacios y aquí verás sus impactos, alcance acumulado y frecuencia." />
              )}

              {/* Barra de envío */}
              <div className="sticky bottom-4 z-30">
                <div className="flex flex-wrap items-center gap-x-5 gap-y-3 rounded-2xl bg-marca-oscuro/95 backdrop-blur px-4 sm:px-5 py-3.5 text-white shadow-2xl shadow-marca-oscuro/30 ring-1 ring-white/10">
                  <div className="flex-1 min-w-[200px]">
                    <div className="flex items-baseline justify-between gap-3">
                      <p className={`text-sm ${hayVendidos ? 'text-red-300' : 'text-white/80'}`}>
                        {hayVendidos ? 'Algo que elegiste ya se vendió: cámbialo para poder enviar.'
                          : completo ? 'Todo listo. Envía tu selección a tu asesor.'
                            : `Te falta completar ${faltan.map((c) => c.etiqueta).join(', ')}.`}
                      </p>
                      <span className="text-sm font-semibold tabular-nums shrink-0">{totalElegidos}<span className="text-white/50"> / {totalMeta}</span></span>
                    </div>
                    <div className="mt-2 h-1.5 rounded-full bg-white/10 overflow-hidden">
                      <div className={`h-full rounded-full transition-all duration-500 ${completo ? 'bg-emerald-400' : DEGRADADO}`} style={{ width: `${pctTotal}%` }} />
                    </div>
                  </div>
                  <button
                    disabled={!completo || hayVendidos || ocupado || data.cerrada}
                    onClick={() => accion(async () => {
                      const r = await svc.enviar(token);
                      setEnviado({ creadas: r.creadas, cambios: r.cambios, at: Date.now() });
                    }, data.ajuste ? 'Tu ajuste se envió a tu asesor.' : 'Tu selección se envió a tu asesor.')}
                    className={`flex items-center gap-2 px-5 py-2.5 rounded-xl text-sm font-semibold text-white ${DEGRADADO} shadow-lg shadow-marca-acento/30 hover:brightness-110 active:scale-[0.98] w-full sm:w-auto justify-center disabled:opacity-35 disabled:shadow-none disabled:cursor-not-allowed transition`}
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

      <footer className="max-w-7xl mx-auto px-4 sm:px-6 pb-8 pt-2 flex items-center justify-center gap-2 text-xs text-zinc-400">
        <img src={MARCA.logoUrl} alt="" className="h-5 w-auto opacity-60 grayscale" />
        <span>{MARCA.lema}</span>
      </footer>
    </div>
  );
}

function Stat({ valor, etiqueta }: { valor: number | string; etiqueta: string }) {
  return (
    <div className="bg-marca-oscuro/40 px-4 sm:px-5 py-3 text-center">
      <p className="text-2xl font-bold tabular-nums leading-none">{valor}</p>
      <p className="mt-1 text-[11px] uppercase tracking-wider text-white/55">{etiqueta}</p>
    </div>
  );
}

function Pantalla({ children }: { children: React.ReactNode }) {
  return (
    <div className="relative min-h-screen flex flex-col items-center justify-center overflow-hidden bg-marca-oscuro text-center px-6">
      <div className="absolute inset-0 bg-[url('/images/fondo.png')] bg-cover bg-center opacity-60" aria-hidden />
      <div className="absolute -top-32 -right-24 h-96 w-96 rounded-full bg-marca-primario/30 blur-3xl" aria-hidden />
      <div className="relative flex flex-col items-center">
        <img src={MARCA.logoBlancoUrl} alt={MARCA.nombre} className="h-12 w-auto mb-8" />
        {children}
      </div>
    </div>
  );
}

type AbrirFicha = (url: string | null | undefined, titulo?: string | null) => void;

function CircuitoVista({ c, data, hl, setHl, ocupado, vigentes, onToggle, onFicha }: {
  c: CircuitoCliente; data: VistaCliente; hl: number | null; setHl: (k: number | null) => void; ocupado: boolean;
  vigentes: number; onToggle: (it: ItemCliente) => void; onFicha: AbrirFicha;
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
  const libres = c.items.filter((i) => !i.vendido).length;
  const sinElegir = Math.max(0, libres - vigentes);
  const poco = libres <= c.cantidad;

  return (
    <section className="rounded-3xl border border-zinc-200/80 bg-white shadow-sm overflow-hidden">
      <div className="px-5 pt-5 pb-4 border-b border-zinc-100">
        <div className="flex flex-wrap items-start gap-x-6 gap-y-4">
          <div className="min-w-0 flex-1 basis-[260px]">
            <p className="text-lg font-semibold text-zinc-900 flex flex-wrap items-center gap-2">
              {c.etiqueta}
              {c.bonificado && <span className="text-[11px] font-medium px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200">Bonificado</span>}
            </p>
            <p className="mt-0.5 text-sm text-zinc-500 flex flex-wrap items-center gap-x-3">
              <span className="inline-flex items-center gap-1"><CalendarDays className="h-3.5 w-3.5" />{fechaCorta(c.inicio_periodo)} – {fecha(c.fin_periodo)}</span>
              {c.tipo && <span className="inline-flex items-center gap-1"><Layers className="h-3.5 w-3.5" />{c.tipo}</span>}
            </p>
          </div>

          <div className="flex items-center gap-3 w-full sm:w-auto">
            <div className={`flex-1 sm:flex-none rounded-2xl px-3.5 py-2 ring-1 ${poco ? 'bg-amber-50 ring-amber-200' : 'bg-emerald-50 ring-emerald-200'}`}
              title="Espacios libres que cumplen este circuito en tu periodo. Lo que se vende desaparece al momento.">
              <p className={`text-2xl font-bold tabular-nums leading-none ${poco ? 'text-amber-700' : 'text-emerald-700'}`}>{libres}</p>
              <p className={`mt-0.5 text-[11px] font-medium ${poco ? 'text-amber-700/80' : 'text-emerald-700/80'}`}>disponibles · {sinElegir} sin elegir</p>
            </div>

            {/* La cantidad la define la cotización: si el cliente quiere más o menos, lo pide por el chat. */}
            <div className="rounded-2xl bg-zinc-50 ring-1 ring-zinc-200 px-3.5 py-2" title="¿Necesitas más o menos espacios? Pídeselo a tu asesor por el chat.">
              <p className="text-2xl font-bold tabular-nums leading-none text-zinc-900">{vigentes}<span className="text-base font-semibold text-zinc-400"> / {c.cantidad}</span></p>
              <p className="mt-0.5 text-[11px] font-medium text-zinc-500">elegidos · ¿otra cantidad? pídela en el chat</p>
            </div>
          </div>
        </div>

        <div className="mt-4 flex items-center gap-3">
          <div className="h-2 flex-1 rounded-full bg-zinc-100 overflow-hidden">
            <div className={`h-full rounded-full transition-all duration-500 ${vigentes >= c.cantidad ? 'bg-emerald-500' : DEGRADADO}`} style={{ width: `${pct}%` }} />
          </div>
          {c.cantidad !== c.cantidad_propuesta && (
            <span className="text-[11px] font-medium px-2 py-0.5 rounded-full bg-amber-50 text-amber-700 ring-1 ring-amber-200 shrink-0">Propuesta original: {c.cantidad_propuesta}</span>
          )}
        </div>
        {c.items.length > 0 && c.max_cantidad < c.cantidad && (
          <p className="mt-3 text-xs text-amber-700">Solo hay {c.max_cantidad} disponible(s) para {c.cantidad}: elige los que hay y tu asesor te propondrá opciones para el resto.</p>
        )}
      </div>

      {c.items.length === 0 ? (
        <div className="px-6 py-14 text-center">
          <span className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-zinc-100 text-zinc-400"><MapPin className="h-6 w-6" /></span>
          <p className="mt-3 font-medium text-zinc-800">No hay espacios disponibles en este circuito por ahora</p>
          <p className="mt-1 text-sm text-zinc-500">Tu asesor te propondrá opciones por el chat.</p>
        </div>
      ) : (
        <div className={`grid gap-0 ${piezas.includes('mapa') && piezas.length > 1 ? 'xl:grid-cols-[1.1fr_1fr]' : ''}`}>
          {piezas.includes('mapa') && (
            <div className="h-[360px] xl:h-[560px] border-b xl:border-b-0 xl:border-r border-zinc-100">
              <Mapa items={c.items} sel={sel} hl={hl} zona={c.zona} onPin={(it) => { setHl(it.id); onToggle(it); }} />
            </div>
          )}
          {(piezas.includes('fichas') || piezas.includes('lista')) && (
            <div ref={fichasRef} className="max-h-[560px] overflow-y-auto p-4 space-y-4 bg-zinc-50/50">
              {piezas.includes('fichas') && (
                <div className="grid grid-cols-[repeat(auto-fill,minmax(168px,1fr))] gap-3">
                  {c.items.map((it) => (
                    <Ficha key={it.id} it={it} sel={sel.has(it.id)} hl={hl === it.id} datos={data.datos}
                      onClick={() => onToggle(it)} onHover={(on) => setHl(on ? it.id : null)} onFicha={onFicha} />
                  ))}
                </div>
              )}
              {piezas.includes('lista') && <Lista items={c.items} sel={sel} hl={hl} datos={data.datos} onToggle={onToggle} setHl={setHl} onFicha={onFicha} />}
            </div>
          )}
        </div>
      )}
    </section>
  );
}

function Mapa({ items, sel, hl, zona, onPin }: { items: ItemCliente[]; sel: Set<number>; hl: number | null; zona: ZonaMapa | null; onPin: (it: ItemCliente) => void }) {
  const { isLoaded } = useLoadScript(GOOGLE_MAPS_LOADER_OPTIONS);
  const mapRef = useRef<google.maps.Map | null>(null);
  const [verZona, setVerZona] = useState(true);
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

  if (!isLoaded) return <div className="h-full flex items-center justify-center bg-zinc-50"><Loader2 className="h-5 w-5 animate-spin text-zinc-400" /></div>;
  return (
    <div className="relative h-full">
      <GoogleMap
        mapContainerStyle={{ width: '100%', height: '100%' }}
        center={centro} zoom={12}
        options={{ styles: MAPA_ESTILOS, disableDefaultUI: true, zoomControl: true, clickableIcons: false }}
        onLoad={(m) => { mapRef.current = m; encuadrar(); }}
      >
        {verZona && zona?.pines.map((p, i) => (
          <Circle
            key={`zona-${i}`}
            center={{ lat: p.lat, lng: p.lng }}
            radius={p.range}
            options={{ strokeColor: COLOR_PRIMARIO, strokeOpacity: 0.55, strokeWeight: 1.5, fillColor: COLOR_PRIMARIO, fillOpacity: 0.07, clickable: false }}
          />
        ))}
        {verZona && zona?.pines.map((p, i) => (
          <Marker key={`zpin-${i}`} position={{ lat: p.lat, lng: p.lng }} clickable={false} zIndex={0}
            title={p.name?.replace(/^· /, '') || 'Zona'}
            icon={{ path: 'M12,2C8.13,2 5,5.13 5,9c0,5.25 7,13 7,13s7-7.75 7-13C19,5.13 15.87,2 12,2z', fillColor: COLOR_ACENTO, fillOpacity: 0.9, strokeColor: '#ffffff', strokeWeight: 1.2, scale: 1, anchor: new google.maps.Point(12, 22) }} />
        ))}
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
              label={on || h ? { text: it.codigo_unico || '', color: '#1B1622', fontSize: '11px', fontWeight: '700', className: 'disp-pin-label' } : undefined}
              icon={{
                path: google.maps.SymbolPath.CIRCLE,
                scale: h ? 12 : on ? 10 : 7,
                fillColor: it.vendido ? '#a1a1aa' : on ? COLOR_PRIMARIO : '#ffffff',
                fillOpacity: 1,
                strokeColor: h ? COLOR_ACENTO : it.vendido ? '#71717a' : it.fuera_zona ? '#ea580c' : COLOR_PRIMARIO,
                strokeWeight: h ? 4 : on ? 3 : 2.5,
                labelOrigin: new google.maps.Point(0, -2.6),
              }}
            />
          );
        })}
      </GoogleMap>
      {/* Leyenda */}
      <div className="pointer-events-none absolute left-3 bottom-3 flex items-center gap-3 rounded-xl bg-white/95 px-3 py-1.5 text-[11px] text-zinc-600 shadow-md ring-1 ring-zinc-200">
        <span className="inline-flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-full border-2 border-marca-primario bg-white" />Disponible</span>
        <span className="inline-flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-full bg-marca-primario" />Elegido</span>
        {zona && <span className="inline-flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-full border border-marca-primario/60 bg-marca-primario/10" />Zona</span>}
      </div>
      {zona && zona.pines.length > 0 && (
        <button type="button" onClick={() => setVerZona((v) => !v)}
          className="absolute right-3 top-3 rounded-xl bg-white/95 px-3 py-1.5 text-[11px] font-medium text-zinc-700 shadow-md ring-1 ring-zinc-200 hover:bg-white">
          {verZona ? 'Ocultar zona' : 'Mostrar zona'}
        </button>
      )}
    </div>
  );
}

function Ficha({ it, sel, hl, datos, onClick, onHover, onFicha }: {
  it: ItemCliente; sel: boolean; hl: boolean; datos: string[]; onClick: () => void; onHover: (on: boolean) => void; onFicha: AbrirFicha;
}) {
  const [fotoRota, setFotoRota] = useState(false);
  const foto = !fotoRota ? it.imagen_url : null;
  const vendidoSel = it.vendido && sel;
  const digital = (it.tradicional_digital || '').toLowerCase() === 'digital';
  const Icono = digital ? MonitorPlay : Signpost;
  return (
    <button
      type="button" data-k={it.id} onClick={onClick}
      onMouseEnter={() => onHover(true)} onMouseLeave={() => onHover(false)}
      aria-pressed={sel}
      className={`group relative text-left rounded-2xl border bg-white p-2 text-xs transition-all duration-200 ${vendidoSel ? 'border-red-300 ring-2 ring-red-200'
        : sel ? 'border-transparent ring-2 ring-marca-primario shadow-lg shadow-marca-primario/10'
          : hl ? 'border-marca-acento/40 shadow-md' : 'border-zinc-200 hover:border-zinc-300 hover:shadow-md hover:-translate-y-0.5'}`}
    >
      <div className={`relative ${foto ? 'h-[104px]' : 'h-[68px]'} rounded-xl overflow-hidden flex items-end p-2.5 bg-gradient-to-br from-zinc-800 to-marca-oscuro`}>
        {foto ? (
          <>
            <img src={foto} alt="" loading="lazy" onError={() => setFotoRota(true)} className="absolute inset-0 h-full w-full object-cover" />
            <span className="absolute inset-0 bg-gradient-to-t from-black/75 via-black/20 to-transparent" />
            <span
              role="button" tabIndex={0} title="Ver ficha técnica"
              onClick={(e) => { e.stopPropagation(); onFicha(it.ficha_url || foto, it.codigo_unico); }}
              onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); e.stopPropagation(); onFicha(it.ficha_url || foto, it.codigo_unico); } }}
              className="absolute left-2 top-2 inline-flex items-center gap-1 rounded-full bg-black/45 px-2 py-0.5 text-[10px] font-medium text-white backdrop-blur hover:bg-black/65 cursor-zoom-in"
            >
              <Expand className="h-3 w-3" />Ficha
            </span>
          </>
        ) : (
          <Icono className="absolute right-2 top-2 h-14 w-14 text-white/10" strokeWidth={1.5} />
        )}
        {sel && !it.vendido && <span className={`absolute inset-x-0 bottom-0 h-1 ${DEGRADADO}`} />}
        <div className="relative text-white">
          <p className="text-[10px] font-semibold uppercase tracking-wider text-white/70">{it.mueble}</p>
          <p className="font-mono text-sm font-bold">{it.codigo_unico}</p>
        </div>
        <span className={`absolute top-2 right-2 flex h-6 w-6 items-center justify-center rounded-full transition-all ${sel && !it.vendido ? `${DEGRADADO} text-white shadow-md` : 'bg-white/15 text-transparent ring-1 ring-white/30 group-hover:text-white/60'}`}>
          <Check className="h-3.5 w-3.5" strokeWidth={3} />
        </span>
      </div>
      <div className="px-1.5 pt-2.5 pb-1">
        {it.ubicacion && <p className="font-medium text-[13px] leading-snug text-zinc-900 line-clamp-2">{it.ubicacion}</p>}
        <p className="mt-1 text-zinc-500">{[lugar(it), it.tipo_de_cara, it.nivel_socioeconomico && `NSE ${it.nivel_socioeconomico}`].filter(Boolean).join(' · ')}</p>
        {it.entre_calles && <p className="text-zinc-400 mt-0.5 line-clamp-1">Entre {it.entre_calles}</p>}
        {it.medidas && <p className="mt-1 inline-flex items-center gap-1 text-[11px] text-zinc-400"><Ruler className="h-3 w-3" />{it.medidas}</p>}
        {(it.aud_impactos != null || it.aud_alcance != null) && (
          <p className="mt-1 flex flex-wrap items-center gap-x-1.5 text-[11px] text-zinc-500 tabular-nums" title="Por periodo base, según el operador">
            <span><span className="font-semibold text-zinc-700">{fmtCorto(it.aud_impactos)}</span> impactos</span>·
            <span><span className="font-semibold text-zinc-700">{fmtCorto(it.aud_alcance)}</span> alcance</span>
            <InsigniaUbicacion nivel={it.aud_nivel} />
          </p>
        )}
        {it.tarifa_publica != null && (
          <p className="mt-1.5 whitespace-nowrap"><span className="text-sm font-bold text-zinc-900">{formatCurrency(it.tarifa_publica)}</span> <span className="text-zinc-400">/ periodo</span></p>
        )}
        {datos.includes('coordenadas') && <p className="mt-1 font-mono text-[10px] text-zinc-400 flex items-center gap-1"><MapPin className="h-3 w-3" />{it.latitud.toFixed(5)}, {it.longitud.toFixed(5)}</p>}
        {vendidoSel && <p className="mt-2 text-[11px] font-medium text-red-600">Ya se vendió · tócala para quitarla</p>}
        {it.fuera_zona && !it.vendido && <p className="mt-2 text-[11px] font-medium text-orange-600">Fuera de la zona actual · se conserva</p>}
      </div>
    </button>
  );
}

function Lista({ items, sel, hl, datos, onToggle, setHl, onFicha }: {
  items: ItemCliente[]; sel: Set<number>; hl: number | null; datos: string[]; onToggle: (it: ItemCliente) => void; setHl: (k: number | null) => void; onFicha: AbrirFicha;
}) {
  const tarifa = datos.includes('tarifa');
  return (
    <div className="overflow-x-auto rounded-2xl border border-zinc-200 bg-white">
      <table className="w-full text-sm">
        <thead className="text-[11px] uppercase tracking-wider text-zinc-400">
          <tr>
            <th className="px-3 py-2.5 w-8" />
            <th className="px-3 py-2.5 text-left font-medium">ID</th>
            <th className="px-3 py-2.5 text-left font-medium">Ubicación</th>
            <th className="px-3 py-2.5 text-left font-medium">Plaza</th>
            {tarifa && <th className="px-3 py-2.5 text-right font-medium">Tarifa</th>}
          </tr>
        </thead>
        <tbody>
          {items.map((it) => {
            const on = sel.has(it.id);
            return (
              <tr key={it.id} data-k={it.id} onClick={() => onToggle(it)} onMouseEnter={() => setHl(it.id)} onMouseLeave={() => setHl(null)}
                className={`cursor-pointer border-t border-zinc-100 transition-colors ${on && !it.vendido ? 'bg-marca-claro' : hl === it.id ? 'bg-zinc-50' : 'hover:bg-zinc-50'}`}>
                <td className="px-3 py-2.5">
                  {it.vendido ? <span className="text-[10px] font-medium px-1.5 py-0.5 rounded bg-red-100 text-red-600">Vendido</span>
                    : on ? <CheckCircle2 className="h-4 w-4 text-marca-primario" /> : <span className="block h-4 w-4 rounded-full border-2 border-zinc-300" />}
                </td>
                <td className="px-3 py-2.5 font-mono text-xs font-semibold text-zinc-900 whitespace-nowrap">
                  <MiniaturaSitio fila={it} onAbrir={onFicha} className="h-8 w-12 mr-2 align-middle" />{it.codigo_unico}
                </td>
                <td className="px-3 py-2.5 text-zinc-700">{it.ubicacion ?? '—'}</td>
                <td className="px-3 py-2.5 text-zinc-500">{lugar(it)}</td>
                {tarifa && <td className="px-3 py-2.5 text-right tabular-nums font-medium">{it.tarifa_publica != null ? formatCurrency(it.tarifa_publica) : '—'}</td>}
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
  const total = data.reservado.length;
  return (
    <section className="rounded-3xl border border-zinc-200/80 bg-white shadow-sm overflow-hidden">
      <div className="relative px-6 py-6 bg-gradient-to-br from-marca-claro via-white to-marca-acento-claro">
        <div className="flex items-start gap-4">
          <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-emerald-500 text-white shadow-lg shadow-emerald-500/30"><CheckCircle2 className="h-7 w-7" /></span>
          <div>
            <h2 className="text-xl font-bold text-zinc-900">Tu selección ya está con tu asesor</h2>
            <p className="mt-1 text-sm text-zinc-600">
              {data.seleccion_at ? `Enviada el ${new Date(data.seleccion_at).toLocaleString('es-MX', { dateStyle: 'medium', timeStyle: 'short' })} · ` : ''}
              Si algo se ocupa antes de confirmar la venta, tu asesor te propondrá un cambio por aquí.
            </p>
            {enviado?.cambios?.length ? <p className="text-xs text-amber-700 mt-1.5">Cambiaste cantidades: {enviado.cambios.join('; ')}.</p> : null}
          </div>
        </div>
        <p className="mt-4 text-sm font-semibold text-zinc-800">{total} espacio(s) reservados para tu campaña</p>
      </div>
      <div className="px-6 pb-6 pt-2 space-y-5">
        {porCircuito.map(({ c, filas }) => (
          <div key={c.id}>
            <p className="text-sm font-semibold text-zinc-900 mb-2">{c.etiqueta} <span className="font-normal text-zinc-400">· {filas.length} espacio(s)</span></p>
            <ul className="grid sm:grid-cols-2 gap-2">
              {filas.map((r, i) => (
                <li key={`${r.inventario_id}-${i}`} className="flex items-center gap-3 rounded-xl border border-zinc-200 px-3 py-2.5 text-sm">
                  <span className={`h-2 w-2 shrink-0 rounded-full ${DEGRADADO}`} />
                  <span className="font-mono text-xs font-bold text-zinc-900">{r.codigo_unico}</span>
                  <span className="text-zinc-500 truncate">{r.ubicacion ?? r.plaza}</span>
                </li>
              ))}
              {filas.length === 0 && <li className="sm:col-span-2 rounded-xl border border-dashed border-zinc-300 px-3 py-3 text-sm text-zinc-500">Tu asesor está actualizando este circuito.</li>}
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
  const asesor = data.asesor || 'Tu asesor';
  return (
    <aside className="lg:sticky lg:top-6 h-fit rounded-3xl border border-zinc-200/80 bg-white shadow-sm flex flex-col max-h-[calc(100vh-3rem)] overflow-hidden">
      <div className="flex items-center gap-3 px-4 py-3.5 border-b border-zinc-100">
        <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-xs font-bold text-white ${DEGRADADO}`}>{iniciales(asesor)}</span>
        <div className="min-w-0">
          <p className="text-sm font-semibold text-zinc-900 truncate">{asesor}</p>
          <p className="text-[11px] text-zinc-500 flex items-center gap-1"><MessageSquare className="h-3 w-3" />Chat de tu campaña</p>
        </div>
      </div>
      <div className="flex-1 overflow-y-auto p-4 space-y-3 min-h-[240px] bg-zinc-50/60">
        {data.chat.length === 0 && (
          <div className="text-center mt-8 px-4">
            <MessageSquare className="mx-auto h-8 w-8 text-zinc-300" />
            <p className="mt-2 text-sm text-zinc-500">¿Dudas sobre algún espacio? Escríbele a tu asesor.</p>
          </div>
        )}
        {data.chat.map((m) => {
          const mio = m.autor === 'cliente';
          return (
            <div key={m.id} className={`flex ${mio ? 'justify-end' : 'justify-start'}`}>
              <div className={`max-w-[85%] rounded-2xl px-3.5 py-2.5 text-sm shadow-sm ${mio ? `${DEGRADADO} text-white rounded-br-md` : 'bg-white text-zinc-800 ring-1 ring-zinc-200 rounded-bl-md'}`}>
                <p className={`text-[10px] mb-0.5 ${mio ? 'text-white/70' : 'text-zinc-400'}`}>
                  {mio ? 'Tú' : (m.nombre || 'Asesor')} · {new Date(m.created_at).toLocaleTimeString('es-MX', { hour: '2-digit', minute: '2-digit' })}
                </p>
                <p className="whitespace-pre-wrap break-words">{m.mensaje}</p>
              </div>
            </div>
          );
        })}
        <div ref={fin} />
      </div>
      <div className="flex items-center gap-2 p-3 border-t border-zinc-100">
        <input value={texto} onChange={(e) => setTexto(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') enviar(); }}
          placeholder="Escribe un mensaje…" maxLength={2000}
          className="flex-1 min-w-0 rounded-xl bg-zinc-100 px-3.5 py-2.5 text-sm outline-none ring-1 ring-transparent focus:bg-white focus:ring-marca-primario/40 transition" />
        <button onClick={enviar} disabled={!texto.trim() || enviando} title="Enviar"
          className={`p-2.5 rounded-xl text-white ${DEGRADADO} hover:brightness-110 disabled:opacity-35 transition`}>
          {enviando ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
        </button>
      </div>
    </aside>
  );
}

export default ClienteDisponibilidadPage;
