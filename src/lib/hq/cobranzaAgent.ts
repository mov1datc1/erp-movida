import 'server-only';

import { prisma } from '@/lib/prisma';
import { getOpenAIClient } from '@/lib/openaiClient';

function getMexicoDateStr(date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Mexico_City',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(date);
}

function formatDateEs(d?: Date | null): string {
  if (!d) return 'Por confirmar';
  return new Intl.DateTimeFormat('es-MX', {
    timeZone: 'America/Mexico_City',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  }).format(d);
}

function formatMoney(amount: number, currency: 'USD' | 'MXN'): string {
  return `$${amount.toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })} ${currency}`;
}

async function draftCollectionEmail(context: string, fallback: string): Promise<string> {
  try {
    const { client } = await getOpenAIClient();
    const res = await client.chat.completions.create({
      model: 'gpt-4o-mini',
      temperature: 0.25,
      max_tokens: 420,
      messages: [
        {
          role: 'system',
          content:
            'Eres el Agente de Cobranza de Movida TCI. Redacta correos corporativos sumamente respetuosos, claros y profesionales en español (México) para dar seguimiento a facturas pendientes o próximas a vencer. Nunca uses tono agresivo. Devuelve únicamente el cuerpo del correo en texto plano (sin asunto, sin markdown).',
        },
        { role: 'user', content: context },
      ],
    });
    const text = res.choices[0]?.message?.content?.trim();
    return text && text.length > 40 ? text : fallback;
  } catch {
    return fallback;
  }
}

export interface CobranzaScanResult {
  facturasAbiertas: number;
  vencidas: number;
  preventivas: number;
  aprobacionesCreadas: number;
  omitidasSinEmail: number;
  omitidasGuardrail5Dias: number;
  resumen: string;
}

