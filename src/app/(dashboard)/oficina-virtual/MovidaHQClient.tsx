'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  Bot,
  BrainCircuit,
  Briefcase,
  CalendarClock,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Copy,
  ExternalLink,
  FolderKanban,
  Hand,
  Headset,
  Landmark,
  Loader2,
  Mail,
  MailCheck,
  Maximize2,
  Megaphone,
  MessageSquare,
  Minimize2,
  Minus,
  Network,
  Pause,
  Play,
  Plus,
  Receipt,
  RefreshCw,
  Repeat,
  RotateCcw,
  Search,
  Send,
  ServerCog,
  Shield,
  Sparkles,
  Users,
  Wallet,
  X,
  Zap,
} from 'lucide-react';
import type {
  HQAgentKey,
  HQAgentState,
  HQApprovalItem,
  HQRoomId,
  HQSnapshot,
} from '@/lib/hq/types';
import type { MarketingChannel } from '@/lib/hq/comercialMarketingAgent';
import {
  assignTaskToAgentAction,
  generateMarketingPackAction,
  refreshHQAction,
  resolveApprovalAction,
  runAgentScanAction,
  runAllAgentsScanAction,
  toggleAgentFlagsAction,
} from './actions';
import './movida-hq.css';

interface MovidaHQClientProps {
  initialSnapshot: HQSnapshot;
}

interface RoomDef {
  id: HQRoomId;
  x: number;
  y: number;
  w: number;
  h: number;
  name: string;
  sub: string;
  floor: string;
}

const ROOMS: RoomDef[] = [
  {
    id: 'socios',
    x: 30,
    y: 30,
    w: 360,
    h: 270,
    name: 'SALA DE SOCIOS',
    sub: 'Aprobaciones · Comité',
    floor: 'linear-gradient(135deg,#eef4ff,#dce8ff)',
  },
  {
    id: 'finanzas',
    x: 420,
    y: 30,
    w: 500,
    h: 400,
    name: 'FINANZAS',
    sub: 'WhatsApp WA · Cobranza · CXP · Facturas',
    floor: 'linear-gradient(135deg,#f0fdf4,#dcfce7)',
  },
  {
    id: 'nucleo',
    x: 950,
    y: 30,
    w: 220,
    h: 820,
    name: 'NÚCLEO IA',
    sub: 'Orquestador · Memoria',
    floor: 'linear-gradient(135deg,#00015c,#0a0b2e)',
  },
  {
    id: 'comercial',
    x: 30,
    y: 330,
    w: 360,
    h: 250,
    name: 'COMERCIAL & MKT',
    sub: 'CRM · Leads · Contenido',
    floor: 'linear-gradient(135deg,#fff7ed,#ffedd5)',
  },
  {
    id: 'operaciones',
    x: 420,
    y: 460,
    w: 500,
    h: 390,
    name: 'OPERACIONES',
    sub: 'Proyectos PM · Soporte LexLatin',
    floor: 'linear-gradient(135deg,#eff6ff,#dbeafe)',
  },
  {
    id: 'direccion',
    x: 30,
    y: 610,
    w: 360,
    h: 240,
    name: 'DIRECCIÓN',
    sub: 'Recordatorios · Agenda',
    floor: 'linear-gradient(135deg,#fdf2f8,#fce7f3)',
  },
];

const APPROVAL_SPOTS = [
  { x: 325, y: 248 },
  { x: 250, y: 265 },
  { x: 355, y: 185 },
  { x: 185, y: 255 },
  { x: 345, y: 120 },
];

const STATUS_META = {
  working: { label: 'Activo', bg: 'bg-emerald-100 text-emerald-800', dot: '#16a34a' },
  approval: { label: 'Esperando OK', bg: 'bg-amber-100 text-amber-800', dot: '#f59e0b' },
  config: { label: 'Lectura ERP', bg: 'bg-sky-100 text-sky-800', dot: '#0070c0' },
  paused: { label: 'Pausado', bg: 'bg-slate-200 text-slate-600', dot: '#94a3b8' },
  roadmap: { label: 'Roadmap', bg: 'bg-slate-100 text-slate-500', dot: '#cbd5e1' },
};

const OTC_STEPS = [
  { label: 'Entregable', area: 'PM' },
  { label: 'Prefactura', area: 'Facturación' },
  { label: 'Enviada', area: 'Facturación' },
  { label: 'Cobranza', area: 'CXC' },
  { label: 'Pago', area: 'WhatsApp' },
  { label: 'Conciliado', area: 'Contable' },
];

function AgentIcon({ id, className = 'w-4 h-4' }: { id: HQAgentKey; className?: string }) {
  switch (id) {
    case 'core':
      return <BrainCircuit className={className} />;
    case 'lexlatin':
      return <Headset className={className} />;
    case 'contable':
      return <Landmark className={className} />;
    case 'pm':
      return <FolderKanban className={className} />;
    case 'cxc':
      return <MailCheck className={className} />;
    case 'crm':
      return <Megaphone className={className} />;
    case 'cxp':
      return <Wallet className={className} />;
    case 'factura':
      return <Receipt className={className} />;
    case 'asistente':
      return <CalendarClock className={className} />;
    case 'devops':
      return <ServerCog className={className} />;
    default:
      return <Bot className={className} />;
  }
}

function RoomPinIcon({ id }: { id: HQRoomId }) {
  const cls = 'w-4 h-4';
  switch (id) {
    case 'socios':
      return <Users className={cls} />;
    case 'finanzas':
      return <Briefcase className={cls} />;
    case 'nucleo':
      return <BrainCircuit className={cls} />;
    case 'comercial':
      return <Megaphone className={cls} />;
    case 'operaciones':
      return <FolderKanban className={cls} />;
    case 'direccion':
      return <CalendarClock className={cls} />;
  }
}

function IsoBox({
  x,
  y,
  w,
  d,
  h,
  colors,
  children,
}: {
  x: number;
  y: number;
  w: number;
  d: number;
  h: number;
  colors: [string, string, string];
  children?: React.ReactNode;
}) {
  return (
    <div className="mhq-box" style={{ left: x, top: y, width: w, height: d }}>
      <div
        className="mhq-face mhq-box-top"
        style={{ transform: `translateZ(${h}px)`, background: colors[0] }}
      />
      <div
        className="mhq-face"
        style={{
          left: 0,
          top: d,
          width: w,
          height: h,
          transformOrigin: 'top',
          transform: `translateZ(${h}px) rotateX(-90deg)`,
          background: colors[1],
        }}
      />
      <div
        className="mhq-face"
        style={{
          left: w,
          top: 0,
          width: h,
          height: d,
          transformOrigin: 'left',
          transform: `translateZ(${h}px) rotateY(90deg)`,
          background: colors[2],
        }}
      />
      {children}
    </div>
  );
}

function IsoScreen({
  x,
  y,
  w,
  h,
  z,
  color,
}: {
  x: number;
  y: number;
  w: number;
  h: number;
  z: number;
  color: string;
}) {
  return (
    <div
      className="mhq-screen"
      style={
        {
          left: x,
          top: y,
          width: w,
          height: h,
          '--sc': color,
          transformOrigin: 'top',
          transform: `translateZ(${z}px) rotateX(90deg)`,
        } as React.CSSProperties
      }
    />
  );
}

function IsoDesk({ x, y, color }: { x: number; y: number; color: string }) {
  const w = 118;
  const d = 54;
  return (
    <>
      <IsoBox x={x} y={y} w={w} d={d} h={26} colors={['#ffffff', '#dbe4f0', '#c2cfe3']} />
      <IsoScreen x={x + w / 2 - 22} y={y + 13} w={44} h={28} z={26} color={color} />
      <IsoBox x={x + w / 2 - 14} y={y + d + 6} w={28} d={22} h={14} colors={['#1e293b', '#0f172a', '#020617']} />
    </>
  );
}

interface OrbAnim {
  id: string;
  x: number;
  y: number;
  toX: number;
  toY: number;
  color: string;
  active: boolean;
}

interface ToastItem {
  id: string;
  text: string;
  tone: 'ok' | 'warn' | 'info' | 'error';
}

