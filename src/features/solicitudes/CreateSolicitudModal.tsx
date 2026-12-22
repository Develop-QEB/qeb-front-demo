import React, { useState, useMemo, useEffect, useRef, useEffectEvent } from 'react';
import { useModalTracker } from '../../hooks/useModalTracker';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import {
  X, Search, Plus, Trash2, Upload, ChevronDown, ChevronRight, Check, Users, Building2,
  Package, Calendar, FileText, MapPin, Layers, Hash, RefreshCw, AlertTriangle, Pencil, Funnel
} from 'lucide-react';
import { solicitudesService, UserOption } from '../../services/solicitudes.service';
import { clientesService } from '../../services/clientes.service';
import { formatCurrency } from '../../lib/utils';
import { esArticuloUDC, UDC_FORMATO, articuloUDCPantallas, udcFichaDe, udcFichaImg } from '../../lib/udc';
import { ArticuloManualInput } from '../../components/ArticuloManualInput';
import { modoTarifaDe, importeConDescuento, disponiblesDeCircuito, type ModoTarifa, type PiezaLibre } from '../../services/tarifaInventario.service';
import { SeleccionInventarioCircuito, type ModoSeleccion } from '../../components/SeleccionInventarioCircuito';
import { componerBf, componerArticulo, parsearArticulo, articuloDesdeCodigo, mostrarOperacion } from '../../lib/articuloManual';
import type { OrdenCircuito } from '../../lib/solicitudPrefill';
import { useQeboohStore } from '../../store/qeboohStore';
import { useChatStore } from '../../store/chatStore';
import type { SapDatabase } from '../../store/environmentStore';
import { useSocketEquipos } from '../../hooks/useSocket';
import { useAuthStore } from '../../store/authStore';
import { getPermissions } from '../../lib/permissions';
import { useThemeStore } from '../../store/themeStore';
import { useFormPersist } from '../../hooks/useFormPersist';
import { uploadsService } from '../../services/uploads.service';
import { parseCircuitoDigital, type CircuitoInfo } from '../../lib/circuitos';
import { CircuitCheckbox } from '../../components/ui/CircuitCheckbox';
import { DeleteCircuitoConfirmModal } from '../../components/DeleteCircuitoConfirmModal';
import { BULK_DELETE_ENABLED, AUTORIZACIONES_DIRECCION_ENABLED, PERIODOS_LIBRES } from '../../config/featureFlags';
import { NotasDireccionBitacora } from '../notificaciones/NotasDireccionBitacora';
import { NuevaNotaDireccionModal } from '../notificaciones/NuevaNotaDireccionModal';
import { notasDireccionService } from '../../services/notasDireccion.service';
import { esArticuloGranFormato } from '../../lib/periodos';
import { TimeInput } from '../../components/ui/TimeInput';
import { disponibilidadService, type DisponiblesPreviewInput } from '../../services/disponibilidad.service';
import { ZonaCircuitoEditor } from '../circuitos/ZonaCircuitoEditor';
import { esZonaMapa, zonaIncompleta, zonaParaGuardar } from '../circuitos/zonaMapa';

// Formato auto-detection from article name
const CODE_FORMATO_MAP: Record<string, string> = {
  pb: 'PARABUS', cl: 'COLUMNA', bol: 'BOLERO', kco: 'Kiosco',
};
const CODE_PLAZA_MAP_SOL: Record<string, { estado: string; ciudades: string[] }> = {
  mx:  { estado: 'Ciudad de México / AM', ciudades: [] },
  mty: { estado: 'Nuevo León', ciudades: ['Monterrey', 'Guadalupe', 'San Nicolás de los Garza', 'Santa Catarina'] },
  gd:  { estado: 'Jalisco', ciudades: ['Guadalajara', 'Zapopan', 'Tlaquepaque'] },
  gdl: { estado: 'Jalisco', ciudades: ['Guadalajara', 'Zapopan', 'Tlaquepaque'] },
  ver: { estado: 'Veracruz', ciudades: ['Veracruz', 'Alvarado', 'Boca del Río'] },
  pv:  { estado: 'Jalisco', ciudades: ['Puerto Vallarta'] },
  tl:  { estado: 'Estado de México', ciudades: ['Toluca'] },
  nauc: { estado: 'Estado de México', ciudades: ['NAUCALPAN'] },
  em:  { estado: 'Estado de México', ciudades: [] },
  mr:  { estado: 'Yucatán', ciudades: ['Mérida'] },
  mer: { estado: 'Yucatán', ciudades: ['Mérida'] },
};

const CODE_TO_PLAZA_DISPLAY: Record<string, string> = {
  mx: 'Ciudad de México / AM', mty: 'Monterrey',
  gd: 'Guadalajara', gdl: 'Guadalajara',
  ver: 'Veracruz', pv: 'Puerto Vallarta', tl: 'Toluca',
  mr: 'Mérida', mer: 'Mérida',
};

// Quita acentos para comparar plazas/ciudades sin que falle por "MÉRIDA" vs "MERIDA",
// "LEÓN" vs "LEON", etc. (las plazas en `inventarios.plaza` traen acentos pero los
// nombres en ItemName de SAP suelen venir sin acentos, y viceversa).
const stripAccents = (s: string): string =>
  s.normalize('NFD').replace(/[̀-ͯ]/g, '');
const getPlazaFromArticle = (articulo: string, fallback?: string): string => {
  const segs = (articulo || '').toLowerCase().split('-');
  for (const seg of segs) { if (CODE_TO_PLAZA_DISPLAY[seg]) return CODE_TO_PLAZA_DISPLAY[seg]; }
  return fallback || articulo || '-';
};

const getFormatoFromArticulo = (itemName: string, itemCode?: string): string => {
  if (!itemName) return '';
  const name = itemName.toUpperCase();

  // Bajo Puente - el backend solo tiene 'BAJO PUENTE' como mueble.
  // Los sub-tipos (Gran Terraza, Colorines, etc.) se distinguen por ciudad/ubicación, no por mueble.
  if (name.includes('BAJO PUENTE') || name.includes('TUNEL')) return 'BAJO PUENTE';

  // MI MACRO - detectar sub-tipo y mapear a los muebles válidos del backend
  // (los formatos del dropdown vienen de inventarios.mueble distintos)
  if (name.includes('MI MACRO')) {
    const codeUp = (itemCode || '').toUpperCase();
    // Vidrio
    if (name.includes('VIDRIO INTERIOR') || codeUp.endsWith('-VI')) return 'VIDRIO INTERIOR';
    if (name.includes('VIDRIO EXTERIOR') || codeUp.endsWith('-VE')) return 'VIDRIOS EXTERIOR';
    // Parabus con Mupi (chequear ANTES de PARABUS/MUPI solos)
    if (codeUp.endsWith('-PBMUP') || (name.includes('PARABUS') && name.includes('MUPI'))) return 'PARABUS CON MUPI';
    if (name.includes('MUPI') || codeUp.endsWith('-MP')) return 'MUPIS';
    if (name.includes('PARABUS') || codeUp.endsWith('-PB')) return 'PARABUS';
    // Modulos
    if (name.includes('MODULO A') || codeUp.endsWith('-MA')) return 'MODULO TIPO A';
    if (name.includes('MODULO B') || codeUp.endsWith('-MB')) return 'MODULO TIPO B';
    if (name.includes('MODULO C') || codeUp.endsWith('-MC')) return 'MODULO TIPO C';
    if (name.includes('MODULO D') || codeUp.endsWith('-MD')) return 'MODULO TIPO D';
  }

  // Puente Peatonal (antes de checks genéricos)
  if (name.includes('PUENTE PEATONAL')) return 'PUENTE PEATONAL';

  // Kiosco (SAP usa "KIOSKO" con K). Backend mueble = 'KIOSCO' en mayúsculas.
  if (name.includes('KIOSCO') || name.includes('KIOSKO')) return 'KIOSCO';

  // Formatos estándar — todos en MAYÚSCULAS para coincidir con muebles del backend
  if (name.includes('PARABUS') && name.includes('MUPI')) return 'PARABUS CON MUPI';
  if (name.includes('MUPI')) return 'MUPIS';
  if (name.includes('PARABUS')) return 'PARABUS';
  if (name.includes('VIDRIO INTERIOR')) return 'VIDRIO INTERIOR';
  if (name.includes('VIDRIO EXTERIOR')) return 'VIDRIOS EXTERIOR';
  if (name.includes('COLUMNA')) return 'COLUMNA';
  if (name.includes('BOLERO')) return 'BOLERO';
  if (name.includes('UNIPOLAR')) return 'UNIPOLAR';
  if (name.includes('MULTISERVICIO')) return 'MULTISERVICIO';
  if (itemCode) {
    for (const seg of itemCode.toLowerCase().split('-')) {
      if (CODE_FORMATO_MAP[seg]) return CODE_FORMATO_MAP[seg];
    }
  }
  return '';
};

// Mapeo formato → tipo de periodo requerido
// CATORCENAL: PB y Columna, Digital PB y Columna
// MENSUAL: Kioscos, Boleros, Mi Macro, Puentes Peatonales, Carteleras Digitales/Unipolares, Bajo Puentes
// Formatos mensuales (lista fija). Incluye los muebles del backend de Mi Macro
// (VIDRIO INTERIOR, MUPIS, MODULO TIPO X, etc.) que retorna getFormatoFromArticulo.
const FORMATOS_MENSUALES = [
  'Kiosco',
  'KIOSCO',
  'BOLERO',
  'MI MACRO',
  // Muebles backend de Mi Macro
  'VIDRIO INTERIOR',
  'VIDRIOS EXTERIOR',
  'MUPIS',
  'PARABUS',
  'PARABUS CON MUPI',
  'MODULO TIPO A',
  'MODULO TIPO B',
  'MODULO TIPO C',
  'MODULO TIPO D',
  // Legacy labels (compatibilidad con caras viejas)
  'MI MACRO Vidrio Int',
  'MI MACRO Vidrio Ext',
  'MI MACRO MUPI Int',
  'MI MACRO Parabus',
  'MI MACRO Modulos',
  'Puente Peatonal',
  'PUENTE PEATONAL',
  'Bajo Puente',
  'BAJO PUENTE',
  'Bajo Puente Gran Terraza',
  'Bajo Puente Circuito Geografos',
  'Bajo Puente Circuito del Parque',
  'Bajo Puente Fuentes',
  'Bajo Puente Colorines Bloque 1',
  'Bajo Puente Colorines Bloque 2',
  'Bajo Puente Colorines Bloque 3',
  'Bajo Puente Colorines Bloque 4',
  'Cartelera Digital',
  'Unipolar',
  'UNIPOLAR',
];

const FORMATOS_MENSUALES_SET = new Set(FORMATOS_MENSUALES);

const getRequiredPeriodoForFormato = (formato: string): 'catorcena' | 'mensual' => {
  if (FORMATOS_MENSUALES_SET.has(formato)) return 'mensual';
  return 'catorcena';
};

const isEspecialArticle = (itemCode: string): boolean => {
  const code = itemCode.toUpperCase();
  return code.startsWith('ESP') || code.startsWith('ES-');
};
// CF-#### (CF + dígitos, ej. CF-0017 "Mantenimiento Extraordinario"): artículo de
// SERVICIO cobrado — NO bonificación contraflujo. Se maneja como IM: sin inventario.
const isServicioCFArticle = (itemCode?: string | null): boolean => {
  return /^CF-?\d/i.test((itemCode || '').trim());
};
// BF/CF de bonificación "real" (excluye los CF-#### de servicio)
const isBfCfArticle = (itemCode?: string | null): boolean => {
  const code = (itemCode || '').toUpperCase();
  return (code.startsWith('BF') || code.startsWith('CF')) && !isServicioCFArticle(code);
};
const isNoInventoryArticle = (itemCode: string): boolean => {
  return itemCode.toUpperCase().startsWith('IM') || isEspecialArticle(itemCode) || isServicioCFArticle(itemCode);
};

// "Gestion QTO" — artículos para Querétaro/Celaya (sufijo `-QR`).
// Reservar es OPCIONAL — pase a ventas funciona con o sin reservas.
// La UI de reservar sigue activa (a diferencia de IM/ESP).
const isQuretaroArticle = (itemCode: string): boolean => {
  return (itemCode || '').toUpperCase().endsWith('-QR');
};

// getRequiredPeriodoForArticulo se importa de lib/periodos (fuente única de verdad)

// Tipo auto-detection from article name (Tradicional or Digital)
const getTipoFromName = (itemName: string, itemCode?: string): 'Tradicional' | 'Digital' => {
  // "Digital" se detecta por CÓDIGO (contiene DIG), igual que el gate de
  // allowedDigitalArticles. El NOMBRE a veces NO lo trae (ej. RT-ES-DIG-EM =
  // "RENTA DE ESPACIOS UNIPOLARES EDOMEX"), por eso revisamos el código primero.
  if ((itemCode || '').toUpperCase().includes('DIG')) return 'Digital';
  if (!itemName) return 'Tradicional';
  const name = itemName.toUpperCase();
  if (name.includes('DIGITAL') || name.includes('DIG')) return 'Digital';
  return 'Tradicional';
};

// Multi-city auto-fill rules for specific article patterns
// Order matters: more specific patterns BEFORE generic ones (e.g. PUERTO VALLARTA before GD)
// All estado/ciudad values MUST match DB inventarios exactly (with accents, municipios in UPPERCASE)
const MULTI_CITY_RULES: { pattern: RegExp; estado: string; ciudades: string[] }[] = [
  { pattern: /\bPUERTO VALLARTA\b|\bPV\b/, estado: 'Jalisco', ciudades: ['PUERTO VALLARTA'] },
  { pattern: /\bGD\b|\bGUADALAJARA\b|\bGDL\b/, estado: 'Jalisco', ciudades: ['GUADALAJARA', 'ZAPOPAN', 'SAN PEDRO TLAQUEPAQUE'] },
  { pattern: /\bMTY\b|\bMONTERREY\b/, estado: 'Nuevo León', ciudades: ['MONTERREY', 'GUADALUPE', 'SAN NICOLÁS DE LOS GARZA', 'SANTA CATARINA'] },
  { pattern: /\bBOCA DEL RIO\b/, estado: 'Veracruz', ciudades: ['BOCA DEL RIO'] },
  { pattern: /\bVERACRUZ\b|\bVER\b/, estado: 'Veracruz', ciudades: ['VERACRUZ', 'ALVARADO', 'BOCA DEL RIO'] },
  { pattern: /\bCHOLULA\b/, estado: 'Puebla', ciudades: ['SAN ANDRES CHOLULA', 'SAN PEDRO CHOLULA'] },
  { pattern: /\bPUEBLA\b|\bPB\b/, estado: 'Puebla', ciudades: ['PUEBLA', 'SAN ANDRES CHOLULA', 'SAN PEDRO CHOLULA'] },
  { pattern: /\bMERIDA\b|\bMR\b/, estado: 'Yucatán', ciudades: ['MÉRIDA'] },
  { pattern: /\bLEON\b|\bLEN\b/, estado: 'Guanajuato', ciudades: ['LEÓN'] },
  { pattern: /\bSALAMANCA\b/, estado: 'Guanajuato', ciudades: ['SALAMANCA'] },
  { pattern: /\bCELAYA\b/, estado: 'Guanajuato', ciudades: ['CELAYA'] },
  { pattern: /\bIRAPUATO\b/, estado: 'Guanajuato', ciudades: ['IRAPUATO'] },
  { pattern: /\bGUANAJUATO\b|\bGTO\b/, estado: 'Guanajuato', ciudades: [] },
  { pattern: /\bOAXACA\b|\bOAX\b/, estado: 'Oaxaca de Juárez', ciudades: ['OAXACA DE JUÁREZ'] },
  { pattern: /\bAGS\b|\bAGUASCALIENTES\b/, estado: 'Aguascalientes', ciudades: ['AGUASCALIENTES'] },
  { pattern: /\bCULIACAN\b/, estado: 'Sinaloa', ciudades: ['CULIACÁN'] },
  { pattern: /\bMAZATLAN\b|\bMZ\b/, estado: 'Sinaloa', ciudades: ['MAZATLÁN'] },
  { pattern: /\bSLP\b|\bSAN LUIS POTOSI\b/, estado: 'San Luis Potosí', ciudades: ['SAN LUIS POTOSÍ'] },
  { pattern: /\bTIJUANA\b|\bTJ\b/, estado: 'Baja California', ciudades: ['TIJUANA'] },
  { pattern: /\bACAPULCO\b|\bAC\b/, estado: 'Guerrero', ciudades: ['ACAPULCO DE JUÁREZ'] },
  { pattern: /\bPACHUCA\b|\bPH\b/, estado: 'Hidalgo', ciudades: ['PACHUCA DE SOTO'] },
  { pattern: /\bTOLUCA\b|\bTL\b/, estado: 'Estado de México', ciudades: ['TOLUCA', 'METEPEC', 'LERMA', 'SAN MATEO ATENCO'] },
  { pattern: /\bCUERNAVACA\b|\bCV\b/, estado: 'Morelos', ciudades: ['CUERNAVACA'] },
  { pattern: /\bTAMPICO\b|\bTM\b/, estado: 'Tamaulipas', ciudades: ['TAMPICO'] },
  { pattern: /\bTORREON\b|\bTR\b/, estado: 'Coahuila', ciudades: ['TORREON'] },
  { pattern: /\bQUERETARO\b|\bQR\b/, estado: 'Querétaro', ciudades: ['QUERÉTARO'] },
  { pattern: /\bTUXTLA\b|\bTG\b/, estado: 'Chiapas', ciudades: ['TUXTLA GUTIERREZ'] },
  { pattern: /\bTABASCO\b|\bVILLAHERMOSA\b|\bTB\b/, estado: 'Tabasco', ciudades: ['VILLAHERMOSA'] },
  { pattern: /\bMORELIA\b/, estado: 'Michoacán', ciudades: ['MORELIA'] },
  { pattern: /\bCANCUN\b/, estado: 'Quintana Roo', ciudades: ['BENITO JUÁREZ'] },
  { pattern: /\bCDMX\b|\bCIUDAD DE MEXICO\b|\bDF\b|\bMEXICO\b(?!\s*(Y\s*AM|WI-?FI))|\bMX\b/, estado: 'Ciudad de México / AM', ciudades: [] },
  { pattern: /\bNAUC\w*|\bNAUCALPAN\b/, estado: 'Estado de México', ciudades: ['NAUCALPAN'] },
  { pattern: /\bEM\b/, estado: 'Estado de México', ciudades: [] },
];

// Extract city from article name and return estado/ciudades
const getCiudadEstadoFromArticulo = (itemName: string, itemCode?: string): { estado: string; ciudades: string[] } | null => {
  if (!itemName) return null;
  // Sin acentos: las reglas regex usan "MERIDA"/"LEON"/etc. sin tilde, pero los
  // ItemName de SAP pueden traer "MÉRIDA"/"LEÓN". Normalizamos para que matcheen.
  const name = stripAccents(itemName.toUpperCase());

  // Check multi-city rules (order matters)
  for (const rule of MULTI_CITY_RULES) {
    if (rule.pattern.test(name)) {
      return { estado: rule.estado, ciudades: rule.ciudades };
    }
  }
  if (itemCode) {
    for (const seg of itemCode.toLowerCase().split('-')) {
      if (CODE_PLAZA_MAP_SOL[seg]) return CODE_PLAZA_MAP_SOL[seg];
    }
  }
  return null;
};

const MESES = [
  'Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio',
  'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'
];

// "Ciudad de México / AM" es un super-estado virtual que combina CDMX + Estado de México
const CDMX_AM_LABEL = 'Ciudad de México / AM';
const CDMX_AM_STATES = ['Ciudad de México', 'Estado de México'];
const CDMX_AM_EDO_MEX_CITIES = ['ATIZAPÁN', 'CUAUTITLÁN IZCALLI', 'ECATEPEC', 'HUIXQUILUCAN', 'NAUCALPAN', 'TLALNEPANTLA', 'TULTITLÁN'];
const resolveEstados = (estado: string): string[] => estado === CDMX_AM_LABEL ? CDMX_AM_STATES : [estado];

const API_URL = import.meta.env.VITE_API_URL || 'http://localhost:3000/api';
const STATIC_URL = API_URL.replace(/\/api$/, '');

const getFilePreviewUrl = (url: string | null): string | null => {
  if (!url) return null;
  if (url.startsWith('blob:')) return url;
  if (url.startsWith('http://') || url.startsWith('https://') || url.startsWith('data:')) return url;
  if (url.startsWith('/uploads')) return `${STATIC_URL}${url}`;
  return url;
};

interface SAPCuicItem {
  id: number;  // cliente.id en BD QEB — único por cliente (vs CUIC y card_code que pueden repetirse cuando 1 cliente legal tiene varias marcas)
  CUIC: number;
  T0_U_RazonSocial: string;
  T0_U_Cliente: string;
  T1_U_UnidadNegocio: string;
  T0_U_Agencia: string;
  ASESOR_U_IDAsesor: string;
  ASESOR_U_Asesor: string;
  T1_U_IDMarca: number;
  T2_U_Marca: string;
  T2_U_IDProducto: number;
  T2_U_Producto: string;
  T2_U_IDCategoria: number;
  T2_U_Categoria: string;
  ACA_U_SAPCode: string;
  ASESOR_U_SAPCode_Original?: number;
  sap_database?: string | null;
}

interface SAPArticulo {
  ItemCode: string;
  ItemName: string;
  ItemPrices?: { PriceList: number; Price: number }[];
}

interface CaraEntry {
  id: string;
  // ID real en solicitudCaras (BD). Presente solo si la cara ya existe en BD
  // (modo edición). Undefined para caras agregadas localmente que aún no se
  // guardan. Sin esto, el back no puede distinguir cuál cara es cuál en el
  // guardado y termina borrando/recreando todo (bug reportado por Jos con la
  // solicitud 81311 el 2026-07-29).
  _dbId?: number;
  articulo: SAPArticulo;
  estado: string;
  ciudades: string[];
  plaza?: string; // display-only (derived from plaza selection); backend still uses estado+ciudades
  circuito?: CircuitoInfo; // marcado si la operación es un circuito digital (RT-DIG-NN-XX)
  circuitoTotal?: number; // total de inventarios del circuito (para fijar caras)
  circuitoFlujo?: number; // count real de inventarios tipo Flujo del circuito
  circuitoContraflujo?: number; // count real de inventarios tipo Contraflujo del circuito
  formato: string;
  tipo: string;
  nse: string[];
  catorcenaNum: number;
  catorcenaYear: number;
  periodoInicio: string;
  periodoFin: string;
  // Horario diario (solo circuitos DIGITALES en periodo mensual): franja "HH:MM"
  // que aplica a todos los dias del rango. Feature "Horario inicio/fin - Digital".
  horaInicio?: string;
  horaFin?: string;
  /** Zona por mapa (JSON de solicitudCaras.zona_mapa). null = por campos. */
  zonaMapa?: string | null;
  renta: number;
  bonificacion: number;
  tarifaPublica: number;
  /** Demo: 'inventario' (cada cara cobra su tarifa) o 'articulo' (tarifa fija). */
  modoTarifa?: ModoTarifa | null;
  tarifaEfectiva?: number;
  descuento: number;
  precioTotal: number;
  /** Demo: caras apartadas para el circuito (se reservan al crear la propuesta). */
  inventarioIds?: number[];
  /** Switch por circuito: true = sin caras, el cliente elige desde la disponibilidad. */
  disponibilidad?: boolean;
  /** Suma de tarifas de las caras apartadas, antes del descuento. */
  importeBruto?: number;
  autorizacion_dg?: 'aprobado' | 'pendiente' | 'rechazado' | 'correccion';
  autorizacion_dcm?: 'aprobado' | 'pendiente' | 'rechazado' | 'correccion';
  // true si hay una tarea 'Filtro Autorización DG' abierta — pinta embudo cyan junto al "Pend. DG".
  en_filtro_dg?: boolean;
  // Valores originales del backend (antes de contaminación)
  _originalDg?: 'aprobado' | 'pendiente' | 'rechazado' | 'correccion';
  _originalDcm?: 'aprobado' | 'pendiente' | 'rechazado' | 'correccion';
  // Costo/caras tal como estaban en BD al cargar la solicitud. Sirven para
  // replicar en el front la regla "Direcciones Aprobadas": si la cara ya estaba
  // aprobada y no bajan costo/caras, la pre-evaluación conserva "aprobado".
  _originalCosto?: number;
  _originalCaras?: number;
  // RT/BF grouping
  grupo_rt_bf?: number;
  esBf?: boolean; // true if this is the BF row of a RT/BF pair
  // Masivo grouping: same articulo+plaza+formato+tipo+nse across multiple catorcenas
  grupo_masivo_id?: number;
}

interface Props {
  isOpen: boolean;
  onClose: () => void;
  editSolicitudId?: number;
  /**
   * 'disponibilidad' = botón "Crear disponibilidad" de Propuestas: mismo
   * formulario, pero la propuesta nace atendida y con el switch de
   * disponibilidad encendido (el back crea también la cotización con el mismo ID).
   */
  modo?: 'cotizacion' | 'disponibilidad';
  /** Se llama tras crear, con la respuesta del back (para abrir la propuesta). */
  onCreated?: (response: any) => void;
}

// Regla "Direcciones Aprobadas" (espejo del backend conservarAprobacionSiIncrementa).
// Si la cara YA estaba aprobada por DG y DCM en BD y la edición NO baja costo/caras
// (tolerando baja de costo <= 3% de la tarifa pública), la pre-evaluación conserva
// "aprobado" en vez de mostrar "Pend. DG/DCM". Solo cuando decrementa (bajan caras,
// o baja el costo > 3% de la tarifa) se muestra el estado recalculado.
function conservarAprobacionFront(
  estado: { autorizacion_dg?: 'aprobado' | 'pendiente' | 'rechazado' | 'correccion'; autorizacion_dcm?: 'aprobado' | 'pendiente' | 'rechazado' | 'correccion' },
  prev: { dg?: 'aprobado' | 'pendiente' | 'rechazado' | 'correccion'; dcm?: 'aprobado' | 'pendiente' | 'rechazado' | 'correccion'; costo?: number; caras?: number },
  nuevo: { costo: number; caras: number; tarifa_publica?: number }
): { autorizacion_dg?: 'aprobado' | 'pendiente' | 'rechazado' | 'correccion'; autorizacion_dcm?: 'aprobado' | 'pendiente' | 'rechazado' | 'correccion' } {
  const yaAprobada = prev.dg === 'aprobado' && prev.dcm === 'aprobado';
  if (!yaAprobada) return estado;
  // Si faltan los valores originales de BD, NO conservar a ciegas: mostrar la
  // evaluación real (evita falsos "aprobado" cuando en verdad decrementó).
  if (prev.costo == null || prev.caras == null) return estado;
  const umbral = 0.03 * Number(nuevo.tarifa_publica ?? 0);
  const bajaCosto = Number(prev.costo) - Number(nuevo.costo);
  const noBajaCosto = bajaCosto <= umbral + 0.005; // epsilon de centavos
  const noBajaCaras = Number(nuevo.caras) >= Number(prev.caras);
  if (noBajaCosto && noBajaCaras) {
    return { autorizacion_dg: 'aprobado', autorizacion_dcm: 'aprobado' };
  }
  return estado;
}

// Searchable Select Component - Shows ALL options
function SearchableSelect({
  label,
  options,
  value,
  onChange,
  onClear,
  displayKey,
  valueKey,
  searchKeys,
  renderOption,
  renderSelected,
  loading,
  disabled,
}: {
  label: string;
  options: any[];
  value: any;
  onChange: (item: any) => void;
  onClear: () => void;
  displayKey: string;
  valueKey: string;
  searchKeys: string[]; // Support multiple search keys
  renderOption?: (item: any) => React.ReactNode;
  renderSelected?: (item: any) => React.ReactNode;
  loading?: boolean;
  disabled?: boolean;
}) {
  const isDark = useThemeStore((s) => s.theme) === 'dark';
  const [open, setOpen] = useState(false);
  const [searchTerm, setSearchTerm] = useState('');

  // Show ALL options, only filter when searching - search across multiple keys
  const filteredOptions = useMemo(() => {
    if (!searchTerm) return options;
    const term = searchTerm.toLowerCase();
    return options.filter(opt =>
      searchKeys.some(key => String(opt[key] || '').toLowerCase().includes(term))
    );
  }, [options, searchTerm, searchKeys]);

  const handleClose = () => {
    setOpen(false);
    setSearchTerm('');
  };

  const displayValue = value ? (renderSelected ? null : String(value[displayKey])) : '';

  return (
    <div className="relative flex-1">
      <button
        type="button"
        onClick={() => !disabled && setOpen(!open)}
        className={`w-full flex items-center justify-between gap-2 px-3 py-2.5 rounded-xl text-sm transition-all ${disabled ? 'opacity-60 cursor-not-allowed' : ''} ${value
          ? 'bg-purple-500/20 text-purple-300 border border-purple-500/40'
          : isDark ? 'bg-zinc-800 text-zinc-400 border border-zinc-700 hover:border-zinc-600' : 'bg-gray-100 text-gray-500 border border-gray-200 hover:border-gray-300'
          }`}
      >
        <span className="truncate text-left flex-1">
          {value && renderSelected ? renderSelected(value) : (displayValue || label)}
        </span>
        {value ? (
          <X className={`h-4 w-4 ${isDark ? 'hover:text-white' : 'hover:text-gray-900'} flex-shrink-0`} onClick={(e) => { e.stopPropagation(); onClear(); }} />
        ) : (
          <ChevronDown className="h-4 w-4 flex-shrink-0" />
        )}
      </button>

      {open && (
        <>
          <div className="fixed inset-0 z-40" onClick={handleClose} />
          <div className={`fixed inset-x-2 top-16 bottom-16 mt-0 z-50 w-auto max-w-none max-h-[calc(100dvh-5rem)] overflow-y-auto overscroll-contain lg:absolute lg:inset-auto lg:top-full lg:left-0 lg:right-0 lg:bottom-auto lg:mt-1 lg:w-full lg:min-w-[350px] lg:max-w-[calc(100vw-2rem)] lg:max-h-none lg:overflow-visible rounded-xl border border-purple-500/20 ${isDark ? 'bg-zinc-900' : 'bg-white'} backdrop-blur-xl shadow-2xl overflow-hidden`}>
            <div className={`p-2 border-b ${isDark ? 'border-zinc-800' : 'border-gray-200'}`}>
              <div className="relative">
                <Search className={`absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 ${isDark ? 'text-zinc-500' : 'text-gray-400'}`} />
                <input
                  type="text"
                  placeholder={`Buscar ${label.toLowerCase()}...`}
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  className={`w-full pl-9 pr-3 py-2 text-sm ${isDark ? 'bg-zinc-800 border-zinc-700 text-white placeholder:text-zinc-500' : 'bg-gray-100 border-gray-200 text-gray-900 placeholder:text-gray-400'} border rounded-lg focus:outline-none focus:ring-1 focus:ring-purple-500/50`}
                  autoFocus
                  onClick={(e) => e.stopPropagation()}
                />
              </div>
            </div>
            <div className="max-h-72 max-lg:landscape:max-h-32 overflow-auto">
              {loading ? (
                <div className={`px-3 py-4 text-center ${isDark ? 'text-zinc-500' : 'text-gray-400'} text-sm`}>Cargando...</div>
              ) : filteredOptions.length === 0 ? (
                <div className={`px-3 py-4 text-center ${isDark ? 'text-zinc-500' : 'text-gray-400'} text-sm`}>
                  {options.length === 0 ? 'Sin opciones' : 'No se encontraron resultados'}
                </div>
              ) : (
                filteredOptions.map((option, idx) => (
                  <button
                    key={`${option[valueKey]}-${idx}`}
                    type="button"
                    onClick={() => { onChange(option); handleClose(); }}
                    className={`w-full px-3 py-2.5 text-left text-sm transition-colors border-b ${isDark ? 'border-zinc-800/50' : 'border-gray-200/50'} last:border-0 ${value && value[valueKey] === option[valueKey]
                      ? 'bg-purple-500/20 text-purple-300'
                      : isDark ? 'text-zinc-300 hover:bg-zinc-800' : 'text-gray-700 hover:bg-gray-100'
                      }`}
                  >
                    {renderOption ? renderOption(option) : (
                      <span>{option[displayKey]}</span>
                    )}
                  </button>
                ))
              )}
            </div>
            <div className={`px-3 py-1.5 border-t ${isDark ? 'border-zinc-800 text-zinc-500' : 'border-gray-200 text-gray-400'} text-[10px]`}>
              Mostrando {filteredOptions.length} de {options.length} opciones
            </div>
          </div>
        </>
      )}
    </div>
  );
}

