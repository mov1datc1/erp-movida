import { JiraIssueSnapshot } from '@/types/jiraLexLatin';

export type StrategicAgreementType =
  | 'FALLA'
  | 'MEJORA'
  | 'INVESTIGACION'
  | 'NUEVO_PROYECTO'
  | 'CAMPUS_MARKETING'
  | 'SOPORTE_CONSULTA';

export type TicketClassificationType = StrategicAgreementType;

export type LexLatinAreaType = 'EDITORIAL' | 'CAMPUS' | 'AGORA' | 'INFRAESTRUCTURA';

export interface TicketClassificationOverride {
  issueKey: string;
  strategicType: StrategicAgreementType;
  area?: LexLatinAreaType;
  customNote?: string;
  updatedAt: string;
  updatedBy?: string;
}

export type TicketClassificationOverrideMap = Record<string, TicketClassificationOverride>;

export const STRATEGIC_TYPE_LABELS: Record<StrategicAgreementType, string> = {
  FALLA: 'Falla / Mantenimiento',
  MEJORA: 'Mejora / Evolución',
  INVESTIGACION: 'Investigación / Análisis',
  NUEVO_PROYECTO: 'Nuevo Proyecto',
  CAMPUS_MARKETING: 'Campus & Marketing',
  SOPORTE_CONSULTA: 'Soporte / Consulta',
};

export const STRATEGIC_TYPE_SHORT_LABELS: Record<StrategicAgreementType, string> = {
  FALLA: 'Falla',
  MEJORA: 'Mejora',
  INVESTIGACION: 'Investigación',
  NUEVO_PROYECTO: 'Nuevo Proyecto',
  CAMPUS_MARKETING: 'Campus & Marketing',
  SOPORTE_CONSULTA: 'Soporte / Consulta',
};

export const TYPE_REQUIRES_TARGET_DATE: Record<StrategicAgreementType, boolean> = {
  FALLA: true,
  CAMPUS_MARKETING: true,
  MEJORA: false,
  INVESTIGACION: false,
  NUEVO_PROYECTO: false,
  SOPORTE_CONSULTA: false,
};

export const STRATEGIC_TYPE_OPTIONS: Array<{
  value: StrategicAgreementType;
  label: string;
  shortLabel: string;
  expectsTargetDate: boolean;
}> = [
  { value: 'FALLA', label: STRATEGIC_TYPE_LABELS.FALLA, shortLabel: STRATEGIC_TYPE_SHORT_LABELS.FALLA, expectsTargetDate: true },
  { value: 'MEJORA', label: STRATEGIC_TYPE_LABELS.MEJORA, shortLabel: STRATEGIC_TYPE_SHORT_LABELS.MEJORA, expectsTargetDate: false },
  { value: 'INVESTIGACION', label: STRATEGIC_TYPE_LABELS.INVESTIGACION, shortLabel: STRATEGIC_TYPE_SHORT_LABELS.INVESTIGACION, expectsTargetDate: false },
  { value: 'NUEVO_PROYECTO', label: STRATEGIC_TYPE_LABELS.NUEVO_PROYECTO, shortLabel: STRATEGIC_TYPE_SHORT_LABELS.NUEVO_PROYECTO, expectsTargetDate: false },
  { value: 'CAMPUS_MARKETING', label: STRATEGIC_TYPE_LABELS.CAMPUS_MARKETING, shortLabel: STRATEGIC_TYPE_SHORT_LABELS.CAMPUS_MARKETING, expectsTargetDate: true },
  { value: 'SOPORTE_CONSULTA', label: STRATEGIC_TYPE_LABELS.SOPORTE_CONSULTA, shortLabel: STRATEGIC_TYPE_SHORT_LABELS.SOPORTE_CONSULTA, expectsTargetDate: false },
];

export const AREA_TYPE_LABELS: Record<LexLatinAreaType, string> = {
  EDITORIAL: 'LexLatin Web / Editorial',
  CAMPUS: 'Campus & Marketing',
  AGORA: 'Ágora & PerfilPlus',
  INFRAESTRUCTURA: 'Infraestructura y Soporte',
};

