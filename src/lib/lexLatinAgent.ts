import 'server-only';

import { randomBytes, randomUUID } from 'node:crypto';
import nodemailer from 'nodemailer';
import { ImapFlow } from 'imapflow';
import { simpleParser } from 'mailparser';
import { prisma } from '@/lib/prisma';
import { decryptSecret } from '@/lib/secretEncryption';
import {
  enrichReportWithSubtasks,
  getStoredJiraLexLatinConfig,
  refreshLexLatinReportIssues,
  updateJiraIssueFromFollowUp,
} from '@/lib/jiraClient';
import { getOpenAIClient } from '@/lib/openaiClient';
import {
  calculateStrategicBreakdown,
  isValidLexLatinAreaType,
  isValidStrategicAgreementType,
  STRATEGIC_TYPE_LABELS,
  type LexLatinAreaType,
  type StrategicAgreementType,
  type TicketClassificationOverride,
  type TicketClassificationOverrideMap,
} from './lexLatinClassification';
import type { LexLatinReportData } from '@/types/jiraLexLatin';
import type {
  LexLatinAgentRequestView,
  LexLatinFollowUpTicketItem,
  LexLatinJiraUpdateResult,
  LexLatinParsedTicketReply,
  LexLatinTeamMember,
  PollLexLatinRepliesResult,
  SendLexLatinFollowUpInput,
} from '@/types/lexLatinAgent';

const PROVIDER = 'LEX_LATIN_AGENT_REQUESTS';
const REPORT_CACHE_PROVIDER = 'LEX_LATIN_REPORT_CACHE';
const TICKET_OVERRIDES_PROVIDER = 'LEX_LATIN_TICKET_OVERRIDES';
const MAX_REQUESTS = 100;

type StoredEmailAccount = {
  id: string;
  nombre: string;
  proposito: string;
  nombreRemitente: string;
  email: string;
  usuario: string;
  smtpHost: string;
  smtpPort: number;
  smtpSeguro: boolean;
  imapHost: string;
  imapPort: number;
  imapSeguro: boolean;
  activa: boolean;
  passwordEncrypted: string;
};

function requestsFromConfig(config: unknown): LexLatinAgentRequestView[] {
  if (!config || typeof config !== 'object' || Array.isArray(config)) return [];
  const requests = (config as { requests?: unknown }).requests;
  return Array.isArray(requests) ? (requests as LexLatinAgentRequestView[]) : [];
}

async function saveRequests(requests: LexLatinAgentRequestView[]) {
  const trimmed = requests
    .sort((a, b) => Date.parse(b.sentAt) - Date.parse(a.sentAt))
    .slice(0, MAX_REQUESTS);
  await prisma.integracion.upsert({
    where: { proveedor: PROVIDER },
    update: { activa: true, config: JSON.parse(JSON.stringify({ requests: trimmed })) },
    create: { proveedor: PROVIDER, activa: true, config: JSON.parse(JSON.stringify({ requests: trimmed })) },
  });
}

async function getAgentEmailAccount(): Promise<StoredEmailAccount> {
  const integration = await prisma.integracion.findUnique({ where: { proveedor: 'EMAIL_ACCOUNTS' } });
  const config = integration?.config as { accounts?: StoredEmailAccount[] } | null;
  const accounts = Array.isArray(config?.accounts) ? config.accounts : [];
  const account = accounts.find((item) => item.activa && item.proposito === 'AGENTES')
    || accounts.find((item) => item.activa && item.proposito === 'NOTIFICACIONES')
    || accounts.find((item) => item.activa && item.proposito === 'GENERAL');
  if (!account?.passwordEncrypted) {
    throw new Error('Configura una cuenta activa con uso “Agentes operativos”, “Notificaciones” o “Uso general”.');
  }
  return account;
}

function createSmtpTransporter(account: StoredEmailAccount) {
  return nodemailer.createTransport({
    host: account.smtpHost,
    port: account.smtpPort,
    secure: account.smtpSeguro,
    auth: { user: account.usuario, pass: decryptSecret(account.passwordEncrypted) },
    tls: { rejectUnauthorized: true },
  });
}

function formatNameFromEmail(email: string): string {
  const local = email.split('@')[0] || email;
  return local
    .split(/[._-]+/)
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1).toLowerCase())
    .join(' ');
}

function formatPeriodLabel(period: string): string {
  if (!/^\d{4}-\d{2}$/.test(period)) return period;
  const [year, month] = period.split('-').map(Number);
  const date = new Date(Date.UTC(year, month - 1, 1));
  return new Intl.DateTimeFormat('es-MX', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(date);
}

function isValidEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());
}

export async function getLexLatinAgentRequests() {
  const integration = await prisma.integracion.findUnique({ where: { proveedor: PROVIDER } });
  return requestsFromConfig(integration?.config)
    .sort((a, b) => Date.parse(b.sentAt) - Date.parse(a.sentAt));
}

export async function saveLexLatinReportSnapshot(report: LexLatinReportData) {
  const integration = await prisma.integracion.findUnique({ where: { proveedor: REPORT_CACHE_PROVIDER } });
  const current = integration?.config && typeof integration.config === 'object' && !Array.isArray(integration.config)
    ? (integration.config as { reports?: LexLatinReportData[] }).reports || []
    : [];
  const reports = [report, ...current.filter((item) => item.period !== report.period)]
    .sort((a, b) => b.period.localeCompare(a.period))
    .slice(0, 12);
  await prisma.integracion.upsert({
    where: { proveedor: REPORT_CACHE_PROVIDER },
    update: { activa: true, config: JSON.parse(JSON.stringify({ reports })) },
    create: { proveedor: REPORT_CACHE_PROVIDER, activa: true, config: JSON.parse(JSON.stringify({ reports })) },
  });
}

export async function getLatestLexLatinReportSnapshot() {
  const integration = await prisma.integracion.findUnique({ where: { proveedor: REPORT_CACHE_PROVIDER } });
  if (!integration?.config || typeof integration.config !== 'object' || Array.isArray(integration.config)) return null;
  const reports = (integration.config as { reports?: LexLatinReportData[] }).reports;
  if (!Array.isArray(reports) || !reports.length) return null;
  return enrichReportWithSubtasks(reports[0]);
}

export async function getLexLatinReportSnapshotByPeriod(period: string) {
  const integration = await prisma.integracion.findUnique({ where: { proveedor: REPORT_CACHE_PROVIDER } });
  if (!integration?.config || typeof integration.config !== 'object' || Array.isArray(integration.config)) return null;
  const reports = (integration.config as { reports?: LexLatinReportData[] }).reports;
  if (!Array.isArray(reports) || !reports.length) return null;
  const matched = reports.find((item) => item.period === period) || reports[0];
  return matched ? enrichReportWithSubtasks(matched) : null;
}

/**
 * Directorio deduplicado de integrantes del equipo disponibles para seguimiento de tickets:
 * combina Profile activos, Encargados con correo y aprobadores/destinatarios internos configurados.
 */
export async function getLexLatinTeamMembers(): Promise<LexLatinTeamMember[]> {
  const [profiles, encargados, jiraConfig] = await Promise.all([
    prisma.profile.findMany({
      include: { app_role: true },
      orderBy: { nombre: 'asc' },
    }),
    prisma.encargado.findMany({
      where: { email: { not: null } },
      orderBy: { nombre: 'asc' },
    }),
    getStoredJiraLexLatinConfig(),
  ]);

  const byEmail = new Map<string, LexLatinTeamMember>();

  const upsertMember = (emailRaw: string | null | undefined, nameRaw: string | null | undefined, role: string | undefined, source: LexLatinTeamMember['source']) => {
    const email = (emailRaw || '').trim().toLowerCase();
    if (!email || !isValidEmail(email)) return;
    const trimmedName = (nameRaw || '').trim();
    const existing = byEmail.get(email);
    if (!existing) {
      byEmail.set(email, {
        name: trimmedName || formatNameFromEmail(email),
        email,
        role,
        source,
      });
    } else {
      if (trimmedName && existing.name === formatNameFromEmail(email)) {
        existing.name = trimmedName;
      }
      if (!existing.role && role) {
        existing.role = role;
      }
    }
  };

  for (const profile of profiles) {
    upsertMember(
      profile.email,
      profile.nombre,
      profile.app_role?.nombre || profile.rol,
      'PROFILE',
    );
  }

  for (const encargado of encargados) {
    upsertMember(encargado.email, encargado.nombre, 'Equipo Operativo', 'ENCARGADO');
  }

  if (jiraConfig) {
    upsertMember(jiraConfig.approverOperationsEmail, undefined, 'Aprobador Operativo', 'CONFIG');
    upsertMember(jiraConfig.approverDeliveryEmail, undefined, 'Aprobador de Entrega', 'CONFIG');
    if (jiraConfig.recipientCc) {
      const ccEmails = jiraConfig.recipientCc
        .split(/[,;\n]/)
        .map((item) => item.trim())
        .filter(Boolean);
      for (const cc of ccEmails) {
        if (cc.toLowerCase().endsWith('@movidatci.com')) {
          upsertMember(cc, undefined, 'Equipo Movida', 'CONFIG');
        }
      }
    }
  }

  return Array.from(byEmail.values()).sort((a, b) => a.name.localeCompare(b.name, 'es'));
}

/**
 * Persistencia de clasificaciones manuales por ticket en Integracion (sin migración de esquema).
 */
export async function getLexLatinTicketOverrides(): Promise<TicketClassificationOverrideMap> {
  const integration = await prisma.integracion.findUnique({
    where: { proveedor: TICKET_OVERRIDES_PROVIDER },
  });
  if (!integration?.config || typeof integration.config !== 'object' || Array.isArray(integration.config)) {
    return {};
  }
  const raw = (integration.config as { overrides?: unknown }).overrides;
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  return raw as TicketClassificationOverrideMap;
}

async function saveLexLatinTicketOverrides(overrides: TicketClassificationOverrideMap) {
  await prisma.integracion.upsert({
    where: { proveedor: TICKET_OVERRIDES_PROVIDER },
    update: { activa: true, config: JSON.parse(JSON.stringify({ overrides })) },
    create: { proveedor: TICKET_OVERRIDES_PROVIDER, activa: true, config: JSON.parse(JSON.stringify({ overrides })) },
  });
}

