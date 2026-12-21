'use client';

import React, { useEffect, useMemo, useState } from 'react';
import {
  X,
  FileText,
  Plus,
  Trash2,
  Loader2,
  DollarSign,
  Globe,
  ShieldCheck,
  Receipt,
  Calendar,
  Percent,
  Sparkles,
  AlertCircle,
  CheckCircle2,
  Package,
  Briefcase,
  Send,
  Save,
} from 'lucide-react';
import {
  addDaysIso,
  buildPaymentPlanPreset,
  computeQuoteTotals,
  formatMoneyByCurrency,
  parseEsquemaPagos,
  PAYMENT_PRESETS,
  recalculatePaymentPlanAmounts,
  round2,
  validatePaymentPlan,
  type EsquemaPagoItem,
  type MonedaCotizacion,
  type PaymentPresetKey,
  type TipoFiscalCotizacion,
} from '@/lib/crm/cotizacionUtils';
import {
  crearCotizacionCompleta,
  actualizarCotizacionCompleta,
} from '@/app/(dashboard)/crm/cotizaciones/actions';

export interface ClienteOption {
  id: string;
  nombre: string;
  empresa: string | null;
}

export interface OportunidadOption {
  id: string;
  titulo: string;
  cliente_id: string;
  etapa: string;
  valor_estimado: number;
  moneda?: string | null;
}

export interface CatalogLineaOption {
  id: string;
  nombre: string;
  productos: Array<{
    id: string;
    nombre: string;
    descripcion?: string | null;
    precio_base: number | null;
    linea_producto_id: string;
    clave_prod_serv?: string | null;
    clave_unidad?: string | null;
    objeto_imp?: string | null;
  }>;
}

type EditableQuoteItem = {
  localId: string;
  producto_id: string;
  linea_producto_id: string;
  descripcion: string;
  detalle: string;
  cantidad: string;
  precio_unitario: string;
  clave_prod_serv: string;
  clave_unidad: string;
  objeto_imp: string;
};

const createEmptyQuoteItem = (): EditableQuoteItem => ({
  localId: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
  producto_id: '',
  linea_producto_id: '',
  descripcion: '',
  detalle: '',
  cantidad: '1',
  precio_unitario: '',
  clave_prod_serv: '81111500',
  clave_unidad: 'E48',
  objeto_imp: '02',
});

interface CotizacionFormModalProps {
  isOpen: boolean;
  onClose: () => void;
  clientes: ClienteOption[];
  oportunidades: OportunidadOption[];
  catalog: CatalogLineaOption[];
  /** Si se pasa, edita una cotización existente */
  editingCotizacion?: any | null;
  /** Pre-llenado desde una oportunidad o cliente específico */
  initialClienteId?: string;
  initialOportunidadId?: string;
  initialTitulo?: string;
  initialMoneda?: MonedaCotizacion;
  onSaved?: (cotizacion: any) => void;
}