export const AREA_TYPE_OPTIONS: Array<{ value: LexLatinAreaType; label: string }> = [
  { value: 'EDITORIAL', label: AREA_TYPE_LABELS.EDITORIAL },
  { value: 'CAMPUS', label: AREA_TYPE_LABELS.CAMPUS },
  { value: 'AGORA', label: AREA_TYPE_LABELS.AGORA },
  { value: 'INFRAESTRUCTURA', label: AREA_TYPE_LABELS.INFRAESTRUCTURA },
];

export function isDateExpectedForType(type: StrategicAgreementType): boolean {
  return TYPE_REQUIRES_TARGET_DATE[type] ?? false;
}

export function isValidStrategicAgreementType(value: unknown): value is StrategicAgreementType {
  return typeof value === 'string' && value in STRATEGIC_TYPE_LABELS;
}

export function isValidLexLatinAreaType(value: unknown): value is LexLatinAreaType {
  return typeof value === 'string' && value in AREA_TYPE_LABELS;
}

export interface ClassifiedJiraIssue extends JiraIssueSnapshot {
  strategicType: StrategicAgreementType;
  area: LexLatinAreaType;
  isDuplicateOrReply: boolean;
  strategicTypeLabel: string;
  areaLabel: string;
  isManualOverride: boolean;
  overrideNote?: string;
}

export interface StrategicBreakdownSummary {
  totalIssues: number;
  totalHours: number;

  // Por Acuerdo (retrocompatible + tipos ampliados)
  byAgreement: {
    fallasCount: number;
    fallasHours: number;
    mejorasCount: number;
    mejorasHours: number;
    campusCount: number;
    campusHours: number;
    proyectosCount: number;
    proyectosHours: number;
    investigacionCount: number;
    investigacionHours: number;
    soporteCount: number;
    soporteHours: number;
  };

  // Mapa unificado por tipo
  byType: Record<StrategicAgreementType, { count: number; hours: number; label: string }>;

  // Por Área
  byArea: {
    editorialCount: number;
    editorialHours: number;
    campusCount: number;
    campusHours: number;
    agoraCount: number;
    agoraHours: number;
    infraCount: number;
    infraHours: number;
  };

  // Eficiencia y Complejidad
  efficiency: {
    totalRawTickets: number;
    duplicatesCount: number;
    netProductiveTickets: number;
    complexTicketsCount: number;
    complexTicketsHours: number;
  };

  // Listas filtradas
  campusIssues: ClassifiedJiraIssue[];
  projectIssues: ClassifiedJiraIssue[];
  complexIssues: ClassifiedJiraIssue[];
  classifiedIssues: ClassifiedJiraIssue[];
}

/**
 * Clasifica un issue de Jira según el acuerdo con LexLatin, respetando overrides manuales si existen.
 */
