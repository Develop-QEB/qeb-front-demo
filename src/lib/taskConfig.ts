import { Circle, Clock, CheckCircle, AlertCircle, FileText, Send, Bell, Briefcase, Target, ClipboardList, ShieldCheck, ShieldX, XCircle, AtSign, Trash2, Receipt, Ban } from 'lucide-react';

// ============ CONFIGURACIÓN DE ESTATUS ============
export const STATUS_CONFIG = {
  // Actividad Comercial recien creada (tablero CRM en Historial de Acciones:
  // Abierto -> Activo -> Finalizado). Ver features/historial/actividadComercial.ts.
  'Abierto': {
    color: 'text-blue-400',
    bg: 'bg-blue-500/20',
    border: 'border-blue-500/30',
    icon: Circle
  },
  'Activo': {
    color: 'text-amber-400',
    bg: 'bg-amber-500/20',
    border: 'border-amber-500/30',
    icon: Clock
  },
  'Atendido': {
    color: 'text-emerald-400',
    bg: 'bg-emerald-500/20',
    border: 'border-emerald-500/30',
    icon: CheckCircle
  },
  'Pendiente': {
    color: 'text-blue-400',
    bg: 'bg-blue-500/20',
    border: 'border-blue-500/30',
    icon: Circle
  },
  'Urgente': {
    color: 'text-red-400',
    bg: 'bg-red-500/20',
    border: 'border-red-500/30',
    icon: AlertCircle
  },
  'Cancelado': {
    color: 'text-zinc-400',
    bg: 'bg-zinc-500/20',
    border: 'border-zinc-500/30',
    icon: XCircle
  },
  'Rechazado': {
    color: 'text-red-400',
    bg: 'bg-red-500/20',
    border: 'border-red-500/30',
    icon: ShieldX
  },
  // Tarea de seguimiento de una ODC: la ODC ya se facturó / se canceló y la
  // persona que la pidió puede finalizar su seguimiento.
  'ODC completada': {
    color: 'text-emerald-400',
    bg: 'bg-emerald-500/20',
    border: 'border-emerald-500/30',
    icon: CheckCircle
  },
  'ODC cancelada': {
    color: 'text-red-400',
    bg: 'bg-red-500/20',
    border: 'border-red-500/30',
    icon: Ban
  },
} as const;

