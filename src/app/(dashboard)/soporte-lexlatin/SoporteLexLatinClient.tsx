'use client';

import { useEffect, useMemo, useState, Fragment, type ReactNode } from 'react';
import Link from 'next/link';
import {
  AlertTriangle,
  BarChart3,
  Bot,
  CalendarDays,
  CheckCircle2,
  CheckSquare,
  ChevronDown,
  ChevronRight,
  Clock3,
  FileSpreadsheet,
  FileText,
  GitBranch,
  GitFork,
  Layers,
  Loader2,
  MailCheck,
  Printer,
  RefreshCw,
  Search,
  Send,
  Settings2,
  ShieldCheck,
  Square,
  TicketCheck,
  User,
  Users,
} from 'lucide-react';
import { Bar, BarChart, CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import {
  checkLexLatinValidationReplies,
  deleteLexLatinTicketOverride,
  executeLexLatinFinalDelivery,
  loadCachedLexLatinReport,
  loadLexLatinAgentRequests,
  loadLexLatinTeamMembers,
  loadLexLatinTicketOverrides,
  saveLexLatinTicketOverride,
  sendLexLatinDeliveryApproval,
  sendLexLatinValidation,
  syncLexLatinMonthlyReport,
} from './actions';
import type { JiraIssueSnapshot, JiraLexLatinConfigView, LexLatinReportData } from '@/types/jiraLexLatin';
import type PptxGenJS from 'pptxgenjs';
import type { LexLatinAgentRequestView, LexLatinTeamMember } from '@/types/lexLatinAgent';
import StrategicBreakdownView from './components/StrategicBreakdownView';
import TicketClassificationControl, { TargetDateCell } from './components/TicketClassificationControl';
import TeamFollowUpModal from './components/TeamFollowUpModal';
import AgentHistoryList from './components/AgentHistoryList';
import {
  calculateStrategicBreakdown,
  classifyIssue,
  isDateExpectedForType,
  STRATEGIC_TYPE_SHORT_LABELS,
  type LexLatinAreaType,
  type StrategicAgreementType,
  type TicketClassificationOverrideMap,
} from '@/lib/lexLatinClassification';

export default function SoporteLexLatinClient({
  initialConfig,
  defaultPeriod,
}: {
  initialConfig: JiraLexLatinConfigView | null;
  defaultPeriod: string;
}) {
  const [period, setPeriod] = useState(defaultPeriod);
  const [report, setReport] = useState<LexLatinReportData | null>(null);
  const [syncing, setSyncing] = useState(false);
  const [exporting, setExporting] = useState<'xlsx' | 'pptx' | null>(null);
  const [feedback, setFeedback] = useState<{ success: boolean; message: string } | null>(null);
  const [agentRequests, setAgentRequests] = useState<LexLatinAgentRequestView[]>([]);
  const [agentBusy, setAgentBusy] = useState<'send' | 'check' | 'test' | 'delivery' | 'final' | null>(null);
  const [ticketOverrides, setTicketOverrides] = useState<TicketClassificationOverrideMap>({});
  const [savingOverrideKey, setSavingOverrideKey] = useState<string | null>(null);
  const [teamMembers, setTeamMembers] = useState<LexLatinTeamMember[]>([]);
  const [selectedBacklogKeys, setSelectedBacklogKeys] = useState<string[]>([]);
  const [followUpModal, setFollowUpModal] = useState<{
    open: boolean;
    initialKeys: string[];
    excludeEmail?: string;
    customMessage?: string;
  }>({ open: false, initialKeys: [] });

  const ready = Boolean(initialConfig?.activa && initialConfig.tokenConfigured);

  useEffect(() => {
    let active = true;
    Promise.all([
      loadLexLatinAgentRequests(),
      loadCachedLexLatinReport(),
      loadLexLatinTeamMembers(),
      loadLexLatinTicketOverrides(),
    ]).then(([requestsResult, reportResult, membersResult, overridesResult]) => {
      if (!active) return;
      if (requestsResult.success && requestsResult.data) setAgentRequests(requestsResult.data);
      if (reportResult.success && reportResult.data) {
        setReport(reportResult.data);
        setPeriod(reportResult.data.period);
      }
      if (membersResult.success && membersResult.data) setTeamMembers(membersResult.data);
      if (overridesResult.success && overridesResult.data) setTicketOverrides(overridesResult.data);
    });
    return () => {
      active = false;
    };
  }, []);

  const handledIssues = useMemo(
    () =>
      report?.issues.filter((issue) => {
        const month = report.period;
        return (
          dateKeyInMexico(issue.updatedAt)?.startsWith(month) ||
          dateKeyInMexico(issue.createdAt)?.startsWith(month) ||
          (issue.resolvedAt && dateKeyInMexico(issue.resolvedAt)?.startsWith(month))
        );
      }) || [],
    [report],
  );

  const allSelectableIssues = useMemo(() => {
    if (!report) return [];
    const seen = new Set<string>();
    const combined: JiraIssueSnapshot[] = [];
    for (const issue of [...report.backlog, ...report.issues]) {
      if (!seen.has(issue.key)) {
        seen.add(issue.key);
        combined.push(issue);
      }
    }
    return combined;
  }, [report]);

  const backlogKeySet = useMemo(
    () => new Set((report?.backlog || []).map((i) => i.key)),
    [report],
  );

  const pendingReplyKeySet = useMemo(() => {
    const keys = new Set<string>();
    for (const req of agentRequests) {
      if (req.period !== period) continue;
      if (req.type === 'DELIVERY_APPROVAL' || req.type === 'FINAL_DELIVERY') continue;
      for (const key of req.pendingKeys || []) keys.add(key);
    }
    return keys;
  }, [agentRequests, period]);

  const operationalRequest = useMemo(() => {
    const relevant = agentRequests.filter(
      (r) =>
        r.period === period &&
        (r.type === 'OPERATIONS_VALIDATION' || r.type === 'TICKET_FOLLOWUP' || !r.type),
    );
    return (
      relevant.find(
        (r) =>
          r.status === 'RESPONDED' ||
          r.status === 'APPROVED' ||
          r.status === 'DELIVERED' ||
          Boolean(r.responseText),
      ) ||
      relevant[0] ||
      null
    );
  }, [agentRequests, period]);

  const deliveryRequest = useMemo(() => {
    return agentRequests.find((r) => r.period === period && r.type === 'DELIVERY_APPROVAL') || null;
  }, [agentRequests, period]);

  const finalDeliveryRequest = useMemo(() => {
    return agentRequests.find((r) => r.period === period && r.type === 'FINAL_DELIVERY') || null;
  }, [agentRequests, period]);

  const operationalApproved = Boolean(
    operationalRequest &&
      (operationalRequest.status === 'RESPONDED' ||
        operationalRequest.status === 'APPROVED' ||
        operationalRequest.status === 'DELIVERED' ||
        Boolean(operationalRequest.responseText)),
  );

  const deliveryRequested = Boolean(deliveryRequest);
  const deliveryCompleted = Boolean(
    finalDeliveryRequest?.status === 'DELIVERED' || deliveryRequest?.status === 'DELIVERED',
  );

  const backlogFallasWithoutDate = useMemo(() => {
    if (!report) return 0;
    return report.backlog.filter((issue) => {
      if (issue.targetDate) return false;
      const classified = classifyIssue(
        issue,
        ticketOverrides[issue.key] || ticketOverrides[issue.key.toUpperCase()],
      );
      return isDateExpectedForType(classified.strategicType);
    }).length;
  }, [report, ticketOverrides]);

  const sync = async () => {
    setSyncing(true);
    setFeedback(null);
    const result = await syncLexLatinMonthlyReport(period);
    setSyncing(false);
    if (!result.success || !result.data) {
      setFeedback({ success: false, message: result.error || 'No fue posible sincronizar.' });
      return;
    }
    setReport(result.data);
    setSelectedBacklogKeys([]);
    setFeedback({
      success: true,
      message: `Sincronización terminada: ${result.data.issues.length} tickets conciliados.`,
    });
  };

  const handleSaveOverride = async (
    issueKey: string,
    strategicType: StrategicAgreementType,
    area?: LexLatinAreaType,
  ) => {
    const keyUpper = issueKey.toUpperCase();
    const previous = ticketOverrides;
    const optimisticOverride = {
      issueKey: keyUpper,
      strategicType,
      area,
      updatedAt: new Date().toISOString(),
    };

    setTicketOverrides((curr) => ({ ...curr, [keyUpper]: optimisticOverride }));
    setSavingOverrideKey(keyUpper);

    const result = await saveLexLatinTicketOverride({
      issueKey: keyUpper,
      strategicType,
      area,
    });
    setSavingOverrideKey(null);

    if (!result.success || !result.data) {
      setTicketOverrides(previous);
      setFeedback({
        success: false,
        message: result.error || `No fue posible guardar la clasificación de ${keyUpper}.`,
      });
      return;
    }

    setTicketOverrides(result.data);
    setFeedback({
      success: true,
      message: `${keyUpper} clasificado como "${STRATEGIC_TYPE_SHORT_LABELS[strategicType]}". El desglose y los exportables ya reflejan este cambio.`,
    });
  };

  const handleResetOverride = async (issueKey: string) => {
    const keyUpper = issueKey.toUpperCase();
    const previous = ticketOverrides;
    const next = { ...ticketOverrides };
    delete next[keyUpper];
    delete next[issueKey];

    setTicketOverrides(next);
    setSavingOverrideKey(keyUpper);

    const result = await deleteLexLatinTicketOverride(keyUpper);
    setSavingOverrideKey(null);

    if (!result.success || !result.data) {
      setTicketOverrides(previous);
      setFeedback({
        success: false,
        message: result.error || `No fue posible restablecer la clasificación de ${keyUpper}.`,
      });
      return;
    }

    setTicketOverrides(result.data);
    setFeedback({
      success: true,
      message: `${keyUpper} restablecido a detección automática.`,
    });
  };

  const openTeamFollowUp = (options?: {
    keys?: string[];
    excludeEmail?: string;
    customMessage?: string;
  }) => {
    const fallbackKeys =
      selectedBacklogKeys.length > 0
        ? selectedBacklogKeys
        : (report?.backlog || [])
            .filter((issue) => !issue.targetDate || issue.timeWorkedHours <= 0)
            .map((i) => i.key);

    setFollowUpModal({
      open: true,
      initialKeys: options?.keys !== undefined ? options.keys : fallbackKeys,
      excludeEmail: options?.excludeEmail,
      customMessage: options?.customMessage,
    });
  };

  const toggleBacklogKey = (key: string) => {
    setSelectedBacklogKeys((prev) =>
      prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key],
    );
  };

  const toggleAllBacklog = () => {
    if (!report) return;
    const allKeys = report.backlog.map((i) => i.key);
    const allSelected = allKeys.length > 0 && allKeys.every((k) => selectedBacklogKeys.includes(k));
    setSelectedBacklogKeys(allSelected ? [] : allKeys);
  };

  const sendValidation = async (mode: 'TEST' | 'LIVE' = 'LIVE') => {
    if (!report) return;
    setAgentBusy(mode === 'LIVE' ? 'send' : 'test');
    setFeedback(null);
    const result = await sendLexLatinValidation(period, mode);
    setAgentBusy(null);
    if (!result.success || !result.data) {
      setFeedback({
        success: false,
        message: result.error || 'No fue posible enviar la validación operativa.',
      });
      return;
    }
    setAgentRequests((current) => [result.data, ...current]);
    const modeLabel = mode === 'LIVE' ? 'Validación operativa oficial' : 'Prueba controlada';
    const recipientText = result.data.recipientName || result.data.recipient;
    setFeedback({
      success: true,
      message: `${modeLabel} ${result.data.folio} enviada a ${recipientText}.`,
    });
  };

  const sendDeliveryApproval = async () => {
    if (!report) return;
    setAgentBusy('delivery');
    setFeedback(null);
    const result = await sendLexLatinDeliveryApproval(period);
    setAgentBusy(null);
    if (!result.success || !result.data) {
      setFeedback({
        success: false,
        message: result.error || 'No fue posible enviar la solicitud de entrega a Jonathan.',
      });
      return;
    }
    setAgentRequests((current) => [result.data, ...current]);
    setFeedback({
      success: true,
      message: `Solicitud de aprobación ${result.data.folio} enviada por correo a Jonathan Palacios.`,
    });
  };

  const executeFinalDelivery = async () => {
    if (!report) return;
    const recipient = initialConfig?.recipientTo || 'edith.santos@lexlatin.com';
    const confirmed = window.confirm(
      `¿Confirmas el envío formal del informe mensual de ${report.periodLabel} a ${recipient}?`,
    );
    if (!confirmed) return;

    setAgentBusy('final');
    setFeedback(null);
    const result = await executeLexLatinFinalDelivery(period);
    setAgentBusy(null);
    if (!result.success || !result.data) {
      setFeedback({
        success: false,
        message: result.error || 'No fue posible realizar la entrega a Edith.',
      });
      return;
    }
    setAgentRequests((current) => [result.data, ...current]);
    setFeedback({
      success: true,
      message: `Informe mensual enviado con éxito a ${recipient}. Folio: ${result.data.folio}`,
    });
  };

  const checkReplies = async () => {
    setAgentBusy('check');
    setFeedback(null);
    const result = await checkLexLatinValidationReplies();
    setAgentBusy(null);
    if (!result.success || !result.data) {
      setFeedback({
        success: false,
        message: result.error || 'No fue posible revisar el correo.',
      });
      return;
    }
    setAgentRequests(result.data.requests);
    if (result.data.report) {
      setReport(result.data.report);
    }
    if (result.data.matched > 0) {
      const jiraSuffix =
        result.data.jiraUpdatedCount > 0
          ? ` y se actualizaron ${result.data.jiraUpdatedCount} ticket(s) en Jira y en el reporte`
          : '';
      setFeedback({
        success: true,
        message: `Se procesaron ${result.data.matched} respuesta(s) del equipo${jiraSuffix}.`,
      });
    } else {
      setFeedback({
        success: true,
        message: 'No se encontraron respuestas nuevas en el buzón.',
      });
    }
  };

  const exportExcel = async () => {
    if (!report) return;
    setExporting('xlsx');
    try {
      const XLSX = await import('xlsx');
      const strategicSummary = calculateStrategicBreakdown(report.issues, ticketOverrides);

      const rows = report.issues.map((issue) => {
        const classified = classifyIssue(
          issue,
          ticketOverrides[issue.key] || ticketOverrides[issue.key.toUpperCase()],
        );
        return {
          'Tipo de Acuerdo': classified.strategicTypeLabel,
          'Área LexLatin': classified.areaLabel,
          Clasificación: classified.isManualOverride ? 'Manual' : 'Automática',
          'Tipo de incidencia': issue.issueType,
          Clave: issue.key,
          Resumen: issue.summary,
          'Creada (Ciudad de México)': formatDateTimeMexico(issue.createdAt),
          'Horas trabajadas en el mes': issue.timeWorkedHours,
          Complejidad: complexityLabel(issue.timeWorkedHours),
          Estado: issue.status,
          Resolución: issue.resolution || '',
          'Persona asignada': issue.assignee || '',
          Informador: issue.reporter || '',
          Prioridad: issue.priority || '',
          Impacto: issue.impact || '',
          'Actualizada (Ciudad de México)': formatDateTimeMexico(issue.updatedAt),
          'Fecha de resolución (Ciudad de México)': issue.resolvedAt
            ? formatDateTimeMexico(issue.resolvedAt)
            : '',
          'Tiempo total de resolución (horas)': issue.resolutionHours ?? '—',
          'Estimación original (horas)': issue.originalEstimateHours ?? '—',
          'Fecha estimada de término': issue.targetDate
            ? formatDate(issue.targetDate)
            : isDateExpectedForType(classified.strategicType)
            ? 'Sin fecha'
            : 'Por definir',
          'Incidencias enlazadas': issue.linkedIssueKeys.join('; '),
          'Cant. Subtareas': (issue.subtasks || []).length,
          'Subtareas vinculadas': (issue.subtasks || []).map((st) => st.key).join('; '),
          Enlace: issue.url,
        };
      });

      const workbook = XLSX.utils.book_new();
      const sheet = XLSX.utils.json_to_sheet(rows);
      sheet['!autofilter'] = { ref: sheet['!ref'] || 'A1:X1' };
      sheet['!cols'] = [
        28, 28, 14, 18, 12, 55, 24, 20, 22, 18, 16, 16, 22, 28, 12, 24, 26, 24, 22, 24, 22, 16, 28,
        42,
      ].map((wch) => ({ wch }));
      XLSX.utils.book_append_sheet(workbook, sheet, 'Tickets conciliados');

      // Hoja 2: Solicitudes Campus LexLatin
      const campusRows = strategicSummary.campusIssues.map((issue) => ({
        Clave: issue.key,
        Requerimiento: issue.summary,
        Estado: issue.status,
        'Horas trabajadas': issue.timeWorkedHours,
        'Persona asignada': issue.assignee || 'Equipo Movida',
        Informador: issue.reporter || '',
        'Fecha resolución': issue.resolvedAt ? formatDateTimeMexico(issue.resolvedAt) : 'En seguimiento',
        Enlace: issue.url,
      }));
      const campusSheet = XLSX.utils.json_to_sheet(
        campusRows.length ? campusRows : [{ Mensaje: 'Sin solicitudes de campus registradas' }],
      );
      campusSheet['!autofilter'] = { ref: campusSheet['!ref'] || 'A1:H1' };
      campusSheet['!cols'] = [14, 55, 18, 16, 20, 22, 24, 42].map((wch) => ({ wch }));
      XLSX.utils.book_append_sheet(workbook, campusSheet, 'Campus LexLatin');

      // Hoja 3: Clasificación Estratégica y Resumen de Acuerdos
      const agreementSummaryRows = [
        {
          Sección: 'ACUERDO CONTRACTUAL',
          Categoría: 'Fallas / Mantenimiento Correctivo',
          Casos: strategicSummary.byAgreement.fallasCount,
          'Horas Totales': strategicSummary.byAgreement.fallasHours,
          Alcance: 'Garantía y soporte correctivo del portal Drupal y servidores',
        },
        {
          Sección: 'ACUERDO CONTRACTUAL',
          Categoría: 'Mejoras / Evolución Operativa',
          Casos: strategicSummary.byAgreement.mejorasCount,
          'Horas Totales': strategicSummary.byAgreement.mejorasHours,
          Alcance: 'Optimización de vistas, búsquedas y flujos de redacción',
        },
        {
          Sección: 'ACUERDO CONTRACTUAL',
          Categoría: 'Investigación / Análisis Técnico',
          Casos: strategicSummary.byAgreement.investigacionCount,
          'Horas Totales': strategicSummary.byAgreement.investigacionHours,
          Alcance: 'Diagnósticos de causa raíz, auditorías y evaluaciones de viabilidad',
        },
        {
          Sección: 'ACUERDO CONTRACTUAL',
          Categoría: 'Campus LexLatin & Marketing Digital',
          Casos: strategicSummary.byAgreement.campusCount,
          'Horas Totales': strategicSummary.byAgreement.campusHours,
          Alcance: 'Publicación de landing pages, analítica y campañas de difusión',
        },
        {
          Sección: 'ACUERDO CONTRACTUAL',
          Categoría: 'Nuevos Proyectos (Fuera de Alcance)',
          Casos: strategicSummary.byAgreement.proyectosCount,
          'Horas Totales': strategicSummary.byAgreement.proyectosHours,
          Alcance: 'Iniciativas y módulos nuevos levantados para cotización/alcance',
        },
        {
          Sección: 'ACUERDO CONTRACTUAL',
          Categoría: 'Soporte / Consulta Operativa',
          Casos: strategicSummary.byAgreement.soporteCount,
          'Horas Totales': strategicSummary.byAgreement.soporteHours,
          Alcance: 'Consultas, gestión de accesos, permisos y acompañamiento',
        },
        { Sección: '---', Categoría: '---', Casos: '', 'Horas Totales': '', Alcance: '' },
        {
          Sección: 'ÁREA OPERATIVA',
          Categoría: 'Operación Editorial (Drupal)',
          Casos: strategicSummary.byArea.editorialCount,
          'Horas Totales': strategicSummary.byArea.editorialHours,
          Alcance: 'Redacción y gestión de notas y portadas',
        },
        {
          Sección: 'ÁREA OPERATIVA',
          Categoría: 'Campus LexLatin & Difusión',
          Casos: strategicSummary.byArea.campusCount,
          'Horas Totales': strategicSummary.byArea.campusHours,
          Alcance: 'Programas ejecutivos y difusión académica',
        },
        {
          Sección: 'ÁREA OPERATIVA',
          Categoría: 'Ágora & Plataformas Comerciales',
          Casos: strategicSummary.byArea.agoraCount,
          'Horas Totales': strategicSummary.byArea.agoraHours,
          Alcance: 'Directorio y perfiles comerciales',
        },
        {
          Sección: 'ÁREA OPERATIVA',
          Categoría: 'Infraestructura & Servidores',
          Casos: strategicSummary.byArea.infraCount,
          'Horas Totales': strategicSummary.byArea.infraHours,
          Alcance: 'Hosting, parches PHP y base de datos',
        },
        { Sección: '---', Categoría: '---', Casos: '', 'Horas Totales': '', Alcance: '' },
        {
          Sección: 'EFICIENCIA OPERATIVA',
          Categoría: 'Total Solicitudes Brutas Jira',
          Casos: strategicSummary.efficiency.totalRawTickets,
          'Horas Totales': strategicSummary.totalHours,
          Alcance: 'Total de incidencias creadas en el periodo',
        },
        {
          Sección: 'EFICIENCIA OPERATIVA',
          Categoría: 'Hilos de correo consolidados ("Re:...")',
          Casos: strategicSummary.efficiency.duplicatesCount,
          'Horas Totales': 0,
          Alcance: 'Respuestas automáticas canceladas sin sobrecosto',
        },
        {
          Sección: 'EFICIENCIA OPERATIVA',
          Categoría: 'Requerimientos Netos Atendidos',
          Casos: strategicSummary.efficiency.netProductiveTickets,
          'Horas Totales': strategicSummary.totalHours,
          Alcance: 'Requerimientos reales del mes',
        },
        {
          Sección: 'EFICIENCIA OPERATIVA',
          Categoría: 'Casos Complejos (+6h)',
          Casos: strategicSummary.efficiency.complexTicketsCount,
          'Horas Totales': strategicSummary.efficiency.complexTicketsHours,
          Alcance: 'Casos de alta dedicación técnica',
        },
      ];
      const agreementSheet = XLSX.utils.json_to_sheet(agreementSummaryRows);
      agreementSheet['!autofilter'] = { ref: agreementSheet['!ref'] || 'A1:E1' };
      agreementSheet['!cols'] = [24, 38, 12, 16, 65].map((wch) => ({ wch }));
      XLSX.utils.book_append_sheet(workbook, agreementSheet, 'Clasificación y Acuerdos');

      const subtaskRows = report.issues.flatMap((issue) => {
        return (issue.subtasks || []).map((st) => ({
          'Clave Ticket Padre': issue.key,
          'Resumen Ticket Padre': issue.summary,
          'Estado Ticket Padre': issue.status,
          'Horas Ticket Padre': issue.timeWorkedHours,
          'Clave Subtarea': st.key,
          'Resumen Subtarea': st.summary,
          'Estado Subtarea': st.status,
          'Tipo Subtarea': st.issueType || 'Subtarea',
          'Asignado Subtarea': st.assignee || '',
          'Enlace Subtarea': st.url,
        }));
      });
      if (subtaskRows.length > 0) {
        const subtasksSheet = XLSX.utils.json_to_sheet(subtaskRows);
        subtasksSheet['!autofilter'] = { ref: subtasksSheet['!ref'] || 'A1:J1' };
        subtasksSheet['!cols'] = [15, 45, 18, 16, 15, 45, 18, 18, 20, 42].map((wch) => ({ wch }));
        XLSX.utils.book_append_sheet(workbook, subtasksSheet, 'Tickets y Subtareas');
      }

      const summary = XLSX.utils.json_to_sheet([
        { Indicador: 'Casos creados', Valor: report.metrics.created },
        { Indicador: 'Casos resueltos', Valor: report.metrics.resolved },
        { Indicador: 'Backlog al cierre', Valor: report.metrics.backlog },
        { Indicador: 'Horas trabajadas en el mes', Valor: report.metrics.workedHours },
        { Indicador: 'Subtareas generadas en el mes', Valor: report.metrics.totalSubtasks ?? 0 },
        { Indicador: 'Tickets que generaron subtareas', Valor: report.metrics.ticketsWithSubtasks ?? 0 },
        { Indicador: 'Subtareas resueltas', Valor: report.metrics.resolvedSubtasks ?? 0 },
        { Indicador: 'Subtareas abiertas / en curso', Valor: report.metrics.openSubtasks ?? 0 },
        { Indicador: 'Tickets con tiempo registrado', Valor: report.metrics.ticketsWithWorkedHours },
        {
          Indicador: 'Horas efectivas promedio por ticket',
          Valor: report.metrics.averageWorkedHoursPerTicket,
        },
        {
          Indicador: 'Casos de alta dedicación (>6 h)',
          Valor: handledIssues.filter((issue) => issue.timeWorkedHours > 6).length,
        },
        {
          Indicador: 'Tiempo calendario promedio hasta cierre (h)',
          Valor: report.metrics.averageResolutionHours,
        },
        {
          Indicador: 'Mediana calendario hasta cierre (h)',
          Valor: report.metrics.medianResolutionHours,
        },
      ]);
      XLSX.utils.book_append_sheet(workbook, summary, 'Resumen');

      const complexityRows = hourBuckets(handledIssues).flatMap((bucket) =>
        bucket.issues.map((issue) => ({
          Nivel: bucket.label,
          'Cantidad del nivel': bucket.cases,
          Clave: issue.key,
          Título: issue.summary,
          'Horas del mes': issue.timeWorkedHours,
        })),
      );
      const complexity = XLSX.utils.json_to_sheet(complexityRows);
      complexity['!autofilter'] = { ref: complexity['!ref'] || 'A1:E1' };
      complexity['!cols'] = [22, 18, 12, 65, 18].map((wch) => ({ wch }));
      XLSX.utils.book_append_sheet(workbook, complexity, 'Complejidad');
      XLSX.writeFile(workbook, `JIRA_LexLatin_${report.period}.xlsx`);
    } finally {
      setExporting(null);
    }
  };

  const exportPowerPoint = async () => {
    if (!report) return;
    setExporting('pptx');
    try {
      const pptxModule = await import('pptxgenjs');
      const PptxGenerator = pptxModule.default;
      const pptx = new PptxGenerator();
      pptx.layout = 'LAYOUT_WIDE';
      pptx.author = 'Movida TCI';
      pptx.company = 'Movida TCI';
      pptx.subject = `Soporte LexLatin ${report.periodLabel}`;
      pptx.title = `Informe Jira LexLatin — ${report.periodLabel}`;
      pptx.theme = {
        headFontFace: 'Aptos Display',
        bodyFontFace: 'Aptos',
      };

      const colors = {
        navy: '00015C',
        blue: '0070C0',
        cyan: '58B7FF',
        green: '16865B',
        pink: 'D14A9B',
        amber: 'D97706',
        pale: 'F4F7FC',
        text: '0A0B2E',
        purple: '7C3AED',
        indigo: '4F46E5',
        sky: '0284C7',
      };
      const tableCell = (value: string | number) => ({ text: String(value) });
      const addFooter = (slide: PptxGenJS.Slide, number: number) => {
        slide.addText('No vendemos, transformamos!', {
          x: 0.55,
          y: 7.12,
          w: 4.2,
          h: 0.2,
          fontSize: 9,
          color: '64748B',
        });
        slide.addText(String(number), {
          x: 12.35,
          y: 7.07,
          w: 0.4,
          h: 0.25,
          fontSize: 10,
          color: '64748B',
          align: 'right',
        });
      };
      const addTitle = (slide: PptxGenJS.Slide, title: string, number: number) => {
        slide.background = { color: 'FFFFFF' };
        slide.addText(title, {
          x: 0.65,
          y: 0.35,
          w: 11.8,
          h: 0.45,
          fontSize: 24,
          bold: true,
          color: colors.navy,
        });
        slide.addShape(pptx.ShapeType.line, {
          x: 0.65,
          y: 0.92,
          w: 12,
          h: 0,
          line: { color: colors.blue, width: 2 },
        });
        addFooter(slide, number);
      };

      const strategicSummary = calculateStrategicBreakdown(report.issues, ticketOverrides);
      let slideNum = 1;

      // 1. Portada
      let slide = pptx.addSlide();
      slide.background = { color: colors.navy };
      slide.addText('Movida TCI', {
        x: 0.75,
        y: 0.65,
        w: 3.3,
        h: 0.5,
        fontSize: 25,
        bold: true,
        color: 'FFFFFF',
      });
      slide.addText('INFORME DE SOPORTE', {
        x: 0.75,
        y: 2.15,
        w: 7.5,
        h: 0.5,
        fontSize: 18,
        bold: true,
        color: colors.cyan,
        charSpacing: 2,
      });
      slide.addText('LexLatin', {
        x: 0.75,
        y: 2.75,
        w: 8,
        h: 0.8,
        fontSize: 42,
        bold: true,
        color: 'FFFFFF',
      });
      slide.addText(report.periodLabel.toUpperCase(), {
        x: 0.78,
        y: 3.72,
        w: 7,
        h: 0.4,
        fontSize: 20,
        color: 'DCE7F7',
      });
      slide.addText('Casos, horas, cumplimiento y proyección del backlog', {
        x: 0.78,
        y: 4.35,
        w: 7.8,
        h: 0.45,
        fontSize: 17,
        color: 'FFFFFF',
      });
      slide.addShape(pptx.ShapeType.arc, {
        x: 9.4,
        y: 1.25,
        w: 2.7,
        h: 2.7,
        rotate: 20,
        line: { color: colors.cyan, width: 6, transparency: 15 },
        fill: { color: colors.navy, transparency: 100 },
      });

      // 2. Resumen ejecutivo
      slide = pptx.addSlide();
      slideNum++;
      addTitle(slide, `Resumen ejecutivo — ${report.periodLabel}`, slideNum);
      const cards: Array<[string, string | number, string]> = [
        ['Creados', report.metrics.created, colors.pink],
        ['Resueltos', report.metrics.resolved, colors.green],
        ['Backlog', report.metrics.backlog, colors.amber],
        ['Horas del mes', report.metrics.workedHours, colors.blue],
      ];
      cards.forEach(([label, value, color], index) => {
        const x = 0.75 + index * 3.08;
        slide.addShape(pptx.ShapeType.roundRect, {
          x,
          y: 1.25,
          w: 2.75,
          h: 1.25,
          rectRadius: 0.08,
          fill: { color: colors.pale },
          line: { color: 'E2E8F0' },
        });
        slide.addText(String(value), {
          x: x + 0.18,
          y: 1.5,
          w: 2.35,
          h: 0.45,
          fontSize: 28,
          bold: true,
          color,
        });
        slide.addText(String(label), {
          x: x + 0.18,
          y: 2.02,
          w: 2.35,
          h: 0.25,
          fontSize: 12,
          bold: true,
          color: colors.text,
        });
      });
      slide.addText('Lectura del reporte', {
        x: 0.8,
        y: 3.05,
        w: 3.5,
        h: 0.35,
        fontSize: 18,
        bold: true,
        color: colors.navy,
      });
      slide.addText(
        [
          { text: 'Tiempo trabajado', options: { bold: true } },
          { text: ' = horas efectivamente invertidas por el equipo.\n' },
          { text: 'Tiempo de resolución', options: { bold: true } },
          { text: ' = tiempo calendario desde la apertura hasta el cierre.\n' },
          { text: 'Backlog', options: { bold: true } },
          { text: ' = casos que seguían pendientes al terminar el mes.' },
        ],
        {
          x: 0.8,
          y: 3.52,
          w: 5.8,
          h: 1.5,
          fontSize: 15,
          breakLine: false,
          color: colors.text,
          valign: 'middle',
          margin: 0.08,
        },
      );
      slide.addText(
        `Esfuerzo promedio: ${report.metrics.averageWorkedHoursPerTicket} h/ticket (${report.metrics.ticketsWithWorkedHours} con tiempo)\nSubtareas generadas: ${report.metrics.totalSubtasks ?? 0} (${report.metrics.ticketsWithSubtasks ?? 0} tickets ramificados)\nTiempo calendario promedio: ${report.metrics.averageResolutionHours} h\nMediana calendario: ${report.metrics.medianResolutionHours} h\nBacklog >30 días: ${report.metrics.olderThan30Days}`,
        {
          x: 7.15,
          y: 3.25,
          w: 4.8,
          h: 1.75,
          fontSize: 15,
          bold: true,
          color: colors.navy,
          fill: { color: 'EEF4FB' },
          margin: 0.2,
          breakLine: true,
        },
      );

      // 3. Clasificación de Acuerdos Contractuales (6 categorías)
      slide = pptx.addSlide();
      slideNum++;
      addTitle(slide, `Clasificación de Acuerdos Contractuales — ${report.periodLabel}`, slideNum);

      const agreementCards = [
        {
          title: 'Fallas / Mantenimiento',
          subtitle: 'Garantía y Continuidad',
          count: strategicSummary.byAgreement.fallasCount,
          hours: strategicSummary.byAgreement.fallasHours,
          color: colors.pink,
          bg: 'FFF1F2',
          desc: 'Corrección de incidencias en Drupal, estabilidad editorial y parches de seguridad.',
        },
        {
          title: 'Mejoras / Evolución',
          subtitle: 'Optimización de Flujos',
          count: strategicSummary.byAgreement.mejorasCount,
          hours: strategicSummary.byAgreement.mejorasHours,
          color: colors.blue,
          bg: 'EEF4FB',
          desc: 'Ajustes de taxonomías, búsquedas, vistas y optimización continua del portal.',
        },
        {
          title: 'Investigación / Análisis',
          subtitle: 'Diagnóstico Técnico',
          count: strategicSummary.byAgreement.investigacionCount,
          hours: strategicSummary.byAgreement.investigacionHours,
          color: colors.indigo,
          bg: 'EEF2FF',
          desc: 'Análisis de causa raíz, auditorías y viabilidad previa a desarrollo.',
        },
        {
          title: 'Campus & Marketing',
          subtitle: 'Difusión y Programas',
          count: strategicSummary.byAgreement.campusCount,
          hours: strategicSummary.byAgreement.campusHours,
          color: colors.green,
          bg: 'ECFDF5',
          desc: 'Landing pages de Programas Ejecutivos, analítica y campañas de difusión.',
        },
        {
          title: 'Nuevos Proyectos',
          subtitle: 'Fuera de Alcance',
          count: strategicSummary.byAgreement.proyectosCount,
          hours: strategicSummary.byAgreement.proyectosHours,
          color: colors.purple,
          bg: 'F5F3FF',
          desc: 'Iniciativas estratégicas nuevas levantadas para cotización y aprobación.',
        },
        {
          title: 'Soporte / Consulta',
          subtitle: 'Acompañamiento',
          count: strategicSummary.byAgreement.soporteCount,
          hours: strategicSummary.byAgreement.soporteHours,
          color: colors.sky,
          bg: 'F0F9FF',
          desc: 'Dudas operativas, accesos, permisos y soporte puntual al equipo.',
        },
      ];

      agreementCards.forEach((card, index) => {
        const col = index % 3;
        const row = Math.floor(index / 3);
        const x = 0.65 + col * 4.1;
        const y = 1.15 + row * 2.35;
        slide.addShape(pptx.ShapeType.roundRect, {
          x,
          y,
          w: 3.85,
          h: 2.15,
          rectRadius: 0.1,
          fill: { color: card.bg },
          line: { color: card.color, width: 1.2 },
        });
        slide.addText(card.title, {
          x: x + 0.15,
          y: y + 0.14,
          w: 3.55,
          h: 0.3,
          fontSize: 13,
          bold: true,
          color: card.color,
        });
        slide.addText(card.subtitle.toUpperCase(), {
          x: x + 0.15,
          y: y + 0.44,
          w: 3.55,
          h: 0.2,
          fontSize: 8.5,
          bold: true,
          color: '64748B',
          charSpacing: 1,
        });
        slide.addText(`${card.count} casos  ·  ${card.hours} h`, {
          x: x + 0.15,
          y: y + 0.72,
          w: 3.55,
          h: 0.42,
          fontSize: 20,
          bold: true,
          color: colors.navy,
        });
        slide.addText(card.desc, {
          x: x + 0.15,
          y: y + 1.22,
          w: 3.55,
          h: 0.8,
          fontSize: 9.5,
          color: colors.text,
          margin: 0.04,
        });
      });

      slide.addText(
        'Acuerdo Operativo: Cada ticket refleja su clasificación conciliada para distinguir soporte correctivo de evolución, análisis, campañas de Campus e iniciativas cotizables.',
        {
          x: 0.65,
          y: 5.95,
          w: 12.0,
          h: 0.65,
          fontSize: 11,
          color: '475569',
          fill: { color: 'F8FAFC' },
          line: { color: 'CBD5E1', width: 1 },
          margin: 0.12,
        },
      );

      // 4. Solicitudes de Campus LexLatin & Marketing Digital
      slide = pptx.addSlide();
      slideNum++;
      addTitle(slide, `Requerimientos Campus LexLatin & Marketing — ${report.periodLabel}`, slideNum);

      const campusTableRows = (
        strategicSummary.campusIssues.length
          ? strategicSummary.campusIssues
          : [
              {
                key: '—',
                summary: 'Sin solicitudes registradas en este periodo',
                status: '—',
                timeWorkedHours: 0,
                assignee: '—',
              },
            ]
      ).map((issue) =>
        [
          issue.key,
          issue.summary,
          issue.status,
          issue.timeWorkedHours > 0 ? `${issue.timeWorkedHours} h` : '—',
          issue.assignee || 'Equipo Movida',
        ].map(tableCell),
      );

      slide.addTable(
        [
          [
            { text: 'Clave' },
            { text: 'Requerimiento / Campaña' },
            { text: 'Estado' },
            { text: 'Horas' },
            { text: 'Asignado' },
          ],
          ...campusTableRows.slice(0, 10),
        ],
        {
          x: 0.65,
          y: 1.25,
          w: 12.0,
          h: 4.35,
          border: { color: 'CBD5E1', pt: 0.6 },
          fill: { color: 'FFFFFF' },
          color: colors.text,
          fontSize: 10,
          margin: 0.08,
          rowH: 0.36,
          colW: [1.2, 5.9, 1.8, 1.1, 2.0],
        },
      );

      slide.addText(
        'Canalización en Jira: Las solicitudes de Campus corresponden a lanzamientos de cursos, difusión y landing pages. Se canalizan vía Jira para asegurar prioridad y trazabilidad.',
        {
          x: 0.65,
          y: 5.85,
          w: 12.0,
          h: 0.7,
          fontSize: 11.5,
          color: '065F46',
          fill: { color: 'ECFDF5' },
          line: { color: 'A7F3D0', width: 1 },
          margin: 0.12,
        },
      );

      // 5. Eficiencia Operativa
      slide = pptx.addSlide();
      slideNum++;
      addTitle(slide, `Eficiencia Operativa: Solicitudes vs. Casos Productivos`, slideNum);

      const complexPct =
        strategicSummary.totalHours > 0
          ? Math.round((strategicSummary.efficiency.complexTicketsHours / strategicSummary.totalHours) * 100)
          : 0;

      const effCards: Array<[string, string | number, string, string]> = [
        ['Total Bruto Jira', strategicSummary.efficiency.totalRawTickets, colors.navy, 'Tickets registrados'],
        [
          'Hilos Duplicados Cancelados',
          `-${strategicSummary.efficiency.duplicatesCount}`,
          colors.pink,
          'Respuestas "Re:..." consolidadas',
        ],
        [
          'Casos Netos Atendidos',
          strategicSummary.efficiency.netProductiveTickets,
          colors.green,
          'Requerimientos reales del periodo',
        ],
        [
          'Casos Complejos (+6h)',
          strategicSummary.efficiency.complexTicketsCount,
          colors.amber,
          `${strategicSummary.efficiency.complexTicketsHours} h (${complexPct}% esfuerzo técnico)`,
        ],
      ];
      effCards.forEach(([label, value, color, note], index) => {
        const x = 0.65 + index * 3.05;
        slide.addShape(pptx.ShapeType.roundRect, {
          x,
          y: 1.2,
          w: 2.85,
          h: 1.35,
          rectRadius: 0.08,
          fill: { color: colors.pale },
          line: { color: 'E2E8F0' },
        });
        slide.addText(String(value), {
          x: x + 0.18,
          y: 1.35,
          w: 2.5,
          h: 0.45,
          fontSize: 26,
          bold: true,
          color,
        });
        slide.addText(String(label), {
          x: x + 0.18,
          y: 1.85,
          w: 2.5,
          h: 0.25,
          fontSize: 11,
          bold: true,
          color: colors.text,
        });
        slide.addText(note, {
          x: x + 0.18,
          y: 2.12,
          w: 2.5,
          h: 0.25,
          fontSize: 9.5,
          color: '64748B',
        });
      });

      slide.addText('Distribución por Áreas de LexLatin', {
        x: 0.65,
        y: 2.8,
        w: 5.85,
        h: 0.35,
        fontSize: 13,
        bold: true,
        color: colors.navy,
      });
      slide.addTable(
        [
          [{ text: 'Área' }, { text: 'Casos' }, { text: 'Horas' }],
          [
            'Operación Editorial (Drupal)',
            strategicSummary.byArea.editorialCount,
            `${strategicSummary.byArea.editorialHours} h`,
          ].map(tableCell),
          [
            'Campus LexLatin & Marketing',
            strategicSummary.byArea.campusCount,
            `${strategicSummary.byArea.campusHours} h`,
          ].map(tableCell),
          [
            'Ágora & Plataformas Comerciales',
            strategicSummary.byArea.agoraCount,
            `${strategicSummary.byArea.agoraHours} h`,
          ].map(tableCell),
          [
            'Infraestructura y Servidores',
            strategicSummary.byArea.infraCount,
            `${strategicSummary.byArea.infraHours} h`,
          ].map(tableCell),
        ],
        {
          x: 0.65,
          y: 3.15,
          w: 5.85,
          h: 2.45,
          border: { color: 'CBD5E1', pt: 0.6 },
          fill: { color: 'FFFFFF' },
          color: colors.text,
          fontSize: 9.5,
          margin: 0.08,
          colW: [3.45, 1.1, 1.3],
        },
      );

      slide.addShape(pptx.ShapeType.roundRect, {
        x: 6.8,
        y: 2.8,
        w: 5.85,
        h: 2.8,
        rectRadius: 0.08,
        fill: { color: 'F8FAFC' },
        line: { color: 'E2E8F0' },
      });
      slide.addText('Criterio Operativo: Casos Productivos vs. Complejos', {
        x: 7.0,
        y: 2.95,
        w: 5.45,
        h: 0.35,
        fontSize: 12.5,
        bold: true,
        color: colors.navy,
      });
      slide.addText(
        [
          { text: '• Casos Productivos (<6h): ', options: { bold: true, color: colors.green } },
          {
            text: 'Requerimientos rutinarios de soporte que resuelven una necesidad puntual de redacción, taxonomías o ajustes inmediatos.\n\n',
          },
          { text: '• Casos Complejos (+6h): ', options: { bold: true, color: colors.amber } },
          {
            text: 'Incidencias mayores de arquitectura, fallas intermitentes o parches de seguridad que requieren investigación técnica profunda y pruebas de estabilidad.',
          },
        ],
        {
          x: 7.0,
          y: 3.35,
          w: 5.45,
          h: 2.15,
          fontSize: 10.5,
          color: colors.text,
          breakLine: true,
          margin: 0.05,
        },
      );

      slide.addText(
        `Conclusión Operativa: Se atendieron ${strategicSummary.efficiency.netProductiveTickets} casos netos. El ${complexPct}% de las horas técnicas se concentró en casos complejos de alta estabilidad.`,
        {
          x: 0.65,
          y: 5.85,
          w: 12.0,
          h: 0.7,
          fontSize: 11.5,
          bold: true,
          color: colors.navy,
          fill: { color: 'EEF4FB' },
          line: { color: 'BFDBFE', width: 1 },
          margin: 0.12,
        },
      );

      // 6. Casos creados vs. resueltos
      slide = pptx.addSlide();
      slideNum++;
      addTitle(slide, 'Casos creados vs. resueltos', slideNum);
      slide.addChart(
        pptx.ChartType.line,
        [
          {
            name: 'Creados',
            labels: report.daily.map((point) => point.label),
            values: report.daily.map((point) => point.created),
          },
          {
            name: 'Resueltos',
            labels: report.daily.map((point) => point.label),
            values: report.daily.map((point) => point.resolved),
          },
        ],
        {
          x: 0.7,
          y: 1.2,
          w: 12,
          h: 4.75,
          showLegend: true,
          legendPos: 'b',
          showTitle: false,
          catAxisLabelFontSize: 9,
          valAxisLabelFontSize: 10,
          chartColors: [colors.pink, colors.green],
          showValue: false,
          lineSize: 3,
        },
      );
      slide.addText(
        'Cada punto representa el día en que se creó o resolvió el ticket. La diferencia entre ambas curvas no equivale por sí sola al backlog, porque también pueden resolverse casos de meses anteriores.',
        {
          x: 0.85,
          y: 6.15,
          w: 11.6,
          h: 0.55,
          fontSize: 12,
          color: '475569',
          fill: { color: 'F8FAFC' },
          margin: 0.12,
        },
      );

      // 7. Backlog y fecha estimada
      slide = pptx.addSlide();
      slideNum++;
      addTitle(slide, 'Backlog y fecha estimada de término', slideNum);
      const backlogRows = report.backlog.slice(0, 12).map((issue) => {
        const classified = classifyIssue(
          issue,
          ticketOverrides[issue.key] || ticketOverrides[issue.key.toUpperCase()],
        );
        const dateLabel = issue.targetDate
          ? formatDate(issue.targetDate)
          : isDateExpectedForType(classified.strategicType)
          ? 'Sin fecha'
          : 'Por definir';
        return [
          issue.key,
          issue.summary,
          STRATEGIC_TYPE_SHORT_LABELS[classified.strategicType],
          issue.status,
          ageDays(issue, report.endDate),
          issue.originalEstimateHours ? `${issue.originalEstimateHours} h` : '—',
          dateLabel,
        ].map(tableCell);
      });
      slide.addTable(
        [
          [
            { text: 'Clave' },
            { text: 'Resumen' },
            { text: 'Tipo' },
            { text: 'Estado' },
            { text: 'Días' },
            { text: 'Est.' },
            { text: 'Fecha objetivo' },
          ],
          ...backlogRows,
        ],
        {
          x: 0.55,
          y: 1.2,
          w: 12.25,
          h: 4.9,
          border: { color: 'CBD5E1', pt: 0.6 },
          fill: { color: 'FFFFFF' },
          color: colors.text,
          fontSize: 9.5,
          margin: 0.07,
          rowH: 0.32,
          colW: [0.95, 4.45, 1.45, 1.4, 0.65, 0.75, 1.45],
          bold: false,
        },
      );
      slide.addText(
        `${backlogFallasWithoutDate} caso(s) de falla/campaña sin fecha objetivo definida. Mejoras e iniciativas nuevas se programan según priorización acordada.`,
        {
          x: 0.75,
          y: 6.25,
          w: 11.8,
          h: 0.45,
          fontSize: 11.5,
          bold: true,
          color: backlogFallasWithoutDate ? '9A3412' : colors.green,
          fill: { color: backlogFallasWithoutDate ? 'FFF7ED' : 'ECFDF5' },
          margin: 0.12,
        },
      );

      // 8. Horas invertidas por complejidad
      slide = pptx.addSlide();
      slideNum++;
      addTitle(slide, 'Horas invertidas por complejidad', slideNum);
      const buckets = hourBuckets(handledIssues);
      slide.addChart(
        pptx.ChartType.bar,
        [
          {
            name: 'Horas del mes',
            labels: buckets.map((bucket) => bucket.label),
            values: buckets.map((bucket) => bucket.monthHours),
          },
        ],
        {
          x: 0.75,
          y: 1.25,
          w: 7.2,
          h: 4.8,
          catAxisLabelFontSize: 11,
          valAxisLabelFontSize: 10,
          chartColors: [colors.blue],
          showValue: true,
          showLegend: false,
          showTitle: false,
        },
      );
      slide.addTable(
        [
          [{ text: 'Nivel' }, { text: 'Casos' }, { text: 'Horas mes' }],
          ...buckets.map((bucket) =>
            [bucket.label, bucket.cases, Number(bucket.monthHours.toFixed(2))].map(tableCell),
          ),
          [
            'Total',
            buckets.reduce((sum, bucket) => sum + bucket.cases, 0),
            Number(buckets.reduce((sum, bucket) => sum + bucket.monthHours, 0).toFixed(2)),
          ].map(tableCell),
        ],
        {
          x: 8.05,
          y: 1.65,
          w: 4.7,
          h: 2.75,
          border: { color: 'CBD5E1', pt: 0.7 },
          fill: { color: 'FFFFFF' },
          color: colors.text,
          fontSize: 11,
          margin: 0.1,
          colW: [2.7, 0.8, 1.2],
        },
      );
      slide.addText('Nivel 1: hasta 2 h  •  Nivel 2: más de 2 y hasta 6 h  •  Nivel 3: más de 6 h', {
        x: 8.35,
        y: 4.55,
        w: 4.1,
        h: 0.75,
        fontSize: 12,
        color: '475569',
        fill: { color: 'F8FAFC' },
        margin: 0.15,
      });

      // 9+. Detalle de tickets por complejidad
      const complexityRows = buckets.flatMap((bucket) =>
        bucket.issues.map((issue) => ({ bucket, issue })),
      );
      const rowsPerSlide = 13;
      for (let index = 0; index < complexityRows.length; index += rowsPerSlide) {
        const pageRows = complexityRows.slice(index, index + rowsPerSlide);
        slide = pptx.addSlide();
        slideNum++;
        addTitle(
          slide,
          `Detalle de tickets por complejidad${
            complexityRows.length > rowsPerSlide ? ` — ${Math.floor(index / rowsPerSlide) + 1}` : ''
          }`,
          slideNum,
        );
        slide.addTable(
          [
            [{ text: 'Nivel' }, { text: 'Clave' }, { text: 'Título' }, { text: 'Horas mes' }],
            ...pageRows.map(({ bucket, issue }) =>
              [bucket.label, issue.key, issue.summary, issue.timeWorkedHours].map(tableCell),
            ),
          ],
          {
            x: 0.55,
            y: 1.2,
            w: 12.25,
            h: 5.6,
            border: { color: 'CBD5E1', pt: 0.6 },
            fill: { color: 'FFFFFF' },
            color: colors.text,
            fontSize: 9.5,
            margin: 0.07,
            rowH: 0.35,
            colW: [1.9, 1, 8.1, 1.25],
          },
        );
      }

      // Calidad de datos y próximos pasos
      slide = pptx.addSlide();
      slideNum++;
      addTitle(slide, 'Calidad de datos y próximos pasos', slideNum);
      const warnings = report.qualityWarnings.length
        ? report.qualityWarnings
        : ['No se detectaron omisiones críticas para el periodo.'];
      slide.addText(
        warnings.map((warning) => ({ text: `• ${warning}\n`, options: { bullet: false, breakLine: true } })),
        { x: 0.85, y: 1.35, w: 5.8, h: 2.6, fontSize: 17, color: colors.text, margin: 0.1, valign: 'top' },
      );
      slide.addText('Flujo de aprobación', {
        x: 7.05,
        y: 1.35,
        w: 4.8,
        h: 0.35,
        fontSize: 19,
        bold: true,
        color: colors.navy,
      });
      slide.addText(
        `1. El agente concilia y solicita actualizaciones al equipo.\n2. El equipo responde por correo y se actualiza Jira.\n3. Se regenera y valida el reporte.\n4. ${initialConfig?.approverDeliveryEmail || 'Jonathan'} aprueba el envío.\n5. Se remite a ${initialConfig?.recipientTo || 'Edith'}.`,
        {
          x: 7.05,
          y: 1.85,
          w: 5.05,
          h: 2.25,
          fontSize: 15,
          color: colors.text,
          breakLine: true,
          margin: 0.14,
          fill: { color: 'F1F5F9' },
        },
      );
      slide.addText(
        'Próximo objetivo: todos los casos correctivos abiertos deben contar con responsable y fecha objetivo comunicada.',
        {
          x: 0.85,
          y: 4.65,
          w: 11.3,
          h: 0.85,
          fontSize: 19,
          bold: true,
          align: 'center',
          valign: 'middle',
          color: 'FFFFFF',
          fill: { color: colors.blue },
          margin: 0.18,
        },
      );

      await pptx.writeFile({ fileName: `Soporte_MOVIDA_LexLatin_${report.period}.pptx` });
    } finally {
      setExporting(null);
    }
  };

  return (
    <div className="space-y-6 pb-12 print:space-y-4">
      <header className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between print:hidden">
        <div>
          <div className="mb-2 flex items-center gap-2 text-sm font-bold uppercase tracking-wider text-[#0070c0]">
            <Bot className="h-4 w-4" /> Agentes operativos
          </div>
          <h1 className="text-3xl font-black tracking-tight text-[#0a0b2e]">Soporte LexLatin</h1>
          <p className="mt-1 max-w-3xl text-slate-500">
            Conciliación mensual de Jira, clasificación de tickets, seguimiento por correo al equipo y generación del informe para Edith.
          </p>
        </div>
        <div className="flex flex-wrap items-end gap-3">
          <label className="text-sm font-semibold text-slate-600">
            Periodo
            <input
              type="month"
              value={period}
              onChange={(event) => setPeriod(event.target.value)}
              className="mt-1 block rounded-xl border border-slate-200 bg-white px-3 py-2 text-slate-800 focus:border-[#0070c0] focus:outline-none"
            />
          </label>
          <button
            type="button"
            onClick={sync}
            disabled={!ready || syncing}
            className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-[#00015c] to-[#0070c0] px-4 py-2.5 text-sm font-bold text-white shadow-sm hover:opacity-95 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {syncing ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />}
            Sincronizar Jira
          </button>
        </div>
      </header>

      {!ready && (
        <div className="flex flex-col gap-4 rounded-2xl border border-amber-200 bg-amber-50 p-5 text-amber-950 sm:flex-row sm:items-center sm:justify-between print:hidden">
          <div className="flex gap-3">
            <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0" />
            <div>
              <h2 className="font-bold">Falta conectar Jira</h2>
              <p className="mt-1 text-sm">Guarda un token API y activa Jira / LexLatin en Configuración.</p>
            </div>
          </div>
          <Link
            href="/configuracion"
            className="inline-flex items-center justify-center gap-2 rounded-xl bg-amber-900 px-4 py-2 text-sm font-bold text-white"
          >
            <Settings2 className="h-4 w-4" /> Abrir configuración
          </Link>
        </div>
      )}

      {feedback && (
        <div
          className={`flex items-center gap-2 rounded-xl border p-4 text-sm print:hidden ${
            feedback.success
              ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
              : 'border-red-200 bg-red-50 text-red-700'
          }`}
        >
          {feedback.success ? (
            <CheckCircle2 className="h-4 w-4 shrink-0" />
          ) : (
            <AlertTriangle className="h-4 w-4 shrink-0" />
          )}
          <span>{feedback.message}</span>
        </div>
      )}

      {!report ? (
        <EmptyState configured={ready} />
      ) : (
        <>
          <section className="rounded-3xl bg-gradient-to-br from-[#00015c] via-[#0b0f6e] to-[#0070c0] p-7 text-white shadow-xl print:bg-white print:p-0 print:text-slate-900 print:shadow-none">
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <p className="text-xs font-bold uppercase tracking-[0.2em] text-[#58b7ff]">Informe mensual</p>
                <h2 className="mt-1 text-2xl font-black capitalize">{report.periodLabel}</h2>
              </div>
              <p className="text-xs text-blue-100/80">
                Generado {new Date(report.generatedAt).toLocaleString('es-MX', { timeZone: 'America/Mexico_City' })} · CDMX
              </p>
            </div>
            <div className="mt-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
              <Metric label="Creados" value={report.metrics.created} icon={<TicketCheck />} color="pink" />
              <Metric label="Resueltos" value={report.metrics.resolved} icon={<CheckCircle2 />} color="green" />
              <Metric label="Backlog al cierre" value={report.metrics.backlog} icon={<Clock3 />} color="amber" />
              <Metric label="Horas del mes" value={report.metrics.workedHours} icon={<BarChart3 />} color="blue" />
              <Metric
                label="Subtareas generadas"
                value={report.metrics.totalSubtasks ?? 0}
                icon={<GitFork className="h-5 w-5" />}
                color="purple"
              />
            </div>
          </section>

          <StrategicBreakdownView
            issues={handledIssues}
            periodLabel={report.periodLabel}
            overrides={ticketOverrides}
          />

          <section className="grid items-start gap-5 xl:grid-cols-[minmax(0,1.5fr)_minmax(320px,0.5fr)]">
            <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
              <h3 className="font-bold text-[#0a0b2e]">Creados vs. resueltos</h3>
              <p className="mt-1 text-xs text-slate-500">
                Cada punto es el día de creación o resolución; puede incluir cierres de casos iniciados en meses anteriores.
              </p>
              <div className="mt-5 h-80">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={report.daily}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                    <XAxis dataKey="label" tick={{ fontSize: 10 }} interval="preserveStartEnd" />
                    <YAxis allowDecimals={false} tick={{ fontSize: 10 }} />
                    <Tooltip />
                    <Legend />
                    <Line type="monotone" dataKey="created" name="Creados" stroke="#d14a9b" strokeWidth={3} />
                    <Line type="monotone" dataKey="resolved" name="Resueltos" stroke="#16865b" strokeWidth={3} />
                  </LineChart>
                </ResponsiveContainer>
              </div>
              <TopWorkedCasesChart issues={handledIssues} />
            </div>
            <div className="space-y-4">
              <Insight
                label="Subtareas generadas"
                value={`${report.metrics.totalSubtasks ?? 0} subtareas`}
                detail={`${report.metrics.ticketsWithSubtasks ?? 0} ticket(s) con ramificación · ${report.metrics.resolvedSubtasks ?? 0} resueltas`}
              />
              <Insight
                label="Horas efectivas promedio por ticket"
                value={`${report.metrics.averageWorkedHoursPerTicket} h`}
                detail={`${report.metrics.workedHours} h del mes ÷ ${report.metrics.ticketsWithWorkedHours} ticket(s) con tiempo registrado`}
              />
              <Insight
                label="Tiempo calendario promedio hasta cierre"
                value={`${report.metrics.averageResolutionHours} h`}
                detail={`Desde creación hasta resolución · Mediana: ${report.metrics.medianResolutionHours} h`}
              />
              <Insight
                label="Casos de alta dedicación"
                value={String(handledIssues.filter((issue) => issue.timeWorkedHours > 6).length)}
                detail="Tickets con más de 6 horas registradas durante el mes."
                warning={handledIssues.some((issue) => issue.timeWorkedHours > 6)}
              />
              <Insight
                label="Backlog mayor de 30 días"
                value={String(report.metrics.olderThan30Days)}
                detail="Requiere explicación y plan de cierre."
                warning={report.metrics.olderThan30Days > 0}
              />
              <Insight
                label="Fallas / campañas sin fecha objetivo"
                value={String(backlogFallasWithoutDate)}
                detail="Solo considera tickets que requieren fecha compromiso; mejoras y proyectos se muestran como Por definir."
                warning={backlogFallasWithoutDate > 0}
              />
            </div>
          </section>

          {/* Backlog al cierre */}
          <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <h3 className="font-bold text-[#0a0b2e]">Backlog al cierre</h3>
                <p className="mt-1 text-xs text-slate-500">
                  Casos pendientes al último día del periodo. Puedes reclasificar el tipo de ticket en línea y seleccionar casos para solicitar actualización al equipo.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2 print:hidden">
                <span className="rounded-full bg-amber-100 px-3 py-1 text-xs font-bold text-amber-800">
                  {report.backlog.length} casos
                </span>
                <button
                  type="button"
                  onClick={() => openTeamFollowUp()}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-[#00015c] to-[#0070c0] px-3.5 py-2 text-xs font-bold text-white shadow-sm hover:opacity-95 transition-opacity"
                >
                  <Users className="h-3.5 w-3.5" />
                  {selectedBacklogKeys.length > 0
                    ? `Solicitar actualización (${selectedBacklogKeys.length})`
                    : 'Solicitar actualización al equipo'}
                </button>
              </div>
            </div>
            <IssueTable
              issues={report.backlog}
              endDate={report.endDate}
              overrides={ticketOverrides}
              savingOverrideKey={savingOverrideKey}
              selectedKeys={selectedBacklogKeys}
              onToggleKey={toggleBacklogKey}
              onToggleAll={toggleAllBacklog}
              onSaveOverride={handleSaveOverride}
              onResetOverride={handleResetOverride}
            />
          </section>

          <TicketsAndSubtasksTable
            issues={handledIssues}
            overrides={ticketOverrides}
            savingOverrideKey={savingOverrideKey}
            onSaveOverride={handleSaveOverride}
            onResetOverride={handleResetOverride}
          />

          <ComplexityTable issues={handledIssues} />

          <ImpactTable issues={handledIssues} />

          {report.qualityWarnings.length > 0 && (
            <section className="rounded-2xl border border-orange-200 bg-orange-50 p-5">
              <h3 className="flex items-center gap-2 font-bold text-orange-900">
                <AlertTriangle className="h-5 w-5" /> Validaciones antes de aprobar
              </h3>
              <ul className="mt-3 space-y-2 text-sm text-orange-900/80">
                {report.qualityWarnings.map((warning) => (
                  <li key={warning}>• {warning}</li>
                ))}
              </ul>
            </section>
          )}

          <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm print:hidden">
            <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
              <div>
                <h3 className="font-bold text-[#0a0b2e]">Archivos del reporte</h3>
                <p className="mt-1 text-sm text-slate-500">
                  Genera los entregables con tus clasificaciones manuales aplicadas.
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={exportExcel}
                  disabled={Boolean(exporting)}
                  className="report-button"
                >
                  <FileSpreadsheet className="h-4 w-4 text-emerald-700" />
                  {exporting === 'xlsx' ? 'Generando…' : 'Descargar Excel'}
                </button>
                <button
                  type="button"
                  onClick={exportPowerPoint}
                  disabled={Boolean(exporting)}
                  className="report-button"
                >
                  <FileText className="h-4 w-4 text-[#0070c0]" />
                  {exporting === 'pptx' ? 'Generando…' : 'Descargar PowerPoint'}
                </button>
                <button type="button" onClick={() => window.print()} className="report-button">
                  <Printer className="h-4 w-4 text-slate-600" /> Guardar PDF
                </button>
              </div>
            </div>
          </section>

          <section className="grid gap-4 md:grid-cols-2 print:hidden">
            <ApprovalCard
              icon={<ShieldCheck className="h-6 w-6 text-emerald-600" />}
              title="Aprobación operativa y seguimiento"
              email={initialConfig?.approverOperationsEmail || 'edgar.reyes@movidatci.com'}
              detail="Solicita actualizaciones a cualquier integrante del equipo o envía la validación operativa general."
              status={
                operationalApproved
                  ? 'Validación recibida'
                  : operationalRequest?.status === 'SENT'
                  ? 'Esperando respuesta'
                  : 'Pendiente de enviar'
              }
              statusIcon={
                operationalApproved ? (
                  <CheckCircle2 className="h-3.5 w-3.5" />
                ) : operationalRequest?.status === 'SENT' ? (
                  <Clock3 className="h-3.5 w-3.5" />
                ) : undefined
              }
              statusColor={
                operationalApproved
                  ? 'bg-emerald-100 text-emerald-800'
                  : operationalRequest?.status === 'SENT'
                  ? 'bg-amber-100 text-amber-800'
                  : 'bg-slate-100 text-slate-600'
              }
              actions={
                <div className="flex flex-wrap gap-2 w-full">
                  <button
                    type="button"
                    onClick={() => openTeamFollowUp()}
                    disabled={Boolean(agentBusy)}
                    className="rounded-xl bg-gradient-to-r from-[#00015c] to-[#0070c0] px-3 py-1.5 text-xs font-bold text-white hover:opacity-95 disabled:opacity-50 flex items-center gap-1.5 shadow-sm"
                  >
                    <Users className="h-3.5 w-3.5" />
                    Solicitar actualización al equipo
                  </button>
                  <button
                    type="button"
                    onClick={() => sendValidation('LIVE')}
                    disabled={Boolean(agentBusy)}
                    className="rounded-xl border border-[#0070c0]/30 bg-[#eef4fb] px-3 py-1.5 text-xs font-bold text-[#00015c] hover:bg-[#dce9f9] disabled:opacity-50 flex items-center gap-1.5"
                  >
                    {agentBusy === 'send' ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <MailCheck className="h-3.5 w-3.5 text-[#0070c0]" />
                    )}
                    Validación general
                  </button>
                  <button
                    type="button"
                    onClick={checkReplies}
                    disabled={Boolean(agentBusy)}
                    className="rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-50 disabled:opacity-50 flex items-center gap-1.5 shadow-sm"
                  >
                    {agentBusy === 'check' ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <RefreshCw className="h-3.5 w-3.5 text-[#0070c0]" />
                    )}
                    Revisar respuestas (IMAP)
                  </button>
                </div>
              }
            />
            <ApprovalCard
              icon={<Send className="h-6 w-6 text-[#0070c0]" />}
              title="Aprobación de entrega"
              email={initialConfig?.approverDeliveryEmail || 'jonathan@movidatci.com'}
              detail={`Autoriza el correo final para ${initialConfig?.recipientTo || 'edith.santos@lexlatin.com'}.`}
              status={
                deliveryCompleted
                  ? 'Entregado a Edith Santos'
                  : deliveryRequested
                  ? 'Solicitud enviada a Jonathan'
                  : operationalApproved
                  ? 'Listo para autorizar entrega'
                  : 'Disponible tras validación operativa'
              }
              statusIcon={
                deliveryCompleted || operationalApproved ? (
                  <CheckCircle2 className="h-3.5 w-3.5" />
                ) : deliveryRequested ? (
                  <Clock3 className="h-3.5 w-3.5" />
                ) : undefined
              }
              statusColor={
                deliveryCompleted
                  ? 'bg-emerald-100 text-emerald-800'
                  : deliveryRequested
                  ? 'bg-[#eef4fb] text-[#00015c]'
                  : operationalApproved
                  ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                  : 'bg-slate-100 text-slate-600'
              }
              actions={
                <div className="flex flex-wrap gap-2 w-full">
                  <button
                    type="button"
                    onClick={sendDeliveryApproval}
                    disabled={Boolean(agentBusy) || !operationalApproved}
                    className="rounded-xl bg-[#00015c] px-3 py-1.5 text-xs font-bold text-white hover:bg-[#0b0f6e] disabled:opacity-50 flex items-center gap-1.5 shadow-sm"
                    title={
                      !operationalApproved
                        ? 'Requiere recibir validación operativa primero'
                        : 'Enviar borrador de entrega a Jonathan por correo'
                    }
                  >
                    {agentBusy === 'delivery' ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Send className="h-3.5 w-3.5" />
                    )}
                    Solicitar Aprobación a Jonathan
                  </button>
                  <button
                    type="button"
                    onClick={executeFinalDelivery}
                    disabled={Boolean(agentBusy) || !operationalApproved}
                    className="rounded-xl bg-emerald-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-emerald-700 disabled:opacity-50 flex items-center gap-1.5 shadow-sm"
                    title={
                      !operationalApproved
                        ? 'Requiere recibir validación operativa primero'
                        : 'Enviar informe final directamente a Edith Santos'
                    }
                  >
                    {agentBusy === 'final' ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <CheckCircle2 className="h-3.5 w-3.5" />
                    )}
                    Aprobar y Enviar a Edith Santos
                  </button>
                </div>
              }
            />
          </section>

          <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm print:hidden">
            <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="font-bold text-[#0a0b2e] text-base flex items-center gap-2">
                    <Bot className="h-5 w-5 text-[#0070c0]" /> Circuito Operativo del Agente — Cierre Mensual
                  </h3>
                  <span className="rounded-full bg-emerald-100 px-2.5 py-0.5 text-[11px] font-extrabold text-emerald-800">
                    Modo Producción
                  </span>
                </div>
                <p className="mt-1 max-w-3xl text-sm text-slate-500">
                  Envía solicitudes puntuales por correo a cualquier integrante del equipo, procesa respuestas vía IMAP para actualizar Jira automáticamente y reenvía tickets sin respuesta con un clic.
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => openTeamFollowUp()}
                  disabled={Boolean(agentBusy)}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-[#00015c] to-[#0070c0] px-3.5 py-2 text-xs font-bold text-white shadow-sm hover:opacity-95 disabled:opacity-50"
                >
                  <Users className="h-3.5 w-3.5" />
                  Solicitar actualización al equipo
                </button>
                <button
                  type="button"
                  onClick={checkReplies}
                  disabled={Boolean(agentBusy)}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-[#0070c0]/30 bg-[#eef4fb] px-3.5 py-2 text-xs font-bold text-[#00015c] hover:bg-[#dce9f9] disabled:opacity-50"
                >
                  {agentBusy === 'check' ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <RefreshCw className="h-3.5 w-3.5 text-[#0070c0]" />
                  )}
                  Revisar respuestas
                </button>
                <button
                  type="button"
                  onClick={() => sendValidation('TEST')}
                  disabled={Boolean(agentBusy)}
                  className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-50 disabled:opacity-50"
                  title="Enviar prueba controlada sin modificar Jira"
                >
                  {agentBusy === 'test' ? 'Enviando prueba…' : 'Prueba controlada'}
                </button>
              </div>
            </div>

            {operationalApproved && operationalRequest?.responseText && (
              <div className="mt-4 rounded-xl border border-emerald-200 bg-emerald-50 p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-xs font-extrabold text-emerald-900 uppercase tracking-wider flex items-center gap-1.5">
                    <CheckCircle2 className="h-4 w-4 text-emerald-600" /> Respuesta recibida de{' '}
                    {operationalRequest.recipientName || operationalRequest.recipient} (Folio{' '}
                    {operationalRequest.folio})
                  </p>
                  <span className="text-xs text-emerald-700">
                    {new Date(operationalRequest.responseAt || operationalRequest.sentAt).toLocaleString('es-MX', {
                      timeZone: 'America/Mexico_City',
                    })}
                  </span>
                </div>
                <div className="mt-2 text-xs text-emerald-950 font-mono whitespace-pre-wrap bg-white/80 p-3 rounded-lg border border-emerald-100 max-h-40 overflow-y-auto">
                  {operationalRequest.responseText}
                </div>
                <p className="mt-2 text-xs font-semibold text-emerald-800">
                  Respuesta registrada para el periodo <strong>{report.periodLabel}</strong>. Si quedaron tickets pendientes, puedes reenviarlos a otro integrante desde el historial inferior.
                </p>
              </div>
            )}

            <AgentHistoryList
              requests={agentRequests}
              onForwardPending={(keys, previousEmail, folio) =>
                openTeamFollowUp({
                  keys,
                  excludeEmail: previousEmail,
                  customMessage: `Seguimiento de tickets pendientes de la solicitud ${folio}.`,
                })
              }
            />
          </section>

          <TeamFollowUpModal
            open={followUpModal.open}
            onClose={() => setFollowUpModal((prev) => ({ ...prev, open: false }))}
            period={report.period}
            periodLabel={report.periodLabel}
            issues={allSelectableIssues}
            backlogKeys={backlogKeySet}
            pendingReplyKeys={pendingReplyKeySet}
            ticketOverrides={ticketOverrides}
            teamMembers={teamMembers}
            initialSelectedKeys={followUpModal.initialKeys}
            excludeRecipientEmail={followUpModal.excludeEmail}
            initialCustomMessage={followUpModal.customMessage}
            onSent={(newRequest) => {
              setAgentRequests((current) => [newRequest, ...current]);
              setSelectedBacklogKeys([]);
              const destLabel = newRequest.recipientName
                ? `${newRequest.recipientName} (${newRequest.recipient})`
                : newRequest.recipient;
              setFeedback({
                success: true,
                message: `Solicitud ${newRequest.folio} enviada a ${destLabel} con ${newRequest.issueKeys.length} ticket(s).`,
              });
            }}
          />
        </>
      )}

      <style jsx global>{`
        .report-button { display:inline-flex; align-items:center; gap:.5rem; border:1px solid rgb(203 213 225); background:white; border-radius:.75rem; padding:.625rem .875rem; color:rgb(51 65 85); font-size:.875rem; font-weight:700; }
        .report-button:hover { background:rgb(248 250 252); }
        .report-button:disabled { opacity:.5; cursor:not-allowed; }
        @media print { aside, nav { display:none !important; } main { margin-left:0 !important; } body { background:white !important; } }
      `}</style>
    </div>
  );
}

