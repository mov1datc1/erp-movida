'use client';

import React, { useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  FileText,
  ArrowLeft,
  Trash2,
  Tag,
  Download,
  CheckCircle,
  Send,
  XCircle,
  Trophy,
  Pencil,
  FolderKanban,
  Briefcase,
  Receipt,
  ArrowRight,
  Globe,
  ShieldCheck,
  Calendar,
  Percent,
  CheckCircle2,
  Clock,
  ExternalLink,
  PackageSearch,
} from 'lucide-react';
import {
  formatMoneyByCurrency,
  getTipoFiscalMeta,
  numeroALetrasCotizacion,
  parseEsquemaPagos,
} from '@/lib/crm/cotizacionUtils';
import {
  actualizarEstatusCotizacion,
  eliminarCotizacion,
} from '../actions';
import {
  CotizacionFormModal,
  type CatalogLineaOption,
  type ClienteOption,
  type OportunidadOption,
} from '@/components/crm/CotizacionFormModal';
import { GanarCotizacionModal } from '@/components/crm/GanarCotizacionModal';

interface CotizacionDetalleClientProps {
  cotizacion: any;
  clientes: ClienteOption[];
  oportunidades: OportunidadOption[];
  catalog: CatalogLineaOption[];
  proyectos: Array<{ id: string; codigo: string | null; nombre: string; cliente_id: string | null }>;
}