export async function upsertLexLatinTicketOverride(input: {
  issueKey: string;
  strategicType: StrategicAgreementType;
  area?: LexLatinAreaType;
  customNote?: string;
  updatedBy?: string;
}): Promise<TicketClassificationOverrideMap> {
  const key = input.issueKey.trim().toUpperCase();
  if (!/^[A-Z][A-Z0-9]+-\d+$/.test(key)) {
    throw new Error('La clave del ticket no tiene un formato válido (ej. MDS-1696).');
  }
  if (!isValidStrategicAgreementType(input.strategicType)) {
    throw new Error('El tipo de clasificación seleccionado no es válido.');
  }
  if (input.area !== undefined && !isValidLexLatinAreaType(input.area)) {
    throw new Error('El área seleccionada no es válida.');
  }

  const current = await getLexLatinTicketOverrides();
  const entry: TicketClassificationOverride = {
    issueKey: key,
    strategicType: input.strategicType,
    area: input.area,
    customNote: input.customNote?.trim() || undefined,
    updatedAt: new Date().toISOString(),
    updatedBy: input.updatedBy?.trim() || undefined,
  };

  const next: TicketClassificationOverrideMap = {
    ...current,
    [key]: entry,
  };
  await saveLexLatinTicketOverrides(next);
  return next;
}

export async function removeLexLatinTicketOverride(issueKey: string): Promise<TicketClassificationOverrideMap> {
  const key = issueKey.trim().toUpperCase();
  const current = await getLexLatinTicketOverrides();
  if (!(key in current)) return current;
  const next = { ...current };
  delete next[key];
  await saveLexLatinTicketOverrides(next);
  return next;
}

function getIssueKeys(report: LexLatinReportData) {
  const keys = new Set<string>();
  for (const issue of report.issues) {
    if (issue.resolvedAt && issue.timeWorkedCumulativeHours <= 0) keys.add(issue.key);
  }
  for (const issue of report.backlog) {
    if (!issue.originalEstimateHours && !issue.targetDate) keys.add(issue.key);
  }
  return [...keys];
}

function buildIssueHtml(report: LexLatinReportData) {
  const missingTime = report.issues.filter((issue) => issue.resolvedAt && issue.timeWorkedCumulativeHours <= 0);
  const missingPlan = report.backlog.filter((issue) => !issue.originalEstimateHours && !issue.targetDate);
  const rows = [
    ...missingTime.map((issue) => `<li><strong>${issue.key}</strong>: tiempo trabajado — ${escapeHtml(issue.summary)}</li>`),
    ...missingPlan.map((issue) => `<li><strong>${issue.key}</strong>: estimación o fecha objetivo — ${escapeHtml(issue.summary)}</li>`),
  ];
  return rows.length ? `<ol>${rows.join('')}</ol>` : '<p>No se detectaron datos críticos faltantes. Esta solicitud valida solamente el circuito de correo.</p>';
}

export async function sendLexLatinValidationEmail(report: LexLatinReportData, recipient: string, mode: 'TEST' | 'LIVE' = 'LIVE') {
  const account = await getAgentEmailAccount();
  const requests = await getLexLatinAgentRequests();
  const folio = `LEX-${report.period.replace('-', '')}-${randomBytes(3).toString('hex').toUpperCase()}`;
  const prefix = mode === 'TEST' ? '[PRUEBA CONTROLADA] ' : '';
  const subject = `${prefix}[Movida LexLatin][${folio}] Validación operativa ${report.periodLabel}`;
  const transporter = createSmtpTransporter(account);
  await transporter.verify();

  const recipientDisplay = formatNameFromEmail(recipient);
  const issueKeys = getIssueKeys(report);
  const tickets: LexLatinFollowUpTicketItem[] = issueKeys.map((key) => {
    const found = report.issues.find((i) => i.key === key) || report.backlog.find((i) => i.key === key);
    return {
      key,
      summary: found?.summary || key,
      status: found?.status,
      issueType: found?.issueType,
    };
  });

  const result = await transporter.sendMail({
    from: `"${account.nombreRemitente.replaceAll('"', '')}" <${account.email}>`,
    to: recipient,
    replyTo: account.email,
    subject,
    text: [
      `Hola ${recipientDisplay},`,
      '',
      mode === 'TEST'
        ? 'Esta es una prueba controlada del agente de Soporte LexLatin. No modificará Jira.'
        : `Como parte del cierre del periodo ${report.periodLabel}, el agente detectó casos que requieren validación de horas o estimación para cerrar el informe mensual.`,
      `Folio: ${folio}`,
      '',
      ...report.qualityWarnings.map((warning) => `- ${warning}`),
      '',
      'Por favor responde este mismo correo sin cambiar el asunto. Puedes indicar horas trabajadas, fecha objetivo, estado o correcciones.',
      'Ejemplo: MDS-1697: 3 horas. MDS-1696: fecha objetivo 15/dic, estado Resuelta.',
      '',
      'Movida ERP · Agente de Soporte LexLatin',
    ].join('\n'),
    html: `<!doctype html><html><body style="font-family:Arial,sans-serif;color:#1e293b;line-height:1.55"><div style="max-width:680px;margin:auto;border:1px solid #e2e8f0;border-radius:16px;padding:28px"><p style="font-size:12px;font-weight:bold;color:#0070c0;text-transform:uppercase">Movida ERP · Agente de Soporte LexLatin</p><h2 style="color:#00015c">${mode === 'TEST' ? 'Prueba controlada de validación' : `Validación operativa requerida — ${report.periodLabel}`}</h2><p>Hola ${escapeHtml(recipientDisplay)},</p><p>${mode === 'TEST' ? '<strong>Esta es una prueba y no modificará Jira.</strong> Queremos confirmar que el agente puede enviar la solicitud y recibir tu respuesta.' : `Se generó el corte mensual para <strong>${escapeHtml(report.periodLabel)}</strong>. Encontré datos que requieren validación u horas trabajadas para conciliar los tickets en el informe.`}</p><p><strong>Folio:</strong> ${folio}</p>${buildIssueHtml(report)}<div style="background:#f4f7fc;border:1px solid #dbeafe;border-radius:12px;padding:16px;margin:20px 0"><strong>¿Cómo responder?</strong><br>Responde este mismo correo sin cambiar el asunto. Puedes escribir, por ejemplo:<br><em>MDS-1697: 3 horas. MDS-1696: fecha objetivo 15/dic, estado Resuelta.</em></div><p>Gracias.</p></div></body></html>`,
  });
  const request: LexLatinAgentRequestView = {
    id: randomUUID(),
    folio,
    period: report.period,
    type: 'OPERATIONS_VALIDATION',
    status: 'SENT',
    mode,
    recipient: recipient.trim().toLowerCase(),
    recipientName: recipientDisplay,
    sender: account.email.toLowerCase(),
    subject,
    sentAt: new Date().toISOString(),
    messageId: result.messageId,
    smtpAccepted: Array.isArray(result.accepted) ? result.accepted.map(String) : [],
    smtpRejected: Array.isArray(result.rejected) ? result.rejected.map(String) : [],
    smtpPending: Array.isArray(result.pending) ? result.pending.map(String) : [],
    smtpResponse: typeof result.response === 'string' ? result.response : undefined,
    issueKeys,
    tickets,
    answeredKeys: [],
    pendingKeys: [...issueKeys],
    jiraUpdates: [],
    warnings: report.qualityWarnings,
  };
  await saveRequests([request, ...requests]);
  console.info('[LexLatin agent] Validation email accepted by SMTP', {
    folio,
    sender: request.sender,
    recipient: request.recipient,
    messageId: request.messageId,
  });
  return request;
}

/**
 * Envía un correo de seguimiento dirigido a un integrante específico del equipo
 * listando únicamente los tickets seleccionados.
 */
