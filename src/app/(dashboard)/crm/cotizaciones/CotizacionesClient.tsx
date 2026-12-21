'use client';

import React, { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  Search,
  FileText,
  Send,
  CheckCircle,
  XCircle,
  Plus,
  Trophy,
  FolderKanban,
  Briefcase,
  Receipt,
  ArrowUpRight,
  Globe,
  ShieldCheck,
  Percent,
} from 'lucide-react';
import {
  formatMoneyByCurrency,
  getTipoFiscalMeta,
  parseEsquemaPagos,
} from '@/lib/crm/cotizacionUtils';
import {
  CotizacionFormModal,
  type CatalogLineaOption,
  type ClienteOption,
  type OportunidadOption,
} from '@/components/crm/CotizacionFormModal';
import { GanarCotizacionModal } from '@/components/crm/GanarCotizacionModal';

const statusMap: Record<string, { label: string; color: string; icon: any }> = {
  BORRADOR: { label: 'Borrador', color: 'bg-slate-100 text-slate-600 border-slate-200', icon: FileText },
  ENVIADA: { label: 'Enviada', color: 'bg-blue-50 text-blue-700 border-blue-200', icon: Send },
  ACEPTADA: { label: 'Aceptada / Ganada', color: 'bg-emerald-50 text-emerald-700 border-emerald-200', icon: CheckCircle },
  RECHAZADA: { label: 'Rechazada', color: 'bg-red-50 text-red-700 border-red-200', icon: XCircle },
};

interface CotizacionesClientProps {
  cotizaciones: any[];
  clientes: ClienteOption[];
  oportunidades: OportunidadOption[];
  catalog: CatalogLineaOption[];
  proyectos: Array<{ id: string; codigo: string | null; nombre: string; cliente_id: string | null }>;
  initialOpenNew?: boolean;
  initialOportunidadId?: string;
  initialClienteId?: string;
}

