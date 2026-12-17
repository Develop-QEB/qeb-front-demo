import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useQueryClient } from '@tanstack/react-query';
import * as XLSX from 'xlsx';
import { CheckCircle2, FileSpreadsheet, Loader2, Upload, X } from 'lucide-react';
import { audienciaService, type FilaCargaAudiencia, type ResultadoCargaAudiencia } from '../../services/audiencia.service';
import { fmtEntero, fmtFrecuencia } from './formato';

// Encabezados aceptados (se comparan normalizados: sin acentos, minúsculas, sin espacios).
const COLUMNAS: Record<keyof FilaCargaAudiencia, string[]> = {
  codigo: ['codigounico', 'codigo', 'clave', 'codigoinventario', 'cto', 'ubicacion', 'sitio'],
  impactos: ['impactos', 'impacto', 'impresiones'],
  alcance: ['alcance', 'alcanceacumulado'],
  frecuencia: ['frecuencia'],
  nivel: ['nivel', 'nivelmetrica'],
};
const norm = (s: unknown) => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '');

function leerFilas(ws: XLSX.WorkSheet): { filas: FilaCargaAudiencia[]; faltan: string[] } {
  const matriz = XLSX.utils.sheet_to_json<unknown[]>(ws, { header: 1, defval: null, blankrows: false });
  // Primera fila que trae una columna de código: es el encabezado.
  const iHead = matriz.findIndex((r) => (r || []).some((c) => COLUMNAS.codigo.includes(norm(c))));
  if (iHead < 0) return { filas: [], faltan: ['Código Único'] };
  const head = (matriz[iHead] || []).map(norm);
  const col = (k: keyof FilaCargaAudiencia) => head.findIndex((h) => COLUMNAS[k].includes(h));
  const idx = { codigo: col('codigo'), impactos: col('impactos'), alcance: col('alcance'), frecuencia: col('frecuencia'), nivel: col('nivel') };
  const faltan = idx.impactos < 0 && idx.alcance < 0 ? ['Impactos o Alcance'] : [];
  const filas = matriz.slice(iHead + 1)
    .filter((r) => r && r[idx.codigo] != null && String(r[idx.codigo]).trim() !== '')
    .map((r) => ({
      codigo: String(r[idx.codigo]),
      impactos: idx.impactos >= 0 ? (r[idx.impactos] as number | null) : null,
      alcance: idx.alcance >= 0 ? (r[idx.alcance] as number | null) : null,
      frecuencia: idx.frecuencia >= 0 ? (r[idx.frecuencia] as number | null) : null,
      nivel: idx.nivel >= 0 ? (r[idx.nivel] as string | null) : null,
    }));
  return { filas, faltan };
}