export async function sendLexLatinTargetedFollowUp(
  input: SendLexLatinFollowUpInput,
): Promise<LexLatinAgentRequestView> {
  const recipientEmail = input.recipientEmail.trim().toLowerCase();
  if (!isValidEmail(recipientEmail)) {
    throw new Error('Ingresa un correo electrónico válido para el destinatario.');
  }
  if (!/^\d{4}-\d{2}$/.test(input.period)) {
    throw new Error('El periodo del reporte debe tener formato AAAA-MM.');
  }
  if (!Array.isArray(input.tickets) || input.tickets.length === 0) {
    throw new Error('Selecciona al menos un ticket para enviar el seguimiento.');
  }

  const normalizedTickets: LexLatinFollowUpTicketItem[] = [];
  const seenKeys = new Set<string>();
  for (const item of input.tickets) {
    const key = (item.key || '').trim().toUpperCase();
    if (!/^[A-Z][A-Z0-9]+-\d+$/.test(key) || seenKeys.has(key)) continue;
    seenKeys.add(key);
    normalizedTickets.push({
      key,
      summary: (item.summary || key).trim(),
      status: item.status?.trim() || undefined,
      issueType: item.issueType?.trim() || undefined,
      missingInfo: Array.isArray(item.missingInfo)
        ? item.missingInfo.map((m) => String(m).trim()).filter(Boolean)
        : undefined,
    });
  }

  if (!normalizedTickets.length) {
    throw new Error('No se encontraron claves de ticket válidas en la selección.');
  }

  const account = await getAgentEmailAccount();
  const requests = await getLexLatinAgentRequests();
  const mode: 'TEST' | 'LIVE' = input.mode === 'TEST' ? 'TEST' : 'LIVE';
  const folio = `LEX-SEG-${input.period.replace('-', '')}-${randomBytes(3).toString('hex').toUpperCase()}`;
  const periodLabel = formatPeriodLabel(input.period);
  const recipientName = input.recipientName?.trim() || formatNameFromEmail(recipientEmail);
  const customMessage = input.customMessage?.trim() || '';
  const prefix = mode === 'TEST' ? '[PRUEBA CONTROLADA] ' : '';
  const subject = `${prefix}[Movida LexLatin][${folio}] Seguimiento de ${normalizedTickets.length} ticket${normalizedTickets.length === 1 ? '' : 's'} — ${periodLabel}`;

  const transporter = createSmtpTransporter(account);
  await transporter.verify();

  const ticketRowsHtml = normalizedTickets.map((ticket) => {
    const missingBadges = ticket.missingInfo?.length
      ? ticket.missingInfo
          .map(
            (info) =>
              `<span style="display:inline-block;background:#fff7ed;color:#c2410c;border:1px solid #fed7aa;border-radius:999px;padding:2px 8px;font-size:11px;font-weight:700;margin-right:4px;margin-top:4px">${escapeHtml(info)}</span>`,
          )
          .join('')
      : '<span style="display:inline-block;background:#eff6ff;color:#0070c0;border:1px solid #bfdbfe;border-radius:999px;padding:2px 8px;font-size:11px;font-weight:700;margin-top:4px">Confirmar estatus / avance</span>';

    return `<tr style="border-bottom:1px solid #e2e8f0">
      <td style="padding:12px 10px;vertical-align:top;white-space:nowrap;font-family:monospace;font-weight:800;color:#00015c;font-size:13px">${escapeHtml(ticket.key)}</td>
      <td style="padding:12px 10px;vertical-align:top">
        <div style="font-size:13px;font-weight:700;color:#0f172a;line-height:1.4">${escapeHtml(ticket.summary)}</div>
        <div style="margin-top:4px">${missingBadges}</div>
      </td>
      <td style="padding:12px 10px;vertical-align:top;white-space:nowrap;text-align:right">
        <span style="display:inline-block;background:#f1f5f9;color:#334155;border-radius:999px;padding:3px 10px;font-size:11px;font-weight:700">${escapeHtml(ticket.status || 'Abierto')}</span>
      </td>
    </tr>`;
  }).join('');

  const customMessageHtml = customMessage
    ? `<div style="background:#f4f7fc;border-left:4px solid #0070c0;border-radius:8px;padding:14px 16px;margin:0 0 20px 0">
        <div style="font-size:11px;font-weight:800;text-transform:uppercase;letter-spacing:0.5px;color:#0070c0;margin-bottom:4px">Nota adicional</div>
        <div style="font-size:13px;color:#1e293b;white-space:pre-wrap;line-height:1.5">${escapeHtml(customMessage)}</div>
      </div>`
    : '';

  const modeNoticeHtml = mode === 'TEST'
    ? `<div style="background:#fffbeb;border:1px solid #fde68a;border-radius:10px;padding:12px 16px;margin:0 0 20px 0;font-size:12px;color:#92400e">
        <strong>Modo prueba controlada:</strong> Tu respuesta se analizará y registrará en Movida ERP como simulación, <strong>sin modificar Jira</strong>.
      </div>`
    : `<div style="background:#f0f9ff;border:1px solid #bae6fd;border-radius:10px;padding:12px 16px;margin:0 0 20px 0;font-size:12px;color:#0369a1">
        Al responder este correo sin modificar el asunto, el agente actualizará automáticamente Jira (horas, fecha objetivo, estado y comentario) y el informe mensual de LexLatin.
      </div>`;

  const exampleKey1 = normalizedTickets[0]?.key || 'MDS-1696';
  const exampleKey2 = normalizedTickets[1]?.key || normalizedTickets[0]?.key || 'MDS-1698';

  const html = `<!doctype html>
<html>
<body style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Arial,sans-serif;color:#1e293b;background-color:#f4f7fc;padding:24px 12px;margin:0">
  <div style="max-width:680px;margin:auto;background:#ffffff;border:1px solid #e2e8f0;border-radius:16px;overflow:hidden;box-shadow:0 4px 12px rgba(0,1,92,0.06)">
    <div style="padding:24px 28px;background:linear-gradient(135deg,#00015c 0%,#0070c0 100%);color:#ffffff">
      <p style="font-size:11px;font-weight:800;letter-spacing:1px;text-transform:uppercase;margin:0;color:#58b7ff">Movida TCI · Seguimiento Soporte LexLatin</p>
      <h2 style="margin:8px 0 0 0;font-size:20px;font-weight:800;color:#ffffff">Actualización de tickets — ${escapeHtml(periodLabel)}</h2>
    </div>
    <div style="padding:28px">
      <p style="font-size:15px;color:#0f172a;margin:0 0 12px 0">Hola <strong>${escapeHtml(recipientName)}</strong>,</p>
      <p style="font-size:14px;color:#475569;line-height:1.6;margin:0 0 18px 0">
        Para mantener al día el tablero de Jira y cerrar con precisión el informe de Soporte LexLatin (${escapeHtml(periodLabel)}), te compartimos los siguientes <strong>${normalizedTickets.length} ticket${normalizedTickets.length === 1 ? '' : 's'}</strong> que requieren actualización:
      </p>

      ${modeNoticeHtml}
      ${customMessageHtml}

      <table width="100%" cellpadding="0" cellspacing="0" style="border:1px solid #e2e8f0;border-radius:12px;border-collapse:collapse;overflow:hidden;margin-bottom:22px">
        <thead>
          <tr style="background:#f8fafc;border-bottom:1px solid #e2e8f0">
            <th align="left" style="padding:10px;font-size:11px;text-transform:uppercase;color:#64748b;letter-spacing:0.5px">Ticket</th>
            <th align="left" style="padding:10px;font-size:11px;text-transform:uppercase;color:#64748b;letter-spacing:0.5px">Título y datos requeridos</th>
            <th align="right" style="padding:10px;font-size:11px;text-transform:uppercase;color:#64748b;letter-spacing:0.5px">Estado</th>
          </tr>
        </thead>
        <tbody>
          ${ticketRowsHtml}
        </tbody>
      </table>

      <div style="background:#f4f7fc;border:1px solid #cbd5e1;border-radius:12px;padding:16px 18px;margin-bottom:20px">
        <div style="font-size:13px;font-weight:800;color:#00015c;margin-bottom:8px">¿Cómo responder?</div>
        <p style="font-size:12px;color:#334155;margin:0 0 8px 0;line-height:1.5">
          Responde este mismo correo <strong>sin cambiar el asunto</strong>, indicando una línea por ticket con la clave al inicio:
        </p>
        <div style="background:#ffffff;border:1px solid #e2e8f0;border-radius:8px;padding:10px 12px;font-family:monospace;font-size:12px;color:#0f172a;line-height:1.6">
          ${escapeHtml(exampleKey1)}: 3 horas, fecha objetivo 15/dic, estado Resuelta, nota: ya quedó desplegado<br>
          ${escapeHtml(exampleKey2)}: no me corresponde / preguntar a otro integrante (o: es mejora, estimación 4h)
        </div>
        <p style="font-size:11px;color:#64748b;margin:8px 0 0 0">
          Si algún ticket no es de tu área o no tienes información, indícalo como <em>"no me corresponde"</em> para reenviarlo fácilmente al responsable correcto.
        </p>
      </div>

      <p style="font-size:13px;color:#475569;margin:0">Muchas gracias por tu apoyo,<br><strong style="color:#00015c">Movida ERP · Agente de Soporte LexLatin</strong></p>
    </div>
    <div style="padding:14px 28px;background:#f8fafc;border-top:1px solid #e2e8f0;font-size:11px;color:#64748b;text-align:center">
      Folio de seguimiento: ${folio} · Periodo: ${escapeHtml(periodLabel)}
    </div>
  </div>
</body>
</html>`;

  const ticketLinesText = normalizedTickets.map((ticket, index) => {
    const missing = ticket.missingInfo?.length ? ` [Falta: ${ticket.missingInfo.join(', ')}]` : '';
    return `${index + 1}. ${ticket.key} (${ticket.status || 'Abierto'}) — ${ticket.summary}${missing}`;
  });

  const text = [
    `Hola ${recipientName},`,
    '',
    `Te compartimos los siguientes ${normalizedTickets.length} ticket(s) de Soporte LexLatin (${periodLabel}) que requieren actualización:`,
    mode === 'TEST' ? '(MODO PRUEBA CONTROLADA: no modificará Jira)' : '',
    customMessage ? `\nNota adicional: ${customMessage}` : '',
    '',
    ...ticketLinesText,
    '',
    '¿Cómo responder?',
    'Responde este mismo correo sin cambiar el asunto, indicando una línea por ticket:',
    `- ${exampleKey1}: 3 horas, fecha objetivo 15/dic, estado Resuelta, nota: ya quedó desplegado`,
    `- ${exampleKey2}: no me corresponde / es mejora`,
    '',
    `Folio: ${folio}`,
    'Movida ERP · Agente de Soporte LexLatin',
  ].filter((line, idx, arr) => !(line === '' && arr[idx - 1] === '')).join('\n');

  const result = await transporter.sendMail({
    from: `"${account.nombreRemitente.replaceAll('"', '')}" <${account.email}>`,
    to: recipientEmail,
    replyTo: account.email,
    subject,
    text,
    html,
  });

  const issueKeys = normalizedTickets.map((t) => t.key);
  const request: LexLatinAgentRequestView = {
    id: randomUUID(),
    folio,
    period: input.period,
    type: 'TICKET_FOLLOWUP',
    status: 'SENT',
    mode,
    recipient: recipientEmail,
    recipientName,
    sender: account.email.toLowerCase(),
    subject,
    customMessage: customMessage || undefined,
    sentAt: new Date().toISOString(),
    messageId: result.messageId,
    smtpAccepted: Array.isArray(result.accepted) ? result.accepted.map(String) : [],
    smtpRejected: Array.isArray(result.rejected) ? result.rejected.map(String) : [],
    smtpPending: Array.isArray(result.pending) ? result.pending.map(String) : [],
    smtpResponse: typeof result.response === 'string' ? result.response : undefined,
    issueKeys,
    tickets: normalizedTickets,
    answeredKeys: [],
    pendingKeys: [...issueKeys],
    jiraUpdates: [],
    warnings: [],
  };

  await saveRequests([request, ...requests]);
  console.info('[LexLatin agent] Targeted follow-up email sent', {
    folio,
    recipient: recipientEmail,
    mode,
    tickets: issueKeys.length,
  });

  return request;
}

