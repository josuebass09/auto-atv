import { siguienteConsecutivo } from '../src/consecutivo.js';

describe('siguienteConsecutivo', () => {
  it('avanza cuando Hacienda acepta la factura', () => {
    expect(siguienteConsecutivo(29, { recibida: true, aceptada: true })).toBe(30);
  });

  it('avanza aunque Hacienda la rechace: el numero ya quedo usado', () => {
    expect(siguienteConsecutivo(29, { recibida: true, aceptada: false })).toBe(30);
  });

  it('repite el numero cuando la factura no llego a Hacienda', () => {
    expect(siguienteConsecutivo(29, { recibida: false, aceptada: false })).toBe(29);
  });
});
