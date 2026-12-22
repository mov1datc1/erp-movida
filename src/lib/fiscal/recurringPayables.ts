import 'server-only';

import { prisma } from '@/lib/prisma';
import {
  computeNextCycleDueDate,
  type FrecuenciaRecurrenciaCxp,
} from '@/lib/fiscal/recurringPayablesUtils';

const MONTH_NAMES_ES = [
  'Enero',
  'Febrero',
  'Marzo',
  'Abril',
  'Mayo',
  'Junio',
  'Julio',
  'Agosto',
  'Septiembre',
  'Octubre',
  'Noviembre',
  'Diciembre',
];

function getMexicoDateParts(date = new Date()) {
  const iso = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Mexico_City',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(date);
  const [year, month, day] = iso.split('-').map(Number);
  return {
    iso,
    year,
    month,
    day,
    monthNameEs: `${MONTH_NAMES_ES[month - 1]} ${year}`,
  };
}

export interface RecurringPayablesResult {
  checkedTemplates: number;
  generatedCount: number;
  deactivatedCount: number;
  generatedFolios: Array<{
    folio: string;
    proveedor: string;
    monto: number;
    moneda: string;
    vencimiento: string;
  }>;
  message: string;
}

/**
 * Crea la Cuenta por Pagar del siguiente ciclo a partir de una plantilla CXP recurrente,
 * protegiendo contra duplicados dentro del mismo vencimiento (+/- 5 días).
 */
export async function createNextCyclePayableFromTemplate(params: {
  templateId: string;
  baseDateIso?: string;
  triggeredBy?: string;
}): Promise<{ created: boolean; cuenta?: { id: string; folio: string; fecha_vencimiento: Date | null } }> {
  const tpl = await prisma.cuentaPorPagar.findUnique({
    where: { id: params.templateId },
    include: { proveedor: { select: { id: true, nombre: true, empresa: true } } },
  });
  if (!tpl || !tpl.es_recurrente || !tpl.recurrencia_activa) {
    return { created: false };
  }

  const freq = ((tpl.recurrencia_frecuencia || 'MENSUAL').toUpperCase() as FrecuenciaRecurrenciaCxp);
  const baseIso =
    params.baseDateIso ||
    (tpl.recurrencia_ultima_generacion || tpl.fecha_vencimiento || tpl.fecha_emision)
      .toISOString()
      .slice(0, 10);
  const diaMes = tpl.recurrencia_dia_mes || Number(baseIso.slice(8, 10)) || 15;
  const nextDueIso = computeNextCycleDueDate(baseIso, freq, diaMes);
  const nextDueDate = new Date(`${nextDueIso}T12:00:00-06:00`);

  // Verificar límite de fecha fin
  if (tpl.recurrencia_fecha_fin && nextDueDate > tpl.recurrencia_fecha_fin) {
    await prisma.cuentaPorPagar.update({
      where: { id: tpl.id },
      data: { recurrencia_activa: false },
    });
    return { created: false };
  }

  // Protección anti-duplicado: verificar si ya existe una CXP hija con vencimiento cercano (+/- 5 días)
  const windowStart = new Date(nextDueDate.getTime() - 5 * 24 * 60 * 60 * 1000);
  const windowEnd = new Date(nextDueDate.getTime() + 5 * 24 * 60 * 60 * 1000);
  const duplicate = await prisma.cuentaPorPagar.findFirst({
    where: {
      OR: [{ cuenta_origen_id: tpl.id }, { id: tpl.id }],
      fecha_vencimiento: { gte: windowStart, lte: windowEnd },
    },
    select: { id: true, folio: true, fecha_vencimiento: true },
  });
  if (duplicate) {
    return { created: false, cuenta: duplicate };
  }

  const [ny, nm] = nextDueIso.split('-').map(Number);
  const cycleLabel = `${MONTH_NAMES_ES[(nm || 1) - 1]} ${ny}`;
  const periodoMes = `${ny}-${String(nm || 1).padStart(2, '0')}`;
  const cleanDescBase = (tpl.descripcion || `Suscripción ${tpl.proveedor.nombre}`)
    .replace(/\s*\(Horas por confirmar\)/gi, '')
    .replace(/\s*·\s*(Enero|Febrero|Marzo|Abril|Mayo|Junio|Julio|Agosto|Septiembre|Octubre|Noviembre|Diciembre)\s+\d{4}$/i, '')
    .trim();

  const isVariable = Boolean(tpl.es_monto_variable);
  const descNueva = isVariable
    ? `${cleanDescBase} · ${cycleLabel} (Horas por confirmar)`
    : `${cleanDescBase} · ${cycleLabel}`;

  const folio = `CXP-${Math.floor(1000 + Math.random() * 9000)}`;
  const created = await prisma.cuentaPorPagar.create({
    data: {
      folio,
      fecha_emision: new Date(),
      fecha_vencimiento: nextDueDate,
      monto_total: tpl.monto_total,
      descripcion: descNueva,
      categoria: tpl.categoria || (isVariable ? 'Honorarios y Desarrollo' : 'Suscripciones SaaS e IA'),
      estatus: 'PENDIENTE',
      proveedor_id: tpl.proveedor_id,
      proyecto_id: tpl.proyecto_id,
      moneda: tpl.moneda || 'MXN',
      monto_usd: tpl.monto_usd,
      monto_pagado_usd: 0,
      tipo_cambio_ref: tpl.tipo_cambio_ref,
      medio_pago_habitual: tpl.medio_pago_habitual,
      es_monto_variable: isVariable,
      horas_trabajadas: isVariable ? null : tpl.horas_trabajadas,
      tarifa_hora: tpl.tarifa_hora,
      periodo_mes: periodoMes,
      es_recurrente: false,
      recurrencia_activa: false,
      cuenta_origen_id: tpl.id,
    },
  });

  const newCycles = (tpl.recurrencia_ciclos_generados || 0) + 1;
  const shouldDeactivateAfter =
    tpl.recurrencia_total_ciclos !== null &&
    tpl.recurrencia_total_ciclos > 0 &&
    newCycles >= tpl.recurrencia_total_ciclos;

  await prisma.cuentaPorPagar.update({
    where: { id: tpl.id },
    data: {
      recurrencia_ciclos_generados: newCycles,
      recurrencia_ultima_generacion: nextDueDate,
      ...(shouldDeactivateAfter ? { recurrencia_activa: false } : {}),
    },
  });

  await prisma.agentActivityLog
    .create({
      data: {
        agent_key: 'cxp',
        tipo: 'ok',
        titulo: `CXP recurrente programada: ${created.folio} · ${tpl.proveedor.empresa || tpl.proveedor.nombre}`,
        detalle: `Vence ${nextDueIso} · $${created.monto_total.toLocaleString('en-US', { minimumFractionDigits: 2 })} MXN${created.monto_usd ? ` (Ref: $${created.monto_usd.toFixed(2)} USD)` : ''} · Ciclo #${newCycles}`,
        referencia_tipo: 'CXP',
        referencia_id: created.id,
        ejecutado_por: params.triggeredBy || 'Agente Cuentas por Pagar',
      },
    })
    .catch(() => null);

  return { created: true, cuenta: created };
}

