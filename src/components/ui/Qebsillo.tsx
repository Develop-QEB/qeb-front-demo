import { useState, useRef, useEffect, useCallback, useMemo } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import { X, Send, Loader2, Bot, ExternalLink, FilePlus, ListPlus, History, MessageSquarePlus, ArrowLeft } from 'lucide-react';
import { chatbotService, type ConversacionResumen } from '../../services/chatbot.service';
import { useThemeStore } from '../../store/themeStore';
import { useChatStore } from '../../store/chatStore';
import { useModalStore } from '../../store/modalStore';
import { useAuthStore } from '../../store/authStore';
import { getPermissions, RolePermissions } from '../../lib/permissions';
import { getScreenContext } from '../../lib/screenContexts';
import { useQeboohStore } from '../../store/qeboohStore';
import { escribirBorradorDesdeQEBooh, hayBorradorSolicitud, type AccionQEBooh } from '../../lib/solicitudPrefill';

// Map of module keywords to routes for inline links
const MODULE_LINKS: { keyword: RegExp; route: string }[] = [
  { keyword: /\bDashboard\b/gi, route: '/dashboard' },
  { keyword: /\bSolicitudes\b/gi, route: '/solicitudes' },
  { keyword: /\bPropuestas\b/gi, route: '/propuestas' },
  { keyword: /\bCampa[ñn]as?\b/gi, route: '/campanas' },
  { keyword: /\bInventarios?\b/gi, route: '/inventarios' },
  { keyword: /\bClientes\b/gi, route: '/clientes' },
  { keyword: /\bProveedores\b/gi, route: '/proveedores' },
  { keyword: /\bNotificaciones\b/gi, route: '/notificaciones' },
  { keyword: /\bCorreos\b/gi, route: '/correos' },
  { keyword: /\bPerfil\b/gi, route: '/perfil' },
  { keyword: /\bGesti[oó]n de Artes\b/gi, route: '/campanas' },
];

// Contextual suggestions per screen
const SCREEN_SUGGESTIONS: Record<string, string[]> = {
  '/dashboard': [
    'Que significan las metricas del dashboard?',
    'Como accedo rapido a mis campanas activas?',
    'Donde veo las solicitudes pendientes?',
  ],
  '/solicitudes': [
    'Como creo una nueva solicitud?',
    'Como edito una solicitud existente?',
    'Que significan los estados de solicitud?',
  ],
  '/propuestas': [
    'Como asigno inventario a una propuesta?',
    'Como comparto una propuesta con el cliente?',
    'Como apruebo una propuesta?',
  ],
  '/campanas': [
    'Como veo el detalle de una campana?',
    'Como asigno APS a los espacios?',
    'Donde esta la gestion de artes?',
  ],
  '/campanas/detail': [
    'Como asigno APS a los espacios?',
    'Como accedo al gestor de tareas?',
    'Como veo el inventario reservado?',
  ],
  '/campanas/tareas': [
    'Como subo artes a los espacios?',
    'Como apruebo o rechazo un arte?',
    'Como creo una orden de programacion?',
  ],
  '/inventarios': [
    'Como filtro los inventarios por plaza?',
    'Como bloqueo o desbloqueo un espacio?',
    'Como veo el historial de un inventario?',
  ],
  '/clientes': [
    'Como creo un nuevo cliente?',
    'Como busco un cliente existente?',
    'Como edito la informacion de un cliente?',
  ],
  '/proveedores': [
    'Como agrego un nuevo proveedor?',
    'Como edito un proveedor?',
    'Que tipos de proveedores hay?',
  ],
  '/notificaciones': [
    'Como marco una notificacion como leida?',
    'Como filtro mis tareas pendientes?',
    'Como cambio la vista a Kanban?',
  ],
  '/perfil': [
    'Como cambio mi contrasena?',
    'Como actualizo mi foto de perfil?',
    'Como edito mis datos personales?',
  ],
};

