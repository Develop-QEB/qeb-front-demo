import { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { useQuery } from '@tanstack/react-query';
import { X, FileSpreadsheet, Loader2, AlertTriangle, Check, Search } from 'lucide-react';
import { useThemeStore } from '../../store/themeStore';
import { formatCurrency } from '../../lib/utils';
import { dayMonthYear } from '../../lib/periodos';
import { mostrarOperacion } from '../../lib/articuloManual';
import { odcTareasService, ConfigTareaOdc } from '../../services/odcTareas.service';

export interface CircuitoSeleccionOdc {
  id: number;
  articulo: string | null;
  formato: string | null;
  ciudad: string | null;
  inicio_periodo: string | null;
  fin_periodo: string | null;
  caras: number;
  monto: number;
}

interface Props {
  isOpen: boolean;
  onClose: () => void;
  campanaNombre: string;
  circuitos: CircuitoSeleccionOdc[];
  isSaving: boolean;
  error: string | null;
  onSubmit: (tarea: ConfigTareaOdc) => void;
}

const hoyISO = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

/**
 * Ventana que aparece al dar clic en "ODC": configura la tarea de facturación
 * que se crea junto con la ODC. Cerrarla no crea nada.
 */
export function OdcTareaModal({ isOpen, onClose, campanaNombre, circuitos, isSaving, error, onSubmit }: Props) {
  const isDark = useThemeStore((s) => s.theme) === 'dark';
  const [titulo, setTitulo] = useState('');
  const [notas, setNotas] = useState('');
  const [asignados, setAsignados] = useState<number[]>([]);
  const [modoFecha, setModoFecha] = useState<'fecha' | 'rango'>('fecha');
  const [fechaInicio, setFechaInicio] = useState('');
  const [fechaFin, setFechaFin] = useState('');
  const [busqueda, setBusqueda] = useState('');
  const [validacion, setValidacion] = useState<string | null>(null);

  const { data: asignables, isLoading: cargandoUsuarios, error: errorUsuarios } = useQuery({
    queryKey: ['odc-tareas', 'asignables'],
    queryFn: () => odcTareasService.getAsignables(),
    enabled: isOpen,
    staleTime: 5 * 60 * 1000,
  });

  useEffect(() => {
    if (!isOpen) return;
    setTitulo(`Facturar ODC - ${campanaNombre}`.slice(0, 200));
    setNotas('');
    setAsignados([]);
    setModoFecha('fecha');
    setFechaInicio('');
    setFechaFin('');
    setBusqueda('');
    setValidacion(null);
    // Solo al abrir: no reiniciar lo capturado si cambia el nombre en segundo plano.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen]);

  const periodos = useMemo(() => {
    const mapa = new Map<string, { inicio: string | null; fin: string | null; circuitos: CircuitoSeleccionOdc[] }>();
    for (const c of circuitos) {
      const llave = `${c.inicio_periodo || ''}|${c.fin_periodo || ''}`;
      if (!mapa.has(llave)) mapa.set(llave, { inicio: c.inicio_periodo, fin: c.fin_periodo, circuitos: [] });
      mapa.get(llave)!.circuitos.push(c);
    }
    return [...mapa.values()].sort((a, b) => String(a.inicio || '').localeCompare(String(b.inicio || '')));
  }, [circuitos]);

  const totalCaras = circuitos.reduce((s, c) => s + c.caras, 0);
  const totalMonto = circuitos.reduce((s, c) => s + c.monto, 0);

  const usuariosFiltrados = useMemo(() => {
    const q = busqueda.trim().toLowerCase();
    const lista = asignables?.usuarios || [];
    return q ? lista.filter(u => u.nombre.toLowerCase().includes(q) || (u.rol || '').toLowerCase().includes(q)) : lista;
  }, [asignables, busqueda]);

  if (!isOpen) return null;

  const toggleAsignado = (id: number) => {
    setAsignados(prev => (prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id]));
  };

  const handleSubmit = () => {
    const t = titulo.trim();
    if (!t) return setValidacion('Escribe un título para la tarea.');
    if (asignados.length === 0) return setValidacion('Asigna la tarea al menos a una persona.');
    if (!fechaFin) return setValidacion('Indica la fecha de entrega.');
    if (modoFecha === 'rango') {
      if (!fechaInicio) return setValidacion('Indica la fecha de inicio del rango.');
      if (fechaInicio > fechaFin) return setValidacion('La fecha de inicio no puede ser posterior a la de entrega.');
    }
    setValidacion(null);
    onSubmit({
      titulo: t,
      asignados,
      notas: notas.trim() || undefined,
      fecha_inicio: modoFecha === 'rango' ? fechaInicio : null,
      fecha_fin: fechaFin,
    });
  };

  const borde = isDark ? 'border-zinc-800' : 'border-gray-200';
  const tenue = isDark ? 'text-zinc-400' : 'text-gray-500';
  const input = `w-full px-3 py-2 rounded-lg text-sm border outline-none focus:ring-2 focus:ring-purple-500/40 ${
    isDark ? 'bg-zinc-800 border-zinc-700 text-white placeholder-zinc-500' : 'bg-white border-gray-300 text-gray-900 placeholder-gray-400'
  }`;
  const etiqueta = `block text-xs font-medium mb-1 ${isDark ? 'text-zinc-300' : 'text-gray-700'}`;
  const mensaje = validacion || error;

  return createPortal(
    <div className="fixed inset-0 z-[70] flex items-center justify-center p-3 sm:p-6">
      <div className="absolute inset-0 bg-black/60" onClick={isSaving ? undefined : onClose} />
      <div className={`relative w-full max-w-5xl max-h-[92vh] flex flex-col rounded-2xl border shadow-2xl ${isDark ? 'bg-zinc-900 text-white' : 'bg-white text-gray-900'} ${borde}`}>
        <div className={`flex items-center justify-between px-5 py-4 border-b ${borde}`}>
          <div className="flex items-center gap-2 min-w-0">
            <FileSpreadsheet className="h-5 w-5 text-purple-400 shrink-0" />
            <div className="min-w-0">
              <h2 className="text-base font-semibold">Nueva ODC</h2>
              <p className={`text-xs truncate ${tenue}`}>{campanaNombre}</p>
            </div>
          </div>
          <button onClick={onClose} disabled={isSaving} className={`p-2 rounded-lg disabled:opacity-50 ${isDark ? 'hover:bg-zinc-800 text-zinc-400' : 'hover:bg-gray-100 text-gray-500'}`} title="Cerrar">
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto grid grid-cols-1 lg:grid-cols-2">
          {/* Circuitos seleccionados */}
          <div className={`p-5 lg:border-r ${borde}`}>
            <div className="grid grid-cols-3 gap-2 mb-4">
              {[
                { l: 'Circuitos', v: String(circuitos.length) },
                { l: 'Caras', v: String(totalCaras) },
                { l: 'Importe', v: formatCurrency(totalMonto) },
              ].map(k => (
                <div key={k.l} className={`rounded-xl border px-3 py-2 ${borde} ${isDark ? 'bg-zinc-800/50' : 'bg-gray-50'}`}>
                  <p className={`text-[10px] uppercase tracking-wider ${tenue}`}>{k.l}</p>
                  <p className="text-sm font-semibold tabular-nums">{k.v}</p>
                </div>
              ))}
            </div>

            <h3 className={`text-xs font-medium uppercase tracking-wider mb-2 ${tenue}`}>Circuitos seleccionados</h3>
            <div className="space-y-3">
              {periodos.map((p, i) => (
                <div key={i} className={`rounded-xl border overflow-hidden ${borde}`}>
                  <div className={`px-3 py-1.5 text-xs font-medium ${isDark ? 'bg-zinc-800 text-zinc-200' : 'bg-gray-100 text-gray-700'}`}>
                    {p.inicio ? dayMonthYear(p.inicio) : 'Sin fecha'} – {p.fin ? dayMonthYear(p.fin) : 'Sin fecha'}
                  </div>
                  <table className="w-full text-xs">
                    <thead>
                      <tr className={tenue}>
                        <th className="text-left font-medium px-3 py-1.5">Circuito</th>
                        <th className="text-left font-medium px-2 py-1.5">Formato</th>
                        <th className="text-right font-medium px-2 py-1.5">Caras</th>
                        <th className="text-right font-medium px-3 py-1.5">Importe</th>
                      </tr>
                    </thead>
                    <tbody>
                      {p.circuitos.map(c => (
                        <tr key={c.id} className={`border-t ${borde}`}>
                          <td className="px-3 py-1.5">
                            <span className="font-medium">{mostrarOperacion(c.articulo) || '—'}</span>
                            {c.ciudad && <span className={`block ${tenue}`}>{c.ciudad}</span>}
                          </td>
                          <td className="px-2 py-1.5">{c.formato || '—'}</td>
                          <td className="px-2 py-1.5 text-right tabular-nums">{c.caras}</td>
                          <td className="px-3 py-1.5 text-right tabular-nums">{formatCurrency(c.monto)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ))}
            </div>
          </div>

          {/* Tarea de facturación */}
          <div className="p-5 space-y-4">
            <div>
              <label className={etiqueta}>Título de la tarea</label>
              <input className={input} value={titulo} maxLength={200} onChange={e => setTitulo(e.target.value)} placeholder="Ej. Facturar ODC de la campaña" />
            </div>

            <div>
              <label className={etiqueta}>
                Asignar a {asignados.length > 0 && <span className="text-purple-400">({asignados.length})</span>}
              </label>
              {asignables && !asignables.solo_facturacion && (
                <p className={`text-[11px] mb-1.5 ${tenue}`}>No hay personas del área de facturación registradas; se muestran todas las personas activas.</p>
              )}
              <div className="relative mb-1.5">
                <Search className={`absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 ${tenue}`} />
                <input className={`${input} pl-8`} value={busqueda} onChange={e => setBusqueda(e.target.value)} placeholder="Buscar persona" />
              </div>
              <div className={`rounded-lg border max-h-40 overflow-y-auto ${borde}`}>
                {cargandoUsuarios ? (
                  <div className={`flex items-center gap-2 px-3 py-3 text-xs ${tenue}`}><Loader2 className="h-3.5 w-3.5 animate-spin" /> Cargando personas...</div>
                ) : errorUsuarios ? (
                  <p className="px-3 py-3 text-xs text-red-400">No se pudo cargar la lista de personas.</p>
                ) : usuariosFiltrados.length === 0 ? (
                  <p className={`px-3 py-3 text-xs ${tenue}`}>Sin resultados.</p>
                ) : usuariosFiltrados.map(u => {
                  const activo = asignados.includes(u.id);
                  return (
                    <button
                      key={u.id}
                      type="button"
                      onClick={() => toggleAsignado(u.id)}
                      className={`w-full flex items-center gap-2 px-3 py-2 text-left text-sm transition-colors ${
                        activo ? (isDark ? 'bg-purple-500/15' : 'bg-purple-50') : (isDark ? 'hover:bg-zinc-800' : 'hover:bg-gray-50')
                      }`}
                    >
                      <span className={`flex items-center justify-center h-4 w-4 rounded border shrink-0 ${activo ? 'bg-purple-600 border-purple-600' : isDark ? 'border-zinc-600' : 'border-gray-300'}`}>
                        {activo && <Check className="h-3 w-3 text-white" />}
                      </span>
                      <span className="flex-1 truncate">{u.nombre}</span>
                      <span className={`text-[11px] shrink-0 ${tenue}`}>{u.rol}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div>
              <label className={etiqueta}>Fecha de entrega</label>
              <div className={`inline-flex rounded-lg border p-0.5 mb-2 ${borde}`}>
                {([['fecha', 'Fecha específica'], ['rango', 'Rango de fechas']] as const).map(([k, l]) => (
                  <button
                    key={k}
                    type="button"
                    onClick={() => setModoFecha(k)}
                    className={`px-3 py-1 rounded-md text-xs font-medium transition-colors ${
                      modoFecha === k ? 'bg-purple-600 text-white' : isDark ? 'text-zinc-400 hover:text-white' : 'text-gray-600 hover:text-gray-900'
                    }`}
                  >
                    {l}
                  </button>
                ))}
              </div>
              <div className="flex items-center gap-2">
                {modoFecha === 'rango' && (
                  <>
                    <input type="date" className={input} value={fechaInicio} min={hoyISO()} onChange={e => setFechaInicio(e.target.value)} aria-label="Inicio" />
                    <span className={`text-xs ${tenue}`}>al</span>
                  </>
                )}
                <input type="date" className={input} value={fechaFin} min={modoFecha === 'rango' && fechaInicio ? fechaInicio : hoyISO()} onChange={e => setFechaFin(e.target.value)} aria-label="Entrega" />
              </div>
            </div>

            <div>
              <label className={etiqueta}>Notas <span className={tenue}>(opcional)</span></label>
              <textarea className={`${input} resize-none`} rows={3} value={notas} onChange={e => setNotas(e.target.value)} placeholder="Indicaciones para quien factura" />
            </div>

            <p className={`text-[11px] ${tenue}`}>
              Al guardar se crea la ODC, la tarea de facturación para las personas asignadas y una tarea de seguimiento para ti.
            </p>
          </div>
        </div>

        <div className={`px-5 py-3 border-t ${borde} flex flex-col sm:flex-row sm:items-center gap-3`}>
          <div className="flex-1 min-w-0">
            {mensaje && (
              <p className="flex items-start gap-1.5 text-xs text-red-400">
                <AlertTriangle className="h-3.5 w-3.5 mt-0.5 shrink-0" />
                <span>{mensaje}</span>
              </p>
            )}
          </div>
          <div className="flex justify-end gap-2">
            <button onClick={onClose} disabled={isSaving} className={`px-4 py-2 text-sm font-medium rounded-lg disabled:opacity-50 ${isDark ? 'bg-zinc-800 hover:bg-zinc-700' : 'bg-gray-100 hover:bg-gray-200 text-gray-700'}`}>
              Cancelar
            </button>
            <button onClick={handleSubmit} disabled={isSaving || circuitos.length === 0} className="flex items-center gap-2 px-4 py-2 text-sm font-medium rounded-lg bg-purple-600 hover:bg-purple-700 text-white disabled:opacity-50 disabled:cursor-not-allowed">
              {isSaving && <Loader2 className="h-4 w-4 animate-spin" />}
              {isSaving ? 'Creando...' : 'Crear ODC y tarea'}
            </button>
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
}
