/**
 * Utilidades puras para Apertura de Ejercicio / Saldos Iniciales de Caja (Tesorería Real).
 * Permite arrancar un año fiscal (ej. 2027) con los saldos reales verificados en bancos,
 * socio USA, cuentas fiscales/no fiscales y pasarelas (PayPal/Stripe), sin distorsionar
 * el Estado de Resultados (P&L) ni borrar el histórico de años anteriores.
 */

export type TipoCuentaCaja =
  | 'FISCAL_MX'
  | 'NO_FISCAL_MX'
  | 'BANCO_USA'
  | 'PASARELA'
  | 'EFECTIVO'
  | 'CRYPTO';

export interface CuentaApertura {
  id: string;
  nombre: string;
  tipo: TipoCuentaCaja;
  titular?: string;
  moneda: 'MXN' | 'USD';
  saldo_original: number;
  tipo_cambio?: number | null; // Override opcional; si es null/0 usa tipo_cambio_base
  notas?: string;
}

export interface AperturaEjercicio {
  anio: number;
  activa: boolean;
  fecha_corte: string; // YYYY-MM-DD (CDMX), ej. '2027-01-01'
  tipo_cambio_base: number; // MXN por USD, ej. 20.0
  notas?: string;
  actualizado_en?: string;
  actualizado_por?: string;
  cuentas: CuentaApertura[];
}

export interface SaldosInicialesStore {
  ejercicios: Record<string, AperturaEjercicio>;
}

export const TIPO_CUENTA_META: Record<
  TipoCuentaCaja,
  { label: string; shortLabel: string; badgeClass: string }
> = {
  FISCAL_MX: {
    label: 'Cuenta México Fiscal',
    shortLabel: 'Fiscal MX',
    badgeClass: 'bg-indigo-50 text-indigo-700 border-indigo-200',
  },
  NO_FISCAL_MX: {
    label: 'Cuenta MX No Fiscal / Mercado Pago',
    shortLabel: 'No Fiscal MX',
    badgeClass: 'bg-sky-50 text-sky-700 border-sky-200',
  },
  BANCO_USA: {
    label: 'Cuenta USA / Caja Socio (USD)',
    shortLabel: 'USA / Socio',
    badgeClass: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  },
  PASARELA: {
    label: 'Pasarela (PayPal / Stripe)',
    shortLabel: 'Pasarela',
    badgeClass: 'bg-blue-50 text-blue-700 border-blue-200',
  },
  EFECTIVO: {
    label: 'Caja Chica / Efectivo',
    shortLabel: 'Efectivo',
    badgeClass: 'bg-amber-50 text-amber-700 border-amber-200',
  },
  CRYPTO: {
    label: 'Crypto / Binance USDT',
    shortLabel: 'USDT / Crypto',
    badgeClass: 'bg-purple-50 text-purple-700 border-purple-200',
  },
};

export function createDefaultApertura(anio: number): AperturaEjercicio {
  return {
    anio,
    activa: true,
    fecha_corte: `${anio}-01-01`,
    tipo_cambio_base: 20.0,
    notas: `Corte inicial de caja real verificado para arrancar el ejercicio ${anio}.`,
    cuentas: [
      {
        id: `cta-fiscal-mx-${anio}`,
        nombre: 'Cuenta México Fiscal (DESTILOMX)',
        tipo: 'FISCAL_MX',
        titular: 'DESTILOMX / Movida TCI',
        moneda: 'MXN',
        saldo_original: 0,
        tipo_cambio: null,
        notas: 'Saldo bancario fiscal al corte',
      },
      {
        id: `cta-usa-socio-${anio}`,
        nombre: 'Caja / Cuenta USA (Socio)',
        tipo: 'BANCO_USA',
        titular: 'Socio USA',
        moneda: 'USD',
        saldo_original: 0,
        tipo_cambio: null,
        notas: 'Saldo en dólares al corte',
      },
      {
        id: `cta-paypal-${anio}`,
        nombre: 'PayPal Movida',
        tipo: 'PASARELA',
        titular: 'Movida TCI',
        moneda: 'MXN',
        saldo_original: 0,
        tipo_cambio: null,
        notas: 'Saldo disponible en PayPal',
      },
      {
        id: `cta-nofiscal-mx-${anio}`,
        nombre: 'Mercado Pago / Cuenta MX No Fiscal',
        tipo: 'NO_FISCAL_MX',
        titular: 'Movida TCI',
        moneda: 'MXN',
        saldo_original: 0,
        tipo_cambio: null,
        notas: 'Tarjeta / cuenta operativa MX',
      },
    ],
  };
}

export function calcCuentaMxn(cuenta: CuentaApertura, tipoCambioBase: number): number {
  const monto = Number(cuenta.saldo_original) || 0;
  if (cuenta.moneda === 'USD') {
    const tc = Number(cuenta.tipo_cambio) > 0 ? Number(cuenta.tipo_cambio) : Number(tipoCambioBase) || 20;
    return Number((monto * tc).toFixed(2));
  }
  return Number(monto.toFixed(2));
}

export interface AperturaBreakdown {
  totalMxn: number;
  totalUsdOriginal: number;
  porTipo: Record<TipoCuentaCaja, number>;
}

