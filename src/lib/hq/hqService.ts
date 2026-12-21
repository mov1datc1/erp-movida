import 'server-only';

import { prisma } from '@/lib/prisma';
import { getGastosStore } from '@/lib/gastosAgent';
import { getLexLatinAgentRequests, getLatestLexLatinReportSnapshot } from '@/lib/lexLatinAgent';
import { sendAgentCorporateEmail } from '@/lib/email';
import { runPmAgentScan, runPmCustomTask } from '@/lib/hq/pmAgent';
import { runCobranzaAgentScan, runCobranzaCustomTask } from '@/lib/hq/cobranzaAgent';
import { syncFinancialImapInbox } from '@/lib/fiscal/imapFinanceSync';
import { processRecurringInvoices } from '@/lib/fiscal/recurringInvoices';
import { processRecurringPayables } from '@/lib/fiscal/recurringPayables';
import {
  generateMarketingContent,
  MarketingChannel,
  runComercialCustomTask,
  runComercialLeadsScan,
} from '@/lib/hq/comercialMarketingAgent';
import type {
  HQActivityItem,
  HQAgentKey,
  HQAgentMaturity,
  HQAgentState,
  HQAgentStatus,
  HQApprovalItem,
  HQOrderToCashItem,
  HQPartnerBadge,
  HQPermissions,
  HQQueueItem,
  HQRoomId,
  HQSnapshot,
} from '@/lib/hq/types';

