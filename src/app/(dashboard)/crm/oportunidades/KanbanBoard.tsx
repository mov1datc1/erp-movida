'use client';

import React, { useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  GripVertical,
  X,
  Briefcase,
  DollarSign,
  User,
  Loader2,
  Trash2,
  FileText,
  FolderKanban,
  Receipt,
  Trophy,
  Plus,
  Search,
  CheckCircle2,
  ExternalLink,
  Eye,
  EyeOff,
} from 'lucide-react';
import {
  updateOportunidadEtapa,
  updateOportunidad,
  deleteOportunidad,
} from '@/app/actions/crm';
import { activarProyectoDesdeOportunidad } from '@/app/(dashboard)/crm/cotizaciones/actions';
import { formatMoneyByCurrency, type MonedaCotizacion } from '@/lib/crm/cotizacionUtils';
import {
  CotizacionFormModal,
  type CatalogLineaOption,
  type ClienteOption,
} from '@/components/crm/CotizacionFormModal';
import { GanarCotizacionModal } from '@/components/crm/GanarCotizacionModal';

interface CotizacionSummary {
  id: string;
  folio: string;
  titulo?: string | null;
  monto: number;
  subtotal: number;
  iva: number;
  moneda?: string | null;
  incluye_iva?: boolean;
  requiere_factura_sat?: boolean;
  estatus: string;
  proyecto_id?: string | null;
  esquema_pagos?: any;
  cliente?: ClienteOption | null;
  oportunidad?: { id: string; titulo: string; etapa: string } | null;
  proyecto?: { id: string; codigo: string | null; nombre: string } | null;
  facturas?: Array<{ id: string; folio: string; monto_total: number; monto_pagado: number; estatus: string }>;
}

interface Oportunidad {
  id: string;
  titulo: string;
  valor_estimado: number;
  moneda?: string | null;
  etapa: string;
  cliente_id: string;
  cliente: ClienteOption | null;
  proyecto_id?: string | null;
  proyecto?: { id: string; codigo: string | null; nombre: string; estado: string } | null;
  cotizaciones?: CotizacionSummary[];
}

interface KanbanBoardProps {
  initialOportunidades: Oportunidad[];
  clientes: ClienteOption[];
  catalog: CatalogLineaOption[];
  proyectos: Array<{ id: string; codigo: string | null; nombre: string; cliente_id: string | null }>;
}