export function CotizacionFormModal({
  isOpen,
  onClose,
  clientes,
  oportunidades,
  catalog,
  editingCotizacion,
  initialClienteId,
  initialOportunidadId,
  initialTitulo,
  initialMoneda,
  onSaved,
}: CotizacionFormModalProps) {
  const isEditing = Boolean(editingCotizacion?.id);

  const [folio, setFolio] = useState('');
  const [titulo, setTitulo] = useState('');
  const [clienteId, setClienteId] = useState('');
  const [oportunidadId, setOportunidadId] = useState('');
  const [crearOpAuto, setCrearOpAuto] = useState(true);
  const [moneda, setMoneda] = useState<MonedaCotizacion>('MXN');
  const [incluyeIva, setIncluyeIva] = useState(true);
  const [requiereSat, setRequiereSat] = useState(true);
  const [vigenciaDias, setVigenciaDias] = useState('15');
  const [fechaVencimiento, setFechaVencimiento] = useState('');
  const [notas, setNotas] = useState('');
  const [items, setItems] = useState<EditableQuoteItem[]>([createEmptyQuoteItem()]);
  const [esquemaPagos, setEsquemaPagos] = useState<EsquemaPagoItem[]>([]);
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Flat catalog lookup
  const productById = useMemo(() => {
    const map = new Map<string, CatalogLineaOption['productos'][number]>();
    for (const l of catalog) {
      for (const p of l.productos) {
        map.set(p.id, p);
      }
    }
    return map;
  }, [catalog]);

  // Initialize form whenever opened or target changes
  useEffect(() => {
    if (!isOpen) return;
    setError(null);

    if (editingCotizacion) {
      setFolio(editingCotizacion.folio || '');
      setTitulo(editingCotizacion.titulo || '');
      setClienteId(editingCotizacion.cliente_id || '');
      setOportunidadId(editingCotizacion.oportunidad_id || '');
      setCrearOpAuto(false);
      const mon: MonedaCotizacion = (editingCotizacion.moneda || 'MXN').toUpperCase() === 'USD' ? 'USD' : 'MXN';
      setMoneda(mon);
      setIncluyeIva(mon === 'USD' ? false : Boolean(editingCotizacion.incluye_iva));
      setRequiereSat(mon === 'USD' ? false : Boolean(editingCotizacion.requiere_factura_sat));
      setVigenciaDias(String(editingCotizacion.vigencia_dias || 15));
      setFechaVencimiento(
        editingCotizacion.fecha_vencimiento
          ? new Date(editingCotizacion.fecha_vencimiento).toISOString().slice(0, 10)
          : addDaysIso(new Date(), 15)
      );
      setNotas(editingCotizacion.notas || '');

      const mappedItems: EditableQuoteItem[] =
        Array.isArray(editingCotizacion.items) && editingCotizacion.items.length > 0
          ? editingCotizacion.items.map((it: any) => ({
              localId: it.id || `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
              producto_id: it.producto_id || '',
              linea_producto_id: it.linea_producto_id || it.producto?.linea_producto_id || '',
              descripcion: it.descripcion || '',
              detalle: it.detalle || '',
              cantidad: String(it.cantidad ?? 1),
              precio_unitario: String(it.precio_unitario ?? ''),
              clave_prod_serv: it.clave_prod_serv || it.producto?.clave_prod_serv || '81111500',
              clave_unidad: it.clave_unidad || it.producto?.clave_unidad || 'E48',
              objeto_imp: it.objeto_imp || it.producto?.objeto_imp || '02',
            }))
          : [createEmptyQuoteItem()];
      setItems(mappedItems);

      const parsedPlan = parseEsquemaPagos(editingCotizacion.esquema_pagos);
      const totals = computeQuoteTotals(
        mappedItems.map((i) => ({
          cantidad: parseFloat(i.cantidad) || 0,
          precio_unitario: parseFloat(i.precio_unitario) || 0,
        })),
        mon === 'USD' ? false : Boolean(editingCotizacion.incluye_iva)
      );
      setEsquemaPagos(
        parsedPlan.length > 0
          ? recalculatePaymentPlanAmounts(parsedPlan, totals.total, totals.subtotal)
          : buildPaymentPlanPreset('CONTADO', totals.total, totals.subtotal)
      );
    } else {
      const suggestedFolio = `COT-${Math.floor(1000 + Math.random() * 9000)}`;
      setFolio(suggestedFolio);

      const preOp = initialOportunidadId
        ? oportunidades.find((o) => o.id === initialOportunidadId)
        : null;
      const preClient = initialClienteId || preOp?.cliente_id || '';
      const preMoneda: MonedaCotizacion =
        initialMoneda || ((preOp?.moneda || 'MXN').toUpperCase() === 'USD' ? 'USD' : 'MXN');

      setClienteId(preClient);
      setOportunidadId(preOp?.id || initialOportunidadId || '');
      setCrearOpAuto(!preOp && !initialOportunidadId);
      setTitulo(initialTitulo || preOp?.titulo || '');
      setMoneda(preMoneda);
      setIncluyeIva(preMoneda === 'MXN');
      setRequiereSat(preMoneda === 'MXN');
      setVigenciaDias('15');
      setFechaVencimiento(addDaysIso(new Date(), 15));
      setNotas(
        'Vigencia de la propuesta: 15 días naturales. Los tiempos de entrega inician a partir de la recepción del anticipo y entrega de accesos/insumos.'
      );
      setItems([createEmptyQuoteItem()]);
      setEsquemaPagos(buildPaymentPlanPreset('CONTADO', 0, 0));
    }
  }, [isOpen, editingCotizacion, initialClienteId, initialOportunidadId, initialTitulo, initialMoneda, oportunidades]);

  // Filtered opportunities for selected client
  const clientOportunidades = useMemo(() => {
    if (!clienteId) return oportunidades;
    return oportunidades.filter((o) => o.cliente_id === clienteId);
  }, [clienteId, oportunidades]);

  // Live totals
  const { subtotal, iva, total } = useMemo(() => {
    return computeQuoteTotals(
      items.map((i) => ({
        cantidad: parseFloat(i.cantidad) || 0,
        precio_unitario: parseFloat(i.precio_unitario) || 0,
      })),
      moneda === 'USD' ? false : incluyeIva
    );
  }, [items, moneda, incluyeIva]);

  // Recalculate payment plan monetary amounts whenever total/subtotal changes
  const syncedPlan = useMemo(() => {
    return recalculatePaymentPlanAmounts(esquemaPagos, total, subtotal);
  }, [esquemaPagos, total, subtotal]);

  const planValidation = useMemo(() => validatePaymentPlan(syncedPlan, total), [syncedPlan, total]);

  const currentTipoFiscal: TipoFiscalCotizacion =
    moneda === 'USD' ? 'USA_USD' : requiereSat ? 'CFDI_SAT' : 'MX_SIN_SELLO';

  const handleSelectFiscalMode = (mode: TipoFiscalCotizacion) => {
    if (mode === 'CFDI_SAT') {
      setMoneda('MXN');
      setRequiereSat(true);
      setIncluyeIva(true);
    } else if (mode === 'MX_SIN_SELLO') {
      setMoneda('MXN');
      setRequiereSat(false);
      setIncluyeIva(false);
    } else {
      setMoneda('USD');
      setRequiereSat(false);
      setIncluyeIva(false);
    }
  };

  const handleSelectCatalogProduct = (localId: string, prodId: string) => {
    const prod = productById.get(prodId);
    setItems((prev) =>
      prev.map((it) => {
        if (it.localId !== localId) return it;
        if (!prod) {
          return { ...it, producto_id: '', linea_producto_id: '' };
        }
        return {
          ...it,
          producto_id: prod.id,
          linea_producto_id: prod.linea_producto_id,
          descripcion: prod.nombre,
          detalle: it.detalle || prod.descripcion || '',
          precio_unitario: prod.precio_base != null ? String(prod.precio_base) : it.precio_unitario,
          clave_prod_serv: prod.clave_prod_serv || '81111500',
          clave_unidad: prod.clave_unidad || 'E48',
          objeto_imp: prod.objeto_imp || '02',
        };
      })
    );
  };

  const handleApplyPreset = (preset: PaymentPresetKey) => {
    setEsquemaPagos(buildPaymentPlanPreset(preset, total, subtotal));
  };

  const handleAddPaymentRow = () => {
    const sumPct = syncedPlan.reduce((acc, p) => acc + p.porcentaje, 0);
    const remainingPct = Math.max(0, round2(100 - sumPct));
    const lastDays = syncedPlan.length > 0 ? Number(syncedPlan[syncedPlan.length - 1].dias_credito || 0) : -30;
    const nextDays = lastDays + 30;
    const nextRow: EsquemaPagoItem = {
      numero: syncedPlan.length + 1,
      concepto: syncedPlan.length === 0 ? 'Anticipo' : `Pago ${syncedPlan.length + 1}`,
      porcentaje: remainingPct,
      monto: round2((total * remainingPct) / 100),
      subtotal: round2((subtotal * remainingPct) / 100),
      dias_credito: nextDays,
      fecha_estimada: addDaysIso(new Date(), nextDays),
      factura_id: null,
      factura_folio: null,
    };
    setEsquemaPagos([...syncedPlan, nextRow]);
  };

  const handleUpdatePaymentPct = (index: number, pctVal: string) => {
    const pct = Math.max(0, Math.min(100, parseFloat(pctVal) || 0));
    setEsquemaPagos((prev) =>
      prev.map((row, idx) => (idx === index ? { ...row, porcentaje: pct } : row))
    );
  };

  const handleUpdatePaymentAmount = (index: number, amtVal: string) => {
    const amt = Math.max(0, parseFloat(amtVal) || 0);
    const pct = total > 0 ? round2((amt / total) * 100) : 0;
    setEsquemaPagos((prev) =>
      prev.map((row, idx) => (idx === index ? { ...row, porcentaje: pct, monto: amt } : row))
    );
  };

  const handleAutoBalanceLastRow = () => {
    if (syncedPlan.length === 0) return;
    const sumBefore = syncedPlan.slice(0, -1).reduce((s, r) => s + r.porcentaje, 0);
    const remaining = round2(Math.max(0, 100 - sumBefore));
    setEsquemaPagos((prev) =>
      prev.map((row, idx) => (idx === prev.length - 1 ? { ...row, porcentaje: remaining } : row))
    );
  };

  const handleSubmit = async (estatusDestino: 'BORRADOR' | 'ENVIADA') => {
    setError(null);
    if (!clienteId) {
      setError('Selecciona un cliente para esta cotización.');
      return;
    }
    const validItems = items.filter((i) => i.descripcion.trim() && (parseFloat(i.precio_unitario) || 0) >= 0);
    if (validItems.length === 0) {
      setError('Agrega al menos un concepto del catálogo o personalizado.');
      return;
    }
    if (!planValidation.valid) {
      setError(planValidation.message || 'Ajusta el esquema de pagos para que sume exactamente 100%.');
      return;
    }

    setIsSaving(true);
    try {
      const payload = {
        folio: folio.trim() || undefined,
        titulo: titulo.trim() || validItems[0].descripcion.trim(),
        cliente_id: clienteId,
        oportunidad_id: oportunidadId || null,
        crear_oportunidad_auto: !isEditing && !oportunidadId && crearOpAuto,
        moneda,
        incluye_iva: moneda === 'USD' ? false : incluyeIva,
        requiere_factura_sat: moneda === 'USD' ? false : requiereSat,
        vigencia_dias: parseInt(vigenciaDias, 10) || 15,
        fecha_vencimiento: fechaVencimiento || null,
        notas: notas.trim() || null,
        estatus: estatusDestino,
        items: validItems.map((it) => ({
          producto_id: it.producto_id || null,
          linea_producto_id: it.linea_producto_id || null,
          descripcion: it.descripcion.trim(),
          detalle: it.detalle.trim() || null,
          cantidad: Math.max(0.01, parseFloat(it.cantidad) || 1),
          precio_unitario: Math.max(0, parseFloat(it.precio_unitario) || 0),
          clave_prod_serv: it.clave_prod_serv || '81111500',
          clave_unidad: it.clave_unidad || 'E48',
          objeto_imp: it.objeto_imp || '02',
        })),
        esquema_pagos: syncedPlan,
      };

      const res = isEditing
        ? await actualizarCotizacionCompleta(editingCotizacion.id, payload)
        : await crearCotizacionCompleta(payload);

      if (!res.success) {
        setError(res.error || 'No se pudo guardar la cotización.');
        setIsSaving(false);
        return;
      }

      onSaved?.(res.data);
      onClose();
    } catch (e: any) {
      setError(e?.message || 'Error inesperado al guardar.');
    } finally {
      setIsSaving(false);
    }
  };

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/55 backdrop-blur-sm animate-in fade-in duration-200"
      onClick={onClose}
    >
      <div
        className="bg-white rounded-2xl shadow-2xl w-full max-w-4xl max-h-[92vh] flex flex-col overflow-hidden animate-in zoom-in-95 duration-200"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-6 py-4 bg-gradient-to-r from-[#0f2557] via-[#1e3a8a] to-[#0070c0] text-white flex items-center justify-between shrink-0">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-white/15 flex items-center justify-center">
              <FileText className="w-5 h-5 text-white" />
            </div>
            <div>
              <h2 className="text-lg font-bold tracking-tight">
                {isEditing ? `Editar Cotización ${editingCotizacion.folio}` : 'Nueva Cotización Comercial'}
              </h2>
              <p className="text-xs text-blue-100">
                Conectada a Catálogo, Pipeline de Oportunidades, Proyectos y Cuentas por Cobrar
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-xl text-white/80 hover:text-white hover:bg-white/15 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 overflow-y-auto p-6 space-y-6">
          {error && (
            <div className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-red-700 text-sm flex items-start gap-2.5">
              <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {/* SECCIÓN 1: Cliente, Oportunidad y Datos Generales */}
          <div className="bg-slate-50/70 border border-slate-200/80 rounded-2xl p-4 space-y-4">
            <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[#1e3a8a]">
              <Briefcase className="w-4 h-4" />
              1. Cliente, Oportunidad y Propuesta
            </div>

            <div className="grid grid-cols-1 md:grid-cols-12 gap-4">
              <div className="md:col-span-5">
                <label className="block text-xs font-semibold text-slate-700 mb-1">Cliente *</label>
                <select
                  value={clienteId}
                  onChange={(e) => {
                    const nextC = e.target.value;
                    setClienteId(nextC);
                    if (oportunidadId) {
                      const op = oportunidades.find((o) => o.id === oportunidadId);
                      if (op && op.cliente_id !== nextC) setOportunidadId('');
                    }
                  }}
                  className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-xl focus:ring-2 focus:ring-primary/20 focus:border-primary outline-none"
                >
                  <option value="">Selecciona un cliente...</option>
                  {clientes.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.nombre} {c.empresa ? `(${c.empresa})` : ''}
                    </option>
                  ))}
                </select>
              </div>

              <div className="md:col-span-5">
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Oportunidad en Pipeline (CRM)
                </label>
                <select
                  value={oportunidadId}
                  onChange={(e) => {
                    const nextOpId = e.target.value;
                    setOportunidadId(nextOpId);
                    if (nextOpId) {
                      setCrearOpAuto(false);
                      const op = oportunidades.find((o) => o.id === nextOpId);
                      if (op) {
                        if (!clienteId) setClienteId(op.cliente_id);
                        if (!titulo) setTitulo(op.titulo);
                      }
                    }
                  }}
                  className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-xl focus:ring-2 focus:ring-primary/20 focus:border-primary outline-none"
                >
                  <option value="">— Sin oportunidad existente —</option>
                  {clientOportunidades.map((op) => (
                    <option key={op.id} value={op.id}>
                      {op.titulo} · [{op.etapa}]
                    </option>
                  ))}
                </select>
                {!isEditing && !oportunidadId && (
                  <label className="mt-1.5 flex items-center gap-2 text-xs text-slate-600 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={crearOpAuto}
                      onChange={(e) => setCrearOpAuto(e.target.checked)}
                      className="rounded border-slate-300 text-primary focus:ring-primary"
                    />
                    <span>
                      Crear oportunidad automáticamente en <strong>Pipeline de Ventas</strong>
                    </span>
                  </label>
                )}
              </div>

              <div className="md:col-span-2">
                <label className="block text-xs font-semibold text-slate-700 mb-1">Folio</label>
                <input
                  type="text"
                  value={folio}
                  disabled={isEditing}
                  onChange={(e) => setFolio(e.target.value.toUpperCase())}
                  className="w-full px-3 py-2 text-sm font-mono font-bold bg-white border border-slate-200 rounded-xl focus:ring-2 focus:ring-primary/20 focus:border-primary outline-none disabled:bg-slate-100 disabled:text-slate-500"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-12 gap-4">
              <div className="md:col-span-7">
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Nombre de la Propuesta / Proyecto *
                </label>
                <input
                  type="text"
                  value={titulo}
                  onChange={(e) => setTitulo(e.target.value)}
                  placeholder="Ej. Desarrollo Portal Administrativo + Integración ERP"
                  className="w-full px-3.5 py-2 text-sm bg-white border border-slate-200 rounded-xl focus:ring-2 focus:ring-primary/20 focus:border-primary outline-none"
                />
              </div>
              <div className="md:col-span-2">
                <label className="block text-xs font-semibold text-slate-700 mb-1">Vigencia (días)</label>
                <input
                  type="number"
                  min={1}
                  value={vigenciaDias}
                  onChange={(e) => {
                    setVigenciaDias(e.target.value);
                    const days = parseInt(e.target.value, 10);
                    if (!isNaN(days) && days > 0) {
                      setFechaVencimiento(addDaysIso(new Date(), days));
                    }
                  }}
                  className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-xl focus:ring-2 focus:ring-primary/20 focus:border-primary outline-none"
                />
              </div>
              <div className="md:col-span-3">
                <label className="block text-xs font-semibold text-slate-700 mb-1">Válida hasta</label>
                <div className="relative">
                  <Calendar className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="date"
                    value={fechaVencimiento}
                    onChange={(e) => setFechaVencimiento(e.target.value)}
                    className="w-full pl-9 pr-3 py-2 text-sm bg-white border border-slate-200 rounded-xl focus:ring-2 focus:ring-primary/20 focus:border-primary outline-none"
                  />
                </div>
              </div>
            </div>
          </div>

          {/* SECCIÓN 2: Moneda y Modalidad Fiscal */}
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold uppercase tracking-wider text-[#1e3a8a] flex items-center gap-2">
                <ShieldCheck className="w-4 h-4" />
                2. Moneda y Modalidad Fiscal
              </span>
              {currentTipoFiscal !== 'USA_USD' && (
                <label className="flex items-center gap-2 text-xs font-semibold text-slate-700 cursor-pointer bg-slate-100 px-3 py-1 rounded-full">
                  <input
                    type="checkbox"
                    checked={incluyeIva}
                    onChange={(e) => setIncluyeIva(e.target.checked)}
                    className="rounded border-slate-300 text-primary focus:ring-primary"
                  />
                  <span>Sumar IVA 16% al subtotal</span>
                </label>
              )}
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <button
                type="button"
                onClick={() => handleSelectFiscalMode('CFDI_SAT')}
                className={`text-left p-3.5 rounded-xl border-2 transition-all ${
                  currentTipoFiscal === 'CFDI_SAT'
                    ? 'border-[#1e3a8a] bg-blue-50/70 shadow-sm'
                    : 'border-slate-200 hover:border-slate-300 bg-white'
                }`}
              >
                <div className="flex items-center justify-between mb-1">
                  <span className="text-xs font-extrabold text-[#1e3a8a] flex items-center gap-1.5">
                    <ShieldCheck className="w-4 h-4" />
                    MXN · Con Factura SAT
                  </span>
                  <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-indigo-100 text-indigo-700">
                    CFDI 4.0
                  </span>
                </div>
                <p className="text-[11px] text-slate-600 leading-snug">
                  En pesos + 16% IVA. Al ganar genera borradores CFDI 4.0 con claves SAT listos para timbrar.
                </p>
              </button>

              <button
                type="button"
                onClick={() => handleSelectFiscalMode('MX_SIN_SELLO')}
                className={`text-left p-3.5 rounded-xl border-2 transition-all ${
                  currentTipoFiscal === 'MX_SIN_SELLO'
                    ? 'border-amber-500 bg-amber-50/70 shadow-sm'
                    : 'border-slate-200 hover:border-slate-300 bg-white'
                }`}
              >
                <div className="flex items-center justify-between mb-1">
                  <span className="text-xs font-extrabold text-amber-800 flex items-center gap-1.5">
                    <Receipt className="w-4 h-4" />
                    MXN · Sin Factura SAT
                  </span>
                  <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-100 text-amber-800">
                    Sin Sello
                  </span>
                </div>
                <p className="text-[11px] text-slate-600 leading-snug">
                  En pesos mexicanos sin sello fiscal (PayPal / solicitud MX). IVA opcional.
                </p>
              </button>

              <button
                type="button"
                onClick={() => handleSelectFiscalMode('USA_USD')}
                className={`text-left p-3.5 rounded-xl border-2 transition-all ${
                  currentTipoFiscal === 'USA_USD'
                    ? 'border-emerald-600 bg-emerald-50/70 shadow-sm'
                    : 'border-slate-200 hover:border-slate-300 bg-white'
                }`}
              >
                <div className="flex items-center justify-between mb-1">
                  <span className="text-xs font-extrabold text-emerald-800 flex items-center gap-1.5">
                    <Globe className="w-4 h-4" />
                    USD · Extranjero
                  </span>
                  <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-700">
                    Sin SAT
                  </span>
                </div>
                <p className="text-[11px] text-slate-600 leading-snug">
                  En dólares (USD) sin IVA ni SAT. Al ganar crea Facturas USA (Exportación).
                </p>
              </button>
            </div>
          </div>

          {/* SECCIÓN 3: Productos y Servicios del Catálogo */}
          <div className="border border-slate-200 rounded-2xl overflow-hidden">
            <div className="px-4 py-3 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
              <span className="text-xs font-bold uppercase tracking-wider text-[#1e3a8a] flex items-center gap-2">
                <Package className="w-4 h-4" />
                3. Productos / Servicios del Catálogo ({items.length})
              </span>
              <button
                type="button"
                onClick={() => setItems((prev) => [...prev, createEmptyQuoteItem()])}
                className="text-xs font-bold text-primary bg-primary/10 hover:bg-primary/15 px-3 py-1.5 rounded-lg flex items-center gap-1 transition-colors"
              >
                <Plus className="w-3.5 h-3.5" /> Agregar concepto
              </button>
            </div>

            <div className="p-4 space-y-3 bg-white">
              {items.map((item, idx) => {
                const qty = parseFloat(item.cantidad) || 0;
                const price = parseFloat(item.precio_unitario) || 0;
                const rowSub = round2(qty * price);

                return (
                  <div
                    key={item.localId}
                    className="p-3.5 rounded-xl border border-slate-200/90 bg-slate-50/40 space-y-2.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                        Concepto #{idx + 1}
                        {requiereSat && item.clave_prod_serv && (
                          <span className="ml-2 font-mono text-[10px] px-1.5 py-0.5 rounded bg-indigo-50 text-indigo-700 border border-indigo-100">
                            SAT {item.clave_prod_serv} · {item.clave_unidad || 'E48'}
                          </span>
                        )}
                      </span>
                      {items.length > 1 && (
                        <button
                          type="button"
                          onClick={() => setItems((prev) => prev.filter((x) => x.localId !== item.localId))}
                          className="text-slate-400 hover:text-red-600 p-1 rounded-lg transition-colors"
                          title="Quitar concepto"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      )}
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-12 gap-2.5">
                      <div className="md:col-span-5">
                        <select
                          value={item.producto_id}
                          onChange={(e) => handleSelectCatalogProduct(item.localId, e.target.value)}
                          className="w-full px-3 py-2 text-xs font-medium bg-white border border-slate-200 rounded-lg focus:ring-2 focus:ring-primary/20 focus:border-primary outline-none"
                        >
                          <option value="">— Seleccionar del catálogo (o escribir abajo) —</option>
                          {catalog.map((linea) => (
                            <optgroup key={linea.id} label={linea.nombre}>
                              {linea.productos.map((p) => (
                                <option key={p.id} value={p.id}>
                                  {p.nombre}
                                  {p.precio_base ? ` — $${p.precio_base.toLocaleString('en-US')}` : ''}
                                </option>
                              ))}
                            </optgroup>
                          ))}
                        </select>
                      </div>

                      <div className="md:col-span-7">
                        <input
                          type="text"
                          value={item.descripcion}
                          onChange={(e) =>
                            setItems((prev) =>
                              prev.map((x) =>
                                x.localId === item.localId ? { ...x, descripcion: e.target.value } : x
                              )
                            )
                          }
                          placeholder="Nombre del producto o servicio *"
                          className="w-full px-3 py-2 text-xs font-semibold bg-white border border-slate-200 rounded-lg focus:ring-2 focus:ring-primary/20 focus:border-primary outline-none"
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-12 gap-2.5 items-center">
                      <div className="col-span-3 md:col-span-2">
                        <label className="block text-[10px] font-semibold text-slate-500 mb-0.5">Cant.</label>
                        <input
                          type="number"
                          min="0.01"
                          step="any"
                          value={item.cantidad}
                          onChange={(e) =>
                            setItems((prev) =>
                              prev.map((x) =>
                                x.localId === item.localId ? { ...x, cantidad: e.target.value } : x
                              )
                            )
                          }
                          className="w-full px-2.5 py-1.5 text-xs font-semibold bg-white border border-slate-200 rounded-lg outline-none focus:border-primary"
                        />
                      </div>

                      <div className="col-span-5 md:col-span-3">
                        <label className="block text-[10px] font-semibold text-slate-500 mb-0.5">
                          Precio Unitario ({moneda}) *
                        </label>
                        <div className="relative">
                          <DollarSign className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                          <input
                            type="number"
                            min="0"
                            step="0.01"
                            value={item.precio_unitario}
                            onChange={(e) =>
                              setItems((prev) =>
                                prev.map((x) =>
                                  x.localId === item.localId
                                    ? { ...x, precio_unitario: e.target.value }
                                    : x
                                )
                              )
                            }
                            placeholder="0.00"
                            className="w-full pl-7 pr-2.5 py-1.5 text-xs font-semibold bg-white border border-slate-200 rounded-lg outline-none focus:border-primary"
                          />
                        </div>
                      </div>

                      <div className="col-span-4 md:col-span-3">
                        <label className="block text-[10px] font-semibold text-slate-500 mb-0.5">Importe</label>
                        <div className="px-3 py-1.5 text-xs font-extrabold text-slate-800 bg-slate-100 rounded-lg text-right">
                          {formatMoneyByCurrency(rowSub, moneda)}
                        </div>
                      </div>

                      <div className="col-span-12 md:col-span-4">
                        <label className="block text-[10px] font-semibold text-slate-500 mb-0.5">
                          Detalle / Entregables (opcional)
                        </label>
                        <input
                          type="text"
                          value={item.detalle}
                          onChange={(e) =>
                            setItems((prev) =>
                              prev.map((x) =>
                                x.localId === item.localId ? { ...x, detalle: e.target.value } : x
                              )
                            )
                          }
                          placeholder="Ej. Incluye diseño UX, panel admin y capacitación"
                          className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded-lg outline-none focus:border-primary"
                        />
                      </div>
                    </div>
                  </div>
                );
              })}

              {/* Totals strip */}
              <div className="pt-3 border-t border-slate-100 flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3">
                <button
                  type="button"
                  onClick={() => setItems((prev) => [...prev, createEmptyQuoteItem()])}
                  className="text-xs font-semibold text-primary hover:underline flex items-center gap-1"
                >
                  <Plus className="w-3.5 h-3.5" /> Agregar otro producto o servicio
                </button>

                <div className="w-full sm:w-auto min-w-[260px] bg-slate-50 border border-slate-200 rounded-xl p-3 space-y-1 text-xs">
                  <div className="flex justify-between text-slate-600">
                    <span>Subtotal:</span>
                    <span className="font-semibold text-slate-800">{formatMoneyByCurrency(subtotal, moneda)}</span>
                  </div>
                  <div className="flex justify-between text-slate-600">
                    <span>IVA (16%):</span>
                    <span className="font-semibold text-slate-800">
                      {moneda === 'USD' || !incluyeIva ? 'No aplica ($0.00)' : formatMoneyByCurrency(iva, moneda)}
                    </span>
                  </div>
                  <div className="flex justify-between items-center pt-1.5 border-t border-slate-200 text-sm font-extrabold text-[#1e3a8a]">
                    <span>TOTAL INVERSIÓN:</span>
                    <span>{formatMoneyByCurrency(total, moneda)}</span>
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* SECCIÓN 4: Esquema de Pagos / Parcialidades */}
          <div className="border border-slate-200 rounded-2xl overflow-hidden">
            <div className="px-4 py-3 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-bold uppercase tracking-wider text-[#1e3a8a] flex items-center gap-2">
                <Percent className="w-4 h-4" />
                4. Esquema de Pagos / Parcialidades (Se convertirán en CXC al ganar)
              </span>
              <div className="flex flex-wrap gap-1.5">
                {PAYMENT_PRESETS.map((p) => (
                  <button
                    key={p.key}
                    type="button"
                    onClick={() => handleApplyPreset(p.key)}
                    title={p.description}
                    className="px-2.5 py-1 text-[11px] font-bold rounded-lg bg-white border border-slate-200 text-slate-700 hover:border-primary hover:text-primary transition-colors"
                  >
                    {p.shortLabel}
                  </button>
                ))}
              </div>
            </div>

            <div className="p-4 space-y-3 bg-white">
              <div className="space-y-2">
                {syncedPlan.map((row, idx) => (
                  <div
                    key={idx}
                    className="grid grid-cols-12 gap-2 items-center bg-slate-50/70 border border-slate-200/80 rounded-xl px-3 py-2"
                  >
                    <div className="col-span-1 text-center text-xs font-extrabold text-[#1e3a8a]">
                      #{idx + 1}
                    </div>
                    <div className="col-span-11 sm:col-span-4">
                      <input
                        type="text"
                        value={row.concepto}
                        onChange={(e) =>
                          setEsquemaPagos((prev) =>
                            prev.map((r, i) => (i === idx ? { ...r, concepto: e.target.value } : r))
                          )
                        }
                        placeholder="Ej. Anticipo 20%"
                        className="w-full px-2.5 py-1.5 text-xs font-semibold bg-white border border-slate-200 rounded-lg outline-none focus:border-primary"
                      />
                    </div>
                    <div className="col-span-4 sm:col-span-2">
                      <div className="relative">
                        <input
                          type="number"
                          min="0"
                          max="100"
                          step="0.5"
                          value={row.porcentaje}
                          onChange={(e) => handleUpdatePaymentPct(idx, e.target.value)}
                          className="w-full pl-2.5 pr-6 py-1.5 text-xs font-bold text-right bg-white border border-slate-200 rounded-lg outline-none focus:border-primary"
                        />
                        <span className="text-[11px] font-bold text-slate-400 absolute right-2 top-1/2 -translate-y-1/2">
                          %
                        </span>
                      </div>
                    </div>
                    <div className="col-span-4 sm:col-span-2">
                      <input
                        type="number"
                        min="0"
                        step="0.01"
                        value={row.monto}
                        onChange={(e) => handleUpdatePaymentAmount(idx, e.target.value)}
                        className="w-full px-2.5 py-1.5 text-xs font-bold text-right bg-white border border-slate-200 rounded-lg outline-none focus:border-primary"
                        title={`Monto en ${moneda}`}
                      />
                    </div>
                    <div className="col-span-3 sm:col-span-2">
                      <input
                        type="date"
                        value={row.fecha_estimada || ''}
                        onChange={(e) =>
                          setEsquemaPagos((prev) =>
                            prev.map((r, i) => (i === idx ? { ...r, fecha_estimada: e.target.value || null } : r))
                          )
                        }
                        className="w-full px-2 py-1.5 text-[11px] bg-white border border-slate-200 rounded-lg outline-none focus:border-primary"
                        title="Fecha estimada de cobro"
                      />
                    </div>
                    <div className="col-span-1 text-right">
                      {syncedPlan.length > 1 && !row.factura_id && (
                        <button
                          type="button"
                          onClick={() => setEsquemaPagos((prev) => prev.filter((_, i) => i !== idx))}
                          className="p-1 text-slate-400 hover:text-red-600 rounded"
                          title="Quitar parcialidad"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
                <button
                  type="button"
                  onClick={handleAddPaymentRow}
                  className="text-xs font-semibold text-primary hover:underline flex items-center gap-1"
                >
                  <Plus className="w-3.5 h-3.5" /> Agregar otra parcialidad
                </button>

                <div className="flex items-center gap-2">
                  {planValidation.valid ? (
                    <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold bg-emerald-50 text-emerald-700 border border-emerald-200">
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      Suma exacta: {planValidation.pctSum}% ({formatMoneyByCurrency(planValidation.amountSum, moneda)})
                    </span>
                  ) : (
                    <div className="flex items-center gap-2">
                      <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold bg-amber-50 text-amber-800 border border-amber-300">
                        <AlertCircle className="w-3.5 h-3.5" />
                        Suma actual: {planValidation.pctSum}% (requiere 100%)
                      </span>
                      <button
                        type="button"
                        onClick={handleAutoBalanceLastRow}
                        className="text-xs font-bold text-[#1e3a8a] bg-blue-50 hover:bg-blue-100 px-2.5 py-1 rounded-lg border border-blue-200"
                      >
                        Cuadrar al 100%
                      </button>
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>

          {/* SECCIÓN 5: Alcances y Notas Comerciales */}
          <div>
            <label className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-1.5">
              5. Condiciones Comerciales, Alcances y Notas (Visible en el PDF)
            </label>
            <textarea
              rows={3}
              value={notas}
              onChange={(e) => setNotas(e.target.value)}
              placeholder="Ej. Incluye garantía de 30 días post-lanzamiento, entregables semanales y capacitación al equipo..."
              className="w-full px-3.5 py-2.5 text-sm bg-white border border-slate-200 rounded-xl focus:ring-2 focus:ring-primary/20 focus:border-primary outline-none resize-none"
            />
          </div>
        </div>

        {/* Footer */}
        <div className="px-6 py-4 bg-slate-50 border-t border-slate-200 flex flex-wrap items-center justify-between gap-3 shrink-0">
          <div className="text-xs text-slate-500">
            <span className="font-bold text-slate-800">{formatMoneyByCurrency(total, moneda)}</span>
            {' · '}
            {syncedPlan.length} {syncedPlan.length === 1 ? 'exhibición' : 'parcialidades'}
          </div>
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={onClose}
              disabled={isSaving}
              className="px-4 py-2 text-sm font-semibold text-slate-600 hover:bg-slate-200/70 rounded-xl transition-colors"
            >
              Cancelar
            </button>
            <button
              type="button"
              disabled={isSaving}
              onClick={() => handleSubmit('BORRADOR')}
              className="px-4 py-2 text-sm font-semibold bg-white border border-slate-300 text-slate-800 hover:bg-slate-100 rounded-xl transition-colors flex items-center gap-2 disabled:opacity-60"
            >
              {isSaving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
              {isEditing ? 'Guardar Cambios' : 'Guardar Borrador'}
            </button>
            {!isEditing && (
              <button
                type="button"
                disabled={isSaving}
                onClick={() => handleSubmit('ENVIADA')}
                className="px-5 py-2 text-sm font-bold bg-[#1e3a8a] hover:bg-[#0f2557] text-white rounded-xl transition-colors shadow-lg shadow-blue-900/20 flex items-center gap-2 disabled:opacity-60"
              >
                {isSaving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
                Crear y Marcar Enviada
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
