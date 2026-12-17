/**
 * Texto VISIBLE de los estatus. El valor que se guarda en BD y que compara el
 * código no cambia (p.ej. 'Pase a ventas'); solo cambia lo que se muestra.
 * Usar en todo lugar que pinte un estatus (badges, selects, filtros, historial).
 */
export const ESTATUS_PROPUESTA_LABEL: Record<string, string> = {
  'Pase a ventas': 'Confirmar venta',
};

export function etiquetaEstatusPropuesta(status: string | null | undefined): string {
  if (!status) return '';
  return ESTATUS_PROPUESTA_LABEL[status] ?? status;
}

/**
 * Términos que cambiaron de nombre (APS → ODC, POST a SAP → Facturado). Los
 * registros ya guardados conservan el texto viejo; aquí se traducen al pintar.
 * El orden importa: primero las frases completas, al final la palabra suelta.
 */
const TERMINOS_RENOMBRADOS: [RegExp, string][] = [
  [/\bdel APS\b/g, 'de la ODC'],
  [/\bal APS\b/g, 'a la ODC'],
  [/\bel APS\b/g, 'la ODC'],
  [/\bAPS\b/g, 'ODC'],
  [/\bPOST ODC a SAP\b/g, 'Facturado de ODC'],
  [/\bCancelar POST ODC\b/g, 'Cancelar facturado de ODC'],
  [/\bPOST a SAP\b/g, 'Facturado'],
  [/\bPOST\b/g, 'facturado'],
  [/\bdel desposteo\b/gi, 'de la cancelación de facturado'],
  [/\bel desposteo\b/gi, 'la cancelación de facturado'],
  [/\bDesposteo\b/g, 'Cancelación de facturado'],
  [/\bdesposteo\b/g, 'cancelación de facturado'],
  [/\bposteo\b/g, 'facturado'],
];

/**
 * Reemplaza los valores internos por su etiqueta dentro de un texto libre
 * (p.ej. "Atendido → Pase a ventas" en historial y notificaciones guardadas).
 */
export function etiquetarEstatusEnTexto(texto: string | null | undefined): string {
  if (!texto) return '';
  let out = texto;
  for (const [valor, etiqueta] of Object.entries(ESTATUS_PROPUESTA_LABEL)) {
    out = out.split(valor).join(etiqueta);
  }
  for (const [patron, termino] of TERMINOS_RENOMBRADOS) {
    out = out.replace(patron, termino);
  }
  return out;
}
