import axios from 'axios';
import { nowCostaRica } from '../xml-generator.js';

// Indicador 318 = Tipo cambio venta (BCCR)
const BCCR_URL =
  'https://apim.bccr.fi.cr/SDDE/api/Bccr.GE.SDDE.Publico.Indicadores.API/indicadoresEconomicos/318/series';

interface BccrSerie {
  fecha: string;
  valorDatoPorPeriodo: number;
}

interface BccrIndicador {
  codigoIndicador: string;
  nombreIndicador: string;
  series: BccrSerie[];
}

interface BccrResponse {
  estado: boolean;
  mensaje: string;
  datos: BccrIndicador[];
}

/**
 * Formatea fecha en el formato que espera el API del BCCR: YYYY/MM/DD
 */
function fechaBccr(fecha: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${fecha.getUTCFullYear()}/${pad(fecha.getUTCMonth() + 1)}/${pad(fecha.getUTCDate())}`;
}

/**
 * Consulta el tipo de cambio de venta del dia en el BCCR.
 * El BCCR no publica dato en fines de semana ni feriados: en ese caso falla.
 */
export async function consultaTipoCambio(): Promise<number> {
  const token = process.env['BCCR_TOKEN'];
  if (!token) {
    console.error('[CRON] Error: env var BCCR_TOKEN no definido');
    process.exit(1);
  }

  const fecha = fechaBccr(nowCostaRica());
  let data: BccrResponse;

  try {
    const response = await axios.get<BccrResponse>(BCCR_URL, {
      params: { fechaInicio: fecha, fechaFin: fecha, idioma: 'es' },
      headers: { Authorization: `Bearer ${token}` },
      timeout: 10_000,
    });
    data = response.data;
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error(`[CRON] Error al obtener tipo de cambio del BCCR (${fecha}): ${msg}`);
    process.exit(1);
  }

  if (data.estado !== true) {
    console.error(`[CRON] BCCR respondio estado=false para ${fecha}: ${data.mensaje}`);
    process.exit(1);
  }

  const serie = data.datos?.[0]?.series?.[0];
  if (!serie) {
    console.error(`[CRON] BCCR no publico tipo de cambio para ${fecha} (fin de semana o feriado)`);
    process.exit(1);
  }

  const venta = serie.valorDatoPorPeriodo;
  if (typeof venta !== 'number' || venta <= 0 || !isFinite(venta)) {
    console.error(`[CRON] Tipo de cambio invalido recibido del BCCR: ${JSON.stringify(venta)}`);
    process.exit(1);
  }

  return venta;
}
