import 'server-only';

import { prisma } from '@/lib/prisma';
import { getOpenAIClient } from '@/lib/openaiClient';
import { sendAgentCorporateEmail } from '@/lib/email';

function getMexicoDateStr(date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Mexico_City',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(date);
}

function formatDateEs(d?: Date | null): string {
  if (!d) return 'Sin fecha límite';
  return new Intl.DateTimeFormat('es-MX', {
    timeZone: 'America/Mexico_City',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  }).format(d);
}

async function polishEmailWithAI(promptContext: string, fallbackBody: string): Promise<string> {
  try {
    const { client } = await getOpenAIClient();
    const res = await client.chat.completions.create({
      model: 'gpt-4o-mini',
      temperature: 0.3,
      max_tokens: 450,
      messages: [
        {
          role: 'system',
          content:
            'Eres el Agente Project Manager (PM) de Movida TCI. Redacta correos internos claros, ejecutivos, amables y orientados a acción en español (México). Devuelve únicamente el cuerpo del correo en texto plano bien estructurado (sin asunto, sin bloques markdown).',
        },
        { role: 'user', content: promptContext },
      ],
    });
    const text = res.choices[0]?.message?.content?.trim();
    return text && text.length > 30 ? text : fallbackBody;
  } catch {
    return fallbackBody;
  }
}

export interface PmScanResult {
  tareasVencidas: number;
  tareasPorVencer48h: number;
  hitosAtrasados: number;
  proyectosEstancados: number;
  aprobacionesCreadas: number;
  correosEnviadosAuto: number;
  resumen: string;
}

