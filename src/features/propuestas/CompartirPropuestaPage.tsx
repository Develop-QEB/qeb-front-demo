import { useParams, useNavigate, useSearchParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, useMemo, useRef, useCallback, memo } from 'react';
import {
  ArrowLeft, Share2, Download, FileText, Map as MapIcon, Copy, Check, Loader2,
  ChevronDown, ChevronRight, Filter, ArrowUpDown, Layers, FileSpreadsheet, ExternalLink, X, Maximize2, Eye, EyeOff
} from 'lucide-react';
import { GoogleMap, useLoadScript, Marker, InfoWindow } from '@react-google-maps/api';
import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, Cell } from 'recharts';
import { propuestasService, InventarioReservado, PropuestaFullDetails } from '../../services/propuestas.service';
import { UdcReservadosTable } from './UdcReservadosTable';
import { UdcMapaAeropuerto } from './UdcMapaAeropuerto';
import { udcFichaImg, udcFichaDe, udcMapaCoord, UDC_MAPA_COORDS, UDC_MAPA_COORDS_PB, udcPantallaNum } from '../../lib/udc';
import udcMapaPA from './assets/udc-mapa-aicm-t1.jpg';
import udcMapaPB from './assets/udc-mapa-aicm-t1-pb.jpg';
import { formatCurrency, formatDate } from '../../lib/utils';
import { toNum } from '../../utils/excelFormat';
import { descargarExcelCompartir, FMT_COORD } from '../../utils/excelCompartir';
import { horarioLabel } from '../../lib/periodos';
import { PERIODOS_LIBRES } from '../../config/featureFlags';
import { useThemeStore } from '../../store/themeStore';
// Versionado de circuitos completados: filas/pines 'no_vigente' en gris,
// leyenda "Última versión completada", estilos de PDF/Excel.
import {
  esNoVigente, hayNoVigentes, estadoTexto, leyendaVersion,
  NO_VIGENTE_LABEL, NO_VIGENTE_LEYENDA, NO_VIGENTE_CHIP, MAPA_GRIS, PDF_GRIS_FONDO,
} from './versionCompletado';
// Origen en campañas: azul = se vino de la propuesta en el pase a ventas,
// verde = se agrego despues dentro de la campaña (pase a ventas incompleto).
import {
  origenColor, origenTexto, origenDe, tieneOrigen, hayAgregadasEnCampana, contarPorOrigen,
  excelFondoOrigen, pdfEstiloCompartir, ORIGEN_COLOR, ORIGEN_LABEL, ORIGEN_LEYENDA, PDF_ORIGEN_FONDO,
} from './origenReserva';

// Config UNICA de Google Maps (mismo id/key/libraries en toda la app) para
// que el script se inyecte una sola vez. Ver src/config/googleMaps.ts.
import { GOOGLE_MAPS_LOADER_OPTIONS } from '../../config/googleMaps';
import { MARCA, rgb } from '../../config/marca';
// Capas de POI / poligonos con las que Trafico armo cada circuito (Buscador de
// Formatos -> capasMapa.ts). Vista interna: llegan TODAS, incluidas las que
// Trafico oculto al cliente; aqui se pueden mostrar/ocultar y borrar.
import { capasMapaService } from '../../services/capasMapa.service';
import { CapaMapa, boundsDeCapas, crearFiltroCapas } from './capasMapa';
import { CapasMapaPanel } from './CapasMapaPanel';
import { CapasMapaOverlay } from './CapasMapaOverlay';
// Buscador de POI libre (misma busqueda por area que el Buscador de Formatos).
import { PoiBuscadorMapa, PoiMapaOverlay } from './PoiBuscadorMapa';
import { DisponibilidadModal } from './DisponibilidadModal';
import { disponibilidadService, enlaceDisponibilidad } from '../../services/disponibilidad.service';
import type { POIEncontrado } from './poiBusqueda';
import { MiniaturaSitio } from './fichasProveedor';
import { useFichaLightbox } from './useFichaLightbox';
import { audienciaService } from '../../services/audiencia.service';
import { AudienciaSeccion, InsigniaUbicacion } from '../audiencia/AudienciaSeccion';
import { agregarPaginaAudiencia } from '../audiencia/pdfAudiencia';
import { agregarFichasInventario } from './pdfFichas';
import { fmtEntero, fmtFrecuencia } from '../audiencia/formato';
import { mostrarOperacion } from '../../lib/articuloManual';

// Purple Brand Colors for Compartir
const PURPLE_PRIMARY = '#8B5CF6';
const PURPLE_DARK = '#6D28D9';
const PURPLE_LIGHT = '#A78BFA';
const PURPLE_ACCENT = '#C084FC';

// Dark map styles with IMU colors
const DARK_MAP_STYLES = [
  { elementType: 'geometry', stylers: [{ color: '#1a1a2e' }] },
  { elementType: 'labels.icon', stylers: [{ visibility: 'off' }] },
  { elementType: 'labels.text.stroke', stylers: [{ color: '#1a1a2e' }] },
  { elementType: 'labels.text.fill', stylers: [{ color: '#60a5fa' }] },
  { featureType: 'road', elementType: 'geometry', stylers: [{ color: '#2d2d44' }] },
  { featureType: 'water', elementType: 'geometry', stylers: [{ color: '#0f0f1a' }] },
];

// Helper functions
const MESES_LABEL = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];

function formatInicioPeriodo(item: InventarioReservado, tipoPeriodo?: string): string {
  // El periodo (catorcena vs mes) lo manda el tipoPeriodo de la propuesta.
  // Los circuitos digitales son catorcenales (reservas de 13 días, una catorcena
  // c/u) y deben mostrar su catorcena — NO forzar a mes. (Ticket #414: tráfico
  // veía las caras digitales como mensuales cuando son catorcenales.)
  if (tipoPeriodo === 'mensual' && item.inicio_periodo) {
    const parts = item.inicio_periodo.split(/[-T]/);
    if (parts.length >= 2) {
      const month = parseInt(parts[1]) - 1;
      if (month >= 0 && month < 12) return `${MESES_LABEL[month]} ${parts[0]}`;
    }
  }
  if (item.numero_catorcena && item.anio_catorcena) {
    return `Cat ${item.numero_catorcena} / ${item.anio_catorcena}`;
  }
  return 'Sin asignar';
}

// Clave estable de catorcena de una fila (mensual usa "YYYY-MM"; catorcenal usa
// "YYYY-NN"). Debe coincidir EXACTO con catKeyOf() de ClientePropuestaMapPage para que
// el alcance compartido por URL (?periodos / ?sel) reconstruya el mismo subconjunto.
function catKeyOf(item: InventarioReservado, tipoPeriodo?: string): string {
  if (tipoPeriodo === 'mensual' && item.inicio_periodo) return item.inicio_periodo.substring(0, 7);
  if (item.numero_catorcena && item.anio_catorcena) return `${item.anio_catorcena}-${item.numero_catorcena}`;
  return 'sin';
}

// Tarifa BRUTA por cara (costo/caras). El campo tarifa_publica viene diluido por
// las bonificadas (= costo/(renta+bonif)); multiplicarlo x caras_renta cuenta doble
// la bonificacion y da inversion de MENOS. La inversion correcta = tarifa_bruta_sc x
// caras_totales (= costo bruto, lo que paga el cliente). Las bonificadas ya van diluidas.
function tarifaBruta(item: InventarioReservado): number {
  return Number((item as any).tarifa_bruta_sc) || Number(item.tarifa_publica) || 0;
}
function inversionBruta(item: InventarioReservado): number {
  return tarifaBruta(item) * (Number(item.caras_totales) || 0);
}

// Filter types (from CampanaDetailPage)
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
  /** Llave del circuito (solicitud_caras_id) y su nombre: "Circuito N · formato · operación". */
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

const MESES_CORTOS_COM = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];
function formatDayMonthCom(dateStr: string | null | undefined): string {
  if (!dateStr) return '';
  const parts = String(dateStr).split(/[-T]/);
  if (parts.length < 3) return '';
  const day = parseInt(parts[2]).toString();
  const month = parseInt(parts[1]) - 1;
  return month >= 0 && month < 12 ? `${day} ${MESES_CORTOS_COM[month]}` : '';
}