export function classifyIssue(
  issue: JiraIssueSnapshot,
  override?: TicketClassificationOverride | null,
): ClassifiedJiraIssue {
  const summaryLower = (issue.summary || '').toLowerCase();
  const resolutionLower = (issue.resolution || '').toLowerCase();
  const statusLower = (issue.status || '').toLowerCase();

  // 1. Detección de duplicado / réplica de correo
  const isDuplicateOrReply =
    resolutionLower.includes('duplicado') ||
    statusLower.includes('cancelado') ||
    (Boolean(summaryLower.startsWith('re:') || summaryLower.startsWith('rv:') || summaryLower.startsWith('fwd:')) &&
      (resolutionLower.includes('duplicado') || statusLower.includes('cancelado')));

  // 2. Clasificación automática por Área de LexLatin
  let area: LexLatinAreaType = 'INFRAESTRUCTURA';

  if (
    summaryLower.includes('campus') ||
    summaryLower.includes('landing') ||
    summaryLower.includes('gracias') ||
    summaryLower.includes('linkedin') ||
    summaryLower.includes('boletín') ||
    summaryLower.includes('boletin') ||
    summaryLower.includes('partnership') ||
    summaryLower.includes('marketing')
  ) {
    area = 'CAMPUS';
  } else if (
    summaryLower.includes('ágora') ||
    summaryLower.includes('agora') ||
    summaryLower.includes('perfilplus') ||
    summaryLower.includes('ayudantex') ||
    summaryLower.includes('datastudio') ||
    summaryLower.includes('rankings') ||
    summaryLower.includes('analytics') ||
    summaryLower.includes('rc2') ||
    summaryLower.includes('rc3')
  ) {
    area = 'AGORA';
  } else if (
    summaryLower.includes('drupal') ||
    summaryLower.includes('edición') ||
    summaryLower.includes('edicion') ||
    summaryLower.includes('nota') ||
    summaryLower.includes('noticias') ||
    summaryLower.includes('home') ||
    summaryLower.includes('redactor') ||
    summaryLower.includes('gazeta') ||
    summaryLower.includes('visitas') ||
    summaryLower.includes('etiquetas') ||
    summaryLower.includes('fichajes') ||
    summaryLower.includes('editor') ||
    summaryLower.includes('caché') ||
    summaryLower.includes('cache')
  ) {
    area = 'EDITORIAL';
  }

  // 3. Clasificación automática por Tipo de Ticket
  let strategicType: StrategicAgreementType = 'MEJORA';

  // A) Nuevo proyecto / fuera de alcance
  if (
    summaryLower.includes('proyecto:') ||
    summaryLower.includes('proyecto ') ||
    summaryLower.includes('rc2') ||
    summaryLower.includes('rc3') ||
    summaryLower.includes('datastudio') ||
    summaryLower.includes('ayudantex') ||
    summaryLower.includes('perfilplus para automatizar') ||
    summaryLower.includes('rankings analytics') ||
    summaryLower.includes('desarrollo a la medida')
  ) {
    strategicType = 'NUEVO_PROYECTO';
  }
  // B) Requerimientos Campus & Marketing
  else if (area === 'CAMPUS') {
    strategicType = 'CAMPUS_MARKETING';
  }
  // C) Falla / Mantenimiento correctivo
  else if (
    summaryLower.includes('error') ||
    summaryLower.includes('urgente') ||
    summaryLower.includes('falla') ||
    summaryLower.includes('vulnerab') ||
    summaryLower.includes('problema') ||
    summaryLower.includes('no funciona') ||
    summaryLower.includes('interrupción') ||
    summaryLower.includes('interrupcion') ||
    summaryLower.includes('se duplican') ||
    summaryLower.includes('se pierd') ||
    summaryLower.includes('sin sincronizar') ||
    summaryLower.includes('bug')
  ) {
    strategicType = 'FALLA';
  }
  // D) Investigación / Análisis técnico
  else if (
    summaryLower.includes('investig') ||
    summaryLower.includes('análisis') ||
    summaryLower.includes('analisis') ||
    summaryLower.includes('auditor') ||
    summaryLower.includes('diagnóstico') ||
    summaryLower.includes('diagnostico') ||
    summaryLower.includes('evaluar')
  ) {
    strategicType = 'INVESTIGACION';
  }
  // E) Soporte / Consulta operativa
  else if (
    summaryLower.includes('consulta') ||
    summaryLower.includes('duda') ||
    summaryLower.includes('acceso') ||
    summaryLower.includes('permiso') ||
    summaryLower.includes('contraseña') ||
    summaryLower.includes('password') ||
    summaryLower.includes('capacitaci')
  ) {
    strategicType = 'SOPORTE_CONSULTA';
  }
  // F) Mejora / Evolución (default)
  else {
    strategicType = 'MEJORA';
  }

  // 4. Aplicar override manual si existe
  let isManualOverride = false;
  let overrideNote: string | undefined;

  if (override && isValidStrategicAgreementType(override.strategicType)) {
    strategicType = override.strategicType;
    if (override.area && isValidLexLatinAreaType(override.area)) {
      area = override.area;
    }
    isManualOverride = true;
    overrideNote = override.customNote;
  }

  return {
    ...issue,
    strategicType,
    area,
    isDuplicateOrReply,
    strategicTypeLabel: STRATEGIC_TYPE_LABELS[strategicType],
    areaLabel: AREA_TYPE_LABELS[area],
    isManualOverride,
    overrideNote,
  };
}