export async function runPmAgentScan(params?: {
  triggeredBy?: string;
  allowAutoSend?: boolean;
}): Promise<PmScanResult> {
  const triggeredBy = params?.triggeredBy || 'Agente PM';
  const todayStr = getMexicoDateStr();
  const now = new Date();
  const todayStart = new Date(`${todayStr}T00:00:00-06:00`);
  const in48h = new Date(now.getTime() + 48 * 60 * 60 * 1000);
  const fiveDaysAgo = new Date(now.getTime() - 5 * 24 * 60 * 60 * 1000);

  const [config, proyectos, tareasAbiertas, hitosPendientes, admins] = await Promise.all([
    prisma.agentConfig.findUnique({ where: { agent_key: 'pm' } }),
    prisma.proyecto.findMany({
      where: { estado: { in: ['ACTIVO', 'PLANIFICACION'] } },
      include: {
        cliente: { select: { nombre: true, empresa: true } },
        sprints: { orderBy: { numero: 'desc' }, take: 2 },
        tareas: {
          where: { estatus: { in: ['PENDIENTE', 'EN_CURSO', 'ON_HOLD'] } },
          select: { id: true, titulo: true, updatedAt: true, fecha_limite: true, estatus: true },
        },
      },
    }),
    prisma.tarea.findMany({
      where: {
        estatus: { in: ['PENDIENTE', 'EN_CURSO', 'ON_HOLD'] },
        fecha_limite: { lte: in48h },
      },
      include: {
        proyecto: { select: { id: true, nombre: true, codigo: true } },
        cliente: { select: { nombre: true } },
        encargados: { select: { id: true, nombre: true, email: true } },
        asignado_a: { select: { id: true, nombre: true, email: true } },
      },
      orderBy: { fecha_limite: 'asc' },
    }),
    prisma.hitoProyecto.findMany({
      where: {
        estatus: { in: ['PENDIENTE', 'EN_CURSO'] },
        fecha_limite: { lt: todayStart },
      },
      include: {
        proyecto: { select: { nombre: true, codigo: true } },
        responsable: { select: { nombre: true, email: true } },
      },
      orderBy: { fecha_limite: 'asc' },
    }),
    prisma.profile.findMany({
      where: { rol: { in: ['SUPERADMIN', 'ADMIN'] } },
      select: { nombre: true, email: true },
    }),
  ]);

  const requiereAprobacion = config ? config.requiere_aprobacion : true;
  const tareasVencidas = tareasAbiertas.filter((t) => t.fecha_limite && t.fecha_limite < todayStart);
  const tareasPorVencer = tareasAbiertas.filter(
    (t) => t.fecha_limite && t.fecha_limite >= todayStart && t.fecha_limite <= in48h
  );
  const proyectosEstancados = proyectos.filter((p) => {
    if (p.estado !== 'ACTIVO') return false;
    const latestTaskUpdate = p.tareas.reduce<Date | null>((acc, t) => {
      if (!acc || t.updatedAt > acc) return t.updatedAt;
      return acc;
    }, null);
    const lastActivity = latestTaskUpdate || p.updatedAt;
    return lastActivity < fiveDaysAgo;
  });

  // Agrupar tareas vencidas / próximas por responsable con correo
  type Bucket = {
    nombre: string;
    email: string;
    vencidas: typeof tareasVencidas;
    proximas: typeof tareasPorVencer;
  };
  const byRecipient = new Map<string, Bucket>();

  const addToBucket = (
    email: string,
    nombre: string,
    tarea: (typeof tareasAbiertas)[number],
    isOverdue: boolean
  ) => {
    const key = email.trim().toLowerCase();
    if (!key.includes('@')) return;
    if (!byRecipient.has(key)) {
      byRecipient.set(key, { nombre, email: key, vencidas: [], proximas: [] });
    }
    const b = byRecipient.get(key)!;
    if (isOverdue) {
      if (!b.vencidas.some((x) => x.id === tarea.id)) b.vencidas.push(tarea);
    } else {
      if (!b.proximas.some((x) => x.id === tarea.id)) b.proximas.push(tarea);
    }
  };

  for (const t of tareasAbiertas) {
    const isOverdue = Boolean(t.fecha_limite && t.fecha_limite < todayStart);
    let assigned = false;
    for (const enc of t.encargados) {
      if (enc.email) {
        addToBucket(enc.email, enc.nombre, t, isOverdue);
        assigned = true;
      }
    }
    if (!assigned && t.asignado_a?.email) {
      addToBucket(t.asignado_a.email, t.asignado_a.nombre || 'Equipo Movida', t, isOverdue);
    }
  }

  let aprobacionesCreadas = 0;
  let correosEnviadosAuto = 0;

  for (const bucket of byRecipient.values()) {
    const totalCount = bucket.vencidas.length + bucket.proximas.length;
    if (totalCount === 0) continue;

    const dedupKey = `pm:rem:${bucket.email}:${todayStr}`;
    const existing = await prisma.agentApproval.findUnique({ where: { dedup_key: dedupKey } });
    if (existing) continue;

    const linesVencidas = bucket.vencidas.map(
      (t) =>
        `• [VENCIDA] ${t.titulo} (${t.proyecto?.nombre || t.cliente?.nombre || 'General'}) — Fecha límite: ${formatDateEs(t.fecha_limite)} · Estatus: ${t.estatus}`
    );
    const linesProximas = bucket.proximas.map(
      (t) =>
        `• [PRÓXIMA 48h] ${t.titulo} (${t.proyecto?.nombre || t.cliente?.nombre || 'General'}) — Fecha límite: ${formatDateEs(t.fecha_limite)} · Estatus: ${t.estatus}`
    );

    const subject = `Seguimiento de proyectos: ${bucket.vencidas.length > 0 ? `${bucket.vencidas.length} tarea(s) vencida(s)` : `${bucket.proximas.length} entrega(s) en 48h`} — Movida ERP`;
    const fallbackBody = [
      `Hola ${bucket.nombre},`,
      '',
      `Te comparto el seguimiento automático de tus tareas activas en Movida ERP al ${todayStr} para que no se nos escape ningún entregable:`,
      '',
      ...linesVencidas,
      ...linesProximas,
      '',
      'Por favor actualiza el estatus en el ERP o responde este correo si existe algún bloqueo o cambio de fecha.',
      '',
      'Saludos,',
      'Agente PM · Movida TCI',
    ].join('\n');

    const bodyText = await polishEmailWithAI(
      `Destinatario: ${bucket.nombre} (${bucket.email})\nFecha hoy: ${todayStr}\nTareas vencidas:\n${linesVencidas.join('\n') || 'Ninguna'}\nTareas por vencer en 48h:\n${linesProximas.join('\n') || 'Ninguna'}\nRedacta un seguimiento breve, claro y cordial solicitando actualización de estatus o bloqueos.`,
      fallbackBody
    );

    const shouldAutoSend = Boolean(params?.allowAutoSend && !requiereAprobacion);
    if (shouldAutoSend) {
      const mailRes = await sendAgentCorporateEmail({
        to: bucket.email,
        subject,
        bodyText,
        badge: 'Agente PM · Seguimiento',
        headline: 'Seguimiento de Tareas y Entregables',
        fromName: 'Movida PM · ERP',
        ctaLabel: 'Abrir Tareas en Movida ERP',
        ctaUrl: 'https://erp-movida.vercel.app/tareas',
      });
      if (mailRes.success) correosEnviadosAuto++;
      await prisma.agentActivityLog.create({
        data: {
          agent_key: 'pm',
          tipo: mailRes.success ? 'ok' : 'error',
          titulo: mailRes.success
            ? `Recordatorio PM enviado automáticamente a ${bucket.nombre}`
            : `Error enviando recordatorio PM a ${bucket.nombre}`,
          detalle: mailRes.success ? `${totalCount} tarea(s) incluidas.` : mailRes.error,
          referencia_tipo: 'TAREA',
          ejecutado_por: triggeredBy,
        },
      });
    } else {
      await prisma.agentApproval.create({
        data: {
          agent_key: 'pm',
          tipo_accion: 'ENVIAR_RECORDATORIO_PM',
          titulo: `Seguimiento PM a ${bucket.nombre}`,
          descripcion: `${bucket.vencidas.length} vencida(s) y ${bucket.proximas.length} próxima(s) en 48h.`,
          monto_label: `${totalCount} tarea(s)`,
          destinatario: bucket.email,
          asunto: subject,
          contenido: bodyText,
          payload: {
            recipientName: bucket.nombre,
            tareaIds: [...bucket.vencidas, ...bucket.proximas].map((t) => t.id),
            ctaUrl: 'https://erp-movida.vercel.app/tareas',
          },
          estado: 'PENDIENTE',
          dedup_key: dedupKey,
        },
      });
      aprobacionesCreadas++;
    }
  }

  // Resumen ejecutivo para socios si hay hitos atrasados o proyectos estancados (o tareas sin email asignado)
  const adminEmails = admins.map((a) => a.email).filter(Boolean);
  if (
    adminEmails.length > 0 &&
    (hitosPendientes.length > 0 || proyectosEstancados.length > 0 || tareasVencidas.length > 0)
  ) {
    const digestDedup = `pm:digest:${todayStr}`;
    const existingDigest = await prisma.agentApproval.findUnique({ where: { dedup_key: digestDedup } });
    if (!existingDigest) {
      const digestLines = [
        `Resumen ejecutivo de salud de proyectos (${todayStr}):`,
        '',
        `• Proyectos activos vigilados: ${proyectos.length}`,
        `• Tareas vencidas totales: ${tareasVencidas.length}`,
        `• Entregas en próximas 48 horas: ${tareasPorVencer.length}`,
        `• Hitos atrasados: ${hitosPendientes.length}`,
        `• Proyectos activos sin movimiento (>5 días): ${proyectosEstancados.length}`,
      ];
      if (proyectosEstancados.length > 0) {
        digestLines.push(
          '',
          'Proyectos sin movimiento reciente:',
          ...proyectosEstancados.slice(0, 6).map((p) => `  - ${p.codigo || 'PROY'} · ${p.nombre} (${p.cliente?.nombre || 'Interno'})`)
        );
      }
      if (hitosPendientes.length > 0) {
        digestLines.push(
          '',
          'Hitos atrasados:',
          ...hitosPendientes.slice(0, 6).map((h) => `  - ${h.titulo} (${h.proyecto.nombre}) — venció ${formatDateEs(h.fecha_limite)}`)
        );
      }
      digestLines.push('', 'Puedes revisar y disparar recordatorios al equipo desde Movida HQ.');

      await prisma.agentApproval.create({
        data: {
          agent_key: 'pm',
          tipo_accion: 'ENVIAR_RECORDATORIO_PM',
          titulo: `Resumen diario de proyectos para socios (${todayStr})`,
          descripcion: `${tareasVencidas.length} tareas vencidas · ${hitosPendientes.length} hitos atrasados · ${proyectosEstancados.length} proyectos sin movimiento`,
          monto_label: `${proyectos.length} proyectos`,
          destinatario: adminEmails.join(', '),
          asunto: `Reporte Diario Agente PM — ${todayStr} (${tareasVencidas.length} vencidas)`,
          contenido: digestLines.join('\n'),
          payload: {
            isExecutiveDigest: true,
            ctaUrl: 'https://erp-movida.vercel.app/proyectos',
          },
          estado: 'PENDIENTE',
          dedup_key: digestDedup,
        },
      });
      aprobacionesCreadas++;
    }
  }

  const resumen = `Escaneo PM completado: ${tareasVencidas.length} tareas vencidas, ${tareasPorVencer.length} próximas 48h, ${hitosPendientes.length} hitos atrasados y ${proyectosEstancados.length} proyectos sin movimiento.`;

  await Promise.all([
    prisma.agentConfig.upsert({
      where: { agent_key: 'pm' },
      create: {
        agent_key: 'pm',
        nombre: 'Agente PM',
        rol: 'Proyectos, sprints y recordatorios',
        ultima_ejecucion: now,
      },
      update: { ultima_ejecucion: now },
    }),
    prisma.agentActivityLog.create({
      data: {
        agent_key: 'pm',
        tipo: tareasVencidas.length > 0 || hitosPendientes.length > 0 ? 'warn' : 'ok',
        titulo: resumen,
        detalle:
          aprobacionesCreadas > 0
            ? `Se prepararon ${aprobacionesCreadas} seguimiento(s) en Sala de Socios.`
            : correosEnviadosAuto > 0
              ? `Se enviaron ${correosEnviadosAuto} recordatorio(s) automáticos.`
              : 'Sin nuevos seguimientos pendientes hoy.',
        referencia_tipo: 'PROYECTO',
        ejecutado_por: triggeredBy,
      },
    }),
  ]);

  return {
    tareasVencidas: tareasVencidas.length,
    tareasPorVencer48h: tareasPorVencer.length,
    hitosAtrasados: hitosPendientes.length,
    proyectosEstancados: proyectosEstancados.length,
    aprobacionesCreadas,
    correosEnviadosAuto,
    resumen,
  };
}