const ESTADO: Record<string, { txt: string; cls: string }> = {
  ok: { txt: 'Se actualiza', cls: 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-300' },
  no_encontrado: { txt: 'No encontrado', cls: 'bg-amber-500/15 text-amber-700 dark:text-amber-300' },
  invalido: { txt: 'Con error', cls: 'bg-red-500/15 text-red-600 dark:text-red-300' },
  duplicado: { txt: 'Repetido', cls: 'bg-zinc-500/15 text-zinc-600 dark:text-zinc-300' },
};

/**
 * Carga masiva de métricas de audiencia por Excel. Cruza por Código Único
 * (normalizado en el back) o por clave de ubicación; primero muestra la vista
 * previa y solo al confirmar escribe en el inventario.
 */
export function CargaAudienciaModal({ isDark, onClose }: { isDark: boolean; onClose: () => void }) {
  const qc = useQueryClient();
  const inputRef = useRef<HTMLInputElement>(null);
  const [archivo, setArchivo] = useState<string>('');
  const [filas, setFilas] = useState<FilaCargaAudiencia[]>([]);
  const [fuente, setFuente] = useState('');
  const [previa, setPrevia] = useState<ResultadoCargaAudiencia | null>(null);
  const [hecho, setHecho] = useState<ResultadoCargaAudiencia | null>(null);
  const [cargando, setCargando] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape' && !cargando) onClose(); };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [onClose, cargando]);

  const leer = async (f: File) => {
    setError(''); setPrevia(null); setHecho(null);
    try {
      const wb = XLSX.read(await f.arrayBuffer(), { type: 'array' });
      const { filas: fs, faltan } = leerFilas(wb.Sheets[wb.SheetNames[0]]);
      if (faltan.length) { setError(`Al archivo le falta la columna: ${faltan.join(', ')}.`); return; }
      if (!fs.length) { setError('El archivo no trae filas con Código Único.'); return; }
      setArchivo(f.name); setFilas(fs);
      if (!fuente) setFuente(f.name.replace(/\.[^.]+$/, ''));
      setCargando(true);
      setPrevia(await audienciaService.cargaExcel(fs, '', false));
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo leer el archivo.');
    } finally { setCargando(false); }
  };

  const aplicar = async () => {
    setCargando(true); setError('');
    try {
      const r = await audienciaService.cargaExcel(filas, fuente.trim(), true);
      setHecho(r);
      qc.invalidateQueries({ queryKey: ['dashboard'] });
      qc.invalidateQueries({ queryKey: ['inventarios'] });
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo aplicar la carga.');
    } finally { setCargando(false); }
  };

  const conteo = useMemo(() => {
    const c = { ok: 0, no_encontrado: 0, invalido: 0, duplicado: 0, caras: 0 };
    (previa?.detalle || []).forEach((d) => { c[d.estado] += 1; if (d.estado === 'ok') c.caras += d.caras.length; });
    return c;
  }, [previa]);

  const tx = isDark ? 'text-white' : 'text-gray-900';
  const sub = isDark ? 'text-zinc-400' : 'text-gray-500';
  const borde = isDark ? 'border-zinc-800' : 'border-gray-200';

  return createPortal(
    <div className="fixed inset-0 z-[9999] flex items-center justify-center bg-black/50 p-4" onClick={() => !cargando && onClose()}>
      <div role="dialog" aria-modal="true" aria-label="Cargar métricas de audiencia"
        className={`flex max-h-[90vh] w-full max-w-4xl flex-col rounded-2xl shadow-2xl ${isDark ? 'border border-zinc-800 bg-zinc-900' : 'bg-white'}`}
        onClick={(e) => e.stopPropagation()}>
        <div className={`flex items-center justify-between gap-3 border-b px-5 py-4 ${borde}`}>
          <div>
            <h2 className={`text-base font-semibold ${tx}`}>Cargar métricas de audiencia</h2>
            <p className={`text-xs ${sub}`}>Excel con Código Único (o clave de ubicación), Impactos y Alcance. Frecuencia y Nivel son opcionales.</p>
          </div>
          <button onClick={onClose} disabled={cargando} aria-label="Cerrar" className={`rounded-lg p-1.5 ${isDark ? 'text-zinc-400 hover:bg-zinc-800' : 'text-gray-500 hover:bg-gray-100'}`}>
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto p-5">
          {hecho ? (
            <div className="flex flex-col items-center gap-2 py-10 text-center">
              <CheckCircle2 className="h-10 w-10 text-emerald-500" />
              <p className={`text-base font-semibold ${tx}`}>Métricas cargadas</p>
              <p className={`text-sm ${sub}`}>{hecho.caras_actualizadas} {hecho.caras_actualizadas === 1 ? 'cara actualizada' : 'caras actualizadas'} con la fuente «{fuente.trim()}».</p>
            </div>
          ) : (
            <>
              <input ref={inputRef} type="file" accept=".xlsx,.xls,.csv" className="hidden"
                onChange={(e) => { const f = e.target.files?.[0]; if (f) void leer(f); e.target.value = ''; }} />
              <button type="button" onClick={() => inputRef.current?.click()} disabled={cargando}
                className={`flex w-full items-center justify-center gap-3 rounded-xl border-2 border-dashed px-4 py-6 text-sm transition-colors ${isDark ? 'border-zinc-700 text-zinc-300 hover:border-violet-500/60 hover:bg-violet-500/5' : 'border-gray-300 text-gray-600 hover:border-violet-400 hover:bg-violet-50'}`}>
                {archivo ? <FileSpreadsheet className="h-5 w-5 text-violet-500" /> : <Upload className="h-5 w-5 text-violet-500" />}
                {archivo ? <span><b className={tx}>{archivo}</b> · {filas.length} filas · elegir otro archivo</span> : 'Elegir archivo de Excel'}
              </button>

              {error && <p className="rounded-lg bg-red-500/10 px-3 py-2 text-sm text-red-500">{error}</p>}
              {cargando && !previa && <p className={`flex items-center gap-2 text-sm ${sub}`}><Loader2 className="h-4 w-4 animate-spin" />Cruzando con el inventario…</p>}

              {previa && (
                <>
                  <div className="flex flex-wrap gap-2 text-xs">
                    <span className={`rounded-full px-2.5 py-1 font-medium ${ESTADO.ok.cls}`}>{conteo.ok} filas · {conteo.caras} caras se actualizan</span>
                    {conteo.no_encontrado > 0 && <span className={`rounded-full px-2.5 py-1 font-medium ${ESTADO.no_encontrado.cls}`}>{conteo.no_encontrado} no encontradas</span>}
                    {conteo.invalido > 0 && <span className={`rounded-full px-2.5 py-1 font-medium ${ESTADO.invalido.cls}`}>{conteo.invalido} con error</span>}
                    {conteo.duplicado > 0 && <span className={`rounded-full px-2.5 py-1 font-medium ${ESTADO.duplicado.cls}`}>{conteo.duplicado} repetidas</span>}
                  </div>
                  <div className={`max-h-[40vh] overflow-auto rounded-xl border ${borde}`}>
                    <table className="w-full text-sm">
                      <thead className={`sticky top-0 text-xs ${isDark ? 'bg-zinc-900 text-zinc-400' : 'bg-gray-50 text-gray-500'}`}>
                        <tr>
                          <th className="px-3 py-2 text-left font-medium">Fila</th>
                          <th className="px-3 py-2 text-left font-medium">Código Único</th>
                          <th className="px-3 py-2 text-left font-medium">Estado</th>
                          <th className="px-3 py-2 text-left font-medium">Caras</th>
                          <th className="px-3 py-2 text-right font-medium">Impactos</th>
                          <th className="px-3 py-2 text-right font-medium">Alcance</th>
                          <th className="px-3 py-2 text-right font-medium">Frecuencia</th>
                        </tr>
                      </thead>
                      <tbody>
                        {previa.detalle.map((d) => (
                          <tr key={d.fila} className={`border-t ${borde}`}>
                            <td className={`px-3 py-1.5 tabular-nums ${sub}`}>{d.fila}</td>
                            <td className={`px-3 py-1.5 font-mono text-xs ${tx}`}>{d.codigo}</td>
                            <td className="px-3 py-1.5">
                              <span className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${ESTADO[d.estado].cls}`} title={d.motivo}>{ESTADO[d.estado].txt}</span>
                              {d.motivo && <span className={`ml-1.5 text-[11px] ${sub}`}>{d.motivo}</span>}
                            </td>
                            <td className={`px-3 py-1.5 text-xs ${sub}`} title={d.caras.join(', ')}>
                              {d.caras.length ? `${d.caras.length} · ${d.nivel === 'ubicacion' ? 'por ubicación' : 'por cara'}` : '—'}
                            </td>
                            <td className={`px-3 py-1.5 text-right tabular-nums ${tx}`}>
                              {d.estado === 'ok' ? fmtEntero(d.impactos) : '—'}
                              {d.estado === 'ok' && d.antes && d.antes.impactos !== d.impactos && (
                                <span className={`block text-[10px] ${sub}`}>antes {fmtEntero(d.antes.impactos)}</span>
                              )}
                            </td>
                            <td className={`px-3 py-1.5 text-right tabular-nums ${tx}`}>
                              {d.estado === 'ok' ? fmtEntero(d.alcance) : '—'}
                              {d.estado === 'ok' && d.antes && d.antes.alcance !== d.alcance && (
                                <span className={`block text-[10px] ${sub}`}>antes {fmtEntero(d.antes.alcance)}</span>
                              )}
                            </td>
                            <td className={`px-3 py-1.5 text-right tabular-nums ${sub}`}>{d.estado === 'ok' ? fmtFrecuencia(d.frecuencia) : '—'}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  <label className="block">
                    <span className={`text-xs font-medium ${sub}`}>Fuente de las métricas</span>
                    <input value={fuente} onChange={(e) => setFuente(e.target.value)} maxLength={120} placeholder="Ej. SANKOFA, diciembre 2026"
                      className={`mt-1 h-9 w-full rounded-lg border px-3 text-sm ${isDark ? 'border-zinc-700 bg-zinc-800 text-white' : 'border-gray-300 bg-white text-gray-900'} focus:outline-none focus:ring-2 focus:ring-violet-500/40`} />
                  </label>
                </>
              )}
            </>
          )}
        </div>

        <div className={`flex justify-end gap-2 border-t px-5 py-3 ${borde}`}>
          <button onClick={onClose} disabled={cargando}
            className={`rounded-lg px-4 py-2 text-sm font-medium ${isDark ? 'text-zinc-300 hover:bg-zinc-800' : 'text-gray-600 hover:bg-gray-100'}`}>
            {hecho ? 'Cerrar' : 'Cancelar'}
          </button>
          {!hecho && (
            <button onClick={aplicar} disabled={cargando || !previa || conteo.ok === 0 || !fuente.trim()}
              className="flex items-center gap-2 rounded-lg bg-violet-600 px-4 py-2 text-sm font-medium text-white hover:bg-violet-700 disabled:opacity-40">
              {cargando && previa && <Loader2 className="h-4 w-4 animate-spin" />}
              Actualizar {conteo.caras} {conteo.caras === 1 ? 'cara' : 'caras'}
            </button>
          )}
        </div>
      </div>
    </div>,
    document.body,
  );
}
