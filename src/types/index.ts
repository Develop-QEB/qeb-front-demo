// Equipo del usuario
export interface UserEquipo {
  id: number;
  nombre: string;
  color: string | null;
  rol_equipo: string | null;
}

// Usuario - basado en tabla 'usuario'
export interface User {
  id: number;
  nombre: string;
  email: string;
  rol: string;
  area: string;
  puesto: string;
  foto_perfil?: string | null;
  equipos?: UserEquipo[];
  light_theme_notified?: boolean;
  version_notified?: string | null;
}

export interface AuthResponse {
  accessToken: string;
  refreshToken: string;
  user: User;
}

export interface ApiResponse<T = unknown> {
  success: boolean;
  data?: T;
  message?: string;
  error?: string;
}

export interface PaginatedResponse<T> {
  success: boolean;
  data: T[];
  pagination: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
  };
}

// Cliente - basado en tabla 'cliente' (estructura SAP)
export interface Cliente {
  id: number;
  CUIC: number | null;
  T0_U_IDAsesor: number | null;
  T0_U_Asesor: string | null;
  T0_U_IDAgencia: number | null;
  T0_U_Agencia: string | null;
  T0_U_Cliente: string | null;
  T0_U_RazonSocial: string | null;
  T0_U_IDACA: number | null;
  // Asesor correcto desde SAP
  ASESOR_U_IDAsesor: string | null;
  ASESOR_U_Asesor: string | null;
  ASESOR_U_SAPCode: number | null;
  ASESOR_U_UnidadNegocio: string | null;
  T1_U_Cliente: string | null;
  T1_U_IDACA: number | null;
  T1_U_IDCM: number | null;
  T1_U_IDMarca: number | null;
  T1_U_UnidadNegocio: string | null;
  T1_U_ValidFrom: string | null;
  T1_U_ValidTo: string | null;
  T2_U_IDCategoria: number | null;
  T2_U_Categoria: string | null;
  T2_U_IDCM: number | null;
  T2_U_IDProducto: number | null;
  T2_U_Marca: string | null;
  T2_U_Producto: string | null;
  T2_U_ValidFrom: string | null;
  T2_U_ValidTo: string | null;
  // SAP database origin
  sap_database?: string | null;
  card_code?: string | null;
  salesperson_code?: number | null;
  ACA_U_SAPCode?: string | null;
  ASESOR_U_SAPCode_Original?: string | null;
}

// Proveedor - basado en tabla 'proveedores'
export interface Proveedor {
  id: number;
  nombre: string;
  direccion: string | null;
  ciudad: string | null;
  codigo_postal: string | null;
  telefono: string | null;
  email: string | null;
  sitio_web: string | null;
  contacto_principal: string | null;
  categoria: string | null;
  fecha_alta: string | null;
  estado: 'activo' | 'inactivo' | null;
  notas: string | null;
  deleted_at: string | null;
}

// Inventario - basado en tabla 'inventarios'
export interface Inventario {
  id: number;
  codigo_unico: string | null;
  // Métricas de audiencia del operador por periodo base (dato, no cálculo).
  aud_impactos?: number | null;
  aud_alcance?: number | null;
  aud_frecuencia?: number | string | null;
  aud_nivel?: 'cara' | 'ubicacion' | string | null;
  ubicacion: string | null;
  tipo_de_cara: string | null;
  cara: string | null;
  mueble: string | null;
  latitud: number;
  longitud: number;
  plaza: string | null;
  estado: string | null;
  municipio: string | null;
  cp: number | null;
  tradicional_digital: string | null;
  sentido: string | null;
  tipo_de_mueble: string | null;
  ancho: number;
  alto: number;
  archivos_id: number | null;
  nivel_socioeconomico: string | null;
  total_espacios: number | null;
  tiempo: number | null;
  estatus: string | null;
  codigo: string | null;
  isla: string | null;
  mueble_isla: string | null;
  entre_calle_1: string | null;
  entre_calle_2: string | null;
  orientacion: string | null;
  tarifa_piso: number | null;
  tarifa_publica: number | null;
  cto?: string | null;
  estatus_real?: string | null;
  // Vigencia del bloqueo administrativo (ver lib/bloqueoInventario.ts).
  // Fechas DATE serializadas por el back como ISO ('YYYY-MM-DDT00:00:00.000Z').
  bloqueo_tipo?: string | null;
  bloqueo_fecha_inicio?: string | null;
  bloqueo_fecha_fin?: string | null;
  bloqueo_usuario_id?: number | null;
  bloqueo_aviso_at?: string | null;
}