function formatTimeMx(date: Date): string {
  return new Intl.DateTimeFormat('es-MX', {
    timeZone: 'America/Mexico_City',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date);
}

function getMexicoStartOfDay(): Date {
  const dateStr = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Mexico_City',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
  return new Date(`${dateStr}T00:00:00-06:00`);
}

interface AgentMeta {
  id: HQAgentKey;
  name: string;
  role: string;
  room: HQRoomId;
  color: string;
  home: { x: number; y: number };
  maturity: HQAgentMaturity;
  fase: string;
  erpHref: string;
  erpLabel: string;
  canRunScan: boolean;
  scanLabel?: string;
  tools: string[];
  guardrails: string[];
  note?: string;
}

const AGENT_META: AgentMeta[] = [
  {
    id: 'core',
    name: 'Movida Core',
    role: 'Orquestador central de agentes',
    room: 'nucleo',
    color: '#0070c0',
    home: { x: 1065, y: 440 },
    maturity: 'REAL',
    fase: 'Fase 1 · ACTIVO',
    erpHref: '/oficina-virtual',
    erpLabel: 'Centro Movida HQ',
    canRunScan: true,
    scanLabel: 'Ejecutar escaneo completo HQ',
    tools: ['Prisma / Supabase :6543', 'OpenAI GPT-4o-mini', 'SMTP SiteGround', 'Cron Orquestador', 'RBAC'],
    guardrails: [
      'Coordina escaneos sin ejecutar pagos ni correos externos sin aprobación',
      'Cada ejecución y aprobación queda registrada en bitácora auditable',
      'Solo usuarios con permiso "Movida HQ" acceden al centro de control',
    ],
  },
  {
    id: 'lexlatin',
    name: 'Soporte LexLatin',
    role: 'Mesa de ayuda · Jira + IMAP',
    room: 'operaciones',
    color: '#0ea5e9',
    home: { x: 760, y: 620 },
    maturity: 'REAL',
    fase: 'Fase 1 · EN PRODUCCIÓN',
    erpHref: '/soporte-lexlatin',
    erpLabel: 'Abrir Soporte LexLatin',
    canRunScan: false,
    tools: ['Jira REST API v3 (MDS)', 'IMAP / SMTP SiteGround', 'OpenAI Clasificador', 'Exportador PPT/XLSX'],
    guardrails: [
      'Actualizaciones de tickets en Jira requieren revisión y clic humano',
      'Excluye tickets cancelados de métricas productivas',
      'Clasificación manual siempre prevalece sobre la heurística automática',
    ],
    note: 'Conectado en producción a Jira MDS y buzón IMAP de seguimiento de equipo.',
  },
  {
    id: 'contable',
    name: 'Agente Finanzas WA',
    role: 'Buzón WhatsApp + Conciliación',
    room: 'finanzas',
    color: '#10b981',
    home: { x: 530, y: 205 },
    maturity: 'REAL',
    fase: 'Fase 1 · EN PRODUCCIÓN',
    erpHref: '/contable',
    erpLabel: 'Abrir Buzón Contable',
    canRunScan: true,
    scanLabel: 'Sincronizar Correo IMAP',
    tools: ['WhatsApp Cloud API (+52 33 2164 8232)', 'IMAP Finanzas & Suscripciones', 'GPT-4o-mini Vision', 'Paquete Contador XLSX'],
    guardrails: [
      'Nunca asienta pólizas finales sin confirmación de fecha y tipo de cambio',
      'Deduplicación estricta por waMessageId (Meta retries)',
      'Conserva monto original en USD como referencia de auditoría',
    ],
    note: 'Token permanente System User activo (no caduca). Recibe fotos, PDFs y mensajes al +52 33 2164 8232.',
  },
  {
    id: 'pm',
    name: 'Agente PM',
    role: 'Proyectos, sprints y recordatorios',
    room: 'operaciones',
    color: '#2563eb',
    home: { x: 530, y: 620 },
    maturity: 'REAL',
    fase: 'Fase 2 · EN PRODUCCIÓN',
    erpHref: '/proyectos',
    erpLabel: 'Abrir Proyectos',
    canRunScan: true,
    scanLabel: 'Escanear proyectos y tareas',
    tools: ['Proyectos & Sprints', 'Hitos', 'Tareas & Encargados', 'SMTP SiteGround', 'OpenAI'],
    guardrails: [
      'Nunca cierra ni elimina proyectos ni tareas automáticamente',
      'Envía borradores de seguimiento a Sala de Socios (o auto-envío configurable)',
      'Evita duplicar recordatorios al mismo encargado el mismo día',
    ],
    note: 'Vigila tareas vencidas, entregas en 48h, hitos atrasados y proyectos activos sin movimiento (>5 días).',
  },
  {
    id: 'cxc',
    name: 'Agente Cobranza',
    role: 'Recordatorios automáticos CXC',
    room: 'finanzas',
    color: '#ec4899',
    home: { x: 530, y: 365 },
    maturity: 'REAL',
    fase: 'Fase 3 · EN PRODUCCIÓN',
    erpHref: '/crm/facturacion',
    erpLabel: 'Abrir Facturación CXC',
    canRunScan: true,
    scanLabel: 'Escanear facturas por cobrar',
    tools: ['Facturas MX/USA', 'Saldos y Pagos Parciales', 'SMTP SiteGround', 'ActividadCRM', 'OpenAI'],
    guardrails: [
      'Todo correo externo a clientes pasa primero por aprobación en Sala de Socios',
      'Regla estricta: máximo 1 recordatorio cada 5 días por factura',
      'Registra cada envío automáticamente en el historial CRM del cliente',
    ],
    note: 'Detecta vencimientos preventivos (3 días), vencimiento hoy y cartera vencida.',
  },
  {
    id: 'crm',
    name: 'Comercial & Marketing',
    role: 'Leads CRM + Generador de contenido',
    room: 'comercial',
    color: '#f97316',
    home: { x: 155, y: 475 },
    maturity: 'REAL',
    fase: 'Fase 4 · EN PRODUCCIÓN',
    erpHref: '/crm/clientes',
    erpLabel: 'Abrir CRM / Leads',
    canRunScan: true,
    scanLabel: 'Escanear leads fríos',
    tools: ['Webhook Leads / Meta Ads', 'CRM Clientes y Oportunidades', 'Catálogo Servicios', 'OpenAI Copywriter'],
    guardrails: [
      'Correos a prospectos y piezas de contenido siempre requieren aprobación humana',
      'No inventa precios ni servicios fuera de Líneas de Productos activas',
      'Registra cada contacto comercial en ActividadCRM',
    ],
    note: 'Califica leads sin seguimiento (>24h) y genera borradores de LinkedIn, Meta Ads, Reels y Blog listos para aprobar.',
  },
  {
    id: 'cxp',
    name: 'Cuentas por Pagar',
    role: 'Suscripciones recurrentes y vencimientos a proveedores',
    room: 'finanzas',
    color: '#f59e0b',
    home: { x: 760, y: 205 },
    maturity: 'REAL',
    fase: 'En producción · Recurrentes + Vencimientos',
    erpHref: '/cuentas-por-pagar',
    erpLabel: 'Abrir Cuentas por Pagar',
    canRunScan: true,
    scanLabel: 'Generar CXP recurrentes',
    tools: ['Cuentas por Pagar Recurrentes', 'Detector SaaS / Suscripciones', 'Proveedores', 'Pagos Parciales'],
    guardrails: [
      'Programa automáticamente suscripciones y gastos fijos 5 días antes de su vencimiento',
      'Ningún pago bancario se ejecuta sin autorización explícita de socios',
    ],
    note: 'Genera automáticamente cuentas por pagar recurrentes (OpenAI, Claude, Hosting, Renta) y vigila vencimientos.',
  },
  {
    id: 'factura',
    name: 'Agente Facturación',
    role: 'CFDI 4.0 (Aspel IMAP + Facturapi)',
    room: 'finanzas',
    color: '#8b5cf6',
    home: { x: 760, y: 365 },
    maturity: 'REAL',
    fase: 'En producción · Aspel + Facturapi',
    erpHref: '/crm/facturacion',
    erpLabel: 'Abrir Facturación',
    canRunScan: true,
    scanLabel: 'Leer XML/PDF Aspel (IMAP)',
    tools: ['Parser XML CFDI 4.0', 'Supabase Storage PDF/XML', 'Facturapi CFDI 4.0', 'Despacho Dual a Clientes'],
    guardrails: [
      'Ningún CFDI se timbra ni envía sin confirmación humana en Sala de Socios',
      'Si el correo al cliente ya iba en Para:, archiva PDF/XML sin duplicar envío',
    ],
    note: 'Lee XML+PDF de Aspel en agente.soporte@movidatci.com, archiva en CXC y prepara timbrado Facturapi 2027.',
  },
  {
    id: 'asistente',
    name: 'Asistente Ejecutivo',
    role: 'Recordatorios y agenda directiva',
    room: 'direccion',
    color: '#e11d48',
    home: { x: 155, y: 760 },
    maturity: 'LECTURA',
    fase: 'Lectura Recordatorios',
    erpHref: '/recordatorios',
    erpLabel: 'Abrir Recordatorios',
    canRunScan: false,
    tools: ['Módulo Recordatorios', 'Cron Diario', 'Resend / SMTP'],
    guardrails: ['Solo consulta recordatorios del ERP y próximos vencimientos'],
  },
  {
    id: 'devops',
    name: 'Agente DevOps',
    role: 'Deploys · servidores · backups',
    room: 'operaciones',
    color: '#14b8a6',
    home: { x: 530, y: 790 },
    maturity: 'ROADMAP',
    fase: 'Fase futura',
    erpHref: '/configuracion',
    erpLabel: 'Abrir Configuración',
    canRunScan: false,
    tools: ['Vercel', 'Supabase', 'GitHub', 'VPS OVH (próximamente)'],
    guardrails: ['En roadmap: monitoreo de salud de servidores y respaldos automáticos'],
  },
];

const AGENT_NAME_MAP: Record<string, string> = Object.fromEntries(
  AGENT_META.map((m) => [m.id, m.name])
);

const PARTNER_COLORS = ['#00015c', '#0070c0', '#059669', '#7c3aed', '#db2777'];

export async function ensureDefaultAgentConfigs(): Promise<void> {
  const existing = await prisma.agentConfig.findMany({ select: { agent_key: true } });
  const existingSet = new Set(existing.map((e) => e.agent_key));
  const missing = AGENT_META.filter((m) => !existingSet.has(m.id));
  if (missing.length === 0) return;

  await Promise.all(
    missing.map((m) =>
      prisma.agentConfig
        .upsert({
          where: { agent_key: m.id },
          create: {
            agent_key: m.id,
            nombre: m.name,
            rol: m.role,
            habilitado: m.maturity !== 'ROADMAP',
            pausado: false,
            requiere_aprobacion: true,
          },
          update: {},
        })
        .catch(() => null)
    )
  );
}

export async function getMovidaHQSnapshot(params: {
  currentUser: { nombre: string; email: string; initials: string };
  permissions: HQPermissions;
}): Promise<HQSnapshot> {
  await ensureDefaultAgentConfigs();

  const todayStart = getMexicoStartOfDay();
  const weekAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);

  const [
    configs,
    logs,
    pendingApprovals,
    proyectosActivos,
    tareasAbiertas,
    facturasAbiertas,
    facturasRecientes,
    cxpAbiertas,
    leadsActivos,
    oportunidadesAbiertas,
    recordatoriosPendientes,
    admins,
    gastosStore,
    lexRequests,
    lexSnapshot,
  ] = await Promise.all([
    prisma.agentConfig.findMany(),
    prisma.agentActivityLog.findMany({
      orderBy: { createdAt: 'desc' },
      take: 80,
    }),
    prisma.agentApproval.findMany({
      where: { estado: 'PENDIENTE' },
      orderBy: { createdAt: 'desc' },
      take: 50,
    }),
    prisma.proyecto.findMany({
      where: { estado: { in: ['ACTIVO', 'PLANIFICACION'] } },
      select: { id: true, nombre: true, codigo: true, estado: true, updatedAt: true },
      orderBy: { updatedAt: 'desc' },
    }),
    prisma.tarea.findMany({
      where: { estatus: { in: ['PENDIENTE', 'EN_CURSO', 'ON_HOLD'] } },
      include: { proyecto: { select: { nombre: true, codigo: true } } },
      orderBy: { fecha_limite: 'asc' },
      take: 60,
    }),
    prisma.factura.findMany({
      where: { estatus: { in: ['PENDIENTE', 'PAGADA_PARCIALMENTE', 'VENCIDA'] } },
      include: {
        cliente: { select: { nombre: true, empresa: true } },
        proyecto: { select: { nombre: true, codigo: true } },
      },
      orderBy: { fecha_vencimiento: 'asc' },
    }),
    prisma.factura.findMany({
      include: {
        cliente: { select: { nombre: true, empresa: true } },
        proyecto: { select: { nombre: true, codigo: true } },
      },
      orderBy: { updatedAt: 'desc' },
      take: 6,
    }),
    prisma.cuentaPorPagar.findMany({
      where: { estatus: { in: ['PENDIENTE', 'PAGADA_PARCIALMENTE', 'VENCIDA'] } },
      include: { proveedor: { select: { nombre: true } } },
      orderBy: { fecha_vencimiento: 'asc' },
      take: 25,
    }),
    prisma.cliente.findMany({
      where: { estatus: 'LEAD' },
      select: { id: true, nombre: true, empresa: true, fuente: true, createdAt: true },
      orderBy: { createdAt: 'desc' },
      take: 30,
    }),
    prisma.oportunidad.findMany({
      where: { etapa: { in: ['PROSPECTO', 'CONTACTADO', 'NEGOCIACION'] } },
      select: { id: true, titulo: true, valor_estimado: true, etapa: true },
      orderBy: { updatedAt: 'desc' },
      take: 20,
    }),
    prisma.recordatorio.findMany({
      where: { estatus: 'PENDIENTE' },
      orderBy: { fecha_recordatorio: 'asc' },
      take: 15,
    }),
    prisma.profile.findMany({
      where: { rol: { in: ['SUPERADMIN', 'ADMIN'] } },
      select: { nombre: true, email: true },
      take: 5,
    }),
    getGastosStore().catch(() => ({ comprobantes: [], webhookConfig: undefined })),
    getLexLatinAgentRequests().catch(() => []),
    getLatestLexLatinReportSnapshot().catch(() => null),
  ]);

  const configMap = new Map(configs.map((c) => [c.agent_key, c]));

  // Calcular KPIs financieros reales
  let porCobrarMxn = 0;
  let porCobrarUsd = 0;
  for (const f of facturasAbiertas) {
    const saldo = Math.max(0, f.monto_total - (f.monto_pagado || 0));
    if (f.es_usa) porCobrarUsd += saldo;
    else porCobrarMxn += saldo;
  }

  const tareasVencidasList = tareasAbiertas.filter(
    (t) => t.fecha_limite && t.fecha_limite < todayStart
  );
  const waComprobantes = Array.isArray(gastosStore.comprobantes) ? gastosStore.comprobantes : [];
  const waPendientes = waComprobantes.filter((c) => c.estado === 'PENDIENTE');
  const waConciliados = waComprobantes.filter((c) => c.estado === 'CONCILIADO');

  const lexPendingApprovals = Array.isArray(lexRequests)
    ? lexRequests.filter(
        (r: any) =>
          r?.status === 'RESPUESTA_RECIBIDA' ||
          r?.status === 'PENDIENTE_APROBACION' ||
          r?.estado === 'RESPUESTA_RECIBIDA'
      )
    : [];

  // Mapear aprobaciones ejecutables de AgentApproval
  const executableApprovals: HQApprovalItem[] = pendingApprovals.map((ap) => ({
    id: ap.id,
    agentKey: ap.agent_key as HQAgentKey,
    tipoAccion: ap.tipo_accion,
    titulo: ap.titulo,
    descripcion: ap.descripcion || '',
    montoLabel: ap.monto_label || undefined,
    destinatario: ap.destinatario || undefined,
    asunto: ap.asunto || undefined,
    contenido: ap.contenido || undefined,
    estado: ap.estado,
    creadoEn: ap.createdAt.toISOString(),
    executable: true,
  }));

  // Sumar aprobaciones reales de módulos ya en producción (Buzón WA + Soporte LexLatin)
  const externalApprovals: HQApprovalItem[] = [];
  for (const comp of waPendientes.slice(0, 6)) {
    externalApprovals.push({
      id: `wa:${comp.id}`,
      agentKey: 'contable',
      tipoAccion: 'CONCILIAR_COMPROBANTE_WA',
      titulo: `Conciliar ${comp.folio} · ${comp.destinatario}`,
      descripcion: `${comp.medio_pago || 'Pago'} · Fecha ${comp.fecha}${comp.nota_whatsapp ? ` · "${comp.nota_whatsapp}"` : ''}`,
      montoLabel: `$${comp.monto.toLocaleString('en-US', { minimumFractionDigits: 2 })} ${comp.moneda}`,
      estado: 'PENDIENTE',
      creadoEn: comp.creadoEn || new Date().toISOString(),
      externalHref: '/contable',
      externalCta: 'Conciliar con fecha y TC en Contable →',
      executable: false,
    });
  }

  for (const req of lexPendingApprovals.slice(0, 4) as any[]) {
    externalApprovals.push({
      id: `lex:${req.id || req.folio || Math.random()}`,
      agentKey: 'lexlatin',
      tipoAccion: 'APLICAR_RESPUESTA_JIRA',
      titulo: `Respuesta lista para Jira · ${req.folio || 'LexLatin'}`,
      descripcion: `Recibida de ${req.recipient || req.destinatario || 'equipo'} — lista para validar y escribir en Jira.`,
      montoLabel: 'Jira MDS',
      estado: 'PENDIENTE',
      creadoEn: req.updatedAt || req.createdAt || new Date().toISOString(),
      externalHref: '/soporte-lexlatin',
      externalCta: 'Revisar y aplicar en Soporte LexLatin →',
      executable: false,
    });
  }

  const allApprovals: HQApprovalItem[] = [...executableApprovals, ...externalApprovals];

  // Actividad unificada real (AgentActivityLog + últimos recibos WA)
  const activityFromDb: HQActivityItem[] = logs.map((l) => ({
    id: l.id,
    agentKey: l.agent_key as HQAgentKey,
    agentName: AGENT_NAME_MAP[l.agent_key] || l.agent_key,
    tipo: (['ok', 'warn', 'info', 'error'].includes(l.tipo) ? l.tipo : 'info') as HQActivityItem['tipo'],
    titulo: l.titulo,
    detalle: l.detalle || undefined,
    hora: formatTimeMx(l.createdAt),
    createdAtIso: l.createdAt.toISOString(),
  }));

  const activityFromWa: HQActivityItem[] = waComprobantes.slice(0, 8).map((c) => {
    const dt = new Date(c.creadoEn || Date.now());
    return {
      id: `wa-log:${c.id}`,
      agentKey: 'contable',
      agentName: 'Agente Finanzas WA',
      tipo: c.estado === 'CONCILIADO' ? 'ok' : 'info',
      titulo:
        c.estado === 'CONCILIADO'
          ? `Concilió ${c.folio} (${c.destinatario} · $${c.monto.toLocaleString('en-US')} ${c.moneda})`
          : `Capturó por WhatsApp ${c.folio}: $${c.monto.toLocaleString('en-US')} ${c.moneda} (${c.destinatario})`,
      detalle: c.nota_whatsapp || c.resumen_ejecutivo,
      hora: formatTimeMx(dt),
      createdAtIso: dt.toISOString(),
    };
  });

  const mergedActivity = [...activityFromDb, ...activityFromWa].sort(
    (a, b) => new Date(b.createdAtIso).getTime() - new Date(a.createdAtIso).getTime()
  );

  // Construir estado real de cada uno de los 10 agentes
  const agents: HQAgentState[] = AGENT_META.map((meta) => {
    const cfg = configMap.get(meta.id);
    const agentApprovals = allApprovals.filter((a) => a.agentKey === meta.id);
    const agentLogs = mergedActivity.filter((l) => l.agentKey === meta.id).slice(0, 20);
    const accionesHoy = agentLogs.filter((l) => new Date(l.createdAtIso) >= todayStart).length;

    let status: HQAgentStatus = 'working';
    if (meta.maturity === 'ROADMAP') {
      status = 'roadmap';
    } else if (cfg?.pausado) {
      status = 'paused';
    } else if (agentApprovals.length > 0) {
      status = 'approval';
    } else if (meta.maturity === 'LECTURA') {
      status = 'config';
    } else {
      status = 'working';
    }

    // Cola y tarea actual 100% reales por agente
    let currentTask = 'Monitoreando operaciones en tiempo real';
    let currentRef = 'ERP Movida';
    let progress = 78;
    let queue: HQQueueItem[] = [];
    let metricaExtraLabel = 'Aprobaciones';
    let metricaExtraValor = String(agentApprovals.length);

    if (meta.id === 'core') {
      currentTask =
        allApprovals.length > 0
          ? `Coordinando ${allApprovals.length} acción(es) en Sala de Socios`
          : `Supervisando ${proyectosActivos.length} proyectos y ${facturasAbiertas.length} facturas`;
      currentRef = 'Movida HQ';
      progress = 92;
      metricaExtraLabel = 'Agentes reales';
      metricaExtraValor = '6 / 10';
      queue = [
        { id: 'c1', titulo: 'Vigilancia diaria de proyectos y tareas (Agente PM)', ref: '09:00 CDMX' },
        { id: 'c2', titulo: 'Escaneo cartera CXC y regla 5 días (Agente Cobranza)', ref: '09:00 CDMX' },
        { id: 'c3', titulo: 'Calificación de leads nuevos y fríos (Comercial)', ref: '09:00 CDMX' },
      ];
    } else if (meta.id === 'lexlatin') {
      const totalTickets = (lexSnapshot as any)?.metrics?.totalProductive ?? (lexSnapshot as any)?.tickets?.length ?? 0;
      currentTask =
        lexPendingApprovals.length > 0
          ? `${lexPendingApprovals.length} respuesta(s) IMAP listas para Jira`
          : `Vigilando cola Jira MDS (${totalTickets} tickets en último corte)`;
      currentRef = 'Jira MDS';
      progress = lexPendingApprovals.length > 0 ? 100 : 85;
      metricaExtraLabel = 'Solicitudes';
      metricaExtraValor = String(Array.isArray(lexRequests) ? lexRequests.length : 0);
      queue = (Array.isArray(lexRequests) ? lexRequests.slice(0, 5) : []).map((r: any, idx: number) => ({
        id: String(r.id || idx),
        titulo: `${r.folio || 'Solicitud'} · ${r.recipient || r.destinatario || 'Equipo'}`,
        ref: r.status || r.estado || 'ENVIADA',
      }));
    } else if (meta.id === 'contable') {
      currentTask =
        waPendientes.length > 0
          ? `${waPendientes.length} comprobante(s) WhatsApp esperando conciliación`
          : `Escuchando +52 33 2164 8232 (${waConciliados.length} conciliados)`;
      currentRef = 'WhatsApp +52';
      progress = waPendientes.length > 0 ? 100 : 90;
      metricaExtraLabel = 'Pend. WhatsApp';
      metricaExtraValor = String(waPendientes.length);
      queue = waPendientes.slice(0, 6).map((c) => ({
        id: c.id,
        titulo: `${c.folio} · ${c.destinatario} ($${c.monto.toLocaleString('en-US')} ${c.moneda})`,
        ref: c.fecha,
      }));
    } else if (meta.id === 'pm') {
      currentTask =
        agentApprovals.length > 0
          ? `${agentApprovals.length} seguimiento(s) PM listos para aprobar`
          : tareasVencidasList.length > 0
            ? `Detectó ${tareasVencidasList.length} tarea(s) vencida(s) en ${proyectosActivos.length} proyectos`
            : `Vigilando ${proyectosActivos.length} proyecto(s) activos al día`;
      currentRef = proyectosActivos[0]?.codigo || proyectosActivos[0]?.nombre || 'Proyectos';
      progress = agentApprovals.length > 0 ? 100 : tareasVencidasList.length > 0 ? 64 : 95;
      metricaExtraLabel = 'Tareas vencidas';
      metricaExtraValor = String(tareasVencidasList.length);
      queue = tareasVencidasList.slice(0, 6).map((t) => ({
        id: t.id,
        titulo: t.titulo,
        ref: t.proyecto?.codigo || t.proyecto?.nombre || 'General',
        prioridad: t.prioridad,
      }));
    } else if (meta.id === 'cxc') {
      const vencidasCount = facturasAbiertas.filter(
        (f) => f.fecha_vencimiento && f.fecha_vencimiento < todayStart
      ).length;
      currentTask =
        agentApprovals.length > 0
          ? `${agentApprovals.length} correo(s) de cobranza esperando tu OK`
          : `Monitoreando ${facturasAbiertas.length} factura(s) abiertas (${vencidasCount} vencidas)`;
      currentRef = facturasAbiertas[0]?.folio || 'CXC';
      progress = agentApprovals.length > 0 ? 100 : 75;
      metricaExtraLabel = 'Facturas abiertas';
      metricaExtraValor = String(facturasAbiertas.length);
      queue = facturasAbiertas.slice(0, 6).map((f) => ({
        id: f.id,
        titulo: `${f.folio} · ${f.cliente.empresa || f.cliente.nombre}`,
        ref: `$${Math.max(0, f.monto_total - f.monto_pagado).toLocaleString('en-US')} ${f.es_usa ? 'USD' : 'MXN'}`,
      }));
    } else if (meta.id === 'crm') {
      currentTask =
        agentApprovals.length > 0
          ? `${agentApprovals.length} borrador(es) de leads/contenido por aprobar`
          : `Atendiendo ${leadsActivos.length} leads y ${oportunidadesAbiertas.length} oportunidades`;
      currentRef = 'CRM + Mkt';
      progress = agentApprovals.length > 0 ? 100 : 80;
      metricaExtraLabel = 'Leads activos';
      metricaExtraValor = String(leadsActivos.length);
      queue = leadsActivos.slice(0, 6).map((l) => ({
        id: l.id,
        titulo: `${l.empresa || l.nombre}`,
        ref: l.fuente || 'Lead',
      }));
    } else if (meta.id === 'cxp') {
      currentTask = `Supervisando ${cxpAbiertas.length} cuenta(s) por pagar abiertas`;
      currentRef = cxpAbiertas[0]?.folio || 'CXP';
      progress = 60;
      metricaExtraLabel = 'CXP abiertas';
      metricaExtraValor = String(cxpAbiertas.length);
      queue = cxpAbiertas.slice(0, 5).map((c) => ({
        id: c.id,
        titulo: `${c.folio} · ${c.proveedor.nombre}`,
        ref: `$${Math.max(0, c.monto_total - c.monto_pagado).toLocaleString('en-US')}`,
      }));
    } else if (meta.id === 'factura') {
      const borradores = facturasAbiertas.filter((f) => f.estatus_cfdi === 'EN_BORRADOR').length;
      currentTask =
        borradores > 0
          ? `${borradores} prefactura(s) en borrador listas para revisión`
          : `${facturasRecientes.length} factura(s) recientes en seguimiento`;
      currentRef = facturasRecientes[0]?.folio || 'Facturación';
      progress = 70;
      metricaExtraLabel = 'En borrador';
      metricaExtraValor = String(borradores);
      queue = facturasRecientes.slice(0, 5).map((f) => ({
        id: f.id,
        titulo: `${f.folio} · ${f.cliente.empresa || f.cliente.nombre}`,
        ref: f.estatus,
      }));
    } else if (meta.id === 'asistente') {
      currentTask =
        recordatoriosPendientes.length > 0
          ? `${recordatoriosPendientes.length} recordatorio(s) programados en ERP`
          : 'Sin recordatorios pendientes hoy';
      currentRef = 'Agenda';
      progress = 65;
      metricaExtraLabel = 'Recordatorios';
      metricaExtraValor = String(recordatoriosPendientes.length);
      queue = recordatoriosPendientes.slice(0, 5).map((r) => ({
        id: r.id,
        titulo: r.descripcion.slice(0, 60),
        ref: new Intl.DateTimeFormat('es-MX', { day: '2-digit', month: 'short' }).format(r.fecha_recordatorio),
      }));
    } else {
      currentTask = 'Infraestructura lista · monitoreo automatizado en fase futura';
      currentRef = 'Roadmap';
      progress = 20;
      metricaExtraLabel = 'Estado';
      metricaExtraValor = 'Roadmap';
    }

    return {
      id: meta.id,
      name: meta.name,
      role: meta.role,
      room: meta.room,
      color: meta.color,
      home: meta.home,
      status,
      maturity: meta.maturity,
      fase: meta.fase,
      erpHref: meta.erpHref,
      erpLabel: meta.erpLabel,
      pausado: Boolean(cfg?.pausado),
      requiereAprobacion: cfg ? cfg.requiere_aprobacion : true,
      canRunScan: meta.canRunScan,
      scanLabel: meta.scanLabel,
      tools: meta.tools,
      guardrails: meta.guardrails,
      currentTask,
      currentRef,
      progress,
      lastRunAt: cfg?.ultima_ejecucion ? cfg.ultima_ejecucion.toISOString() : null,
      stats: {
        accionesHoy,
        pendientes: agentApprovals.length,
        totalHistorial: agentLogs.length,
        metricaExtraLabel,
        metricaExtraValor,
      },
      approvals: agentApprovals,
      queue,
      logs: agentLogs,
      note: meta.note,
    };
  });

  // Flujo Order-to-Cash real desde Facturas recientes
  const orderToCash: HQOrderToCashItem[] = facturasRecientes.map((f) => {
    let stepIndex = 1;
    let estatusLabel = 'Emitida';
    if (f.estatus === 'PAGADA') {
      stepIndex = 5;
      estatusLabel = 'Conciliado';
    } else if (f.estatus === 'PAGADA_PARCIALMENTE') {
      stepIndex = 4;
      estatusLabel = 'Pago parcial';
    } else if (f.estatus === 'VENCIDA') {
      stepIndex = 3;
      estatusLabel = 'En cobranza';
    } else if (f.estatus_cfdi === 'EN_BORRADOR') {
      stepIndex = 1;
      estatusLabel = 'Prefactura';
    } else {
      stepIndex = 2;
      estatusLabel = 'Enviada';
    }
    const curr = f.es_usa ? 'USD' : 'MXN';
    return {
      facturaId: f.id,
      folio: f.folio_fiscal || f.folio,
      proyectoLabel: f.proyecto?.codigo || f.proyecto?.nombre || f.cliente.empresa || f.cliente.nombre,
      clienteNombre: f.cliente.empresa || f.cliente.nombre,
      montoLabel: `$${f.monto_total.toLocaleString('en-US', { minimumFractionDigits: 2 })} ${curr}`,
      stepIndex,
      estatusLabel,
    };
  });

  const partners: HQPartnerBadge[] = admins.map((a, i) => {
    const initials =
      (a.nombre || a.email)
        .split(/\s+/)
        .filter(Boolean)
        .slice(0, 2)
        .map((s) => s[0].toUpperCase())
        .join('') || 'AD';
    return {
      initials,
      nombre: a.nombre || a.email,
      email: a.email,
      color: PARTNER_COLORS[i % PARTNER_COLORS.length],
    };
  });

  const accionesHoy = mergedActivity.filter((l) => new Date(l.createdAtIso) >= todayStart).length;
  const accionesSemana = mergedActivity.filter((l) => new Date(l.createdAtIso) >= weekAgo).length;

  return {
    generatedAt: new Date().toISOString(),
    currentUser: params.currentUser,
    permissions: params.permissions,
    kpis: {
      agentesActivos: agents.filter((a) => a.status === 'working' || a.status === 'approval').length,
      agentesReales: agents.filter((a) => a.maturity === 'REAL').length,
      totalAgentes: agents.length,
      accionesHoy,
      accionesSemana,
      porCobrarMxn,
      porCobrarUsd,
      proyectosActivos: proyectosActivos.length,
      aprobacionesPendientes: allApprovals.length,
      comprobantesWaPendientes: waPendientes.length,
      tareasVencidas: tareasVencidasList.length,
      leadsActivos: leadsActivos.length,
    },
    partners,
    agents,
    approvals: allApprovals,
    recentFeed: mergedActivity.slice(0, 12),
    orderToCash,
  };
}