export default function KanbanBoard({
  initialOportunidades,
  clientes,
  catalog,
  proyectos,
}: KanbanBoardProps) {
  const router = useRouter();
  const [oportunidades, setOportunidades] = useState<Oportunidad[]>(initialOportunidades);
  const [isDragging, setIsDragging] = useState(false);

  // Filters
  const [filterClienteId, setFilterClienteId] = useState('');
  const [searchText, setSearchText] = useState('');
  const [showPerdido, setShowPerdido] = useState(false);

  // Modals
  const [editingOportunidad, setEditingOportunidad] = useState<Oportunidad | null>(null);
  const [quoteForOp, setQuoteForOp] = useState<Oportunidad | null>(null);
  const [winCotizacion, setWinCotizacion] = useState<CotizacionSummary | null>(null);
  const [wonNoQuoteOp, setWonNoQuoteOp] = useState<Oportunidad | null>(null);
  const [directProjectName, setDirectProjectName] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  React.useEffect(() => {
    setOportunidades(initialOportunidades);
  }, [initialOportunidades]);

  const showToast = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(null), 4500);
  };

  const etapas = useMemo(() => {
    const base = [
      { id: 'PROSPECTO', name: 'Prospecto', color: 'bg-slate-200 text-slate-700' },
      { id: 'CONTACTADO', name: 'Contactado', color: 'bg-blue-100 text-blue-700' },
      { id: 'NEGOCIACION', name: 'Negociación', color: 'bg-orange-100 text-orange-700' },
      { id: 'GANADO', name: 'Ganado', color: 'bg-emerald-100 text-emerald-700' },
    ];
    if (showPerdido) {
      base.push({ id: 'PERDIDO', name: 'Perdido', color: 'bg-red-100 text-red-700' });
    }
    return base;
  }, [showPerdido]);

  const filteredOps = useMemo(() => {
    const q = searchText.trim().toLowerCase();
    return oportunidades.filter((o) => {
      if (filterClienteId && o.cliente_id !== filterClienteId) return false;
      if (!q) return true;
      return (
        o.titulo.toLowerCase().includes(q) ||
        (o.cliente?.nombre || '').toLowerCase().includes(q) ||
        (o.cliente?.empresa || '').toLowerCase().includes(q) ||
        (o.cotizaciones || []).some((c) => c.folio.toLowerCase().includes(q))
      );
    });
  }, [oportunidades, filterClienteId, searchText]);

  // All opportunities options for CotizacionFormModal
  const opOptions = useMemo(
    () =>
      oportunidades.map((o) => ({
        id: o.id,
        titulo: o.titulo,
        cliente_id: o.cliente_id,
        etapa: o.etapa,
        valor_estimado: o.valor_estimado,
        moneda: o.moneda || 'MXN',
      })),
    [oportunidades]
  );

  const getLinkedProject = (op: Oportunidad) => {
    if (op.proyecto) return op.proyecto;
    const cotWithProj = (op.cotizaciones || []).find((c) => c.proyecto);
    return cotWithProj?.proyecto || null;
  };

  const getPrimaryCotizacion = (op: Oportunidad) => {
    const cots = op.cotizaciones || [];
    return (
      cots.find((c) => c.estatus === 'ACEPTADA') ||
      cots.find((c) => c.estatus === 'ENVIADA') ||
      cots[0] ||
      null
    );
  };

  const triggerWonFlowForOp = (op: Oportunidad) => {
    const linkedProject = getLinkedProject(op);
    const primaryCot = getPrimaryCotizacion(op);

    if (primaryCot) {
      const hasProject = Boolean(primaryCot.proyecto_id || linkedProject);
      const hasFacturas = (primaryCot.facturas?.length || 0) > 0;
      if (!hasProject || !hasFacturas || primaryCot.estatus !== 'ACEPTADA') {
        setWinCotizacion(primaryCot);
        return;
      }
    } else if (!linkedProject) {
      setDirectProjectName(op.titulo);
      setWonNoQuoteOp(op);
    }
  };

  const handleDragStart = (e: React.DragEvent<HTMLDivElement>, oportunidadId: string) => {
    e.dataTransfer.setData('oportunidadId', oportunidadId);
    setIsDragging(true);
  };

  const handleDragEnd = () => setIsDragging(false);
  const handleDragOver = (e: React.DragEvent<HTMLDivElement>) => e.preventDefault();

  const handleDrop = async (e: React.DragEvent<HTMLDivElement>, etapaId: string) => {
    e.preventDefault();
    setIsDragging(false);

    const oportunidadId = e.dataTransfer.getData('oportunidadId');
    if (!oportunidadId) return;

    const dragged = oportunidades.find((o) => o.id === oportunidadId);
    if (!dragged || dragged.etapa === etapaId) return;

    setOportunidades((prev) =>
      prev.map((o) => (o.id === oportunidadId ? { ...o, etapa: etapaId } : o))
    );

    const result = await updateOportunidadEtapa(oportunidadId, etapaId);
    if (!result.success) {
      alert(result.error || 'No se pudo mover la oportunidad');
      setOportunidades(initialOportunidades);
      return;
    }

    if (etapaId === 'GANADO') {
      triggerWonFlowForOp({ ...dragged, etapa: 'GANADO' });
    }
    router.refresh();
  };

  const handleEditSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!editingOportunidad) return;

    setIsSubmitting(true);
    setError(null);

    const formData = new FormData(e.currentTarget);
    const nextEtapa = formData.get('etapa') as string;
    const prevEtapa = editingOportunidad.etapa;
    const result = await updateOportunidad(editingOportunidad.id, formData);

    if (result.success) {
      const savedOp = { ...editingOportunidad, etapa: nextEtapa || prevEtapa };
      setEditingOportunidad(null);
      if (nextEtapa === 'GANADO' && prevEtapa !== 'GANADO') {
        triggerWonFlowForOp(savedOp);
      }
      router.refresh();
    } else {
      setError(result.error || 'Error desconocido');
    }
    setIsSubmitting(false);
  };

  const handleDelete = async (id: string) => {
    if (!confirm('¿Estás seguro de eliminar esta oportunidad?')) return;
    setIsSubmitting(true);
    const result = await deleteOportunidad(id);
    if (result.success) {
      setEditingOportunidad(null);
      router.refresh();
    } else {
      alert(result.error || 'Error al eliminar');
    }
    setIsSubmitting(false);
  };

  const handleCreateDirectProject = async () => {
    if (!wonNoQuoteOp) return;
    setIsSubmitting(true);
    const res = await activarProyectoDesdeOportunidad(wonNoQuoteOp.id, {
      nombre_proyecto: directProjectName.trim() || wonNoQuoteOp.titulo,
    });
    setIsSubmitting(false);
    if (res.success && res.proyecto) {
      setWonNoQuoteOp(null);
      showToast(`Proyecto ${res.proyecto.codigo || res.proyecto.nombre} activado`);
      router.refresh();
    } else {
      alert(res.error || 'Error al crear proyecto');
    }
  };

  const cotStatusPill = (estatus: string) => {
    switch (estatus) {
      case 'ACEPTADA':
        return 'bg-emerald-50 text-emerald-700 border-emerald-200';
      case 'ENVIADA':
        return 'bg-blue-50 text-blue-700 border-blue-200';
      case 'RECHAZADA':
        return 'bg-red-50 text-red-600 border-red-200';
      default:
        return 'bg-slate-100 text-slate-600 border-slate-200';
    }
  };

  return (
    <>
      {toast && (
        <div className="fixed bottom-6 right-6 z-50 bg-emerald-700 text-white px-5 py-3 rounded-2xl shadow-2xl text-sm font-semibold flex items-center gap-2 animate-in fade-in slide-in-from-bottom-4">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          {toast}
        </div>
      )}

      {/* Filter Bar */}
      <div className="bg-white rounded-2xl border border-slate-200/80 p-3 flex flex-wrap items-center justify-between gap-3 shadow-sm">
        <div className="flex flex-wrap items-center gap-2.5 flex-1">
          <div className="relative w-full sm:w-64">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchText}
              onChange={(e) => setSearchText(e.target.value)}
              placeholder="Buscar oportunidad, cliente o folio..."
              className="w-full pl-9 pr-3 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:ring-2 focus:ring-primary/20 focus:border-primary outline-none"
            />
          </div>

          <select
            value={filterClienteId}
            onChange={(e) => setFilterClienteId(e.target.value)}
            className="px-3 py-1.5 text-xs font-medium bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:border-primary outline-none"
          >
            <option value="">Todos los clientes ({oportunidades.length} oportunidades)</option>
            {clientes.map((c) => {
              const count = oportunidades.filter((o) => o.cliente_id === c.id).length;
              if (count === 0) return null;
              return (
                <option key={c.id} value={c.id}>
                  {c.nombre} {c.empresa ? `(${c.empresa})` : ''} — {count}
                </option>
              );
            })}
          </select>
        </div>

        <button
          type="button"
          onClick={() => setShowPerdido((v) => !v)}
          className="px-3 py-1.5 text-xs font-semibold text-slate-600 bg-slate-50 hover:bg-slate-100 border border-slate-200 rounded-xl flex items-center gap-1.5 transition-colors"
        >
          {showPerdido ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
          {showPerdido ? 'Ocultar Perdidas' : 'Ver Perdidas'}
        </button>
      </div>

      {/* Kanban Columns */}
      <div className="flex-1 flex gap-5 overflow-x-auto pb-4">
        {etapas.map((etapa) => {
          const leads = filteredOps.filter((o) => o.etapa === etapa.id);
          const totalMXN = leads
            .filter((o) => (o.moneda || 'MXN') !== 'USD')
            .reduce((acc, curr) => acc + curr.valor_estimado, 0);
          const totalUSD = leads
            .filter((o) => o.moneda === 'USD')
            .reduce((acc, curr) => acc + curr.valor_estimado, 0);

          return (
            <div
              key={etapa.id}
              className="w-80 flex-shrink-0 flex flex-col bg-slate-50/70 rounded-2xl border border-slate-200/70"
              onDragOver={handleDragOver}
              onDrop={(e) => handleDrop(e, etapa.id)}
            >
              <div className="p-4 border-b border-slate-200/70 flex justify-between items-center bg-white/60 rounded-t-2xl">
                <div className="flex items-center gap-2">
                  <span className={`px-2.5 py-1 rounded-md text-xs font-bold ${etapa.color}`}>
                    {etapa.name}
                  </span>
                  <span className="text-xs font-semibold text-slate-400 bg-white px-2 py-0.5 rounded-full border border-slate-200">
                    {leads.length}
                  </span>
                </div>
                <div className="text-right">
                  <div className="text-sm font-bold text-slate-700">
                    ${totalMXN.toLocaleString('en-US')}
                  </div>
                  {totalUSD > 0 && (
                    <div className="text-[10px] font-bold text-emerald-600">
                      +${totalUSD.toLocaleString('en-US')} USD
                    </div>
                  )}
                </div>
              </div>

              <div
                className={`flex-1 p-3 space-y-3 overflow-y-auto min-h-[180px] transition-colors ${
                  isDragging ? 'bg-blue-50/30' : ''
                }`}
              >
                {leads.map((lead) => {
                  const linkedProject = getLinkedProject(lead);
                  const cots = lead.cotizaciones || [];
                  const primaryCot = getPrimaryCotizacion(lead);
                  const totalFacturas = cots.reduce((s, c) => s + (c.facturas?.length || 0), 0);
                  const needsActivation =
                    lead.etapa === 'GANADO' &&
                    (!linkedProject || (primaryCot && (primaryCot.facturas?.length || 0) === 0));

                  return (
                    <div
                      key={lead.id}
                      draggable
                      onDragStart={(e) => handleDragStart(e, lead.id)}
                      onDragEnd={handleDragEnd}
                      onClick={() => setEditingOportunidad(lead)}
                      className="bg-white p-4 rounded-xl border border-slate-200 shadow-sm hover:border-primary/50 hover:shadow-md transition-all cursor-grab active:cursor-grabbing group relative z-10 space-y-2.5"
                    >
                      <div className="flex justify-between items-start gap-2">
                        <h4 className="font-bold text-slate-800 text-sm leading-snug">{lead.titulo}</h4>
                        <GripVertical className="w-4 h-4 text-slate-300 opacity-0 group-hover:opacity-100 transition-opacity shrink-0" />
                      </div>

                      <p className="text-xs text-slate-500">
                        {lead.cliente?.nombre}
                        {lead.cliente?.empresa ? ` (${lead.cliente.empresa})` : ''}
                      </p>

                      <div className="flex items-center justify-between gap-2">
                        <span className="text-sm font-extrabold text-emerald-600">
                          {formatMoneyByCurrency(lead.valor_estimado, lead.moneda)}
                        </span>
                        {totalFacturas > 0 && (
                          <Link
                            href="/crm/facturacion"
                            onClick={(e) => e.stopPropagation()}
                            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 text-[10px] font-bold hover:bg-emerald-100"
                          >
                            <Receipt className="w-2.5 h-2.5" />
                            {totalFacturas} CXC
                          </Link>
                        )}
                      </div>

                      {/* Linked Quotes & Project Pills */}
                      {(cots.length > 0 || linkedProject) && (
                        <div className="flex flex-wrap gap-1.5 pt-1">
                          {cots.slice(0, 2).map((cot) => (
                            <Link
                              key={cot.id}
                              href={`/crm/cotizaciones/${cot.id}`}
                              onClick={(e) => e.stopPropagation()}
                              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md border text-[10px] font-bold transition-opacity hover:opacity-80 ${cotStatusPill(
                                cot.estatus
                              )}`}
                              title={`Abrir cotización ${cot.folio}`}
                            >
                              <FileText className="w-2.5 h-2.5" />
                              {cot.folio} · {cot.estatus}
                            </Link>
                          ))}
                          {cots.length > 2 && (
                            <span className="text-[10px] font-semibold text-slate-400 px-1">
                              +{cots.length - 2} más
                            </span>
                          )}
                          {linkedProject && (
                            <Link
                              href={`/proyectos/${linkedProject.id}`}
                              onClick={(e) => e.stopPropagation()}
                              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-indigo-50 text-indigo-700 border border-indigo-200 text-[10px] font-bold hover:bg-indigo-100"
                              title={`Abrir proyecto ${linkedProject.nombre}`}
                            >
                              <FolderKanban className="w-2.5 h-2.5" />
                              {linkedProject.codigo || 'Proyecto'}
                            </Link>
                          )}
                        </div>
                      )}

                      {/* Quick Action Footer */}
                      <div className="pt-2 border-t border-slate-100 flex items-center justify-between gap-2">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setQuoteForOp(lead);
                          }}
                          className="text-[11px] font-bold text-[#1e3a8a] hover:bg-blue-50 px-2 py-1 rounded-lg flex items-center gap-1 transition-colors"
                        >
                          <Plus className="w-3 h-3" />
                          {cots.length > 0 ? 'Otra Cotización' : 'Cotizar'}
                        </button>

                        {needsActivation ? (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              triggerWonFlowForOp(lead);
                            }}
                            className="text-[11px] font-bold text-white bg-emerald-600 hover:bg-emerald-700 px-2.5 py-1 rounded-lg flex items-center gap-1 shadow-sm transition-colors"
                          >
                            <Trophy className="w-3 h-3" />
                            Activar Proy/CXC
                          </button>
                        ) : primaryCot && lead.etapa !== 'GANADO' && lead.etapa !== 'PERDIDO' ? (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setWinCotizacion(primaryCot);
                            }}
                            className="text-[11px] font-bold text-emerald-700 hover:bg-emerald-50 px-2 py-1 rounded-lg flex items-center gap-1 transition-colors"
                            title="Ganar oportunidad y crear Proyecto + CXC"
                          >
                            <Trophy className="w-3 h-3" />
                            Ganar
                          </button>
                        ) : null}
                      </div>
                    </div>
                  );
                })}

                {leads.length === 0 && (
                  <div className="border-2 border-dashed border-slate-200 rounded-xl h-24 flex items-center justify-center text-slate-400 text-sm pointer-events-none">
                    Soltar aquí
                  </div>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {/* Edit Opportunity Modal */}
      {editingOportunidad && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/40 backdrop-blur-sm animate-in fade-in duration-200"
          onClick={() => setEditingOportunidad(null)}
        >
          <div
            className="bg-white rounded-2xl shadow-2xl w-full max-w-lg max-h-[90vh] overflow-y-auto animate-in zoom-in-95 duration-200"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="p-5 border-b border-slate-100 flex justify-between items-center bg-slate-50/50">
              <h2 className="text-lg font-bold text-text-main flex items-center gap-2">
                <Briefcase className="w-5 h-5 text-primary" />
                Detalle de Oportunidad
              </h2>
              <button
                onClick={() => setEditingOportunidad(null)}
                className="text-slate-400 hover:text-slate-600 hover:bg-slate-100 p-1.5 rounded-lg transition-colors"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleEditSubmit} className="p-6 space-y-4">
              {error && (
                <div className="p-3 bg-red-50 text-red-600 rounded-lg text-sm font-medium border border-red-100">
                  {error}
                </div>
              )}

              <div className="space-y-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Título de Oportunidad *
                  </label>
                  <div className="relative">
                    <Briefcase className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      name="titulo"
                      required
                      defaultValue={editingOportunidad.titulo}
                      className="w-full pl-10 pr-4 py-2 text-sm border border-slate-200 rounded-xl focus:ring-2 focus:ring-primary/20 focus:border-primary outline-none"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-12 gap-3">
                  <div className="col-span-5">
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Valor Estimado *
                    </label>
                    <div className="relative">
                      <DollarSign className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                      <input
                        type="number"
                        name="valor_estimado"
                        required
                        min="0"
                        step="0.01"
                        defaultValue={editingOportunidad.valor_estimado}
                        className="w-full pl-9 pr-3 py-2 text-sm border border-slate-200 rounded-xl outline-none focus:border-primary"
                      />
                    </div>
                  </div>

                  <div className="col-span-3">
                    <label className="block text-xs font-semibold text-slate-700 mb-1">Moneda</label>
                    <select
                      name="moneda"
                      defaultValue={editingOportunidad.moneda || 'MXN'}
                      className="w-full px-3 py-2 text-sm font-semibold border border-slate-200 rounded-xl bg-white outline-none focus:border-primary"
                    >
                      <option value="MXN">MXN</option>
                      <option value="USD">USD</option>
                    </select>
                  </div>

                  <div className="col-span-4">
                    <label className="block text-xs font-semibold text-slate-700 mb-1">Etapa</label>
                    <select
                      name="etapa"
                      defaultValue={editingOportunidad.etapa}
                      className="w-full px-3 py-2 text-sm border border-slate-200 rounded-xl bg-white outline-none focus:border-primary"
                    >
                      <option value="PROSPECTO">Prospecto</option>
                      <option value="CONTACTADO">Contactado</option>
                      <option value="NEGOCIACION">Negociación</option>
                      <option value="GANADO">Ganado</option>
                      <option value="PERDIDO">Perdido</option>
                    </select>
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Cliente Asociado *
                  </label>
                  <div className="relative">
                    <User className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <select
                      name="cliente_id"
                      required
                      defaultValue={editingOportunidad.cliente?.id || editingOportunidad.cliente_id || ''}
                      className="w-full pl-10 pr-4 py-2 text-sm border border-slate-200 rounded-xl appearance-none bg-white outline-none focus:border-primary"
                    >
                      <option value="" disabled>
                        Selecciona un cliente...
                      </option>
                      {clientes.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.nombre} {c.empresa ? `(${c.empresa})` : ''}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                {/* Connected Quotes & Project Box */}
                <div className="bg-slate-50 border border-slate-200 rounded-xl p-3.5 space-y-2.5">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-slate-700 flex items-center gap-1.5">
                      <FileText className="w-3.5 h-3.5 text-primary" />
                      Cotizaciones Vinculadas ({editingOportunidad.cotizaciones?.length || 0})
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        const target = editingOportunidad;
                        setEditingOportunidad(null);
                        setQuoteForOp(target);
                      }}
                      className="text-xs font-bold text-primary hover:underline flex items-center gap-1"
                    >
                      <Plus className="w-3.5 h-3.5" /> Nueva Cotización
                    </button>
                  </div>

                  {editingOportunidad.cotizaciones && editingOportunidad.cotizaciones.length > 0 ? (
                    <div className="space-y-1.5">
                      {editingOportunidad.cotizaciones.map((c) => (
                        <Link
                          key={c.id}
                          href={`/crm/cotizaciones/${c.id}`}
                          className="flex items-center justify-between px-3 py-2 bg-white border border-slate-200 rounded-lg text-xs hover:border-primary/40 transition-colors"
                        >
                          <div className="flex items-center gap-2">
                            <span className="font-mono font-bold text-primary">{c.folio}</span>
                            <span className={`px-1.5 py-0.5 rounded border text-[10px] font-bold ${cotStatusPill(c.estatus)}`}>
                              {c.estatus}
                            </span>
                          </div>
                          <div className="flex items-center gap-1.5 font-bold text-slate-800">
                            {formatMoneyByCurrency(c.monto, c.moneda)}
                            <ExternalLink className="w-3 h-3 text-slate-400" />
                          </div>
                        </Link>
                      ))}
                    </div>
                  ) : (
                    <p className="text-xs text-slate-400">
                      Aún no hay cotizaciones ligadas a esta oportunidad.
                    </p>
                  )}

                  {getLinkedProject(editingOportunidad) && (
                    <div className="pt-2 border-t border-slate-200 flex items-center justify-between">
                      <span className="text-xs font-bold text-indigo-700 flex items-center gap-1.5">
                        <FolderKanban className="w-3.5 h-3.5" />
                        Proyecto: {getLinkedProject(editingOportunidad)!.codigo}
                      </span>
                      <Link
                        href={`/proyectos/${getLinkedProject(editingOportunidad)!.id}`}
                        className="text-xs font-bold text-indigo-600 hover:underline flex items-center gap-1"
                      >
                        Abrir Proyecto <ExternalLink className="w-3 h-3" />
                      </Link>
                    </div>
                  )}
                </div>
              </div>

              <div className="pt-4 flex justify-between items-center border-t border-slate-100 mt-4">
                <button
                  type="button"
                  onClick={() => handleDelete(editingOportunidad.id)}
                  disabled={isSubmitting}
                  className="text-red-500 hover:text-red-700 hover:bg-red-50 p-2 rounded-lg transition-colors flex items-center gap-1 text-sm font-medium"
                >
                  <Trash2 className="w-4 h-4" />
                  Eliminar
                </button>

                <div className="flex gap-2.5">
                  <button
                    type="button"
                    onClick={() => setEditingOportunidad(null)}
                    disabled={isSubmitting}
                    className="px-4 py-2 text-slate-600 font-medium hover:bg-slate-100 rounded-lg transition-colors text-sm"
                  >
                    Cancelar
                  </button>
                  <button
                    type="submit"
                    disabled={isSubmitting}
                    className="bg-primary hover:bg-primary-light text-white px-5 py-2 rounded-lg font-medium transition-colors shadow-lg shadow-primary/20 flex items-center gap-2 text-sm disabled:opacity-70"
                  >
                    {isSubmitting ? <Loader2 className="w-4 h-4 animate-spin" /> : 'Guardar Cambios'}
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal Crear Cotización directo desde una Oportunidad */}
      <CotizacionFormModal
        isOpen={Boolean(quoteForOp)}
        onClose={() => setQuoteForOp(null)}
        clientes={clientes}
        oportunidades={opOptions}
        catalog={catalog}
        initialClienteId={quoteForOp?.cliente_id}
        initialOportunidadId={quoteForOp?.id}
        initialTitulo={quoteForOp?.titulo}
        initialMoneda={((quoteForOp?.moneda || 'MXN').toUpperCase() === 'USD' ? 'USD' : 'MXN') as MonedaCotizacion}
        onSaved={(created) => {
          setQuoteForOp(null);
          if (created?.id) {
            showToast(`Cotización ${created.folio} creada y vinculada al Pipeline`);
            router.push(`/crm/cotizaciones/${created.id}`);
          } else {
            router.refresh();
          }
        }}
      />

      {/* Modal Cierre Ganado desde Cotización vinculada */}
      <GanarCotizacionModal
        isOpen={Boolean(winCotizacion)}
        onClose={() => setWinCotizacion(null)}
        cotizacion={winCotizacion}
        proyectosExistentes={proyectos}
        onSuccess={(res) => {
          const parts = [];
          if (res.proyecto) parts.push(`Proyecto ${res.proyecto.codigo || res.proyecto.nombre}`);
          if (res.facturasGeneradas && res.facturasGeneradas.length > 0) {
            parts.push(`${res.facturasGeneradas.length} Cuenta(s) por Cobrar`);
          }
          showToast(`¡Oportunidad Ganada! Creado: ${parts.join(' + ')}`);
          router.refresh();
        }}
      />

      {/* Modal Oportunidad Ganada SIN Cotización previa */}
      {wonNoQuoteOp && (
        <div
          className="fixed inset-0 z-[60] flex items-center justify-center p-4 bg-slate-900/55 backdrop-blur-sm animate-in fade-in"
          onClick={() => setWonNoQuoteOp(null)}
        >
          <div
            className="bg-white rounded-2xl shadow-2xl w-full max-w-lg overflow-hidden animate-in zoom-in-95"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-6 py-4 bg-gradient-to-r from-emerald-700 to-teal-600 text-white flex items-center justify-between">
              <div className="flex items-center gap-3">
                <Trophy className="w-6 h-6 text-white" />
                <div>
                  <h3 className="font-bold text-lg">¡Oportunidad Ganada!</h3>
                  <p className="text-xs text-emerald-100">{wonNoQuoteOp.titulo}</p>
                </div>
              </div>
              <button
                onClick={() => setWonNoQuoteOp(null)}
                className="p-1.5 rounded-lg text-white/80 hover:text-white hover:bg-white/15"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-6 space-y-4">
              <p className="text-sm text-slate-600">
                Esta oportunidad aún no tiene una cotización formal asociada. Elige cómo quieres continuar:
              </p>

              <button
                type="button"
                onClick={() => {
                  const target = wonNoQuoteOp;
                  setWonNoQuoteOp(null);
                  setQuoteForOp(target);
                }}
                className="w-full text-left p-4 rounded-xl border-2 border-[#1e3a8a]/30 bg-blue-50/50 hover:border-[#1e3a8a] transition-all flex items-start gap-3"
              >
                <FileText className="w-5 h-5 text-[#1e3a8a] mt-0.5 shrink-0" />
                <div>
                  <p className="font-bold text-[#1e3a8a] text-sm">
                    1. Crear Cotización Formal con Catálogo y Esquema de Pagos (Recomendado)
                  </p>
                  <p className="text-xs text-slate-600 mt-0.5">
                    Define productos, IVA/USD y parcialidades (ej. anticipo + pagos) para generar el Proyecto y todas las CXC automáticamente.
                  </p>
                </div>
              </button>

              <div className="p-4 rounded-xl border border-slate-200 bg-slate-50/70 space-y-3">
                <div className="flex items-start gap-3">
                  <FolderKanban className="w-5 h-5 text-emerald-600 mt-0.5 shrink-0" />
                  <div className="flex-1">
                    <p className="font-bold text-slate-800 text-sm">
                      2. Abrir Proyecto Directamente en /proyectos
                    </p>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Crea el tablero del proyecto ahora y luego puedes vincular facturas o cotizaciones.
                    </p>
                  </div>
                </div>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={directProjectName}
                    onChange={(e) => setDirectProjectName(e.target.value)}
                    placeholder="Nombre del proyecto"
                    className="flex-1 px-3 py-2 text-xs bg-white border border-slate-200 rounded-xl outline-none focus:border-primary"
                  />
                  <button
                    type="button"
                    disabled={isSubmitting}
                    onClick={handleCreateDirectProject}
                    className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold flex items-center gap-1.5 disabled:opacity-60"
                  >
                    {isSubmitting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <FolderKanban className="w-3.5 h-3.5" />}
                    Crear Proyecto
                  </button>
                </div>
              </div>

              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={() => setWonNoQuoteOp(null)}
                  className="text-xs font-semibold text-slate-500 hover:text-slate-700 px-3 py-1.5"
                >
                  Hacerlo después
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