export function CotizacionDetalleClient({
  cotizacion,
  clientes,
  oportunidades,
  catalog,
  proyectos,
}: CotizacionDetalleClientProps) {
  const router = useRouter();
  const [isEditOpen, setIsEditOpen] = useState(false);
  const [isWinOpen, setIsWinOpen] = useState(false);
  const [busyStatus, setBusyStatus] = useState(false);
  const [toast, setToast] = useState<{ msg: string; type: 'ok' | 'err' } | null>(null);

  const showToast = (msg: string, type: 'ok' | 'err' = 'ok') => {
    setToast({ msg, type });
    setTimeout(() => setToast(null), 4500);
  };

  const moneda = (cotizacion.moneda || 'MXN').toUpperCase() === 'USD' ? 'USD' : 'MXN';
  const fiscalMeta = getTipoFiscalMeta(moneda, cotizacion.incluye_iva, cotizacion.requiere_factura_sat);
  const subtotal = cotizacion.subtotal > 0 ? cotizacion.subtotal : cotizacion.monto;
  const iva = cotizacion.incluye_iva ? cotizacion.iva : 0;
  const total = cotizacion.monto;

  const plan = useMemo(() => parseEsquemaPagos(cotizacion.esquema_pagos), [cotizacion.esquema_pagos]);
  const facturas: any[] = Array.isArray(cotizacion.facturas) ? cotizacion.facturas : [];
  const pendingPlanCount = plan.length > 0 ? plan.filter((p) => !p.factura_id).length : facturas.length === 0 ? 1 : 0;
  const needsActivation = !cotizacion.proyecto_id || pendingPlanCount > 0 || cotizacion.estatus !== 'ACEPTADA';

  const handlePrint = () => {
    const originalTitle = document.title;
    document.title = `${cotizacion.folio} - ${cotizacion.cliente?.empresa || cotizacion.cliente?.nombre || 'Movida TCI'}`;
    setTimeout(() => {
      window.print();
      document.title = originalTitle;
    }, 80);
  };

  const handleStatusChange = async (next: 'BORRADOR' | 'ENVIADA' | 'RECHAZADA') => {
    setBusyStatus(true);
    const res = await actualizarEstatusCotizacion(cotizacion.id, next);
    setBusyStatus(false);
    if (res.success) {
      showToast(`Estatus actualizado a ${next}`);
      router.refresh();
    } else {
      showToast(res.error || 'Error al actualizar estatus', 'err');
    }
  };

  const handleDelete = async () => {
    if (!window.confirm(`¿Eliminar la cotización ${cotizacion.folio}?`)) return;
    const res = await eliminarCotizacion(cotizacion.id);
    if (res.success) {
      router.push('/crm/cotizaciones');
    } else {
      showToast(res.error || 'No se pudo eliminar', 'err');
    }
  };

  const statusBadge = (status: string) => {
    switch (status) {
      case 'ENVIADA':
        return 'bg-blue-100 text-blue-700 border-blue-200';
      case 'ACEPTADA':
        return 'bg-emerald-100 text-emerald-700 border-emerald-200';
      case 'RECHAZADA':
        return 'bg-red-100 text-red-700 border-red-200';
      default:
        return 'bg-slate-100 text-slate-600 border-slate-200';
    }
  };

  const facturaBadge = (f: any) => {
    if (f.estatus === 'PAGADA') return 'bg-emerald-100 text-emerald-700';
    if (f.estatus === 'PAGADA_PARCIALMENTE') return 'bg-blue-100 text-blue-700';
    if (f.estatus === 'VENCIDA') return 'bg-red-100 text-red-700';
    return 'bg-amber-100 text-amber-800';
  };

  const facturaTipoLabel = (f: any) => {
    if (f.es_usa) return 'USD · Exportación';
    if (f.requiere_cfdi) return f.uuid_sat ? 'CFDI 4.0 Timbrada' : 'CFDI 4.0 Borrador';
    if (f.es_mx) return 'MX Sin Sello';
    return 'Prefactura';
  };

  return (
    <div className="space-y-6 print:space-y-0">
      <style
        dangerouslySetInnerHTML={{
          __html: `
          @media print {
            @page { size: letter portrait; margin: 10mm; }
            html, body {
              margin: 0 !important;
              padding: 0 !important;
              height: auto !important;
              min-height: 0 !important;
              background: #ffffff !important;
            }
            * { -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; color-adjust: exact !important; }
          }
        `,
        }}
      />

      {toast && (
        <div
          className={`fixed bottom-6 right-6 z-50 px-5 py-3 rounded-2xl shadow-2xl text-sm font-semibold text-white flex items-center gap-2 print:hidden ${
            toast.type === 'err' ? 'bg-red-600' : 'bg-emerald-700'
          }`}
        >
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          {toast.msg}
        </div>
      )}

      {/* ==================== PANTALLA INTERACTIVA (OCULTA AL IMPRIMIR) ==================== */}
      <div className="space-y-6 print:hidden">
        {/* Top Action Bar */}
        <div className="flex flex-col lg:flex-row justify-between items-start lg:items-center gap-4">
          <div className="flex items-start gap-4">
            <Link
              href="/crm/cotizaciones"
              className="p-2.5 bg-white border border-slate-200 rounded-xl hover:bg-slate-50 transition-colors shadow-sm mt-0.5"
            >
              <ArrowLeft className="w-5 h-5 text-slate-500" />
            </Link>
            <div>
              <div className="flex flex-wrap items-center gap-2.5">
                <h1 className="text-2xl sm:text-3xl font-bold text-primary tracking-tight">
                  {cotizacion.folio}
                </h1>
                <span className={`text-xs font-bold px-3 py-1 rounded-full border ${statusBadge(cotizacion.estatus)}`}>
                  {cotizacion.estatus}
                </span>
                <span className={`text-xs font-bold px-2.5 py-1 rounded-full border inline-flex items-center gap-1 ${fiscalMeta.badgeClass}`}>
                  {fiscalMeta.tipo === 'USA_USD' ? (
                    <Globe className="w-3 h-3" />
                  ) : fiscalMeta.tipo === 'CFDI_SAT' ? (
                    <ShieldCheck className="w-3 h-3" />
                  ) : (
                    <Receipt className="w-3 h-3" />
                  )}
                  {fiscalMeta.badgeLabel}
                </span>
              </div>
              <p className="text-sm font-semibold text-slate-700 mt-1">
                {cotizacion.titulo || 'Propuesta Comercial'} ·{' '}
                <span className="text-slate-500 font-normal">
                  {cotizacion.cliente?.nombre}
                  {cotizacion.cliente?.empresa ? ` (${cotizacion.cliente.empresa})` : ''}
                </span>
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handlePrint}
              className="px-4 py-2 bg-white border border-slate-200 text-slate-700 rounded-xl font-semibold text-sm hover:bg-slate-50 transition-colors shadow-sm flex items-center gap-2"
            >
              <Download className="w-4 h-4" /> PDF Corporativo
            </button>

            <button
              type="button"
              onClick={() => setIsEditOpen(true)}
              className="px-4 py-2 bg-white border border-slate-200 text-slate-700 rounded-xl font-semibold text-sm hover:border-primary/40 hover:text-primary transition-colors shadow-sm flex items-center gap-2"
            >
              <Pencil className="w-4 h-4" /> Editar
            </button>

            {cotizacion.estatus === 'BORRADOR' && (
              <button
                type="button"
                disabled={busyStatus}
                onClick={() => handleStatusChange('ENVIADA')}
                className="px-4 py-2 bg-[#0070c0] text-white rounded-xl font-semibold text-sm hover:bg-[#1e3a8a] transition-colors shadow-sm flex items-center gap-2"
              >
                <Send className="w-4 h-4" /> Marcar Enviada
              </button>
            )}

            {cotizacion.estatus !== 'RECHAZADA' && needsActivation && (
              <button
                type="button"
                onClick={() => setIsWinOpen(true)}
                className="px-4 py-2 bg-emerald-600 text-white rounded-xl font-bold text-sm hover:bg-emerald-700 transition-colors shadow-lg shadow-emerald-600/20 flex items-center gap-2"
              >
                <Trophy className="w-4 h-4" />
                {cotizacion.estatus === 'ACEPTADA'
                  ? 'Activar Proyecto / CXC Faltantes'
                  : 'Ganar → Abrir Proyecto y CXC'}
              </button>
            )}

            {cotizacion.estatus === 'ENVIADA' && (
              <button
                type="button"
                disabled={busyStatus}
                onClick={() => handleStatusChange('RECHAZADA')}
                className="px-3.5 py-2 bg-white border border-red-200 text-red-600 rounded-xl font-semibold text-sm hover:bg-red-50 transition-colors flex items-center gap-1.5"
              >
                <XCircle className="w-4 h-4" /> Rechazada
              </button>
            )}

            {facturas.length === 0 && (
              <button
                type="button"
                onClick={handleDelete}
                className="p-2 text-slate-400 hover:text-red-600 hover:bg-red-50 rounded-xl transition-colors"
                title="Eliminar cotización"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            )}
          </div>
        </div>

        {/* Connected Pipeline Breadcrumb Bar */}
        <div className="bg-white rounded-2xl border border-slate-200/80 p-4 shadow-sm flex flex-wrap items-center gap-3 text-xs">
          <Link
            href={`/crm/clientes/${cotizacion.cliente_id}`}
            className="flex items-center gap-2 px-3 py-1.5 rounded-xl bg-slate-50 border border-slate-200 hover:border-primary/40 transition-colors"
          >
            <span className="w-2 h-2 rounded-full bg-slate-400" />
            <span className="text-slate-500">Cliente:</span>
            <strong className="text-slate-800">{cotizacion.cliente?.nombre}</strong>
          </Link>

          <ArrowRight className="w-4 h-4 text-slate-300" />

          {cotizacion.oportunidad ? (
            <Link
              href="/crm/oportunidades"
              className="flex items-center gap-2 px-3 py-1.5 rounded-xl bg-blue-50/70 border border-blue-200 hover:bg-blue-100/70 transition-colors"
            >
              <Briefcase className="w-3.5 h-3.5 text-[#1e3a8a]" />
              <span className="text-slate-600">Oportunidad:</span>
              <strong className="text-[#1e3a8a]">{cotizacion.oportunidad.titulo}</strong>
              <span className="px-1.5 py-0.5 rounded bg-white text-[10px] font-bold text-[#1e3a8a]">
                {cotizacion.oportunidad.etapa}
              </span>
            </Link>
          ) : (
            <span className="px-3 py-1.5 rounded-xl bg-slate-50 border border-dashed border-slate-300 text-slate-400">
              Sin oportunidad vinculada (se creará al ganar)
            </span>
          )}

          <ArrowRight className="w-4 h-4 text-slate-300" />

          {cotizacion.proyecto ? (
            <Link
              href={`/proyectos/${cotizacion.proyecto.id}`}
              className="flex items-center gap-2 px-3 py-1.5 rounded-xl bg-indigo-50 border border-indigo-200 hover:bg-indigo-100 transition-colors"
            >
              <FolderKanban className="w-3.5 h-3.5 text-indigo-600" />
              <span className="text-indigo-700 font-bold">
                {cotizacion.proyecto.codigo || 'Proyecto'} · {cotizacion.proyecto.nombre}
              </span>
              <ExternalLink className="w-3 h-3 text-indigo-500" />
            </Link>
          ) : (
            <span className="px-3 py-1.5 rounded-xl bg-slate-50 border border-dashed border-slate-300 text-slate-400">
              Proyecto pendiente de cierre ganado
            </span>
          )}

          <ArrowRight className="w-4 h-4 text-slate-300" />

          {facturas.length > 0 ? (
            <Link
              href="/crm/facturacion"
              className="flex items-center gap-2 px-3 py-1.5 rounded-xl bg-emerald-50 border border-emerald-200 hover:bg-emerald-100 transition-colors"
            >
              <Receipt className="w-3.5 h-3.5 text-emerald-600" />
              <strong className="text-emerald-800">{facturas.length} Cuenta(s) por Cobrar</strong>
              <ExternalLink className="w-3 h-3 text-emerald-600" />
            </Link>
          ) : (
            <span className="px-3 py-1.5 rounded-xl bg-slate-50 border border-dashed border-slate-300 text-slate-400">
              CXC programadas ({plan.length || 1} pago{(plan.length || 1) > 1 ? 's' : ''})
            </span>
          )}
        </div>

        {/* Main 2-column layout */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          {/* Left 2 cols: Items + Payment Plan + Generated CXC */}
          <div className="lg:col-span-2 space-y-6">
            {/* Catalog Items Card */}
            <div className="bg-white rounded-2xl border border-slate-200/80 shadow-sm overflow-hidden">
              <div className="px-5 py-4 border-b border-slate-100 flex justify-between items-center bg-slate-50/50">
                <h3 className="font-bold text-slate-800 flex items-center gap-2">
                  <FileText className="w-5 h-5 text-primary" />
                  Conceptos de la Propuesta ({cotizacion.items?.length || 0})
                </h3>
                <button
                  type="button"
                  onClick={() => setIsEditOpen(true)}
                  className="text-xs font-bold text-primary bg-primary/10 hover:bg-primary/15 px-3 py-1.5 rounded-lg flex items-center gap-1 transition-colors"
                >
                  <Pencil className="w-3.5 h-3.5" /> Editar ítems y esquema
                </button>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="bg-slate-50 text-slate-500 text-xs uppercase tracking-wider border-b border-slate-100">
                      <th className="px-5 py-3 font-semibold">Descripción / Catálogo</th>
                      <th className="px-4 py-3 font-semibold text-center">Cant.</th>
                      <th className="px-4 py-3 font-semibold text-right">Precio Unit.</th>
                      <th className="px-5 py-3 font-semibold text-right">Importe</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-sm">
                    {cotizacion.items?.length > 0 ? (
                      cotizacion.items.map((item: any) => (
                        <tr key={item.id} className="hover:bg-slate-50/60 transition-colors">
                          <td className="px-5 py-4">
                            <p className="font-bold text-slate-800">{item.descripcion}</p>
                            {item.detalle && (
                              <p className="text-xs text-slate-500 mt-1 whitespace-pre-wrap">{item.detalle}</p>
                            )}
                            <div className="flex flex-wrap items-center gap-1.5 mt-1.5">
                              {item.producto?.linea_producto?.nombre && (
                                <span className="inline-flex items-center gap-1 text-[10px] font-semibold px-2 py-0.5 rounded bg-slate-100 text-slate-600">
                                  <Tag className="w-2.5 h-2.5" />
                                  {item.producto.linea_producto.nombre}
                                </span>
                              )}
                              {cotizacion.requiere_factura_sat && item.clave_prod_serv && (
                                <span className="font-mono text-[10px] px-2 py-0.5 rounded bg-indigo-50 text-indigo-700 border border-indigo-100">
                                  SAT {item.clave_prod_serv} · {item.clave_unidad || 'E48'}
                                </span>
                              )}
                            </div>
                          </td>
                          <td className="px-4 py-4 text-center font-semibold text-slate-700">{item.cantidad}</td>
                          <td className="px-4 py-4 text-right text-slate-600">
                            {formatMoneyByCurrency(item.precio_unitario, moneda)}
                          </td>
                          <td className="px-5 py-4 text-right font-extrabold text-slate-900">
                            {formatMoneyByCurrency(item.monto_total, moneda)}
                          </td>
                        </tr>
                      ))
                    ) : (
                      <tr>
                        <td colSpan={4} className="px-6 py-12 text-center text-slate-500">
                          <PackageSearch className="w-10 h-10 mx-auto text-slate-300 mb-2" />
                          <p className="font-semibold text-slate-700">Sin conceptos cargados</p>
                          <button
                            type="button"
                            onClick={() => setIsEditOpen(true)}
                            className="mt-2 text-xs font-bold text-primary hover:underline"
                          >
                            Agregar productos del catálogo
                          </button>
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>

              {/* Totals footer */}
              <div className="p-5 bg-slate-50 border-t border-slate-100 flex justify-end">
                <div className="w-full sm:w-80 space-y-1.5 text-sm">
                  <div className="flex justify-between text-slate-600">
                    <span>Subtotal</span>
                    <span className="font-semibold text-slate-800">{formatMoneyByCurrency(subtotal, moneda)}</span>
                  </div>
                  <div className="flex justify-between text-slate-600">
                    <span>IVA (16%)</span>
                    <span className="font-semibold text-slate-800">
                      {cotizacion.incluye_iva ? formatMoneyByCurrency(iva, moneda) : 'No aplica ($0.00)'}
                    </span>
                  </div>
                  <div className="flex justify-between items-center pt-2 border-t border-slate-200">
                    <span className="font-bold text-slate-800">Inversión Total</span>
                    <span className="text-2xl font-black text-emerald-600">
                      {formatMoneyByCurrency(total, moneda)}
                    </span>
                  </div>
                </div>
              </div>
            </div>

            {/* Payment Schedule Card */}
            <div className="bg-white rounded-2xl border border-slate-200/80 shadow-sm overflow-hidden">
              <div className="px-5 py-4 border-b border-slate-100 flex justify-between items-center bg-slate-50/50">
                <h3 className="font-bold text-slate-800 flex items-center gap-2">
                  <Percent className="w-5 h-5 text-primary" />
                  Esquema de Pagos y Parcialidades ({plan.length || 1})
                </h3>
                {pendingPlanCount > 0 && cotizacion.estatus !== 'RECHAZADA' && (
                  <button
                    type="button"
                    onClick={() => setIsWinOpen(true)}
                    className="text-xs font-bold text-emerald-700 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 px-3 py-1.5 rounded-lg flex items-center gap-1 transition-colors"
                  >
                    <Receipt className="w-3.5 h-3.5" /> Convertir a CXC
                  </button>
                )}
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs border-collapse">
                  <thead>
                    <tr className="bg-slate-50 text-slate-500 uppercase tracking-wider border-b border-slate-100">
                      <th className="px-5 py-3 font-semibold">#</th>
                      <th className="px-4 py-3 font-semibold">Parcialidad</th>
                      <th className="px-4 py-3 font-semibold text-center">%</th>
                      <th className="px-4 py-3 font-semibold">Fecha Estimada</th>
                      <th className="px-4 py-3 font-semibold text-right">Importe</th>
                      <th className="px-5 py-3 font-semibold text-right">Cuenta por Cobrar</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {(plan.length > 0
                      ? plan
                      : [{ numero: 1, concepto: 'Pago único (100%)', porcentaje: 100, monto: total, fecha_estimada: null, factura_id: null, factura_folio: null }]
                    ).map((row, idx) => {
                      const linkedFactura = facturas.find((f) => f.id === row.factura_id);
                      return (
                        <tr key={idx} className="hover:bg-slate-50/60">
                          <td className="px-5 py-3.5 font-mono font-bold text-slate-400">#{row.numero || idx + 1}</td>
                          <td className="px-4 py-3.5 font-bold text-slate-800">{row.concepto}</td>
                          <td className="px-4 py-3.5 text-center font-bold text-[#1e3a8a]">{row.porcentaje}%</td>
                          <td className="px-4 py-3.5 text-slate-600">{row.fecha_estimada || 'Al activar'}</td>
                          <td className="px-4 py-3.5 text-right font-extrabold text-slate-900">
                            {formatMoneyByCurrency(row.monto, moneda)}
                          </td>
                          <td className="px-5 py-3.5 text-right">
                            {linkedFactura ? (
                              <Link
                                href="/crm/facturacion"
                                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200 hover:bg-emerald-100"
                              >
                                <span className="font-mono">{linkedFactura.folio}</span>
                                <span>· {linkedFactura.estatus}</span>
                              </Link>
                            ) : (
                              <span className="text-[11px] text-slate-400 italic">Pendiente de cierre</span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Generated CXC Live Tracker (if any exist) */}
            {facturas.length > 0 && (
              <div className="bg-white rounded-2xl border border-emerald-200 shadow-sm overflow-hidden">
                <div className="px-5 py-4 bg-emerald-50/70 border-b border-emerald-100 flex items-center justify-between">
                  <h3 className="font-bold text-emerald-900 flex items-center gap-2 text-sm">
                    <Receipt className="w-4 h-4 text-emerald-600" />
                    Cuentas por Cobrar Activas ({facturas.length})
                  </h3>
                  <Link
                    href="/crm/facturacion"
                    className="text-xs font-bold text-emerald-700 hover:underline flex items-center gap-1"
                  >
                    Ir a Facturación <ExternalLink className="w-3.5 h-3.5" />
                  </Link>
                </div>
                <div className="divide-y divide-slate-100">
                  {facturas.map((f) => (
                    <div key={f.id} className="px-5 py-3.5 flex flex-wrap items-center justify-between gap-3 text-xs">
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="font-mono font-bold text-primary">{f.folio}</span>
                          <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-600 text-[10px] font-semibold">
                            {facturaTipoLabel(f)}
                          </span>
                          <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${facturaBadge(f)}`}>
                            {f.estatus}
                          </span>
                        </div>
                        <p className="text-slate-600 mt-0.5">{f.descripcion}</p>
                      </div>
                      <div className="text-right">
                        <p className="font-extrabold text-slate-900">
                          {formatMoneyByCurrency(f.monto_total, f.es_usa ? 'USD' : 'MXN')}
                        </p>
                        <p className="text-[11px] text-slate-500">
                          Pagado: {formatMoneyByCurrency(f.monto_pagado || 0, f.es_usa ? 'USD' : 'MXN')}
                          {f.fecha_vencimiento
                            ? ` · Vence ${new Date(f.fecha_vencimiento).toLocaleDateString('es-MX')}`
                            : ''}
                        </p>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* Right Col: Summary, Links & Notes */}
          <div className="space-y-5">
            <div className="bg-white rounded-2xl border border-slate-200/80 shadow-sm p-5 space-y-3 text-sm">
              <h3 className="font-bold text-slate-800">Detalles Comerciales</h3>
              <div className="space-y-2.5 text-xs">
                <div className="flex justify-between py-2 border-b border-slate-100">
                  <span className="text-slate-500">Cliente</span>
                  <Link href={`/crm/clientes/${cotizacion.cliente_id}`} className="font-bold text-primary hover:underline">
                    {cotizacion.cliente?.nombre}
                  </Link>
                </div>
                <div className="flex justify-between py-2 border-b border-slate-100">
                  <span className="text-slate-500">Empresa</span>
                  <span className="font-semibold text-slate-800">{cotizacion.cliente?.empresa || '—'}</span>
                </div>
                <div className="flex justify-between py-2 border-b border-slate-100">
                  <span className="text-slate-500">Moneda</span>
                  <span className="font-bold text-slate-800">{moneda}</span>
                </div>
                <div className="flex justify-between py-2 border-b border-slate-100">
                  <span className="text-slate-500">Facturación</span>
                  <span className="font-semibold text-slate-800 text-right">{fiscalMeta.badgeLabel}</span>
                </div>
                <div className="flex justify-between py-2 border-b border-slate-100">
                  <span className="text-slate-500">Fecha Emisión</span>
                  <span className="font-semibold text-slate-800">
                    {new Date(cotizacion.createdAt).toLocaleDateString('es-MX')}
                  </span>
                </div>
                <div className="flex justify-between py-2">
                  <span className="text-slate-500 flex items-center gap-1">
                    <Calendar className="w-3.5 h-3.5" /> Vigencia hasta
                  </span>
                  <span className="font-semibold text-slate-800">
                    {cotizacion.fecha_vencimiento
                      ? new Date(cotizacion.fecha_vencimiento).toLocaleDateString('es-MX')
                      : `${cotizacion.vigencia_dias || 15} días`}
                  </span>
                </div>
              </div>
            </div>

            {cotizacion.proyecto && (
              <div className="bg-gradient-to-br from-indigo-50 to-blue-50/70 border border-indigo-200 rounded-2xl p-5 space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold uppercase tracking-wider text-indigo-700 flex items-center gap-1.5">
                    <FolderKanban className="w-4 h-4" /> Proyecto Vinculado
                  </span>
                  <span className="text-[10px] font-mono font-bold px-2 py-0.5 rounded bg-white text-indigo-700 border border-indigo-200">
                    {cotizacion.proyecto.codigo}
                  </span>
                </div>
                <p className="font-bold text-slate-900 text-sm">{cotizacion.proyecto.nombre}</p>
                <p className="text-xs text-slate-600 flex items-center gap-1.5">
                  <Clock className="w-3.5 h-3.5 text-indigo-500" />
                  Estado: <strong>{cotizacion.proyecto.estado}</strong>
                </p>
                <Link
                  href={`/proyectos/${cotizacion.proyecto.id}`}
                  className="mt-2 inline-flex items-center gap-1.5 text-xs font-bold text-white bg-indigo-600 hover:bg-indigo-700 px-3.5 py-2 rounded-xl transition-colors"
                >
                  Abrir Tablero del Proyecto <ExternalLink className="w-3.5 h-3.5" />
                </Link>
              </div>
            )}

            {cotizacion.notas && (
              <div className="bg-white rounded-2xl border border-slate-200/80 shadow-sm p-5">
                <h3 className="font-bold text-slate-800 text-sm mb-2">Notas y Condiciones</h3>
                <p className="text-xs text-slate-600 leading-relaxed whitespace-pre-wrap">{cotizacion.notas}</p>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* ==================== VERSIÓN IMPRIMIBLE / PDF CORPORATIVO MOVIDA TCI ==================== */}
      <div className="hidden print:block p-0">
        <div className="bg-white text-slate-900 font-sans flex flex-col min-h-[246mm] border border-slate-200 rounded-xl overflow-hidden">
          {/* Franja superior corporativa Movida */}
          <div className="h-2 w-full bg-gradient-to-r from-[#0f2557] via-[#1e3a8a] to-[#2563eb]" />

          <div className="p-6 flex-1 flex flex-col">
            {/* Encabezado: Logo Movida + Emisor + Tarjeta Folio */}
            <div className="flex justify-between items-start gap-6 pb-5 border-b border-slate-200">
              <div className="flex items-start gap-4">
                <img
                  src="/logo.png"
                  className="h-20 w-auto object-contain shrink-0"
                  alt="Movida TCI"
                  onError={(e) => {
                    e.currentTarget.style.display = 'none';
                  }}
                />
                <div className="pt-0.5 border-l border-slate-200 pl-4 text-xs text-slate-600 space-y-0.5">
                  <p className="font-bold text-slate-900 text-sm">Movida TCI</p>
                  <p>
                    RFC: <span className="font-mono font-semibold text-slate-700">DES170116QX1</span>
                  </p>
                  <p>Tel: +52 55 1069 4443</p>
                  <p className="text-[#1e3a8a] font-medium">facturacion@movidatci.mx</p>
                  <p className="text-slate-500">www.movidatci.com</p>
                </div>
              </div>

              <div className="min-w-[245px] bg-slate-50 border border-slate-200 rounded-xl overflow-hidden">
                <div className="bg-[#1e3a8a] text-white px-4 py-2 flex items-center justify-between gap-3">
                  <span className="text-xs font-extrabold uppercase tracking-[0.16em]">Cotización</span>
                  <span className="font-mono text-sm font-bold bg-white/15 px-2 py-0.5 rounded-md">
                    {cotizacion.folio}
                  </span>
                </div>
                <div className="px-4 py-2.5 space-y-1.5 text-xs">
                  <div className="flex justify-between gap-4">
                    <span className="text-slate-500 font-medium">Fecha de emisión:</span>
                    <span className="font-semibold text-slate-800">
                      {new Date(cotizacion.createdAt).toLocaleDateString('es-MX', {
                        day: '2-digit',
                        month: '2-digit',
                        year: 'numeric',
                      })}
                    </span>
                  </div>
                  {cotizacion.fecha_vencimiento && (
                    <div className="flex justify-between gap-4">
                      <span className="text-slate-500 font-medium">Vigencia hasta:</span>
                      <span className="font-semibold text-slate-800">
                        {new Date(cotizacion.fecha_vencimiento).toLocaleDateString('es-MX', {
                          day: '2-digit',
                          month: '2-digit',
                          year: 'numeric',
                        })}
                      </span>
                    </div>
                  )}
                  <div className="flex justify-between items-center gap-4 pt-1.5 border-t border-slate-200/80">
                    <span className="text-slate-500 font-medium">Moneda:</span>
                    <span className="font-bold text-[#1e3a8a]">
                      {moneda} · {cotizacion.requiere_factura_sat ? 'CFDI SAT' : moneda === 'USD' ? 'Internacional' : 'Sin Sello'}
                    </span>
                  </div>
                </div>
              </div>
            </div>

            {/* Bloque Preparada Para */}
            <div className="mt-4 bg-slate-50/80 border border-slate-200 rounded-xl p-4 flex justify-between items-start gap-4">
              <div>
                <p className="text-[11px] font-bold uppercase tracking-wider text-[#1e3a8a] mb-1">
                  Propuesta preparada para
                </p>
                <p className="text-base font-extrabold text-slate-900">
                  {cotizacion.cliente?.razon_social || cotizacion.cliente?.empresa || cotizacion.cliente?.nombre}
                </p>
                {cotizacion.cliente?.nombre && (
                  <p className="text-xs text-slate-600 mt-0.5">Atención: {cotizacion.cliente.nombre}</p>
                )}
                {cotizacion.titulo && (
                  <p className="text-xs font-bold text-[#1e3a8a] mt-1">Proyecto: {cotizacion.titulo}</p>
                )}
              </div>
              <div className="text-right text-xs text-slate-600 space-y-0.5">
                {cotizacion.cliente?.rfc_taxid && (
                  <p>
                    RFC / Tax ID: <strong className="font-mono text-slate-800">{cotizacion.cliente.rfc_taxid}</strong>
                  </p>
                )}
                {cotizacion.cliente?.email && <p className="text-[11px] text-slate-500">{cotizacion.cliente.email}</p>}
                {cotizacion.cliente?.telefono && <p className="text-[11px] text-slate-500">{cotizacion.cliente.telefono}</p>}
              </div>
            </div>

            {/* Tabla Ejecutiva de Conceptos */}
            <div className="mt-4 rounded-xl border border-slate-200 overflow-hidden">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-[#1e3a8a] text-white text-[11px] uppercase tracking-wider">
                    <th className="py-2.5 px-3 font-bold w-10 text-center">#</th>
                    <th className="py-2.5 px-3 font-bold w-16 text-center">Cant.</th>
                    <th className="py-2.5 px-4 font-bold">Servicio / Entregable</th>
                    <th className="py-2.5 px-4 font-bold text-right w-28">Precio Unit.</th>
                    <th className="py-2.5 px-4 font-bold text-right w-32">Importe</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 text-xs">
                  {cotizacion.items?.map((item: any, idx: number) => (
                    <tr key={item.id || idx} className={`${idx % 2 === 1 ? 'bg-slate-50/70' : 'bg-white'} align-top`}>
                      <td className="py-2.5 px-3 text-center text-[11px] font-bold text-slate-400">{idx + 1}</td>
                      <td className="py-2.5 px-3 text-center font-bold text-slate-800">{item.cantidad}</td>
                      <td className="py-2.5 px-4">
                        <p className="font-bold text-slate-900 leading-snug">{item.descripcion}</p>
                        {item.detalle && (
                          <p className="text-[11px] text-slate-500 mt-0.5 whitespace-pre-wrap leading-relaxed">
                            {item.detalle}
                          </p>
                        )}
                      </td>
                      <td className="py-2.5 px-4 text-right text-slate-700 font-medium">
                        {formatMoneyByCurrency(item.precio_unitario, moneda)}
                      </td>
                      <td className="py-2.5 px-4 text-right font-extrabold text-slate-900">
                        {formatMoneyByCurrency(item.monto_total, moneda)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Esquema de Pagos en el PDF */}
            {plan.length > 0 && (
              <div className="mt-4 rounded-xl border border-slate-200 overflow-hidden">
                <div className="bg-slate-100 px-4 py-2 border-b border-slate-200 flex items-center justify-between">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-[#1e3a8a]">
                    Esquema de Inversión y Parcialidades
                  </span>
                  <span className="text-[10px] font-semibold text-slate-500">
                    {plan.length} {plan.length === 1 ? 'exhibición' : 'pagos programados'}
                  </span>
                </div>
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-white text-slate-500 text-[10px] uppercase border-b border-slate-200">
                      <th className="py-2 px-3 w-10 text-center">#</th>
                      <th className="py-2 px-3">Concepto / Hito</th>
                      <th className="py-2 px-3 text-center w-16">%</th>
                      <th className="py-2 px-3 w-28">Fecha Est.</th>
                      <th className="py-2 px-4 text-right w-32">Importe</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {plan.map((p, idx) => (
                      <tr key={idx} className={idx % 2 === 1 ? 'bg-slate-50/50' : 'bg-white'}>
                        <td className="py-2 px-3 text-center font-bold text-slate-400">{idx + 1}</td>
                        <td className="py-2 px-3 font-semibold text-slate-800">{p.concepto}</td>
                        <td className="py-2 px-3 text-center font-bold text-[#1e3a8a]">{p.porcentaje}%</td>
                        <td className="py-2 px-3 text-slate-600">{p.fecha_estimada || 'A convenir'}</td>
                        <td className="py-2 px-4 text-right font-bold text-slate-900">
                          {formatMoneyByCurrency(p.monto, moneda)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {/* Bloque inferior: Notas + Importe con Letra | Totales + Firma */}
            <div className="grid grid-cols-12 gap-5 mt-4 items-start">
              <div className="col-span-7 space-y-3">
                {cotizacion.notas && (
                  <div className="rounded-xl bg-slate-50 border border-slate-200 p-3.5">
                    <p className="text-[10px] font-bold uppercase tracking-wider text-[#1e3a8a] mb-1">
                      Alcances y Condiciones Comerciales
                    </p>
                    <p className="text-xs text-slate-600 leading-relaxed whitespace-pre-wrap">{cotizacion.notas}</p>
                  </div>
                )}
                <div className="rounded-xl border border-dashed border-slate-300 bg-white px-3.5 py-2.5">
                  <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Importe con letra</p>
                  <p className="text-xs font-semibold text-slate-700 mt-0.5 uppercase">
                    {numeroALetrasCotizacion(total, moneda)}
                  </p>
                </div>
              </div>

              <div className="col-span-5 space-y-4">
                <div className="rounded-xl border border-slate-200 overflow-hidden bg-slate-50">
                  <div className="px-4 py-2.5 space-y-1.5 text-xs">
                    <div className="flex justify-between text-slate-600">
                      <span>Subtotal</span>
                      <span className="font-semibold text-slate-800">{formatMoneyByCurrency(subtotal, moneda)}</span>
                    </div>
                    <div className="flex justify-between text-slate-600">
                      <span>IVA (16%)</span>
                      <span className="font-semibold text-slate-800">
                        {cotizacion.incluye_iva ? formatMoneyByCurrency(iva, moneda) : 'No aplica'}
                      </span>
                    </div>
                  </div>
                  <div className="bg-[#1e3a8a] text-white px-4 py-3 flex items-center justify-between">
                    <span className="text-xs font-bold uppercase tracking-wider">Total</span>
                    <span className="text-lg font-black">{formatMoneyByCurrency(total, moneda)}</span>
                  </div>
                </div>

                <div className="pt-6 text-center">
                  <div className="border-t border-slate-400 w-4/5 mx-auto pt-1.5">
                    <p className="text-[11px] font-bold text-slate-700">Aceptación de Propuesta</p>
                    <p className="text-[10px] text-slate-400 mt-0.5">Nombre, firma y fecha de aprobación</p>
                  </div>
                </div>
              </div>
            </div>

            <div className="flex-1 min-h-[16px]" />

            {/* Pie de página corporativo */}
            <footer className="mt-5 pt-3 border-t-2 border-[#1e3a8a]/20 flex items-center justify-between gap-4">
              <div className="text-xs text-slate-700">
                <p className="font-bold text-[#1e3a8a]">Movida TCI</p>
                <p className="text-slate-600 mt-0.5">Illinois 27, Colonia Nápoles, Ciudad de México</p>
              </div>
              <div className="text-xs text-slate-500 text-right">
                <p className="font-medium text-slate-700">facturacion@movidatci.mx · +52 55 1069 4443</p>
                <p className="text-[11px] text-slate-400 mt-0.5">Propuesta comercial · www.movidatci.com</p>
              </div>
            </footer>
          </div>

          <div className="h-1.5 w-full bg-gradient-to-r from-slate-200 via-[#1e3a8a] to-slate-200" />
        </div>
      </div>

      {/* Modal Editar Cotización */}
      <CotizacionFormModal
        isOpen={isEditOpen}
        onClose={() => setIsEditOpen(false)}
        clientes={clientes}
        oportunidades={oportunidades}
        catalog={catalog}
        editingCotizacion={cotizacion}
        onSaved={() => {
          showToast('Cotización actualizada y sincronizada con el Pipeline');
          router.refresh();
        }}
      />

      {/* Modal Cierre Ganado */}
      <GanarCotizacionModal
        isOpen={isWinOpen}
        onClose={() => setIsWinOpen(false)}
        cotizacion={cotizacion}
        proyectosExistentes={proyectos}
        onSuccess={(res) => {
          const parts = [];
          if (res.proyecto) parts.push(`Proyecto ${res.proyecto.codigo || res.proyecto.nombre}`);
          if (res.facturasGeneradas && res.facturasGeneradas.length > 0) {
            parts.push(`${res.facturasGeneradas.length} Cuenta(s) por Cobrar`);
          }
          showToast(`¡Cierre Ganado! Activado: ${parts.join(' + ') || 'Oportunidad ganada'}`);
          router.refresh();
        }}
      />
    </div>
  );
}
