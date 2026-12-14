/**
 * Consecutivo de la siguiente factura.
 *
 * Hacienda reserva el numero consecutivo en cuanto recibe el comprobante (HTTP 201), aunque despues lo
 * rechace: reenviarlo da "La numeracion consecutiva ... ya existe". Por eso se avanza siempre que la
 * factura fue recibida, y solo se repite cuando no llego a Hacienda.
 */
export function siguienteConsecutivo(actual: number, resultado: { recibida: boolean; aceptada: boolean }): number {
  return resultado.recibida ? actual + 1 : actual;
}
