import { useCallback, useEffect, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  X, Radio, Copy, ExternalLink, Send, Check, AlertTriangle, RefreshCw, MessageSquare, Loader2, ArrowRight, RotateCcw,
} from 'lucide-react';
import { useThemeStore } from '../../store/themeStore';
import { useSocketDisponibilidad } from '../../hooks/useSocket';
import {
  disponibilidadService, enlaceDisponibilidad, PIEZAS_ENLACE, DATOS_VISIBLES,
  type PanelDisponibilidad, type CircuitoPanel, type ReservaDisponibilidad, type PiezaEnlace, type DatoVisible,
} from '../../services/disponibilidad.service';
import { formatCurrency } from '../../lib/utils';
import { mostrarOperacion } from '../../lib/articuloManual';

interface Props {
  isOpen: boolean;
  onClose: () => void;
  propuestaId: number;
  titulo?: string;
}

type Aviso = { tipo: 'ok' | 'error'; texto: string } | null;

const errorMsg = (e: unknown) =>
  (e as { response?: { data?: { error?: string } } })?.response?.data?.error
  || (e as Error)?.message
  || 'Algo salió mal';

const fechaCorta = (s?: string | null) => (s ? new Date(s).toLocaleDateString('es-MX', { day: '2-digit', month: 'short', timeZone: 'UTC' }) : '');

/**
 * Panel del switch de disponibilidad de una propuesta.
 *
 * Método manual (switch apagado): la propuesta funciona exactamente como hoy.
 * Switch encendido: la vista de compartir muestra todo lo disponible de cada
 * circuito, el cliente elige, y su selección llega aquí como reservado. Si algo
 * se vende a otra campaña antes del pase a ventas, se sustituye desde aquí.
 */