export async function sendLexLatinDeliveryApprovalEmail(
  report: LexLatinReportData,
  recipient: string,
  operationalResponseText?: string | null,
) {
  const account = await getAgentEmailAccount();
  const requests = await getLexLatinAgentRequests();
  const overrides = await getLexLatinTicketOverrides();
  const folio = `LEX-ENTREGA-${report.period.replace('-', '')}-${randomBytes(3).toString('hex').toUpperCase()}`;
  const subject = `[Movida LexLatin][${folio}] Solicitud de Aprobación de Entrega — Informe ${report.periodLabel}`;

  const transporter = createSmtpTransporter(account);
  await transporter.verify();

  const appUrl = process.env.NEXT_PUBLIC_APP_URL || 'https://erp-movida.vercel.app';
  const strategic = calculateStrategicBreakdown(report.issues, overrides);

  const operationalSectionHtml = operationalResponseText
    ? `<div style="background:#f0fdf4;border:1px solid #bbf7d0;border-radius:12px;padding:16px;margin:20px 0">
        <strong style="color:#166534">Validación Operativa Recibida:</strong>
        <div style="font-size:13px;color:#1e293b;margin-top:8px;white-space:pre-wrap">${escapeHtml(operationalResponseText.slice(0, 500))}</div>
       </div>`
    : `<div style="background:#fffbeb;border:1px solid #fef3c7;border-radius:12px;padding:16px;margin:20px 0">
        <strong style="color:#92400e">Validación Operativa:</strong>
        <p style="margin:4px 0 0 0;font-size:13px;color:#78350f">Revisión automática de datos completada por el agente.</p>
       </div>`;

  const extraAgreementRowsHtml = [
    strategic.byAgreement.investigacionCount > 0
      ? `<tr style="border-bottom:1px solid #e2e8f0"><td style="color:#d97706;font-weight:700">Investigación / Análisis:</td><td align="right" style="font-weight:700;color:#0f172a">${strategic.byAgreement.investigacionCount} casos (${strategic.byAgreement.investigacionHours} h)</td></tr>`
      : '',
    strategic.byAgreement.soporteCount > 0
      ? `<tr style="border-bottom:1px solid #e2e8f0"><td style="color:#0891b2;font-weight:700">Soporte / Consulta:</td><td align="right" style="font-weight:700;color:#0f172a">${strategic.byAgreement.soporteCount} casos (${strategic.byAgreement.soporteHours} h)</td></tr>`
      : '',
  ].filter(Boolean).join('');

  const html = `<!doctype html>
<html>
<body style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#1e293b;background-color:#f8fafc;padding:24px 12px;margin:0">
  <div style="max-width:640px;margin:auto;background:#ffffff;border:1px solid #e2e8f0;border-radius:16px;overflow:hidden;box-shadow:0 4px 6px -1px rgba(0,0,0,0.05)">
    <div style="padding:24px 28px;background:linear-gradient(135deg,#00015c 0%,#0070c0 100%);color:#ffffff">
      <p style="font-size:11px;font-weight:800;letter-spacing:1px;text-transform:uppercase;margin:0;opacity:0.85">Movida ERP · Dirección de Operaciones</p>
      <h2 style="margin:8px 0 0 0;font-size:20px;font-weight:800;color:#ffffff">Aprobación de Entrega — Soporte LexLatin</h2>
    </div>
    <div style="padding:28px">
      <p style="font-size:15px;color:#334155;margin:0 0 16px 0">Hola Jonathan,</p>
      <p style="font-size:14px;color:#475569;line-height:1.6;margin:0 0 20px 0">
        El informe mensual de Soporte LexLatin para <strong>${report.periodLabel}</strong> está conciliado y listo para autorizar el despacho final a <strong>Edith Santos</strong>.
      </p>

      <div style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:12px;padding:18px;margin-bottom:16px">
        <h4 style="margin:0 0 12px 0;font-size:13px;text-transform:uppercase;color:#64748b;letter-spacing:0.5px">Métricas Generales (${report.periodLabel})</h4>
        <table width="100%" cellpadding="6" cellspacing="0" style="font-size:13px;border-collapse:collapse">
          <tr style="border-bottom:1px solid #e2e8f0"><td style="color:#64748b">Casos creados en el mes:</td><td align="right" style="font-weight:800;color:#0f172a">${report.metrics.created}</td></tr>
          <tr style="border-bottom:1px solid #e2e8f0"><td style="color:#64748b">Casos resueltos:</td><td align="right" style="font-weight:800;color:#0f172a">${report.metrics.resolved}</td></tr>
          <tr style="border-bottom:1px solid #e2e8f0"><td style="color:#64748b">Backlog al cierre:</td><td align="right" style="font-weight:800;color:#0f172a">${report.metrics.backlog}</td></tr>
          <tr style="border-bottom:1px solid #e2e8f0"><td style="color:#64748b">Horas efectivas trabajadas:</td><td align="right" style="font-weight:800;color:#2563eb">${report.metrics.workedHours} h</td></tr>
          <tr><td style="color:#64748b">Promedio de dedicación por ticket:</td><td align="right" style="font-weight:800;color:#0f172a">${report.metrics.averageWorkedHoursPerTicket} h</td></tr>
        </table>
      </div>

      <div style="background:#f1f5f9;border:1px solid #cbd5e1;border-radius:12px;padding:18px;margin-bottom:20px">
        <h4 style="margin:0 0 10px 0;font-size:13px;text-transform:uppercase;color:#334155;letter-spacing:0.5px">Desglose Estratégico de Acuerdos (Para Edith)</h4>
        <table width="100%" cellpadding="5" cellspacing="0" style="font-size:12px;border-collapse:collapse">
          <tr style="border-bottom:1px solid #e2e8f0"><td style="color:#e11d48;font-weight:700">Fallas / Mantenimiento:</td><td align="right" style="font-weight:700;color:#0f172a">${strategic.byAgreement.fallasCount} casos (${strategic.byAgreement.fallasHours} h)</td></tr>
          <tr style="border-bottom:1px solid #e2e8f0"><td style="color:#2563eb;font-weight:700">Mejoras / Evolución:</td><td align="right" style="font-weight:700;color:#0f172a">${strategic.byAgreement.mejorasCount} casos (${strategic.byAgreement.mejorasHours} h)</td></tr>
          <tr style="border-bottom:1px solid #e2e8f0"><td style="color:#059669;font-weight:700">Campus LexLatin & Marketing:</td><td align="right" style="font-weight:700;color:#0f172a">${strategic.byAgreement.campusCount} casos (${strategic.byAgreement.campusHours} h)</td></tr>
          <tr style="border-bottom:1px solid #e2e8f0"><td style="color:#7c3aed;font-weight:700">Nuevos Proyectos (Fuera alcance):</td><td align="right" style="font-weight:700;color:#0f172a">${strategic.byAgreement.proyectosCount} casos (${strategic.byAgreement.proyectosHours} h)</td></tr>
          ${extraAgreementRowsHtml}
          <tr><td style="color:#475569">Volumen neto productivo:</td><td align="right" style="font-weight:700;color:#059669">${strategic.efficiency.netProductiveTickets} casos netos (${strategic.efficiency.duplicatesCount} hilos cancelados)</td></tr>
        </table>
      </div>

      ${operationalSectionHtml}

      <div style="background:#eff6ff;border:1px solid #bfdbfe;border-radius:12px;padding:16px;margin:20px 0">
        <strong style="color:#1e40af;font-size:13px">Borrador para Edith Santos (edith.santos@lexlatin.com):</strong>
        <p style="font-size:13px;color:#1e3a8a;margin:6px 0 0 0;line-height:1.5">
          "Estimada Edith, compartimos el informe mensual consolidado de soporte de ${report.periodLabel}, integrando la distinción entre fallas de mantenimiento (${strategic.byAgreement.fallasCount}), mejoras operativas (${strategic.byAgreement.mejorasCount}), requerimientos de Campus LexLatin (${strategic.byAgreement.campusCount}) y nuevos proyectos levantados (${strategic.byAgreement.proyectosCount})..."
        </p>
      </div>

      <div style="text-align:center;margin-top:28px">
        <a href="${appUrl}/soporte-lexlatin" style="display:inline-block;background:#0070c0;color:#ffffff;text-decoration:none;padding:12px 28px;border-radius:12px;font-size:14px;font-weight:700">
          Autorizar Entrega en Movida ERP
        </a>
      </div>
    </div>
    <div style="padding:16px 28px;background:#f8fafc;border-top:1px solid #e2e8f0;font-size:11px;color:#64748b;text-align:center">
      Folio: ${folio} · Movida ERP Agente de Soporte LexLatin
    </div>
  </div>
</body>
</html>`;

  const result = await transporter.sendMail({
    from: `"${account.nombreRemitente.replaceAll('"', '')}" <${account.email}>`,
    to: recipient,
    replyTo: account.email,
    subject,
    text: [
      `Hola Jonathan,`,
      '',
      `El informe mensual de Soporte LexLatin para ${report.periodLabel} está listo para su aprobación de entrega.`,
      `Folio: ${folio}`,
      '',
      `Métricas principales:`,
      `- Creados: ${report.metrics.created}`,
      `- Resueltos: ${report.metrics.resolved}`,
      `- Horas trabajadas: ${report.metrics.workedHours} h`,
      `- Backlog: ${report.metrics.backlog}`,
      '',
      `Desglose Estratégico (Edith):`,
      `- Fallas correctivas: ${strategic.byAgreement.fallasCount} (${strategic.byAgreement.fallasHours} h)`,
      `- Mejoras operativas: ${strategic.byAgreement.mejorasCount} (${strategic.byAgreement.mejorasHours} h)`,
      `- Campus LexLatin: ${strategic.byAgreement.campusCount} (${strategic.byAgreement.campusHours} h)`,
      `- Nuevos proyectos: ${strategic.byAgreement.proyectosCount} (${strategic.byAgreement.proyectosHours} h)`,
      ...(strategic.byAgreement.investigacionCount > 0 ? [`- Investigación / Análisis: ${strategic.byAgreement.investigacionCount} (${strategic.byAgreement.investigacionHours} h)`] : []),
      ...(strategic.byAgreement.soporteCount > 0 ? [`- Soporte / Consulta: ${strategic.byAgreement.soporteCount} (${strategic.byAgreement.soporteHours} h)`] : []),
      `- Casos netos productivos: ${strategic.efficiency.netProductiveTickets} (${strategic.efficiency.duplicatesCount} hilos cancelados)`,
      '',
      `Puedes revisarlo y autorizarlo directamente en: ${appUrl}/soporte-lexlatin`,
      '',
      `Movida ERP · Agente de Soporte LexLatin`,
    ].join('\n'),
    html,
  });

  const request: LexLatinAgentRequestView = {
    id: randomUUID(),
    folio,
    period: report.period,
    type: 'DELIVERY_APPROVAL',
    status: 'SENT',
    mode: 'LIVE',
    recipient: recipient.trim().toLowerCase(),
    recipientName: formatNameFromEmail(recipient),
    sender: account.email.toLowerCase(),
    subject,
    sentAt: new Date().toISOString(),
    messageId: result.messageId,
    smtpAccepted: Array.isArray(result.accepted) ? result.accepted.map(String) : [],
    smtpRejected: Array.isArray(result.rejected) ? result.rejected.map(String) : [],
    smtpPending: Array.isArray(result.pending) ? result.pending.map(String) : [],
    smtpResponse: typeof result.response === 'string' ? result.response : undefined,
    issueKeys: [],
    warnings: report.qualityWarnings,
  };

  await saveRequests([request, ...requests]);
  return request;
}