export async function runPmCustomTask(instruction: string, userName: string): Promise<{ message: string }> {
  const [proyectos, encargados, admins] = await Promise.all([
    prisma.proyecto.findMany({
      where: { estado: { in: ['ACTIVO', 'PLANIFICACION', 'PAUSADO'] } },
      include: {
        cliente: { select: { nombre: true } },
        tareas: {
          where: { estatus: { in: ['PENDIENTE', 'EN_CURSO', 'ON_HOLD'] } },
          include: { encargados: { select: { nombre: true, email: true } } },
          take: 25,
        },
        hitos: { where: { estatus: { not: 'COMPLETADO' } }, take: 10 },
      },
      take: 20,
    }),
    prisma.encargado.findMany({ select: { nombre: true, email: true } }),
    prisma.profile.findMany({ where: { rol: { in: ['SUPERADMIN', 'ADMIN'] } }, select: { email: true, nombre: true } }),
  ]);

  const lower = instruction.toLowerCase();
  const matchedEnc = encargados.find(
    (e) => e.email && lower.includes(e.nombre.toLowerCase().split(' ')[0])
  );
  const matchedProj = proyectos.find(
    (p) =>
      lower.includes(p.nombre.toLowerCase()) ||
      (p.codigo && lower.includes(p.codigo.toLowerCase()))
  );

  const contextLines = (matchedProj ? [matchedProj] : proyectos.slice(0, 6)).map((p) => {
    const taskList = p.tareas
      .slice(0, 8)
      .map(
        (t) =>
          `  - ${t.titulo} [${t.estatus}] (límite: ${formatDateEs(t.fecha_limite)}, resp: ${t.encargados.map((e) => e.nombre).join(', ') || 'Sin asignar'})`
      )
      .join('\n');
    return `Proyecto ${p.codigo || ''} ${p.nombre} (${p.cliente?.nombre || 'Interno'}) — ${p.tareas.length} tareas abiertas:\n${taskList || '  - Sin tareas abiertas'}`;
  });

  const targetEmail =
    matchedEnc?.email ||
    matchedProj?.tareas.flatMap((t) => t.encargados).find((e) => e.email)?.email ||
    admins[0]?.email ||
    'info@movidatci.com';

  const fallbackDraft = [
    `Hola${matchedEnc ? ` ${matchedEnc.nombre}` : ''},`,
    '',
    `Seguimiento solicitado por ${userName}: "${instruction}"`,
    '',
    ...contextLines,
    '',
    'Quedamos atentos a tu actualización en Movida ERP.',
  ].join('\n');

  const draft = await polishEmailWithAI(
    `Instrucción de ${userName}: "${instruction}"\n\nDatos reales del ERP:\n${contextLines.join('\n\n')}\n\nRedacta el correo o reporte de seguimiento exacto que solicitó ${userName} usando únicamente los datos reales listados.`,
    fallbackDraft
  );

  const subject = matchedProj
    ? `Seguimiento PM · ${matchedProj.nombre}`
    : `Seguimiento de Proyectos · Movida ERP`;

  await prisma.agentApproval.create({
    data: {
      agent_key: 'pm',
      tipo_accion: 'ENVIAR_RECORDATORIO_PM',
      titulo: matchedProj ? `Seguimiento PM: ${matchedProj.nombre}` : `Solicitud PM de ${userName}`,
      descripcion: instruction,
      monto_label: matchedProj ? `${matchedProj.tareas.length} tareas` : 'Seguimiento',
      destinatario: targetEmail,
      asunto: subject,
      contenido: draft,
      payload: {
        proyectoId: matchedProj?.id,
        ctaUrl: matchedProj
          ? `https://erp-movida.vercel.app/proyectos/${matchedProj.id}`
          : 'https://erp-movida.vercel.app/proyectos',
      },
      estado: 'PENDIENTE',
    },
  });

  await prisma.agentActivityLog.create({
    data: {
      agent_key: 'pm',
      tipo: 'info',
      titulo: `Borrador de seguimiento preparado para "${instruction.slice(0, 60)}"`,
      detalle: `Destinatario sugerido: ${targetEmail}. Listo para aprobar en Sala de Socios.`,
      referencia_tipo: 'PROYECTO',
      referencia_id: matchedProj?.id,
      ejecutado_por: userName,
    },
  });

  return {
    message: `Agente PM preparó el seguimiento dirigido a ${targetEmail}. Revísalo y apruébalo en Sala de Socios.`,
  };
}
