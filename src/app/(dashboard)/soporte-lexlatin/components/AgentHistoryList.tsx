'use client';

import {
  AlertTriangle,
  Bot,
  CheckCircle2,
  Clock3,
  Forward,
  Info,
  Mail,
  Send,
  User,
} from 'lucide-react';
import type { LexLatinAgentRequestView } from '@/types/lexLatinAgent';

interface AgentHistoryListProps {
  requests: LexLatinAgentRequestView[];
  onForwardPending: (keys: string[], previousRecipientEmail: string, folio: string) => void;
}

function getRequestTypeMeta(type?: LexLatinAgentRequestView['type']) {
  switch (type) {
    case 'FINAL_DELIVERY':
      return {
        label: 'Entrega final',
        badge: 'bg-emerald-50 text-emerald-800 border-emerald-200',
      };
    case 'DELIVERY_APPROVAL':
      return {
        label: 'Aprobación de entrega',
        badge: 'bg-indigo-50 text-indigo-800 border-indigo-200',
      };
    case 'TICKET_FOLLOWUP':
      return {
        label: 'Seguimiento a equipo',
        badge: 'bg-[#eef4fb] text-[#00015c] border-[#0070c0]/25',
      };
    default:
      return {
        label: 'Validación operativa',
        badge: 'bg-sky-50 text-sky-900 border-sky-200',
      };
  }
}

