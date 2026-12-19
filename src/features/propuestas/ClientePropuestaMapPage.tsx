import { useParams, useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { useState, useMemo, useRef, useEffect } from 'react';
import {
  Map as MapIcon, Loader2, Copy, Check, Download, ChevronDown, ChevronRight,
  Search, FileSpreadsheet, SlidersHorizontal, X, Layers,
} from 'lucide-react';
import { GoogleMap, useLoadScript, Marker, InfoWindow } from '@react-google-maps/api';
import { formatCurrency } from '../../lib/utils';
import { toNum } from '../../utils/excelFormat';
import { descargarExcelCompartir, FMT_ENTERO, FMT_COORD } from '../../utils/excelCompartir';
// Versionado de circuitos completados: pines/filas 'no_vigente' en gris.
// Vista del CLIENTE: las piezas en reasignación solo se atenúan en gris, sin
// etiqueta ni leyenda ni columna de estado. La explicación vive únicamente en
// la Vista Compartir interna del asesor.
import { ConVersion, esNoVigente, leyendaVersion, MAPA_GRIS } from './versionCompletado';
// Origen en campañas: azul = se vino de la propuesta en el pase a ventas,
// verde = se agrego despues dentro de la campaña.
import {
  ConOrigen, origenColor, origenTexto, origenDe, tieneOrigen, contarPorOrigen,
  excelFondoOrigen, ORIGEN_COLOR, ORIGEN_LABEL, ORIGEN_LEYENDA,
} from './origenReserva';

// Config UNICA de Google Maps (mismo id/key/libraries en toda la app) para
// que el script se inyecte una sola vez. Ver src/config/googleMaps.ts.
import { GOOGLE_MAPS_LOADER_OPTIONS } from '../../config/googleMaps';
import { MARCA } from '../../config/marca';
import { PERIODOS_LIBRES } from '../../config/featureFlags';

// Etiqueta de la columna/campo de periodo (sin catorcenas con PERIODOS_LIBRES).
const ETIQUETA_PERIODO = PERIODOS_LIBRES ? 'Periodo' : 'Catorcena';
// Capas de POI / poligonos con las que Trafico armo cada circuito. Al cliente
// solo le llegan las marcadas visibles (vienen dentro del payload publico).
import { CapaMapa, boundsDeCapas, crearFiltroCapas } from './capasMapa';
import { CapasMapaPanel } from './CapasMapaPanel';
import { CapasMapaOverlay } from './CapasMapaOverlay';
// Buscador de POI libre (misma busqueda por area que el Buscador de Formatos).
import { PoiBuscadorMapa, PoiMapaOverlay } from './PoiBuscadorMapa';
import type { POIEncontrado } from './poiBusqueda';
import { mostrarOperacion } from '../../lib/articuloManual';
// Ficha técnica del proveedor en grande (mismo lightbox que la Vista Compartir).
import { useFichaLightbox } from './useFichaLightbox';

const COLOR_PRIMARIO = MARCA.colores.primario;
const COLOR_ACENTO = MARCA.colores.acento;
const COLOR_OSCURO = MARCA.colores.oscuro;

// Paleta de colores para diferenciar catorcenas (se cicla si hay mas de 14).
const CAT_COLORS = [
  MARCA.colores.primario, MARCA.colores.acento, '#EF4444', '#F59E0B', '#8B5CF6', '#EC4899', '#06B6D4',
  '#10B981', '#F97316', '#6366F1', '#14B8A6', '#A855F7', '#DC2626', '#84CC16',
];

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
  id: number;
  codigo_unico: string;
  solicitud_caras_id?: number | null;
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
  tradicional_digital?: string | null;
  tarifa_publica: number | null;
  tarifa_bruta_sc?: number | null; // tarifa publica SIN descuento (costo/caras)
  grupo_completo_id?: number | null;
  numero_catorcena?: number | null;
  anio_catorcena?: number | null;
  inicio_periodo?: string | null;
  imagen_url?: string | null;
  ficha_url?: string | null;
}

// Fila normalizada: una reserva por (ubicacion x catorcena), con metadatos de agrupacion.
type Row = InventarioReservado & { _rk: string; _catKey: string; _catLabel: string };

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
  capas?: CapaMapa[];
}

const MESES_LABEL = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];

// Inversion bruta = tarifa_bruta_sc x caras_totales (mismo criterio que la vista de compartir).
function tarifaBruta(item: InventarioReservado): number {
  return Number(item.tarifa_bruta_sc) || Number(item.tarifa_publica) || 0;
}

// Clave estable de catorcena (mensual usa "YYYY-MM"; catorcenal usa "YYYY-NN").
function catKeyOf(item: InventarioReservado, tipoPeriodo?: string): string {
  if (tipoPeriodo === 'mensual' && item.inicio_periodo) return item.inicio_periodo.substring(0, 7);
  if (item.numero_catorcena && item.anio_catorcena) return `${item.anio_catorcena}-${item.numero_catorcena}`;
  return 'sin';
}

function catLabelOf(item: InventarioReservado, tipoPeriodo?: string): string {
  if (tipoPeriodo === 'mensual' && item.inicio_periodo) {
    const parts = item.inicio_periodo.split('-');
    if (parts.length >= 2) return `${MESES_LABEL[parseInt(parts[1]) - 1]} ${parts[0]}`;
  }
  if (item.numero_catorcena && item.anio_catorcena) return `Cat ${item.numero_catorcena} / ${item.anio_catorcena}`;
  return 'Sin asignar';
}

// Orden de catorcenas: por la clave (YYYY-MM o YYYY-NN ordena cronologicamente con padding).
function catSortValue(key: string): string {
  return key.split('-').map(p => p.padStart(4, '0')).join('-');
}

// #RRGGBB -> aabbggrr (formato de color de KML, opacidad total).
function hexToKmlColor(hex: string): string {
  const h = hex.replace('#', '');
  const r = h.substring(0, 2), g = h.substring(2, 4), b = h.substring(4, 6);
  return `ff${b}${g}${r}`.toLowerCase();
}