/**
 * Calcula el resumen estratégico completo a partir de una lista de tickets y overrides opcionales.
 */
export function calculateStrategicBreakdown(
  issues: JiraIssueSnapshot[],
  overrides?: TicketClassificationOverrideMap | null,
): StrategicBreakdownSummary {
  const classifiedIssues = issues.map((issue) => classifyIssue(issue, overrides?.[issue.key] || overrides?.[issue.key.toUpperCase()]));

  // Filtrar duplicados para las métricas netas
  const netIssues = classifiedIssues.filter((i) => !i.isDuplicateOrReply);
  const duplicates = classifiedIssues.filter((i) => i.isDuplicateOrReply);

  // Por Tipo / Acuerdo
  const fallas = netIssues.filter((i) => i.strategicType === 'FALLA');
  const mejoras = netIssues.filter((i) => i.strategicType === 'MEJORA');
  const campus = netIssues.filter((i) => i.strategicType === 'CAMPUS_MARKETING');
  const proyectos = netIssues.filter((i) => i.strategicType === 'NUEVO_PROYECTO');
  const investigacion = netIssues.filter((i) => i.strategicType === 'INVESTIGACION');
  const soporte = netIssues.filter((i) => i.strategicType === 'SOPORTE_CONSULTA');

  // Por Área
  const editorial = netIssues.filter((i) => i.area === 'EDITORIAL');
  const campusArea = netIssues.filter((i) => i.area === 'CAMPUS');
  const agora = netIssues.filter((i) => i.area === 'AGORA');
  const infra = netIssues.filter((i) => i.area === 'INFRAESTRUCTURA');

  // Casos complejos (+6 horas)
  const complexIssues = netIssues.filter((i) => i.timeWorkedHours > 6);
  const complexTicketsHours = Number(complexIssues.reduce((sum, i) => sum + i.timeWorkedHours, 0).toFixed(2));

  const sumHours = (list: ClassifiedJiraIssue[]) =>
    Number(list.reduce((sum, i) => sum + i.timeWorkedHours, 0).toFixed(2));

  const fallasHours = sumHours(fallas);
  const mejorasHours = sumHours(mejoras);
  const campusHours = sumHours(campus);
  const proyectosHours = sumHours(proyectos);
  const investigacionHours = sumHours(investigacion);
  const soporteHours = sumHours(soporte);

  return {
    totalIssues: classifiedIssues.length,
    totalHours: Number(classifiedIssues.reduce((sum, i) => sum + i.timeWorkedHours, 0).toFixed(2)),

    byAgreement: {
      fallasCount: fallas.length,
      fallasHours,
      mejorasCount: mejoras.length,
      mejorasHours,
      campusCount: campus.length,
      campusHours,
      proyectosCount: proyectos.length,
      proyectosHours,
      investigacionCount: investigacion.length,
      investigacionHours,
      soporteCount: soporte.length,
      soporteHours,
    },

    byType: {
      FALLA: { count: fallas.length, hours: fallasHours, label: STRATEGIC_TYPE_LABELS.FALLA },
      MEJORA: { count: mejoras.length, hours: mejorasHours, label: STRATEGIC_TYPE_LABELS.MEJORA },
      INVESTIGACION: { count: investigacion.length, hours: investigacionHours, label: STRATEGIC_TYPE_LABELS.INVESTIGACION },
      NUEVO_PROYECTO: { count: proyectos.length, hours: proyectosHours, label: STRATEGIC_TYPE_LABELS.NUEVO_PROYECTO },
      CAMPUS_MARKETING: { count: campus.length, hours: campusHours, label: STRATEGIC_TYPE_LABELS.CAMPUS_MARKETING },
      SOPORTE_CONSULTA: { count: soporte.length, hours: soporteHours, label: STRATEGIC_TYPE_LABELS.SOPORTE_CONSULTA },
    },

    byArea: {
      editorialCount: editorial.length,
      editorialHours: sumHours(editorial),
      campusCount: campusArea.length,
      campusHours: sumHours(campusArea),
      agoraCount: agora.length,
      agoraHours: sumHours(agora),
      infraCount: infra.length,
      infraHours: sumHours(infra),
    },

    efficiency: {
      totalRawTickets: classifiedIssues.length,
      duplicatesCount: duplicates.length,
      netProductiveTickets: netIssues.length,
      complexTicketsCount: complexIssues.length,
      complexTicketsHours,
    },

    campusIssues: classifiedIssues.filter((i) => i.area === 'CAMPUS' || i.strategicType === 'CAMPUS_MARKETING'),
    projectIssues: classifiedIssues.filter((i) => i.strategicType === 'NUEVO_PROYECTO'),
    complexIssues,
    classifiedIssues,
  };
}

