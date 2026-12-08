import React, { useState, useEffect, useMemo } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import {
  Search, Download, Trash2, FileText,
  Filter, ChevronDown, ChevronRight, X, SlidersHorizontal,
  Calendar, Clock, Plus, List, Columns3
} from 'lucide-react';
import { PieChart, Pie, Cell, ResponsiveContainer, Tooltip as RechartsTooltip, Legend } from 'recharts';

import { Header } from '../../components/layout/Header';
import { solicitudesService } from '../../services/solicitudes.service';
import { Solicitud, Catorcena } from '../../types';
import { formatCurrency, formatDate } from '../../lib/utils';
import { tablePeriodoLabel, dayMonthYear } from '../../lib/periodos';
import { PERIODOS_LIBRES } from '../../config/featureFlags';
import { CreateSolicitudModal } from './CreateSolicitudModal';
import { useQeboohStore } from '../../store/qeboohStore';
import { ViewSolicitudModal, StatusModal, AtenderModal } from './SolicitudModals';
import { useAuthStore } from '../../store/authStore';
import { useThemeStore } from '../../store/themeStore';
import { getPermissions } from '../../lib/permissions';
import { useSocketSolicitudes } from '../../hooks/useSocket';
import { HistorialFilterPopover, type HistorialFilterValues } from '../../components/HistorialFilterPopover';
import SolicitudesTableroView, {
  SOLICITUDES_COLUMNAS, SOLICITUDES_COLUMNAS_KEYS, esSolicitudIncompleta,
} from './SolicitudesTableroView';
import {
  ordenarTablero, ordenCampo, ordenEsAsc, ORDEN_RAPIDO_DEFAULT, ORDEN_RAPIDO_TABLA_DEFAULT, type OrdenRapido,
  construirOpcionesCambio, fechaUltimoCambio,
} from '../../lib/tableroVistas';
import { AUTORIZACION_LABELS, evalAutorizacionAvanzado, splitStatusSeleccion, estatusValorIncluye } from '../../lib/autorizacionFiltro';
import { MultiSelectChip } from '../../components/MultiSelectChip';
import { RefreshButton } from '../../components/RefreshButton';
import { TableroVistasControls } from '../../components/tablero/TableroVistasControls';
import { OrdenRapidoMenu } from '../../components/tablero/OrdenRapidoMenu';
import { VistasGuardadasMenu } from '../../components/tablero/VistasGuardadasMenu';
import { leerCondiciones, leerNumeroOpcional, leerObjetoStrings, leerString, leerStrings, type FiltrosDatos } from '../../lib/filtrosGuardados';
import { VistaSelector, type VistaOpcion } from '../../components/tablero/VistaSelector';
import { loadVistaFijaModulo, saveVistaFijaModulo } from '../../lib/vistaFija';
import { SolicitudAcciones, puedeCambiarStatusSolicitud } from './SolicitudAcciones';

// Vistas del modulo (selector compacto + vista fija por usuario).
type VistaSolicitudes = 'tabla' | 'tablero';
const VISTAS_SOLICITUDES: readonly VistaOpcion<VistaSolicitudes>[] = [
  { key: 'tabla', label: 'Vista Tabla', icon: List },
  { key: 'tablero', label: 'Tablero', icon: Columns3 },
];
const VISTAS_SOLICITUDES_KEYS = VISTAS_SOLICITUDES.map(v => v.key);

