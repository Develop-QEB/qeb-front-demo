import { useState } from 'react';
import { Calendar, ChevronDown, X } from 'lucide-react';
import { MESES_LARGO, aniosEnOpciones, esMesCompleto, etiquetaRangoPeriodo, rangoDesdeMeses } from '../lib/periodos';

// Filtro de Periodo por fechas (demo sin catorcenas) de Propuestas y Campañas.
// Dos formas de elegir el mismo rango:
//   - Por mes: año + mes de inicio y de fin. El mes es opcional ("Todo el año").
//   - Por días: fechas exactas con calendario.
// Siempre entrega un rango 'YYYY-MM-DD' (fin inclusivo); el back lista lo que
// esté activo en algún momento del rango.

type Modo = 'mes' | 'dias';

interface Borrador {
  modo: Modo;
  anioIni: string;
  mesIni: string;
  anioFin: string;
  mesFin: string;
  desde: string;
  hasta: string;
}

/** Rango → selectores. Un año completo se muestra como "Todo el año". */
function borradorDesdeRango(ini: string, fin: string, modo?: Modo): Borrador {
  if (!ini || !fin) {
    return { modo: modo ?? 'mes', anioIni: '', mesIni: '', anioFin: '', mesFin: '', desde: ini, hasta: fin };
  }
  const aniosCompletos = ini.endsWith('-01-01') && fin.endsWith('-12-31');
  return {
    modo: modo ?? (esMesCompleto(ini, fin) ? 'mes' : 'dias'),
    anioIni: ini.slice(0, 4),
    mesIni: aniosCompletos ? '' : String(Number(ini.slice(5, 7))),
    anioFin: fin.slice(0, 4),
    mesFin: aniosCompletos ? '' : String(Number(fin.slice(5, 7))),
    desde: ini,
    hasta: fin,
  };
}

function rangoDelBorrador(b: Borrador): { inicio: string; fin: string } | null {
  if (b.modo === 'dias') return b.desde && b.hasta ? { inicio: b.desde, fin: b.hasta } : null;
  if (!b.anioIni || !b.anioFin) return null;
  return rangoDesdeMeses(Number(b.anioIni), Number(b.mesIni) || null, Number(b.anioFin), Number(b.mesFin) || null);
}