function Metric({
  label,
  value,
  icon,
  color,
}: {
  label: string;
  value: string | number;
  icon: ReactNode;
  color: 'pink' | 'green' | 'amber' | 'blue' | 'purple';
}) {
  const styles = {
    pink: 'bg-pink-500/15 text-pink-200',
    green: 'bg-emerald-500/15 text-emerald-200',
    amber: 'bg-amber-500/15 text-amber-200',
    blue: 'bg-[#58b7ff]/20 text-[#58b7ff]',
    purple: 'bg-purple-500/15 text-purple-200',
  };
  return (
    <div className="rounded-2xl border border-white/10 bg-white/5 p-4 print:border-slate-200 print:bg-white">
      <div className={`flex h-9 w-9 items-center justify-center rounded-lg ${styles[color]}`}>{icon}</div>
      <p className="mt-3 text-3xl font-black">{value}</p>
      <p className="text-xs font-bold uppercase tracking-wider text-blue-100/80 print:text-slate-500">{label}</p>
    </div>
  );
}

function Insight({
  label,
  value,
  detail,
  warning,
}: {
  label: string;
  value: string;
  detail: string;
  warning?: boolean;
}) {
  return (
    <div
      className={`rounded-2xl border p-5 ${
        warning ? 'border-orange-200 bg-orange-50' : 'border-slate-200 bg-white'
      }`}
    >
      <p className="text-xs font-bold uppercase tracking-wider text-slate-500">{label}</p>
      <p className={`mt-2 text-3xl font-black ${warning ? 'text-orange-700' : 'text-[#0a0b2e]'}`}>{value}</p>
      <p className="mt-2 text-xs text-slate-500">{detail}</p>
    </div>
  );
}

