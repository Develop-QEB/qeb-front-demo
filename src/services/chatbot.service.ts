import api from '../lib/api';
import type { AccionQEBooh, PrefillSolicitud } from '../lib/solicitudPrefill';

interface ChatMessage {
  role: 'user' | 'assistant';
  content: string;
}

export interface ChatReply {
  reply: string;
  /** Botones que QEBooh ofrece bajo su respuesta (p. ej. abrir una solicitud prellenada). */
  acciones: AccionQEBooh[];
}

/** Una conversación anterior del usuario, para retomarla. */
export interface ConversacionResumen {
  id: string;
  titulo: string;
  mensajes: number;
  inicio: string;
  ultima: string;
}

export interface MensajeGuardado {
  role: 'user' | 'assistant';
  content: string;
  acciones?: AccionQEBooh[];
}

interface ChatResponse {
  success: boolean;
  data?: { reply: string; acciones?: AccionQEBooh[] };
  error?: string;
}

export const chatbotService = {
  async send(
    messages: ChatMessage[],
    pantalla?: string,
    modal?: string | null,
    permisos?: string,
    contextoUI?: string | null,
    /**
     * Lo capturado en el formulario abierto. Va en un campo propio: solo lo usa
     * QEBooh con herramientas; el QEBooh normal lo ignora y recibe exactamente
     * lo mismo que antes.
     */
    contextoFormulario?: string | null,
    /** Identifica la conversación para poder retomarla después. */
    conversacionId?: string | null,
  ): Promise<ChatReply> {
    const response = await api.post<ChatResponse>('/chatbot', {
      messages,
      pantalla,
      modal: modal || null,
      permisos: permisos || null,
      contextoUI: contextoUI || null,
      ...(contextoFormulario ? { contextoFormulario } : {}),
      ...(conversacionId ? { conversacionId } : {}),
    });
    if (!response.data.success || !response.data.data) {
      throw new Error(response.data.error || 'Error al enviar mensaje');
    }
    return {
      reply: response.data.data.reply,
      acciones: Array.isArray(response.data.data.acciones) ? response.data.data.acciones : [],
    };
  },

  /** Mis conversaciones anteriores, la más reciente primero. */
  async conversaciones(): Promise<ConversacionResumen[]> {
    const r = await api.get<{ success: boolean; data?: ConversacionResumen[] }>('/chatbot/conversaciones');
    return Array.isArray(r.data.data) ? r.data.data : [];
  },

  /** Mensajes de una conversación mía (con los botones que traía cada respuesta). */
  async conversacion(id: string): Promise<MensajeGuardado[]> {
    const r = await api.get<{ success: boolean; data?: { mensajes: MensajeGuardado[] } }>(`/chatbot/conversaciones/${encodeURIComponent(id)}`);
    return Array.isArray(r.data.data?.mensajes) ? r.data.data!.mensajes : [];
  },

  /**
   * Prellenado preparado desde Claude o ChatGPT (conector MCP): llega como enlace
   * ?prefill=<id>. El back solo lo entrega al usuario que lo preparó.
   */
  async prefill(id: string): Promise<PrefillSolicitud> {
    const r = await api.get<{ success: boolean; data?: PrefillSolicitud; error?: string }>(`/chatbot/prefill/${encodeURIComponent(id)}`);
    if (!r.data.success || !r.data.data) throw new Error(r.data.error || 'No se pudo abrir el prellenado');
    return r.data.data;
  },
};
