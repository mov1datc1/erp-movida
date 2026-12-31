import 'server-only';

import { prisma } from '@/lib/prisma';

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

function getMexicoParts(date = new Date()) {
  const iso = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Mexico_City',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(date);
  const [year, month, day] = iso.split('-').map(Number);
  const lastDayOfMonth = new Date(year, month, 0).getDate();
  return {
    iso,
    year,
    month, // 1..12
    day, // 1..31
    monthStr: `${year}-${String(month).padStart(2, '0')}`,
    monthNameEs: `${MONTH_NAMES_ES[month - 1]} ${year}`,
    lastDayOfMonth,
  };
}

export interface RecurringGenerationResult {
  checkedTemplates: number;
  generatedCount: number;
  skippedDuplicateCount: number;
  deactivatedCount: number;
  generatedFolios: Array<{ folio: string; cliente: string; monto: number; moneda: string; tipo: string }>;
  message: string;
}

async function findExistingCycleInvoice(
  tpl: {
    id: string;
    cliente_id: string;
    monto_total: number;
    es_usa: boolean;
    es_mx: boolean;
  },
  cycleStart: Date
) {
  // 1. Verificar hija directa ya generada en este ciclo
  const directChild = await prisma.factura.findFirst({
    where: {
      factura_origen_id: tpl.id,
      fecha_emision: { gte: cycleStart },
      estatus: { not: 'CANCELADA' },
    },
    select: { id: true, folio: true },
  });
  if (directChild) return directChild;

  // 2. Anti-duplicado inteligente: detectar factura creada manualmente en este mismo ciclo
  // para el mismo cliente, mismo tipo (USA/MX/CFDI) y mismo monto (ej. MX-20261205 vs MX-20261105)
  const sameCycleCandidates = await prisma.factura.findMany({
    where: {
      id: { not: tpl.id },
      cliente_id: tpl.cliente_id,
      es_usa: tpl.es_usa,
      es_mx: tpl.es_mx,
      estatus: { not: 'CANCELADA' },
      fecha_emision: { gte: cycleStart },
    },
    select: { id: true, folio: true, monto_total: true },
  });

  const manualMatch = sameCycleCandidates.find(
    (c) => Math.abs(Number(c.monto_total || 0) - Number(tpl.monto_total || 0)) < 0.5
  );
  return manualMatch || null;
}