export async function sendLexLatinFinalDeliveryEmail(
  report: LexLatinReportData,
  recipientTo: string,
  recipientCc: string,
) {
  const account = await getAgentEmailAccount();
  const requests = await getLexLatinAgentRequests();
  const overrides = await getLexLatinTicketOverrides();
  const folio = `LEX-FINAL-${report.period.replace('-', '')}-${randomBytes(3).toString('hex').toUpperCase()}`;
  const subject = `[Movida TCI] Informe Mensual de Servicio y Soporte LexLatin — ${report.periodLabel}`;

  const transporter = createSmtpTransporter(account);
  await transporter.verify();

  const strategic = calculateStrategicBreakdown(report.issues, overrides);

  const ccList = recipientCc
    .split(/[,;\n]/)
    .map((e) => e.trim())
    .filter(Boolean);

  const extraFinalRowsHtml = [
    strategic.byAgreement.investigacionCount > 0
      ? `<tr style="border-bottom:1px solid #e2e8f0;background:#fffbeb">
          <td style="color:#92400e;font-weight:700">Investigación / Análisis Técnico</td>
          <td align="right" style="font-weight:800;color:#92400e">${strategic.byAgreement.investigacionCount} casos</td>
          <td align="right" style="font-weight:800;color:#92400e">${strategic.byAgreement.investigacionHours} h</td>
        </tr>`
      : '',
    strategic.byAgreement.soporteCount > 0
      ? `<tr style="border-bottom:1px solid #e2e8f0;background:#ecfeff">
          <td style="color:#155e75;font-weight:700">Soporte / Consulta Operativa</td>
          <td align="right" style="font-weight:800;color:#155e75">${strategic.byAgreement.soporteCount} casos</td>
          <td align="right" style="font-weight:800;color:#155e75">${strategic.byAgreement.soporteHours} h</td>
        </tr>`
      : '',
  ].filter(Boolean).join('');

  const html = `<!doctype html>
<html>
<body style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#1e293b;background-color:#f8fafc;padding:24px 12px;margin:0">
  <div style="max-width:680px;margin:auto;background:#ffffff;border:1px solid #e2e8f0;border-radius:16px;overflow:hidden;box-shadow:0 4px 6px -1px rgba(0,0,0,0.05)">
    <div style="padding:28px;background:linear-gradient(135deg,#059669 0%,#0d9488 100%);color:#ffffff">
      <p style="font-size:11px;font-weight:800;letter-spacing:1px;text-transform:uppercase;margin:0;opacity:0.85">Movida TCI · Mesa de Servicio</p>
      <h2 style="margin:8px 0 0 0;font-size:22px;font-weight:800;color:#ffffff">Informe Mensual de Soporte y Acuerdos — LexLatin</h2>
    </div>
    <div style="padding:28px">
      <p style="font-size:15px;color:#334155;margin:0 0 16px 0">Estimada Edith Santos,</p>
      <p style="font-size:14px;color:#475569;line-height:1.6;margin:0 0 20px 0">
        A continuación compartimos el resumen consolidado de las actividades de servicio, soporte y desarrollo atendidas por el equipo de Movida TCI durante el periodo de <strong>${report.periodLabel}</strong>, integrando el desglose estratégico por tipo de acuerdo y áreas operativas acordado.
      </p>

      <div style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:14px;padding:20px;margin-bottom:20px">
        <h3 style="margin:0 0 12px 0;font-size:14px;font-weight:800;color:#0f172a;text-transform:uppercase;letter-spacing:0.5px">1. Clasificación por Acuerdos Contractuales</h3>
        <table width="100%" cellpadding="8" cellspacing="0" style="font-size:13px;border-collapse:collapse">
          <tr style="border-bottom:1px solid #e2e8f0;background:#fff1f2">
            <td style="color:#9f1239;font-weight:700">Fallas / Mantenimiento Correctivo</td>
            <td align="right" style="font-weight:800;color:#9f1239">${strategic.byAgreement.fallasCount} casos</td>
            <td align="right" style="font-weight:800;color:#9f1239">${strategic.byAgreement.fallasHours} h</td>
          </tr>
          <tr style="border-bottom:1px solid #e2e8f0;background:#eff6ff">
            <td style="color:#1e40af;font-weight:700">Mejoras / Evolución Operativa</td>
            <td align="right" style="font-weight:800;color:#1e40af">${strategic.byAgreement.mejorasCount} casos</td>
            <td align="right" style="font-weight:800;color:#1e40af">${strategic.byAgreement.mejorasHours} h</td>
          </tr>
          <tr style="border-bottom:1px solid #e2e8f0;background:#ecfdf5">
            <td style="color:#065f46;font-weight:700">Campus LexLatin & Marketing Digital</td>
            <td align="right" style="font-weight:800;color:#065f46">${strategic.byAgreement.campusCount} solicitudes</td>
            <td align="right" style="font-weight:800;color:#065f46">${strategic.byAgreement.campusHours} h</td>
          </tr>
          ${extraFinalRowsHtml}
          <tr style="background:#f5f3ff">
            <td style="color:#5b21b6;font-weight:700">Nuevos Proyectos (Fuera de Alcance)</td>
            <td align="right" style="font-weight:800;color:#5b21b6">${strategic.byAgreement.proyectosCount} iniciativas</td>
            <td align="right" style="font-weight:800;color:#5b21b6">${strategic.byAgreement.proyectosHours} h</td>
          </tr>
        </table>
      </div>

      <div style="background:#f0fdf4;border:1px solid #bbf7d0;border-radius:14px;padding:20px;margin-bottom:20px">
        <h3 style="margin:0 0 10px 0;font-size:14px;font-weight:800;color:#166534">2. Eficiencia Operativa y Volumen Real</h3>
        <ul style="margin:0;padding-left:18px;font-size:13px;color:#166534;line-height:1.6">
          <li><strong>Total bruto en Jira:</strong> ${strategic.efficiency.totalRawTickets} tickets registrados en el mes.</li>
          <li><strong>Hilos de correo consolidados:</strong> ${strategic.efficiency.duplicatesCount} tickets correspondieron a respuestas automáticas ("Re:...") que fueron cancelados de inmediato sin generar sobrecosto.</li>
          <li><strong>Requerimientos netos atendidos:</strong> ${strategic.efficiency.netProductiveTickets} casos.</li>
          <li><strong>Casos complejos (+6h):</strong> ${strategic.efficiency.complexTicketsCount} casos concentraron ${strategic.efficiency.complexTicketsHours} horas técnicas dedicadas a blindar la estabilidad editorial y seguridad de servidores.</li>
        </ul>
      </div>

      <div style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:14px;padding:18px;margin-bottom:20px">
        <h4 style="margin:0 0 10px 0;font-size:13px;font-weight:800;color:#0f172a">Métricas Generales</h4>
        <table width="100%" cellpadding="6" cellspacing="0" style="font-size:12px;border-collapse:collapse">
          <tr style="border-bottom:1px solid #e2e8f0"><td style="color:#64748b">Casos creados:</td><td align="right" style="font-weight:800">${report.metrics.created}</td></tr>
          <tr style="border-bottom:1px solid #e2e8f0"><td style="color:#64748b">Casos resueltos:</td><td align="right" style="font-weight:800;color:#059669">${report.metrics.resolved}</td></tr>
          <tr style="border-bottom:1px solid #e2e8f0"><td style="color:#64748b">Backlog al cierre:</td><td align="right" style="font-weight:800">${report.metrics.backlog}</td></tr>
          <tr><td style="color:#64748b">Total de horas efectivas dedicadas:</td><td align="right" style="font-weight:800;color:#2563eb">${report.metrics.workedHours} horas</td></tr>
        </table>
      </div>

      <p style="margin-top:24px;font-size:14px;color:#334155;font-weight:600">
        Atentamente,<br>
        <span style="color:#0f172a;font-weight:800">Equipo Movida TCI</span>
      </p>
    </div>
    <div style="padding:16px 28px;background:#f8fafc;border-top:1px solid #e2e8f0;font-size:11px;color:#64748b;text-align:center">
      Folio de entrega: ${folio} · Generado y validado en Movida ERP
    </div>
  </div>
</body>
</html>`;

  const result = await transporter.sendMail({
    from: `"${account.nombreRemitente.replaceAll('"', '')}" <${account.email}>`,
    to: recipientTo,
    cc: ccList,
    replyTo: account.email,
    subject,
    text: [
      `Estimada Edith Santos,`,
      '',
      `Compartimos el informe mensual de soporte y servicio de LexLatin para ${report.periodLabel}, integrando la clasificación por acuerdos y áreas.`,
      `Folio: ${folio}`,
      '',
      `1. CLASIFICACIÓN POR ACUERDOS:`,
      `- Fallas / Mantenimiento Correctivo: ${strategic.byAgreement.fallasCount} casos (${strategic.byAgreement.fallasHours} h)`,
      `- Mejoras / Evolución Operativa: ${strategic.byAgreement.mejorasCount} casos (${strategic.byAgreement.mejorasHours} h)`,
      `- Campus LexLatin & Marketing Digital: ${strategic.byAgreement.campusCount} solicitudes (${strategic.byAgreement.campusHours} h)`,
      ...(strategic.byAgreement.investigacionCount > 0 ? [`- Investigación / Análisis Técnico: ${strategic.byAgreement.investigacionCount} casos (${strategic.byAgreement.investigacionHours} h)`] : []),
      ...(strategic.byAgreement.soporteCount > 0 ? [`- Soporte / Consulta Operativa: ${strategic.byAgreement.soporteCount} casos (${strategic.byAgreement.soporteHours} h)`] : []),
      `- Nuevos Proyectos (Fuera de Alcance): ${strategic.byAgreement.proyectosCount} iniciativas (${strategic.byAgreement.proyectosHours} h)`,
      '',
      `2. MÉTRICAS GENERALES:`,
      `- Casos creados: ${report.metrics.created}`,
      `- Casos resueltos: ${report.metrics.resolved}`,
      `- Backlog al cierre: ${report.metrics.backlog}`,
      `- Horas dedicadas en el mes: ${report.metrics.workedHours} h`,
      '',
      `Atentamente,`,
      `Equipo Movida TCI`,
    ].join('\n'),
    html,
  });

  const request: LexLatinAgentRequestView = {
    id: randomUUID(),
    folio,
    period: report.period,
    type: 'FINAL_DELIVERY',
    status: 'DELIVERED',
    mode: 'LIVE',
    recipient: recipientTo.trim().toLowerCase(),
    recipientName: formatNameFromEmail(recipientTo),
    sender: account.email.toLowerCase(),
    subject,
    sentAt: new Date().toISOString(),
    messageId: result.messageId,
    smtpAccepted: Array.isArray(result.accepted) ? result.accepted.map(String) : [],
    smtpRejected: Array.isArray(result.rejected) ? result.rejected.map(String) : [],
    smtpPending: Array.isArray(result.pending) ? result.pending.map(String) : [],
    smtpResponse: typeof result.response === 'string' ? result.response : undefined,
    issueKeys: [],
    warnings: [],
  };

  await saveRequests([request, ...requests]);
  return request;
}

