import { useParams, useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { useState, useMemo, useRef } from 'react';
import {
  FileText, Map as MapIcon, Loader2, ChevronDown, ChevronRight,
  Filter, ArrowUpDown, Layers, FileSpreadsheet, X
} from 'lucide-react';
import { GoogleMap, useLoadScript, Marker, Circle, Autocomplete, InfoWindow } from '@react-google-maps/api';
import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, Cell } from 'recharts';
import { formatCurrency, formatDate } from '../../lib/utils';
import { toNum } from '../../utils/excelFormat';
import { descargarExcelCompartir, FMT_ENTERO, FMT_COORD } from '../../utils/excelCompartir';
import { horarioLabel } from '../../lib/periodos';
import { PERIODOS_LIBRES } from '../../config/featureFlags';
import { useThemeStore } from '../../store/themeStore';
// Versionado de circuitos completados (ultima version completada; piezas
// desplazadas/quitadas en gris). Mismos helpers que la Vista Compartir interna.
// Vista del CLIENTE: las piezas en reasignación solo se atenúan en gris, sin
// etiqueta ni leyenda ni columna de estado. Esa explicación vive únicamente en la
// Vista Compartir interna del asesor.
import { ConVersion, esNoVigente, leyendaVersion, MAPA_GRIS } from './versionCompletado';
// Origen en campañas: azul = se vino de la propuesta en el pase a ventas,
// verde = se agrego despues dentro de la campaña.
import {
  ConOrigen, origenColor, origenTexto, origenDe, tieneOrigen, contarPorOrigen,
  excelFondoOrigen, pdfEstiloCompartir, ORIGEN_COLOR, ORIGEN_LABEL, ORIGEN_LEYENDA, PDF_ORIGEN_FONDO,
} from './origenReserva';
import { UdcReservadosTable } from './UdcReservadosTable';
import type { InventarioReservado as SvcInventarioReservado } from '../../services/propuestas.service';

// Config UNICA de Google Maps (mismo id/key/libraries en toda la app) para
// que el script se inyecte una sola vez. Ver src/config/googleMaps.ts.
import { GOOGLE_MAPS_LOADER_OPTIONS } from '../../config/googleMaps';
import { MARCA, rgb } from '../../config/marca';
import type { ResultadoAudiencia } from '../../services/audiencia.service';
import { AudienciaSeccion, InsigniaUbicacion } from '../audiencia/AudienciaSeccion';
import { agregarPaginaAudiencia } from '../audiencia/pdfAudiencia';
import { colorImpactos, fmtEntero, fmtFrecuencia, ESCALA_IMPACTOS } from '../audiencia/formato';
import { MiniaturaSitio } from './fichasProveedor';
import { useFichaLightbox } from './useFichaLightbox';
import { agregarFichasInventario } from './pdfFichas';
import { mostrarOperacion } from '../../lib/articuloManual';

// Paleta de marca (config/marca.ts)
const COLOR_PRIMARIO = MARCA.colores.primario;
const COLOR_ACENTO = MARCA.colores.acento;
const COLOR_OSCURO = MARCA.colores.oscuro;
const COLOR_CLARO = MARCA.colores.claro;
const COLOR_ACENTO_CLARO = MARCA.colores.acentoClaro;

// Estilos de mapa (claro)
const MAPA_ESTILOS = [
  { elementType: 'geometry', stylers: [{ color: '#f5f5f5' }] },
  { elementType: 'labels.icon', stylers: [{ visibility: 'off' }] },
  { elementType: 'labels.text.stroke', stylers: [{ color: '#ffffff' }] },
  { elementType: 'labels.text.fill', stylers: [{ color: '#616161' }] },
  { featureType: 'administrative.land_parcel', elementType: 'labels.text.fill', stylers: [{ color: '#bdbdbd' }] },
  { featureType: 'poi', elementType: 'geometry', stylers: [{ color: '#eeeeee' }] },
  { featureType: 'poi', elementType: 'labels.text.fill', stylers: [{ color: '#757575' }] },
  { featureType: 'poi.park', elementType: 'geometry', stylers: [{ color: '#c5e8c5' }] },
  { featureType: 'poi.park', elementType: 'labels.text.fill', stylers: [{ color: '#6B9A76' }] },
  { featureType: 'road', elementType: 'geometry', stylers: [{ color: '#ffffff' }] },
  { featureType: 'road.arterial', elementType: 'labels.text.fill', stylers: [{ color: '#757575' }] },
  { featureType: 'road.highway', elementType: 'geometry', stylers: [{ color: '#dadada' }] },
  { featureType: 'road.highway', elementType: 'labels.text.fill', stylers: [{ color: '#616161' }] },
  { featureType: 'road.local', elementType: 'labels.text.fill', stylers: [{ color: '#9e9e9e' }] },
  { featureType: 'transit.line', elementType: 'geometry', stylers: [{ color: '#e5e5e5' }] },
  { featureType: 'transit.station', elementType: 'geometry', stylers: [{ color: '#eeeeee' }] },
  { featureType: 'water', elementType: 'geometry', stylers: [{ color: '#c9e4f5' }] },
  { featureType: 'water', elementType: 'labels.text.fill', stylers: [{ color: '#4A6FA5' }] },
];

interface InventarioReservado extends ConVersion, ConOrigen {
  solicitud_caras_id?: number | null;
  id: number;
  codigo_unico: string;
  mueble: string | null;
  estado: string | null;
  municipio: string | null;
  ubicacion: string | null;
  tipo_de_cara: string | null;
  caras_totales: number;
  caras_bonificadas: number;
  caras_renta: number;
  latitud: number;
  longitud: number;
  plaza: string | null;
  articulo: string | null;
  tipo_de_mueble: string | null;
  tarifa_publica: number | null;
  tarifa_bruta_sc?: number | null; // tarifa publica SIN descuento (costo/caras) — para inversion bruta
  numero_catorcena?: number | null;
  anio_catorcena?: number | null;
  inicio_periodo?: string | null;
  fin_periodo?: string | null;
  // Horario diario del circuito digital (feature Horario inicio/fin). null si no aplica.
  hora_inicio?: string | null;
  hora_fin?: string | null;
  formato?: string | null;
  tradicional_digital?: string | null;
  // Ficha y métricas del operador (por cara; las suma el back, no el front).
  cto?: string | null;
  imagen_url?: string | null;
  ficha_url?: string | null;
  aud_impactos?: number | null;
  aud_alcance?: number | null;
  aud_frecuencia?: number | string | null;
  aud_nivel?: string | null;
}

// Tarifa BRUTA por cara (costo/caras). tarifa_publica viene diluido por las
// bonificadas; inversion correcta = tarifa_bruta_sc x caras_totales (= costo bruto).
// Multiplicar tarifa_publica x caras_renta contaba doble la bonificacion (bug $299).
function tarifaBruta(item: InventarioReservado): number {
  return Number(item.tarifa_bruta_sc) || Number(item.tarifa_publica) || 0;
}
function inversionBruta(item: InventarioReservado): number {
  return tarifaBruta(item) * (Number(item.caras_totales) || 0);
}

interface PublicPropuestaData {
  propuesta: {
    id: number;
    status: string;
    descripcion: string;
    notas: string;
    fecha: string;
    catorcena_inicio: number | null;
    anio_inicio: number | null;
    catorcena_fin: number | null;
    anio_fin: number | null;
  };
  solicitud: { cuic: string; cliente: string; razon_social: string; unidad_negocio: string; marca_nombre: string; asesor: string; agencia: string; producto_nombre: string; categoria_nombre: string } | null;
  cotizacion: { nombre_campania: string; fecha_inicio: string; fecha_fin: string; numero_caras: number; bonificacion: number; precio: number; tipo_periodo?: string } | null;
  campania: { id: number; nombre: string; status: string } | null;
  caras: { caras: number; bonificacion: number; tarifa_publica: number }[];
  inventario: InventarioReservado[];
  /** Interruptor "Mostrar métricas de audiencia" (lo decide el asesor al compartir). */
  audiencia_visible?: boolean;
  /** Servicio único de audiencia sobre lo reservado/vendido. null si no se muestra. */
  audiencia?: ResultadoAudiencia | null;
}

interface POIMarker {
  id: string;
  position: { lat: number; lng: number };
  name: string;
  range: number;
}

// Advanced filter types
type FilterOperator = '=' | '!=' | 'contains' | 'not_contains' | '>' | '<' | '>=' | '<=';

interface FilterCondition {
  id: string;
  field: string;
  operator: FilterOperator;
  value: string;
}

interface FilterFieldConfig {
  field: string;
  label: string;
  type: 'string' | 'number';
}

const FILTER_FIELDS_TODOS: FilterFieldConfig[] = [
  { field: 'codigo_unico', label: 'Codigo', type: 'string' },
  { field: 'plaza', label: 'Plaza', type: 'string' },
  { field: 'tipo_de_cara', label: 'Tipo', type: 'string' },
  { field: 'formato', label: 'Formato', type: 'string' },
  { field: 'articulo', label: 'Operación', type: 'string' },
  { field: 'numero_catorcena', label: 'Catorcena', type: 'number' },
  { field: 'caras_totales', label: 'Caras', type: 'number' },
  { field: 'tarifa_publica', label: 'Tarifa', type: 'number' },
];
// PERIODOS_LIBRES: sin catorcenas el campo llega null → el filtro "Catorcena" no aplica.
const FILTER_FIELDS: FilterFieldConfig[] = FILTER_FIELDS_TODOS.filter(f => !(PERIODOS_LIBRES && f.field === 'numero_catorcena'));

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

// Resumen types
interface ResumenArticuloGroup {
  articulo: string;
  /** Llave del circuito y su nombre: "Circuito N · formato · operación". */
  clave: string;
  circuito: string;
  items: InventarioReservado[];
  totalCaras: number;
  totalBonificadas: number;
  totalInversion: number;
  formatos: string[];
  tipos: string[];
  plazas: string[];
}

interface ResumenCatorcenaGroup {
  catorcena: string;
  articulos: ResumenArticuloGroup[];
  totalCaras: number;
  totalBonificadas: number;
  totalInversion: number;
  fechaInicio: string | null;
  fechaFin: string | null;
}

const MESES_LABEL = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];

function formatInicioPeriodo(item: InventarioReservado, tipoPeriodo?: string): string {
  // El periodo (catorcena vs mes) lo manda el tipoPeriodo de la propuesta.
  // Los circuitos digitales son catorcenales y deben mostrar su catorcena —
  // NO forzar a mes. (Ticket #414.)
  if (tipoPeriodo === 'mensual' && item.inicio_periodo) {
    const parts = item.inicio_periodo.split('-');
    if (parts.length >= 2) {
      const m = parseInt(parts[1]);
      return `${MESES_LABEL[m - 1]} ${parts[0]}`;
    }
  }
  if (item.numero_catorcena && item.anio_catorcena) {
    return `Cat ${item.numero_catorcena} / ${item.anio_catorcena}`;
  }
  return 'Sin asignar';
}

function applyFilters(data: InventarioReservado[], filters: FilterCondition[]): InventarioReservado[] {
  if (filters.length === 0) return data;
  return data.filter(item => {
    return filters.every(filter => {
      const fieldValue = (item as unknown as Record<string, unknown>)[filter.field];
      const filterValue = filter.value;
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
    });
  });
}

// Fetch from public endpoint
async function fetchPublicPropuesta(id: number): Promise<PublicPropuestaData> {
  const API_URL = import.meta.env.VITE_API_URL || 'http://localhost:3000';
  const response = await fetch(`${API_URL}/public/propuestas/${id}`);
  const data = await response.json();
  if (!data.success) throw new Error(data.error);
  return data.data;
}