export async function runAllActiveHQAgents(params?: {
  triggeredBy?: string;
  allowAutoSend?: boolean;
}): Promise<{ summary: string; pm: unknown; cobranza: unknown; comercial: unknown }> {
  const triggeredBy = params?.triggeredBy || 'Orquestador Movida Core';
  const configs = await prisma.agentConfig.findMany();
  const pausedKeys = new Set(configs.filter((c) => c.pausado).map((c) => c.agent_key));

  const [pm, cobranza, comercial, imapFin, recurrentes, cxpRecurrentes] = await Promise.all([
    pausedKeys.has('pm')
      ? Promise.resolve({ resumen: 'Agente PM pausado.' })
      : runPmAgentScan({ triggeredBy, allowAutoSend: params?.allowAutoSend }),
    pausedKeys.has('cxc')
      ? Promise.resolve({ resumen: 'Agente Cobranza pausado.' })
      : runCobranzaAgentScan({ triggeredBy }),
    pausedKeys.has('crm')
      ? Promise.resolve({ resumen: 'Agente Comercial pausado.' })
      : runComercialLeadsScan({ triggeredBy }),
    pausedKeys.has('contable') && pausedKeys.has('factura')
      ? Promise.resolve({ message: 'IMAP Financiero pausado.' })
      : syncFinancialImapInbox({ triggeredBy }),
    pausedKeys.has('factura')
      ? Promise.resolve({ message: 'Facturación recurrente pausada.' })
      : processRecurringInvoices({ triggeredBy }),
    pausedKeys.has('cxp')
      ? Promise.resolve({ message: 'CXP recurrentes pausadas.' })
      : processRecurringPayables({ triggeredBy, lookaheadDays: 5 }),
  ]);

  const now = new Date();
  const summary = 'Orquestación completada: PM, Cobranza, Comercial, IMAP, CXC y CXP Recurrentes actualizados.';

  await Promise.all([
    prisma.agentConfig.upsert({
      where: { agent_key: 'core' },
      create: {
        agent_key: 'core',
        nombre: 'Movida Core',
        rol: 'Orquestador central de agentes',
        ultima_ejecucion: now,
      },
      update: { ultima_ejecucion: now },
    }),
    prisma.agentActivityLog.create({
      data: {
        agent_key: 'core',
        tipo: 'ok',
        titulo: summary,
        detalle: [
          (pm as any).resumen,
          (cobranza as any).resumen,
          (comercial as any).resumen,
          (imapFin as any).message,
          (recurrentes as any).message,
          (cxpRecurrentes as any).message,
        ]
          .filter(Boolean)
          .join(' | '),
        ejecutado_por: triggeredBy,
      },
    }),
  ]);

  return { summary, pm, cobranza, comercial };
}