// =============================================================================
// PARSING DE RESPUESTAS DE CORREO Y WRITE-BACK A JIRA
// =============================================================================

const MONTH_NAME_MAP: Record<string, number> = {
  ene: 1, enero: 1, jan: 1, january: 1,
  feb: 2, febrero: 2, february: 2,
  mar: 3, marzo: 3, march: 3,
  abr: 4, abril: 4, apr: 4, april: 4,
  may: 5, mayo: 5,
  jun: 6, junio: 6, june: 6,
  jul: 7, julio: 7, july: 7,
  ago: 8, agosto: 8, aug: 8, august: 8,
  sep: 9, sept: 9, septiembre: 9, setiembre: 9, september: 9,
  oct: 10, octubre: 10, october: 10,
  nov: 11, noviembre: 11, november: 11,
  dic: 12, diciembre: 12, dec: 12, december: 12,
};

function stripHtmlToPlainText(html: string): string {
  return html
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<(br|\/p|\/div|\/li|\/tr|\/h[1-6])[^>]*>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#0?39;/gi, "'");
}

function stripQuotedEmailReply(rawText: string): string {
  const lines = rawText.replace(/\r\n/g, '\n').split('\n');
  const kept: string[] = [];

  for (const line of lines) {
    const trimmed = line.trim();
    // Common Spanish/English reply quote headers
    if (
      /^-{2,}\s*(original message|mensaje original|forwarded message)/i.test(trimmed) ||
      /^_{5,}$/.test(trimmed) ||
      /^el\s+.+escribi[oó]:?$/i.test(trimmed) ||
      /^on\s+.+wrote:?$/i.test(trimmed) ||
      /^(de|from):\s*.+@.+/i.test(trimmed) ||
      /^enviado desde mi\s+/i.test(trimmed) ||
      /^sent from my\s+/i.test(trimmed) ||
      trimmed.includes('¿Cómo responder?') ||
      trimmed.includes('Folio de seguimiento:')
    ) {
      break;
    }
    if (trimmed.startsWith('>')) {
      continue;
    }
    kept.push(line);
  }

  return kept.join('\n').trim();
}