// Multi-select with tags - Add button at top
function MultiSelectTags({
  label,
  options,
  selected,
  onChange,
  displayKey,
  valueKey,
  searchKey,
}: {
  label: string;
  options: any[];
  selected: any[];
  onChange: (items: any[]) => void;
  displayKey: string;
  valueKey: string;
  searchKey: string;
}) {
  const isDark = useThemeStore((s) => s.theme) === 'dark';
  const [open, setOpen] = useState(false);
  const [searchTerm, setSearchTerm] = useState('');

  const filteredOptions = useMemo(() => {
    if (!searchTerm) return options;
    return options.filter(opt =>
      String(opt[searchKey] || '').toLowerCase().includes(searchTerm.toLowerCase())
    );
  }, [options, searchTerm, searchKey]);

  const toggle = (item: any) => {
    const exists = selected.find(s => s[valueKey] === item[valueKey]);
    if (exists) {
      onChange(selected.filter(s => s[valueKey] !== item[valueKey]));
    } else {
      onChange([...selected, item]);
    }
  };

  const remove = (item: any) => {
    onChange(selected.filter(s => s[valueKey] !== item[valueKey]));
  };

  return (
    <div className="space-y-2">
      {/* Add button at TOP */}
      <div className="relative">
        <button
          type="button"
          onClick={() => setOpen(!open)}
          className={`flex items-center gap-1.5 px-3 py-1.5 ${isDark ? 'bg-zinc-800/60 text-zinc-400 border-zinc-700/50 hover:border-zinc-600' : 'bg-gray-50 text-gray-500 border-gray-200 hover:border-gray-300'} border rounded-lg text-xs transition-all`}
        >
          <Plus className="h-3 w-3" />
          Agregar {label}
        </button>

        {open && (
          <>
            <div className="fixed inset-0 z-40" onClick={() => { setOpen(false); setSearchTerm(''); }} />
            <div className={`fixed inset-x-2 top-16 bottom-16 mt-0 z-50 w-auto max-w-none max-h-[calc(100dvh-5rem)] overflow-y-auto overscroll-contain lg:absolute lg:inset-auto lg:top-full lg:left-0 lg:right-auto lg:bottom-auto lg:mt-1 lg:w-72 lg:max-w-[calc(100vw-2rem)] lg:max-h-none lg:overflow-visible rounded-xl border border-purple-500/20 ${isDark ? 'bg-zinc-900' : 'bg-white'} backdrop-blur-xl shadow-2xl overflow-hidden`}>
              {/* Search at top */}
              <div className={`p-2 border-b ${isDark ? 'border-zinc-800' : 'border-gray-200'}`}>
                <input
                  type="text"
                  placeholder={`Buscar...`}
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  className={`w-full px-3 py-1.5 text-xs ${isDark ? 'bg-zinc-800 border-zinc-700 text-white placeholder:text-zinc-500' : 'bg-gray-100 border-gray-200 text-gray-900 placeholder:text-gray-400'} border rounded-lg focus:outline-none focus:ring-1 focus:ring-purple-500/50`}
                  autoFocus
                />
              </div>
              {/* Options below */}
              <div className="max-h-52 max-lg:landscape:max-h-32 overflow-auto">
                {filteredOptions.map((option) => {
                  const isSelected = selected.find(s => s[valueKey] === option[valueKey]);
                  return (
                    <button
                      key={option[valueKey]}
                      type="button"
                      onClick={() => toggle(option)}
                      className={`w-full px-3 py-2 text-left text-xs flex items-center gap-2 transition-colors ${isSelected ? 'bg-purple-500/20 text-purple-300' : isDark ? 'text-zinc-400 hover:bg-zinc-800' : 'text-gray-500 hover:bg-gray-100'
                        }`}
                    >
                      <div className={`w-4 h-4 rounded border flex items-center justify-center ${isSelected ? 'bg-purple-500 border-purple-500' : isDark ? 'border-zinc-600' : 'border-gray-300'
                        }`}>
                        {isSelected && <Check className="h-3 w-3 text-white" />}
                      </div>
                      <div className="flex-1">
                        <span>{option[displayKey]}</span>
                        {option.area && (
                          <span className={`ml-2 text-[10px] ${isDark ? 'text-zinc-500' : 'text-gray-400'}`}>({option.area})</span>
                        )}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          </>
        )}
      </div>

      {/* Selected tags below button */}
      {selected.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {selected.map((item) => (
            <span
              key={item[valueKey]}
              className="inline-flex items-center gap-1 px-2.5 py-1 bg-purple-500/20 text-purple-300 border border-purple-500/40 rounded-full text-xs"
            >
              {item[displayKey]}
              {item.area && <span className="text-[10px] text-purple-400/70">({item.area})</span>}
              <button type="button" onClick={() => remove(item)} className={isDark ? 'hover:text-white' : 'hover:text-gray-900'}>
                <X className="h-3 w-3" />
              </button>
            </span>
          ))}
        </div>
      )}
    </div>
  );
}

// Dropdown multi-seleccion (mismo formato que propuestas/campañas). Se usa para
// ciudades: en vez de amontonar chips, muestra "N seleccionados" y un panel con checkboxes.
function MultiSelectDropdown({
  options,
  selected,
  onChange,
  placeholder = 'Seleccionar...',
}: {
  options: string[];
  selected: string[];
  onChange: (selected: string[]) => void;
  placeholder?: string;
}) {
  const isDark = useThemeStore((s) => s.theme) === 'dark';
  const [isOpen, setIsOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (ref.current && !ref.current.contains(event.target as Node)) {
        setIsOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const toggleOption = (option: string) => {
    if (selected.includes(option)) {
      onChange(selected.filter(s => s !== option));
    } else {
      onChange([...selected, option]);
    }
  };

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        onClick={() => setIsOpen(!isOpen)}
        className={`w-full px-3 py-2 ${isDark ? 'bg-zinc-800' : 'bg-gray-50'} border ${isDark ? 'border-zinc-700' : 'border-gray-200'} rounded-lg text-sm ${isDark ? 'text-white' : 'text-gray-900'} text-left focus:outline-none focus:ring-1 focus:ring-purple-500/50 flex items-center justify-between`}
      >
        <span className={selected.length === 0 ? (isDark ? 'text-zinc-500' : 'text-gray-400') : ''}>
          {selected.length === 0 ? placeholder : options.length > 1 && options.every(o => selected.includes(o)) ? `Todas (${options.length})` : selected.length === 1 ? selected[0] : `${selected.length} seleccionados`}
        </span>
        <ChevronDown className={`h-4 w-4 ${isDark ? 'text-zinc-400' : 'text-gray-500'} transition-transform ${isOpen ? 'rotate-180' : ''}`} />
      </button>
      {isOpen && (
        <div className={`fixed inset-x-2 top-16 bottom-16 mt-0 z-50 w-auto max-w-none max-h-[calc(100dvh-5rem)] overflow-y-auto overscroll-contain lg:absolute lg:inset-auto lg:top-full lg:left-0 lg:right-auto lg:bottom-auto lg:mt-1 lg:w-full lg:max-w-[calc(100vw-2rem)] lg:max-h-48 ${isDark ? 'bg-zinc-800' : 'bg-white'} border ${isDark ? 'border-zinc-700' : 'border-gray-200'} rounded-lg shadow-xl`}>
          {options.length > 1 && (() => {
            const todas = options.every(o => selected.includes(o));
            const algunas = !todas && options.some(o => selected.includes(o));
            return (
              <label
                className={`sticky top-0 z-10 flex items-center gap-2 px-3 py-2 border-b cursor-pointer text-sm font-medium ${isDark ? 'bg-zinc-800 border-zinc-700 text-purple-300 hover:bg-zinc-700' : 'bg-white border-gray-200 text-purple-700 hover:bg-gray-100'}`}
              >
                <input
                  type="checkbox"
                  checked={todas}
                  ref={(el) => { if (el) el.indeterminate = algunas; }}
                  onChange={() => onChange(todas ? selected.filter(s => !options.includes(s)) : Array.from(new Set([...selected, ...options])))}
                  className="checkbox-purple"
                />
                {todas ? 'Quitar todas' : 'Seleccionar todas'}
                <span className={`ml-auto text-xs font-normal ${isDark ? 'text-zinc-500' : 'text-gray-400'}`}>{options.length}</span>
              </label>
            );
          })()}
          {options.map(option => (
            <label
              key={option}
              className={`flex items-center gap-2 px-3 py-2 ${isDark ? 'hover:bg-zinc-700' : 'hover:bg-gray-100'} cursor-pointer text-sm ${isDark ? 'text-white' : 'text-gray-900'}`}
            >
              <input
                type="checkbox"
                checked={selected.includes(option)}
                onChange={() => toggleOption(option)}
                className="checkbox-purple"
              />
              {option}
            </label>
          ))}
          {options.length === 0 && (
            <div className={`px-3 py-2 ${isDark ? 'text-zinc-500' : 'text-gray-400'} text-sm`}>Sin opciones</div>
          )}
        </div>
      )}
    </div>
  );
}

// ============================================================
// CreateSolicitudModal — también funciona como EDITAR SOLICITUD
// Si recibe editSolicitudId, entra en modo edición (isEditMode)
// ============================================================
export function CreateSolicitudModal({ isOpen, onClose, editSolicitudId, modo = 'cotizacion', onCreated }: Props) {
  const queryClient = useQueryClient();
  const isDark = useThemeStore((s) => s.theme) === 'dark';
  const isEditMode = !!editSolicitudId; // <-- MODO EDITAR si tiene ID
  const esDisponibilidad = modo === 'disponibilidad' && !isEditMode;
  useModalTracker(isEditMode ? 'Editar Propuesta' : 'Nueva Propuesta', isOpen);

  // Mini-modal Nueva Nota Dirección: se abre al Guardar cambios en edición
  // cuando la edición genera autorización pendiente. La nota es obligatoria.
  const [showNotaDireccionModal, setShowNotaDireccionModal] = useState(false);
  // Cachea el data del submit mientras se pide la nota, para no reconstruirlo.
  const [pendingUpdateData, setPendingUpdateData] = useState<any>(null);
  const [pendingAuthTipo, setPendingAuthTipo] = useState<'dg' | 'dcm' | 'ambas' | null>(null);

  // Socket para actualizar usuarios en tiempo real cuando cambian miembros de equipos
  useSocketEquipos();

  // Current user for default asignado
  const currentUser = useAuthStore((state) => state.user);
  const permissions = getPermissions(currentUser?.rol, currentUser?.nombre);
  const canEditCliente = permissions.canEditClienteEnFormularios;

  // Toast notification state
  const [toast, setToast] = useState<{ show: boolean; message: string; type: 'success' | 'error' | 'warning' }>({
    show: false,
    message: '',
    type: 'success'
  });

  // Auto-dismiss toast after 5 seconds
  useEffect(() => {
    if (toast.show) {
      const timer = setTimeout(() => setToast(prev => ({ ...prev, show: false })), 5000);
      return () => clearTimeout(timer);
    }
  }, [toast.show]);

  // Helper to show toast
  const showToast = (message: string, type: 'success' | 'error' | 'warning' = 'success') => {
    setToast({ show: true, message, type });
  };

  // Prevent double-submit (covers async file upload gap before mutation starts)
  const isSubmittingRef = useRef(false);
  const circuitFormRef = useRef<HTMLDivElement>(null);
  const circuitTableRef = useRef<HTMLDivElement>(null);
  const editFormPopulatedRef = useRef(false);
  // Snapshot del formulario al iniciar edición (para detectar cambios no guardados)
  const initialSnapshotRef = useRef<string | null>(null);
  // Marca síncrona de que se restauró un borrador (evita que el effect de reset
  // borre los campos que el effect de carga de borrador acaba de poblar).
  const draftRestoredRef = useRef(false);

  // Form state
  const [step, setStep] = useState(1);

  // Client section
  const [selectedCuic, setSelectedCuic] = useState<SAPCuicItem | null>(null);

  // Asignados
  const [selectedAsignados, setSelectedAsignados] = useState<UserOption[]>([]);

  // Campaign data
  const [nombreCampania, setNombreCampania] = useState('');
  const [descripcion, setDescripcion] = useState('');
  const [notas, setNotas] = useState('');

  // Dates
  const [tipoPeriodo, setTipoPeriodo] = useState<'catorcena' | 'mensual'>(PERIODOS_LIBRES ? 'mensual' : 'catorcena');
  const [yearInicio, setYearInicio] = useState<number | undefined>();
  const [yearFin, setYearFin] = useState<number | undefined>();
  const [catorcenaInicio, setCatorcenaInicio] = useState<number | undefined>();
  const [catorcenaFin, setCatorcenaFin] = useState<number | undefined>();
  // Mensual mode: month range
  const [mesInicio, setMesInicio] = useState<number | undefined>(); // 1-12
  const [mesFin, setMesFin] = useState<number | undefined>(); // 1-12

  // Caras data with full info per entry
  const [caras, setCaras] = useState<CaraEntry[]>([]);
  // ── Disponibles por circuito (flujo con disponibilidad) ──────────────────
  // Igual que en el documento del flujo comercial: al capturar la cotización se
  // ve cuánto inventario libre hay por circuito y si alcanza para lo pedido.
  const dispInput = useMemo<DisponiblesPreviewInput[]>(() => caras
    .filter(c => !c.esBf && c.formato && c.periodoInicio && c.periodoFin)
    .map(c => ({
      key: c.id,
      id: c._dbId,
      articulo: c.articulo?.ItemCode,
      formato: c.formato,
      tipo: c.tipo,
      nivel_socioeconomico: c.nse.join(','),
      estados: c.plaza || c.estado,
      ciudad: zonaParaGuardar(c.zonaMapa) ? '' : c.ciudades.join(', '),
      zona_mapa: zonaParaGuardar(c.zonaMapa),
      inicio_periodo: c.periodoInicio,
      fin_periodo: c.periodoFin,
    })), [caras]);
  const { data: dispData, isFetching: dispCargando } = useQuery({
    queryKey: ['cotizacion-disponibles', dispInput],
    queryFn: () => disponibilidadService.preview(dispInput),
    enabled: isOpen && dispInput.length > 0,
    staleTime: 30_000,
    placeholderData: (prev) => prev,
  });
  const disponiblesPorCara = useMemo(() => {
    const m = new Map<string, number | null>();
    (dispData || []).forEach(d => m.set(d.key, d.disponibles));
    return m;
  }, [dispData]);
  // Lo que pide cada circuito: renta + bonificación (+ su fila BF hermana, que
  // sale del mismo inventario).
  const pedidoCara = (c: CaraEntry) => c.renta + c.bonificacion + caras
    .filter(b => b.esBf && b.grupo_rt_bf != null && b.grupo_rt_bf === c.grupo_rt_bf && b.catorcenaNum === c.catorcenaNum && b.catorcenaYear === c.catorcenaYear)
    .reduce((s, b) => s + b.renta, 0);
  const carasInsuficientes = caras.filter(c => {
    if (c.esBf) return false;
    const n = disponiblesPorCara.get(c.id);
    return n != null && n < pedidoCara(c);
  });
  const bloqueoDisponibilidad = !isEditMode && carasInsuficientes.length > 0;

  // Modo masivo: ON = rango de catorcenas (crea N caras); OFF = una catorcena
  const [modoMasivo, setModoMasivo] = useState(false);
  // Distribución de muebles del circuito actualmente seleccionado en newCara
  const [circuitoMuebles, setCircuitoMuebles] = useState<Record<string, number> | null>(null);
  // Conteo real de Flujo/Contraflujo del circuito actual (para no dividir entre 2)
  const [circuitoFlujoContra, setCircuitoFlujoContra] = useState<{ flujo: number; contraflujo: number } | null>(null);

  // New cara form
  const [newCara, setNewCara] = useState({
    articulo: null as SAPArticulo | null,
    plaza: '', // UI-facing plaza; populates estado/ciudades on change
    estado: '',
    ciudades: [] as string[],
    formato: '',
    tipo: '' as 'Tradicional' | 'Digital' | '',
    nse: [] as string[],
    periodo: '',
    periodoFinCat: '', // Catorcena fin for range mode (e.g., "2026-8")
    // Custom period dates (mensual mode - per cara dates within month)
    periodoInicioCustom: '',
    periodoFinCustom: '',
    // Horario diario (solo digital en mensual): franja "HH:MM" para todo el rango.
    horaInicio: '',
    horaFin: '',
    zonaMapa: null as string | null,
    renta: 0,
    bonificacion: 0,
    tarifaPublica: 0,
    modoTarifa: 'inventario' as ModoTarifa,
    articuloBf: null as SAPArticulo | null,
    descuento: 0,
    modoSeleccion: 'disponibilidad' as ModoSeleccion,
    inventarioIds: [] as number[],
    tarifasSel: [] as number[],
  });
  const [tarifaPublicaInput, setTarifaPublicaInput] = useState<string>('');
  const [tarifaPublicaFocused, setTarifaPublicaFocused] = useState(false);

  // Demo (artículos manuales): la pareja BF de un artículo de renta se deriva de
  // su clave. Cubre la edición de un circuito que aún no tenía pareja BF.
  useEffect(() => {
    const code = newCara.articulo?.ItemCode;
    if (!code || isBfCfArticle(code)) return;
    const { operacion, clave } = parsearArticulo(code);
    if (operacion === 'RT' && !newCara.articuloBf) {
      setNewCara(prev => ({ ...prev, articuloBf: componerBf(clave) }));
    } else if (operacion !== 'RT' && newCara.articuloBf) {
      setNewCara(prev => ({ ...prev, articuloBf: null }));
    }
  }, [newCara.articulo?.ItemCode, newCara.articuloBf]);

  // File
  const [archivo, setArchivo] = useState<string | null>(null);
  const [archivoFile, setArchivoFile] = useState<File | null>(null);
  const [tipoArchivo, setTipoArchivo] = useState<string | null>(null);

  // IMU
  const [imu, setImu] = useState(false);

  // Draft persistence
  const [restoredFromDraft, setRestoredFromDraft] = useState(false);
  // El borrador restaurado lo armó QEBooh (prellenado desde el chat), no el usuario.
  const [prefillQEBooh, setPrefillQEBooh] = useState(false);
  const { save: saveDraft, load: loadDraft, clear: clearDraft } = useFormPersist(modo === 'disponibilidad' ? 'qeb_disponibilidad_draft' : 'qeb_solicitud_draft');

  // Expanded catorcenas in table
  const [expandedCatorcenas, setExpandedCatorcenas] = useState<Set<string>>(new Set());

  // Selección masiva de circuitos (para eliminar en lote por circuito / catorcena)
  const [selectedCaraIds, setSelectedCaraIds] = useState<Set<string>>(new Set());
  // Modal de confirmación para el borrado masivo
  const [bulkDeleteModal, setBulkDeleteModal] = useState<{
    isOpen: boolean;
    count: number;
    tienePareja: boolean;
    onConfirm: () => void;
  }>({ isOpen: false, count: 0, tienePareja: false, onConfirm: () => {} });

  // Editing cara state
  const [editingCaraId, setEditingCaraId] = useState<string | null>(null);

  // Confirmación al cerrar con cambios sin guardar
  const [showCloseConfirm, setShowCloseConfirm] = useState(false);

  // Fetch users (filtered by team)
  const { data: users } = useQuery({
    queryKey: ['solicitudes-users', 'team-filtered'],
    queryFn: () => solicitudesService.getUsers(undefined, true),
    enabled: isOpen,
  });

  // Fetch inventory filters
  const { data: inventarioFilters } = useQuery({
    queryKey: ['inventario-filters'],
    queryFn: () => solicitudesService.getInventarioFilters(),
    enabled: isOpen,
  });

  // Fetch catorcenas
  const { data: catorcenasData } = useQuery({
    queryKey: ['catorcenas'],
    queryFn: () => solicitudesService.getCatorcenas(),
    enabled: isOpen,
  });

  // Fetch existing solicitud data for edit mode
  const { data: editSolicitudData, isLoading: editDataLoading } = useQuery({
    queryKey: ['solicitud-edit', editSolicitudId],
    queryFn: () => solicitudesService.getFullDetails(editSolicitudId!),
    enabled: isOpen && isEditMode,
  });

  // State for forcing SAP refresh

  // Demo sin SAP: el selector de clientes no filtra por BD SAP.
  const sapDbFilter = 'ALL' as SapDatabase | 'ALL';

  // Fetch CUIC data from local DB instead of SAP
  const { data: cuicDataRaw, isLoading: cuicLoading, refetch: refetchCuic, isFetching: cuicFetching } = useQuery({
    queryKey: ['clientes-full-for-solicitud'],
    queryFn: async () => {
      const result = await clientesService.getAllFull();
      // Map to SAPCuicItem-compatible format
      return (result.data || []).map(c => ({
        id: c.id,
        CUIC: c.CUIC!,
        T0_U_RazonSocial: c.T0_U_RazonSocial || '',
        T0_U_Cliente: c.T0_U_Cliente || '',
        T1_U_UnidadNegocio: c.T1_U_UnidadNegocio || '',
        T0_U_Agencia: c.T0_U_Agencia || '',
        ASESOR_U_IDAsesor: c.ASESOR_U_IDAsesor || String(c.T0_U_IDAsesor || ''),
        ASESOR_U_Asesor: c.ASESOR_U_Asesor || c.T0_U_Asesor || '',
        T1_U_IDMarca: c.T1_U_IDMarca || 0,
        T2_U_Marca: c.T2_U_Marca || '',
        T2_U_IDProducto: c.T2_U_IDProducto || 0,
        T2_U_Producto: c.T2_U_Producto || '',
        T2_U_IDCategoria: c.T2_U_IDCategoria || 0,
        T2_U_Categoria: c.T2_U_Categoria || '',
        ACA_U_SAPCode: c.card_code || '',
        ASESOR_U_SAPCode_Original: c.salesperson_code ?? undefined,
        sap_database: c.sap_database || null,
      }));
    },
    enabled: isOpen,
    staleTime: 2 * 60 * 1000,
  });

  // Filter cuicData by selected SAP database
  const cuicData = useMemo(() => {
    if (!cuicDataRaw) return [];
    if (sapDbFilter === 'ALL') return cuicDataRaw;
    return cuicDataRaw.filter(c => c.sap_database === sapDbFilter);
  }, [cuicDataRaw, sapDbFilter]);

  // UDC = periodos SIEMPRE mensuales (inventario aeropuerto AICM, todo digital,
  // dispo ilimitada como parabús digital). Al elegir BD/cliente UDC forzamos
  // 'mensual' y ocultamos la opción Catorcena del toggle.
  // Detección robusta de cliente UDC: por sap_database='UDC' O por CardCode UDC*
  // (los códigos SAP de UDC empiezan con "UDC"). Blindaje por si el sap_database
  // del cliente no quedó bien seteado en la BD.
  const clienteEsUDC =
    ((selectedCuic?.sap_database || '') as string).toUpperCase() === 'UDC' ||
    String((selectedCuic as { card_code?: string | null } | null | undefined)?.card_code || '').trim().toUpperCase().startsWith('UDC');
  const esUDC = sapDbFilter === 'UDC' || clienteEsUDC;
  // BD SAP del catálogo de artículos: UDC cuando el contexto es UDC. DEBE ser
  // CONSISTENTE con esUDC (tab UDC O cliente UDC). Antes miraba solo
  // selectedCuic.sap_database, así que en el tab UDC con un cliente cuyo
  // sap_database no quedó en 'UDC' el catálogo caía al regular (/articulos) y se
  // colaban los Gran Formato mensuales de CIMU/TRADE. Ese era el bug.
  const sapDbArticulos = esUDC ? ('UDC' as const) : null;
  // ¿El artículo elegido es GRAN FORMATO (puente/cartelera) dentro de un contexto
  // UDC? Esos conservan su tipo/periodo reales (no se fuerzan a pantalla digital).
  const newCaraEsGranFormato = esUDC && !!newCara.articulo
    && esArticuloGranFormato(newCara.articulo.ItemName, newCara.articulo.ItemCode);
  // UDC: pantallas físicas que mapea el artículo elegido (null = sin mapeo → el
  // artículo corre en TODAS las pantallas). El inventario UDC es DIGITAL y de
  // dispo ilimitada, así que NO hay reserva real: al elegir el artículo con mapeo
  // se autollenan las "caras" con el # de pantallas y se listan abajo con su
  // ficha (selección/visual — Mario 2026-10-29). El gran formato dentro de UDC no
  // aplica aquí (conserva su flujo normal).
  const udcPantallasNewCara = useMemo(
    () => (esUDC && newCara.articulo && !newCaraEsGranFormato)
      ? articuloUDCPantallas(newCara.articulo.ItemCode)
      : null,
    [esUDC, newCara.articulo, newCaraEsGranFormato]
  );
  const udcRentaLocked = !!(udcPantallasNewCara && udcPantallasNewCara.length > 0);
  // Demo (PERIODOS_LIBRES): siempre fechas libres ('mensual'), también tras
  // limpiar el formulario o cargar una solicitud para editar.
  useEffect(() => {
    if ((PERIODOS_LIBRES || esUDC) && tipoPeriodo !== 'mensual') {
      setTipoPeriodo('mensual');
      setCatorcenaInicio(undefined);
      setCatorcenaFin(undefined);
    }
  }, [esUDC, tipoPeriodo]);
  // UDC: el tipo SIEMPRE es Digital (inventario aeropuerto, sin variante
  // Tradicional) — salvo gran formato dentro de UDC, que conserva su tipo real.
  useEffect(() => {
    if (esUDC && !newCaraEsGranFormato && newCara.tipo !== 'Digital') {
      setNewCara(prev => ({ ...prev, tipo: 'Digital' }));
    }
  }, [esUDC, newCaraEsGranFormato, newCara.tipo]);
  // Demo: no hay catálogo de artículos; se capturan a mano (ArticuloManualInput).
  // articulosData queda vacío para las referencias que solo lo consultaban.
  const articulosData: SAPArticulo[] = [];

  // Fetch cascade-filtered options (formatos, tipos, NSE) by estado/ciudades
  const { data: inventarioOptions } = useQuery({
    queryKey: ['inventario-options', newCara.estado, newCara.ciudades],
    queryFn: () => solicitudesService.getInventarioOptions(resolveEstados(newCara.estado), newCara.ciudades),
    enabled: isOpen && (!!newCara.estado || newCara.ciudades.length > 0),
    staleTime: 5 * 60 * 1000,
  });

  // Fetch next available ID
  const { data: nextId } = useQuery({
    queryKey: ['solicitudes-next-id'],
    queryFn: () => solicitudesService.getNextId(),
    enabled: isOpen,
  });

  // Block body scroll when modal is open
  useEffect(() => {
    if (isOpen) {
      document.body.style.overflow = 'hidden';
    }
    return () => {
      document.body.style.overflow = '';
    };
  }, [isOpen]);

  // Cargar borrador de localStorage al montar (solo en modo crear)
  useEffect(() => {
    if (isEditMode) return;
    const draft = loadDraft<{
      step: number;
      selectedCuic: typeof selectedCuic;
      selectedAsignados: typeof selectedAsignados;
      nombreCampania: string;
      descripcion: string;
      notas: string;
      yearInicio?: number;
      yearFin?: number;
      catorcenaInicio?: number;
      catorcenaFin?: number;
      mesInicio?: number;
      mesFin?: number;
      caras: typeof caras;
      imu: boolean;
      newCara: typeof newCara;
      origen?: string;
    }>();
    if (!draft) return;
    const hasData = draft.nombreCampania || draft.selectedCuic || draft.caras?.length > 0;
    if (!hasData) return;
    draftRestoredRef.current = true; // síncrono: bloquea el reset en el mismo commit
    if (draft.step) setStep(draft.step);
    if (draft.selectedCuic) setSelectedCuic(draft.selectedCuic);
    if (draft.selectedAsignados?.length) setSelectedAsignados(draft.selectedAsignados);
    if (draft.nombreCampania) setNombreCampania(draft.nombreCampania);
    if (draft.descripcion) setDescripcion(draft.descripcion);
    if (draft.notas) setNotas(draft.notas);
    if (draft.yearInicio !== undefined) setYearInicio(draft.yearInicio);
    if (draft.yearFin !== undefined) setYearFin(draft.yearFin);
    if (draft.catorcenaInicio !== undefined) setCatorcenaInicio(draft.catorcenaInicio);
    if (draft.catorcenaFin !== undefined) setCatorcenaFin(draft.catorcenaFin);
    // Fechas libres: el periodo de la campaña es un rango de meses.
    if (draft.mesInicio !== undefined) setMesInicio(draft.mesInicio);
    if (draft.mesFin !== undefined) setMesFin(draft.mesFin);
    setPrefillQEBooh(draft.origen === 'qebooh');
    if (draft.caras?.length) setCaras(draft.caras);
    if (draft.imu !== undefined) setImu(draft.imu);
    if (draft.newCara) {
      // Borradores viejos traen modos que ya no existen (p. ej. 'auto'): se toman como disponibilidad.
      const modo = draft.newCara.modoSeleccion === 'mapa' ? 'mapa' : 'disponibilidad';
      setNewCara({ ...draft.newCara, modoSeleccion: modo as ModoSeleccion });
    }
    setRestoredFromDraft(true);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Guardar borrador en localStorage cuando cambia el estado (solo en modo crear)
  useEffect(() => {
    if (isEditMode) return;
    if (!isOpen) return; // No guardar cuando el modal está cerrado (evita re-guardar tras submit)
    if (!nombreCampania && !selectedCuic && !caras.length && !descripcion && !notas) {
      // Si el formulario está vacío, limpiar activamente el borrador
      clearDraft();
      return;
    }
    saveDraft({
      step,
      selectedCuic,
      selectedAsignados,
      nombreCampania,
      descripcion,
      notas,
      yearInicio,
      yearFin,
      catorcenaInicio,
      catorcenaFin,
      mesInicio,
      mesFin,
      caras,
      imu,
      newCara,
    });
  }, [isOpen, step, selectedCuic, selectedAsignados, nombreCampania, descripcion, notas, yearInicio, yearFin, catorcenaInicio, catorcenaFin, mesInicio, mesFin, caras, imu, newCara, isEditMode, saveDraft, clearDraft]);

  // Reset form when opening modal in create mode
  useEffect(() => {
    if (isOpen && !isEditMode && !restoredFromDraft && !draftRestoredRef.current) {
      // Reset all form state for a fresh start
      editFormPopulatedRef.current = false;
      setStep(1);
      setSelectedCuic(null);
      // Pre-populate asignados with the current user (creator)
      if (currentUser) {
        setSelectedAsignados([{
          id: currentUser.id,
          nombre: currentUser.nombre,
          area: currentUser.area,
          puesto: currentUser.puesto
        }]);
      } else {
        setSelectedAsignados([]);
      }
      setNombreCampania('');
      setDescripcion('');
      setNotas('');
      setTipoPeriodo('catorcena');
      setYearInicio(undefined);
      setYearFin(undefined);
      setCatorcenaInicio(undefined);
      setCatorcenaFin(undefined);
      setMesInicio(undefined);
      setMesFin(undefined);
      setCaras([]);
      setArchivo(null);
      setArchivoFile(null);
      setTipoArchivo(null);
      setImu(false);
      setExpandedCatorcenas(new Set());
      setSelectedCaraIds(new Set());
      setNewCara({
        articulo: null,
        plaza: '',
        estado: '',
        ciudades: [],
        formato: '',
        tipo: '',
        nse: [],
        periodo: '',
        periodoFinCat: '',
        periodoInicioCustom: '',
        periodoFinCustom: '',
        horaInicio: '',
        horaFin: '',
        zonaMapa: null as string | null,
        renta: 0,
        bonificacion: 0,
        tarifaPublica: 0,
        modoTarifa: 'inventario',
        descuento: 0,
        modoSeleccion: 'disponibilidad' as ModoSeleccion,
        inventarioIds: [],
        tarifasSel: [],
        articuloBf: null,
      });
    }
  }, [isOpen, isEditMode, currentUser, restoredFromDraft]);

  // Reset form state when switching between different solicitudes in edit mode
  useEffect(() => {
    if (isOpen && isEditMode && editSolicitudId) {
      // Reset state before loading new solicitud data
      editFormPopulatedRef.current = false;
      initialSnapshotRef.current = null;
      setRestoredFromDraft(false);
      setSelectedCuic(null);
      setSelectedAsignados([]);
      setNombreCampania('');
      setDescripcion('');
      setNotas('');
      setCaras([]);
      setArchivo(null);
      setArchivoFile(null);
      setTipoArchivo(null);
      setImu(false);
    }
  }, [editSolicitudId]);

  // Filter cities by estado
  const filteredCiudades = useMemo(() => {
    if (!inventarioFilters?.ciudades || !newCara.estado) return [];
    // Plaza del inventario: sus ciudades reales (puede abarcar varios estados,
    // p. ej. CIUDAD DE MÉXICO incluye Tlalnepantla en Estado de México).
    const plazaInv = inventarioFilters.plazas?.find(p => p.plaza === newCara.plaza);
    if (plazaInv) return plazaInv.ciudades.filter((c): c is string => !!c);
    const estadosReales = resolveEstados(newCara.estado);
    const isAM = newCara.estado === CDMX_AM_LABEL;
    return inventarioFilters.ciudades
      .filter(c => estadosReales.includes(c.estado))
      .map(c => c.ciudad)
      .filter((c): c is string => !!c)
      .filter(c => !isAM || !['Ciudad de México', 'Estado de México'].includes(c) ? true : true)
      .filter(c => {
        if (!isAM) return true;
        // For AM: allow all CDMX cities, but only specific Edo Mex cities
        const ciudadUpper = c.toUpperCase();
        const estadoCiudad = inventarioFilters.ciudades.find(ci => ci.ciudad === c)?.estado || '';
        const isEdoMex = estadoCiudad.toUpperCase().includes('ESTADO DE M');
        return !isEdoMex || CDMX_AM_EDO_MEX_CITIES.includes(ciudadUpper);
      });
  }, [inventarioFilters, newCara.estado, newCara.plaza]);

  // Cascade-filtered formatos/tipos/NSE from inventario-options API
  const filteredFormatos = useMemo(() => {
    const base = inventarioOptions?.formatos ? inventarioOptions.formatos : (inventarioFilters?.formatos || []);
    // UDC: asegurar 'PANTALLA DIGITAL' (mueble real del inventario AICM) como opción.
    return esUDC ? Array.from(new Set([UDC_FORMATO, ...base])) : base;
  }, [inventarioOptions, inventarioFilters, esUDC]);

  const filteredTipos = useMemo(() => {
    if (inventarioOptions?.tipos) return inventarioOptions.tipos;
    return ['Tradicional', 'Digital'];
  }, [inventarioOptions]);

  const filteredNse = useMemo(() => {
    if (inventarioOptions?.nse) return inventarioOptions.nse;
    return inventarioFilters?.nse || [];
  }, [inventarioOptions, inventarioFilters]);

  // Clear incompatible selections when filtered options change
  // EXCEPCIÓN: si el artículo seleccionado es un Circuito Digital, no resetear
  //   formato (MIXTO) ni tipo (Digital), pues son valores fijos del circuito
  //   y no aparecen en la lista de inventarioOptions.
  useEffect(() => {
    if (!inventarioOptions) return;
    setNewCara(prev => {
      const esCircuito = prev.articulo ? !!parseCircuitoDigital(prev.articulo.ItemCode) : false;
      // Si hay artículo seleccionado, no resetear formato/tipo auto-derivados
      // (el usuario los puede ajustar manualmente). Solo resetear NSE inválidos.
      const tieneArticulo = !!prev.articulo;
      let changed = false;
      const updates: Partial<typeof prev> = {};
      if (!esCircuito && !tieneArticulo && prev.formato && !inventarioOptions.formatos.includes(prev.formato)) {
        updates.formato = '';
        changed = true;
      }
      if (!esCircuito && !tieneArticulo && prev.tipo && !inventarioOptions.tipos.includes(prev.tipo)) {
        updates.tipo = '' as typeof prev.tipo;
        changed = true;
      }
      if (!esCircuito && prev.nse.length > 0) {
        const validNse = prev.nse.filter(n => inventarioOptions.nse.includes(n));
        if (validNse.length !== prev.nse.length) {
          updates.nse = validNse;
          changed = true;
        }
      }
      return changed ? { ...prev, ...updates } : prev;
    });
  }, [inventarioOptions]);

  // Year options with validation
  const yearInicioOptions = useMemo(() => {
    if (!catorcenasData?.years) return [];
    if (yearFin) return catorcenasData.years.filter(y => y <= yearFin);
    return catorcenasData.years;
  }, [catorcenasData, yearFin]);

  const yearFinOptions = useMemo(() => {
    if (!catorcenasData?.years) return [];
    if (yearInicio) return catorcenasData.years.filter(y => y >= yearInicio);
    return catorcenasData.years;
  }, [catorcenasData, yearInicio]);

  // Catorcena options
  const catorcenasInicioOptions = useMemo(() => {
    if (!catorcenasData?.data || !yearInicio) return [];
    const cats = catorcenasData.data.filter(c => c.a_o === yearInicio);
    if (yearInicio === yearFin && catorcenaFin) {
      return cats.filter(c => c.numero_catorcena <= catorcenaFin);
    }
    return cats;
  }, [catorcenasData, yearInicio, yearFin, catorcenaFin]);

  const catorcenasFinOptions = useMemo(() => {
    if (!catorcenasData?.data || !yearFin) return [];
    const cats = catorcenasData.data.filter(c => c.a_o === yearFin);
    if (yearInicio === yearFin && catorcenaInicio) {
      return cats.filter(c => c.numero_catorcena >= catorcenaInicio);
    }
    return cats;
  }, [catorcenasData, yearFin, yearInicio, catorcenaInicio]);

  // Mes options with validation
  const mesInicioOptions = useMemo(() => {
    const all = Array.from({ length: 12 }, (_, i) => i + 1);
    if (yearInicio && yearFin && yearInicio === yearFin && mesFin !== undefined) {
      return all.filter(m => m <= mesFin);
    }
    return all;
  }, [yearInicio, yearFin, mesFin]);

  const mesFinOptions = useMemo(() => {
    const all = Array.from({ length: 12 }, (_, i) => i + 1);
    if (yearInicio && yearFin && yearInicio === yearFin && mesInicio !== undefined) {
      return all.filter(m => m >= mesInicio);
    }
    return all;
  }, [yearInicio, yearFin, mesInicio]);

  // Get periods from selected range
  const availablePeriods = useMemo(() => {
    if (tipoPeriodo === 'mensual') {
      // Generate monthly periods
      if (!yearInicio || !yearFin || mesInicio === undefined || mesFin === undefined) return [];
      const periods: { id: number; a_o: number; numero_catorcena: number; fecha_inicio: string; fecha_fin: string; label: string }[] = [];
      let y = yearInicio, m = mesInicio;
      while (y < yearFin || (y === yearFin && m <= mesFin)) {
        const fechaIni = new Date(y, m - 1, 1);
        const fechaFinMes = new Date(y, m, 0);
        periods.push({
          id: y * 100 + m,
          a_o: y,
          numero_catorcena: m,
          fecha_inicio: fechaIni.toISOString().split('T')[0],
          fecha_fin: fechaFinMes.toISOString().split('T')[0],
          label: `${MESES[m - 1]} ${y}`,
        });
        m++;
        if (m > 12) { m = 1; y++; }
      }
      return periods;
    }

    // Catorcena mode
    if (!catorcenasData?.data || !yearInicio || !yearFin || !catorcenaInicio || !catorcenaFin) return [];

    return catorcenasData.data.filter(c => {
      if (c.a_o < yearInicio || c.a_o > yearFin) return false;
      if (c.a_o === yearInicio && c.numero_catorcena < catorcenaInicio) return false;
      if (c.a_o === yearFin && c.numero_catorcena > catorcenaFin) return false;
      return true;
    });
  }, [tipoPeriodo, catorcenasData, yearInicio, yearFin, catorcenaInicio, catorcenaFin, mesInicio, mesFin]);

  // Detect caras whose period is outside the current availablePeriods range
  // O cuyas fechas reales (inicio_periodo / fin_periodo) salen del rango global
  // de la solicitud (fechaInicio / fechaFin).
  const invalidCaras = useMemo(() => {
    if (caras.length === 0) return [];
    const rangeConfigured = tipoPeriodo === 'mensual'
      ? (yearInicio && yearFin && mesInicio !== undefined && mesFin !== undefined)
      : (yearInicio && yearFin && catorcenaInicio && catorcenaFin);
    if (!rangeConfigured) return [];

    const validKeys = new Set(availablePeriods.map(p => `${p.a_o}-${p.numero_catorcena}`));

    // Rango global: usado para verificar fechas exactas
    let rangoIni = '';
    let rangoFin = '';
    if (tipoPeriodo === 'mensual' && yearInicio && yearFin && mesInicio && mesFin) {
      rangoIni = `${yearInicio}-${String(mesInicio).padStart(2, '0')}-01`;
      const lastDay = new Date(yearFin, mesFin, 0).getDate();
      rangoFin = `${yearFin}-${String(mesFin).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`;
    } else if (catorcenasData?.data && yearInicio && yearFin && catorcenaInicio && catorcenaFin) {
      const ini = catorcenasData.data.find(c => c.a_o === yearInicio && c.numero_catorcena === catorcenaInicio);
      const fin = catorcenasData.data.find(c => c.a_o === yearFin && c.numero_catorcena === catorcenaFin);
      if (ini) rangoIni = String(ini.fecha_inicio).split('T')[0];
      if (fin) rangoFin = String(fin.fecha_fin).split('T')[0];
    }

    return caras.filter(c => {
      // Inválida si la (catorcena/mes, año) no está en el rango
      if (!validKeys.has(`${c.catorcenaYear}-${c.catorcenaNum}`)) return true;
      // O si las fechas reales del circuito se salen del rango global
      if (rangoIni && rangoFin && c.periodoInicio && c.periodoFin) {
        const ini = String(c.periodoInicio).split('T')[0];
        const fin = String(c.periodoFin).split('T')[0];
        if (ini < rangoIni || fin > rangoFin) return true;
      }
      return false;
    });
  }, [caras, availablePeriods, tipoPeriodo, yearInicio, yearFin, catorcenaInicio, catorcenaFin, mesInicio, mesFin, catorcenasData]);

  // Calculate fecha_inicio and fecha_fin from catorcenas or months
  const fechaInicio = useMemo(() => {
    if (tipoPeriodo === 'mensual') {
      if (!yearInicio || mesInicio === undefined) return '';
      return new Date(yearInicio, mesInicio - 1, 1).toISOString().split('T')[0];
    }
    if (!catorcenasData?.data || !yearInicio || !catorcenaInicio) return '';
    const cat = catorcenasData.data.find(c => c.a_o === yearInicio && c.numero_catorcena === catorcenaInicio);
    return cat ? cat.fecha_inicio : '';
  }, [tipoPeriodo, catorcenasData, yearInicio, catorcenaInicio, mesInicio]);

  const fechaFin = useMemo(() => {
    if (tipoPeriodo === 'mensual') {
      if (!yearFin || mesFin === undefined) return '';
      return new Date(yearFin, mesFin, 0).toISOString().split('T')[0];
    }
    if (!catorcenasData?.data || !yearFin || !catorcenaFin) return '';
    const cat = catorcenasData.data.find(c => c.a_o === yearFin && c.numero_catorcena === catorcenaFin);
    return cat ? cat.fecha_fin : '';
  }, [tipoPeriodo, catorcenasData, yearFin, catorcenaFin, mesFin]);

  // Add cara entry
  const handleAddCara = async () => {
    // Bloqueo: con autorización de dirección pendiente no se pueden AGREGAR
    // circuitos nuevos (editar uno existente sí, por eso el !editingCaraId).
    if (authBlocked && !editingCaraId) {
      showToast('Hay circuito(s) con autorización pendiente de DG/DCM. No puedes agregar nuevos circuitos hasta que dirección los apruebe o rechace.', 'error');
      return;
    }
    // Circuitos: NSE no es requerido (los inventarios del circuito ya están fijos).
    // UDC (aeropuerto AICM): su inventario NO tiene NSE — se detecta por cliente/tab
    // (esUDC) O por el propio artículo (CT-BLOQA-AICM-CDMX, etc.), así tampoco se exige.
    const esCircuitoNew = newCara.articulo ? !!parseCircuitoDigital(newCara.articulo.ItemCode) : false;
    const esArtUDCNew = newCara.articulo ? esArticuloUDC(newCara.articulo.ItemCode, newCara.articulo.ItemName) : false;
    // Campos obligatorios: se avisa cuál falta en vez de no hacer nada.
    {
      const faltan: string[] = [];
      if (!newCara.articulo) faltan.push('Operación');
      if (!newCara.estado) faltan.push('Plaza');
      if (!newCara.formato) faltan.push('Formato');
      if (!newCara.tipo) faltan.push('Tipo');
      if (tipoPeriodo === 'mensual' && (!newCara.periodo || !newCara.periodoInicioCustom || !newCara.periodoFinCustom)) faltan.push('Mes, fecha de inicio y fecha de fin');
      if (faltan.length) {
        alert(`Falta llenar: ${faltan.join(', ')}. Los campos con * son obligatorios.`);
        return;
      }
    }
    if (!newCara.articulo || !newCara.estado || !newCara.formato || !newCara.tipo) return;
    // Demo: NSE opcional (el inventario SANKOFA casi no trae NSE).
    if (zonaIncompleta(newCara.zonaMapa)) {
      showToast('Zona por mapa: agrega al menos un pin (o cambia a "Por campos").', 'error');
      return;
    }

    // Validar tarifa pública: si es 0, solo CT, BF/CF, IM, IN (intercambio) y
    // ESP/ES- pueden avanzar.
    const artCode = newCara.articulo.ItemCode?.toUpperCase() || '';
    const esCortesia = artCode.startsWith('CT');
    const esBonificacion = isBfCfArticle(artCode);
    const esImpresion = artCode.startsWith('IM');
    const esIntercambio = artCode.startsWith('IN');
    const esEspecial = isEspecialArticle(artCode);
    const esServicio = isServicioCFArticle(artCode);
    if (!isEditMode || !editingCaraId) {
      if (newCara.modoSeleccion === 'mapa' && newCara.inventarioIds.length === 0) {
        alert('Elige en el mapa al menos una cara para el circuito.');
        return;
      }
      if (newCara.modoSeleccion === 'disponibilidad' && (newCara.renta || 0) + (newCara.bonificacion || 0) <= 0) {
        alert('Escribe cuántas caras lleva el circuito.');
        return;
      }
    }
    if (newCara.modoTarifa !== 'inventario' && newCara.tarifaPublica <= 0 && !esCortesia && !esBonificacion && !esImpresion && !esIntercambio && !esEspecial && !esServicio) {
      alert('La tarifa pública no puede ser 0. Por favor ingresa una tarifa válida.');
      return;
    }

    // BF validation: if bonificacion > 0 on a regular RT article, require articuloBf
    const needsBfArticle = newCara.bonificacion > 0 && !esCortesia && !esBonificacion && !esImpresion && !esEspecial && !esServicio;
    if (needsBfArticle && !newCara.articuloBf) {
      alert('Captura la operación de renta antes de guardar (la bonificación se registra como su pareja BF-<clave>), o pon las caras de bonificación en 0.');
      return;
    }

    // No permitir bonificación sin renta (la bonif es ADICIONAL a la renta).
    // Excepción: artículos puros de bonificación (BF/CF/CT), servicios CF-#### y especiales que no requieren renta.
    if (newCara.bonificacion > 0 && newCara.renta <= 0 && !esCortesia && !esBonificacion && !esImpresion && !esEspecial && !esServicio) {
      alert('No puedes agregar bonificación sin tener al menos 1 cara de renta. Sube la renta o quita la bonificación.');
      return;
    }

    let catorcenaYear: number;
    let catorcenaNum: number;
    let periodoInicioVal: string;
    let periodoFinVal: string;

    if (tipoPeriodo === 'mensual') {
      // Mensual: month from dropdown + custom dates per cara (libres dentro del rango total)
      if (!newCara.periodo || !newCara.periodoInicioCustom || !newCara.periodoFinCustom) return;
      const [yearStr, mesStr] = newCara.periodo.split('-');
      catorcenaYear = parseInt(yearStr);
      catorcenaNum = parseInt(mesStr); // month number (1-12) for grouping
      periodoInicioVal = newCara.periodoInicioCustom;
      periodoFinVal = newCara.periodoFinCustom;
    } else {
      // Catorcena mode - supports range (inicio to fin)
      if (!newCara.periodo) return;
      const [yearStr, catStr] = newCara.periodo.split('-');
      catorcenaYear = parseInt(yearStr);
      catorcenaNum = parseInt(catStr);
      const periodInicio = availablePeriods.find(p => p.a_o === catorcenaYear && p.numero_catorcena === catorcenaNum);
      if (!periodInicio) return;
      periodoInicioVal = periodInicio.fecha_inicio;
      periodoFinVal = periodInicio.fecha_fin;
    }

    // Calculate descuento: if renta=100, bonif=10, then descuento is 10/(100+10) = 9.09%
    const totalCaras = newCara.renta + newCara.bonificacion;
    // Demo: el descuento lo captura el usuario (%) y se aplica a la suma de
    // tarifas de las caras apartadas. Sin bonificación.
    const descuento = (Number(newCara.descuento) || 0) / 100;
    // Al editar un circuito ya guardado no se vuelven a elegir caras: se toma su importe sin descuento.
    const caraEditada = editingCaraId ? caras.find(c => c.id === editingCaraId) : null;
    const brutoPrevio = caraEditada ? (caraEditada.importeBruto ?? (Number(caraEditada.descuento) < 100 ? caraEditada.precioTotal / (1 - (Number(caraEditada.descuento) || 0) / 100) : 0)) : 0;
    const importe = newCara.tarifasSel.length > 0 || !caraEditada
      ? importeConDescuento(newCara.tarifasSel, newCara.descuento)
      : importeConDescuento([brutoPrevio], newCara.descuento);
    const precioTotal = importe.neto;
    // When BF pair: save tarifa efectiva (inversión ÷ total caras) instead of raw tarifa pública
    const hasBfPair = newCara.bonificacion > 0 && !!newCara.articuloBf;
    const tarifaToSave = (hasBfPair && totalCaras > 0)
      ? precioTotal / totalCaras
      : newCara.tarifaPublica;

    // Evaluar estado de autorización con el backend
    // En modo edición, si solo cambiaron NSE o ciudad, mantener autorización original
    let autorizacion_dg: CaraEntry['autorizacion_dg'] = undefined;
    let autorizacion_dcm: CaraEntry['autorizacion_dcm'] = undefined;
    const editingOriginal = editingCaraId ? caras.find(c => c.id === editingCaraId) : null;
    const skipAuthEval = isEditMode && editingOriginal && (
      newCara.renta === editingOriginal.renta
      && newCara.bonificacion === editingOriginal.bonificacion
      && newCara.tarifaPublica === editingOriginal.tarifaPublica
      && newCara.formato === editingOriginal.formato
      && newCara.tipo === editingOriginal.tipo
      && newCara.articulo?.ItemCode === editingOriginal.articulo?.ItemCode
    );

    // Circuitos Digitales: aprobado automático (pending tabulador real)
    const esCircuito = !!(newCara.articulo && parseCircuitoDigital(newCara.articulo.ItemCode));
    // Cortesías no requieren autorización — se aprueban automáticamente
    if (esCortesia || esCircuito) {
      autorizacion_dg = 'aprobado';
      autorizacion_dcm = 'aprobado';
    } else if (skipAuthEval && editingOriginal) {
      // Solo cambió NSE/ciudad: conservar el estado mostrado ACTUAL (local), no el de BD
      autorizacion_dg = editingOriginal.autorizacion_dg ?? editingOriginal._originalDg;
      autorizacion_dcm = editingOriginal.autorizacion_dcm ?? editingOriginal._originalDcm;
    } else {
      try {
        const ciudadesStr = newCara.ciudades.length > 0
          ? newCara.ciudades.join(', ')
          : filteredCiudades.join(', ');

        const resultado = await solicitudesService.evaluarAutorizacion({
          ciudad: ciudadesStr,
          estado: newCara.estado,
          formato: newCara.formato,
          tipo: newCara.tipo,
          caras: newCara.renta,
          bonificacion: newCara.bonificacion,
          costo: precioTotal,
          tarifa_publica: newCara.tarifaPublica,
          articulo: newCara.articulo?.ItemCode || null,
          sap_database: esUDC ? 'UDC' : ((selectedCuic as any)?.sap_database ?? undefined),
        });
        autorizacion_dg = resultado.autorizacion_dg;
        autorizacion_dcm = resultado.autorizacion_dcm;

        // "Direcciones Aprobadas": si esta cara YA estaba aprobada en BD y la
        // edición no baja costo/caras (tolerancia 3% tarifa), conservar aprobado
        // en la pre-evaluación —igual que hará el backend al guardar—. Evita el
        // badge engañoso "Pend. DG" al solo incrementar caras/tarifa.
        if (isEditMode && editingOriginal) {
          const conservado = conservarAprobacionFront(
            { autorizacion_dg, autorizacion_dcm },
            { dg: editingOriginal._originalDg, dcm: editingOriginal._originalDcm, costo: editingOriginal._originalCosto, caras: editingOriginal._originalCaras },
            { costo: precioTotal, caras: newCara.renta, tarifa_publica: newCara.tarifaPublica }
          );
          autorizacion_dg = conservado.autorizacion_dg;
          autorizacion_dcm = conservado.autorizacion_dcm;
        }
      } catch (error: any) {
        console.error('[handleAddCara] Error evaluando autorización:', error?.response?.data || error?.message || error);
      }
    }

    // Build list of periods to create caras for (modo masivo: rango catorcena)
    const periodsToCreate: Array<{ catorcenaNum: number; catorcenaYear: number; periodoInicio: string; periodoFin: string }> = [];
    const isMasivoActivo = tipoPeriodo === 'catorcena' && modoMasivo && newCara.periodoFinCat && newCara.periodoFinCat !== newCara.periodo;

    if (isMasivoActivo) {
      // Range mode (catorcena, modo masivo): crear/actualizar una cara por catorcena
      const [yearFinStr, catFinStr] = newCara.periodoFinCat.split('-');
      const yearFin = parseInt(yearFinStr);
      const catFin = parseInt(catFinStr);
      const rangePeriods = availablePeriods.filter(p => {
        const key = p.a_o * 100 + p.numero_catorcena;
        return key >= catorcenaYear * 100 + catorcenaNum && key <= yearFin * 100 + catFin;
      }).sort((a, b) => (a.a_o * 100 + a.numero_catorcena) - (b.a_o * 100 + b.numero_catorcena));

      for (const p of rangePeriods) {
        periodsToCreate.push({ catorcenaNum: p.numero_catorcena, catorcenaYear: p.a_o, periodoInicio: p.fecha_inicio, periodoFin: p.fecha_fin });
      }
    } else {
      // Single period
      periodsToCreate.push({ catorcenaNum, catorcenaYear, periodoInicio: periodoInicioVal, periodoFin: periodoFinVal });
    }

    // Circuito Digital: unicidad por (CTO, plaza, catorcena/mes) — se permite repetir en periodos distintos
    const circuitoCheck = newCara.articulo ? parseCircuitoDigital(newCara.articulo.ItemCode) : null;
    if (circuitoCheck) {
      const conflictos = caras.filter(c => {
        if (editingCaraId && c.id === editingCaraId) return false;
        if (c.esBf) return false;
        if (!c.circuito) return false;
        if (c.circuito.cto !== circuitoCheck.cto || c.circuito.plazaCode !== circuitoCheck.plazaCode) return false;
        return periodsToCreate.some(p => p.catorcenaYear === c.catorcenaYear && p.catorcenaNum === c.catorcenaNum);
      });
      if (conflictos.length > 0) {
        const periodos = [...new Set(conflictos.map(c => `${c.catorcenaNum}/${c.catorcenaYear}`))].join(', ');
        alert(`Ya tienes el circuito ${circuitoCheck.ctoLabel} (${circuitoCheck.plazaLabel}) en ${tipoPeriodo === 'mensual' ? 'el(los) mes(es)' : 'la(s) catorcena(s)'} ${periodos}. Solo se puede incluir una vez por periodo.`);
        return;
      }
    }

    const tieneBfPair = newCara.bonificacion > 0 && newCara.articuloBf;
    const ciudadesToUse = newCara.ciudades.length > 0 ? newCara.ciudades : filteredCiudades;

    // grupo_masivo_id: identifica caras del mismo artículo+config a través de varias catorcenas
    // Si edita una cara que ya pertenece a un grupo masivo, preservar su grupo_masivo_id;
    // si crea/edita masivo (>1 periodo) sin grupo previo, generar uno nuevo
    const editingCaraExistente = editingCaraId ? caras.find(c => c.id === editingCaraId) : null;
    const grupoMasivoId = editingCaraExistente?.grupo_masivo_id
      ?? (periodsToCreate.length > 1 ? Math.floor(Date.now() / 1000) % 2000000000 : undefined);

    const newCaras: CaraEntry[] = [];
    for (const [idx, period] of periodsToCreate.entries()) {
      // Detectar si es circuito digital
      const circuitoInfo = newCara.articulo ? parseCircuitoDigital(newCara.articulo.ItemCode) : null;
      // Cada catorcena del rango necesita su PROPIO grupoRtBf para que el RT y BF de ese mes se emparejen
      const grupoRtBf = tieneBfPair ? (Date.now() + idx) % 2000000000 : undefined;

      // RT cara (renta) — se respeta tal cual lo puso el usuario
      // (para circuitos digitales: el form ajusta renta = total - bonif al cambiar bonif,
      //  asi que aqui no necesitamos volver a restar)
      const rentaRT = newCara.renta;
      newCaras.push({
        id: editingCaraId && idx === 0 ? editingCaraId : `${Date.now()}-${Math.random()}-rt-${idx}`,
        articulo: newCara.articulo!,
        estado: newCara.estado,
        ciudades: ciudadesToUse,
        plaza: newCara.plaza || newCara.estado,
        circuito: circuitoInfo || undefined,
        circuitoTotal: circuitoInfo ? (newCara.renta + newCara.bonificacion) : undefined,
        circuitoFlujo: circuitoInfo && circuitoFlujoContra ? circuitoFlujoContra.flujo : undefined,
        circuitoContraflujo: circuitoInfo && circuitoFlujoContra ? circuitoFlujoContra.contraflujo : undefined,
        formato: newCara.formato,
        tipo: newCara.tipo,
        nse: newCara.nse,
        catorcenaNum: period.catorcenaNum,
        disponibilidad: newCara.modoSeleccion === 'disponibilidad',
        catorcenaYear: period.catorcenaYear,
        periodoInicio: period.periodoInicio,
        periodoFin: period.periodoFin,
        horaInicio: newCara.tipo === 'Digital' ? newCara.horaInicio : undefined,
        horaFin: newCara.tipo === 'Digital' ? newCara.horaFin : undefined,
        zonaMapa: zonaParaGuardar(newCara.zonaMapa),
        renta: newCara.inventarioIds.length > 0 ? newCara.inventarioIds.length : rentaRT,
        bonificacion: 0,
        inventarioIds: newCara.inventarioIds,
        importeBruto: importe.bruto,
        tarifaPublica: newCara.modoTarifa === 'inventario' ? 0 : newCara.tarifaPublica,
        modoTarifa: newCara.modoTarifa,
        tarifaEfectiva: newCara.modoTarifa === 'inventario' ? 0 : tarifaToSave,
        descuento: descuento * 100,
        precioTotal,
        autorizacion_dg,
        autorizacion_dcm,
        // _original* refleja SOLO el estado guardado en BD (no la evaluación local).
        // Cara existente editada: conserva su valor de BD. Cara nueva: undefined.
        // Esto evita que una edición sin guardar bloquee la edición de los demás circuitos.
        _originalDg: editingCaraId ? editingOriginal?._originalDg : undefined,
        _originalDcm: editingCaraId ? editingOriginal?._originalDcm : undefined,
        // Preservar costo/caras de BD a través de ediciones en sesión, igual que
        // _originalDg/_originalDcm. Sin esto, tras la primera edición se perderían
        // (undefined→0) y la regla "Direcciones Aprobadas" conservaría aprobado
        // siempre, incluso al DECREMENTAR.
        _originalCosto: editingCaraId ? editingOriginal?._originalCosto : undefined,
        _originalCaras: editingCaraId ? editingOriginal?._originalCaras : undefined,
        grupo_rt_bf: grupoRtBf,
        grupo_masivo_id: grupoMasivoId,
      });

      // BF cara (bonificación) - only if articuloBf is selected
      if (grupoRtBf && newCara.articuloBf) {
        newCaras.push({
          id: `${Date.now()}-${Math.random()}-bf-${idx}`,
          articulo: newCara.articuloBf,
          estado: newCara.estado,
          ciudades: ciudadesToUse,
          plaza: newCara.plaza || newCara.estado,
          formato: newCara.formato,
          tipo: newCara.tipo,
          nse: newCara.nse,
          catorcenaNum: period.catorcenaNum,
          disponibilidad: newCara.modoSeleccion === 'disponibilidad',
          catorcenaYear: period.catorcenaYear,
          periodoInicio: period.periodoInicio,
          periodoFin: period.periodoFin,
          horaInicio: newCara.tipo === 'Digital' ? newCara.horaInicio : undefined,
          horaFin: newCara.tipo === 'Digital' ? newCara.horaFin : undefined,
          zonaMapa: zonaParaGuardar(newCara.zonaMapa),
          renta: newCara.bonificacion, // BF caras go in renta field
          bonificacion: 0,
          tarifaPublica: 0, // BF is free
          tarifaEfectiva: 0,
          descuento: 0,
          precioTotal: 0,
          autorizacion_dg, // BF inherits RT auth state
          autorizacion_dcm,
          // _original* = estado de BD (BF hereda el del RT existente; nueva = undefined)
          _originalDg: editingCaraId ? editingOriginal?._originalDg : undefined,
          _originalDcm: editingCaraId ? editingOriginal?._originalDcm : undefined,
          _originalCosto: editingCaraId ? editingOriginal?._originalCosto : undefined,
          _originalCaras: editingCaraId ? editingOriginal?._originalCaras : undefined,
          grupo_rt_bf: grupoRtBf,
          grupo_masivo_id: grupoMasivoId,
          esBf: true,
        });
      }
    }

    // Add or update caras, then recalculate DG contamination from originals
    setCaras(prev => {
      let updated: CaraEntry[];
      if (editingCaraId && isMasivoActivo) {
        // Edición MASIVA: reemplazar todas las caras del mismo articulo dentro del rango Cat ini-fin
        const editingCara = prev.find(c => c.id === editingCaraId);
        if (!editingCara) return prev;
        const articuloCode = editingCara.articulo.ItemCode;
        const articuloBfCode = editingCara.grupo_rt_bf
          ? prev.find(c => c.grupo_rt_bf === editingCara.grupo_rt_bf && c.esBf)?.articulo.ItemCode
          : null;
        // Catorcenas del rango (year*100 + cat)
        const rangoKeys = new Set(periodsToCreate.map(p => p.catorcenaYear * 100 + p.catorcenaNum));
        // Quitar las viejas que matchean (RT y BF del mismo articulo en el rango)
        updated = prev.filter(c => {
          const key = c.catorcenaYear * 100 + c.catorcenaNum;
          if (!rangoKeys.has(key)) return true;
          const codeMatch = c.articulo.ItemCode === articuloCode || (articuloBfCode && c.articulo.ItemCode === articuloBfCode);
          return !codeMatch;
        });
        // Agregar las nuevas (RT + BF si aplica)
        updated.push(...newCaras);
      } else if (editingCaraId) {
        const editingCara = prev.find(c => c.id === editingCaraId);
        // Replace RT cara
        updated = prev.map(c => c.id === editingCaraId ? newCaras[0] : c);
        // If editing a RT/BF pair, remove old BF and add new BF (if any)
        if (editingCara?.grupo_rt_bf) {
          updated = updated.filter(c => !(c.esBf && c.grupo_rt_bf === editingCara.grupo_rt_bf && c.catorcenaNum === editingCara.catorcenaNum && c.catorcenaYear === editingCara.catorcenaYear));
        }
        // Add new BF caras (from newCaras[1+])
        const bfCaras = newCaras.filter(c => c.esBf);
        if (bfCaras.length > 0) updated.push(...bfCaras);
      } else {
        updated = [...prev, ...newCaras];
      }
      // Mostrar el estado REAL/local de cada circuito en su badge (autorizacion_*),
      // SIN tocar _original* (que refleja solo lo guardado en BD y gobierna el bloqueo).
      // Así, editar un circuito a "pendiente" no congela la edición de los demás
      // hasta que se guarde. La contaminación DG se aplica al guardar (backend).
      return updated;
    });
    const wasEditing = !!editingCaraId;
    if (editingCaraId) setEditingCaraId(null);

    if (wasEditing) {
      setTimeout(() => circuitTableRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 100);
    }

    // Auto expand all catorcenas created
    setExpandedCatorcenas(prev => {
      const next = new Set(prev);
      for (const c of newCaras) next.add(`${c.catorcenaYear}-${c.catorcenaNum}`);
      return next;
    });

    // Keep filter values intact, only reset quantities and period
    setNewCara({
      ...newCara,
      periodo: '',
      periodoFinCat: '',
      periodoInicioCustom: '',
      periodoFinCustom: '',
      renta: 0,
      bonificacion: 0,
      articuloBf: null,
      inventarioIds: [],
      tarifasSel: [],
      // Keep articulo, estado, ciudades, formato, tipo, nse, tarifaPublica, descuento, modoSeleccion
    });
  };

  // Clear all new cara fields
  const handleClearNewCara = () => {
    setNewCara({
      articulo: null,
      plaza: '',
      estado: '',
      ciudades: [],
      formato: '',
      tipo: '',
      nse: [],
      periodo: '',
      periodoFinCat: '',
      periodoInicioCustom: '',
      periodoFinCustom: '',
      horaInicio: '',
      horaFin: '',
      zonaMapa: null as string | null,
      renta: 0,
      bonificacion: 0,
      tarifaPublica: 0,
      modoTarifa: 'inventario',
      descuento: 0,
      modoSeleccion: 'disponibilidad' as ModoSeleccion,
      inventarioIds: [],
      tarifasSel: [],
      articuloBf: null,
    });
  };

  // Remove cara
  const handleRemoveCara = (id: string) => {
    const cara = caras.find(c => c.id === id);
    if (!cara) return;

    // Si modoMasivo está ON y la cara pertenece a un grupo masivo, eliminar TODO el grupo
    // (incluye sus pares RT/BF)
    if (modoMasivo && cara.grupo_masivo_id) {
      const grupoSize = caras.filter(c => c.grupo_masivo_id === cara.grupo_masivo_id && !c.esBf).length;
      if (grupoSize > 1) {
        const ok = window.confirm(
          `Modo masivo ON: esta cara pertenece a un grupo de ${grupoSize} catorcenas.\n\n` +
          `Aceptar = eliminar TODO el grupo masivo (RT + BF de ${grupoSize} catorcenas)\n` +
          `Cancelar = no eliminar nada`
        );
        if (!ok) return;
        setCaras(caras.filter(c => c.grupo_masivo_id !== cara.grupo_masivo_id));
        if (editingCaraId === id) setEditingCaraId(null);
        return;
      }
    }

    // If RT/BF pair, remove both
    if (cara.grupo_rt_bf) {
      setCaras(caras.filter(c => !(c.grupo_rt_bf === cara.grupo_rt_bf && c.catorcenaNum === cara.catorcenaNum && c.catorcenaYear === cara.catorcenaYear)));
    } else {
      setCaras(caras.filter(c => c.id !== id));
    }
    if (editingCaraId === id) {
      setEditingCaraId(null);
    }
  };

  // ── Selección masiva de circuitos ──────────────────────────────────────────
  // Permite seleccionar 1, varios circuitos o una catorcena completa y eliminarlos
  // en lote (misma acción que el bote de basura individual: arrastra pares RT/BF).
  const toggleCaraSelection = (id: string) => {
    setSelectedCaraIds(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  // Selecciona / deselecciona todos los circuitos de una catorcena (items del grupo)
  const toggleCatorcenaSelection = (items: CaraEntry[]) => {
    const ids = items.map(c => c.id);
    setSelectedCaraIds(prev => {
      const next = new Set(prev);
      const allSelected = ids.length > 0 && ids.every(id => next.has(id));
      if (allSelected) ids.forEach(id => next.delete(id));
      else ids.forEach(id => next.add(id));
      return next;
    });
  };

  // Elimina en lote todas las caras seleccionadas. Reutiliza la lógica del borrado
  // individual: si una cara tiene par RT/BF, se elimina también su pareja.
  // Abre el modal de confirmación estilizado antes de borrar.
  const handleBulkRemove = () => {
    if (selectedCaraIds.size === 0) return;

    const toRemove = new Set<string>();
    selectedCaraIds.forEach(id => {
      const cara = caras.find(c => c.id === id);
      if (!cara) return;
      if (cara.grupo_rt_bf) {
        caras
          .filter(c => c.grupo_rt_bf === cara.grupo_rt_bf && c.catorcenaNum === cara.catorcenaNum && c.catorcenaYear === cara.catorcenaYear)
          .forEach(c => toRemove.add(c.id));
      } else {
        toRemove.add(id);
      }
    });

    const cuenta = caras.filter(c => selectedCaraIds.has(c.id) && !c.esBf).length || selectedCaraIds.size;
    const tienePareja = toRemove.size > selectedCaraIds.size;

    setBulkDeleteModal({
      isOpen: true,
      count: cuenta,
      tienePareja,
      onConfirm: () => {
        setCaras(prev => prev.filter(c => !toRemove.has(c.id)));
        if (editingCaraId && toRemove.has(editingCaraId)) setEditingCaraId(null);
        setSelectedCaraIds(new Set());
        setBulkDeleteModal(prev => ({ ...prev, isOpen: false }));
      },
    });
  };

  // Reenviar a autorización un circuito rechazado: re-evalúa criterios con los
  // datos actuales (sin editar) y lo deja en pendiente/aprobado. Al guardar, el
  // backend lo persiste y vuelve a crear la tarea de autorización si quedó pendiente.
  const handleReenviarAutorizacion = async (id: string) => {
    const cara = caras.find(c => c.id === id);
    if (!cara) return;
    // Reenvío tras corrección: forzar 'pendiente' independiente del evaluador.
    // Feedback Jos 2026-07-17.
    const eraCorreccion = cara.autorizacion_dg === 'correccion';
    try {
      const resultado = await solicitudesService.evaluarAutorizacion({
        ciudad: cara.ciudades.join(', '),
        estado: cara.estado,
        formato: cara.formato,
        tipo: cara.tipo,
        caras: cara.renta,
        bonificacion: cara.bonificacion,
        costo: cara.precioTotal,
        tarifa_publica: cara.tarifaPublica,
        articulo: cara.articulo?.ItemCode || null,
        sap_database: esUDC ? 'UDC' : ((selectedCuic as any)?.sap_database ?? undefined),
      });
      const nuevoDg = eraCorreccion ? 'pendiente' : resultado.autorizacion_dg;
      // Solo se actualiza autorizacion_* (badge/local). _original* se mantiene
      // (estado de BD) para no interferir con el bloqueo de edición.
      setCaras(prev => prev.map(c => c.id === id
        ? { ...c, autorizacion_dg: nuevoDg, autorizacion_dcm: resultado.autorizacion_dcm }
        : c));
      const irAuth = nuevoDg === 'pendiente' || resultado.autorizacion_dcm === 'pendiente';
      showToast(irAuth ? 'Circuito reenviado a autorización' : 'Circuito reprocesado: ya no requiere autorización', 'success');
    } catch {
      showToast('No se pudo reenviar a autorización', 'error');
    }
  };

  // Edit cara - loads cara data into form. If RT/BF pair, load both.
  const handleEditCara = (cara: CaraEntry) => {
    // If this is a BF row, find and edit the RT row instead
    if (cara.esBf && cara.grupo_rt_bf) {
      const rtCara = caras.find(c => c.grupo_rt_bf === cara.grupo_rt_bf && !c.esBf && c.catorcenaNum === cara.catorcenaNum && c.catorcenaYear === cara.catorcenaYear);
      if (rtCara) { handleEditCara(rtCara); return; }
    }

    // Find BF pair if exists
    const bfPair = cara.grupo_rt_bf ? caras.find(c => c.grupo_rt_bf === cara.grupo_rt_bf && c.esBf && c.catorcenaNum === cara.catorcenaNum && c.catorcenaYear === cara.catorcenaYear) : null;

    setEditingCaraId(cara.id);

    // Si la cara pertenece a un grupo masivo y modoMasivo está ON, popular el rango completo
    // del grupo para que al guardar la edición se propague a todas las caras del grupo
    let periodoIni = `${cara.catorcenaYear}-${cara.catorcenaNum}`;
    let periodoFin = '';
    if (cara.grupo_masivo_id && modoMasivo) {
      const grupoCaras = caras.filter(c => c.grupo_masivo_id === cara.grupo_masivo_id && !c.esBf);
      if (grupoCaras.length > 1) {
        const sorted = [...grupoCaras].sort((a, b) =>
          (a.catorcenaYear * 100 + a.catorcenaNum) - (b.catorcenaYear * 100 + b.catorcenaNum)
        );
        periodoIni = `${sorted[0].catorcenaYear}-${sorted[0].catorcenaNum}`;
        const last = sorted[sorted.length - 1];
        periodoFin = `${last.catorcenaYear}-${last.catorcenaNum}`;
      }
    }

    setNewCara({
      articulo: cara.articulo,
      plaza: cara.plaza || cara.estado,
      estado: cara.estado,
      ciudades: cara.ciudades,
      formato: cara.formato,
      tipo: cara.tipo as 'Tradicional' | 'Digital' | '',
      nse: cara.nse,
      periodo: periodoIni,
      periodoFinCat: periodoFin,
      // <input type="date"> espera 'YYYY-MM-DD'; truncamos por si viene como ISO completo
      periodoInicioCustom: tipoPeriodo === 'mensual' ? String(cara.periodoInicio || '').slice(0, 10) : '',
      periodoFinCustom: tipoPeriodo === 'mensual' ? String(cara.periodoFin || '').slice(0, 10) : '',
      horaInicio: cara.horaInicio || '',
      horaFin: cara.horaFin || '',
      zonaMapa: cara.zonaMapa ?? null,
      renta: cara.renta,
      bonificacion: bfPair ? bfPair.renta : cara.bonificacion,
      tarifaPublica: cara.tarifaPublica,
      modoTarifa: cara.modoTarifa ?? 'inventario',
      descuento: Number(cara.descuento) || 0,
      modoSeleccion: (cara.disponibilidad ? 'disponibilidad' : 'mapa') as ModoSeleccion,
      inventarioIds: cara.inventarioIds || [],
      tarifasSel: [],
      articuloBf: bfPair ? bfPair.articulo : null,
    });
    setTimeout(() => circuitFormRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 100);
  };

  // Cancel editing
  const handleCancelEdit = () => {
    setEditingCaraId(null);
    setTimeout(() => circuitTableRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 100);
    setNewCara({
      articulo: null,
      plaza: '',
      estado: '',
      ciudades: [],
      formato: '',
      tipo: '',
      nse: [],
      periodo: '',
      periodoFinCat: '',
      periodoInicioCustom: '',
      periodoFinCustom: '',
      horaInicio: '',
      horaFin: '',
      zonaMapa: null as string | null,
      renta: 0,
      bonificacion: 0,
      tarifaPublica: 0,
      modoTarifa: 'inventario',
      descuento: 0,
      modoSeleccion: 'disponibilidad' as ModoSeleccion,
      inventarioIds: [],
      tarifasSel: [],
      articuloBf: null,
    });
  };

  // Helper to format date for display — parsea YYYY-MM-DD directo del string
  // para evitar timezone shift en MX (UTC-6)
  const formatDateShort = (dateStr: string) => {
    const m = String(dateStr).match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (m) {
      const meses = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
      const month = parseInt(m[2]) - 1;
      if (month >= 0 && month < 12) return `${parseInt(m[3])} ${meses[month]} ${m[1]}`;
    }
    const d = new Date(dateStr);
    if (isNaN(d.getTime())) return dateStr;
    return d.toLocaleDateString('es-MX', { day: 'numeric', month: 'short', year: 'numeric' });
  };

  // Group caras by period (catorcena number or month number)
  const groupedCaras = useMemo(() => {
    const groups: Record<string, CaraEntry[]> = {};
    caras.forEach(cara => {
      const key = `${cara.catorcenaYear}-${cara.catorcenaNum}`;
      if (!groups[key]) groups[key] = [];
      groups[key].push(cara);
    });
    return Object.entries(groups).sort((a, b) => {
      const [yearA, catA] = a[0].split('-').map(Number);
      const [yearB, catB] = b[0].split('-').map(Number);
      if (yearA !== yearB) return yearA - yearB;
      return catA - catB;
    });
  }, [caras]);

  // Helper to get period label from group key
  const getPeriodLabel = (key: string) => {
    const [year, num] = key.split('-');
    if (tipoPeriodo === 'mensual') {
      const m = parseInt(num);
      return `${MESES[m - 1] || `Mes ${num}`} ${year}`;
    }
    return `Cat ${num} / ${year}`;
  };

  // Autorización bloqueada: en edición, si hay circuitos guardados pendientes no se
  // puede editar/eliminar (ni en lote). Mismo criterio que el botón individual.
  const authBlocked = useMemo(
    () => isEditMode && caras.some(c => c._originalDg === 'pendiente' || c._originalDcm === 'pendiente'),
    [isEditMode, caras]
  );

  // Toggle catorcena expansion
  const toggleCatorcena = (key: string) => {
    setExpandedCatorcenas(prev => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  // Calculate totals
  const totals = useMemo(() => {
    const totalRenta = caras.reduce((acc, c) => acc + (c.esBf ? 0 : c.renta), 0);
    const totalBonificacion = caras.reduce((acc, c) => acc + (c.esBf ? c.renta : c.bonificacion), 0);
    const totalPrecio = caras.reduce((acc, c) => acc + c.precioTotal, 0);
    const totalCarasAll = totalRenta + totalBonificacion;
    // Tarifa Efectiva = Inversión Total / Total Caras (renta + bonificación)
    const tarifaEfectiva = totalCarasAll > 0 ? totalPrecio / totalCarasAll : 0;
    // Regla: si el total global es impar, todas requieren autorización DG
    const totalCarasImpar = totalCarasAll > 0 && totalCarasAll % 2 !== 0;
    // Si TODAS las caras son puente peatonal, los labels dicen "Puentes" en vez de "Caras"
    const allPuentePeatonal = caras.length > 0 && caras.every(c => (c.formato || '').toUpperCase().includes('PUENTE PEATONAL'));
    const totalBruto = caras.reduce((acc, c) => acc + (c.importeBruto ?? c.precioTotal), 0);
    const totalDescuento = Math.max(0, totalBruto - totalPrecio);
    return { totalRenta, totalBonificacion, totalCaras: totalRenta, totalPrecio, totalBruto, totalDescuento, tarifaEfectiva, totalCarasImpar, allPuentePeatonal };
  }, [caras]);

  // Handle file upload
  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      setArchivoFile(file);
      setArchivo(file.name);
    }
  };

  // Create mutation
  const createMutation = useMutation({
    mutationFn: (data: any) => solicitudesService.create(esDisponibilidad ? { ...data, crear_disponibilidad: true } : { ...data, crear_propuesta: true }),
    onSuccess: (response: any) => {
      queryClient.invalidateQueries({ queryKey: ['solicitudes'] });
      queryClient.invalidateQueries({ queryKey: ['solicitudes-stats'] });
      queryClient.invalidateQueries({ queryKey: ['propuestas'] });

      // Check for pending authorizations and show appropriate toast
      if (response?.autorizacion?.tienePendientes) {
        const total = (response.autorizacion.pendientesDg || 0) + (response.autorizacion.pendientesDcm || 0);
        showToast(esDisponibilidad
          ? `Disponibilidad creada. ${total} cara(s) requieren autorización de DG/DCM antes de pasar a Propuestas.`
          : `Propuesta creada. ${total} cara(s) requieren autorización de DG/DCM.`, 'warning');
      } else {
        showToast(esDisponibilidad ? 'Disponibilidad creada: el switch quedó encendido' : (response?.message || 'Propuesta creada'), 'success');
      }

      onCreated?.(response);
      onClose();
      resetForm();
    },
    onError: (err: any) => {
      const msg = err?.response?.data?.error || err?.message || 'No se pudo crear';
      showToast(msg, 'error');
    },
    onSettled: () => { isSubmittingRef.current = false; },
  });

  // Update mutation
  const updateMutation = useMutation({
    mutationFn: (data: any) => solicitudesService.update(editSolicitudId!, data),
    onSuccess: (response: any) => {
      queryClient.invalidateQueries({ queryKey: ['solicitudes'] });
      queryClient.invalidateQueries({ queryKey: ['solicitudes-stats'] });
      queryClient.invalidateQueries({ queryKey: ['solicitud-edit', editSolicitudId] });

      // Check for pending authorizations and show appropriate toast
      if (response?.autorizacion?.tienePendientes) {
        const total = (response.autorizacion.pendientesDg || 0) + (response.autorizacion.pendientesDcm || 0);
        showToast(`Propuesta actualizada. ${total} cara(s) requieren autorización de DG/DCM.`, 'warning');
      } else {
        showToast('Propuesta actualizada exitosamente', 'success');
      }

      onClose();
      resetForm();
    },
    // Feedback 2026-08-27: sin onError el 400 del back se comia en silencio.
    // Como la Nota de Direccion se crea antes del update (handleNotaDireccionConfirm),
    // el usuario percibia "guardo pero no avanzo" — ahora al menos ve el motivo.
    onError: (err: any) => {
      const msg = err?.response?.data?.error || err?.message || 'No se pudo actualizar la propuesta';
      showToast(msg, 'error');
    },
    onSettled: () => { isSubmittingRef.current = false; },
  });

  // Reset form
  const resetForm = () => {
    isSubmittingRef.current = false;
    clearDraft();
    draftRestoredRef.current = false;
    setRestoredFromDraft(false);
    setStep(1);
    setSelectedCuic(null);
    setSelectedAsignados([]);
    setNombreCampania('');
    setDescripcion('');
    setNotas('');
    setTipoPeriodo('catorcena');
    setYearInicio(undefined);
    setYearFin(undefined);
    setCatorcenaInicio(undefined);
    setCatorcenaFin(undefined);
    setMesInicio(undefined);
    setMesFin(undefined);
    setCaras([]);
    if (archivo && archivo.startsWith('blob:')) {
      URL.revokeObjectURL(archivo);
    }
    setArchivo(null);
    setArchivoFile(null);
    setTipoArchivo(null);
    setImu(false);
    setExpandedCatorcenas(new Set());
    setSelectedCaraIds(new Set());
  };

  // Handle submit
  const handleSubmit = async () => {
    if (isSubmittingRef.current) return;
    if (!selectedCuic || caras.length === 0 || !fechaInicio || !fechaFin || selectedAsignados.length === 0) {
      return;
    }
    isSubmittingRef.current = true;
    if (invalidCaras.length > 0) {
      showToast('Hay circuitos con fechas fuera del rango de campaña. Corrígelos antes de guardar.', 'error');
      return;
    }

    // No permitir guardar si quedan circuitos rechazados o en correccion sin
    // resolver. El usuario debe editarlos o usar "Reenviar a autorizacion" en
    // TODOS antes de guardar. Feedback 2026-08-27: antes solo se bloqueaba
    // 'rechazado' — dejaba pasar 'correccion' y el update aparentaba avanzar
    // pero los circuitos quedaban en el mismo estatus previo.
    const bloqueadas = caras.filter(c =>
      c.autorizacion_dg === 'rechazado' || c.autorizacion_dcm === 'rechazado' ||
      c.autorizacion_dg === 'correccion' || c.autorizacion_dcm === 'correccion'
    );
    if (bloqueadas.length > 0) {
      const rech = bloqueadas.filter(c => c.autorizacion_dg === 'rechazado' || c.autorizacion_dcm === 'rechazado').length;
      const corr = bloqueadas.filter(c => c.autorizacion_dg === 'correccion' || c.autorizacion_dcm === 'correccion').length;
      const partes: string[] = [];
      if (rech > 0) partes.push(`${rech} rechazado(s)`);
      if (corr > 0) partes.push(`${corr} en correccion`);
      showToast(`Tienes ${partes.join(' y ')} sin resolver. Editalos o usa "Reenviar a autorizacion" antes de guardar.`, 'error');
      isSubmittingRef.current = false;
      return;
    }

    // Si hay archivo nuevo (File), subirlo primero a Spaces
    let archivoUrl = archivo;
    if (archivoFile) {
      try {
        const uploaded = await uploadsService.uploadFile(archivoFile, 'solicitudes');
        archivoUrl = uploaded.url;
      } catch (err) {
        showToast('Error al subir el archivo', 'error');
        isSubmittingRef.current = false;
        return;
      }
    }

    // Resolver cliente.id real desde el CUIC + sap_database. El SAPCuicItem
    // solo trae CUIC (que puede duplicarse entre filas de cliente), por eso
    // hacemos lookup local para mandar el cliente.id correcto al back.
    let resolvedClienteId: number;
    try {
      const resolved = await clientesService.resolveByCuic(selectedCuic.CUIC, (selectedCuic as any).sap_database || null);
      resolvedClienteId = resolved.id;
    } catch (err) {
      showToast(`No se pudo resolver el cliente con ID ${selectedCuic.CUIC}. Verifica que exista en Clientes.`, 'error');
      isSubmittingRef.current = false;
      return;
    }

    const data = {
      cliente_id: resolvedClienteId,
      cuic: selectedCuic.CUIC,
      razon_social: selectedCuic.T0_U_RazonSocial,
      unidad_negocio: selectedCuic.T1_U_UnidadNegocio,
      marca_id: selectedCuic.T1_U_IDMarca,
      marca_nombre: selectedCuic.T2_U_Marca,
      asesor: selectedCuic.ASESOR_U_Asesor,
      producto_id: selectedCuic.T2_U_IDProducto,
      producto_nombre: selectedCuic.T2_U_Producto,
      agencia: selectedCuic.T0_U_Agencia,
      categoria_id: selectedCuic.T2_U_IDCategoria,
      categoria_nombre: selectedCuic.T2_U_Categoria,
      card_code: selectedCuic.ACA_U_SAPCode,
      salesperson_code: selectedCuic.ASESOR_U_SAPCode_Original,
      sap_database: (selectedCuic as any).sap_database || null,
      nombre_campania: nombreCampania,
      descripcion,
      notas,
      articulo: caras[0]?.articulo.ItemCode || '',
      asignados: selectedAsignados.map(u => ({ id: u.id, nombre: u.nombre })),
      fecha_inicio: fechaInicio,
      fecha_fin: fechaFin,
      tipo_periodo: tipoPeriodo,
      archivo: archivoUrl || undefined,
      tipo_archivo: tipoArchivo || undefined,
      IMU: imu,
      caras: caras.map(c => {
        // Si el artículo principal es BF- o CF- (bonif real, no CF-#### servicio),
        // tratarlo como bonificación pura aunque no sea par RT/BF formal.
        const articuloUp = (c.articulo?.ItemCode || '').toUpperCase();
        const isBonifArt = isBfCfArticle(articuloUp);
        const treatAsBf = c.esBf || isBonifArt;
        return ({
        // ID real de BD (undefined si la cara es nueva agregada localmente).
        // Al back le sirve para hacer diff-based: si viene id, se actualiza en
        // sitio; si no, se crea. Antes se mandaba todo sin id y el back hacía
        // delete-all+recreate, lo que borraba líneas cuando el front (por
        // cualquier bug) omitía una — bug reportado por Jos 2026-07-29.
        id: c._dbId,
        // Zona por mapa: los pines sustituyen a los municipios.
        ciudad: zonaParaGuardar(c.zonaMapa) ? '' : c.ciudades.join(', '),
        zona_mapa: zonaParaGuardar(c.zonaMapa),
        // Mandamos la plaza (ej. "GUADALAJARA") como `estado` porque el backend
        // guarda este campo en `solicitudCaras.estados` y la UI de propuestas
        // espera plazas (no estados). El campo `c.estado` ("Jalisco") solo se usa
        // internamente en el form de solicitud para filtrar ciudades.
        estado: c.plaza || c.estado,
        tipo: c.tipo,
        flujo: 'Ambos',
        bonificacion: treatAsBf ? c.renta : c.bonificacion,
        caras: treatAsBf ? 0 : c.renta,
        nivel_socioeconomico: c.nse.join(','),
        formato: c.formato,
        costo: c.precioTotal,
        tarifa_publica: c.modoTarifa === 'inventario' ? 0 : c.tarifaPublica,
        inventario_ids: c._dbId || c.disponibilidad ? undefined : c.inventarioIds,
        disponibilidad: !!c.disponibilidad,
        modo_tarifa: c.modoTarifa ?? null,
        inicio_periodo: c.periodoInicio,
        fin_periodo: c.periodoFin,
        // Horario diario solo para circuitos digitales (feature Horario inicio/fin).
        hora_inicio: c.tipo === 'Digital' ? (c.horaInicio || undefined) : undefined,
        hora_fin: c.tipo === 'Digital' ? (c.horaFin || undefined) : undefined,
        // Para circuito: si la renta es < total del circuito, distribuir flujo/contraflujo
        // proporcionalmente respetando los topes del circuito
        caras_flujo: treatAsBf ? 0 : (() => {
          // Mensual = todo a Flujo (Gran Formato)
          if (tipoPeriodo === 'mensual') return c.renta;
          if (c.circuitoFlujo != null && c.circuitoContraflujo != null) {
            const totalCirc = c.circuitoFlujo + c.circuitoContraflujo;
            if (totalCirc > 0 && c.renta < totalCirc) {
              let flujoCalc = Math.round(c.renta * c.circuitoFlujo / totalCirc);
              flujoCalc = Math.min(flujoCalc, c.circuitoFlujo);
              let contraCalc = Math.min(c.renta - flujoCalc, c.circuitoContraflujo);
              return c.renta - contraCalc;
            }
            return c.circuitoFlujo;
          }
          return Math.ceil(c.renta / 2);
        })(),
        caras_contraflujo: treatAsBf ? 0 : (() => {
          // Mensual = sin Contraflujo
          if (tipoPeriodo === 'mensual') return 0;
          if (c.circuitoFlujo != null && c.circuitoContraflujo != null) {
            const totalCirc = c.circuitoFlujo + c.circuitoContraflujo;
            if (totalCirc > 0 && c.renta < totalCirc) {
              let flujoCalc = Math.round(c.renta * c.circuitoFlujo / totalCirc);
              flujoCalc = Math.min(flujoCalc, c.circuitoFlujo);
              return Math.min(c.renta - flujoCalc, c.circuitoContraflujo);
            }
            return c.circuitoContraflujo;
          }
          return Math.floor(c.renta / 2);
        })(),
        descuento: c.descuento,
        articulo: c.articulo.ItemCode,
        autorizacion_dg: c.autorizacion_dg,
        autorizacion_dcm: c.autorizacion_dcm,
        grupo_rt_bf: c.grupo_rt_bf || null,
        grupo_masivo_id: c.grupo_masivo_id || null,
        });
      }),
    };

    if (isEditMode) {
      // Al Guardar cambios en edición: si HAY autorización pendiente (current
      // en el form O original en BD), cada save re-envía la autorización.
      // Pedir Nota Dirección obligatoria antes de mandar el update.
      // Antes solo se miraba c.autorizacion_dg current — dejaba fuera el caso
      // frecuente de una solicitud con circuitos ya 'pendiente' de antes que
      // el usuario re-edita (feedback de Jos 2026-07-09).
      // Ajuste 2026-08-31: quitado el chequeo de `_originalDg === 'correccion'`
      // — daba falso positivo cuando el usuario resolvia la correccion (bajaba
      // caras/tarifa para salir del rango de autorizacion). El estado final ya
      // se reflejaba en `c.autorizacion_dg` como 'aprobado' pero seguiamos
      // pidiendo la nota. La condicion sobre `autorizacion_dg` current cubre
      // los casos donde tras el recalculo la cara se queda en correccion.
      const dgPending = caras.some(c =>
        c.autorizacion_dg === 'pendiente' ||
        c.autorizacion_dg === 'correccion' ||
        (c as any)._originalDg === 'pendiente'
      );
      const dcmPending = caras.some(c => c.autorizacion_dcm === 'pendiente' || (c as any)._originalDcm === 'pendiente');
      if (AUTORIZACIONES_DIRECCION_ENABLED && (dgPending || dcmPending)) {
        setPendingUpdateData(data);
        setPendingAuthTipo(dgPending && dcmPending ? 'ambas' : dgPending ? 'dg' : 'dcm');
        setShowNotaDireccionModal(true);
        isSubmittingRef.current = false;
        return;
      }
      updateMutation.mutate(data);
    } else {
      createMutation.mutate(data);
    }
  };

  // Confirm handler del mini-modal Nueva Nota Dirección — POST la nota y luego
  // dispara el update. Si la nota falla, no se envía el update.
  const handleNotaDireccionConfirm = async (texto: string) => {
    // Blindaje: la Nota de Dirección es obligatoria al mandar a autorización.
    // Si falta el id, avisar en vez de quedarse sin hacer nada en silencio.
    if (!editSolicitudId || !pendingUpdateData) {
      showToast('No se pudo registrar la Nota de Dirección (falta información de la propuesta). Recarga e intenta de nuevo.', 'error');
      return;
    }
    await notasDireccionService.create(editSolicitudId, texto);
    setShowNotaDireccionModal(false);
    isSubmittingRef.current = true;
    updateMutation.mutate(pendingUpdateData);
    setPendingUpdateData(null);
    setPendingAuthTipo(null);
  };

  // Populate form when editing
  useEffect(() => {
    if (isEditMode && editSolicitudData && cuicDataRaw && catorcenasData?.data && !editFormPopulatedRef.current) {
      editFormPopulatedRef.current = true;
      const sol = editSolicitudData.solicitud;

      // Find the CUIC item from local DB data.
      // cliente.id es la única clave verdaderamente única: CUIC y card_code pueden
      // repetirse cuando un mismo cliente legal (razon social) tiene varias marcas
      // (ej. FRABEL/LOREAL CUIC 5171 y FRABEL/MAYBELLINE CUIC 5177 comparten card_code).
      // Por eso priorizamos cliente_id antes que cualquier otro identificador.
      const solClienteId = sol.cliente_id || null;
      const solCuic = sol.cuic ? parseInt(sol.cuic, 10) : null;
      const solSapDb = sol.sap_database || null;
      const solCardCode = sol.card_code || null;
      const solRazonSocial = sol.razon_social || null;
      const cuicItem =
        // Best match: cliente_id (único por cliente en BD)
        (solClienteId ? cuicDataRaw.find(c => c.id === solClienteId) : null)
        // Fallback: card_code + sap_database
        || (solCardCode && solSapDb ? cuicDataRaw.find(c => c.ACA_U_SAPCode === solCardCode && c.sap_database === solSapDb) : null)
        // Fallback: card_code only
        || (solCardCode ? cuicDataRaw.find(c => c.ACA_U_SAPCode === solCardCode) : null)
        // Fallback: CUIC + razon_social
        || (solRazonSocial ? cuicDataRaw.find(c => c.CUIC === solCuic && c.T0_U_RazonSocial === solRazonSocial) : null)
        // Last resort: CUIC only
        || cuicDataRaw.find(c => c.CUIC === solCuic);
      if (cuicItem) {
        setSelectedCuic(cuicItem);
      }

      // Set campaign data - nombre_campania might come from cotizacion
      const nombreCampania = editSolicitudData.cotizacion?.nombre_campania || editSolicitudData.campania?.nombre || '';
      setNombreCampania(nombreCampania);
      setDescripcion(sol.descripcion || '');
      setNotas(sol.notas || '');
      setImu(Boolean(sol.IMU));

      // Set asignados - parse from id_asignado and asignado strings
      if (sol.id_asignado && sol.asignado) {
        const ids = sol.id_asignado.split(',').map(id => parseInt(id.trim(), 10)).filter(id => !isNaN(id));
        const nombres = sol.asignado.split(',').map(n => n.trim());
        const asignadosData = ids.map((id, idx) => ({
          id,
          nombre: nombres[idx] || '',
          area: '',
          puesto: ''
        }));
        setSelectedAsignados(asignadosData);
      } else {
        // No asignados in this solicitud - clear the state
        setSelectedAsignados([]);
      }

      // Load archivo from solicitud
      if (sol.archivo) {
        setArchivo(sol.archivo);
        setArchivoFile(null);
        setTipoArchivo(sol.tipo_archivo || null);
      }

      // Load period type and dates from cotizacion
      const cotizacion = editSolicitudData.cotizacion;
      const loadedTipoPeriodo = (cotizacion as any)?.tipo_periodo || 'catorcena';
      setTipoPeriodo(loadedTipoPeriodo);

      if (cotizacion?.fecha_inicio && cotizacion?.fecha_fin) {
        if (loadedTipoPeriodo === 'mensual') {
          // Parse YYYY-MM directo del string para evitar timezone shift en MX (UTC-6)
          // que convierte '2026-03-01T00:00:00.000Z' en '2026-02-28' local → mes Feb (mal)
          const parseYM = (val: any): { year: number; month: number } | null => {
            const m = String(val).match(/^(\d{4})-(\d{2})/);
            if (!m) return null;
            return { year: parseInt(m[1]), month: parseInt(m[2]) };
          };
          const ymIni = parseYM(cotizacion.fecha_inicio);
          const ymFin = parseYM(cotizacion.fecha_fin);
          if (ymIni) {
            setYearInicio(ymIni.year);
            setMesInicio(ymIni.month);
          }
          if (ymFin) {
            setYearFin(ymFin.year);
            setMesFin(ymFin.month);
          }
        } else {
          const fechaInicioDate = new Date(cotizacion.fecha_inicio);
          const fechaFinDate = new Date(cotizacion.fecha_fin);

          const inicioCat = catorcenasData.data.find(c => {
            const cInicio = new Date(c.fecha_inicio);
            const cFin = new Date(c.fecha_fin);
            return fechaInicioDate >= cInicio && fechaInicioDate <= cFin;
          });

          const finCat = catorcenasData.data.find(c => {
            const cInicio = new Date(c.fecha_inicio);
            const cFin = new Date(c.fecha_fin);
            return fechaFinDate >= cInicio && fechaFinDate <= cFin;
          });

          if (inicioCat) {
            setYearInicio(inicioCat.a_o);
            setCatorcenaInicio(inicioCat.numero_catorcena);
          }
          if (finCat) {
            setYearFin(finCat.a_o);
            setCatorcenaFin(finCat.numero_catorcena);
          }
        }
      }

      // Set caras from the fetched data
      if (editSolicitudData.caras && editSolicitudData.caras.length > 0) {
        const loadedCaras: CaraEntry[] = editSolicitudData.caras.map((cara, idx) => {
          // Demo: sin catálogo, el artículo se reconstruye desde el código guardado.
          const articulo = articuloDesdeCodigo(cara.articulo) || { ItemCode: '', ItemName: '' };

          // Find matching catorcena/month from dates
          let catNum = 1;
          let catYear = new Date().getFullYear();
          if (cara.inicio_periodo) {
            const initDate = new Date(cara.inicio_periodo);
            if (!isNaN(initDate.getTime())) {
              if (loadedTipoPeriodo === 'mensual') {
                // Mensual mode: month number for grouping
                catYear = initDate.getFullYear();
                catNum = initDate.getMonth() + 1; // 1-12
              } else {
                // Catorcena mode: find matching catorcena
                const initDateStr = initDate.toISOString().split('T')[0];
                const matchingCat = catorcenasData.data.find(cat => {
                  const catStartStr = new Date(cat.fecha_inicio).toISOString().split('T')[0];
                  return catStartStr === initDateStr;
                });

                if (matchingCat) {
                  catNum = matchingCat.numero_catorcena;
                  catYear = matchingCat.a_o;
                } else {
                  const matchingRange = catorcenasData.data.find(cat => {
                    const catStart = new Date(cat.fecha_inicio);
                    const catEnd = new Date(cat.fecha_fin);
                    return initDate >= catStart && initDate <= catEnd;
                  });
                  if (matchingRange) {
                    catNum = matchingRange.numero_catorcena;
                    catYear = matchingRange.a_o;
                  } else {
                    catYear = initDate.getFullYear();
                  }
                }
              }
            }
          }

          // Detectar si la cara cargada es un circuito digital
          const circuitoLoaded = parseCircuitoDigital(cara.articulo || '');

          return {
            id: `edit-${idx}-${Date.now()}-${Math.random()}`,
            _dbId: typeof cara.id === 'number' ? cara.id : (cara.id ? Number(cara.id) : undefined),
            articulo,
            estado: cara.estados || '',
            ciudades: cara.ciudad ? cara.ciudad.split(', ').map(c => c.trim()) : [],
            // Demo: la plaza sale de lo guardado, no se deriva del código del artículo.
            plaza: circuitoLoaded ? circuitoLoaded.plazaLabel : (cara.estados || cara.ciudad || ''),
            circuito: circuitoLoaded || undefined,
            circuitoTotal: circuitoLoaded ? (Number(cara.caras) || 0) + (Number(cara.bonificacion) || 0) : undefined,
            circuitoFlujo: circuitoLoaded ? Number((cara as any).caras_flujo) || 0 : undefined,
            circuitoContraflujo: circuitoLoaded ? Number((cara as any).caras_contraflujo) || 0 : undefined,
            formato: cara.formato || '',
            tipo: cara.tipo || '',
            nse: cara.nivel_socioeconomico ? cara.nivel_socioeconomico.split(',') : [],
            catorcenaNum: catNum,
            catorcenaYear: catYear,
            // Truncar a YYYY-MM-DD para que <input type="date"> lo reconozca al editar
            periodoInicio: String(cara.inicio_periodo || '').slice(0, 10),
            periodoFin: String(cara.fin_periodo || '').slice(0, 10),
            horaInicio: (cara as any).hora_inicio || '',
            horaFin: (cara as any).hora_fin || '',
            zonaMapa: (cara as any).zona_mapa || null,
            // Convención frontend: BF guarda cantidad en renta. Backend persiste BF con
            // caras=0 y bonificacion=cantidad, así que invertimos al cargar.
            // (CF-#### servicio NO invierte: es renta normal.)
            renta: isBfCfArticle(cara.articulo)
              ? (Number(cara.bonificacion) || 0)
              : (Number(cara.caras) || 0),
            bonificacion: isBfCfArticle(cara.articulo)
              ? 0
              : (Number(cara.bonificacion) || 0),
            tarifaPublica: (cara.caras || 0) > 0 ? (Number(cara.costo) || 0) / (cara.caras || 1) : Number(cara.tarifa_publica) || 0,
            tarifaEfectiva: Number(cara.tarifa_publica) || 0, // recalculated below with grupo_rt_bf
            modoTarifa: modoTarifaDe((cara as { modo_tarifa?: unknown }).modo_tarifa),
            disponibilidad: !!(cara as { disponibilidad?: boolean }).disponibilidad,
            descuento: Number(cara.descuento) || 0,
            precioTotal: Number(cara.costo) || 0,
            grupo_rt_bf: cara.grupo_rt_bf || undefined,
            grupo_masivo_id: (cara as any).grupo_masivo_id || undefined,
            esBf: isBfCfArticle(cara.articulo),
            autorizacion_dg: cara.autorizacion_dg as CaraEntry['autorizacion_dg'],
            autorizacion_dcm: cara.autorizacion_dcm as CaraEntry['autorizacion_dcm'],
            // true si hay tarea 'Filtro Autorización DG' abierta — pinta chip
            // cyan "Filtro GC" junto al badge rojo "Pend. DG". El mapping antes
            // no copiaba este campo (reporte Jos 2026-11-04).
            en_filtro_dg: (cara as any).en_filtro_dg === true,
            _originalDg: cara.autorizacion_dg as CaraEntry['autorizacion_dg'],
            _originalDcm: cara.autorizacion_dcm as CaraEntry['autorizacion_dcm'],
            // Costo/caras de BD (para la regla "Direcciones Aprobadas" en el front).
            // caras = renta (RT) o bonificacion (BF), igual que compara el backend.
            _originalCosto: Number(cara.costo) || 0,
            _originalCaras: isBfCfArticle(cara.articulo)
              ? (Number(cara.bonificacion) || 0)
              : (Number(cara.caras) || 0),
          };
        });
        // Recalculate tarifaEfectiva using grupo_rt_bf total caras
        const grupoTotalMap = new Map<number, number>();
        for (const c of loadedCaras) {
          if (c.grupo_rt_bf) {
            grupoTotalMap.set(c.grupo_rt_bf, (grupoTotalMap.get(c.grupo_rt_bf) || 0) + c.renta + c.bonificacion);
          }
        }
        for (const c of loadedCaras) {
          if (c.grupo_rt_bf && !c.esBf) {
            const totalGrupo = grupoTotalMap.get(c.grupo_rt_bf) || (c.renta + c.bonificacion);
            c.tarifaEfectiva = totalGrupo > 0 ? c.precioTotal / totalGrupo : 0;
          }
        }

        setCaras(loadedCaras);

        // Auto-expand all catorcenas in edit mode so user can see them
        if (loadedCaras.length > 0) {
          const catKeys = new Set(loadedCaras.map(c => `${c.catorcenaYear}-${c.catorcenaNum}`));
          setExpandedCatorcenas(catKeys);
        }
      }
    }
  }, [isEditMode, editSolicitudData, cuicDataRaw, catorcenasData]);

  // Huella de los campos relevantes del formulario, para detectar cambios sin guardar.
  const formSnapshot = useMemo(() => JSON.stringify({
    cuic: selectedCuic?.id ?? null,
    asignados: selectedAsignados.map(a => a.id).slice().sort(),
    nombreCampania, descripcion, notas,
    tipoPeriodo, yearInicio, yearFin, catorcenaInicio, catorcenaFin, mesInicio, mesFin,
    imu, archivo,
    caras: caras.map(c => ({
      a: c.articulo?.ItemCode, e: c.estado, ci: c.ciudades, z: c.zonaMapa ?? null, f: c.formato, t: c.tipo,
      n: c.nse, r: c.renta, b: c.bonificacion, d: c.descuento,
      pi: c.periodoInicio, pf: c.periodoFin, cn: c.catorcenaNum, cy: c.catorcenaYear,
    })),
  }), [selectedCuic, selectedAsignados, nombreCampania, descripcion, notas, tipoPeriodo,
       yearInicio, yearFin, catorcenaInicio, catorcenaFin, mesInicio, mesFin, imu, archivo, caras]);

  // Captura el snapshot inicial una vez que el formulario de edición terminó de poblarse.
  useEffect(() => {
    if (!isOpen || !isEditMode) return;
    if (editFormPopulatedRef.current && initialSnapshotRef.current === null) {
      initialSnapshotRef.current = formSnapshot;
    }
  }, [isOpen, isEditMode, formSnapshot]);

  // ¿Hay cambios sin guardar?
  const isFormDirty = (): boolean => {
    if (isEditMode) {
      if (!editFormPopulatedRef.current || initialSnapshotRef.current === null) return false;
      return formSnapshot !== initialSnapshotRef.current;
    }
    // Modo crear: hay trabajo si se ingresó cualquier dato significativo
    const soloCreador = selectedAsignados.length <= 1;
    return Boolean(
      nombreCampania || selectedCuic || caras.length > 0 || descripcion || notas ||
      !soloCreador || archivo || newCara.articulo
    );
  };

  // Intento de cierre: avisa si hay cambios sin guardar, si no cierra directo.
  const handleAttemptClose = () => {
    if (isFormDirty()) {
      setShowCloseConfirm(true);
    } else {
      onClose();
    }
  };

  // Toggle NSE
  const toggleNse = (nse: string) => {
    if (newCara.nse.includes(nse)) {
      setNewCara({ ...newCara, nse: newCara.nse.filter(n => n !== nse) });
    } else {
      setNewCara({ ...newCara, nse: [...newCara.nse, nse] });
    }
  };

  // Validacion de campos requeridos por paso para bloquear avance.
  // El checkbox IMU no entra: puede o no estar activo, no afecta completar.
  const isStepComplete = (s: number): boolean => {
    if (s === 1) {
      // Cliente: CUIC seleccionado + al menos un asignado
      return Boolean(selectedCuic) && selectedAsignados.length > 0;
    }
    if (s === 2) {
      // Campaña: nombre + rango de fechas valido + descripcion + notas
      if (!nombreCampania.trim()) return false;
      if (!yearInicio || !yearFin) return false;
      if (tipoPeriodo === 'catorcena') {
        if (!catorcenaInicio || !catorcenaFin) return false;
      } else {
        if (!mesInicio || !mesFin) return false;
      }
      // UDC (aeropuerto AICM): Descripción Tráfico y Notas Dirección NO son
      // obligatorias (no aplica el flujo de tráfico/dirección para el aeropuerto).
      if (!esUDC && !descripcion.trim()) return false;
      if (!esUDC && !notas.trim()) return false;
      return true;
    }
    if (s === 3) {
      // Asignar Circuitos: al menos un circuito agregado
      return caras.length > 0;
    }
    return true;
  };
  // Para avanzar al paso N hay que tener completos los pasos 1..N-1.
  const canAdvanceToStep = (target: number): boolean => {
    if (target <= step) return true; // siempre puede regresar
    for (let i = 1; i < target; i++) {
      if (!isStepComplete(i)) return false;
    }
    return true;
  };
  // En modo edición no bloqueamos (los datos ya existen y pueden ajustarse).
  const enforceStepLock = !isEditMode;

  // --- QEBooh: "Llenar circuito" ---------------------------------------------
  // El chat deja una orden (operación, plaza, formato, tipo, fechas, caras y descuento).
  // La operación es manual, así que plaza, formato y tipo vienen en la orden. El switch
  // del circuito queda en "Disponibilidad para el cliente" (sin caras) o en "Elegir en el
  // mapa" con las primeras caras libres ya marcadas, según la orden. NO se agrega: el
  // usuario revisa y da "Agregar", con las validaciones de siempre.
  const circuitoPendiente = useQeboohStore((s) => s.circuitoPendiente);
  const consumirCircuito = useQeboohStore((s) => s.consumirCircuito);
  const aplicarOrdenCircuito = useEffectEvent((orden: OrdenCircuito) => {
    if (editingCaraId) {
      showToast('Termina o cancela la edición del circuito antes de usar la sugerencia de QEBooh.', 'warning');
      return;
    }
    const art = articuloDesdeCodigo(orden.articulo);
    if (!art) return;
    const { operacion, clave } = parsearArticulo(art.ItemCode);
    const esCT = operacion === 'CT';
    const avisos: string[] = [];
    // Sin indicación, sigue al formulario: "Crear disponibilidad" = el cliente elige.
    const paraCliente = orden.disponibilidad ?? esDisponibilidad;

    const nuevo: typeof newCara = {
      ...newCara,
      articulo: art as SAPArticulo,
      articuloBf: operacion === 'RT' ? (componerBf(clave) as SAPArticulo) : null,
      renta: esCT ? 0 : (orden.renta ?? newCara.renta),
      // Sin tarifa ni bonificación: el importe es la tarifa de las caras apartadas menos el descuento.
      bonificacion: 0,
      descuento: orden.descuento !== undefined ? Math.min(Math.max(Number(orden.descuento) || 0, 0), 100) : newCara.descuento,
      modoSeleccion: paraCliente ? 'disponibilidad' : 'mapa',
      inventarioIds: [],
      tarifasSel: [],
    };

    // Plaza: misma lógica que el selector (la plaza fija su estado principal).
    if (orden.plaza) {
      if (orden.plaza === CDMX_AM_LABEL) {
        nuevo.plaza = orden.plaza; nuevo.estado = orden.plaza; nuevo.ciudades = [];
      } else {
        const info = inventarioFilters?.plazas?.find(p => p.plaza.toUpperCase() === orden.plaza!.toUpperCase());
        if (info) {
          nuevo.plaza = info.plaza; nuevo.estado = info.estados[0] || ''; nuevo.ciudades = [];
        } else {
          avisos.push(`elige la plaza (${orden.plaza} no está en la lista)`);
        }
      }
    }
    if (orden.formato) nuevo.formato = orden.formato;
    if (orden.tipo) nuevo.tipo = orden.tipo;

    // Demo: sin NSE (el inventario no lo trae).
    nuevo.nse = [];

    // Fechas: el mes del selector es el de la fecha de inicio; ambas fechas deben
    // caer dentro del periodo (meses) de la campaña.
    if (orden.fechaInicio) {
      const fin = orden.fechaFin || orden.fechaInicio;
      const mes = availablePeriods.find(p => orden.fechaInicio! >= p.fecha_inicio && orden.fechaInicio! <= p.fecha_fin);
      const limite = availablePeriods.length ? availablePeriods[availablePeriods.length - 1].fecha_fin : '';
      if (!mes) {
        avisos.push('las fechas quedan fuera del periodo de la campaña; elige el mes y las fechas');
      } else {
        nuevo.periodo = `${mes.a_o}-${mes.numero_catorcena}`;
        nuevo.periodoInicioCustom = orden.fechaInicio;
        nuevo.periodoFinCustom = fin > limite ? limite : fin;
        if (fin > limite) avisos.push(`la fecha de fin se ajustó a ${limite} (fin del periodo de la campaña)`);
      }
    }
    if (nuevo.tipo === 'Digital' && (!nuevo.horaInicio || !nuevo.horaFin)) avisos.push('captura la hora de inicio y de fin (digital)');

    setNewCara(nuevo);
    if (step !== 3 && canAdvanceToStep(3)) setStep(3);
    setTimeout(() => circuitFormRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 100);
    showToast(
      avisos.length
        ? `QEBooh llenó el circuito. Revisa: ${avisos.join('; ')}.`
        : paraCliente
          ? 'QEBooh llenó el circuito como "Disponibilidad para el cliente". Revisa los datos y da "Agregar".'
          : 'QEBooh llenó el circuito. Revisa las caras marcadas en el mapa y da "Agregar".',
      avisos.length ? 'warning' : 'success',
    );

    // Selección interna: deja marcadas las primeras caras libres (el usuario puede cambiarlas en el mapa).
    const pedidas = Number(nuevo.renta) || 0;
    if (!paraCliente && pedidas > 0 && nuevo.formato && nuevo.tipo && nuevo.plaza && nuevo.periodoInicioCustom && nuevo.periodoFinCustom) {
      const ini = nuevo.periodoInicioCustom, fin = nuevo.periodoFinCustom;
      const fuera = new Set(caras
        .filter(x => String(x.periodoInicio).slice(0, 10) <= fin && String(x.periodoFin).slice(0, 10) >= ini)
        .flatMap(x => x.inventarioIds || []));
      disponiblesDeCircuito({ formato: nuevo.formato, tipo: nuevo.tipo, estados: nuevo.plaza, ciudad: '', zona_mapa: null, inicio_periodo: ini, fin_periodo: fin })
        .then((libres) => {
          const tomadas = libres.filter(x => !fuera.has(x.id)).slice(0, pedidas);
          if (!tomadas.length) { showToast('No hay caras libres para ese circuito en esas fechas.', 'warning'); return; }
          // Solo si el circuito en captura sigue siendo el que llenó QEBooh.
          setNewCara(prev => (prev.modoSeleccion === 'mapa' && prev.formato === nuevo.formato && prev.plaza === nuevo.plaza
            && prev.periodoInicioCustom === ini && prev.periodoFinCustom === fin && prev.inventarioIds.length === 0)
            ? { ...prev, inventarioIds: tomadas.map(x => x.id), tarifasSel: tomadas.map(x => Number(x.tarifa_publica) || 0), renta: tomadas.length }
            : prev);
          if (tomadas.length < pedidas) showToast(`Solo hay ${tomadas.length} de ${pedidas} caras libres; quedaron marcadas esas.`, 'warning');
        })
        .catch(() => { /* sin preselección: el usuario elige en el mapa */ });
    }
  });
  useEffect(() => {
    // Espera a que estén los filtros del formulario; la orden se consume una vez.
    if (!circuitoPendiente || !isOpen || !inventarioFilters) return;
    const orden = circuitoPendiente;
    consumirCircuito();
    aplicarOrdenCircuito(orden);
  }, [circuitoPendiente, isOpen, inventarioFilters, consumirCircuito]);

  // --- QEBooh: "Agregar N circuitos" -------------------------------------------
  // Varios circuitos completos (ya validados por el back contra el inventario) que
  // se agregan directo a la lista. Cada uno llega de una de dos formas (switch por circuito):
  //  - Disponibilidad para el cliente: sin caras ni importe, solo la cantidad; el cliente elige.
  //  - Selección interna: con las primeras caras libres ya elegidas (como en "Elegir en el
  //    mapa") y su importe = suma de la tarifa de esas caras menos el descuento.
  // Llegan por el botón del
  // chat o junto con una propuesta prellenada (QEBooh o enlace del conector MCP).
  // No toca el circuito en captura.
  const circuitosPendientes = useQeboohStore((s) => s.circuitosPendientes);
  const consumirCircuitos = useQeboohStore((s) => s.consumirCircuitos);
  const agregarLoteQEBooh = useEffectEvent(async (ordenes: OrdenCircuito[]) => {
    if (authBlocked) {
      showToast('Hay circuito(s) con autorización pendiente. No se pueden agregar circuitos nuevos.', 'error');
      return;
    }
    const limiteFin = availablePeriods[availablePeriods.length - 1].fecha_fin;
    const omitidos: string[] = [];
    const preparados: { o: OrdenCircuito; art: SAPArticulo; bf: SAPArticulo | null; plaza: string; estado: string; ciudades: string[];
      mes: (typeof availablePeriods)[number]; pedidas: number; descuento: number; ids: number[]; tarifas: number[]; bruto: number; neto: number; cliente: boolean }[] = [];
    const incompletos: string[] = [];
    // Caras ya apartadas (por la lista y por los circuitos anteriores de este lote): no se repiten si las fechas se enciman.
    const apartadas: { ini: string; fin: string; ids: number[] }[] = caras
      .filter(c => (c.inventarioIds || []).length > 0)
      .map(c => ({ ini: String(c.periodoInicio).slice(0, 10), fin: String(c.periodoFin).slice(0, 10), ids: c.inventarioIds || [] }));

    for (const o of ordenes) {
      const etiqueta = o.descripcion || o.articulo;
      const art = articuloDesdeCodigo(o.articulo);
      const renta = Number(o.renta) || 0;
      const descuento = Math.min(Math.max(Number(o.descuento) || 0, 0), 100);
      if (!art || !o.plaza || !o.formato || !o.tipo || !o.fechaInicio || !o.fechaFin || renta <= 0) {
        omitidos.push(`${etiqueta} (datos incompletos)`);
        continue;
      }
      let plaza = '';
      let estado = '';
      if (o.plaza === CDMX_AM_LABEL) {
        plaza = o.plaza; estado = o.plaza;
      } else {
        const info = inventarioFilters?.plazas?.find(p => p.plaza.toUpperCase() === o.plaza!.toUpperCase());
        if (info) { plaza = info.plaza; estado = info.estados[0] || ''; }
      }
      if (!estado) { omitidos.push(`${etiqueta} (plaza ${o.plaza} no está en la lista)`); continue; }

      const mes = availablePeriods.find(p => o.fechaInicio! >= p.fecha_inicio && o.fechaInicio! <= p.fecha_fin);
      if (!mes || o.fechaFin < o.fechaInicio || o.fechaFin > limiteFin) {
        omitidos.push(`${etiqueta} (fechas fuera del periodo de la campaña)`);
        continue;
      }
      // Dar clic dos veces al botón no duplica: se salta lo que ya está en la lista.
      const yaEsta = caras.some(c => !c.esBf && c.articulo?.ItemCode === art.ItemCode && (c.plaza || c.estado) === plaza &&
        c.formato === o.formato && c.tipo === o.tipo &&
        String(c.periodoInicio).slice(0, 10) === o.fechaInicio && String(c.periodoFin).slice(0, 10) === o.fechaFin);
      if (yaEsta) { omitidos.push(`${etiqueta} (ya estaba en la lista)`); continue; }

      // Ciudades del estado, igual que el selector cuando no se elige ninguna.
      const estadosReales = resolveEstados(estado);
      const esAM = estado === CDMX_AM_LABEL;
      const ciudades = (inventarioFilters?.ciudades || [])
        .filter(c => estadosReales.includes(c.estado))
        .filter(c => !esAM || !c.estado.toUpperCase().includes('ESTADO DE M') || CDMX_AM_EDO_MEX_CITIES.includes(String(c.ciudad || '').toUpperCase()))
        .map(c => c.ciudad)
        .filter((c): c is string => !!c);

      // Sin indicación, sigue al formulario: "Crear disponibilidad" = el cliente elige.
      const cliente = o.disponibilidad ?? esDisponibilidad;
      let ids: number[] = [];
      let tarifas: number[] = [];
      let bruto = 0, neto = 0;
      if (!cliente) {
      // Selección interna: las primeras caras libres del circuito, con el mismo criterio que el formulario.
      let libres: PiezaLibre[];
      try {
        libres = await disponiblesDeCircuito({
          formato: o.formato, tipo: o.tipo, estados: plaza, ciudad: '', zona_mapa: null,
          inicio_periodo: o.fechaInicio, fin_periodo: o.fechaFin,
        });
      } catch {
        omitidos.push(`${etiqueta} (no se pudo consultar la disponibilidad)`);
        continue;
      }
      const fuera = new Set(apartadas.filter(a => a.ini <= o.fechaFin! && a.fin >= o.fechaInicio!).flatMap(a => a.ids));
      const tomadas = libres.filter(x => !fuera.has(x.id)).slice(0, renta);
      if (tomadas.length === 0) { omitidos.push(`${etiqueta} (no hay caras libres en esas fechas)`); continue; }
      if (tomadas.length < renta) incompletos.push(`${etiqueta}: se apartaron ${tomadas.length} de ${renta}`);
      ids = tomadas.map(x => x.id);
      tarifas = tomadas.map(x => Number(x.tarifa_publica) || 0);
      ({ bruto, neto } = importeConDescuento(tarifas, descuento));
      apartadas.push({ ini: o.fechaInicio, fin: o.fechaFin, ids });
      }

      preparados.push({
        o, art: art as SAPArticulo, bf: null,
        plaza, estado, ciudades, mes, pedidas: renta, descuento, ids, tarifas, bruto, neto, cliente,
      });
    }

    // Autorización: la misma evaluación que hace "Agregar" (en el demo responde aprobado).
    const evaluaciones = await Promise.all(preparados.map(async p => {
      try {
        return await solicitudesService.evaluarAutorizacion({
          ciudad: p.ciudades.join(', '),
          estado: p.estado,
          formato: p.o.formato!,
          tipo: p.o.tipo!,
          caras: p.cliente ? p.pedidas : p.ids.length,
          bonificacion: 0,
          costo: p.neto,
          tarifa_publica: 0,
          articulo: p.art.ItemCode,
          sap_database: esUDC ? 'UDC' : ((selectedCuic as any)?.sap_database ?? undefined),
        });
      } catch {
        return null;
      }
    }));

    const nuevas: CaraEntry[] = [];
    const sello = Date.now();
    preparados.forEach((p, idx) => {
      const autorizacion_dg = evaluaciones[idx]?.autorizacion_dg as CaraEntry['autorizacion_dg'];
      const autorizacion_dcm = evaluaciones[idx]?.autorizacion_dcm as CaraEntry['autorizacion_dcm'];
      const comun = {
        estado: p.estado,
        ciudades: p.ciudades,
        plaza: p.plaza,
        formato: p.o.formato!,
        tipo: p.o.tipo!,
        nse: [] as string[],
        catorcenaNum: p.mes.numero_catorcena,
        catorcenaYear: p.mes.a_o,
        periodoInicio: p.o.fechaInicio!,
        periodoFin: p.o.fechaFin!,
        autorizacion_dg,
        autorizacion_dcm,
      };
      // Mismo registro que deja "Agregar": para el cliente va sin caras (solo la cantidad);
      // en selección interna las caras son las elegidas y se cobran por su tarifa de inventario.
      nuevas.push({
        ...comun,
        id: `${sello}-${Math.random()}-qb-rt-${idx}`,
        articulo: p.art,
        renta: p.cliente ? p.pedidas : p.ids.length,
        bonificacion: 0,
        disponibilidad: p.cliente,
        inventarioIds: p.ids,
        importeBruto: p.bruto,
        tarifaPublica: 0,
        modoTarifa: 'inventario',
        tarifaEfectiva: 0,
        descuento: p.descuento,
        precioTotal: p.neto,
      });
    });

    if (nuevas.length) {
      setCaras(prev => [...prev, ...nuevas]);
      setExpandedCatorcenas(prev => {
        const next = new Set(prev);
        for (const c of nuevas) next.add(`${c.catorcenaYear}-${c.catorcenaNum}`);
        return next;
      });
      if (step !== 3 && canAdvanceToStep(3)) setStep(3);
      setTimeout(() => circuitTableRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 100);
    }
    const agregados = preparados.length;
    const inversion = preparados.reduce((s, p) => s + p.neto, 0);
    const carasApartadas = preparados.reduce((s, p) => s + p.ids.length, 0);
    const paraCliente = preparados.filter(p => p.cliente).length;
    const digitales = preparados.some(p => p.o.tipo === 'Digital');
    showToast(
      (agregados
        ? (paraCliente === agregados
          ? `QEBooh agregó ${agregados} circuito(s) con disponibilidad para el cliente (sin caras: el cliente las elige). Revisa la lista.`
          : `QEBooh agregó ${agregados} circuito(s): ${carasApartadas} cara(s) elegidas por ${formatCurrency(inversion)}${paraCliente ? ` y ${paraCliente} con disponibilidad para el cliente` : ''}. Revisa la lista.`)
        : 'QEBooh no agregó ningún circuito.') +
      (digitales ? ' A los digitales les falta el horario: edítalos para capturarlo.' : '') +
      (incompletos.length ? ` No alcanzó el inventario: ${incompletos.join('; ')}.` : '') +
      (omitidos.length ? ` No se agregaron: ${omitidos.join('; ')}.` : ''),
      omitidos.length || incompletos.length || !agregados ? 'warning' : 'success',
    );
  });
  useEffect(() => {
    // Espera a que el formulario tenga filtros y periodo (una cotización prellenada
    // los restaura al abrir); el lote se consume una sola vez.
    if (!circuitosPendientes || !isOpen || !inventarioFilters || availablePeriods.length === 0) return;
    const lote = circuitosPendientes;
    consumirCircuitos();
    void agregarLoteQEBooh(lote);
  }, [circuitosPendientes, isOpen, inventarioFilters, availablePeriods, consumirCircuitos]);

  // --- QEBooh: estado del formulario --------------------------------------------
  // Con el chat abierto, el formulario se recorre a la izquierda en pantallas
  // grandes para no quedar debajo de la ventana de QEBooh, y se le comparte un
  // resumen en texto de lo capturado para que aconseje sobre datos reales.
  const chatAbierto = useChatStore((s) => s.isOpen);
  const setContextoFormulario = useQeboohStore((s) => s.setContextoFormulario);
  const contextoParaQEBooh = useMemo(() => {
    if (!isOpen || !chatAbierto) return null;
    const pasos = ['Cliente', 'Campaña', 'Circuitos', 'Resumen'];
    const lineas: string[] = [];
    lineas.push(`Formulario: ${isEditMode ? 'Editar propuesta' : esDisponibilidad ? 'Crear disponibilidad' : 'Nueva propuesta'}. Paso actual: ${step} de 4 (${pasos[step - 1] || ''}).`);

    const faltan1: string[] = [];
    if (!selectedCuic) faltan1.push('cliente');
    if (selectedAsignados.length === 0) faltan1.push('al menos un asignado');
    lineas.push(
      'Paso 1 Cliente: ' + (selectedCuic
        ? `ID de cliente ${selectedCuic.CUIC} · ${selectedCuic.T0_U_Cliente || selectedCuic.T2_U_Marca} · marca ${selectedCuic.T2_U_Marca || 'sin marca'} · ${selectedCuic.T2_U_Producto || 'sin producto'} · ${selectedCuic.T0_U_RazonSocial}`
        : 'sin elegir') +
      `. Asignados: ${selectedAsignados.map(a => a.nombre).join(', ') || 'ninguno'}.` +
      (faltan1.length ? ` FALTA: ${faltan1.join(', ')}.` : ' Completo.'),
    );

    const periodoDefinido = Boolean(yearInicio && yearFin && mesInicio && mesFin);
    const periodoTxt = periodoDefinido
      ? `${MESES[mesInicio! - 1]} ${yearInicio} a ${MESES[mesFin! - 1]} ${yearFin}` +
        (availablePeriods.length ? ` (del ${availablePeriods[0].fecha_inicio} al ${availablePeriods[availablePeriods.length - 1].fecha_fin})` : '')
      : 'sin definir';
    const faltan2: string[] = [];
    if (!nombreCampania.trim()) faltan2.push('nombre de campaña');
    if (!periodoDefinido) faltan2.push('periodo (meses de la campaña)');
    if (!esUDC && !descripcion.trim()) faltan2.push('Descripción Tráfico');
    if (!esUDC && !notas.trim()) faltan2.push('Notas Dirección');
    const corto = (x: string) => (x.trim() ? `"${x.trim().slice(0, 120)}${x.trim().length > 120 ? '…' : ''}"` : 'vacío');
    lineas.push(
      `Paso 2 Campaña: nombre ${corto(nombreCampania)} · periodo ${periodoTxt} · Descripción Tráfico ${corto(descripcion)} · Notas Dirección ${corto(notas)}.` +
      (faltan2.length ? ` FALTA: ${faltan2.join(', ')}.` : ' Completo.'),
    );

    const totalRenta = caras.reduce((s, c) => s + (Number(c.renta) || 0), 0);
    const totalInv = caras.reduce((s, c) => s + (Number(c.precioTotal) || 0), 0);
    lineas.push(`Paso 3 Circuitos: ${caras.length} agregado(s). Caras ${totalRenta}, inversión ${formatCurrency(totalInv)}. Cada circuito es "Disponibilidad para el cliente" (sin caras ni importe todavía: el cliente las elige) o de selección interna (caras elegidas; importe = suma de sus tarifas menos su descuento %).` +
      (caras.length === 0 ? ' FALTA: al menos un circuito.' : ''));
    for (const c of caras.slice(0, 30)) {
      lineas.push(
        `- ${c.esBf ? '[bonificación] ' : ''}${c.articulo?.ItemCode} · ${c.formato} · ${c.tipo} · ${c.plaza || c.estado} · ` +
        `${String(c.periodoInicio || '').slice(0, 10)} a ${String(c.periodoFin || '').slice(0, 10)} · ` +
        (c.disponibilidad
          ? `caras ${c.renta} · disponibilidad para el cliente (él elige las caras; sin importe todavía) · descuento ${Number(c.descuento) || 0}%`
          : `caras ${c.renta} · selección interna (${(c.inventarioIds || []).length} elegidas) · descuento ${Number(c.descuento) || 0}% · importe ${formatCurrency(c.precioTotal)}`),
      );
    }
    if (caras.length > 30) lineas.push(`(y ${caras.length - 30} circuito(s) más)`);
    if (invalidCaras.length > 0) lineas.push(`ATENCIÓN: ${invalidCaras.length} circuito(s) fuera del periodo de la campaña; hay que corregirlos para poder crear.`);

    if (newCara.articulo || newCara.renta > 0 || newCara.plaza) {
      const faltanC: string[] = [];
      if (!newCara.articulo) faltanC.push('operación');
      if (!newCara.estado) faltanC.push('plaza');
      if (!newCara.formato) faltanC.push('formato');
      if (!newCara.tipo) faltanC.push('tipo');
      if (!newCara.periodo || !newCara.periodoInicioCustom || !newCara.periodoFinCustom) faltanC.push('fechas');
      lineas.push(
        `Circuito en captura (aún sin agregar): operación ${newCara.articulo ? newCara.articulo.ItemCode : 'sin capturar'} · ` +
        `plaza ${newCara.plaza || newCara.estado || 'sin elegir'} · formato ${newCara.formato || 'sin elegir'} · tipo ${newCara.tipo || 'sin elegir'} · ` +
        `fechas ${newCara.periodoInicioCustom || '?'} a ${newCara.periodoFinCustom || '?'} · caras pedidas ${newCara.renta} · ` +
        `disponibilidad ${newCara.modoSeleccion === 'mapa' ? 'Elegir en el mapa' : 'Disponibilidad para el cliente'} · caras elegidas ${newCara.inventarioIds.length} · ` +
        `descuento ${Number(newCara.descuento) || 0}% · importe ${formatCurrency(importeConDescuento(newCara.tarifasSel, newCara.descuento).neto)}` +
        (faltanC.length ? `. Falta para agregarlo: ${faltanC.join(', ')}.` : newCara.modoSeleccion === 'mapa' && newCara.inventarioIds.length === 0 ? '. Falta elegir las caras en el mapa.' : '. Listo para dar "Agregar".'),
      );
    }
    return lineas.join('\n');
  }, [isOpen, chatAbierto, isEditMode, esDisponibilidad, step, selectedCuic, selectedAsignados, yearInicio, yearFin, mesInicio, mesFin,
      availablePeriods, nombreCampania, descripcion, notas, esUDC, caras, invalidCaras, newCara]);
  useEffect(() => {
    setContextoFormulario(contextoParaQEBooh);
  }, [contextoParaQEBooh, setContextoFormulario]);
  useEffect(() => () => setContextoFormulario(null), [setContextoFormulario]);

  if (!isOpen) return null;

  return (
    <div className={`fixed inset-0 z-50 flex items-center justify-center ${chatAbierto ? 'lg:justify-start lg:pl-4' : ''}`}>
      <div className="absolute inset-0 bg-black/80 backdrop-blur-sm" />
      <div className={`relative w-[97vw] max-w-[1800px] ${chatAbierto ? 'lg:max-w-[calc(100vw-510px)]' : ''} max-h-[95dvh] h-[95dvh] max-lg:landscape:h-[100dvh] max-lg:landscape:max-h-[100dvh] max-lg:landscape:rounded-none max-lg:landscape:mx-0 max-sm:w-full max-sm:h-[100dvh] max-sm:max-h-[100dvh] max-sm:rounded-none ${isDark ? 'bg-zinc-900 border-zinc-700' : 'bg-white border-gray-200'} rounded-2xl border shadow-2xl overflow-hidden flex flex-col`}>
        {/* Header */}
        <div className={`flex items-center justify-between px-4 sm:px-6 py-3 sm:py-4 max-lg:landscape:py-2 max-lg:landscape:px-3 border-b ${isDark ? 'border-zinc-800' : 'border-gray-200'}`}>
          <div className="flex items-center gap-4">
            <h2 className={`text-xl font-bold ${isDark ? 'text-white' : 'text-gray-900'}`}>
              {isEditMode ? 'Editar propuesta' : esDisponibilidad ? 'Crear disponibilidad' : 'Nueva propuesta'}
            </h2>
            {esDisponibilidad && (
              <span className={`hidden md:inline text-xs ${isDark ? 'text-zinc-400' : 'text-gray-500'}`}>
                Se crea la propuesta con el switch de disponibilidad encendido: el cliente elige el inventario desde un enlace.
              </span>
            )}
          </div>
          <button onClick={handleAttemptClose} className={`p-2 ${isDark ? 'hover:bg-zinc-800' : 'hover:bg-gray-100'} rounded-lg transition-colors`}>
            <X className={`h-5 w-5 ${isDark ? 'text-zinc-400' : 'text-gray-500'}`} />
          </button>
        </div>

        {/* Progress steps */}
        <div className={`px-6 py-3 border-b ${isDark ? 'border-zinc-800 bg-zinc-900/50' : 'border-gray-200 bg-gray-50/50'}`}>
          <div className="flex items-center gap-2">
            {[
              { num: 1, label: 'Cliente', icon: Building2 },
              { num: 2, label: 'Campaña', icon: FileText },
              { num: 3, label: 'Asignar Circuitos', icon: MapPin },
              { num: 4, label: 'Resumen', icon: Layers },
            ].map((s, i) => {
              const stepLocked = enforceStepLock && !canAdvanceToStep(s.num);
              return (
              <React.Fragment key={s.num}>
                <button
                  onClick={() => { if (!stepLocked) setStep(s.num); }}
                  disabled={stepLocked}
                  title={stepLocked ? 'Completa los campos del paso actual antes de avanzar' : undefined}
                  className={`flex items-center gap-2 px-3 py-1.5 rounded-lg text-sm font-medium transition-all ${stepLocked ? 'cursor-not-allowed opacity-60' : ''} ${step === s.num
                    ? 'bg-purple-500/20 text-purple-300 border border-purple-500/40'
                    : step > s.num
                      ? 'bg-emerald-500/10 text-emerald-400 border border-emerald-500/30'
                      : isDark ? 'bg-zinc-800/50 text-zinc-500 border border-zinc-700/50' : 'bg-gray-50 text-gray-400 border border-gray-200'
                    }`}
                >
                  <s.icon className="h-4 w-4" />
                  {s.label}
                </button>
                {i < 3 && <div className={`flex-1 h-px ${isDark ? 'bg-zinc-700' : 'bg-gray-200'}`} />}
              </React.Fragment>
              );
            })}
          </div>
        </div>

        {/* Banner de borrador restaurado */}
        {restoredFromDraft && !isEditMode && (
          <div className="mx-4 mt-2 mb-1 px-3 py-2 rounded-lg bg-amber-500/10 border border-amber-500/30 flex items-center justify-between text-xs text-amber-300">
            <span>
              {prefillQEBooh
                ? 'Prellenado por QEBooh. Revisa los datos y los circuitos, y crea la propuesta.'
                : 'Borrador restaurado. Puedes continuar donde lo dejaste.'}
            </span>
            <button
              type="button"
              onClick={() => { clearDraft(); resetForm(); }}
              className="ml-3 underline hover:text-amber-100 transition-colors whitespace-nowrap"
            >
              Descartar
            </button>
          </div>
        )}

        {/* Content */}
        <div className="flex-1 overflow-y-auto overscroll-contain p-4 sm:p-6 max-lg:landscape:p-3">
          {/* Step 1: Cliente */}
          {step === 1 && (
            <div className="space-y-6">
              {/* Selector de cliente - muestra Marca y luego ID Cliente + Producto */}
              <div className="space-y-2">
                <label className={`text-sm font-medium ${isDark ? 'text-zinc-300' : 'text-gray-700'} flex items-center gap-2`}>
                  <Building2 className="h-4 w-4 text-purple-400" />
                  Cliente
                </label>
                <div className="flex items-center gap-1.5">
                  <span className={`text-[10px] ${isDark ? 'text-zinc-500' : 'text-gray-400'}`}>
                    {cuicData?.length || 0} clientes
                  </span>
                </div>
                <SearchableSelect
                  label="Seleccionar cliente"
                  options={cuicData || []}
                  value={selectedCuic}
                  onChange={(cuic: SAPCuicItem) => {
                    setSelectedCuic(cuic);
                    // Auto-asignar asesor si hay match por sap_asesor_id
                    const asesorId = cuic.ASESOR_U_IDAsesor ? parseInt(String(cuic.ASESOR_U_IDAsesor)) : null;
                    if (asesorId && users) {
                      const asesorUser = users.find((u: any) => u.sap_asesor_id === asesorId);
                      if (asesorUser && !selectedAsignados.some(a => a.id === asesorUser.id)) {
                        setSelectedAsignados(prev => [...prev, { id: asesorUser.id, nombre: asesorUser.nombre, area: asesorUser.area || '', puesto: asesorUser.puesto || '' }]);
                      }
                    }
                  }}
                  onClear={() => setSelectedCuic(null)}
                  displayKey="T2_U_Marca"
                  valueKey="CUIC"
                  searchKeys={['T2_U_Marca', 'T2_U_Producto', 'T0_U_RazonSocial', 'T0_U_Cliente', 'CUIC']}
                  loading={cuicLoading}
                  disabled={isEditMode && !canEditCliente}
                  renderOption={(item) => (
                    <div className="flex items-center gap-2">
                      <div className="flex-1">
                        <div className={`font-medium ${isDark ? 'text-white' : 'text-gray-900'}`}>{item.T2_U_Marca || 'Sin marca'}</div>
                        <div className={`text-xs ${isDark ? 'text-zinc-500' : 'text-gray-400'}`}>
                          ID {item.CUIC} | {item.T2_U_Producto || 'Sin producto'}
                        </div>
                      </div>
                    </div>
                  )}
                  renderSelected={(item) => (
                    <div className="text-left flex items-center gap-2">
                      <div className="flex-1">
                        <div className="font-medium">{item.T2_U_Marca || 'Sin marca'}</div>
                        <div className={`text-[10px] ${isDark ? 'text-zinc-500' : 'text-gray-400'}`}>ID {item.CUIC} | {item.T2_U_Producto || ''}</div>
                      </div>
                    </div>
                  )}
                />
              </div>

              {/* Selected client info - Complete */}
              {selectedCuic && (
                <div className={`p-4 ${isDark ? 'bg-zinc-800/50 border-zinc-700/50' : 'bg-gray-50 border-gray-200'} rounded-xl border`}>
                  {/* Header con CUIC destacado */}
                  <div className={`flex items-start justify-between mb-3 pb-3 border-b ${isDark ? 'border-zinc-700/50' : 'border-gray-200'}`}>
                    <div className="flex items-center gap-3">
                      <div>
                        <span className="text-[10px] text-purple-400 uppercase tracking-wider">ID Cliente</span>
                        <div className="text-xl font-bold text-purple-400">{selectedCuic.CUIC}</div>
                      </div>
                    </div>
                    <div className="text-right">
                      <span className={`text-[10px] ${isDark ? 'text-zinc-500' : 'text-gray-400'} uppercase tracking-wider`}>Categoría</span>
                      <div className="text-sm font-medium text-amber-400">{selectedCuic.T2_U_Categoria || '-'}</div>
                    </div>
                  </div>

                  {/* Grid de información 2 columnas */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-2 text-sm">
                    <div className="flex justify-between">
                      <span className={isDark ? 'text-zinc-500' : 'text-gray-400'}>Marca:</span>
                      <span className={`${isDark ? 'text-white' : 'text-gray-900'} font-medium`}>{selectedCuic.T2_U_Marca || '-'}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className={isDark ? 'text-zinc-500' : 'text-gray-400'}>Producto:</span>
                      <span className={isDark ? 'text-white' : 'text-gray-900'}>{selectedCuic.T2_U_Producto || '-'}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className={isDark ? 'text-zinc-500' : 'text-gray-400'}>Cliente:</span>
                      <span className={isDark ? 'text-white' : 'text-gray-900'}>{selectedCuic.T0_U_Cliente || '-'}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className={isDark ? 'text-zinc-500' : 'text-gray-400'}>Razón Social:</span>
                      <span className={`${isDark ? 'text-white' : 'text-gray-900'} truncate max-w-[180px]`} title={selectedCuic.T0_U_RazonSocial || '-'}>{selectedCuic.T0_U_RazonSocial || '-'}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className={isDark ? 'text-zinc-500' : 'text-gray-400'}>Asesor:</span>
                      <span className="text-emerald-400 font-medium">{selectedCuic.ASESOR_U_Asesor || '-'}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className={isDark ? 'text-zinc-500' : 'text-gray-400'}>Agencia:</span>
                      <span className={isDark ? 'text-white' : 'text-gray-900'}>{selectedCuic.T0_U_Agencia || '-'}</span>
                    </div>
                  </div>
                </div>
              )}

              {/* Asignados with tags - search at bottom */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <label className={`text-sm font-medium ${isDark ? 'text-zinc-300' : 'text-gray-700'} flex items-center gap-2`}>
                    <Users className="h-4 w-4 text-purple-400" />
                    Asignados
                  </label>
                  {selectedAsignados.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setSelectedAsignados([])}
                      className="text-xs text-red-400 hover:text-red-300 flex items-center gap-1"
                    >
                      <Trash2 className="h-3 w-3" />
                      Limpiar todos
                    </button>
                  )}
                </div>
                <MultiSelectTags
                  label="usuario"
                  options={users || []}
                  selected={selectedAsignados}
                  onChange={setSelectedAsignados}
                  displayKey="nombre"
                  valueKey="id"
                  searchKey="nombre"
                />
              </div>
            </div>
          )}

          {/* Step 2: Campaña */}
          {step === 2 && (
            <div className="space-y-6">
              {/* Warning: caras with invalid periods */}
              {invalidCaras.length > 0 && (
                <div className="flex items-start gap-2 px-3 py-2 rounded-lg bg-red-500/10 border border-red-500/30 text-red-400 text-sm">
                  <AlertTriangle className="h-4 w-4 mt-0.5 shrink-0" />
                  <span>
                    <strong>{invalidCaras.length} circuito{invalidCaras.length > 1 ? 's' : ''}</strong> asignado{invalidCaras.length > 1 ? 's' : ''} ya no pertenece{invalidCaras.length > 1 ? 'n' : ''} al rango de fechas actual. Ve a "Asignar Circuito" y elimínalos o ajusta el rango.
                  </span>
                </div>
              )}
              {/* Campaign name */}
              <div className="space-y-2">
                <label className={`text-sm font-medium ${isDark ? 'text-zinc-300' : 'text-gray-700'}`}>Nombre de Campaña</label>
                <input
                  type="text"
                  value={nombreCampania}
                  onChange={(e) => setNombreCampania(e.target.value)}
                  placeholder="Nombre de la campaña..."
                  className={`w-full px-4 py-3 ${isDark ? 'bg-zinc-800 border-zinc-700 text-white placeholder:text-zinc-500' : 'bg-gray-100 border-gray-200 text-gray-900 placeholder:text-gray-400'} border rounded-xl focus:outline-none focus:ring-2 focus:ring-purple-500/50`}
                />
              </div>

              {/* Date range */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <label className={`text-sm font-medium ${isDark ? 'text-zinc-300' : 'text-gray-700'} flex items-center gap-2`}>
                    <Calendar className="h-4 w-4 text-purple-400" />
                    Rango de Fechas
                  </label>
                  {/* Demo (PERIODOS_LIBRES): sin catorcenas, solo fechas libres. */}
                  {PERIODOS_LIBRES ? (
                    <span className={`text-[11px] ${isDark ? 'text-zinc-500' : 'text-gray-400'}`}>
                      Meses de la campaña · fechas libres por circuito
                    </span>
                  ) : (
                  /* Toggle Catorcena / Mensual — UDC (aeropuerto) es SOLO mensual */
                  <div className={`flex items-center ${isDark ? 'bg-zinc-800 border-zinc-700' : 'bg-gray-100 border-gray-200'} rounded-lg border p-0.5`}>
                    {!esUDC && (
                    <button
                      type="button"
                      onClick={() => {
                        setTipoPeriodo('catorcena');
                        setMesInicio(undefined);
                        setMesFin(undefined);
                        setCaras([]);
                        // Clear articulo/formato if incompatible with new period type
                        // (Demo: el artículo es manual, no depende del tipo de periodo.)
                        if (newCara.formato && getRequiredPeriodoForFormato(newCara.formato) !== 'catorcena') {
                          setNewCara(prev => ({ ...prev, formato: '' }));
                        }
                      }}
                      className={`px-3 py-1 text-xs rounded-md transition-all ${tipoPeriodo === 'catorcena' ? 'bg-purple-500/30 text-purple-300 border border-purple-500/40' : isDark ? 'text-zinc-400 hover:text-zinc-300' : 'text-gray-500 hover:text-gray-700'}`}
                    >
                      Catorcena
                    </button>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        setTipoPeriodo('mensual');
                        setCatorcenaInicio(undefined);
                        setCatorcenaFin(undefined);
                        setCaras([]);
                        // Clear articulo/formato if incompatible with new period type
                        // (Demo: el artículo es manual, no depende del tipo de periodo.)
                        if (newCara.formato && getRequiredPeriodoForFormato(newCara.formato) !== 'mensual') {
                          setNewCara(prev => ({ ...prev, formato: '' }));
                        }
                      }}
                      className={`px-3 py-1 text-xs rounded-md transition-all ${tipoPeriodo === 'mensual' ? 'bg-purple-500/30 text-purple-300 border border-purple-500/40' : isDark ? 'text-zinc-400 hover:text-zinc-300' : 'text-gray-500 hover:text-gray-700'}`}
                    >
                      Mensual
                    </button>
                  </div>
                  )}
                </div>

                {tipoPeriodo === 'catorcena' ? (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    {/* Años */}
                    <div className="flex gap-2">
                      <div className="flex-1">
                        <label className={`text-xs ${isDark ? 'text-zinc-500' : 'text-gray-500'}`}>Año Inicio</label>
                        <select
                          value={yearInicio || ''}
                          onChange={(e) => {
                            setYearInicio(e.target.value ? parseInt(e.target.value) : undefined);
                            setCatorcenaInicio(undefined);
                          }}
                          className={`w-full px-3 py-2.5 ${isDark ? 'bg-zinc-800 border-zinc-700 text-white' : 'bg-gray-100 border-gray-200 text-gray-900'} border rounded-lg focus:outline-none focus:ring-2 focus:ring-purple-500/50`}
                        >
                          <option value="">Seleccionar</option>
                          {yearInicioOptions.map(y => (
                            <option key={y} value={y}>{y}</option>
                          ))}
                        </select>
                      </div>
                      <div className="flex-1">
                        <label className={`text-xs ${isDark ? 'text-zinc-500' : 'text-gray-500'}`}>Año Fin</label>
                        <select
                          value={yearFin || ''}
                          onChange={(e) => {
                            setYearFin(e.target.value ? parseInt(e.target.value) : undefined);
                            setCatorcenaFin(undefined);
                          }}
                          className={`w-full px-3 py-2.5 ${isDark ? 'bg-zinc-800 border-zinc-700 text-white' : 'bg-gray-100 border-gray-200 text-gray-900'} border rounded-lg focus:outline-none focus:ring-2 focus:ring-purple-500/50`}
                        >
                          <option value="">Seleccionar</option>
                          {yearFinOptions.map(y => (
                            <option key={y} value={y}>{y}</option>
                          ))}
                        </select>
                      </div>
                    </div>
                    {/* Catorcenas */}
                    <div className="flex gap-2">
                      <div className="flex-1">
                        <label className={`text-xs ${isDark ? 'text-zinc-500' : 'text-gray-500'}`}>Cat. Inicio</label>
                        <select
                          value={catorcenaInicio || ''}
                          onChange={(e) => setCatorcenaInicio(e.target.value ? parseInt(e.target.value) : undefined)}
                          disabled={!yearInicio}
                          className={`w-full px-3 py-2.5 ${isDark ? 'bg-zinc-800 border-zinc-700 text-white' : 'bg-gray-100 border-gray-200 text-gray-900'} border rounded-lg focus:outline-none focus:ring-2 focus:ring-purple-500/50 disabled:opacity-50`}
                        >
                          <option value="">Seleccionar</option>
                          {catorcenasInicioOptions.map(c => (
                            <option key={c.id} value={c.numero_catorcena}>
                              Cat {c.numero_catorcena} / {c.a_o}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div className="flex-1">
                        <label className={`text-xs ${isDark ? 'text-zinc-500' : 'text-gray-500'}`}>Cat. Fin</label>
                        <select
                          value={catorcenaFin || ''}
                          onChange={(e) => setCatorcenaFin(e.target.value ? parseInt(e.target.value) : undefined)}
                          disabled={!yearFin}
                          className={`w-full px-3 py-2.5 ${isDark ? 'bg-zinc-800 border-zinc-700 text-white' : 'bg-gray-100 border-gray-200 text-gray-900'} border rounded-lg focus:outline-none focus:ring-2 focus:ring-purple-500/50 disabled:opacity-50`}
                        >
                          <option value="">Seleccionar</option>
                          {catorcenasFinOptions.map(c => (
                            <option key={c.id} value={c.numero_catorcena}>
                              Cat {c.numero_catorcena} / {c.a_o}
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>
                  </div>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    {/* Años */}
                    <div className="flex gap-2">
                      <div className="flex-1">
                        <label className={`text-xs ${isDark ? 'text-zinc-500' : 'text-gray-500'}`}>Año Inicio</label>
                        <select
                          value={yearInicio || ''}
                          onChange={(e) => {
                            setYearInicio(e.target.value ? parseInt(e.target.value) : undefined);
                            setMesInicio(undefined);
                          }}
                          className={`w-full px-3 py-2.5 ${isDark ? 'bg-zinc-800 border-zinc-700 text-white' : 'bg-gray-100 border-gray-200 text-gray-900'} border rounded-lg focus:outline-none focus:ring-2 focus:ring-purple-500/50`}
                        >
                          <option value="">Seleccionar</option>
                          {yearInicioOptions.map(y => (
                            <option key={y} value={y}>{y}</option>
                          ))}
                        </select>
                      </div>
                      <div className="flex-1">
                        <label className={`text-xs ${isDark ? 'text-zinc-500' : 'text-gray-500'}`}>Año Fin</label>
                        <select
                          value={yearFin || ''}
                          onChange={(e) => {
                            setYearFin(e.target.value ? parseInt(e.target.value) : undefined);
                            setMesFin(undefined);
                          }}
                          className={`w-full px-3 py-2.5 ${isDark ? 'bg-zinc-800 border-zinc-700 text-white' : 'bg-gray-100 border-gray-200 text-gray-900'} border rounded-lg focus:outline-none focus:ring-2 focus:ring-purple-500/50`}
                        >
                          <option value="">Seleccionar</option>
                          {yearFinOptions.map(y => (
                            <option key={y} value={y}>{y}</option>
                          ))}
                        </select>
                      </div>
                    </div>
                    {/* Meses */}
                    <div className="flex gap-2">
                      <div className="flex-1">
                        <label className={`text-xs ${isDark ? 'text-zinc-500' : 'text-gray-500'}`}>Mes Inicio</label>
                        <select
                          value={mesInicio || ''}
                          onChange={(e) => setMesInicio(e.target.value ? parseInt(e.target.value) : undefined)}
                          disabled={!yearInicio}
                          className={`w-full px-3 py-2.5 ${isDark ? 'bg-zinc-800 border-zinc-700 text-white' : 'bg-gray-100 border-gray-200 text-gray-900'} border rounded-lg focus:outline-none focus:ring-2 focus:ring-purple-500/50 disabled:opacity-50`}
                        >
                          <option value="">Seleccionar</option>
                          {mesInicioOptions.map(m => (
                            <option key={m} value={m}>{MESES[m - 1]}</option>
                          ))}
                        </select>
                      </div>
                      <div className="flex-1">
                        <label className={`text-xs ${isDark ? 'text-zinc-500' : 'text-gray-500'}`}>Mes Fin</label>
                        <select
                          value={mesFin || ''}
                          onChange={(e) => setMesFin(e.target.value ? parseInt(e.target.value) : undefined)}
                          disabled={!yearFin}
                          className={`w-full px-3 py-2.5 ${isDark ? 'bg-zinc-800 border-zinc-700 text-white' : 'bg-gray-100 border-gray-200 text-gray-900'} border rounded-lg focus:outline-none focus:ring-2 focus:ring-purple-500/50 disabled:opacity-50`}
                        >
                          <option value="">Seleccionar</option>
                          {mesFinOptions.map(m => (
                            <option key={m} value={m}>{MESES[m - 1]}</option>
                          ))}
                        </select>
                      </div>
                    </div>
                  </div>
                )}
              </div>

              {/* Descripción */}
              <div className="space-y-2">
                <label className={`text-sm font-medium ${isDark ? 'text-zinc-300' : 'text-gray-700'}`}>Descripción Trafico</label>
                <textarea
                  value={descripcion}
                  onChange={(e) => setDescripcion(e.target.value)}
                  placeholder="Descripción detallada de la campaña..."
                  rows={4}
                  className={`w-full px-4 py-3 ${isDark ? 'bg-zinc-800 border-zinc-700 text-white placeholder:text-zinc-500' : 'bg-gray-100 border-gray-200 text-gray-900 placeholder:text-gray-400'} border rounded-xl focus:outline-none focus:ring-2 focus:ring-purple-500/50 resize-none`}
                />
              </div>

              {/* Notas Dirección */}
              <div className="space-y-2">
                {isEditMode && editSolicitudId ? (
                  // Modo edición: bitácora readonly. La nueva nota se pide en el
                  // mini-modal al Guardar cambios (si dispara autorización).
                  <div className={`px-4 py-3 rounded-xl border ${isDark ? 'bg-zinc-800/40 border-zinc-700' : 'bg-gray-50 border-gray-200'}`}>
                    <NotasDireccionBitacora
                      idSolicitud={editSolicitudId}
                      isDark={isDark}
                      variant="inline"
                    />
                    <p className={`mt-2 text-[11px] italic ${isDark ? 'text-zinc-500' : 'text-gray-500'}`}>
                      Al guardar, si se dispara una autorización nueva se te pedirá una nota específica para esa autorización.
                    </p>
                  </div>
                ) : (
                  <>
                    <label className={`text-sm font-medium ${isDark ? 'text-zinc-300' : 'text-gray-700'}`}>Notas Dirección</label>
                    <textarea
                      value={notas}
                      onChange={(e) => setNotas(e.target.value)}
                      placeholder="Notas breves..."
                      rows={4}
                      className={`w-full px-4 py-3 ${isDark ? 'bg-zinc-800 border-zinc-700 text-white placeholder:text-zinc-500' : 'bg-gray-100 border-gray-200 text-gray-900 placeholder:text-gray-400'} border rounded-xl focus:outline-none focus:ring-2 focus:ring-purple-500/50 resize-none`}
                    />
                  </>
                )}
              </div>
            </div>
          )}

          {/* Step 3: Ubicaciones */}
          {step === 3 && (
            <div className="space-y-6">
              {/* KPIs Totales */}
              <div className="p-4 bg-purple-500/10 rounded-xl border border-purple-500/30">
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
                  <div className="text-center">
                    <div className={`text-2xl font-bold ${isDark ? 'text-white' : 'text-gray-900'}`}>{totals.totalRenta}</div>
                    <div className={`text-xs ${isDark ? 'text-zinc-400' : 'text-gray-500'}`}>{totals.allPuentePeatonal ? 'Puentes' : 'Caras'}</div>
                  </div>
                  <div className="text-center">
                    <div className={`text-2xl font-bold ${isDark ? 'text-zinc-300' : 'text-gray-700'}`}>{formatCurrency(totals.totalBruto)}</div>
                    <div className={`text-xs ${isDark ? 'text-zinc-400' : 'text-gray-500'}`}>Tarifas</div>
                  </div>
                  <div className="text-center">
                    <div className="text-2xl font-bold text-emerald-400">{totals.totalDescuento > 0 ? `−${formatCurrency(totals.totalDescuento)}` : '—'}</div>
                    <div className={`text-xs ${isDark ? 'text-zinc-400' : 'text-gray-500'}`}>Descuento</div>
                  </div>
                  <div className="text-center">
                    <div className="text-2xl font-bold text-amber-400">{formatCurrency(totals.totalPrecio)}</div>
                    <div className={`text-xs ${isDark ? 'text-zinc-400' : 'text-gray-500'}`}>Inversión</div>
                  </div>
                </div>
              </div>

              {/* Add cara form */}
              <div ref={circuitFormRef} className={`p-4 ${isDark ? 'bg-zinc-800/30 border-zinc-700/50' : 'bg-gray-50 border-gray-200'} rounded-xl border`}>
                <div className="flex items-center justify-between mb-4">
                  <h3 className={`text-sm font-semibold ${isDark ? 'text-white' : 'text-gray-900'} flex items-center gap-2`}>
                    <Plus className="h-4 w-4 text-purple-400" />
                    {editingCaraId ? 'Editar Circuito' : 'Agregar Circuito'}
                  </h3>
                  {/* Toggle Modo Masivo (solo catorcena) */}
                  {tipoPeriodo === 'catorcena' && (
                    <label className={`flex items-center gap-2 text-xs cursor-pointer select-none ${isDark ? 'text-zinc-300' : 'text-gray-700'}`}>
                      <span>Modo masivo</span>
                      <button
                        type="button"
                        onClick={() => {
                          const next = !modoMasivo;
                          setModoMasivo(next);
                          // Al apagar, limpiar el cat fin
                          if (!next) setNewCara({ ...newCara, periodoFinCat: '' });
                        }}
                        className={`relative inline-flex h-5 w-9 items-center rounded-full transition-colors ${modoMasivo ? 'bg-purple-500' : (isDark ? 'bg-zinc-700' : 'bg-gray-300')}`}
                        title="Crea o actualiza varias caras en un rango de catorcenas"
                      >
                        <span className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${modoMasivo ? 'translate-x-4' : 'translate-x-0.5'}`} />
                      </button>
                      <span className={`text-[10px] uppercase font-semibold ${modoMasivo ? 'text-purple-400' : (isDark ? 'text-zinc-500' : 'text-gray-400')}`}>
                        {modoMasivo ? 'ON' : 'OFF'}
                      </span>
                    </label>
                  )}
                </div>

                {/* Row 1: Operación (captura manual: tipo + clave) */}
                <div className="mb-4">
                  <label className={`text-xs ${isDark ? 'text-zinc-500' : 'text-gray-500'} flex items-center gap-1 mb-1`}>
                    <Package className="h-3 w-3" />
                    Operación<span className="text-red-400 ml-0.5" title="Obligatorio">*</span>
                  </label>
                  <ArticuloManualInput
                    value={newCara.articulo}
                    isDark={isDark}
                    onChange={(art) => {
                      if (!art) {
                        setNewCara({ ...newCara, articulo: null, articuloBf: null });
                        return;
                      }
                      const { operacion, clave } = parsearArticulo(art.ItemCode);
                      const esCT = operacion === 'CT';
                      const sinBonif = operacion === 'IM' || operacion === 'IN' || operacion === 'ES';
                      setNewCara({
                        ...newCara,
                        articulo: art,
                        // Cortesía: sin tarifa ni renta.
                        tarifaPublica: esCT ? 0 : newCara.tarifaPublica,
                        renta: esCT ? 0 : newCara.renta,
                        bonificacion: sinBonif ? 0 : newCara.bonificacion,
                        // Renta: la bonificación se registra como su pareja BF-<clave>.
                        articuloBf: operacion === 'RT' ? componerBf(clave) : null,
                      });
                    }}
                  />
                </div>

                {/* UDC: pantallas que mapea el artículo (auto-selección visual; es
                    inventario digital, sin reserva real). Con mapeo se listan con su
                    ficha; sin mapeo, la operación corre en todas las pantallas. */}
                {esUDC && newCara.articulo && !newCaraEsGranFormato && (
                  <div className={`mb-4 rounded-lg border px-3 py-2.5 ${isDark ? 'border-cyan-500/25 bg-cyan-500/5' : 'border-cyan-200 bg-cyan-50/60'}`}>
                    <div className="flex items-center gap-1.5 mb-2">
                      <MapPin className={`h-3.5 w-3.5 ${isDark ? 'text-cyan-400' : 'text-cyan-600'}`} />
                      <span className={`text-xs font-semibold ${isDark ? 'text-cyan-200' : 'text-cyan-800'}`}>
                        {udcRentaLocked
                          ? `Pantallas de esta operación (${udcPantallasNewCara!.length})`
                          : 'Pantallas del aeropuerto'}
                      </span>
                    </div>
                    {udcRentaLocked ? (
                      <div className="flex flex-wrap gap-2">
                        {udcPantallasNewCara!.map(num => {
                          const f = udcFichaDe(num);
                          const nombre = f?.nombre || `DIGITAL ${num}`;
                          const img = udcFichaImg(num);
                          return (
                            <a
                              key={num}
                              href={img || undefined}
                              target="_blank"
                              rel="noopener noreferrer"
                              title={img ? `${nombre} — ver ficha técnica` : nombre}
                              className={`flex items-center gap-2 rounded-lg border px-2 py-1 transition-colors ${isDark ? 'border-zinc-700 bg-zinc-800/60 hover:border-cyan-500/40' : 'border-gray-200 bg-white hover:border-cyan-400'} ${img ? 'cursor-pointer' : 'cursor-default'}`}
                            >
                              {img && (
                                <img src={img} alt={nombre} className="h-8 w-12 object-cover rounded shrink-0" draggable={false} />
                              )}
                              <div className="min-w-0">
                                <div className={`text-[11px] font-medium ${isDark ? 'text-white' : 'text-gray-900'}`}>{nombre}</div>
                                {f?.zona && <div className={`text-[9px] ${isDark ? 'text-zinc-500' : 'text-gray-400'}`}>{f.zona}</div>}
                              </div>
                            </a>
                          );
                        })}
                      </div>
                    ) : (
                      <p className={`text-[11px] ${isDark ? 'text-zinc-400' : 'text-gray-500'}`}>
                        Esta operación corre en todas las pantallas del aeropuerto; las “caras” se capturan a mano.
                      </p>
                    )}
                  </div>
                )}

                {/* Row 2: Plaza, Ciudad (opcional), Formato, Tipo */}
                <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-3 mb-4">
                  {/* Plaza (UI); internally seleciona estado+ciudades */}
                  <div>
                    <label className={`text-xs ${isDark ? 'text-zinc-500' : 'text-gray-500'}`}>Plaza<span className="text-red-400 ml-0.5" title="Obligatorio">*</span></label>
                    <select
                      value={newCara.plaza || newCara.estado}
                      onChange={(e) => {
                        const val = e.target.value;
                        // Special: CDMX / AM combina 2 estados
                        if (val === CDMX_AM_LABEL) {
                          setNewCara({ ...newCara, plaza: val, estado: val, ciudades: [] });
                          return;
                        }
                        // Buscar plaza en filtros
                        const plazaInfo = inventarioFilters?.plazas?.find(p => p.plaza === val);
                        if (plazaInfo) {
                          const estadoPrim = plazaInfo.estados[0] || '';
                          setNewCara({
                            ...newCara,
                            plaza: val,
                            estado: estadoPrim,
                            ciudades: [],
                          });
                        } else {
                          // Fallback: val puede ser un estado (backward compat)
                          setNewCara({ ...newCara, plaza: val, estado: val, ciudades: [] });
                        }
                      }}
                      className={`w-full px-3 py-2 ${isDark ? 'bg-zinc-800 border-zinc-700 text-white' : 'bg-gray-100 border-gray-200 text-gray-900'} border rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-purple-500/50`}
                    >
                      <option value="">Seleccionar</option>
                      {/* Demo: las plazas salen solo del inventario. La firma "CDMX / AM" de
                          QEB se ofrece únicamente si un circuito viejo ya la trae. */}
                      {(newCara.plaza === CDMX_AM_LABEL || newCara.estado === CDMX_AM_LABEL) && (
                        <option value={CDMX_AM_LABEL}>{CDMX_AM_LABEL}</option>
                      )}
                      {(inventarioFilters?.plazas && inventarioFilters.plazas.length > 0
                        ? inventarioFilters.plazas.map(p => p.plaza)
                        : (inventarioFilters?.estados || [])
                      ).map(p => (
                        <option key={p} value={p}>{p}</option>
                      ))}
                    </select>
                  </div>

                  {/* Ciudad (opcional) — con zona por mapa la sustituyen los pines */}
                  <div>
                    <label className={`text-xs ${isDark ? 'text-zinc-500' : 'text-gray-500'}`}>{esZonaMapa(newCara.zonaMapa) ? 'Municipios' : 'Ciudad (opcional)'}</label>
                    {esZonaMapa(newCara.zonaMapa) ? (
                      <div className={`w-full px-3 py-2 rounded-lg text-sm border ${isDark ? 'bg-zinc-800/50 border-zinc-700 text-zinc-400' : 'bg-gray-50 border-gray-200 text-gray-500'}`}>Definidos por el mapa</div>
                    ) : (
                    <MultiSelectDropdown
                      // Union: siempre incluir las ciudades ya seleccionadas aunque no esten
                      // en filteredCiudades (p.ej. caras editadas con estado/plaza vacio),
                      // para que se vean y se puedan quitar en vez de quedar ocultas.
                      options={Array.from(new Set([...filteredCiudades, ...newCara.ciudades])).sort((a, b) => a.localeCompare(b))}
                      selected={newCara.ciudades}
                      onChange={(selected) => setNewCara({ ...newCara, ciudades: selected })}
                      placeholder="Seleccionar ciudades..."
                    />
                    )}
                  </div>

                  {/* Formato */}
                  <div>
                    <label className={`text-xs ${isDark ? 'text-zinc-500' : 'text-gray-500'}`}>
                      Formato<span className="text-red-400 ml-0.5" title="Obligatorio">*</span> {newCara.formato && <span className="text-purple-400">({newCara.formato.split(',').filter(Boolean).length})</span>}
                    </label>
                    {(() => {
                      // Multi-select de formatos (igual que en propuestas/campañas) para que
                      // se puedan combinar PARABUS + MUPIS en artículos digitales.
                      const baseOptions = newCara.articulo && parseCircuitoDigital(newCara.articulo.ItemCode)
                        ? ['MIXTO']
                        : [];
                      const periodOptions = tipoPeriodo === 'mensual'
                        ? (inventarioFilters?.formatos && inventarioFilters.formatos.length > 0
                            ? inventarioFilters.formatos
                            : FORMATOS_MENSUALES)
                        : filteredFormatos;
                      const optionsArr = [...baseOptions, ...periodOptions.filter(f => !baseOptions.includes(f))]
                        .map(f => ({ formato: f }));
                      const selectedArr = (newCara.formato ? newCara.formato.split(',').map(s => s.trim()).filter(Boolean) : [])
                        .map(f => ({ formato: f }));
                      return (
                        <MultiSelectTags
                          label="formato"
                          options={optionsArr}
                          selected={selectedArr}
                          onChange={(items) => setNewCara({ ...newCara, formato: items.map((i: { formato: string }) => i.formato).join(', ') })}
                          displayKey="formato"
                          valueKey="formato"
                          searchKey="formato"
                        />
                      );
                    })()}
                  </div>

                  {/* Tipo (Tradicional / Digital). Demo: el artículo es manual, así
                      que el tipo se elige siempre a mano (alta y edición). */}
                  <div>
                    <label className={`text-xs ${isDark ? 'text-zinc-500' : 'text-gray-500'}`}>Tipo<span className="text-red-400 ml-0.5" title="Obligatorio">*</span></label>
                    <select
                      value={esUDC && !newCaraEsGranFormato ? 'Digital' : newCara.tipo}
                      onChange={(e) => !(esUDC && !newCaraEsGranFormato) && setNewCara({ ...newCara, tipo: e.target.value as 'Tradicional' | 'Digital' | '' })}
                      disabled={esUDC && !newCaraEsGranFormato}
                      className={`w-full px-3 py-2 ${isDark ? 'bg-zinc-800 border-zinc-700 text-white' : 'bg-gray-100 border-gray-200 text-gray-900'} border rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-purple-500/50 ${(esUDC && !newCaraEsGranFormato) ? 'opacity-60 cursor-not-allowed' : ''}`}
                    >
                      {esUDC && !newCaraEsGranFormato ? (
                        <option value="Digital">Digital</option>
                      ) : (
                        <>
                          <option value="">Seleccionar</option>
                          {filteredTipos.map(t => (
                            <option key={t} value={t}>{t}</option>
                          ))}
                        </>
                      )}
                    </select>
                  </div>
                </div>

                {/* Zona del circuito: por campos o por mapa (pines y radios) */}
                <div className="mb-4">
                  <label className={`block text-xs mb-1 ${isDark ? 'text-zinc-500' : 'text-gray-500'}`}>Zona</label>
                  <ZonaCircuitoEditor
                    value={newCara.zonaMapa}
                    onChange={(z) => setNewCara({ ...newCara, zonaMapa: z, ...(z ? { ciudades: [] } : {}) })}
                    plaza={newCara.plaza || newCara.estado}
                    isDark={isDark}
                  />
                </div>

                {/* Row 3: Periodo, Caras, Descuento */}
                <div className={`grid grid-cols-1 sm:grid-cols-2 ${tipoPeriodo === 'mensual' ? 'md:grid-cols-3 lg:grid-cols-6' : 'md:grid-cols-4'} gap-3 mb-4`}>
                  {/* Periodo */}
                  {tipoPeriodo === 'mensual' ? (
                    <>
                      <div>
                        <label className={`text-xs ${isDark ? 'text-zinc-500' : 'text-gray-500'}`}>Mes<span className="text-red-400 ml-0.5" title="Obligatorio">*</span></label>
                        <select
                          value={newCara.periodo}
                          onChange={(e) => {
                            const val = e.target.value;
                            const match = availablePeriods.find(p => `${p.a_o}-${p.numero_catorcena}` === val);
                            setNewCara({ ...newCara, periodo: val, periodoInicioCustom: match?.fecha_inicio || '', periodoFinCustom: match?.fecha_fin || '' });
                          }}
                          disabled={availablePeriods.length === 0}
                          className={`w-full px-2 py-2 ${isDark ? 'bg-zinc-800 border-zinc-700 text-white' : 'bg-gray-100 border-gray-200 text-gray-900'} border rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-purple-500/50 disabled:opacity-50`}
                        >
                          <option value="">Seleccionar</option>
                          {availablePeriods.map(p => (
                            <option key={`${p.a_o}-${p.numero_catorcena}`} value={`${p.a_o}-${p.numero_catorcena}`}>
                              {MESES[p.numero_catorcena - 1]} {p.a_o}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label className={`text-xs ${isDark ? 'text-zinc-500' : 'text-gray-500'}`}>Fecha Inicio<span className="text-red-400 ml-0.5" title="Obligatorio">*</span></label>
                        <input
                          type="date"
                          value={newCara.periodoInicioCustom}
                          onChange={(e) => setNewCara({ ...newCara, periodoInicioCustom: e.target.value })}
                          disabled={!newCara.periodo}
                          min={availablePeriods.length > 0 ? availablePeriods[0].fecha_inicio : undefined}
                          max={newCara.periodoFinCustom || (availablePeriods.length > 0 ? availablePeriods[availablePeriods.length - 1].fecha_fin : undefined)}
                          className={`w-full px-2 py-2 ${isDark ? 'bg-zinc-800 border-zinc-700 text-white' : 'bg-gray-100 border-gray-200 text-gray-900'} border rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-purple-500/50 disabled:opacity-50`}
                        />
                        {/* Hora inicio (solo digital): agrupada con su fecha (feedback Jos). */}
                        {newCara.tipo === 'Digital' && (
                          <div className="mt-1.5">
                            <label className={`text-xs ${isDark ? 'text-zinc-500' : 'text-gray-500'} block mb-1`}>Hora inicio</label>
                            <TimeInput value={newCara.horaInicio} onChange={(val) => setNewCara({ ...newCara, horaInicio: val })} disabled={!newCara.periodo} isDark={isDark} ariaLabel="Hora inicio" />
                          </div>
                        )}
                      </div>
                      <div>
                        <label className={`text-xs ${isDark ? 'text-zinc-500' : 'text-gray-500'}`}>Fecha Fin<span className="text-red-400 ml-0.5" title="Obligatorio">*</span></label>
                        <input
                          type="date"
                          value={newCara.periodoFinCustom}
                          onChange={(e) => setNewCara({ ...newCara, periodoFinCustom: e.target.value })}
                          disabled={!newCara.periodo}
                          min={newCara.periodoInicioCustom || (availablePeriods.length > 0 ? availablePeriods[0].fecha_inicio : undefined)}
                          max={availablePeriods.length > 0 ? availablePeriods[availablePeriods.length - 1].fecha_fin : undefined}
                          className={`w-full px-2 py-2 ${isDark ? 'bg-zinc-800 border-zinc-700 text-white' : 'bg-gray-100 border-gray-200 text-gray-900'} border rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-purple-500/50 disabled:opacity-50`}
                        />
                        {/* Hora fin (solo digital): agrupada con su fecha (feedback Jos). */}
                        {newCara.tipo === 'Digital' && (
                          <div className="mt-1.5">
                            <label className={`text-xs ${isDark ? 'text-zinc-500' : 'text-gray-500'} block mb-1`}>Hora fin</label>
                            <TimeInput value={newCara.horaFin} onChange={(val) => setNewCara({ ...newCara, horaFin: val })} disabled={!newCara.periodo} isDark={isDark} ariaLabel="Hora fin" />
                          </div>
                        )}
                      </div>
                    </>
                  ) : (
                    <>
                    <div>
                      <label className={`text-xs ${isDark ? 'text-zinc-500' : 'text-gray-500'}`}>{modoMasivo ? 'Cat. Inicio' : 'Periodo'}</label>
                      <select
                        value={newCara.periodo}
                        onChange={(e) => setNewCara({ ...newCara, periodo: e.target.value })}
                        disabled={availablePeriods.length === 0}
                        className={`w-full px-3 py-2 ${isDark ? 'bg-zinc-800 border-zinc-700 text-white' : 'bg-gray-100 border-gray-200 text-gray-900'} border rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-purple-500/50 disabled:opacity-50`}
                      >
                        <option value="">Seleccionar</option>
                        {availablePeriods.map(p => (
                          <option key={`${p.a_o}-${p.numero_catorcena}`} value={`${p.a_o}-${p.numero_catorcena}`}>
                            Cat {p.numero_catorcena} / {p.a_o}
                          </option>
                        ))}
                      </select>
                    </div>
                    {modoMasivo && (
                      <div>
                        <label className={`text-xs ${isDark ? 'text-zinc-500' : 'text-gray-500'}`}>Cat. Fin</label>
                        <select
                          value={newCara.periodoFinCat}
                          onChange={(e) => setNewCara({ ...newCara, periodoFinCat: e.target.value })}
                          disabled={!newCara.periodo}
                          className={`w-full px-3 py-2 ${isDark ? 'bg-zinc-800 border-zinc-700 text-white' : 'bg-gray-100 border-gray-200 text-gray-900'} border rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-purple-500/50 disabled:opacity-50`}
                        >
                          <option value="">Solo {newCara.periodo ? `Cat ${newCara.periodo.split('-')[1]}` : 'una'}</option>
                          {availablePeriods
                            .filter(p => {
                              if (!newCara.periodo) return false;
                              const [yStr, cStr] = newCara.periodo.split('-');
                              const yIni = parseInt(yStr);
                              const cIni = parseInt(cStr);
                              return (p.a_o * 100 + p.numero_catorcena) >= (yIni * 100 + cIni);
                            })
                            .map(p => (
                              <option key={`${p.a_o}-${p.numero_catorcena}-fin`} value={`${p.a_o}-${p.numero_catorcena}`}>
                                Cat {p.numero_catorcena} / {p.a_o}
                              </option>
                            ))}
                        </select>
                      </div>
                    )}
                    </>
                  )}

                  {/* Renta */}
                  <div>
                    <label className={`text-xs ${isDark ? 'text-zinc-500' : 'text-gray-500'}`}>
                      {newCara.articulo?.ItemCode?.toUpperCase().startsWith('CT') ? 'Caras en Cortesía' : newCara.articulo?.ItemCode?.toUpperCase().startsWith('IM') ? 'Impresiones' : isServicioCFArticle(newCara.articulo?.ItemCode) ? 'Servicios' : newCara.articulo?.ItemCode?.toUpperCase().startsWith('IN') ? 'Intercambio' : isEspecialArticle(newCara.articulo?.ItemCode || '') ? 'Producción activación' : 'Caras'}<span className="text-red-400 ml-0.5" title="Obligatorio">*</span>
                    </label>
                    <input
                      type="number"
                      min={0}
                      value={newCara.renta || ''}
                      onChange={(e) => {
                        const v = parseInt(e.target.value) || 0;
                        setNewCara({ ...newCara, renta: v });
                      }}
                      placeholder='0'
                      disabled={newCara.articulo?.ItemCode?.toUpperCase().startsWith('CT') || udcRentaLocked || (newCara.modoSeleccion === 'mapa' && !editingCaraId)}
                      title={udcRentaLocked ? 'Fijo: una cara por cada pantalla de la operación' : undefined}
                      className={`w-full px-3 py-2 ${isDark ? 'bg-zinc-800 border-zinc-700 text-white' : 'bg-gray-100 border-gray-200 text-gray-900'} border rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-purple-500/50 disabled:opacity-40 disabled:cursor-not-allowed`}
                    />
                  </div>

                  {/* Demo: en vez de tarifa pública, descuento % sobre la tarifa de cada cara */}
                  <div>
                    <label className={`text-xs ${isDark ? 'text-zinc-500' : 'text-gray-500'}`}>Descuento (%)</label>
                    <input
                      type="number"
                      min={0}
                      max={100}
                      step="0.5"
                      inputMode="decimal"
                      value={newCara.descuento || ''}
                      onChange={(e) => {
                        const v = Math.min(Math.max(parseFloat(e.target.value) || 0, 0), 100);
                        setNewCara({ ...newCara, descuento: v });
                      }}
                      placeholder="0"
                      className={`w-full px-3 py-2 ${isDark ? 'bg-zinc-800 border-zinc-700' : 'bg-gray-100 border-gray-200'} border rounded-lg text-emerald-400 text-sm font-medium focus:outline-none focus:ring-2 focus:ring-purple-500/50`}
                    />
                  </div>
                </div>

                {/* Demo: sin NSE (el inventario no lo trae). */}

                {/* Switch por circuito: disponibilidad para el cliente o elegir en el mapa */}
                {(
                  <div className="mb-4">
                    <SeleccionInventarioCircuito
                      circuito={(() => {
                        const per = newCara.periodo ? availablePeriods.find(p => `${p.a_o}-${p.numero_catorcena}` === newCara.periodo) : undefined;
                        const ini = tipoPeriodo === 'mensual' ? newCara.periodoInicioCustom : per?.fecha_inicio;
                        const fin = tipoPeriodo === 'mensual' ? newCara.periodoFinCustom : per?.fecha_fin;
                        if (!newCara.formato || !ini || !fin) return null;
                        return {
                          formato: newCara.formato,
                          tipo: newCara.tipo || undefined,
                          nivel_socioeconomico: newCara.nse.join(',') || undefined,
                          estados: newCara.plaza || newCara.estado || undefined,
                          ciudad: zonaParaGuardar(newCara.zonaMapa) ? '' : newCara.ciudades.join(', '),
                          zona_mapa: zonaParaGuardar(newCara.zonaMapa),
                          inicio_periodo: String(ini).slice(0, 10),
                          fin_periodo: String(fin).slice(0, 10),
                        };
                      })()}
                      excluir={(() => {
                        // Caras ya elegidas en otros circuitos de esta propuesta que se enciman en fechas.
                        const per = newCara.periodo ? availablePeriods.find(p => `${p.a_o}-${p.numero_catorcena}` === newCara.periodo) : undefined;
                        const ini = String((tipoPeriodo === 'mensual' ? newCara.periodoInicioCustom : per?.fecha_inicio) || '').slice(0, 10);
                        const fin = String((tipoPeriodo === 'mensual' ? newCara.periodoFinCustom : per?.fecha_fin) || '').slice(0, 10);
                        if (!ini || !fin) return [];
                        return caras
                          .filter(c => c.id !== editingCaraId && String(c.periodoInicio).slice(0, 10) <= fin && String(c.periodoFin).slice(0, 10) >= ini)
                          .flatMap(c => c.inventarioIds || []);
                      })()}
                      modo={newCara.modoSeleccion}
                      onModo={(modo) => setNewCara(prev => ({ ...prev, modoSeleccion: modo, inventarioIds: [], tarifasSel: [] }))}
                      caras={newCara.renta}
                      descuento={newCara.descuento}
                      seleccion={newCara.inventarioIds}
                      onSeleccion={(ids: number[], piezas: PiezaLibre[]) => setNewCara(prev => ({
                        ...prev,
                        inventarioIds: ids,
                        tarifasSel: piezas.map(p => Number(p.tarifa_publica) || 0),
                        ...(prev.modoSeleccion === 'mapa' ? { renta: ids.length } : {}),
                      }))}
                      isDark={isDark}
                      soloModo={!!editingCaraId}
                    />
                  </div>
                )}

                {/* Preview: Cortesia info */}
                {newCara.articulo?.ItemCode?.toUpperCase().startsWith('CT') && newCara.bonificacion > 0 && (
                  <div className="mt-4 p-3 bg-cyan-500/10 rounded-lg border border-cyan-500/20 space-y-2">
                    <div className="flex items-center justify-between text-xs">
                      <span className="text-cyan-300 font-medium">Cortesía</span>
                      <span className="text-cyan-300">{newCara.bonificacion} caras (sin costo)</span>
                    </div>
                  </div>
                )}

                {/* Preview: Circuito Digital info */}
                {newCara.articulo && (() => {
                  const circ = parseCircuitoDigital(newCara.articulo.ItemCode);
                  if (!circ) return null;
                  const total = newCara.renta + newCara.bonificacion;
                  const muebles = circuitoMuebles
                    ? Object.entries(circuitoMuebles).map(([m, c]) => `${m}: ${c}`).join(' · ')
                    : '';
                  return (
                    <div className={`mt-4 p-3 rounded-lg border ${isDark ? 'bg-violet-500/10 border-violet-500/30' : 'bg-violet-50 border-violet-200'}`}>
                      <div className="flex items-center justify-between mb-2">
                        <span className={`text-xs font-semibold ${isDark ? 'text-violet-300' : 'text-violet-700'}`}>
                          🔁 Circuito Digital · {circ.ctoLabel} · {circ.plazaLabel}
                        </span>
                        <span className={`text-xs ${isDark ? 'text-violet-200' : 'text-violet-700'}`}>
                          Total: {total} caras (fijo) · Auto-reserva al crear propuesta
                        </span>
                      </div>
                      {muebles && (
                        <div className={`text-[10px] ${isDark ? 'text-violet-300' : 'text-violet-600'} mb-1`}>
                          Mezcla: {muebles}
                        </div>
                      )}
                      <div className={`text-[10px] ${isDark ? 'text-zinc-400' : 'text-gray-500'}`}>
                        Renta: {newCara.renta} · Bonif: {newCara.bonificacion} · Autorización: aprobado automático
                      </div>
                    </div>
                  );
                })()}

                {/* Bonificación: se registra sola como la pareja BF del artículo de renta */}
                {newCara.bonificacion > 0 && newCara.articuloBf && (
                  <div className={`mt-3 p-3 ${isDark ? 'bg-emerald-900/10 border-emerald-500/20' : 'bg-emerald-50 border-emerald-200'} rounded-lg border text-xs ${isDark ? 'text-emerald-300' : 'text-emerald-700'}`}>
                    La bonificación se registrará como <span className="font-medium">{mostrarOperacion(newCara.articuloBf.ItemCode)}</span>
                  </div>
                )}

                <div className="mt-4 flex items-center gap-3">
                  <button
                    type="button"
                    onClick={handleAddCara}
                    disabled={(() => {
                      const esCirc = newCara.articulo ? !!parseCircuitoDigital(newCara.articulo.ItemCode) : false;
                      const esArtUDCBtn = newCara.articulo ? esArticuloUDC(newCara.articulo.ItemCode, newCara.articulo.ItemName) : false;
                      const baseInvalid = !newCara.articulo || !newCara.estado || !newCara.formato || !newCara.tipo || !newCara.periodo || (tipoPeriodo === 'mensual' && (!newCara.periodoInicioCustom || !newCara.periodoFinCustom));
                      // NSE solo requerido si NO es circuito y NO es UDC (por cliente/tab
                      // o por el propio artículo). El inventario UDC del aeropuerto no tiene NSE.
                      const nseInvalid = false; // Demo: NSE opcional
                      // Bloqueo: con autorización de dirección pendiente no se
                      // pueden AGREGAR circuitos nuevos (editar uno existente sí).
                      return baseInvalid || nseInvalid || (authBlocked && !editingCaraId);
                    })()}
                    className={`flex items-center gap-2 px-4 py-2 ${editingCaraId ? 'bg-amber-600 hover:bg-amber-700' : 'bg-purple-600 hover:bg-purple-700'} ${isDark ? 'disabled:bg-zinc-700 disabled:text-zinc-500' : 'disabled:bg-gray-200 disabled:text-gray-400'} text-white rounded-lg text-sm font-medium transition-colors`}
                  >
                    {editingCaraId ? <Check className="h-4 w-4" /> : <Plus className="h-4 w-4" />}
                    {editingCaraId ? 'Actualizar Circuito' : 'Agregar Circuito'}
                  </button>
                  {editingCaraId ? (
                    <button
                      type="button"
                      onClick={handleCancelEdit}
                      className={`flex items-center gap-2 px-4 py-2 ${isDark ? 'bg-zinc-700 hover:bg-zinc-600 text-zinc-300' : 'bg-gray-200 hover:bg-gray-300 text-gray-700'} rounded-lg text-sm font-medium transition-colors`}
                    >
                      <X className="h-4 w-4" />
                      Cancelar Edición
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={handleClearNewCara}
                      className={`flex items-center gap-2 px-4 py-2 ${isDark ? 'bg-zinc-700 hover:bg-zinc-600 text-zinc-300' : 'bg-gray-200 hover:bg-gray-300 text-gray-700'} rounded-lg text-sm font-medium transition-colors`}
                    >
                      <RefreshCw className="h-4 w-4" />
                      Limpiar Campos
                    </button>
                  )}
                </div>
              </div>

              {/* Barra de acciones masivas: aparece al seleccionar circuitos */}
              {BULK_DELETE_ENABLED && permissions.canEditCircuitoExistente && !authBlocked && selectedCaraIds.size > 0 && (
                <div className="flex items-center justify-between px-4 py-2.5 mb-2 rounded-lg bg-red-500/10 border border-red-500/30">
                  <span className="text-sm font-medium text-red-300">
                    {caras.filter(c => selectedCaraIds.has(c.id) && !c.esBf).length} circuito(s) seleccionado(s)
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setSelectedCaraIds(new Set())}
                      className={`px-3 py-1.5 rounded-lg text-xs font-medium ${isDark ? 'text-zinc-300 hover:bg-zinc-700/50' : 'text-gray-600 hover:bg-gray-100'}`}
                    >
                      Limpiar
                    </button>
                    <button
                      type="button"
                      onClick={handleBulkRemove}
                      className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-red-500/20 text-red-300 hover:bg-red-500/30 transition-colors"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      Eliminar seleccionados
                    </button>
                  </div>
                </div>
              )}

              {/* Caras table - grouped by catorcena */}
              <div ref={circuitTableRef} className={`rounded-xl border ${isDark ? 'border-zinc-700/50' : 'border-gray-200'} overflow-hidden`}>
                {groupedCaras.length === 0 ? (
                  <div className={`px-4 py-8 text-center ${isDark ? 'text-zinc-500' : 'text-gray-400'} text-sm`}>
                    No hay circuitos agregados
                  </div>
                ) : (
                  <div>
                    {groupedCaras.map(([key, items]) => {
                      const isExpanded = expandedCatorcenas.has(key);
                      const groupTotal = items.reduce((acc, c) => acc + c.precioTotal, 0);
                      const groupRenta = items.filter(c => !c.esBf).reduce((acc, c) => acc + c.renta, 0);
                      const groupBonif = items.filter(c => c.esBf).reduce((acc, c) => acc + c.renta, 0) + items.reduce((acc, c) => acc + c.bonificacion, 0);
                      const groupAllPP = items.length > 0 && items.every(i => (i.formato || '').toUpperCase().includes('PUENTE PEATONAL'));
                      const carasHeader = groupAllPP ? 'Puentes' : 'Caras';

                      const groupAllSelected = items.length > 0 && items.every(i => selectedCaraIds.has(i.id));
                      const groupSomeSelected = items.some(i => selectedCaraIds.has(i.id));

                      return (
                        <div key={key}>
                          {/* Period header */}
                          <div className={`w-full flex items-center justify-between px-4 py-3 ${isDark ? 'bg-zinc-800/50 hover:bg-zinc-800 border-zinc-700/50' : 'bg-gray-50 hover:bg-gray-100 border-gray-200'} transition-colors border-b`}>
                            <div className="flex items-center gap-3">
                              {BULK_DELETE_ENABLED && permissions.canEditCircuitoExistente && !authBlocked && (
                                <CircuitCheckbox
                                  checked={groupAllSelected}
                                  indeterminate={!groupAllSelected && groupSomeSelected}
                                  stopPropagation
                                  onChange={() => toggleCatorcenaSelection(items)}
                                  title="Seleccionar toda la catorcena"
                                />
                              )}
                              <button
                                type="button"
                                onClick={() => toggleCatorcena(key)}
                                className="flex items-center gap-3 text-left"
                              >
                                {isExpanded ? <ChevronDown className={`h-4 w-4 ${isDark ? 'text-zinc-400' : 'text-gray-500'}`} /> : <ChevronRight className={`h-4 w-4 ${isDark ? 'text-zinc-400' : 'text-gray-500'}`} />}
                                <span className={`font-medium ${isDark ? 'text-white' : 'text-gray-900'}`}>{getPeriodLabel(key)}</span>
                                <span className={`text-xs ${isDark ? 'text-zinc-500' : 'text-gray-400'}`}>({items.filter(c => !c.esBf).length} {items.filter(c => !c.esBf).length === 1 ? 'circuito' : 'circuitos'})</span>
                              </button>
                            </div>
                            <button
                              type="button"
                              onClick={() => toggleCatorcena(key)}
                              className="flex items-center gap-4 text-sm"
                            >
                              <span className={isDark ? 'text-zinc-400' : 'text-gray-500'}>{groupRenta} {groupRenta === 1 ? 'cara' : 'caras'}</span>
                              <span className="text-amber-400 font-medium">{formatCurrency(groupTotal)}</span>
                            </button>
                          </div>

                          {/* Expanded items */}
                          {isExpanded && (
                            <div className={`${isDark ? 'bg-zinc-900/50' : 'bg-white'} overflow-x-auto`}>
                              <table className="w-full min-w-[1000px]">
                                <thead>
                                  <tr className={isDark ? 'bg-zinc-800/30' : 'bg-gray-50'}>
                                    {BULK_DELETE_ENABLED && permissions.canEditCircuitoExistente && !authBlocked && (
                                      <th className="px-2 py-2 w-8"></th>
                                    )}
                                    <th className={`px-2 py-2 text-left text-[10px] font-semibold ${isDark ? 'text-zinc-500' : 'text-gray-500'}`}>Operación</th>
                                    <th className={`px-2 py-2 text-left text-[10px] font-semibold ${isDark ? 'text-zinc-500' : 'text-gray-500'}`}>Plaza</th>
                                    <th className={`px-2 py-2 text-left text-[10px] font-semibold ${isDark ? 'text-zinc-500' : 'text-gray-500'}`}>Tipo</th>
                                    <th className={`px-2 py-2 text-left text-[10px] font-semibold ${isDark ? 'text-zinc-500' : 'text-gray-500'}`}>Formato</th>
                                    <th className={`px-2 py-2 text-center text-[10px] font-semibold ${isDark ? 'text-zinc-500' : 'text-gray-500'}`}>{carasHeader}</th>
                                    <th className={`px-2 py-2 text-center text-[10px] font-semibold ${isDark ? 'text-zinc-500' : 'text-gray-500'}`} title="Inventario libre que cumple el circuito en su periodo">Disponibles</th>
                                    <th className={`px-2 py-2 text-right text-[10px] font-semibold ${isDark ? 'text-zinc-500' : 'text-gray-500'}`}>Tarifas</th>
                                    <th className={`px-2 py-2 text-right text-[10px] font-semibold ${isDark ? 'text-zinc-500' : 'text-gray-500'}`}>Descuento</th>
                                    <th className={`px-2 py-2 text-right text-[10px] font-semibold ${isDark ? 'text-zinc-500' : 'text-gray-500'}`}>Precio Total</th>
                                    <th className={`px-2 py-2 text-center text-[10px] font-semibold ${isDark ? 'text-zinc-500' : 'text-gray-500'}`}>Estado</th>
                                    <th className={`px-2 py-2 text-center text-[10px] font-semibold ${isDark ? 'text-zinc-500' : 'text-gray-500'}`}></th>
                                  </tr>
                                </thead>
                                <tbody>
                                  {items.map((cara) => {
                                    const precioTotal = cara.precioTotal || 0;

                                    return (
                                      <tr key={cara.id} className={`border-t ${selectedCaraIds.has(cara.id) ? (isDark ? 'bg-red-500/10' : 'bg-red-50') : ''} ${isDark ? 'border-zinc-800/50 hover:bg-zinc-800/20' : 'border-gray-100 hover:bg-gray-50'}`}>
                                        {BULK_DELETE_ENABLED && permissions.canEditCircuitoExistente && !authBlocked && (
                                          <td className="px-2 py-2 text-center">
                                            <CircuitCheckbox
                                              checked={selectedCaraIds.has(cara.id)}
                                              onChange={() => toggleCaraSelection(cara.id)}
                                              title="Seleccionar circuito"
                                            />
                                          </td>
                                        )}
                                        <td className={`px-2 py-2 text-xs ${isDark ? 'text-white' : 'text-gray-900'} max-w-[140px]`} title={`${cara.articulo.ItemCode} - ${cara.articulo.ItemName}`}>
                                          <div className="truncate font-medium">{mostrarOperacion(cara.articulo.ItemCode)}</div>
                                          <div className={`truncate text-[10px] ${isDark ? 'text-zinc-500' : 'text-gray-400'}`}>{cara.articulo.ItemCode}</div>
                                        </td>
                                        <td className={`px-2 py-2 text-xs ${isDark ? 'text-zinc-300' : 'text-gray-700'} max-w-[80px] truncate`} title={cara.plaza || cara.estado}>
                                          {cara.plaza || cara.estado}
                                        </td>
                                        <td className="px-2 py-2">
                                          <span className={`text-[10px] px-1.5 py-0.5 rounded ${cara.tipo === 'Digital' ? 'bg-blue-500/20 text-blue-300' : 'bg-amber-500/20 text-amber-300'
                                            }`}>
                                            {cara.tipo}
                                          </span>
                                        </td>
                                        <td className={`px-2 py-2 text-xs ${isDark ? 'text-zinc-300' : 'text-gray-700'}`}>{cara.formato}</td>
                                        <td className={`px-2 py-2 text-xs text-center ${isDark ? 'text-white' : 'text-gray-900'}`}>{cara.esBf ? 0 : cara.renta}</td>
                                        <td className="px-2 py-2 text-xs text-center whitespace-nowrap">
                                          {(() => {
                                            if (cara.esBf) return <span className={isDark ? 'text-zinc-600' : 'text-gray-300'}>—</span>;
                                            const n = disponiblesPorCara.get(cara.id);
                                            if (n === undefined) return <span className={isDark ? 'text-zinc-600' : 'text-gray-300'}>{dispCargando ? '…' : '—'}</span>;
                                            if (n === null) return <span className={isDark ? 'text-zinc-600' : 'text-gray-300'} title="No aplica (impresión)">—</span>;
                                            const falta = n < pedidoCara(cara);
                                            return (
                                              <span className="inline-flex items-center gap-1">
                                                <span className={`font-semibold ${falta ? 'text-red-400' : (isDark ? 'text-emerald-300' : 'text-emerald-600')}`}>{n}</span>
                                                {falta && <span className="text-[10px] px-1.5 py-0.5 rounded bg-red-500/20 text-red-400">insuficiente</span>}
                                              </span>
                                            );
                                          })()}
                                        </td>
                                        <td className={`px-2 py-2 text-xs text-right ${isDark ? 'text-zinc-300' : 'text-gray-700'}`}>{formatCurrency(cara.importeBruto ?? precioTotal)}</td>
                                        <td className={`px-2 py-2 text-xs text-right ${isDark ? 'text-purple-400' : 'text-purple-600'}`}>{Number(cara.descuento) > 0 ? `${Number(cara.descuento).toLocaleString('es-MX', { maximumFractionDigits: 2 })}%` : '—'}</td>
                                        <td className="px-2 py-2 text-xs text-right text-emerald-400 font-medium">{formatCurrency(precioTotal)}</td>
                                        <td className="px-2 py-2 text-center">
                                          {(() => {
                                            // Mostrar estado real de cada circuito tal como esta en BD.
                                            // Antes se forzaba CT a "aprobado" suponiendo que las cortesias
                                            // no requerian autorizacion, pero pueden ser escaladas a DG y
                                            // rechazadas — el back si las valida (commit 79c59e5) y bloquea
                                            // Atender si hay rechazos. Caso reproducido en 80822.
                                            // "Contaminacion DG": si al menos una cara de la solicitud esta
                                            // Pend. DG, la regla del back es que todo escala a DG al guardar.
                                            // Reflejamos esa regla en vivo para que la badge coincida con lo
                                            // que se guardara (mismo patron que SolicitudModals.tsx).
                                            const algunaPendDg = caras.some(c => (c.autorizacion_dg || 'aprobado') === 'pendiente');
                                            const authDgRaw = cara.autorizacion_dg || 'aprobado';
                                            const authDcmRaw = cara.autorizacion_dcm || 'aprobado';
                                            const escalaPorContaminacion = algunaPendDg
                                              && authDgRaw !== 'pendiente'
                                              && authDgRaw !== 'rechazado'
                                              && authDcmRaw === 'pendiente';
                                            const dgEfectivo = escalaPorContaminacion ? 'pendiente' : authDgRaw;
                                            const dcmEfectivo = escalaPorContaminacion ? 'aprobado' : authDcmRaw;
                                            return (
                                              <div className="flex flex-col gap-0.5">
                                                {dgEfectivo === 'aprobado' && dcmEfectivo === 'aprobado' && (
                                                  <span className="text-[10px] px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-300">
                                                    Aprobado
                                                  </span>
                                                )}
                                                {(dgEfectivo === 'rechazado' || dcmEfectivo === 'rechazado') && (
                                                  <span className="text-[10px] px-1.5 py-0.5 rounded bg-red-600/30 text-red-400">
                                                    Rechazado
                                                  </span>
                                                )}
                                                {/* Estado corrección — Gerente Comercial rechazó filtro DG */}
                                                {dgEfectivo === 'correccion' && (
                                                  <span className="text-[10px] px-1.5 py-0.5 rounded bg-orange-500/20 text-orange-300" title="Devuelto por Gerente Comercial — corregir y reenviar">
                                                    Corrección
                                                  </span>
                                                )}
                                                {dgEfectivo === 'pendiente' && dcmEfectivo !== 'rechazado' && (
                                                  <>
                                                    {/* Etapa visual: en filtro del Gerente Comercial previo a DG. */}
                                                    {cara.en_filtro_dg && (
                                                      <span className="inline-flex items-center gap-1 text-[10px] px-1.5 py-0.5 rounded bg-cyan-500/20 text-cyan-300" title="En filtro del Gerente Comercial (previo a DG)">
                                                        <Funnel className="w-3 h-3" /> Filtro GC
                                                      </span>
                                                    )}
                                                    <span className="text-[10px] px-1.5 py-0.5 rounded bg-red-500/20 text-red-300" title="Requiere autorización DG">
                                                      Pend. DG
                                                    </span>
                                                  </>
                                                )}
                                                {dcmEfectivo === 'pendiente' && dgEfectivo !== 'rechazado' && (
                                                  <span className="text-[10px] px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-300" title={`Requiere autorización ${esUDC ? 'DCA' : 'DCM'}`}>
                                                    Pend. {esUDC ? 'DCA' : 'DCM'}
                                                  </span>
                                                )}
                                                {!dgEfectivo && !dcmEfectivo && (
                                                  <span className={`text-[10px] px-1.5 py-0.5 rounded ${isDark ? 'bg-zinc-600/30 text-zinc-400' : 'bg-gray-100 text-gray-500'}`}>
                                                    Por evaluar
                                                  </span>
                                                )}
                                              </div>
                                            );
                                          })()}
                                        </td>
                                        <td className="px-2 py-2 text-center">
                                          {(() => {
                                            const anyPendingSaved = caras.some(c => c._originalDg === 'pendiente' || c._originalDcm === 'pendiente');
                                            const authBlocked = isEditMode && anyPendingSaved;
                                            return (
                                          <div className="flex items-center justify-center gap-1">
                                            {(cara.autorizacion_dg === 'rechazado' || cara.autorizacion_dcm === 'rechazado' || cara.autorizacion_dg === 'correccion') && (
                                              <button
                                                type="button"
                                                onClick={() => handleReenviarAutorizacion(cara.id)}
                                                className="p-1 rounded text-[10px] hover:bg-blue-500/20 text-blue-400"
                                                title={cara.autorizacion_dg === 'correccion'
                                                  ? 'Reenviar a autorización tras corrección'
                                                  : 'Reenviar a autorización (reprocesar este circuito)'}
                                              >
                                                <RefreshCw className="h-3.5 w-3.5" />
                                              </button>
                                            )}
                                            {permissions.canEditCircuitoExistente && (
                                              <button
                                                type="button"
                                                onClick={() => { if (!authBlocked) handleEditCara(cara); }}
                                                disabled={authBlocked}
                                                className={`p-1 rounded text-[10px] ${authBlocked ? 'text-zinc-600 cursor-not-allowed' : editingCaraId === cara.id ? 'bg-purple-500/30 text-purple-300' : 'hover:bg-purple-500/20 text-purple-400'}`}
                                                title={authBlocked ? 'Autorización pendiente - no se puede editar' : 'Editar'}
                                              >
                                                <Pencil className="h-3.5 w-3.5" />
                                              </button>
                                            )}
                                            {permissions.canEditCircuitoExistente && (
                                              <button
                                                type="button"
                                                onClick={() => { if (!authBlocked) handleRemoveCara(cara.id); }}
                                                disabled={authBlocked}
                                                className={`p-1 rounded text-[10px] ${authBlocked ? 'text-zinc-600 cursor-not-allowed' : 'hover:bg-red-500/20 text-red-400'}`}
                                                title={authBlocked ? 'Autorización pendiente' : 'Eliminar'}
                                              >
                                                <Trash2 className="h-3.5 w-3.5" />
                                              </button>
                                            )}
                                          </div>
                                            );
                                          })()}
                                        </td>
                                      </tr>
                                    );
                                  })}
                                </tbody>
                              </table>
                            </div>
                          )}
                        </div>
                      );
                    })}

                    {/* Totals footer */}
                    <div className={`px-4 py-3 ${isDark ? 'bg-zinc-800/30 border-zinc-700/50' : 'bg-gray-50 border-gray-200'} border-t`}>
                      <div className="flex items-center justify-between">
                        <span className={`text-sm font-medium ${isDark ? 'text-zinc-400' : 'text-gray-500'}`}>Totales:</span>
                        <div className="flex items-center gap-6 text-sm">
                          <span className={isDark ? 'text-white' : 'text-gray-900'}>{totals.totalRenta} caras</span>
                          {totals.totalDescuento > 0 && <span className="text-emerald-400">−{formatCurrency(totals.totalDescuento)} descuento</span>}
                          <span className="text-amber-400 font-bold">{formatCurrency(totals.totalPrecio)}</span>
                        </div>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Step 4: Resumen */}
          {step === 4 && (
            <div className="space-y-6">
              {/* Warning: invalid caras */}
              {invalidCaras.length > 0 && (
                <div className="flex items-start gap-2 px-3 py-2 rounded-lg bg-red-500/10 border border-red-500/30 text-red-400 text-sm">
                  <AlertTriangle className="h-4 w-4 mt-0.5 shrink-0" />
                  <span>
                    <strong>{invalidCaras.length} circuito{invalidCaras.length > 1 ? 's' : ''}</strong> tienen fechas fuera del rango de campaña. Regresa a "Campaña" o "Asignar Circuito" para corregirlo.
                  </span>
                </div>
              )}
              {/* Summary cards */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className={`p-4 ${isDark ? 'bg-zinc-800/30 border-zinc-700/50' : 'bg-gray-50 border-gray-200'} rounded-xl border`}>
                  <h3 className={`text-sm font-semibold ${isDark ? 'text-zinc-400' : 'text-gray-500'} mb-3`}>Cliente</h3>
                  <div className="space-y-2">
                    <div className="flex justify-between">
                      <span className={`${isDark ? 'text-zinc-500' : 'text-gray-400'} text-sm`}>ID Cliente:</span>
                      <span className={`${isDark ? 'text-white' : 'text-gray-900'} text-sm`}>{selectedCuic?.CUIC || '-'}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className={`${isDark ? 'text-zinc-500' : 'text-gray-400'} text-sm`}>Marca:</span>
                      <span className={`${isDark ? 'text-white' : 'text-gray-900'} text-sm`}>{selectedCuic?.T2_U_Marca || '-'}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className={`${isDark ? 'text-zinc-500' : 'text-gray-400'} text-sm`}>Producto:</span>
                      <span className={`${isDark ? 'text-white' : 'text-gray-900'} text-sm`}>{selectedCuic?.T2_U_Producto || '-'}</span>
                    </div>
                  </div>
                </div>

                <div className={`p-4 ${isDark ? 'bg-zinc-800/30 border-zinc-700/50' : 'bg-gray-50 border-gray-200'} rounded-xl border`}>
                  <h3 className={`text-sm font-semibold ${isDark ? 'text-zinc-400' : 'text-gray-500'} mb-3`}>Campaña</h3>
                  <div className="space-y-2">
                    <div className="flex justify-between">
                      <span className={`${isDark ? 'text-zinc-500' : 'text-gray-400'} text-sm`}>Nombre:</span>
                      <span className={`${isDark ? 'text-white' : 'text-gray-900'} text-sm`}>{nombreCampania || '-'}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className={`${isDark ? 'text-zinc-500' : 'text-gray-400'} text-sm`}>Circuitos:</span>
                      <span className={`${isDark ? 'text-white' : 'text-gray-900'} text-sm`}>{caras.length}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className={`${isDark ? 'text-zinc-500' : 'text-gray-400'} text-sm`}>Fechas:</span>
                      <span className={`${isDark ? 'text-white' : 'text-gray-900'} text-sm`}>
                        {(() => {
                          // Mostrar como "Mes año a Mes año" (no fechas exactas)
                          if (!fechaInicio || !fechaFin) return '-';
                          const mesesFull = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];
                          const ini = String(fechaInicio).match(/^(\d{4})-(\d{2})/);
                          const fin = String(fechaFin).match(/^(\d{4})-(\d{2})/);
                          if (!ini || !fin) return '-';
                          const ml = (ym: RegExpMatchArray) => `${mesesFull[parseInt(ym[2]) - 1]} ${ym[1]}`;
                          return `${ml(ini)} a ${ml(fin)}`;
                        })()}
                      </span>
                    </div>
                  </div>
                </div>
              </div>

              {/* Totals */}
              <div className="p-4 bg-purple-500/10 rounded-xl border border-purple-500/30">
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
                  <div className="text-center">
                    <div className={`text-2xl font-bold ${isDark ? 'text-white' : 'text-gray-900'}`}>{totals.totalRenta}</div>
                    <div className={`text-xs ${isDark ? 'text-zinc-400' : 'text-gray-500'}`}>{totals.allPuentePeatonal ? 'Puentes' : 'Caras'}</div>
                  </div>
                  <div className="text-center">
                    <div className={`text-2xl font-bold ${isDark ? 'text-zinc-300' : 'text-gray-700'}`}>{formatCurrency(totals.totalBruto)}</div>
                    <div className={`text-xs ${isDark ? 'text-zinc-400' : 'text-gray-500'}`}>Tarifas</div>
                  </div>
                  <div className="text-center">
                    <div className="text-2xl font-bold text-emerald-400">{totals.totalDescuento > 0 ? `−${formatCurrency(totals.totalDescuento)}` : '—'}</div>
                    <div className={`text-xs ${isDark ? 'text-zinc-400' : 'text-gray-500'}`}>Descuento</div>
                  </div>
                  <div className="text-center">
                    <div className="text-2xl font-bold text-amber-400">{formatCurrency(totals.totalPrecio)}</div>
                    <div className={`text-xs ${isDark ? 'text-zinc-400' : 'text-gray-500'}`}>Inversión</div>
                  </div>
                </div>
              </div>

              {/* Resumen de Catorcenas y Artículos */}
              <div className={`rounded-xl border ${isDark ? 'border-zinc-700/50' : 'border-gray-200'} overflow-hidden`}>
                <div className={`px-4 py-3 ${isDark ? 'bg-zinc-800/50 border-zinc-700/50' : 'bg-gray-50 border-gray-200'} border-b`}>
                  <h3 className={`text-sm font-semibold ${isDark ? 'text-white' : 'text-gray-900'} flex items-center gap-2`}>
                    <Calendar className="h-4 w-4 text-purple-400" />
                    Desglose por Periodo
                  </h3>
                </div>
                {groupedCaras.length === 0 ? (
                  <div className={`px-4 py-6 text-center ${isDark ? 'text-zinc-500' : 'text-gray-400'} text-sm`}>
                    No hay caras agregadas
                  </div>
                ) : (
                  <div className={`divide-y ${isDark ? 'divide-zinc-700/50' : 'divide-gray-200'}`}>
                    {groupedCaras.map(([key, items]) => {
                      const groupTotal = items.reduce((acc, c) => acc + c.precioTotal, 0);
                      const groupRenta = items.filter(c => !c.esBf).reduce((acc, c) => acc + c.renta, 0);
                      const groupBonif = items.filter(c => c.esBf).reduce((acc, c) => acc + c.renta, 0) + items.reduce((acc, c) => acc + c.bonificacion, 0);

                      // Group by articulo within this period
                      const byArticulo = items.reduce((acc, cara) => {
                        const artKey = cara.articulo.ItemCode;
                        if (!acc[artKey]) {
                          acc[artKey] = {
                            articulo: cara.articulo,
                            renta: 0,
                            bonificacion: 0,
                            precioTotal: 0,
                            items: []
                          };
                        }
                        acc[artKey].renta += cara.esBf ? 0 : cara.renta;
                        acc[artKey].bonificacion += cara.esBf ? cara.renta : cara.bonificacion;
                        acc[artKey].precioTotal += cara.precioTotal;
                        acc[artKey].items.push(cara);
                        return acc;
                      }, {} as Record<string, { articulo: any; renta: number; bonificacion: number; precioTotal: number; items: any[] }>);

                      return (
                        <div key={key} className={isDark ? 'bg-zinc-900/30' : 'bg-white'}>
                          {/* Period header */}
                          <div className={`flex items-center justify-between px-4 py-3 ${isDark ? 'bg-zinc-800/30' : 'bg-gray-50'}`}>
                            <div className="flex items-center gap-2">
                              <span className={`font-medium ${isDark ? 'text-white' : 'text-gray-900'}`}>{getPeriodLabel(key)}</span>
                              <span className={`text-xs ${isDark ? 'text-zinc-500' : 'text-gray-400'}`}>({Object.keys(byArticulo).length} {Object.keys(byArticulo).length === 1 ? 'operación' : 'operaciones'})</span>
                            </div>
                            <div className="flex items-center gap-4 text-sm">
                              <span className={isDark ? 'text-zinc-400' : 'text-gray-500'}>{groupRenta} {groupRenta === 1 ? 'cara' : 'caras'}</span>
                              <span className="text-amber-400 font-medium">{formatCurrency(groupTotal)}</span>
                            </div>
                          </div>
                          {/* Artículos dentro de esta catorcena */}
                          <div className="px-4 py-2 space-y-1">
                            {Object.entries(byArticulo).map(([artCode, data]) => (
                              <div key={artCode} className={`flex items-center justify-between py-1.5 px-3 ${isDark ? 'bg-zinc-800/20' : 'bg-gray-50'} rounded-lg`}>
                                <div className="flex items-center gap-2">
                                  <span className="text-xs text-purple-400 font-medium">{mostrarOperacion(data.articulo.ItemCode)}</span>
                                  <span className={`text-xs ${isDark ? 'text-zinc-400' : 'text-gray-500'} truncate max-w-[200px]`}>{data.articulo.ItemCode}</span>
                                </div>
                                <div className="flex items-center gap-3 text-xs">
                                  <span className={isDark ? 'text-white' : 'text-gray-900'}>{data.renta} {data.renta === 1 ? 'cara' : 'caras'}</span>
                                  <span className="text-amber-400">{formatCurrency(data.precioTotal)}</span>
                                </div>
                              </div>
                            ))}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Asignados */}
              <div className={`p-4 ${isDark ? 'bg-zinc-800/30 border-zinc-700/50' : 'bg-gray-50 border-gray-200'} rounded-xl border`}>
                <h3 className={`text-sm font-semibold ${isDark ? 'text-zinc-400' : 'text-gray-500'} mb-3`}>Asignados</h3>
                <div className="flex flex-wrap gap-2">
                  {selectedAsignados.map(u => (
                    <span key={u.id} className={`px-3 py-1 ${isDark ? 'bg-zinc-700/50 text-white' : 'bg-gray-200 text-gray-700'} text-xs rounded-full`}>
                      {u.nombre}
                    </span>
                  ))}
                </div>
              </div>

              {/* File upload */}
              <div className="space-y-2">
                <label className={`text-sm font-medium ${isDark ? 'text-zinc-300' : 'text-gray-700'} flex items-center gap-2`}>
                  <Upload className="h-4 w-4 text-purple-400" />
                  Archivo (opcional)
                </label>
                {archivo ? (
                  <div className={`flex items-center gap-3 p-3 ${isDark ? 'bg-zinc-800' : 'bg-gray-100'} border border-emerald-500/30 rounded-xl`}>
                    {tipoArchivo?.startsWith('image/') ? (
                      <img src={getFilePreviewUrl(archivo) || ''} alt="Preview" className="w-16 h-16 object-cover rounded-lg" />
                    ) : (
                      <div className={`w-16 h-16 flex items-center justify-center ${isDark ? 'bg-zinc-700' : 'bg-gray-200'} rounded-lg`}>
                        <FileText className={`h-6 w-6 ${isDark ? 'text-zinc-400' : 'text-gray-500'}`} />
                      </div>
                    )}
                    <div className="flex-1">
                      <div className="text-sm text-emerald-400 font-medium">Archivo cargado</div>
                      <div className={`text-xs ${isDark ? 'text-zinc-500' : 'text-gray-400'}`}>{tipoArchivo}</div>
                    </div>
                    <button
                      type="button"
                      onClick={() => { setArchivo(null); setArchivoFile(null); setTipoArchivo(null); }}
                      className="p-2 hover:bg-red-500/20 rounded-lg text-red-400"
                      title="Eliminar archivo"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                ) : (
                  <input
                    type="file"
                    onChange={handleFileChange}
                    className={`w-full px-4 py-3 ${isDark ? 'bg-zinc-800 border-zinc-700 text-white' : 'bg-gray-100 border-gray-200 text-gray-900'} border rounded-xl file:mr-4 file:py-2 file:px-4 file:rounded-full file:border-0 file:text-sm file:font-semibold file:bg-purple-500 file:text-white hover:file:bg-purple-600`}
                  />
                )}
              </div>

              {/* IMU checkbox */}
              <label className="flex items-center gap-3 cursor-pointer">
                <input
                  type="checkbox"
                  checked={imu}
                  onChange={(e) => setImu(e.target.checked)}
                  className="checkbox-purple w-5 h-5"
                />
                <span className={`text-sm ${isDark ? 'text-zinc-300' : 'text-gray-700'}`}>Impresión incluida</span>
              </label>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className={`flex flex-wrap items-center justify-between gap-2 px-4 sm:px-6 py-3 sm:py-4 max-lg:landscape:py-2 max-lg:landscape:px-3 border-t ${isDark ? 'border-zinc-800 bg-zinc-900/50' : 'border-gray-200 bg-gray-50/50'}`}>
          <button
            type="button"
            onClick={() => step > 1 ? setStep(step - 1) : handleAttemptClose()}
            className={`px-4 py-2 ${isDark ? 'bg-zinc-800 text-zinc-300 hover:bg-zinc-700' : 'bg-gray-200 text-gray-700 hover:bg-gray-300'} rounded-lg text-sm font-medium transition-colors`}
          >
            {step === 1 ? 'Cancelar' : 'Anterior'}
          </button>

          {bloqueoDisponibilidad && (
            <span className="flex-1 min-w-[200px] text-xs text-red-400">
              No alcanza la disponibilidad en {carasInsuficientes.length === 1 ? 'un circuito' : `${carasInsuficientes.length} circuitos`} ({carasInsuficientes.slice(0, 3).map(c => `${c.formato} · ${c.plaza || c.estado}`).join(', ')}{carasInsuficientes.length > 3 ? '…' : ''}). Baja la cantidad o cambia el circuito.
            </span>
          )}

          {/* Demo: caras elegidas en un circuito que aún no se agrega → no dejar pasar sin avisar */}
          {step === 3 && !editingCaraId && newCara.inventarioIds.length > 0 && (
            <span className="flex-1 min-w-[200px] text-xs text-amber-400">
              Tienes {newCara.inventarioIds.length} {newCara.inventarioIds.length === 1 ? 'cara elegida' : 'caras elegidas'} sin agregar. Presiona «Agregar Circuito» o «Limpiar Campos».
            </span>
          )}

          {step < 4 ? (
            (() => {
              const circuitoPendiente = step === 3 && !editingCaraId && newCara.inventarioIds.length > 0;
              const blockNext = (enforceStepLock && !isStepComplete(step)) || (step === 3 && bloqueoDisponibilidad) || circuitoPendiente;
              const missingHint = step === 1
                ? 'Selecciona un cliente y al menos un asignado'
                : step === 2
                  ? 'Completa nombre, rango de fechas, descripcion y notas'
                  : step === 3
                    ? (circuitoPendiente ? 'Agrega el circuito que estás capturando' : bloqueoDisponibilidad ? 'No alcanza la disponibilidad: baja la cantidad o cambia el circuito' : 'Agrega al menos un circuito')
                    : '';
              return (
                <button
                  type="button"
                  onClick={() => { if (!blockNext) setStep(step + 1); }}
                  disabled={blockNext}
                  title={blockNext ? missingHint : undefined}
                  className="px-4 py-2 bg-purple-600 text-white rounded-lg text-sm font-medium hover:bg-purple-700 transition-colors disabled:bg-purple-600/40 disabled:cursor-not-allowed"
                >
                  Siguiente
                </button>
              );
            })()
          ) : (
            <button
              type="button"
              onClick={handleSubmit}
              disabled={(isEditMode ? updateMutation.isPending : createMutation.isPending) || !selectedCuic || caras.length === 0 || selectedAsignados.length === 0 || invalidCaras.length > 0 || bloqueoDisponibilidad}
              className={`px-6 py-2 bg-emerald-600 text-white rounded-lg text-sm font-medium hover:bg-emerald-700 ${isDark ? 'disabled:bg-zinc-700 disabled:text-zinc-500' : 'disabled:bg-gray-200 disabled:text-gray-400'} transition-colors flex items-center gap-2`}
              title={selectedAsignados.length === 0 ? 'Debes asignar al menos un usuario' : undefined}
            >
              {(isEditMode ? updateMutation.isPending : createMutation.isPending) ? (
                <>
                  <div className="animate-spin rounded-full h-4 w-4 border-b-2 border-white" />
                  {isEditMode ? 'Guardando...' : 'Creando...'}
                </>
              ) : (
                <>
                  <Check className="h-4 w-4" />
                  {isEditMode ? 'Guardar Cambios' : esDisponibilidad ? 'Crear disponibilidad' : 'Crear propuesta'}
                </>
              )}
            </button>
          )}
        </div>
      </div>

      {/* Confirmación de cierre con cambios sin guardar */}
      {/* Modal de confirmación de borrado masivo */}
      <DeleteCircuitoConfirmModal
        isOpen={bulkDeleteModal.isOpen}
        onClose={() => setBulkDeleteModal(prev => ({ ...prev, isOpen: false }))}
        onConfirm={() => bulkDeleteModal.onConfirm()}
        ubicacion=""
        articulo=""
        tieneReservas={false}
        tienePareja={bulkDeleteModal.tienePareja}
        count={bulkDeleteModal.count}
      />

      {showCloseConfirm && (
        <div className="fixed inset-0 z-[80] flex items-center justify-center p-4">
          <div className="absolute inset-0 bg-black/60 backdrop-blur-sm" onClick={() => setShowCloseConfirm(false)} />
          <div className={`relative w-full max-w-md rounded-2xl border shadow-2xl p-6 ${isDark ? 'bg-zinc-900 border-zinc-700' : 'bg-white border-gray-200'}`}>
            <div className="flex items-start gap-3">
              <div className="flex-shrink-0 p-2 rounded-full bg-amber-500/20">
                <AlertTriangle className="h-6 w-6 text-amber-400" />
              </div>
              <div className="flex-1">
                <h3 className={`text-lg font-bold ${isDark ? 'text-white' : 'text-gray-900'}`}>
                  ¿Salir sin guardar?
                </h3>
                <p className={`mt-1 text-sm ${isDark ? 'text-zinc-400' : 'text-gray-500'}`}>
                  {isEditMode
                    ? 'Tienes cambios sin guardar en esta propuesta. Si sales ahora, se perderán.'
                    : 'Tienes una propuesta en progreso sin guardar. Si sales ahora, se perderán los cambios.'}
                </p>
              </div>
            </div>
            <div className="mt-6 flex items-center justify-end gap-3">
              <button
                type="button"
                onClick={() => setShowCloseConfirm(false)}
                className={`px-4 py-2 rounded-lg text-sm font-medium transition-colors ${isDark ? 'bg-zinc-800 text-zinc-300 hover:bg-zinc-700' : 'bg-gray-200 text-gray-700 hover:bg-gray-300'}`}
              >
                Regresar
              </button>
              <button
                type="button"
                onClick={() => { setShowCloseConfirm(false); if (!isEditMode) resetForm(); onClose(); }}
                className="px-4 py-2 rounded-lg text-sm font-medium bg-red-600 text-white hover:bg-red-700 transition-colors"
              >
                Salir sin guardar
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Toast notification */}
      {toast.show && (
        <div className="fixed top-4 right-4 z-[70] animate-in slide-in-from-top fade-in duration-300 max-w-md">
          <div className={`flex items-center gap-3 px-4 py-3 rounded-lg shadow-lg border ${
            toast.type === 'success' ? 'bg-emerald-500/20 border-emerald-500/50 text-emerald-300' :
            toast.type === 'error' ? 'bg-red-500/20 border-red-500/50 text-red-300' :
            'bg-amber-500/20 border-amber-500/50 text-amber-300'
          }`}>
            {toast.type === 'success' && <Check className="h-5 w-5 flex-shrink-0" />}
            {toast.type === 'error' && <X className="h-5 w-5 flex-shrink-0" />}
            {toast.type === 'warning' && <AlertTriangle className="h-5 w-5 flex-shrink-0" />}
            <span className="text-sm font-medium">{toast.message}</span>
            <button
              onClick={() => setToast(prev => ({ ...prev, show: false }))}
              className="ml-2 p-1 hover:bg-white/10 rounded transition-colors"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>
      )}

      <NuevaNotaDireccionModal
        isOpen={showNotaDireccionModal}
        contexto="solicitud"
        referenciaLabel={editSolicitudId ? `#${editSolicitudId}` : undefined}
        tipoAutorizacion={pendingAuthTipo}
        onCancel={() => {
          setShowNotaDireccionModal(false);
          setPendingUpdateData(null);
          setPendingAuthTipo(null);
          isSubmittingRef.current = false;
        }}
        onConfirm={handleNotaDireccionConfirm}
      />
    </div>
  );
}