export async function runCobranzaAgentScan(params?: {
  triggeredBy?: string;
}): Promise<CobranzaScanResult> {
  const triggeredBy = params?.triggeredBy || 'Agente Cobranza';
  const todayStr = getMexicoDateStr();
  const now = new Date();
  const todayStart = new Date(`${todayStr}T00:00:00-06:00`);
  const todayEnd = new Date(`${todayStr}T23:59:59-06:00`);
  const in3Days = new Date(todayEnd.getTime() + 3 * 24 * 60 * 60 * 1000);
  const fiveDaysAgo = new Date(now.getTime() - 5 * 24 * 60 * 60 * 1000);
  const fifteenDaysAgo = new Date(now.getTime() - 15 * 24 * 60 * 60 * 1000);

  const [facturas, recentCobranzaApprovals] = await Promise.all([
    prisma.factura.findMany({
      where: {
        estatus: { in: ['PENDIENTE', 'PAGADA_PARCIALMENTE', 'VENCIDA'] },
      },
      include: {
        cliente: { select: { id: true, nombre: true, empresa: true, email: true } },
        proyecto: { select: { id: true, nombre: true, codigo: true } },
      },
      orderBy: { fecha_vencimiento: 'asc' },
    }),
    prisma.agentApproval.findMany({
      where: {
        agent_key: 'cxc',
        tipo_accion: 'ENVIAR_CORREO_COBRANZA',
        createdAt: { gte: fiveDaysAgo },
        estado: { in: ['PENDIENTE', 'EJECUTADA', 'APROBADA'] },
      },
      select: { payload: true, estado: true },
    }),
  ]);

  const recentFacturaIds = new Set<string>();
  for (const ap of recentCobranzaApprovals) {
    const p = ap.payload as Record<string, unknown> | null;
    if (p && typeof p.facturaId === 'string') {
      recentFacturaIds.add(p.facturaId);
    }
  }

  let vencidas = 0;
  let preventivas = 0;
  let aprobacionesCreadas = 0;
  let omitidasSinEmail = 0;
  let omitidasGuardrail5Dias = 0;

  // Bucket 5-día estable para dedup_key
  const fiveDayBucket = Math.floor(todayStart.getTime() / (5 * 24 * 60 * 60 * 1000));

  for (const fac of facturas) {
    const saldo = Math.max(0, Number((fac.monto_total - (fac.monto_pagado || 0)).toFixed(2)));
    if (saldo <= 0.01) continue;

    const currency: 'USD' | 'MXN' = fac.es_usa ? 'USD' : 'MXN';
    const due = fac.fecha_vencimiento;

    let stage: 'VENCIDA' | 'VENCE_HOY' | 'PREVENTIVO' | 'SEGUIMIENTO' | null = null;
    let diasAtraso = 0;

    if (due) {
      if (due < todayStart) {
        stage = 'VENCIDA';
        diasAtraso = Math.max(1, Math.floor((todayStart.getTime() - due.getTime()) / (24 * 60 * 60 * 1000)));
        vencidas++;
      } else if (due <= todayEnd) {
        stage = 'VENCE_HOY';
        preventivas++;
      } else if (due <= in3Days) {
        stage = 'PREVENTIVO';
        preventivas++;
      }
    } else if (fac.fecha_emision < fifteenDaysAgo) {
      stage = 'SEGUIMIENTO';
    }

    if (!stage) continue;

    // Guardrail: máximo 1 recordatorio cada 5 días por factura
    if (recentFacturaIds.has(fac.id)) {
      omitidasGuardrail5Dias++;
      continue;
    }

    const clientEmail = fac.cliente?.email?.trim();
    if (!clientEmail || !clientEmail.includes('@')) {
      omitidasSinEmail++;
      continue;
    }

    const dedupKey = `cxc:${fac.id}:${stage}:${fiveDayBucket}`;
    const existing = await prisma.agentApproval.findUnique({ where: { dedup_key: dedupKey } });
    if (existing) continue;

    const clienteLabel = fac.cliente.empresa || fac.cliente.nombre;
    const montoFmt = formatMoney(saldo, currency);
    const folioLabel = fac.folio_fiscal || fac.folio;
    const projLabel = fac.proyecto?.nombre ? ` (${fac.proyecto.nombre})` : '';

    const stageHeadline =
      stage === 'VENCIDA'
        ? `Seguimiento de factura vencida ${folioLabel} (${diasAtraso} días)`
        : stage === 'VENCE_HOY'
          ? `Recordatorio de vencimiento hoy · ${folioLabel}`
          : stage === 'PREVENTIVO'
            ? `Recordatorio preventivo de pago · ${folioLabel}`
            : `Seguimiento de saldo pendiente · ${folioLabel}`;

    const subject = `${stageHeadline} — Movida TCI`;

    const fallbackBody = [
      `Estimado equipo de ${clienteLabel},`,
      '',
      stage === 'VENCIDA'
        ? `Esperando que se encuentren muy bien, nos ponemos en contacto para dar seguimiento amable a la factura ${folioLabel}${projLabel}, con saldo pendiente de ${montoFmt}, cuya fecha de vencimiento fue el ${formatDateEs(due)} (${diasAtraso} día(s) de atraso).`
        : stage === 'VENCE_HOY'
          ? `Esperando que se encuentren muy bien, les recordamos amablemente que hoy (${formatDateEs(due)}) vence la factura ${folioLabel}${projLabel} por un saldo de ${montoFmt}.`
          : stage === 'PREVENTIVO'
            ? `Esperando que se encuentren muy bien, les compartimos un breve recordatorio preventivo sobre la factura ${folioLabel}${projLabel} por ${montoFmt}, con fecha de vencimiento próxima el ${formatDateEs(due)}.`
            : `Esperando que se encuentren muy bien, les escribimos para confirmar estatus de programación de pago de la factura ${folioLabel}${projLabel} por ${montoFmt}.`,
      '',
      'Si el pago ya fue realizado, les agradeceremos compartirnos el comprobante respondiendo a este correo para aplicarlo de inmediato en nuestro sistema.',
      '',
      'Quedamos a sus órdenes para cualquier duda o aclaración.',
      '',
      'Saludos cordiales,',
      'Administración y Cobranza · Movida TCI',
    ].join('\n');

    const bodyText = await draftCollectionEmail(
      `Cliente: ${clienteLabel} (${fac.cliente.nombre})\nFactura/Folio: ${folioLabel}\nProyecto: ${fac.proyecto?.nombre || 'Servicios Movida TCI'}\nSaldo pendiente: ${montoFmt}\nFecha de vencimiento: ${formatDateEs(due)}\nEtapa: ${stage}${diasAtraso > 0 ? ` (${diasAtraso} días vencida)` : ''}\nConcepto: ${fac.descripcion || 'Servicios profesionales'}\nRedacta el correo de recordatorio de pago cordial y claro.`,
      fallbackBody
    );

    await prisma.agentApproval.create({
      data: {
        agent_key: 'cxc',
        tipo_accion: 'ENVIAR_CORREO_COBRANZA',
        titulo: `${stage === 'VENCIDA' ? 'Cobranza vencida' : 'Recordatorio CXC'}: ${clienteLabel}`,
        descripcion: `Folio ${folioLabel}${projLabel} · Vence: ${formatDateEs(due)}${diasAtraso > 0 ? ` · ${diasAtraso}d vencida` : ''}`,
        monto_label: montoFmt,
        destinatario: clientEmail,
        asunto: subject,
        contenido: bodyText,
        payload: {
          facturaId: fac.id,
          clienteId: fac.cliente.id,
          clienteNombre: clienteLabel,
          folio: folioLabel,
          saldo,
          moneda: currency,
          stage,
        },
        estado: 'PENDIENTE',
        dedup_key: dedupKey,
      },
    });
    aprobacionesCreadas++;
  }

  const resumen = `Escaneo Cobranza: ${facturas.length} factura(s) abierta(s), ${vencidas} vencida(s), ${preventivas} próximas a vencer.`;

  await Promise.all([
    prisma.agentConfig.upsert({
      where: { agent_key: 'cxc' },
      create: {
        agent_key: 'cxc',
        nombre: 'Agente Cobranza',
        rol: 'Cuentas por cobrar y recordatorios',
        ultima_ejecucion: now,
      },
      update: { ultima_ejecucion: now },
    }),
    prisma.agentActivityLog.create({
      data: {
        agent_key: 'cxc',
        tipo: aprobacionesCreadas > 0 ? 'warn' : 'ok',
        titulo: resumen,
        detalle: `Borradores creados en Sala de Socios: ${aprobacionesCreadas}. Omitidas por regla 5 días: ${omitidasGuardrail5Dias}. Sin correo de cliente: ${omitidasSinEmail}.`,
        referencia_tipo: 'FACTURA',
        ejecutado_por: triggeredBy,
      },
    }),
  ]);

  return {
    facturasAbiertas: facturas.length,
    vencidas,
    preventivas,
    aprobacionesCreadas,
    omitidasSinEmail,
    omitidasGuardrail5Dias,
    resumen,
  };
}