function getScreenName(pathname: string): string {
  if (pathname.includes('/tareas')) return 'Gestion de Artes';
  if (pathname.includes('/campanas/detail')) return 'Detalle de Campana';
  if (pathname.includes('/campanas')) return 'Campanas';
  if (pathname.includes('/solicitudes')) return 'Solicitudes';
  if (pathname.includes('/propuestas')) return 'Propuestas';
  if (pathname.includes('/inventarios')) return 'Inventarios';
  if (pathname.includes('/clientes')) return 'Clientes';
  if (pathname.includes('/proveedores')) return 'Proveedores';
  if (pathname.includes('/notificaciones')) return 'Notificaciones';
  if (pathname.includes('/correos')) return 'Correos';
  if (pathname.includes('/perfil')) return 'Perfil';
  if (pathname.includes('/admin')) return 'Admin';
  return 'Dashboard';
}

function getSuggestions(pathname: string): string[] {
  // Check specific routes first
  if (pathname.includes('/tareas')) return SCREEN_SUGGESTIONS['/campanas/tareas'];
  if (pathname.includes('/campanas/detail')) return SCREEN_SUGGESTIONS['/campanas/detail'];
  // Then check general routes
  for (const [route, suggestions] of Object.entries(SCREEN_SUGGESTIONS)) {
    if (pathname.startsWith(route)) return suggestions;
  }
  return SCREEN_SUGGESTIONS['/dashboard'];
}

interface NavAction { route: string; label: string; }
interface ParsedMessage { text: string; navActions: NavAction[]; }

function parseResponse(raw: string): ParsedMessage {
  const navActions: NavAction[] = [];
  const navRegex = /\[NAV:([^\]|]+)\|([^\]]+)\]/g;
  const text = raw.replace(navRegex, (_, route, label) => {
    navActions.push({ route: route.trim(), label: label.trim() });
    return '';
  }).trim();
  return { text, navActions };
}

function buildPermsSummary(perms: RolePermissions): string {
  const noAccess: string[] = [];
  if (!perms.canSeeDashboard) noAccess.push('Dashboard');
  if (!perms.canSeeClientes) noAccess.push('Clientes');
  if (!perms.canSeeProveedores) noAccess.push('Proveedores');
  if (!perms.canSeeSolicitudes) noAccess.push('Solicitudes');
  if (!perms.canSeePropuestas) noAccess.push('Propuestas');
  if (!perms.canSeeCampanas) noAccess.push('Campanas');
  if (!perms.canSeeInventarios) noAccess.push('Inventarios');
  if (!perms.canSeeAdminUsuarios) noAccess.push('Admin Usuarios');

  const restrictions: string[] = [];
  if (noAccess.length > 0) restrictions.push(`No puede ver los modulos: ${noAccess.join(', ')}`);
  if (!perms.canCreateSolicitudes) restrictions.push('No puede crear solicitudes');
  if (!perms.canEditSolicitudes) restrictions.push('No puede editar solicitudes');
  if (!perms.canAtenderSolicitudes) restrictions.push('No puede atender solicitudes');
  if (!perms.canCreateClientes) restrictions.push('No puede crear clientes');
  if (!perms.canEditClientes) restrictions.push('No puede editar clientes');
  if (!perms.canCreateProveedores) restrictions.push('No puede crear proveedores');
  if (!perms.canAsignarInventario) restrictions.push('No puede asignar inventario en propuestas');
  if (!perms.canAprobarPropuesta) restrictions.push('No puede aprobar propuestas');
  if (!perms.canEditCampanas) restrictions.push('No puede editar campanas');
  if (!perms.canCreateInventarios) restrictions.push('No puede crear inventarios');
  if (!perms.canEditInventarios) restrictions.push('No puede editar inventarios');
  if (!perms.canOpenTasks) restrictions.push('No puede abrir tareas en Gestion de Artes (solo lectura)');
  if (!perms.canEditGestionArtes) restrictions.push('No puede editar Gestion de Artes');

  return restrictions.length > 0 ? restrictions.join('. ') : 'Acceso completo a la plataforma';
}

interface Message { role: 'user' | 'assistant'; content: string; acciones?: AccionQEBooh[]; }