export function PeriodoFechasFilter({
  years,
  fechaInicio,
  fechaFin,
  onApply,
  onClear,
  isDark,
}: {
  years: number[];
  /** 'YYYY-MM-DD' o '' si no hay filtro. */
  fechaInicio: string;
  fechaFin: string;
  onApply: (fechaInicio: string, fechaFin: string) => void;
  onClear: () => void;
  isDark: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [b, setB] = useState<Borrador>(() => borradorDesdeRango(fechaInicio, fechaFin));

  const isActive = !!(fechaInicio && fechaFin);
  const rango = rangoDelBorrador(b);
  const invertido = !!rango && rango.inicio > rango.fin;
  // Al teclear el año a mano el input emite fechas parciales ("0002-01-01").
  const anioInvalido = !!rango && (rango.inicio < '2000' || rango.fin > '2100');
  const canApply = !!rango && !invertido && !anioInvalido;

  const set = (cambio: Partial<Borrador>) => setB(prev => ({ ...prev, ...cambio }));

  const toggle = () => {
    // Al abrir se parte siempre del filtro aplicado (pudo cambiar con una vista guardada).
    if (!open) setB(borradorDesdeRango(fechaInicio, fechaFin));
    setOpen(!open);
  };

  // Al cambiar de pestaña se conserva el rango ya elegido.
  const cambiarModo = (modo: Modo) => {
    if (modo === b.modo) return;
    setB(rango && !invertido && !anioInvalido ? borradorDesdeRango(rango.inicio, rango.fin, modo) : { ...b, modo });
  };

  const aplicar = () => {
    if (!canApply || !rango) return;
    onApply(rango.inicio, rango.fin);
    setOpen(false);
  };

  const limpiar = () => {
    setB(borradorDesdeRango('', '', b.modo));
    onClear();
    setOpen(false);
  };

  const anios = aniosEnOpciones(years, [b.anioIni, b.anioFin]);
  const inputCls = `w-full px-2 py-1.5 text-xs ${isDark ? 'bg-zinc-800 border-zinc-700 text-white [color-scheme:dark]' : 'bg-gray-50 border-gray-200 text-gray-900'} border rounded-lg focus:outline-none focus:ring-1 focus:ring-purple-500/50 disabled:opacity-50`;
  const labelCls = `text-[10px] ${isDark ? 'text-zinc-500' : 'text-gray-400'} mb-1 block`;
  const tabCls = (activa: boolean) => `flex-1 px-2.5 py-1.5 text-[11px] font-medium rounded-md border transition-all ${activa
    ? isDark ? 'bg-purple-500/20 text-purple-200 border-purple-500/40' : 'bg-purple-50 text-purple-700 border-purple-300'
    : isDark ? 'text-zinc-400 hover:text-zinc-200 border-transparent' : 'text-gray-500 hover:text-gray-700 border-transparent'}`;

  const selectAnio = (label: string, value: string, onChange: (v: string) => void) => (
    <label className="block">
      <span className={labelCls}>{label}</span>
      <select aria-label={label} value={value} onChange={(e) => onChange(e.target.value)} className={inputCls}>
        <option value="">Seleccionar</option>
        {anios.map(y => <option key={y} value={y}>{y}</option>)}
      </select>
    </label>
  );
  const selectMes = (label: string, value: string, disabled: boolean, onChange: (v: string) => void) => (
    <label className="block">
      <span className={labelCls}>{label}</span>
      <select aria-label={label} value={value} disabled={disabled} onChange={(e) => onChange(e.target.value)} className={inputCls}>
        <option value="">Todo el año</option>
        {MESES_LARGO.map((m, i) => <option key={m} value={i + 1}>{m}</option>)}
      </select>
    </label>
  );

  return (
    <div className="relative">
      <button
        onClick={toggle}
        className={`flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium transition-all duration-200 ${isActive
          ? isDark ? 'bg-purple-500/20 text-purple-300 border border-purple-500/40' : 'bg-purple-50 text-purple-700 border border-purple-200'
          : isDark
            ? 'bg-zinc-800/80 text-zinc-400 border border-zinc-700/50 hover:border-zinc-600'
            : 'bg-gray-100 text-gray-500 border border-gray-200 hover:border-gray-300'
          }`}
      >
        <Calendar className="h-3 w-3" />
        <span>{isActive ? etiquetaRangoPeriodo(fechaInicio, fechaFin) : 'Periodo'}</span>
        {isActive ? (
          <X className={`h-3 w-3 ${isDark ? 'hover:text-white' : 'hover:text-gray-900'}`} onClick={(e) => { e.stopPropagation(); limpiar(); }} />
        ) : (
          <ChevronDown className="h-3 w-3" />
        )}
      </button>

      {open && (
        <>
          <div className="fixed inset-0 z-40" onClick={() => setOpen(false)} />
          <div className={`fixed inset-x-2 top-16 max-h-[calc(100dvh-5rem)] overflow-y-auto overscroll-contain lg:absolute lg:inset-auto lg:top-full lg:left-0 lg:mt-1.5 lg:w-80 lg:max-w-[calc(100vw-2rem)] lg:max-h-none lg:overflow-hidden z-50 rounded-xl border ${isDark ? 'border-purple-500/20 bg-zinc-900' : 'border-gray-200 bg-white'} backdrop-blur-xl shadow-2xl`}>
            <div className={`p-3 border-b ${isDark ? 'border-zinc-800' : 'border-gray-200'}`}>
              <h3 className={`text-sm font-semibold ${isDark ? 'text-white' : 'text-gray-900'} flex items-center gap-2`}>
                <Calendar className={`h-4 w-4 ${isDark ? 'text-purple-400' : 'text-purple-600'}`} />
                Filtro de Periodo
              </h3>
              <p className={`text-[10px] ${isDark ? 'text-zinc-500' : 'text-gray-400'} mt-1`}>Muestra lo que esté activo dentro del periodo</p>
            </div>

            <div className="p-3 space-y-3">
              <div className={`flex gap-1 rounded-lg p-1 ${isDark ? 'bg-zinc-800/60' : 'bg-gray-100'}`}>
                <button type="button" onClick={() => cambiarModo('mes')} className={tabCls(b.modo === 'mes')}>Por mes</button>
                <button type="button" onClick={() => cambiarModo('dias')} className={tabCls(b.modo === 'dias')}>Por días</button>
              </div>

              {b.modo === 'mes' ? (
                <>
                  {/* El fin sigue al inicio mientras coincidan: un solo mes o año se elige en un paso. */}
                  <div className="grid grid-cols-2 gap-2">
                    {selectAnio('Año inicio *', b.anioIni, v => set({
                      anioIni: v,
                      ...(!v ? { mesIni: '' } : {}),
                      ...(!b.anioFin || b.anioFin === b.anioIni || (v && v > b.anioFin) ? { anioFin: v } : {}),
                    }))}
                    {selectMes('Mes inicio', b.mesIni, !b.anioIni, v => set({
                      mesIni: v,
                      ...(b.anioFin === b.anioIni && (b.mesFin === b.mesIni || Number(v) > Number(b.mesFin)) ? { mesFin: v } : {}),
                    }))}
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    {selectAnio('Año fin *', b.anioFin, v => set({ anioFin: v, ...(!v ? { mesFin: '' } : {}) }))}
                    {selectMes('Mes fin', b.mesFin, !b.anioFin, v => set({ mesFin: v }))}
                  </div>
                </>
              ) : (
                <div className="grid grid-cols-2 gap-2">
                  <label className="block">
                    <span className={labelCls}>Inicio *</span>
                    <input type="date" aria-label="Inicio" value={b.desde} max={b.hasta || undefined} onChange={(e) => set({ desde: e.target.value })} className={inputCls} />
                  </label>
                  <label className="block">
                    <span className={labelCls}>Fin *</span>
                    <input type="date" aria-label="Fin" value={b.hasta} min={b.desde || undefined} onChange={(e) => set({ hasta: e.target.value })} className={inputCls} />
                  </label>
                </div>
              )}

              <p className={`text-[11px] ${invertido ? (isDark ? 'text-red-400' : 'text-red-600') : isDark ? 'text-zinc-400' : 'text-gray-500'}`}>
                {invertido
                  ? 'El fin debe ser posterior al inicio.'
                  : canApply && rango ? `Periodo: ${etiquetaRangoPeriodo(rango.inicio, rango.fin)}` : 'Elige inicio y fin.'}
              </p>
            </div>

            <div className={`p-3 border-t ${isDark ? 'border-zinc-800' : 'border-gray-200'} flex items-center justify-between gap-2`}>
              <button onClick={limpiar} className={`px-3 py-1.5 text-xs ${isDark ? 'text-zinc-400 hover:text-white' : 'text-gray-500 hover:text-gray-900'} transition-colors`}>
                Limpiar
              </button>
              <button
                onClick={aplicar}
                disabled={!canApply}
                className={`px-4 py-1.5 text-xs bg-purple-600 hover:bg-purple-700 ${isDark ? 'disabled:bg-zinc-700 disabled:text-zinc-500' : 'disabled:bg-gray-200 disabled:text-gray-400'} text-white rounded-lg font-medium transition-colors`}
              >
                Aplicar Filtro
              </button>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