function applyFilters<T>(data: T[], filters: FilterCondition[]): T[] {
  if (filters.length === 0) return data;
  return data.filter(item => {
    return filters.every(filter => {
      const fieldValue = (item as Record<string, unknown>)[filter.field];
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

// Marker memoizado: solo se re-renderiza si cambia SU item/selección. Sin esto,
// cada toggle de checkbox recreaba las ~5010 instancias de google.maps.Marker en el
// hilo principal (freeze/crash en propuestas grandes). Con memo + onSelect estable,
// togglear un item solo actualiza los markers cuyo isSelected cambió.
const MapMarker = memo(function MapMarker({ item, isSelected, mostrarOrigen, onSelect }: {
  item: InventarioReservado;
  isSelected: boolean;
  /** Contexto campaña: colorear por origen (azul propuesta / verde campaña). */
  mostrarOrigen: boolean;
  onSelect: (item: InventarioReservado) => void;
}) {
  if (!item.latitud || !item.longitud) return null;
  // Pieza desplazada/quitada despues de completar el circuito: pin gris.
  const noVigente = esNoVigente(item);
  // Prioridad de color: seleccion > no vigente (gris) > origen > tipo de cara.
  const colorOrigen = origenColor(item, mostrarOrigen);
  return (
    <Marker
      position={{ lat: item.latitud, lng: item.longitud }}
      onClick={() => onSelect(item)}
      icon={{
        path: google.maps.SymbolPath.CIRCLE,
        scale: isSelected ? 10 : 7,
        fillColor: isSelected
          ? '#22c55e' // Verde si está seleccionado
          : noVigente ? MAPA_GRIS
          : colorOrigen
          || (String(item.tipo_de_cara).startsWith('Flujo') ? '#ef4444' : String(item.tipo_de_cara).startsWith('Contraflujo') ? '#3b82f6' : '#a855f7'),
        fillOpacity: isSelected ? 1 : noVigente ? 0.75 : 0.9,
        strokeColor: noVigente && !isSelected ? '#6b7280' : '#fff',
        strokeWeight: isSelected ? 3 : 1.5,
      }}
    />
  );
});

// Fila de detalle memoizada: togglear un checkbox solo re-renderiza la fila afectada,
// no las miles de filas de los grupos expandidos.
const DetailRow = memo(function DetailRow({ item, isSelected, isDark, mostrarOrigen, onToggle, onFicha }: {
  item: InventarioReservado;
  /** Abre la ficha técnica del proveedor en grande (lightbox). */
  onFicha: (url: string | null | undefined, titulo?: string | null) => void;
  isSelected: boolean;
  isDark: boolean;
  /** Contexto campaña: marcar origen (azul propuesta / verde campaña). */
  mostrarOrigen: boolean;
  onToggle: (key: string) => void;
}) {
  const inv = inversionBruta(item);
  const key = item.rsv_ids;
  // 'no_vigente' = estaba en la ultima version completada del circuito pero se
  // desplazo (multireservas) o se quito a mano: fila en gris + etiqueta.
  const noVigente = esNoVigente(item);
  const colorOrigen = noVigente ? null : origenColor(item, mostrarOrigen);
  const origen = mostrarOrigen ? origenDe(item) : null;
  return (
    <tr
      onClick={() => onToggle(key)}
      title={noVigente ? (item.motivo_no_vigente || NO_VIGENTE_LEYENDA) : (origen ? ORIGEN_LABEL[origen] : undefined)}
      // Barra de color a la izquierda = origen del inventario en la campaña.
      style={colorOrigen ? { boxShadow: `inset 4px 0 0 0 ${colorOrigen}` } : undefined}
      className={`cursor-pointer transition-colors ${isSelected ? 'bg-purple-500/10' : 'hover:bg-purple-500/5'} ${noVigente ? 'opacity-50 grayscale italic' : ''}`}
    >
      <td className="px-3 py-2" onClick={(e) => e.stopPropagation()}>
        <input type="checkbox" checked={isSelected} onChange={() => onToggle(key)} className="checkbox-purple" />
      </td>
      <td className={`px-3 py-2 font-mono text-xs ${isDark ? 'text-blue-300' : 'text-blue-600'}`}>
        {colorOrigen && (
          <span
            className="inline-block h-2 w-2 rounded-full mr-1.5 align-middle"
            style={{ backgroundColor: colorOrigen }}
          />
        )}
        <MiniaturaSitio fila={item} onAbrir={onFicha} className="h-8 w-12 mr-2 align-middle not-italic" />
        {item.codigo_unico}
        {noVigente && (
          <span className={`ml-2 px-1.5 py-0.5 rounded text-[10px] font-semibold not-italic font-sans border ${isDark ? 'bg-zinc-700 text-zinc-200 border-zinc-500' : 'bg-gray-200 text-gray-700 border-gray-400'}`}>
            {NO_VIGENTE_LABEL}
          </span>
        )}
        {origen === 'campana' && (
          <span className="ml-2 px-1.5 py-0.5 rounded text-[10px] font-semibold not-italic font-sans border" style={{ backgroundColor: `${ORIGEN_COLOR.campana}22`, color: ORIGEN_COLOR.campana, borderColor: `${ORIGEN_COLOR.campana}66` }}>
            Nuevo en campaña
          </span>
        )}
        {/* Horario diario (digital): no hay columna Periodo en pantalla (va en el header
            de grupo), así que la franja del circuito se cuelga bajo el código. */}
        {item.tradicional_digital === 'Digital' && (item.hora_inicio || item.hora_fin) && (
          <span className="block text-[10px] text-purple-400 font-medium mt-0.5 not-italic font-sans" title="Horario diario (digital)">⏱ {horarioLabel(item.hora_inicio, item.hora_fin)}</span>
        )}
      </td>
      <td className={`px-3 py-2 text-xs ${isDark ? 'text-zinc-300' : 'text-gray-700'}`}>{item.plaza || '-'}</td>
      <td className={`px-3 py-2 text-xs ${isDark ? 'text-zinc-400' : 'text-gray-600'}`}>
        {item.mueble || '-'}
        {item.tipo_de_mueble && item.tipo_de_mueble?.toUpperCase() !== item.mueble?.toUpperCase() && (
          <span className={`block text-[10px] ${isDark ? 'text-zinc-500' : 'text-gray-500'}`}>{item.tipo_de_mueble}</span>
        )}
      </td>
      <td className={`px-3 py-2 text-center font-semibold text-xs ${isDark ? 'text-white' : 'text-gray-900'}`}>{item.caras_totales}</td>
      <td className={`px-3 py-2 text-right text-xs font-mono ${isDark ? 'text-zinc-500' : 'text-gray-500'}`}>{item.latitud?.toFixed(6) || '-'}</td>
      <td className={`px-3 py-2 text-right text-xs font-mono ${isDark ? 'text-zinc-500' : 'text-gray-500'}`}>{item.longitud?.toFixed(6) || '-'}</td>
      <td className={`px-3 py-2 text-right text-xs ${isDark ? 'text-amber-300' : 'text-amber-700'}`}>{formatCurrency(tarifaBruta(item))}</td>
      <td className={`px-3 py-2 text-right font-medium text-xs ${isDark ? 'text-emerald-300' : 'text-emerald-700'}`}>{formatCurrency(inv)}</td>
      <td className={`px-3 py-2 text-right text-xs tabular-nums ${isDark ? 'text-zinc-200' : 'text-gray-700'}`}>
        {item.aud_impactos != null ? fmtEntero(item.aud_impactos) : <span className={isDark ? 'text-zinc-500' : 'text-gray-400'}>Sin dato</span>}
        <span className="block not-italic"><InsigniaUbicacion nivel={item.aud_nivel} isDark={isDark} /></span>
      </td>
      <td className={`px-3 py-2 text-right text-xs tabular-nums ${isDark ? 'text-zinc-300' : 'text-gray-600'}`}>
        {item.aud_alcance != null ? fmtEntero(item.aud_alcance) : <span className={isDark ? 'text-zinc-500' : 'text-gray-400'}>Sin dato</span>}
      </td>
    </tr>
  );
});

export function CompartirPropuestaPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const isDark = useThemeStore((s) => s.theme) === 'dark';
  const propuestaId = id ? parseInt(id, 10) : 0;
  const mapRef = useRef<google.maps.Map | null>(null);

  // States
  const [copied, setCopied] = useState(false);
  const [expandedResumen, setExpandedResumen] = useState<Set<string>>(new Set());
  const [filterText, setFilterText] = useState('');
  const [filterPeriodo, setFilterPeriodo] = useState('');
  const [sortField, setSortField] = useState<string>('');
  const [sortOrder, setSortOrder] = useState<'asc' | 'desc'>('asc');
  const [selectedItems, setSelectedItems] = useState<Set<string>>(new Set());
  const [selectedCatorcenas, setSelectedCatorcenas] = useState<Set<string>>(new Set());

  // rsv_ids es único por fila (id de inventario se repite entre catorcenas), úsalo como llave de selección
  const itemKey = (i: InventarioReservado): string => i.rsv_ids;

  // Filter states
  const [filters, setFilters] = useState<FilterCondition[]>([]);
  const [showFilters, setShowFilters] = useState(false);

  // POI states
  const [poiMarkers, setPoiMarkers] = useState<POIEncontrado[]>([]);
  const [searchRange, setSearchRange] = useState(300);
  const [selectedMarker, setSelectedMarker] = useState<InventarioReservado | null>(null);
  // El mapa embebido pinta un marker por inventario (miles en propuestas grandes) y es
  // lo más pesado de la página. Colapsado por default: así los checkboxes van fluidos y
  // el mapa solo se monta cuando el usuario lo pide. ("Ver Mapa"/"Expandir Mapa" siguen
  // abriendo el visor completo aparte.)
  const [showMap, setShowMap] = useState(false);
  // Capas de Trafico prendidas en el mapa (nacen apagadas: son "activables").
  const [capasActivas, setCapasActivas] = useState<Set<number>>(new Set());
  const [capaOcupadaId, setCapaOcupadaId] = useState<number | null>(null);
  const queryClient = useQueryClient();

  // Google Maps
  const { isLoaded } = useLoadScript(GOOGLE_MAPS_LOADER_OPTIONS);

  // Switch de disponibilidad: con el switch encendido la vista del cliente es
  // otra (todo lo disponible + selección); aquí solo se avisa y se enlaza.
  const [showDisponibilidad, setShowDisponibilidad] = useState(false);
  const { data: dispPanel } = useQuery({
    queryKey: ['propuesta-disponibilidad', propuestaId],
    queryFn: () => disponibilidadService.getPanel(propuestaId),
    enabled: propuestaId > 0,
  });
  const dispActiva = !!dispPanel?.config?.activo;

  // Queries
  const { data: details, isLoading: loadingDetails } = useQuery({
    queryKey: ['propuesta-full', propuestaId],
    queryFn: () => propuestasService.getFullDetails(propuestaId),
    enabled: propuestaId > 0,
  });

  const { data: inventario, isLoading: loadingInventario } = useQuery({
    queryKey: ['propuesta-inventario', propuestaId],
    queryFn: () => propuestasService.getInventarioReservado(propuestaId),
    enabled: propuestaId > 0,
  });

  // Capas por circuito (solicitud_caras_id). Como todo se resuelve por la
  // propuesta (idquote), sirven igual para la campaña (?ctx=campana).
  const { data: capas = [] } = useQuery({
    queryKey: ['capas-mapa', propuestaId],
    queryFn: () => capasMapaService.listarPorPropuesta(propuestaId),
    enabled: propuestaId > 0,
  });

  // PERIODOS_LIBRES: todo es 'mensual' (fechas libres) → meses, nunca "Cat N / AAAA".
  // Debe coincidir con ClientePropuestaMapPage (catKeyOf del alcance compartido por URL).
  const tipoPeriodo = PERIODOS_LIBRES ? 'mensual' : ((details?.cotizacion as any)?.tipo_periodo || 'catorcena');
  // UDC (aeropuerto AICM): sin geolocalización → en compartir se oculta el
  // "Resumen de Circuitos" + mapa y se muestra la ficha técnica de reservados.
  const esUDC = ((details?.propuesta as any)?.sap_database || (details?.solicitud as any)?.sap_database || '').toString().toUpperCase() === 'UDC';

  // Leyenda de contexto: la misma vista sirve para compartir desde PROPUESTAS
  // ("Circuitos Muestra") y desde CAMPAÑAS ("Circuitos Confirmados"). La decide
  // el punto de entrada vía ?ctx=campana (lo agrega CampanasPage al navegar), NO
  // los datos: una propuesta con campaña compartida desde Propuestas sigue siendo
  // muestra. Aplica en UI, PDF (pie de TODAS las páginas, no removible), Excel
  // (todas las hojas) y se propaga a los enlaces públicos del cliente.
  const esCampana = searchParams.get('ctx') === 'campana';
  const leyendaCircuitos = esCampana ? 'Circuitos Confirmados' : 'Circuitos Muestra';

  // Colorear por origen SOLO en campañas y solo si el backend pudo clasificar
  // (hay foto del pase a ventas). En propuestas no aplica: todo viene de ahi.
  const mostrarOrigen = esCampana && tieneOrigen(inventario);

  // Master catorcena-filtered inventario (affects everything: KPIs, charts, map, resumen)
  const catorcenaFilteredInventario = useMemo(() => {
    if (!inventario) return [];
    if (selectedCatorcenas.size === 0) return inventario as InventarioReservado[];
    return (inventario as InventarioReservado[]).filter(i => selectedCatorcenas.has(catKeyOf(i, tipoPeriodo)));
  }, [inventario, selectedCatorcenas, tipoPeriodo]);

  // Ficha técnica del proveedor en grande + métricas de audiencia (SANKOFA).
  // Lo no vigente (gris) no cuenta: ya no es parte de lo que se compra.
  const { abrir: abrirFicha, nodo: lightboxFicha } = useFichaLightbox();
  // Métricas de audiencia: servicio único sobre lo reservado (propuesta) o lo
  // vendido (campaña). El front no calcula nada.
  // Folio visible = el de la campaña (el mismo que la lista de Propuestas).
  const folio = details?.campania?.id ?? propuestaId;
  const audienciaTipo = esCampana && details?.campania?.id ? 'campania' as const : 'propuesta' as const;
  const audienciaId = audienciaTipo === 'campania' ? details!.campania!.id : propuestaId;
  const { data: audiencia, isFetching: cargandoAudiencia } = useQuery({
    queryKey: ['audiencia', audienciaTipo, audienciaId, inventario?.length ?? 0],
    queryFn: () => audienciaService.calcularRegistro(audienciaTipo, audienciaId),
    enabled: audienciaId > 0 && !!details,
    staleTime: 30_000,
  });
  // Interruptor "Mostrar métricas de audiencia" (lo que ve el cliente en el enlace).
  const { data: audienciaVisible = true } = useQuery({
    queryKey: ['audiencia-visible', propuestaId],
    queryFn: () => audienciaService.getVisibilidad(propuestaId),
    enabled: propuestaId > 0,
  });
  const [guardandoVisibilidad, setGuardandoVisibilidad] = useState(false);
  const toggleAudienciaVisible = async () => {
    setGuardandoVisibilidad(true);
    try {
      const v = await audienciaService.setVisibilidad(propuestaId, !audienciaVisible);
      queryClient.setQueryData(['audiencia-visible', propuestaId], v);
    } finally {
      setGuardandoVisibilidad(false);
    }
  };

  // Computed data
  const kpis = useMemo(() => {
    if (!catorcenaFilteredInventario.length) return { total: 0, renta: 0, bonificadas: 0, inversion: 0 };

    // Calculate from actual reserved/sold inventory (real data)
    const renta = catorcenaFilteredInventario.reduce((sum, i) => sum + Number(i.caras_renta || 0), 0);
    const bonificadas = catorcenaFilteredInventario.reduce((sum, i) => sum + Number(i.caras_bonificadas || 0), 0);
    const total = renta + bonificadas;

    // Inversion BRUTA = tarifa_bruta_sc (costo/caras) x caras_totales = costo.
    // Las bonificadas ya van diluidas en la tarifa; NO se multiplica por caras_renta
    // (eso contaba doble la bonificacion y daba inversion de menos, el bug del $299).
    const inversion = catorcenaFilteredInventario.reduce((sum, i) => sum + inversionBruta(i), 0);

    return { total, renta, bonificadas, inversion };
  }, [catorcenaFilteredInventario]);

  // Charts data (respond to catorcena filter)
  const chartCiudades = useMemo(() => {
    if (!catorcenaFilteredInventario.length) return [];
    const counts: Record<string, number> = {};
    catorcenaFilteredInventario.forEach(i => {
      const ciudad = i.plaza || 'Sin ciudad';
      counts[ciudad] = (counts[ciudad] || 0) + (Number(i.caras_totales) || 0);
    });
    return Object.entries(counts).map(([name, value]) => ({ name, value })).sort((a, b) => b.value - a.value).slice(0, 10);
  }, [catorcenaFilteredInventario]);

  const chartFormatos = useMemo(() => {
    if (!catorcenaFilteredInventario.length) return [];
    const counts: Record<string, number> = {};
    catorcenaFilteredInventario.forEach(i => {
      const formato = i.mueble || 'Otros';
      counts[formato] = (counts[formato] || 0) + (Number(i.caras_totales) || 0);
    });
    return Object.entries(counts).map(([name, value]) => ({ name, value })).sort((a, b) => b.value - a.value);
  }, [catorcenaFilteredInventario]);

  // Capas prendidas = filtro espacial ademas de visualizacion: el mapa deja solo
  // el inventario que cumple el criterio (dentro de "cerca de" / fuera de "lejos
  // de"), igual que el "Conservar" del Buscador de Formatos.
  const filtroCapas = useMemo(
    () => crearFiltroCapas(capas.filter(c => capasActivas.has(c.id))),
    [capas, capasActivas]
  );

  // Markers visibles en el mapa (con coords, respetando la selección y las capas
  // prendidas). Memoizado para no reconstruir el arreglo salvo que algo cambie.
  const visibleMarkers = useMemo(() => {
    return catorcenaFilteredInventario.filter(i =>
      i.latitud && i.longitud && (selectedItems.size === 0 || selectedItems.has(i.rsv_ids))
      && (!filtroCapas || filtroCapas(i.latitud, i.longitud))
    );
  }, [catorcenaFilteredInventario, selectedItems, filtroCapas]);

  // En el mapa EMBEBIDO: si hay demasiados pines (>2000) y no hay selección, no pintarlos
  // todos (traba el navegador). Se piden que seleccione circuitos primero. NO aplica a
  // "Expandir Mapa" (visor aparte), que sí muestra todo sin selección.
  const MAX_PINES_INLINE = 2000;
  const demasiadosPines = selectedItems.size === 0 && visibleMarkers.length > MAX_PINES_INLINE;

  // ---- Capas de Trafico ----
  // Circuitos con inventario en el alcance actual (chips de catorcena): las
  // capas de circuitos fuera se atenúan en el panel. Nombre legible por circuito.
  const circuitosVisibles = useMemo(() => {
    const s = new Set<number>();
    catorcenaFilteredInventario.forEach(i => { if (i.solicitud_caras_id) s.add(i.solicitud_caras_id); });
    return s;
  }, [catorcenaFilteredInventario]);
  const nombreCircuito = useCallback((scId: number): string | null => {
    const item = (inventario || []).find(i => i.solicitud_caras_id === scId);
    if (!item) return null;
    return [mostrarOperacion(item.articulo), item.formato || item.mueble].filter(Boolean).join(' · ') || null;
  }, [inventario]);
  // Al prender una capa se encuadra el mapa para que se vea (si esta montado).
  const handleToggleCapa = (id: number) => {
    const capa = capas.find(c => c.id === id);
    if (capa && !capasActivas.has(id) && mapRef.current) {
      const b = boundsDeCapas([capa]);
      if (b) mapRef.current.fitBounds(b, 60);
    }
    setCapasActivas(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  };
  const toggleTodasCapas = (activar: boolean) => {
    setCapasActivas(activar ? new Set(capas.map(c => c.id)) : new Set());
  };
  const handleCambiarVisibleCapa = async (capa: CapaMapa, visible: boolean) => {
    setCapaOcupadaId(capa.id);
    try {
      await capasMapaService.actualizar(capa.id, { visibleCliente: visible });
      await queryClient.invalidateQueries({ queryKey: ['capas-mapa', propuestaId] });
    } catch (err) {
      window.alert(err instanceof Error ? err.message : 'No se pudo actualizar la capa');
    } finally {
      setCapaOcupadaId(null);
    }
  };
  const handleEliminarCapa = async (capa: CapaMapa) => {
    if (!window.confirm(`¿Eliminar la capa "${capa.nombre}"?\n\nDejará de verse aquí y en el link del cliente. El circuito no cambia.`)) return;
    setCapaOcupadaId(capa.id);
    try {
      await capasMapaService.eliminar(capa.id);
      setCapasActivas(prev => { const next = new Set(prev); next.delete(capa.id); return next; });
      await queryClient.invalidateQueries({ queryKey: ['capas-mapa', propuestaId] });
    } catch (err) {
      window.alert(err instanceof Error ? err.message : 'No se pudo eliminar la capa');
    } finally {
      setCapaOcupadaId(null);
    }
  };

  // Map center (responds to catorcena filter)
  const mapCenter = useMemo(() => {
    if (!catorcenaFilteredInventario.length) return { lat: 20.6597, lng: -103.3496 };
    const validItems = catorcenaFilteredInventario.filter(i => i.latitud && i.longitud);
    if (validItems.length === 0) return { lat: 20.6597, lng: -103.3496 };
    const avgLat = validItems.reduce((sum, i) => sum + i.latitud, 0) / validItems.length;
    const avgLng = validItems.reduce((sum, i) => sum + i.longitud, 0) / validItems.length;
    return { lat: avgLat, lng: avgLng };
  }, [catorcenaFilteredInventario]);

  // Filtered inventario (used by resumen)
  // Available periods for dropdown
  const periodoOptions = useMemo(() => {
    const set = new Map<string, string>();

    if (tipoPeriodo === 'mensual') {
      // For monthly: derive unique months from inventory inicio_periodo
      if (inventario) {
        (inventario as InventarioReservado[]).forEach(i => {
          if (i.inicio_periodo) {
            const key = i.inicio_periodo.substring(0, 7); // "YYYY-MM"
            if (!set.has(key)) {
              const parts = i.inicio_periodo.split('-');
              const label = parts.length >= 2 ? `${MESES_LABEL[parseInt(parts[1]) - 1]} ${parts[0]}` : key;
              set.set(key, label);
            }
          }
        });
      }
    } else {
      // Catorcena mode: generate full range from propuesta
      const catInicio = details?.propuesta?.catorcena_inicio;
      const anioInicio = details?.propuesta?.anio_inicio;
      const catFin = details?.propuesta?.catorcena_fin;
      const anioFin = details?.propuesta?.anio_fin;

      if (catInicio && anioInicio && catFin && anioFin) {
        let year = anioInicio;
        let cat = catInicio;
        while (year < anioFin || (year === anioFin && cat <= catFin)) {
          const key = `${year}-${cat}`;
          set.set(key, `Cat ${cat} / ${year}`);
          cat++;
          if (cat > 26) { cat = 1; year++; }
        }
      }
      if (inventario) {
        (inventario as InventarioReservado[]).forEach(i => {
          if (i.numero_catorcena && i.anio_catorcena) {
            const key = `${i.anio_catorcena}-${i.numero_catorcena}`;
            if (!set.has(key)) set.set(key, `Cat ${i.numero_catorcena} / ${i.anio_catorcena}`);
          }
        });
      }
    }

    return Array.from(set.entries()).map(([value, label]) => ({ value, label })).sort((a, b) => a.value.localeCompare(b.value));
  }, [inventario, details, tipoPeriodo]);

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
    const ids = [...new Set((inventario || []).map(i => i.solicitud_caras_id).filter((x): x is number => !!x))].sort((a, b) => a - b);
    return new Map(ids.map((id, i) => [id, i + 1]));
  }, [inventario]);
  const etiquetaCircuito = useCallback((item?: InventarioReservado): string => {
    if (!item) return 'Circuito';
    const n = item.solicitud_caras_id ? numeroCircuito.get(item.solicitud_caras_id) : undefined;
    return [n ? `Circuito ${n}` : 'Circuito', item.formato || item.mueble, mostrarOperacion(item.articulo)].filter(Boolean).join(' · ');
  }, [numeroCircuito]);

  // Resumen de Caras (grouped by catorcena > circuito from filtered data)
  const resumenCaras = useMemo((): ResumenCatorcenaGroup[] => {
    if (filteredInventario.length === 0) return [];

    const catorcenaMap = new Map<string, Map<string, InventarioReservado[]>>();

    // Un grupo por circuito (no por operación: dos circuitos pueden compartirla).
    filteredInventario.forEach(item => {
      const catKey = formatInicioPeriodo(item, tipoPeriodo);
      const artKey = item.solicitud_caras_id ? `sc:${item.solicitud_caras_id}` : `art:${item.articulo || 'Sin operación'}`;
      if (!catorcenaMap.has(catKey)) catorcenaMap.set(catKey, new Map());
      const artMap = catorcenaMap.get(catKey)!;
      if (!artMap.has(artKey)) artMap.set(artKey, []);
      artMap.get(artKey)!.push(item);
    });

    return Array.from(catorcenaMap.entries()).map(([catorcena, artMap]) => {
      const articulos: ResumenArticuloGroup[] = Array.from(artMap.entries())
        .sort(([a], [b]) => a.localeCompare(b, undefined, { numeric: true }))
        .map(([clave, items]) => ({
        articulo: items[0]?.articulo || 'Sin operación',
        clave,
        circuito: etiquetaCircuito(items[0]),
        items,
        totalCaras: items.reduce((sum, i) => sum + (Number(i.caras_renta) || 0), 0),
        totalBonificadas: items.reduce((sum, i) => sum + (Number(i.caras_bonificadas) || 0), 0),
        totalInversion: items.reduce((sum, i) => sum + inversionBruta(i), 0),
        formatos: [...new Set(items.map(i => i.mueble || 'N/A'))],
        tipos: [...new Set(items.map(i => i.tradicional_digital || 'N/A'))],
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
  }, [filteredInventario, tipoPeriodo, etiquetaCircuito]);

  // Period display — usa fechas GLOBALES de cotización (no caras)
  const periodoInicio = useMemo(() => {
    if (tipoPeriodo === 'mensual') {
      const dateStr = details?.cotizacion?.fecha_inicio;
      if (dateStr) {
        const parts = String(dateStr).split(/[-T]/);
        if (parts.length >= 2) return `${MESES_LABEL[parseInt(parts[1]) - 1]} ${parts[0]}`;
      }
      return 'N/A';
    }
    if (details?.propuesta?.catorcena_inicio && details?.propuesta?.anio_inicio) {
      return `Cat ${details.propuesta.catorcena_inicio} / ${details.propuesta.anio_inicio}`;
    }
    if (!inventario) return 'N/A';
    const catorcenas = inventario
      .filter(i => i.numero_catorcena && i.anio_catorcena)
      .map(i => ({ num: i.numero_catorcena!, year: i.anio_catorcena! }));
    if (catorcenas.length > 0) {
      const sorted = catorcenas.sort((a, b) => a.year !== b.year ? a.year - b.year : a.num - b.num);
      return `Cat ${sorted[0].num} / ${sorted[0].year}`;
    }
    return 'N/A';
  }, [details, inventario, tipoPeriodo]);

  const periodoFin = useMemo(() => {
    if (tipoPeriodo === 'mensual') {
      const dateStr = details?.cotizacion?.fecha_fin;
      if (dateStr) {
        const parts = String(dateStr).split(/[-T]/);
        if (parts.length >= 2) return `${MESES_LABEL[parseInt(parts[1]) - 1]} ${parts[0]}`;
      }
      return 'N/A';
    }
    if (details?.propuesta?.catorcena_fin && details?.propuesta?.anio_fin) {
      return `Cat ${details.propuesta.catorcena_fin} / ${details.propuesta.anio_fin}`;
    }
    if (!inventario) return 'N/A';
    const catorcenas = inventario
      .filter(i => i.numero_catorcena && i.anio_catorcena)
      .map(i => ({ num: i.numero_catorcena!, year: i.anio_catorcena! }));
    if (catorcenas.length > 0) {
      const sorted = catorcenas.sort((a, b) => a.year !== b.year ? a.year - b.year : a.num - b.num);
      const last = sorted[sorted.length - 1];
      return `Cat ${last.num} / ${last.year}`;
    }
    return 'N/A';
  }, [details, inventario, tipoPeriodo]);

  // Handlers
  const handleCopyLink = () => {
    const params = new URLSearchParams();
    if (esCampana) {
      params.set('ctx', 'campana');
    }
    if (selectedCatorcenas.size > 0) {
      params.set('catorcenas', Array.from(selectedCatorcenas).join(','));
    }
    if (filters.length > 0) {
      params.set('filters', JSON.stringify(filters.map(f => ({ field: f.field, operator: f.operator, value: f.value }))));
    }
    if (filterText) {
      params.set('q', filterText);
    }
    if (filterPeriodo) {
      params.set('periodo', filterPeriodo);
    }
    const qs = params.toString();
    const publicUrl = `${window.location.origin}/cliente/propuesta/${propuestaId}${qs ? `?${qs}` : ''}`;
    navigator.clipboard.writeText(publicUrl);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const handleDownloadXLSX = () => {
    if (!inventario) return;
    // Si hay filas seleccionadas en los checkboxes, exportar SOLO esas. Si no hay
    // selección, exportar todo el inventario.
    const source = selectedItems.size > 0
      ? inventario.filter(i => selectedItems.has(itemKey(i)))
      : inventario;
    if (source.length === 0) return;
    // codigo_unico (completo) va ANTES de Clave (que es solo el prefijo).
    // "Estado" marca las piezas no vigentes (ademas la fila va en gris).
    const headers = ['codigo_unico', 'Clave', 'Plaza', 'Ubicación', 'Formato', 'Tipo Inventario', 'Periodo', 'Horario', 'Lat', 'Long', 'Estado', ...(mostrarOrigen ? ['Origen'] : []), 'NOTAS'];
    const byPlaza: Record<string, InventarioReservado[]> = {};
    for (const i of source) {
      const plaza = i.plaza || 'Sin Plaza';
      if (!byPlaza[plaza]) byPlaza[plaza] = [];
      byPlaza[plaza].push(i);
    }
    const subLeyenda = leyendaVersion(inventario) || undefined;
    // Fila 1: leyenda de contexto en TODAS las hojas (para que no se pierda si
    // borran alguna pestaña). Fila 2: ultima version completada. Luego headers.
    const hojas = Object.keys(byPlaza).sort().map(plaza => ({
      nombre: plaza,
      leyenda: leyendaCircuitos,
      subLeyenda,
      headers,
      filas: byPlaza[plaza].map(i => ({
        noVigente: esNoVigente(i),
        // Tinte azul/verde por origen (solo campañas); el gris de no vigente gana.
        fondoArgb: excelFondoOrigen(i, mostrarOrigen),
        valores: [
          i.codigo_unico || '',
          (i.codigo_unico || '').split('_')[0],
          i.plaza || '',
          i.ubicacion || '',
          i.mueble || '',
          i.tradicional_digital || '',
          formatInicioPeriodo(i, tipoPeriodo),
          i.tradicional_digital === 'Digital' ? horarioLabel(i.hora_inicio, i.hora_fin) : '',
          toNum(i.latitud),
          toNum(i.longitud),
          estadoTexto(i),
          ...(mostrarOrigen ? [origenTexto(i, true)] : []),
          '',
        ],
      })),
      // Lat y Long como celdas tipo número. Corridos a 8/9 al insertar "Horario".
      formatos: { 8: FMT_COORD, 9: FMT_COORD },
    }));
    const sufijo = selectedItems.size > 0 ? '_seleccion' : '';
    const notaPie = mostrarOrigen ? `${NO_VIGENTE_LEYENDA}  ·  ${ORIGEN_LEYENDA}` : NO_VIGENTE_LEYENDA;
    descargarExcelCompartir(`reservas_propuesta_${propuestaId}${sufijo}.xlsx`, hojas, notaPie)
      .catch(err => console.error('Error generando Excel:', err));
  };

  // Download ALL items as KML
  const handleDownloadKMLAll = () => {
    if (!inventario) return;

    const placemarks = inventario
      .filter(i => i.latitud && i.longitud)
      .map(i => `
        <Placemark>
          <name>${i.codigo_unico}${esNoVigente(i) ? ` (${NO_VIGENTE_LABEL})` : ''}${mostrarOrigen && origenDe(i) === 'campana' ? ' [Nuevo en campaña]' : ''}</name>
          <description>
            <![CDATA[
              Plaza: ${i.plaza || 'N/A'}<br/>
              Tipo: ${i.tipo_de_cara || 'N/A'}<br/>
              Formato: ${i.mueble || 'N/A'}<br/>
              Caras: ${i.caras_totales}
            ]]>
          </description>
          <Point>
            <coordinates>${i.longitud},${i.latitud},0</coordinates>
          </Point>
        </Placemark>
      `).join('');

    const kml = `<?xml version="1.0" encoding="UTF-8"?>
<kml xmlns="http://www.opengis.net/kml/2.2">
  <Document>
    <name>Reservas Propuesta ${propuestaId} - Todos</name>
    ${placemarks}
  </Document>
</kml>`;

    const blob = new Blob([kml], { type: 'application/vnd.google-earth.kml+xml' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `reservas_propuesta_${propuestaId}_todos.kml`;
    a.click();
  };

  // Download only SELECTED items as KML
  const handleDownloadKMLSelected = () => {
    if (!inventario || selectedItems.size === 0) return;

    const itemsToExport = inventario.filter(i => selectedItems.has(itemKey(i)));

    const placemarks = itemsToExport
      .filter(i => i.latitud && i.longitud)
      .map(i => `
        <Placemark>
          <name>${i.codigo_unico}${esNoVigente(i) ? ` (${NO_VIGENTE_LABEL})` : ''}${mostrarOrigen && origenDe(i) === 'campana' ? ' [Nuevo en campaña]' : ''}</name>
          <description>
            <![CDATA[
              Plaza: ${i.plaza || 'N/A'}<br/>
              Tipo: ${i.tipo_de_cara || 'N/A'}<br/>
              Formato: ${i.mueble || 'N/A'}<br/>
              Caras: ${i.caras_totales}
            ]]>
          </description>
          <Point>
            <coordinates>${i.longitud},${i.latitud},0</coordinates>
          </Point>
        </Placemark>
      `).join('');

    const kml = `<?xml version="1.0" encoding="UTF-8"?>
<kml xmlns="http://www.opengis.net/kml/2.2">
  <Document>
    <name>Reservas Propuesta ${propuestaId} - ${selectedItems.size} seleccionados</name>
    ${placemarks}
  </Document>
</kml>`;

    const blob = new Blob([kml], { type: 'application/vnd.google-earth.kml+xml' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `reservas_propuesta_${propuestaId}_seleccionados.kml`;
    a.click();
  };

  // Abrir el visor de mapa publico de QEB (pantalla completa, con la marca de config/marca.ts) reflejando
  // EXACTAMENTE lo que se seleccionó para compartir. Construye el mapa "a la medida":
  //   - Seleccion de filas (checkboxes): ?sel=id@catorcena por cada reserva. La clave
  //     compuesta evita arrastrar otras catorcenas del mismo inventario (un id se repite
  //     entre catorcenas) — el bug que hacía que el mapa no respondiera a la seleccion.
  //   - Solo chips de catorcena: ?periodos=YYYY-NN,... (compacto, no enumera cada pin).
  //   - Sin nada seleccionado: sin params -> mapa completo.
  //   - Capas de Trafico prendidas en el mapa embebido: ?capas=id,id (llegan prendidas).
  const handleExpandMap = () => {
    const base = catorcenaFilteredInventario; // respeta los chips de catorcena
    const params = new URLSearchParams();
    if (esCampana) {
      params.set('ctx', 'campana');
    }

    if (selectedItems.size > 0) {
      const chosen = base.filter(i => selectedItems.has(itemKey(i)) && i.latitud && i.longitud);
      const sel = Array.from(new Set(chosen.map(i => `${i.id}@${catKeyOf(i, tipoPeriodo)}`)));
      if (sel.length > 0) params.set('sel', sel.join(','));
    } else if (selectedCatorcenas.size > 0) {
      params.set('periodos', Array.from(selectedCatorcenas).join(','));
    }

    // Capas de Trafico prendidas aqui -> llegan prendidas al visor (?capas=ids).
    // Solo las visibles al cliente: las ocultas ni viajan en el endpoint publico.
    const capasSel = capas.filter(c => capasActivas.has(c.id) && c.visible_cliente).map(c => c.id);
    if (capasSel.length > 0) params.set('capas', capasSel.join(','));

    const qs = params.toString();
    window.open(`/cliente/propuesta/${propuestaId}/mapa${qs ? `?${qs}` : ''}`, '_blank', 'noopener,noreferrer');
  };

  // Download KML for a specific group
  const handleDownloadGroupKML = (groupName: string, items: InventarioReservado[]) => {
    const placemarks = items
      .filter(i => i.latitud && i.longitud)
      .map(i => `
        <Placemark>
          <name>${i.codigo_unico}${esNoVigente(i) ? ` (${NO_VIGENTE_LABEL})` : ''}${mostrarOrigen && origenDe(i) === 'campana' ? ' [Nuevo en campaña]' : ''}</name>
          <description>
            <![CDATA[
              Plaza: ${i.plaza || 'N/A'}<br/>
              Tipo: ${i.tipo_de_cara || 'N/A'}<br/>
              Formato: ${i.mueble || 'N/A'}<br/>
              Caras: ${i.caras_totales}<br/>
              Periodo: ${tipoPeriodo === 'mensual' && i.inicio_periodo ? (() => { const parts = i.inicio_periodo.split('-'); return parts.length >= 2 ? `${MESES_LABEL[parseInt(parts[1]) - 1]} ${parts[0]}` : 'N/A'; })() : i.numero_catorcena ? `Cat ${i.numero_catorcena} / ${i.anio_catorcena}` : 'N/A'}
            ]]>
          </description>
          <Point>
            <coordinates>${i.longitud},${i.latitud},0</coordinates>
          </Point>
        </Placemark>
      `).join('');

    const kml = `<?xml version="1.0" encoding="UTF-8"?>
<kml xmlns="http://www.opengis.net/kml/2.2">
  <Document>
    <name>${groupName} - ${items.length} inventarios</name>
    ${placemarks}
  </Document>
</kml>`;

    const blob = new Blob([kml], { type: 'application/vnd.google-earth.kml+xml' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    const safeName = groupName.replace(/[^a-z0-9]/gi, '_').toLowerCase();
    a.download = `grupo_${safeName}_propuesta_${propuestaId}.kml`;
    a.click();
  };

  // Center map on group items
  const handleShowGroupOnMap = (items: InventarioReservado[]) => {
    const validItems = items.filter(i => i.latitud && i.longitud);
    if (validItems.length === 0) return;

    // Seleccionar y asegurar que el mapa esté visible (si estaba oculto se monta ahora).
    setSelectedItems(new Set(items.map(itemKey)));
    setShowMap(true);

    // Si el mapa ya está montado, encuadrar al grupo. Si se acaba de revelar, su onLoad
    // hará el fitBounds inicial.
    if (!mapRef.current) return;
    const bounds = new google.maps.LatLngBounds();
    validItems.forEach(item => {
      bounds.extend({ lat: item.latitud, lng: item.longitud });
    });
    mapRef.current.fitBounds(bounds, 50);
  };

  // Toggle item selection — useCallback estable (usa updater funcional, sin deps) para
  // que MapMarker/DetailRow memoizados no se invaliden en cada render.
  const toggleItemSelection = useCallback((key: string) => {
    setSelectedItems(prev => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }, []);

  // Click en marker del mapa: selecciona y abre InfoWindow. Referencia estable.
  const handleMarkerClick = useCallback((item: InventarioReservado) => {
    setSelectedMarker(item);
    toggleItemSelection(item.rsv_ids);
  }, [toggleItemSelection]);

  // Toggle select all in a group
  const toggleGroupSelection = (items: InventarioReservado[]) => {
    const groupKeys = items.map(itemKey);
    const allSelected = groupKeys.every(key => selectedItems.has(key));
    setSelectedItems(prev => {
      const next = new Set(prev);
      if (allSelected) {
        groupKeys.forEach(key => next.delete(key));
      } else {
        groupKeys.forEach(key => next.add(key));
      }
      return next;
    });
  };

  // Select all
  const toggleSelectAll = () => {
    if (!inventario) return;
    if (selectedItems.size === inventario.length) {
      setSelectedItems(new Set());
    } else {
      setSelectedItems(new Set(inventario.map(itemKey)));
    }
  };

  const handleGeneratePDF = async () => {
    // Dynamic import of jspdf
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

    // Píldora resaltada para la leyenda de contexto: ámbar = Circuitos Muestra,
    // color de acento = Circuitos Confirmados. Se pinta en el header (pág. 1) y en el
    // pie de TODAS las páginas.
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

    // Header - Clean white background with colored accents
    doc.setFillColor(...WHITE);
    doc.rect(0, 0, pageWidth, 30, 'F');

    // Top accent bar - green
    doc.setFillColor(...MARCA_ACENTO);
    doc.rect(0, 0, pageWidth, 3, 'F');

    // Bottom accent bar - blue
    doc.setFillColor(...MARCA_PRIMARIO);
    doc.rect(0, 27, pageWidth, 3, 'F');

    // Logo de marca - Load and add image with correct proportions
    try {
      const logoImg = new Image();
      logoImg.src = MARCA.logoUrl;
      await new Promise((resolve, reject) => {
        logoImg.onload = resolve;
        logoImg.onerror = reject;
        setTimeout(resolve, 1000);
      });
      if (logoImg.complete && logoImg.naturalWidth > 0) {
        // Calculate aspect ratio to avoid squishing
        const aspectRatio = logoImg.naturalWidth / logoImg.naturalHeight;
        const logoHeight = 18;
        const logoWidth = logoHeight * aspectRatio;
        doc.addImage(logoImg, 'PNG', marginX, 6, logoWidth, logoHeight);
      }
    } catch {
      // Fallback to styled text
      doc.setFontSize(18);
      doc.setFont('helvetica', 'bold');
      doc.setTextColor(...MARCA_PRIMARIO);
      doc.text(MARCA.nombre, marginX, 18);
    }

    // Title - centered
    doc.setFontSize(14);
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(...MARCA_OSCURO);
    doc.text('PROPUESTA DE CAMPAÑA PUBLICITARIA', pageWidth / 2, 14, { align: 'center' });

    // "Documento Interno" + píldora resaltada con la leyenda, centrados como grupo
    doc.setFontSize(9);
    doc.setFont('helvetica', 'normal');
    const diText = 'Documento Interno';
    const diW = doc.getTextWidth(diText);
    doc.setFontSize(8);
    doc.setFont('helvetica', 'bold');
    const leyPillW = doc.getTextWidth(leyendaCircuitos) + 8;
    const grupoStartX = (pageWidth - (diW + 4 + leyPillW)) / 2;
    doc.setFontSize(9);
    doc.setFont('helvetica', 'normal');
    doc.setTextColor(100, 100, 100);
    doc.text(diText, grupoStartX, 20);
    drawLeyendaPill(grupoStartX + diW + 4 + leyPillW / 2, 16.2);

    // Right side info
    const fechaActual = new Date().toLocaleDateString('es-MX', { year: 'numeric', month: 'long', day: 'numeric' });
    doc.setFontSize(8);
    doc.setTextColor(80, 80, 80);
    doc.text(fechaActual, pageWidth - marginX, 10, { align: 'right' });
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(...MARCA_PRIMARIO);
    doc.text(`Propuesta #${folio}`, pageWidth - marginX, 16, { align: 'right' });

    // Link styled as button
    const clientViewUrl = `${window.location.origin}/cliente/propuesta/${propuestaId}${esCampana ? '?ctx=campana' : ''}`;
    doc.setFillColor(...MARCA_ACENTO);
    doc.roundedRect(pageWidth - marginX - 45, 19, 45, 6, 1, 1, 'F');
    doc.setFontSize(7);
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(...WHITE);
    doc.textWithLink('Ver propuesta cliente >', pageWidth - marginX - 43, 23, { url: clientViewUrl });

    y = 38;

    // Client info section
    doc.setFillColor(...MARCA_PRIMARIO);
    doc.rect(marginX, y, pageWidth - marginX * 2, 7, 'F');
    doc.setFontSize(10);
    doc.setTextColor(...WHITE);
    doc.text('INFORMACIÓN DEL CLIENTE', marginX + 5, y + 5);
    y += 12;

    const clientFields = [
      ['Cliente', details?.solicitud?.cliente || 'N/A'],
      ['Razón Social', details?.solicitud?.razon_social || 'N/A'],
      ['Marca', details?.solicitud?.marca_nombre || 'N/A'],
      ['Asesor', details?.solicitud?.asesor || 'N/A'],
      ['Agencia', details?.solicitud?.agencia || 'N/A'],
    ];

    doc.setFontSize(9);
    doc.setTextColor(60, 60, 60);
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

    // Campaign info
    doc.setFillColor(...MARCA_PRIMARIO);
    doc.rect(marginX, y, pageWidth - marginX * 2, 7, 'F');
    doc.setTextColor(...WHITE);
    doc.text('DATOS DE LA PROPUESTA', marginX + 5, y + 5);
    y += 12;

    doc.setTextColor(60, 60, 60);
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(...MARCA_PRIMARIO);
    doc.text('Nombre Campaña:', marginX, y);
    doc.setFont('helvetica', 'normal');
    doc.setTextColor(60, 60, 60);
    doc.text(details?.cotizacion?.nombre_campania || 'N/A', marginX + 40, y);

    // Periodo: en mensual usar fechas globales de cotización; en catorcena, derivar del inventario
    let periodoText: string | null = null;
    if (tipoPeriodo === 'mensual') {
      const fi = details?.cotizacion?.fecha_inicio;
      const ff = details?.cotizacion?.fecha_fin;
      if (fi && ff) {
        const partsI = String(fi).split(/[-T]/);
        const partsF = String(ff).split(/[-T]/);
        if (partsI.length >= 2 && partsF.length >= 2) {
          const monthI = parseInt(partsI[1]);
          const monthF = parseInt(partsF[1]);
          const yearI = partsI[0];
          const yearF = partsF[0];
          periodoText = (yearI === yearF && monthI === monthF)
            ? `${MESES_LABEL[monthI - 1]} ${yearI}`
            : `${MESES_LABEL[monthI - 1]} ${yearI} - ${MESES_LABEL[monthF - 1]} ${yearF}`;
        }
      }
    } else if (inventario && inventario.length > 0) {
      const catorcenas = inventario
        .filter(i => i.numero_catorcena && i.anio_catorcena)
        .map(i => ({ num: i.numero_catorcena!, year: i.anio_catorcena! }));
      if (catorcenas.length > 0) {
        const sorted = catorcenas.sort((a, b) =>
          a.year !== b.year ? a.year - b.year : a.num - b.num
        );
        const first = sorted[0];
        const last = sorted[sorted.length - 1];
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

    //if (details?.propuesta?.descripcion) {
      //doc.setFont('helvetica', 'bold');
      //doc.setTextColor(...MARCA_PRIMARIO);
      //doc.text('Descripción:', marginX, y);
      //doc.setFont('helvetica', 'normal');
      //doc.setTextColor(60, 60, 60);
      //const desc = doc.splitTextToSize(details.propuesta.descripcion, pageWidth - marginX * 2 - 35);
      //doc.text(desc, marginX + 28, y);
      //y += desc.length * 5 + 2;
    //}
    //y += 8;

    // KPIs with IMU colored boxes
    doc.setFillColor(...MARCA_PRIMARIO);
    doc.rect(marginX, y, pageWidth - marginX * 2, 7, 'F');
    doc.setTextColor(...WHITE);
    doc.text('RESUMEN DE MÉTRICAS', marginX + 5, y + 5);
    y += 12;

    const kpiData = [
      { label: 'Total Caras', value: String(kpis.total), color: MARCA_PRIMARIO },
      { label: 'En Renta', value: String(kpis.renta), color: MARCA_ACENTO },
      { label: 'Bonificadas', value: String(kpis.bonificadas), color: [0, 150, 180] as [number, number, number] }, // Cyan
      { label: 'Inversión Total', value: formatCurrency(kpis.inversion), color: [220, 160, 0] as [number, number, number] }, // Amber
    ];

    const kpiWidth = (pageWidth - marginX * 2 - 15) / 4;
    kpiData.forEach((kpi, idx) => {
      const x = marginX + idx * (kpiWidth + 5);
      const isLast = idx === kpiData.length - 1;
      const boxHeight = isLast ? 19 : 15;
      doc.setFillColor(...kpi.color);
      doc.roundedRect(x, y, kpiWidth, boxHeight, 2, 2, 'F');
      doc.setFontSize(8);
      doc.setTextColor(...WHITE);
      doc.text(kpi.label, x + kpiWidth / 2, y + 5, { align: 'center' });
      doc.setFontSize(12);
      doc.setFont('helvetica', 'bold');
      doc.text(kpi.value, x + kpiWidth / 2, y + 12, { align: 'center' });
      if (isLast) {
        doc.setFontSize(6);
        doc.setFont('helvetica', 'italic');
        doc.setTextColor(255, 255, 255, 150);
        doc.text('*Precios más IVA', x + kpiWidth / 2, y + 17, { align: 'center' });
      }
    });
    y += 25;

    // Leyenda de versionado: ultima version completada y significado del gris.
    {
      const leyVer = leyendaVersion(inventario);
      const hayGris = hayNoVigentes(inventario);
      if (leyVer || hayGris) {
        doc.setFontSize(8);
        doc.setFont('helvetica', 'italic');
        doc.setTextColor(90, 90, 90);
        if (leyVer) { doc.text(leyVer, marginX, y); y += 4.5; }
        if (hayGris) {
          doc.setFillColor(...PDF_GRIS_FONDO);
          doc.setDrawColor(180, 180, 180);
          doc.rect(marginX, y - 3, 6, 3.5, 'FD');
          doc.text(NO_VIGENTE_LEYENDA, marginX + 8, y);
          y += 4.5;
        }
        y += 2;
      }
      // Leyenda de origen (solo campañas): azul de propuesta, verde agregado.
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

    // UDC: precargar las fichas técnicas (imágenes) para incrustarlas en el PDF,
    // y un índice de la ficha por nombre de pantalla (para los datos básicos).
    const fichaImgCache = new Map<string, HTMLImageElement>();
    if (esUDC && inventario && inventario.length > 0) {
      const urls = new Set<string>();
      inventario.forEach(it => { const u = udcFichaImg(it.codigo_unico); if (u) urls.add(u); });
      await Promise.all(Array.from(urls).map(u => new Promise<void>(resolve => {
        const img = new Image();
        img.onload = () => { fichaImgCache.set(u, img); resolve(); };
        img.onerror = () => resolve();
        img.src = u;
      })));
    }

    // Table grouped by Catorcena > Artículo (separate rows)
    if (inventario && inventario.length > 0) {
      // Group by catorcena first, then by articulo
      const grouped: Record<string, Record<string, typeof inventario>> = {};
      inventario.forEach(item => {
        const catKey = formatInicioPeriodo(item, tipoPeriodo);
        // Un bloque por circuito (dos circuitos pueden compartir operación).
        const artKey = item.solicitud_caras_id ? `sc:${String(numeroCircuito.get(item.solicitud_caras_id) ?? 0).padStart(4, '0')}` : (item.articulo || 'Sin operación');
        if (!grouped[catKey]) grouped[catKey] = {};
        if (!grouped[catKey][artKey]) grouped[catKey][artKey] = [];
        grouped[catKey][artKey].push(item);
      });

      Object.entries(grouped).forEach(([catorcena, articulos]) => {
        // === CATORCENA HEADER (separate section) ===
        const allGroupItems = Object.values(articulos).flat();
        const groupFechas = allGroupItems.map(i => i.inicio_periodo).filter(Boolean).sort() as string[];
        const groupFechasFin = allGroupItems.map(i => i.fin_periodo).filter(Boolean).sort() as string[];
        const groupFechaIni = groupFechas.length ? groupFechas[0] : null;
        const groupFechaFin = groupFechasFin.length ? groupFechasFin[groupFechasFin.length - 1] : null;
        const catHeaderLabel = tipoPeriodo === 'mensual' && groupFechaIni && groupFechaFin
          ? `${catorcena}  |  ${formatDayMonthCom(groupFechaIni)} – ${formatDayMonthCom(groupFechaFin)}`
          : catorcena;
        doc.setFillColor(...MARCA_PRIMARIO);
        doc.roundedRect(marginX, y, pageWidth - marginX * 2, 8, 1, 1, 'F');
        doc.setFontSize(10);
        doc.setFont('helvetica', 'bold');
        doc.setTextColor(...WHITE);
        doc.text(catHeaderLabel, marginX + 5, y + 5.5);
        y += 10;

        Object.entries(articulos).sort(([x], [y]) => x.localeCompare(y)).forEach(([, items]) => {
          const articulo = items[0]?.articulo || 'Sin operación';
          // Calculate group totals
          const groupCaras = items.reduce((sum, i) => sum + (Number(i.caras_renta) || 0), 0);
          const groupBonif = items.reduce((sum, i) => sum + (Number(i.caras_bonificadas) || 0), 0);
          const groupTarifa = items.reduce((sum, i) => sum + inversionBruta(i), 0);

          // UDC: mantener el encabezado del artículo PEGADO a su primera ficha.
          // Si no cabe el sub-header + la primera ficha en lo que queda de hoja,
          // abre hoja nueva para que cada artículo arranque limpio y no quede el
          // título al pie con las fichas saltando a la página siguiente.
          if (esUDC) {
            const first = items[0];
            const u0 = first ? udcFichaImg(first.codigo_unico) : null;
            const img0 = u0 ? fichaImgCache.get(u0) : undefined;
            const colW0 = (pageWidth - marginX * 2 - 10 - 6) / 2;
            const ratio0 = img0 && img0.naturalWidth > 0 ? img0.naturalWidth / img0.naturalHeight : 1.647;
            const need = 8 /*sub-header*/ + colW0 / ratio0 + 14 /*datos + horario debajo*/;
            if (y + need > pageHeight - 16) { doc.addPage(); y = 20; }
          }

          // === ARTICULO SUB-HEADER ===
          doc.setFillColor(...MARCA_ACENTO);
          doc.roundedRect(marginX + 5, y, pageWidth - marginX * 2 - 10, 6, 1, 1, 'F');
          doc.setFontSize(8);
          doc.setFont('helvetica', 'bold');
          doc.setTextColor(...WHITE);
          const groupTarifaUnit = items.length > 0 ? tarifaBruta(items[0]) : 0;
          // La barra verde identifica al grupo por PLAZA y FORMATO, no por
          // artículo: el artículo es nomenclatura interna y no le dice nada al
          // cliente. Un grupo puede abarcar varias plazas o formatos, así que se
          // listan los distintos y se recorta para no chocar con los totales de
          // la derecha. Si por algún motivo no hay ninguno, cae al artículo.
          const etiquetaDe = (vals: (string | null)[]) => [...new Set(vals.filter(Boolean) as string[])].join(', ');
          const plazasGrupo = etiquetaDe(items.map(i => i.plaza));
          const formatosGrupo = etiquetaDe(items.map(i => i.mueble));
          // UDC (aeropuerto): plaza y formato son IGUALES en todo el inventario
          // ("CIUDAD DE MEXICO · PANTALLA DIGITAL"), así que esa etiqueta no
          // distingue un circuito de otro y las fichas se ven "todas juntas".
          // Para UDC la barra verde se rotula con el ARTÍCULO (el circuito), que
          // es justo lo que separa un bloque de fichas del siguiente.
          let etiquetaGrupo = esUDC
            ? mostrarOperacion(articulo)
            : [etiquetaCircuito(items[0]), plazasGrupo].filter(Boolean).join('  ·  ');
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

          if (esUDC) {
            // === UDC: FICHAS TÉCNICAS (imágenes) + datos básicos, 2 por fila ===
            const gap = 6;
            const colW = (pageWidth - marginX * 2 - 10 - gap) / 2;
            let col = 0;
            let rowTop = y;
            let rowMaxH = 0;
            for (const it of items) {
              const f = udcFichaDe(it.codigo_unico);
              const url = udcFichaImg(it.codigo_unico);
              const img = url ? fichaImgCache.get(url) : undefined;
              const ratio = img && img.naturalWidth > 0 ? img.naturalWidth / img.naturalHeight : 1.647;
              const imgH = colW / ratio;
              const cellH = imgH + 14;
              // Salto de página si la ficha no cabe
              if (rowTop + cellH > pageHeight - 16) {
                doc.addPage();
                rowTop = 20;
                col = 0;
                rowMaxH = 0;
              }
              const x = marginX + 5 + col * (colW + gap);
              if (img) {
                doc.addImage(img, 'JPEG', x, rowTop, colW, imgH);
                doc.setDrawColor(210);
                doc.rect(x, rowTop, colW, imgH);
              } else {
                doc.setFillColor(245, 245, 245);
                doc.rect(x, rowTop, colW, imgH, 'F');
                doc.setFontSize(8);
                doc.setTextColor(150, 150, 150);
                doc.text('Ficha técnica no disponible', x + colW / 2, rowTop + imgH / 2, { align: 'center' });
              }
              // Datos básicos debajo de la ficha
              const nombre = it.codigo_unico || 'Pantalla';
              const zona = f?.zona || it.ubicacion || '';
              const medida = (it.ancho && it.alto) ? `${it.ancho}x${it.alto}px` : (f ? f.medida : '');
              const dur = f ? `${f.duracion} seg` : '';
              const tarifaStr = `Tarifa: ${formatCurrency(tarifaBruta(it))}`;
              const tipo = (Number(it.caras_bonificadas) || 0) > 0 && (Number(it.caras_renta) || 0) === 0 ? 'Bonificación' : 'Renta';
              doc.setFontSize(9);
              doc.setFont('helvetica', 'bold');
              doc.setTextColor(...MARCA_OSCURO);
              doc.text(`${nombre}${zona ? `   ·   ${zona}` : ''}`, x + 1, rowTop + imgH + 5);
              doc.setFontSize(7.5);
              doc.setFont('helvetica', 'normal');
              doc.setTextColor(90, 90, 90);
              doc.text([medida, dur, tipo, tarifaStr].filter(Boolean).join('   ·   '), x + 1, rowTop + imgH + 9);
              // Horario diario (digital): la pantalla UDC siempre es digital, la
              // franja va en violeta debajo de los datos básicos (feedback Jos).
              const horarioStr = (it.hora_inicio || it.hora_fin) ? horarioLabel(it.hora_inicio, it.hora_fin) : '';
              if (horarioStr) {
                doc.setFontSize(7.5);
                doc.setTextColor(124, 58, 237);
                doc.text(`Horario diario: ${horarioStr}`, x + 1, rowTop + imgH + 12.5);
              }
              rowMaxH = Math.max(rowMaxH, cellH);
              col++;
              if (col === 2) { col = 0; rowTop += rowMaxH + gap; rowMaxH = 0; }
            }
            if (col === 1) rowTop += rowMaxH + gap; // cerrar fila incompleta
            y = rowTop + 2;
          } else {
          // === TABLA DE ESTE GRUPO ===
          // Mismas columnas y mismos datos que el Excel de esta pantalla, para
          // que los dos documentos se lean igual. Quedan fuera solo las dos
          // columnas que existen por el formato de la hoja: "Clave" (el prefijo
          // de codigo_unico, ya visible ahí) y "NOTAS" (columna en blanco para
          // escribir a mano).
          const tableData = items.map(i => [
            i.codigo_unico || '',
            i.plaza || '',
            (i.ubicacion || '').substring(0, 50),
            i.mueble || '',
            i.tradicional_digital || '',
            formatInicioPeriodo(i, tipoPeriodo) + (i.tradicional_digital === 'Digital' && (i.hora_inicio || i.hora_fin) ? `\n${horarioLabel(i.hora_inicio, i.hora_fin)}` : ''),
            i.latitud?.toFixed(6) || '-',
            i.longitud?.toFixed(6) || '-',
            estadoTexto(i),
            ...(mostrarOrigen ? [origenTexto(i, true)] : []),
          ]);

          autoTable(doc, {
            head: [['codigo_unico', 'Plaza', 'Ubicación', 'Formato', 'Tipo Inventario', 'Periodo', 'Lat', 'Long', 'Estado', ...(mostrarOrigen ? ['Origen'] : [])]],
            body: tableData,
            startY: y,
            margin: { left: marginX + 5, right: marginX + 5 },
            styles: { fontSize: 7, cellPadding: 2 },
            headStyles: { fillColor: [230, 240, 250], textColor: MARCA_PRIMARIO, fontStyle: 'bold', fontSize: 7 },
            alternateRowStyles: { fillColor: [250, 252, 255] },
            columnStyles: {
              0: { cellWidth: 52 },
              1: { cellWidth: 30 },
              2: { cellWidth: 66 },
              3: { cellWidth: 32 },
              4: { cellWidth: 26 },
              5: { cellWidth: 28 },
              6: { cellWidth: 26 },
              7: { cellWidth: 26 },
              8: { cellWidth: 42 },
              9: { cellWidth: 38 },
            },
            // Gris = no vigente (desplazada/quitada tras completar el circuito).
            // Azul/verde = origen en la campaña (propuesta vs agregado despues).
            didParseCell: pdfEstiloCompartir(items, mostrarOrigen),
          });

          y = (doc as any).lastAutoTable.finalY + 5;

          // Check page break
          if (y > pageHeight - 40) {
            doc.addPage();
            y = 20;
          }
          }
        });

        y += 5; // Extra space after catorcena group
      });
    }

    // === UDC: MAPAS DEL AEROPUERTO (apilados) ===
    // Un plano por cada mapa con >=1 pantalla reservada; pines verdes en las
    // reservadas. En pantalla van con pestañas; aquí en el PDF, apilados.
    if (esUDC && inventario && inventario.length > 0) {
      const reservadosNums = new Set(inventario.map(i => udcPantallaNum(i.codigo_unico)).filter(Boolean));
      const MAPAS_PDF: { titulo: string; url: string; coords: Record<string, { x: number; y: number }> }[] = [
        { titulo: 'Terminal 1 · Planta Alta', url: udcMapaPA, coords: UDC_MAPA_COORDS },
        { titulo: 'Terminal 1 · Planta Baja', url: udcMapaPB, coords: UDC_MAPA_COORDS_PB },
      ];
      const planos = MAPAS_PDF
        .map(m => ({ ...m, nums: Object.keys(m.coords).filter(n => reservadosNums.has(n)) }))
        .filter(m => m.nums.length > 0);
      if (planos.length > 0) {
        const mapaCache = new Map<string, HTMLImageElement>();
        await Promise.all(planos.map(p => new Promise<void>(resolve => {
          const img = new Image();
          img.onload = () => { mapaCache.set(p.url, img); resolve(); };
          img.onerror = () => resolve();
          img.src = p.url;
        })));

        doc.addPage();
        y = 20;
        doc.setFillColor(...MARCA_PRIMARIO);
        doc.rect(marginX, y, pageWidth - marginX * 2, 7, 'F');
        doc.setFontSize(10);
        doc.setFont('helvetica', 'bold');
        doc.setTextColor(...WHITE);
        doc.text('UBICACIÓN EN EL AEROPUERTO (AICM)', marginX + 5, y + 5);
        y += 12;

        const maxW = pageWidth - marginX * 2;
        for (const plano of planos) {
          const img = mapaCache.get(plano.url);
          const ratio = img && img.naturalWidth > 0 ? img.naturalWidth / img.naturalHeight : 2;
          let imgW = maxW;
          let imgH = imgW / ratio;
          const maxH = pageHeight - 46;
          if (imgH > maxH) { imgH = maxH; imgW = imgH * ratio; }
          if (y + 8 + imgH > pageHeight - 16) { doc.addPage(); y = 20; }
          doc.setFillColor(...MARCA_ACENTO);
          doc.roundedRect(marginX, y, maxW, 6, 1, 1, 'F');
          doc.setFontSize(8);
          doc.setFont('helvetica', 'bold');
          doc.setTextColor(...WHITE);
          doc.text(`${plano.titulo}  ·  ${plano.nums.length} reservada${plano.nums.length !== 1 ? 's' : ''}`, marginX + 4, y + 4);
          y += 8;
          const imgX = marginX + (maxW - imgW) / 2;
          if (img) {
            doc.addImage(img, 'JPEG', imgX, y, imgW, imgH);
            doc.setDrawColor(210);
            doc.rect(imgX, y, imgW, imgH);
          } else {
            doc.setFillColor(245, 245, 245);
            doc.rect(imgX, y, imgW, imgH, 'F');
          }
          // Pines verdes en las pantallas reservadas de este plano
          for (const num of plano.nums) {
            const pos = plano.coords[num];
            if (!pos) continue;
            const px = imgX + (pos.x / 100) * imgW;
            const py = y + (pos.y / 100) * imgH;
            doc.setFillColor(16, 185, 129);
            doc.setDrawColor(255, 255, 255);
            doc.setLineWidth(0.4);
            doc.circle(px, py, 1.6, 'FD');
          }
          doc.setLineWidth(0.2);
          y += imgH + 6;
        }

        // Reservadas que no caen en ningún plano disponible aún.
        const fuera = Array.from(reservadosNums).filter(n => n && !MAPAS_PDF.some(m => m.coords[n]));
        if (fuera.length > 0) {
          const nombres = fuera.map(n => udcFichaDe(n)?.nombre || `DIGITAL ${n}`).sort();
          if (y > pageHeight - 24) { doc.addPage(); y = 20; }
          doc.setFontSize(7.5);
          doc.setFont('helvetica', 'italic');
          doc.setTextColor(90, 90, 90);
          const txt = doc.splitTextToSize(`Reservadas sin plano disponible aún: ${nombres.join(', ')}`, maxW);
          doc.text(txt, marginX, y + 3);
          y += txt.length * 4 + 4;
        }
      }
    }

    // Fichas técnicas de cada sitio de la propuesta (UDC ya las trae en la tabla).
    if (!esUDC && inventario && inventario.length > 0) {
      await agregarFichasInventario(doc, inventario, { marginX, primario: MARCA_PRIMARIO, acento: MARCA_ACENTO });
    }

    // Página de audiencia (PDF interno: siempre que haya inventario reservado).
    agregarPaginaAudiencia(doc, autoTable as never, audiencia, { marginX, primario: MARCA_PRIMARIO, acento: MARCA_ACENTO });

    // Footer on all pages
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

    doc.save(`Propuesta_Interna_${folio}.pdf`);
  };

  const toggleResumen = (key: string) => {
    const next = new Set(expandedResumen);
    if (next.has(key)) next.delete(key);
    else next.add(key);
    setExpandedResumen(next);
  };

  const isLoading = loadingDetails || loadingInventario;
  const COLORS = ['#8B5CF6', '#A78BFA', '#C084FC', '#DDD6FE', '#6D28D9', '#7C3AED']; // Purple palette

  if (isLoading) {
    return (
      <div className={`flex items-center justify-center h-screen ${isDark ? 'bg-gradient-to-br from-zinc-950 via-purple-950/20 to-zinc-950' : 'bg-white'}`}>
        <Loader2 className="h-8 w-8 animate-spin text-purple-500" />
      </div>
    );
  }

  return (
    <div className={`min-h-screen ${isDark ? 'bg-gradient-to-br from-zinc-950 via-purple-950/20 to-zinc-950' : 'bg-white'}`}>
      {lightboxFicha}
      {/* Header */}
      <header className={`sticky top-0 z-50 backdrop-blur ${isDark ? 'bg-gradient-to-r from-zinc-900/95 via-purple-900/20 to-zinc-900/95 border-b border-purple-500/20' : 'bg-white/95 border-b border-gray-200'}`}>
        <div className="max-w-7xl mx-auto px-4 py-4 flex items-center justify-between">
          <div className="flex items-center gap-4">
            {/* Regreso explícito según el origen (ctx=campana), no navigate(-1):
                el historial no siempre trae la pantalla correcta (p.ej. al entrar
                por enlace directo) y desde Campañas debe volver a Campañas. */}
            <button onClick={() => navigate(esCampana ? '/campanas' : '/propuestas')} className="p-2 hover:bg-purple-500/20 rounded-lg transition-colors">
              <ArrowLeft className={`h-5 w-5 ${isDark ? 'text-zinc-400' : 'text-gray-500'}`} />
            </button>
            <div>
              <div className="flex items-center gap-2">
                <Share2 className="h-5 w-5 text-purple-500" />
                <h1 className="text-xl font-bold bg-gradient-to-r from-purple-500 to-pink-400 bg-clip-text text-transparent">Vista Compartir</h1>
              </div>
              <p className={`text-sm ${isDark ? 'text-zinc-400' : 'text-gray-500'}`}>Propuesta #{folio}</p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <a
              href={`/cliente/propuesta/${propuestaId}${esCampana ? '?ctx=campana' : ''}`}
              target="_blank"
              rel="noopener noreferrer"
              className="flex items-center gap-2 px-4 py-2 bg-gradient-to-r from-pink-500 to-purple-500 hover:from-pink-400 hover:to-purple-400 text-white rounded-lg text-sm font-medium transition-all shadow-lg shadow-purple-500/20"
            >
              <ExternalLink className="h-4 w-4" />
              Ver en navegador
            </a>
            {/* UDC (aeropuerto): sin mapa geográfico ni KML */}
            {!esUDC && (
            <a
              href={`/cliente/propuesta/${propuestaId}/mapa${esCampana ? '?ctx=campana' : ''}`}
              target="_blank"
              rel="noopener noreferrer"
              className="flex items-center gap-2 px-4 py-2 bg-gradient-to-r from-blue-500 to-cyan-500 hover:from-blue-400 hover:to-cyan-400 text-white rounded-lg text-sm font-medium transition-all shadow-lg shadow-blue-500/20"
            >
              <MapIcon className="h-4 w-4" />
              Ver Mapa
            </a>
            )}
            <button
              type="button"
              role="switch"
              aria-checked={audienciaVisible}
              disabled={guardandoVisibilidad}
              onClick={toggleAudienciaVisible}
              title="Decide si el cliente ve las métricas de audiencia en el enlace compartido"
              className={`flex items-center gap-2 px-3 py-2 rounded-lg text-sm font-medium border transition-colors disabled:opacity-60 ${isDark ? 'bg-zinc-800/80 border-purple-500/30 text-white hover:bg-purple-500/20' : 'bg-white border-gray-200 text-gray-800 hover:bg-gray-50'}`}
            >
              <span className={`relative inline-flex h-4 w-7 shrink-0 rounded-full transition-colors ${audienciaVisible ? 'bg-violet-600' : (isDark ? 'bg-zinc-600' : 'bg-gray-300')}`}>
                <span className={`absolute top-0.5 h-3 w-3 rounded-full bg-white shadow transition-transform ${audienciaVisible ? 'translate-x-3.5' : 'translate-x-0.5'}`} />
              </span>
              Mostrar métricas de audiencia
            </button>
            <button
              onClick={handleCopyLink}
              className="flex items-center gap-2 px-4 py-2 bg-gradient-to-r from-purple-600 to-purple-700 hover:from-purple-500 hover:to-purple-600 text-white rounded-lg text-sm font-medium transition-all shadow-lg shadow-purple-500/20"
            >
              {copied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
              {copied ? 'Copiado!' : 'Copiar Enlace'}
            </button>
            {!esUDC && (
            <button
              onClick={handleDownloadKMLAll}
              className={`flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-medium transition-colors border ${isDark ? 'bg-zinc-800/80 hover:bg-purple-500/20 text-white border-purple-500/30' : 'bg-gray-100 hover:bg-gray-200 text-gray-900 border-gray-200'}`}
              title="Descargar KML de todos los inventarios"
            >
              <MapIcon className="h-4 w-4" />
              KML Todo
            </button>
            )}
            <button
              onClick={handleGeneratePDF}
              className={`flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-medium transition-colors border ${isDark ? 'bg-zinc-800/80 hover:bg-purple-500/20 text-white border-purple-500/30' : 'bg-gray-100 hover:bg-gray-200 text-gray-900 border-gray-200'}`}
            >
              <FileText className="h-4 w-4" />
              PDF
            </button>
          </div>
        </div>
      </header>

      <main className="max-w-7xl mx-auto px-4 py-6 space-y-6">
        {dispActiva && dispPanel?.config && (
          <div className={`flex flex-wrap items-center justify-between gap-3 rounded-2xl border px-5 py-4 ${isDark ? 'bg-purple-500/10 border-purple-500/30' : 'bg-purple-50 border-purple-200'}`}>
            <div className="min-w-0">
              <p className={`font-semibold ${isDark ? 'text-purple-200' : 'text-purple-800'}`}>Switch de disponibilidad encendido</p>
              <p className={`text-sm ${isDark ? 'text-zinc-300' : 'text-gray-600'}`}>
                {dispPanel.config.estado === 'seleccion_recibida'
                  ? 'El cliente ya eligió: lo reservado abajo es su selección. Si algo se ocupa, sustitúyelo desde el panel de disponibilidad.'
                  : 'El cliente no ve solo lo reservado: su enlace muestra todo lo disponible de cada circuito y ahí elige.'}
              </p>
            </div>
            <div className="flex gap-2">
              <a href={enlaceDisponibilidad(dispPanel.config.token)} target="_blank" rel="noreferrer"
                className={`px-3 py-2 rounded-lg text-sm border ${isDark ? 'border-zinc-600 text-zinc-200 hover:bg-zinc-800' : 'border-gray-300 text-gray-700 bg-white hover:bg-gray-50'}`}>
                Vista del cliente
              </a>
              <button onClick={() => setShowDisponibilidad(true)}
                className="px-3 py-2 rounded-lg text-sm font-semibold text-white bg-gradient-to-r from-purple-600 to-fuchsia-600 hover:from-purple-500 hover:to-fuchsia-500">
                Panel de disponibilidad
              </button>
            </div>
          </div>
        )}
        {showDisponibilidad && (
          <DisponibilidadModal isOpen={showDisponibilidad} onClose={() => setShowDisponibilidad(false)} propuestaId={propuestaId}
            titulo={details?.cotizacion?.nombre_campania || undefined} />
        )}
        {/* Campaign Header */}
        <div className={`rounded-2xl p-6 border shadow-xl ${isDark ? 'bg-gradient-to-r from-purple-900/40 via-violet-900/30 to-pink-900/20 border-purple-500/30 shadow-purple-500/10' : 'bg-gradient-to-r from-purple-50 via-violet-50 to-pink-50 border-gray-200 shadow-gray-200/50'}`}>
          <div className="flex items-center gap-3 flex-wrap mb-2">
            <h2 className={`text-2xl font-bold bg-gradient-to-r bg-clip-text text-transparent ${isDark ? 'from-white to-purple-200' : 'from-gray-900 to-purple-700'}`}>
              {details?.cotizacion?.nombre_campania || 'Propuesta sin nombre'}
            </h2>
            <span className={`px-3 py-1 rounded-full text-xs font-semibold border ${esCampana
              ? (isDark ? 'bg-emerald-500/20 text-emerald-300 border-emerald-400/30' : 'bg-emerald-100 text-emerald-700 border-emerald-300')
              : (isDark ? 'bg-amber-500/20 text-amber-300 border-amber-400/30' : 'bg-amber-100 text-amber-700 border-amber-300')
            }`}>
              {leyendaCircuitos}
            </span>
            {/* Versionado: fecha de la ultima version completada y leyenda del gris */}
            {leyendaVersion(inventario) && (
              <span className={`px-3 py-1 rounded-full text-xs font-medium border ${isDark ? 'bg-sky-500/15 text-sky-300 border-sky-400/30' : 'bg-sky-50 text-sky-700 border-sky-200'}`}>
                {leyendaVersion(inventario)}
              </span>
            )}
            {hayNoVigentes(inventario) && (
              <span
                title={NO_VIGENTE_LEYENDA}
                className={`px-3 py-1 rounded-full text-xs font-medium border ${isDark ? 'bg-zinc-700/40 text-zinc-300 border-zinc-500/40' : 'bg-gray-100 text-gray-600 border-gray-300'}`}
              >
                <span className="inline-block h-2 w-2 rounded-full bg-gray-400 mr-1.5 align-middle" />
                {NO_VIGENTE_CHIP}
              </span>
            )}
            {/* Origen (solo campañas): de dónde salió cada pieza. Útil cuando el
                pase a ventas quedó incompleto y se repuso dentro de la campaña. */}
            {mostrarOrigen && (() => {
              const conteo = contarPorOrigen(inventario);
              return (
                <span title={ORIGEN_LEYENDA} className={`px-3 py-1 rounded-full text-xs font-medium border ${isDark ? 'bg-zinc-800/60 border-zinc-600/50 text-zinc-300' : 'bg-white border-gray-300 text-gray-700'}`}>
                  <span className="inline-block h-2 w-2 rounded-full mr-1.5 align-middle" style={{ backgroundColor: ORIGEN_COLOR.propuesta }} />
                  {ORIGEN_LABEL.propuesta}: {conteo.propuesta}
                  <span className="inline-block h-2 w-2 rounded-full ml-3 mr-1.5 align-middle" style={{ backgroundColor: ORIGEN_COLOR.campana }} />
                  {ORIGEN_LABEL.campana}: {conteo.campana}
                </span>
              );
            })()}
            {mostrarOrigen && hayAgregadasEnCampana(inventario) && (
              <span className={`px-3 py-1 rounded-full text-xs font-semibold border ${isDark ? 'bg-amber-500/15 text-amber-300 border-amber-400/30' : 'bg-amber-50 text-amber-700 border-amber-200'}`}>
                Venta confirmada incompleta: se repuso inventario en campaña
              </span>
            )}
          </div>
          <p className={isDark ? 'text-zinc-400' : 'text-gray-500'}>{details?.propuesta?.descripcion || 'Sin descripción'}</p>
          <div className="flex gap-4 mt-4 text-sm">
            <span className={isDark ? 'text-purple-300' : 'text-purple-600'}>
              Inicio: <span className={`font-medium ${isDark ? 'text-white' : 'text-gray-900'}`}>{periodoInicio}</span>
            </span>
            <span className={isDark ? 'text-purple-300' : 'text-purple-600'}>
              Fin: <span className={`font-medium ${isDark ? 'text-white' : 'text-gray-900'}`}>{periodoFin}</span>
            </span>
          </div>
        </div>

        {/* Catorcena / Periodo Filter */}
        {periodoOptions.length > 0 && (
          <div className={`rounded-2xl p-4 border ${isDark ? 'bg-zinc-900/80 border-purple-500/20' : 'bg-gray-50 border-gray-200'}`}>
            <div className="flex items-center gap-3 flex-wrap">
              <span className={`text-xs font-semibold ${isDark ? 'text-purple-300' : 'text-purple-700'}`}>
                <Filter className="h-3.5 w-3.5 inline mr-1" />
                Filtrar por {tipoPeriodo === 'mensual' ? 'periodo' : 'catorcena'}:
              </span>
              <button
                onClick={() => setSelectedCatorcenas(new Set())}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-all border ${
                  selectedCatorcenas.size === 0
                    ? 'bg-gradient-to-r from-purple-600 to-violet-600 text-white border-purple-500 shadow-lg shadow-purple-500/20'
                    : isDark ? 'bg-zinc-800 text-zinc-400 border-purple-500/20 hover:bg-purple-500/20' : 'bg-white text-gray-600 border-gray-200 hover:bg-purple-50'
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
                        ? 'bg-gradient-to-r from-purple-600 to-violet-600 text-white border-purple-500 shadow-lg shadow-purple-500/20'
                        : isDark ? 'bg-zinc-800 text-zinc-400 border-purple-500/20 hover:bg-purple-500/20' : 'bg-white text-gray-600 border-gray-200 hover:bg-purple-50'
                    }`}
                  >
                    {p.label}
                  </button>
                );
              })}
              {selectedCatorcenas.size > 0 && (
                <button
                  onClick={() => setSelectedCatorcenas(new Set())}
                  className="px-2 py-1.5 text-xs text-red-400 hover:bg-red-500/20 rounded-lg transition-colors"
                >
                  <X className="h-3 w-3 inline mr-0.5" />
                  Limpiar
                </button>
              )}
            </div>
          </div>
        )}

        {/* Client Info */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          {[
            { label: 'ID Cliente', value: details?.solicitud?.cuic },
            { label: 'Cliente', value: details?.solicitud?.cliente },
            { label: 'Razón Social', value: details?.solicitud?.razon_social },
            { label: 'Marca', value: details?.solicitud?.marca_nombre },
            { label: 'Asesor', value: details?.solicitud?.asesor },
            { label: 'Agencia', value: details?.solicitud?.agencia },
            { label: 'Producto', value: details?.solicitud?.producto_nombre },
          ].map(({ label, value }) => (
            <div key={label} className={`rounded-xl p-4 border transition-colors ${isDark ? 'bg-gradient-to-br from-zinc-900 to-zinc-900/80 border-purple-500/10 hover:border-purple-500/30' : 'bg-gray-50 border-gray-200 hover:border-purple-300'}`}>
              <p className="text-xs text-purple-500/70">{label}</p>
              <p className={`text-sm font-medium truncate ${isDark ? 'text-white' : 'text-gray-900'}`}>{value || 'N/A'}</p>
            </div>
          ))}
        </div>

        {/* Charts — ocultas en UDC: 1 ciudad (AICM) / 1 tipo (PANTALLA DIGITAL) no aportan nada */}
        {!esUDC && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className={`rounded-2xl p-6 border ${isDark ? 'bg-gradient-to-br from-zinc-900 to-purple-900/10 border-purple-500/20' : 'bg-gray-50 border-gray-200'}`}>
            <h3 className="text-lg font-semibold bg-gradient-to-r from-purple-500 to-pink-400 bg-clip-text text-transparent mb-4">Reservas por Ciudad</h3>
            {chartCiudades.length > 0 ? (
              <ResponsiveContainer width="100%" height={250}>
                <BarChart data={chartCiudades} layout="vertical">
                  <CartesianGrid strokeDasharray="3 3" stroke={isDark ? '#333' : '#e5e7eb'} />
                  <XAxis type="number" stroke={isDark ? '#888' : '#9ca3af'} />
                  <YAxis dataKey="name" type="category" stroke={isDark ? '#888' : '#9ca3af'} width={100} tick={{ fontSize: 11, fill: isDark ? '#888' : '#6b7280' }} />
                  <Tooltip
                    contentStyle={{ background: isDark ? '#18181b' : '#fff', border: `1px solid ${isDark ? '#333' : '#e5e7eb'}`, borderRadius: '8px' }}
                    itemStyle={{ color: isDark ? '#e4e4e7' : '#1f2937' }}
                    labelStyle={{ color: isDark ? '#a1a1aa' : '#6b7280', marginBottom: '4px' }}
                    cursor={{ fill: 'rgba(168, 85, 247, 0.1)' }}
                  />
                  <Bar dataKey="value" radius={[0, 4, 4, 0]}>
                    {chartCiudades.map((_, idx) => (
                      <Cell key={idx} fill={COLORS[idx % COLORS.length]} />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            ) : (
              <p className={`text-center py-10 ${isDark ? 'text-zinc-500' : 'text-gray-400'}`}>No hay inventario reservado</p>
            )}
          </div>

          <div className={`rounded-2xl p-6 border ${isDark ? 'bg-gradient-to-br from-zinc-900 to-purple-900/10 border-purple-500/20' : 'bg-gray-50 border-gray-200'}`}>
            <h3 className="text-lg font-semibold bg-gradient-to-r from-purple-500 to-pink-400 bg-clip-text text-transparent mb-4">Reservas por Tipo</h3>
            {chartFormatos.length > 0 ? (
              <ResponsiveContainer width="100%" height={250}>
                <BarChart data={chartFormatos}>
                  <CartesianGrid strokeDasharray="3 3" stroke={isDark ? '#333' : '#e5e7eb'} />
                  <XAxis dataKey="name" stroke={isDark ? '#888' : '#9ca3af'} tick={{ fontSize: 10, fill: isDark ? '#888' : '#6b7280' }} />
                  <YAxis stroke={isDark ? '#888' : '#9ca3af'} />
                  <Tooltip
                    contentStyle={{ background: isDark ? '#18181b' : '#fff', border: `1px solid ${isDark ? '#333' : '#e5e7eb'}`, borderRadius: '8px' }}
                    itemStyle={{ color: isDark ? '#e4e4e7' : '#1f2937' }}
                    labelStyle={{ color: isDark ? '#a1a1aa' : '#6b7280', marginBottom: '4px' }}
                    cursor={{ fill: 'rgba(168, 85, 247, 0.1)' }}
                  />
                  <Bar dataKey="value" radius={[4, 4, 0, 0]}>
                    {chartFormatos.map((_, idx) => (
                      <Cell key={idx} fill={COLORS[idx % COLORS.length]} />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            ) : (
              <p className={`text-center py-10 ${isDark ? 'text-zinc-500' : 'text-gray-400'}`}>No hay inventario reservado</p>
            )}
          </div>
        </div>
        )}

        {/* KPIs */}
        <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
          {[
            { label: 'Total Caras', value: kpis.total, color: 'text-purple-500', bg: 'from-purple-500/20 to-purple-600/10' },
            { label: 'En Renta', value: kpis.renta, color: 'text-violet-400', bg: 'from-pink-400/20 to-violet-400/10' },
            { label: 'Bonificadas', value: kpis.bonificadas, color: 'text-pink-400', bg: 'from-pink-400/20 to-violet-400/10' },
            { label: 'Inversión Total', value: formatCurrency(kpis.inversion), color: 'text-amber-400', bg: 'from-amber-500/20 to-amber-600/10', iva: true },
          ].map(({ label, value, color, bg, iva }: any) => (
            <div key={label} className={`bg-gradient-to-br ${bg} rounded-xl p-4 border border-purple-500/20 text-center`}>
              <p className={`text-2xl font-bold ${color}`}>{value}</p>
              <p className={`text-xs mt-1 ${isDark ? 'text-zinc-400' : 'text-gray-500'}`}>{label}</p>
              {iva && <p className={`text-[9px] mt-0.5 italic ${isDark ? 'text-zinc-500' : 'text-gray-400'}`}>*Precios más IVA</p>}
            </div>
          ))}
        </div>

        {/* Audiencia (servicio único). Internamente siempre se ve; el interruptor
            decide si el cliente la ve en el enlace compartido. */}
        <AudienciaSeccion data={audiencia} cargando={cargandoAudiencia} isDark={isDark}
          subtitulo={`${audienciaTipo === 'campania' ? 'Inventario vendido' : 'Inventario reservado'}${audienciaVisible ? '' : ' · oculta para el cliente'}`} />

        {/* Resumen de Caras - Tabla principal (UDC = ficha técnica de reservados + mapa AICM) */}
        {esUDC ? (
          <div className="space-y-6">
            <UdcReservadosTable items={filteredInventario} isDark={isDark} tipoPeriodo={tipoPeriodo} />
            {/* Mapa del aeropuerto — solo se muestra si alguna pantalla reservada
                cae en este plano (T1 Planta Alta). Si ninguna está, no aporta
                (saldría todo gris), así que se oculta. */}
            {filteredInventario.some(i => udcMapaCoord(i.codigo_unico)) && (
            <div className={`rounded-2xl border overflow-hidden ${isDark ? 'bg-zinc-900 border-cyan-500/20' : 'bg-white border-cyan-200'}`}>
              <div className={`px-5 py-4 border-b flex items-center gap-2 ${isDark ? 'border-cyan-500/20 bg-gradient-to-r from-cyan-600/10 to-sky-600/10' : 'border-cyan-100 bg-cyan-50/60'}`}>
                <MapIcon className={`h-4 w-4 ${isDark ? 'text-cyan-300' : 'text-cyan-600'}`} />
                <h3 className={`text-sm font-semibold ${isDark ? 'text-cyan-300' : 'text-cyan-700'}`}>Ubicación en el aeropuerto</h3>
                <span className={`text-xs ${isDark ? 'text-zinc-500' : 'text-gray-400'}`}>AICM · Terminal 1</span>
              </div>
              <div className="p-3 sm:p-4 overflow-x-auto">
                <UdcMapaAeropuerto
                  reservados={new Set(filteredInventario.map(i => i.codigo_unico || ''))}
                  isDark={isDark}
                />
              </div>
            </div>
            )}
          </div>
        ) : (
        <div className={`rounded-2xl border overflow-hidden ${isDark ? 'bg-gradient-to-br from-zinc-900 to-purple-900/10 border-purple-500/20' : 'bg-white border-gray-200'}`}>
          {/* Toolbar */}
          <div className={`px-5 py-4 border-b ${isDark ? 'border-purple-500/20 bg-gradient-to-r from-purple-600/10 to-violet-600/10' : 'border-gray-200 bg-gray-50'}`}>
            <div className="flex items-center justify-between mb-3">
              <h3 className={`text-sm font-semibold flex items-center gap-2 ${isDark ? 'text-purple-300' : 'text-purple-700'}`}>
                <Layers className="h-4 w-4" />
                Resumen de Circuitos
                <span className={`text-xs font-normal ${isDark ? 'text-zinc-500' : 'text-gray-400'}`}>({filteredInventario.length} inventarios)</span>
              </h3>
              <div className="flex items-center gap-2">
                <button onClick={handleDownloadXLSX} className="flex items-center gap-1.5 px-3 py-1.5 bg-gradient-to-r from-emerald-600 to-emerald-700 hover:from-emerald-500 hover:to-emerald-600 text-white rounded-lg text-xs font-medium shadow-sm transition-colors">
                  <FileSpreadsheet className="h-3.5 w-3.5" /> Excel
                </button>
                {selectedItems.size > 0 && (
                  <button onClick={handleDownloadKMLSelected} className="flex items-center gap-1.5 px-3 py-1.5 bg-gradient-to-r from-blue-600 to-blue-700 hover:from-blue-500 hover:to-blue-600 text-white rounded-lg text-xs font-medium shadow-sm transition-colors" title={`Descargar KML de ${selectedItems.size} seleccionados`}>
                    <MapIcon className="h-3.5 w-3.5" /> KML ({selectedItems.size})
                  </button>
                )}
                <button onClick={handleExpandMap} className="flex items-center gap-1.5 px-3 py-1.5 bg-gradient-to-r from-indigo-600 to-violet-600 hover:from-indigo-500 hover:to-violet-500 text-white rounded-lg text-xs font-medium shadow-sm transition-colors" title={
                  selectedItems.size > 0
                    ? `Expandir mapa con ${selectedItems.size} seleccionados`
                    : selectedCatorcenas.size > 0
                      ? `Expandir mapa con ${selectedCatorcenas.size} ${tipoPeriodo === 'mensual' ? 'periodo(s)' : 'catorcena(s)'} seleccionada(s)`
                      : 'Expandir mapa con todo el inventario'
                }>
                  <Maximize2 className="h-3.5 w-3.5" /> Expandir Mapa
                </button>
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
                  className={`px-3 py-1.5 border rounded-lg text-xs focus:outline-none focus:ring-1 focus:ring-purple-500 w-44 ${isDark ? 'bg-zinc-800/80 border-purple-500/20 text-white placeholder:text-zinc-500' : 'bg-white border-gray-200 text-gray-900 placeholder:text-gray-400'}`}
                />
                <button
                  onClick={() => setShowFilters(!showFilters)}
                  className={`px-2.5 py-1.5 rounded-lg text-xs transition-all flex items-center gap-1 ${showFilters || filters.length > 0
                    ? 'bg-purple-600 text-white'
                    : isDark ? 'bg-zinc-800 text-zinc-400 hover:bg-purple-500/20' : 'bg-gray-100 text-gray-500 hover:bg-gray-200'
                  }`}
                >
                  <Filter className="h-3 w-3" />
                  Filtros {filters.length > 0 && `(${filters.length})`}
                </button>
                {periodoOptions.length > 1 && (
                  <select
                    value={filterPeriodo}
                    onChange={(e) => setFilterPeriodo(e.target.value)}
                    className={`px-2.5 py-1.5 border rounded-lg text-xs ${filterPeriodo ? (isDark ? 'bg-purple-500/20 text-purple-300 border-purple-500/30' : 'bg-purple-100 text-purple-700 border-purple-300') : isDark ? 'bg-zinc-800 border-purple-500/20 text-zinc-300' : 'bg-white border-gray-200 text-gray-700'}`}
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
                <select value={sortField} onChange={(e) => setSortField(e.target.value)} className={`px-2 py-1.5 border rounded text-xs focus:ring-1 focus:ring-purple-500 ${isDark ? 'bg-zinc-800 border-purple-500/20 text-white' : 'bg-white border-gray-200 text-gray-900'}`}>
                  <option value="">Sin ordenar</option>
                  <option value="codigo_unico">Codigo</option>
                  <option value="plaza">Plaza</option>
                  <option value="tipo_de_cara">Tipo</option>
                  <option value="tarifa_publica">Tarifa</option>
                </select>
                <button
                  onClick={() => setSortOrder(sortOrder === 'asc' ? 'desc' : 'asc')}
                  className={`px-2 py-1.5 rounded text-xs ${isDark ? 'bg-zinc-800 hover:bg-purple-500/20 text-zinc-400' : 'bg-gray-100 hover:bg-gray-200 text-gray-500'}`}
                >
                  {sortOrder === 'asc' ? '↑' : '↓'}
                </button>
              </div>
              {(filterText || filters.length > 0 || filterPeriodo || selectedItems.size > 0) && (
                <button
                  onClick={() => { setFilterText(''); setFilters([]); setFilterPeriodo(''); setSelectedItems(new Set()); }}
                  className="px-2.5 py-1.5 bg-red-500/20 text-red-400 border border-red-500/30 rounded-lg text-xs hover:bg-red-500/30"
                >
                  Limpiar
                </button>
              )}
            </div>
          </div>

          {/* Advanced Filters Panel */}
          {showFilters && (
            <div className={`p-4 border-b ${isDark ? 'border-purple-500/10 bg-zinc-800/30' : 'border-gray-200 bg-gray-50'}`}>
              <div className="flex flex-wrap gap-2 mb-3">
                {filters.map(filter => {
                  const fieldConfig = FILTER_FIELDS.find(f => f.field === filter.field);
                  const operatorConfig = FILTER_OPERATORS.find(o => o.value === filter.operator);
                  return (
                    <div key={filter.id} className="flex items-center gap-1 px-2 py-1 bg-purple-500/20 rounded-lg text-xs">
                      <span className="text-purple-300">{fieldConfig?.label || filter.field}</span>
                      <span className={isDark ? 'text-zinc-500' : 'text-gray-400'}>{operatorConfig?.label || filter.operator}</span>
                      <span className={`font-medium ${isDark ? 'text-white' : 'text-gray-900'}`}>{filter.value}</span>
                      <button onClick={() => setFilters(filters.filter(f => f.id !== filter.id))} className={`ml-1 hover:text-red-400 ${isDark ? 'text-zinc-400' : 'text-gray-500'}`}>
                        <X className="h-3 w-3" />
                      </button>
                    </div>
                  );
                })}
              </div>
              <div className="flex items-center gap-2">
                <select id="filter-field" className={`px-2 py-1 border rounded text-xs ${isDark ? 'bg-zinc-800 border-purple-500/20 text-white' : 'bg-white border-gray-200 text-gray-900'}`} defaultValue="">
                  <option value="" disabled>Campo</option>
                  {FILTER_FIELDS.map(f => (<option key={f.field} value={f.field}>{f.label}</option>))}
                </select>
                <select id="filter-operator" className={`px-2 py-1 border rounded text-xs ${isDark ? 'bg-zinc-800 border-purple-500/20 text-white' : 'bg-white border-gray-200 text-gray-900'}`} defaultValue="=">
                  {FILTER_OPERATORS.map(o => (<option key={o.value} value={o.value}>{o.label}</option>))}
                </select>
                <input id="filter-value" type="text" placeholder="Valor" className={`px-2 py-1 border rounded text-xs w-32 ${isDark ? 'bg-zinc-800 border-purple-500/20 text-white' : 'bg-white border-gray-200 text-gray-900'}`} />
                <button
                  onClick={() => {
                    const field = (document.getElementById('filter-field') as HTMLSelectElement).value;
                    const operator = (document.getElementById('filter-operator') as HTMLSelectElement).value as FilterOperator;
                    const value = (document.getElementById('filter-value') as HTMLInputElement).value;
                    if (field && value) {
                      setFilters([...filters, { id: `filter-${Date.now()}`, field, operator, value }]);
                      (document.getElementById('filter-value') as HTMLInputElement).value = '';
                    }
                  }}
                  className="px-3 py-1 bg-purple-600 hover:bg-purple-500 text-white rounded text-xs"
                >Agregar</button>
                {filters.length > 0 && (
                  <button onClick={() => setFilters([])} className={`px-3 py-1 rounded text-xs ${isDark ? 'bg-zinc-700 hover:bg-zinc-600 text-zinc-300' : 'bg-gray-200 hover:bg-gray-300 text-gray-700'}`}>Limpiar</button>
                )}
              </div>
            </div>
          )}

          {/* Selection info */}
          {selectedItems.size > 0 && (
            <div className="flex items-center gap-3 px-4 py-2 bg-purple-500/10 border-b border-purple-500/20">
              <span className="text-sm text-purple-300">{selectedItems.size} seleccionados</span>
              <button onClick={() => setSelectedItems(new Set())} className="text-xs text-purple-400 hover:text-purple-300">Limpiar seleccion</button>
            </div>
          )}

          {/* Resumen Tree */}
          <div className={`divide-y ${isDark ? 'divide-purple-500/10' : 'divide-gray-200'}`}>
            {resumenCaras.map((catGroup) => {
              const catItems = catGroup.articulos.flatMap(a => a.items);
              const catKeys = catItems.map(itemKey);
              const allCatSelected = catKeys.length > 0 && catKeys.every(k => selectedItems.has(k));
              const someCatSelected = catKeys.some(k => selectedItems.has(k));

              return (
                <div key={catGroup.catorcena}>
                  {/* Catorcena Header */}
                  <div className={`w-full px-5 py-3 flex items-center gap-3 transition-colors ${isDark ? 'hover:bg-purple-600/10 bg-purple-600/5' : 'hover:bg-purple-50 bg-gray-50'}`}>
                    <input
                      type="checkbox"
                      checked={allCatSelected}
                      ref={(el) => { if (el) el.indeterminate = someCatSelected && !allCatSelected; }}
                      onChange={() => toggleGroupSelection(catItems)}
                      className="checkbox-purple"
                      onClick={(e) => e.stopPropagation()}
                    />
                    <button onClick={() => toggleResumen(catGroup.catorcena)} className="flex-1 flex items-center justify-between">
                      <div className="flex items-center gap-3">
                        {expandedResumen.has(catGroup.catorcena) ? (
                          <ChevronDown className="h-4 w-4 text-purple-400" />
                        ) : (
                          <ChevronRight className="h-4 w-4 text-purple-500/50" />
                        )}
                        <span className={`px-3 py-1 rounded-lg text-xs font-medium border ${isDark ? 'bg-purple-500/30 text-purple-200 border-purple-400/30' : 'bg-purple-100 text-purple-700 border-purple-300'}`}>
                          {catGroup.catorcena}
                        </span>
                        {tipoPeriodo === 'mensual' && catGroup.fechaInicio && catGroup.fechaFin && (
                          <span className={`text-xs ${isDark ? 'text-zinc-400' : 'text-gray-500'}`}>
                            {formatDayMonthCom(catGroup.fechaInicio)} – {formatDayMonthCom(catGroup.fechaFin)}
                          </span>
                        )}
                        <span className={`text-xs ${isDark ? 'text-zinc-500' : 'text-gray-400'}`}>
                          ({catGroup.articulos.length} {catGroup.articulos.length > 1 ? 'circuitos' : 'circuito'})
                        </span>
                      </div>
                      <div className="flex items-center gap-4">
                        <div className="flex items-center gap-1.5">
                          <span className={`text-xs ${isDark ? 'text-zinc-400' : 'text-gray-500'}`}>Renta:</span>
                          <span className={`text-sm font-semibold ${isDark ? 'text-white' : 'text-gray-900'}`}>{catGroup.totalCaras}</span>
                        </div>
                        {catGroup.totalBonificadas > 0 && (
                          <div className="flex items-center gap-1.5">
                            <span className={`text-xs ${isDark ? 'text-cyan-400' : 'text-cyan-600'}`}>Bonif:</span>
                            <span className={`text-sm font-semibold ${isDark ? 'text-cyan-300' : 'text-cyan-700'}`}>{catGroup.totalBonificadas}</span>
                          </div>
                        )}
                        <div className="flex items-center gap-1.5 pl-2 border-l border-purple-500/30">
                          <span className={`text-xs ${isDark ? 'text-emerald-400' : 'text-emerald-600'}`}>Inversión:</span>
                          <span className={`text-sm font-semibold ${isDark ? 'text-emerald-300' : 'text-emerald-700'}`}>{formatCurrency(catGroup.totalInversion)}</span>
                        </div>
                      </div>
                    </button>
                    <div className="flex items-center gap-1 ml-2">
                      <button onClick={() => handleShowGroupOnMap(catItems)} className="p-1.5 hover:bg-purple-500/20 rounded text-purple-400 transition-colors" title="Ver en mapa">
                        <MapIcon className="h-3.5 w-3.5" />
                      </button>
                      <button onClick={() => handleDownloadGroupKML(catGroup.catorcena, catItems)} className="p-1.5 hover:bg-blue-500/20 rounded text-blue-400 transition-colors" title="Descargar KML">
                        <Download className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>

                  {/* Articulo Groups */}
                  {expandedResumen.has(catGroup.catorcena) && (
                    <div className={`pl-6 border-l-2 ml-5 ${isDark ? 'border-purple-500/20' : 'border-gray-200'}`}>
                      {catGroup.articulos.map((artGroup) => {
                        const artKey = `${catGroup.catorcena}|${artGroup.clave}`;
                        const artKeys = artGroup.items.map(itemKey);
                        const allArtSelected = artKeys.length > 0 && artKeys.every(k => selectedItems.has(k));
                        const someArtSelected = artKeys.some(k => selectedItems.has(k));

                        return (
                          <div key={artKey} className={`border-b last:border-b-0 ${isDark ? 'border-purple-500/10' : 'border-gray-200'}`}>
                            <div className="w-full px-4 py-2.5 flex items-center gap-3 hover:bg-violet-600/10 transition-colors">
                              <input
                                type="checkbox"
                                checked={allArtSelected}
                                ref={(el) => { if (el) el.indeterminate = someArtSelected && !allArtSelected; }}
                                onChange={() => toggleGroupSelection(artGroup.items)}
                                className="checkbox-purple"
                                onClick={(e) => e.stopPropagation()}
                              />
                              <button onClick={() => toggleResumen(artKey)} className="flex-1 flex items-center justify-between">
                                <div className="flex items-center gap-3">
                                  {expandedResumen.has(artKey) ? (
                                    <ChevronDown className="h-3.5 w-3.5 text-violet-400" />
                                  ) : (
                                    <ChevronRight className="h-3.5 w-3.5 text-violet-500/50" />
                                  )}
                                  <div className="flex items-center gap-2 flex-wrap">
                                    <span className={`text-xs font-medium mr-1 ${isDark ? 'text-pink-300' : 'text-pink-700'}`}>{artGroup.circuito}</span>
                                    <span className={`text-[10px] ${isDark ? 'text-zinc-500' : 'text-gray-400'}`}>Plazas:</span>
                                    {artGroup.plazas.map(p => (
                                      <span key={p} className={`px-2 py-0.5 rounded text-[10px] font-medium ${isDark ? 'bg-zinc-700 text-zinc-300' : 'bg-gray-200 text-gray-700'}`}>{p}</span>
                                    ))}
                                    <span className={`text-[10px] ${isDark ? 'text-zinc-500' : 'text-gray-400'} ml-1`}>Formatos:</span>
                                    {artGroup.formatos.map(f => (
                                      <span key={f} className={`px-2 py-0.5 rounded text-[10px] font-medium border ${isDark ? 'bg-purple-500/20 text-purple-300 border-purple-400/20' : 'bg-purple-50 text-purple-700 border-purple-200'}`}>{f}</span>
                                    ))}
                                    <span className={`text-[10px] ${isDark ? 'text-zinc-500' : 'text-gray-400'} ml-1`}>Tipo:</span>
                                    {artGroup.tipos.map(t => (
                                      <span key={t} className={`px-2 py-0.5 rounded text-[10px] font-medium border ${isDark ? 'bg-cyan-500/20 text-cyan-300 border-cyan-400/20' : 'bg-cyan-50 text-cyan-700 border-cyan-200'}`}>{t}</span>
                                    ))}
                                  </div>
                                  <span className={`text-xs ${isDark ? 'text-zinc-500' : 'text-gray-400'}`}>
                                    ({artGroup.items.length} inventario{artGroup.items.length > 1 ? 's' : ''})
                                  </span>
                                </div>
                                <div className="flex items-center gap-3 text-xs">
                                  <span className={isDark ? 'text-zinc-400' : 'text-gray-500'}>{(artGroup.articulo || '').toUpperCase().startsWith('IN') ? 'Intercambio' : 'Renta'}: <span className={`font-medium ${isDark ? 'text-white' : 'text-gray-900'}`}>{artGroup.totalCaras}</span></span>
                                  {artGroup.totalBonificadas > 0 && <span className={isDark ? 'text-cyan-400' : 'text-cyan-600'}>Bonif: <span className="font-medium">{artGroup.totalBonificadas}</span></span>}
                                  <span className={isDark ? 'text-amber-300' : 'text-amber-600'}>Tarifa: <span className="font-medium">{formatCurrency(artGroup.items[0] ? tarifaBruta(artGroup.items[0]) : 0)}</span></span>
                                  <span className={isDark ? 'text-emerald-400' : 'text-emerald-600'}>{formatCurrency(artGroup.totalInversion)}</span>
                                </div>
                              </button>
                              <div className="flex items-center gap-1 ml-2">
                                <button onClick={() => handleShowGroupOnMap(artGroup.items)} className="p-1.5 hover:bg-purple-500/20 rounded text-purple-400 transition-colors" title="Ver en mapa">
                                  <MapIcon className="h-3 w-3" />
                                </button>
                                <button onClick={() => handleDownloadGroupKML(artGroup.articulo, artGroup.items)} className="p-1.5 hover:bg-blue-500/20 rounded text-blue-400 transition-colors" title="Descargar KML">
                                  <Download className="h-3 w-3" />
                                </button>
                              </div>
                            </div>

                            {expandedResumen.has(artKey) && (
                              <div className="px-4 pb-3">
                                {/* Detail table with checkboxes */}
                                <div className={`overflow-x-auto rounded-xl border ${isDark ? 'border-purple-500/20 bg-zinc-900/50' : 'border-gray-200 bg-white'}`}>
                                  <table className="w-full text-sm">
                                    <thead>
                                      <tr className={isDark ? 'bg-purple-600/20' : 'bg-purple-50'}>
                                        <th className="px-3 py-2 w-8"></th>
                                        <th className={`px-3 py-2 text-left text-xs font-semibold ${isDark ? 'text-purple-200' : 'text-purple-700'}`}>Codigo</th>
                                        <th className={`px-3 py-2 text-left text-xs font-semibold ${isDark ? 'text-purple-200' : 'text-purple-700'}`}>Plaza</th>
                                        <th className={`px-3 py-2 text-left text-xs font-semibold ${isDark ? 'text-purple-200' : 'text-purple-700'}`}>Formato</th>
                                        <th className={`px-3 py-2 text-center text-xs font-semibold ${isDark ? 'text-purple-200' : 'text-purple-700'}`}>{artGroup.items.every(i => (i.mueble || '').toUpperCase().includes('PUENTE PEATONAL')) ? 'Puentes' : 'Caras'}</th>
                                        <th className={`px-3 py-2 text-right text-xs font-semibold ${isDark ? 'text-purple-200' : 'text-purple-700'}`}>Lat</th>
                                        <th className={`px-3 py-2 text-right text-xs font-semibold ${isDark ? 'text-purple-200' : 'text-purple-700'}`}>Long</th>
                                        <th className={`px-3 py-2 text-right text-xs font-semibold ${isDark ? 'text-amber-300' : 'text-amber-700'}`}>Tarifa</th>
                                        <th className={`px-3 py-2 text-right text-xs font-semibold ${isDark ? 'text-emerald-300' : 'text-emerald-700'}`}>Inversion</th>
                                        <th className={`px-3 py-2 text-right text-xs font-semibold ${isDark ? 'text-violet-300' : 'text-violet-700'}`} title="Impactos por periodo base, según el operador">Impactos</th>
                                        <th className={`px-3 py-2 text-right text-xs font-semibold ${isDark ? 'text-violet-300' : 'text-violet-700'}`} title="Alcance por periodo base, según el operador">Alcance</th>
                                      </tr>
                                    </thead>
                                    <tbody className={`divide-y ${isDark ? 'divide-purple-500/10' : 'divide-gray-100'}`}>
                                      {artGroup.items.map((item) => {
                                        const key = itemKey(item);
                                        return (
                                          <DetailRow
                                            key={key}
                                            item={item}
                                            isSelected={selectedItems.has(key)}
                                            isDark={isDark}
                                            mostrarOrigen={mostrarOrigen}
                                            onToggle={toggleItemSelection}
                                            onFicha={abrirFicha}
                                          />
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
              );
            })}
          </div>
        </div>
        )}

        {/* Mapa de Reservas — oculto para UDC (aeropuerto sin geolocalización) */}
        <div className={esUDC ? 'hidden' : `rounded-2xl border overflow-hidden ${isDark ? 'bg-zinc-900 border-zinc-800' : 'bg-white border-gray-200'}`}>
          <div className={`p-4 border-b flex items-center gap-4 ${isDark ? 'border-zinc-800' : 'border-gray-200'}`}>
            <MapIcon className="h-5 w-5 text-blue-500" />
            <h3 className={`text-lg font-semibold ${isDark ? 'text-white' : 'text-gray-900'}`}>Mapa de Reservas</h3>

            <div className="flex items-center gap-2 ml-auto">
              {/* POI libre: busca en el area visible, como el Buscador de Formatos */}
              {showMap && (
                <PoiBuscadorMapa
                  getMap={() => mapRef.current}
                  isLoaded={isLoaded}
                  pois={poiMarkers}
                  onChange={setPoiMarkers}
                  range={searchRange}
                  onRangeChange={setSearchRange}
                  isDark={isDark}
                  acento="purple"
                />
              )}
              {/* Toggle: el mapa está oculto por default (pinta miles de markers y traba
                  los checkboxes en propuestas grandes). Mismo patrón que "Mostrar Pines"
                  del Dashboard. */}
              <button
                onClick={() => setShowMap(v => !v)}
                className={`flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-medium transition-all border ${showMap
                  ? (isDark ? 'bg-purple-500/20 text-purple-300 border-purple-500/30' : 'bg-purple-50 text-purple-600 border-purple-200')
                  : (isDark ? 'bg-zinc-800/80 text-zinc-400 border-zinc-700 hover:bg-zinc-700' : 'bg-gray-100 text-gray-500 border-gray-200 hover:bg-gray-200')
                }`}
              >
                {showMap ? <Eye className="h-4 w-4" /> : <EyeOff className="h-4 w-4" />}
                {showMap ? 'Ocultar mapa' : 'Mostrar mapa'}
              </button>
            </div>
          </div>

          {!showMap && (
            <button
              onClick={() => setShowMap(true)}
              className={`w-full h-32 flex flex-col items-center justify-center gap-2 transition-colors ${isDark ? 'text-zinc-500 hover:bg-zinc-800/40' : 'text-gray-400 hover:bg-gray-50'}`}
            >
              <MapIcon className="h-8 w-8 opacity-60" />
              <span className="text-sm font-medium">
                Mostrar mapa ({visibleMarkers.length} pines{capas.length > 0 ? ` · ${capas.length} ${capas.length === 1 ? 'capa' : 'capas'}` : ''})
              </span>
              <span className="text-xs opacity-70">Oculto para mantener la lista fluida</span>
            </button>
          )}

          {showMap && (
          <div className="h-[500px] relative">
            {demasiadosPines && (
              <div className="absolute top-3 left-1/2 -translate-x-1/2 z-10 max-w-md px-4 py-2.5 rounded-xl shadow-lg border bg-amber-500/95 text-amber-950 border-amber-600 text-xs font-medium text-center pointer-events-none">
                {visibleMarkers.length.toLocaleString()} pines: Seleccionar {PERIODOS_LIBRES ? 'Periodos' : 'Catorcenas'} para mostrarlos aquí.
                O usa <strong>Expandir Mapa</strong> para ver todos.
              </div>
            )}
            {capas.length > 0 && (
              <CapasMapaPanel
                className="absolute top-3 left-3 z-10 w-72 max-w-[calc(100%-1.5rem)] max-h-[calc(100%-1.5rem)]"
                capas={capas}
                activas={capasActivas}
                onToggle={handleToggleCapa}
                onToggleTodas={toggleTodasCapas}
                nombreCircuito={nombreCircuito}
                circuitosVisibles={selectedCatorcenas.size > 0 ? circuitosVisibles : null}
                interno
                onCambiarVisible={handleCambiarVisibleCapa}
                onEliminar={handleEliminarCapa}
                ocupadaId={capaOcupadaId}
                isDark={isDark}
              />
            )}
            {isLoaded ? (
              <GoogleMap
                mapContainerStyle={{ width: '100%', height: '100%' }}
                center={mapCenter}
                zoom={12}
                options={{ styles: isDark ? DARK_MAP_STYLES : [], disableDefaultUI: true, zoomControl: true }}
                onLoad={(map) => {
                  mapRef.current = map;
                  // Fit bounds to all inventory items on load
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
                <CapasMapaOverlay capas={capas} activas={capasActivas} />
                {!demasiadosPines && visibleMarkers.map((item) => (
                  <MapMarker
                    key={itemKey(item)}
                    item={item}
                    isSelected={selectedItems.has(itemKey(item))}
                    mostrarOrigen={mostrarOrigen}
                    onSelect={handleMarkerClick}
                  />
                ))}
                {selectedMarker && (
                  <InfoWindow
                    position={{ lat: selectedMarker.latitud, lng: selectedMarker.longitud }}
                    onCloseClick={() => setSelectedMarker(null)}
                  >
                    <div className="p-2 min-w-[200px] max-w-[260px]" style={{ color: '#000' }}>
                      {selectedMarker.imagen_url && (
                        <img src={selectedMarker.imagen_url} alt={selectedMarker.codigo_unico}
                          onClick={() => abrirFicha(selectedMarker.ficha_url || selectedMarker.imagen_url, selectedMarker.codigo_unico)}
                          onError={(e) => { e.currentTarget.style.display = 'none'; }}
                          className="w-full h-28 object-cover rounded mb-2 cursor-zoom-in" title="Ver ficha técnica" />
                      )}
                      <h4 className="font-bold text-sm mb-2" style={{ color: '#1a1a2e' }}>{selectedMarker.codigo_unico}</h4>
                      <div className="text-xs space-y-1">
                        <p><strong>Plaza:</strong> {selectedMarker.plaza || 'N/A'}</p>
                        <p><strong>Tipo:</strong> {selectedMarker.tipo_de_cara || 'N/A'}</p>
                        <p><strong>Formato:</strong> {selectedMarker.mueble || 'N/A'}</p>
                        <p><strong>Ubicación:</strong> {selectedMarker.ubicacion || 'N/A'}</p>
                        <p><strong>{(selectedMarker.mueble || '').toUpperCase().includes('PUENTE PEATONAL') ? 'Puentes' : 'Caras'}:</strong> {selectedMarker.caras_totales}</p>
                        <p><strong>Tarifa:</strong> {formatCurrency(tarifaBruta(selectedMarker))}</p>
                        <p><strong>Impactos:</strong> {fmtEntero(selectedMarker.aud_impactos)} · <strong>Alcance:</strong> {fmtEntero(selectedMarker.aud_alcance)} · <strong>Frec.:</strong> {fmtFrecuencia(selectedMarker.aud_frecuencia)}</p>
                        {esNoVigente(selectedMarker) && (
                          <p className="text-gray-500 italic"><strong>Estado:</strong> {NO_VIGENTE_LABEL}{selectedMarker.motivo_no_vigente ? ` (${selectedMarker.motivo_no_vigente})` : ''}</p>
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
                <PoiMapaOverlay pois={poiMarkers} onChange={setPoiMarkers} color="#a855f7" />
              </GoogleMap>
            ) : (
              <div className="flex items-center justify-center h-full">
                <Loader2 className="h-8 w-8 animate-spin text-purple-500" />
              </div>
            )}
          </div>
          )}
        </div>
      </main>
    </div>
  );
}