async function createInvoiceFromTemplate(
  tpl: any,
  mx: ReturnType<typeof getMexicoParts>,
  now: Date,
  triggeredBy: string
) {
  // Generar siguiente folio respetando el tipo exacto de factura (USA / MX / CFDI / Prefactura)
  let newFolio = '';
  let nextNumeroUsa: number | null = null;
  let nextNumeroMx: number | null = null;
  let tipoLabel = 'Prefactura';

  if (tpl.es_usa) {
    const lastUsa = await prisma.factura.findFirst({
      where: { es_usa: true },
      orderBy: { numero_usa: 'desc' },
    });
    nextNumeroUsa = (lastUsa?.numero_usa || 1588) + 15;
    newFolio = `USA-${nextNumeroUsa}`;
    tipoLabel = 'USA · USD';
  } else if (tpl.es_mx) {
    const lastMxFac = await prisma.factura.findFirst({
      where: { es_mx: true },
      orderBy: { numero_mx: 'desc' },
    });
    nextNumeroMx = (lastMxFac?.numero_mx || 0) + 1;
    const candidate = `MX-${mx.year}${String(mx.month).padStart(2, '0')}${String(mx.day).padStart(2, '0')}`;
    const existsFolio = await prisma.factura.findUnique({ where: { folio: candidate } });
    newFolio = existsFolio ? `${candidate}-${Math.floor(10 + Math.random() * 89)}` : candidate;
    tipoLabel = 'MX Sin Sello';
  } else {
    const rand = Math.floor(1000 + Math.random() * 9000);
    newFolio = `PRE-${rand}`;
    tipoLabel = tpl.requiere_cfdi ? 'CFDI Con Sello (Borrador)' : 'Prefactura';
  }

  const fechaEmision = new Date(`${mx.iso}T12:00:00-06:00`);
  const fechaVencimiento = tpl.fecha_vencimiento
    ? new Date(
        fechaEmision.getTime() +
          Math.max(
            5 * 24 * 60 * 60 * 1000,
            new Date(tpl.fecha_vencimiento).getTime() - new Date(tpl.fecha_emision).getTime()
          )
      )
    : new Date(fechaEmision.getTime() + 15 * 24 * 60 * 60 * 1000);

  const created = await prisma.factura.create({
    data: {
      folio: newFolio,
      fecha_emision: fechaEmision,
      fecha_vencimiento: fechaVencimiento,
      monto_total: tpl.monto_total,
      descripcion: tpl.descripcion,
      notas: tpl.notas,
      categoria: tpl.categoria,
      estatus: 'PENDIENTE',
      requiere_cfdi: tpl.requiere_cfdi,
      estatus_cfdi: tpl.requiere_cfdi ? 'EN_BORRADOR' : null,
      es_usa: tpl.es_usa,
      numero_usa: nextNumeroUsa,
      monto_mxn_estimado: tpl.monto_mxn_estimado,
      detalle_horas: tpl.detalle_horas,
      numero_orden: tpl.numero_orden,
      es_mx: tpl.es_mx,
      numero_mx: nextNumeroMx,
      mes_servicio: mx.monthNameEs,
      tipo_servicio: tpl.tipo_servicio,
      plataformas: tpl.plataformas,
      forma_pago: tpl.forma_pago,
      metodo_pago: tpl.metodo_pago,
      uso_cfdi: tpl.uso_cfdi,
      cliente_id: tpl.cliente_id,
      linea_producto_id: tpl.linea_producto_id,
      proyecto_id: tpl.proyecto_id,
      servicio_cliente_id: tpl.servicio_cliente_id,
      factura_origen_id: tpl.id,
      items:
        Array.isArray(tpl.items) && tpl.items.length > 0
          ? {
              create: tpl.items.map((it: any) => ({
                producto_id: it.producto_id,
                linea_producto_id: it.linea_producto_id,
                descripcion: it.descripcion,
                detalle: it.detalle,
                cantidad: it.cantidad,
                precio_unitario: it.precio_unitario,
                monto_total: it.monto_total,
                orden: it.orden,
                clave_prod_serv: it.clave_prod_serv,
                clave_unidad: it.clave_unidad || 'E48',
                objeto_imp: it.objeto_imp || '02',
              })),
            }
          : undefined,
    },
  });

  const newCycles = (tpl.recurrencia_ciclos_generados || 0) + 1;
  const shouldDeactivateAfter =
    tpl.recurrencia_total_ciclos !== null &&
    tpl.recurrencia_total_ciclos > 0 &&
    newCycles >= tpl.recurrencia_total_ciclos;

  await prisma.factura.update({
    where: { id: tpl.id },
    data: {
      recurrencia_ciclos_generados: newCycles,
      recurrencia_ultima_generacion: now,
      ...(shouldDeactivateAfter ? { recurrencia_activa: false } : {}),
    },
  });

  const clienteLabel = tpl.cliente.empresa || tpl.cliente.nombre;
  const moneda = tpl.es_usa ? 'USD' : 'MXN';

  await prisma.agentActivityLog
    .create({
      data: {
        agent_key: 'factura',
        tipo: 'ok',
        titulo: `Factura recurrente generada: ${created.folio} · ${clienteLabel}`,
        detalle: `Monto: $${created.monto_total.toLocaleString('en-US', { minimumFractionDigits: 2 })} ${moneda} (${tipoLabel} · Ciclo #${newCycles} · Origen ${tpl.folio})`,
        referencia_tipo: 'FACTURA',
        referencia_id: created.id,
        ejecutado_por: triggeredBy,
      },
    })
    .catch(() => null);

  return {
    created,
    summary: {
      folio: created.folio,
      cliente: clienteLabel,
      monto: created.monto_total,
      moneda,
      tipo: tipoLabel,
    },
  };
}

/**
 * Genera el ciclo actual de UNA sola factura recurrente (sin disparar las demás plantillas),
 * aplicando protección anti-duplicados por ciclo.
 */
export async function generateSingleRecurringInvoice(
  templateId: string,
  params?: { triggeredBy?: string }
): Promise<{
  success: boolean;
  folio?: string;
  facturaId?: string;
  message?: string;
  error?: string;
}> {
  const triggeredBy = params?.triggeredBy || 'Facturación ERP (Individual)';
  const now = new Date();
  const mx = getMexicoParts(now);

  const tpl = await prisma.factura.findUnique({
    where: { id: templateId },
    include: {
      cliente: { select: { id: true, nombre: true, empresa: true } },
      items: { orderBy: { orden: 'asc' } },
    },
  });

  if (!tpl) {
    return { success: false, error: 'Factura plantilla no encontrada.' };
  }

  const freq = (tpl.recurrencia_frecuencia || 'MENSUAL').toUpperCase();
  const currentHalf = mx.day <= 15 ? 1 : 2;
  const cycleStart =
    freq === 'QUINCENAL' && currentHalf === 2
      ? new Date(`${mx.monthStr}-16T00:00:00-06:00`)
      : new Date(`${mx.monthStr}-01T00:00:00-06:00`);

  const existing = await findExistingCycleInvoice(tpl, cycleStart);
  if (existing) {
    return {
      success: false,
      error: `Ya existe la factura ${existing.folio} para ${tpl.cliente.empresa || tpl.cliente.nombre} por $${tpl.monto_total.toLocaleString('en-US', { minimumFractionDigits: 2 })} en ${mx.monthNameEs}. No se generó duplicado.`,
    };
  }

  const { created, summary } = await createInvoiceFromTemplate(tpl, mx, now, triggeredBy);

  return {
    success: true,
    folio: created.folio,
    facturaId: created.id,
    message: `Factura ${summary.folio} generada para ${mx.monthNameEs} (${summary.cliente} · $${summary.monto.toLocaleString('en-US', { minimumFractionDigits: 2 })} ${summary.moneda}).`,
  };
}