function buildValidatedIsoDate(year: number, month: number, day: number): string | undefined {
  if (year < 2020 || year > 2099 || month < 1 || month > 12 || day < 1 || day > 31) return undefined;
  const candidate = new Date(Date.UTC(year, month - 1, day));
  if (
    candidate.getUTCFullYear() !== year ||
    candidate.getUTCMonth() !== month - 1 ||
    candidate.getUTCDate() !== day
  ) {
    return undefined;
  }
  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

function inferYearForMonth(month: number, period: string): number {
  const now = new Date();
  let baseYear = now.getUTCFullYear();
  let baseMonth = now.getUTCMonth() + 1;
  if (/^\d{4}-\d{2}$/.test(period)) {
    const [pYear, pMonth] = period.split('-').map(Number);
    if (Number.isFinite(pYear) && Number.isFinite(pMonth)) {
      baseYear = pYear;
      baseMonth = pMonth;
    }
  }
  // If base period is Oct-Dec and target month is Jan-Mar, roll into next year
  if (baseMonth >= 10 && month <= 3) return baseYear + 1;
  return baseYear;
}

function parseTargetDateFromSegment(segment: string, period: string): string | undefined {
  // 1. ISO YYYY-MM-DD
  const isoMatch = segment.match(/\b(20\d{2})-(\d{1,2})-(\d{1,2})\b/);
  if (isoMatch) {
    const iso = buildValidatedIsoDate(Number(isoMatch[1]), Number(isoMatch[2]), Number(isoMatch[3]));
    if (iso) return iso;
  }

  // 2. DD/MM/YYYY or DD-MM-YYYY or DD/MM/YY
  const dmyMatch = segment.match(/\b(\d{1,2})[/-](\d{1,2})[/-](\d{2,4})\b/);
  if (dmyMatch) {
    const day = Number(dmyMatch[1]);
    const month = Number(dmyMatch[2]);
    const rawYear = Number(dmyMatch[3]);
    const year = rawYear < 100 ? 2000 + rawYear : rawYear;
    const iso = buildValidatedIsoDate(year, month, day);
    if (iso) return iso;
  }

  // 3. DD/mes, DD-mes, DD de mes [de YYYY]
  const monthPattern = Object.keys(MONTH_NAME_MAP).join('|');
  const namedMonthRegex = new RegExp(
    `\\b(\\d{1,2})\\s*(?:de\\s+|[/\\-.\\s]+)(${monthPattern})(?:\\.?)?(?:\\s*(?:de\\s+|[/\\-.\\s]+)(20\\d{2}|\\d{2}))?\\b`,
    'i',
  );
  const namedMatch = segment.match(namedMonthRegex);
  if (namedMatch) {
    const day = Number(namedMatch[1]);
    const monthKey = namedMatch[2].toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    const month = MONTH_NAME_MAP[monthKey];
    if (month) {
      let year = inferYearForMonth(month, period);
      if (namedMatch[3]) {
        const rawYear = Number(namedMatch[3]);
        year = rawYear < 100 ? 2000 + rawYear : rawYear;
      }
      const iso = buildValidatedIsoDate(year, month, day);
      if (iso) return iso;
    }
  }

  return undefined;
}

function parseHoursNumber(raw: string): number | undefined {
  const num = Number.parseFloat(raw.replace(',', '.'));
  if (!Number.isFinite(num) || num <= 0 || num > 500) return undefined;
  return Number(num.toFixed(2));
}

function parseStatusFromSegment(segment: string): string | undefined {
  const explicitMatch = segment.match(/\b(?:estado|estatus|status)\s*[:=\-]?\s*([a-zA-ZáéíóúñÁÉÍÓÚÑ\s]{3,28}?)(?=[,.;\n]|$)/i);
  const candidate = explicitMatch ? explicitMatch[1].trim() : segment;
  const normalized = candidate.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

  if (/\b(resuelt[ao]|terminad[ao]|completad[ao]|solucionad[ao]|desplegad[ao]|list[ao]|done|resolved)\b/.test(normalized)) {
    return 'Resuelta';
  }
  if (/\b(cerrad[ao]|closed)\b/.test(normalized)) {
    return 'Cerrada';
  }
  if (/\b(en\s+curso|en\s+progreso|in\s+progress|trabajando|en\s+desarrollo)\b/.test(normalized)) {
    return 'En curso';
  }
  if (/\b(cancelad[ao]|descartad[ao]|rechazad[ao]|cancelled|canceled)\b/.test(normalized)) {
    return 'Cancelada';
  }
  if (/\b(en\s+espera|esperando|pausad[ao]|bloquead[ao]|on\s+hold)\b/.test(normalized)) {
    return 'En espera';
  }
  if (explicitMatch && /\b(pendiente|abiert[ao]|por\s+hacer|backlog)\b/.test(normalized)) {
    return 'Pendiente';
  }

  return undefined;
}

function parseClassificationFromSegment(segment: string): StrategicAgreementType | undefined {
  const normalized = segment.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const explicitCtx = /\b(es\s+(una?\s+)?|tipo\s*[:=\-]?|clasificaci[oó]n\s*[:=\-]?|clasificar\s+como|categor[ií]a\s*[:=\-]?)\s*/i;
  if (!explicitCtx.test(segment)) return undefined;

  if (/\b(nuevo\s+proyecto|fuera\s+de\s+alcance|cotizable)\b/.test(normalized)) return 'NUEVO_PROYECTO';
  if (/\b(campus|marketing|landing)\b/.test(normalized)) return 'CAMPUS_MARKETING';
  if (/\b(investigacion|analisis|diagnostico|auditoria)\b/.test(normalized)) return 'INVESTIGACION';
  if (/\b(soporte|consulta)\b/.test(normalized)) return 'SOPORTE_CONSULTA';
  if (/\b(falla|bug|incidencia|mantenimiento)\b/.test(normalized)) return 'FALLA';
  if (/\b(mejora|evolucion|optimizacion)\b/.test(normalized)) return 'MEJORA';
  return undefined;
}

function parseSegmentDeterministic(key: string, segment: string, period: string): LexLatinParsedTicketReply {
  const cleanSegment = segment.replace(/^[\s:;\-–—•*]+/, '').trim();
  const normalized = cleanSegment.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

  const notMine = /\b(no\s+(es\s+mio|me\s+corresponde|se\b|tengo\s+contexto|tengo\s+informacion|lo\s+traigo|lo\s+llevo|es\s+de\s+mi\s+area|esta\s+conmigo)|preguntar\s+a\b|revisar\s+con\b|ver\s+con\b|lo\s+trae\b|lo\s+lleva\b|corresponde\s+a\b)\b/.test(
    normalized,
  );

  if (notMine) {
    return {
      key,
      notMine: true,
      comment: cleanSegment.slice(0, 600) || 'No corresponde al destinatario',
    };
  }

  // Estimate hours
  let estimateHours: number | undefined;
  const estMatch1 = cleanSegment.match(/\b(?:estimaci[oó]n|estimad[ao]s?|est\.?)\s*(?:de\s*)?[:=\-]?\s*(\d+(?:[.,]\d+)?)\s*(?:h|hrs?|horas?)?\b/i);
  const estMatch2 = cleanSegment.match(/\b(\d+(?:[.,]\d+)?)\s*(?:h|hrs?|horas?)\s*(?:estimad[ao]s?|de\s+estimaci[oó]n)\b/i);
  if (estMatch1) estimateHours = parseHoursNumber(estMatch1[1]);
  else if (estMatch2) estimateHours = parseHoursNumber(estMatch2[1]);

  // Worked hours (strip estimate phrase first so we don't double-count)
  let segmentForWorked = cleanSegment;
  if (estMatch1) segmentForWorked = segmentForWorked.replace(estMatch1[0], ' ');
  if (estMatch2) segmentForWorked = segmentForWorked.replace(estMatch2[0], ' ');

  let workedHours: number | undefined;
  const workedExplicit1 = segmentForWorked.match(/\b(?:horas?\s+trabajadas?|tiempo\s+trabajado|dedicadas?|invertidas?|trabaj[eéo]?)\s*[:=\-]?\s*(\d+(?:[.,]\d+)?)\s*(?:h|hrs?|horas?)?\b/i);
  const workedExplicit2 = segmentForWorked.match(/\b(\d+(?:[.,]\d+)?)\s*(?:h|hrs?|horas?)\s*(?:trabajadas?|invertidas?|reales?|dedicadas?)\b/i);
  const workedStandalone = segmentForWorked.match(/\b(\d+(?:[.,]\d+)?)\s*(?:hrs?|horas?|h)\b/i);
  const workedMinutes = segmentForWorked.match(/\b(\d+(?:[.,]\d+)?)\s*(?:min|mins|minutos?)\b/i);

  if (workedExplicit1) workedHours = parseHoursNumber(workedExplicit1[1]);
  else if (workedExplicit2) workedHours = parseHoursNumber(workedExplicit2[1]);
  else if (workedStandalone) workedHours = parseHoursNumber(workedStandalone[1]);
  else if (workedMinutes) {
    const mins = parseHoursNumber(workedMinutes[1]);
    if (mins) workedHours = Number((mins / 60).toFixed(2));
  }

  const targetDate = parseTargetDateFromSegment(cleanSegment, period);
  const status = parseStatusFromSegment(cleanSegment);
  const classification = parseClassificationFromSegment(cleanSegment);

  // Explicit note or full cleaned segment as comment
  const explicitNoteMatch = cleanSegment.match(/\b(?:nota|comentario|detalle|obs(?:ervaci[oó]n)?)\s*[:=\-]\s*(.+)$/i);
  const comment = (explicitNoteMatch ? explicitNoteMatch[1].trim() : cleanSegment).slice(0, 1000) || undefined;

  return {
    key,
    workedHours,
    estimateHours,
    targetDate,
    status,
    classification,
    comment,
    notMine: false,
  };
}

function parseReplyDeterministic(
  cleanReply: string,
  expectedKeys: string[],
  period: string,
): LexLatinParsedTicketReply[] {
  if (!cleanReply.trim()) return [];

  const keyRegex = /\b([A-Z]{2,10}-\d+)\b/gi;
  const matches: Array<{ key: string; index: number; end: number }> = [];
  let m: RegExpExecArray | null;
  while ((m = keyRegex.exec(cleanReply)) !== null) {
    matches.push({ key: m[1].toUpperCase(), index: m.index, end: m.index + m[0].length });
  }

  // If reply didn't repeat the ticket key and only 1 ticket was requested, map whole reply to that ticket
  if (!matches.length) {
    if (expectedKeys.length === 1) {
      return [parseSegmentDeterministic(expectedKeys[0].toUpperCase(), cleanReply, period)];
    }
    return [];
  }

  const byKey = new Map<string, LexLatinParsedTicketReply>();
  for (let i = 0; i < matches.length; i += 1) {
    const current = matches[i];
    const next = matches[i + 1];
    const rawSegment = cleanReply.slice(current.end, next ? next.index : cleanReply.length).trim();
    if (!rawSegment) continue;
    const parsed = parseSegmentDeterministic(current.key, rawSegment, period);
    const existing = byKey.get(current.key);
    if (!existing) {
      byKey.set(current.key, parsed);
    } else {
      byKey.set(current.key, {
        key: current.key,
        workedHours: existing.workedHours ?? parsed.workedHours,
        estimateHours: existing.estimateHours ?? parsed.estimateHours,
        targetDate: existing.targetDate ?? parsed.targetDate,
        status: existing.status ?? parsed.status,
        classification: existing.classification ?? parsed.classification,
        notMine: existing.notMine || parsed.notMine,
        comment: [existing.comment, parsed.comment].filter(Boolean).join(' | ').slice(0, 1000),
      });
    }
  }

  return Array.from(byKey.values());
}

async function enhanceReplyParsingWithOpenAI(
  cleanReply: string,
  expectedTickets: LexLatinFollowUpTicketItem[],
  period: string,
): Promise<LexLatinParsedTicketReply[] | null> {
  try {
    const { client } = await getOpenAIClient();
    const ticketContext = expectedTickets.length
      ? expectedTickets.map((t) => `- ${t.key}: ${t.summary} (estado actual: ${t.status || 'desconocido'})`).join('\n')
      : '(sin lista previa de tickets)';

    const response = await client.chat.completions.create({
      model: 'gpt-4o-mini',
      response_format: { type: 'json_object' },
      temperature: 0.1,
      messages: [
        {
          role: 'system',
          content: `Eres un asistente que extrae actualizaciones estructuradas de tickets Jira a partir de respuestas de correo en español.
Devuelve SOLO un objeto JSON con la forma: { "updates": [ { "key": "MDS-1234", "workedHours": number|null, "estimateHours": number|null, "targetDate": "YYYY-MM-DD"|null, "status": string|null, "classification": "FALLA"|"MEJORA"|"INVESTIGACION"|"NUEVO_PROYECTO"|"CAMPUS_MARKETING"|"SOPORTE_CONSULTA"|null, "comment": string|null, "notMine": boolean } ] }.
Reglas:
- Solo incluye tickets mencionados explícitamente o inequívocamente referenciados de la lista.
- Si el remitente dice que un ticket no es suyo, no le corresponde o que se pregunte a otra persona, marca "notMine": true.
- El periodo de referencia es ${period}. Convierte fechas relativas o en español (ej. "15/dic") a formato ISO YYYY-MM-DD.
- No inventes horas ni fechas que no estén en el correo.`,
        },
        {
          role: 'user',
          content: `Tickets solicitados:\n${ticketContext}\n\nRespuesta del integrante:\n"""\n${cleanReply.slice(0, 6000)}\n"""`,
        },
      ],
    });

    const content = response.choices?.[0]?.message?.content;
    if (!content) return null;
    const parsedJson = JSON.parse(content) as { updates?: unknown };
    if (!Array.isArray(parsedJson.updates)) return null;

    const valid: LexLatinParsedTicketReply[] = [];
    for (const raw of parsedJson.updates) {
      if (!raw || typeof raw !== 'object') continue;
      const item = raw as Record<string, unknown>;
      const key = typeof item.key === 'string' ? item.key.trim().toUpperCase() : '';
      if (!/^[A-Z][A-Z0-9]+-\d+$/.test(key)) continue;

      const workedHours = typeof item.workedHours === 'number' && Number.isFinite(item.workedHours) && item.workedHours > 0 && item.workedHours <= 500
        ? Number(item.workedHours.toFixed(2))
        : undefined;
      const estimateHours = typeof item.estimateHours === 'number' && Number.isFinite(item.estimateHours) && item.estimateHours > 0 && item.estimateHours <= 500
        ? Number(item.estimateHours.toFixed(2))
        : undefined;
      const targetDate = typeof item.targetDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(item.targetDate.trim())
        ? item.targetDate.trim()
        : undefined;
      const status = typeof item.status === 'string' && item.status.trim() ? item.status.trim() : undefined;
      const classification = isValidStrategicAgreementType(item.classification) ? item.classification : undefined;
      const comment = typeof item.comment === 'string' && item.comment.trim() ? item.comment.trim().slice(0, 1000) : undefined;
      const notMine = Boolean(item.notMine);

      valid.push({ key, workedHours, estimateHours, targetDate, status, classification, comment, notMine });
    }
    return valid;
  } catch {
    return null;
  }
}

export async function parseLexLatinFollowUpReply(
  rawReplyText: string,
  expectedTickets: LexLatinFollowUpTicketItem[],
  period: string,
): Promise<LexLatinParsedTicketReply[]> {
  const cleanReply = stripQuotedEmailReply(rawReplyText);
  const expectedKeys = expectedTickets.map((t) => t.key.toUpperCase());
  const deterministic = parseReplyDeterministic(cleanReply, expectedKeys, period);

  // Enhance with OpenAI when available, merging safely with deterministic results
  const aiResults = await enhanceReplyParsingWithOpenAI(cleanReply, expectedTickets, period);
  if (!aiResults || !aiResults.length) {
    return deterministic;
  }

  const merged = new Map<string, LexLatinParsedTicketReply>();
  for (const item of deterministic) {
    merged.set(item.key, { ...item });
  }
  for (const aiItem of aiResults) {
    const existing = merged.get(aiItem.key);
    if (!existing) {
      merged.set(aiItem.key, aiItem);
    } else {
      merged.set(aiItem.key, {
        key: aiItem.key,
        workedHours: existing.workedHours ?? aiItem.workedHours,
        estimateHours: existing.estimateHours ?? aiItem.estimateHours,
        targetDate: existing.targetDate ?? aiItem.targetDate,
        status: existing.status ?? aiItem.status,
        classification: existing.classification ?? aiItem.classification,
        comment: existing.comment || aiItem.comment,
        notMine: existing.notMine || aiItem.notMine,
      });
    }
  }

  return Array.from(merged.values());
}

export async function applyLexLatinReplyToJira(
  request: LexLatinAgentRequestView,
  parsedReplies: LexLatinParsedTicketReply[],
  responderLabel: string,
): Promise<{
  answeredKeys: string[];
  pendingKeys: string[];
  jiraUpdates: LexLatinJiraUpdateResult[];
  updatedKeys: string[];
}> {
  const parsedByKey = new Map(parsedReplies.map((item) => [item.key.toUpperCase(), item]));
  const expectedKeys = Array.from(new Set((request.issueKeys || []).map((k) => k.toUpperCase())));
  const allKeys = Array.from(new Set([...expectedKeys, ...parsedByKey.keys()]));

  const answeredKeys: string[] = [];
  const pendingKeys: string[] = [];
  const jiraUpdates: LexLatinJiraUpdateResult[] = [];
  const updatedKeys: string[] = [];

  for (const key of allKeys) {
    const entry = parsedByKey.get(key);
    if (!entry) {
      if (expectedKeys.includes(key)) {
        pendingKeys.push(key);
      }
      continue;
    }

    if (entry.notMine) {
      if (expectedKeys.includes(key)) {
        pendingKeys.push(key);
      }
      jiraUpdates.push({
        key,
        applied: false,
        fieldsUpdated: [],
        summary: entry.comment
          ? `No corresponde al destinatario: ${entry.comment}`
          : 'Indicado como no corresponde / requiere reenvío.',
      });
      continue;
    }

    const hasActionableData = Boolean(
      entry.workedHours ||
      entry.estimateHours ||
      entry.targetDate ||
      entry.status ||
      entry.classification ||
      entry.comment,
    );

    if (!hasActionableData) {
      if (expectedKeys.includes(key)) {
        pendingKeys.push(key);
      }
      continue;
    }

    answeredKeys.push(key);

    if (request.mode === 'TEST') {
      const plannedFields: string[] = [];
      const plannedNotes: string[] = [];
      if (entry.workedHours) {
        plannedFields.push('worklog');
        plannedNotes.push(`+${entry.workedHours}h`);
      }
      if (entry.estimateHours) {
        plannedFields.push('originalEstimate');
        plannedNotes.push(`estimación ${entry.estimateHours}h`);
      }
      if (entry.targetDate) {
        plannedFields.push('targetDate');
        plannedNotes.push(`fecha objetivo ${entry.targetDate}`);
      }
      if (entry.status) {
        plannedFields.push('status');
        plannedNotes.push(`estado → ${entry.status}`);
      }
      if (entry.classification) {
        plannedFields.push('classification');
        plannedNotes.push(`clasificación → ${STRATEGIC_TYPE_LABELS[entry.classification]}`);
      }
      if (entry.comment) {
        plannedFields.push('comment');
        plannedNotes.push('comentario');
      }

      jiraUpdates.push({
        key,
        applied: false,
        fieldsUpdated: plannedFields,
        summary: `Simulación (TEST — sin cambios en Jira): ${plannedNotes.join(' · ') || 'respuesta registrada'}`,
      });
      continue;
    }

    // LIVE mode: apply to Jira + optional classification override
    const writeResult = await updateJiraIssueFromFollowUp(key, {
      workedHours: entry.workedHours,
      estimateHours: entry.estimateHours,
      targetDate: entry.targetDate,
      status: entry.status,
      comment: entry.comment,
      commentAuthor: responderLabel,
    });

    if (entry.classification) {
      try {
        await upsertLexLatinTicketOverride({
          issueKey: key,
          strategicType: entry.classification,
          updatedBy: responderLabel,
        });
        writeResult.fieldsUpdated.push('classification');
        writeResult.applied = true;
        const label = STRATEGIC_TYPE_LABELS[entry.classification];
        writeResult.summary = writeResult.summary && writeResult.summary !== 'Sin cambios pendientes para Jira.'
          ? `${writeResult.summary} · clasificación → ${label}`
          : `clasificación → ${label}`;
      } catch (err: unknown) {
        const msg = `Clasificación: ${err instanceof Error ? err.message : 'error'}`;
        writeResult.error = writeResult.error ? `${writeResult.error} | ${msg}` : msg;
      }
    }

    jiraUpdates.push(writeResult);
    if (writeResult.applied) {
      updatedKeys.push(key);
    }
  }

  return { answeredKeys, pendingKeys, jiraUpdates, updatedKeys };
}

/**
 * Revisa el buzón IMAP para TODAS las solicitudes abiertas (OPERATIONS_VALIDATION o TICKET_FOLLOWUP),
 * valida remitente + folio, parsea respuestas, aplica cambios a Jira en modo LIVE
 * y refresca el reporte en caché si hubo actualizaciones.
 */
export async function pollLexLatinEmailReplies(fallbackApproverEmail?: string): Promise<PollLexLatinRepliesResult> {
  const account = await getAgentEmailAccount();
  const requests = await getLexLatinAgentRequests();
  const pending = requests.filter(
    (request) =>
      request.status === 'SENT' &&
      (request.type === 'OPERATIONS_VALIDATION' || request.type === 'TICKET_FOLLOWUP' || !request.type),
  );
  if (!pending.length) {
    return { matched: 0, jiraUpdatedCount: 0, requests, report: null };
  }

  const earliest = new Date(Math.min(...pending.map((request) => Date.parse(request.sentAt))));
  earliest.setDate(earliest.getDate() - 1);

  const client = new ImapFlow({
    host: account.imapHost,
    port: account.imapPort,
    secure: account.imapSeguro,
    auth: { user: account.usuario, pass: decryptSecret(account.passwordEncrypted) },
    logger: false,
  });

  let matched = 0;
  let jiraUpdatedCount = 0;
  const updatedKeysByPeriod = new Map<string, Set<string>>();

  try {
    await client.connect();
    const lock = await client.getMailboxLock('INBOX');
    try {
      const uids = await client.search({ since: earliest });
      const recentUids = Array.isArray(uids) ? uids.slice(-250) : [];
      if (!recentUids.length) {
        return { matched: 0, jiraUpdatedCount: 0, requests, report: null };
      }

      for await (const message of client.fetch(recentUids, { uid: true, envelope: true, source: true }, { uid: true })) {
        if (!message.source) continue;
        const parsed = await simpleParser(message.source);
        const from = parsed.from?.value?.[0]?.address?.toLowerCase() || '';
        const subject = parsed.subject || '';
        const subjectUpper = subject.toUpperCase();

        const request = pending.find((item) => {
          if (item.status !== 'SENT') return false;
          if (!subjectUpper.includes(item.folio.toUpperCase())) return false;
          const expectedSender = (item.recipient || fallbackApproverEmail || '').trim().toLowerCase();
          return Boolean(expectedSender && from === expectedSender);
        });
        if (!request) continue;

        const rawBody = parsed.text
          ? parsed.text
          : parsed.html
            ? stripHtmlToPlainText(parsed.html.toString())
            : '';
        const cleanReply = stripQuotedEmailReply(rawBody);
        const expectedTickets: LexLatinFollowUpTicketItem[] = request.tickets?.length
          ? request.tickets
          : (request.issueKeys || []).map((key) => ({ key, summary: key }));

        const parsedReplies = await parseLexLatinFollowUpReply(cleanReply || rawBody, expectedTickets, request.period);
        const responderLabel = request.recipientName || from;
        const appliedResult = await applyLexLatinReplyToJira(request, parsedReplies, responderLabel);

        request.status = 'RESPONDED';
        request.responseAt = parsed.date?.toISOString() || new Date().toISOString();
        request.responseFrom = from;
        request.responseText = (cleanReply || rawBody).trim().slice(0, 12_000);
        request.answeredKeys = appliedResult.answeredKeys;
        request.pendingKeys = appliedResult.pendingKeys;
        request.jiraUpdates = appliedResult.jiraUpdates;

        matched += 1;
        jiraUpdatedCount += appliedResult.updatedKeys.length;

        if (appliedResult.updatedKeys.length > 0) {
          const periodSet = updatedKeysByPeriod.get(request.period) || new Set<string>();
          for (const key of appliedResult.updatedKeys) periodSet.add(key);
          updatedKeysByPeriod.set(request.period, periodSet);
        }
      }
    } finally {
      lock.release();
    }
  } finally {
    await client.logout().catch(() => undefined);
  }

  if (matched) {
    await saveRequests(requests);
  }

  // Refresh cached report snapshot(s) with updated Jira issues so UI reflects changes immediately
  let refreshedReport: LexLatinReportData | null = null;
  for (const [period, keysSet] of updatedKeysByPeriod.entries()) {
    try {
      const cached = await getLexLatinReportSnapshotByPeriod(period);
      if (cached) {
        const updated = await refreshLexLatinReportIssues(cached, Array.from(keysSet));
        await saveLexLatinReportSnapshot(updated);
        refreshedReport = updated;
      }
    } catch (err: unknown) {
      console.error('[LexLatin agent] Failed refreshing cached report after Jira write-back:', err);
    }
  }

  return { matched, jiraUpdatedCount, requests, report: refreshedReport };
}

function escapeHtml(value: string) {
  return value.replace(
    /[&<>"']/g,
    (character) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#039;' })[character] || character,
  );
}