/**
 * Revisa todas las Cuentas por Pagar recurrentes activas y genera automáticamente
 * la CXP PENDIENTE del próximo ciclo cuando faltan <= lookaheadDays (por defecto 5 días)
 * para su fecha de cobro/vencimiento, evitando duplicados.
 */
export async function processRecurringPayables(params?: {
  triggeredBy?: string;
  lookaheadDays?: number;
}): Promise<RecurringPayablesResult> {
  const triggeredBy = params?.triggeredBy || 'Agente Cuentas por Pagar';
  const lookaheadDays = params?.lookaheadDays ?? 5;
  const now = new Date();
  const mx = getMexicoDateParts(now);
  const horizonDate = new Date(now.getTime() + lookaheadDays * 24 * 60 * 60 * 1000);

  const templates = await prisma.cuentaPorPagar.findMany({
    where: {
      es_recurrente: true,
      recurrencia_activa: true,
    },
    include: {
      proveedor: { select: { id: true, nombre: true, empresa: true } },
    },
  });

  let generatedCount = 0;
  let deactivatedCount = 0;
  const generatedFolios: RecurringPayablesResult['generatedFolios'] = [];

  for (const tpl of templates) {
    const reachedCycles =
      tpl.recurrencia_total_ciclos !== null &&
      tpl.recurrencia_total_ciclos > 0 &&
      (tpl.recurrencia_ciclos_generados || 0) >= tpl.recurrencia_total_ciclos;
    const passedEndDate = Boolean(tpl.recurrencia_fecha_fin && now > tpl.recurrencia_fecha_fin);

    if (reachedCycles || passedEndDate) {
      await prisma.cuentaPorPagar.update({
        where: { id: tpl.id },
        data: { recurrencia_activa: false },
      });
      deactivatedCount++;
      continue;
    }

    const freq = ((tpl.recurrencia_frecuencia || 'MENSUAL').toUpperCase() as FrecuenciaRecurrenciaCxp);
    const lastRefDate = tpl.recurrencia_ultima_generacion || tpl.fecha_vencimiento || tpl.fecha_emision;
    const lastRefIso = getMexicoDateParts(lastRefDate).iso;
    const diaMes = tpl.recurrencia_dia_mes || getMexicoDateParts(lastRefDate).day || 15;

    const nextDueIso = computeNextCycleDueDate(lastRefIso, freq, diaMes);
    const nextDueDate = new Date(`${nextDueIso}T12:00:00-06:00`);

    // Solo generar si la próxima fecha de cobro ya está dentro de la ventana de anticipación (ej. próximos 5 días o ya venció)
    if (nextDueDate > horizonDate) continue;

    const res = await createNextCyclePayableFromTemplate({
      templateId: tpl.id,
      baseDateIso: lastRefIso,
      triggeredBy,
    });

    if (res.created && res.cuenta) {
      generatedCount++;
      generatedFolios.push({
        folio: res.cuenta.folio,
        proveedor: tpl.proveedor.empresa || tpl.proveedor.nombre,
        monto: tpl.monto_total,
        moneda: tpl.moneda || 'MXN',
        vencimiento: nextDueIso,
      });
    }
  }

  const message =
    generatedCount > 0
      ? `Se programaron ${generatedCount} cuenta(s) por pagar recurrente(s): ${generatedFolios.map((g) => `${g.folio} (${g.proveedor}, vence ${g.vencimiento})`).join(', ')}.`
      : `Revisadas ${templates.length} CXP recurrente(s): ninguna próxima a generarse hoy (${mx.iso}).`;

  return {
    checkedTemplates: templates.length,
    generatedCount,
    deactivatedCount,
    generatedFolios,
    message,
  };
}