export default function MovidaHQClient({ initialSnapshot }: MovidaHQClientProps) {
  const [snapshot, setSnapshot] = useState<HQSnapshot>(initialSnapshot);
  const [selectedAgentId, setSelectedAgentId] = useState<HQAgentKey | null>(null);
  const [filterTab, setFilterTab] = useState<'all' | 'working' | 'approval' | 'config'>('all');
  const [search, setSearch] = useState('');
  const [modalTab, setModalTab] = useState<'act' | 'queue' | 'tools'>('act');

  // Camera & visual toggles
  const rootRef = useRef<HTMLDivElement | null>(null);
  const vpRef = useRef<HTMLDivElement | null>(null);
  const [cam, setCam] = useState({ x: -120, y: 10, s: 0.6 });
  const [camAnim, setCamAnim] = useState(true);
  const dragRef = useRef<{ x: number; y: number; cx: number; cy: number } | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [showNet, setShowNet] = useState(true);
  const [showBubbles, setShowBubbles] = useState(true);
  const [ambientMotion, setAmbientMotion] = useState(true);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [clock, setClock] = useState('--:--');
  const [otcIdx, setOtcIdx] = useState(0);
  const [wanderOffsets, setWanderOffsets] = useState<Record<string, { dx: number; dy: number }>>({});
  const [orbs, setOrbs] = useState<OrbAnim[]>([]);
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  // Busy states & modal form state
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [taskInput, setTaskInput] = useState('');
  const [mktTopic, setMktTopic] = useState('');
  const [approvalDrafts, setApprovalDrafts] = useState<
    Record<string, { destinatario: string; asunto: string; contenido: string }>
  >({});
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const pushToast = useCallback((text: string, tone: ToastItem['tone'] = 'info') => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    setToasts((prev) => [...prev.slice(-3), { id, text, tone }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4500);
  }, []);

  // Clock in Mexico City
  useEffect(() => {
    const updateClock = () =>
      setClock(
        new Intl.DateTimeFormat('es-MX', {
          timeZone: 'America/Mexico_City',
          hour: '2-digit',
          minute: '2-digit',
        }).format(new Date())
      );
    updateClock();
    const t = setInterval(updateClock, 15000);
    return () => clearInterval(t);
  }, []);

  // Fit isometric camera to container
  const fitCamera = useCallback(() => {
    const rect = vpRef.current?.getBoundingClientRect();
    const w = rect?.width || 1200;
    const h = rect?.height || 760;
    const usableW = Math.max(480, w - 360);
    const usableH = Math.max(380, h - 250);
    const s = Math.max(0.36, Math.min(usableW / 1450, usableH / 900, 0.88));
    setCamAnim(true);
    setCam({ x: w > 1100 ? -155 : 0, y: 12, s });
  }, []);

  useEffect(() => {
    fitCamera();
    const onResize = () => fitCamera();
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, [fitCamera]);

  // Subtle ambient drift around home desk for active agents
  useEffect(() => {
    if (!ambientMotion) return;
    const interval = setInterval(() => {
      setWanderOffsets((prev) => {
        const next = { ...prev };
        for (const a of snapshot.agents) {
          if (a.status === 'working' && a.id !== 'core') {
            next[a.id] = {
              dx: Math.round((Math.random() - 0.5) * 34),
              dy: Math.round((Math.random() - 0.5) * 20),
            };
          } else {
            next[a.id] = { dx: 0, dy: 0 };
          }
        }
        return next;
      });
    }, 5500);
    return () => clearInterval(interval);
  }, [ambientMotion, snapshot.agents]);

  // Escape closes modal
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setSelectedAgentId(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // Auto-refresh snapshot every 60s
  useEffect(() => {
    const t = setInterval(async () => {
      const res = await refreshHQAction();
      if (res.success && res.snapshot) {
        setSnapshot(res.snapshot);
      }
    }, 60000);
    return () => clearInterval(t);
  }, []);

  // Fire animated orb between two world coords
  const launchOrb = useCallback((from: { x: number; y: number }, to: { x: number; y: number }, color: string) => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    setOrbs((prev) => [...prev, { id, x: from.x, y: from.y, toX: to.x, toY: to.y, color, active: false }]);
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        setOrbs((prev) => prev.map((o) => (o.id === id ? { ...o, x: o.toX, y: o.toY, active: true } : o)));
      });
    });
    setTimeout(() => {
      setOrbs((prev) => prev.filter((o) => o.id !== id));
    }, 1250);
  }, []);

  // Compute live positions (agents with pending approvals walk to Sala de Socios)
  const agentPositions = useMemo(() => {
    const map: Record<string, { x: number; y: number }> = {};
    let apprSpotIdx = 0;
    for (const a of snapshot.agents) {
      if (a.status === 'approval') {
        const spot = APPROVAL_SPOTS[apprSpotIdx % APPROVAL_SPOTS.length];
        apprSpotIdx++;
        map[a.id] = spot;
      } else {
        const off = wanderOffsets[a.id] || { dx: 0, dy: 0 };
        map[a.id] = { x: a.home.x + off.dx, y: a.home.y + off.dy };
      }
    }
    return map;
  }, [snapshot.agents, wanderOffsets]);

  const selectedAgent: HQAgentState | null = useMemo(
    () => snapshot.agents.find((a) => a.id === selectedAgentId) || null,
    [snapshot.agents, selectedAgentId]
  );

  // Sync editable drafts when opening agent modal
  useEffect(() => {
    if (!selectedAgent) return;
    setApprovalDrafts((prev) => {
      const next = { ...prev };
      for (const ap of selectedAgent.approvals) {
        if (!next[ap.id]) {
          next[ap.id] = {
            destinatario: ap.destinatario || '',
            asunto: ap.asunto || ap.titulo,
            contenido: ap.contenido || '',
          };
        }
      }
      return next;
    });
  }, [selectedAgent]);

  const filteredAgents = useMemo(() => {
    const q = search.trim().toLowerCase();
    return snapshot.agents.filter((a) => {
      if (filterTab === 'working' && a.status !== 'working') return false;
      if (filterTab === 'approval' && a.status !== 'approval') return false;
      if (filterTab === 'config' && a.maturity === 'REAL') return false;
      if (!q) return true;
      return (
        a.name.toLowerCase().includes(q) ||
        a.role.toLowerCase().includes(q) ||
        a.currentTask.toLowerCase().includes(q) ||
        a.currentRef.toLowerCase().includes(q)
      );
    });
  }, [snapshot.agents, filterTab, search]);

  // Camera zoom / pan handlers
  const zoomBy = (factor: number) => {
    setCamAnim(true);
    setCam((c) => ({ ...c, s: Math.max(0.32, Math.min(1.5, Number((c.s * factor).toFixed(3)))) }));
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest('.mhq-agent-hit')) return;
    dragRef.current = { x: e.clientX, y: e.clientY, cx: cam.x, cy: cam.y };
    setCamAnim(false);
    setIsDragging(true);
  };
  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragRef.current) return;
    const dx = e.clientX - dragRef.current.x;
    const dy = e.clientY - dragRef.current.y;
    setCam((c) => ({ ...c, x: dragRef.current!.cx + dx, y: dragRef.current!.cy + dy }));
  };
  const handlePointerUp = () => {
    dragRef.current = null;
    setIsDragging(false);
  };
  const handleWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    const factor = e.deltaY < 0 ? 1.08 : 0.92;
    setCamAnim(false);
    setCam((c) => ({ ...c, s: Math.max(0.32, Math.min(1.5, c.s * factor)) }));
  };

  const toggleFullscreen = async () => {
    try {
      if (!document.fullscreenElement && rootRef.current) {
        await rootRef.current.requestFullscreen();
        setIsFullscreen(true);
      } else if (document.fullscreenElement) {
        await document.exitFullscreen();
        setIsFullscreen(false);
      }
    } catch {
      // ignore fullscreen denial
    }
  };

  // Real Server Actions
  const handleRefresh = async () => {
    setBusyAction('refresh');
    const res = await refreshHQAction();
    setBusyAction(null);
    if (res.success && res.snapshot) {
      setSnapshot(res.snapshot);
      pushToast('Datos en vivo actualizados desde Supabase', 'ok');
    } else {
      pushToast(res.error || 'No se pudo actualizar', 'error');
    }
  };

  const handleRunAllScan = async () => {
    if (!snapshot.permissions.canCreate) {
      pushToast('Tu rol es solo lectura en Movida HQ', 'warn');
      return;
    }
    setBusyAction('scan-all');
    const corePos = agentPositions['core'] || { x: 1065, y: 440 };
    (['pm', 'cxc', 'crm'] as HQAgentKey[]).forEach((k, i) => {
      const target = agentPositions[k];
      const ag = snapshot.agents.find((x) => x.id === k);
      if (target && ag) {
        setTimeout(() => launchOrb(corePos, target, ag.color), i * 240);
      }
    });
    const res = await runAllAgentsScanAction();
    setBusyAction(null);
    if (res.success && res.snapshot) {
      setSnapshot(res.snapshot);
      pushToast(res.message || 'Escaneo completo finalizado', 'ok');
    } else {
      pushToast(res.error || 'Error ejecutando escaneo HQ', 'error');
    }
  };

  const handleRunSingleScan = async (agent: HQAgentState) => {
    if (!snapshot.permissions.canCreate) {
      pushToast('No tienes permiso de ejecución en Movida HQ', 'warn');
      return;
    }
    setBusyAction(`scan:${agent.id}`);
    const corePos = agentPositions['core'] || { x: 1065, y: 440 };
    const targetPos = agentPositions[agent.id] || agent.home;
    launchOrb(corePos, targetPos, agent.color);
    const res = await runAgentScanAction(agent.id);
    setBusyAction(null);
    if (res.success && res.snapshot) {
      setSnapshot(res.snapshot);
      pushToast(res.message || `${agent.name} completó el escaneo`, 'ok');
    } else {
      pushToast(res.error || 'Error en escaneo', 'error');
    }
  };

  const handleAssignTask = async (agent: HQAgentState) => {
    if (!taskInput.trim()) return;
    if (!snapshot.permissions.canCreate) {
      pushToast('No tienes permiso para asignar tareas a agentes', 'warn');
      return;
    }
    setBusyAction(`task:${agent.id}`);
    const res = await assignTaskToAgentAction(agent.id, taskInput.trim());
    setBusyAction(null);
    if (res.success && res.snapshot) {
      setSnapshot(res.snapshot);
      setTaskInput('');
      setModalTab('act');
      pushToast(res.message || 'Tarea procesada por el agente', 'ok');
    } else {
      pushToast(res.error || 'Error procesando tarea', 'error');
    }
  };

  const handleGenerateMarketing = async (channel: MarketingChannel) => {
    if (!snapshot.permissions.canCreate) {
      pushToast('No tienes permiso para generar contenido', 'warn');
      return;
    }
    setBusyAction(`mkt:${channel}`);
    const res = await generateMarketingPackAction({ channel, topic: mktTopic.trim() || undefined });
    setBusyAction(null);
    if (res.success && res.snapshot) {
      setSnapshot(res.snapshot);
      setMktTopic('');
      pushToast(res.message || 'Contenido marketing generado en Sala de Socios', 'ok');
    } else {
      pushToast(res.error || 'Error generando contenido', 'error');
    }
  };

  const handleResolveApproval = async (ap: HQApprovalItem, decision: 'APROBAR' | 'RECHAZAR') => {
    if (!snapshot.permissions.canEdit) {
      pushToast('Tu rol no tiene permiso para aprobar acciones', 'warn');
      return;
    }
    setBusyAction(`appr:${ap.id}`);
    const draft = approvalDrafts[ap.id];
    const res = await resolveApprovalAction({
      approvalId: ap.id,
      decision,
      editedRecipient: draft?.destinatario,
      editedSubject: draft?.asunto,
      editedContent: draft?.contenido,
    });
    setBusyAction(null);
    if (res.success && res.snapshot) {
      setSnapshot(res.snapshot);
      pushToast(res.message || 'Aprobación actualizada', decision === 'APROBAR' ? 'ok' : 'warn');
    } else {
      pushToast(res.error || res.message || 'Error procesando aprobación', 'error');
    }
  };

  const handleToggleFlags = async (agent: HQAgentState, patch: { pausado?: boolean; requiereAprobacion?: boolean }) => {
    if (!snapshot.permissions.canEdit) {
      pushToast('Solo roles con permiso de edición pueden cambiar esto', 'warn');
      return;
    }
    setBusyAction(`cfg:${agent.id}`);
    const res = await toggleAgentFlagsAction({ agentKey: agent.id, ...patch });
    setBusyAction(null);
    if (res.success && res.snapshot) {
      setSnapshot(res.snapshot);
      pushToast(res.message || 'Configuración actualizada', 'info');
    } else {
      pushToast(res.error || 'Error guardando configuración', 'error');
    }
  };

  const handleCopy = async (id: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      pushToast('Contenido copiado al portapapeles', 'ok');
      setTimeout(() => setCopiedId(null), 2000);
    } catch {
      pushToast('No se pudo copiar al portapapeles', 'error');
    }
  };

  const openFirstApproval = () => {
    const agWithAppr = snapshot.agents.find((a) => a.approvals.length > 0);
    if (agWithAppr) {
      setSelectedAgentId(agWithAppr.id);
      setModalTab('act');
    } else {
      pushToast('Todo al día: no hay aprobaciones pendientes en Sala de Socios', 'ok');
    }
  };

  const currentOtc = snapshot.orderToCash[otcIdx % Math.max(1, snapshot.orderToCash.length)] || null;
  const coreHome = snapshot.agents.find((a) => a.id === 'core')?.home || { x: 1065, y: 440 };

  return (
    <div ref={rootRef} className="mhq-root">
      {/* 3D ISOMETRIC VIEWPORT */}
      <div
        ref={vpRef}
        className={`mhq-viewport ${isDragging ? 'dragging' : ''}`}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerLeave={handlePointerUp}
        onWheel={handleWheel}
      >
        <div
          className="mhq-stage"
          style={{
            transition: camAnim ? 'transform 0.55s cubic-bezier(.3,.8,.3,1)' : 'none',
            transform: `translate(${cam.x}px, ${cam.y}px) scale(${cam.s})`,
          }}
        >
          <div className="mhq-world">
            <div className="mhq-base-s" />
            <div className="mhq-base-e" />

            {/* 6 ROOMS */}
            {ROOMS.map((r) => (
              <React.Fragment key={r.id}>
                <div
                  className={`mhq-room ${r.id === 'nucleo' ? 'mhq-room-nucleo' : ''}`}
                  style={{ left: r.x, top: r.y, width: r.w, height: r.h }}
                >
                  <div className="mhq-room-floor" style={{ background: r.floor }} />
                  <div className="mhq-room-label">
                    {r.name}
                    <small>{r.sub}</small>
                  </div>
                  <div className="mhq-wall mhq-wall-n" style={{ width: r.w, height: 46 }} />
                  <div className="mhq-wall mhq-wall-w" style={{ width: 46, height: r.h }} />
                </div>
                <div className="mhq-bb-anchor" style={{ left: r.x + r.w - 44, top: r.y + 44 }}>
                  <div className="mhq-bb">
                    <div className="mhq-bb-inner">
                      <div className="mhq-pin">
                        <span>
                          <RoomPinIcon id={r.id} />
                        </span>
                      </div>
                    </div>
                  </div>
                </div>
              </React.Fragment>
            ))}

            {/* DESKS FOR NON-CORE AGENTS */}
            {snapshot.agents
              .filter((a) => a.room !== 'nucleo')
              .map((a) => (
                <IsoDesk key={`desk-${a.id}`} x={a.home.x - 59} y={a.home.y - 108} color={a.color} />
              ))}

            {/* SALA DE SOCIOS: TABLE + BIG MONITOR */}
            <IsoBox x={115} y={108} w={190} d={98} h={30} colors={['#f8fafc', '#cbd5e1', '#94a3b8']} />
            <IsoScreen x={125} y={8} w={172} h={68} z={34} color="#58b7ff" />

            {/* OPERACIONES: STANDUP TABLE + KANBAN SCREEN */}
            <IsoBox x={700} y={700} w={170} d={88} h={28} colors={['#ffffff', '#dbe4f0', '#c2cfe3']} />
            <IsoScreen x={640} y={466} w={220} h={60} z={40} color="#0070c0" />

            {/* COMERCIAL: LOUNGE SOFA */}
            <IsoBox x={248} y={418} w={110} d={46} h={20} colors={['#fdba74', '#fb923c', '#ea580c']} />

            {/* NÚCLEO IA: 14 SERVER RACKS */}
            {Array.from({ length: 7 }).map((_, i) =>
              [985, 1105].map((rx) => (
                <IsoBox
                  key={`rack-${i}-${rx}`}
                  x={rx}
                  y={72 + i * 106}
                  w={52}
                  d={68}
                  h={94}
                  colors={['#1e293b', '#0f172a', '#06081a']}
                >
                  {[0, 1, 2, 3].map((k) => (
                    <div
                      key={k}
                      className="mhq-led"
                      style={{
                        left: 8 + k * 11,
                        top: 72 + (k % 2) * 5,
                        transform: `translateZ(${20 + k * 16}px) rotateX(-90deg)`,
                        background: k % 3 === 0 ? '#58b7ff' : '#22c55e',
                        color: k % 3 === 0 ? '#58b7ff' : '#22c55e',
                        animationDelay: `${(i * 0.17 + k * 0.23) % 1.4}s`,
                      }}
                    />
                  ))}
                </IsoBox>
              ))
            )}

            {/* PARTNERS IN SALA DE SOCIOS */}
            {snapshot.partners.slice(0, 3).map((p, i) => {
              const spots = [
                { x: 96, y: 170 },
                { x: 325, y: 165 },
                { x: 210, y: 235 },
              ];
              const pt = spots[i];
              return (
                <div key={p.email} className="mhq-bb-anchor" style={{ left: pt.x, top: pt.y }}>
                  <div className="mhq-bb">
                    <div className="mhq-bb-inner">
                      <div className="mhq-partner-avatar" style={{ background: p.color }} title={p.nombre}>
                        {p.initials}
                      </div>
                      <div className="mt-1 px-2 py-0.5 rounded-full bg-white text-[#00015c] border border-slate-200 text-[10px] font-bold shadow-xs whitespace-nowrap">
                        {p.nombre.split(' ')[0]}
                      </div>
                    </div>
                  </div>
                </div>
              );
            })}

            {/* SVG NETWORK LINES TO MOVIDA CORE */}
            {showNet && (
              <svg className="mhq-net" viewBox="0 0 1200 880">
                {snapshot.agents
                  .filter((a) => a.id !== 'core')
                  .map((a) => {
                    const pos = agentPositions[a.id] || a.home;
                    const mx = (pos.x + coreHome.x) / 2;
                    const my = Math.min(pos.y, coreHome.y) - 55;
                    return (
                      <path
                        key={`net-${a.id}`}
                        d={`M${coreHome.x} ${coreHome.y} Q ${mx} ${my} ${pos.x} ${pos.y}`}
                        stroke={a.color}
                      />
                    );
                  })}
              </svg>
            )}

            {/* ANIMATED HANDOFF ORBS */}
            {orbs.map((o) => (
              <div
                key={o.id}
                className="mhq-orb"
                style={{ left: o.x, top: o.y, '--c': o.color } as React.CSSProperties}
              >
                <div className="mhq-bb">
                  <div className="mhq-bb-inner">
                    <div className="mhq-orb-core" />
                  </div>
                </div>
              </div>
            ))}

            {/* 10 ISOMETRIC AGENTS */}
            {snapshot.agents.map((a) => {
              const pos = agentPositions[a.id] || a.home;
              const stMeta = STATUS_META[a.status];
              const isSelected = selectedAgentId === a.id;
              return (
                <div
                  key={a.id}
                  className={`mhq-agent ${isSelected ? 'selected' : ''} ${
                    a.status === 'approval' ? 'has-approval' : ''
                  } ${a.status === 'working' ? 'is-working' : ''} ${
                    a.maturity === 'ROADMAP' ? 'is-roadmap' : ''
                  }`}
                  style={
                    {
                      left: pos.x,
                      top: pos.y,
                      '--c': a.color,
                      '--st': stMeta.dot,
                    } as React.CSSProperties
                  }
                >
                  <div className="mhq-agent-shadow" />
                  <div className="mhq-agent-ring" />
                  <div className="mhq-bb">
                    <div
                      className="mhq-bb-inner mhq-agent-hit"
                      onClick={(e) => {
                        e.stopPropagation();
                        setSelectedAgentId(a.id);
                        setModalTab('act');
                      }}
                    >
                      {showBubbles && (
                        <div
                          className={`mhq-bubble ${
                            a.status === 'approval'
                              ? 'mhq-bubble-approval'
                              : a.status === 'config'
                                ? 'mhq-bubble-config'
                                : ''
                          }`}
                        >
                          {a.status === 'approval'
                            ? `${a.approvals.length} aprobación(es) pendiente(s)`
                            : a.status === 'paused'
                              ? 'Agente pausado'
                              : a.currentTask}
                        </div>
                      )}
                      <div className="mhq-bot">
                        <div className="mhq-bot-ant" />
                        <div className="mhq-bot-head">
                          <div className="mhq-bot-visor">
                            <i />
                            <i />
                          </div>
                        </div>
                        <div className="mhq-bot-body">
                          <AgentIcon id={a.id} className="w-4 h-4" />
                        </div>
                        <div className="mhq-bot-st" />
                      </div>
                      <div className="mhq-tag">
                        {a.name}
                        {a.maturity === 'REAL' && <span className="mhq-tag-real">REAL</span>}
                        {a.maturity === 'LECTURA' && <span className="mhq-tag-read">ERP</span>}
                      </div>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* TOP HEADER OVERLAY */}
      <header className="mhq-glass absolute left-3 right-3 top-3 h-[58px] rounded-2xl px-4 flex items-center gap-3 z-20">
        <div className="flex items-center gap-2.5 shrink-0">
          <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-[#00015c] to-[#0070c0] text-white flex items-center justify-center shadow-sm">
            <Bot className="w-5 h-5 text-[#58b7ff]" />
          </div>
          <div className="leading-tight">
            <div className="font-extrabold text-[15px] text-[#00015c] tracking-tight">Movida HQ</div>
            <div className="text-[11px] font-medium text-slate-500">Oficina Virtual · Agentes Reales</div>
          </div>
        </div>

        <label className="hidden md:flex items-center gap-2 bg-slate-100/90 border border-slate-200/80 rounded-xl px-3 py-1.5 flex-1 max-w-[320px] text-xs text-slate-500 focus-within:border-[#0070c0] focus-within:bg-white transition-colors">
          <Search className="w-3.5 h-3.5 shrink-0" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Buscar agente, tarea, proyecto o folio..."
            className="bg-transparent outline-none flex-1 text-slate-800 placeholder:text-slate-400"
          />
        </label>

        <div className="flex-1" />

        {snapshot.permissions.canCreate && (
          <button
            type="button"
            onClick={handleRunAllScan}
            disabled={busyAction !== null}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-gradient-to-r from-[#00015c] to-[#0070c0] hover:brightness-110 disabled:opacity-60 text-white text-xs font-bold shadow-sm transition-all cursor-pointer"
          >
            {busyAction === 'scan-all' ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Zap className="w-3.5 h-3.5 text-[#58b7ff]" />
            )}
            <span className="hidden sm:inline">Escanear HQ</span>
          </button>
        )}

        <button
          type="button"
          onClick={handleRefresh}
          disabled={busyAction !== null}
          title="Recargar datos reales desde Supabase"
          className="p-2 rounded-xl bg-slate-100 hover:bg-blue-50 text-slate-700 hover:text-[#0070c0] transition-colors cursor-pointer"
        >
          <RefreshCw className={`w-4 h-4 ${busyAction === 'refresh' ? 'animate-spin' : ''}`} />
        </button>

        <button
          type="button"
          onClick={toggleFullscreen}
          title={isFullscreen ? 'Salir de pantalla completa' : 'Pantalla completa'}
          className="hidden sm:flex p-2 rounded-xl bg-slate-100 hover:bg-blue-50 text-slate-700 hover:text-[#0070c0] transition-colors cursor-pointer"
        >
          {isFullscreen ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
        </button>

        <div className="hidden lg:flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-emerald-600 text-white text-[11px] font-extrabold tracking-wide shadow-xs">
          <span className="w-2 h-2 rounded-full bg-white animate-pulse" />
          EN VIVO
        </div>

        <span className="hidden xl:inline text-xs font-bold text-slate-600 tabular-nums">{clock}</span>

        <div className="hidden md:flex -space-x-2">
          {snapshot.partners.slice(0, 3).map((p) => (
            <div
              key={p.email}
              title={`${p.nombre} (${p.email})`}
              style={{ background: p.color }}
              className="w-8 h-8 rounded-full border-2 border-white text-white text-[11px] font-extrabold flex items-center justify-center shadow-xs"
            >
              {p.initials}
            </div>
          ))}
        </div>
      </header>

      {/* REAL KPI STRIP */}
      <section className="absolute left-3 top-[82px] right-3 xl:right-[368px] flex flex-wrap gap-2.5 z-10 pointer-events-none">
        <div className="mhq-glass rounded-2xl px-3.5 py-2.5 min-w-[148px] pointer-events-auto">
          <div className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-500">
            <Bot className="w-3.5 h-3.5 text-[#0070c0]" />
            Agentes en producción
          </div>
          <div className="text-xl font-black text-[#00015c] leading-tight mt-1">
            {snapshot.kpis.agentesReales}
            <span className="text-xs font-bold text-slate-400">/{snapshot.kpis.totalAgentes}</span>
          </div>
          <div className="text-[10px] text-slate-500">{snapshot.kpis.agentesActivos} trabajando ahora</div>
        </div>

        <div className="mhq-glass rounded-2xl px-3.5 py-2.5 min-w-[148px] pointer-events-auto">
          <div className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-500">
            <Activity className="w-3.5 h-3.5 text-emerald-600" />
            Actividad real (7d)
          </div>
          <div className="text-xl font-black text-[#00015c] leading-tight mt-1">
            {snapshot.kpis.accionesSemana}
            <span className="ml-1.5 text-[11px] font-bold text-emerald-600">
              +{snapshot.kpis.accionesHoy} hoy
            </span>
          </div>
          <div className="text-[10px] text-slate-500">Bitácora auditable ERP</div>
        </div>

        <div className="mhq-glass rounded-2xl px-3.5 py-2.5 min-w-[168px] pointer-events-auto">
          <div className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-500">
            <Landmark className="w-3.5 h-3.5 text-[#0070c0]" />
            Por cobrar (CXC)
          </div>
          <div className="text-xl font-black text-[#00015c] leading-tight mt-1">
            ${Math.round(snapshot.kpis.porCobrarMxn).toLocaleString('es-MX')}
            <span className="text-[10px] font-bold text-slate-500 ml-1">MXN</span>
          </div>
          <div className="text-[10px] text-slate-500">
            {snapshot.kpis.porCobrarUsd > 0
              ? `+$${Math.round(snapshot.kpis.porCobrarUsd).toLocaleString('en-US')} USD · `
              : ''}
            {snapshot.kpis.proyectosActivos} proyectos activos
          </div>
        </div>

        <div className="hidden 2xl:block mhq-glass rounded-2xl px-3.5 py-2.5 min-w-[152px] pointer-events-auto">
          <div className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-500">
            <AlertTriangle className="w-3.5 h-3.5 text-amber-500" />
            Pulso PM / CRM
          </div>
          <div className="text-xl font-black text-[#00015c] leading-tight mt-1">
            {snapshot.kpis.tareasVencidas}
            <span className="text-[11px] font-semibold text-slate-500 ml-1">venc.</span>
            <span className="text-slate-300 mx-1.5">·</span>
            {snapshot.kpis.leadsActivos}
            <span className="text-[11px] font-semibold text-slate-500 ml-1">leads</span>
          </div>
          <div className="text-[10px] text-slate-500">
            {snapshot.kpis.comprobantesWaPendientes} recibo(s) WA pend.
          </div>
        </div>

        <button
          type="button"
          onClick={openFirstApproval}
          className={`mhq-glass rounded-2xl px-3.5 py-2.5 min-w-[155px] text-left pointer-events-auto transition-all cursor-pointer hover:scale-[1.02] ${
            snapshot.kpis.aprobacionesPendientes > 0 ? 'ring-2 ring-amber-400/80' : ''
          }`}
        >
          <div className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-500">
            <Hand className="w-3.5 h-3.5 text-amber-600" />
            Esperan a socios
          </div>
          <div className="text-xl font-black text-amber-700 leading-tight mt-1">
            {snapshot.kpis.aprobacionesPendientes}
            <span className="text-[11px] font-bold text-amber-600 ml-1.5">pendientes</span>
          </div>
          <div className="text-[10px] text-slate-500">Clic para revisar en Sala</div>
        </button>
      </section>

      {/* LEFT FLOATING MAP CONTROLS */}
      <nav className="mhq-glass absolute left-3 top-1/2 -translate-y-1/2 rounded-2xl p-1.5 flex flex-col gap-1 z-10">
        <button
          type="button"
          onClick={() => zoomBy(1.18)}
          title="Acercar"
          className="w-9 h-9 rounded-xl hover:bg-blue-50 text-slate-700 flex items-center justify-center cursor-pointer"
        >
          <Plus className="w-4 h-4" />
        </button>
        <button
          type="button"
          onClick={() => zoomBy(0.84)}
          title="Alejar"
          className="w-9 h-9 rounded-xl hover:bg-blue-50 text-slate-700 flex items-center justify-center cursor-pointer"
        >
          <Minus className="w-4 h-4" />
        </button>
        <button
          type="button"
          onClick={fitCamera}
          title="Centrar oficina"
          className="w-9 h-9 rounded-xl hover:bg-blue-50 text-slate-700 flex items-center justify-center cursor-pointer"
        >
          <RotateCcw className="w-4 h-4" />
        </button>
        <hr className="border-slate-200 my-0.5" />
        <button
          type="button"
          onClick={() => setShowNet((v) => !v)}
          title="Mostrar/ocultar conexiones con Movida Core"
          className={`w-9 h-9 rounded-xl flex items-center justify-center cursor-pointer ${
            showNet ? 'bg-blue-100 text-[#0070c0]' : 'text-slate-500 hover:bg-slate-100'
          }`}
        >
          <Network className="w-4 h-4" />
        </button>
        <button
          type="button"
          onClick={() => setShowBubbles((v) => !v)}
          title="Mostrar/ocultar burbujas de estado"
          className={`w-9 h-9 rounded-xl flex items-center justify-center cursor-pointer ${
            showBubbles ? 'bg-blue-100 text-[#0070c0]' : 'text-slate-500 hover:bg-slate-100'
          }`}
        >
          <MessageSquare className="w-4 h-4" />
        </button>
        <button
          type="button"
          onClick={() => setAmbientMotion((v) => !v)}
          title={ambientMotion ? 'Pausar movimiento ambiental' : 'Reanudar movimiento'}
          className={`w-9 h-9 rounded-xl flex items-center justify-center cursor-pointer ${
            !ambientMotion ? 'bg-amber-100 text-amber-700' : 'text-slate-500 hover:bg-slate-100'
          }`}
        >
          {ambientMotion ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4" />}
        </button>
      </nav>

      {/* RIGHT SIDEBAR: EQUIPO DE AGENTES */}
      <aside className="hidden xl:flex mhq-glass absolute right-3 top-[82px] bottom-3 w-[344px] rounded-2xl flex-col overflow-hidden z-10">
        <div className="px-4 pt-3.5 pb-2.5 border-b border-slate-200/80">
          <div className="flex items-center justify-between">
            <h2 className="font-extrabold text-[15px] text-[#00015c]">Equipo de agentes</h2>
            <span className="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 text-[11px] font-bold">
              {snapshot.kpis.agentesReales} reales
            </span>
          </div>
          <div className="grid grid-cols-4 gap-1 bg-slate-100 p-1 rounded-xl mt-2.5">
            {(
              [
                ['all', 'Todos'],
                ['working', 'Activos'],
                ['approval', 'OK'],
                ['config', 'Lectura'],
              ] as const
            ).map(([k, lbl]) => (
              <button
                key={k}
                type="button"
                onClick={() => setFilterTab(k)}
                className={`py-1 rounded-lg text-[11px] font-bold transition-all cursor-pointer ${
                  filterTab === k ? 'bg-white text-[#00015c] shadow-xs' : 'text-slate-500 hover:text-slate-700'
                }`}
              >
                {lbl}
              </button>
            ))}
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-2 space-y-1">
          {filteredAgents.map((a) => {
            const st = STATUS_META[a.status];
            return (
              <button
                key={a.id}
                type="button"
                onClick={() => {
                  setSelectedAgentId(a.id);
                  setModalTab('act');
                }}
                className={`w-full text-left flex gap-2.5 p-2.5 rounded-xl border transition-all cursor-pointer ${
                  selectedAgentId === a.id
                    ? 'bg-blue-50/90 border-blue-200'
                    : 'border-transparent hover:bg-slate-50/90 hover:border-slate-200/70'
                }`}
              >
                <div
                  className="w-10 h-10 rounded-xl shrink-0 flex items-center justify-center relative border-2"
                  style={{
                    color: a.color,
                    background: `${a.color}18`,
                    borderColor: `${a.color}55`,
                  }}
                >
                  <AgentIcon id={a.id} className="w-4 h-4" />
                  <span
                    className="w-2.5 h-2.5 rounded-full border-2 border-white absolute -right-1 -bottom-1"
                    style={{ background: st.dot }}
                  />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-1.5">
                    <span className="font-bold text-xs text-slate-900 truncate flex items-center gap-1">
                      {a.name}
                      {a.maturity === 'REAL' && (
                        <span className="px-1.5 py-0.2 rounded bg-[#0070c0]/15 text-[#0070c0] text-[9px] font-extrabold">
                          REAL
                        </span>
                      )}
                    </span>
                    <span className={`px-1.5 py-0.5 rounded-full text-[9px] font-bold shrink-0 ${st.bg}`}>
                      {a.approvals.length > 0 ? `${a.approvals.length} OK` : st.label}
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-500 truncate mt-0.5">{a.currentTask}</p>
                  <div className="h-1.5 bg-slate-100 rounded-full overflow-hidden mt-1.5">
                    <div
                      className="h-full rounded-full transition-all duration-500"
                      style={{
                        width: `${Math.min(100, a.progress)}%`,
                        background: a.status === 'approval' ? '#f59e0b' : a.color,
                      }}
                    />
                  </div>
                </div>
              </button>
            );
          })}
          {filteredAgents.length === 0 && (
            <div className="p-8 text-center text-xs text-slate-400">Sin agentes con ese filtro</div>
          )}
        </div>

        <div className="px-3.5 py-2.5 border-t border-slate-200/80 text-[10px] text-slate-500 flex items-center gap-1.5 bg-white/50">
          <Shield className="w-3.5 h-3.5 text-[#0070c0] shrink-0" />
          <span>Datos 100% reales conectados a Supabase, WhatsApp WA, Jira y SMTP.</span>
        </div>
      </aside>

      {/* BOTTOM BAR: REAL ORDER-TO-CASH + LIVE ACTIVITY */}
      <section className="hidden lg:flex absolute left-3 right-3 xl:right-[368px] bottom-3 gap-3 z-10">
        {/* ORDER TO CASH */}
        <div className="mhq-glass rounded-2xl px-4 py-3 flex-[1.25] min-w-0">
          <div className="flex items-center justify-between gap-2 mb-2.5">
            <div className="flex items-center gap-2 min-w-0">
              <Repeat className="w-4 h-4 text-[#0070c0] shrink-0" />
              <span className="font-extrabold text-xs text-[#00015c] truncate">
                Order-to-Cash · {currentOtc ? `${currentOtc.folio} · ${currentOtc.clienteNombre}` : 'Sin facturas'}
              </span>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              {currentOtc && (
                <span className="px-2 py-0.5 rounded-full bg-blue-50 text-[#00015c] text-[11px] font-bold">
                  {currentOtc.montoLabel}
                </span>
              )}
              {snapshot.orderToCash.length > 1 && (
                <>
                  <button
                    type="button"
                    onClick={() =>
                      setOtcIdx((i) => (i - 1 + snapshot.orderToCash.length) % snapshot.orderToCash.length)
                    }
                    className="p-1 rounded-lg hover:bg-slate-100 text-slate-500 cursor-pointer"
                  >
                    <ChevronLeft className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setOtcIdx((i) => (i + 1) % snapshot.orderToCash.length)}
                    className="p-1 rounded-lg hover:bg-slate-100 text-slate-500 cursor-pointer"
                  >
                    <ChevronRight className="w-3.5 h-3.5" />
                  </button>
                </>
              )}
            </div>
          </div>

          <div className="grid grid-cols-6 gap-1">
            {OTC_STEPS.map((st, idx) => {
              const cur = currentOtc ? currentOtc.stepIndex : 0;
              const isDone = idx < cur;
              const isCur = idx === cur;
              return (
                <div key={st.label} className="text-center relative">
                  <div
                    className={`w-7 h-7 mx-auto rounded-full flex items-center justify-center text-[11px] font-bold transition-all ${
                      isDone
                        ? 'bg-[#0070c0] text-white'
                        : isCur
                          ? 'bg-white border-2 border-[#0070c0] text-[#0070c0] ring-4 ring-[#58b7ff]/25'
                          : 'bg-slate-200 text-slate-500'
                    }`}
                  >
                    {isDone ? <Check className="w-3.5 h-3.5" /> : idx + 1}
                  </div>
                  <div className="text-[10px] font-bold text-slate-800 mt-1 truncate">{st.label}</div>
                  <div className="text-[9px] text-slate-400 truncate">{st.area}</div>
                </div>
              );
            })}
          </div>
        </div>

        {/* LIVE FEED */}
        <div className="mhq-glass rounded-2xl px-4 py-3 flex-1 min-w-0 max-h-[146px] flex flex-col">
          <div className="flex items-center justify-between mb-2">
            <span className="font-extrabold text-xs text-[#00015c] flex items-center gap-1.5">
              <Zap className="w-3.5 h-3.5 text-[#0070c0]" />
              Actividad real en vivo
            </span>
            <span className="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-700 text-[10px] font-bold">
              Supabase
            </span>
          </div>
          <div className="space-y-1.5 overflow-y-auto pr-1">
            {snapshot.recentFeed.slice(0, 5).map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setSelectedAgentId(item.agentKey)}
                className="w-full text-left flex items-center gap-2 text-[11px] hover:bg-blue-50/70 rounded-lg px-1.5 py-0.5 transition-colors cursor-pointer"
              >
                <span
                  className={`w-2 h-2 rounded-full shrink-0 ${
                    item.tipo === 'ok'
                      ? 'bg-emerald-500'
                      : item.tipo === 'warn'
                        ? 'bg-amber-500'
                        : item.tipo === 'error'
                          ? 'bg-rose-500'
                          : 'bg-[#0070c0]'
                  }`}
                />
                <span className="truncate flex-1 text-slate-700">
                  <strong className="text-slate-900">{item.agentName}</strong> · {item.titulo}
                </span>
                <span className="text-[10px] text-slate-400 tabular-nums shrink-0">{item.hora}</span>
              </button>
            ))}
            {snapshot.recentFeed.length === 0 && (
              <p className="text-xs text-slate-400 py-2">
                Haz clic en <strong>Escanear HQ</strong> para registrar la primera ronda de los agentes.
              </p>
            )}
          </div>
        </div>
      </section>

      {/* TOASTS */}
      <div className="fixed left-1/2 top-20 -translate-x-1/2 z-50 flex flex-col gap-2 items-center pointer-events-none">
        {toasts.map((t) => (
          <div
            key={t.id}
            className={`px-4 py-2.5 rounded-xl shadow-lg text-xs font-bold flex items-center gap-2 border backdrop-blur-md ${
              t.tone === 'ok'
                ? 'bg-emerald-50/95 border-emerald-300 text-emerald-900'
                : t.tone === 'error'
                  ? 'bg-rose-50/95 border-rose-300 text-rose-900'
                  : t.tone === 'warn'
                    ? 'bg-amber-50/95 border-amber-300 text-amber-900'
                    : 'bg-white/95 border-blue-200 text-[#00015c]'
            }`}
          >
            <Sparkles className="w-3.5 h-3.5 shrink-0" />
            <span>{t.text}</span>
          </div>
        ))}
      </div>

      {/* AGENT COMMAND MODAL */}
      {selectedAgent && (
        <div
          className="fixed inset-0 z-50 bg-[#0a0b2e]/45 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setSelectedAgentId(null)}
        >
          <div
            className="bg-white rounded-3xl shadow-2xl w-full max-w-[780px] max-h-[90vh] overflow-y-auto border border-slate-200"
            onClick={(e) => e.stopPropagation()}
          >
            {/* MODAL HERO */}
            <div
              className="relative px-6 py-5 border-b border-slate-200 flex flex-wrap items-center gap-4"
              style={{
                background: `linear-gradient(135deg, ${selectedAgent.color}20 0%, #ffffff 70%)`,
              }}
            >
              <div
                className="w-14 h-14 rounded-2xl flex items-center justify-center text-white shadow-md shrink-0"
                style={{ background: `linear-gradient(135deg, ${selectedAgent.color}, #00015c)` }}
              >
                <AgentIcon id={selectedAgent.id} className="w-7 h-7" />
              </div>
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <h3 className="text-xl font-black text-[#00015c]">{selectedAgent.name}</h3>
                  <span
                    className={`px-2 py-0.5 rounded-full text-[11px] font-bold ${
                      STATUS_META[selectedAgent.status].bg
                    }`}
                  >
                    ● {STATUS_META[selectedAgent.status].label}
                  </span>
                  <span className="px-2 py-0.5 rounded-full bg-[#00015c] text-white text-[10px] font-bold">
                    {selectedAgent.fase}
                  </span>
                </div>
                <p className="text-xs text-slate-600 mt-0.5">
                  {selectedAgent.role} · {ROOMS.find((r) => r.id === selectedAgent.room)?.name}
                </p>
              </div>
              <div className="flex items-center gap-2">
                {selectedAgent.canRunScan && snapshot.permissions.canCreate && (
                  <button
                    type="button"
                    onClick={() => handleRunSingleScan(selectedAgent)}
                    disabled={busyAction !== null}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[#0070c0] hover:bg-[#00015c] disabled:opacity-60 text-white text-xs font-bold transition-colors cursor-pointer"
                  >
                    {busyAction === `scan:${selectedAgent.id}` ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Zap className="w-3.5 h-3.5" />
                    )}
                    {selectedAgent.scanLabel || 'Escanear'}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setSelectedAgentId(null)}
                  className="w-9 h-9 rounded-xl bg-white border border-slate-200 hover:bg-slate-100 text-slate-600 flex items-center justify-center cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* MODAL BODY */}
            <div className="p-6 space-y-4">
              {selectedAgent.note && (
                <div className="rounded-xl bg-blue-50 border border-blue-200 px-3.5 py-2.5 text-xs text-[#00015c] flex items-start gap-2">
                  <Sparkles className="w-4 h-4 text-[#0070c0] shrink-0 mt-0.5" />
                  <span>{selectedAgent.note}</span>
                </div>
              )}

              {/* STATS */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                <div className="rounded-xl bg-slate-50 border border-slate-200/80 p-3">
                  <div className="text-[11px] font-semibold text-slate-500">Acciones hoy</div>
                  <div className="text-xl font-black text-[#00015c] mt-0.5">{selectedAgent.stats.accionesHoy}</div>
                </div>
                <div className="rounded-xl bg-slate-50 border border-slate-200/80 p-3">
                  <div className="text-[11px] font-semibold text-slate-500">En Sala de Socios</div>
                  <div className="text-xl font-black text-amber-700 mt-0.5">{selectedAgent.stats.pendientes}</div>
                </div>
                <div className="rounded-xl bg-slate-50 border border-slate-200/80 p-3">
                  <div className="text-[11px] font-semibold text-slate-500">
                    {selectedAgent.stats.metricaExtraLabel}
                  </div>
                  <div className="text-xl font-black text-[#0070c0] mt-0.5">
                    {selectedAgent.stats.metricaExtraValor}
                  </div>
                </div>
                <div className="rounded-xl bg-slate-50 border border-slate-200/80 p-3">
                  <div className="text-[11px] font-semibold text-slate-500">Bitácora reciente</div>
                  <div className="text-xl font-black text-slate-800 mt-0.5">
                    {selectedAgent.stats.totalHistorial}
                  </div>
                </div>
              </div>

              {/* MARKETING CONTENT QUICK STUDIO (ONLY ON COMERCIAL & MARKETING AGENT) */}
              {selectedAgent.id === 'crm' && snapshot.permissions.canCreate && (
                <div className="rounded-2xl bg-gradient-to-br from-orange-50 via-amber-50/60 to-white border border-orange-200 p-4 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 text-xs font-extrabold text-orange-950 uppercase tracking-wide">
                      <Megaphone className="w-4 h-4 text-orange-600" />
                      Estudio Generador de Contenido Marketing (IA)
                    </div>
                    <span className="text-[10px] font-semibold text-orange-700">
                      Usa tu catálogo real de Movida TCI
                    </span>
                  </div>
                  <input
                    value={mktTopic}
                    onChange={(e) => setMktTopic(e.target.value)}
                    placeholder="Tema opcional (ej. Agentes de WhatsApp para escuelas de francés y automatización de cobros)"
                    className="w-full px-3 py-2 rounded-xl bg-white border border-orange-200 text-xs text-slate-800 focus:outline-none focus:border-orange-500"
                  />
                  <div className="flex flex-wrap gap-1.5">
                    {(
                      [
                        ['PACK_SEMANAL', 'Pack Semanal (3 piezas)'],
                        ['LINKEDIN', 'Post LinkedIn'],
                        ['META_ADS', 'Copy Meta Ads'],
                        ['REEL_GUION', 'Guión Reel 45s'],
                        ['BLOG', 'Artículo Blog'],
                      ] as const
                    ).map(([channel, label]) => (
                      <button
                        key={channel}
                        type="button"
                        disabled={busyAction !== null}
                        onClick={() => handleGenerateMarketing(channel)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white hover:bg-orange-600 hover:text-white text-orange-900 border border-orange-200 text-[11px] font-bold transition-colors disabled:opacity-50 cursor-pointer"
                      >
                        {busyAction === `mkt:${channel}` ? (
                          <Loader2 className="w-3 h-3 animate-spin" />
                        ) : (
                          <Sparkles className="w-3 h-3" />
                        )}
                        {label}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* PENDING APPROVALS (SALA DE SOCIOS) */}
              {selectedAgent.approvals.length > 0 && (
                <div className="space-y-3">
                  <div className="text-xs font-extrabold text-amber-800 uppercase tracking-wider flex items-center gap-1.5">
                    <Hand className="w-4 h-4" />
                    Sala de Socios · {selectedAgent.approvals.length} aprobación(es) pendiente(s)
                  </div>

                  {selectedAgent.approvals.map((ap) => {
                    const draft = approvalDrafts[ap.id] || {
                      destinatario: ap.destinatario || '',
                      asunto: ap.asunto || ap.titulo,
                      contenido: ap.contenido || '',
                    };
                    const isMkt = ap.tipoAccion === 'APROBAR_CONTENIDO_MARKETING';

                    return (
                      <div
                        key={ap.id}
                        className="rounded-2xl bg-amber-50/70 border border-amber-300/90 p-4 space-y-3"
                      >
                        <div className="flex items-start justify-between gap-3">
                          <div>
                            <div className="font-extrabold text-sm text-slate-900">{ap.titulo}</div>
                            <div className="text-xs text-amber-900/80 mt-0.5">{ap.descripcion}</div>
                          </div>
                          {ap.montoLabel && (
                            <span className="px-2.5 py-1 rounded-full bg-white border border-amber-300 text-amber-900 text-xs font-extrabold shrink-0">
                              {ap.montoLabel}
                            </span>
                          )}
                        </div>

                        {ap.executable ? (
                          <div className="space-y-2 bg-white/90 rounded-xl p-3 border border-amber-200/80">
                            {!isMkt && (
                              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                                <div>
                                  <label className="block text-[10px] font-bold uppercase text-slate-500 mb-0.5">
                                    Destinatario (Email)
                                  </label>
                                  <input
                                    value={draft.destinatario}
                                    onChange={(e) =>
                                      setApprovalDrafts((prev) => ({
                                        ...prev,
                                        [ap.id]: { ...draft, destinatario: e.target.value },
                                      }))
                                    }
                                    className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs font-medium text-slate-800"
                                  />
                                </div>
                                <div>
                                  <label className="block text-[10px] font-bold uppercase text-slate-500 mb-0.5">
                                    Asunto
                                  </label>
                                  <input
                                    value={draft.asunto}
                                    onChange={(e) =>
                                      setApprovalDrafts((prev) => ({
                                        ...prev,
                                        [ap.id]: { ...draft, asunto: e.target.value },
                                      }))
                                    }
                                    className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs font-medium text-slate-800"
                                  />
                                </div>
                              </div>
                            )}

                            <div>
                              <div className="flex items-center justify-between mb-0.5">
                                <label className="text-[10px] font-bold uppercase text-slate-500">
                                  {isMkt ? 'Copy / Contenido editable' : 'Borrador del correo (editable)'}
                                </label>
                                <button
                                  type="button"
                                  onClick={() => handleCopy(ap.id, draft.contenido)}
                                  className="inline-flex items-center gap-1 text-[11px] font-bold text-[#0070c0] hover:underline cursor-pointer"
                                >
                                  {copiedId === ap.id ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                                  {copiedId === ap.id ? 'Copiado' : 'Copiar texto'}
                                </button>
                              </div>
                              <textarea
                                rows={isMkt ? 6 : 5}
                                value={draft.contenido}
                                onChange={(e) =>
                                  setApprovalDrafts((prev) => ({
                                    ...prev,
                                    [ap.id]: { ...draft, contenido: e.target.value },
                                  }))
                                }
                                className="w-full px-3 py-2 rounded-lg border border-slate-200 text-xs text-slate-800 leading-relaxed font-sans"
                              />
                            </div>

                            <div className="flex items-center justify-end gap-2 pt-1">
                              {snapshot.permissions.canEdit ? (
                                <>
                                  <button
                                    type="button"
                                    disabled={busyAction !== null}
                                    onClick={() => handleResolveApproval(ap, 'RECHAZAR')}
                                    className="px-3 py-1.5 rounded-xl bg-white border border-slate-300 hover:bg-slate-100 text-slate-700 text-xs font-bold cursor-pointer disabled:opacity-50"
                                  >
                                    Rechazar
                                  </button>
                                  <button
                                    type="button"
                                    disabled={busyAction !== null}
                                    onClick={() => handleResolveApproval(ap, 'APROBAR')}
                                    className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold shadow-xs cursor-pointer disabled:opacity-50"
                                  >
                                    {busyAction === `appr:${ap.id}` ? (
                                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                    ) : isMkt ? (
                                      <CheckCircle2 className="w-3.5 h-3.5" />
                                    ) : (
                                      <Mail className="w-3.5 h-3.5" />
                                    )}
                                    {isMkt ? 'Aprobar contenido' : 'Aprobar y enviar correo'}
                                  </button>
                                </>
                              ) : (
                                <span className="text-[11px] text-slate-500">
                                  Se requiere permiso de edición en Movida HQ para aprobar.
                                </span>
                              )}
                            </div>
                          </div>
                        ) : (
                          <div className="flex justify-end">
                            <Link
                              href={ap.externalHref || selectedAgent.erpHref}
                              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#00015c] hover:bg-[#0070c0] text-white text-xs font-bold transition-colors"
                            >
                              {ap.externalCta || 'Atender en el ERP'}
                              <ExternalLink className="w-3.5 h-3.5" />
                            </Link>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}

              {/* CURRENT STATUS CARD */}
              <div className="rounded-2xl border border-slate-200 p-4">
                <div className="flex items-center justify-between text-[11px] font-bold uppercase tracking-wider text-slate-500">
                  <span>Estado actual en vivo</span>
                  <span className="px-2 py-0.5 rounded-full bg-slate-100 text-slate-700 normal-case">
                    {selectedAgent.currentRef}
                  </span>
                </div>
                <div className="font-bold text-sm text-slate-900 mt-1.5">{selectedAgent.currentTask}</div>
                <div className="h-2 bg-slate-100 rounded-full overflow-hidden mt-2.5">
                  <div
                    className="h-full rounded-full"
                    style={{ width: `${selectedAgent.progress}%`, background: selectedAgent.color }}
                  />
                </div>
              </div>

              {/* MODAL TABS */}
              <div className="flex gap-1 border-b border-slate-200">
                {(
                  [
                    ['act', `Actividad (${selectedAgent.logs.length})`],
                    ['queue', `Cola / Pendientes (${selectedAgent.queue.length})`],
                    ['tools', 'Herramientas y reglas'],
                  ] as const
                ).map(([k, lbl]) => (
                  <button
                    key={k}
                    type="button"
                    onClick={() => setModalTab(k)}
                    className={`px-3 py-2 text-xs font-bold border-b-2 -mb-px transition-colors cursor-pointer ${
                      modalTab === k
                        ? 'border-[#0070c0] text-[#0070c0]'
                        : 'border-transparent text-slate-500 hover:text-slate-700'
                    }`}
                  >
                    {lbl}
                  </button>
                ))}
              </div>

              {modalTab === 'act' && (
                <div className="space-y-2 max-h-[210px] overflow-y-auto pr-1">
                  {selectedAgent.logs.map((l) => (
                    <div key={l.id} className="flex gap-2.5 text-xs py-1.5 border-b border-slate-100 last:border-0">
                      <span
                        className={`w-6 h-6 rounded-lg flex items-center justify-center shrink-0 text-[11px] font-bold ${
                          l.tipo === 'ok'
                            ? 'bg-emerald-100 text-emerald-700'
                            : l.tipo === 'warn'
                              ? 'bg-amber-100 text-amber-700'
                              : l.tipo === 'error'
                                ? 'bg-rose-100 text-rose-700'
                                : 'bg-blue-100 text-[#0070c0]'
                        }`}
                      >
                        {l.tipo === 'ok' ? '✓' : l.tipo === 'warn' ? '!' : 'i'}
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="font-semibold text-slate-800">{l.titulo}</div>
                        {l.detalle && <div className="text-[11px] text-slate-500 mt-0.5">{l.detalle}</div>}
                        <div className="text-[10px] text-slate-400 mt-0.5">{l.hora}</div>
                      </div>
                    </div>
                  ))}
                  {selectedAgent.logs.length === 0 && (
                    <p className="text-xs text-slate-400 py-4 text-center">
                      Aún no hay ejecuciones registradas para este agente.
                    </p>
                  )}
                </div>
              )}

              {modalTab === 'queue' && (
                <div className="space-y-1.5 max-h-[210px] overflow-y-auto pr-1">
                  {selectedAgent.queue.map((q, i) => (
                    <div
                      key={q.id}
                      className="flex items-center gap-2.5 px-3 py-2 rounded-xl border border-slate-200/80 text-xs"
                    >
                      <span className="font-extrabold" style={{ color: selectedAgent.color }}>
                        #{i + 1}
                      </span>
                      <span className="text-slate-800 font-medium truncate flex-1">{q.titulo}</span>
                      <span className="text-[11px] text-slate-400 shrink-0">{q.ref}</span>
                    </div>
                  ))}
                  {selectedAgent.queue.length === 0 && (
                    <p className="text-xs text-slate-400 py-4 text-center">Sin pendientes en cola.</p>
                  )}
                </div>
              )}

              {modalTab === 'tools' && (
                <div className="space-y-3">
                  <div className="flex flex-wrap gap-1.5">
                    {selectedAgent.tools.map((tool) => (
                      <span
                        key={tool}
                        className="px-2.5 py-1 rounded-full bg-slate-100 text-slate-700 text-[11px] font-bold"
                      >
                        {tool}
                      </span>
                    ))}
                  </div>
                  <div className="space-y-1.5">
                    {selectedAgent.guardrails.map((g) => (
                      <div key={g} className="flex items-center gap-2 text-xs text-slate-700">
                        <Shield className="w-3.5 h-3.5 text-[#0070c0] shrink-0" />
                        <span>{g}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* ASSIGN TASK BAR */}
              {snapshot.permissions.canCreate && selectedAgent.maturity !== 'ROADMAP' && (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    handleAssignTask(selectedAgent);
                  }}
                  className="flex gap-2 pt-1"
                >
                  <input
                    value={taskInput}
                    onChange={(e) => setTaskInput(e.target.value)}
                    placeholder={
                      selectedAgent.id === 'pm'
                        ? 'Ej. Revísame el proyecto Aztama y prepara seguimiento para Dasha...'
                        : selectedAgent.id === 'cxc'
                          ? 'Ej. Prepara recordatorio de cobranza para LexLatin...'
                          : selectedAgent.id === 'crm'
                            ? 'Ej. Crea un post de LinkedIn sobre agentes IA por WhatsApp...'
                            : `Asignar instrucción a ${selectedAgent.name}...`
                    }
                    className="flex-1 px-3.5 py-2.5 rounded-xl border border-slate-200 text-xs text-slate-800 focus:outline-none focus:border-[#0070c0] focus:ring-2 focus:ring-[#58b7ff]/25"
                  />
                  <button
                    type="submit"
                    disabled={busyAction !== null || !taskInput.trim()}
                    className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-gradient-to-r from-[#00015c] to-[#0070c0] hover:brightness-110 disabled:opacity-50 text-white text-xs font-bold cursor-pointer"
                  >
                    {busyAction === `task:${selectedAgent.id}` ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Send className="w-3.5 h-3.5" />
                    )}
                    Ejecutar
                  </button>
                </form>
              )}

              {/* MODAL FOOTER */}
              <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-slate-200">
                <div className="flex items-center gap-2">
                  {snapshot.permissions.canEdit && selectedAgent.maturity !== 'ROADMAP' && (
                    <>
                      <button
                        type="button"
                        disabled={busyAction !== null}
                        onClick={() => handleToggleFlags(selectedAgent, { pausado: !selectedAgent.pausado })}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-slate-200 hover:bg-slate-50 text-xs font-bold text-slate-700 cursor-pointer"
                      >
                        {selectedAgent.pausado ? <Play className="w-3.5 h-3.5" /> : <Pause className="w-3.5 h-3.5" />}
                        {selectedAgent.pausado ? 'Reanudar agente' : 'Pausar agente'}
                      </button>
                      {selectedAgent.id === 'pm' && (
                        <button
                          type="button"
                          disabled={busyAction !== null}
                          onClick={() =>
                            handleToggleFlags(selectedAgent, {
                              requiereAprobacion: !selectedAgent.requiereAprobacion,
                            })
                          }
                          className={`px-3 py-1.5 rounded-xl border text-xs font-bold cursor-pointer ${
                            selectedAgent.requiereAprobacion
                              ? 'border-amber-300 bg-amber-50 text-amber-800'
                              : 'border-emerald-300 bg-emerald-50 text-emerald-800'
                          }`}
                        >
                          {selectedAgent.requiereAprobacion
                            ? 'Modo: Aprobación en Sala'
                            : 'Modo: Auto-envío interno'}
                        </button>
                      )}
                    </>
                  )}
                </div>

                <Link
                  href={selectedAgent.erpHref}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-slate-100 hover:bg-[#00015c] hover:text-white text-slate-800 text-xs font-bold transition-colors"
                >
                  {selectedAgent.erpLabel}
                  <ArrowRight className="w-3.5 h-3.5" />
                </Link>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