// Filter Chip Component with Search - same as ClientesPage
function FilterChip({
  label,
  options,
  value,
  onChange,
  onClear,
  isDark
}: {
  label: string;
  options: string[];
  value: string;
  onChange: (value: string) => void;
  onClear: () => void;
  isDark: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [searchTerm, setSearchTerm] = useState('');

  const filteredOptions = useMemo(() => {
    if (!searchTerm) return options;
    return options.filter(opt =>
      opt.toLowerCase().includes(searchTerm.toLowerCase())
    );
  }, [options, searchTerm]);

  const handleClose = () => {
    setOpen(false);
    setSearchTerm('');
  };

  return (
    <div className="relative">
      <button
        onClick={() => setOpen(!open)}
        className={`flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium transition-all duration-200 ${value
          ? isDark ? 'bg-purple-500/20 text-purple-300 border border-purple-500/40' : 'bg-purple-50 text-purple-700 border border-purple-200'
          : `${isDark ? 'bg-zinc-800/80 text-zinc-400 border border-zinc-700/50 hover:border-zinc-600' : 'bg-gray-100 text-gray-500 border border-gray-200 hover:border-gray-300'}`
          }`}
      >
        <span>{value || label}</span>
        {value ? (
          <X className={`h-3 w-3 ${isDark ? 'hover:text-white' : 'hover:text-gray-900'}`} onClick={(e) => { e.stopPropagation(); onClear(); }} />
        ) : (
          <ChevronDown className="h-3 w-3" />
        )}
      </button>

      {open && (
        <>
          <div className="fixed inset-0 z-40" onClick={handleClose} />
          <div className={`fixed inset-x-2 top-16 bottom-16 mt-0 w-auto max-w-none max-h-[calc(100dvh-5rem)] overflow-y-auto overscroll-contain lg:absolute lg:inset-auto lg:top-full lg:left-0 lg:right-auto lg:bottom-auto lg:mt-1.5 lg:w-64 lg:max-w-[calc(100vw-2rem)] lg:max-h-none lg:overflow-hidden z-50 rounded-xl border ${isDark ? 'border-purple-500/20' : 'border-purple-200'} ${isDark ? 'bg-zinc-900' : 'bg-white'} backdrop-blur-xl shadow-2xl`}>
            <div className={`p-2 border-b ${isDark ? 'border-zinc-800' : 'border-gray-200'}`}>
              <input
                type="text"
                placeholder={`Buscar ${label.toLowerCase()}...`}
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                className={`w-full px-3 py-1.5 text-xs ${isDark ? 'bg-zinc-800 border-zinc-700 text-white placeholder:text-zinc-500' : 'bg-gray-100 border-gray-200 text-gray-900 placeholder:text-gray-400'} border rounded-lg focus:outline-none focus:ring-1 focus:ring-purple-500/50 focus:border-purple-500/50`}
                autoFocus
                onClick={(e) => e.stopPropagation()}
              />
            </div>
            <div className="max-h-52 overflow-auto">
              {filteredOptions.length === 0 ? (
                <div className={`px-3 py-3 text-xs ${isDark ? 'text-zinc-500' : 'text-gray-400'} text-center`}>
                  {options.length === 0 ? 'Sin opciones' : 'No se encontraron resultados'}
                </div>
              ) : (
                filteredOptions.map((option) => (
                  <button
                    key={option}
                    onClick={() => { onChange(option); handleClose(); }}
                    className={`w-full px-3 py-2 text-left text-xs transition-colors ${value === option
                      ? isDark ? 'bg-purple-500/20 text-purple-300' : 'bg-purple-50 text-purple-700'
                      : `${isDark ? 'text-zinc-400 hover:bg-zinc-800 hover:text-white' : 'text-gray-500 hover:bg-gray-100 hover:text-gray-900'}`
                      }`}
                  >
                    {option}
                  </button>
                ))
              )}
            </div>
            <div className={`px-3 py-1.5 border-t ${isDark ? 'border-zinc-800 text-zinc-500' : 'border-gray-200 text-gray-400'} text-[10px]`}>
              {filteredOptions.length} de {options.length} opciones
            </div>
          </div>
        </>
      )}
    </div>
  );
}

// Advanced Filter Types and Config
type FilterOperator = '=' | '!=' | 'contains' | 'not_contains' | '>' | '<' | '>=' | '<=';

interface AdvancedFilterCondition {
  id: string;
  field: string;
  operator: FilterOperator;
  value: string;
  connector: 'Y' | 'O';
}

interface FilterFieldConfig {
  field: string;
  label: string;
  type: 'string' | 'number';
}

const SOLICITUD_FILTER_FIELDS: FilterFieldConfig[] = [
  { field: 'id', label: 'ID', type: 'number' },
  { field: 'razon_social', label: 'Cliente', type: 'string' },
  { field: 'cuic', label: 'ID Cliente', type: 'string' },
  { field: 'nombre_campania', label: 'Campaña', type: 'string' },
  { field: 'marca_nombre', label: 'Marca', type: 'string' },
  { field: 'formatos', label: 'Formato', type: 'string' },
  { field: 'presupuesto', label: 'Presupuesto', type: 'number' },
  { field: 'asignado', label: 'Asignado', type: 'string' },
  { field: 'status', label: 'Status', type: 'string' },
];

const FILTER_OPERATORS: { value: FilterOperator; label: string; forTypes: ('string' | 'number')[] }[] = [
  { value: '=', label: 'Igual a', forTypes: ['string', 'number'] },
  { value: '!=', label: 'Diferente de', forTypes: ['string', 'number'] },
  { value: 'contains', label: 'Contiene', forTypes: ['string'] },
  { value: 'not_contains', label: 'No contiene', forTypes: ['string'] },
  { value: '>', label: 'Mayor que', forTypes: ['number'] },
  { value: '<', label: 'Menor que', forTypes: ['number'] },
  { value: '>=', label: 'Mayor o igual', forTypes: ['number'] },
  { value: '<=', label: 'Menor o igual', forTypes: ['number'] },
];

// Function to evaluate a single filter condition
function evalCondition<T>(item: T, filter: AdvancedFilterCondition): boolean {
  const fieldValue = (item as Record<string, unknown>)[filter.field];
  const filterValue = filter.value;
  if (!filterValue) return true;
  // Status = autorización de circuitos ('Aut. Pend. DG', ...): se evalúa
  // contra el resumen por fila que manda el back (acotado al periodo filtrado).
  if (filter.field === 'status') {
    const aut = evalAutorizacionAvanzado((item as Solicitud).autorizacion_resumen, filter.operator, filterValue);
    if (aut !== null) return aut;
  }
  if (fieldValue === null || fieldValue === undefined) {
    return filter.operator === '!=' || filter.operator === 'not_contains';
  }
  const strValue = String(fieldValue).toLowerCase();
  const strFilterValue = filterValue.toLowerCase();
  switch (filter.operator) {
    case '=': return strValue === strFilterValue;
    case '!=': return strValue !== strFilterValue;
    case 'contains': return strValue.includes(strFilterValue);
    case 'not_contains': return !strValue.includes(strFilterValue);
    case '>': return Number(fieldValue) > Number(filterValue);
    case '<': return Number(fieldValue) < Number(filterValue);
    case '>=': return Number(fieldValue) >= Number(filterValue);
    case '<=': return Number(fieldValue) <= Number(filterValue);
    default: return true;
  }
}

// Function to apply advanced filters with per-row connectors (Y/O)
function applyAdvancedFilters<T>(data: T[], filters: AdvancedFilterCondition[]): T[] {
  if (filters.length === 0) return data;
  return data.filter(item => {
    let result = evalCondition(item, filters[0]);
    for (let i = 1; i < filters.length; i++) {
      const val = evalCondition(item, filters[i]);
      if (filters[i].connector === 'O') result = result || val;
      else result = result && val;
    }
    return result;
  });
}

// Period Filter Popover Component
function PeriodFilterPopover({
  catorcenasData,
  yearInicio,
  yearFin,
  catorcenaInicio,
  catorcenaFin,
  onApply,
  onClear,
  isDark
}: {
  catorcenasData: { years: number[]; data: Catorcena[] } | undefined;
  yearInicio: number | undefined;
  yearFin: number | undefined;
  catorcenaInicio: number | undefined;
  catorcenaFin: number | undefined;
  onApply: (yearInicio: number, yearFin: number, catorcenaInicio?: number, catorcenaFin?: number) => void;
  onClear: () => void;
  isDark: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [tempYearInicio, setTempYearInicio] = useState<number | undefined>(yearInicio);
  const [tempYearFin, setTempYearFin] = useState<number | undefined>(yearFin);
  const [tempCatorcenaInicio, setTempCatorcenaInicio] = useState<number | undefined>(catorcenaInicio);
  const [tempCatorcenaFin, setTempCatorcenaFin] = useState<number | undefined>(catorcenaFin);

  // Sync temp state when props change
  useEffect(() => {
    setTempYearInicio(yearInicio);
    setTempYearFin(yearFin);
    setTempCatorcenaInicio(catorcenaInicio);
    setTempCatorcenaFin(catorcenaFin);
  }, [yearInicio, yearFin, catorcenaInicio, catorcenaFin]);

  const years = catorcenasData?.years || [];

  const yearInicioOptions = useMemo(() => {
    if (tempYearFin) {
      return years.filter(y => y <= tempYearFin);
    }
    return years;
  }, [years, tempYearFin]);

  const yearFinOptions = useMemo(() => {
    if (tempYearInicio) {
      return years.filter(y => y >= tempYearInicio);
    }
    return years;
  }, [years, tempYearInicio]);

  const catorcenasInicioOptions = useMemo(() => {
    if (!catorcenasData?.data || !tempYearInicio) return [];
    const catorcenas = catorcenasData.data.filter(c => c.a_o === tempYearInicio);
    if (tempYearInicio === tempYearFin && tempCatorcenaFin) {
      return catorcenas.filter(c => c.numero_catorcena <= tempCatorcenaFin);
    }
    return catorcenas;
  }, [catorcenasData, tempYearInicio, tempYearFin, tempCatorcenaFin]);

  const catorcenasFinOptions = useMemo(() => {
    if (!catorcenasData?.data || !tempYearFin) return [];
    const catorcenas = catorcenasData.data.filter(c => c.a_o === tempYearFin);
    if (tempYearInicio === tempYearFin && tempCatorcenaInicio) {
      return catorcenas.filter(c => c.numero_catorcena >= tempCatorcenaInicio);
    }
    return catorcenas;
  }, [catorcenasData, tempYearFin, tempYearInicio, tempCatorcenaInicio]);

  const isActive = yearInicio !== undefined && yearFin !== undefined && catorcenaInicio !== undefined && catorcenaFin !== undefined;
  const canApply = tempYearInicio !== undefined && tempYearFin !== undefined && tempCatorcenaInicio !== undefined && tempCatorcenaFin !== undefined;

  const handleApply = () => {
    if (canApply) {
      onApply(tempYearInicio!, tempYearFin!, tempCatorcenaInicio, tempCatorcenaFin);
      setOpen(false);
    }
  };

  const handleClear = () => {
    setTempYearInicio(undefined);
    setTempYearFin(undefined);
    setTempCatorcenaInicio(undefined);
    setTempCatorcenaFin(undefined);
    onClear();
    setOpen(false);
  };

  const getDisplayText = () => {
    if (!isActive) return 'Periodo';
    let text = `${yearInicio}`;
    if (catorcenaInicio) text += `/C${catorcenaInicio}`;
    text += ` - ${yearFin}`;
    if (catorcenaFin) text += `/C${catorcenaFin}`;
    return text;
  };

  return (
    <div className="relative">
      <button
        onClick={() => setOpen(!open)}
        className={`flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium transition-all duration-200 ${isActive
          ? isDark ? 'bg-purple-500/20 text-purple-300 border border-purple-500/40' : 'bg-purple-50 text-purple-700 border border-purple-200'
          : `${isDark ? 'bg-zinc-800/80 text-zinc-400 border border-zinc-700/50 hover:border-zinc-600' : 'bg-gray-100 text-gray-500 border border-gray-200 hover:border-gray-300'}`
          }`}
      >
        <Calendar className="h-3 w-3" />
        <span>{getDisplayText()}</span>
        {isActive ? (
          <X className={`h-3 w-3 ${isDark ? 'hover:text-white' : 'hover:text-gray-900'}`} onClick={(e) => { e.stopPropagation(); handleClear(); }} />
        ) : (
          <ChevronDown className="h-3 w-3" />
        )}
      </button>

      {open && (
        <>
          <div className="fixed inset-0 z-40" onClick={() => setOpen(false)} />
          <div className={`fixed inset-x-2 top-16 bottom-16 mt-0 w-auto max-w-none max-h-[calc(100dvh-5rem)] overflow-y-auto overscroll-contain lg:absolute lg:inset-auto lg:top-full lg:left-0 lg:right-auto lg:bottom-auto lg:mt-1.5 lg:w-80 lg:max-w-[calc(100vw-2rem)] lg:max-h-none lg:overflow-hidden z-50 rounded-xl border ${isDark ? 'border-purple-500/20' : 'border-purple-200'} ${isDark ? 'bg-zinc-900' : 'bg-white'} backdrop-blur-xl shadow-2xl`}>
            <div className={`p-3 border-b ${isDark ? 'border-zinc-800' : 'border-gray-200'}`}>
              <h3 className={`text-sm font-semibold ${isDark ? 'text-white' : 'text-gray-900'} flex items-center gap-2`}>
                <Calendar className={`h-4 w-4 ${isDark ? 'text-purple-400' : 'text-purple-600'}`} />
                Filtro de Periodo
              </h3>
              <p className={`text-[10px] ${isDark ? 'text-zinc-500' : 'text-gray-400'} mt-1`}>Selecciona año inicio y fin (obligatorios)</p>
            </div>

            <div className="p-3 space-y-3">
              {/* Año Inicio y Catorcena Inicio */}
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className={`text-[10px] ${isDark ? 'text-zinc-500' : 'text-gray-400'} mb-1 block`}>Año Inicio *</label>
                  <select
                    value={tempYearInicio || ''}
                    onChange={(e) => {
                      const val = e.target.value ? parseInt(e.target.value) : undefined;
                      setTempYearInicio(val);
                      setTempCatorcenaInicio(undefined);
                      if (val && tempYearFin && val > tempYearFin) {
                        setTempYearFin(undefined);
                        setTempCatorcenaFin(undefined);
                      }
                    }}
                    className={`w-full px-2 py-1.5 text-xs ${isDark ? 'bg-zinc-800 border-zinc-700 text-white' : 'bg-gray-100 border-gray-200 text-gray-900'} border rounded-lg focus:outline-none focus:ring-1 focus:ring-purple-500/50`}
                  >
                    <option value="">Seleccionar</option>
                    {yearInicioOptions.map(y => (
                      <option key={y} value={y}>{y}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className={`text-[10px] ${isDark ? 'text-zinc-500' : 'text-gray-400'} mb-1 block`}>Cat. Inicio</label>
                  <select
                    value={tempCatorcenaInicio || ''}
                    onChange={(e) => {
                      const val = e.target.value ? parseInt(e.target.value) : undefined;
                      setTempCatorcenaInicio(val);
                      if (val && tempYearInicio === tempYearFin && tempCatorcenaFin && val > tempCatorcenaFin) {
                        setTempCatorcenaFin(undefined);
                      }
                    }}
                    disabled={!tempYearInicio}
                    className={`w-full px-2 py-1.5 text-xs ${isDark ? 'bg-zinc-800 border-zinc-700 text-white' : 'bg-gray-100 border-gray-200 text-gray-900'} border rounded-lg focus:outline-none focus:ring-1 focus:ring-purple-500/50 disabled:opacity-50`}
                  >
                    <option value="">Todas</option>
                    {catorcenasInicioOptions.map(c => (
                      <option key={c.id} value={c.numero_catorcena}>Cat. {c.numero_catorcena}</option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Año Fin y Catorcena Fin */}
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className={`text-[10px] ${isDark ? 'text-zinc-500' : 'text-gray-400'} mb-1 block`}>Año Fin *</label>
                  <select
                    value={tempYearFin || ''}
                    onChange={(e) => {
                      const val = e.target.value ? parseInt(e.target.value) : undefined;
                      setTempYearFin(val);
                      setTempCatorcenaFin(undefined);
                      if (val && tempYearInicio && val < tempYearInicio) {
                        setTempYearInicio(undefined);
                        setTempCatorcenaInicio(undefined);
                      }
                    }}
                    className={`w-full px-2 py-1.5 text-xs ${isDark ? 'bg-zinc-800 border-zinc-700 text-white' : 'bg-gray-100 border-gray-200 text-gray-900'} border rounded-lg focus:outline-none focus:ring-1 focus:ring-purple-500/50`}
                  >
                    <option value="">Seleccionar</option>
                    {yearFinOptions.map(y => (
                      <option key={y} value={y}>{y}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className={`text-[10px] ${isDark ? 'text-zinc-500' : 'text-gray-400'} mb-1 block`}>Cat. Fin</label>
                  <select
                    value={tempCatorcenaFin || ''}
                    onChange={(e) => {
                      const val = e.target.value ? parseInt(e.target.value) : undefined;
                      setTempCatorcenaFin(val);
                      if (val && tempYearInicio === tempYearFin && tempCatorcenaInicio && val < tempCatorcenaInicio) {
                        setTempCatorcenaInicio(undefined);
                      }
                    }}
                    disabled={!tempYearFin}
                    className={`w-full px-2 py-1.5 text-xs ${isDark ? 'bg-zinc-800 border-zinc-700 text-white' : 'bg-gray-100 border-gray-200 text-gray-900'} border rounded-lg focus:outline-none focus:ring-1 focus:ring-purple-500/50 disabled:opacity-50`}
                  >
                    <option value="">Todas</option>
                    {catorcenasFinOptions.map(c => (
                      <option key={c.id} value={c.numero_catorcena}>Cat. {c.numero_catorcena}</option>
                    ))}
                  </select>
                </div>
              </div>
            </div>

            <div className={`p-3 border-t ${isDark ? 'border-zinc-800' : 'border-gray-200'} flex items-center justify-between gap-2`}>
              <button
                onClick={handleClear}
                className={`px-3 py-1.5 text-xs ${isDark ? 'text-zinc-400 hover:text-white' : 'text-gray-500 hover:text-gray-900'} transition-colors`}
              >
                Limpiar
              </button>
              <button
                onClick={handleApply}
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

// Group Header for table
function GroupHeader({
  groupName,
  count,
  expanded,
  onToggle,
  isDark
}: {
  groupName: string;
  count: number;
  expanded: boolean;
  onToggle: () => void;
  isDark: boolean;
}) {
  return (
    <tr
      onClick={onToggle}
      className={`${isDark ? 'bg-purple-500/10 border-b border-purple-500/20 hover:bg-purple-500/20' : 'bg-purple-50 border-b border-purple-200 hover:bg-purple-100'} cursor-pointer transition-colors`}
    >
      <td colSpan={9} className="px-4 py-3">
        <div className="flex items-center gap-2">
          {expanded ? (
            <ChevronDown className={`h-4 w-4 ${isDark ? 'text-purple-400' : 'text-purple-600'}`} />
          ) : (
            <ChevronRight className={`h-4 w-4 ${isDark ? 'text-purple-400' : 'text-purple-600'}`} />
          )}
          <span className={`font-semibold ${isDark ? 'text-white' : 'text-gray-900'}`}>{groupName || 'Sin asignar'}</span>
          <span className={`px-2 py-0.5 rounded-full text-xs ${isDark ? 'bg-purple-500/20 text-purple-300' : 'bg-purple-100 text-purple-700'}`}>
            {count} solicitudes
          </span>
        </div>
      </td>
    </tr>
  );
}

// Status badge colors — two static maps, picked at render time based on theme.
// Dark-mode toggle keeps working: the component re-renders when `isDark` changes
// and `getStatusColor` selects the other map; no behavior change vs. the previous
// inline-object version.
type StatusColor = { bg: string; text: string; border: string };

const STATUS_COLORS_DARK: Record<string, StatusColor> = {
  'Pendiente': { bg: 'bg-amber-500/20', text: 'text-amber-300', border: 'border-amber-500/30' },
  'Aprobada': { bg: 'bg-emerald-500/20', text: 'text-emerald-300', border: 'border-emerald-500/30' },
  'Rechazada': { bg: 'bg-red-500/20', text: 'text-red-300', border: 'border-red-500/30' },
  'Atendida': { bg: 'bg-cyan-500/20', text: 'text-cyan-300', border: 'border-cyan-500/30' },
  'En Proceso': { bg: 'bg-blue-500/20', text: 'text-blue-300', border: 'border-blue-500/30' },
  'Cancelada': { bg: 'bg-zinc-500/20', text: 'text-zinc-300', border: 'border-zinc-500/30' },
};

const STATUS_COLORS_LIGHT: Record<string, StatusColor> = {
  'Pendiente': { bg: 'bg-amber-50', text: 'text-amber-700', border: 'border-amber-500/30' },
  'Aprobada': { bg: 'bg-emerald-50', text: 'text-emerald-700', border: 'border-emerald-500/30' },
  'Rechazada': { bg: 'bg-red-50', text: 'text-red-700', border: 'border-red-500/30' },
  'Atendida': { bg: 'bg-cyan-50', text: 'text-cyan-700', border: 'border-cyan-500/30' },
  'En Proceso': { bg: 'bg-blue-50', text: 'text-blue-700', border: 'border-blue-500/30' },
  'Cancelada': { bg: 'bg-gray-50', text: 'text-gray-700', border: 'border-gray-300' },
};

const DEFAULT_STATUS_COLOR_DARK: StatusColor = { bg: 'bg-violet-500/20', text: 'text-violet-300', border: 'border-violet-500/30' };
const DEFAULT_STATUS_COLOR_LIGHT: StatusColor = { bg: 'bg-violet-50', text: 'text-violet-700', border: 'border-violet-500/30' };

const getStatusColor = (status: string, isDark: boolean): StatusColor => {
  const map = isDark ? STATUS_COLORS_DARK : STATUS_COLORS_LIGHT;
  return map[status] || (isDark ? DEFAULT_STATUS_COLOR_DARK : DEFAULT_STATUS_COLOR_LIGHT);
};

// Estatus reales de una solicitud (NO incluye 'Cancelada', que es estatus de
// campaña). Se usan como opciones fijas del filtro simple de Status.
const SOLICITUD_STATUSES = ['Pendiente', 'Aprobada', 'Rechazada', 'Ajustar', 'Atendida'];

// Chart colors for dynamic status
const CHART_COLORS = [
  '#8b5cf6', // violet-500
  '#d946ef', // fuchsia-500
  '#ec4899', // pink-500
  '#f43f5e', // rose-500
  '#f59e0b', // amber-500
  '#10b981', // emerald-500
  '#06b6d4', // cyan-500
  '#3b82f6', // blue-500
];

// Row component — extracted + memoized so re-renders of the parent
// (typing in search, opening filters, theme changes affecting only the header,
// etc.) don't force every row to reconcile.
interface SolicitudRowProps {
  item: Solicitud;
  index: number;
  isDark: boolean;
  canEditPerm: boolean;
  canAtenderPerm: boolean;
  canDeletePerm: boolean;
  canChangeEstadoPerm: boolean;
  onView: (item: Solicitud) => void;
  onEdit: (item: Solicitud) => void;
  onAtender: (item: Solicitud) => void;
  onStatus: (item: Solicitud) => void;
  onDelete: (id: number) => void;
}

const SolicitudRow = React.memo(function SolicitudRow({
  item,
  index,
  isDark,
  canEditPerm,
  canAtenderPerm,
  canDeletePerm,
  canChangeEstadoPerm,
  onView,
  onEdit,
  onAtender,
  onStatus,
  onDelete,
}: SolicitudRowProps) {
  const statusColor = getStatusColor(item.status, isDark);
  // El badge de estatus de la fila usa la misma regla que SolicitudAcciones.
  const canChangeStatus = puedeCambiarStatusSolicitud(item);


  return (
    <tr key={`sol-${item.id}-${index}`} className={`border-b ${isDark ? 'border-zinc-800/50 hover:bg-zinc-800/30' : 'border-gray-200 hover:bg-gray-50'} transition-colors`}>
      <td className="px-4 py-3">
        <span className={`font-mono text-xs px-2 py-1 rounded-md ${isDark ? 'bg-purple-500/10 text-purple-300' : 'bg-purple-50 text-purple-700'}`}>#{(item as any).campania_id || item.id}</span>
      </td>
      <td className="px-4 py-3">
        <span className={`${isDark ? 'text-zinc-400' : 'text-gray-500'} text-sm`}>{formatDate(item.fecha)}</span>
      </td>
      <td className="px-4 py-3">
        <div>
          <div className="flex items-center gap-1.5">
            <span className={`font-semibold ${isDark ? 'text-white' : 'text-gray-900'}`}>{item.razon_social || '-'}</span>
          </div>
          {item.cuic && (
            <div className={`text-xs ${isDark ? 'text-zinc-500' : 'text-gray-400'}`}>ID Cliente: {item.cuic}</div>
          )}
        </div>
      </td>
      <td className="px-4 py-3">
        <span className={`max-w-[200px] truncate block ${isDark ? 'text-white' : 'text-gray-900'} text-sm`} title={item.nombre_campania || '-'}>{item.nombre_campania || '-'}</span>
      </td>
      <td className="px-4 py-3">
        <span className={`${isDark ? 'text-fuchsia-300' : 'text-fuchsia-600'} text-xs`}>{item.marca_nombre || '-'}</span>
      </td>
      <td className="px-4 py-3">
        <span className={`font-medium ${isDark ? 'text-emerald-400' : 'text-emerald-600'}`}>{formatCurrency(item.presupuesto)}</span>
      </td>
      {/* Tipo de periodo (Mensual / Catorcena). Oculto en el demo sin
          catorcenas (PERIODOS_LIBRES): todo es por fechas libres. */}
      {!PERIODOS_LIBRES && (
        <td className="px-4 py-3">
          {(item as any).tipo_periodo ? (
            <span className={`px-2 py-0.5 rounded-full text-[10px] font-medium ${
              (item as any).tipo_periodo === 'mensual'
                ? (isDark ? 'bg-blue-500/20 text-blue-300' : 'bg-blue-50 text-blue-700') + ' border border-blue-500/30'
                : (isDark ? 'bg-amber-500/20 text-amber-300' : 'bg-amber-50 text-amber-700') + ' border border-amber-500/30'
            }`}>
              {(item as any).tipo_periodo === 'mensual' ? 'Mensual' : 'Catorcena'}
            </span>
          ) : <span className={`${isDark ? 'text-zinc-600' : 'text-gray-400'} text-xs`}>-</span>}
        </td>
      )}
      <td className="px-4 py-3">
        {(() => {
          const tp = (item as any).tipo_periodo;
          // PERIODOS_LIBRES: fecha exacta del periodo ("15 Abr 2026"), sin catorcena.
          const label = PERIODOS_LIBRES
            ? (dayMonthYear((item as any).periodo_fecha_inicio) || '-')
            : tablePeriodoLabel(tp, (item as any).periodo_fecha_inicio, (item as any).catorcena_inicio, (item as any).anio_inicio);
          if (label === '-') return <span className={`${isDark ? 'text-zinc-600' : 'text-gray-400'} text-xs`}>-</span>;
          return <span className={`${isDark ? 'text-zinc-300' : 'text-gray-700'} text-xs`}>{label}</span>;
        })()}
      </td>
      <td className="px-4 py-3">
        {(() => {
          const tp = (item as any).tipo_periodo;
          const label = PERIODOS_LIBRES
            ? (dayMonthYear((item as any).periodo_fecha_fin) || '-')
            : tablePeriodoLabel(tp, (item as any).periodo_fecha_fin, (item as any).catorcena_fin, (item as any).anio_fin);
          if (label === '-') return <span className={`${isDark ? 'text-zinc-600' : 'text-gray-400'} text-xs`}>-</span>;
          return <span className={`${isDark ? 'text-zinc-300' : 'text-gray-700'} text-xs`}>{label}</span>;
        })()}
      </td>
      <td className="px-4 py-3 max-w-[160px]">
        <span
          className={`${isDark ? 'text-zinc-300' : 'text-gray-700'} text-xs leading-relaxed`}
          style={{ display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden' }}
          title={item.asignado || ''}
        >
          {item.asignado || '-'}
        </span>
      </td>
      <td className="px-4 py-3">
        <button
          onClick={(e) => { e.stopPropagation(); if (canChangeStatus) onStatus(item); }}
          disabled={!canChangeStatus}
          className={`px-2 py-0.5 rounded-full text-[10px] ${statusColor.bg} ${statusColor.text} border ${statusColor.border} ${canChangeStatus ? 'hover:opacity-80 cursor-pointer' : 'opacity-60 cursor-not-allowed'} transition-opacity`}
        >
          {item.status}
        </button>
      </td>
      <td className="px-4 py-3">
        <SolicitudAcciones
          item={item}
          isDark={isDark}
          canEditPerm={canEditPerm}
          canAtenderPerm={canAtenderPerm}
          canDeletePerm={canDeletePerm}
          canChangeEstadoPerm={canChangeEstadoPerm}
          onView={onView}
          onEdit={onEdit}
          onAtender={onAtender}
          onStatus={onStatus}
          onDelete={onDelete}
        />
      </td>
    </tr>
  );
});

export function SolicitudesPage() {
  const queryClient = useQueryClient();
  const [searchParams, setSearchParams] = useSearchParams();
  const user = useAuthStore((state) => state.user);
  const permissions = getPermissions(user?.rol);
  const isDark = useThemeStore((s) => s.theme) === 'dark';

  // WebSocket para actualizaciones en tiempo real
  useSocketSolicitudes();

  const [searchTags, setSearchTags] = useState<string[]>([]);
  const [searchInput, setSearchInput] = useState('');
  const [debouncedSearchTags, setDebouncedSearchTags] = useState<string[]>([]);
  const [debouncedSearchInput, setDebouncedSearchInput] = useState('');
  // Filtro Status (multiselect): estatus de solicitud + autorización de circuitos.
  const [statusSel, setStatusSel] = useState<string[]>([]);
  const [yearInicio, setYearInicio] = useState<number | undefined>(undefined);
  const [yearFin, setYearFin] = useState<number | undefined>(undefined);
  const [catorcenaInicio, setCatorcenaInicio] = useState<number | undefined>(undefined);
  const [catorcenaFin, setCatorcenaFin] = useState<number | undefined>(undefined);
  const [historialFilter, setHistorialFilter] = useState<HistorialFilterValues>({});
  const [tipoPeriodo, setTipoPeriodo] = useState('');
  // Vista fija del modulo (por usuario, localStorage): con cual de las dos
  // vistas abre Solicitudes. null = default ('tabla').
  const [vistaFija, setVistaFija] = useState<VistaSolicitudes | null>(
    () => loadVistaFijaModulo('solicitudes', user?.id, VISTAS_SOLICITUDES_KEYS),
  );
  const [activeView, setActiveView] = useState<VistaSolicitudes>(() => vistaFija ?? 'tabla');
  // Vista Tablero: columnas visibles, orden rápido y filtro de incompletos.
  // El orden y el filtro aplican también a la Vista Tabla; por eso viven aquí.
  // El orden rápido sustituye al chip "Orden: asc/desc": la dirección del
  // ORDER BY del backend sale de aquí (ver backendSortOrder).
  const [tableroColumnas, setTableroColumnas] = useState<string[]>(SOLICITUDES_COLUMNAS_KEYS);
  // Si el modulo abre directo en el tablero (vista fija), arranca con el orden
  // fijo del tablero; si no, con el de la tabla.
  const [ordenRapido, setOrdenRapido] = useState<OrdenRapido>(
    () => (activeView === 'tablero' ? ORDEN_RAPIDO_DEFAULT : ORDEN_RAPIDO_TABLA_DEFAULT),
  );
  // Qué cambios cuentan para "Último cambio" (null = todos). Ver fechaUltimoCambio.
  const [cambiosSeleccion, setCambiosSeleccion] = useState<string[] | null>(null);
  const [soloIncompletos, setSoloIncompletos] = useState(false);
  const [groupBy, setGroupBy] = useState('');
  const [showFilters, setShowFilters] = useState(false);
  const [advancedFilters, setAdvancedFilters] = useState<AdvancedFilterCondition[]>([]);
  const [showAdvancedFilters, setShowAdvancedFilters] = useState(false);
  const [comboboxOpen, setComboboxOpen] = useState<string | null>(null);
  const [expandedGroups, setExpandedGroups] = useState<Set<string>>(new Set());
  const [page, setPage] = useState(1);
  const [deleteId, setDeleteId] = useState<number | null>(null);
  const [showCreateModal, setShowCreateModal] = useState(false);
  // QEBooh pidió abrir "Nueva Cotización" con un borrador prellenado (ya escrito en
  // localStorage; el formulario lo restaura al montarse). Se consume para que no
  // se reabra al volver a esta página.
  const solicitudPendienteQEBooh = useQeboohStore((s) => s.solicitudPendiente);
  const consumirSolicitudQEBooh = useQeboohStore((s) => s.consumirNuevaSolicitud);
  useEffect(() => {
    if (!solicitudPendienteQEBooh) return;
    consumirSolicitudQEBooh();
    // Sincroniza con una orden externa (el chat), una sola vez: el flag se consume
    // en la misma corrida, así que no hay renders en cascada.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setShowCreateModal(true);
  }, [solicitudPendienteQEBooh, consumirSolicitudQEBooh]);
  const [viewSolicitudId, setViewSolicitudId] = useState<number | null>(null);
  const [editSolicitud, setEditSolicitud] = useState<Solicitud | null>(null);

  const [statusSolicitud, setStatusSolicitud] = useState<Solicitud | null>(null);

  // Handle URL params: viewId opens view modal, commentsId opens comments modal, editId opens edit modal
  useEffect(() => {
    const viewIdParam = searchParams.get('viewId');
    const commentsIdParam = searchParams.get('commentsId');
    const editIdParam = searchParams.get('editId');
    const searchParam = searchParams.get('search');

    if (editIdParam) {
      const id = parseInt(editIdParam, 10);
      if (!isNaN(id)) {
        solicitudesService.getById(id).then((solicitud) => {
          setEditSolicitud(solicitud);
          setSearchParams({}, { replace: true });
        }).catch((err) => {
          console.error(err);
          setSearchParams({}, { replace: true });
        });
      } else {
        setSearchParams({}, { replace: true });
      }
    } else if (viewIdParam) {
      const id = parseInt(viewIdParam, 10);
      if (!isNaN(id)) {
        setViewSolicitudId(id);
      }
      setSearchParams({}, { replace: true });
    } else if (commentsIdParam) {
      const id = parseInt(commentsIdParam, 10);
      if (!isNaN(id)) {
        // Fetch solicitud and open comments modal
        solicitudesService.getById(id).then((solicitud) => {
          setStatusSolicitud(solicitud);
        }).catch(console.error);
      }
      setSearchParams({}, { replace: true });
    } else if (searchParam) {
      setSearchTags([searchParam]);
      setSearchParams({}, { replace: true });
    }
  }, [searchParams, setSearchParams]);
  const [atenderSolicitud, setAtenderSolicitud] = useState<Solicitud | null>(null);
  const limit = 20;

  // Add search tag on Enter/Tab
  const addSearchTag = (value: string) => {
    const trimmed = value.trim();
    if (trimmed && !searchTags.includes(trimmed)) {
      setSearchTags(prev => [...prev, trimmed]);
    }
    setSearchInput('');
  };

  const removeSearchTag = (tag: string) => {
    setSearchTags(prev => prev.filter(t => t !== tag));
  };

  // Debounce conjunto de search tags + input.
  // Un solo timer en lugar de dos efectos paralelos evita renders dobles
  // cuando ambos cambian a la vez.
  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearchTags(searchTags);
      setDebouncedSearchInput(searchInput);
      setPage(1);
    }, 500);
    return () => clearTimeout(timer);
  }, [searchTags, searchInput]);

  // Fetch catorcenas for filter (get all years).
  // Catorcenas son datos casi estáticos — un staleTime alto evita refetches
  // al regresar a la página o al re-montar el componente.
  const { data: catorcenasData } = useQuery({
    queryKey: ['catorcenas'],
    queryFn: () => solicitudesService.getCatorcenas(),
    staleTime: 1000 * 60 * 30, // 30 min
    gcTime: 1000 * 60 * 60,    // 1 h
    // Demo sin catorcenas: el filtro de periodo por catorcena está oculto.
    enabled: !PERIODOS_LIBRES,
  });

  // Combine debounced tags + debounced input into all active search terms
  const allSearchTerms = useMemo(() => {
    const terms = [...debouncedSearchTags];
    if (debouncedSearchInput.trim()) terms.push(debouncedSearchInput.trim());
    return terms;
  }, [debouncedSearchTags, debouncedSearchInput]);

  // Server-side search: TODOS los tags viajan al backend, unidos por '|'.
  // El backend separa por '|' (no espacios) y trata cada uno como UNA frase
  // con LIKE (incluyendo nombre_campania via JOIN a cotización). Esto evita
  // que palabras cortas ("y", "de") matcheen casi todos los registros y
  // mantiene paginación correcta.
  const searchForBackend = allSearchTerms.length > 0 ? allSearchTerms.join('|') : undefined;

  // El listado oculta 'Rechazada' por default. PERO si el usuario agrega un
  // filtro avanzado sobre el campo 'status' (p.ej. status = Rechazada), dejamos
  // que ese filtro controle el estatus: pedimos al backend TODO (sin excluir
  // rechazadas) y el filtro cliente-side se encarga de acotar. Así se pueden
  // ver las rechazadas a voluntad sin perder el default de ocultarlas.
  const statusInAdvanced = useMemo(
    () => advancedFilters.some(f => f.field === 'status' && f.value.trim() !== ''),
    [advancedFilters]
  );
  // El filtro SIMPLE de status también puede pedir 'Rechazada'. Si lo hace, no
  // debemos excluirlas: de lo contrario el backend ignora el filtro y devuelve
  // "todo MENOS rechazadas", así que el chip de Rechazada no mostraba nada.
  const excludeRechazadas = !statusInAdvanced && !statusSel.includes('Rechazada');

  // Fetch ALL data sólo cuando hay groupBy o filtros avanzados (esos siguen
  // siendo cliente-side). Search ya va al backend con paginación normal.
  // Default de orden según la vista (ver ORDEN_RAPIDO_TABLA_DEFAULT).
  const ordenDefaultVista = activeView === 'tablero' ? ORDEN_RAPIDO_DEFAULT : ORDEN_RAPIDO_TABLA_DEFAULT;
  // A diferencia de Propuestas/Campañas, aquí el backend sí acepta
  // sortBy/sortOrder, así que 'Fecha de creación' y 'Presupuesto' viajan como
  // columna + dirección del ORDER BY y siguen paginando barato. Solo 'Último
  // cambio' ordena en cliente (updated_at + historial) y necesita el universo
  // completo; para ese caso el backend recibe el default (fecha desc).
  const campoOrden = ordenCampo(ordenRapido);
  const backendSortBy = campoOrden === 'presupuesto' ? 'presupuesto' : 'fecha';
  const backendSortOrder: 'asc' | 'desc' = campoOrden !== 'cambio' && ordenEsAsc(ordenRapido) ? 'asc' : 'desc';
  const ordenNecesitaTodo = campoOrden === 'cambio';
  // El tablero necesita TODAS las solicitudes para que los conteos por
  // columna sean reales; va aquí (y no solo en el limit) porque needsAllData
  // es lo que fija page=1.
  const needsAllData = !!groupBy
    || advancedFilters.length > 0
    || soloIncompletos
    || ordenNecesitaTodo
    || activeView === 'tablero';
  const effectiveLimit = needsAllData ? 9999 : limit;

  // Si el filtro de historial pide "cambió a Rechazada", desactivamos el
  // exclude por default — si no, el filtro daria 0 porque la pagina oculta
  // todo lo que tiene status='Rechazada' actual.
  const effectiveExcludeRechazadas = (
    historialFilter.modo === 'cambio_estatus' && estatusValorIncluye(historialFilter.estatusValor, 'Rechazada')
  ) ? false : excludeRechazadas;

  // El chip "Status" (multiselect) mezcla estatus de solicitud y estatus de
  // autorización de circuitos ('Aut. Pend. DG', ...). Los segundos viajan al
  // back como `autorizacion`; el back aplica OR entre ambos. Ver lib/autorizacionFiltro.
  const statusFiltro = splitStatusSeleccion(statusSel);
  // Fechas de último cambio por estatus/autorización: solo hacen falta para
  // el orden "Último cambio" (el back las calcula desde historial).
  // El tablero los pide siempre: la tarjeta muestra la fecha del ultimo cambio.
  const includeCambios = campoOrden === 'cambio' || activeView === 'tablero';

  // Fetch stats with all active filters.
  // staleTime corto: el WebSocket invalida la query en cambios reales, así
  // evitamos refetches innecesarios en cada re-render del padre.
  // Mismos filtros que el listado (search, tipoPeriodo, historial y el
  // exclude efectivo): si alguno falta, el total y el chart quedan en un
  // universo distinto al de la tabla.
  const { data: stats } = useQuery({
    queryKey: ['solicitudes-stats', yearInicio, yearFin, catorcenaInicio, catorcenaFin, statusSel, searchForBackend, tipoPeriodo, historialFilter, effectiveExcludeRechazadas],
    queryFn: () => solicitudesService.getStats({
      yearInicio,
      yearFin,
      catorcenaInicio,
      catorcenaFin,
      status: statusFiltro.status,
      autorizacion: statusFiltro.autorizacion,
      search: searchForBackend,
      tipoPeriodo: tipoPeriodo || undefined,
      excludeRechazadas: effectiveExcludeRechazadas,
      ...historialFilter,
    }),
    staleTime: 1000 * 30, // 30 s
  });

  // Fetch solicitudes
  const { data, isLoading } = useQuery({
    queryKey: ['solicitudes', needsAllData ? 1 : page, statusSel, searchForBackend, yearInicio, yearFin, catorcenaInicio, catorcenaFin, backendSortBy, backendSortOrder, groupBy, tipoPeriodo, needsAllData, historialFilter, effectiveExcludeRechazadas, includeCambios],
    queryFn: () =>
      solicitudesService.getAll({
        page: needsAllData ? 1 : page,
        limit: effectiveLimit,
        status: statusFiltro.status,
        autorizacion: statusFiltro.autorizacion,
        includeCambios: includeCambios || undefined,
        search: searchForBackend,
        yearInicio,
        yearFin,
        catorcenaInicio,
        catorcenaFin,
        sortBy: backendSortBy,
        sortOrder: backendSortOrder,
        groupBy: groupBy || undefined,
        tipoPeriodo: tipoPeriodo || undefined,
        excludeRechazadas: effectiveExcludeRechazadas,
        ...historialFilter,
      }),
    staleTime: 1000 * 30, // 30 s — WS invalida en cambios reales
    placeholderData: (prev) => prev, // mantiene la tabla anterior visible al paginar/filtrar
  });

  // Botón papelera: NO elimina la solicitud, solo cambia status a 'Rechazada'.
  // El back libera automáticamente las reservas asociadas (soft-delete) y
  // el listado oculta 'Rechazada' por default, así que visualmente "desaparece".
  // Mantenemos el nombre `deleteMutation` para minimizar cambios en el JSX.
  const deleteMutation = useMutation({
    mutationFn: (id: number) => solicitudesService.updateStatus(id, 'Rechazada'),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['solicitudes'] });
      queryClient.invalidateQueries({ queryKey: ['solicitudes-stats'] });
      setDeleteId(null);
    },
    // Ajuste feedback 2026-08-19: el back rechaza el cambio a 'Rechazada'
    // si la solicitud tiene autorizacion abierta (pendiente/correccion/
    // rechazado). Sin onError la papelera se veia silenciosa y el usuario
    // no sabia por que "no pasaba nada".
    onError: (err: any) => {
      setDeleteId(null);
      const msg = err?.response?.data?.error || err?.message || 'No se pudo rechazar la cotización.';
      alert(msg);
    },
  });

  // Estatus válidos de una solicitud. Se ofrecen SIEMPRE en el filtro simple
  // (incluyendo 'Rechazada', oculta del listado por default) para poder
  // consultarlas a voluntad. Se suman los que vengan en stats por compat.
  const allStatuses = useMemo(() => {
    const set = new Set<string>(SOLICITUD_STATUSES);
    if (stats?.byStatus) Object.keys(stats.byStatus).forEach(s => set.add(s));
    return Array.from(set).sort();
  }, [stats]);
  // Cambios que puede considerar el orden "Último cambio" (popover del chip).
  const cambiosOpciones = useMemo(() => construirOpcionesCambio(allStatuses), [allStatuses]);

  // Mini Donut Chart Component - compact version
  // Custom Tooltip for Chart
  const CustomTooltip = ({ active, payload }: any) => {
    if (active && payload && payload.length) {
      return (
        <div className={`${isDark ? 'bg-zinc-900/90 border-zinc-700/50' : 'bg-white/90 border-gray-200'} border p-3 rounded-xl shadow-xl backdrop-blur-xl`}>
          <p className={`${isDark ? 'text-white' : 'text-gray-900'} font-medium mb-1`}>{payload[0].name}</p>
          <div className="flex items-center gap-2">
            <div className="w-2 h-2 rounded-full" style={{ backgroundColor: payload[0].payload.fill }} />
            <span className={`${isDark ? 'text-zinc-300' : 'text-gray-700'} text-sm`}>
              {payload[0].value} solicitudes ({payload[0].payload.percent}%)
            </span>
          </div>
        </div>
      );
    }
    return null;
  };

  // Handle export CSV - exports only visible/filtered data
  const handleExportCSV = () => {
    // Use filtered data if advanced filters are applied, otherwise use current page data
    const dataToExport = needsClientFilter ? filteredData : (data?.data || []);

    if (dataToExport.length === 0) {
      return;
    }

    const headers = ['ID', 'Fecha', 'Cliente', 'ID Cliente', 'Campaña', 'Marca', 'Presupuesto', 'Asignado', 'Status'];
    const rows = dataToExport.map(s => [
      s.id,
      formatDate(s.fecha),
      s.razon_social || '',
      s.cuic || '',
      (s as any).nombre_campania || '',
      s.marca_nombre || '',
      s.presupuesto,
      s.asignado || '',
      s.status
    ]);

    const csvContent = [
      headers.join(','),
      ...rows.map(row => row.map(cell => `"${String(cell).replace(/"/g, '""')}"`).join(','))
    ].join('\n');

    const blob = new Blob(['\ufeff' + csvContent], { type: 'text/csv;charset=utf-8;' });
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = `solicitudes_${new Date().toISOString().split('T')[0]}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(link.href);
  };

  // Get current catorcena
  const currentCatorcena = useMemo((): Catorcena | null => {
    if (PERIODOS_LIBRES || !catorcenasData?.data) return null;
    const today = new Date();
    today.setHours(0, 0, 0, 0);

    return catorcenasData.data.find(c => {
      const inicio = new Date(c.fecha_inicio);
      const fin = new Date(c.fecha_fin);
      inicio.setHours(0, 0, 0, 0);
      fin.setHours(23, 59, 59, 999);
      return today >= inicio && today <= fin;
    }) || null;
  }, [catorcenasData]);

  const toggleGroup = (groupName: string) => {
    setExpandedGroups(prev => {
      const next = new Set(prev);
      if (next.has(groupName)) {
        next.delete(groupName);
      } else {
        next.add(groupName);
      }
      return next;
    });
  };

  const hasPeriodFilter = yearInicio !== undefined && yearFin !== undefined;
  const hasActiveFilters = !!(statusSel.length > 0 || hasPeriodFilter || groupBy || ordenRapido !== ordenDefaultVista || soloIncompletos || advancedFilters.length > 0 || searchTags.length > 0);

  // Get unique values for each field (for advanced filter dropdowns).
  // Solo se calcula cuando el panel de filtros avanzados está abierto: evita
  // recorrer 9 campos × N filas en cada render mientras el usuario teclea.
  const getUniqueFieldValues = useMemo(() => {
    const valuesMap: Record<string, string[]> = {};
    if (!showAdvancedFilters || !data?.data) return valuesMap;

    SOLICITUD_FILTER_FIELDS.forEach(fieldConfig => {
      const values = new Set<string>();
      data.data.forEach(item => {
        const val = item[fieldConfig.field as keyof Solicitud];
        if (val !== null && val !== undefined && val !== '') {
          values.add(String(val));
        }
      });
      // El campo 'status' siempre ofrece todos los estatus conocidos (incl.
      // Rechazada), aunque por default estén ocultos del listado: así el usuario
      // puede seleccionarlos en el filtro avanzado para verlos.
      if (fieldConfig.field === 'status') {
        Object.keys(STATUS_COLORS_DARK).forEach(s => values.add(s));
        // Autorización de circuitos (se evalúa contra autorizacion_resumen).
        AUTORIZACION_LABELS.forEach(s => values.add(s));
      }
      valuesMap[fieldConfig.field] = Array.from(values).sort();
    });
    return valuesMap;
  }, [showAdvancedFilters, data?.data]);

  // Apply advanced filters (cliente-side). El search se aplica server-side
  // sobre los campos relevantes (incl. nombre_campania via JOIN), así que
  // aquí ya no es necesario re-filtrar por tags.
  const filteredData = useMemo(() => {
    if (!data?.data) return [];
    let result = applyAdvancedFilters(data.data, advancedFilters);
    // Filtro rápido: solicitudes sin circuitos cargados (ver esSolicitudIncompleta).
    if (soloIncompletos) result = result.filter(esSolicitudIncompleta);
    // 'Último cambio' es el único orden que corre en cliente; creación y
    // presupuesto ya vienen ordenados del backend. Solo con el universo
    // completo, para no reordenar nada más la página visible. La fecha
    // considera edición, cambios de estatus y de autorización según
    // `cambiosSeleccion`.
    if (ordenCampo(ordenRapido) === 'cambio' && needsAllData) {
      result = ordenarTablero(result, ordenRapido, s => s.fecha, s => fechaUltimoCambio(s, cambiosSeleccion));
    }
    return result;
  }, [data?.data, advancedFilters, soloIncompletos, ordenRapido, needsAllData, cambiosSeleccion]);

  // Group data
  const groupedData = useMemo(() => {
    if (!groupBy || !filteredData.length) return null;

    const groupKey = groupBy as keyof Solicitud;
    const groups: Record<string, Solicitud[]> = {};

    filteredData.forEach(item => {
      const key = String(item[groupKey] || 'Sin asignar');
      if (!groups[key]) groups[key] = [];
      groups[key].push(item);
    });

    return Object.entries(groups).sort((a, b) => b[1].length - a[1].length);
  }, [filteredData, groupBy]);

  // Compute effective stats: sólo cuando hay filtros avanzados (cliente-side)
  // recalculamos stats desde filteredData. El search ya viaja en el queryKey
  // de `solicitudes-stats`, así que `stats` del backend ya viene filtrado.
  const needsClientFilter = advancedFilters.length > 0;
  const effectiveStats = useMemo(() => {
    if (needsClientFilter && data?.data) {
      const byStatus: Record<string, number> = {};
      filteredData.forEach(s => {
        byStatus[s.status] = (byStatus[s.status] || 0) + 1;
      });
      return { total: filteredData.length, byStatus };
    }
    return stats || null;
  }, [needsClientFilter, filteredData, data?.data, stats]);

  // Chart data from effective stats (after all filters)
  const chartData = useMemo(() => {
    if (!effectiveStats?.byStatus) return null;
    const entries = Object.entries(effectiveStats.byStatus);
    if (entries.length === 0) return null;

    return entries.map(([statusName, count], index) => ({
      label: statusName,
      value: count,
      color: CHART_COLORS[index % CHART_COLORS.length],
      percent: effectiveStats.total > 0 ? ((count / effectiveStats.total) * 100).toFixed(1) : '0',
    }));
  }, [effectiveStats]);

  // Advanced filter functions
  const addAdvancedFilter = () => {
    const newFilter: AdvancedFilterCondition = {
      id: `filter-${Date.now()}`,
      field: SOLICITUD_FILTER_FIELDS[0].field,
      operator: '=',
      value: '',
      connector: 'Y',
    };
    setAdvancedFilters(prev => [...prev, newFilter]);
  };

  const updateAdvancedFilter = (id: string, updates: Partial<AdvancedFilterCondition>) => {
    setAdvancedFilters(prev =>
      prev.map(f => (f.id === id ? { ...f, ...updates } : f))
    );
  };

  const removeAdvancedFilter = (id: string) => {
    setAdvancedFilters(prev => prev.filter(f => f.id !== id));
  };

  const clearAdvancedFilters = () => {
    setAdvancedFilters([]);
  };

  // Foto de la barra de filtros que guarda una vista (menu "Vistas" junto al
  // boton Filtros), y como volver a aplicarla. El orden y "solo incompletos"
  // van aparte en la vista (son campos propios de VistaTablero). Lo que no
  // venga en la foto se resetea: aplicar una vista es "dejar la barra asi",
  // no "sumar a lo que ya tenia". Ver lib/filtrosGuardados.
  const filtrosSnapshot = useMemo<FiltrosDatos>(() => ({
    statusSel, tipoPeriodo, yearInicio, yearFin, catorcenaInicio, catorcenaFin,
    historialFilter, cambiosSeleccion, groupBy, advancedFilters, searchTags,
  }), [statusSel, tipoPeriodo, yearInicio, yearFin, catorcenaInicio, catorcenaFin, historialFilter, cambiosSeleccion, groupBy, advancedFilters, searchTags]);
  const aplicarFiltrosGuardados = React.useCallback((d: FiltrosDatos) => {
    setStatusSel(leerStrings(d.statusSel));
    // PERIODOS_LIBRES: los filtros de periodo por catorcena y tipo de periodo
    // están ocultos; una vista guardada no los reactiva (no viajan al back).
    setTipoPeriodo(PERIODOS_LIBRES ? '' : leerString(d.tipoPeriodo));
    setYearInicio(PERIODOS_LIBRES ? undefined : leerNumeroOpcional(d.yearInicio));
    setYearFin(PERIODOS_LIBRES ? undefined : leerNumeroOpcional(d.yearFin));
    setCatorcenaInicio(PERIODOS_LIBRES ? undefined : leerNumeroOpcional(d.catorcenaInicio));
    setCatorcenaFin(PERIODOS_LIBRES ? undefined : leerNumeroOpcional(d.catorcenaFin));
    setHistorialFilter(leerObjetoStrings(d.historialFilter) as HistorialFilterValues);
    setCambiosSeleccion(Array.isArray(d.cambiosSeleccion) ? leerStrings(d.cambiosSeleccion) : null);
    setGroupBy(leerString(d.groupBy));
    setAdvancedFilters(leerCondiciones<AdvancedFilterCondition>(d.advancedFilters));
    setSearchTags(leerStrings(d.searchTags));
    setSearchInput('');
    setExpandedGroups(new Set());
    setShowFilters(true);
    setPage(1);
  }, []);

  const clearAllFilters = () => {
    setStatusSel([]);
    setTipoPeriodo('');
    setYearInicio(undefined);
    setYearFin(undefined);
    setCatorcenaInicio(undefined);
    setCatorcenaFin(undefined);
    setHistorialFilter({});
    setOrdenRapido(ordenDefaultVista);
    setCambiosSeleccion(null);
    setSoloIncompletos(false);
    setGroupBy('');
    setExpandedGroups(new Set());
    setAdvancedFilters([]);
    setSearchTags([]);
    setSearchInput('');
    setPage(1);
  };

  // Stable callbacks for memoized SolicitudRow.
  // useCallback keeps the same function identity across renders so React.memo on
  // the row doesn't need to bail out unnecessarily.
  const handleRowView = React.useCallback((item: Solicitud) => setViewSolicitudId(item.id), []);
  const handleRowEdit = React.useCallback((item: Solicitud) => setEditSolicitud(item), []);
  const handleRowAtender = React.useCallback((item: Solicitud) => setAtenderSolicitud(item), []);
  const handleRowStatus = React.useCallback((item: Solicitud) => setStatusSolicitud(item), []);
  const handleRowDelete = React.useCallback((id: number) => setDeleteId(id), []);

  const cambiarVista = (v: VistaSolicitudes) => {
    setActiveView(v);
    setPage(1);
    // Orden fijo del tablero (ultimo cambio arriba), salvo que el usuario ya
    // hubiera elegido otro en la tabla.
    if (v === 'tablero') setOrdenRapido(prev => (prev === ORDEN_RAPIDO_TABLA_DEFAULT ? ORDEN_RAPIDO_DEFAULT : prev));
  };
  const fijarVista = (v: VistaSolicitudes | null) => {
    setVistaFija(v);
    saveVistaFijaModulo('solicitudes', user?.id, v);
  };

  // Paginación. Cuando el filtrado/orden corre en cliente (needsAllData: orden
  // "Último cambio", filtros avanzados, incompletos...) se pidió el universo
  // completo y la paginación del servidor ya no aplica: se pagina en cliente
  // sobre filteredData con el mismo `limit`, en vez de pintar todo de golpe.
  // Con agrupación no se pagina (cada grupo pinta completo).
  const paginaEnCliente = needsAllData && !groupBy;
  const totalPages = paginaEnCliente
    ? Math.max(1, Math.ceil(filteredData.length / limit))
    : (data?.pagination?.totalPages || 1);
  const total = paginaEnCliente ? filteredData.length : (data?.pagination?.total ?? 0);
  // `page` puede quedar arriba del total al cambiar de modo/filtro: se acota.
  const pageActual = Math.min(page, totalPages);
  const filasTabla = paginaEnCliente
    ? filteredData.slice((pageActual - 1) * limit, pageActual * limit)
    : filteredData;

  return (
    <div className="min-h-screen">
      <Header title="Cotizaciones" />

      <div className="p-3 md:p-6 space-y-4 md:space-y-5">
        {/* New Pro Dashboard Grid */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 md:gap-4">

          {/* Main KPI: Total */}
          <div className={`col-span-1 md:col-span-2 lg:col-span-1 rounded-2xl border ${isDark ? 'border-zinc-800/80 bg-zinc-900/50' : 'border-gray-200 bg-white'} backdrop-blur-sm p-5 flex flex-col justify-between relative overflow-hidden group`}>
            <div className={`absolute top-0 right-0 w-32 h-32 rounded-full blur-3xl -mr-10 -mt-10 pointer-events-none transition-all duration-500 ${isDark ? 'bg-purple-500/10 group-hover:bg-purple-500/20' : 'bg-purple-200/30 group-hover:bg-purple-200/50'}`} />
            <div>
              <p className={`${isDark ? 'text-zinc-400' : 'text-gray-500'} text-sm font-medium mb-1`}>Total Cotizaciones</p>
              <h3 className={`text-3xl sm:text-4xl font-bold ${isDark ? 'text-white' : 'text-gray-900'} tracking-tight`}>
                {(effectiveStats?.total ?? data?.pagination?.total ?? 0).toLocaleString()}
              </h3>
            </div>
            <div className="mt-4 flex items-center gap-2">
              <span className={`text-xs px-2 py-1 rounded-full ${isDark ? 'bg-zinc-800/80 text-zinc-300 border-zinc-700/50' : 'bg-gray-100 text-gray-700 border-gray-200'} border`}>
                {(statusSel.length > 0 || allSearchTerms.length > 0 || advancedFilters.length > 0) ? 'Filtrado' : (PERIODOS_LIBRES ? 'Todas' : 'Todas las catorcenas')}
              </span>
            </div>
          </div>

          {/* Chart Card */}
          <div className={`col-span-1 md:col-span-2 lg:col-span-2 rounded-2xl border ${isDark ? 'border-zinc-800/80 bg-zinc-900/50' : 'border-gray-200 bg-white'} backdrop-blur-sm p-4 flex items-center relative overflow-hidden`}>

            {chartData ? (
              <div className="w-full min-h-[140px] flex flex-col sm:flex-row sm:h-[140px] sm:items-center gap-3 sm:gap-0">
                <div className="h-[140px] w-full sm:h-full sm:w-auto sm:min-w-[140px]">
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                      <Pie
                        data={chartData}
                        cx="50%"
                        cy="50%"
                        innerRadius={40}
                        outerRadius={55}
                        paddingAngle={4}
                        dataKey="value"
                        stroke="none"
                      >
                        {chartData.map((entry, index) => (
                          <Cell key={`cell-${index}`} fill={entry.color} />
                        ))}
                      </Pie>
                      <RechartsTooltip content={<CustomTooltip />} />
                    </PieChart>
                  </ResponsiveContainer>
                </div>

                {/* Legend / List */}
                <div className="flex-1 grid grid-cols-2 sm:grid-cols-3 gap-2 sm:pl-4 max-sm:max-h-[180px] sm:h-full overflow-y-auto custom-scrollbar auto-rows-min content-start">
                  {chartData.map((item, i) => (
                    <div key={i} className={`flex items-center gap-2 p-2 rounded-lg ${isDark ? 'bg-zinc-800/30 border-zinc-800/50' : 'bg-gray-50 border-gray-200'} border min-w-0`}>
                      <div className="w-2 h-8 rounded-full flex-shrink-0" style={{ backgroundColor: item.color }} />
                      <div className="min-w-0">
                        <div className={`text-sm font-bold ${isDark ? 'text-white' : 'text-gray-900'}`}>{item.value}</div>
                        <div className={`text-[10px] ${isDark ? 'text-zinc-400' : 'text-gray-500'} uppercase tracking-wide truncate`} title={item.label}>{item.label}</div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            ) : (
              <div className={`w-full h-[140px] flex items-center justify-center ${isDark ? 'text-zinc-500' : 'text-gray-400'} text-sm`}>
                Cargando datos...
              </div>
            )}
          </div>

          {/* KPI: Pendientes Priority */}
          <div className={`col-span-1 rounded-2xl border ${isDark ? 'border-zinc-800/80 bg-zinc-900/50' : 'border-gray-200 bg-white'} backdrop-blur-sm p-5 flex flex-col justify-between relative overflow-hidden group`}>
            <div className={`absolute bottom-0 right-0 w-24 h-24 rounded-full blur-2xl -mr-5 -mb-5 pointer-events-none transition-all duration-500 ${isDark ? 'bg-amber-500/10 group-hover:bg-amber-500/20' : 'bg-amber-200/30 group-hover:bg-amber-200/50'}`} />
            <div>
              <p className={`${isDark ? 'text-zinc-400' : 'text-gray-500'} text-sm font-medium mb-1`}>Pendientes / Ajustar</p>
              <div className="flex items-baseline gap-2">
                <h3 className={`text-2xl sm:text-3xl font-bold ${isDark ? 'text-amber-400' : 'text-amber-600'}`}>
                  {((effectiveStats?.byStatus['Pendiente'] || 0) + (effectiveStats?.byStatus['Ajustar'] || 0)).toLocaleString()}
                </h3>
                <span className={`text-xs font-medium ${isDark ? 'text-amber-500/80' : 'text-amber-600/80'}`}>Atención requerida</span>
              </div>
            </div>

            {/* Progress bar visual */}
            <div className={`mt-4 w-full h-1.5 ${isDark ? 'bg-zinc-800' : 'bg-gray-100'} rounded-full overflow-hidden`}>
              <div
                className="h-full bg-gradient-to-r from-amber-500 to-orange-500"
                style={{ width: `${Math.min(100, (((effectiveStats?.byStatus['Pendiente'] || 0) + (effectiveStats?.byStatus['Ajustar'] || 0)) / (effectiveStats?.total || 1)) * 100)}%` }}
              />
            </div>
          </div>

        </div>

        {/* Control Bar */}
        <div className={`rounded-2xl border ${isDark ? 'border-purple-500/20 bg-gradient-to-br from-zinc-900/90 via-purple-950/20 to-zinc-900/90' : 'border-purple-200 bg-white'} backdrop-blur-xl p-4 relative z-30`}>
          <div className="flex flex-col gap-4">
            {/* Top Row: Search + Filter Toggle + Export */}
            <div className="flex flex-col lg:flex-row lg:flex-wrap items-start lg:items-center gap-3">
              {/* Search with Tags */}
              <div className={`relative flex-1 w-full lg:max-w-xl flex items-center flex-wrap gap-1.5 min-h-[44px] px-3 py-1.5 rounded-xl border ${isDark ? 'border-purple-500/20 bg-zinc-900/80 hover:border-purple-500/40' : 'border-purple-200 bg-gray-50 hover:border-purple-300'} focus-within:ring-2 focus-within:ring-purple-500/30 focus-within:border-purple-500/40 transition-all`}>
                <Search className={`h-4 w-4 shrink-0 ${isDark ? 'text-purple-400' : 'text-purple-500'}`} />
                {searchTags.map((tag) => (
                  <span
                    key={tag}
                    className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-xs font-medium ${isDark ? 'bg-purple-500/20 text-purple-300 border border-purple-500/30' : 'bg-purple-100 text-purple-700 border border-purple-200'}`}
                  >
                    {tag}
                    <button
                      onClick={() => removeSearchTag(tag)}
                      className={`rounded-full p-0.5 transition-colors ${isDark ? 'hover:bg-purple-500/30' : 'hover:bg-purple-200'}`}
                    >
                      <X className="h-3 w-3" />
                    </button>
                  </span>
                ))}
                <input
                  type="text"
                  placeholder={searchTags.length === 0 ? 'Buscar cliente, descripcion, marca...' : 'Agregar filtro...'}
                  className={`flex-1 min-w-[120px] bg-transparent border-none outline-none text-sm ${isDark ? 'text-white placeholder:text-zinc-500' : 'text-gray-900 placeholder:text-gray-400'}`}
                  value={searchInput}
                  onChange={(e) => setSearchInput(e.target.value)}
                  onKeyDown={(e) => {
                    if ((e.key === 'Enter' || e.key === 'Tab') && searchInput.trim()) {
                      e.preventDefault();
                      addSearchTag(searchInput);
                    }
                    if (e.key === 'Backspace' && !searchInput && searchTags.length > 0) {
                      removeSearchTag(searchTags[searchTags.length - 1]);
                    }
                  }}
                />
                {searchTags.length > 0 && (
                  <button
                    onClick={() => { setSearchTags([]); setSearchInput(''); }}
                    className={`shrink-0 p-1 rounded-full transition-colors ${isDark ? 'text-zinc-400 hover:text-white hover:bg-zinc-700' : 'text-gray-400 hover:text-gray-600 hover:bg-gray-200'}`}
                    title="Limpiar búsqueda"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>

              {/* Actualizar: refetch de listado y KPIs sin recargar la página */}
              <RefreshButton isDark={isDark} queryKeys={[['solicitudes'], ['solicitudes-stats']]} />

              {/* Filter Toggle */}
              <button
                onClick={() => setShowFilters(!showFilters)}
                title="Filtros"
                className={`flex shrink-0 items-center gap-2 px-3 py-2 rounded-xl text-sm font-medium whitespace-nowrap transition-all ${showFilters || hasActiveFilters
                  ? isDark ? 'bg-purple-500/20 text-purple-300 border border-purple-500/40' : 'bg-purple-50 text-purple-700 border border-purple-200'
                  : `${isDark ? 'bg-zinc-800/60 text-zinc-400 border border-zinc-700/50 hover:bg-zinc-800' : 'bg-gray-100 text-gray-500 border border-gray-200 hover:bg-gray-200'}`
                  }`}
              >
                <SlidersHorizontal className="h-4 w-4" />
                <span className="hidden xl:inline">Filtros</span>
                {hasActiveFilters && (
                  <span className="w-2 h-2 rounded-full bg-purple-400" />
                )}
              </button>

              {/* Vistas guardadas por usuario: filtros + orden + incompletos +
                  columnas del tablero. Guardar / aplicar / renombrar / fijar. */}
              <VistasGuardadasMenu
                isDark={isDark}
                scope="solicitudes"
                userId={user?.id}
                columnasValidas={SOLICITUDES_COLUMNAS_KEYS}
                columnasVisibles={tableroColumnas}
                onColumnasChange={setTableroColumnas}
                orden={ordenRapido}
                onOrdenChange={setOrdenRapido}
                soloIncompletos={soloIncompletos}
                onSoloIncompletosChange={setSoloIncompletos}
                filtrosActuales={filtrosSnapshot}
                onAplicarFiltros={aplicarFiltrosGuardados}
              />

              {/* Selector de vista (Tabla / Tablero) + estrella para fijar con
                  cual abre el modulo. Mismo control que Propuestas y Campanas. */}
              <VistaSelector
                isDark={isDark}
                opciones={VISTAS_SOLICITUDES}
                value={activeView}
                onChange={cambiarVista}
                fija={vistaFija}
                onFijar={fijarVista}
              />

              {/* Export CSV */}
              <button
                onClick={handleExportCSV}
                title="Exportar CSV"
                className={`flex shrink-0 items-center gap-2 px-3 py-2 rounded-xl text-sm font-medium whitespace-nowrap ${isDark ? 'bg-zinc-800/60 text-zinc-400 border border-zinc-700/50 hover:bg-zinc-800 hover:text-zinc-200' : 'bg-gray-100 text-gray-500 border border-gray-200 hover:bg-gray-200 hover:text-gray-700'} transition-all`}
              >
                <Download className="h-4 w-4" />
                <span className="hidden xl:inline">Exportar CSV</span>
              </button>

              {/* Nueva Solicitud */}
              {permissions.canCreateSolicitudes && (
                <button
                  onClick={() => setShowCreateModal(true)}
                  className="flex shrink-0 items-center gap-2 px-4 py-2.5 rounded-xl text-sm font-semibold whitespace-nowrap text-white bg-gradient-to-r from-purple-600 to-fuchsia-600 hover:from-purple-500 hover:to-fuchsia-500 shadow-lg shadow-purple-500/25 hover:shadow-purple-500/40 transition-all"
                >
                  <Plus className="h-4 w-4" />
                  Nueva Cotización
                </button>
              )}
            </div>

            {/* Filters Row (Expandable) */}
            {showFilters && (
              <div className={`flex flex-wrap items-center gap-2 pt-3 border-t ${isDark ? 'border-zinc-800/50' : 'border-gray-200'} relative z-50`}>
                {/* Advanced Filter Button with Dropdown */}
                <div className="relative">
                  <button
                    onClick={() => setShowAdvancedFilters(!showAdvancedFilters)}
                    className={`flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-lg transition-colors ${
                      advancedFilters.length > 0
                        ? 'bg-purple-600 text-white'
                        : isDark ? 'bg-purple-900/50 hover:bg-purple-900/70 border border-purple-500/30 text-purple-300' : 'bg-purple-50 hover:bg-purple-100 border border-purple-200 text-purple-700'
                    }`}
                    title="Filtros avanzados"
                  >
                    <Filter className="h-3.5 w-3.5" />
                    <span>Filtrar</span>
                    {advancedFilters.length > 0 && (
                      <span className={`px-1.5 py-0.5 rounded text-[10px] ${isDark ? 'bg-purple-800' : 'bg-purple-700'}`}>
                        {advancedFilters.length}
                      </span>
                    )}
                  </button>
                  {showAdvancedFilters && (
                    <div className={`fixed inset-x-2 top-16 bottom-16 mt-0 w-auto max-w-none max-h-[calc(100dvh-5rem)] overflow-y-auto overscroll-contain lg:absolute lg:inset-auto lg:left-0 lg:right-auto lg:top-full lg:bottom-auto lg:mt-1 lg:w-[520px] lg:max-w-[calc(100vw-2rem)] lg:max-h-none lg:overflow-visible z-[100] ${isDark ? 'bg-zinc-900 border-purple-500/30' : 'bg-white border-purple-200'} border rounded-xl shadow-2xl p-4`}>
                      <div className="flex items-center justify-between mb-3">
                        <span className={`text-sm font-medium ${isDark ? 'text-purple-300' : 'text-purple-700'}`}>Filtros avanzados</span>
                        <button
                          onClick={() => setShowAdvancedFilters(false)}
                          className={`${isDark ? 'text-zinc-500 hover:text-white' : 'text-gray-400 hover:text-gray-900'}`}
                        >
                          <X className="h-4 w-4" />
                        </button>
                      </div>
                      <div className="space-y-2 max-h-[300px] max-lg:landscape:max-h-32 overflow-visible pr-1">
                        {advancedFilters.map((filter, index) => (
                          <div key={filter.id} className="flex flex-wrap lg:flex-nowrap items-center gap-2">
                            {index > 0 && (
                              <button
                                onClick={() => {
                                  const updated = [...advancedFilters];
                                  updated[index] = { ...updated[index], connector: updated[index].connector === 'Y' ? 'O' : 'Y' };
                                  setAdvancedFilters(updated);
                                }}
                                className={`text-[10px] font-bold w-8 rounded px-1 py-0.5 transition-colors ${filter.connector === 'O' ? (isDark ? 'bg-amber-500/20 text-amber-300 hover:bg-amber-500/30' : 'bg-amber-100 text-amber-700 hover:bg-amber-200') : (isDark ? 'bg-purple-500/20 text-purple-300 hover:bg-purple-500/30' : 'bg-purple-100 text-purple-700 hover:bg-purple-200')}`}
                                title={`Click para cambiar a ${filter.connector === 'Y' ? 'O' : 'Y'}`}
                              >
                                {filter.connector}
                              </button>
                            )}
                            {index === 0 && <span className="w-8"></span>}
                            <select
                              value={filter.field}
                              onChange={(e) => updateAdvancedFilter(filter.id, { field: e.target.value })}
                              className={`w-[120px] text-xs ${isDark ? 'bg-zinc-800 border-zinc-700 text-white' : 'bg-gray-100 border-gray-200 text-gray-900'} border rounded px-2 py-1.5`}
                            >
                              {SOLICITUD_FILTER_FIELDS.map((f) => (
                                <option key={f.field} value={f.field}>{f.label}</option>
                              ))}
                            </select>
                            <select
                              value={filter.operator}
                              onChange={(e) => updateAdvancedFilter(filter.id, { operator: e.target.value as FilterOperator })}
                              className={`w-[100px] text-xs ${isDark ? 'bg-zinc-800 border-zinc-700 text-white' : 'bg-gray-100 border-gray-200 text-gray-900'} border rounded px-2 py-1.5`}
                            >
                              {FILTER_OPERATORS.filter(op => {
                                const fieldConfig = SOLICITUD_FILTER_FIELDS.find(f => f.field === filter.field);
                                return fieldConfig && op.forTypes.includes(fieldConfig.type);
                              }).map((op) => (
                                <option key={op.value} value={op.value}>{op.label}</option>
                              ))}
                            </select>
                            <div className="flex-1 relative">
                              <input
                                type="text"
                                value={filter.value}
                                placeholder="Escribir o seleccionar..."
                                onChange={(e) => {
                                  updateAdvancedFilter(filter.id, { value: e.target.value });
                                  setComboboxOpen(filter.id);
                                }}
                                onClick={() => setComboboxOpen(filter.id)}
                                onFocus={() => setComboboxOpen(filter.id)}
                                onBlur={() => setTimeout(() => setComboboxOpen(null), 200)}
                                className={`w-full text-xs ${isDark ? 'bg-zinc-800 border-zinc-700 text-white placeholder:text-zinc-500' : 'bg-gray-100 border-gray-200 text-gray-900 placeholder:text-gray-400'} border rounded px-2 py-1.5`}
                              />
                              {comboboxOpen === filter.id && (() => {
                                const allOptions = getUniqueFieldValues[filter.field] || [];
                                const filtered = filter.value
                                  ? allOptions.filter(val => val.toLowerCase().includes(filter.value.toLowerCase()))
                                  : allOptions;
                                return filtered.length > 0 ? (
                                  <div className={`absolute left-0 top-full mt-1 w-full max-h-[200px] overflow-y-auto z-[300] rounded border shadow-xl ${isDark ? 'bg-zinc-800 border-zinc-600' : 'bg-white border-gray-200'}`}>
                                    {filtered.map((val) => (
                                      <button
                                        key={val}
                                        type="button"
                                        onMouseDown={(e) => e.preventDefault()}
                                        onClick={() => {
                                          updateAdvancedFilter(filter.id, { value: val });
                                          setComboboxOpen(null);
                                        }}
                                        className={`w-full text-left px-2.5 py-1.5 text-xs cursor-pointer transition-colors ${isDark ? 'text-white hover:bg-purple-600/40' : 'text-gray-900 hover:bg-purple-50'} ${filter.value === val ? (isDark ? 'bg-purple-600/30 font-medium' : 'bg-purple-100 font-medium') : ''}`}
                                      >
                                        {val}
                                      </button>
                                    ))}
                                  </div>
                                ) : null;
                              })()}
                            </div>
                            <button
                              onClick={() => removeAdvancedFilter(filter.id)}
                              className="text-red-400 hover:text-red-300 p-1"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        ))}
                        {advancedFilters.length === 0 && (
                          <p className={`text-xs ${isDark ? 'text-zinc-500' : 'text-gray-400'} text-center py-4`}>
                            Sin filtros avanzados. Haz clic en "Añadir" para crear uno.
                          </p>
                        )}
                      </div>
                      <div className={`flex items-center justify-between mt-3 pt-3 border-t ${isDark ? 'border-zinc-800' : 'border-gray-200'}`}>
                        <button
                          onClick={addAdvancedFilter}
                          className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-purple-600 hover:bg-purple-700 text-white rounded-lg"
                        >
                          <Plus className="h-3 w-3" />
                          Añadir
                        </button>
                        <button
                          onClick={clearAdvancedFilters}
                          disabled={advancedFilters.length === 0}
                          className={`px-3 py-1.5 text-xs font-medium rounded-lg disabled:opacity-30 disabled:cursor-not-allowed transition-colors border ${isDark ? 'text-red-400 hover:text-red-300 hover:bg-red-900/30 border-red-500/30' : 'text-red-600 hover:text-red-700 hover:bg-red-50 border-red-200'}`}
                        >
                          Limpiar
                        </button>
                      </div>
                      {advancedFilters.length > 0 && (
                        <div className={`mt-2 pt-2 border-t ${isDark ? 'border-zinc-800' : 'border-gray-200'}`}>
                          <span className={`text-[10px] ${isDark ? 'text-zinc-500' : 'text-gray-400'}`}>
                            {filteredData.length} de {data?.data?.length || 0} registros
                          </span>
                        </div>
                      )}
                    </div>
                  )}
                </div>

                <div className={`h-4 w-px ${isDark ? 'bg-zinc-700' : 'bg-gray-200'} mx-1`} />

                {/* Status Filter — estatus de solicitud + autorización de circuitos */}
                <MultiSelectChip
                  label="Status"
                  options={[...allStatuses, ...AUTORIZACION_LABELS]}
                  separatorBefore={AUTORIZACION_LABELS[0]}
                  values={statusSel}
                  onChange={(vals) => { setStatusSel(vals); setPage(1); }}
                  onClear={() => { setStatusSel([]); setPage(1); }}
                  isDark={isDark}
                />

                <div className={`h-4 w-px ${isDark ? 'bg-zinc-700' : 'bg-gray-200'} mx-1`} />

                {/* Demo sin catorcenas (PERIODOS_LIBRES): se ocultan el chip
                    Tipo Periodo, el de catorcena actual y el filtro de periodo
                    por año/catorcena (su popover exige catorcenas). */}
                {!PERIODOS_LIBRES && (
                  <>
                    {/* Tipo Periodo Filter */}
                    <FilterChip
                      label="Tipo Periodo"
                      options={['catorcena', 'mensual']}
                      value={tipoPeriodo}
                      onChange={(val) => { setTipoPeriodo(val); setPage(1); }}
                      onClear={() => { setTipoPeriodo(''); setPage(1); }}
                      isDark={isDark}
                    />

                    <div className={`h-4 w-px ${isDark ? 'bg-zinc-700' : 'bg-gray-200'} mx-1`} />

                    {/* Current Catorcena Indicator */}
                    {currentCatorcena && (
                      <>
                        <div className={`flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs border ${isDark ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40' : 'bg-emerald-50 text-emerald-700 border-emerald-200'}`}>
                          <Clock className="h-3 w-3" />
                          <span>Actual: Cat. {currentCatorcena.numero_catorcena} / {currentCatorcena.a_o}</span>
                        </div>
                        <div className={`h-4 w-px ${isDark ? 'bg-zinc-700' : 'bg-gray-200'} mx-1`} />
                      </>
                    )}

                    {/* Period Filter */}
                    <PeriodFilterPopover
                      catorcenasData={catorcenasData}
                      yearInicio={yearInicio}
                      yearFin={yearFin}
                      catorcenaInicio={catorcenaInicio}
                      catorcenaFin={catorcenaFin}
                      isDark={isDark}
                      onApply={(yi, yf, ci, cf) => {
                        setYearInicio(yi);
                        setYearFin(yf);
                        setCatorcenaInicio(ci);
                        setCatorcenaFin(cf);
                        setPage(1);
                      }}
                      onClear={() => {
                        setYearInicio(undefined);
                        setYearFin(undefined);
                        setCatorcenaInicio(undefined);
                        setCatorcenaFin(undefined);
                        setPage(1);
                      }}
                    />
                  </>
                )}

                {/* Historial Filter (cambios de estatus / creacion por fecha) */}
                <HistorialFilterPopover
                  values={historialFilter}
                  isDark={isDark}
                  estatusOptions={['Aprobada', 'Pendiente', 'Rechazada', 'Ajustar']}
                  onApply={(v) => { setHistorialFilter(v); setPage(1); }}
                  onClear={() => { setHistorialFilter({}); setPage(1); }}
                />

                <div className={`h-4 w-px ${isDark ? 'bg-zinc-700' : 'bg-gray-200'} mx-1`} />

                {/* Menú "Ordenar" (creación / presupuesto / último cambio) +
                    chip de incompletos (aplican a Tabla y Tablero). Sustituyen
                    a los chips "Orden: asc/desc" y "Campo": la columna y la
                    dirección del ORDER BY del backend salen de aquí. */}
                <OrdenRapidoMenu
                  isDark={isDark}
                  orden={ordenRapido}
                  onOrdenChange={(o) => { setOrdenRapido(o); setPage(1); }}
                  soloIncompletos={soloIncompletos}
                  onSoloIncompletosChange={(v) => { setSoloIncompletos(v); setPage(1); }}
                  entidadPlural="solicitudes"
                  incompletosHint="Solo cotizaciones sin circuitos cargados"
                  cambiosOpciones={cambiosOpciones}
                  cambiosSeleccion={cambiosSeleccion}
                  onCambiosSeleccionChange={setCambiosSeleccion}
                />

                <div className={`h-4 w-px ${isDark ? 'bg-zinc-700' : 'bg-gray-200'} mx-1`} />

                {/* Group By */}
                <FilterChip
                  label="Sin agrupar"
                  options={['status', 'marca_nombre', 'asignado', 'razon_social', 'asesor', 'nombre_usuario']}
                  value={groupBy}
                  onChange={(val) => { setGroupBy(val); setExpandedGroups(new Set()); setPage(1); }}
                  onClear={() => { setGroupBy(''); setExpandedGroups(new Set()); setPage(1); }}
                  isDark={isDark}
                />

                {hasActiveFilters && (
                  <button
                    onClick={clearAllFilters}
                    className={`ml-auto flex items-center gap-1 text-xs ${isDark ? 'text-zinc-500 hover:text-zinc-300' : 'text-gray-400 hover:text-gray-700'}`}
                  >
                    <X className="h-3 w-3" />
                    Limpiar
                  </button>
                )}
              </div>
            )}
          </div>
        </div>

        {/* Info Badge */}
        {hasActiveFilters && (
          <div className="flex flex-wrap items-center gap-2">
            <div className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-lg text-xs border ${isDark ? 'bg-purple-500/10 border-purple-500/20 text-purple-300' : 'bg-purple-50 border-purple-200 text-purple-700'}`}>
              <Filter className="h-3.5 w-3.5" />
              {total} resultados
              {groupBy && <span className={isDark ? 'text-zinc-500' : 'text-gray-400'}>| Agrupado por {groupBy}</span>}
            </div>
          </div>
        )}

        {/* Vista Tablero — columnas por estatus. Solo lectura: clic abre el
            ViewSolicitudModal y el badge el StatusModal, con los mismos
            candados por estatus que la tabla (Atendida no se edita aquí). */}
        {activeView === 'tablero' && (
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-3 flex-wrap">
              <span className={`text-xs ${isDark ? 'text-zinc-500' : 'text-gray-400'}`}>
                {filteredData.length} {filteredData.length === 1 ? 'solicitud' : 'solicitudes'} en el tablero
              </span>
              <TableroVistasControls
                isDark={isDark}
                todasColumnas={SOLICITUDES_COLUMNAS}
                columnasVisibles={tableroColumnas}
                onColumnasChange={setTableroColumnas}
              />
            </div>
            <SolicitudesTableroView
              items={filteredData}
              columnasVisibles={tableroColumnas}
              isDark={isDark}
              isLoading={isLoading}
              onStatus={handleRowStatus}
              onAbrir={handleRowView}
              acciones={{
                canEditPerm: permissions.canEditSolicitudes,
                canAtenderPerm: permissions.canAtenderSolicitudes,
                canDeletePerm: permissions.canDeleteSolicitudes,
                canChangeEstadoPerm: permissions.canChangeEstadoSolicitud,
                onView: handleRowView,
                onEdit: handleRowEdit,
                onAtender: handleRowAtender,
                onStatus: handleRowStatus,
                onDelete: handleRowDelete,
              }}
            />
          </div>
        )}

        {/* Data Table */}
        {activeView === 'tabla' && (
        <div className={`rounded-2xl border ${isDark ? 'border-purple-500/20 bg-gradient-to-br from-zinc-900/90 via-purple-950/20 to-zinc-900/90 shadow-xl shadow-purple-500/5' : 'border-purple-200 bg-white shadow-lg shadow-gray-200/50'} backdrop-blur-xl overflow-hidden relative z-10`}>
          {isLoading ? (
            <div className="flex items-center justify-center h-64">
              <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-purple-500" />
            </div>
          ) : (
            <>
              {/* Pagination (top) */}
              {!groupBy && data?.pagination && totalPages > 1 && (
                <div className={`flex items-center justify-between border-b px-4 py-3 ${isDark ? 'border-purple-500/20 bg-gradient-to-r from-purple-900/20 via-transparent to-fuchsia-900/20' : 'border-purple-200 bg-gradient-to-r from-purple-50/50 via-transparent to-fuchsia-50/50'}`}>
                  <span className={`text-sm ${isDark ? 'text-purple-300/70' : 'text-purple-600/70'}`}>
                    Página <span className={`font-semibold ${isDark ? 'text-purple-300' : 'text-purple-700'}`}>{pageActual}</span> de <span className={`font-semibold ${isDark ? 'text-purple-300' : 'text-purple-700'}`}>{totalPages}</span>
                    <span className={`ml-2 ${isDark ? 'text-purple-300/50' : 'text-purple-600/50'}`}>({total} total)</span>
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      onClick={() => setPage(Math.max(1, pageActual - 1))}
                      disabled={pageActual === 1}
                      className={`px-4 py-2 rounded-lg border text-sm font-medium disabled:opacity-40 disabled:cursor-not-allowed transition-all ${isDark ? 'border-purple-500/30 bg-purple-500/10 text-purple-300 hover:bg-purple-500/20 hover:border-purple-500/50' : 'border-purple-200 bg-purple-50 text-purple-700 hover:bg-purple-100 hover:border-purple-300'}`}
                    >
                      Anterior
                    </button>
                    <button
                      onClick={() => setPage(Math.min(totalPages, pageActual + 1))}
                      disabled={pageActual === totalPages}
                      className={`px-4 py-2 rounded-lg border text-sm font-medium disabled:opacity-40 disabled:cursor-not-allowed transition-all ${isDark ? 'border-purple-500/30 bg-purple-500/10 text-purple-300 hover:bg-purple-500/20 hover:border-purple-500/50' : 'border-purple-200 bg-purple-50 text-purple-700 hover:bg-purple-100 hover:border-purple-300'}`}
                    >
                      Siguiente
                    </button>
                  </div>
                </div>
              )}
              <div className="overflow-x-auto">
                <table className="w-full min-w-[1000px]">
                  <thead>
                    <tr className={`border-b ${isDark ? 'border-purple-500/20 bg-gradient-to-r from-purple-900/30 via-fuchsia-900/20 to-purple-900/30' : 'border-purple-200 bg-gradient-to-r from-purple-50 via-fuchsia-50 to-purple-50'}`}>
                      <th className={`px-4 py-3 text-left text-xs font-semibold ${isDark ? 'text-purple-300' : 'text-purple-700'} uppercase tracking-wider`}>ID</th>
                      <th className={`px-4 py-3 text-left text-xs font-semibold ${isDark ? 'text-purple-300' : 'text-purple-700'} uppercase tracking-wider`}>Fecha</th>
                      <th className={`px-4 py-3 text-left text-xs font-semibold ${isDark ? 'text-purple-300' : 'text-purple-700'} uppercase tracking-wider`}>Cliente</th>
                      <th className={`px-4 py-3 text-left text-xs font-semibold ${isDark ? 'text-purple-300' : 'text-purple-700'} uppercase tracking-wider`}>Campaña</th>
                      <th className={`px-4 py-3 text-left text-xs font-semibold ${isDark ? 'text-purple-300' : 'text-purple-700'} uppercase tracking-wider`}>Marca</th>
                      <th className={`px-4 py-3 text-left text-xs font-semibold ${isDark ? 'text-purple-300' : 'text-purple-700'} uppercase tracking-wider`}>Presupuesto</th>
                      {!PERIODOS_LIBRES && (
                        <th className={`px-4 py-3 text-left text-xs font-semibold ${isDark ? 'text-purple-300' : 'text-purple-700'} uppercase tracking-wider`}>Tipo</th>
                      )}
                      <th className={`px-4 py-3 text-left text-xs font-semibold ${isDark ? 'text-purple-300' : 'text-purple-700'} uppercase tracking-wider`}>Inicio</th>
                      <th className={`px-4 py-3 text-left text-xs font-semibold ${isDark ? 'text-purple-300' : 'text-purple-700'} uppercase tracking-wider`}>Fin</th>
                      <th className={`px-4 py-3 text-left text-xs font-semibold ${isDark ? 'text-purple-300' : 'text-purple-700'} uppercase tracking-wider`}>Asignado</th>
                      <th className={`px-4 py-3 text-left text-xs font-semibold ${isDark ? 'text-purple-300' : 'text-purple-700'} uppercase tracking-wider`}>Status</th>
                      <th className={`px-4 py-3 text-left text-xs font-semibold ${isDark ? 'text-purple-300' : 'text-purple-700'} uppercase tracking-wider`}></th>
                    </tr>
                  </thead>
                  <tbody>
                    {groupedData ? (
                      groupedData.map(([groupName, items]) => (
                        <React.Fragment key={`group-${groupName}`}>
                          <GroupHeader
                            groupName={groupName}
                            count={items.length}
                            expanded={expandedGroups.has(groupName)}
                            onToggle={() => toggleGroup(groupName)}
                            isDark={isDark}
                          />
                          {expandedGroups.has(groupName) && items.map((item, idx) => (
                            <SolicitudRow
                              key={`sol-${item.id}-${idx}`}
                              item={item}
                              index={idx}
                              isDark={isDark}
                              canEditPerm={permissions.canEditSolicitudes}
                              canAtenderPerm={permissions.canAtenderSolicitudes}
                              canDeletePerm={permissions.canDeleteSolicitudes}
                              canChangeEstadoPerm={permissions.canChangeEstadoSolicitud}
                              onView={handleRowView}
                              onEdit={handleRowEdit}
                              onAtender={handleRowAtender}
                              onStatus={handleRowStatus}
                              onDelete={handleRowDelete}
                            />
                          ))}
                        </React.Fragment>
                      ))
                    ) : (
                      filasTabla.map((item, idx) => (
                        <SolicitudRow
                          key={`sol-${item.id}-${idx}`}
                          item={item}
                          index={idx}
                          isDark={isDark}
                          canEditPerm={permissions.canEditSolicitudes}
                          canAtenderPerm={permissions.canAtenderSolicitudes}
                          canDeletePerm={permissions.canDeleteSolicitudes}
                          canChangeEstadoPerm={permissions.canChangeEstadoSolicitud}
                          onView={handleRowView}
                          onEdit={handleRowEdit}
                          onAtender={handleRowAtender}
                          onStatus={handleRowStatus}
                          onDelete={handleRowDelete}
                        />
                      ))
                    )}
                    {filteredData.length === 0 && !groupedData && (
                      <tr>
                        <td colSpan={9} className="px-4 py-12 text-center">
                          <div className="flex flex-col items-center gap-3">
                            <div className={`inline-flex items-center justify-center w-12 h-12 rounded-full ${isDark ? 'bg-purple-500/10' : 'bg-purple-50'}`}>
                              <FileText className={`w-6 h-6 ${isDark ? 'text-purple-400' : 'text-purple-600'}`} />
                            </div>
                            <span className={`${isDark ? 'text-zinc-500' : 'text-gray-400'} text-sm`}>No se encontraron cotizaciones</span>
                          </div>
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>

              {/* Pagination */}
              {!groupBy && data?.pagination && totalPages > 1 && (
                <div className={`flex items-center justify-between border-t px-4 py-3 ${isDark ? 'border-purple-500/20 bg-gradient-to-r from-purple-900/20 via-transparent to-fuchsia-900/20' : 'border-purple-200 bg-gradient-to-r from-purple-50/50 via-transparent to-fuchsia-50/50'}`}>
                  <span className={`text-sm ${isDark ? 'text-purple-300/70' : 'text-purple-600/70'}`}>
                    Página <span className={`font-semibold ${isDark ? 'text-purple-300' : 'text-purple-700'}`}>{pageActual}</span> de <span className={`font-semibold ${isDark ? 'text-purple-300' : 'text-purple-700'}`}>{totalPages}</span>
                    <span className={`ml-2 ${isDark ? 'text-purple-300/50' : 'text-purple-600/50'}`}>({total} total)</span>
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      onClick={() => setPage(Math.max(1, pageActual - 1))}
                      disabled={pageActual === 1}
                      className={`px-4 py-2 rounded-lg border text-sm font-medium disabled:opacity-40 disabled:cursor-not-allowed transition-all ${isDark ? 'border-purple-500/30 bg-purple-500/10 text-purple-300 hover:bg-purple-500/20 hover:border-purple-500/50' : 'border-purple-200 bg-purple-50 text-purple-700 hover:bg-purple-100 hover:border-purple-300'}`}
                    >
                      Anterior
                    </button>
                    <button
                      onClick={() => setPage(Math.min(totalPages, pageActual + 1))}
                      disabled={pageActual === totalPages}
                      className={`px-4 py-2 rounded-lg border text-sm font-medium disabled:opacity-40 disabled:cursor-not-allowed transition-all ${isDark ? 'border-purple-500/30 bg-purple-500/10 text-purple-300 hover:bg-purple-500/20 hover:border-purple-500/50' : 'border-purple-200 bg-purple-50 text-purple-700 hover:bg-purple-100 hover:border-purple-300'}`}
                    >
                      Siguiente
                    </button>
                  </div>
                </div>
              )}

              {/* Grouped data info */}
              {groupBy && (
                <div className={`flex items-center justify-between px-4 py-3 border-t ${isDark ? 'border-purple-500/20' : 'border-purple-200'}`}>
                  <span className={`text-xs ${isDark ? 'text-zinc-500' : 'text-gray-400'}`}>
                    Mostrando {data?.data?.length || 0} solicitudes agrupadas
                  </span>
                </div>
              )}
            </>
          )}
        </div>
        )}
      </div>

      {/* Rechazo Confirmation Modal — NO elimina, solo marca status='Rechazada'
          (el back libera reservas y oculta del listado). */}
      {deleteId && (
        <div className={`fixed inset-0 ${isDark ? 'bg-black/70' : 'bg-black/40'} flex items-center justify-center z-50 p-3 sm:p-4`}>
          <div className={`${isDark ? 'bg-zinc-900 border-zinc-700' : 'bg-white border-gray-200'} border rounded-2xl p-4 sm:p-6 w-full max-w-md max-h-[calc(100dvh-1.5rem)] overflow-y-auto`}>
            <h3 className={`text-lg font-semibold ${isDark ? 'text-white' : 'text-gray-900'} mb-2`}>Rechazar cotización</h3>
            <p className={`${isDark ? 'text-zinc-400' : 'text-gray-500'} mb-6`}>
              Esto cambiara el status a <strong>Rechazada</strong> y liberara las reservas asociadas.
              La solicitud no se borra: puedes verla filtrando por status &ldquo;Rechazada&rdquo;.
            </p>
            <div className="flex flex-wrap justify-end gap-2 sm:gap-3">
              <button
                onClick={() => setDeleteId(null)}
                className={`px-4 py-2 rounded-lg text-sm border ${isDark ? 'bg-zinc-800 text-zinc-300 hover:bg-zinc-700 border-zinc-700' : 'bg-gray-100 text-gray-700 hover:bg-gray-200 border-gray-200'}`}
              >
                Cancelar
              </button>
              <button
                onClick={() => deleteMutation.mutate(deleteId)}
                disabled={deleteMutation.isPending}
                className="px-4 py-2 rounded-lg bg-red-600 text-white text-sm hover:bg-red-700 disabled:opacity-50"
              >
                {deleteMutation.isPending ? 'Rechazando...' : 'Rechazar'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Create Solicitud Modal — lazy-mount: solo existe en el árbol cuando
          showCreateModal=true. Evita que sus useQuery/useState corran en background. */}
      {showCreateModal && (
        <CreateSolicitudModal
          isOpen={showCreateModal}
          onClose={() => setShowCreateModal(false)}
        />
      )}

      {/* Edit Solicitud Modal — mismo patrón de lazy-mount. */}
      {editSolicitud && (
        <CreateSolicitudModal
          isOpen={!!editSolicitud}
          onClose={() => setEditSolicitud(null)}
          editSolicitudId={editSolicitud.id}
        />
      )}

      {/* View Solicitud Modal */}
      <ViewSolicitudModal
        isOpen={!!viewSolicitudId}
        onClose={() => setViewSolicitudId(null)}
        solicitudId={viewSolicitudId}
        onEdit={permissions.canEditSolicitudes ? () => {
          const sol = data?.data?.find((s: Solicitud) => s.id === viewSolicitudId);
          if (sol) { setViewSolicitudId(null); setEditSolicitud(sol); }
        } : undefined}
        onAtender={permissions.canAtenderSolicitudes ? () => {
          const sol = data?.data?.find((s: Solicitud) => s.id === viewSolicitudId);
          if (sol) { setViewSolicitudId(null); setAtenderSolicitud(sol); }
        } : undefined}
        onStatus={() => {
          const sol = data?.data?.find((s: Solicitud) => s.id === viewSolicitudId);
          if (sol) { setViewSolicitudId(null); setStatusSolicitud(sol); }
        }}
        canEdit={(() => {
          const sol = data?.data?.find((s: Solicitud) => s.id === viewSolicitudId);
          if (!sol) return false;
          return sol.status !== 'Desactivada' && sol.status !== 'Aprobada' && sol.status !== 'Atendida';
        })()}
        canAtender={(() => {
          const sol = data?.data?.find((s: Solicitud) => s.id === viewSolicitudId);
          return sol?.status === 'Aprobada';
        })()}
      />

      {/* Status Modal */}
      <StatusModal
        isOpen={!!statusSolicitud}
        onClose={() => setStatusSolicitud(null)}
        solicitud={statusSolicitud}
        onStatusChange={() => {
          queryClient.invalidateQueries({ queryKey: ['solicitudes'] });
          queryClient.invalidateQueries({ queryKey: ['solicitudes-stats'] });
          setStatusSolicitud(null);
        }}
        statusReadOnly={!permissions.canChangeEstadoSolicitud || statusSolicitud?.status === 'Atendida'}
      />

      {/* Atender Modal */}
      <AtenderModal
        isOpen={!!atenderSolicitud}
        onClose={() => setAtenderSolicitud(null)}
        solicitud={atenderSolicitud}
        onSuccess={() => {
          queryClient.invalidateQueries({ queryKey: ['solicitudes'] });
          queryClient.invalidateQueries({ queryKey: ['solicitudes-stats'] });
        }}
      />
    </div>
  );
}
