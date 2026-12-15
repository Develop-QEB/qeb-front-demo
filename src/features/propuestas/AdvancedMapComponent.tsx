import React, { useState, useRef, useMemo } from 'react';
import { GoogleMap, Marker, Circle, InfoWindow, Autocomplete, Polygon } from '@react-google-maps/api';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Search, X, MapPin, Navigation, FileUp, Trash2, Plus,
  Check, Ban, LocateFixed, ChevronDown, ChevronRight, Layers, Loader2
} from 'lucide-react';
import { InventarioDisponible } from '../../services/inventarios.service';
import { useThemeStore } from '../../store/themeStore';
// Capas persistentes (Vista Compartir): parser KML compartido + payload.
import {
  parseKML, nombreSugeridoCapa, origenDeGeometria, resumenCapa, colorCapa, MODO_LABEL,
  type NuevaCapa, type ModoCapa, type CapaMapa,
} from './capasMapa';
import { capasMapaService } from '../../services/capasMapa.service';
import { buscarPOIsEnArea } from './poiBusqueda';
import type { PinZona } from '../circuitos/zonaMapa';
import { colorImpactos } from '../audiencia/formato';

// Dark map styles
const DARK_MAP_STYLES = [
  { elementType: 'geometry', stylers: [{ color: '#1a1a2e' }] },
  { elementType: 'labels.icon', stylers: [{ visibility: 'off' }] },
  { elementType: 'labels.text.stroke', stylers: [{ color: '#1a1a2e' }] },
  { elementType: 'labels.text.fill', stylers: [{ color: '#a78bfa' }] },
  { featureType: 'administrative', elementType: 'geometry', stylers: [{ color: '#4a4a6a' }] },
  { featureType: 'administrative', elementType: 'labels.text.fill', stylers: [{ color: '#c084fc' }] },
  { featureType: 'road', elementType: 'geometry', stylers: [{ color: '#2d2d44' }] },
  { featureType: 'road.highway', elementType: 'geometry', stylers: [{ color: '#3d3d5c' }] },
  { featureType: 'road', elementType: 'labels.text.fill', stylers: [{ color: '#8b8bb0' }] },
  { featureType: 'water', elementType: 'geometry', stylers: [{ color: '#0f0f1a' }] },
  { featureType: 'water', elementType: 'labels.text.fill', stylers: [{ color: '#22d3ee' }] },
  { featureType: 'poi', elementType: 'geometry', stylers: [{ color: '#252540' }] },
  { featureType: 'poi', elementType: 'labels.text.fill', stylers: [{ color: '#a78bfa' }] },
  { featureType: 'poi.park', elementType: 'geometry', stylers: [{ color: '#1e2e1e' }] },
  { featureType: 'transit', elementType: 'geometry', stylers: [{ color: '#252540' }] },
];

interface POIMarker {
  id: string;
  position: { lat: number; lng: number };
  name: string;
  type: 'poi' | 'custom' | 'address' | 'kml';
  range: number;
}

interface KMLPolygon {
  id: string;
  name: string;
  paths: Array<{ lat: number; lng: number }>;
}

interface Props {
  inventarios: InventarioDisponible[];
  selectedInventory: Set<number>;
  onToggleSelection: (id: number) => void;
  mapCenter: { lat: number; lng: number };
  /** Tercer argumento: 'incluir' (Conservar con POIs) | 'excluir' (Conservar sin POIs). */
  onFilterByPOI?: (idsInRange: number[], idsOutOfRange: number[], modo: ModoCapa) => void;
  hasPOIFilter?: boolean;
  /**
   * Capas persistentes para la Vista Compartir (ver capasMapa.ts). Con
   * `solicitudCarasId` + `onGuardarCapa`, "Conservar con/sin POIs" guarda
   * ademas la capa del circuito. Sin ellos el componente se comporta igual
   * que siempre (solo filtra).
   */
  solicitudCarasId?: number | null;
  onGuardarCapa?: (capa: Omit<NuevaCapa, 'solicitudCarasId'>) => Promise<void>;
  canGuardarCapa?: boolean;
  /** Zona del circuito (pines y radios definidos al capturarlo): ya viene aplicada al inventario; aquí solo se dibuja. */
  pinesZona?: PinZona[];
  /** Colorea los pines por impactos (dato del operador): dónde está la audiencia. */
  colorPorImpactos?: boolean;
}