/**
 * Genera el texto ejecutivo de respuesta rápida para correo a Edith
 */
export function generateEmailBulletsForEdith(summary: StrategicBreakdownSummary, periodLabel: string): string {
  const { byAgreement, byArea, efficiency } = summary;

  const extraLines: string[] = [];
  if (byAgreement.investigacionCount > 0) {
    extraLines.push(
      `• Investigación / Análisis Técnico: ${byAgreement.investigacionCount} casos (${byAgreement.investigacionHours} h) — Diagnósticos profundos, auditorías técnicas y levantamiento de soluciones.`,
    );
  }
  if (byAgreement.soporteCount > 0) {
    extraLines.push(
      `• Soporte / Consulta Operativa: ${byAgreement.soporteCount} casos (${byAgreement.soporteHours} h) — Acompañamiento a usuarios, accesos y orientación operativa.`,
    );
  }

  return `PUNTOS ESTRATÉGICOS — GESTIÓN ${periodLabel.toUpperCase()}

1. CLASIFICACIÓN POR ACUERDOS CONTRACTUALES:
• Fallas / Mantenimiento Correctivo: ${byAgreement.fallasCount} casos (${byAgreement.fallasHours} h) — Incidencias de código Drupal, corrección de edición simultánea y parches de seguridad de servidores.
• Mejoras / Evolución Operativa: ${byAgreement.mejorasCount} casos (${byAgreement.mejorasHours} h) — Optimizaciones de caché, búsquedas con autocompletado y reconfiguración de vistas.
• Campus LexLatin & Marketing Digital: ${byAgreement.campusCount} requerimientos (${byAgreement.campusHours} h) — Publicación y actualización de Landing Pages del Programa Ejecutivo, creación de página de gracias y configuración de analítica LinkedIn.
• Nuevos Proyectos (Fuera de Alcance): ${byAgreement.proyectosCount} iniciativas levantadas (${byAgreement.proyectosHours} h) — Propuestas estratégicas de Ágora, AyudanteX, PerfilPlus y DataStudio que requieren cotización y aprobación previa.${extraLines.length ? `\n${extraLines.join('\n')}` : ''}

2. ORIGEN DE LAS SOLICITUDES POR ÁREAS:
• Operación Editorial / Redacción (Drupal): ${byArea.editorialCount} requerimientos
• Campus LexLatin & Marketing: ${byArea.campusCount} requerimientos
• Ágora & Plataformas Comerciales: ${byArea.agoraCount} requerimientos
• Infraestructura y Servidores: ${byArea.infraCount} requerimientos

3. EFICIENCIA OPERATIVA Y VOLUMEN DE TICKETS:
• Jira registró ${efficiency.totalRawTickets} tickets en el período.
• ${efficiency.duplicatesCount} tickets correspondieron a hilos de correo automáticos consolidados (respuestas "Re:...") que fueron cancelados de inmediato sin generar sobrecosto.
• Los requerimientos netos productivos fueron ${efficiency.netProductiveTickets} casos (menos de 1 por día hábil).
• ${efficiency.complexTicketsCount} casos complejos (+6h) concentraron ${efficiency.complexTicketsHours} horas técnicas de investigación profunda y desarrollo para garantizar la estabilidad del portal.`;
}
