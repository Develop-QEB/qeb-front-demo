import { useEffect, useRef } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { chatbotService } from '../services/chatbot.service';
import { useQeboohStore } from '../store/qeboohStore';
import { escribirBorradorDesdeQEBooh, hayBorradorSolicitud } from '../lib/solicitudPrefill';

/**
 * Abre una cotización (o disponibilidad) prellenada que llegó por enlace: ?prefill=<id>.
 *
 * El enlace lo genera el conector MCP (Claude, ChatGPT) con la herramienta
 * preparar_solicitud. Hace lo MISMO que el botón "Abrir cotización prellenada" de
 * QEBooh (Qebsillo.tsx, handleAccion): escribe el borrador del formulario, deja en cola
 * los circuitos del plan y abre el formulario en su página. El usuario revisa y crea.
 */
export function usePrefillEnlace(): void {
  const location = useLocation();
  const navigate = useNavigate();
  const atendido = useRef<string | null>(null);

  useEffect(() => {
    const id = new URLSearchParams(location.search).get('prefill');
    if (!id || atendido.current === id) return;
    atendido.current = id;

    // El parámetro se quita de la URL pase lo que pase: recargar no debe reabrirlo.
    const limpiar = (ruta: string) => navigate(ruta, { replace: true });

    chatbotService.prefill(id).then((datos) => {
      const esDisp = datos.modo === 'disponibilidad';
      const destino = esDisp ? '/propuestas' : '/solicitudes';
      if (hayBorradorSolicitud(datos.modo) && !window.confirm(`Tienes una ${esDisp ? 'disponibilidad' : 'cotización'} sin terminar guardada como borrador. ¿Reemplazarla con la que preparaste desde tu asistente?`)) {
        limpiar(location.pathname);
        return;
      }
      if (!escribirBorradorDesdeQEBooh(datos)) {
        window.alert('No se pudo preparar el formulario en este navegador. Captura la cotización manualmente.');
        limpiar(location.pathname);
        return;
      }
      const puente = useQeboohStore.getState();
      // Si ya trae su plan, el formulario agrega los circuitos al abrir.
      puente.pedirCircuitos(datos.circuitos ?? null);
      if (esDisp) puente.pedirNuevaDisponibilidad();
      else puente.pedirNuevaSolicitud();
      limpiar(destino);
    }).catch((err) => {
      window.alert(err?.response?.data?.error || 'No se pudo abrir la cotización prellenada. El enlace caducó o no es de tu usuario; pide uno nuevo.');
      limpiar(location.pathname);
    });
  }, [location.search, location.pathname, navigate]);
}