export async function runCobranzaCustomTask(instruction: string, userName: string): Promise<{ message: string }> {
  const facturas = await prisma.factura.findMany({
    where: { estatus: { in: ['PENDIENTE', 'PAGADA_PARCIALMENTE', 'VENCIDA'] } },
    include: {
      cliente: { select: { id: true, nombre: true, empresa: true, email: true } },
      proyecto: { select: { nombre: true, codigo: true } },
    },
    orderBy: { fecha_vencimiento: 'asc' },
    take: 25,
  });

  const lower = instruction.toLowerCase();
  const matched = facturas.find(
    (f) =>
      lower.includes(f.folio.toLowerCase()) ||
      (f.folio_fiscal && lower.includes(f.folio_fiscal.toLowerCase())) ||
      lower.includes((f.cliente.empresa || f.cliente.nombre).toLowerCase()) ||
      lower.includes(f.cliente.nombre.toLowerCase())
  );

  if (!matched) {
    const scan = await runCobranzaAgentScan({ triggeredBy: userName });
    return {
      message: `${scan.resumen} Se generaron ${scan.aprobacionesCreadas} borrador(es) de cobranza en Sala de Socios.`,
    };
  }

  const saldo = Math.max(0, Number((matched.monto_total - (matched.monto_pagado || 0)).toFixed(2)));
  const currency: 'USD' | 'MXN' = matched.es_usa ? 'USD' : 'MXN';
  const montoFmt = formatMoney(saldo, currency);
  const clienteLabel = matched.cliente.empresa || matched.cliente.nombre;
  const folioLabel = matched.folio_fiscal || matched.folio;

  const fallback = [
    `Estimado equipo de ${clienteLabel},`,
    '',
    `Les damos seguimiento respecto a la factura ${folioLabel} por un saldo pendiente de ${montoFmt} (vencimiento: ${formatDateEs(matched.fecha_vencimiento)}).`,
    '',
    'Agradeceremos nos confirmen fecha estimada de pago o nos compartan el comprobante si ya fue cubierto.',
    '',
    'Saludos cordiales,',
    'Administración y Cobranza · Movida TCI',
  ].join('\n');

  const bodyText = await draftCollectionEmail(
    `Solicitud de ${userName}: "${instruction}"\nCliente: ${clienteLabel}\nFactura: ${folioLabel}\nProyecto: ${matched.proyecto?.nombre || 'General'}\nSaldo pendiente: ${montoFmt}\nFecha vencimiento: ${formatDateEs(matched.fecha_vencimiento)}\nRedacta el correo corporativo solicitado.`,
    fallback
  );

  await prisma.agentApproval.create({
    data: {
      agent_key: 'cxc',
      tipo_accion: 'ENVIAR_CORREO_COBRANZA',
      titulo: `Cobranza solicitada: ${clienteLabel} (${folioLabel})`,
      descripcion: instruction,
      monto_label: montoFmt,
      destinatario: matched.cliente.email || 'sin-correo@cliente.com',
      asunto: `Seguimiento de factura ${folioLabel} — Movida TCI`,
      contenido: bodyText,
      payload: {
        facturaId: matched.id,
        clienteId: matched.cliente.id,
        clienteNombre: clienteLabel,
        folio: folioLabel,
        saldo,
        moneda: currency,
        stage: 'MANUAL',
      },
      estado: 'PENDIENTE',
    },
  });

  await prisma.agentActivityLog.create({
    data: {
      agent_key: 'cxc',
      tipo: 'info',
      titulo: `Borrador de cobranza listo para ${clienteLabel} (${folioLabel})`,
      detalle: `Monto: ${montoFmt}. Esperando aprobación en Sala de Socios.`,
      referencia_tipo: 'FACTURA',
      referencia_id: matched.id,
      ejecutado_por: userName,
    },
  });

  return {
    message: `Borrador de cobranza para ${clienteLabel} (${folioLabel} · ${montoFmt}) creado en Sala de Socios.`,
  };
}
