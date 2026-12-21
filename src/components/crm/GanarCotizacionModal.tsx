'use client';

import React, { useEffect, useMemo, useState } from 'react';
import {
  X,
  Trophy,
  FolderKanban,
  Receipt,
  CheckCircle2,
  Loader2,
  Calendar,
  ArrowRight,
  AlertCircle,
  Sparkles,
  ShieldCheck,
  Globe,
  FileText,
} from 'lucide-react';
import {
  addDaysIso,
  buildPaymentPlanPreset,
  deriveTipoFiscal,
  formatMoneyByCurrency,
  parseEsquemaPagos,
  recalculatePaymentPlanAmounts,
  round2,
  type DestinoCXCCotizacion,
  type EsquemaPagoItem,
} from '@/lib/crm/cotizacionUtils';
import { ganarCotizacionYActivarFlujo } from '@/app/(dashboard)/crm/cotizaciones/actions';

interface GanarCotizacionModalProps {
  isOpen: boolean;
  onClose: () => void;
  cotizacion: any | null;
  proyectosExistentes?: Array<{ id: string; codigo: string | null; nombre: string; cliente_id: string | null }>;
  onSuccess?: (result: {
    oportunidadId?: string | null;
    proyecto?: { id: string; codigo: string | null; nombre: string } | null;
    facturasGeneradas?: Array<{ id: string; folio: string; concepto: string; monto: number }>;
  }) => void;
}