export default function AgentHistoryList({
  requests,
  onForwardPending,
}: AgentHistoryListProps) {
  if (!requests.length) return null;

  return (
    <div className="mt-5 space-y-3">
      <h4 className="text-xs font-bold text-slate-500 uppercase tracking-wider">
        Historial de solicitudes del agente ({requests.length})
      </h4>

      {requests.slice(0, 10).map((request) => {
        const smtpRejected = request.smtpRejected || [];
        const smtpAccepted = request.smtpAccepted || [];
        const acceptedBySmtp = Boolean(request.messageId) && smtpRejected.length === 0;
        const typeMeta = getRequestTypeMeta(request.type);
        const recipientLabel = request.recipientName
          ? `${request.recipientName} (${request.recipient})`
          : request.recipient;

        const ticketItems = request.tickets && request.tickets.length > 0
          ? request.tickets
          : (request.issueKeys || []).map((key) => ({ key, summary: '' }));

        const jiraUpdates = request.jiraUpdates || [];
        const appliedUpdates = jiraUpdates.filter((u) => u.applied && !u.error);
        const simulatedUpdates = jiraUpdates.filter((u) => !u.applied && !u.error);
        const failedUpdates = jiraUpdates.filter((u) => Boolean(u.error));

        const answeredSet = new Set((request.answeredKeys || []).map((k) => k.toUpperCase()));
        const pendingKeys = request.pendingKeys || [];
        const canFollowUp =
          request.type === 'TICKET_FOLLOWUP' ||
          request.type === 'OPERATIONS_VALIDATION' ||
          !request.type;

        return (
          <article
            key={request.id}
            className="rounded-2xl border border-slate-200 bg-white p-4 hover:border-slate-300 transition-colors space-y-3"
          >
            {/* Top row */}
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <span
                  className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase ${
                    request.mode === 'LIVE'
                      ? 'bg-[#00015c] text-white'
                      : 'bg-slate-100 text-slate-700'
                  }`}
                >
                  {request.mode === 'LIVE' ? 'Producción' : 'Prueba'}
                </span>
                <span
                  className={`px-2 py-0.5 rounded border text-[10px] font-bold ${typeMeta.badge}`}
                >
                  {typeMeta.label}
                </span>
                <span className="font-mono text-xs font-extrabold text-[#0a0b2e]">
                  {request.folio}
                </span>
                <span className="inline-flex items-center gap-1 text-xs font-semibold text-slate-700">
                  <User className="h-3.5 w-3.5 text-[#0070c0]" />
                  {recipientLabel}
                </span>
                <span className="text-xs text-slate-500">
                  · {new Date(request.sentAt).toLocaleString('es-MX', { timeZone: 'America/Mexico_City' })}
                </span>
              </div>

              <span
                className={`inline-flex items-center gap-1 rounded-full px-3 py-1 text-xs font-bold ${
                  request.status === 'RESPONDED' || request.status === 'DELIVERED' || request.status === 'APPROVED'
                    ? 'bg-emerald-100 text-emerald-800'
                    : request.status === 'ERROR'
                    ? 'bg-red-100 text-red-700'
                    : acceptedBySmtp
                    ? 'bg-[#eef4fb] text-[#00015c]'
                    : 'bg-amber-100 text-amber-800'
                }`}
              >
                {request.status === 'RESPONDED' ? (
                  <>
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    Respuesta recibida
                  </>
                ) : request.status === 'DELIVERED' ? (
                  <>
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    Entregado
                  </>
                ) : request.status === 'APPROVED' ? (
                  <>
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    Aprobado
                  </>
                ) : request.status === 'ERROR' ? (
                  <>
                    <AlertTriangle className="h-3.5 w-3.5" />
                    Error de envío
                  </>
                ) : acceptedBySmtp ? (
                  <>
                    <Mail className="h-3.5 w-3.5" />
                    Enviado · Esperando respuesta
                  </>
                ) : (
                  <>
                    <Clock3 className="h-3.5 w-3.5" />
                    Esperando evidencia SMTP
                  </>
                )}
              </span>
            </div>

            {/* Selected tickets pills */}
            {ticketItems.length > 0 && (
              <div className="space-y-1.5">
                <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                  Tickets incluidos ({ticketItems.length})
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {ticketItems.map((ticket) => {
                    const keyUpper = ticket.key.toUpperCase();
                    const isAnswered = answeredSet.has(keyUpper);
                    const isPending = pendingKeys.some((k) => k.toUpperCase() === keyUpper);
                    const pillTone = isAnswered
                      ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                      : isPending && request.status === 'RESPONDED'
                      ? 'border-amber-200 bg-amber-50 text-amber-800'
                      : 'border-slate-200 bg-slate-50 text-slate-700';

                    return (
                      <span
                        key={ticket.key}
                        title={ticket.summary || ticket.key}
                        className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-bold ${pillTone}`}
                      >
                        <span className="font-mono">{ticket.key}</span>
                        {ticket.summary && (
                          <span className="max-w-[200px] truncate font-normal opacity-85">
                            · {ticket.summary}
                          </span>
                        )}
                      </span>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Jira update results & pending keys */}
            {(appliedUpdates.length > 0 ||
              simulatedUpdates.length > 0 ||
              failedUpdates.length > 0 ||
              (pendingKeys.length > 0 && request.status === 'RESPONDED')) && (
              <div className="space-y-2 rounded-xl border border-slate-200 bg-[#f4f7fc]/70 p-3">
                {appliedUpdates.length > 0 && (
                  <div className="space-y-1">
                    <p className="flex items-center gap-1.5 text-[11px] font-extrabold uppercase tracking-wider text-emerald-800">
                      <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
                      Actualizados en Jira ({appliedUpdates.length})
                    </p>
                    <div className="flex flex-wrap gap-1.5">
                      {appliedUpdates.map((upd) => (
                        <span
                          key={`${upd.key}-ok`}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-[11px] text-emerald-900"
                        >
                          <strong className="font-mono">{upd.key}</strong>
                          <span>
                            {upd.fieldsUpdated.length > 0
                              ? `${upd.fieldsUpdated.join(', ')} — ${upd.summary}`
                              : upd.summary}
                          </span>
                        </span>
                      ))}
                    </div>
                  </div>
                )}

                {simulatedUpdates.length > 0 && (
                  <div className="space-y-1">
                    <p className="flex items-center gap-1.5 text-[11px] font-extrabold uppercase tracking-wider text-[#0070c0]">
                      <Info className="h-3.5 w-3.5 text-[#0070c0]" />
                      Simulación registrada sin modificar Jira ({simulatedUpdates.length})
                    </p>
                    <div className="flex flex-wrap gap-1.5">
                      {simulatedUpdates.map((upd) => (
                        <span
                          key={`${upd.key}-sim`}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-[#0070c0]/25 bg-[#eef4fb] px-2.5 py-1 text-[11px] text-[#00015c]"
                        >
                          <strong className="font-mono">{upd.key}</strong>
                          <span>{upd.summary}</span>
                        </span>
                      ))}
                    </div>
                  </div>
                )}

                {failedUpdates.length > 0 && (
                  <div className="space-y-1">
                    <p className="flex items-center gap-1.5 text-[11px] font-extrabold uppercase tracking-wider text-red-700">
                      <AlertTriangle className="h-3.5 w-3.5 text-red-600" />
                      Error al actualizar en Jira ({failedUpdates.length})
                    </p>
                    <div className="flex flex-wrap gap-1.5">
                      {failedUpdates.map((upd) => (
                        <span
                          key={`${upd.key}-err`}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-red-200 bg-red-50 px-2.5 py-1 text-[11px] text-red-800"
                        >
                          <strong className="font-mono">{upd.key}</strong>
                          <span>{upd.error}</span>
                        </span>
                      ))}
                    </div>
                  </div>
                )}

                {pendingKeys.length > 0 && (
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-slate-200/80">
                    <div className="space-y-1">
                      <p className="flex items-center gap-1.5 text-[11px] font-extrabold uppercase tracking-wider text-amber-800">
                        <Clock3 className="h-3.5 w-3.5 text-amber-600" />
                        Sin respuesta / no corresponden ({pendingKeys.length})
                      </p>
                      <div className="flex flex-wrap gap-1.5">
                        {pendingKeys.map((key) => (
                          <span
                            key={`${key}-pending`}
                            className="inline-flex items-center rounded-full border border-amber-200 bg-amber-50 px-2.5 py-0.5 font-mono text-[11px] font-bold text-amber-900"
                          >
                            {key}
                          </span>
                        ))}
                      </div>
                    </div>

                    {canFollowUp && (
                      <button
                        type="button"
                        onClick={() =>
                          onForwardPending(pendingKeys, request.recipient, request.folio)
                        }
                        className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-[#00015c] to-[#0070c0] px-3.5 py-2 text-xs font-bold text-white shadow-sm hover:opacity-95 transition-opacity"
                      >
                        <Forward className="h-3.5 w-3.5" />
                        Reenviar pendientes a otro integrante ({pendingKeys.length})
                      </button>
                    )}
                  </div>
                )}
              </div>
            )}

            {/* Quick forward action when SENT with pendingKeys (before reply arrives) */}
            {canFollowUp &&
              request.status === 'SENT' &&
              (pendingKeys.length > 0 || request.issueKeys.length > 0) && (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-dashed border-slate-200 bg-slate-50/70 px-3 py-2">
                  <span className="text-[11px] text-slate-600 flex items-center gap-1.5">
                    <Bot className="h-3.5 w-3.5 text-[#0070c0]" />
                    ¿Necesitas consultar estos tickets con otro integrante?
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      onForwardPending(
                        pendingKeys.length > 0 ? pendingKeys : request.issueKeys,
                        request.recipient,
                        request.folio,
                      )
                    }
                    className="inline-flex items-center gap-1.5 rounded-lg border border-[#0070c0]/30 bg-white px-3 py-1 text-[11px] font-bold text-[#00015c] hover:bg-[#eef4fb] transition-colors"
                  >
                    <Send className="h-3 w-3 text-[#0070c0]" />
                    {pendingKeys.length > 0
                      ? `Reenviar pendientes (${pendingKeys.length})`
                      : 'Reenviar selección'}
                  </button>
                </div>
              )}

            {/* Response text */}
            {request.responseText && (
              <div className="whitespace-pre-wrap rounded-xl bg-emerald-50/60 border border-emerald-200/80 p-3 text-xs text-slate-800 font-mono max-h-44 overflow-y-auto">
                {request.responseText}
              </div>
            )}

            {/* SMTP Metadata (compact collapsible) */}
            <details className="group">
              <summary className="cursor-pointer list-none text-[11px] font-semibold text-slate-400 hover:text-slate-600">
                Ver detalle técnico SMTP ({smtpAccepted.length ? smtpAccepted.join(', ') : request.recipient})
              </summary>
              <dl className="mt-2 grid gap-2 rounded-lg bg-slate-50 p-3 text-xs text-slate-600 sm:grid-cols-2">
                <div>
                  <dt className="font-bold text-slate-700">Remitente</dt>
                  <dd>{request.sender || 'agente.soporte@movidatci.com'}</dd>
                </div>
                <div>
                  <dt className="font-bold text-slate-700">Aceptado para</dt>
                  <dd>{smtpAccepted.length ? smtpAccepted.join(', ') : request.recipient}</dd>
                </div>
                <div className="sm:col-span-2">
                  <dt className="font-bold text-slate-700">Message-ID</dt>
                  <dd className="break-all font-mono">{request.messageId || 'No registrado'}</dd>
                </div>
                {request.smtpResponse && (
                  <div className="sm:col-span-2">
                    <dt className="font-bold text-slate-700">Respuesta SMTP</dt>
                    <dd className="break-words font-mono">{request.smtpResponse}</dd>
                  </div>
                )}
                {smtpRejected.length > 0 && (
                  <div className="sm:col-span-2 text-red-700">
                    <dt className="font-bold">Rechazado para</dt>
                    <dd>{smtpRejected.join(', ')}</dd>
                  </div>
                )}
              </dl>
            </details>
          </article>
        );
      })}
    </div>
  );
}
