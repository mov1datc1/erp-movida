export type MonedaCotizacion = 'MXN' | 'USD';

export type TipoFiscalCotizacion = 'CFDI_SAT' | 'MX_SIN_SELLO' | 'USA_USD';

export type DestinoCXCCotizacion = 'CFDI_SAT' | 'MX_SIN_SELLO' | 'USA_USD' | 'PREFACTURA';

export type EsquemaPagoItem = {
  numero: number;
  concepto: string;
  porcentaje: number;
  monto: number;
  subtotal?: number;
  dias_credito?: number;
  fecha_estimada?: string | null;
  factura_id?: string | null;
  factura_folio?: string | null;
};

export type CotizacionItemPayload = {
  id?: string | null;
  producto_id?: string | null;
  linea_producto_id?: string | null;
  descripcion: string;
  detalle?: string | null;
  cantidad: number;
  precio_unitario: number;
  monto_total?: number;
  clave_prod_serv?: string | null;
  clave_unidad?: string | null;
  objeto_imp?: string | null;
};

export type PaymentPresetKey = 'CONTADO' | '50_50' | '20_4X20' | '30_40_30' | '50_2X25';

export const PAYMENT_PRESETS: Array<{
  key: PaymentPresetKey;
  label: string;
  shortLabel: string;
  description: string;
}> = [
  {
    key: 'CONTADO',
    label: '100% Pago único',
    shortLabel: '100% Único',
    description: 'Una sola exhibición al arrancar o contra entrega',
  },
  {
    key: '50_50',
    label: '50% Anticipo + 50% Entrega',
    shortLabel: '50% / 50%',
    description: 'Mitad al iniciar, mitad al entregar (30 días)',
  },
  {
    key: '20_4X20',
    label: '20% Anticipo + 4 pagos de 20%',
    shortLabel: '20% + 4×20%',
    description: 'Anticipo inmediato + 4 parcialidades mensuales',
  },
  {
    key: '30_40_30',
    label: '30% Anticipo + 40% Avance + 30% Final',
    shortLabel: '30 / 40 / 30',
    description: 'Tres hitos de avance (0, 30 y 60 días)',
  },
  {
    key: '50_2X25',
    label: '50% Anticipo + 2 pagos de 25%',
    shortLabel: '50% + 2×25%',
    description: 'Anticipo fuerte + dos parcialidades mensuales',
  },
];

export function round2(n: number): number {
  return Math.round((Number(n) + Number.EPSILON) * 100) / 100;
}

