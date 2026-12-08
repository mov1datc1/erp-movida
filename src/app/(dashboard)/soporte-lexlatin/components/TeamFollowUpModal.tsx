'use client';

import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckSquare,
  Clock3,
  ExternalLink,
  Filter,
  Loader2,
  Mail,
  Search,
  Send,
  ShieldCheck,
  Square,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import type { JiraIssueSnapshot } from '@/types/jiraLexLatin';
import type {
  LexLatinAgentRequestView,
  LexLatinFollowUpTicketItem,
  LexLatinTeamMember,
} from '@/types/lexLatinAgent';
import {
  classifyIssue,
  isDateExpectedForType,
  type TicketClassificationOverrideMap,
} from '@/lib/lexLatinClassification';
import { sendLexLatinTeamFollowUp } from '../actions';
import { TicketTypeBadge } from './TicketClassificationControl';

type QuickFilter = 'ALL' | 'BACKLOG_NO_DATE' | 'NO_HOURS' | 'PENDING_REPLY';

interface TeamFollowUpModalProps {
  open: boolean;
  onClose: () => void;
  period: string;
  periodLabel: string;
  issues: JiraIssueSnapshot[];
  backlogKeys: Set<string>;
  pendingReplyKeys: Set<string>;
  ticketOverrides: TicketClassificationOverrideMap;
  teamMembers: LexLatinTeamMember[];
  initialSelectedKeys: string[];
  excludeRecipientEmail?: string;
  initialCustomMessage?: string;
  onSent: (request: LexLatinAgentRequestView) => void;
}