// Inventario para mapa (campos reducidos)
export interface InventarioMapItem {
  id: number;
  codigo_unico: string | null;
  ubicacion: string | null;
  mueble: string | null;
  tipo_de_cara: string | null;
  cara: string | null;
  latitud: number;
  longitud: number;
  plaza: string | null;
  estado: string | null;
  municipio: string | null;
  estatus: string | null;
  tarifa_publica: number | null;
  tradicional_digital: string | null;
  ancho: number;
  alto: number;
}

export interface InventarioStats {
  total: number;
  disponibles: number;
  ocupados: number;
  mantenimiento: number;
  reservados: number;
  bloqueados: number;
  porTipo: { tipo: string; cantidad: number }[];
  porPlaza: { plaza: string; cantidad: number }[];
}

// Solicitud - basado en tabla 'solicitud'
export interface Solicitud {
  id: number;
  fecha: string;
  descripcion: string;
  presupuesto: number;
  notas: string;
  cliente_id: number;
  usuario_id: number | null;
  status: string;
  deleted_at: string | null;
  nombre_usuario: string | null;
  asignado: string;
  id_asignado: string | null;
  cuic: string | null;
  razon_social: string | null;
  unidad_negocio: string | null;
  marca_id: number | null;
  marca_nombre: string | null;
  asesor: string | null;
  producto_id: number | null;
  producto_nombre: string | null;
  agencia: string | null;
  categoria_id: number | null;
  categoria_nombre: string | null;
  IMU: number;
  archivo: string | null;
  tipo_archivo: string | null;
  card_code?: string | null;
  salesperson_code?: number | null;
  sap_database?: string | null;
  nombre_campania?: string | null;
  formatos?: string | null;
  // Enriquecidos por el listado (solicitudes.controller.getAll) via cotizacion /
  // campania ligadas. Pueden venir null si la solicitud aun no tiene cotizacion.
  tipo_periodo?: string | null;
  catorcena_inicio?: number | null;
  anio_inicio?: number | null;
  catorcena_fin?: number | null;
  anio_fin?: number | null;
  campania_id?: number | null;
  // Requiere la columna `solicitud.updated_at` (ver scripts/sql) Y que este
  // en el model de prisma: el listado usa findMany, que solo devuelve campos
  // del schema. Mientras tanto llega undefined.
  updated_at?: string | null;
  // Autorización de circuitos (ver lib/autorizacionFiltro): conteo por
  // estatus (acotado al periodo filtrado) y fechas de último cambio por
  // estatus de entidad / autorización (solo con includeCambios).
  autorizacion_resumen?: AutorizacionResumen | null;
  cambios?: CambiosFechas | null;
}

/** Conteo de circuitos por estatus de autorización (llega por fila en los listados). */
export interface AutorizacionResumen {
  total: number;
  aprobado: number;
  pend_dg: number;
  pend_dcm: number;
  correccion: number;
  rechazado: number;
}

/**
 * Última fecha (ISO) en que el registro cambió a cada estatus. Claves
 * `estatus:<Estatus>` (cambios de estatus de la entidad) y `auth:<key>`
 * (cambios de autorización de sus circuitos). Lo usa el orden "Último cambio".
 */
export type CambiosFechas = Record<string, string>;

export interface SolicitudStats {
  total: number;
  byStatus: Record<string, number>;
}

// Propuesta - basado en tabla 'propuesta'
export interface Propuesta {
  id: number;
  cliente_id: number;
  fecha: string;
  status: string;
  descripcion: string | null;
  precio: number | null;
  notas: string | null;
  deleted_at: string | null;
  solicitud_id: number;
  precio_simulado: number | null;
  asignado: string;
  id_asignado: string | null;
  inversion: number;
  comentario_cambio_status: string;
  articulo: string;
  updated_at: string | null;
  // Autorización de circuitos (ver lib/autorizacionFiltro).
  autorizacion_resumen?: AutorizacionResumen | null;
  cambios?: CambiosFechas | null;
  // Campos adicionales del JOIN
  cliente_nombre?: string;
  marca_nombre?: string;
  creador_nombre?: string;
  asesor?: string;
  nombre_comercial?: string;
  campana_nombre?: string;
  nombre_campania?: string;
  usuario_nombre?: string;
  catorcena_inicio?: number | null;
  anio_inicio?: number | null;
  catorcena_fin?: number | null;
  anio_fin?: number | null;
  tipo_periodo?: string | null;
  // Totales de completitud del listado (mismo criterio y exclusiones que el
  // badge "Incompleta" de campañas) — para el badge de la tabla de propuestas.
  caras_esperadas_total?: number | null;
  reservas_validas_total?: number | null;
  fecha_inicio?: string | null;
  fecha_fin?: string | null;
  formatos?: string | null;
  cuic?: number | null;
  campania_id?: number | null;
  campania_status?: string | null;
  sap_database?: string | null;
}