export async function resolveHQApproval(params: {
  approvalId: string;
  decision: 'APROBAR' | 'RECHAZAR';
  approverName: string;
  editedSubject?: string;
  editedContent?: string;
  editedRecipient?: string;
}): Promise<{ success: boolean; message: string }> {
  const approval = await prisma.agentApproval.findUnique({ where: { id: params.approvalId } });
  if (!approval) {
    return { success: false, message: 'Aprobación no encontrada.' };
  }
  if (approval.estado !== 'PENDIENTE') {
    return { success: false, message: `Esta solicitud ya fue procesada (${approval.estado}).` };
  }

  if (params.decision === 'RECHAZAR') {
    await Promise.all([
      prisma.agentApproval.update({
        where: { id: approval.id },
        data: {
          estado: 'RECHAZADA',
          resuelto_por: params.approverName,
          resuelto_en: new Date(),
          resultado: 'Rechazada por socio desde Movida HQ.',
        },
      }),
      prisma.agentActivityLog.create({
        data: {
          agent_key: approval.agent_key,
          tipo: 'warn',
          titulo: `Rechazado por ${params.approverName}: ${approval.titulo}`,
          ejecutado_por: params.approverName,
        },
      }),
    ]);
    return { success: true, message: `Solicitud rechazada: ${approval.titulo}` };
  }

  const finalSubject = params.editedSubject?.trim() || approval.asunto || approval.titulo;
  const finalContent = params.editedContent?.trim() || approval.contenido || '';
  const finalRecipient = params.editedRecipient?.trim() || approval.destinatario || '';
  const payload = (approval.payload as Record<string, any>) || {};

  // 1. Contenido Marketing -> aprobar y conservar texto final listo para publicar/copiar
  if (approval.tipo_accion === 'APROBAR_CONTENIDO_MARKETING') {
    await Promise.all([
      prisma.agentApproval.update({
        where: { id: approval.id },
        data: {
          estado: 'APROBADA',
          asunto: finalSubject,
          contenido: finalContent,
          resuelto_por: params.approverName,
          resuelto_en: new Date(),
          resultado: 'Contenido aprobado y listo para publicación.',
        },
      }),
      prisma.agentActivityLog.create({
        data: {
          agent_key: 'crm',
          tipo: 'ok',
          titulo: `Contenido aprobado por ${params.approverName}: ${finalSubject}`,
          detalle: `Canal: ${payload.channel || approval.monto_label || 'Marketing'}`,
          referencia_tipo: 'CONTENIDO',
          ejecutado_por: params.approverName,
        },
      }),
    ]);
    return { success: true, message: `Contenido "${finalSubject}" aprobado y registrado en bitácora.` };
  }

  // 2. Acciones de correo reales (Cobranza, PM, Lead)
  const badgeMap: Record<string, string> = {
    ENVIAR_CORREO_COBRANZA: 'Administración y Cobranza · Movida TCI',
    ENVIAR_RECORDATORIO_PM: 'Agente PM · Seguimiento Operativo',
    ENVIAR_CORREO_LEAD: 'Movida TCI · Equipo Comercial',
  };
  const fromNameMap: Record<string, string> = {
    ENVIAR_CORREO_COBRANZA: 'Cobranza Movida TCI',
    ENVIAR_RECORDATORIO_PM: 'Movida PM · ERP',
    ENVIAR_CORREO_LEAD: 'Movida TCI Comercial',
  };

  const mailRes = await sendAgentCorporateEmail({
    to: finalRecipient,
    subject: finalSubject,
    bodyText: finalContent,
    badge: badgeMap[approval.tipo_accion] || 'Movida TCI',
    headline: finalSubject,
    fromName: fromNameMap[approval.tipo_accion] || 'Movida TCI',
    ctaLabel: approval.tipo_accion === 'ENVIAR_RECORDATORIO_PM' ? 'Abrir Movida ERP' : undefined,
    ctaUrl: approval.tipo_accion === 'ENVIAR_RECORDATORIO_PM' ? payload.ctaUrl || 'https://erp-movida.vercel.app/tareas' : undefined,
  });

  if (!mailRes.success) {
    await prisma.agentActivityLog.create({
      data: {
        agent_key: approval.agent_key,
        tipo: 'error',
        titulo: `Error SMTP al ejecutar "${approval.titulo}"`,
        detalle: mailRes.error || 'Error desconocido al enviar correo.',
        ejecutado_por: params.approverName,
      },
    });
    return {
      success: false,
      message: `No se pudo enviar el correo: ${mailRes.error || 'verifica SMTP en Configuración → Correo.'}`,
    };
  }

  // Registrar en CRM si aplica (Cobranza o Lead)
  if (
    typeof payload.clienteId === 'string' &&
    (approval.tipo_accion === 'ENVIAR_CORREO_COBRANZA' || approval.tipo_accion === 'ENVIAR_CORREO_LEAD')
  ) {
    await prisma.actividadCRM
      .create({
        data: {
          cliente_id: payload.clienteId,
          tipo: 'CORREO',
          titulo: `[Movida HQ] ${finalSubject}`,
          descripcion: finalContent,
          metadata: {
            agentKey: approval.agent_key,
            messageId: mailRes.messageId,
            to: finalRecipient,
            approvedBy: params.approverName,
          },
        },
      })
      .catch(() => null);
  }

  await Promise.all([
    prisma.agentApproval.update({
      where: { id: approval.id },
      data: {
        estado: 'EJECUTADA',
        destinatario: finalRecipient,
        asunto: finalSubject,
        contenido: finalContent,
        resuelto_por: params.approverName,
        resuelto_en: new Date(),
        resultado: `Correo enviado a ${finalRecipient} (Message-ID: ${mailRes.messageId || 'OK'})`,
      },
    }),
    prisma.agentActivityLog.create({
      data: {
        agent_key: approval.agent_key,
        tipo: 'ok',
        titulo: `Ejecutado (${params.approverName}): ${approval.titulo}`,
        detalle: `Enviado a ${finalRecipient} · Message-ID: ${mailRes.messageId || 'OK'}`,
        referencia_tipo: approval.tipo_accion === 'ENVIAR_CORREO_COBRANZA' ? 'FACTURA' : 'PROYECTO',
        ejecutado_por: params.approverName,
      },
    }),
  ]);

  return {
    success: true,
    message: `Aprobado y enviado correctamente a ${finalRecipient}.`,
  };
}