export function GanarCotizacionModal({
  isOpen,
  onClose,
  cotizacion,
  proyectosExistentes = [],
  onSuccess,
}: GanarCotizacionModalProps) {
  const [nombreProyecto, setNombreProyecto] = useState('');
  const [crearProyecto, setCrearProyecto] = useState(true);
  const [proyectoExistenteId, setProyectoExistenteId] = useState('');
  const [crearHitos, setCrearHitos] = useState(true);
  const [fechaInicio, setFechaInicio] = useState(addDaysIso(new Date(), 0));
  const [generarCxc, setGenerarCxc] = useState(true);
  const [destinoCxc, setDestinoCxc] = useState<DestinoCXCCotizacion>('CFDI_SAT');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const moneda = (cotizacion?.moneda || 'MXN').toUpperCase() === 'USD' ? 'USD' : 'MXN';
  const subtotalQuote = cotizacion ? (cotizacion.subtotal > 0 ? cotizacion.subtotal : cotizacion.monto) : 0;
  const totalQuote = cotizacion ? (cotizacion.monto > 0 ? cotizacion.monto : subtotalQuote) : 0;

  useEffect(() => {
    if (!isOpen || !cotizacion) return;
    setError(null);
    const defaultName =
      cotizacion.titulo ||
      cotizacion.oportunidad?.titulo ||
      `${cotizacion.cliente?.empresa || cotizacion.cliente?.nombre || 'Proyecto'} · ${cotizacion.folio}`;
    setNombreProyecto(defaultName);
    setCrearProyecto(!cotizacion.proyecto_id);
    setProyectoExistenteId(cotizacion.proyecto_id || '');
    setCrearHitos(true);
    setFechaInicio(addDaysIso(new Date(), 0));
    setGenerarCxc(true);
    setDestinoCxc(deriveTipoFiscal(cotizacion.moneda, cotizacion.requiere_factura_sat));
  }, [isOpen, cotizacion]);

  const plan: EsquemaPagoItem[] = useMemo(() => {
    if (!cotizacion) return [];
    const parsed = parseEsquemaPagos(cotizacion.esquema_pagos);
    return parsed.length > 0
      ? recalculatePaymentPlanAmounts(parsed, totalQuote, subtotalQuote)
      : buildPaymentPlanPreset('CONTADO', totalQuote, subtotalQuote);
  }, [cotizacion, totalQuote, subtotalQuote]);

  const pendingInstallments = useMemo(
    () => plan.filter((p) => !p.factura_id),
    [plan]
  );

  const clientProjects = useMemo(() => {
    if (!cotizacion?.cliente_id) return proyectosExistentes;
    return proyectosExistentes.filter((p) => p.cliente_id === cotizacion.cliente_id);
  }, [proyectosExistentes, cotizacion]);

  if (!isOpen || !cotizacion) return null;

  const alreadyHasProject = Boolean(cotizacion.proyecto_id);
  const useNetForCfdi = destinoCxc === 'CFDI_SAT' && Boolean(cotizacion.incluye_iva);

  const handleConfirm = async () => {
    setIsSubmitting(true);
    setError(null);
    const res = await ganarCotizacionYActivarFlujo(cotizacion.id, {
      crear_proyecto: crearProyecto && !proyectoExistenteId,
      proyecto_existente_id: proyectoExistenteId || null,
      nombre_proyecto: nombreProyecto.trim() || undefined,
      fecha_inicio_proyecto: fechaInicio || null,
      crear_hitos_proyecto: crearHitos,
      generar_cxc: generarCxc,
      destino_cxc: destinoCxc,
    });

    setIsSubmitting(false);
    if (!res.success) {
      setError(res.error || 'No se pudo completar la activación.');
      return;
    }

    onSuccess?.({
      oportunidadId: res.oportunidadId,
      proyecto: res.proyecto,
      facturasGeneradas: res.facturasGeneradas,
    });
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-[60] flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm animate-in fade-in duration-200"
      onClick={onClose}
    >
      <div
        className="bg-white rounded-2xl shadow-2xl w-full max-w-2xl max-h-[90vh] flex flex-col overflow-hidden animate-in zoom-in-95 duration-200"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-6 py-4 bg-gradient-to-r from-emerald-700 via-emerald-600 to-teal-600 text-white flex items-center justify-between shrink-0">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-white/20 flex items-center justify-center">
              <Trophy className="w-5 h-5 text-white" />
            </div>
            <div>
              <h2 className="text-lg font-bold tracking-tight">
                Cierre Ganado · {cotizacion.folio}
              </h2>
              <p className="text-xs text-emerald-100">
                Activa el proyecto y programa automáticamente las Cuentas por Cobrar
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-xl text-white/80 hover:text-white hover:bg-white/15"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-6 space-y-5">
          {error && (
            <div className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-red-700 text-sm flex items-start gap-2">
              <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {/* Pipeline flow visual summary */}
          <div className="bg-emerald-50/70 border border-emerald-200 rounded-xl p-3.5 flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex items-center gap-2 font-bold text-emerald-900">
              <CheckCircle2 className="w-4 h-4 text-emerald-600" />
              <span>{cotizacion.cliente?.nombre}</span>
              <ArrowRight className="w-3.5 h-3.5 text-emerald-500" />
              <span className="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800">Oportunidad GANADA</span>
              <ArrowRight className="w-3.5 h-3.5 text-emerald-500" />
              <span className="px-2 py-0.5 rounded-full bg-blue-100 text-[#1e3a8a]">Proyecto + CXC</span>
            </div>
            <span className="font-extrabold text-emerald-800 text-sm">
              {formatMoneyByCurrency(totalQuote, moneda)}
            </span>
          </div>

          {/* 1. Proyecto */}
          <div className="border border-slate-200 rounded-2xl p-4 space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold uppercase tracking-wider text-[#1e3a8a] flex items-center gap-2">
                <FolderKanban className="w-4 h-4" />
                1. Proyecto en Módulo de Proyectos
              </span>
              {alreadyHasProject ? (
                <span className="text-xs font-bold px-2.5 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200">
                  Ya vinculado: {cotizacion.proyecto?.codigo || cotizacion.proyecto?.nombre}
                </span>
              ) : (
                <label className="flex items-center gap-2 text-xs font-semibold text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={crearProyecto}
                    onChange={(e) => setCrearProyecto(e.target.checked)}
                    className="rounded border-slate-300 text-primary"
                  />
                  <span>Crear proyecto automáticamente</span>
                </label>
              )}
            </div>

            {!alreadyHasProject && crearProyecto && (
              <div className="grid grid-cols-1 md:grid-cols-12 gap-3 pt-1">
                <div className="md:col-span-8">
                  <label className="block text-xs font-semibold text-slate-600 mb-1">
                    Nombre del Proyecto *
                  </label>
                  <input
                    type="text"
                    value={nombreProyecto}
                    onChange={(e) => setNombreProyecto(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-xl focus:ring-2 focus:ring-primary/20 focus:border-primary outline-none"
                  />
                </div>
                <div className="md:col-span-4">
                  <label className="block text-xs font-semibold text-slate-600 mb-1">
                    Fecha de Inicio
                  </label>
                  <div className="relative">
                    <Calendar className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="date"
                      value={fechaInicio}
                      onChange={(e) => setFechaInicio(e.target.value)}
                      className="w-full pl-9 pr-3 py-2 text-sm border border-slate-200 rounded-xl outline-none focus:border-primary"
                    />
                  </div>
                </div>
                <div className="md:col-span-12 flex flex-wrap items-center justify-between gap-2">
                  <label className="flex items-center gap-2 text-xs text-slate-600 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={crearHitos}
                      onChange={(e) => setCrearHitos(e.target.checked)}
                      className="rounded border-slate-300 text-primary"
                    />
                    <span>Crear {plan.length} hito(s) en el proyecto sincronizados con las fechas de pago</span>
                  </label>

                  {clientProjects.length > 0 && (
                    <select
                      value={proyectoExistenteId}
                      onChange={(e) => {
                        setProyectoExistenteId(e.target.value);
                        if (e.target.value) setCrearProyecto(false);
                      }}
                      className="text-xs px-2.5 py-1.5 border border-slate-200 rounded-lg bg-slate-50 text-slate-700"
                    >
                      <option value="">O vincular a proyecto existente...</option>
                      {clientProjects.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.codigo ? `${p.codigo} · ` : ''}{p.nombre}
                        </option>
                      ))}
                    </select>
                  )}
                </div>
              </div>
            )}

            {!alreadyHasProject && !crearProyecto && clientProjects.length > 0 && (
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">
                  Vincular a proyecto existente (opcional)
                </label>
                <select
                  value={proyectoExistenteId}
                  onChange={(e) => setProyectoExistenteId(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-xl bg-white"
                >
                  <option value="">Sin proyecto por ahora</option>
                  {clientProjects.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.codigo ? `${p.codigo} · ` : ''}{p.nombre}
                    </option>
                  ))}
                </select>
              </div>
            )}
          </div>

          {/* 2. Cuentas por Cobrar */}
          <div className="border border-slate-200 rounded-2xl p-4 space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold uppercase tracking-wider text-[#1e3a8a] flex items-center gap-2">
                <Receipt className="w-4 h-4" />
                2. Cuentas por Cobrar ({pendingInstallments.length} por generar)
              </span>
              <label className="flex items-center gap-2 text-xs font-semibold text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={generarCxc}
                  onChange={(e) => setGenerarCxc(e.target.checked)}
                  disabled={pendingInstallments.length === 0}
                  className="rounded border-slate-300 text-primary"
                />
                <span>Generar CXC automáticamente</span>
              </label>
            </div>

            {pendingInstallments.length === 0 ? (
              <div className="p-3 rounded-xl bg-emerald-50 text-emerald-700 text-xs font-semibold flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4" />
                Todas las parcialidades de esta cotización ya tienen sus Cuentas por Cobrar generadas.
              </div>
            ) : (
              generarCxc && (
                <>
                  <div>
                    <label className="block text-xs font-semibold text-slate-600 mb-1.5">
                      Destino en Módulo de Facturación
                    </label>
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                      {[
                        { key: 'CFDI_SAT', label: 'CFDI 4.0 SAT', icon: ShieldCheck, sub: 'Borrador timbrable' },
                        { key: 'MX_SIN_SELLO', label: 'Facturas MX', icon: Receipt, sub: 'Sin sello fiscal' },
                        { key: 'USA_USD', label: 'Facturas USA', icon: Globe, sub: 'Dólares (USD)' },
                        { key: 'PREFACTURA', label: 'Prefactura', icon: FileText, sub: 'Aprobación previa' },
                      ].map((opt) => {
                        const Icon = opt.icon;
                        const active = destinoCxc === opt.key;
                        return (
                          <button
                            key={opt.key}
                            type="button"
                            onClick={() => setDestinoCxc(opt.key as DestinoCXCCotizacion)}
                            className={`p-2.5 rounded-xl border text-left transition-all ${
                              active
                                ? 'border-[#1e3a8a] bg-blue-50 text-[#1e3a8a] font-bold shadow-sm'
                                : 'border-slate-200 hover:border-slate-300 text-slate-600 bg-white'
                            }`}
                          >
                            <div className="flex items-center gap-1.5 text-xs font-bold">
                              <Icon className="w-3.5 h-3.5" />
                              {opt.label}
                            </div>
                            <p className="text-[10px] text-slate-500 mt-0.5 font-normal">{opt.sub}</p>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {useNetForCfdi && (
                    <div className="p-2.5 rounded-xl bg-indigo-50 border border-indigo-200 text-[11px] text-indigo-800 flex items-start gap-2">
                      <Sparkles className="w-3.5 h-3.5 mt-0.5 shrink-0 text-indigo-600" />
                      <span>
                        <strong>Protección anti doble-IVA activa:</strong> cada borrador CFDI 4.0 se crea con su{' '}
                        <strong>subtotal neto antes de IVA</strong> y claves SAT del catálogo para que Facturapi sume el 16% de IVA exacto al timbrar.
                      </span>
                    </div>
                  )}

                  <div className="rounded-xl border border-slate-200 overflow-hidden">
                    <table className="w-full text-left text-xs border-collapse">
                      <thead>
                        <tr className="bg-slate-50 text-slate-500 border-b border-slate-200">
                          <th className="px-3 py-2 font-semibold">#</th>
                          <th className="px-3 py-2 font-semibold">Concepto</th>
                          <th className="px-3 py-2 font-semibold text-center">%</th>
                          <th className="px-3 py-2 font-semibold">Vencimiento</th>
                          <th className="px-3 py-2 font-semibold text-right">
                            {useNetForCfdi ? 'Base CFDI (+IVA)' : 'Importe CXC'}
                          </th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {plan.map((row, idx) => {
                          const subVal =
                            row.subtotal !== undefined && row.subtotal > 0
                              ? row.subtotal
                              : cotizacion.incluye_iva
                                ? round2(row.monto / 1.16)
                                : row.monto;
                          return (
                            <tr key={idx} className={row.factura_id ? 'bg-emerald-50/40 text-slate-400' : 'bg-white'}>
                              <td className="px-3 py-2 font-mono font-bold text-slate-500">{idx + 1}</td>
                              <td className="px-3 py-2 font-semibold text-slate-800">
                                {row.concepto}
                                {row.factura_folio && (
                                  <span className="ml-2 text-[10px] font-mono px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-700">
                                    Ya creada: {row.factura_folio}
                                  </span>
                                )}
                              </td>
                              <td className="px-3 py-2 text-center font-bold text-slate-600">{row.porcentaje}%</td>
                              <td className="px-3 py-2 text-slate-600">
                                {row.fecha_estimada || addDaysIso(new Date(), Number(row.dias_credito) || idx * 30)}
                              </td>
                              <td className="px-3 py-2 text-right font-bold text-slate-900">
                                {useNetForCfdi ? (
                                  <div>
                                    <span>{formatMoneyByCurrency(subVal, moneda)}</span>
                                    <span className="block text-[10px] font-normal text-slate-500">
                                      Total c/IVA: {formatMoneyByCurrency(row.monto, moneda)}
                                    </span>
                                  </div>
                                ) : (
                                  formatMoneyByCurrency(row.monto, moneda)
                                )}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </>
              )
            )}
          </div>
        </div>

        {/* Footer */}
        <div className="px-6 py-4 bg-slate-50 border-t border-slate-200 flex items-center justify-end gap-3 shrink-0">
          <button
            type="button"
            onClick={onClose}
            disabled={isSubmitting}
            className="px-4 py-2 text-sm font-semibold text-slate-600 hover:bg-slate-200/70 rounded-xl transition-colors"
          >
            Cancelar
          </button>
          <button
            type="button"
            onClick={handleConfirm}
            disabled={isSubmitting}
            className="px-5 py-2.5 text-sm font-bold bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl shadow-lg shadow-emerald-600/25 flex items-center gap-2 transition-colors disabled:opacity-60"
          >
            {isSubmitting ? <Loader2 className="w-4 h-4 animate-spin" /> : <Trophy className="w-4 h-4" />}
            Confirmar Cierre Ganado y Activar Todo
          </button>
        </div>
      </div>
    </div>
  );
}