export function formatMoneyByCurrency(amount: number, moneda?: string | null): string {
  const cur = (moneda || 'MXN').toUpperCase() === 'USD' ? 'USD' : 'MXN';
  const formatted = new Intl.NumberFormat('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(Number(amount) || 0);
  return `$${formatted} ${cur}`;
}

export function computeQuoteTotals(
  items: Array<{ cantidad: number; precio_unitario: number }>,
  incluyeIva: boolean
): { subtotal: number; iva: number; total: number } {
  const subtotal = round2(
    items.reduce((sum, it) => {
      const qty = Math.max(0, Number(it.cantidad) || 0);
      const unit = Math.max(0, Number(it.precio_unitario) || 0);
      return sum + qty * unit;
    }, 0)
  );
  const iva = incluyeIva ? round2(subtotal * 0.16) : 0;
  const total = round2(subtotal + iva);
  return { subtotal, iva, total };
}

export function deriveTipoFiscal(moneda?: string | null, requiereFacturaSat?: boolean | null): TipoFiscalCotizacion {
  if ((moneda || 'MXN').toUpperCase() === 'USD') return 'USA_USD';
  if (requiereFacturaSat === false) return 'MX_SIN_SELLO';
  return 'CFDI_SAT';
}

export function getTipoFiscalMeta(
  moneda?: string | null,
  incluyeIva?: boolean | null,
  requiereFacturaSat?: boolean | null
): {
  tipo: TipoFiscalCotizacion;
  badgeLabel: string;
  fullLabel: string;
  destinoDefault: DestinoCXCCotizacion;
  badgeClass: string;
} {
  const tipo = deriveTipoFiscal(moneda, requiereFacturaSat);
  if (tipo === 'USA_USD') {
    return {
      tipo,
      badgeLabel: 'USD · Extranjero (Sin SAT)',
      fullLabel: 'Cotización en Dólares (USD) · Cliente Extranjero sin CFDI SAT',
      destinoDefault: 'USA_USD',
      badgeClass: 'bg-emerald-50 text-emerald-700 border-emerald-200',
    };
  }
  if (tipo === 'MX_SIN_SELLO') {
    return {
      tipo,
      badgeLabel: incluyeIva ? 'MXN · Sin Sello (+IVA)' : 'MXN · Sin Factura SAT',
      fullLabel: incluyeIva
        ? 'Cotización Nacional (MXN) · Sin Sello SAT (+16% IVA)'
        : 'Cotización Nacional (MXN) · Sin Factura SAT (Sin IVA)',
      destinoDefault: 'MX_SIN_SELLO',
      badgeClass: 'bg-amber-50 text-amber-800 border-amber-200',
    };
  }
  return {
    tipo,
    badgeLabel: incluyeIva !== false ? 'MXN · CFDI 4.0 (+16% IVA)' : 'MXN · CFDI 4.0 (Tasa 0%)',
    fullLabel:
      incluyeIva !== false
        ? 'Cotización Fiscal Nacional (MXN) · Con Factura CFDI 4.0 (+16% IVA)'
        : 'Cotización Fiscal Nacional (MXN) · Con Factura CFDI 4.0 (Sin IVA)',
    destinoDefault: 'CFDI_SAT',
    badgeClass: 'bg-indigo-50 text-indigo-700 border-indigo-200',
  };
}

export function addDaysIso(baseDate: Date, days: number): string {
  const d = new Date(baseDate.getTime() + days * 24 * 60 * 60 * 1000);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function recalculatePaymentPlanAmounts(
  plan: EsquemaPagoItem[],
  total: number,
  subtotal: number
): EsquemaPagoItem[] {
  if (!Array.isArray(plan) || plan.length === 0) return [];
  const safeTotal = round2(Math.max(0, Number(total) || 0));
  const safeSub = round2(Math.max(0, Number(subtotal) || 0));

  let runningTotal = 0;
  let runningSub = 0;

  return plan.map((row, idx) => {
    const pct = round2(Math.max(0, Number(row.porcentaje) || 0));
    const isLast = idx === plan.length - 1;
    const totalPctSum = round2(plan.reduce((acc, r) => acc + (Number(r.porcentaje) || 0), 0));
    const useRemainder = isLast && Math.abs(totalPctSum - 100) <= 0.1;

    const monto = useRemainder
      ? round2(Math.max(0, safeTotal - runningTotal))
      : round2((safeTotal * pct) / 100);
    const sub = useRemainder
      ? round2(Math.max(0, safeSub - runningSub))
      : round2((safeSub * pct) / 100);

    runningTotal = round2(runningTotal + monto);
    runningSub = round2(runningSub + sub);

    return {
      ...row,
      numero: idx + 1,
      porcentaje: pct,
      monto,
      subtotal: sub,
    };
  });
}

export function buildPaymentPlanPreset(
  presetKey: PaymentPresetKey,
  total: number,
  subtotal: number,
  baseDate: Date = new Date()
): EsquemaPagoItem[] {
  let template: Array<{ concepto: string; porcentaje: number; dias_credito: number }> = [];

  switch (presetKey) {
    case '50_50':
      template = [
        { concepto: 'Anticipo de inicio (50%)', porcentaje: 50, dias_credito: 0 },
        { concepto: 'Pago contra entrega (50%)', porcentaje: 50, dias_credito: 30 },
      ];
      break;
    case '20_4X20':
      template = [
        { concepto: 'Anticipo de arranque (20%)', porcentaje: 20, dias_credito: 0 },
        { concepto: 'Parcialidad 1 de 4 (20%)', porcentaje: 20, dias_credito: 30 },
        { concepto: 'Parcialidad 2 de 4 (20%)', porcentaje: 20, dias_credito: 60 },
        { concepto: 'Parcialidad 3 de 4 (20%)', porcentaje: 20, dias_credito: 90 },
        { concepto: 'Parcialidad 4 de 4 · Cierre (20%)', porcentaje: 20, dias_credito: 120 },
      ];
      break;
    case '30_40_30':
      template = [
        { concepto: 'Anticipo de inicio (30%)', porcentaje: 30, dias_credito: 0 },
        { concepto: 'Avance de entregables (40%)', porcentaje: 40, dias_credito: 30 },
        { concepto: 'Entrega final y cierre (30%)', porcentaje: 30, dias_credito: 60 },
      ];
      break;
    case '50_2X25':
      template = [
        { concepto: 'Anticipo de inicio (50%)', porcentaje: 50, dias_credito: 0 },
        { concepto: 'Parcialidad 1 de 2 (25%)', porcentaje: 25, dias_credito: 30 },
        { concepto: 'Entrega final (25%)', porcentaje: 25, dias_credito: 60 },
      ];
      break;
    case 'CONTADO':
    default:
      template = [{ concepto: 'Pago único (100%)', porcentaje: 100, dias_credito: 0 }];
      break;
  }

  const raw: EsquemaPagoItem[] = template.map((t, i) => ({
    numero: i + 1,
    concepto: t.concepto,
    porcentaje: t.porcentaje,
    monto: 0,
    subtotal: 0,
    dias_credito: t.dias_credito,
    fecha_estimada: addDaysIso(baseDate, t.dias_credito),
    factura_id: null,
    factura_folio: null,
  }));

  return recalculatePaymentPlanAmounts(raw, total, subtotal);
}

export function validatePaymentPlan(
  plan: EsquemaPagoItem[],
  total: number
): { valid: boolean; pctSum: number; amountSum: number; message?: string } {
  if (!Array.isArray(plan) || plan.length === 0) {
    return { valid: true, pctSum: 100, amountSum: total };
  }
  const pctSum = round2(plan.reduce((acc, p) => acc + (Number(p.porcentaje) || 0), 0));
  const amountSum = round2(plan.reduce((acc, p) => acc + (Number(p.monto) || 0), 0));

  if (Math.abs(pctSum - 100) > 0.5) {
    return {
      valid: false,
      pctSum,
      amountSum,
      message: `La suma del esquema de pagos es ${pctSum}% (debe ser 100%).`,
    };
  }
  if (total > 0 && Math.abs(amountSum - total) > 1) {
    return {
      valid: false,
      pctSum,
      amountSum,
      message: `La suma de parcialidades ($${amountSum.toFixed(2)}) no coincide con el total ($${total.toFixed(2)}).`,
    };
  }
  return { valid: true, pctSum, amountSum };
}

export function parseEsquemaPagos(raw: unknown): EsquemaPagoItem[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((r) => r && typeof r === 'object')
    .map((r: any, idx: number) => ({
      numero: Number(r.numero) || idx + 1,
      concepto: String(r.concepto || `Pago ${idx + 1}`),
      porcentaje: Number(r.porcentaje) || 0,
      monto: Number(r.monto) || 0,
      subtotal: r.subtotal !== undefined && r.subtotal !== null ? Number(r.subtotal) : undefined,
      dias_credito: r.dias_credito !== undefined ? Number(r.dias_credito) : idx * 30,
      fecha_estimada: r.fecha_estimada || null,
      factura_id: r.factura_id || null,
      factura_folio: r.factura_folio || null,
    }));
}

export function numeroALetrasCotizacion(num: number, moneda: string = 'MXN'): string {
  const safe = Math.max(0, Number(num) || 0);
  const enteros = Math.floor(safe);
  const centavos = Math.round((safe - enteros) * 100);
  const centavosStr = String(centavos).padStart(2, '0');

  const unidades = ['', 'UN', 'DOS', 'TRES', 'CUATRO', 'CINCO', 'SEIS', 'SIETE', 'OCHO', 'NUEVE'];
  const diez = ['DIEZ', 'ONCE', 'DOCE', 'TRECE', 'CATORCE', 'QUINCE', 'DIECISÉIS', 'DIECISIETE', 'DIECIOCHO', 'DIECINUEVE'];
  const decenas = ['', '', 'VEINTE', 'TREINTA', 'CUARENTA', 'CINCUENTA', 'SESENTA', 'SETENTA', 'OCHENTA', 'NOVENTA'];
  const centenas = ['', 'CIENTO', 'DOSCIENTOS', 'TRESCIENTOS', 'CUATROCIENTOS', 'QUINIENTOS', 'SEISCIENTOS', 'SETECIENTOS', 'OCHOCIENTOS', 'NOVECIENTOS'];

  const convertirGrupo = (n: number): string => {
    if (n === 0) return '';
    if (n === 100) return 'CIEN';
    let out = '';
    const c = Math.floor(n / 100);
    const resto = n % 100;
    if (c > 0) out += centenas[c] + (resto > 0 ? ' ' : '');
    if (resto >= 10 && resto <= 19) {
      out += diez[resto - 10];
    } else if (resto >= 21 && resto <= 29) {
      out += 'VEINTI' + unidades[resto - 20];
    } else {
      const d = Math.floor(resto / 10);
      const u = resto % 10;
      if (d > 0) out += decenas[d] + (u > 0 ? ' Y ' : '');
      if (u > 0) out += unidades[u];
    }
    return out.trim();
  };

  let texto = '';
  if (enteros === 0) {
    texto = 'CERO';
  } else {
    const millones = Math.floor(enteros / 1_000_000);
    const miles = Math.floor((enteros % 1_000_000) / 1000);
    const cientos = enteros % 1000;
    if (millones > 0) {
      texto += millones === 1 ? 'UN MILLÓN ' : `${convertirGrupo(millones)} MILLONES `;
    }
    if (miles > 0) {
      texto += miles === 1 ? 'MIL ' : `${convertirGrupo(miles)} MIL `;
    }
    if (cientos > 0) {
      texto += convertirGrupo(cientos);
    }
  }

  const isUsd = moneda.toUpperCase() === 'USD';
  const curName = isUsd ? (enteros === 1 ? 'DÓLAR' : 'DÓLARES') : (enteros === 1 ? 'PESO' : 'PESOS');
  const suffix = isUsd ? 'USD' : 'M.N.';
  return `${texto.trim()} ${curName} ${centavosStr}/100 ${suffix}`;
}