export async function assignCustomTaskToAgent(params: {
  agentKey: HQAgentKey;
  instruction: string;
  userName: string;
}): Promise<{ success: boolean; message: string }> {
  const clean = params.instruction.trim();
  if (!clean) return { success: false, message: 'Escribe una instrucción primero.' };

  if (params.agentKey === 'pm') {
    const res = await runPmCustomTask(clean, params.userName);
    return { success: true, message: res.message };
  }
  if (params.agentKey === 'cxc') {
    const res = await runCobranzaCustomTask(clean, params.userName);
    return { success: true, message: res.message };
  }
  if (params.agentKey === 'crm') {
    const res = await runComercialCustomTask(clean, params.userName);
    return { success: true, message: res.message };
  }
  if (params.agentKey === 'core') {
    const res = await runAllActiveHQAgents({ triggeredBy: params.userName });
    return { success: true, message: res.summary };
  }

  // Otros agentes (registro auditable en bitácora)
  await prisma.agentActivityLog.create({
    data: {
      agent_key: params.agentKey,
      tipo: 'info',
      titulo: `Instrucción registrada por ${params.userName}: ${clean.slice(0, 90)}`,
      detalle: clean,
      ejecutado_por: params.userName,
    },
  });

  return {
    success: true,
    message: `Instrucción registrada en la bitácora de ${AGENT_NAME_MAP[params.agentKey] || params.agentKey}.`,
  };
}