export interface PropuestaStats {
  total: number;
  pendientes: number;
  aprobadas: number;
  rechazadas: number;
}

// Campana - basado en tabla 'campania'
export interface Campana {
  id: number;
  cliente_id: number;
  nombre: string;
  fecha_inicio: string;
  fecha_fin: string;
  total_caras: string;
  bonificacion: number;
  status: string;
  cotizacion_id: number | null;
  articulo: string;
  // Campos adicionales del cliente/SAP
  T0_U_Asesor: string | null;
  T0_U_IDAsesor: number | null;
  T0_U_IDAgencia: number | null;
  T0_U_Agencia: string | null;
  T0_U_Cliente: string | null;
  T0_U_RazonSocial: string | null;
  T0_U_IDACA: number | null;
  cuic: number | null;
  T1_U_Cliente: string | null;
  T1_U_IDACA: number | null;
  T1_U_IDCM: number | null;
  T1_U_IDMarca: number | null;
  T1_U_UnidadNegocio: string | null;
  T1_U_ValidFrom: string | null;
  T1_U_ValidTo: string | null;
  T2_U_IDCategoria: number | null;
  T2_U_Categoria: string | null;
  T2_U_IDCM: number | null;
  T2_U_IDProducto: number | null;
  T2_U_Marca: string | null;
  T2_U_Producto: string | null;
  T2_U_ValidFrom: string | null;
  T2_U_ValidTo: string | null;
  // Campos de propuesta/cotizacion
  user_id: number | null;
  clientes_id: number | null;
  nombre_campania: string | null;
  numero_caras: number | null;
  frontal: number | null;
  cruzada: number | null;
  nivel_socioeconomico: string | null;
  observaciones: string | null;
  descuento: number | null;
  precio: number | null;
  contacto: string | null;
  fecha_expiracion: string | null;
  fecha: string | null;
  descripcion: string | null;
  notas: string | null;
  deleted_at: string | null;
  solicitud_id: number | null;
  precio_simulado: number | null;
  asignado: string | null;
  id_asignado: string | null;
  inversion: number | null;
  comentario_cambio_status: string | null;
  // Requiere la columna `campania.updated_at` (ver scripts/sql). Sin ella el
  // listado la manda vacia: la tabla `campania` no la tenia.
  updated_at: string | null;
  // Autorización de circuitos (ver lib/autorizacionFiltro).
  autorizacion_resumen?: AutorizacionResumen | null;
  cambios?: CambiosFechas | null;
  // Columna real de `campania`; llega por el cm.* del listado. Es la fecha con
  // la que el backend ordena (COALESCE(fecha_aprobacion, fecha_inicio) DESC).
  fecha_aprobacion?: string | null;
  // Campos adicionales del listado
  cliente_nombre: string | null;
  cliente_razon_social: string | null;
  creador_nombre: string | null;
  catorcena_inicio_num: number | null;
  catorcena_inicio_anio: number | null;
  catorcena_fin_num: number | null;
  catorcena_fin_anio: number | null;
  tipo_periodo: string | null;
  has_aps: boolean | number | null;
  // true/1 si la campaña se marcó como facturada completa (posted_to_sap=1).
  // Lo calcula el backend en getAll para el filtro rápido "Facturado / No facturado".
  // undefined = backend aún no lo manda (el filtro POST se ignora en ese caso).
  has_post?: boolean | number | null;
  reservas_count?: number | null;
  reservas_count_ultima_cat?: number | null;
  caras_ultima_cat?: number | null;
  // Totales de completitud del listado (mismo criterio y exclusiones que
  // incompleteness_detail del detalle) — para el badge "Incompleta" de la tabla.
  caras_esperadas_total?: number | null;
  reservas_validas_total?: number | null;
  incompleteness_detail?: { catorcena: number; anio: number; caras_esperadas: number; reservas_count: number; completa: boolean }[];
  propuesta_id: number | null;
  // SAP integration fields
  card_code?: string | null;
  salesperson_code?: number | null;
  sap_database?: string | null;
  posted_to_sap?: boolean;
  posted_aps?: number[];
  prefactura_aps?: number[];
  codigos_inventario?: string | null;
  IMU?: number | null;
  formatos?: string | null;
}