function IssueTable({
  issues,
  endDate,
  overrides,
  savingOverrideKey,
  selectedKeys,
  onToggleKey,
  onToggleAll,
  onSaveOverride,
  onResetOverride,
}: {
  issues: JiraIssueSnapshot[];
  endDate: string;
  overrides: TicketClassificationOverrideMap;
  savingOverrideKey: string | null;
  selectedKeys: string[];
  onToggleKey: (key: string) => void;
  onToggleAll: () => void;
  onSaveOverride: (issueKey: string, strategicType: StrategicAgreementType, area?: LexLatinAreaType) => void;
  onResetOverride: (issueKey: string) => void;
}) {
  if (!issues.length) {
    return (
      <p className="mt-5 rounded-xl bg-emerald-50 p-4 text-sm font-semibold text-emerald-800">
        No había tickets pendientes al cierre del mes.
      </p>
    );
  }

  const selectedSet = new Set(selectedKeys);
  const allSelected = issues.length > 0 && issues.every((i) => selectedSet.has(i.key));

  return (
    <div className="mt-4 overflow-x-auto">
      <table className="min-w-full text-left text-sm">
        <thead className="border-b border-slate-200 text-xs uppercase tracking-wide text-slate-500 bg-slate-50/70">
          <tr>
            <th className="w-10 px-3 py-3 text-center print:hidden">
              <button
                type="button"
                onClick={onToggleAll}
                className="text-[#0070c0] hover:text-[#00015c]"
                title={allSelected ? 'Deseleccionar todos' : 'Seleccionar todos'}
                aria-label={allSelected ? 'Deseleccionar todos los tickets' : 'Seleccionar todos los tickets'}
              >
                {allSelected ? (
                  <CheckSquare className="h-4 w-4 text-[#00015c]" />
                ) : (
                  <Square className="h-4 w-4 text-slate-300" />
                )}
              </button>
            </th>
            <th className="px-3 py-3">Clave</th>
            <th className="px-3 py-3">Resumen</th>
            <th className="px-3 py-3">Tipo de ticket</th>
            <th className="px-3 py-3">Estado</th>
            <th className="px-3 py-3">Antigüedad</th>
            <th className="px-3 py-3">Estimación</th>
            <th className="px-3 py-3">Fecha objetivo</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {issues.map((issue) => {
            const keyUpper = issue.key.toUpperCase();
            const override = overrides[issue.key] || overrides[keyUpper];
            const classified = classifyIssue(issue, override);
            const checked = selectedSet.has(issue.key);

            return (
              <tr
                key={issue.key}
                className={`align-top transition-colors ${
                  checked ? 'bg-[#eef4fb]/60' : 'hover:bg-slate-50/60'
                }`}
              >
                <td className="px-3 py-3 text-center print:hidden">
                  <button
                    type="button"
                    onClick={() => onToggleKey(issue.key)}
                    className="mt-0.5 text-[#0070c0]"
                    aria-label={`Seleccionar ${issue.key}`}
                  >
                    {checked ? (
                      <CheckSquare className="h-4 w-4 text-[#00015c]" />
                    ) : (
                      <Square className="h-4 w-4 text-slate-300 hover:text-slate-500" />
                    )}
                  </button>
                </td>
                <td className="px-3 py-3 font-mono font-bold text-[#0070c0] whitespace-nowrap">
                  <a href={issue.url} target="_blank" rel="noreferrer" className="hover:underline">
                    {issue.key}
                  </a>
                </td>
                <td className="max-w-md px-3 py-3 font-medium text-slate-800">{issue.summary}</td>
                <td className="px-3 py-3">
                  <TicketClassificationControl
                    issue={issue}
                    override={override}
                    saving={savingOverrideKey === keyUpper}
                    onSave={onSaveOverride}
                    onReset={onResetOverride}
                  />
                </td>
                <td className="px-3 py-3 text-slate-600 whitespace-nowrap">
                  <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-semibold text-slate-700">
                    {issue.status}
                  </span>
                </td>
                <td className="px-3 py-3 text-slate-600 whitespace-nowrap">
                  {ageDays(issue, endDate)} días
                </td>
                <td className="px-3 py-3 text-slate-600 whitespace-nowrap">
                  {issue.originalEstimateHours ? (
                    `${issue.originalEstimateHours} h`
                  ) : (
                    <span className="text-slate-400" title="Estimación pendiente">
                      —
                    </span>
                  )}
                </td>
                <td className="px-3 py-3">
                  <TargetDateCell
                    targetDate={issue.targetDate}
                    strategicType={classified.strategicType}
                    formatDate={formatDate}
                  />
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function TicketsAndSubtasksTable({
  issues,
  overrides,
  savingOverrideKey,
  onSaveOverride,
  onResetOverride,
}: {
  issues: JiraIssueSnapshot[];
  overrides: TicketClassificationOverrideMap;
  savingOverrideKey: string | null;
  onSaveOverride: (issueKey: string, strategicType: StrategicAgreementType, area?: LexLatinAreaType) => void;
  onResetOverride: (issueKey: string) => void;
}) {
  const [onlyWithSubtasks, setOnlyWithSubtasks] = useState(true);
  const [search, setSearch] = useState('');
  const [expandedKeys, setExpandedKeys] = useState<Record<string, boolean>>({});

  const toggleExpand = (key: string) => {
    setExpandedKeys((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const expandAll = () => {
    const all: Record<string, boolean> = {};
    for (const issue of issues) {
      if ((issue.subtasks || []).length > 0) {
        all[issue.key] = true;
      }
    }
    setExpandedKeys(all);
  };

  const collapseAll = () => {
    setExpandedKeys({});
  };

  const filtered = useMemo(() => {
    return issues.filter((issue) => {
      const subtasks = issue.subtasks || [];
      if (onlyWithSubtasks && subtasks.length === 0) return false;
      if (!search.trim()) return true;
      const q = search.toLowerCase();
      if (issue.key.toLowerCase().includes(q) || issue.summary.toLowerCase().includes(q)) return true;
      return subtasks.some((st) => st.key.toLowerCase().includes(q) || st.summary.toLowerCase().includes(q));
    });
  }, [issues, onlyWithSubtasks, search]);

  const totalSubtasks = useMemo(() => {
    const set = new Set<string>();
    for (const issue of issues) {
      for (const st of issue.subtasks || []) set.add(st.key);
    }
    return set.size;
  }, [issues]);

  const ticketsWithSubtasksCount = useMemo(() => {
    return issues.filter((i) => (i.subtasks || []).length > 0).length;
  }, [issues]);

  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div>
          <div className="flex items-center gap-2">
            <div className="rounded-lg bg-purple-100 p-2 text-purple-700">
              <GitFork className="h-5 w-5" />
            </div>
            <div>
              <h3 className="font-bold text-[#0a0b2e] text-base">Tickets y Subtareas Generadas</h3>
              <p className="mt-0.5 text-xs text-slate-500">
                Relación de tickets del periodo, subtareas vinculadas y clasificación editable para el informe.
              </p>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-purple-50 px-3 py-1 text-xs font-bold text-purple-800 border border-purple-200">
            <Layers className="h-3.5 w-3.5 text-purple-600" />
            {totalSubtasks} subtareas en total
          </span>
          <span className="inline-flex items-center gap-1.5 rounded-full bg-[#eef4fb] px-3 py-1 text-xs font-bold text-[#00015c] border border-[#0070c0]/25">
            {ticketsWithSubtasksCount} tickets con subtareas
          </span>
        </div>
      </div>

      <div className="mt-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between border-t border-slate-100 pt-4">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setOnlyWithSubtasks(true)}
            className={`rounded-xl px-3 py-1.5 text-xs font-bold transition-colors ${
              onlyWithSubtasks
                ? 'bg-[#00015c] text-white shadow-sm'
                : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
            }`}
          >
            Solo con subtareas ({ticketsWithSubtasksCount})
          </button>
          <button
            type="button"
            onClick={() => setOnlyWithSubtasks(false)}
            className={`rounded-xl px-3 py-1.5 text-xs font-bold transition-colors ${
              !onlyWithSubtasks
                ? 'bg-[#00015c] text-white shadow-sm'
                : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
            }`}
          >
            Todos los tickets ({issues.length})
          </button>

          <span className="text-slate-300">|</span>

          <button
            type="button"
            onClick={expandAll}
            className="text-xs font-semibold text-[#0070c0] hover:text-[#00015c]"
          >
            Desplegar todo
          </button>
          <button
            type="button"
            onClick={collapseAll}
            className="text-xs font-semibold text-slate-500 hover:text-slate-700"
          >
            Contraer todo
          </button>
        </div>

        <div className="relative w-full sm:w-64">
          <Search className="absolute left-3 top-2.5 h-3.5 w-3.5 text-slate-400" />
          <input
            type="text"
            placeholder="Buscar ticket o subtarea..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="w-full rounded-xl border border-slate-200 bg-white py-1.5 pl-9 pr-3 text-xs text-slate-800 placeholder-slate-400 focus:border-[#0070c0] focus:outline-none"
          />
        </div>
      </div>

      <div className="mt-4 overflow-x-auto">
        {!filtered.length ? (
          <div className="rounded-xl border border-dashed border-slate-200 py-10 text-center text-sm text-slate-500">
            No se encontraron tickets con los filtros aplicados.
          </div>
        ) : (
          <table className="min-w-full text-left text-sm">
            <thead className="border-b border-slate-200 text-xs uppercase tracking-wide text-slate-500 bg-slate-50/70">
              <tr>
                <th className="px-3 py-3 w-10"></th>
                <th className="px-3 py-3 w-32">Ticket Padre</th>
                <th className="px-3 py-3">Resumen / Título</th>
                <th className="px-3 py-3">Tipo de ticket</th>
                <th className="px-3 py-3 w-32">Estado</th>
                <th className="px-3 py-3 w-32 text-center">Subtareas</th>
                <th className="px-3 py-3 w-28 text-right">Horas Mes</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filtered.map((issue) => {
                const subtasks = issue.subtasks || [];
                const hasSubtasks = subtasks.length > 0;
                const isExpanded = expandedKeys[issue.key] ?? hasSubtasks;
                const isHighVolume = subtasks.length >= 3;
                const keyUpper = issue.key.toUpperCase();
                const override = overrides[issue.key] || overrides[keyUpper];

                return (
                  <Fragment key={issue.key}>
                    <tr
                      className={`hover:bg-slate-50/50 transition-colors ${
                        hasSubtasks ? 'bg-purple-50/20' : ''
                      }`}
                    >
                      <td className="px-3 py-3 text-center">
                        {hasSubtasks ? (
                          <button
                            type="button"
                            onClick={() => toggleExpand(issue.key)}
                            className="rounded p-1 text-slate-400 hover:bg-slate-200 hover:text-slate-700"
                            title={isExpanded ? 'Contraer subtareas' : 'Ver subtareas'}
                          >
                            {isExpanded ? (
                              <ChevronDown className="h-4 w-4 text-purple-600" />
                            ) : (
                              <ChevronRight className="h-4 w-4 text-slate-500" />
                            )}
                          </button>
                        ) : (
                          <span className="text-slate-300">•</span>
                        )}
                      </td>
                      <td className="px-3 py-3 font-mono font-bold text-[#0070c0] whitespace-nowrap">
                        <a
                          href={issue.url}
                          target="_blank"
                          rel="noreferrer"
                          className="hover:underline flex items-center gap-1"
                        >
                          {issue.key}
                        </a>
                      </td>
                      <td className="px-3 py-3 font-medium text-slate-800">
                        <div className="flex items-center gap-2">
                          <span>{issue.summary}</span>
                          <span className="rounded bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-600 shrink-0">
                            {issue.issueType}
                          </span>
                        </div>
                      </td>
                      <td className="px-3 py-3">
                        <TicketClassificationControl
                          issue={issue}
                          override={override}
                          saving={savingOverrideKey === keyUpper}
                          onSave={onSaveOverride}
                          onReset={onResetOverride}
                        />
                      </td>
                      <td className="px-3 py-3 whitespace-nowrap">
                        <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-semibold text-slate-700">
                          {issue.status}
                        </span>
                      </td>
                      <td className="px-3 py-3 text-center whitespace-nowrap">
                        {hasSubtasks ? (
                          <span
                            className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-bold ${
                              isHighVolume
                                ? 'bg-indigo-100 text-indigo-800 border border-indigo-200'
                                : 'bg-purple-100 text-purple-800'
                            }`}
                          >
                            <GitFork className="h-3 w-3" />
                            {subtasks.length} {subtasks.length === 1 ? 'subtarea' : 'subtareas'}
                          </span>
                        ) : (
                          <span className="text-xs text-slate-400">—</span>
                        )}
                      </td>
                      <td className="px-3 py-3 text-right font-semibold text-slate-700 whitespace-nowrap">
                        {issue.timeWorkedHours > 0 ? (
                          `${issue.timeWorkedHours} h`
                        ) : (
                          <span className="text-slate-400" title="Tiempo pendiente de registro">
                            —
                          </span>
                        )}
                      </td>
                    </tr>

                    {hasSubtasks && isExpanded && (
                      <tr className="bg-slate-50/70 border-b border-slate-200">
                        <td colSpan={7} className="px-4 py-3 pl-12">
                          <div className="rounded-xl border border-purple-100 bg-white p-3 shadow-sm">
                            <div className="mb-2 flex items-center justify-between">
                              <span className="text-xs font-bold uppercase tracking-wider text-purple-900 flex items-center gap-1.5">
                                <GitBranch className="h-3.5 w-3.5 text-purple-600" /> Subtareas e incidencias hijas vinculadas a {issue.key}:
                              </span>
                              <span className="text-[11px] text-slate-500">
                                {
                                  subtasks.filter((st) => {
                                    const s = (st.status || '').toLowerCase();
                                    return s.includes('listo') || s.includes('resuelt') || s.includes('done');
                                  }).length
                                }{' '}
                                de {subtasks.length} resueltas
                              </span>
                            </div>
                            <div className="space-y-2">
                              {subtasks.map((st) => {
                                const stStatusLower = (st.status || '').toLowerCase();
                                const isResolved =
                                  stStatusLower.includes('listo') ||
                                  stStatusLower.includes('resuelt') ||
                                  stStatusLower.includes('done') ||
                                  stStatusLower.includes('cerrad');
                                const isInProgress =
                                  stStatusLower.includes('curso') ||
                                  stStatusLower.includes('progress') ||
                                  stStatusLower.includes('ayuda');

                                return (
                                  <div
                                    key={st.key}
                                    className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-100 bg-slate-50/60 p-2 text-xs hover:border-slate-200 transition-colors"
                                  >
                                    <div className="flex items-center gap-2">
                                      <span className="font-mono font-bold text-[#0070c0] bg-[#eef4fb] px-2 py-0.5 rounded border border-[#0070c0]/20">
                                        <a href={st.url} target="_blank" rel="noreferrer" className="hover:underline">
                                          {st.key}
                                        </a>
                                      </span>
                                      <span className="font-medium text-slate-800">{st.summary}</span>
                                    </div>
                                    <div className="flex items-center gap-2">
                                      {st.assignee && (
                                        <span className="inline-flex items-center gap-1 text-[11px] text-slate-500">
                                          <User className="h-3 w-3 text-slate-400" />
                                          {st.assignee}
                                        </span>
                                      )}
                                      <span
                                        className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                                          isResolved
                                            ? 'bg-emerald-100 text-emerald-800'
                                            : isInProgress
                                            ? 'bg-[#eef4fb] text-[#00015c]'
                                            : 'bg-amber-100 text-amber-800'
                                        }`}
                                      >
                                        {st.status}
                                      </span>
                                    </div>
                                  </div>
                                );
                              })}
                            </div>
                          </div>
                        </td>
                      </tr>
                    )}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        )}
      </div>
    </section>
  );
}

function ComplexityTable({ issues }: { issues: JiraIssueSnapshot[] }) {
  const buckets = hourBuckets(issues);
  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
      <div>
        <h3 className="font-bold text-[#0a0b2e]">Tickets por complejidad</h3>
        <p className="mt-1 text-xs text-slate-500">
          La complejidad se determina por las horas efectivamente registradas durante el mes.
        </p>
      </div>
      <div className="mt-5 space-y-5">
        {buckets.map((bucket) => (
          <div key={bucket.label} className="overflow-hidden rounded-xl border border-slate-200">
            <div className="flex flex-wrap items-center justify-between gap-2 bg-slate-50 px-4 py-3">
              <h4 className="font-bold text-slate-800">{bucket.label}</h4>
              <div className="flex gap-2 text-xs font-bold text-slate-600">
                <span className="rounded-full bg-white px-3 py-1">{bucket.cases} caso(s)</span>
                <span className="rounded-full bg-[#eef4fb] px-3 py-1 text-[#0070c0]">
                  {Number(bucket.monthHours.toFixed(2))} h del mes
                </span>
              </div>
            </div>
            {bucket.issues.length ? (
              <div className="overflow-x-auto">
                <table className="min-w-full text-left text-sm">
                  <thead className="border-y border-slate-200 text-xs uppercase tracking-wide text-slate-500">
                    <tr>
                      <th className="px-4 py-2">Clave</th>
                      <th className="px-4 py-2">Título</th>
                      <th className="px-4 py-2">Horas mes</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {bucket.issues.map((issue) => (
                      <tr key={issue.key}>
                        <td className="px-4 py-2 font-mono font-bold text-[#0070c0]">
                          <a href={issue.url} target="_blank" rel="noreferrer" className="hover:underline">
                            {issue.key}
                          </a>
                        </td>
                        <td className="px-4 py-2 text-slate-800">{issue.summary}</td>
                        <td className="px-4 py-2 text-slate-600">
                          {issue.timeWorkedHours > 0 ? `${issue.timeWorkedHours} h` : '—'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <p className="px-4 py-3 text-sm text-slate-400">Sin tickets en este nivel.</p>
            )}
          </div>
        ))}
      </div>
    </section>
  );
}

function ImpactTable({ issues }: { issues: JiraIssueSnapshot[] }) {
  const groups = Object.entries(
    issues.reduce<Record<string, JiraIssueSnapshot[]>>((result, issue) => {
      const key = issue.impact || 'Sin impacto registrado';
      (result[key] ||= []).push(issue);
      return result;
    }, {}),
  ).sort((a, b) => b[1].length - a[1].length);
  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
      <h3 className="font-bold text-[#0a0b2e]">Impacto reportado en Jira</h3>
      <p className="mt-1 text-xs text-slate-500">
        Impacto describe alcance o afectación; la complejidad se calcula separadamente con las horas trabajadas.
      </p>
      <div className="mt-4 overflow-x-auto">
        <table className="min-w-full text-left text-sm">
          <thead className="border-b border-slate-200 text-xs uppercase tracking-wide text-slate-500">
            <tr>
              <th className="px-3 py-3">Impacto</th>
              <th className="px-3 py-3">Cantidad</th>
              <th className="px-3 py-3">Tickets</th>
              <th className="px-3 py-3">Horas del mes</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {groups.map(([impact, group]) => (
              <tr key={impact}>
                <td className="px-3 py-3 font-semibold text-slate-800">{impact}</td>
                <td className="px-3 py-3 text-slate-600">{group.length}</td>
                <td className="px-3 py-3 font-mono text-xs text-[#0070c0]">
                  {group.map((issue) => issue.key).join(', ')}
                </td>
                <td className="px-3 py-3 text-slate-600">
                  {Number(group.reduce((sum, issue) => sum + issue.timeWorkedHours, 0).toFixed(2))} h
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function TopWorkedCasesChart({ issues }: { issues: JiraIssueSnapshot[] }) {
  const data = [...issues]
    .filter((issue) => issue.timeWorkedHours > 0)
    .sort((a, b) => b.timeWorkedHours - a.timeWorkedHours)
    .slice(0, 3)
    .map((issue) => ({ key: issue.key, hours: issue.timeWorkedHours, title: issue.summary }));
  return (
    <div className="mt-7 border-t border-slate-100 pt-5">
      <h3 className="font-bold text-[#0a0b2e]">Top 3 tickets por horas trabajadas</h3>
      <p className="mt-1 text-xs text-slate-500">
        Casos que concentraron más esfuerzo efectivo durante el mes.
      </p>
      {data.length ? (
        <div className="mt-4 h-56">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={data} layout="vertical" margin={{ left: 10, right: 20 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" horizontal={false} />
              <XAxis type="number" unit=" h" tick={{ fontSize: 10 }} />
              <YAxis type="category" dataKey="key" width={75} tick={{ fontSize: 11, fontWeight: 700 }} />
              <Tooltip
                formatter={(value) => [`${value} h`, 'Horas del mes']}
                labelFormatter={(key) => data.find((item) => item.key === key)?.title || key}
              />
              <Bar dataKey="hours" name="Horas del mes" fill="#0070c0" radius={[0, 8, 8, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      ) : (
        <p className="mt-4 rounded-xl bg-slate-50 p-4 text-sm text-slate-500">
          No hay horas registradas para construir el ranking.
        </p>
      )}
    </div>
  );
}

function EmptyState({ configured }: { configured: boolean }) {
  return (
    <div className="rounded-3xl border border-dashed border-slate-300 bg-white px-6 py-16 text-center print:hidden">
      <CalendarDays className="mx-auto h-12 w-12 text-slate-300" />
      <h2 className="mt-4 text-xl font-bold text-slate-800">
        {configured ? 'Selecciona el mes y sincroniza Jira' : 'Configura Jira para iniciar'}
      </h2>
      <p className="mx-auto mt-2 max-w-xl text-sm leading-6 text-slate-500">
        El agente conciliará tickets creados, resueltos, horas trabajadas y backlog antes de preparar los archivos.
      </p>
    </div>
  );
}

function ApprovalCard({
  icon,
  title,
  email,
  detail,
  status,
  statusIcon,
  statusColor,
  actions,
}: {
  icon: ReactNode;
  title: string;
  email: string;
  detail: string;
  status: string;
  statusIcon?: ReactNode;
  statusColor?: string;
  actions?: ReactNode;
}) {
  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm flex flex-col justify-between">
      <div className="flex items-start gap-3">
        <div className="rounded-xl bg-[#f4f7fc] p-2.5 text-[#00015c] shrink-0">{icon}</div>
        <div className="flex-1 min-w-0">
          <h3 className="font-bold text-[#0a0b2e]">{title}</h3>
          <p className="text-sm font-semibold text-[#0070c0] truncate">{email}</p>
          <p className="mt-2 text-sm text-slate-500">{detail}</p>
          <span
            className={`mt-3 inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-bold ${
              statusColor || 'bg-slate-100 text-slate-600'
            }`}
          >
            {statusIcon}
            {status}
          </span>
        </div>
      </div>
      {actions && <div className="mt-4 pt-3 border-t border-slate-100">{actions}</div>}
    </div>
  );
}

function ageDays(issue: JiraIssueSnapshot, endDate: string) {
  const createdKey = dateKeyInMexico(issue.createdAt);
  if (!createdKey) return 0;
  return Math.max(
    0,
    Math.floor((Date.parse(`${endDate}T00:00:00Z`) - Date.parse(`${createdKey}T00:00:00Z`)) / 86_400_000),
  );
}

function formatDate(value: string) {
  return new Intl.DateTimeFormat('es-MX', {
    dateStyle: 'medium',
    timeZone: 'America/Mexico_City',
  }).format(new Date(value));
}

function formatDateTimeMexico(value: string) {
  return new Intl.DateTimeFormat('es-MX', {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone: 'America/Mexico_City',
  }).format(new Date(value));
}

function dateKeyInMexico(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/Mexico_City',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date);
  const part = (type: Intl.DateTimeFormatPartTypes) => parts.find((item) => item.type === type)?.value;
  return `${part('year')}-${part('month')}-${part('day')}`;
}

function complexityLabel(hours: number) {
  if (hours <= 0) return 'Sin tiempo';
  if (hours <= 2) return 'Nivel 1 (≤2 h)';
  if (hours <= 6) return 'Nivel 2 (2–6 h)';
  return 'Nivel 3 (>6 h)';
}

function hourBuckets(issues: JiraIssueSnapshot[]) {
  const buckets = [
    { label: 'Nivel 1 (≤2 h)', cases: 0, monthHours: 0, issues: [] as JiraIssueSnapshot[] },
    { label: 'Nivel 2 (2–6 h)', cases: 0, monthHours: 0, issues: [] as JiraIssueSnapshot[] },
    { label: 'Nivel 3 (>6 h)', cases: 0, monthHours: 0, issues: [] as JiraIssueSnapshot[] },
    { label: 'Sin tiempo', cases: 0, monthHours: 0, issues: [] as JiraIssueSnapshot[] },
  ];
  for (const issue of issues) {
    const hours = issue.timeWorkedHours;
    const bucket = hours <= 0 ? buckets[3] : hours <= 2 ? buckets[0] : hours <= 6 ? buckets[1] : buckets[2];
    bucket.cases += 1;
    bucket.monthHours += issue.timeWorkedHours;
    bucket.issues.push(issue);
  }
  return buckets;
}