/**
 * Revisa todas las facturas marcadas como recurrentes activas y genera automáticamente
 * la factura correspondiente al ciclo actual (Mensual, Quincenal, Trimestral o Anual) sin duplicar.
 */
export async function processRecurringInvoices(params?: {
  triggeredBy?: string;
}): Promise<RecurringGenerationResult> {
  const triggeredBy = params?.triggeredBy || 'Agente Facturación';
  const now = new Date();
  const mx = getMexicoParts(now);

  const templates = await prisma.factura.findMany({
    where: {
      es_recurrente: true,
      recurrencia_activa: true,
    },
    include: {
      cliente: { select: { id: true, nombre: true, empresa: true } },
      items: { orderBy: { orden: 'asc' } },
    },
  });

  let generatedCount = 0;
  let skippedDuplicateCount = 0;
  let deactivatedCount = 0;
  const generatedFolios: RecurringGenerationResult['generatedFolios'] = [];

  for (const tpl of templates) {
    // 1. Verificar límite de ciclos o fecha fin
    const reachedCycles =
      tpl.recurrencia_total_ciclos !== null &&
      tpl.recurrencia_total_ciclos > 0 &&
      (tpl.recurrencia_ciclos_generados || 0) >= tpl.recurrencia_total_ciclos;
    const passedEndDate = Boolean(tpl.recurrencia_fecha_fin && now > tpl.recurrencia_fecha_fin);

    if (reachedCycles || passedEndDate) {
      await prisma.factura.update({
        where: { id: tpl.id },
        data: { recurrencia_activa: false },
      });
      deactivatedCount++;
      continue;
    }

    const freq = (tpl.recurrencia_frecuencia || 'MENSUAL').toUpperCase();
    const targetDayRaw = tpl.recurrencia_dia_mes || getMexicoParts(tpl.fecha_emision).day || 15;
    const effectiveDay = Math.min(Math.max(1, targetDayRaw), mx.lastDayOfMonth);

    const lastGenDate = tpl.recurrencia_ultima_generacion || tpl.fecha_emision;
    const lastMx = getMexicoParts(lastGenDate);
    const monthsDiff = (mx.year - lastMx.year) * 12 + (mx.month - lastMx.month);

    let isDueNow = false;
    let cycleStart = new Date(`${mx.monthStr}-01T00:00:00-06:00`);

    if (freq === 'MENSUAL') {
      isDueNow = monthsDiff >= 1 && mx.day >= effectiveDay;
    } else if (freq === 'QUINCENAL') {
      const currentHalf = mx.day <= 15 ? 1 : 2;
      const lastHalf = lastMx.day <= 15 ? 1 : 2;
      const halfDiff = monthsDiff * 2 + (currentHalf - lastHalf);
      const halfTriggerDay = currentHalf === 1 ? Math.min(targetDayRaw <= 15 ? targetDayRaw : 15, 15) : mx.lastDayOfMonth;
      isDueNow = halfDiff >= 1 && mx.day >= halfTriggerDay;
      cycleStart =
        currentHalf === 1
          ? new Date(`${mx.monthStr}-01T00:00:00-06:00`)
          : new Date(`${mx.monthStr}-16T00:00:00-06:00`);
    } else if (freq === 'TRIMESTRAL') {
      isDueNow = monthsDiff >= 3 && mx.day >= effectiveDay;
    } else if (freq === 'ANUAL') {
      isDueNow = monthsDiff >= 12 && mx.day >= effectiveDay;
    }

    if (!isDueNow) continue;

    // 2. Doble protección anti-duplicado: hija directa O factura manual del mismo cliente + tipo + monto en este ciclo
    const alreadyGenerated = await findExistingCycleInvoice(tpl, cycleStart);
    if (alreadyGenerated) {
      skippedDuplicateCount++;
      continue;
    }

    const { summary } = await createInvoiceFromTemplate(tpl, mx, now, triggeredBy);
    generatedFolios.push(summary);
    generatedCount++;
  }

  const dupNote =
    skippedDuplicateCount > 0
      ? ` (${skippedDuplicateCount} omitida(s) porque ya existían en este periodo).`
      : '.';
  const message =
    generatedCount > 0
      ? `Se generaron ${generatedCount} factura(s) recurrente(s): ${generatedFolios.map((g) => `${g.folio} (${g.cliente})`).join(', ')}${dupNote}`
      : `Revisadas ${templates.length} factura(s) recurrente(s): ninguna nueva por emitir hoy (${mx.iso})${dupNote}`;

  return {
    checkedTemplates: templates.length,
    generatedCount,
    skippedDuplicateCount,
    deactivatedCount,
    generatedFolios,
    message,
  };
}
