'use client';

import React, { useMemo } from 'react';
import * as XLSX from 'xlsx';
import {
  FileSpreadsheet,
  Printer,
  X,
  CheckCircle2,
  Clock,
  AlertTriangle,
  Building2,
  Calendar,
  FileText,
  TrendingUp,
} from 'lucide-react';

export type StatementPeriod = '3m' | '6m' | '1y' | 'all';
export type StatementStatusFilter = 'all' | 'pendientes' | 'pagadas';

export interface StatementFactura {
  id: string;
  folio: string;
  folio_fiscal?: string | null;
  uuid_sat?: string | null;
  fecha_emision: string | Date;
  fecha_vencimiento?: string | Date | null;
  monto_total: number;
  monto_pagado?: number | null;
  estatus: string;
  descripcion?: string | null;
  notas?: string | null;
  categoria?: string | null;
  mes_servicio?: string | null;
  tipo_servicio?: string | null;
  requiere_cfdi?: boolean;
  estatus_cfdi?: string | null;
  es_usa?: boolean;
  es_mx?: boolean;
  cliente_id: string;
  cliente: {
    id?: string;
    nombre: string;
    empresa?: string | null;
    razon_social?: string | null;
    rfc_taxid?: string | null;
    email?: string | null;
    direccion?: string | null;
    colonia?: string | null;
    ciudad?: string | null;
    codigo_postal?: string | null;
  };
  proyecto?: {
    id?: string;
    codigo?: string | null;
    nombre?: string | null;
  } | null;
  pagos_parciales?: Array<{
    id: string;
    monto: number;
    fecha: string | Date;
    fuente_pago?: string | null;
    metodo_pago?: string | null;
    referencia?: string | null;
  }>;
}

export const STATEMENT_PERIOD_LABELS: Record<StatementPeriod, string> = {
  '3m': 'Últimos 3 meses',
  '6m': 'Últimos 6 meses',
  '1y': 'Último año (12 meses)',
  all: 'Histórico completo',
};

export interface StatementSummaryRow {
  id: string;
  folio: string;
  folioFiscal: string;
  tipoDoc: string;
  clienteNombre: string;
  clienteEmpresa: string;
  concepto: string;
  mesServicio: string;
  proyecto: string;
  fechaEmision: Date;
  fechaEmisionTxt: string;
  fechaVencimiento: Date | null;
  fechaVencimientoTxt: string;
  fechaUltimoPagoTxt: string;
  moneda: 'MXN' | 'USD';
  montoTotal: number;
  montoPagado: number;
  saldoPendiente: number;
  estatusKey: 'PAGADA' | 'VENCIDA' | 'PENDIENTE' | 'PAGADA_PARCIALMENTE';
  estatusLabel: string;
  diasVencido: number;
}

export interface CurrencyTotals {
  moneda: 'MXN' | 'USD';
  count: number;
  pagadasCount: number;
  pendientesCount: number;
  vencidasCount: number;
  facturado: number;
  pagado: number;
  pendiente: number;
  vencido: number;
  porcentajeCobrado: number;
}

function formatDateMx(d?: string | Date | null): string {
  if (!d) return '—';
  const dt = new Date(d);
  if (Number.isNaN(dt.getTime())) return '—';
  return dt.toLocaleDateString('es-MX', { day: '2-digit', month: 'short', year: 'numeric' });
}

function formatMoney(amount: number, currency: 'MXN' | 'USD' = 'MXN'): string {
  return `$${Number(amount || 0).toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })} ${currency}`;
}

function getTipoDocumento(f: StatementFactura): string {
  if (f.es_usa) return 'Factura USA';
  if (f.es_mx) return 'Factura MX';
  if (f.requiere_cfdi && f.estatus_cfdi === 'FACTURADO') return 'CFDI 4.0';
  if (f.requiere_cfdi) return 'CFDI Borrador';
  return 'Prefactura';
}