export function AdvancedMapComponent({
  inventarios,
  selectedInventory,
  onToggleSelection,
  mapCenter,
  onFilterByPOI,
  solicitudCarasId = null,
  onGuardarCapa,
  canGuardarCapa = true,
  pinesZona,
  colorPorImpactos = false,
}: Props) {
  const isDark = useThemeStore((s) => s.theme) === 'dark';
  const mapRef = useRef<google.maps.Map | null>(null);
  const placesServiceRef = useRef<google.maps.places.PlacesService | null>(null);

  // Mode state
  const [activeMode, setActiveMode] = useState<'poi' | 'custom' | 'address' | 'kml'>('poi');

  // POI markers
  const [poiMarkers, setPoiMarkers] = useState<POIMarker[]>([]);
  const [kmlPolygons, setKmlPolygons] = useState<KMLPolygon[]>([]);

  // Guardado de capa (Vista Compartir). Checkbox ON por default: el click en
  // "Conservar" ya es la decision; no hace falta otro boton.
  const puedeGuardarCapa = !!onGuardarCapa && canGuardarCapa && !!solicitudCarasId;
  const [guardarComoCapa, setGuardarComoCapa] = useState(true);
  const [nombreCapa, setNombreCapa] = useState('');
  const [capaVisibleCliente, setCapaVisibleCliente] = useState(true);
  const [capaEstado, setCapaEstado] = useState<'idle' | 'guardando' | 'ok' | 'error'>('idle');
  const [capaError, setCapaError] = useState('');
  // Ultimo KML subido (texto original): se manda como respaldo al guardar la capa.
  const kmlOriginalRef = useRef<{ nombre: string; texto: string } | null>(null);

  // Capas YA guardadas del circuito: se listan en el panel para poder
  // borrarlas sin salir del Buscador de Formatos. Borrar una capa solo quita
  // la visualizacion en Vista Compartir; el inventario del circuito no cambia.
  const capasHabilitadas = !!onGuardarCapa && !!solicitudCarasId;
  const queryClient = useQueryClient();
  const { data: capasGuardadas = [] } = useQuery({
    queryKey: ['capas-mapa-circuito', solicitudCarasId],
    queryFn: () => capasMapaService.listarPorCircuito(solicitudCarasId!),
    enabled: capasHabilitadas,
  });
  const [capaBorrandoId, setCapaBorrandoId] = useState<number | null>(null);
  const invalidarCapas = () => {
    void queryClient.invalidateQueries({ queryKey: ['capas-mapa-circuito', solicitudCarasId] });
    // La Vista Compartir interna cachea por propuesta con otra clave.
    void queryClient.invalidateQueries({ queryKey: ['capas-mapa'] });
  };
  const handleEliminarCapaGuardada = async (capa: CapaMapa) => {
    if (!window.confirm(`¿Eliminar la capa "${capa.nombre}"?\n\nDejará de verse en la Vista Compartir y en el link del cliente. El inventario del circuito no cambia.`)) return;
    setCapaBorrandoId(capa.id);
    try {
      await capasMapaService.eliminar(capa.id);
      invalidarCapas();
    } catch (err) {
      window.alert(err instanceof Error ? err.message : 'No se pudo eliminar la capa');
    } finally {
      setCapaBorrandoId(null);
    }
  };

  // Search states
  const [poiSearch, setPoiSearch] = useState('');
  const [searchRange, setSearchRange] = useState(300);
  const [isSearching, setIsSearching] = useState(false);

  // Custom pin states
  const [customLat, setCustomLat] = useState('');
  const [customLng, setCustomLng] = useState('');
  const [customName, setCustomName] = useState('');

  // Address search
  const [addressSearch, setAddressSearch] = useState('');

  // Autocomplete refs
  const poiAutocompleteRef = useRef<google.maps.places.Autocomplete | null>(null);
  const addressAutocompleteRef = useRef<google.maps.places.Autocomplete | null>(null);

  // Info window
  const [selectedMarker, setSelectedMarker] = useState<POIMarker | null>(null);
  const [selectedInvInfo, setSelectedInvInfo] = useState<InventarioDisponible | null>(null);

  // Panel collapsed
  const [panelCollapsed, setPanelCollapsed] = useState(false);

  const [mapBounds, setMapBounds] = useState<google.maps.LatLngBounds | null>(null);
  const [mapZoom, setMapZoom] = useState(13);

  const MIN_ZOOM_FOR_PINS = 11;

  const visibleInventarios = useMemo(() => {
    if (mapZoom < MIN_ZOOM_FOR_PINS || !mapBounds) return [];
    return inventarios.filter(inv =>
      inv.latitud && inv.longitud &&
      mapBounds.contains({ lat: inv.latitud, lng: inv.longitud })
    );
  }, [inventarios, mapBounds, mapZoom]);

  // Calculate location groups to determine if Flujo and Contraflujo are at same position
  const locationFlowMap = useMemo(() => {
    const map = new Map<string, { hasFlujo: boolean; hasContraflujo: boolean }>();

    inventarios.forEach(inv => {
      if (!inv.latitud || !inv.longitud) return;
      // Round to 5 decimal places to group nearby points
      const key = `${inv.latitud.toFixed(5)},${inv.longitud.toFixed(5)}`;

      if (!map.has(key)) {
        map.set(key, { hasFlujo: false, hasContraflujo: false });
      }

      const entry = map.get(key)!;
      if (String(inv.tipo_de_cara).startsWith('Flujo')) {
        entry.hasFlujo = true;
      } else if (String(inv.tipo_de_cara).startsWith('Contraflujo')) {
        entry.hasContraflujo = true;
      }
    });

    return map;
  }, [inventarios]);

  // Calculate which inventarios are in range (pins or polygons)
  const { inRangeSet, outOfRangeSet } = useMemo(() => {
    const inRange = new Set<number>();
    const outOfRange = new Set<number>();

    const hasFilter = poiMarkers.length > 0 || kmlPolygons.length > 0;
    if (!hasFilter) return { inRangeSet: inRange, outOfRangeSet: outOfRange };

    // Pre-build google.maps.Polygon objects for containsLocation
    const googlePolygons = kmlPolygons.map(p => new google.maps.Polygon({ paths: p.paths }));

    inventarios.forEach(inv => {
      if (!inv.latitud || !inv.longitud) return;

      let isInRange = false;

      // Check pin-based ranges
      for (const poi of poiMarkers) {
        const distance = google.maps.geometry.spherical.computeDistanceBetween(
          new google.maps.LatLng(inv.latitud, inv.longitud),
          new google.maps.LatLng(poi.position.lat, poi.position.lng)
        );
        if (distance <= poi.range) { isInRange = true; break; }
      }

      // Check polygon containment
      if (!isInRange) {
        const point = new google.maps.LatLng(inv.latitud, inv.longitud);
        for (const poly of googlePolygons) {
          if (google.maps.geometry.poly.containsLocation(point, poly)) {
            isInRange = true;
            break;
          }
        }
      }

      if (isInRange) inRange.add(inv.id);
      else outOfRange.add(inv.id);
    });

    return { inRangeSet: inRange, outOfRangeSet: outOfRange };
  }, [inventarios, poiMarkers, kmlPolygons]);

  // Handle map load
  const handleMapLoad = (map: google.maps.Map) => {
    mapRef.current = map;
    placesServiceRef.current = new google.maps.places.PlacesService(map);
  };

  // Search POI en el area visible (grid 3x3 + paginacion). La busqueda vive en
  // poiBusqueda.ts para que los mapas de compartir usen exactamente la misma.
  const handleSearchPOI = async () => {
    if (!poiSearch.trim() || !mapRef.current || isSearching) return;
    setIsSearching(true);
    try {
      const encontrados = await buscarPOIsEnArea(mapRef.current, poiSearch, searchRange);
      setPoiMarkers(prev => [...prev, ...encontrados]);
    } finally {
      setIsSearching(false);
    }
  };

  // Add custom pin
  const handleAddCustomPin = () => {
    const lat = parseFloat(customLat);
    const lng = parseFloat(customLng);
    if (isNaN(lat) || isNaN(lng)) return;

    const newMarker: POIMarker = {
      id: `custom-${Date.now()}`,
      position: { lat, lng },
      name: customName || `Pin ${lat.toFixed(4)}, ${lng.toFixed(4)}`,
      type: 'custom',
      range: searchRange,
    };
    setPoiMarkers(prev => [...prev, newMarker]);
    setCustomLat('');
    setCustomLng('');
    setCustomName('');
    mapRef.current?.setCenter({ lat, lng });
    mapRef.current?.setZoom(15);
  };

  // Search address
  const handleSearchAddress = () => {
    if (!addressSearch.trim()) return;

    const geocoder = new google.maps.Geocoder();
    geocoder.geocode({ address: addressSearch + ', Mexico' }, (results, status) => {
      if (status === 'OK' && results && results[0]) {
        const location = results[0].geometry.location;
        const newMarker: POIMarker = {
          id: `address-${Date.now()}`,
          position: { lat: location.lat(), lng: location.lng() },
          name: results[0].formatted_address?.split(',')[0] || addressSearch,
          type: 'address',
          range: searchRange,
        };
        setPoiMarkers(prev => [...prev, newMarker]);
        mapRef.current?.setCenter({ lat: location.lat(), lng: location.lng() });
        mapRef.current?.setZoom(16);
      }
    });
    setAddressSearch('');
  };

  // Handle KML file (parser compartido en capasMapa.ts). Se conserva el texto
  // original para subirlo como respaldo si la capa se persiste.
  const handleKMLUpload = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = (e) => {
      try {
        const content = e.target?.result as string;
        const { pines, poligonos } = parseKML(content);
        const timestamp = Date.now();
        kmlOriginalRef.current = { nombre: file.name, texto: content };

        const newPolygons: KMLPolygon[] = poligonos.map((p, i) => ({
          id: `kml-poly-${timestamp}-${i}`, name: p.name, paths: p.paths,
        }));
        const newMarkers: POIMarker[] = pines.map((p, i) => ({
          id: `kml-${timestamp}-${i}`,
          position: { lat: p.lat, lng: p.lng },
          name: p.name,
          type: 'kml',
          range: searchRange,
        }));

        if (newPolygons.length > 0) {
          setKmlPolygons(prev => [...prev, ...newPolygons]);
          // Center map on centroid of first polygon
          const first = newPolygons[0].paths;
          const avgLat = first.reduce((sum, p) => sum + p.lat, 0) / first.length;
          const avgLng = first.reduce((sum, p) => sum + p.lng, 0) / first.length;
          mapRef.current?.setCenter({ lat: avgLat, lng: avgLng });
          mapRef.current?.setZoom(12);
        }
        if (newMarkers.length > 0) {
          setPoiMarkers(prev => [...prev, ...newMarkers]);
          if (!newPolygons.length && newMarkers[0]) {
            mapRef.current?.setCenter(newMarkers[0].position);
            mapRef.current?.setZoom(14);
          }
        }
      } catch (err) {
        console.error('KML parse error:', err);
      }
    };
    reader.readAsText(file);
    event.target.value = '';
  };

  // Remove marker
  const handleRemoveMarker = (id: string) => {
    setPoiMarkers(prev => prev.filter(m => m.id !== id));
    setSelectedMarker(null);
  };

  // Clear all markers and polygons
  const handleClearAll = () => {
    setPoiMarkers([]);
    setKmlPolygons([]);
    setSelectedMarker(null);
    kmlOriginalRef.current = null;
  };

  // Filter handlers. Ademas de filtrar la lista, persisten la capa del
  // circuito (si el modal lo habilito) para que la Vista Compartir la pinte.
  // Es el momento honesto para guardarla: aqui la capa decide el inventario.
  const guardarCapaActual = async (modo: ModoCapa) => {
    if (!puedeGuardarCapa || !onGuardarCapa || !guardarComoCapa) return;

    // En 'incluir' solo se guardan los pines/poligonos que TOCAN inventario:
    // son los que decidieron que se conservo. Un pin que no alcanza nada no
    // aporto al circuito y solo ensucia la Vista Compartir. En 'excluir' se
    // guardan todos: ahi el valor es ver de que se alejo el circuito, aunque
    // algun pin no haya tenido inventario cerca.
    const conCoords = inventarios.filter(inv => inv.latitud && inv.longitud);
    const pinToca = (m: POIMarker) => conCoords.some(inv =>
      google.maps.geometry.spherical.computeDistanceBetween(
        new google.maps.LatLng(inv.latitud, inv.longitud),
        new google.maps.LatLng(m.position.lat, m.position.lng)
      ) <= m.range
    );
    const poligonoToca = (p: KMLPolygon) => {
      const poly = new google.maps.Polygon({ paths: p.paths });
      return conCoords.some(inv =>
        google.maps.geometry.poly.containsLocation(new google.maps.LatLng(inv.latitud, inv.longitud), poly)
      );
    };
    const pinesUsados = modo === 'incluir' ? poiMarkers.filter(pinToca) : poiMarkers;
    const poligonosUsados = modo === 'incluir' ? kmlPolygons.filter(poligonoToca) : kmlPolygons;

    const geometria = {
      pines: pinesUsados.map(m => ({ lat: m.position.lat, lng: m.position.lng, name: m.name, range: m.range })),
      poligonos: poligonosUsados.map(p => ({ name: p.name, paths: p.paths })),
    };
    if (geometria.pines.length === 0 && geometria.poligonos.length === 0) return;
    setCapaEstado('guardando');
    setCapaError('');
    try {
      await onGuardarCapa({
        nombre: nombreCapa.trim() || nombreSugeridoCapa(modo, geometria),
        modo,
        origen: origenDeGeometria(pinesUsados.map(m => m.type), poligonosUsados.length > 0),
        geometria,
        visibleCliente: capaVisibleCliente,
        kmlTexto: kmlOriginalRef.current?.texto ?? null,
        kmlNombre: kmlOriginalRef.current?.nombre ?? null,
      });
      setCapaEstado('ok');
      setNombreCapa('');
      invalidarCapas();
      setTimeout(() => setCapaEstado(prev => (prev === 'ok' ? 'idle' : prev)), 3000);
    } catch (err) {
      setCapaEstado('error');
      setCapaError(err instanceof Error ? err.message : 'No se pudo guardar la capa');
    }
  };

  const handleConservarConPOIs = () => {
    if (onFilterByPOI && inRangeSet.size > 0) {
      onFilterByPOI(Array.from(inRangeSet), Array.from(outOfRangeSet), 'incluir');
      void guardarCapaActual('incluir');
    }
  };

  const handleConservarSinPOIs = () => {
    if (onFilterByPOI && outOfRangeSet.size > 0) {
      onFilterByPOI(Array.from(outOfRangeSet), Array.from(inRangeSet), 'excluir');
      void guardarCapaActual('excluir');
    }
  };

  // Get marker color by type
  const getMarkerColor = (type: POIMarker['type']) => {
    const colors = {
      poi: '#a855f7',
      custom: '#d946ef',
      address: '#8b5cf6',
      kml: '#818cf8',
    };
    return colors[type];
  };

  // Color constants for consistency
  const COLORS = {
    // Traffic direction
    flujo: '#3b82f6',        // Blue - Flujo
    contraflujo: '#06b6d4',  // Cyan - Contraflujo
    ambos: '#a855f7',        // Purple - Completos (F+C juntos)
    // Status
    seleccionado: '#facc15', // Yellow - Seleccionado
    yaReservado: '#22c55e',  // Green - Ya reservado para otra cara
    fueraRango: '#6b7280',   // Gray - Fuera de rango de POI
  };

  // Get inventory marker color
  const maxImpactos = useMemo(() => Math.max(0, ...inventarios.map(i => Number(i.aud_impactos) || 0)), [inventarios]);

  const getInventoryColor = (inv: InventarioDisponible) => {
    // Priority 1: Selection status
    if (selectedInventory.has(inv.id)) return COLORS.seleccionado;
    if (inv.ya_reservado_para_cara) return COLORS.yaReservado;

    // Color por impactos (si se activó en el buscador). Sin dato = gris.
    if (colorPorImpactos) return colorImpactos(inv.aud_impactos, maxImpactos) || '#a1a1aa';

    // Priority 2: POI range filter
    if (poiMarkers.length > 0) {
      if (!inRangeSet.has(inv.id)) return COLORS.fueraRango;
    }

    // Priority 3: Handle "Completo" type (merged Flujo+Contraflujo from muebles completos filter)
    if (inv.tipo_de_cara === 'Completo') {
      return COLORS.ambos;  // Purple for complete pairs
    }

    // Differentiate Flujo vs Contraflujo
    if (String(inv.tipo_de_cara).startsWith('Contraflujo')) return COLORS.contraflujo;
    return COLORS.flujo;
  };

  // Center map on inventory bounds
  const handleCenterOnInventory = () => {
    if (!mapRef.current || inventarios.length === 0) return;
    const bounds = new google.maps.LatLngBounds();
    let hasValidCoords = false;
    inventarios.forEach(inv => {
      if (inv.latitud && inv.longitud) {
        bounds.extend({ lat: inv.latitud, lng: inv.longitud });
        hasValidCoords = true;
      }
    });
    if (hasValidCoords) {
      mapRef.current.fitBounds(bounds);
    }
  };

  // Handle POI autocomplete
  const handlePOIPlaceChanged = () => {
    const place = poiAutocompleteRef.current?.getPlace();
    if (place?.geometry?.location) {
      const newMarker: POIMarker = {
        id: `poi-${Date.now()}`,
        position: {
          lat: place.geometry.location.lat(),
          lng: place.geometry.location.lng(),
        },
        name: place.name || 'POI',
        type: 'poi',
        range: searchRange,
      };
      setPoiMarkers(prev => [...prev, newMarker]);
      mapRef.current?.setCenter(newMarker.position);
      mapRef.current?.setZoom(15);
      setPoiSearch('');
    }
  };

  // Handle address autocomplete
  const handleAddressPlaceChanged = () => {
    const place = addressAutocompleteRef.current?.getPlace();
    if (place?.geometry?.location) {
      const newMarker: POIMarker = {
        id: `address-${Date.now()}`,
        position: {
          lat: place.geometry.location.lat(),
          lng: place.geometry.location.lng(),
        },
        name: place.formatted_address?.split(',')[0] || place.name || 'Direccion',
        type: 'address',
        range: searchRange,
      };
      setPoiMarkers(prev => [...prev, newMarker]);
      mapRef.current?.setCenter(newMarker.position);
      mapRef.current?.setZoom(16);
      setAddressSearch('');
    }
  };

  const tabs = [
    { id: 'poi' as const, icon: Search, label: 'POI' },
    { id: 'address' as const, icon: Navigation, label: 'Dirección' },
    { id: 'custom' as const, icon: MapPin, label: 'Coordenadas' },
    { id: 'kml' as const, icon: FileUp, label: 'KML' },
  ];

  return (
    <div className="relative w-full h-full flex">
      {/* Side Panel */}
      <div className={`${isDark ? 'bg-zinc-900 border-zinc-800' : 'bg-white border-gray-200'} border-r flex flex-col transition-all ${panelCollapsed ? 'w-10' : 'w-72'}`}>
        {/* Panel Header */}
        <div className={`flex items-center justify-between p-2 border-b ${isDark ? 'border-zinc-800' : 'border-gray-200'}`}>
          {!panelCollapsed && <span className={`text-xs font-medium ${isDark ? 'text-zinc-400' : 'text-gray-500'}`}>Filtros de Ubicación</span>}
          <button
            onClick={() => setPanelCollapsed(!panelCollapsed)}
            className={`p-1 ${isDark ? 'text-zinc-500 hover:text-white' : 'text-gray-400 hover:text-gray-900'} rounded`}
          >
            {panelCollapsed ? <ChevronRight className="h-4 w-4" /> : <ChevronDown className="h-4 w-4 rotate-90" />}
          </button>
        </div>

        {!panelCollapsed && (
          <>
            {/* Tabs */}
            <div className={`flex border-b ${isDark ? 'border-zinc-800' : 'border-gray-200'}`}>
              {tabs.map(({ id, icon: Icon, label }) => (
                <button
                  key={id}
                  onClick={() => setActiveMode(id)}
                  className={`flex-1 flex flex-col items-center gap-0.5 py-2 text-xs transition-colors ${
                    activeMode === id
                      ? 'text-purple-400 bg-purple-500/10 border-b-2 border-purple-500'
                      : isDark ? 'text-zinc-500 hover:text-zinc-300' : 'text-gray-400 hover:text-gray-700'
                  }`}
                >
                  <Icon className="h-4 w-4" />
                  <span>{label}</span>
                </button>
              ))}
            </div>

            {/* Search Form */}
            <div className={`p-3 space-y-3 border-b ${isDark ? 'border-zinc-800' : 'border-gray-200'}`}>
              {/* Range selector */}
              <div className="flex items-center gap-2">
                <label className={`text-xs ${isDark ? 'text-zinc-500' : 'text-gray-400'}`}>Radio:</label>
                <select
                  value={searchRange}
                  onChange={(e) => setSearchRange(parseInt(e.target.value))}
                  className={`flex-1 px-2 py-1.5 ${isDark ? 'bg-zinc-800 border-zinc-700 text-white' : 'bg-gray-100 border-gray-200 text-gray-900'} border rounded-lg text-xs`}
                >
                  <option value={100}>100m</option>
                  <option value={200}>200m</option>
                  <option value={300}>300m</option>
                  <option value={500}>500m</option>
                  <option value={1000}>1km</option>
                  <option value={2000}>2km</option>
                </select>
              </div>

              {activeMode === 'poi' && (
                <div className="space-y-2">
                  <Autocomplete
                    onLoad={(ac) => { poiAutocompleteRef.current = ac; }}
                    onPlaceChanged={handlePOIPlaceChanged}
                    options={{ componentRestrictions: { country: 'mx' }, fields: ['geometry', 'name', 'formatted_address'] }}
                  >
                    <input
                      type="text"
                      value={poiSearch}
                      onChange={(e) => setPoiSearch(e.target.value)}
                      onKeyDown={(e) => e.key === 'Enter' && handleSearchPOI()}
                      placeholder="Buscar: escuelas, oxxo, walmart..."
                      className={`w-full px-3 py-2 ${isDark ? 'bg-zinc-800 border-zinc-700 text-white placeholder:text-zinc-500' : 'bg-gray-100 border-gray-200 text-gray-900 placeholder:text-gray-400'} border rounded-lg text-sm focus:outline-none focus:ring-1 focus:ring-purple-500`}
                    />
                  </Autocomplete>
                  <button
                    onClick={handleSearchPOI}
                    disabled={isSearching || !poiSearch.trim()}
                    className="w-full px-3 py-2 bg-purple-600 hover:bg-purple-700 disabled:opacity-50 text-white rounded-lg text-sm font-medium transition-colors"
                  >
                    {isSearching ? 'Buscando...' : 'Buscar en área visible'}
                  </button>
                </div>
              )}

              {activeMode === 'address' && (
                <div className="space-y-2">
                  <Autocomplete
                    onLoad={(ac) => { addressAutocompleteRef.current = ac; }}
                    onPlaceChanged={handleAddressPlaceChanged}
                    options={{ componentRestrictions: { country: 'mx' }, fields: ['geometry', 'name', 'formatted_address'] }}
                  >
                    <input
                      type="text"
                      value={addressSearch}
                      onChange={(e) => setAddressSearch(e.target.value)}
                      onKeyDown={(e) => e.key === 'Enter' && handleSearchAddress()}
                      placeholder="Av. Reforma 222, CDMX..."
                      className={`w-full px-3 py-2 ${isDark ? 'bg-zinc-800 border-zinc-700 text-white placeholder:text-zinc-500' : 'bg-gray-100 border-gray-200 text-gray-900 placeholder:text-gray-400'} border rounded-lg text-sm focus:outline-none focus:ring-1 focus:ring-purple-500`}
                    />
                  </Autocomplete>
                  <button
                    onClick={handleSearchAddress}
                    disabled={!addressSearch.trim()}
                    className="w-full px-3 py-2 bg-violet-600 hover:bg-violet-700 disabled:opacity-50 text-white rounded-lg text-sm font-medium transition-colors"
                  >
                    Agregar dirección
                  </button>
                </div>
              )}

              {activeMode === 'custom' && (
                <div className="space-y-2">
                  <div className="grid grid-cols-2 gap-2">
                    <input
                      type="number"
                      value={customLat}
                      onChange={(e) => setCustomLat(e.target.value)}
                      placeholder="Latitud"
                      step="any"
                      className={`px-2 py-2 ${isDark ? 'bg-zinc-800 border-zinc-700 text-white placeholder:text-zinc-500' : 'bg-gray-100 border-gray-200 text-gray-900 placeholder:text-gray-400'} border rounded-lg text-sm`}
                    />
                    <input
                      type="number"
                      value={customLng}
                      onChange={(e) => setCustomLng(e.target.value)}
                      placeholder="Longitud"
                      step="any"
                      className={`px-2 py-2 ${isDark ? 'bg-zinc-800 border-zinc-700 text-white placeholder:text-zinc-500' : 'bg-gray-100 border-gray-200 text-gray-900 placeholder:text-gray-400'} border rounded-lg text-sm`}
                    />
                  </div>
                  <input
                    type="text"
                    value={customName}
                    onChange={(e) => setCustomName(e.target.value)}
                    placeholder="Nombre (opcional)"
                    className={`w-full px-2 py-2 ${isDark ? 'bg-zinc-800 border-zinc-700 text-white placeholder:text-zinc-500' : 'bg-gray-100 border-gray-200 text-gray-900 placeholder:text-gray-400'} border rounded-lg text-sm`}
                  />
                  <button
                    onClick={handleAddCustomPin}
                    disabled={!customLat || !customLng}
                    className="w-full px-3 py-2 bg-fuchsia-600 hover:bg-fuchsia-700 disabled:opacity-50 text-white rounded-lg text-sm font-medium transition-colors flex items-center justify-center gap-2"
                  >
                    <Plus className="h-4 w-4" />
                    Agregar pin
                  </button>
                </div>
              )}

              {activeMode === 'kml' && (
                <div className="space-y-2">
                  <p className={`text-xs ${isDark ? 'text-zinc-500' : 'text-gray-400'}`}>Sube un archivo KML con puntos de interés</p>
                  <input
                    type="file"
                    accept=".kml"
                    onChange={handleKMLUpload}
                    className={`w-full text-xs ${isDark ? 'text-zinc-400' : 'text-gray-500'} file:mr-2 file:py-2 file:px-3 file:rounded-lg file:border-0 file:text-sm file:font-medium file:bg-indigo-600 file:text-white hover:file:bg-indigo-700 file:cursor-pointer file:w-full`}
                  />
                </div>
              )}
            </div>

            {/* KML Polygons List */}
            {kmlPolygons.length > 0 && (
              <div className="flex-1 overflow-auto">
                <div className={`p-2 border-b ${isDark ? 'border-zinc-800' : 'border-gray-200'} flex items-center justify-between`}>
                  <span className={`text-xs ${isDark ? 'text-zinc-400' : 'text-gray-500'}`}>{kmlPolygons.length} polígono(s)</span>
                  <button onClick={() => setKmlPolygons([])} className="text-xs text-red-400 hover:text-red-300">Limpiar</button>
                </div>
                <div className={`divide-y ${isDark ? 'divide-zinc-800/50' : 'divide-gray-200'}`}>
                  {kmlPolygons.map(poly => (
                    <div key={poly.id} className={`flex items-center gap-2 p-2 ${isDark ? 'hover:bg-zinc-800/30' : 'hover:bg-gray-100'}`}>
                      <div className="w-3 h-3 rounded-sm flex-shrink-0 border-2" style={{ backgroundColor: '#818cf820', borderColor: '#818cf8' }} />
                      <div className="flex-1 min-w-0">
                        <p className={`text-xs ${isDark ? 'text-white' : 'text-gray-900'} truncate`}>{poly.name}</p>
                        <p className={`text-[10px] ${isDark ? 'text-zinc-500' : 'text-gray-400'}`}>{poly.paths.length} vértices</p>
                      </div>
                      <button
                        onClick={() => setKmlPolygons(prev => prev.filter(p => p.id !== poly.id))}
                        className={`p-1 ${isDark ? 'text-zinc-500' : 'text-gray-400'} hover:text-red-400`}
                      >
                        <X className="h-3 w-3" />
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Pins List */}
            {poiMarkers.length > 0 && (
              <div className="flex-1 overflow-auto">
                <div className={`p-2 border-b ${isDark ? 'border-zinc-800' : 'border-gray-200'} flex items-center justify-between`}>
                  <span className={`text-xs ${isDark ? 'text-zinc-400' : 'text-gray-500'}`}>{poiMarkers.length} pines</span>
                  <button onClick={handleClearAll} className="text-xs text-red-400 hover:text-red-300">
                    Limpiar todos
                  </button>
                </div>
                <div className={`divide-y ${isDark ? 'divide-zinc-800/50' : 'divide-gray-200'}`}>
                  {poiMarkers.map(marker => (
                    <div key={marker.id} className={`flex items-center gap-2 p-2 ${isDark ? 'hover:bg-zinc-800/30' : 'hover:bg-gray-100'}`}>
                      <div
                        className="w-3 h-3 rounded-full flex-shrink-0"
                        style={{ backgroundColor: getMarkerColor(marker.type) }}
                      />
                      <div className="flex-1 min-w-0">
                        <p className={`text-xs ${isDark ? 'text-white' : 'text-gray-900'} truncate`}>{marker.name}</p>
                        <p className={`text-[10px] ${isDark ? 'text-zinc-500' : 'text-gray-400'}`}>{marker.range}m</p>
                      </div>
                      <button
                        onClick={() => handleRemoveMarker(marker.id)}
                        className={`p-1 ${isDark ? 'text-zinc-500' : 'text-gray-400'} hover:text-red-400`}
                      >
                        <X className="h-3 w-3" />
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Capas ya guardadas del circuito (Vista Compartir). Se listan
                siempre que existan, haya o no pines nuevos en el mapa. */}
            {capasHabilitadas && capasGuardadas.length > 0 && (
              <div className={`border-t ${isDark ? 'border-zinc-800' : 'border-gray-200'} shrink-0`}>
                <div className="px-3 pt-2 pb-1 flex items-center gap-1.5">
                  <Layers className="h-3.5 w-3.5 text-sky-500" />
                  <span className={`text-xs font-medium ${isDark ? 'text-zinc-300' : 'text-gray-600'}`}>
                    Capas guardadas ({capasGuardadas.length})
                  </span>
                </div>
                <div className={`max-h-36 overflow-y-auto divide-y ${isDark ? 'divide-zinc-800/50' : 'divide-gray-200'}`}>
                  {capasGuardadas.map(capa => (
                    <div key={capa.id} className={`flex items-center gap-2 px-3 py-1.5 ${isDark ? 'hover:bg-zinc-800/30' : 'hover:bg-gray-100'}`}>
                      <div className="w-3 h-3 rounded-full flex-shrink-0" style={{ backgroundColor: colorCapa(capa) }} />
                      <div className="flex-1 min-w-0">
                        <p className={`text-xs ${isDark ? 'text-white' : 'text-gray-900'} truncate`}>{capa.nombre}</p>
                        <p className={`text-[10px] ${isDark ? 'text-zinc-500' : 'text-gray-400'}`}>
                          {MODO_LABEL[capa.modo]} · {resumenCapa(capa)}
                        </p>
                      </div>
                      {canGuardarCapa && (
                        capaBorrandoId === capa.id ? (
                          <Loader2 className={`h-3.5 w-3.5 animate-spin ${isDark ? 'text-zinc-500' : 'text-gray-400'}`} />
                        ) : (
                          <button
                            onClick={() => void handleEliminarCapaGuardada(capa)}
                            className={`p-1 ${isDark ? 'text-zinc-500' : 'text-gray-400'} hover:text-red-400`}
                            title="Eliminar capa de la Vista Compartir"
                          >
                            <Trash2 className="h-3 w-3" />
                          </button>
                        )
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Action Buttons */}
            {(poiMarkers.length > 0 || kmlPolygons.length > 0) && onFilterByPOI && (
              <div className={`p-3 border-t ${isDark ? 'border-zinc-800' : 'border-gray-200'} space-y-2`}>
                {/* Guardar como capa: se dispara junto con "Conservar" (ver guardarCapaActual). */}
                {puedeGuardarCapa && (
                  <div className={`rounded-lg border p-2 space-y-1.5 ${isDark ? 'border-sky-500/30 bg-sky-500/5' : 'border-sky-200 bg-sky-50'}`}>
                    <label className={`flex items-center gap-2 text-xs cursor-pointer ${isDark ? 'text-zinc-300' : 'text-gray-700'}`}>
                      <input
                        type="checkbox"
                        checked={guardarComoCapa}
                        onChange={(e) => setGuardarComoCapa(e.target.checked)}
                        className="h-3.5 w-3.5 accent-sky-500"
                      />
                      <Layers className="h-3.5 w-3.5 text-sky-500" />
                      Guardar como capa en Vista Compartir
                    </label>
                    {guardarComoCapa && (
                      <>
                        <input
                          type="text"
                          value={nombreCapa}
                          onChange={(e) => setNombreCapa(e.target.value)}
                          placeholder="Nombre de la capa (opcional)"
                          maxLength={255}
                          className={`w-full px-2 py-1.5 ${isDark ? 'bg-zinc-800 border-zinc-700 text-white placeholder:text-zinc-500' : 'bg-white border-gray-200 text-gray-900 placeholder:text-gray-400'} border rounded-lg text-xs focus:outline-none focus:ring-1 focus:ring-sky-500`}
                        />
                        <label className={`flex items-center gap-2 text-[11px] cursor-pointer ${isDark ? 'text-zinc-400' : 'text-gray-500'}`}>
                          <input
                            type="checkbox"
                            checked={capaVisibleCliente}
                            onChange={(e) => setCapaVisibleCliente(e.target.checked)}
                            className="h-3 w-3 accent-sky-500"
                          />
                          Visible para el cliente en el link público
                        </label>
                      </>
                    )}
                    {capaEstado === 'guardando' && (
                      <p className={`text-[11px] ${isDark ? 'text-zinc-400' : 'text-gray-500'}`}>Guardando capa...</p>
                    )}
                    {capaEstado === 'ok' && (
                      <p className="text-[11px] text-green-500 font-medium">Capa guardada</p>
                    )}
                    {capaEstado === 'error' && (
                      <p className="text-[11px] text-red-400">{capaError}</p>
                    )}
                  </div>
                )}
                <button
                  onClick={handleConservarConPOIs}
                  disabled={inRangeSet.size === 0}
                  className="w-full flex items-center justify-center gap-2 px-3 py-2 bg-purple-600/80 hover:bg-purple-600 disabled:opacity-50 text-white rounded-lg text-sm font-medium"
                >
                  <Check className="h-4 w-4" />
                  Conservar con POIs ({inRangeSet.size})
                </button>
                <button
                  onClick={handleConservarSinPOIs}
                  disabled={outOfRangeSet.size === 0}
                  className={`w-full flex items-center justify-center gap-2 px-3 py-2 ${isDark ? 'bg-zinc-700 hover:bg-zinc-600' : 'bg-gray-200 hover:bg-gray-300'} disabled:opacity-50 ${isDark ? 'text-white' : 'text-gray-900'} rounded-lg text-sm font-medium`}
                >
                  <Ban className="h-4 w-4" />
                  Conservar sin POIs ({outOfRangeSet.size})
                </button>
              </div>
            )}

            {/* Stats */}
            <div className={`p-3 border-t ${isDark ? 'border-zinc-800' : 'border-gray-200'} text-xs ${isDark ? 'text-zinc-500' : 'text-gray-400'}`}>
              <div className="flex items-center justify-between">
                <span>Total inventarios:</span>
                <span className="text-purple-400 font-medium">{inventarios.length}</span>
              </div>
              {(poiMarkers.length > 0 || kmlPolygons.length > 0) && (
                <>
                  <div className="flex items-center justify-between mt-1">
                    <span>En rango/polígono:</span>
                    <span className="text-purple-400 font-medium">{inRangeSet.size}</span>
                  </div>
                  <div className="flex items-center justify-between mt-1">
                    <span>Fuera:</span>
                    <span className={`${isDark ? 'text-zinc-400' : 'text-gray-500'} font-medium`}>{outOfRangeSet.size}</span>
                  </div>
                </>
              )}
            </div>
          </>
        )}
      </div>

      {/* Map Area */}
      <div className="flex-1 relative">
        {/* Center button */}
        <button
          onClick={handleCenterOnInventory}
          className={`absolute top-3 right-3 z-10 p-2 ${isDark ? 'bg-zinc-800/90 hover:bg-zinc-700 border-zinc-700 text-zinc-400 hover:text-white' : 'bg-white/90 hover:bg-gray-100 border-gray-200 text-gray-500 hover:text-gray-900'} border rounded-lg transition-colors`}
          title="Centrar en inventarios"
        >
          <LocateFixed className="h-5 w-5" />
        </button>

        {/* Color Legend */}
        <div className={`absolute bottom-4 right-3 z-10 ${isDark ? 'bg-zinc-900/95 border-zinc-700' : 'bg-white/95 border-gray-200'} border rounded-lg p-3 text-xs max-w-[220px]`}>
          <div className={`${isDark ? 'text-zinc-300' : 'text-gray-700'} font-semibold mb-2 flex items-center gap-1.5`}>
            <MapPin className="h-3.5 w-3.5 text-purple-400" />
            Leyenda del Mapa
          </div>

          {/* Tipo de cara - solo mostrar cuando NO hay POIs activos */}
          {poiMarkers.length === 0 && (
            <div className="space-y-1.5 mb-2">
              <div className={`${isDark ? 'text-zinc-500' : 'text-gray-400'} text-[10px] uppercase tracking-wide`}>Dirección del tráfico</div>
              <div className="flex items-center gap-2">
                <div className="w-3 h-3 rounded-full bg-blue-500 ring-1 ring-blue-400/30" />
                <span className={isDark ? 'text-zinc-300' : 'text-gray-700'}>Flujo</span>
              </div>
              <div className="flex items-center gap-2">
                <div className="w-3 h-3 rounded-full bg-cyan-500 ring-1 ring-cyan-400/30" />
                <span className={isDark ? 'text-zinc-300' : 'text-gray-700'}>Contraflujo</span>
              </div>
              <div className="flex items-center gap-2">
                <div className="w-3 h-3 rounded-full bg-purple-500 ring-1 ring-purple-400/30" />
                <div>
                  <span className={isDark ? 'text-zinc-300' : 'text-gray-700'}>Completo</span>
                  <span className={`${isDark ? 'text-zinc-500' : 'text-gray-400'} text-[10px] ml-1`}>(F+C)</span>
                </div>
              </div>
            </div>
          )}

          {/* POI mode legend */}
          {poiMarkers.length > 0 && (
            <div className="space-y-1.5 mb-2">
              <div className={`${isDark ? 'text-zinc-500' : 'text-gray-400'} text-[10px] uppercase tracking-wide`}>Proximidad a POIs</div>
              <div className="flex items-center gap-2">
                <div className="w-3 h-3 rounded-full bg-purple-500 ring-1 ring-purple-400/30" />
                <div>
                  <span className={isDark ? 'text-zinc-300' : 'text-gray-700'}>En rango</span>
                  <span className={`${isDark ? 'text-zinc-500' : 'text-gray-400'} text-[10px] ml-1`}>({inRangeSet.size})</span>
                </div>
              </div>
              <div className="flex items-center gap-2">
                <div className="w-3 h-3 rounded-full bg-gray-500 ring-1 ring-gray-400/30" />
                <div>
                  <span className={isDark ? 'text-zinc-300' : 'text-gray-700'}>Fuera de rango</span>
                  <span className={`${isDark ? 'text-zinc-500' : 'text-gray-400'} text-[10px] ml-1`}>({outOfRangeSet.size})</span>
                </div>
              </div>
            </div>
          )}

          {/* Estado de selección */}
          <div className={`border-t ${isDark ? 'border-zinc-700/70' : 'border-gray-200'} pt-2 space-y-1.5`}>
            <div className={`${isDark ? 'text-zinc-500' : 'text-gray-400'} text-[10px] uppercase tracking-wide`}>Estado</div>
            <div className="flex items-center gap-2">
              <div className="w-3 h-3 rounded-full bg-yellow-400 ring-2 ring-yellow-300/50" />
              <div>
                <span className={isDark ? 'text-zinc-300' : 'text-gray-700'}>Seleccionado</span>
                <span className={`${isDark ? 'text-zinc-500' : 'text-gray-400'} text-[10px] ml-1`}>({selectedInventory.size})</span>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <div className="w-3 h-3 rounded-full bg-green-500 ring-1 ring-green-400/30" />
              <div>
                <span className={isDark ? 'text-zinc-300' : 'text-gray-700'}>Ya reservado</span>
                <span className={`${isDark ? 'text-zinc-500' : 'text-gray-400'} text-[10px] ml-1`}>(otra cara)</span>
              </div>
            </div>
          </div>
        </div>

        <GoogleMap
          mapContainerStyle={{ width: '100%', height: '100%' }}
          center={mapCenter}
          zoom={13}
          options={{
            styles: isDark ? DARK_MAP_STYLES : [],
            disableDefaultUI: true,
            zoomControl: true,
            zoomControlOptions: { position: google.maps.ControlPosition.RIGHT_CENTER },
          }}
          onLoad={handleMapLoad}
          onIdle={() => {
            if (mapRef.current) {
              setMapBounds(mapRef.current.getBounds() ?? null);
              setMapZoom(mapRef.current.getZoom() ?? 0);
            }
          }}
        >
          {/* Zona del circuito (definida al capturarlo) */}
          {(pinesZona || []).map((p, i) => (
            <Circle
              key={`zona-${i}`}
              center={{ lat: p.lat, lng: p.lng }}
              radius={p.range}
              options={{ strokeColor: '#a855f7', strokeOpacity: 0.9, strokeWeight: 2, fillColor: '#a855f7', fillOpacity: 0.08, clickable: false, zIndex: 1 }}
            />
          ))}

          {/* KML Polygons */}
          {kmlPolygons.map(poly => (
            <Polygon
              key={poly.id}
              paths={poly.paths}
              options={{
                strokeColor: '#818cf8',
                strokeOpacity: 0.9,
                strokeWeight: 2,
                fillColor: '#818cf8',
                fillOpacity: 0.2,
              }}
            />
          ))}

          {/* POI Markers & Circles */}
          {poiMarkers.map(marker => (
            <React.Fragment key={marker.id}>
              <Circle
                center={marker.position}
                radius={marker.range}
                options={{
                  strokeColor: getMarkerColor(marker.type),
                  strokeOpacity: 0.7,
                  strokeWeight: 2,
                  fillColor: getMarkerColor(marker.type),
                  fillOpacity: 0.15,
                }}
              />
              <Marker
                position={marker.position}
                onClick={() => setSelectedMarker(marker)}
                icon={{
                  path: 'M12,2C8.13,2 5,5.13 5,9c0,5.25 7,13 7,13s7-7.75 7-13C19,5.13 15.87,2 12,2z',
                  fillColor: getMarkerColor(marker.type),
                  fillOpacity: 1,
                  strokeColor: '#ffffff',
                  strokeWeight: 2,
                  scale: 1.3,
                  anchor: new google.maps.Point(12, 24),
                }}
              />
            </React.Fragment>
          ))}

          {/* Inventory Markers */}
          {mapZoom < MIN_ZOOM_FOR_PINS ? (
            <div />
          ) : visibleInventarios
            .map(inv => (
            inv.latitud && inv.longitud && (
              <Marker
                key={inv.espacio_id ? `${inv.id}_${inv.espacio_id}` : inv.id}
                position={{ lat: inv.latitud, lng: inv.longitud }}
                onClick={() => {
                  onToggleSelection(inv.id);
                  setSelectedInvInfo(inv);
                }}
                icon={{
                  path: google.maps.SymbolPath.CIRCLE,
                  scale: selectedInventory.has(inv.id) ? 10 : 7,
                  fillColor: getInventoryColor(inv),
                  fillOpacity: 0.9,
                  strokeColor: selectedInventory.has(inv.id) ? '#fef08a' : '#fff',
                  strokeWeight: selectedInventory.has(inv.id) ? 3 : 1.5,
                }}
              />
            )
          ))}

          {/* POI Info Window */}
          {selectedMarker && (
            <InfoWindow
              position={selectedMarker.position}
              onCloseClick={() => setSelectedMarker(null)}
            >
              <div className="p-1 min-w-[180px]">
                <h3 className="font-semibold text-sm mb-1 text-gray-800">{selectedMarker.name}</h3>
                <p className="text-xs text-gray-500 mb-2">{selectedMarker.range}m de radio</p>
                <button
                  onClick={() => handleRemoveMarker(selectedMarker.id)}
                  className="flex items-center gap-1 px-2 py-1 bg-red-100 text-red-700 rounded text-xs hover:bg-red-200 w-full justify-center"
                >
                  <Trash2 className="h-3 w-3" />
                  Eliminar
                </button>
              </div>
            </InfoWindow>
          )}

          {/* Inventory Info Window */}
          {selectedInvInfo && !selectedMarker && (
            <InfoWindow
              position={{ lat: selectedInvInfo.latitud, lng: selectedInvInfo.longitud }}
              onCloseClick={() => setSelectedInvInfo(null)}
            >
              <div className="p-1 min-w-[200px]">
                <h3 className="font-semibold text-xs mb-1 text-gray-800 font-mono">
                  {selectedInvInfo.codigo_unico}
                </h3>
                <p className="text-xs text-gray-600 mb-0.5">
                  {selectedInvInfo.tipo_de_cara} · {selectedInvInfo.plaza}
                </p>
                <p className="text-xs text-gray-500">
                  {selectedInvInfo.ubicacion}
                </p>
              </div>
            </InfoWindow>
          )}
        </GoogleMap>
      </div>
    </div>
  );
}