export async function runSingleAgentScan(params: {
  agentKey: HQAgentKey;
  triggeredBy: string;
}): Promise<{ success: boolean; message: string }> {
  if (params.agentKey === 'core') {
    const res = await runAllActiveHQAgents({ triggeredBy: params.triggeredBy });
    return { success: true, message: res.summary };
  }
  if (params.agentKey === 'pm') {
    const res = await runPmAgentScan({ triggeredBy: params.triggeredBy });
    return { success: true, message: `${res.resumen} (${res.aprobacionesCreadas} seguimiento(s) en Sala de Socios).` };
  }
  if (params.agentKey === 'cxc') {
    const res = await runCobranzaAgentScan({ triggeredBy: params.triggeredBy });
    return { success: true, message: `${res.resumen} (${res.aprobacionesCreadas} borrador(es) en Sala de Socios).` };
  }
  if (params.agentKey === 'crm') {
    const res = await runComercialLeadsScan({ triggeredBy: params.triggeredBy });
    return { success: true, message: `${res.resumen} (${res.aprobacionesCreadas} borrador(es) en Sala de Socios).` };
  }
  if (params.agentKey === 'contable') {
    const res = await syncFinancialImapInbox({ triggeredBy: params.triggeredBy });
    return { success: res.success, message: res.message };
  }
  if (params.agentKey === 'cxp') {
    const res = await processRecurringPayables({ triggeredBy: params.triggeredBy, lookaheadDays: 5 });
    return { success: true, message: res.message };
  }
  if (params.agentKey === 'factura') {
    const [imap, rec] = await Promise.all([
      syncFinancialImapInbox({ triggeredBy: params.triggeredBy }),
      processRecurringInvoices({ triggeredBy: params.triggeredBy }),
    ]);
    return { success: imap.success, message: `${imap.message} | ${rec.message}` };
  }
  return { success: false, message: 'Este agente opera por webhook/módulo dedicado o está en modo lectura.' };
}