export function buildStatementData(
  facturas: StatementFactura[],
  clienteId: string,
  period: StatementPeriod,
  statusFilter: StatementStatusFilter
) {
  const now = new Date();
  const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const cutoffDate = (() => {
    if (period === 'all') return null;
    const d = new Date(now);
    if (period === '3m') d.setMonth(d.getMonth() - 3);
    else if (period === '6m') d.setMonth(d.getMonth() - 6);
    else if (period === '1y') d.setFullYear(d.getFullYear() - 1);
    d.setHours(0, 0, 0, 0);
    return d;
  })();

  const rows: StatementSummaryRow[] = [];

  for (const f of facturas) {
    // Excluir canceladas y borradores CFDI sin timbrar del corte de cuenta del cliente
    if (f.estatus === 'CANCELADA') continue;
    if (f.requiere_cfdi && f.estatus_cfdi === 'CANCELADO') continue;
    if (clienteId !== 'ALL' && f.cliente_id !== clienteId) continue;

    const emision = new Date(f.fecha_emision);
    if (cutoffDate && emision < cutoffDate) continue;

    const montoTotal = Number(f.monto_total || 0);
    const montoPagado =
      f.estatus === 'PAGADA'
        ? Math.max(Number(f.monto_pagado || 0), montoTotal)
        : Math.min(montoTotal, Number(f.monto_pagado || 0));
    const saldoPendiente =
      f.estatus === 'PAGADA' ? 0 : Math.max(0, Number((montoTotal - montoPagado).toFixed(2)));

    const venc = f.fecha_vencimiento ? new Date(f.fecha_vencimiento) : null;
    const isOverdue =
      saldoPendiente > 0.05 && Boolean(venc && !Number.isNaN(venc.getTime()) && venc < todayStart);
    const diasVencido =
      isOverdue && venc
        ? Math.max(1, Math.floor((todayStart.getTime() - venc.getTime()) / (1000 * 60 * 60 * 24)))
        : 0;

    let estatusKey: StatementSummaryRow['estatusKey'] = 'PENDIENTE';
    let estatusLabel = 'Por Cobrar';
    if (saldoPendiente <= 0.05 || f.estatus === 'PAGADA') {
      estatusKey = 'PAGADA';
      estatusLabel = 'Pagada';
    } else if (isOverdue) {
      estatusKey = 'VENCIDA';
      estatusLabel = `Vencida (${diasVencido}d)`;
    } else if (montoPagado > 0.05) {
      estatusKey = 'PAGADA_PARCIALMENTE';
      estatusLabel = 'Pago Parcial';
    }

    if (statusFilter === 'pagadas' && estatusKey !== 'PAGADA') continue;
    if (statusFilter === 'pendientes' && estatusKey === 'PAGADA') continue;

    const pagos = Array.isArray(f.pagos_parciales) ? f.pagos_parciales : [];
    const ultimoPago = pagos.length > 0 ? pagos[pagos.length - 1] : null;
    const moneda: 'MXN' | 'USD' = f.es_usa ? 'USD' : 'MXN';

    rows.push({
      id: f.id,
      folio: f.folio,
      folioFiscal: f.uuid_sat ? f.uuid_sat : f.folio_fiscal || '',
      tipoDoc: getTipoDocumento(f),
      clienteNombre: f.cliente?.nombre || 'Cliente',
      clienteEmpresa: f.cliente?.empresa || f.cliente?.razon_social || '',
      concepto: f.descripcion || f.tipo_servicio || f.categoria || 'Servicios profesionales',
      mesServicio: f.mes_servicio || '',
      proyecto: f.proyecto?.codigo || f.proyecto?.nombre || '',
      fechaEmision: emision,
      fechaEmisionTxt: formatDateMx(emision),
      fechaVencimiento: venc,
      fechaVencimientoTxt: venc ? formatDateMx(venc) : '—',
      fechaUltimoPagoTxt: ultimoPago ? formatDateMx(ultimoPago.fecha) : estatusKey === 'PAGADA' ? 'Liquidada' : '—',
      moneda,
      montoTotal,
      montoPagado,
      saldoPendiente,
      estatusKey,
      estatusLabel,
      diasVencido,
    });
  }

  // Ordenar: primero Vencidas / Pendientes (las que requieren pago), luego Pagadas más recientes primero
  const rankStatus = (k: StatementSummaryRow['estatusKey']) =>
    k === 'VENCIDA' ? 0 : k === 'PAGADA_PARCIALMENTE' ? 1 : k === 'PENDIENTE' ? 2 : 3;

  rows.sort((a, b) => {
    const rDiff = rankStatus(a.estatusKey) - rankStatus(b.estatusKey);
    if (rDiff !== 0) return rDiff;
    return b.fechaEmision.getTime() - a.fechaEmision.getTime();
  });

  const buildTotalsForCurrency = (moneda: 'MXN' | 'USD'): CurrencyTotals => {
    const subset = rows.filter((r) => r.moneda === moneda);
    const facturado = Number(subset.reduce((acc, r) => acc + r.montoTotal, 0).toFixed(2));
    const pagado = Number(subset.reduce((acc, r) => acc + r.montoPagado, 0).toFixed(2));
    const pendiente = Number(subset.reduce((acc, r) => acc + r.saldoPendiente, 0).toFixed(2));
    const vencido = Number(
      subset.filter((r) => r.estatusKey === 'VENCIDA').reduce((acc, r) => acc + r.saldoPendiente, 0).toFixed(2)
    );
    const porcentajeCobrado = facturado > 0 ? Math.min(100, Math.round((pagado / facturado) * 100)) : 0;
    return {
      moneda,
      count: subset.length,
      pagadasCount: subset.filter((r) => r.estatusKey === 'PAGADA').length,
      pendientesCount: subset.filter((r) => r.estatusKey !== 'PAGADA').length,
      vencidasCount: subset.filter((r) => r.estatusKey === 'VENCIDA').length,
      facturado,
      pagado,
      pendiente,
      vencido,
      porcentajeCobrado,
    };
  };

  const mxnTotals = buildTotalsForCurrency('MXN');
  const usdTotals = buildTotalsForCurrency('USD');
  const totalsByCurrency: CurrencyTotals[] = [mxnTotals, usdTotals].filter((t) => t.count > 0);
  const pendientesRows = rows.filter((r) => r.estatusKey !== 'PAGADA');

  return {
    rows,
    pendientesRows,
    totalsByCurrency,
    primaryTotals: totalsByCurrency[0] || mxnTotals,
    generatedAtTxt: formatDateMx(now),
  };
}

