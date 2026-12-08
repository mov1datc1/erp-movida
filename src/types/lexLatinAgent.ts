import type { LexLatinReportData } from '@/types/jiraLexLatin';
import type { StrategicAgreementType } from '@/lib/lexLatinClassification';

export type LexLatinAgentRequestStatus = 'SENT' | 'RESPONDED' | 'APPROVED' | 'DELIVERED' | 'CLOSED' | 'ERROR';
export type LexLatinAgentRequestType = 'OPERATIONS_VALIDATION' | 'DELIVERY_APPROVAL' | 'FINAL_DELIVERY' | 'TICKET_FOLLOWUP';

export interface LexLatinTeamMember {
  name: string;
  email: string;
  role?: string;
  source?: 'PROFILE' | 'ENCARGADO' | 'CONFIG';
}

export interface LexLatinFollowUpTicketItem {
  key: string;
  summary: string;
  status?: string;
  issueType?: string;
  missingInfo?: string[];
}

export interface LexLatinJiraUpdateResult {
  key: string;
  applied: boolean;
  fieldsUpdated: string[];
  summary: string;
  error?: string;
}

export interface LexLatinParsedTicketReply {
  key: string;
  workedHours?: number;
  estimateHours?: number;
  targetDate?: string;
  status?: string;
  classification?: StrategicAgreementType;
  comment?: string;
  notMine?: boolean;
}

export interface SendLexLatinFollowUpInput {
  period: string;
  recipientEmail: string;
  recipientName?: string;
  customMessage?: string;
  mode?: 'TEST' | 'LIVE';
  tickets: LexLatinFollowUpTicketItem[];
}

export interface LexLatinAgentRequestView {
  id: string;
  folio: string;
  period: string;
  type?: LexLatinAgentRequestType;
  status: LexLatinAgentRequestStatus;
  mode: 'TEST' | 'LIVE';
  recipient: string;
  recipientName?: string;
  sender?: string;
  subject: string;
  customMessage?: string;
  sentAt: string;
  messageId?: string;
  smtpAccepted?: string[];
  smtpRejected?: string[];
  smtpPending?: string[];
  smtpResponse?: string;
  responseAt?: string;
  responseFrom?: string;
  responseText?: string;
  issueKeys: string[];
  tickets?: LexLatinFollowUpTicketItem[];
  answeredKeys?: string[];
  pendingKeys?: string[];
  jiraUpdates?: LexLatinJiraUpdateResult[];
  warnings: string[];
  error?: string;
}

export interface PollLexLatinRepliesResult {
  matched: number;
  jiraUpdatedCount: number;
  requests: LexLatinAgentRequestView[];
  report?: LexLatinReportData | null;
}