// ============ CONFIGURACIÓN DE TIPOS DE TAREA ============
export const TIPO_CONFIG = {
  // Solicitudes - Azul
  'Solicitud': {
    color: 'text-blue-400',
    bg: 'bg-blue-500/20',
    border: 'border-blue-500/30',
    icon: ClipboardList
  },
  'Atender solicitud': {
    color: 'text-blue-400',
    bg: 'bg-blue-500/20',
    border: 'border-blue-500/30',
    icon: ClipboardList
  },

  // Propuestas - Púrpura
  'Propuesta': {
    color: 'text-purple-400',
    bg: 'bg-purple-500/20',
    border: 'border-purple-500/30',
    icon: FileText
  },
  'Seguimiento de propuesta': {
    color: 'text-purple-400',
    bg: 'bg-purple-500/20',
    border: 'border-purple-500/30',
    icon: FileText
  },

  // Campañas - Verde
  'Campaña': {
    color: 'text-emerald-400',
    bg: 'bg-emerald-500/20',
    border: 'border-emerald-500/30',
    icon: Target
  },
  'Seguimiento Campaña': {
    color: 'text-emerald-400',
    bg: 'bg-emerald-500/20',
    border: 'border-emerald-500/30',
    icon: Target
  },
  'Seguimiento de campaña': {
    color: 'text-emerald-400',
    bg: 'bg-emerald-500/20',
    border: 'border-emerald-500/30',
    icon: Target
  },

  // Notificaciones - Cyan
  'Notificación': {
    color: 'text-cyan-400',
    bg: 'bg-cyan-500/20',
    border: 'border-cyan-500/30',
    icon: Bell
  },
  'Notificación nueva': {
    color: 'text-cyan-400',
    bg: 'bg-cyan-500/20',
    border: 'border-cyan-500/30',
    icon: Bell
  },

  // Tareas genéricas - Amber
  'Tarea': {
    color: 'text-amber-400',
    bg: 'bg-amber-500/20',
    border: 'border-amber-500/30',
    icon: Briefcase
  },

  // Envíos - Rosa
  'Envío': {
    color: 'text-pink-400',
    bg: 'bg-pink-500/20',
    border: 'border-pink-500/30',
    icon: Send
  },

  // Programación para Tráfico - Teal
  'Programación para Tráfico': {
    color: 'text-teal-400',
    bg: 'bg-teal-500/20',
    border: 'border-teal-500/30',
    icon: ClipboardList
  },

  // ODC - Índigo
  'Facturación ODC': {
    color: 'text-indigo-400',
    bg: 'bg-indigo-500/20',
    border: 'border-indigo-500/30',
    icon: Receipt
  },
  'Seguimiento ODC': {
    color: 'text-indigo-400',
    bg: 'bg-indigo-500/20',
    border: 'border-indigo-500/30',
    icon: Receipt
  },

  // Autorización - Naranja
  'Autorización DG': {
    color: 'text-orange-400',
    bg: 'bg-orange-500/20',
    border: 'border-orange-500/30',
    icon: ShieldCheck
  },
  'Autorización DCM': {
    color: 'text-orange-400',
    bg: 'bg-orange-500/20',
    border: 'border-orange-500/30',
    icon: ShieldCheck
  },

  // Aprobación - Verde
  'Aprobación DG': {
    color: 'text-emerald-400',
    bg: 'bg-emerald-500/20',
    border: 'border-emerald-500/30',
    icon: CheckCircle
  },
  'Aprobación DCM': {
    color: 'text-emerald-400',
    bg: 'bg-emerald-500/20',
    border: 'border-emerald-500/30',
    icon: CheckCircle
  },

  // Rechazo - Rojo
  'Rechazo DG': {
    color: 'text-red-400',
    bg: 'bg-red-500/20',
    border: 'border-red-500/30',
    icon: ShieldX
  },
  'Rechazo DCM': {
    color: 'text-red-400',
    bg: 'bg-red-500/20',
    border: 'border-red-500/30',
    icon: ShieldX
  },

  // Mención en Ticket - Azul
  'Mención en Ticket': {
    color: 'text-blue-400',
    bg: 'bg-blue-500/20',
    border: 'border-blue-500/30',
    icon: AtSign
  },

  // Actividad Comercial (tarea manual del asesor) - Amber intenso.
  // Se diferencia visualmente porque no viene de un flujo automático.
  'Actividad Comercial': {
    color: 'text-amber-500',
    bg: 'bg-amber-500/25',
    border: 'border-amber-500/50',
    icon: Briefcase
  },

  // Autorización de ELIMINACIÓN de circuitos (campañas) - Naranja (auth) / Rojo (rechazo)
  // Distintivo de ELIMINACIÓN: rojo + papelera (se diferencia de las auth naranja).
  'Filtro Autorización Eliminación': {
    color: 'text-red-400',
    bg: 'bg-red-500/20',
    border: 'border-red-500/30',
    icon: Trash2
  },
  'Autorización Eliminación': {
    color: 'text-red-400',
    bg: 'bg-red-500/20',
    border: 'border-red-500/30',
    icon: Trash2
  },
  'Rechazo Eliminación': {
    color: 'text-red-400',
    bg: 'bg-red-500/20',
    border: 'border-red-500/30',
    icon: ShieldX
  },
  // Aviso al asesor de que su circuito YA fue eliminado (tras autorizar).
  // Informativo (no acción): ámbar + campana para distinguirlo de las auth rojas.
  'Aviso Eliminación': {
    color: 'text-amber-400',
    bg: 'bg-amber-500/20',
    border: 'border-amber-500/30',
    icon: Bell
  },
} as const;

// Default para tipos no definidos
export const DEFAULT_TIPO_CONFIG = {
  color: 'text-zinc-400',
  bg: 'bg-zinc-500/20',
  border: 'border-zinc-500/30',
  icon: Circle
};

// Helper function para obtener config de tipo
export function getTipoConfig(tipo: string | null | undefined) {
  if (!tipo) return DEFAULT_TIPO_CONFIG;
  return TIPO_CONFIG[tipo as keyof typeof TIPO_CONFIG] || DEFAULT_TIPO_CONFIG;
}

// Helper function para obtener config de estatus
export function getStatusConfig(estatus: string | null | undefined) {
  if (!estatus) return STATUS_CONFIG['Activo'];
  return STATUS_CONFIG[estatus as keyof typeof STATUS_CONFIG] || STATUS_CONFIG['Activo'];
}

// Exportar tipos
export type TipoKey = keyof typeof TIPO_CONFIG;
export type StatusKey = keyof typeof STATUS_CONFIG;