export function CotizacionesClient({
  cotizaciones,
  clientes,
  oportunidades,
  catalog,
  proyectos,
  initialOpenNew,
  initialOportunidadId,
  initialClienteId,
}: CotizacionesClientProps) {
  const router = useRouter();
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('ALL');
  const [currencyFilter, setCurrencyFilter] = useState<'ALL' | 'MXN' | 'USD'>('ALL');
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [winTarget, setWinTarget] = useState<any | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  useEffect(() => {
    if (initialOpenNew) {
      setIsFormOpen(true);
    }
  }, [initialOpenNew]);

  const showToast = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(null), 4500);
  };

  // KPIs
  const kpis = useMemo(() => {
    const activas = cotizaciones.filter((c) => c.estatus === 'BORRADOR' || c.estatus === 'ENVIADA');
    const aceptadas = cotizaciones.filter((c) => c.estatus === 'ACEPTADA');
    const totalMXN = activas
      .filter((c) => (c.moneda || 'MXN') === 'MXN')
      .reduce((s, c) => s + (Number(c.monto) || 0), 0);
    const totalUSD = activas
      .filter((c) => c.moneda === 'USD')
      .reduce((s, c) => s + (Number(c.monto) || 0), 0);
    const ganadasMXN = aceptadas
      .filter((c) => (c.moneda || 'MXN') === 'MXN')
      .reduce((s, c) => s + (Number(c.monto) || 0), 0);
    const ganadasUSD = aceptadas
      .filter((c) => c.moneda === 'USD')
      .reduce((s, c) => s + (Number(c.monto) || 0), 0);
    const cerradas = cotizaciones.filter((c) => c.estatus === 'ACEPTADA' || c.estatus === 'RECHAZADA').length;
    const tasaCierre = cerradas > 0 ? Math.round((aceptadas.length / cerradas) * 100) : 0;

    return {
      totalCount: cotizaciones.length,
      activasCount: activas.length,
      aceptadasCount: aceptadas.length,
      totalMXN,
      totalUSD,
      ganadasMXN,
      ganadasUSD,
      tasaCierre,
    };
  }, [cotizaciones]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return cotizaciones.filter((c) => {
      if (statusFilter !== 'ALL' && c.estatus !== statusFilter) return false;
      if (currencyFilter !== 'ALL' && (c.moneda || 'MXN') !== currencyFilter) return false;
      if (!q) return true;
      return (
        (c.folio || '').toLowerCase().includes(q) ||
        (c.titulo || '').toLowerCase().includes(q) ||
        (c.cliente?.nombre || '').toLowerCase().includes(q) ||
        (c.cliente?.empresa || '').toLowerCase().includes(q) ||
        (c.oportunidad?.titulo || '').toLowerCase().includes(q) ||
        (c.proyecto?.codigo || '').toLowerCase().includes(q)
      );
    });
  }, [cotizaciones, search, statusFilter, currencyFilter]);

  return (
    <>
      {toast && (
        <div className="fixed bottom-6 right-6 z-50 bg-emerald-700 text-white px-5 py-3 rounded-2xl shadow-2xl text-sm font-semibold flex items-center gap-2 animate-in fade-in slide-in-from-bottom-4">
          <CheckCircle className="w-4 h-4 shrink-0" />
          {toast}
        </div>
      )}

      {/* Header */}
      <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4">
        <div>
          <h1 className="text-3xl font-bold text-primary tracking-tight">Cotizaciones</h1>
          <p className="text-text-muted mt-1">
            Propuestas conectadas al Catálogo, Pipeline de Oportunidades, Proyectos y Cuentas por Cobrar.
          </p>
        </div>
        <div className="flex items-center gap-2.5">
          <Link
            href="/crm/oportunidades"
            className="px-4 py-2.5 bg-white border border-slate-200 text-slate-700 hover:border-primary/40 hover:text-primary rounded-xl font-semibold text-sm transition-colors flex items-center gap-2 shadow-sm"
          >
            <Briefcase className="w-4 h-4" />
            Ver Pipeline
          </Link>
          <button
            type="button"
            onClick={() => setIsFormOpen(true)}
            className="bg-primary hover:bg-primary-light text-white px-4 py-2.5 rounded-xl flex items-center gap-2 font-semibold text-sm transition-colors shadow-lg shadow-primary/20"
          >
            <Plus className="w-4 h-4" />
            Nueva Cotización
          </button>
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-gradient-to-br from-[#0f2557] to-[#1e3a8a] text-white rounded-2xl p-5 shadow-md">
          <p className="text-xs font-semibold text-blue-200 uppercase tracking-wider">En Negociación / Activas</p>
          <p className="text-2xl font-black mt-1.5">{formatMoneyByCurrency(kpis.totalMXN, 'MXN')}</p>
          {kpis.totalUSD > 0 ? (
            <p className="text-xs text-emerald-300 font-bold mt-0.5">+ {formatMoneyByCurrency(kpis.totalUSD, 'USD')}</p>
          ) : (
            <p className="text-xs text-blue-200 mt-0.5">{kpis.activasCount} propuesta(s) abiertas</p>
          )}
        </div>

        <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm">
          <p className="text-xs font-semibold text-slate-500 uppercase tracking-wider">Aceptadas / Ganadas</p>
          <p className="text-2xl font-black text-emerald-600 mt-1.5">
            {formatMoneyByCurrency(kpis.ganadasMXN, 'MXN')}
          </p>
          <p className="text-xs text-slate-500 mt-0.5">
            {kpis.ganadasUSD > 0
              ? `+ ${formatMoneyByCurrency(kpis.ganadasUSD, 'USD')} · `
              : ''}
            {kpis.aceptadasCount} cierre(s) ganado(s)
          </p>
        </div>

        <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm">
          <p className="text-xs font-semibold text-slate-500 uppercase tracking-wider">Total Propuestas</p>
          <p className="text-2xl font-black text-slate-800 mt-1.5">{kpis.totalCount}</p>
          <p className="text-xs text-slate-500 mt-0.5">
            MXN Fiscal, MXN Sin Sello y USD Extranjero
          </p>
        </div>

        <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm">
          <p className="text-xs font-semibold text-slate-500 uppercase tracking-wider">Conversión a Proyecto</p>
          <p className="text-2xl font-black text-[#1e3a8a] mt-1.5">{kpis.tasaCierre}%</p>
          <p className="text-xs text-slate-500 mt-0.5">Sobre cotizaciones cerradas</p>
        </div>
      </div>

      {/* Filters & Table */}
      <div className="bg-white rounded-2xl border border-slate-200/80 shadow-sm overflow-hidden">
        <div className="p-4 border-b border-slate-100 flex flex-wrap items-center justify-between gap-3 bg-slate-50/50">
          <div className="flex flex-wrap items-center gap-1.5">
            {[
              { id: 'ALL', label: `Todas (${cotizaciones.length})` },
              { id: 'BORRADOR', label: 'Borrador' },
              { id: 'ENVIADA', label: 'Enviadas' },
              { id: 'ACEPTADA', label: 'Aceptadas' },
              { id: 'RECHAZADA', label: 'Rechazadas' },
            ].map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setStatusFilter(tab.id)}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-colors ${
                  statusFilter === tab.id
                    ? 'bg-primary text-white shadow-sm'
                    : 'bg-white text-slate-600 border border-slate-200 hover:bg-slate-100'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-2 flex-1 sm:flex-initial justify-end">
            <div className="flex rounded-xl border border-slate-200 bg-white overflow-hidden text-xs font-bold">
              {(['ALL', 'MXN', 'USD'] as const).map((cur) => (
                <button
                  key={cur}
                  type="button"
                  onClick={() => setCurrencyFilter(cur)}
                  className={`px-2.5 py-1.5 transition-colors ${
                    currencyFilter === cur ? 'bg-slate-800 text-white' : 'text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  {cur === 'ALL' ? 'Todas' : cur}
                </button>
              ))}
            </div>

            <div className="relative w-full sm:w-64">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Buscar folio, cliente, proyecto..."
                className="w-full pl-9 pr-3 py-1.5 bg-white border border-slate-200 rounded-xl text-xs focus:ring-2 focus:ring-primary/20 focus:border-primary outline-none"
              />
            </div>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-slate-50 text-slate-500 text-xs uppercase tracking-wider border-b border-slate-100">
                <th className="px-5 py-3.5 font-semibold">Folio / Propuesta</th>
                <th className="px-5 py-3.5 font-semibold">Cliente & Oportunidad</th>
                <th className="px-5 py-3.5 font-semibold">Modalidad / Pagos</th>
                <th className="px-5 py-3.5 font-semibold text-right">Inversión Total</th>
                <th className="px-5 py-3.5 font-semibold">Estatus & Conexiones</th>
                <th className="px-5 py-3.5 font-semibold text-right">Acciones</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-sm">
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-6 py-14 text-center text-slate-500">
                    <FileText className="w-12 h-12 mx-auto text-slate-300 mb-3" />
                    <p className="text-base font-bold text-slate-700">No hay cotizaciones con este filtro</p>
                    <p className="text-xs mt-1">
                      Crea una propuesta desde el catálogo con moneda MXN/USD y esquema de pagos.
                    </p>
                  </td>
                </tr>
              ) : (
                filtered.map((cot) => {
                  const st = statusMap[cot.estatus] || statusMap.BORRADOR;
                  const StatusIcon = st.icon;
                  const fiscalMeta = getTipoFiscalMeta(cot.moneda, cot.incluye_iva, cot.requiere_factura_sat);
                  const plan = parseEsquemaPagos(cot.esquema_pagos);
                  const facturasCount = Array.isArray(cot.facturas) ? cot.facturas.length : 0;
                  const canWin =
                    cot.estatus !== 'RECHAZADA' &&
                    (!cot.proyecto_id || facturasCount === 0 || cot.estatus !== 'ACEPTADA');

                  return (
                    <tr
                      key={cot.id}
                      onClick={() => router.push(`/crm/cotizaciones/${cot.id}`)}
                      className="hover:bg-slate-50/70 transition-colors cursor-pointer group"
                    >
                      <td className="px-5 py-4 align-top">
                        <div className="font-mono font-bold text-primary text-sm">{cot.folio}</div>
                        <p className="text-xs font-semibold text-slate-700 mt-0.5 line-clamp-1 max-w-[240px]">
                          {cot.titulo || `${cot.items?.length || 0} concepto(s)`}
                        </p>
                        <p className="text-[11px] text-slate-400 mt-0.5">
                          {new Date(cot.createdAt).toLocaleDateString('es-MX')}
                          {cot.items?.length > 0 ? ` · ${cot.items.length} ítem(s)` : ''}
                        </p>
                      </td>

                      <td className="px-5 py-4 align-top">
                        <p className="font-bold text-slate-800 group-hover:text-primary transition-colors">
                          {cot.cliente?.nombre || 'Sin cliente'}
                        </p>
                        {cot.cliente?.empresa && (
                          <p className="text-xs text-slate-500">{cot.cliente.empresa}</p>
                        )}
                        {cot.oportunidad && (
                          <span className="mt-1.5 inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-slate-100 text-slate-700 border border-slate-200 text-[10px] font-semibold">
                            <Briefcase className="w-2.5 h-2.5 text-primary" />
                            {cot.oportunidad.titulo} ({cot.oportunidad.etapa})
                          </span>
                        )}
                      </td>

                      <td className="px-5 py-4 align-top space-y-1.5">
                        <span
                          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold border ${fiscalMeta.badgeClass}`}
                        >
                          {fiscalMeta.tipo === 'USA_USD' ? (
                            <Globe className="w-2.5 h-2.5" />
                          ) : fiscalMeta.tipo === 'CFDI_SAT' ? (
                            <ShieldCheck className="w-2.5 h-2.5" />
                          ) : (
                            <Receipt className="w-2.5 h-2.5" />
                          )}
                          {fiscalMeta.badgeLabel}
                        </span>
                        <div className="text-[11px] text-slate-500 flex items-center gap-1">
                          <Percent className="w-3 h-3 text-slate-400" />
                          {plan.length > 1
                            ? `${plan.length} parcialidades (${plan[0]?.porcentaje}% anticipo)`
                            : 'Pago único (100%)'}
                        </div>
                      </td>

                      <td className="px-5 py-4 align-top text-right">
                        <p className="font-extrabold text-slate-900">
                          {formatMoneyByCurrency(cot.monto, cot.moneda)}
                        </p>
                        {cot.incluye_iva && cot.iva > 0 && (
                          <p className="text-[10px] text-slate-500 mt-0.5">
                            Sub: {formatMoneyByCurrency(cot.subtotal, cot.moneda)} + IVA
                          </p>
                        )}
                      </td>

                      <td className="px-5 py-4 align-top space-y-1.5">
                        <span
                          className={`px-2.5 py-1 rounded-full text-[11px] font-bold border inline-flex items-center gap-1.5 ${st.color}`}
                        >
                          <StatusIcon className="w-3 h-3" />
                          {st.label}
                        </span>

                        <div className="flex flex-wrap gap-1">
                          {cot.proyecto && (
                            <Link
                              href={`/proyectos/${cot.proyecto.id}`}
                              onClick={(e) => e.stopPropagation()}
                              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-indigo-50 text-indigo-700 border border-indigo-200 text-[10px] font-bold hover:bg-indigo-100"
                            >
                              <FolderKanban className="w-2.5 h-2.5" />
                              {cot.proyecto.codigo || 'Proyecto'}
                            </Link>
                          )}
                          {facturasCount > 0 && (
                            <Link
                              href="/crm/facturacion"
                              onClick={(e) => e.stopPropagation()}
                              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-50 text-emerald-700 border border-emerald-200 text-[10px] font-bold hover:bg-emerald-100"
                            >
                              <Receipt className="w-2.5 h-2.5" />
                              {facturasCount} CXC
                            </Link>
                          )}
                        </div>
                      </td>

                      <td className="px-5 py-4 align-top text-right">
                        <div className="flex items-center justify-end gap-1.5">
                          {canWin && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setWinTarget(cot);
                              }}
                              className="px-2.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold flex items-center gap-1 shadow-sm transition-colors"
                              title="Marcar ganada, abrir proyecto y generar Cuentas por Cobrar"
                            >
                              <Trophy className="w-3.5 h-3.5" />
                              Ganar
                            </button>
                          )}
                          <Link
                            href={`/crm/cotizaciones/${cot.id}`}
                            onClick={(e) => e.stopPropagation()}
                            className="p-1.5 rounded-lg border border-slate-200 text-slate-600 hover:text-primary hover:border-primary/40 bg-white transition-colors"
                            title="Abrir detalle y PDF"
                          >
                            <ArrowUpRight className="w-4 h-4" />
                          </Link>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Modal Crear Cotización Completa */}
      <CotizacionFormModal
        isOpen={isFormOpen}
        onClose={() => setIsFormOpen(false)}
        clientes={clientes}
        oportunidades={oportunidades}
        catalog={catalog}
        initialOportunidadId={initialOportunidadId}
        initialClienteId={initialClienteId}
        onSaved={(created) => {
          if (created?.id) {
            router.push(`/crm/cotizaciones/${created.id}`);
          } else {
            router.refresh();
          }
        }}
      />

      {/* Modal Cierre Ganado */}
      <GanarCotizacionModal
        isOpen={Boolean(winTarget)}
        onClose={() => setWinTarget(null)}
        cotizacion={winTarget}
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
    </>
  );
}
