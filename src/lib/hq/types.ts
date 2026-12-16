export type HQAgentKey =
  | 'core'
  | 'lexlatin'
  | 'contable'
  | 'pm'
  | 'cxc'
  | 'crm'
  | 'cxp'
  | 'factura'
  | 'devops'
  | 'asistente';

export type HQAgentStatus = 'working' | 'approval' | 'config' | 'paused' | 'roadmap';

export type HQAgentMaturity = 'REAL' | 'LECTURA' | 'ROADMAP';

export type HQRoomId =
  | 'socios'
  | 'finanzas'
  | 'nucleo'
  | 'comercial'
  | 'operaciones'
  | 'direccion';

export interface HQApprovalItem {
  id: string;
  agentKey: HQAgentKey;
  tipoAccion: string;
  titulo: string;
  descripcion: string;
  montoLabel?: string;
  destinatario?: string;
  asunto?: string;
  contenido?: string;
  estado: string;
  creadoEn: string;
  /** Cuando viene de un módulo externo (ej. Buzón WhatsApp / LexLatin) abre la ruta del ERP */
  externalHref?: string;
  externalCta?: string;
  /** True si es una aprobación ejecutable directamente desde Movida HQ */
  executable: boolean;
}

export interface HQActivityItem {
  id: string;
  agentKey: HQAgentKey;
  agentName: string;
  tipo: 'ok' | 'warn' | 'info' | 'error';
  titulo: string;
  detalle?: string;
  hora: string;
  createdAtIso: string;
}

export interface HQQueueItem {
  id: string;
  titulo: string;
  ref: string;
  prioridad?: string;
}

export interface HQAgentState {
  id: HQAgentKey;
  name: string;
  role: string;
  room: HQRoomId;
  color: string;
  home: { x: number; y: number };
  status: HQAgentStatus;
  maturity: HQAgentMaturity;
  fase: string;
  erpHref: string;
  erpLabel: string;
  pausado: boolean;
  requiereAprobacion: boolean;
  canRunScan: boolean;
  scanLabel?: string;
  tools: string[];
  guardrails: string[];
  currentTask: string;
  currentRef: string;
  progress: number;
  lastRunAt: string | null;
  stats: {
    accionesHoy: number;
    pendientes: number;
    totalHistorial: number;
    metricaExtraLabel: string;
    metricaExtraValor: string;
  };
  approvals: HQApprovalItem[];
  queue: HQQueueItem[];
  logs: HQActivityItem[];
  note?: string;
}

export interface HQOrderToCashItem {
  facturaId: string;
  folio: string;
  proyectoLabel: string;
  clienteNombre: string;
  montoLabel: string;
  stepIndex: number; // 0..5 -> Entregable, Factura, Enviada, Recordatorio, Pago, Conciliado
  estatusLabel: string;
}

export interface HQPartnerBadge {
  initials: string;
  nombre: string;
  email: string;
  color: string;
}

export interface HQPermissions {
  canView: boolean;
  canCreate: boolean;
  canEdit: boolean;
  isSuperAdmin: boolean;
}

export interface HQSnapshot {
  generatedAt: string;
  currentUser: {
    nombre: string;
    email: string;
    initials: string;
  };
  permissions: HQPermissions;
  kpis: {
    agentesActivos: number;
    agentesReales: number;
    totalAgentes: number;
    accionesHoy: number;
    accionesSemana: number;
    porCobrarMxn: number;
    porCobrarUsd: number;
    proyectosActivos: number;
    aprobacionesPendientes: number;
    comprobantesWaPendientes: number;
    tareasVencidas: number;
    leadsActivos: number;
  };
  partners: HQPartnerBadge[];
  agents: HQAgentState[];
  approvals: HQApprovalItem[];
  recentFeed: HQActivityItem[];
  orderToCash: HQOrderToCashItem[];
}