// --- Retomar conversaciones ----------------------------------------------------
// Cada conversación lleva un id que genera el chat; el back lo guarda con cada
// pregunta/respuesta. El id de la conversación en curso se recuerda por usuario para
// retomarla sola al recargar la página.
/** Al modelo se le manda como máximo este tramo final de la conversación (costo y límite de contexto). */
const MAX_MENSAJES_CONTEXTO = 30;
const claveConversacion = (userId?: number | string) => `qeb_qebooh_conv_${userId ?? 'anon'}`;
function nuevoIdConversacion(): string {
  try {
    if (typeof crypto !== 'undefined' && crypto.randomUUID) return crypto.randomUUID();
  } catch { /* sin crypto: se arma a mano */ }
  return `c${Date.now().toString(36)}${Math.random().toString(36).slice(2, 12)}`;
}
function fechaCorta(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleString('es-MX', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
}

function RichText({ text, onNavigate, isDark }: { text: string; onNavigate: (route: string) => void; isDark: boolean }) {
  const matches: { index: number; length: number; route: string; original: string }[] = [];
  for (const mod of MODULE_LINKS) {
    let m;
    const regex = new RegExp(mod.keyword.source, mod.keyword.flags);
    while ((m = regex.exec(text)) !== null) {
      matches.push({ index: m.index, length: m[0].length, route: mod.route, original: m[0] });
    }
  }
  matches.sort((a, b) => a.index - b.index);
  const filtered: typeof matches = [];
  let lastEnd = 0;
  for (const m of matches) {
    if (m.index >= lastEnd) { filtered.push(m); lastEnd = m.index + m.length; }
  }
  const segments: { type: 'text' | 'link'; content: string; route?: string }[] = [];
  let cursor = 0;
  for (const m of filtered) {
    if (m.index > cursor) segments.push({ type: 'text', content: text.slice(cursor, m.index) });
    segments.push({ type: 'link', content: m.original, route: m.route });
    cursor = m.index + m.length;
  }
  if (cursor < text.length) segments.push({ type: 'text', content: text.slice(cursor) });
  if (segments.length === 0) return <>{text}</>;
  return (
    <>
      {segments.map((seg, i) =>
        seg.type === 'link' ? (
          <button key={i} onClick={() => onNavigate(seg.route!)}
            className={`inline font-medium underline decoration-dotted underline-offset-2 transition-colors ${
              isDark ? 'text-purple-400 hover:text-purple-300' : 'text-purple-600 hover:text-purple-500'
            }`}>{seg.content}</button>
        ) : <span key={i}>{seg.content}</span>
      )}
    </>
  );
}

export function QEBooh() {
  const navigate = useNavigate();
  const location = useLocation();
  const isOpen = useChatStore(s => s.isOpen);
  const closeChat = useChatStore(s => s.close);
  const [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  // Retomar conversaciones: id de la conversación en curso y panel de anteriores.
  const [conversacionId, setConversacionId] = useState<string>(() => nuevoIdConversacion());
  const [verHistorial, setVerHistorial] = useState(false);
  const [conversaciones, setConversaciones] = useState<ConversacionResumen[] | null>(null);
  const [cargandoHistorial, setCargandoHistorial] = useState(false);
  const retomadaRef = useRef(false);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const isDark = useThemeStore(s => s.theme === 'dark');

  const activeModal = useModalStore((s) => s.activeModal);
  const user = useAuthStore((s) => s.user);
  const permsSummary = useMemo(() => buildPermsSummary(getPermissions(user?.rol)), [user?.rol]);

  const currentScreen = useMemo(() => getScreenName(location.pathname), [location.pathname]);
  const suggestions = useMemo(() => getSuggestions(location.pathname), [location.pathname]);
  const uiContext = useMemo(() => getScreenContext(currentScreen, activeModal), [currentScreen, activeModal]);
  // Lo que el usuario lleva capturado en el formulario abierto (lo publica el propio
  // formulario). Viaja en un campo aparte de la descripción de pantalla: solo lo usa
  // QEBooh con herramientas para aconsejar sobre los datos reales.
  const contextoFormulario = useQeboohStore((s) => s.contextoFormulario);
  const pedirNuevaSolicitud = useQeboohStore((s) => s.pedirNuevaSolicitud);
  const pedirNuevaDisponibilidad = useQeboohStore((s) => s.pedirNuevaDisponibilidad);
  const pedirCircuito = useQeboohStore((s) => s.pedirCircuito);
  const pedirCircuitos = useQeboohStore((s) => s.pedirCircuitos);

  const scrollToBottom = useCallback(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, []);

  useEffect(() => { scrollToBottom(); }, [messages, scrollToBottom]);
  useEffect(() => { if (isOpen && inputRef.current) inputRef.current.focus(); }, [isOpen]);

  // El campo crece con el texto (hasta ~8 renglones; después hace scroll) y vuelve a
  // un renglón al enviar. Ajuste directo al DOM: la altura depende del contenido real.
  useEffect(() => {
    const el = inputRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 176)}px`;
    el.style.overflowY = el.scrollHeight > 176 ? 'auto' : 'hidden';
  }, [input, isOpen]);

  const handleNavigate = (route: string) => { navigate(route); closeChat(); };

  const recordarConversacion = (id: string | null) => {
    try {
      if (id) localStorage.setItem(claveConversacion(user?.id), id);
      else localStorage.removeItem(claveConversacion(user?.id));
    } catch { /* sin localStorage: no se retoma sola, nada más */ }
  };

  const cargarConversacion = async (id: string) => {
    setCargandoHistorial(true);
    try {
      const mensajes = await chatbotService.conversacion(id);
      if (mensajes.length === 0) return false;
      setMessages(mensajes.map(m => ({ role: m.role, content: m.content, acciones: m.acciones })));
      setConversacionId(id);
      recordarConversacion(id);
      setVerHistorial(false);
      return true;
    } catch {
      return false;
    } finally {
      setCargandoHistorial(false);
    }
  };

  const nuevaConversacion = () => {
    setMessages([]);
    setConversacionId(nuevoIdConversacion());
    recordarConversacion(null);
    setVerHistorial(false);
  };

  const abrirHistorial = async () => {
    setVerHistorial(true);
    setCargandoHistorial(true);
    try {
      setConversaciones(await chatbotService.conversaciones());
    } catch {
      setConversaciones([]);
    } finally {
      setCargandoHistorial(false);
    }
  };

  // Al abrir el chat por primera vez tras cargar la página, retoma la conversación
  // que estaba en curso (si la hay y sigue guardada).
  useEffect(() => {
    if (!isOpen || retomadaRef.current || !user?.id) return;
    retomadaRef.current = true;
    let guardada: string | null = null;
    try { guardada = localStorage.getItem(claveConversacion(user.id)); } catch { /* nada */ }
    if (guardada && messages.length === 0) void cargarConversacion(guardada);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, user?.id]);

  const formularioSolicitudAbierto = activeModal === 'Nueva Solicitud' || activeModal === 'Editar Solicitud';

  // Botones de acción de QEBooh. El chat se queda abierto para seguir ayudando.
  const handleAccion = (accion: AccionQEBooh) => {
    // "Llenar circuito": lo aplica el formulario abierto (CreateSolicitudModal).
    if (accion.tipo === 'llenar_circuito') {
      if (!formularioSolicitudAbierto) {
        window.alert('Abre el formulario de la cotización y vuelve a dar clic.');
        return;
      }
      pedirCircuito(accion.datos);
      return;
    }
    // "Agregar N circuitos": el formulario abierto los agrega todos a la lista.
    if (accion.tipo === 'agregar_circuitos') {
      if (!formularioSolicitudAbierto) {
        window.alert('Abre el formulario de la cotización y vuelve a dar clic.');
        return;
      }
      pedirCircuitos(accion.datos.circuitos);
      return;
    }
    // "Abrir solicitud prellenada": escribe el borrador del formulario y lo abre.
    if (accion.tipo !== 'prefill_solicitud') return;
    if (formularioSolicitudAbierto) {
      window.alert('Cierra el formulario de cotización que tienes abierto y vuelve a dar clic.');
      return;
    }
    const esDisp = accion.datos.modo === 'disponibilidad';
    if (hayBorradorSolicitud(accion.datos.modo) && !window.confirm(`Tienes una ${esDisp ? 'disponibilidad' : 'cotización'} sin terminar guardada como borrador. ¿Reemplazarla con la que preparó QEBooh?`)) {
      return;
    }
    if (!escribirBorradorDesdeQEBooh(accion.datos)) {
      window.alert('No se pudo preparar el formulario en este navegador. Captura la cotización manualmente.');
      return;
    }
    // Si la cotización ya trae su plan, el formulario agrega los circuitos al abrir.
    pedirCircuitos(accion.datos.circuitos ?? null);
    // Disponibilidad: mismo formulario, pero lo abre Propuestas ("Crear disponibilidad").
    if (esDisp) {
      pedirNuevaDisponibilidad();
      if (location.pathname !== '/propuestas') navigate('/propuestas');
      return;
    }
    pedirNuevaSolicitud();
    if (location.pathname !== '/solicitudes') navigate('/solicitudes');
  };

  const handleSend = async (text?: string) => {
    const msg = (text || input).trim();
    if (!msg || isLoading) return;

    const userMessage: Message = { role: 'user', content: msg };
    const newMessages = [...messages, userMessage];
    setMessages(newMessages);
    setInput('');
    setIsLoading(true);

    try {
      // Se manda el tramo final de la conversación, empezando en un mensaje del usuario.
      let tramo = newMessages.slice(-MAX_MENSAJES_CONTEXTO);
      while (tramo.length > 1 && tramo[0].role !== 'user') tramo = tramo.slice(1);
      recordarConversacion(conversacionId);
      const { reply, acciones } = await chatbotService.send(
        tramo.map(({ role, content }) => ({ role, content })),
        location.pathname, activeModal, permsSummary, uiContext, contextoFormulario, conversacionId,
      );
      setMessages(prev => [...prev, { role: 'assistant', content: reply, acciones }]);
    } catch {
      setMessages(prev => [...prev, { role: 'assistant', content: 'Ups, tuve un problema al responder. Intenta de nuevo en un momento.' }]);
    } finally {
      setIsLoading(false);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); handleSend(); }
  };

  const renderAssistantMessage = (content: string, acciones: AccionQEBooh[] = []) => {
    const { text, navActions } = parseResponse(content);
    return (
      <>
        <RichText text={text} onNavigate={handleNavigate} isDark={isDark} />
        {navActions.length > 0 && (
          <div className="flex flex-wrap gap-1.5 mt-2 pt-2 border-t border-purple-500/20">
            {navActions.map((nav, i) => (
              <button key={i} onClick={() => handleNavigate(nav.route)}
                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-medium transition-all hover:scale-105 active:scale-95 ${
                  isDark
                    ? 'bg-purple-500/20 text-purple-300 hover:bg-purple-500/30 border border-purple-500/30'
                    : 'bg-purple-50 text-purple-600 hover:bg-purple-100 border border-purple-200'
                }`}>
                <ExternalLink className="h-3 w-3" />
                {nav.label}
              </button>
            ))}
          </div>
        )}
        {acciones.map((a, i) => (
          <button key={`accion-${i}`} onClick={() => handleAccion(a)}
            className="mt-2 w-full flex items-center gap-2 px-3 py-2 rounded-xl text-left text-white bg-gradient-to-r from-purple-600 to-pink-600 hover:from-purple-700 hover:to-pink-700 transition-colors">
            {a.tipo !== 'prefill_solicitud' ? <ListPlus className="h-4 w-4 flex-shrink-0" /> : <FilePlus className="h-4 w-4 flex-shrink-0" />}
            <span className="min-w-0">
              <span className="block text-sm font-medium">
                {a.tipo === 'prefill_solicitud'
                  ? (a.datos.modo === 'disponibilidad' ? 'Abrir disponibilidad prellenada' : 'Abrir cotización prellenada')
                  : a.tipo === 'agregar_circuitos'
                  ? `Agregar ${a.datos.circuitos.length} circuitos al formulario`
                  : (a.datos.renta !== undefined || a.datos.catorcenaInicio !== undefined || a.datos.fechaInicio !== undefined || a.datos.plaza !== undefined ? 'Llenar circuito en el formulario' : 'Usar esta operación')}
              </span>
              <span className="block text-xs text-white/80 truncate">
                {a.tipo === 'prefill_solicitud'
                  ? [a.datos.cliente.T2_U_Marca || a.datos.cliente.T0_U_Cliente, a.datos.nombreCampania,
                      a.datos.circuitos?.length ? `${a.datos.circuitos.length} circuitos` : ''].filter(Boolean).join(' · ')
                  : a.tipo === 'agregar_circuitos'
                  ? (a.datos.descripcion || 'Se agregan todos a la lista')
                  : (a.datos.descripcion || a.datos.articulo)}
              </span>
            </span>
          </button>
        ))}
      </>
    );
  };

  if (!isOpen) return null;

  return (
    <>
      {isOpen && (
        // Ocupa toda la altura disponible: de debajo del encabezado (h-16 + margen) al fondo.
        <div className={`fixed top-20 bottom-6 right-6 z-50 w-[460px] max-w-[calc(100vw-3rem)] rounded-2xl shadow-2xl border flex flex-col overflow-hidden ${
          isDark ? 'bg-zinc-900 border-purple-500/20' : 'bg-white border-gray-200'
        }`}>
          {/* Header */}
          <div className="flex items-center justify-between px-4 py-3 bg-gradient-to-r from-purple-600 to-fuchsia-600 flex-shrink-0">
            <div className="flex items-center gap-2">
              <Bot className="h-5 w-5 text-white" />
              <div>
                <span className="text-base font-bold text-white">QEBooh</span>
                <span className="text-xs text-purple-200 ml-2">
                  {activeModal ? `${currentScreen} › ${activeModal}` : currentScreen}
                </span>
              </div>
            </div>
            <div className="flex items-center gap-1">
              {messages.length > 0 && !verHistorial && (
                <button onClick={nuevaConversacion} disabled={isLoading} className="p-1.5 rounded-lg hover:bg-white/20 transition-colors disabled:opacity-40" title="Nueva conversación (la actual queda guardada en el historial)">
                  <MessageSquarePlus className="h-4 w-4 text-white/80" />
                </button>
              )}
              <button onClick={() => (verHistorial ? setVerHistorial(false) : void abrirHistorial())} disabled={isLoading}
                className={`p-1.5 rounded-lg transition-colors disabled:opacity-40 ${verHistorial ? 'bg-white/25' : 'hover:bg-white/20'}`} title="Mis conversaciones anteriores">
                <History className="h-4 w-4 text-white/80" />
              </button>
              <button onClick={closeChat} className="p-1.5 rounded-lg hover:bg-white/20 transition-colors" title="Cerrar">
                <X className="h-4 w-4 text-white/80" />
              </button>
            </div>
          </div>

          {/* Conversaciones anteriores (para retomar una) */}
          {verHistorial && (
            <div className="flex-1 overflow-y-auto p-3 min-h-0">
              <div className="flex items-center justify-between mb-2">
                <button onClick={() => setVerHistorial(false)}
                  className={`inline-flex items-center gap-1 text-xs font-medium ${isDark ? 'text-purple-300 hover:text-purple-200' : 'text-purple-600 hover:text-purple-500'}`}>
                  <ArrowLeft className="h-3.5 w-3.5" /> Volver al chat
                </button>
                <button onClick={nuevaConversacion}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-medium text-white bg-purple-600 hover:bg-purple-700">
                  <MessageSquarePlus className="h-3.5 w-3.5" /> Nueva conversación
                </button>
              </div>
              {cargandoHistorial && (
                <div className="flex justify-center py-8"><Loader2 className="h-5 w-5 animate-spin text-purple-400" /></div>
              )}
              {!cargandoHistorial && conversaciones?.length === 0 && (
                <p className={`text-sm text-center py-8 ${isDark ? 'text-zinc-500' : 'text-gray-400'}`}>
                  Aún no tienes conversaciones guardadas para retomar.
                </p>
              )}
              {!cargandoHistorial && (conversaciones || []).map(c => (
                <button key={c.id} onClick={() => void cargarConversacion(c.id)}
                  className={`w-full text-left px-3 py-2 mb-1.5 rounded-xl border transition-colors ${
                    c.id === conversacionId
                      ? (isDark ? 'bg-purple-500/20 border-purple-500/40' : 'bg-purple-50 border-purple-300')
                      : (isDark ? 'bg-zinc-800/60 border-zinc-700 hover:bg-zinc-800' : 'bg-gray-50 border-gray-200 hover:bg-gray-100')
                  }`}>
                  <span className={`block text-sm truncate ${isDark ? 'text-zinc-200' : 'text-gray-800'}`}>{c.titulo || 'Conversación'}</span>
                  <span className={`block text-xs mt-0.5 ${isDark ? 'text-zinc-500' : 'text-gray-400'}`}>
                    {fechaCorta(c.ultima)} · {c.mensajes} {c.mensajes === 1 ? 'pregunta' : 'preguntas'}{c.id === conversacionId ? ' · en curso' : ''}
                  </span>
                </button>
              ))}
            </div>
          )}

          {/* Messages */}
          <div className={`flex-1 overflow-y-auto p-4 space-y-3 min-h-0 ${verHistorial ? 'hidden' : ''}`}>
            {messages.length === 0 && (
              <div className="flex flex-col items-center justify-center h-full text-center py-8">
                <Bot className={`h-12 w-12 mb-3 ${isDark ? 'text-purple-400/30' : 'text-purple-300'}`} />
                <p className={`text-sm font-medium ${isDark ? 'text-zinc-400' : 'text-gray-500'}`}>
                  Hola! Soy QEBooh
                </p>
                <p className={`text-xs mt-1 ${isDark ? 'text-zinc-600' : 'text-gray-400'}`}>
                  Estas en {currentScreen} - preguntame lo que necesites
                </p>
                <div className="mt-4 space-y-1.5 w-full">
                  {suggestions.map((q) => (
                    <button key={q} onClick={() => handleSend(q)}
                      className={`w-full text-left px-3 py-2 rounded-lg text-base transition-colors ${
                        isDark
                          ? 'bg-purple-500/10 text-purple-300 hover:bg-purple-500/20 border border-purple-500/20'
                          : 'bg-purple-50 text-purple-600 hover:bg-purple-100 border border-purple-200'
                      }`}>{q}</button>
                  ))}
                </div>
              </div>
            )}

            {messages.map((msg, i) => (
              <div key={i} className={`flex ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}>
                <div className={`max-w-[85%] px-3 py-2 rounded-2xl text-base leading-relaxed whitespace-pre-wrap ${
                  msg.role === 'user'
                    ? 'bg-purple-600 text-white rounded-br-md'
                    : isDark
                      ? 'bg-zinc-800 text-zinc-200 border border-zinc-700 rounded-bl-md'
                      : 'bg-gray-100 text-gray-800 border border-gray-200 rounded-bl-md'
                }`}>
                  {msg.role === 'assistant' ? renderAssistantMessage(msg.content, msg.acciones) : msg.content}
                </div>
              </div>
            ))}

            {isLoading && (
              <div className="flex justify-start">
                <div className={`px-4 py-3 rounded-2xl rounded-bl-md ${
                  isDark ? 'bg-zinc-800 border border-zinc-700' : 'bg-gray-100 border border-gray-200'
                }`}>
                  <div className="flex items-center gap-1.5">
                    <div className="w-2 h-2 rounded-full bg-purple-400 animate-bounce" style={{ animationDelay: '0ms' }} />
                    <div className="w-2 h-2 rounded-full bg-purple-400 animate-bounce" style={{ animationDelay: '150ms' }} />
                    <div className="w-2 h-2 rounded-full bg-purple-400 animate-bounce" style={{ animationDelay: '300ms' }} />
                  </div>
                </div>
              </div>
            )}
            <div ref={messagesEndRef} />
          </div>

          {/* Input */}
          <div className={`${verHistorial ? 'hidden' : 'flex'} items-end gap-2 p-3 border-t flex-shrink-0 ${
            isDark ? 'border-zinc-800 bg-zinc-900/50' : 'border-gray-200 bg-gray-50'
          }`}>
            <textarea ref={inputRef} rows={1} value={input}
              onChange={(e) => setInput(e.target.value)} onKeyDown={handleKeyDown}
              placeholder="Escribe tu pregunta..." disabled={isLoading}
              title="Enter para enviar, Shift+Enter para salto de línea"
              className={`flex-1 px-3 py-2 rounded-xl text-sm leading-5 resize-none focus:outline-none focus:ring-2 focus:ring-purple-500/50 disabled:opacity-50 ${
                isDark ? 'bg-zinc-800 text-white placeholder:text-zinc-500 border border-zinc-700' : 'bg-white text-gray-900 placeholder:text-gray-400 border border-gray-300'
              }`} />
            <button onClick={() => handleSend()} disabled={!input.trim() || isLoading}
              className="p-2 rounded-xl bg-purple-600 text-white hover:bg-purple-700 transition-colors disabled:opacity-40 disabled:cursor-not-allowed flex-shrink-0">
              {isLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
            </button>
          </div>
        </div>
      )}
    </>
  );
}