export function calcAperturaBreakdown(apertura: AperturaEjercicio | null | undefined): AperturaBreakdown {
  const porTipo: Record<TipoCuentaCaja, number> = {
    FISCAL_MX: 0,
    NO_FISCAL_MX: 0,
    BANCO_USA: 0,
    PASARELA: 0,
    EFECTIVO: 0,
    CRYPTO: 0,
  };
  if (!apertura || !Array.isArray(apertura.cuentas)) {
    return { totalMxn: 0, totalUsdOriginal: 0, porTipo };
  }

  let totalMxn = 0;
  let totalUsdOriginal = 0;

  for (const cta of apertura.cuentas) {
    const mxn = calcCuentaMxn(cta, apertura.tipo_cambio_base);
    totalMxn += mxn;
    if (cta.moneda === 'USD') {
      totalUsdOriginal += Number(cta.saldo_original) || 0;
    }
    if (cta.tipo in porTipo) {
      porTipo[cta.tipo] = Number((porTipo[cta.tipo] + mxn).toFixed(2));
    }
  }

  return {
    totalMxn: Number(totalMxn.toFixed(2)),
    totalUsdOriginal: Number(totalUsdOriginal.toFixed(2)),
    porTipo,
  };
}

export function toMxDateIso(dateInput: Date | string): string {
  if (typeof dateInput === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(dateInput)) {
    return dateInput;
  }
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Mexico_City',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date(dateInput));
}

export interface CashWaterfallResult {
  hasActiveApertura: boolean;
  aperturaTotalMxn: number;
  fechaCorte: string | null;
  saldoInicialPeriodo: number;
  ingresosPeriodo: number;
  egresosPeriodo: number;
  flujoNetoPeriodo: number;
  saldoFinalPeriodo: number;
  cajaAcumuladaEjercicio: number;
  flujoNetoEjercicio: number;
}

/**
 * Calcula la cascada real de Tesorería (Saldo Inicial → +Entradas → -Salidas → Saldo Final)
 * respetando la Apertura de Ejercicio (si existe y está activa para el año seleccionado).
 */
export function computeCashWaterfall(params: {
  movimientos: Array<{ fecha?: Date | string; rawFecha?: string; sentido?: string; tipo?: string; monto: number }>;
  apertura: AperturaEjercicio | null | undefined;
  anio: string;
  mes: string; // '' para todo el año, o '1'..'12'
  historicalBalanceTotal: number;
}): CashWaterfallResult {
  const targetYear = parseInt(params.anio, 10);
  const targetMonth = params.mes ? parseInt(params.mes, 10) : null;
  const apertura = params.apertura && params.apertura.activa ? params.apertura : null;
  const aperturaTotalMxn = apertura ? calcAperturaBreakdown(apertura).totalMxn : 0;
  const fechaCorte = apertura?.fecha_corte || null;

  let ingresosPeriodo = 0;
  let egresosPeriodo = 0;
  let flujoMesesPrevios = 0;
  let flujoNetoEjercicio = 0;

  for (const m of params.movimientos) {
    const iso = m.rawFecha || (m.fecha ? toMxDateIso(m.fecha) : '');
    if (!iso || iso.length < 10) continue;

    const y = parseInt(iso.slice(0, 4), 10);
    const mo = parseInt(iso.slice(5, 7), 10);
    if (y !== targetYear) continue;

    // Si hay apertura activa con fecha_corte (ej. 2027-01-01), ignorar movimientos anteriores al corte
    if (fechaCorte && iso < fechaCorte) continue;

    const isIngreso = m.sentido === 'INGRESO' || m.tipo === 'Ingreso';
    const signed = isIngreso ? Number(m.monto) || 0 : -(Number(m.monto) || 0);
    flujoNetoEjercicio += signed;

    if (targetMonth === null) {
      if (isIngreso) ingresosPeriodo += Number(m.monto) || 0;
      else egresosPeriodo += Number(m.monto) || 0;
    } else if (mo < targetMonth) {
      flujoMesesPrevios += signed;
    } else if (mo === targetMonth) {
      if (isIngreso) ingresosPeriodo += Number(m.monto) || 0;
      else egresosPeriodo += Number(m.monto) || 0;
    }
  }

  ingresosPeriodo = Number(ingresosPeriodo.toFixed(2));
  egresosPeriodo = Number(egresosPeriodo.toFixed(2));
  flujoMesesPrevios = Number(flujoMesesPrevios.toFixed(2));
  flujoNetoEjercicio = Number(flujoNetoEjercicio.toFixed(2));

  const flujoNetoPeriodo = Number((ingresosPeriodo - egresosPeriodo).toFixed(2));
  const saldoInicialPeriodo = apertura
    ? Number((aperturaTotalMxn + flujoMesesPrevios).toFixed(2))
    : 0;
  const saldoFinalPeriodo = apertura
    ? Number((saldoInicialPeriodo + flujoNetoPeriodo).toFixed(2))
    : flujoNetoPeriodo;
  const cajaAcumuladaEjercicio = apertura
    ? Number((aperturaTotalMxn + flujoNetoEjercicio).toFixed(2))
    : Number(params.historicalBalanceTotal.toFixed(2));

  return {
    hasActiveApertura: Boolean(apertura),
    aperturaTotalMxn,
    fechaCorte,
    saldoInicialPeriodo,
    ingresosPeriodo,
    egresosPeriodo,
    flujoNetoPeriodo,
    saldoFinalPeriodo,
    cajaAcumuladaEjercicio,
    flujoNetoEjercicio,
  };
}