export function DisponibilidadModal({ isOpen, onClose, propuestaId, titulo }: Props) {
  const isDark = useThemeStore((s) => s.theme) === 'dark';
  const qc = useQueryClient();
  const [aviso, setAviso] = useState<Aviso>(null);
  const key = ['propuesta-disponibilidad', propuestaId];

  const { data, isLoading, refetch, isFetching } = useQuery({
    queryKey: key,
    queryFn: () => disponibilidadService.getPanel(propuestaId),
    enabled: isOpen && !!propuestaId,
    refetchInterval: isOpen ? 20000 : false,
  });

  // Al abrir, siempre traer el panel fresco: un circuito recién creado o editado debe aparecer sin darle refrescar.
  useEffect(() => { if (isOpen && propuestaId) refetch(); }, [isOpen, propuestaId, refetch]);

  const refrescar = useCallback(() => { qc.invalidateQueries({ queryKey: ['propuesta-disponibilidad', propuestaId] }); }, [qc, propuestaId]);
  useSocketDisponibilidad({ propuestaId: isOpen ? propuestaId : null }, refrescar, refrescar);

  useEffect(() => { if (!isOpen) setAviso(null); }, [isOpen]);
  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, onClose]);

  const despues = (texto?: string) => {
    if (texto) setAviso({ tipo: 'ok', texto });
    refrescar();
    qc.invalidateQueries({ queryKey: ['propuestas'] });
    qc.invalidateQueries({ queryKey: ['propuesta-reservas-modal', propuestaId] });
  };

  const configMut = useMutation({
    mutationFn: (body: Parameters<typeof disponibilidadService.updateConfig>[1]) => disponibilidadService.updateConfig(propuestaId, body),
    onSuccess: (_d, vars) => despues(
      vars.activo === true ? 'Switch encendido: el cliente elegirá el inventario sobre la vista de compartir.'
        : vars.activo === false ? 'Switch apagado: la propuesta vuelve al método manual.' : undefined,
    ),
    onError: (e) => setAviso({ tipo: 'error', texto: errorMsg(e) }),
  });

  const circuitoMut = useMutation({
    mutationFn: (v: { ids: number[]; activo: boolean }) => disponibilidadService.updateCircuitos(propuestaId, v.ids, v.activo),
    // El switch cambia al instante; el panel completo se recarga después.
    onMutate: (v) => {
      qc.setQueryData<PanelDisponibilidad>(key, (prev) => prev && {
        ...prev,
        circuitos_todos: prev.circuitos_todos.map((c) => (v.ids.includes(c.id) ? { ...c, disponibilidad: v.activo } : c)),
      });
    },
    onSuccess: (_d, v) => despues(v.activo
      ? (v.ids.length > 1 ? 'Todos los circuitos quedaron para que el cliente elija.' : 'Circuito encendido: el cliente elegirá sus caras.')
      : (v.ids.length > 1 ? 'Todos los circuitos quedaron de selección interna.' : 'Circuito apagado: queda de selección interna.')),
    onError: (e) => { setAviso({ tipo: 'error', texto: errorMsg(e) }); refrescar(); },
  });

  const enviarMut = useMutation({
    mutationFn: () => disponibilidadService.enviar(propuestaId),
    onSuccess: async (r) => {
      const url = enlaceDisponibilidad(r.token);
      try { await navigator.clipboard.writeText(url); } catch { /* sin permiso de portapapeles */ }
      despues('Vista enviada. El enlace del cliente quedó copiado.');
    },
    onError: (e) => setAviso({ tipo: 'error', texto: errorMsg(e) }),
  });

  const reabrirMut = useMutation({
    mutationFn: () => disponibilidadService.reabrir(propuestaId),
    onSuccess: () => despues('Selección reabierta: el cliente ya puede completar o cambiar lo que eligió desde su mismo enlace.'),
    onError: (e) => setAviso({ tipo: 'error', texto: errorMsg(e) }),
  });

  if (!isOpen) return null;

  const cfg = data?.config;
  const activo = !!cfg?.activo;
  const recibida = cfg?.estado === 'seleccion_recibida';
  const ajuste = !!data?.ajuste;
  const bloqueadoSwitch = !!data?.cerrada || configMut.isPending || circuitoMut.isPending;

  const surface = isDark ? 'bg-zinc-900 border-zinc-700 text-zinc-100' : 'bg-white border-gray-200 text-gray-900';
  const card = isDark ? 'bg-zinc-800/60 border-zinc-700' : 'bg-gray-50 border-gray-200';
  const muted = isDark ? 'text-zinc-400' : 'text-gray-500';

  const toggleCsv = <T extends string>(list: T[], v: T): T[] => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/60 p-3 sm:p-6" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className={`w-full max-w-6xl max-h-[92vh] flex flex-col rounded-2xl border shadow-2xl overflow-hidden ${surface}`}>
        {/* Header */}
        <div className={`flex items-center justify-between gap-3 px-5 py-4 border-b ${isDark ? 'border-zinc-700' : 'border-gray-200'}`}>
          <div className="min-w-0">
            <p className={`text-xs uppercase tracking-wider ${muted}`}>{data?.campania ? 'Campaña' : 'Propuesta'} #{data?.propuesta.folio ?? propuestaId}{data?.campania ? ` · ${data.campania.status}` : cfg?.origen === 'directo' ? ' · creada como disponibilidad' : ''}</p>
            <h2 className="text-lg font-semibold truncate">{titulo || 'Disponibilidad'}</h2>
          </div>
          <div className="flex items-center gap-2">
            <button onClick={() => refetch()} title="Actualizar" className={`p-2 rounded-lg ${isDark ? 'hover:bg-zinc-800' : 'hover:bg-gray-100'}`}>
              <RefreshCw className={`h-4 w-4 ${isFetching ? 'animate-spin' : ''}`} />
            </button>
            <button onClick={onClose} title="Cerrar (Esc)" className={`p-2 rounded-lg ${isDark ? 'hover:bg-zinc-800' : 'hover:bg-gray-100'}`}>
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {isLoading || !data ? (
          <div className="flex-1 flex items-center justify-center py-24"><Loader2 className="h-6 w-6 animate-spin text-purple-500" /></div>
        ) : (
          <div className="flex-1 overflow-y-auto">
            <div className={`grid ${activo ? 'lg:grid-cols-[1fr_340px]' : ''} gap-0`}>
              <div className="p-5 space-y-5 min-w-0">
                {aviso && (
                  <div className={`flex items-start gap-2 rounded-lg px-3 py-2 text-sm border ${aviso.tipo === 'ok'
                    ? (isDark ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300' : 'bg-emerald-50 border-emerald-200 text-emerald-700')
                    : (isDark ? 'bg-red-500/10 border-red-500/30 text-red-300' : 'bg-red-50 border-red-200 text-red-700')}`}>
                    {aviso.tipo === 'ok' ? <Check className="h-4 w-4 mt-0.5 shrink-0" /> : <AlertTriangle className="h-4 w-4 mt-0.5 shrink-0" />}
                    <span className="flex-1">{aviso.texto}</span>
                    <button onClick={() => setAviso(null)} className="opacity-60 hover:opacity-100"><X className="h-3.5 w-3.5" /></button>
                  </div>
                )}

                {/* Switch por circuito: encendido = el cliente elige; apagado = selección interna. */}
                <section className={`rounded-xl border p-4 ${card}`}>
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <Radio className="h-4 w-4 text-purple-500" />
                        <h3 className="font-semibold">Disponibilidad por circuito</h3>
                      </div>
                      <p className={`text-sm mt-1 ${muted}`}>
                        Los circuitos encendidos se comparten con el cliente para que elija sus caras{data.campania ? ' (lo que elija entra a la campaña como vendido)' : ''}. Los apagados son de selección interna: los reservas tú con "Asignar inventario".
                      </p>
                    </div>
                    {data.circuitos_todos.length > 1 && (
                      <button
                        disabled={bloqueadoSwitch}
                        onClick={() => circuitoMut.mutate({ ids: data.circuitos_todos.map((c) => c.id), activo: !data.circuitos_todos.every((c) => c.disponibilidad) })}
                        className={`shrink-0 px-3 py-1.5 rounded-lg text-sm border disabled:opacity-50 ${isDark ? 'border-zinc-600 hover:bg-zinc-700' : 'border-gray-300 hover:bg-white'}`}
                      >{data.circuitos_todos.every((c) => c.disponibilidad) ? 'Apagar todos' : 'Encender todos'}</button>
                    )}
                  </div>
                  {data.circuitos_todos.length === 0 ? (
                    <p className={`text-sm mt-3 ${muted}`}>{data.campania ? 'La campaña' : 'La propuesta'} no tiene circuitos con inventario.</p>
                  ) : (
                    <ul className={`mt-3 divide-y rounded-lg border ${isDark ? 'divide-zinc-700 border-zinc-700' : 'divide-gray-200 border-gray-200 bg-white'}`}>
                      {data.circuitos_todos.map((c) => (
                        <li key={c.id} className="flex items-center justify-between gap-3 px-3 py-2.5">
                          <div className="min-w-0">
                            <p className="text-sm font-medium truncate">{c.etiqueta}</p>
                            <p className={`text-xs ${muted}`}>
                              {[c.articulo && mostrarOperacion(c.articulo), c.tipo, `${fechaCorta(c.inicio_periodo)} – ${fechaCorta(c.fin_periodo)}`, `${c.cantidad} ${c.cantidad === 1 ? 'cara' : 'caras'}`, `${c.reservados} ${data.campania ? (c.reservados === 1 ? 'vendida' : 'vendidas') : (c.reservados === 1 ? 'reservada' : 'reservadas')}`].filter(Boolean).join(' · ')}
                            </p>
                          </div>
                          <div className="flex items-center gap-2 shrink-0">
                            <span className={`text-xs font-medium ${c.disponibilidad ? 'text-purple-500' : muted}`}>{c.disponibilidad ? 'El cliente elige' : 'Selección interna'}</span>
                            <button
                              role="switch"
                              aria-checked={c.disponibilidad}
                              aria-label={`Disponibilidad de ${c.etiqueta}`}
                              disabled={bloqueadoSwitch}
                              onClick={() => circuitoMut.mutate({ ids: [c.id], activo: !c.disponibilidad })}
                              className={`relative h-6 w-11 rounded-full transition-colors disabled:opacity-50 disabled:cursor-not-allowed ${c.disponibilidad ? 'bg-purple-600' : (isDark ? 'bg-zinc-600' : 'bg-gray-300')}`}
                              title={data.cerrada ? `Propuesta en "${data.propuesta.status}"` : undefined}
                            >
                              <span className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-all ${c.disponibilidad ? 'left-[22px]' : 'left-0.5'}`} />
                            </button>
                          </div>
                        </li>
                      ))}
                    </ul>
                  )}
                </section>

                {activo && cfg && (
                  <>
                    <Pasos estado={cfg.estado} ajuste={ajuste} hayOcupados={data.hay_ocupados} status={data.propuesta.status} enCampania={!!data.campania} isDark={isDark} />

                    {/* Vista de compartir */}
                    <section className={`rounded-xl border p-4 space-y-4 ${card}`}>
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <h3 className="font-semibold">Vista de compartir</h3>
                        <div className="flex flex-wrap gap-2">
                          {cfg.estado !== 'borrador' && (
                            <>
                              <button
                                onClick={async () => { await navigator.clipboard.writeText(enlaceDisponibilidad(cfg.token)).catch(() => undefined); setAviso({ tipo: 'ok', texto: 'Enlace copiado.' }); }}
                                className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-sm border ${isDark ? 'border-zinc-600 hover:bg-zinc-700' : 'border-gray-300 hover:bg-white'}`}
                              ><Copy className="h-3.5 w-3.5" /> Copiar enlace</button>
                            </>
                          )}
                          <a
                            href={enlaceDisponibilidad(cfg.token)} target="_blank" rel="noreferrer"
                            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-sm border ${isDark ? 'border-zinc-600 hover:bg-zinc-700' : 'border-gray-300 hover:bg-white'}`}
                          ><ExternalLink className="h-3.5 w-3.5" /> {cfg.estado === 'borrador' ? 'Vista previa' : 'Ver como cliente'}</a>
                          {cfg.estado === 'borrador' && (
                            <button
                              onClick={() => enviarMut.mutate()}
                              disabled={enviarMut.isPending}
                              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-sm font-semibold text-white bg-gradient-to-r from-purple-600 to-fuchsia-600 hover:from-purple-500 hover:to-fuchsia-500 disabled:opacity-60"
                            >{enviarMut.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Send className="h-3.5 w-3.5" />} Enviar al cliente</button>
                          )}
                        </div>
                      </div>
                      <div className="grid sm:grid-cols-2 gap-4">
                        <fieldset disabled={recibida || configMut.isPending}>
                          <legend className={`text-xs uppercase tracking-wider mb-2 ${muted}`}>Piezas del enlace</legend>
                          <div className="space-y-1.5">
                            {PIEZAS_ENLACE.map((p) => (
                              <label key={p.value} className="flex items-center gap-2 text-sm cursor-pointer">
                                <input type="checkbox" className="accent-purple-600" checked={cfg.piezas.includes(p.value)}
                                  onChange={() => configMut.mutate({ piezas: toggleCsv<PiezaEnlace>(cfg.piezas, p.value) })} />
                                {p.label}
                              </label>
                            ))}
                          </div>
                        </fieldset>
                        <fieldset disabled={recibida || configMut.isPending}>
                          <legend className={`text-xs uppercase tracking-wider mb-2 ${muted}`}>Datos visibles</legend>
                          <div className="space-y-1.5">
                            {DATOS_VISIBLES.map((d) => (
                              <label key={d.value} className="flex items-center gap-2 text-sm cursor-pointer">
                                <input type="checkbox" className="accent-purple-600" checked={cfg.datos.includes(d.value)}
                                  onChange={() => configMut.mutate({ datos: toggleCsv<DatoVisible>(cfg.datos, d.value) })} />
                                {d.label}
                              </label>
                            ))}
                          </div>
                        </fieldset>
                      </div>
                    </section>

                    {/* Circuitos */}
                    <section className="space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <h3 className="font-semibold">{recibida ? 'Confirmar y sustituir' : ajuste ? 'Ajuste con el cliente' : 'Lo que verá el cliente'}</h3>
                        {recibida && !data.cerrada && (
                          <button
                            onClick={() => reabrirMut.mutate()}
                            disabled={reabrirMut.isPending}
                            title="El cliente vuelve a su enlace para completar o cambiar lo que eligió. Lo reservado se queda marcado."
                            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-sm border disabled:opacity-60 ${isDark ? 'border-zinc-600 hover:bg-zinc-700' : 'border-gray-300 hover:bg-white'}`}
                          >{reabrirMut.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RotateCcw className="h-3.5 w-3.5" />} Reabrir selección al cliente</button>
                        )}
                      </div>
                      {ajuste && (
                        <p className={`text-sm rounded-lg border px-3 py-2 ${isDark ? 'border-amber-500/30 bg-amber-500/10 text-amber-200' : 'border-amber-200 bg-amber-50 text-amber-800'}`}>
                          {data.campania ? 'La campaña' : 'La propuesta'} cambió después de la selección (se quitaron espacios o se agregó un circuito), así que la vista volvió a abrirse al cliente.
                          Lo ya {data.campania ? 'vendido' : 'reservado'} sigue marcado; cuando el cliente complete y envíe, lo nuevo llega aquí como {data.campania ? 'vendido' : 'reservado'}.
                        </p>
                      )}
                      
                      {!recibida && data.circuitos.length > 0 && (
                        <div className={`rounded-xl border overflow-x-auto ${isDark ? 'border-zinc-700' : 'border-gray-200'}`}>
                          <table className="w-full text-sm">
                            <thead>
                              <tr className={`text-left text-xs ${isDark ? 'bg-zinc-800/60 text-zinc-400' : 'bg-gray-50 text-gray-500'}`}>
                                <th className="px-3 py-2 font-medium">Circuito</th>
                                <th className="px-3 py-2 font-medium text-center">Disponibles</th>
                                <th className="px-3 py-2 font-medium text-center">Cliente elige</th>
                                {(ajuste || data.campania) && <th className="px-3 py-2 font-medium text-center">{data.campania ? 'Vendidos' : 'Reservados'}</th>}
                                <th className="px-3 py-2 font-medium text-center">Lleva</th>
                              </tr>
                            </thead>
                            <tbody>
                              {data.circuitos.map((c) => {
                                const falta = c.disponibles < c.cantidad;
                                const cambio = c.cantidad !== c.cantidad_propuesta;
                                return (
                                  <tr key={c.id} className={`border-t ${isDark ? 'border-zinc-800' : 'border-gray-100'}`}>
                                    <td className="px-3 py-2">
                                      <div>{c.etiqueta}</div>
                                      <div className={`text-xs ${muted}`}>{[c.articulo && mostrarOperacion(c.articulo), c.tipo, `${fechaCorta(c.inicio_periodo)} – ${fechaCorta(c.fin_periodo)}`, c.zona && `zona por mapa (${c.zona.pines.length} ${c.zona.pines.length === 1 ? 'pin' : 'pines'})`].filter(Boolean).join(' · ')}</div>
                                      {c.fuera_zona > 0 && <div className="text-[11px] text-orange-600">{c.fuera_zona} elegida(s) fuera de zona · se conservan</div>}
                                    </td>
                                    <td className="px-3 py-2 text-center whitespace-nowrap">
                                      <span className={`font-semibold ${falta ? 'text-red-400' : ''}`}>{c.disponibles}</span>
                                      {falta && <span className="ml-1 text-[10px] px-1.5 py-0.5 rounded bg-red-500/20 text-red-400">insuficiente</span>}
                                    </td>
                                    <td className="px-3 py-2 text-center whitespace-nowrap">
                                      {c.cantidad}
                                      {cambio && <span className="ml-1 text-[10px] px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-600">Propuesta: {c.cantidad_propuesta}</span>}
                                    </td>
                                    {(ajuste || data.campania) && (
                                      <td className="px-3 py-2 text-center whitespace-nowrap">
                                        <span className={c.reservados >= c.cantidad ? '' : 'text-amber-500 font-semibold'}>{c.reservados}</span>
                                        {c.reservados < c.cantidad && <span className="ml-1 text-[10px] px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-600">faltan {c.cantidad - c.reservados}</span>}
                                      </td>
                                    )}
                                    <td className="px-3 py-2 text-center whitespace-nowrap">
                                      <span className={c.seleccionados >= c.cantidad ? 'text-emerald-500 font-semibold' : ''}>{c.seleccionados} de {c.cantidad}</span>
                                    </td>
                                  </tr>
                                );
                              })}
                            </tbody>
                          </table>
                        </div>
                      )}
                      {recibida && data.circuitos.map((c) => (
                        <CircuitoCard key={c.id} c={c} propuestaId={propuestaId} recibida={recibida} cerrada={data.cerrada}
                          isDark={isDark} onHecho={despues} onError={(t) => setAviso({ tipo: 'error', texto: t })} />
                      ))}
                    </section>
                  </>
                )}
              </div>

              {activo && cfg && (
                <aside className={`border-t lg:border-t-0 lg:border-l ${isDark ? 'border-zinc-700' : 'border-gray-200'}`}>
                  <ChatAsesor propuestaId={propuestaId} data={data} isDark={isDark} onError={(t) => setAviso({ tipo: 'error', texto: t })} onEnviado={refrescar} />
                </aside>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

function Pasos({ estado, ajuste, hayOcupados, status, enCampania, isDark }: { estado: string; ajuste: boolean; hayOcupados: boolean; status: string; enCampania: boolean; isDark: boolean }) {
  const pasos = enCampania
    ? [
      { k: 'borrador', t: 'Vista de compartir', d: 'Lo vendido aparece marcado' },
      { k: 'enviada', t: 'Cliente elige', d: ajuste ? 'Ajuste: completa lo que falta' : 'Completa circuitos o elige los nuevos' },
      { k: 'seleccion_recibida', t: 'Confirmar y sustituir', d: hayOcupados ? 'Hay espacios por sustituir' : 'Llega como vendido' },
      { k: 'venta', t: 'En la campaña', d: 'Sigue abierto a circuitos nuevos' },
    ]
    : [
      { k: 'borrador', t: 'Vista de compartir', d: 'Muestra todo lo disponible' },
      { k: 'enviada', t: 'Cliente elige', d: ajuste ? 'Ajuste: completa lo que falta' : 'En tiempo real, con chat' },
      { k: 'seleccion_recibida', t: 'Confirmar y sustituir', d: hayOcupados ? 'Hay espacios por sustituir' : 'Llega como reservado' },
      { k: 'venta', t: 'Pase a ventas', d: 'Vendido: ya no se quita' },
    ];
  const vendida = !enCampania && ['Aprobada'].includes(status);
  const idx = vendida ? 3 : Math.max(0, pasos.findIndex((p) => p.k === estado));
  return (
    <ol className="grid grid-cols-2 sm:grid-cols-4 gap-2">
      {pasos.map((p, i) => {
        const hecho = i < idx;
        const actual = i === idx;
        return (
          <li key={p.k} className={`rounded-lg border px-3 py-2 ${actual
            ? 'border-purple-500 bg-purple-500/10'
            : hecho ? (isDark ? 'border-zinc-700 bg-zinc-800/40' : 'border-gray-200 bg-white') : (isDark ? 'border-zinc-800 opacity-60' : 'border-gray-200 opacity-60')}`}>
            <div className="flex items-center gap-1.5 text-xs font-medium">
              <span className={`flex h-4 w-4 items-center justify-center rounded-full text-[10px] ${hecho ? 'bg-emerald-500 text-white' : actual ? 'bg-purple-600 text-white' : (isDark ? 'bg-zinc-700' : 'bg-gray-200')}`}>
                {hecho ? <Check className="h-2.5 w-2.5" /> : i + 1}
              </span>
              {p.t}
            </div>
            <p className={`text-[11px] mt-0.5 ${p.k === 'seleccion_recibida' && hayOcupados && actual ? 'text-red-500' : (isDark ? 'text-zinc-400' : 'text-gray-500')}`}>{p.d}</p>
          </li>
        );
      })}
    </ol>
  );
}

function CircuitoCard({ c, propuestaId, recibida, cerrada, isDark, onHecho, onError }: {
  c: CircuitoPanel; propuestaId: number; recibida: boolean; cerrada: boolean; isDark: boolean;
  onHecho: (t?: string) => void; onError: (t: string) => void;
}) {
  const muted = isDark ? 'text-zinc-400' : 'text-gray-500';
  const cambio = c.cantidad !== c.cantidad_propuesta || c.cantidad_original != null;
  return (
    <div className={`rounded-xl border p-4 ${isDark ? 'border-zinc-700 bg-zinc-800/40' : 'border-gray-200 bg-white'}`}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="font-medium">{c.etiqueta}</p>
          <p className={`text-xs ${muted}`}>
            {[c.articulo && mostrarOperacion(c.articulo), c.tipo, `${fechaCorta(c.inicio_periodo)} – ${fechaCorta(c.fin_periodo)}`].filter(Boolean).join(' · ')}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-1.5 text-xs">
          {cambio ? (
            <span className="px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-600 font-medium">
              El cliente cambió la cantidad: {c.cantidad_original ?? c.cantidad_propuesta} → {c.cantidad}
            </span>
          ) : (
            <span className={`px-2 py-0.5 rounded-full ${isDark ? 'bg-zinc-700 text-zinc-300' : 'bg-gray-100 text-gray-600'}`}>Cantidad: {c.cantidad}</span>
          )}
          {c.zona && (
            <span className="px-2 py-0.5 rounded-full bg-purple-500/10 text-purple-500 font-medium" title="Zona definida por mapa al capturar el circuito">
              Zona por mapa · {c.zona.pines.length} {c.zona.pines.length === 1 ? 'pin' : 'pines'}
            </span>
          )}
          {c.fuera_zona > 0 && (
            <span className="px-2 py-0.5 rounded-full bg-orange-500/15 text-orange-600 font-medium" title="Cambiaron los pines: se conservan, no se liberan solas">
              {c.fuera_zona} fuera de zona
            </span>
          )}
          {recibida && (
            <span className={`px-2 py-0.5 rounded-full font-medium ${c.reservados >= c.cantidad ? 'bg-emerald-500/15 text-emerald-600' : 'bg-amber-500/15 text-amber-600'}`}>
              Reservados {c.reservados} de {c.cantidad}{c.reservados < c.cantidad ? ` · faltan ${c.cantidad - c.reservados}` : ''}
            </span>
          )}
          {!recibida && (
            <>
              <span className={`px-2 py-0.5 rounded-full ${isDark ? 'bg-zinc-700 text-zinc-300' : 'bg-gray-100 text-gray-600'}`}>{c.disponibles} disponibles</span>
              <span className="px-2 py-0.5 rounded-full bg-purple-500/15 text-purple-500 font-medium">Cliente lleva {c.seleccionados} de {c.cantidad}</span>
            </>
          )}
        </div>
      </div>

      {recibida && (
        <div className="mt-3 overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className={`text-left text-xs ${muted}`}>
                <th className="py-1.5 pr-3 font-medium">ID</th>
                <th className="py-1.5 pr-3 font-medium">Ubicación</th>
                <th className="py-1.5 pr-3 font-medium">Estado</th>
                <th className="py-1.5 font-medium" />
              </tr>
            </thead>
            <tbody>
              {c.reservas.map((r) => (
                <FilaReserva key={r.reserva_id} r={r} caraId={c.id} propuestaId={propuestaId} cerrada={cerrada} isDark={isDark} onHecho={onHecho} onError={onError} />
              ))}
              {c.reservas.length === 0 && (
                <tr><td colSpan={4} className={`py-2 ${muted}`}>Sin inventario en este circuito.</td></tr>
              )}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

function FilaReserva({ r, caraId, propuestaId, cerrada, isDark, onHecho, onError }: {
  r: ReservaDisponibilidad; caraId: number; propuestaId: number; cerrada: boolean; isDark: boolean;
  onHecho: (t?: string) => void; onError: (t: string) => void;
}) {
  const [alt, setAlt] = useState<string>('');
  const vendida = /vendido|con arte|sin arte/i.test(r.estatus);
  const { data: alternativas, isLoading } = useQuery({
    queryKey: ['disp-alternativas', propuestaId, caraId, r.reserva_id],
    queryFn: () => disponibilidadService.alternativas(propuestaId, caraId),
    enabled: r.ocupado && !cerrada,
  });
  const sustMut = useMutation({
    mutationFn: () => disponibilidadService.sustituir(propuestaId, r.reserva_id, Number(alt || alternativas?.[0]?.id)),
    onSuccess: (d) => onHecho(`Sustitución hecha: ${d.anterior} se reemplazó por ${d.nueva}.`),
    onError: (e) => onError(errorMsg(e)),
  });
  return (
    <tr className={`border-t ${isDark ? 'border-zinc-700' : 'border-gray-100'} ${r.ocupado ? (isDark ? 'bg-red-500/5' : 'bg-red-50/60') : ''}`}>
      <td className="py-2 pr-3 font-mono text-xs">{r.codigo_unico}</td>
      <td className="py-2 pr-3">{r.ubicacion}{r.plaza ? <span className={isDark ? 'text-zinc-500' : 'text-gray-400'}> · {r.plaza}</span> : null}</td>
      <td className="py-2 pr-3">
        {r.ocupado
          ? <span className="text-xs px-2 py-0.5 rounded-full bg-red-500/15 text-red-500 font-medium">Ocupado · sustituir</span>
          : vendida
            ? <span className="text-xs px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-600 font-medium">Vendido</span>
            : <span className="text-xs px-2 py-0.5 rounded-full bg-purple-500/15 text-purple-500 font-medium">{r.estatus}</span>}
        {r.fuera_zona && (
          <span className="ml-1 text-xs px-2 py-0.5 rounded-full bg-orange-500/15 text-orange-600 font-medium" title="Cambiaron los pines del circuito: se conserva hasta que la sustituyas o la quites">Fuera de zona</span>
        )}
      </td>
      <td className="py-2">
        {r.ocupado && !cerrada && (
          isLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : alternativas && alternativas.length > 0 ? (
            <div className="flex items-center gap-1.5">
              <select value={alt || String(alternativas[0].id)} onChange={(e) => setAlt(e.target.value)}
                className={`text-xs rounded-md border px-2 py-1 max-w-[220px] ${isDark ? 'bg-zinc-800 border-zinc-600' : 'bg-white border-gray-300'}`}>
                {alternativas.map((a) => (
                  <option key={a.id} value={a.id}>{a.codigo_unico} · {a.ubicacion}{a.tarifa_publica ? ` · ${formatCurrency(a.tarifa_publica)}` : ''}</option>
                ))}
              </select>
              <button onClick={() => sustMut.mutate()} disabled={sustMut.isPending}
                className="flex items-center gap-1 text-xs px-2.5 py-1 rounded-md font-medium text-white bg-purple-600 hover:bg-purple-500 disabled:opacity-60">
                {sustMut.isPending ? <Loader2 className="h-3 w-3 animate-spin" /> : <ArrowRight className="h-3 w-3" />} Sustituir
              </button>
            </div>
          ) : <span className={`text-xs ${isDark ? 'text-zinc-500' : 'text-gray-400'}`}>Sin alternativas en el circuito</span>
        )}
      </td>
    </tr>
  );
}

function ChatAsesor({ propuestaId, data, isDark, onError, onEnviado }: {
  propuestaId: number; data: PanelDisponibilidad; isDark: boolean; onError: (t: string) => void; onEnviado: () => void;
}) {
  const [texto, setTexto] = useState('');
  const fin = useRef<HTMLDivElement>(null);
  useEffect(() => { fin.current?.scrollIntoView({ block: 'end' }); }, [data.chat.length]);
  const mut = useMutation({
    mutationFn: () => disponibilidadService.enviarMensaje(propuestaId, texto.trim()),
    onSuccess: () => { setTexto(''); onEnviado(); },
    onError: (e) => onError(errorMsg(e)),
  });
  const enviar = () => { if (texto.trim() && !mut.isPending) mut.mutate(); };
  return (
    <div className="flex flex-col h-full max-h-[78vh]">
      <div className={`flex items-center gap-2 px-4 py-3 border-b text-sm font-semibold ${isDark ? 'border-zinc-700' : 'border-gray-200'}`}>
        <MessageSquare className="h-4 w-4 text-purple-500" /> Chat con el cliente
      </div>
      <div className="flex-1 overflow-y-auto p-3 space-y-2 min-h-[220px]">
        {data.chat.length === 0 && (
          <p className={`text-xs text-center mt-6 ${isDark ? 'text-zinc-500' : 'text-gray-400'}`}>
            {data.config?.estado === 'borrador' ? 'Aún no envías la vista: lo que escribas aquí lo verá el cliente al abrir su enlace.' : 'Sin mensajes todavía.'}
          </p>
        )}
        {data.chat.map((m) => {
          const mio = m.autor === 'asesor';
          return (
            <div key={m.id} className={`flex ${mio ? 'justify-end' : 'justify-start'}`}>
              <div className={`max-w-[85%] rounded-2xl px-3 py-2 text-sm ${mio
                ? 'bg-purple-600 text-white rounded-br-sm'
                : (isDark ? 'bg-zinc-800 text-zinc-100 rounded-bl-sm' : 'bg-gray-100 text-gray-800 rounded-bl-sm')}`}>
                <p className={`text-[10px] mb-0.5 ${mio ? 'text-purple-200' : (isDark ? 'text-zinc-400' : 'text-gray-500')}`}>
                  {mio ? (m.nombre || 'Asesor') : 'Cliente'} · {new Date(m.created_at).toLocaleString('es-MX', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })}
                </p>
                <p className="whitespace-pre-wrap break-words">{m.mensaje}</p>
              </div>
            </div>
          );
        })}
        <div ref={fin} />
      </div>
      <div className={`flex items-center gap-2 p-3 border-t ${isDark ? 'border-zinc-700' : 'border-gray-200'}`}>
        <input
          value={texto} onChange={(e) => setTexto(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter') enviar(); }}
          placeholder="Escribe al cliente…"
          className={`flex-1 min-w-0 rounded-lg border px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-purple-500/40 disabled:opacity-50 ${isDark ? 'bg-zinc-800 border-zinc-600' : 'bg-white border-gray-300'}`}
        />
        <button onClick={enviar} disabled={!texto.trim() || mut.isPending}
          className="p-2 rounded-lg text-white bg-purple-600 hover:bg-purple-500 disabled:opacity-50" title="Responder">
          {mut.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
        </button>
      </div>
    </div>
  );
}