function kmlEscape(v: unknown): string {
  return String(v ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

async function fetchPublicPropuesta(id: number): Promise<PublicPropuestaData> {
  const API_URL = import.meta.env.VITE_API_URL || 'http://localhost:3000';
  const response = await fetch(`${API_URL}/public/propuestas/${id}`);
  const data = await response.json();
  if (!data.success) throw new Error(data.error);
  return data.data;
}

// Checkbox de 3 estados (marcado / indeterminado / vacio) para seleccion jerarquica.
function TriCheckbox({ checked, indeterminate, onChange, className }: {
  checked: boolean; indeterminate: boolean; onChange: () => void; className?: string;
}) {
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => { if (ref.current) ref.current.indeterminate = indeterminate && !checked; }, [indeterminate, checked]);
  return (
    <input
      ref={ref}
      type="checkbox"
      checked={checked}
      onChange={onChange}
      onClick={(e) => e.stopPropagation()}
      className={className || 'h-3.5 w-3.5 accent-marca-primario cursor-pointer'}
    />
  );
}

export function ClientePropuestaMapPage() {
  const { id } = useParams<{ id: string }>();
  const [searchParams] = useSearchParams();
  const propuestaId = id ? parseInt(id, 10) : 0;

  // Leyenda de contexto (misma señal que ClientePropuestaPage): el enlace desde
  // Campañas trae ?ctx=campana -> "Circuitos Confirmados"; sin él -> "Circuitos
  // Muestra". Reemplaza al chip de estatus interno (Atendido/Aprobada), que no
  // debe verse en la vista pública.
  const esCampana = searchParams.get('ctx') === 'campana';
  const leyendaCircuitos = esCampana ? 'Circuitos Confirmados' : 'Circuitos Muestra';

  // Alcance inicial compartido desde "Compartir" / "Expandir Mapa". Prioridad:
  //   ?sel=id@catorcena,...  -> subconjunto EXACTO por reserva (id + catorcena). Es la
  //      clave que evita arrastrar otras catorcenas del mismo inventario.
  //   ?periodos=YYYY-NN,...  -> solo ciertas catorcenas (todo su inventario).
  //   ?ids=1,2,3             -> legado (por id de inventario, sin distinguir catorcena).
  //   sin params             -> todo el inventario.
  // Aparte del alcance, ?capas=id,id prende esas Capas de Trafico al abrir.
  const selParam = searchParams.get('sel') || '';
  const periodosParam = searchParams.get('periodos') || '';
  const idsParam = searchParams.get('ids') || '';
  const selKeySet = useMemo(
    () => new Set(selParam.split(',').map(s => s.trim()).filter(Boolean)),
    [selParam]
  );
  const periodoSet = useMemo(
    () => new Set(periodosParam.split(',').map(s => s.trim()).filter(Boolean)),
    [periodosParam]
  );
  const selectedIdSet = useMemo(
    () => new Set(idsParam.split(',').map(s => parseInt(s.trim(), 10)).filter(n => Number.isFinite(n))),
    [idsParam]
  );
  const mapRef = useRef<google.maps.Map | null>(null);

  const [selectedMarker, setSelectedMarker] = useState<Row | null>(null);
  const [poiMarkers, setPoiMarkers] = useState<POIEncontrado[]>([]);
  const [searchRange, setSearchRange] = useState(300);
  const [copied, setCopied] = useState(false);
  const [showList, setShowList] = useState(true);
  const [showFilters, setShowFilters] = useState(false);
  // Capas de Trafico prendidas. Nacen apagadas, salvo que el enlace traiga
  // ?capas=id,id (seleccion hecha en la Vista Compartir o al copiar el enlace
  // de este mismo visor): esas llegan prendidas. Ids que no existan o que ya
  // no sean visibles al cliente simplemente no pintan nada.
  const [capasActivas, setCapasActivas] = useState<Set<number>>(() => new Set(
    (searchParams.get('capas') || '').split(',').map(s => parseInt(s.trim(), 10)).filter(n => Number.isFinite(n) && n > 0)
  ));

  // Filtros
  const [search, setSearch] = useState('');
  const [catFilter, setCatFilter] = useState<Set<string>>(new Set()); // vacio = todas
  const [plazaFilter, setPlazaFilter] = useState('');
  const [formatoFilter, setFormatoFilter] = useState('');
  const [tipoFilter, setTipoFilter] = useState('');

  // Seleccion (por _rk) para descargas y resaltado
  const [selected, setSelected] = useState<Set<string>>(new Set());
  // Grupos colapsados en la lista lateral
  const [collapsedCats, setCollapsedCats] = useState<Set<string>>(new Set());

  const { isLoaded } = useLoadScript(GOOGLE_MAPS_LOADER_OPTIONS);
  const { abrir: abrirFicha, nodo: lightboxFicha } = useFichaLightbox();

  const { data, isLoading, error } = useQuery({
    queryKey: ['public-propuesta', propuestaId],
    queryFn: () => fetchPublicPropuesta(propuestaId),
    enabled: propuestaId > 0,
  });

  // PERIODOS_LIBRES: todo es 'mensual' (claves YYYY-MM, etiquetas por mes). Debe
  // coincidir con CompartirPropuestaPage para reconstruir el alcance de ?sel/?periodos.
  const tipoPeriodo = PERIODOS_LIBRES ? 'mensual' : (data?.cotizacion?.tipo_periodo || 'catorcena');

  // Filas base: alcance por ?ids= y normalizacion (NO se deduplica para mantener
  // separadas las reservas por catorcena). _rk = clave estable por fila.
  const baseRows = useMemo<Row[]>(() => {
    const raw = data?.inventario || [];
    let scoped = raw;
    if (selKeySet.size > 0) {
      scoped = raw.filter(i => selKeySet.has(`${i.id}@${catKeyOf(i, tipoPeriodo)}`));
    } else if (periodoSet.size > 0) {
      scoped = raw.filter(i => periodoSet.has(catKeyOf(i, tipoPeriodo)));
    } else if (selectedIdSet.size > 0) {
      scoped = raw.filter(i => selectedIdSet.has(i.id));
    }
    return scoped.map((i, idx) => ({
      ...i,
      _rk: `${idx}`,
      _catKey: catKeyOf(i, tipoPeriodo),
      _catLabel: catLabelOf(i, tipoPeriodo),
    }));
  }, [data, selKeySet, periodoSet, selectedIdSet, tipoPeriodo]);

  // Colorear por origen SOLO en campañas y solo si el backend pudo clasificar
  // (hay foto del pase a ventas). Sustituye al color por catorcena en los pines.
  const mostrarOrigen = esCampana && tieneOrigen(baseRows);

  // Catorcenas presentes, ordenadas, con color asignado.
  const catorcenas = useMemo(() => {
    const map = new Map<string, string>();
    baseRows.forEach(r => { if (!map.has(r._catKey)) map.set(r._catKey, r._catLabel); });
    return Array.from(map.entries())
      .sort((a, b) => catSortValue(a[0]).localeCompare(catSortValue(b[0])))
      .map(([key, label], idx) => ({ key, label, color: CAT_COLORS[idx % CAT_COLORS.length] }));
  }, [baseRows]);

  const colorByCat = useMemo(() => {
    const m = new Map<string, string>();
    catorcenas.forEach(c => m.set(c.key, c.color));
    return m;
  }, [catorcenas]);
  const colorFor = (key: string) => colorByCat.get(key) || COLOR_PRIMARIO;

  // Opciones de filtros
  const plazaOptions = useMemo(() => [...new Set(baseRows.map(r => r.plaza).filter(Boolean) as string[])].sort(), [baseRows]);
  const formatoOptions = useMemo(() => [...new Set(baseRows.map(r => r.mueble).filter(Boolean) as string[])].sort(), [baseRows]);
  const tipoOptions = useMemo(() => [...new Set(baseRows.map(r => r.tipo_de_cara).filter(Boolean) as string[])].sort(), [baseRows]);

  // ---- Capas de Trafico ----
  const capas = useMemo(() => data?.capas ?? [], [data]);
  // Capas prendidas = filtro espacial ademas de visualizacion: queda solo el
  // inventario que cumple el criterio (dentro de "cerca de" / fuera de "lejos
  // de"). Aplica a lista, mapa y descargas, como los demas filtros.
  const filtroCapas = useMemo(
    () => (isLoaded ? crearFiltroCapas(capas.filter(c => capasActivas.has(c.id))) : null),
    [capas, capasActivas, isLoaded]
  );

  // Filas visibles tras aplicar filtros (es lo que pinta el mapa y la lista).
  const visibleRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return baseRows.filter(r => {
      if (catFilter.size > 0 && !catFilter.has(r._catKey)) return false;
      if (plazaFilter && r.plaza !== plazaFilter) return false;
      if (formatoFilter && r.mueble !== formatoFilter) return false;
      if (tipoFilter && r.tipo_de_cara !== tipoFilter) return false;
      if (filtroCapas && !(r.latitud && r.longitud && filtroCapas(r.latitud, r.longitud))) return false;
      if (q) {
        const hay = `${r.codigo_unico || ''} ${r.plaza || ''} ${r.ubicacion || ''} ${r.mueble || ''} ${r.articulo || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [baseRows, search, catFilter, plazaFilter, formatoFilter, tipoFilter, filtroCapas]);

  // Conjunto efectivo: si hay seleccion solo se muestra lo seleccionado; si no, lo visible.
  // Unifica lo que pinta el mapa con lo que exportan las descargas.
  const effectiveRows = useMemo(
    () => (selected.size > 0 ? visibleRows.filter(r => selected.has(r._rk)) : visibleRows),
    [selected, visibleRows]
  );

  // Solo filas con coordenadas para el mapa.
  const mapRows = useMemo(() => effectiveRows.filter(r => r.latitud && r.longitud), [effectiveRows]);

  // Circuitos presentes en lo que se pinta: las capas de otros se atenúan.
  const circuitosVisibles = useMemo(() => {
    const s = new Set<number>();
    mapRows.forEach(r => { if (r.solicitud_caras_id) s.add(r.solicitud_caras_id); });
    return s;
  }, [mapRows]);
  const nombreCircuito = (scId: number): string | null => {
    const r = baseRows.find(x => x.solicitud_caras_id === scId);
    return r ? ([r.articulo, r.mueble].filter(Boolean).join(' · ') || null) : null;
  };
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

  // Circuitos numerados como en la propuesta (orden de creación).
  const numeroCircuito = useMemo(() => {
    const ids = [...new Set(baseRows.map(r => r.solicitud_caras_id).filter((x): x is number => !!x))].sort((a, b) => a - b);
    return new Map(ids.map((id, i) => [id, i + 1]));
  }, [baseRows]);

  // Lista agrupada: catorcena -> circuito -> filas (un grupo por circuito, aunque
  // dos compartan la misma operación).
  const grouped = useMemo(() => {
    const byCat = new Map<string, Map<string, Row[]>>();
    visibleRows.forEach(r => {
      if (!byCat.has(r._catKey)) byCat.set(r._catKey, new Map());
      const circ = r.solicitud_caras_id ? `sc:${String(numeroCircuito.get(r.solicitud_caras_id) ?? 0).padStart(4, '0')}` : `art:${r.articulo || 'Sin circuito'}`;
      const m = byCat.get(r._catKey)!;
      if (!m.has(circ)) m.set(circ, []);
      m.get(circ)!.push(r);
    });
    return catorcenas
      .filter(c => byCat.has(c.key))
      .map(c => {
        const circMap = byCat.get(c.key)!;
        const circuitos = Array.from(circMap.entries())
          .sort((a, b) => a[0].localeCompare(b[0]))
          .map(([clave, rows]) => {
            const r0 = rows[0];
            const n = r0?.solicitud_caras_id ? numeroCircuito.get(r0.solicitud_caras_id) : undefined;
            void n;
            const nombre = [r0?.mueble, mostrarOperacion(r0?.articulo)].filter(Boolean).join(' · ') || 'Circuito';
            return {
              clave,
              articulo: r0?.articulo || '',
              nombre,
              rows: rows.sort((a, b) => (a.codigo_unico || '').localeCompare(b.codigo_unico || '')),
            };
          });
        const count = circuitos.reduce((s, ci) => s + ci.rows.length, 0);
        return { ...c, circuitos, count };
      });
  }, [visibleRows, catorcenas, numeroCircuito]);

  // Descargas: mismo conjunto que muestra el mapa (seleccion o lo visible).
  const downloadRows = effectiveRows;

  const mapCenter = useMemo(() => {
    if (mapRows.length === 0) return { lat: 20.6597, lng: -103.3496 };
    const avgLat = mapRows.reduce((s, i) => s + i.latitud, 0) / mapRows.length;
    const avgLng = mapRows.reduce((s, i) => s + i.longitud, 0) / mapRows.length;
    return { lat: avgLat, lng: avgLng };
  }, [mapRows]);

  // Reencuadrar el mapa cuando cambia el conjunto visible.
  useEffect(() => {
    if (!mapRef.current || mapRows.length === 0) return;
    const bounds = new google.maps.LatLngBounds();
    mapRows.forEach(i => bounds.extend({ lat: i.latitud, lng: i.longitud }));
    if (!bounds.isEmpty()) mapRef.current.fitBounds(bounds, 60);
  }, [mapRows]);

  // ----- Seleccion -----
  const toggleRow = (rk: string) => setSelected(prev => {
    const next = new Set(prev);
    if (next.has(rk)) next.delete(rk); else next.add(rk);
    return next;
  });
  const toggleMany = (rks: string[], on: boolean) => setSelected(prev => {
    const next = new Set(prev);
    rks.forEach(rk => (on ? next.add(rk) : next.delete(rk)));
    return next;
  });
  const allVisibleSelected = visibleRows.length > 0 && visibleRows.every(r => selected.has(r._rk));
  const toggleSelectAllVisible = () => {
    if (allVisibleSelected) toggleMany(visibleRows.map(r => r._rk), false);
    else toggleMany(visibleRows.map(r => r._rk), true);
  };

  const toggleCatFilter = (key: string) => setCatFilter(prev => {
    const next = new Set(prev);
    if (next.has(key)) next.delete(key); else next.add(key);
    return next;
  });
  const toggleCollapse = (key: string) => setCollapsedCats(prev => {
    const next = new Set(prev);
    if (next.has(key)) next.delete(key); else next.add(key);
    return next;
  });

  const hasFilters = !!search || catFilter.size > 0 || !!plazaFilter || !!formatoFilter || !!tipoFilter;
  const clearFilters = () => {
    setSearch(''); setCatFilter(new Set()); setPlazaFilter(''); setFormatoFilter(''); setTipoFilter('');
  };

  // ----- Descargas (respetan seleccion / visible) -----
  const handleDownloadXLSX = () => {
    // Sin columna "Estado" para el cliente: la pieza en reasignación solo va con
    // la fila atenuada en gris.
    // Columnas acordadas con el cliente: fuera Circuito, Tipo Cara, Articulo y
    // Tarifa (nomenclatura interna y dato comercial); "Codigo" se llama
    // "Clave única", que es como le dice el cliente.
    const headers = [ETIQUETA_PERIODO, 'Clave única', 'Plaza', 'Ubicacion', 'Formato', 'Tipo Inventario', 'Caras', 'Latitud', 'Longitud', ...(mostrarOrigen ? ['Origen'] : [])];
    const filas = downloadRows.map(i => ({
      noVigente: esNoVigente(i),
      // Tinte azul/verde por origen (solo campañas); el gris de no vigente gana.
      fondoArgb: excelFondoOrigen(i, mostrarOrigen),
      valores: [
        i._catLabel, i.codigo_unico, i.plaza, i.ubicacion, i.mueble,
        i.tradicional_digital || '', toNum(i.caras_totales), toNum(i.latitud), toNum(i.longitud),
        ...(mostrarOrigen ? [origenTexto(i, true)] : []),
      ],
    }));
    descargarExcelCompartir(`reservas_propuesta_${propuestaId}.xlsx`, [{
      nombre: 'Reservas',
      leyenda: leyendaCircuitos,
      subLeyenda: leyendaVersion(baseRows) || undefined,
      headers,
      filas,
      // Caras (6), Latitud (7), Longitud (8) como celdas tipo número
      formatos: { 6: FMT_ENTERO, 7: FMT_COORD, 8: FMT_COORD },
    }], mostrarOrigen ? ORIGEN_LEYENDA : undefined)
      .catch(err => console.error('Error generando Excel:', err));
  };

  // KML agrupado por catorcena: un <Folder> y color por catorcena. Al importarlo
  // en Google My Maps recrea automaticamente las capas CAT con su color.
  const handleDownloadKML = () => {
    const rowsWithCoords = downloadRows.filter(r => r.latitud && r.longitud);
    const byCat = new Map<string, Row[]>();
    rowsWithCoords.forEach(r => {
      if (!byCat.has(r._catKey)) byCat.set(r._catKey, []);
      byCat.get(r._catKey)!.push(r);
    });
    const orderedKeys = catorcenas.map(c => c.key).filter(k => byCat.has(k));

    // Estilo extra gris para piezas no vigentes (desplazadas/quitadas tras completar).
    const styles = orderedKeys.map(k => {
      const styleId = `cat_${k.replace(/[^a-z0-9]/gi, '_')}`;
      return `<Style id="${styleId}"><IconStyle><color>${hexToKmlColor(colorFor(k))}</color><scale>1.1</scale><Icon><href>http://maps.google.com/mapfiles/kml/paddle/wht-blank.png</href></Icon></IconStyle></Style>`;
    }).join('')
      + `<Style id="no_vigente"><IconStyle><color>${hexToKmlColor(MAPA_GRIS)}</color><scale>0.9</scale><Icon><href>http://maps.google.com/mapfiles/kml/paddle/wht-blank.png</href></Icon></IconStyle></Style>`
      // Estilos de origen (campañas): azul propuesta / verde agregado en campaña.
      + `<Style id="origen_propuesta"><IconStyle><color>${hexToKmlColor(ORIGEN_COLOR.propuesta)}</color><scale>1.1</scale><Icon><href>http://maps.google.com/mapfiles/kml/paddle/wht-blank.png</href></Icon></IconStyle></Style>`
      + `<Style id="origen_campana"><IconStyle><color>${hexToKmlColor(ORIGEN_COLOR.campana)}</color><scale>1.1</scale><Icon><href>http://maps.google.com/mapfiles/kml/paddle/wht-blank.png</href></Icon></IconStyle></Style>`;

    const folders = orderedKeys.map(k => {
      const styleId = `cat_${k.replace(/[^a-z0-9]/gi, '_')}`;
      const label = catorcenas.find(c => c.key === k)?.label || k;
      const placemarks = byCat.get(k)!.map(i => `
      <Placemark>
        <name>${kmlEscape(i.codigo_unico)}${mostrarOrigen && origenDe(i) === 'campana' ? ' [Nuevo en campaña]' : ''}</name>
        <styleUrl>#${esNoVigente(i) ? 'no_vigente' : mostrarOrigen && origenDe(i) ? `origen_${origenDe(i)}` : styleId}</styleUrl>
        <description><![CDATA[${ETIQUETA_PERIODO}: ${kmlEscape(label)}<br/>Plaza: ${i.plaza || 'N/A'}<br/>Circuito: ${i.articulo || 'N/A'}<br/>Tipo: ${i.tipo_de_cara || 'N/A'}<br/>Formato: ${i.mueble || 'N/A'}<br/>Ubicacion: ${i.ubicacion || 'N/A'}<br/>Caras: ${i.caras_totales}<br/>Tarifa: ${formatCurrency(tarifaBruta(i))}]]></description>
        <Point><coordinates>${i.longitud},${i.latitud},0</coordinates></Point>
      </Placemark>`).join('');
      return `<Folder><name>${kmlEscape(label)} (${byCat.get(k)!.length})</name>${placemarks}</Folder>`;
    }).join('');

    const kml = `<?xml version="1.0" encoding="UTF-8"?>
<kml xmlns="http://www.opengis.net/kml/2.2">
  <Document>
    <name>Propuesta ${propuestaId}</name>
    ${styles}
    ${folders}
  </Document>
</kml>`;
    const blob = new Blob([kml], { type: 'application/vnd.google-earth.kml+xml' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `propuesta_${propuestaId}.kml`;
    a.click();
    URL.revokeObjectURL(url);
  };

  // ----- Mapa -----
  const periodoInicio = catorcenas[0]?.label || 'N/A';
  const periodoFin = catorcenas[catorcenas.length - 1]?.label || 'N/A';

  const handleFocusLocation = (item: Row) => {
    if (!item.latitud || !item.longitud) return;
    setSelectedMarker(item);
    if (mapRef.current) {
      mapRef.current.panTo({ lat: item.latitud, lng: item.longitud });
      mapRef.current.setZoom(16);
    }
  };

  // Copiar enlace "a la medida": si el usuario seleccionó filas en este mapa, el enlace
  // codifica EXACTAMENTE esa seleccion (?sel=id@catorcena). Si no hay seleccion, preserva
  // el alcance con el que se abrió el mapa (sel / periodos / ids).
  const handleCopyLink = () => {
    const params = new URLSearchParams();
    if (esCampana) {
      params.set('ctx', 'campana');
    }
    if (selected.size > 0) {
      const chosen = baseRows.filter(r => selected.has(r._rk) && r.latitud && r.longitud);
      const sel = Array.from(new Set(chosen.map(r => `${r.id}@${r._catKey}`)));
      if (sel.length > 0) params.set('sel', sel.join(','));
    } else {
      for (const k of ['sel', 'periodos', 'ids', 'ctx'] as const) {
        const v = searchParams.get(k);
        if (v) params.set(k, v);
      }
    }
    // Capas prendidas AHORA en este visor (prenderlas/apagarlas aqui ajusta el
    // enlace, aunque el mapa se haya abierto con otro ?capas=).
    const capasSel = capas.filter(c => capasActivas.has(c.id)).map(c => c.id);
    if (capasSel.length > 0) params.set('capas', capasSel.join(','));
    const qs = params.toString();
    const publicUrl = `${window.location.origin}/cliente/propuesta/${propuestaId}/mapa${qs ? `?${qs}` : ''}`;
    navigator.clipboard.writeText(publicUrl);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  if (isLoading) {
    return (
      <div className="flex items-center justify-center h-screen bg-gradient-to-br from-white via-marca-claro to-marca-acento-claro">
        <div className="text-center">
          <img src={MARCA.logoUrl} alt={MARCA.nombre} className="h-20 w-auto mx-auto mb-4 animate-pulse" />
          <Loader2 className="h-8 w-8 animate-spin text-marca-primario mx-auto" />
          <p className="text-gray-500 mt-2">Cargando propuesta...</p>
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="flex items-center justify-center h-screen bg-gradient-to-br from-white via-marca-claro to-marca-acento-claro">
        <div className="text-center">
          <img src={MARCA.logoUrl} alt={MARCA.nombre} className="h-16 w-auto mx-auto mb-4" />
          <p className="text-red-600 font-medium">Error al cargar la propuesta</p>
        </div>
      </div>
    );
  }

  const selectClass = 'px-2.5 py-1.5 bg-white border border-gray-300 rounded-lg text-xs text-gray-700 focus:outline-none focus:ring-2 focus:ring-marca-primario max-w-[8.5rem]';

  return (
    <div className="h-screen overflow-hidden bg-gradient-to-br from-white via-marca-claro/30 to-marca-acento-claro/30 text-gray-800 flex flex-col">
      {lightboxFicha}
      {/* Header */}
      <header className="sticky top-0 z-50 backdrop-blur shadow-md border-b bg-white/95 border-gray-200">
        <div className="max-w-full mx-auto px-3 sm:px-4 py-2.5 sm:py-4 flex items-center justify-between gap-2 flex-wrap">
          <div className="flex items-center gap-2 sm:gap-4 min-w-0">
            <img src={MARCA.logoUrl} alt={MARCA.nombre} className="h-9 sm:h-14 w-auto object-contain shrink-0" />
            <div className="border-l pl-2 sm:pl-4 border-gray-300 min-w-0">
              <h1 className="text-base sm:text-xl font-bold text-marca-primario truncate">Propuesta de Campaña</h1>
              <p className="text-[11px] sm:text-sm text-gray-500">Referencia #{propuestaId}</p>
            </div>
          </div>

          {/* Info de campaña (oculta en movil) */}
          <div className="hidden lg:flex items-center gap-6">
            <div className="text-right">
              <p className="text-sm font-semibold text-marca-primario">{data?.cotizacion?.nombre_campania || 'Propuesta'}</p>
              <div className="flex items-center gap-3 text-xs text-gray-500">
                <span>Inicio: <span className="text-marca-primario font-medium">{periodoInicio}</span></span>
                <span>Fin: <span className="text-marca-primario font-medium">{periodoFin}</span></span>
              </div>
            </div>
            <div className="border-l border-gray-200 pl-4 text-right">
              <p className="text-xs text-gray-500">Cliente</p>
              <p className="text-sm font-medium text-gray-800">{data?.solicitud?.cliente || 'N/A'}</p>
            </div>
            <div className="flex flex-col items-end gap-1">
              <div className={`px-3 py-1 rounded-full text-sm font-medium border ${esCampana ? 'bg-marca-primario/10 text-marca-primario border-marca-primario/30' : 'bg-amber-100 text-amber-700 border-amber-300'}`}>
                {leyendaCircuitos}
              </div>
              {/* Versionado: ultima version completada + leyenda del gris */}
              {leyendaVersion(baseRows) && (
                <div className="px-2.5 py-0.5 rounded-full text-[11px] font-medium border bg-sky-50 text-sky-700 border-sky-200">
                  {leyendaVersion(baseRows)}
                </div>
              )}
              {/* Origen (solo campañas): azul de propuesta, verde agregado en campaña. */}
              {mostrarOrigen && (() => {
                const conteo = contarPorOrigen(baseRows);
                return (
                  <div title={ORIGEN_LEYENDA} className="px-2.5 py-0.5 rounded-full text-[11px] font-medium border bg-white text-gray-700 border-gray-300">
                    <span className="inline-block h-2 w-2 rounded-full mr-1.5 align-middle" style={{ backgroundColor: ORIGEN_COLOR.propuesta }} />
                    Propuesta: {conteo.propuesta}
                    <span className="inline-block h-2 w-2 rounded-full ml-2.5 mr-1.5 align-middle" style={{ backgroundColor: ORIGEN_COLOR.campana }} />
                    Campaña: {conteo.campana}
                  </div>
                );
              })()}
            </div>
          </div>

          {/* Botones de accion.
              NOTA: aquí vivía "Ver Completa", que llevaba de este mapa a la vista
              completa de la propuesta. Se quitó a propósito: el enlace del mapa se
              comparte solo cuando se quiere que el cliente vea el mapa, y ese botón
              lo mandaba al listado con tarifas e inversión. */}
          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            <button
              onClick={handleDownloadXLSX}
              className="flex items-center gap-1.5 px-2.5 sm:px-4 py-2 bg-marca-acento hover:bg-[#689c00] text-white rounded-lg text-xs sm:text-sm font-medium shadow-sm transition-colors"
              title="Descargar Excel de lo seleccionado o lo visible en el mapa"
            >
              <FileSpreadsheet className="h-4 w-4" /> <span className="hidden sm:inline">Excel</span>
            </button>
            <button
              onClick={handleDownloadKML}
              className="flex items-center gap-1.5 px-2.5 sm:px-4 py-2 bg-marca-primario hover:bg-marca-oscuro text-white rounded-lg text-xs sm:text-sm font-medium shadow-sm transition-colors"
              title={`Descargar KML (agrupado por ${ETIQUETA_PERIODO.toLowerCase()}) de lo seleccionado o lo visible`}
            >
              <Download className="h-4 w-4" /> <span className="hidden sm:inline">KML</span>
            </button>
            <button
              onClick={handleCopyLink}
              className="flex items-center gap-1.5 px-2.5 sm:px-4 py-2 bg-gray-100 hover:bg-gray-200 text-gray-700 rounded-lg text-xs sm:text-sm font-medium shadow-sm transition-colors"
              title="Copiar enlace de este mapa"
            >
              {copied ? <Check className="h-4 w-4 text-marca-acento" /> : <Copy className="h-4 w-4" />}
              <span className="hidden sm:inline">{copied ? 'Copiado!' : 'Copiar Enlace'}</span>
            </button>
          </div>
        </div>

        {/* Barra de filtros */}
        <div className="px-3 sm:px-4 pb-2.5 border-t border-gray-100 pt-2">
          <div className="flex items-center gap-2 flex-wrap">
            {/* Buscador */}
            <div className="relative flex-1 min-w-[140px] max-w-xs">
              <Search className="h-3.5 w-3.5 text-gray-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Buscar codigo, ubicacion, circuito..."
                className="w-full pl-8 pr-3 py-1.5 border border-gray-300 rounded-lg text-xs focus:outline-none focus:ring-2 focus:ring-marca-primario text-gray-700"
              />
            </div>

            {/* Selects: visibles en desktop, plegables en movil */}
            <div className={`${showFilters ? 'flex' : 'hidden'} sm:flex items-center gap-2 flex-wrap w-full sm:w-auto`}>
              <select value={plazaFilter} onChange={(e) => setPlazaFilter(e.target.value)} className={selectClass} title="Plaza">
                <option value="">Plaza (todas)</option>
                {plazaOptions.map(p => <option key={p} value={p}>{p}</option>)}
              </select>
              <select value={formatoFilter} onChange={(e) => setFormatoFilter(e.target.value)} className={selectClass} title="Formato">
                <option value="">Formato (todos)</option>
                {formatoOptions.map(f => <option key={f} value={f}>{f}</option>)}
              </select>
              <select value={tipoFilter} onChange={(e) => setTipoFilter(e.target.value)} className={selectClass} title="Tipo de cara">
                <option value="">Tipo (todos)</option>
                {tipoOptions.map(t => <option key={t} value={t}>{t}</option>)}
              </select>
              {hasFilters && (
                <button onClick={clearFilters} className="flex items-center gap-1 px-2.5 py-1.5 bg-red-50 text-red-600 border border-red-200 rounded-lg text-xs hover:bg-red-100 transition-colors">
                  <X className="h-3.5 w-3.5" /> Limpiar
                </button>
              )}
            </div>

            {/* Toggle de filtros en movil */}
            <button
              onClick={() => setShowFilters(v => !v)}
              className="sm:hidden flex items-center gap-1.5 px-2.5 py-1.5 border border-gray-300 rounded-lg text-xs text-gray-700 bg-white"
            >
              <SlidersHorizontal className="h-3.5 w-3.5" /> Filtros
            </button>
          </div>

          {/* Chips de catorcena (color + toggle de capa). Tambien sirven de leyenda. */}
          {catorcenas.length > 0 && (
            <div className="flex items-center gap-1.5 mt-2 overflow-x-auto pb-1">
              <Layers className="h-3.5 w-3.5 text-gray-400 shrink-0" />
              {catorcenas.map(c => {
                const active = catFilter.size === 0 || catFilter.has(c.key);
                return (
                  <button
                    key={c.key}
                    onClick={() => toggleCatFilter(c.key)}
                    className={`flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium border whitespace-nowrap transition-all ${
                      active ? 'border-transparent text-white shadow-sm' : 'bg-white text-gray-500 border-gray-200 opacity-60'
                    }`}
                    style={active ? { backgroundColor: c.color } : undefined}
                    title={`Mostrar/ocultar ${c.label}`}
                  >
                    <span className="h-2 w-2 rounded-full" style={{ backgroundColor: active ? '#fff' : c.color }} />
                    {c.label}
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </header>

      {/* Mapa */}
      <div className="flex-1 relative min-h-0">
        {/* Panel lateral: lista agrupada */}
        <div
          className="absolute top-3 left-3 z-10 w-[19rem] max-w-[calc(100%-1.5rem)] flex flex-col bg-white/95 backdrop-blur rounded-xl shadow-lg border border-gray-200 overflow-hidden"
          style={{ maxHeight: 'calc(100% - 1.5rem)' }}
        >
          <button
            onClick={() => setShowList(v => !v)}
            className="flex items-center gap-2 px-4 py-2.5 w-full hover:bg-gray-50 transition-colors shrink-0"
          >
            <MapIcon className="h-4 w-4 text-marca-primario" />
            <span className="text-sm font-semibold text-marca-primario">Ubicaciones</span>
            <span className="text-xs text-gray-400 ml-1">({visibleRows.length})</span>
            <ChevronDown className={`h-4 w-4 text-gray-400 ml-auto transition-transform ${showList ? '' : '-rotate-90'}`} />
          </button>

          {showList && (
            <>
              {/* Acciones de seleccion */}
              <div className="px-3 py-2 border-t border-b border-gray-100 flex items-center gap-2 shrink-0">
                <label className="flex items-center gap-1.5 text-xs text-gray-600 cursor-pointer">
                  <TriCheckbox
                    checked={allVisibleSelected}
                    indeterminate={selected.size > 0 && !allVisibleSelected}
                    onChange={toggleSelectAllVisible}
                  />
                  Todo
                </label>
                <span className="text-xs text-gray-400 ml-auto">
                  {selected.size > 0 ? `${selected.size} seleccionados` : 'sin seleccion'}
                </span>
                {selected.size > 0 && (
                  <button onClick={() => setSelected(new Set())} className="text-xs text-red-500 hover:text-red-700" title="Limpiar seleccion">
                    <X className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>

              {/* Lista */}
              <div className="flex-1 min-h-0 overflow-y-auto px-1.5 py-1.5 space-y-1">
                {grouped.map(cat => {
                  const catRks = cat.circuitos.flatMap(ci => ci.rows.map(r => r._rk));
                  const catAll = catRks.length > 0 && catRks.every(rk => selected.has(rk));
                  const catSome = catRks.some(rk => selected.has(rk));
                  const collapsed = collapsedCats.has(cat.key);
                  return (
                    <div key={cat.key} className="rounded-lg border border-gray-100 overflow-hidden">
                      {/* Encabezado catorcena */}
                      <div className="flex items-center gap-2 px-2 py-1.5" style={{ backgroundColor: `${cat.color}14` }}>
                        <TriCheckbox checked={catAll} indeterminate={catSome && !catAll} onChange={() => toggleMany(catRks, !catAll)} />
                        <button onClick={() => toggleCollapse(cat.key)} className="flex items-center gap-1.5 flex-1 min-w-0 text-left">
                          {collapsed ? <ChevronRight className="h-3.5 w-3.5 text-gray-400 shrink-0" /> : <ChevronDown className="h-3.5 w-3.5 text-gray-400 shrink-0" />}
                          <span className="h-2.5 w-2.5 rounded-full shrink-0" style={{ backgroundColor: cat.color }} />
                          <span className="text-xs font-semibold text-gray-800 truncate">{cat.label}</span>
                          <span className="text-[10px] text-gray-400 ml-1 shrink-0">{cat.count}</span>
                        </button>
                      </div>

                      {!collapsed && cat.circuitos.map(ci => {
                        const ciRks = ci.rows.map(r => r._rk);
                        const ciAll = ciRks.every(rk => selected.has(rk));
                        const ciSome = ciRks.some(rk => selected.has(rk));
                        return (
                          <div key={ci.clave} className="pl-2">
                            {/* Circuito */}
                            <div className="flex items-center gap-2 px-2 py-1 bg-gray-50/60">
                              <TriCheckbox checked={ciAll} indeterminate={ciSome && !ciAll} onChange={() => toggleMany(ciRks, !ciAll)} />
                              <span className="text-[11px] font-medium text-gray-600 truncate" title={ci.nombre}>{ci.nombre}</span>
                              <span className="text-[10px] text-gray-400 ml-auto shrink-0">{ci.rows.length}</span>
                            </div>
                            {/* Inventarios */}
                            {ci.rows.map(item => {
                              const isActive = selectedMarker?._rk === item._rk;
                              const noVigente = esNoVigente(item);
                              const colorOrigen = noVigente ? null : origenColor(item, mostrarOrigen);
                              const origen = mostrarOrigen ? origenDe(item) : null;
                              return (
                                <div
                                  key={item._rk}
                                  title={origen ? ORIGEN_LABEL[origen] : undefined}
                                  className={`flex items-center gap-2 pl-3 pr-2 py-1.5 border-l-2 cursor-pointer ${isActive ? 'bg-marca-primario/10' : 'hover:bg-gray-50'} ${noVigente ? 'opacity-50 grayscale italic' : ''}`}
                                  style={{ borderColor: noVigente ? MAPA_GRIS : colorOrigen || cat.color }}
                                  onClick={() => handleFocusLocation(item)}
                                >
                                  <TriCheckbox checked={selected.has(item._rk)} indeterminate={false} onChange={() => toggleRow(item._rk)} />
                                  <div className="min-w-0 flex-1">
                                    <div className="text-[11px] font-semibold text-gray-800 truncate">
                                      {item.codigo_unico}
                                      {origen === 'campana' && (
                                        <span className="ml-1.5 px-1 py-px rounded text-[9px] font-semibold not-italic border" style={{ backgroundColor: `${ORIGEN_COLOR.campana}22`, color: ORIGEN_COLOR.campana, borderColor: `${ORIGEN_COLOR.campana}66` }}>Campaña</span>
                                      )}
                                    </div>
                                    <div className="text-[10px] text-gray-400 truncate">{[item.mueble, item.plaza].filter(Boolean).join(' · ') || item.ubicacion || 'Sin ubicacion'}</div>
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        );
                      })}
                    </div>
                  );
                })}
                {grouped.length === 0 && (
                  <p className="text-center text-xs text-gray-400 py-6">Sin resultados con los filtros actuales</p>
                )}
              </div>
            </>
          )}
        </div>

        {/* POI search (libre): busca en el area visible, como el Buscador de Formatos */}
        <div className="absolute top-3 right-3 z-10 bg-white/95 backdrop-blur rounded-xl shadow-lg border border-gray-200 px-2.5 py-2 max-w-[calc(100%-1.5rem)]">
          <PoiBuscadorMapa
            getMap={() => mapRef.current}
            isLoaded={isLoaded}
            pois={poiMarkers}
            onChange={setPoiMarkers}
            range={searchRange}
            onRangeChange={setSearchRange}
            acento="marca"
          />
        </div>

        {/* Capas de Trafico (debajo del buscador de POI, que es libre y efimero) */}
        {capas.length > 0 && (
          <CapasMapaPanel
            className="absolute top-16 right-3 z-10 w-72 max-w-[calc(100%-1.5rem)] max-h-[calc(100%-5rem)]"
            capas={capas}
            activas={capasActivas}
            onToggle={handleToggleCapa}
            onToggleTodas={toggleTodasCapas}
            nombreCircuito={nombreCircuito}
            circuitosVisibles={circuitosVisibles}
          />
        )}

        {isLoaded ? (
          <GoogleMap
            mapContainerStyle={{ width: '100%', height: '100%' }}
            center={mapCenter}
            zoom={12}
            options={{ styles: MAPA_ESTILOS, disableDefaultUI: true, zoomControl: true }}
            onLoad={(map) => {
              mapRef.current = map;
              if (mapRows.length > 0) {
                const bounds = new google.maps.LatLngBounds();
                mapRows.forEach(item => bounds.extend({ lat: item.latitud, lng: item.longitud }));
                if (!bounds.isEmpty()) map.fitBounds(bounds, 60);
              }
            }}
          >
            <CapasMapaOverlay capas={capas} activas={capasActivas} />
            {mapRows.map((item) => {
              const isActive = selectedMarker?._rk === item._rk;
              return (
                <Marker
                  key={item._rk}
                  position={{ lat: item.latitud, lng: item.longitud }}
                  onClick={() => setSelectedMarker(item)}
                  zIndex={isActive ? 999 : undefined}
                  icon={{
                    path: google.maps.SymbolPath.CIRCLE,
                    scale: isActive ? 11 : 7,
                    // Prioridad: no vigente (gris) > origen en campaña > catorcena.
                    fillColor: esNoVigente(item) ? MAPA_GRIS
                      : origenColor(item, mostrarOrigen) || colorFor(item._catKey),
                    fillOpacity: esNoVigente(item) ? 0.75 : 0.9,
                    strokeColor: isActive ? COLOR_OSCURO : esNoVigente(item) ? '#6b7280' : '#ffffff',
                    strokeWeight: isActive ? 3 : 1.5,
                  }}
                />
              );
            })}
            {selectedMarker && (
              <InfoWindow
                position={{ lat: selectedMarker.latitud, lng: selectedMarker.longitud }}
                onCloseClick={() => setSelectedMarker(null)}
              >
                <div className="p-2 min-w-[210px] max-w-[260px]" style={{ color: '#000' }}>
                  {selectedMarker.imagen_url && (
                    <img src={selectedMarker.imagen_url} alt={selectedMarker.codigo_unico}
                      onClick={() => abrirFicha(selectedMarker.ficha_url || selectedMarker.imagen_url, selectedMarker.codigo_unico)}
                      onError={(e) => { e.currentTarget.style.display = 'none'; }}
                      className="w-full h-28 object-cover rounded mb-2 cursor-zoom-in" title="Ver ficha técnica" />
                  )}
                  <div className="flex items-center gap-1.5 mb-2">
                    <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: colorFor(selectedMarker._catKey) }} />
                    <h4 className="font-bold text-sm" style={{ color: COLOR_OSCURO }}>{selectedMarker.codigo_unico}</h4>
                  </div>
                  {/* Tarjeta de pin para el CLIENTE: se omiten a propósito
                      Circuito (nomenclatura interna), Tipo de cara y Tarifa
                      (dato comercial). El resto sí le sirve para ubicar la pieza. */}
                  <div className="text-xs space-y-1">
                    <p><strong>{ETIQUETA_PERIODO}:</strong> {selectedMarker._catLabel}</p>
                    <p><strong>Plaza:</strong> {selectedMarker.plaza || 'N/A'}</p>
                    <p><strong>Formato:</strong> {selectedMarker.mueble || 'N/A'}</p>
                    <p><strong>Ubicacion:</strong> {selectedMarker.ubicacion || 'N/A'}</p>
                    <p><strong>{(selectedMarker.mueble || '').toUpperCase().includes('PUENTE PEATONAL') ? 'Puentes' : 'Caras'}:</strong> {selectedMarker.caras_totales}</p>
                    {mostrarOrigen && origenDe(selectedMarker) && (
                      <p><strong>Origen:</strong>{' '}
                        <span style={{ color: ORIGEN_COLOR[origenDe(selectedMarker)!] }}>{ORIGEN_LABEL[origenDe(selectedMarker)!]}</span>
                      </p>
                    )}
                  </div>
                </div>
              </InfoWindow>
            )}
            <PoiMapaOverlay pois={poiMarkers} onChange={setPoiMarkers} color={COLOR_ACENTO} />
          </GoogleMap>
        ) : (
          <div className="flex items-center justify-center h-full bg-gray-50">
            <Loader2 className="h-8 w-8 animate-spin text-marca-primario" />
          </div>
        )}
      </div>
    </div>
  );
}