export function ClientePropuestaPage() {
  const isDark = false;
  const { id } = useParams<{ id: string }>();
  const [searchParams] = useSearchParams();
  const propuestaId = id ? parseInt(id, 10) : 0;
  const mapRef = useRef<google.maps.Map | null>(null);
  const autocompleteRef = useRef<google.maps.places.Autocomplete | null>(null);

  // Parse initial filter state from URL params
  const initialCatorcenas = useMemo(() => {
    const param = searchParams.get('catorcenas');
    return param ? new Set(param.split(',')) : new Set<string>();
  }, []);
  const initialFilters = useMemo(() => {
    const param = searchParams.get('filters');
    if (!param) return [];
    try {
      const parsed = JSON.parse(param) as { field: string; operator: FilterOperator; value: string }[];
      return parsed.map((f, i) => ({ id: `filter-url-${i}`, ...f }));
    } catch { return []; }
  }, []);
  const initialFilterText = searchParams.get('q') || '';
  const initialFilterPeriodo = searchParams.get('periodo') || '';

  // States
  const [expandedResumen, setExpandedResumen] = useState<Set<string>>(new Set());
  const [filterText, setFilterText] = useState(initialFilterText);
  const [filterPeriodo, setFilterPeriodo] = useState(initialFilterPeriodo);
  const [sortField, setSortField] = useState<string>('');
  const [sortOrder, setSortOrder] = useState<'asc' | 'desc'>('asc');
  const [poiMarkers, setPoiMarkers] = useState<POIMarker[]>([]);
  const [searchRange, setSearchRange] = useState(300);
  const [poiSearch, setPoiSearch] = useState('');
  const [selectedMarker, setSelectedMarker] = useState<InventarioReservado | null>(null);
  const [selectedCatorcenas, setSelectedCatorcenas] = useState<Set<string>>(initialCatorcenas);

  // Advanced filter states
  const [filters, setFilters] = useState<FilterCondition[]>(initialFilters);
  const [showFilters, setShowFilters] = useState(initialFilters.length > 0);
  const [selectedItems, setSelectedItems] = useState<Set<number>>(new Set());

  const { isLoaded } = useLoadScript(GOOGLE_MAPS_LOADER_OPTIONS);

  const { data, isLoading, error } = useQuery({
    queryKey: ['public-propuesta', propuestaId],
    queryFn: () => fetchPublicPropuesta(propuestaId),
    enabled: propuestaId > 0,
  });
  const { abrir: abrirFicha, nodo: lightboxFicha } = useFichaLightbox();
  const verAudiencia = !!data?.audiencia_visible;
  // Pines por impactos (solo presentación: el color escala con el dato del operador).
  const [pinesPorImpactos, setPinesPorImpactos] = useState(false);
  const maxImpactosPin = useMemo(
    () => Math.max(0, ...((data?.inventario || []).map(i => Number(i.aud_impactos) || 0))),
    [data?.inventario],
  );

  const inventario = data?.inventario || [];
  // PERIODOS_LIBRES: todo es 'mensual' (fechas libres) → meses, nunca "Cat N / AAAA".
  const tipoPeriodo = PERIODOS_LIBRES ? 'mensual' : ((data?.cotizacion as any)?.tipo_periodo || 'catorcena');
  // UDC (aeropuerto AICM): el payload público no trae sap_database, así que lo
  // detectamos por el inventario (plaza AICM). En UDC se muestra la ficha técnica
  // (UdcReservadosTable) y se oculta el mapa de ubicaciones (sin geo).
  const esUDC = inventario.length > 0 && inventario.some(i => (i.plaza || '').toUpperCase() === 'AICM');

  // Leyenda de contexto: la decide el punto de entrada — el enlace compartido
  // desde Campañas trae ?ctx=campana ("Circuitos Confirmados"); sin él, es una
  // propuesta compartida ("Circuitos Muestra"). Aplica en UI, PDF (pie de TODAS
  // las páginas, no removible) y Excel.
  const esCampana = searchParams.get('ctx') === 'campana';
  // Mismo folio que la Vista Compartir interna (lista, PDF y encabezado).
  const folio = data?.campania?.id ?? propuestaId;
  const leyendaCircuitos = esCampana ? 'Circuitos Confirmados' : 'Circuitos Muestra';

  // Colorear por origen SOLO en campañas y solo si el backend pudo clasificar
  // (hay foto del pase a ventas). En propuestas no aplica.
  const mostrarOrigen = esCampana && tieneOrigen(inventario);

  // Master catorcena-filtered inventario (affects KPIs, charts, map, resumen)
  const catorcenaFilteredInventario = useMemo(() => {
    if (!inventario.length) return inventario;
    if (selectedCatorcenas.size === 0) return inventario;
    return inventario.filter(i => {
      if (tipoPeriodo === 'mensual' && i.inicio_periodo) {
        return selectedCatorcenas.has(i.inicio_periodo.substring(0, 7));
      }
      if (i.numero_catorcena && i.anio_catorcena) {
        const key = `${i.anio_catorcena}-${i.numero_catorcena}`;
        return selectedCatorcenas.has(key);
      }
      return false;
    });
  }, [inventario, selectedCatorcenas, tipoPeriodo]);

  // Computed data
  const kpis = useMemo(() => {
    if (!data || catorcenaFilteredInventario.length === 0) return { total: 0, renta: 0, bonificadas: 0, inversion: 0 };

    // Calculate from actual reserved/sold inventory (real data)
    const renta = catorcenaFilteredInventario.reduce((sum, i) => sum + Number(i.caras_renta || 0), 0);
    const bonificadas = catorcenaFilteredInventario.reduce((sum, i) => sum + Number(i.caras_bonificadas || 0), 0);
    const total = renta + bonificadas;
    const inversion = catorcenaFilteredInventario.reduce((sum, i) => sum + inversionBruta(i), 0);

    return { total, renta, bonificadas, inversion };
  }, [data, catorcenaFilteredInventario]);

  // Available periods for dropdown
  const periodoOptions = useMemo(() => {
    const set = new Map<string, string>();
    if (tipoPeriodo === 'mensual') {
      inventario.forEach(i => {
        if (i.inicio_periodo) {
          const key = i.inicio_periodo.substring(0, 7); // "YYYY-MM"
          if (!set.has(key)) {
            const parts = i.inicio_periodo.split('-');
            set.set(key, parts.length >= 2 ? `${MESES_LABEL[parseInt(parts[1]) - 1]} ${parts[0]}` : key);
          }
        }
      });
    } else {
      inventario.forEach(i => {
        if (i.numero_catorcena && i.anio_catorcena) {
          const key = `${i.anio_catorcena}-${i.numero_catorcena}`;
          if (!set.has(key)) set.set(key, `Cat ${i.numero_catorcena} / ${i.anio_catorcena}`);
        }
      });
    }
    return Array.from(set.entries()).map(([value, label]) => ({ value, label })).sort((a, b) => a.value.localeCompare(b.value));
  }, [inventario, tipoPeriodo]);

  // Filtered inventario (used by resumen)
  const filteredInventario = useMemo(() => {
    let filtered = catorcenaFilteredInventario;
    if (filterPeriodo) {
      if (tipoPeriodo === 'mensual') {
        filtered = filtered.filter(i => i.inicio_periodo?.substring(0, 7) === filterPeriodo);
      } else {
        const [year, num] = filterPeriodo.split('-').map(Number);
        filtered = filtered.filter(i => i.numero_catorcena === num && i.anio_catorcena === year);
      }
    }
    if (filters.length > 0) {
      filtered = applyFilters(filtered, filters);
    }
    if (filterText) {
      const search = filterText.toLowerCase();
      filtered = filtered.filter(i =>
        i.codigo_unico?.toLowerCase().includes(search) ||
        i.plaza?.toLowerCase().includes(search) ||
        i.ubicacion?.toLowerCase().includes(search) ||
        i.mueble?.toLowerCase().includes(search) ||
        i.formato?.toLowerCase().includes(search) ||
        i.articulo?.toLowerCase().includes(search)
      );
    }
    if (sortField) {
      filtered = [...filtered].sort((a, b) => {
        const aVal = String(a[sortField as keyof InventarioReservado] || '');
        const bVal = String(b[sortField as keyof InventarioReservado] || '');
        return sortOrder === 'asc' ? aVal.localeCompare(bVal) : bVal.localeCompare(aVal);
      });
    }
    return filtered;
  }, [catorcenaFilteredInventario, filters, filterText, filterPeriodo, sortField, sortOrder]);

  // Circuitos numerados como en la propuesta (orden de creación), sobre TODO el inventario.
  const numeroCircuito = useMemo(() => {
    const ids = [...new Set((data?.inventario || []).map(i => i.solicitud_caras_id).filter((x): x is number => !!x))].sort((a, b) => a - b);
    return new Map(ids.map((id, i) => [id, i + 1]));
  }, [data?.inventario]);
  const claveCircuito = (item: InventarioReservado) => item.solicitud_caras_id
    ? `sc:${String(numeroCircuito.get(item.solicitud_caras_id) ?? 0).padStart(4, '0')}`
    : `art:${item.articulo || 'Sin operación'}`;
  const etiquetaCircuito = (item?: InventarioReservado): string => {
    if (!item) return 'Circuito';
    const n = item.solicitud_caras_id ? numeroCircuito.get(item.solicitud_caras_id) : undefined;
    return [n ? `Circuito ${n}` : 'Circuito', item.formato || item.mueble, mostrarOperacion(item.articulo)].filter(Boolean).join(' · ');
  };

  // Resumen de Caras (grouped by catorcena > circuito from filtered data)
  const resumenCaras = useMemo((): ResumenCatorcenaGroup[] => {
    if (filteredInventario.length === 0) return [];

    const catorcenaMap = new Map<string, Map<string, InventarioReservado[]>>();

    // Un grupo por circuito (dos circuitos pueden compartir operación).
    filteredInventario.forEach(item => {
      const catKey = formatInicioPeriodo(item, tipoPeriodo);
      const artKey = claveCircuito(item);
      if (!catorcenaMap.has(catKey)) catorcenaMap.set(catKey, new Map());
      const artMap = catorcenaMap.get(catKey)!;
      if (!artMap.has(artKey)) artMap.set(artKey, []);
      artMap.get(artKey)!.push(item);
    });

    return Array.from(catorcenaMap.entries()).map(([catorcena, artMap]) => {
      const articulos: ResumenArticuloGroup[] = Array.from(artMap.entries())
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([clave, items]) => ({
        articulo: items[0]?.articulo || 'Sin operación',
        clave,
        circuito: etiquetaCircuito(items[0]),
        items,
        totalCaras: items.reduce((sum, i) => sum + (Number(i.caras_renta) || 0), 0),
        totalBonificadas: items.reduce((sum, i) => sum + (Number(i.caras_bonificadas) || 0), 0),
        totalInversion: items.reduce((sum, i) => sum + inversionBruta(i), 0),
        formatos: [...new Set(items.map(i => i.mueble || 'N/A'))],
        tipos: [...new Set(items.map(i => i.tipo_de_cara || 'N/A'))],
        plazas: [...new Set(items.map(i => i.plaza || 'N/A'))],
      }));

      const allItems = articulos.flatMap(a => a.items);
      const fechas = allItems.map(i => i.inicio_periodo).filter(Boolean).sort() as string[];
      const fechasFin = allItems.map(i => i.fin_periodo).filter(Boolean).sort() as string[];

      return {
        catorcena,
        articulos,
        totalCaras: articulos.reduce((sum, a) => sum + a.totalCaras, 0),
        totalBonificadas: articulos.reduce((sum, a) => sum + (a.totalBonificadas || 0), 0),
        totalInversion: articulos.reduce((sum, a) => sum + a.totalInversion, 0),
        fechaInicio: fechas.length ? fechas[0] : null,
        fechaFin: fechasFin.length ? fechasFin[fechasFin.length - 1] : null,
      };
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filteredInventario, tipoPeriodo, numeroCircuito]);

  const chartCiudades = useMemo(() => {
    const counts: Record<string, number> = {};
    catorcenaFilteredInventario.forEach(i => {
      const ciudad = i.plaza || 'Sin ciudad';
      counts[ciudad] = (counts[ciudad] || 0) + (Number(i.caras_totales) || 0);
    });
    return Object.entries(counts).map(([name, value]) => ({ name, value })).sort((a, b) => b.value - a.value).slice(0, 10);
  }, [catorcenaFilteredInventario]);

  const chartFormatos = useMemo(() => {
    const counts: Record<string, number> = {};
    catorcenaFilteredInventario.forEach(i => {
      const formato = i.mueble || 'Otros';
      counts[formato] = (counts[formato] || 0) + (Number(i.caras_totales) || 0);
    });
    return Object.entries(counts).map(([name, value]) => ({ name, value })).sort((a, b) => b.value - a.value);
  }, [catorcenaFilteredInventario]);

  const mapCenter = useMemo(() => {
    if (catorcenaFilteredInventario.length === 0) return { lat: 20.6597, lng: -103.3496 };
    const validItems = catorcenaFilteredInventario.filter(i => i.latitud && i.longitud);
    if (validItems.length === 0) return { lat: 20.6597, lng: -103.3496 };
    const avgLat = validItems.reduce((sum, i) => sum + i.latitud, 0) / validItems.length;
    const avgLng = validItems.reduce((sum, i) => sum + i.longitud, 0) / validItems.length;
    return { lat: avgLat, lng: avgLng };
  }, [catorcenaFilteredInventario]);

  // Period display helpers
  const periodoInicio = useMemo(() => {
    if (tipoPeriodo === 'mensual' && data?.cotizacion?.fecha_inicio) {
      const parts = data.cotizacion.fecha_inicio.split('-');
      if (parts.length >= 2) return `${MESES_LABEL[parseInt(parts[1]) - 1]} ${parts[0]}`;
    }
    if (data?.propuesta?.catorcena_inicio && data?.propuesta?.anio_inicio) {
      return `Cat ${data.propuesta.catorcena_inicio} / ${data.propuesta.anio_inicio}`;
    }
    const catorcenas = inventario
      .filter(i => i.numero_catorcena && i.anio_catorcena)
      .map(i => ({ num: i.numero_catorcena!, year: i.anio_catorcena! }));
    if (catorcenas.length > 0) {
      const sorted = catorcenas.sort((a, b) => a.year !== b.year ? a.year - b.year : a.num - b.num);
      return `Cat ${sorted[0].num} / ${sorted[0].year}`;
    }
    return 'N/A';
  }, [data, inventario, tipoPeriodo]);

  const periodoFin = useMemo(() => {
    if (tipoPeriodo === 'mensual' && data?.cotizacion?.fecha_fin) {
      const parts = data.cotizacion.fecha_fin.split('-');
      if (parts.length >= 2) return `${MESES_LABEL[parseInt(parts[1]) - 1]} ${parts[0]}`;
    }
    if (data?.propuesta?.catorcena_fin && data?.propuesta?.anio_fin) {
      return `Cat ${data.propuesta.catorcena_fin} / ${data.propuesta.anio_fin}`;
    }
    const catorcenas = inventario
      .filter(i => i.numero_catorcena && i.anio_catorcena)
      .map(i => ({ num: i.numero_catorcena!, year: i.anio_catorcena! }));
    if (catorcenas.length > 0) {
      const sorted = catorcenas.sort((a, b) => a.year !== b.year ? a.year - b.year : a.num - b.num);
      const last = sorted[sorted.length - 1];
      return `Cat ${last.num} / ${last.year}`;
    }
    return 'N/A';
  }, [data, inventario, tipoPeriodo]);

  // Handlers
  const handleDownloadXLSX = () => {
    // Sin columna "Estado" para el cliente: la pieza en reasignación solo va con
    // la fila atenuada en gris.
    // Mismas columnas acordadas que el Excel del mapa: fuera Tipo Cara, Articulo
    // y Tarifa; "Codigo" se llama "Clave única".
    const headers = ['Clave única', 'Plaza', 'Ubicacion', 'Formato', 'Tipo Inventario', 'Caras', 'Periodo', 'Horario', 'Latitud', 'Longitud', ...(mostrarOrigen ? ['Origen'] : [])];
    const filas = inventario.map(i => ({
      noVigente: esNoVigente(i),
      // Tinte azul/verde por origen (solo campañas); el gris de no vigente gana.
      fondoArgb: excelFondoOrigen(i, mostrarOrigen),
      valores: [
        i.codigo_unico, i.plaza, i.ubicacion, i.mueble, i.tradicional_digital || '',
        toNum(i.caras_totales), formatInicioPeriodo(i, tipoPeriodo),
        i.tradicional_digital === 'Digital' ? horarioLabel(i.hora_inicio, i.hora_fin) : '',
        toNum(i.latitud), toNum(i.longitud),
        ...(mostrarOrigen ? [origenTexto(i, true)] : []),
      ],
    }));
    // Fila 1: leyenda de contexto; fila 2: ultima version completada; luego headers.
    descargarExcelCompartir(`reservas_propuesta_${propuestaId}.xlsx`, [{
      nombre: 'Reservas',
      leyenda: leyendaCircuitos,
      subLeyenda: leyendaVersion(inventario) || undefined,
      headers,
      filas,
      // Caras (5), Latitud (8), Longitud (9) como celdas tipo número (corridos al insertar Horario).
      formatos: { 5: FMT_ENTERO, 8: FMT_COORD, 9: FMT_COORD },
    }], mostrarOrigen ? ORIGEN_LEYENDA : undefined)
      .catch(err => console.error('Error generando Excel:', err));
  };

  const handleDownloadKML = () => {
    const placemarks = inventario
      .filter(i => i.latitud && i.longitud)
      .map(i => `
        <Placemark>
          <name>${i.codigo_unico}${mostrarOrigen && origenDe(i) === 'campana' ? ' [Nuevo en campaña]' : ''}</name>
          <description>
            <![CDATA[
              Plaza: ${i.plaza || 'N/A'}<br/>
              Tipo: ${i.tipo_de_cara || 'N/A'}<br/>
              Formato: ${i.mueble || 'N/A'}<br/>
              Caras: ${i.caras_totales}<br/>
              Tarifa: ${formatCurrency(tarifaBruta(i))}
            ]]>
          </description>
          <Point><coordinates>${i.longitud},${i.latitud},0</coordinates></Point>
        </Placemark>
      `).join('');
    const kml = `<?xml version="1.0" encoding="UTF-8"?>
<kml xmlns="http://www.opengis.net/kml/2.2">
  <Document><name>Propuesta ${propuestaId}</name>${placemarks}</Document>
</kml>`;
    const blob = new Blob([kml], { type: 'application/vnd.google-earth.kml+xml' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `propuesta_${propuestaId}.kml`;
    a.click();
  };

  const handleDownloadKMLSelected = () => {
    if (!inventario || selectedItems.size === 0) return;
    const itemsToExport = inventario.filter(i => selectedItems.has(i.id));
    const placemarks = itemsToExport
      .filter(i => i.latitud && i.longitud)
      .map(i => `
        <Placemark>
          <name>${i.codigo_unico}${mostrarOrigen && origenDe(i) === 'campana' ? ' [Nuevo en campaña]' : ''}</name>
          <description><![CDATA[Plaza: ${i.plaza || 'N/A'}<br/>Tipo: ${i.tipo_de_cara || 'N/A'}<br/>Formato: ${i.mueble || 'N/A'}<br/>Caras: ${i.caras_totales}<br/>Tarifa: ${formatCurrency(tarifaBruta(i))}]]></description>
          <Point><coordinates>${i.longitud},${i.latitud},0</coordinates></Point>
        </Placemark>`).join('');
    const kml = `<?xml version="1.0" encoding="UTF-8"?>\n<kml xmlns="http://www.opengis.net/kml/2.2">\n  <Document><name>Propuesta ${propuestaId} - ${selectedItems.size} seleccionados</name>${placemarks}</Document>\n</kml>`;
    const blob = new Blob([kml], { type: 'application/vnd.google-earth.kml+xml' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `propuesta_${propuestaId}_seleccionados.kml`;
    a.click();
  };

  const toggleItemSelection = (id: number) => {
    setSelectedItems(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleGroupSelection = (items: InventarioReservado[]) => {
    const groupIds = items.map(i => i.id);
    const allSelected = groupIds.every(id => selectedItems.has(id));
    setSelectedItems(prev => {
      const next = new Set(prev);
      if (allSelected) {
        groupIds.forEach(id => next.delete(id));
      } else {
        groupIds.forEach(id => next.add(id));
      }
      return next;
    });
  };

  const toggleSelectAll = () => {
    if (!inventario) return;
    if (selectedItems.size === inventario.length) {
      setSelectedItems(new Set());
    } else {
      setSelectedItems(new Set(inventario.map(i => i.id)));
    }
  };

  // PDF de la vista del cliente: mismo formato que el de Compartir Propuesta
  // (encabezado con logo, bloques de cliente/propuesta/métricas, tablas por
  // plaza y formato, fichas técnicas y audiencia). Solo se quita lo interno:
  // la leyenda "Documento Interno", la columna Estado y la explicación del gris
  // de reasignación.
  const handleGeneratePDF = async () => {
    try {
    const { jsPDF } = await import('jspdf');
    const autoTable = (await import('jspdf-autotable')).default;

    const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a3' });
    const marginX = 15;
    const pageWidth = doc.internal.pageSize.getWidth();
    const pageHeight = doc.internal.pageSize.getHeight();
    let y = 15;

    // Colores de marca (config/marca.ts)
    const MARCA_PRIMARIO = rgb(MARCA.colores.primario);
    const MARCA_ACENTO = rgb(MARCA.colores.acento);
    const MARCA_OSCURO = rgb(MARCA.colores.oscuro);
    const WHITE: [number, number, number] = [255, 255, 255];

    // Píldora con la leyenda de contexto: ámbar = Circuitos Muestra, acento =
    // Circuitos Confirmados. Header (pág. 1) y pie de TODAS las páginas.
    const LEY_BG: [number, number, number] = esCampana ? MARCA_ACENTO : [255, 193, 7];
    const LEY_TX: [number, number, number] = esCampana ? WHITE : [102, 60, 0];
    const drawLeyendaPill = (centerX: number, topY: number) => {
      doc.setFontSize(8);
      doc.setFont('helvetica', 'bold');
      const h = 5.6;
      const w = doc.getTextWidth(leyendaCircuitos) + 8;
      doc.setFillColor(...LEY_BG);
      doc.roundedRect(centerX - w / 2, topY, w, h, h / 2, h / 2, 'F');
      doc.setTextColor(...LEY_TX);
      doc.text(leyendaCircuitos, centerX, topY + h / 2 + 1.2, { align: 'center' });
      return w;
    };

    // Header blanco con barras de marca
    doc.setFillColor(...WHITE);
    doc.rect(0, 0, pageWidth, 30, 'F');
    doc.setFillColor(...MARCA_ACENTO);
    doc.rect(0, 0, pageWidth, 3, 'F');
    doc.setFillColor(...MARCA_PRIMARIO);
    doc.rect(0, 27, pageWidth, 3, 'F');

    // Logo con su proporción
    try {
      const logoImg = new Image();
      logoImg.src = MARCA.logoUrl;
      await new Promise((resolve, reject) => {
        logoImg.onload = resolve;
        logoImg.onerror = reject;
        setTimeout(resolve, 1000);
      });
      if (logoImg.complete && logoImg.naturalWidth > 0) {
        const aspectRatio = logoImg.naturalWidth / logoImg.naturalHeight;
        const logoHeight = 18;
        doc.addImage(logoImg, 'PNG', marginX, 6, logoHeight * aspectRatio, logoHeight);
      }
    } catch {
      doc.setFontSize(18);
      doc.setFont('helvetica', 'bold');
      doc.setTextColor(...MARCA_PRIMARIO);
      doc.text(MARCA.nombre, marginX, 18);
    }

    doc.setFontSize(14);
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(...MARCA_OSCURO);
    doc.text('PROPUESTA DE CAMPAÑA PUBLICITARIA', pageWidth / 2, 14, { align: 'center' });
    drawLeyendaPill(pageWidth / 2, 16.2);

    const fechaActual = new Date().toLocaleDateString('es-MX', { year: 'numeric', month: 'long', day: 'numeric' });
    doc.setFontSize(8);
    doc.setFont('helvetica', 'normal');
    doc.setTextColor(80, 80, 80);
    doc.text(fechaActual, pageWidth - marginX, 10, { align: 'right' });
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(...MARCA_PRIMARIO);
    doc.text(`Propuesta #${folio}`, pageWidth - marginX, 16, { align: 'right' });

    const clientViewUrl = `${window.location.origin}/cliente/propuesta/${propuestaId}${esCampana ? '?ctx=campana' : ''}`;
    doc.setFillColor(...MARCA_ACENTO);
    doc.roundedRect(pageWidth - marginX - 45, 19, 45, 6, 1, 1, 'F');
    doc.setFontSize(7);
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(...WHITE);
    doc.textWithLink('Ver propuesta en línea >', pageWidth - marginX - 43, 23, { url: clientViewUrl });

    y = 38;

    // Información del cliente
    doc.setFillColor(...MARCA_PRIMARIO);
    doc.rect(marginX, y, pageWidth - marginX * 2, 7, 'F');
    doc.setFontSize(10);
    doc.setTextColor(...WHITE);
    doc.text('INFORMACIÓN DEL CLIENTE', marginX + 5, y + 5);
    y += 12;

    const clientFields = [
      ['Cliente', data?.solicitud?.cliente || 'N/A'],
      ['Razón Social', data?.solicitud?.razon_social || 'N/A'],
      ['Marca', data?.solicitud?.marca_nombre || 'N/A'],
      ['Asesor', data?.solicitud?.asesor || 'N/A'],
      ['Agencia', data?.solicitud?.agencia || 'N/A'],
    ];
    doc.setFontSize(9);
    clientFields.forEach(([label, value], idx) => {
      const x = marginX + (idx % 3) * 95;
      const row = Math.floor(idx / 3);
      doc.setFont('helvetica', 'bold');
      doc.setTextColor(...MARCA_PRIMARIO);
      doc.text(`${label}:`, x, y + row * 7);
      doc.setFont('helvetica', 'normal');
      doc.setTextColor(60, 60, 60);
      doc.text(String(value), x + 30, y + row * 7);
    });
    y += 22;

    // Datos de la propuesta
    doc.setFillColor(...MARCA_PRIMARIO);
    doc.rect(marginX, y, pageWidth - marginX * 2, 7, 'F');
    doc.setTextColor(...WHITE);
    doc.text('DATOS DE LA PROPUESTA', marginX + 5, y + 5);
    y += 12;

    doc.setFont('helvetica', 'bold');
    doc.setTextColor(...MARCA_PRIMARIO);
    doc.text('Nombre Campaña:', marginX, y);
    doc.setFont('helvetica', 'normal');
    doc.setTextColor(60, 60, 60);
    doc.text(data?.cotizacion?.nombre_campania || 'N/A', marginX + 40, y);

    let periodoText: string | null = null;
    if (tipoPeriodo === 'mensual') {
      const fi = data?.cotizacion?.fecha_inicio;
      const ff = data?.cotizacion?.fecha_fin;
      if (fi && ff) {
        const partsI = String(fi).split(/[-T]/);
        const partsF = String(ff).split(/[-T]/);
        if (partsI.length >= 2 && partsF.length >= 2) {
          const monthI = parseInt(partsI[1]);
          const monthF = parseInt(partsF[1]);
          periodoText = (partsI[0] === partsF[0] && monthI === monthF)
            ? `${MESES_LABEL[monthI - 1]} ${partsI[0]}`
            : `${MESES_LABEL[monthI - 1]} ${partsI[0]} - ${MESES_LABEL[monthF - 1]} ${partsF[0]}`;
        }
      }
    } else if (inventario.length > 0) {
      const catorcenas = inventario
        .filter(i => i.numero_catorcena && i.anio_catorcena)
        .map(i => ({ num: i.numero_catorcena!, year: i.anio_catorcena! }))
        .sort((a, b) => (a.year !== b.year ? a.year - b.year : a.num - b.num));
      if (catorcenas.length > 0) {
        const first = catorcenas[0];
        const last = catorcenas[catorcenas.length - 1];
        periodoText = (first.year === last.year && first.num === last.num)
          ? `Cat ${first.num} / ${first.year}`
          : `Cat ${first.num} / ${first.year} - Cat ${last.num} / ${last.year}`;
      }
    }
    if (periodoText) {
      doc.setFont('helvetica', 'bold');
      doc.setTextColor(...MARCA_PRIMARIO);
      doc.text('Periodo:', marginX + 150, y);
      doc.setFont('helvetica', 'normal');
      doc.setTextColor(60, 60, 60);
      doc.text(periodoText, marginX + 170, y);
    }
    y += 8;

    // Resumen de métricas
    doc.setFillColor(...MARCA_PRIMARIO);
    doc.rect(marginX, y, pageWidth - marginX * 2, 7, 'F');
    doc.setTextColor(...WHITE);
    doc.text('RESUMEN DE MÉTRICAS', marginX + 5, y + 5);
    y += 12;

    const kpiData = [
      { label: 'Total Caras', value: String(kpis.total), color: MARCA_PRIMARIO },
      { label: 'En Renta', value: String(kpis.renta), color: MARCA_ACENTO },
      { label: 'Bonificadas', value: String(kpis.bonificadas), color: [0, 150, 180] as [number, number, number] },
      { label: 'Inversión Total', value: formatCurrency(kpis.inversion), color: [220, 160, 0] as [number, number, number] },
    ];
    const kpiWidth = (pageWidth - marginX * 2 - 15) / 4;
    kpiData.forEach((kpi, idx) => {
      const x = marginX + idx * (kpiWidth + 5);
      const isLast = idx === kpiData.length - 1;
      doc.setFillColor(...kpi.color);
      doc.roundedRect(x, y, kpiWidth, isLast ? 19 : 15, 2, 2, 'F');
      doc.setFontSize(8);
      doc.setFont('helvetica', 'normal');
      doc.setTextColor(...WHITE);
      doc.text(kpi.label, x + kpiWidth / 2, y + 5, { align: 'center' });
      doc.setFontSize(12);
      doc.setFont('helvetica', 'bold');
      doc.text(kpi.value, x + kpiWidth / 2, y + 12, { align: 'center' });
      if (isLast) {
        doc.setFontSize(6);
        doc.setFont('helvetica', 'italic');
        doc.text('*Precios más IVA', x + kpiWidth / 2, y + 17, { align: 'center' });
      }
    });
    y += 25;

    // Leyendas: fecha de la última versión completada (el gris de reasignación
    // no se explica al cliente) y, en campañas, el origen azul/verde.
    {
      const leyVer = leyendaVersion(inventario);
      if (leyVer) {
        doc.setFontSize(8);
        doc.setFont('helvetica', 'italic');
        doc.setTextColor(90, 90, 90);
        doc.text(leyVer, marginX, y);
        y += 6.5;
      }
      if (mostrarOrigen) {
        doc.setFontSize(8);
        doc.setFont('helvetica', 'italic');
        doc.setTextColor(90, 90, 90);
        doc.setDrawColor(180, 180, 180);
        doc.setFillColor(...PDF_ORIGEN_FONDO.propuesta);
        doc.rect(marginX, y - 3, 6, 3.5, 'FD');
        doc.text(ORIGEN_LABEL.propuesta, marginX + 8, y);
        const anchoIzq = doc.getTextWidth(ORIGEN_LABEL.propuesta) + 16;
        doc.setFillColor(...PDF_ORIGEN_FONDO.campana);
        doc.rect(marginX + anchoIzq, y - 3, 6, 3.5, 'FD');
        doc.text(ORIGEN_LABEL.campana, marginX + anchoIzq + 8, y);
        y += 6.5;
      }
    }

    // Tablas agrupadas por periodo > operación
    if (inventario.length > 0) {
      const cortosPdf = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];
      const fmtDM = (d: string | null) => {
        if (!d) return '';
        const p = d.split(/[-T]/);
        return p.length >= 3 ? `${parseInt(p[2])} ${cortosPdf[parseInt(p[1]) - 1] || ''}` : '';
      };
      const grouped: Record<string, Record<string, typeof inventario>> = {};
      inventario.forEach(item => {
        const catKey = formatInicioPeriodo(item, tipoPeriodo);
        const artKey = claveCircuito(item);
        if (!grouped[catKey]) grouped[catKey] = {};
        if (!grouped[catKey][artKey]) grouped[catKey][artKey] = [];
        grouped[catKey][artKey].push(item);
      });

      Object.entries(grouped).forEach(([catorcena, articulos]) => {
        const allGroupItems = Object.values(articulos).flat();
        const gFechas = allGroupItems.map(i => i.inicio_periodo).filter(Boolean).sort() as string[];
        const gFechasFin = allGroupItems.map(i => i.fin_periodo).filter(Boolean).sort() as string[];
        const gFechaIni = gFechas.length ? gFechas[0] : null;
        const gFechaFin = gFechasFin.length ? gFechasFin[gFechasFin.length - 1] : null;
        const catHeaderLabel = tipoPeriodo === 'mensual' && gFechaIni && gFechaFin
          ? `${catorcena}  |  ${fmtDM(gFechaIni)} – ${fmtDM(gFechaFin)}`
          : catorcena;
        doc.setFillColor(...MARCA_PRIMARIO);
        doc.roundedRect(marginX, y, pageWidth - marginX * 2, 8, 1, 1, 'F');
        doc.setFontSize(10);
        doc.setFont('helvetica', 'bold');
        doc.setTextColor(...WHITE);
        doc.text(catHeaderLabel, marginX + 5, y + 5.5);
        y += 10;

        Object.entries(articulos).sort(([x], [y]) => x.localeCompare(y)).forEach(([, items]) => {
          const groupCaras = items.reduce((sum, i) => sum + (Number(i.caras_renta) || 0), 0);
          const groupBonif = items.reduce((sum, i) => sum + (Number(i.caras_bonificadas) || 0), 0);
          const groupTarifa = items.reduce((sum, i) => sum + inversionBruta(i), 0);
          const groupTarifaUnit = items.length > 0 ? tarifaBruta(items[0]) : 0;

          // La barra se rotula con plaza y formato, no con la operación (que es
          // nomenclatura interna); se recorta para no chocar con los totales.
          doc.setFillColor(...MARCA_ACENTO);
          doc.roundedRect(marginX + 5, y, pageWidth - marginX * 2 - 10, 6, 1, 1, 'F');
          doc.setFontSize(8);
          doc.setFont('helvetica', 'bold');
          doc.setTextColor(...WHITE);
          const etiquetaDe = (vals: (string | null)[]) => [...new Set(vals.filter(Boolean) as string[])].join(', ');
          let etiquetaGrupo = [etiquetaCircuito(items[0]), etiquetaDe(items.map(i => i.plaza))].filter(Boolean).join('  ·  ');
          const anchoMaxEtiqueta = pageWidth - marginX * 2 - 120;
          if (doc.getTextWidth(etiquetaGrupo) > anchoMaxEtiqueta) {
            while (etiquetaGrupo.length > 8 && doc.getTextWidth(`${etiquetaGrupo}…`) > anchoMaxEtiqueta) {
              etiquetaGrupo = etiquetaGrupo.slice(0, -1);
            }
            etiquetaGrupo = `${etiquetaGrupo}…`;
          }
          doc.text(etiquetaGrupo, marginX + 10, y + 4);
          doc.setFont('helvetica', 'normal');
          doc.text(`Renta: ${groupCaras}${groupBonif > 0 ? `  |  Bonif: ${groupBonif}` : ''}  |  Tarifa: ${formatCurrency(groupTarifaUnit)}  |  Inversion: ${formatCurrency(groupTarifa)}`, pageWidth - marginX - 10, y + 4, { align: 'right' });
          y += 8;

          autoTable(doc, {
            head: [['codigo_unico', 'Plaza', 'Ubicación', 'Formato', 'Tipo Inventario', 'Periodo', 'Lat', 'Long', ...(mostrarOrigen ? ['Origen'] : [])]],
            body: items.map(i => [
              i.codigo_unico || '',
              i.plaza || '',
              (i.ubicacion || '').substring(0, 50),
              i.mueble || '',
              i.tradicional_digital || '',
              formatInicioPeriodo(i, tipoPeriodo) + (i.tradicional_digital === 'Digital' && (i.hora_inicio || i.hora_fin) ? `\n${horarioLabel(i.hora_inicio, i.hora_fin)}` : ''),
              i.latitud?.toFixed(6) || '-',
              i.longitud?.toFixed(6) || '-',
              ...(mostrarOrigen ? [origenTexto(i, true)] : []),
            ]),
            startY: y,
            margin: { left: marginX + 5, right: marginX + 5 },
            styles: { fontSize: 7, cellPadding: 2 },
            headStyles: { fillColor: [230, 240, 250], textColor: MARCA_PRIMARIO, fontStyle: 'bold', fontSize: 7 },
            alternateRowStyles: { fillColor: [250, 252, 255] },
            columnStyles: {
              0: { cellWidth: 52 },
              1: { cellWidth: 34 },
              2: { cellWidth: 80 },
              3: { cellWidth: 36 },
              4: { cellWidth: 28 },
              5: { cellWidth: 32 },
              6: { cellWidth: 28 },
              7: { cellWidth: 28 },
              8: { cellWidth: 40 },
            },
            // Gris = pieza en reasignación (solo atenuado, sin texto para el cliente).
            // Azul/verde = origen en la campaña (propuesta vs agregado después).
            didParseCell: pdfEstiloCompartir(items, mostrarOrigen),
          });

          y = (doc as any).lastAutoTable.finalY + 5;
          if (y > pageHeight - 40) { doc.addPage(); y = 20; }
        });
        y += 5;
      });

      // Fichas técnicas de cada sitio de la propuesta.
      await agregarFichasInventario(doc, inventario, { marginX, primario: MARCA_PRIMARIO, acento: MARCA_ACENTO });
    }

    // Página de audiencia (solo si el asesor la activó al compartir).
    if (verAudiencia) agregarPaginaAudiencia(doc, autoTable as never, data?.audiencia, { marginX, primario: MARCA_PRIMARIO, acento: MARCA_ACENTO });

    // Pie en todas las páginas
    const totalPages = doc.getNumberOfPages();
    for (let i = 1; i <= totalPages; i++) {
      doc.setPage(i);
      doc.setFillColor(...MARCA_ACENTO);
      doc.rect(0, pageHeight - 12, pageWidth, 1, 'F');
      doc.setFillColor(...MARCA_PRIMARIO);
      doc.rect(0, pageHeight - 11, pageWidth, 11, 'F');
      doc.setTextColor(...WHITE);
      doc.setFontSize(8);
      doc.setFont('helvetica', 'normal');
      doc.text(`${MARCA.nombre} | Documento generado automaticamente`, marginX, pageHeight - 4);
      drawLeyendaPill(pageWidth / 2, pageHeight - 8.3);
      doc.setFontSize(8);
      doc.setFont('helvetica', 'normal');
      doc.setTextColor(...WHITE);
      doc.text(`Pagina ${i} de ${totalPages}`, pageWidth - marginX, pageHeight - 4, { align: 'right' });
    }

    doc.save(`Propuesta_${folio}.pdf`);
    } catch (error) {
      console.error('Error generando PDF:', error);
      alert('Error al generar el PDF. Revisa la consola para mas detalles.');
    }
  };

  const handlePOIPlaceChanged = () => {
    const place = autocompleteRef.current?.getPlace();
    if (place?.geometry?.location) {
      const newMarker: POIMarker = {
        id: `poi-${Date.now()}`,
        position: { lat: place.geometry.location.lat(), lng: place.geometry.location.lng() },
        name: place.name || 'POI',
        range: searchRange,
      };
      setPoiMarkers(prev => [...prev, newMarker]);
      mapRef.current?.setCenter(newMarker.position);
      mapRef.current?.setZoom(15);
      setPoiSearch('');
    }
  };

  const toggleResumen = (key: string) => {
    const next = new Set(expandedResumen);
    if (next.has(key)) next.delete(key);
    else next.add(key);
    setExpandedResumen(next);
  };

  const COLORS = [MARCA.colores.primario, MARCA.colores.acento, MARCA.colores.oscuro, MARCA.colores.acentoOscuro, '#6366F1', '#14B8A6'];

  if (isLoading) {
    return (
      <div className={`flex items-center justify-center h-screen ${isDark ? 'bg-zinc-900' : 'bg-gradient-to-br from-white via-marca-claro to-marca-acento-claro'}`}>
        <div className="text-center">
          <img src={isDark ? MARCA.logoBlancoUrl : MARCA.logoUrl} alt={MARCA.nombre} className="h-20 w-auto mx-auto mb-4 animate-pulse" />
          <Loader2 className="h-8 w-8 animate-spin text-marca-primario mx-auto" />
          <p className={`${isDark ? 'text-zinc-400' : 'text-gray-500'} mt-2`}>Cargando propuesta...</p>
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className={`flex items-center justify-center h-screen ${isDark ? 'bg-zinc-900' : 'bg-gradient-to-br from-white via-marca-claro to-marca-acento-claro'}`}>
        <div className="text-center">
          <img src={isDark ? MARCA.logoBlancoUrl : MARCA.logoUrl} alt={MARCA.nombre} className="h-16 w-auto mx-auto mb-4" />
          <p className="text-red-600 font-medium">Error al cargar la propuesta</p>
        </div>
      </div>
    );
  }

  return (
    <div className={`min-h-screen ${isDark ? 'bg-zinc-900 text-white' : 'bg-gradient-to-br from-white via-marca-claro/30 to-marca-acento-claro/30 text-gray-800'}`}>
      {lightboxFicha}
      {/* Header */}
      <header className={`sticky top-0 z-50 backdrop-blur shadow-md border-b ${isDark ? 'bg-zinc-900/95 border-zinc-700' : 'bg-white/95 border-gray-200'}`}>
        <div className="max-w-7xl mx-auto px-4 py-4 flex items-center justify-between">
          <div className="flex items-center gap-4">
            <div className="flex items-center justify-center">
              <img src={isDark ? MARCA.logoBlancoUrl : MARCA.logoUrl} alt={MARCA.nombre} className="h-14 w-auto object-contain" />
            </div>
            <div className={`border-l pl-4 ${isDark ? 'border-zinc-700' : 'border-gray-300'}`}>
              <h1 className="text-xl font-bold text-marca-primario">Propuesta de Campaña</h1>
              <p className={`text-sm ${isDark ? 'text-zinc-400' : 'text-gray-500'}`}>Referencia #{folio}</p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            {/* UDC (aeropuerto): sin KML */}
            {!esUDC && (
            <button onClick={handleDownloadKML} className={`flex items-center gap-2 px-4 py-2 border rounded-lg text-sm font-medium shadow-sm transition-colors ${isDark ? 'bg-zinc-800 hover:bg-zinc-700 text-zinc-300 border-zinc-700' : 'bg-white hover:bg-gray-50 text-gray-700 border-gray-300'}`}>
              <MapIcon className="h-4 w-4" /> KML
            </button>
            )}
            <button onClick={handleGeneratePDF} className="flex items-center gap-2 px-4 py-2 bg-marca-primario hover:bg-marca-oscuro text-white rounded-lg text-sm font-medium shadow-sm transition-colors">
              <FileText className="h-4 w-4" /> PDF
            </button>
          </div>
        </div>
      </header>

      <main className="max-w-7xl mx-auto px-4 py-6 space-y-6">
        {/* Campaign Header */}
        <div className={`rounded-2xl p-6 shadow-sm border ${isDark ? 'bg-zinc-800 border-zinc-700' : 'bg-white border-gray-200'}`}>
          <div className="flex items-start justify-between">
            <div>
              <h2 className="text-2xl font-bold mb-2 text-marca-primario">
                {data?.cotizacion?.nombre_campania || 'Propuesta'}
              </h2>
               {/* <p className="text-gray-600">{data?.propuesta?.descripcion || ''}</p> */}
            </div>
            {/* Solo la leyenda de contexto — el estatus interno (Atendido/Aprobada)
                no se muestra al cliente. Debajo, la fecha de la ultima version
                completada y la leyenda del gris (si aplica). */}
            <div className="flex flex-col items-end gap-1.5">
              <div className={`px-3 py-1 rounded-full text-sm font-medium border ${esCampana ? 'bg-marca-primario/10 text-marca-primario border-marca-primario/30' : 'bg-amber-100 text-amber-700 border-amber-300'}`}>
                {leyendaCircuitos}
              </div>
              {leyendaVersion(inventario) && (
                <div className="px-3 py-1 rounded-full text-xs font-medium border bg-sky-50 text-sky-700 border-sky-200">
                  {leyendaVersion(inventario)}
                </div>
              )}
              {/* Origen (solo campañas): qué se vino de la propuesta y qué se
                  agregó ya dentro de la campaña. */}
              {mostrarOrigen && (() => {
                const conteo = contarPorOrigen(inventario);
                return (
                  <div title={ORIGEN_LEYENDA} className="px-3 py-1 rounded-full text-xs font-medium border bg-white text-gray-700 border-gray-300">
                    <span className="inline-block h-2 w-2 rounded-full mr-1.5 align-middle" style={{ backgroundColor: ORIGEN_COLOR.propuesta }} />
                    {ORIGEN_LABEL.propuesta}: {conteo.propuesta}
                    <span className="inline-block h-2 w-2 rounded-full ml-3 mr-1.5 align-middle" style={{ backgroundColor: ORIGEN_COLOR.campana }} />
                    {ORIGEN_LABEL.campana}: {conteo.campana}
                  </div>
                );
              })()}
            </div>
          </div>
          <div className={`flex gap-6 mt-4 text-sm border-t pt-4 ${isDark ? 'text-zinc-400 border-zinc-700' : 'text-gray-500 border-gray-100'}`}>
            <span className="flex items-center gap-1">
              <span className={`font-medium ${isDark ? 'text-zinc-300' : 'text-gray-700'}`}>Inicio:</span>
              <span className="text-marca-primario font-medium">{periodoInicio}</span>
            </span>
            <span className="flex items-center gap-1">
              <span className={`font-medium ${isDark ? 'text-zinc-300' : 'text-gray-700'}`}>Fin:</span>
              <span className="text-marca-primario font-medium">{periodoFin}</span>
            </span>
          </div>
        </div>

        {/* Client Info */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          {[
            { label: 'Cliente', value: data?.solicitud?.cliente },
            { label: 'Razon Social', value: data?.solicitud?.razon_social },
            { label: 'Marca', value: data?.solicitud?.marca_nombre },
            { label: 'Asesor', value: data?.solicitud?.asesor },
          ].map(({ label, value }) => (
            <div key={label} className={`rounded-xl p-4 border shadow-sm hover:shadow-md transition-shadow ${isDark ? 'bg-zinc-800 border-zinc-700' : 'bg-white border-gray-200'}`}>
              <p className={`text-xs uppercase tracking-wide mb-1 ${isDark ? 'text-zinc-400' : 'text-gray-500'}`}>{label}</p>
              <p className="text-sm font-semibold truncate text-marca-primario">{value || 'N/A'}</p>
            </div>
          ))}
        </div>

        {/* Filtro por Catorcena/Periodo (chips multi-select) */}
        {periodoOptions.length > 1 && (
          <div className={`rounded-2xl p-4 border ${isDark ? 'bg-zinc-900/80 border-zinc-700' : 'bg-marca-claro border-marca-primario/20'}`}>
            <div className="flex items-center gap-3 flex-wrap">
              <span className={`text-xs font-semibold ${isDark ? 'text-blue-300' : 'text-marca-primario'}`}>
                <Filter className="h-3.5 w-3.5 inline mr-1" />
                Filtrar por {tipoPeriodo === 'mensual' ? 'periodo' : 'catorcena'}:
              </span>
              <button
                onClick={() => setSelectedCatorcenas(new Set())}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-all border ${
                  selectedCatorcenas.size === 0
                    ? 'bg-gradient-to-r from-marca-primario to-marca-oscuro text-white border-marca-primario shadow-lg shadow-marca-primario/20'
                    : isDark ? 'bg-zinc-800 text-zinc-400 border-zinc-600 hover:bg-zinc-700' : 'bg-white text-gray-600 border-gray-200 hover:bg-blue-50'
                }`}
              >
                Todas
              </button>
              {periodoOptions.map(p => {
                const isSelected = selectedCatorcenas.has(p.value);
                return (
                  <button
                    key={p.value}
                    onClick={() => {
                      setSelectedCatorcenas(prev => {
                        const next = new Set(prev);
                        if (next.has(p.value)) {
                          next.delete(p.value);
                        } else {
                          next.add(p.value);
                        }
                        return next;
                      });
                    }}
                    className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-all border ${
                      isSelected
                        ? 'bg-gradient-to-r from-marca-primario to-marca-oscuro text-white border-marca-primario shadow-lg shadow-marca-primario/20'
                        : isDark ? 'bg-zinc-800 text-zinc-400 border-zinc-600 hover:bg-zinc-700' : 'bg-white text-gray-600 border-gray-200 hover:bg-blue-50'
                    }`}
                  >
                    {p.label}
                  </button>
                );
              })}
              {selectedCatorcenas.size > 0 && (
                <button
                  onClick={() => setSelectedCatorcenas(new Set())}
                  className="px-2 py-1.5 text-xs text-red-500 hover:bg-red-50 rounded-lg transition-colors"
                >
                  <X className="h-3 w-3 inline mr-0.5" />
                  Limpiar
                </button>
              )}
            </div>
          </div>
        )}

        {/* KPIs */}
        <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
          {[
            { label: 'Total Caras', value: kpis.total, bg: 'bg-gradient-to-br from-marca-primario to-marca-oscuro' },
            { label: 'En Renta', value: kpis.renta, bg: 'bg-gradient-to-br from-blue-500 to-blue-600' },
            { label: 'Bonificadas', value: kpis.bonificadas, bg: 'bg-gradient-to-br from-marca-acento to-marca-acento-oscuro' },
            { label: 'Inversion Total', value: formatCurrency(kpis.inversion), bg: 'bg-gradient-to-br from-amber-500 to-amber-600', iva: true },
          ].map(({ label, value, bg, iva }: any) => (
            <div key={label} className={`${bg} rounded-xl p-5 text-center shadow-lg`}>
              <p className="text-3xl font-bold text-white">{value}</p>
              <p className="text-xs text-white/80 mt-1 uppercase tracking-wide">{label}</p>
              {iva && <p className="text-[9px] mt-0.5 italic text-white/50">*Precios más IVA</p>}
            </div>
          ))}
        </div>

        {/* Audiencia (servicio único). Solo si el asesor la activó al compartir. */}
        {verAudiencia && (
          <AudienciaSeccion data={data?.audiencia} subtitulo={esCampana ? 'Inventario vendido' : 'Inventario reservado'}
            vacio="Sin inventario reservado." />
        )}

        {/* UDC: ficha técnica de reservados (misma tabla que la vista interna) */}
        {esUDC && (
          <UdcReservadosTable
            items={filteredInventario as unknown as SvcInventarioReservado[]}
            isDark={false}
            tipoPeriodo={tipoPeriodo}
          />
        )}

        {/* Resumen de Caras - Tabla principal (oculto en UDC) */}
        <div className={`rounded-2xl shadow-sm border overflow-hidden ${esUDC ? 'hidden' : ''} ${isDark ? 'bg-zinc-800 border-zinc-700' : 'bg-white border-gray-200'}`}>
          {/* Toolbar */}
          <div className={`px-5 py-4 border-b ${isDark ? 'border-zinc-700 bg-zinc-800/50' : 'border-gray-200 bg-gradient-to-r from-marca-primario/5 to-marca-acento/5'}`}>
            <div className="flex items-center justify-between mb-3">
              <h3 className="text-sm font-semibold text-marca-primario flex items-center gap-2">
                <Layers className="h-4 w-4" />
                Resumen de Caras
                <span className={`text-xs font-normal ${isDark ? 'text-zinc-500' : 'text-gray-400'}`}>({filteredInventario.length} inventarios)</span>
              </h3>
              <div className="flex items-center gap-2">
                <button onClick={handleDownloadXLSX} className="flex items-center gap-1.5 px-3 py-1.5 bg-marca-acento hover:bg-marca-acento-oscuro text-white rounded-lg text-xs font-medium shadow-sm transition-colors">
                  <FileSpreadsheet className="h-3.5 w-3.5" /> Excel
                </button>
                <button onClick={handleDownloadKML} className="flex items-center gap-1.5 px-3 py-1.5 bg-marca-primario hover:bg-marca-oscuro text-white rounded-lg text-xs font-medium shadow-sm transition-colors">
                  <MapIcon className="h-3.5 w-3.5" /> KML
                </button>
                {selectedItems.size > 0 && (
                  <button onClick={handleDownloadKMLSelected} className="flex items-center gap-1.5 px-3 py-1.5 bg-blue-600 hover:bg-blue-500 text-white rounded-lg text-xs font-medium shadow-sm transition-colors" title={`Descargar KML de ${selectedItems.size} seleccionados`}>
                    <MapIcon className="h-3.5 w-3.5" /> KML ({selectedItems.size})
                  </button>
                )}
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <div className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={inventario ? selectedItems.size === inventario.length && inventario.length > 0 : false}
                  onChange={toggleSelectAll}
                  className="checkbox-purple"
                  title="Seleccionar todo"
                />
                <Filter className={`h-3.5 w-3.5 ${isDark ? 'text-zinc-500' : 'text-gray-400'}`} />
                <input
                  type="text"
                  placeholder="Buscar..."
                  value={filterText}
                  onChange={(e) => setFilterText(e.target.value)}
                  className={`px-3 py-1.5 border rounded-lg text-xs focus:outline-none focus:ring-2 focus:ring-marca-primario focus:border-transparent w-44 ${isDark ? 'bg-zinc-800 border-zinc-700 text-white placeholder-zinc-500' : 'bg-white border-gray-300 text-gray-800'}`}
                />
                <button
                  onClick={() => setShowFilters(!showFilters)}
                  className={`px-2.5 py-1.5 rounded-lg text-xs transition-all flex items-center gap-1 ${showFilters || filters.length > 0
                    ? 'bg-marca-primario text-white'
                    : isDark ? 'bg-zinc-700 text-zinc-300 hover:bg-zinc-600' : 'bg-gray-200 text-gray-600 hover:bg-gray-300'
                  }`}
                >
                  <Filter className="h-3 w-3" />
                  Filtros {filters.length > 0 && `(${filters.length})`}
                </button>
                {periodoOptions.length > 1 && (
                  <select
                    value={filterPeriodo}
                    onChange={(e) => setFilterPeriodo(e.target.value)}
                    className={`px-2.5 py-1.5 border rounded-lg text-xs ${filterPeriodo ? 'bg-marca-primario text-white border-marca-primario' : isDark ? 'bg-zinc-800 border-zinc-700 text-zinc-300' : 'bg-white border-gray-300 text-gray-700'}`}
                  >
                    <option value="">Todos los periodos</option>
                    {periodoOptions.map(p => (
                      <option key={p.value} value={p.value}>{p.label}</option>
                    ))}
                  </select>
                )}
              </div>
              <div className="flex items-center gap-2">
                <ArrowUpDown className={`h-3.5 w-3.5 ${isDark ? 'text-zinc-500' : 'text-gray-400'}`} />
                <select value={sortField} onChange={(e) => setSortField(e.target.value)} className={`px-2 py-1.5 border rounded text-xs ${isDark ? 'bg-zinc-800 border-zinc-700 text-zinc-300' : 'bg-white border-gray-300 text-gray-700'}`}>
                  <option value="">Sin ordenar</option>
                  <option value="codigo_unico">Codigo</option>
                  <option value="plaza">Plaza</option>
                  <option value="tipo_de_cara">Tipo</option>
                  <option value="tarifa_publica">Tarifa</option>
                </select>
                <button
                  onClick={() => setSortOrder(sortOrder === 'asc' ? 'desc' : 'asc')}
                  className={`px-2 py-1.5 rounded text-xs ${isDark ? 'bg-zinc-700 hover:bg-zinc-600 text-zinc-300' : 'bg-gray-200 hover:bg-gray-300 text-gray-600'}`}
                >
                  {sortOrder === 'asc' ? '↑' : '↓'}
                </button>
              </div>
              {(filterText || filters.length > 0 || filterPeriodo || selectedCatorcenas.size > 0) && (
                <button
                  onClick={() => { setFilterText(''); setFilters([]); setFilterPeriodo(''); setSelectedCatorcenas(new Set()); }}
                  className="px-2.5 py-1.5 bg-red-50 text-red-600 border border-red-200 rounded-lg text-xs hover:bg-red-100"
                >
                  Limpiar todo
                </button>
              )}
            </div>
          </div>

          {/* Advanced Filters Panel */}
          {showFilters && (
            <div className={`p-4 border-b ${isDark ? 'border-zinc-700 bg-zinc-800/50' : 'border-gray-200 bg-blue-50/30'}`}>
              <div className="flex flex-wrap gap-2 mb-3">
                {filters.map(filter => {
                  const fieldConfig = FILTER_FIELDS.find(f => f.field === filter.field);
                  const operatorConfig = FILTER_OPERATORS.find(o => o.value === filter.operator);
                  return (
                    <div key={filter.id} className="flex items-center gap-1 px-2 py-1 bg-marca-primario/10 rounded-lg text-xs">
                      <span className="text-marca-primario">{fieldConfig?.label || filter.field}</span>
                      <span className={isDark ? 'text-zinc-500' : 'text-gray-400'}>{operatorConfig?.label || filter.operator}</span>
                      <span className={`font-medium ${isDark ? 'text-white' : 'text-gray-800'}`}>{filter.value}</span>
                      <button onClick={() => setFilters(filters.filter(f => f.id !== filter.id))} className={`ml-1 hover:text-red-500 ${isDark ? 'text-zinc-500' : 'text-gray-400'}`}>
                        <X className="h-3 w-3" />
                      </button>
                    </div>
                  );
                })}
              </div>
              <div className="flex items-center gap-2">
                <select id="filter-field-client" className={`px-2 py-1 border rounded text-xs ${isDark ? 'bg-zinc-800 border-zinc-700 text-zinc-300' : 'bg-white border-gray-300 text-gray-700'}`} defaultValue="">
                  <option value="" disabled>Campo</option>
                  {FILTER_FIELDS.map(f => (<option key={f.field} value={f.field}>{f.label}</option>))}
                </select>
                <select id="filter-operator-client" className={`px-2 py-1 border rounded text-xs ${isDark ? 'bg-zinc-800 border-zinc-700 text-zinc-300' : 'bg-white border-gray-300 text-gray-700'}`} defaultValue="=">
                  {FILTER_OPERATORS.map(o => (<option key={o.value} value={o.value}>{o.label}</option>))}
                </select>
                <input id="filter-value-client" type="text" placeholder="Valor" className={`px-2 py-1 border rounded text-xs w-32 ${isDark ? 'bg-zinc-800 border-zinc-700 text-zinc-300 placeholder-zinc-500' : 'bg-white border-gray-300 text-gray-700'}`} />
                <button
                  onClick={() => {
                    const field = (document.getElementById('filter-field-client') as HTMLSelectElement).value;
                    const operator = (document.getElementById('filter-operator-client') as HTMLSelectElement).value as FilterOperator;
                    const value = (document.getElementById('filter-value-client') as HTMLInputElement).value;
                    if (field && value) {
                      setFilters([...filters, { id: `filter-${Date.now()}`, field, operator, value }]);
                      (document.getElementById('filter-value-client') as HTMLInputElement).value = '';
                    }
                  }}
                  className="px-3 py-1 bg-marca-primario hover:bg-marca-oscuro text-white rounded text-xs"
                >Agregar</button>
                {filters.length > 0 && (
                  <button onClick={() => setFilters([])} className={`px-3 py-1 rounded text-xs ${isDark ? 'bg-zinc-700 hover:bg-zinc-600 text-zinc-300' : 'bg-gray-200 hover:bg-gray-300 text-gray-600'}`}>Limpiar</button>
                )}
              </div>
            </div>
          )}
            <div className="divide-y divide-gray-100">
              {resumenCaras.map((catGroup) => (
                <div key={catGroup.catorcena}>
                  {/* Catorcena Header */}
                  <button
                    onClick={() => toggleResumen(catGroup.catorcena)}
                    className="w-full px-5 py-3 flex items-center justify-between hover:bg-blue-50/50 transition-colors bg-marca-primario/5"
                  >
                    <div className="flex items-center gap-3">
                      {(() => {
                        const catItems = catGroup.articulos.flatMap(a => a.items);
                        const allCatSelected = catItems.length > 0 && catItems.every(i => selectedItems.has(i.id));
                        const someCatSelected = catItems.some(i => selectedItems.has(i.id));
                        return (
                          <input
                            type="checkbox"
                            checked={allCatSelected}
                            ref={(el) => { if (el) el.indeterminate = someCatSelected && !allCatSelected; }}
                            onChange={(e) => { e.stopPropagation(); toggleGroupSelection(catItems); }}
                            onClick={(e) => e.stopPropagation()}
                            className="checkbox-purple"
                          />
                        );
                      })()}
                      {expandedResumen.has(catGroup.catorcena) ? (
                        <ChevronDown className="h-4 w-4 text-marca-primario" />
                      ) : (
                        <ChevronRight className="h-4 w-4 text-marca-primario/50" />
                      )}
                      <span className="px-3 py-1 rounded-lg bg-marca-primario/10 text-marca-primario text-xs font-medium border border-marca-primario/20">
                        {catGroup.catorcena}
                      </span>
                      {tipoPeriodo === 'mensual' && catGroup.fechaInicio && catGroup.fechaFin && (() => {
                        const dFrom = (catGroup.fechaInicio as string).split(/[-T]/);
                        const dTo = (catGroup.fechaFin as string).split(/[-T]/);
                        const cortos = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];
                        const fromLabel = dFrom.length >= 3 ? `${parseInt(dFrom[2])} ${cortos[parseInt(dFrom[1]) - 1] || ''}` : '';
                        const toLabel = dTo.length >= 3 ? `${parseInt(dTo[2])} ${cortos[parseInt(dTo[1]) - 1] || ''}` : '';
                        return <span className="text-gray-500 text-xs">{fromLabel} – {toLabel}</span>;
                      })()}
                      <span className="text-gray-400 text-xs">
                        ({catGroup.articulos.length} {catGroup.articulos.length > 1 ? 'circuitos' : 'circuito'})
                      </span>
                    </div>
                    <div className="flex items-center gap-4">
                      <div className="flex items-center gap-1.5">
                        <span className="text-gray-400 text-xs">Renta:</span>
                        <span className="text-gray-800 text-sm font-semibold">{catGroup.totalCaras}</span>
                      </div>
                      {catGroup.totalBonificadas > 0 && (
                        <div className="flex items-center gap-1.5">
                          <span className="text-cyan-600 text-xs">Bonif:</span>
                          <span className="text-cyan-700 text-sm font-semibold">{catGroup.totalBonificadas}</span>
                        </div>
                      )}
                      <div className="flex items-center gap-1.5 pl-2 border-l border-gray-200">
                        <span className="text-marca-acento text-xs">Inversión:</span>
                        <span className="text-marca-acento text-sm font-semibold">{formatCurrency(catGroup.totalInversion)}</span>
                      </div>
                    </div>
                  </button>

                  {/* Articulo Groups */}
                  {expandedResumen.has(catGroup.catorcena) && (
                    <div className="pl-6 border-l-2 border-marca-primario/20 ml-5">
                      {catGroup.articulos.map((artGroup) => {
                        const artKey = `${catGroup.catorcena}|${artGroup.clave}`;
                        return (
                          <div key={artKey} className="border-b border-gray-100 last:border-b-0">
                            <button
                              onClick={() => toggleResumen(artKey)}
                              className="w-full px-4 py-2.5 flex items-center justify-between hover:bg-green-50/50 transition-colors"
                            >
                              <div className="flex items-center gap-3">
                                {(() => {
                                  const allArtSelected = artGroup.items.length > 0 && artGroup.items.every(i => selectedItems.has(i.id));
                                  const someArtSelected = artGroup.items.some(i => selectedItems.has(i.id));
                                  return (
                                    <input
                                      type="checkbox"
                                      checked={allArtSelected}
                                      ref={(el) => { if (el) el.indeterminate = someArtSelected && !allArtSelected; }}
                                      onChange={(e) => { e.stopPropagation(); toggleGroupSelection(artGroup.items); }}
                                      onClick={(e) => e.stopPropagation()}
                                      className="checkbox-purple"
                                    />
                                  );
                                })()}
                                {expandedResumen.has(artKey) ? (
                                  <ChevronDown className="h-3.5 w-3.5 text-marca-acento" />
                                ) : (
                                  <ChevronRight className="h-3.5 w-3.5 text-marca-acento/50" />
                                )}
                                <div className="flex items-center gap-2 flex-wrap">
                                  <span className="text-xs font-medium text-marca-acento mr-1">{artGroup.circuito}</span>
                                  <span className="text-[10px] text-gray-400">Plazas:</span>
                                  {artGroup.plazas.map(p => (
                                    <span key={p} className="px-2 py-0.5 rounded text-[10px] font-medium bg-gray-100 text-gray-700">{p}</span>
                                  ))}
                                  <span className="text-[10px] text-gray-400 ml-1">Formatos:</span>
                                  {artGroup.formatos.map(f => (
                                    <span key={f} className="px-2 py-0.5 rounded text-[10px] font-medium border bg-blue-50 text-marca-primario border-blue-100">{f}</span>
                                  ))}
                                  <span className="text-[10px] text-gray-400 ml-1">Tipo:</span>
                                  {artGroup.tipos.map(t => (
                                    <span key={t} className="px-2 py-0.5 rounded text-[10px] font-medium border bg-cyan-50 text-cyan-700 border-cyan-200">{t}</span>
                                  ))}
                                </div>
                                <span className="text-gray-400 text-xs">
                                  ({artGroup.items.length} inventario{artGroup.items.length > 1 ? 's' : ''})
                                </span>
                              </div>
                              <div className="flex items-center gap-3 text-xs">
                                <span className="text-gray-400">{(artGroup.articulo || '').toUpperCase().startsWith('IN') ? 'Intercambio' : 'Renta'}: <span className="text-gray-700 font-medium">{artGroup.totalCaras}</span></span>
                                {artGroup.totalBonificadas > 0 && <span className="text-cyan-600">Bonif: <span className="font-medium">{artGroup.totalBonificadas}</span></span>}
                                <span className="text-amber-600">Tarifa: <span className="font-medium">{formatCurrency(artGroup.items[0] ? tarifaBruta(artGroup.items[0]) : 0)}</span></span>
                                <span className="text-marca-acento">{formatCurrency(artGroup.totalInversion)}</span>
                              </div>
                            </button>

                            {expandedResumen.has(artKey) && (
                              <div className="px-4 pb-3">
                                {/* Detail table */}
                                <div className="overflow-x-auto rounded-xl border border-gray-200 bg-white">
                                  <table className="w-full text-sm">
                                    <thead>
                                      <tr className="bg-marca-primario/5">
                                        <th className="px-3 py-2 w-8"></th>
                                        <th className="px-3 py-2 text-left text-xs font-semibold text-marca-primario">Plaza</th>
                                        <th className="px-3 py-2 text-left text-xs font-semibold text-marca-primario">Formato</th>
                                        <th className="px-3 py-2 text-center text-xs font-semibold text-marca-primario">{artGroup.items.every(i => (i.mueble || '').toUpperCase().includes('PUENTE PEATONAL')) ? 'Puentes' : 'Caras'}</th>
                                        <th className="px-3 py-2 text-right text-xs font-semibold text-marca-primario">Lat</th>
                                        <th className="px-3 py-2 text-right text-xs font-semibold text-marca-primario">Long</th>
                                        <th className="px-3 py-2 text-right text-xs font-semibold text-amber-600">Tarifa</th>
                                        <th className="px-3 py-2 text-right text-xs font-semibold text-marca-acento">Inversion</th>
                                        {verAudiencia && <th className="px-3 py-2 text-right text-xs font-semibold text-violet-600" title="Impactos por periodo base, según el operador">Impactos</th>}
                                        {verAudiencia && <th className="px-3 py-2 text-right text-xs font-semibold text-violet-600" title="Alcance por periodo base, según el operador">Alcance</th>}
                                      </tr>
                                    </thead>
                                    <tbody className="divide-y divide-gray-100">
                                      {artGroup.items.map((item, idx) => {
                                        const inv = inversionBruta(item);
                                        const noVigente = esNoVigente(item);
                                        const colorOrigen = noVigente ? null : origenColor(item, mostrarOrigen);
                                        const origen = mostrarOrigen ? origenDe(item) : null;
                                        return (
                                          <tr
                                            key={idx}
                                            title={origen ? ORIGEN_LABEL[origen] : undefined}
                                            // Barra de color a la izquierda = origen en la campaña.
                                            style={colorOrigen ? { boxShadow: `inset 4px 0 0 0 ${colorOrigen}` } : undefined}
                                            className={`hover:bg-blue-50/30 transition-colors ${noVigente ? 'opacity-50 grayscale italic' : ''}`}
                                          >
                                            <td className="px-3 py-2" onClick={(e) => e.stopPropagation()}>
                                              <input type="checkbox" checked={selectedItems.has(item.id)} onChange={() => toggleItemSelection(item.id)} className="checkbox-purple" />
                                            </td>
                                            <td className="px-3 py-2 text-gray-700 text-xs">
                                              {colorOrigen && (
                                                <span className="inline-block h-2 w-2 rounded-full mr-1.5 align-middle" style={{ backgroundColor: colorOrigen }} />
                                              )}
                                              <MiniaturaSitio fila={item} onAbrir={abrirFicha} className="h-8 w-12 mr-2 align-middle not-italic" />
                                              {item.plaza || '-'}
                                            </td>
                                            <td className="px-3 py-2 text-gray-600 text-xs">
                                              {item.mueble || '-'}
                                              {item.tipo_de_mueble && item.tipo_de_mueble?.toUpperCase() !== item.mueble?.toUpperCase() && (
                                                <span className="block text-[10px] text-gray-400">{item.tipo_de_mueble}</span>
                                              )}
                                              {/* Horario diario (digital): la tabla no tiene columna Periodo (va en el
                                                  header de grupo), así que la franja se muestra aquí. */}
                                              {item.tradicional_digital === 'Digital' && (item.hora_inicio || item.hora_fin) && (
                                                <span className="block text-[10px] text-purple-600 font-medium mt-0.5" title="Horario diario (digital)">⏱ {horarioLabel(item.hora_inicio, item.hora_fin)}</span>
                                              )}
                                            </td>
                                            <td className="px-3 py-2 text-center font-semibold text-gray-800 text-xs">{item.caras_totales}</td>
                                            <td className="px-3 py-2 text-right text-gray-400 text-xs font-mono">{item.latitud?.toFixed(6) || '-'}</td>
                                            <td className="px-3 py-2 text-right text-gray-400 text-xs font-mono">{item.longitud?.toFixed(6) || '-'}</td>
                                            <td className="px-3 py-2 text-right text-amber-600 text-xs">{formatCurrency(tarifaBruta(item))}</td>
                                            <td className="px-3 py-2 text-right text-marca-acento font-medium text-xs">{formatCurrency(inv)}</td>
                                            {verAudiencia && (
                                              <td className="px-3 py-2 text-right text-xs tabular-nums text-gray-700">
                                                {item.aud_impactos != null ? fmtEntero(item.aud_impactos) : <span className="text-gray-400">Sin dato</span>}
                                                <span className="block"><InsigniaUbicacion nivel={item.aud_nivel} /></span>
                                              </td>
                                            )}
                                            {verAudiencia && (
                                              <td className="px-3 py-2 text-right text-xs tabular-nums text-gray-600">
                                                {item.aud_alcance != null ? fmtEntero(item.aud_alcance) : <span className="text-gray-400">Sin dato</span>}
                                              </td>
                                            )}
                                          </tr>
                                        );
                                      })}
                                    </tbody>
                                  </table>
                                </div>
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>

        {/* Charts — ocultas en UDC: 1 ciudad (AICM) / 1 tipo (PANTALLA DIGITAL) no aportan nada */}
        {!esUDC && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="bg-white rounded-2xl p-6 shadow-sm border border-gray-200">
            <h3 className="text-lg font-semibold mb-4 text-marca-primario">Reservas por Ciudad</h3>
            {chartCiudades.length > 0 ? (
              <ResponsiveContainer width="100%" height={250}>
                <BarChart data={chartCiudades} layout="vertical">
                  <CartesianGrid strokeDasharray="3 3" stroke="#e5e7eb" />
                  <XAxis type="number" stroke="#6b7280" />
                  <YAxis dataKey="name" type="category" stroke="#6b7280" width={100} tick={{ fontSize: 11 }} />
                  <Tooltip
                    contentStyle={{ background: '#ffffff', border: '1px solid #e5e7eb', borderRadius: '8px', boxShadow: '0 4px 6px -1px rgba(0, 0, 0, 0.1)' }}
                    itemStyle={{ color: '#374151' }}
                    labelStyle={{ color: '#6b7280', marginBottom: '4px', fontWeight: 600 }}
                    cursor={{ fill: 'rgba(0, 84, 166, 0.05)' }}
                  />
                  <Bar dataKey="value" radius={[0, 4, 4, 0]}>
                    {chartCiudades.map((_, idx) => <Cell key={idx} fill={COLORS[idx % COLORS.length]} />)}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            ) : <p className="text-gray-500 text-center py-10">No hay inventario reservado</p>}
          </div>

          <div className="bg-white rounded-2xl p-6 shadow-sm border border-gray-200">
            <h3 className="text-lg font-semibold mb-4 text-marca-primario">Reservas por Tipo</h3>
            {chartFormatos.length > 0 ? (
              <ResponsiveContainer width="100%" height={250}>
                <BarChart data={chartFormatos}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e5e7eb" />
                  <XAxis dataKey="name" stroke="#6b7280" tick={{ fontSize: 10 }} />
                  <YAxis stroke="#6b7280" />
                  <Tooltip
                    contentStyle={{ background: '#ffffff', border: '1px solid #e5e7eb', borderRadius: '8px', boxShadow: '0 4px 6px -1px rgba(0, 0, 0, 0.1)' }}
                    itemStyle={{ color: '#374151' }}
                    labelStyle={{ color: '#6b7280', marginBottom: '4px', fontWeight: 600 }}
                    cursor={{ fill: 'rgba(0, 84, 166, 0.05)' }}
                  />
                  <Bar dataKey="value" radius={[4, 4, 0, 0]}>
                    {chartFormatos.map((_, idx) => <Cell key={idx} fill={COLORS[idx % COLORS.length]} />)}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            ) : <p className="text-gray-500 text-center py-10">No hay inventario reservado</p>}
          </div>
        </div>
        )}

        {/* Map (oculto en UDC: aeropuerto sin geolocalización) */}
        <div className={`bg-white rounded-2xl shadow-sm border border-gray-200 overflow-hidden ${esUDC ? 'hidden' : ''}`}>
          <div className="p-4 border-b border-gray-200 flex items-center gap-4 bg-gray-50">
            <MapIcon className="h-5 w-5 text-marca-primario" />
            <h3 className="text-lg font-semibold text-marca-primario">Mapa de Ubicaciones</h3>
            <div className="flex items-center gap-2 ml-auto">
              <select value={searchRange} onChange={(e) => setSearchRange(parseInt(e.target.value))} className="px-2 py-1.5 bg-white border border-gray-300 rounded-lg text-xs text-gray-700">
                <option value={100}>100m</option>
                <option value={200}>200m</option>
                <option value={300}>300m</option>
                <option value={500}>500m</option>
                <option value={1000}>1km</option>
              </select>
              {isLoaded && (
                <Autocomplete onLoad={(ac) => { autocompleteRef.current = ac; }} onPlaceChanged={handlePOIPlaceChanged} options={{ componentRestrictions: { country: 'mx' } }}>
                  <input type="text" value={poiSearch} onChange={(e) => setPoiSearch(e.target.value)} placeholder="Buscar POI..." className="px-3 py-1.5 bg-white border border-gray-300 rounded-lg text-sm w-48 focus:outline-none focus:ring-2 focus:ring-marca-primario text-gray-700" />
                </Autocomplete>
              )}
              {poiMarkers.length > 0 && (
                <button onClick={() => setPoiMarkers([])} className="px-3 py-1.5 bg-red-50 text-red-600 border border-red-200 rounded-lg text-xs hover:bg-red-100 transition-colors">Limpiar</button>
              )}
              {verAudiencia && maxImpactosPin > 0 && (
                <button onClick={() => setPinesPorImpactos(v => !v)} aria-pressed={pinesPorImpactos}
                  className={`px-3 py-1.5 rounded-lg text-xs border transition-colors ${pinesPorImpactos ? 'bg-violet-600 text-white border-violet-600' : 'bg-white text-violet-700 border-violet-200 hover:bg-violet-50'}`}>
                  Color por impactos
                </button>
              )}
            </div>
          </div>
          {verAudiencia && pinesPorImpactos && (
            <div className="flex items-center gap-2 px-4 py-1.5 text-[11px] text-gray-500 border-b border-gray-100">
              <span>Menos impactos</span>
              {ESCALA_IMPACTOS.map(c => <span key={c} className="h-2.5 w-6 rounded-sm" style={{ backgroundColor: c }} />)}
              <span>Más impactos</span>
              <span className="ml-3 inline-flex items-center gap-1"><span className="h-2.5 w-2.5 rounded-full bg-zinc-300" />Sin dato</span>
            </div>
          )}
          <div className="h-[500px]">
            {isLoaded ? (
              <GoogleMap
                mapContainerStyle={{ width: '100%', height: '100%' }}
                center={mapCenter}
                zoom={12}
                options={{ styles: MAPA_ESTILOS, disableDefaultUI: true, zoomControl: true }}
                onLoad={(map) => {
                  mapRef.current = map;
                  if (catorcenaFilteredInventario.length > 0) {
                    const bounds = new google.maps.LatLngBounds();
                    catorcenaFilteredInventario.forEach(item => {
                      if (item.latitud && item.longitud) {
                        bounds.extend({ lat: item.latitud, lng: item.longitud });
                      }
                    });
                    if (!bounds.isEmpty()) {
                      map.fitBounds(bounds, 50);
                    }
                  }
                }}
              >
                {catorcenaFilteredInventario.map((item) => (
                  item.latitud && item.longitud && (
                    <Marker
                      key={item.id}
                      position={{ lat: item.latitud, lng: item.longitud }}
                      onClick={() => setSelectedMarker(item)}
                      icon={{
                        path: google.maps.SymbolPath.CIRCLE,
                        scale: 8,
                        // Prioridad: no vigente (gris) > impactos (si se activó) > origen en campaña > tipo de cara.
                        fillColor: esNoVigente(item) ? MAPA_GRIS
                          : (verAudiencia && pinesPorImpactos ? (colorImpactos(item.aud_impactos, maxImpactosPin) || '#d4d4d8') : null)
                          || origenColor(item, mostrarOrigen)
                          || (String(item.tipo_de_cara).startsWith('Flujo') ? '#ef4444' : String(item.tipo_de_cara).startsWith('Contraflujo') ? '#3b82f6' : COLOR_PRIMARIO),
                        fillOpacity: esNoVigente(item) ? 0.75 : 0.9,
                        strokeColor: esNoVigente(item) ? '#6b7280' : '#ffffff',
                        strokeWeight: 2,
                      }}
                    />
                  )
                ))}
                {selectedMarker && (
                  <InfoWindow
                    position={{ lat: selectedMarker.latitud, lng: selectedMarker.longitud }}
                    onCloseClick={() => setSelectedMarker(null)}
                  >
                    <div className="p-2 min-w-[200px]" style={{ color: '#000' }}>
                      {selectedMarker.imagen_url && (
                        <img src={selectedMarker.imagen_url} alt={selectedMarker.codigo_unico}
                          onClick={() => abrirFicha(selectedMarker.ficha_url || selectedMarker.imagen_url, selectedMarker.codigo_unico)}
                          onError={(e) => { e.currentTarget.style.display = 'none'; }}
                          className="w-full h-28 object-cover rounded mb-2 cursor-zoom-in" title="Ver ficha técnica" />
                      )}
                      <h4 className="font-bold text-sm mb-2" style={{ color: COLOR_OSCURO }}>{selectedMarker.codigo_unico}</h4>
                      <div className="text-xs space-y-1">
                        <p><strong>Plaza:</strong> {selectedMarker.plaza || 'N/A'}</p>
                        <p><strong>Tipo:</strong> {selectedMarker.tipo_de_cara || 'N/A'}</p>
                        <p><strong>Formato:</strong> {selectedMarker.mueble || 'N/A'}</p>
                        <p><strong>Ubicacion:</strong> {selectedMarker.ubicacion || 'N/A'}</p>
                        <p><strong>{(selectedMarker.mueble || '').toUpperCase().includes('PUENTE PEATONAL') ? 'Puentes' : 'Caras'}:</strong> {selectedMarker.caras_totales}</p>
                        <p><strong>Tarifa:</strong> {formatCurrency(tarifaBruta(selectedMarker))}</p>
                        {verAudiencia && (
                          <p><strong>Impactos:</strong> {fmtEntero(selectedMarker.aud_impactos)} · <strong>Alcance:</strong> {fmtEntero(selectedMarker.aud_alcance)} · <strong>Frec.:</strong> {fmtFrecuencia(selectedMarker.aud_frecuencia)}</p>
                        )}
                        {mostrarOrigen && origenDe(selectedMarker) && (
                          <p><strong>Origen:</strong>{' '}
                            <span style={{ color: ORIGEN_COLOR[origenDe(selectedMarker)!] }}>{ORIGEN_LABEL[origenDe(selectedMarker)!]}</span>
                          </p>
                        )}
                        {selectedMarker.numero_catorcena && (
                          <p><strong>Periodo:</strong> {tipoPeriodo === 'mensual' && selectedMarker.inicio_periodo ? (() => { const parts = selectedMarker.inicio_periodo.split('-'); return parts.length >= 2 ? `${MESES_LABEL[parseInt(parts[1]) - 1]} ${parts[0]}` : `Cat ${selectedMarker.numero_catorcena} / ${selectedMarker.anio_catorcena}`; })() : `Cat ${selectedMarker.numero_catorcena} / ${selectedMarker.anio_catorcena}`}</p>
                        )}
                      </div>
                    </div>
                  </InfoWindow>
                )}
                {poiMarkers.map(marker => (
                  <Circle key={marker.id} center={marker.position} radius={marker.range} options={{ strokeColor: COLOR_ACENTO, strokeOpacity: 0.8, strokeWeight: 2, fillColor: COLOR_ACENTO, fillOpacity: 0.15 }} />
                ))}
              </GoogleMap>
            ) : (
              <div className="flex items-center justify-center h-full bg-gray-50">
                <Loader2 className="h-8 w-8 animate-spin text-marca-primario" />
              </div>
            )}
          </div>
        </div>

        {/* Footer */}
        <div className="bg-white rounded-2xl shadow-sm border border-gray-200 p-6 mt-6">
          <div className="flex flex-col md:flex-row items-center justify-between gap-4">
            <div className="flex items-center gap-4">
              <img src={MARCA.logoUrl} alt={MARCA.nombre} className="h-10 w-auto" />
              <div className="border-l border-gray-200 pl-4">
                <p className="text-sm font-medium text-gray-700">{MARCA.nombre}</p>
                <p className="text-xs text-gray-500">{MARCA.lema}</p>
              </div>
            </div>
            <div className="text-center md:text-right">
              <p className="text-sm text-gray-500">&copy; {new Date().getFullYear()} Todos los derechos reservados</p>
              <p className="text-xs text-gray-400 mt-1">Esta propuesta es confidencial y de uso exclusivo para el destinatario</p>
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}