export async function triggerMarketingGeneration(params: {
  topic?: string;
  channel: MarketingChannel;
  userName: string;
}): Promise<{ success: boolean; message: string }> {
  const res = await generateMarketingContent({
    topic: params.topic,
    channel: params.channel,
    triggeredBy: params.userName,
  });
  return { success: true, message: res.message };
}

export async function toggleAgentConfigFlags(params: {
  agentKey: HQAgentKey;
  pausado?: boolean;
  requiereAprobacion?: boolean;
  userName: string;
}): Promise<{ success: boolean; message: string }> {
  await ensureDefaultAgentConfigs();
  const data: Record<string, boolean> = {};
  if (typeof params.pausado === 'boolean') data.pausado = params.pausado;
  if (typeof params.requiereAprobacion === 'boolean') data.requiere_aprobacion = params.requiereAprobacion;

  await prisma.agentConfig.update({
    where: { agent_key: params.agentKey },
    data,
  });

  const actionDesc =
    typeof params.pausado === 'boolean'
      ? params.pausado
        ? 'pausado'
        : 'reanudado'
      : params.requiereAprobacion
        ? 'cambiado a aprobación obligatoria'
        : 'cambiado a modo automático interno';

  await prisma.agentActivityLog.create({
    data: {
      agent_key: params.agentKey,
      tipo: 'info',
      titulo: `${AGENT_NAME_MAP[params.agentKey]} ${actionDesc} por ${params.userName}`,
      ejecutado_por: params.userName,
    },
  });

  return { success: true, message: `${AGENT_NAME_MAP[params.agentKey]} ${actionDesc}.` };
}