export function exportStatementToExcel(params: {
  clienteLabel: string;
  clienteRfc?: string | null;
  period: StatementPeriod;
  statusFilter: StatementStatusFilter;
  data: ReturnType<typeof buildStatementData>;
}) {
  const { clienteLabel, clienteRfc, period, statusFilter, data } = params;
  const wb = XLSX.utils.book_new();
  const statusTitle =
    statusFilter === 'pendientes'
      ? 'Solo Pendientes y Vencidas'
      : statusFilter === 'pagadas'
        ? 'Solo Pagadas'
        : 'Todas (Pagadas y Pendientes)';

  // HOJA 1: RESUMEN EJECUTIVO
  const summaryRows: any[][] = [
    ['MOVIDA TCI — ESTADO DE CUENTA / CORTE DE FACTURACIÓN'],
    ['Cliente:', clienteLabel, '', 'Fecha de corte:', data.generatedAtTxt],
    ['RFC / Tax ID:', clienteRfc || 'N/A', '', 'Periodo:', STATEMENT_PERIOD_LABELS[period]],
    ['Filtro:', statusTitle, '', 'Documentos incluidos:', data.rows.length],
    [],
    ['RESUMEN FINANCIERO POR MONEDA'],
    ['Moneda', 'Facturas', 'Pagadas', 'Pendientes', 'Vencidas', 'Total Facturado', 'Total Pagado', 'Saldo Pendiente', 'Saldo Vencido', '% Cobrado'],
    ...data.totalsByCurrency.map((t) => [
      t.moneda,
      t.count,
      t.pagadasCount,
      t.pendientesCount,
      t.vencidasCount,
      t.facturado,
      t.pagado,
      t.pendiente,
      t.vencido,
      `${t.porcentajeCobrado}%`,
    ]),
    [],
    ['FACTURAS PENDIENTES POR LIQUIDAR (ACCIÓN REQUERIDA)'],
    ['Folio', 'Cliente', 'Concepto', 'Emisión', 'Vencimiento', 'Días Vencido', 'Moneda', 'Total', 'Abonado', 'Saldo Pendiente', 'Estatus'],
    ...(data.pendientesRows.length > 0
      ? data.pendientesRows.map((r) => [
          r.folio,
          r.clienteEmpresa ? `${r.clienteNombre} (${r.clienteEmpresa})` : r.clienteNombre,
          r.concepto,
          r.fechaEmisionTxt,
          r.fechaVencimientoTxt,
          r.diasVencido > 0 ? r.diasVencido : 0,
          r.moneda,
          r.montoTotal,
          r.montoPagado,
          r.saldoPendiente,
          r.estatusLabel,
        ])
      : [['Sin saldos pendientes — Cuenta al corriente en este periodo.']]),
  ];

  const wsSummary = XLSX.utils.aoa_to_sheet(summaryRows);
  wsSummary['!cols'] = [
    { wch: 16 },
    { wch: 28 },
    { wch: 34 },
    { wch: 16 },
    { wch: 16 },
    { wch: 14 },
    { wch: 10 },
    { wch: 16 },
    { wch: 16 },
    { wch: 16 },
    { wch: 16 },
  ];
  XLSX.utils.book_append_sheet(wb, wsSummary, 'Resumen Ejecutivo');

  // HOJA 2: DETALLE COMPLETO
  const detailHeader = [
    'Folio',
    'Tipo',
    'Cliente',
    'Empresa',
    'Concepto',
    'Mes Servicio',
    'Proyecto',
    'Emisión',
    'Vencimiento',
    'Último Pago',
    'Moneda',
    'Monto Total',
    'Pagado',
    'Saldo Pendiente',
    'Estatus',
    'Días Vencido',
    'UUID / Folio Fiscal',
  ];
  const detailBody = data.rows.map((r) => [
    r.folio,
    r.tipoDoc,
    r.clienteNombre,
    r.clienteEmpresa,
    r.concepto,
    r.mesServicio,
    r.proyecto,
    r.fechaEmisionTxt,
    r.fechaVencimientoTxt,
    r.fechaUltimoPagoTxt,
    r.moneda,
    r.montoTotal,
    r.montoPagado,
    r.saldoPendiente,
    r.estatusLabel,
    r.diasVencido,
    r.folioFiscal,
  ]);
  const detailTotals = data.totalsByCurrency.map((t) => [
    `TOTAL ${t.moneda}`,
    `${t.count} docs`,
    '',
    '',
    '',
    '',
    '',
    '',
    '',
    '',
    t.moneda,
    t.facturado,
    t.pagado,
    t.pendiente,
    `${t.porcentajeCobrado}% cobrado`,
    '',
    '',
  ]);

  const wsDetail = XLSX.utils.aoa_to_sheet([detailHeader, ...detailBody, [], ...detailTotals]);
  wsDetail['!cols'] = [
    { wch: 15 },
    { wch: 14 },
    { wch: 24 },
    { wch: 22 },
    { wch: 36 },
    { wch: 15 },
    { wch: 14 },
    { wch: 13 },
    { wch: 13 },
    { wch: 13 },
    { wch: 8 },
    { wch: 14 },
    { wch: 14 },
    { wch: 16 },
    { wch: 16 },
    { wch: 12 },
    { wch: 38 },
  ];
  XLSX.utils.book_append_sheet(wb, wsDetail, 'Detalle Facturas');

  // HOJA 3: SOLO PENDIENTES (si existen)
  if (data.pendientesRows.length > 0) {
    const pendHeader = [
      'Folio',
      'Tipo',
      'Cliente',
      'Concepto',
      'Emisión',
      'Vencimiento',
      'Días Vencido',
      'Moneda',
      'Total Factura',
      'Abonado',
      'Saldo Pendiente',
      'Estatus',
    ];
    const pendBody = data.pendientesRows.map((r) => [
      r.folio,
      r.tipoDoc,
      r.clienteEmpresa ? `${r.clienteNombre} (${r.clienteEmpresa})` : r.clienteNombre,
      r.concepto,
      r.fechaEmisionTxt,
      r.fechaVencimientoTxt,
      r.diasVencido,
      r.moneda,
      r.montoTotal,
      r.montoPagado,
      r.saldoPendiente,
      r.estatusLabel,
    ]);
    const wsPend = XLSX.utils.aoa_to_sheet([pendHeader, ...pendBody]);
    wsPend['!cols'] = [
      { wch: 15 },
      { wch: 13 },
      { wch: 28 },
      { wch: 36 },
      { wch: 13 },
      { wch: 13 },
      { wch: 12 },
      { wch: 8 },
      { wch: 14 },
      { wch: 14 },
      { wch: 16 },
      { wch: 16 },
    ];
    XLSX.utils.book_append_sheet(wb, wsPend, 'Solo Pendientes');
  }

  const safeClient = clienteLabel
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 28);
  const dateStamp = new Date().toISOString().slice(0, 10);
  XLSX.writeFile(wb, `Estado_Cuenta_${safeClient || 'General'}_${period}_${dateStamp}.xlsx`);
}

