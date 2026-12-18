import { Fragment, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, Ban, CheckCircle, ChevronDown, ChevronRight, Circle, Clock, Loader2 } from 'lucide-react';
import { Notificacion } from '../../types';
import { useThemeStore } from '../../store/themeStore';
import { formatCurrency, formatDateTime } from '../../lib/utils';
import { dayMonthYear } from '../../lib/periodos';
import { mostrarOperacion } from '../../lib/articuloManual';
import { notificacionesService } from '../../services/notificaciones.service';
import { odcTareasService, mensajeDeError, TIPO_SEGUIMIENTO_ODC, CircuitoOdc } from '../../services/odcTareas.service';

/**
 * Cuerpo de las tareas "Facturación ODC" y "Seguimiento ODC" dentro del panel
 * lateral: estado de la ODC, botón de finalizar/reabrir y el resumen completo
 * (cliente, campaña, circuitos por periodo con tarifas e inventarios).
 */
export function OdcTareaPanel({ tarea, onChanged }: { tarea: Notificacion; onChanged: () => void }) {
  const isDark = useThemeStore((s) => s.theme) === 'dark';
  const queryClient = useQueryClient();
  const esSeguimiento = tarea.tipo === TIPO_SEGUIMIENTO_ODC;
  const [abiertos, setAbiertos] = useState<Set<number>>(new Set());

  const { data, isLoading, error } = useQuery({
    queryKey: ['odc-tarea', tarea.id, tarea.estatus],
    queryFn: () => odcTareasService.getDetalle(tarea.id),
    retry: false,
  });

  const estatusMutation = useMutation({
    mutationFn: (estatus: string) => notificacionesService.update(tarea.id, { estatus }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['odc-tarea'] });
      queryClient.invalidateQueries({ queryKey: ['notificaciones'] });
      queryClient.invalidateQueries({ queryKey: ['notificaciones-stats'] });
      // Finalizar la tarea de facturación marca la ODC como facturada.
      queryClient.invalidateQueries({ queryKey: ['campana'] });
      queryClient.invalidateQueries({ queryKey: ['campanas'] });
      queryClient.invalidateQueries({ queryKey: ['dashboard'] });
      onChanged();
    },
  });

  const borde = isDark ? 'border-zinc-800/50' : 'border-gray-200';
  const tenue = isDark ? 'text-zinc-400' : 'text-gray-500';

  if (isLoading) {
    return (
      <div className={`p-5 border-b ${borde} flex items-center gap-2 text-sm ${tenue}`}>
        <Loader2 className="h-4 w-4 animate-spin" /> Cargando detalle de la ODC...
      </div>
    );
  }
  if (error || !data) {
    return (
      <div className={`p-5 border-b ${borde}`}>
        <p className="flex items-start gap-2 text-sm text-red-400">
          <AlertTriangle className="h-4 w-4 mt-0.5 shrink-0" />
          {mensajeDeError(error, 'No se pudo cargar el detalle de la ODC')}
        </p>
      </div>
    );
  }

  const finalizada = tarea.estatus === 'Atendido';
  const odcPendiente = data.estatus === 'pendiente';
  // El seguimiento solo se puede finalizar cuando la ODC ya se completó o se canceló.
  const bloqueadaPorOdc = esSeguimiento && odcPendiente && !finalizada;

  const banner = data.estatus === 'cancelada'
    ? { Icon: Ban, clase: 'bg-red-500/10 border-red-500/30 text-red-400', titulo: `ODC #${data.odc} cancelada`,
        detalle: [data.cancelada_por && `por ${data.cancelada_por}`, data.cancelada_at && formatDateTime(data.cancelada_at)].filter(Boolean).join(' · ') }
    : data.estatus === 'completada'
    ? { Icon: CheckCircle, clase: 'bg-emerald-500/10 border-emerald-500/30 text-emerald-400', titulo: `ODC #${data.odc} facturada`,
        detalle: [data.completada_por && `por ${data.completada_por}`, data.completada_at && formatDateTime(data.completada_at)].filter(Boolean).join(' · ') }
    : { Icon: Clock, clase: 'bg-amber-500/10 border-amber-500/30 text-amber-500', titulo: `ODC #${data.odc} pendiente por facturar`,
        detalle: data.asignado ? `Asignada a ${data.asignado}` : '' };

  const toggle = (id: number) => setAbiertos(prev => { const n = new Set(prev); if (n.has(id)) n.delete(id); else n.add(id); return n; });

  const datos: Array<[string, string | number | null | undefined]> = [
    ['Cliente', data.cliente.nombre],
    ['ID de cliente', data.cliente.id_cliente],
    ['Razón social', data.cliente.razon_social],
    ['Marca', data.cliente.marca],
    ['Producto', data.cliente.producto],
    ['Categoría', data.cliente.categoria],
    ['Agencia', data.cliente.agencia],
    ['Unidad de negocio', data.cliente.unidad_negocio],
    ['Asesor', data.cliente.asesor],
    ['Campaña', data.campana.nombre ? `${data.campana.nombre} (#${data.campana.id})` : `#${data.campana.id}`],
    ['Vigencia', data.campana.fecha_inicio && data.campana.fecha_fin ? `${dayMonthYear(data.campana.fecha_inicio)} – ${dayMonthYear(data.campana.fecha_fin)}` : null],
    ['Solicitada por', data.creado_por],
  ];

  const filaCircuito = (c: CircuitoOdc) => {
    const abierto = abiertos.has(c.id);
    const tachado = c.cancelado ? 'line-through opacity-60' : '';
    return (
      <Fragment key={c.id}>
        <tr className={`border-t ${borde} ${c.inventarios.length > 0 ? 'cursor-pointer' : ''} ${isDark ? 'hover:bg-zinc-800/40' : 'hover:bg-gray-50'}`} onClick={() => c.inventarios.length > 0 && toggle(c.id)}>
          <td className="pl-3 pr-1 py-2 align-top w-5">
            {c.inventarios.length > 0 && (abierto ? <ChevronDown className={`h-3.5 w-3.5 ${tenue}`} /> : <ChevronRight className={`h-3.5 w-3.5 ${tenue}`} />)}
          </td>
          <td className={`px-2 py-2 ${tachado}`}>
            <span className="font-medium">{mostrarOperacion(c.articulo) || '—'}</span>
            <span className={`block ${tenue}`}>{[c.ciudad, c.tipo].filter(Boolean).join(' · ')}</span>
            {c.cancelado && <span className="inline-block mt-0.5 px-1.5 py-0.5 rounded text-[10px] font-medium bg-red-500/15 text-red-400 no-underline">Cancelado</span>}
          </td>
          <td className={`px-2 py-2 align-top ${tachado}`}>{c.formato || '—'}</td>
          <td className={`px-2 py-2 align-top text-right tabular-nums ${tachado}`}>
            {c.caras}
            {c.caras_bonificadas > 0 && <span className={`block text-[10px] ${tenue}`}>{c.caras_bonificadas} bonif.</span>}
          </td>
          <td className={`px-2 py-2 align-top text-right tabular-nums ${tachado}`}>{formatCurrency(c.tarifa_publica)}</td>
          <td className={`px-2 py-2 align-top text-right tabular-nums ${tachado}`}>{c.descuento ? `${c.descuento}%` : '—'}</td>
          <td className={`pl-2 pr-3 py-2 align-top text-right tabular-nums font-medium ${tachado}`}>{formatCurrency(c.monto)}</td>
        </tr>
        {abierto && (
          <tr className={isDark ? 'bg-zinc-950/40' : 'bg-gray-50'}>
            <td />
            <td colSpan={6} className="px-2 pb-2">
              <table className="w-full text-[11px]">
                <thead>
                  <tr className={tenue}>
                    <th className="text-left font-medium py-1 pr-2">Código</th>
                    <th className="text-left font-medium py-1 pr-2">Ubicación</th>
                    <th className="text-left font-medium py-1 pr-2">Plaza</th>
                    <th className="text-left font-medium py-1 pr-2">Mueble</th>
                    <th className="text-left font-medium py-1">Cara</th>
                  </tr>
                </thead>
                <tbody>
                  {c.inventarios.map(inv => (
                    <tr key={inv.rsv_id} className={inv.cancelado ? 'line-through opacity-60' : ''}>
                      <td className="py-0.5 pr-2 font-mono whitespace-nowrap">{inv.codigo_unico || '—'}</td>
                      <td className="py-0.5 pr-2">{inv.ubicacion || '—'}</td>
                      <td className="py-0.5 pr-2">{inv.plaza || '—'}</td>
                      <td className="py-0.5 pr-2">{inv.mueble || '—'}</td>
                      <td className="py-0.5">{[inv.tipo_de_cara, inv.bonificada ? 'Bonificada' : null].filter(Boolean).join(' · ') || '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </td>
          </tr>
        )}
      </Fragment>
    );
  };

  return (
    <div className={`border-b ${borde}`}>
      <div className="p-5 space-y-3">
        <div className={`flex items-start gap-2.5 rounded-xl border px-3.5 py-3 ${banner.clase}`}>
          <banner.Icon className="h-4 w-4 mt-0.5 shrink-0" />
          <div className="min-w-0">
            <p className="text-sm font-semibold">{banner.titulo}</p>
            {banner.detalle && <p className={`text-xs ${tenue}`}>{banner.detalle}</p>}
            {esSeguimiento && !finalizada && !odcPendiente && (
              <p className={`text-xs mt-0.5 ${tenue}`}>Ya puedes finalizar este seguimiento.</p>
            )}
            {data.estatus !== 'cancelada' && data.totales.circuitos_cancelados > 0 && (
              <p className={`text-xs mt-0.5 ${tenue}`}>{data.totales.circuitos_cancelados} circuito(s) se quitaron de esta ODC; el total ya no los incluye.</p>
            )}
          </div>
        </div>

        {data.puede_cambiar_estatus && (
          <button
            onClick={() => estatusMutation.mutate(finalizada ? 'Pendiente' : 'Atendido')}
            disabled={estatusMutation.isPending || bloqueadaPorOdc}
            title={bloqueadaPorOdc ? 'Disponible cuando la ODC se complete o se cancele' : undefined}
            className={`w-full flex items-center justify-center gap-2 px-4 py-2 rounded-xl text-sm font-medium transition-all disabled:opacity-50 disabled:cursor-not-allowed ${
              finalizada
                ? isDark ? 'bg-zinc-800/50 text-zinc-400 hover:bg-zinc-800 border border-zinc-700' : 'bg-gray-50 text-gray-500 hover:bg-gray-100 border border-gray-200'
                : 'bg-emerald-600/20 text-emerald-500 hover:bg-emerald-600/30 border border-emerald-500/40'
            }`}
          >
            {estatusMutation.isPending ? (
              <><Loader2 className="h-4 w-4 animate-spin" /> Actualizando...</>
            ) : finalizada ? (
              <><Circle className="h-4 w-4" /> {esSeguimiento ? 'Reabrir seguimiento' : 'Reabrir tarea (quita el facturado)'}</>
            ) : (
              <><CheckCircle className="h-4 w-4" /> {esSeguimiento ? 'Finalizar seguimiento' : 'Finalizar y marcar como facturada'}</>
            )}
          </button>
        )}
        {bloqueadaPorOdc && data.puede_cambiar_estatus && (
          <p className={`text-xs text-center ${tenue}`}>Podrás finalizarlo cuando la ODC se complete o se cancele.</p>
        )}
        {estatusMutation.isError && (
          <p className="flex items-start gap-1.5 text-xs text-red-400">
            <AlertTriangle className="h-3.5 w-3.5 mt-0.5 shrink-0" />
            {mensajeDeError(estatusMutation.error, 'No se pudo actualizar la tarea')}
          </p>
        )}
      </div>

      <div className={`px-5 pb-5 space-y-4 ${isDark ? 'text-zinc-200' : 'text-gray-800'}`}>
        <dl className="grid grid-cols-2 sm:grid-cols-3 gap-x-4 gap-y-2">
          {datos.filter(([, v]) => v !== null && v !== undefined && v !== '').map(([l, v]) => (
            <div key={l} className="min-w-0">
              <dt className={`text-[10px] uppercase tracking-wider ${tenue}`}>{l}</dt>
              <dd className="text-sm break-words">{v}</dd>
            </div>
          ))}
        </dl>

        {data.notas && (
          <div className={`rounded-xl border px-3 py-2 ${borde} ${isDark ? 'bg-zinc-800/40' : 'bg-gray-50'}`}>
            <p className={`text-[10px] uppercase tracking-wider mb-0.5 ${tenue}`}>Notas</p>
            <p className="text-sm whitespace-pre-wrap">{data.notas}</p>
          </div>
        )}

        <div className="grid grid-cols-3 gap-2">
          {[
            { l: 'Circuitos', v: String(data.totales.circuitos) },
            { l: 'Caras', v: String(data.totales.caras) },
            { l: 'Importe total', v: formatCurrency(data.totales.monto) },
          ].map(k => (
            <div key={k.l} className={`rounded-xl border px-3 py-2 ${borde} ${isDark ? 'bg-zinc-800/50' : 'bg-gray-50'}`}>
              <p className={`text-[10px] uppercase tracking-wider ${tenue}`}>{k.l}</p>
              <p className="text-sm font-semibold tabular-nums">{k.v}</p>
            </div>
          ))}
        </div>

        {data.periodos.map((p, i) => (
          <div key={i} className={`rounded-xl border overflow-hidden ${borde}`}>
            <div className={`flex items-center justify-between gap-2 px-3 py-2 text-xs font-medium ${isDark ? 'bg-zinc-800 text-zinc-200' : 'bg-gray-100 text-gray-700'}`}>
              <span>{p.inicio ? dayMonthYear(p.inicio) : 'Sin fecha'} – {p.fin ? dayMonthYear(p.fin) : 'Sin fecha'}</span>
              <span className="tabular-nums">{p.caras} caras · {formatCurrency(p.monto)}</span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs min-w-[580px]">
                <thead>
                  <tr className={tenue}>
                    <th />
                    <th className="text-left font-medium px-2 py-1.5">Circuito</th>
                    <th className="text-left font-medium px-2 py-1.5">Formato</th>
                    <th className="text-right font-medium px-2 py-1.5">Caras</th>
                    <th className="text-right font-medium px-2 py-1.5">Tarifa</th>
                    <th className="text-right font-medium px-2 py-1.5">Desc.</th>
                    <th className="text-right font-medium pl-2 pr-3 py-1.5">Importe</th>
                  </tr>
                </thead>
                <tbody>{p.circuitos.map(filaCircuito)}</tbody>
              </table>
            </div>
          </div>
        ))}
        <p className={`text-[11px] ${tenue}`}>Da clic en un circuito para ver los inventarios incluidos.</p>
      </div>
    </div>
  );
}
