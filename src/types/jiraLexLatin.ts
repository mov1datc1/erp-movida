export interface JiraLexLatinConfigInput {
  activa: boolean;
  siteUrl: string;
  accountEmail: string;
  apiToken?: string;
  projectKey: string;
  timeWorkedFieldId: string;
  targetDateFieldId: string;
  impactFieldId: string;
  approverOperationsEmail: string;
  approverDeliveryEmail: string;
  recipientTo: string;
  recipientCc: string;
  cutoffStartDay: number;
  cutoffEndDay: number;
}

export interface JiraLexLatinConfigView extends Omit<JiraLexLatinConfigInput, 'apiToken'> {
  tokenConfigured: boolean;
  tokenLast4?: string;
  updatedAt?: string;
}

export interface JiraFieldOption {
  id: string;
  name: string;
  schemaType?: string;
}

export interface JiraSubtaskSnapshot {
  id: string;
  key: string;
  summary: string;
  status: string;
  statusCategory?: string;
  issueType: string;
  isSubtask: boolean;
  priority?: string | null;
  assignee?: string | null;
  resolution?: string | null;
  parentKey: string;
  parentSummary?: string | null;
  url: string;
  originalEstimateHours?: number | null;
  timeWorkedHours?: number;
}

export interface JiraIssueSnapshot {
  id: string;
  key: string;
  summary: string;
  issueType: string;
  isSubtask?: boolean;
  parentKey?: string | null;
  parentSummary?: string | null;
  subtasks?: JiraSubtaskSnapshot[];
  status: string;
  statusCategory: string;
  resolution: string | null;
  priority: string | null;
  impact: string | null;
  assignee: string | null;
  reporter: string | null;
  createdAt: string;
  updatedAt: string;
  resolvedAt: string | null;
  dueDate: string | null;
  targetDate: string | null;
  /** Horas registradas en worklogs cuya fecha cae dentro del periodo del reporte. */
  timeWorkedHours: number;
  /** Total histórico registrado en Jira para el ticket. */
  timeWorkedCumulativeHours: number;
  originalEstimateHours: number | null;
  resolutionHours: number | null;
  linkedIssueKeys: string[];
  url: string;
}

export interface LexLatinReportMetrics {
  created: number;
  resolved: number;
  updated: number;
  backlog: number;
  workedHours: number;
  workedHoursCumulative: number;
  ticketsWithWorkedHours: number;
  averageWorkedHoursPerTicket: number;
  averageResolutionHours: number;
  medianResolutionHours: number;
  missingWorkedTime: number;
  backlogWithoutEstimate: number;
  olderThan30Days: number;
  totalSubtasks?: number;
  ticketsWithSubtasks?: number;
  resolvedSubtasks?: number;
  openSubtasks?: number;
  maxSubtasksPerTicket?: number;
}

export interface LexLatinDailyPoint {
  date: string;
  label: string;
  created: number;
  resolved: number;
}

export interface LexLatinReportData {
  period: string;
  periodLabel: string;
  startDate: string;
  endDate: string;
  generatedAt: string;
  projectKey: string;
  metrics: LexLatinReportMetrics;
  daily: LexLatinDailyPoint[];
  issues: JiraIssueSnapshot[];
  backlog: JiraIssueSnapshot[];
  qualityWarnings: string[];
}

export interface JiraIssueFollowUpUpdate {
  workedHours?: number;
  estimateHours?: number;
  targetDate?: string;
  status?: string;
  comment?: string;
  commentAuthor?: string;
}

export interface JiraIssueWriteBackResult {
  key: string;
  applied: boolean;
  fieldsUpdated: string[];
  summary: string;
  error?: string;
}