/**
 * Documento visual del Estado de Cuenta (se usa tanto en la Vista Previa del modal
 * como en la hoja de impresión PDF corporativa Movida TCI).
 */
export function StatementDocumentBody({
  clienteObj,
  clienteLabel,
  period,
  statusFilter,
  data,
}: {
  clienteObj?: StatementFactura['cliente'] | null;
  clienteLabel: string;
  period: StatementPeriod;
  statusFilter: StatementStatusFilter;
  data: ReturnType<typeof buildStatementData>;
}) {
  return (
    <div className="bg-white text-slate-900 font-sans">
      {/* Barra superior corporativa Movida */}
      <div className="h-2 w-full bg-gradient-to-r from-[#00015c] via-[#0070c0] to-[#00a8e8]" />

      <div className="p-6 sm:p-8 space-y-6">
        {/* Encabezado */}
        <div className="flex flex-wrap items-start justify-between gap-4 pb-5 border-b border-slate-200">
          <div className="flex items-center gap-3.5">
            <img
              src="/logo.png"
              alt="Movida TCI"
              className="h-14 w-auto object-contain"
              onError={(e) => {
                e.currentTarget.style.display = 'none';
              }}
            />
            <div>
              <p className="text-[11px] font-extrabold uppercase tracking-widest text-[#0070c0]">
                Movida TCI · Finanzas & Cobranza
              </p>
              <h2 className="text-xl sm:text-2xl font-black text-[#00015c] tracking-tight leading-tight">
                Estado de Cuenta
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Resumen ejecutivo de facturas pagadas y pendientes
              </p>
            </div>
          </div>

          <div className="text-left sm:text-right text-xs space-y-1 bg-slate-50 border border-slate-200/80 rounded-xl px-4 py-2.5">
            <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
              Fecha de Corte
            </div>
            <div className="text-sm font-extrabold text-[#00015c]">{data.generatedAtTxt}</div>
            <div className="text-[11px] font-semibold text-slate-600">
              Periodo: <span className="text-[#0070c0]">{STATEMENT_PERIOD_LABELS[period]}</span>
            </div>
            {statusFilter !== 'all' && (
              <div className="text-[10px] font-bold uppercase text-amber-700">
                Filtro: {statusFilter === 'pendientes' ? 'Solo Pendientes' : 'Solo Pagadas'}
              </div>
            )}
          </div>
        </div>

        {/* Tarjeta del Cliente */}
        <div className="rounded-xl bg-slate-50 border border-slate-200/90 px-4 py-3 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-lg bg-[#00015c] text-white flex items-center justify-center shrink-0">
              <Building2 className="w-4 h-4 text-[#58b7ff]" />
            </div>
            <div>
              <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Cliente / Cuenta</p>
              <p className="text-sm font-extrabold text-slate-900">{clienteLabel}</p>
              {clienteObj?.empresa && clienteObj.empresa !== clienteLabel && (
                <p className="text-xs text-slate-500">{clienteObj.empresa}</p>
              )}
            </div>
          </div>
          <div className="text-xs text-slate-600 sm:text-right space-y-0.5">
            {clienteObj?.rfc_taxid && (
              <p>
                RFC: <strong className="font-mono text-slate-800">{clienteObj.rfc_taxid}</strong>
              </p>
            )}
            {clienteObj?.email && <p className="text-[11px] text-slate-500">{clienteObj.email}</p>}
            <p className="text-[11px] text-slate-500 font-semibold">
              {data.rows.length} {data.rows.length === 1 ? 'documento' : 'documentos'} en este corte
            </p>
          </div>
        </div>

        {/* KPIs Ejecutivos por Moneda */}
        {data.totalsByCurrency.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-slate-300 bg-slate-50 p-10 text-center">
            <FileText className="w-10 h-10 text-slate-300 mx-auto mb-2" />
            <p className="text-sm font-bold text-slate-700">No hay facturas en este periodo y filtro</p>
            <p className="text-xs text-slate-500 mt-1">
              Cambia el periodo (3 meses, 6 meses, 1 año, Todo) o selecciona otro cliente.
            </p>
          </div>
        ) : (
          <div className="space-y-4">
            {data.totalsByCurrency.map((tot) => (
              <div key={tot.moneda} className="space-y-2">
                {data.totalsByCurrency.length > 1 && (
                  <p className="text-[11px] font-extrabold uppercase tracking-wider text-[#00015c]">
                    Resumen en {tot.moneda}
                  </p>
                )}
                <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                  <div className="rounded-xl border border-slate-200 bg-white p-3.5">
                    <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                      Total Facturado
                    </p>
                    <p className="text-lg font-black text-[#00015c] mt-1 font-mono">
                      {formatMoney(tot.facturado, tot.moneda)}
                    </p>
                    <p className="text-[11px] text-slate-500 mt-0.5">{tot.count} facturas emitidas</p>
                  </div>

                  <div className="rounded-xl border border-emerald-200 bg-emerald-50/60 p-3.5">
                    <p className="text-[10px] font-bold uppercase tracking-wider text-emerald-700">
                      Total Pagado
                    </p>
                    <p className="text-lg font-black text-emerald-700 mt-1 font-mono">
                      {formatMoney(tot.pagado, tot.moneda)}
                    </p>
                    <p className="text-[11px] text-emerald-700/80 mt-0.5">
                      {tot.pagadasCount} liquidadas ({tot.porcentajeCobrado}%)
                    </p>
                  </div>

                  <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-3.5">
                    <p className="text-[10px] font-bold uppercase tracking-wider text-amber-800">
                      Saldo Pendiente
                    </p>
                    <p className="text-lg font-black text-amber-800 mt-1 font-mono">
                      {formatMoney(tot.pendiente, tot.moneda)}
                    </p>
                    <p className="text-[11px] text-amber-800/80 mt-0.5">
                      {tot.pendientesCount} por liquidar
                    </p>
                  </div>

                  <div
                    className={`rounded-xl border p-3.5 ${
                      tot.vencido > 0
                        ? 'border-rose-200 bg-rose-50/80'
                        : 'border-slate-200 bg-slate-50/60'
                    }`}
                  >
                    <p
                      className={`text-[10px] font-bold uppercase tracking-wider ${
                        tot.vencido > 0 ? 'text-rose-700' : 'text-slate-500'
                      }`}
                    >
                      Saldo Vencido
                    </p>
                    <p
                      className={`text-lg font-black mt-1 font-mono ${
                        tot.vencido > 0 ? 'text-rose-700' : 'text-emerald-700'
                      }`}
                    >
                      {tot.vencido > 0 ? formatMoney(tot.vencido, tot.moneda) : 'Al corriente'}
                    </p>
                    <p
                      className={`text-[11px] mt-0.5 ${
                        tot.vencido > 0 ? 'text-rose-700/80' : 'text-slate-500'
                      }`}
                    >
                      {tot.vencidasCount > 0 ? `${tot.vencidasCount} con vencimiento superado` : 'Sin atrasos'}
                    </p>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}

        {/* Bloque de Lectura Rápida: Qué se debe y cuándo vence */}
        {data.pendientesRows.length > 0 && statusFilter !== 'pagadas' && (
          <div className="rounded-xl border-2 border-amber-300/80 bg-amber-50/60 p-4 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-xs font-black uppercase tracking-wider text-amber-950 flex items-center gap-1.5">
                <Clock className="w-4 h-4 text-amber-600" />
                Pendientes por Pagar ({data.pendientesRows.length}) — Resumen Rápido
              </h3>
            </div>
            <div className="divide-y divide-amber-200/70">
              {data.pendientesRows.map((r) => (
                <div key={r.id} className="py-2 flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div className="min-w-0">
                    <span className="font-mono font-bold text-[#00015c]">{r.folio}</span>
                    {!clienteObj && (
                      <span className="text-slate-600 font-semibold"> · {r.clienteEmpresa || r.clienteNombre}</span>
                    )}
                    <span className="text-slate-700"> — {r.concepto}</span>
                    <div className="text-[11px] text-slate-500">
                      Emitida: {r.fechaEmisionTxt} · Vencimiento:{' '}
                      <strong className={r.diasVencido > 0 ? 'text-rose-700' : 'text-slate-700'}>
                        {r.fechaVencimientoTxt}
                      </strong>
                      {r.diasVencido > 0 && (
                        <span className="ml-1.5 text-rose-700 font-bold">({r.diasVencido} días vencida)</span>
                      )}
                    </div>
                  </div>
                  <div className="text-right font-mono font-extrabold text-amber-950 shrink-0">
                    {formatMoney(r.saldoPendiente, r.moneda)}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Tabla Detallada de Corte */}
        {data.rows.length > 0 && (
          <div className="rounded-xl border border-slate-200 overflow-hidden">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-[#00015c] text-white text-[10px] uppercase tracking-wider">
                  <th className="py-2.5 px-3 font-bold">Folio / Tipo</th>
                  {!clienteObj && <th className="py-2.5 px-3 font-bold">Cliente</th>}
                  <th className="py-2.5 px-3 font-bold">Concepto</th>
                  <th className="py-2.5 px-3 font-bold whitespace-nowrap">Emisión</th>
                  <th className="py-2.5 px-3 font-bold whitespace-nowrap">Venc. / Pago</th>
                  <th className="py-2.5 px-3 font-bold text-right">Total</th>
                  <th className="py-2.5 px-3 font-bold text-right">Pagado</th>
                  <th className="py-2.5 px-3 font-bold text-right">Saldo</th>
                  <th className="py-2.5 px-3 font-bold text-center">Estatus</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {data.rows.map((r, idx) => (
                  <tr
                    key={r.id}
                    className={`${
                      r.estatusKey === 'VENCIDA'
                        ? 'bg-rose-50/50'
                        : idx % 2 === 1
                          ? 'bg-slate-50/60'
                          : 'bg-white'
                    }`}
                  >
                    <td className="py-2.5 px-3 align-top whitespace-nowrap">
                      <div className="font-mono font-bold text-[#00015c]">{r.folio}</div>
                      <div className="text-[10px] text-slate-500 font-medium">{r.tipoDoc}</div>
                    </td>
                    {!clienteObj && (
                      <td className="py-2.5 px-3 align-top">
                        <div className="font-bold text-slate-800">{r.clienteNombre}</div>
                        {r.clienteEmpresa && (
                          <div className="text-[10px] text-slate-500">{r.clienteEmpresa}</div>
                        )}
                      </td>
                    )}
                    <td className="py-2.5 px-3 align-top">
                      <div className="font-semibold text-slate-800 leading-snug">{r.concepto}</div>
                      {(r.mesServicio || r.proyecto) && (
                        <div className="text-[10px] text-slate-500 mt-0.5">
                          {[r.mesServicio, r.proyecto].filter(Boolean).join(' · ')}
                        </div>
                      )}
                    </td>
                    <td className="py-2.5 px-3 align-top whitespace-nowrap text-slate-600">
                      {r.fechaEmisionTxt}
                    </td>
                    <td className="py-2.5 px-3 align-top whitespace-nowrap">
                      {r.estatusKey === 'PAGADA' ? (
                        <span className="text-emerald-700 font-medium">{r.fechaUltimoPagoTxt}</span>
                      ) : (
                        <span className={r.diasVencido > 0 ? 'text-rose-700 font-bold' : 'text-slate-600'}>
                          {r.fechaVencimientoTxt}
                        </span>
                      )}
                    </td>
                    <td className="py-2.5 px-3 align-top text-right font-mono font-semibold text-slate-800 whitespace-nowrap">
                      {formatMoney(r.montoTotal, r.moneda)}
                    </td>
                    <td className="py-2.5 px-3 align-top text-right font-mono font-semibold text-emerald-700 whitespace-nowrap">
                      {formatMoney(r.montoPagado, r.moneda)}
                    </td>
                    <td
                      className={`py-2.5 px-3 align-top text-right font-mono font-extrabold whitespace-nowrap ${
                        r.saldoPendiente > 0 ? 'text-amber-800' : 'text-slate-400'
                      }`}
                    >
                      {formatMoney(r.saldoPendiente, r.moneda)}
                    </td>
                    <td className="py-2.5 px-3 align-top text-center whitespace-nowrap">
                      <span
                        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold ${
                          r.estatusKey === 'PAGADA'
                            ? 'bg-emerald-100 text-emerald-800'
                            : r.estatusKey === 'VENCIDA'
                              ? 'bg-rose-100 text-rose-800'
                              : r.estatusKey === 'PAGADA_PARCIALMENTE'
                                ? 'bg-blue-100 text-blue-800'
                                : 'bg-amber-100 text-amber-800'
                        }`}
                      >
                        {r.estatusKey === 'PAGADA' && <CheckCircle2 className="w-2.5 h-2.5" />}
                        {r.estatusKey === 'VENCIDA' && <AlertTriangle className="w-2.5 h-2.5" />}
                        {r.estatusLabel}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot className="bg-slate-100 border-t-2 border-[#00015c]/20 font-bold">
                {data.totalsByCurrency.map((t) => (
                  <tr key={t.moneda}>
                    <td colSpan={clienteObj ? 4 : 5} className="py-2.5 px-3 text-right text-[11px] uppercase tracking-wider text-[#00015c]">
                      Totales {t.moneda} ({t.count} facturas)
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono text-slate-900 whitespace-nowrap">
                      {formatMoney(t.facturado, t.moneda)}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono text-emerald-700 whitespace-nowrap">
                      {formatMoney(t.pagado, t.moneda)}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono text-amber-900 whitespace-nowrap">
                      {formatMoney(t.pendiente, t.moneda)}
                    </td>
                    <td className="py-2.5 px-3 text-center text-[10px] text-slate-600">
                      {t.porcentajeCobrado}%
                    </td>
                  </tr>
                ))}
              </tfoot>
            </table>
          </div>
        )}

        {/* Pie de página corporativo */}
        <footer className="pt-4 border-t border-slate-200 flex flex-wrap items-center justify-between gap-3 text-[11px] text-slate-500">
          <div>
            <span className="font-extrabold text-[#00015c]">Movida TCI</span> · Illinois 27, Colonia Nápoles, Ciudad de México
          </div>
          <div>
            facturacion@movidatci.mx · +52 55 1069 4443 · Documento informativo de corte
          </div>
        </footer>
      </div>
    </div>
  );
}

/**
 * Modal interactivo de Vista Previa de Estado de Cuenta por Cliente
 * con filtros 3m / 6m / 1 año / Todo y exportación directa a Excel (.xlsx) y PDF.
 */
export function EstadoCuentaPreviewModal({
  isOpen,
  onClose,
  facturas,
  clientes,
  clienteId,
  setClienteId,
  period,
  setPeriod,
  statusFilter,
  setStatusFilter,
  onPrintPdf,
}: {
  isOpen: boolean;
  onClose: () => void;
  facturas: StatementFactura[];
  clientes: Array<{ id: string; nombre: string; empresa?: string | null; razon_social?: string | null; rfc_taxid?: string | null; email?: string | null }>;
  clienteId: string;
  setClienteId: (id: string) => void;
  period: StatementPeriod;
  setPeriod: (p: StatementPeriod) => void;
  statusFilter: StatementStatusFilter;
  setStatusFilter: (s: StatementStatusFilter) => void;
  onPrintPdf: (docTitle: string) => void;
}) {
  const clientesConFacturas = useMemo(() => {
    const counts = new Map<string, number>();
    for (const f of facturas) {
      if (f.estatus === 'CANCELADA') continue;
      counts.set(f.cliente_id, (counts.get(f.cliente_id) || 0) + 1);
    }
    return clientes
      .filter((c) => counts.has(c.id))
      .map((c) => ({ ...c, count: counts.get(c.id) || 0 }))
      .sort((a, b) => (a.empresa || a.nombre).localeCompare(b.empresa || b.nombre));
  }, [facturas, clientes]);

  const selectedClienteObj = useMemo(() => {
    if (clienteId === 'ALL') return null;
    return clientes.find((c) => c.id === clienteId) || null;
  }, [clientes, clienteId]);

  const clienteLabel = selectedClienteObj
    ? selectedClienteObj.razon_social || selectedClienteObj.empresa || selectedClienteObj.nombre
    : 'Todos los Clientes (Corte General)';

  const data = useMemo(
    () => buildStatementData(facturas, clienteId, period, statusFilter),
    [facturas, clienteId, period, statusFilter]
  );

  if (!isOpen) return null;

  const handleExcel = () => {
    exportStatementToExcel({
      clienteLabel,
      clienteRfc: selectedClienteObj?.rfc_taxid,
      period,
      statusFilter,
      data,
    });
  };

  const handlePdf = () => {
    const safeClient = clienteLabel
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-zA-Z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '')
      .slice(0, 28);
    const dateStamp = new Date().toISOString().slice(0, 10);
    onPrintPdf(`Estado_Cuenta_${safeClient || 'General'}_${period}_${dateStamp}`);
  };

  return (
    <div
      className="fixed inset-0 bg-slate-900/65 backdrop-blur-sm z-[85] flex items-center justify-center p-3 sm:p-5 animate-in fade-in print:hidden"
      onClick={onClose}
    >
      <div
        className="bg-slate-100 rounded-2xl shadow-2xl w-full max-w-5xl max-h-[93vh] flex flex-col overflow-hidden border border-slate-200 animate-in zoom-in-95 duration-200"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Barra superior de controles */}
        <div className="px-5 py-4 bg-gradient-to-r from-[#00015c] to-[#0070c0] text-white flex flex-wrap items-center justify-between gap-3 shrink-0">
          <div>
            <h3 className="text-base sm:text-lg font-extrabold flex items-center gap-2">
              <TrendingUp className="w-5 h-5 text-[#58b7ff]" />
              Vista Previa — Estado de Cuenta / Corte de Facturas
            </h3>
            <p className="text-xs text-blue-100 mt-0.5">
              Filtra por cliente y periodo, revisa el resumen ejecutivo y descarga en Excel (.xlsx) o PDF listo para enviar.
            </p>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleExcel}
              disabled={data.rows.length === 0}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-600 text-white text-xs font-bold shadow-sm transition-colors cursor-pointer disabled:opacity-50 whitespace-nowrap"
            >
              <FileSpreadsheet className="w-4 h-4" />
              Descargar Excel (.xlsx)
            </button>
            <button
              type="button"
              onClick={handlePdf}
              disabled={data.rows.length === 0}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white hover:bg-blue-50 text-[#00015c] text-xs font-bold shadow-sm transition-colors cursor-pointer disabled:opacity-50 whitespace-nowrap"
            >
              <Printer className="w-4 h-4 text-[#0070c0]" />
              Descargar PDF
            </button>
            <button
              type="button"
              onClick={onClose}
              className="p-2 rounded-xl hover:bg-white/15 transition-colors cursor-pointer"
              aria-label="Cerrar vista previa"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Barra de Filtros Interactivos */}
        <div className="px-5 py-3.5 bg-white border-b border-slate-200 flex flex-wrap items-center gap-3 shrink-0">
          {/* Selector de Cliente */}
          <div className="flex-1 min-w-[220px]">
            <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-1">
              Cliente
            </label>
            <select
              value={clienteId}
              onChange={(e) => setClienteId(e.target.value)}
              className="w-full px-3 py-1.5 rounded-xl border border-slate-200 bg-slate-50 text-xs font-bold text-slate-800 outline-none focus:border-[#0070c0]"
            >
              <option value="ALL">Todos los clientes ({facturas.filter((f) => f.estatus !== 'CANCELADA').length} facturas)</option>
              {clientesConFacturas.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.empresa ? `${c.nombre} — ${c.empresa}` : c.nombre} ({c.count})
                </option>
              ))}
            </select>
          </div>

          {/* Selector de Periodo */}
          <div>
            <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-1">
              <span className="inline-flex items-center gap-1">
                <Calendar className="w-3 h-3" /> Periodo de Corte
              </span>
            </label>
            <div className="inline-flex bg-slate-100 p-0.5 rounded-xl border border-slate-200">
              {(
                [
                  { id: '3m', label: '3 meses' },
                  { id: '6m', label: '6 meses' },
                  { id: '1y', label: '1 año' },
                  { id: 'all', label: 'Todo' },
                ] as const
              ).map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => setPeriod(p.id)}
                  className={`px-3 py-1 rounded-lg text-xs font-bold transition-all cursor-pointer whitespace-nowrap ${
                    period === p.id
                      ? 'bg-[#00015c] text-white shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {p.label}
                </button>
              ))}
            </div>
          </div>

          {/* Filtro de Estatus */}
          <div>
            <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-1">
              Mostrar
            </label>
            <div className="inline-flex bg-slate-100 p-0.5 rounded-xl border border-slate-200">
              {(
                [
                  { id: 'all', label: 'Todo' },
                  { id: 'pendientes', label: 'Pendientes' },
                  { id: 'pagadas', label: 'Pagadas' },
                ] as const
              ).map((s) => (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => setStatusFilter(s.id)}
                  className={`px-3 py-1 rounded-lg text-xs font-bold transition-all cursor-pointer whitespace-nowrap ${
                    statusFilter === s.id
                      ? 'bg-[#0070c0] text-white shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {s.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Documento en Vista Previa (scroll vertical tipo hoja carta) */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-6">
          <div className="max-w-4xl mx-auto rounded-2xl overflow-hidden shadow-lg border border-slate-200 bg-white">
            <StatementDocumentBody
              clienteObj={selectedClienteObj}
              clienteLabel={clienteLabel}
              period={period}
              statusFilter={statusFilter}
              data={data}
            />
          </div>
        </div>
      </div>
    </div>
  );
}