export default function TeamFollowUpModal({
  open,
  onClose,
  period,
  periodLabel,
  issues,
  backlogKeys,
  pendingReplyKeys,
  ticketOverrides,
  teamMembers,
  initialSelectedKeys,
  excludeRecipientEmail,
  initialCustomMessage,
  onSent,
}: TeamFollowUpModalProps) {
  const [selectedEmail, setSelectedEmail] = useState('');
  const [useCustomEmail, setUseCustomEmail] = useState(false);
  const [customEmail, setCustomEmail] = useState('');
  const [customName, setCustomName] = useState('');
  const [selectedKeys, setSelectedKeys] = useState<string[]>([]);
  const [quickFilter, setQuickFilter] = useState<QuickFilter>('ALL');
  const [search, setSearch] = useState('');
  const [customMessage, setCustomMessage] = useState('');
  const [mode, setMode] = useState<'LIVE' | 'TEST'>('LIVE');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Deduplicate issues by key preserving order
  const uniqueIssues = useMemo(() => {
    const seen = new Set<string>();
    const list: JiraIssueSnapshot[] = [];
    for (const issue of issues) {
      if (!seen.has(issue.key)) {
        seen.add(issue.key);
        list.push(issue);
      }
    }
    return list;
  }, [issues]);

  useEffect(() => {
    if (!open) return;
    setError(null);
    setSearch('');
    setMode('LIVE');
    setCustomMessage(initialCustomMessage || '');
    setSelectedKeys(initialSelectedKeys);

    if (initialSelectedKeys.length > 0 && excludeRecipientEmail) {
      setQuickFilter('PENDING_REPLY');
    } else {
      setQuickFilter('ALL');
    }

    // Pick a default team member, preferring someone other than excludeRecipientEmail
    const excludedLower = (excludeRecipientEmail || '').trim().toLowerCase();
    const preferredMember =
      teamMembers.find((m) => m.email.toLowerCase() !== excludedLower) || teamMembers[0];

    if (preferredMember) {
      setSelectedEmail(preferredMember.email);
      setUseCustomEmail(false);
    } else {
      setSelectedEmail('');
      setUseCustomEmail(true);
    }
    setCustomEmail('');
    setCustomName('');
  }, [open, initialSelectedKeys, excludeRecipientEmail, initialCustomMessage, teamMembers]);

  const effectivePendingSet = useMemo(() => {
    const merged = new Set<string>(pendingReplyKeys);
    if (excludeRecipientEmail) {
      for (const key of initialSelectedKeys) merged.add(key);
    }
    return merged;
  }, [pendingReplyKeys, excludeRecipientEmail, initialSelectedKeys]);

  const classifiedList = useMemo(() => {
    return uniqueIssues.map((issue) => {
      const classified = classifyIssue(issue, ticketOverrides[issue.key] || ticketOverrides[issue.key.toUpperCase()]);
      const isBacklog = backlogKeys.has(issue.key);
      const missingInfo: string[] = [];
      if (isBacklog && !issue.targetDate) {
        if (isDateExpectedForType(classified.strategicType)) {
          missingInfo.push('Fecha objetivo');
        } else {
          missingInfo.push('Definir fecha o alcance');
        }
      }
      if (issue.timeWorkedHours <= 0) {
        missingInfo.push('Horas trabajadas');
      }
      if (!issue.assignee) {
        missingInfo.push('Responsable');
      }
      return { issue, classified, isBacklog, missingInfo };
    });
  }, [uniqueIssues, ticketOverrides, backlogKeys]);

  const filterCounts = useMemo(() => {
    let backlogNoDate = 0;
    let noHours = 0;
    let pendingReply = 0;
    for (const item of classifiedList) {
      if (item.isBacklog && !item.issue.targetDate) backlogNoDate++;
      if (item.issue.timeWorkedHours <= 0) noHours++;
      if (effectivePendingSet.has(item.issue.key)) pendingReply++;
    }
    return {
      ALL: classifiedList.length,
      BACKLOG_NO_DATE: backlogNoDate,
      NO_HOURS: noHours,
      PENDING_REPLY: pendingReply,
    };
  }, [classifiedList, effectivePendingSet]);

  const filteredIssues = useMemo(() => {
    const q = search.trim().toLowerCase();
    return classifiedList.filter((item) => {
      if (quickFilter === 'BACKLOG_NO_DATE' && !(item.isBacklog && !item.issue.targetDate)) return false;
      if (quickFilter === 'NO_HOURS' && item.issue.timeWorkedHours > 0) return false;
      if (quickFilter === 'PENDING_REPLY' && !effectivePendingSet.has(item.issue.key)) return false;
      if (!q) return true;
      return (
        item.issue.key.toLowerCase().includes(q) ||
        item.issue.summary.toLowerCase().includes(q) ||
        item.issue.status.toLowerCase().includes(q) ||
        (item.issue.assignee || '').toLowerCase().includes(q)
      );
    });
  }, [classifiedList, quickFilter, effectivePendingSet, search]);

  if (!open) return null;

  const selectedSet = new Set(selectedKeys);

  const toggleKey = (key: string) => {
    setSelectedKeys((prev) =>
      prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key],
    );
  };

  const selectFiltered = () => {
    setSelectedKeys((prev) => {
      const next = new Set(prev);
      for (const item of filteredIssues) next.add(item.issue.key);
      return Array.from(next);
    });
  };

  const clearSelection = () => setSelectedKeys([]);

  const activeRecipientEmail = useCustomEmail ? customEmail.trim() : selectedEmail.trim();
  const activeMember = teamMembers.find((m) => m.email.toLowerCase() === activeRecipientEmail.toLowerCase());
  const activeRecipientName = useCustomEmail
    ? customName.trim() || undefined
    : activeMember?.name;

  const handleSubmit = async () => {
    setError(null);
    if (!activeRecipientEmail || !activeRecipientEmail.includes('@')) {
      setError('Selecciona un integrante del equipo o ingresa un correo electrónico válido.');
      return;
    }
    if (selectedKeys.length === 0) {
      setError('Selecciona al menos un ticket para solicitar actualización.');
      return;
    }

    const ticketsPayload: LexLatinFollowUpTicketItem[] = selectedKeys
      .map((key) => classifiedList.find((item) => item.issue.key === key))
      .filter((item): item is NonNullable<typeof item> => Boolean(item))
      .map(({ issue, classified, missingInfo }) => ({
        key: issue.key,
        summary: issue.summary,
        status: issue.status,
        issueType: classified.strategicTypeLabel,
        missingInfo: missingInfo.length ? missingInfo : ['Estatus actual y confirmación'],
      }));

    setSending(true);
    const result = await sendLexLatinTeamFollowUp({
      period,
      recipientEmail: activeRecipientEmail,
      recipientName: activeRecipientName,
      customMessage: customMessage.trim() || undefined,
      mode,
      tickets: ticketsPayload,
    });
    setSending(false);

    if (!result.success || !result.data) {
      setError(result.error || 'No fue posible enviar la solicitud al integrante.');
      return;
    }

    onSent(result.data);
    onClose();
  };

  const excludedLower = (excludeRecipientEmail || '').trim().toLowerCase();

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#00015c]/55 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="team-followup-modal-title"
    >
      <div className="flex max-h-[92vh] w-full max-w-4xl flex-col overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-2xl">
        {/* Header */}
        <div className="flex items-start justify-between gap-4 bg-gradient-to-r from-[#00015c] to-[#0070c0] px-6 py-5 text-white">
          <div>
            <div className="flex items-center gap-2 text-[11px] font-bold uppercase tracking-[0.16em] text-[#58b7ff]">
              <Mail className="h-3.5 w-3.5" />
              Seguimiento dirigido por correo · {periodLabel}
            </div>
            <h3 id="team-followup-modal-title" className="mt-1 text-xl font-black tracking-tight">
              {excludeRecipientEmail
                ? 'Reenviar tickets pendientes a otro integrante'
                : 'Solicitar actualización al equipo'}
            </h3>
            <p className="mt-1 text-xs text-blue-100/90">
              Selecciona tickets específicos y el integrante responsable. Al responder el correo, el agente concilia la información y actualiza Jira automáticamente.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl p-1.5 text-white/80 hover:bg-white/10 hover:text-white transition-colors"
            aria-label="Cerrar modal"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 space-y-5 overflow-y-auto px-6 py-5 bg-[#f4f7fc]/60">
          {error && (
            <div className="flex items-center gap-2 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs font-semibold text-red-700">
              <AlertTriangle className="h-4 w-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {/* 1. Destinatario */}
          <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
              <label className="flex items-center gap-2 text-xs font-extrabold uppercase tracking-wider text-[#00015c]">
                <Users className="h-4 w-4 text-[#0070c0]" />
                1. Integrante destinatario
              </label>
              <button
                type="button"
                onClick={() => setUseCustomEmail((prev) => !prev)}
                className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[11px] font-bold transition-colors ${
                  useCustomEmail
                    ? 'border-[#0070c0] bg-[#eef4fb] text-[#00015c]'
                    : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                }`}
              >
                <UserPlus className="h-3.5 w-3.5" />
                {useCustomEmail ? 'Elegir del directorio' : 'Ingresar correo manual'}
              </button>
            </div>

            {!useCustomEmail ? (
              <div className="space-y-3">
                {teamMembers.length > 0 ? (
                  <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                    {teamMembers.map((member) => {
                      const isSelected = selectedEmail.toLowerCase() === member.email.toLowerCase();
                      const isPrevious = Boolean(excludedLower && member.email.toLowerCase() === excludedLower);
                      return (
                        <button
                          key={member.email}
                          type="button"
                          onClick={() => setSelectedEmail(member.email)}
                          className={`flex items-start justify-between gap-2 rounded-xl border p-3 text-left transition-all ${
                            isSelected
                              ? 'border-[#0070c0] bg-[#eef4fb] ring-2 ring-[#58b7ff]/40'
                              : 'border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50/70'
                          }`}
                        >
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5">
                              <span className="truncate text-xs font-bold text-[#0a0b2e]">
                                {member.name}
                              </span>
                              {isPrevious && (
                                <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[9px] font-bold uppercase text-amber-800 shrink-0">
                                  Anterior
                                </span>
                              )}
                            </div>
                            <p className="truncate text-[11px] text-slate-500 mt-0.5">{member.email}</p>
                            {member.role && (
                              <span className="mt-1 inline-block rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-600">
                                {member.role}
                              </span>
                            )}
                          </div>
                          {isSelected && (
                            <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[#0070c0] text-white">
                              <Check className="h-3 w-3" />
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                ) : (
                  <p className="text-xs text-slate-500">
                    No se encontraron integrantes precargados. Usa &ldquo;Ingresar correo manual&rdquo;.
                  </p>
                )}
              </div>
            ) : (
              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label className="block text-[11px] font-bold text-slate-600 mb-1">
                    Correo electrónico *
                  </label>
                  <input
                    type="email"
                    value={customEmail}
                    onChange={(e) => setCustomEmail(e.target.value)}
                    placeholder="nombre@movidatci.com"
                    className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 focus:border-[#0070c0] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-600 mb-1">
                    Nombre (opcional)
                  </label>
                  <input
                    type="text"
                    value={customName}
                    onChange={(e) => setCustomName(e.target.value)}
                    placeholder="Ej. Ricardo López"
                    className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 focus:border-[#0070c0] focus:outline-none"
                  />
                </div>
              </div>
            )}
          </div>

          {/* 2. Selector de Tickets */}
          <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Filter className="h-4 w-4 text-[#0070c0]" />
                <span className="text-xs font-extrabold uppercase tracking-wider text-[#00015c]">
                  2. Tickets a consultar
                </span>
                <span className="rounded-full bg-[#00015c] px-2.5 py-0.5 text-[11px] font-bold text-white">
                  {selectedKeys.length} seleccionado(s)
                </span>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={selectFiltered}
                  className="text-[11px] font-bold text-[#0070c0] hover:underline"
                >
                  Seleccionar filtrados ({filteredIssues.length})
                </button>
                <span className="text-slate-300">|</span>
                <button
                  type="button"
                  onClick={clearSelection}
                  className="text-[11px] font-semibold text-slate-500 hover:text-slate-800"
                >
                  Limpiar
                </button>
              </div>
            </div>

            {/* Quick filters + search */}
            <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex flex-wrap gap-1.5">
                {(
                  [
                    { id: 'ALL', label: `Todos (${filterCounts.ALL})` },
                    { id: 'BACKLOG_NO_DATE', label: `Backlog sin fecha (${filterCounts.BACKLOG_NO_DATE})` },
                    { id: 'NO_HOURS', label: `Sin horas trabajadas (${filterCounts.NO_HOURS})` },
                    { id: 'PENDING_REPLY', label: `Pendientes de respuesta (${filterCounts.PENDING_REPLY})` },
                  ] as Array<{ id: QuickFilter; label: string }>
                ).map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setQuickFilter(tab.id)}
                    className={`rounded-lg px-2.5 py-1.5 text-[11px] font-bold transition-colors ${
                      quickFilter === tab.id
                        ? 'bg-[#00015c] text-white shadow-sm'
                        : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>

              <div className="relative w-full sm:w-56">
                <Search className="absolute left-3 top-2 h-3.5 w-3.5 text-slate-400" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Buscar MDS-... o título"
                  className="w-full rounded-xl border border-slate-200 bg-white py-1.5 pl-8 pr-3 text-xs text-slate-800 placeholder-slate-400 focus:border-[#0070c0] focus:outline-none"
                />
              </div>
            </div>

            {/* Ticket checklist */}
            <div className="max-h-60 overflow-y-auto rounded-xl border border-slate-200 divide-y divide-slate-100">
              {filteredIssues.length === 0 ? (
                <div className="py-8 text-center text-xs text-slate-500">
                  No hay tickets que coincidan con este filtro.
                </div>
              ) : (
                filteredIssues.map(({ issue, classified, isBacklog, missingInfo }) => {
                  const checked = selectedSet.has(issue.key);
                  return (
                    <label
                      key={issue.key}
                      className={`flex cursor-pointer items-start gap-3 px-3.5 py-2.5 transition-colors ${
                        checked ? 'bg-[#eef4fb]/80' : 'bg-white hover:bg-slate-50'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={(e) => {
                          e.preventDefault();
                          toggleKey(issue.key);
                        }}
                        className="mt-0.5 text-[#0070c0] shrink-0"
                        aria-label={`Seleccionar ${issue.key}`}
                      >
                        {checked ? (
                          <CheckSquare className="h-4 w-4 text-[#00015c]" />
                        ) : (
                          <Square className="h-4 w-4 text-slate-300" />
                        )}
                      </button>

                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="font-mono text-xs font-extrabold text-[#0070c0]">
                            {issue.key}
                          </span>
                          <TicketTypeBadge
                            type={classified.strategicType}
                            isManual={classified.isManualOverride}
                            compact
                          />
                          <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-600">
                            {issue.status}
                          </span>
                          {isBacklog && (
                            <span className="rounded-full bg-amber-50 border border-amber-200 px-2 py-0.5 text-[10px] font-bold text-amber-800">
                              Backlog
                            </span>
                          )}
                          {effectivePendingSet.has(issue.key) && (
                            <span className="inline-flex items-center gap-0.5 rounded-full bg-orange-50 border border-orange-200 px-2 py-0.5 text-[10px] font-bold text-orange-700">
                              <Clock3 className="h-2.5 w-2.5" />
                              Pendiente
                            </span>
                          )}
                          <a
                            href={issue.url}
                            target="_blank"
                            rel="noreferrer"
                            onClick={(e) => e.stopPropagation()}
                            className="ml-auto text-slate-400 hover:text-[#0070c0]"
                            title="Abrir en Jira"
                          >
                            <ExternalLink className="h-3 w-3" />
                          </a>
                        </div>
                        <p className="mt-1 text-xs font-medium text-slate-800 line-clamp-2">
                          {issue.summary}
                        </p>
                        <div className="mt-1 flex flex-wrap items-center gap-2 text-[10px] text-slate-500">
                          <span>Horas mes: {issue.timeWorkedHours > 0 ? `${issue.timeWorkedHours} h` : '—'}</span>
                          <span>·</span>
                          <span>Asignado: {issue.assignee || 'Sin asignar'}</span>
                          {missingInfo.length > 0 && (
                            <>
                              <span>·</span>
                              <span className="font-semibold text-amber-700">
                                Falta: {missingInfo.join(', ')}
                              </span>
                            </>
                          )}
                        </div>
                      </div>
                    </label>
                  );
                })
              )}
            </div>
          </div>

          {/* 3. Instrucciones y Modo */}
          <div className="grid gap-4 md:grid-cols-[1.4fr_1fr]">
            <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
              <label className="block text-xs font-extrabold uppercase tracking-wider text-[#00015c] mb-2">
                3. Nota o instrucciones adicionales (opcional)
              </label>
              <textarea
                rows={3}
                value={customMessage}
                onChange={(e) => setCustomMessage(e.target.value)}
                placeholder="Ej. Por favor confírmame horas invertidas, si algún ticket es mejora o ya quedó resuelto para cerrar el reporte mensual."
                className="w-full rounded-xl border border-slate-200 bg-slate-50/50 px-3 py-2 text-xs text-slate-800 placeholder-slate-400 focus:border-[#0070c0] focus:bg-white focus:outline-none"
              />
            </div>

            <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm flex flex-col justify-between gap-3">
              <div>
                <span className="block text-xs font-extrabold uppercase tracking-wider text-[#00015c] mb-2">
                  Modo de ejecución
                </span>
                <div className="space-y-2">
                  <button
                    type="button"
                    onClick={() => setMode('LIVE')}
                    className={`w-full rounded-xl border p-2.5 text-left transition-all ${
                      mode === 'LIVE'
                        ? 'border-emerald-500 bg-emerald-50/70 text-emerald-950'
                        : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold flex items-center gap-1.5">
                        <ShieldCheck className="h-3.5 w-3.5 text-emerald-600" />
                        Producción — actualiza Jira y reporte
                      </span>
                      {mode === 'LIVE' && <Check className="h-3.5 w-3.5 text-emerald-600" />}
                    </div>
                    <p className="mt-0.5 text-[10px] opacity-80">
                      Al recibir respuesta por correo, registra horas, fecha, estatus y comentarios en Jira.
                    </p>
                  </button>

                  <button
                    type="button"
                    onClick={() => setMode('TEST')}
                    className={`w-full rounded-xl border p-2.5 text-left transition-all ${
                      mode === 'TEST'
                        ? 'border-[#0070c0] bg-[#eef4fb] text-[#00015c]'
                        : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold">Prueba — solo simula</span>
                      {mode === 'TEST' && <Check className="h-3.5 w-3.5 text-[#0070c0]" />}
                    </div>
                    <p className="mt-0.5 text-[10px] opacity-80">
                      Envía el correo y parsea la respuesta sin modificar Jira.
                    </p>
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 bg-white px-6 py-4">
          <div className="text-xs text-slate-500">
            {activeRecipientEmail ? (
              <span>
                Para:{' '}
                <strong className="text-[#00015c]">
                  {activeRecipientName ? `${activeRecipientName} (${activeRecipientEmail})` : activeRecipientEmail}
                </strong>{' '}
                · {selectedKeys.length} ticket(s)
              </span>
            ) : (
              <span>Selecciona un destinatario y los tickets a consultar.</span>
            )}
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              disabled={sending}
              className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-bold text-slate-600 hover:bg-slate-50 disabled:opacity-50"
            >
              Cancelar
            </button>
            <button
              type="button"
              onClick={handleSubmit}
              disabled={sending || selectedKeys.length === 0 || !activeRecipientEmail}
              className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-[#00015c] to-[#0070c0] px-5 py-2 text-xs font-bold text-white shadow-md hover:opacity-95 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {sending ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Send className="h-3.5 w-3.5" />
              )}
              {sending
                ? 'Enviando solicitud…'
                : `Enviar correo (${selectedKeys.length} ticket${selectedKeys.length === 1 ? '' : 's'})`}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