export interface PosteoBucket {
  count: number;
  monto: number;
}

/** Avance de facturado a nivel circuito (misma forma que /dashboard/posteo-stats). */
export interface PosteoStats {
  pendientes: PosteoBucket;
  posteadas: PosteoBucket;
  total: PosteoBucket;
}

export interface CampanaStats {
  total: number;
  activas: number;
  inactivas: number;
  byStatus: Record<string, number>;
  conAps: number;
  sinAps: number;
  /** Suma de la inversión de las campañas del universo (misma fórmula que la columna Inversión). */
  montoTotal: number;
  /** Avance de facturado de los circuitos de esas campañas. */
  posteo: PosteoStats;
}

export interface CampanaWithComments extends Campana {
  comentarios?: ComentarioTarea[];
}

// Catorcena - basado en tabla 'catorcenas'
export interface Catorcena {
  id: number;
  a_o: number;
  numero_catorcena: number;
  fecha_inicio: string;
  fecha_fin: string;
}

// Tarea - basado en tabla 'tareas'
export interface Tarea {
  id: number;
  fecha_inicio: string;
  fecha_fin: string;
  tipo: string | null;
  responsable: string | null;
  id_responsable: number;
  estatus: string | null;
  descripcion: string | null;
  titulo: string | null;
  contenido: string | null;
  campania_id: number | null;
  archivo: string | null;
  id_solicitud: string;
  id_propuesta: string | null;
  evidencia: string | null;
  proveedores_id: number | null;
  listado_inventario: string | null;
  nombre_proveedores: string | null;
  asignado: string | null;
  id_asignado: string | null;
  ids_reservas: string | null;
  // Campos computados del frontend
  prioridad?: 'alta' | 'media' | 'baja';
  subtareas_count?: number;
}

export interface TareaStats {
  total: number;
  activas: number;
  atendidas: number;
  por_tipo: Record<string, number>;
  por_estatus: Record<string, number>;
}

export interface ComentarioTarea {
  id: number;
  tarea_id?: number;
  usuario_id?: number;
  autor_id?: number;
  autor_nombre?: string;
  autor_foto?: string | null;
  contenido: string;
  fecha: string;
  usuario_nombre?: string;
}

// Notificacion - alias para compatibilidad (usa Tarea internamente)
export interface Notificacion {
  id: number;
  usuario_id: number;
  titulo: string;
  mensaje: string;
  contenido?: string | null;
  tipo: string;
  leida: boolean;
  referencia_tipo: 'solicitud' | 'propuesta' | 'campana' | 'sistema' | null;
  referencia_id: number | null;
  fecha_creacion: string;
  fecha_inicio?: string;
  fecha_fin?: string;
  responsable?: string;
  id_responsable?: number;
  asignado?: string;
  id_asignado?: number;
  estatus?: string;
  id_solicitud?: string;
  id_propuesta?: string;
  campania_id?: number | null;
  asesor?: string | null;
  creador?: string | null;
  cliente?: string | null;
  notas_direccion?: string | null;
  notas_direccion_bitacora_count?: number;
  descripcion_trafico?: string | null;
  formatos?: string | null;
  // Cara-ids relacionadas a la tarea (CSV). En tareas de eliminación = circuitos a borrar.
  ids_reservas?: string | null;
}

export interface NotificacionStats {
  total: number;
  no_leidas: number;
  activas?: number;
  atendidas?: number;
  /** Conteo exacto para la burbuja roja del header. */
  badge_count?: number;
  /** Desglose del badge por pestaña. badge_count = notificaciones + tareas. */
  badge_notificaciones?: number;
  badge_tareas?: number;
  por_tipo: Record<string, number>;
  por_estatus?: Record<string, number>;
}
