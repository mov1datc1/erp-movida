'use client';

import React, { useState, useMemo, useEffect } from "react";
import * as XLSX from "xlsx";
import { Plus, ArrowDownRight, ArrowUpRight, Search, Download, MoreHorizontal, Edit, Trash2, Eye, Sparkles, Landmark, Settings2 } from "lucide-react";
import { MovimientoModal, MovimientoData } from "@/components/contable/MovimientoModal";
import { DetalleMovimientoModal } from "@/components/contable/DetalleMovimientoModal";
import { deleteMovimiento } from "./actions";
import { FlujoCajaView } from "./components/FlujoCajaView";
import { EstadoResultadosView } from "./components/EstadoResultadosView";
import { KpiSemanalesView } from "./components/KpiSemanalesView";
import { SaludFinanciera5PasosView } from "./components/SaludFinanciera5PasosView";
import AgenteGastosWhatsAppView from "./components/AgenteGastosWhatsAppView";
import { AperturaCajaModal } from "./components/AperturaCajaModal";
import {
  calcAperturaBreakdown,
  computeCashWaterfall,
  TIPO_CUENTA_META,
  type SaldosInicialesStore,
  type TipoCuentaCaja,
} from "@/lib/fiscal/saldosInicialesUtils";
import { GastosBuzonStore } from "@/types/gastosAgent";

type Movimiento = {
  id: string;
  fecha: string;
  rawFecha: string;
  descripcion: string;
  monto: number;
  monto_usd: number | null;
  origen: string;
  tipo: 'Ingreso' | 'Egreso';
  categoria: string;
  es_fiscal?: boolean;
  linea_producto_id?: string | null;
  producto_servicio_id?: string | null;
  proyecto_id?: string | null;
  proyecto_nombre?: string | null;
  servicio_cliente_id?: string | null;
  servicio_cliente_nombre?: string | null;
  producto_servicio_nombre?: string | null;
  linea_producto_nombre?: string | null;
};

interface ContableClientProps {
  movimientos: Movimiento[];
  balanceTotal: number;
  ingresosMes: number;
  egresosMes: number;
  rawMovimientos: any[];
  facturasPendientes?: any[];
  facturasCobrar?: any[];
  cuentasPorPagar?: any[];
  proveedores?: any[];
  oportunidadesMes?: any[];
  lineasProducto?: any[];
  proyectos?: any[];
  gastosStore?: GastosBuzonStore;
  saldosInicialesStore?: SaldosInicialesStore;
}

export default function ContableClient({
  movimientos,
  balanceTotal,
  ingresosMes,
  egresosMes,
  rawMovimientos,
  facturasPendientes = [],
  facturasCobrar = [],
  cuentasPorPagar = [],
  proveedores = [],
  oportunidadesMes = [],
  lineasProducto = [],
  proyectos = [],
  gastosStore = { comprobantes: [] },
  saldosInicialesStore = { ejercicios: {} },
}: ContableClientProps) {
  const [activeTab, setActiveTab] = useState<'salud' | 'kpis' | 'resumen' | 'flujo' | 'resultados' | 'gastos-ia'>('salud');

  const [anio, setAnio] = useState(new Date().getFullYear().toString());
  const [mes, setMes] = useState((new Date().getMonth() + 1).toString());
  const [resumenTipoFilter, setResumenTipoFilter] = useState<'Todos' | 'Ingreso' | 'Egreso'>('Todos');
  const [resumenSearch, setResumenSearch] = useState('');
  const [aperturaStore, setAperturaStore] = useState<SaldosInicialesStore>(saldosInicialesStore);
  const [isAperturaModalOpen, setIsAperturaModalOpen] = useState(false);

  useEffect(() => {
    setAperturaStore(saldosInicialesStore);
  }, [saldosInicialesStore]);

  const years = useMemo(() => {
    const currentYear = new Date().getFullYear();
    // Incluir el año entrante (ej. 2027) para configurar y previsualizar el setup anual desde diciembre
    return Array.from({ length: 6 }, (_, i) => (currentYear + 1 - i).toString());
  }, []);

  const activeApertura = aperturaStore.ejercicios[anio] || null;
  const aperturaBreakdown = useMemo(
    () => calcAperturaBreakdown(activeApertura),
    [activeApertura]
  );

  const cashWaterfall = useMemo(
    () =>
      computeCashWaterfall({
        movimientos,
        apertura: activeApertura,
        anio,
        mes,
        historicalBalanceTotal: balanceTotal,
      }),
    [movimientos, activeApertura, anio, mes, balanceTotal]
  );

  const effectiveBalanceTotal = cashWaterfall.cajaAcumuladaEjercicio;

  const { filteredMovimientos, filteredIngresos, filteredEgresos } = useMemo(() => {
    const fechaCorte = activeApertura?.activa ? activeApertura.fecha_corte : null;
    const filtered = movimientos.filter(m => {
      // m.rawFecha format is 'YYYY-MM-DD'
      const [y, mStr] = m.rawFecha.split('-');
      const yearMatch = y === anio;
      if (!yearMatch) return false;
      if (fechaCorte && m.rawFecha < fechaCorte) return false;
      const monthMatch = mes === '' || parseInt(mStr, 10).toString() === mes;
      return monthMatch;
    });

    const fIngresos = filtered.filter(m => m.tipo === 'Ingreso').reduce((acc, curr) => acc + curr.monto, 0);
    const fEgresos = filtered.filter(m => m.tipo === 'Egreso').reduce((acc, curr) => acc + curr.monto, 0);

    return {
      filteredMovimientos: filtered,
      filteredIngresos: fIngresos,
      filteredEgresos: fEgresos
    };
  }, [movimientos, anio, mes, activeApertura]);

  const resumenMovimientos = useMemo(() => {
    const q = resumenSearch.trim().toLowerCase();
    return filteredMovimientos.filter(m => {
      if (resumenTipoFilter !== 'Todos' && m.tipo !== resumenTipoFilter) return false;
      if (!q) return true;
      return [
        m.descripcion,
        m.categoria,
        m.proyecto_nombre,
        m.servicio_cliente_nombre,
        m.producto_servicio_nombre,
        m.linea_producto_nombre,
        m.origen,
        m.fecha,
      ]
        .filter(Boolean)
        .some(v => String(v).toLowerCase().includes(q));
    });
  }, [filteredMovimientos, resumenTipoFilter, resumenSearch]);

  const handleExportResumenExcel = () => {
    const wb = XLSX.utils.book_new();
    const rows: Array<Record<string, string | number>> = resumenMovimientos.map(m => ({
      Fecha: m.rawFecha,
      Tipo: m.tipo,
      Descripción: m.descripcion,
      Categoría: m.categoria || 'Sin categoría',
      'Proyecto / Servicio Cliente': m.servicio_cliente_nombre || m.proyecto_nombre || '',
      'Línea / Servicio': [m.linea_producto_nombre, m.producto_servicio_nombre].filter(Boolean).join(' > '),
      Origen: m.origen || '',
      Fiscal: m.es_fiscal ? 'Sí' : 'No',
      'Monto (MXN)': m.tipo === 'Ingreso' ? Number(m.monto.toFixed(2)) : -Number(m.monto.toFixed(2)),
      'Monto Ref (USD)': m.monto_usd != null ? Number(m.monto_usd.toFixed(2)) : '',
    }));

    const totalIng = resumenMovimientos.filter(m => m.tipo === 'Ingreso').reduce((a, b) => a + b.monto, 0);
    const totalEgr = resumenMovimientos.filter(m => m.tipo === 'Egreso').reduce((a, b) => a + b.monto, 0);
    rows.push({
      Fecha: '',
      Tipo: 'TOTAL NETO',
      Descripción: `Ingresos: ${totalIng.toFixed(2)} | Egresos: ${totalEgr.toFixed(2)}`,
      Categoría: '',
      'Proyecto / Servicio Cliente': '',
      'Línea / Servicio': '',
      Origen: '',
      Fiscal: '',
      'Monto (MXN)': Number((totalIng - totalEgr).toFixed(2)),
      'Monto Ref (USD)': '',
    });

    const ws = XLSX.utils.json_to_sheet(rows);
    ws['!cols'] = [
      { wch: 12 }, { wch: 11 }, { wch: 46 }, { wch: 28 }, { wch: 24 },
      { wch: 26 }, { wch: 18 }, { wch: 8 }, { wch: 16 }, { wch: 15 },
    ];
    XLSX.utils.book_append_sheet(wb, ws, 'Movimientos');
    const periodo = mes ? `${anio}-${mes.padStart(2, '0')}` : anio;
    XLSX.writeFile(wb, `Movimientos_Movida_${periodo}.xlsx`);
  };

  // Modals state
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [modalType, setModalType] = useState<'Ingreso' | 'Egreso' | null>(null);
  const [editingData, setEditingData] = useState<MovimientoData | null>(null);

  const [isDetalleOpen, setIsDetalleOpen] = useState(false);
  const [detalleData, setDetalleData] = useState<MovimientoData | null>(null);

  const [activeMenuId, setActiveMenuId] = useState<string | null>(null);

  const handleOpenModal = (tipo: 'Ingreso' | 'Egreso') => {
    setModalType(tipo);
    setEditingData(null);
    setIsModalOpen(true);
  };

  const handleEdit = (mov: Movimiento) => {
    setActiveMenuId(null);
    setModalType(mov.tipo);
    setEditingData({
      id: mov.id,
      tipo: mov.tipo,
      monto: mov.monto,
      monto_usd: mov.monto_usd,
      fecha: mov.rawFecha,
      categoria: mov.categoria,
      descripcion: mov.descripcion,
      origen: mov.origen,
      es_fiscal: mov.es_fiscal,
      linea_producto_id: mov.linea_producto_id,
      producto_servicio_id: mov.producto_servicio_id,
      proyecto_id: mov.proyecto_id
    });
    setIsModalOpen(true);
  };

  const handleDetail = (mov: Movimiento) => {
    setActiveMenuId(null);
    setDetalleData({
      id: mov.id,
      tipo: mov.tipo,
      monto: mov.monto,
      monto_usd: mov.monto_usd,
      fecha: mov.rawFecha,
      categoria: mov.categoria,
      descripcion: mov.descripcion,
      origen: mov.origen,
      es_fiscal: mov.es_fiscal,
      linea_producto_id: mov.linea_producto_id,
      producto_servicio_id: mov.producto_servicio_id,
      proyecto_id: mov.proyecto_id
    });
    setIsDetalleOpen(true);
  };

  const handleDelete = async (id: string) => {
    setActiveMenuId(null);
    if (window.confirm('¿Estás seguro de que deseas eliminar este movimiento?')) {
      const res = await deleteMovimiento(id);
      if (!res.success) {
        alert('Error al eliminar');
      }
    }
  };

  const formatCurrency = (amount: number) => {
    return new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'MXN' }).format(amount);
  };

  return (
    <div className="space-y-6 animate-in fade-in slide-in-from-bottom-4 duration-500 pb-10">
      <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4 print:hidden">
        <div>
          <h1 className="text-3xl font-bold text-primary tracking-tight">Finanzas y Contabilidad</h1>
          <p className="text-text-muted mt-1">Control de ingresos, egresos y reportes financieros.</p>
        </div>
        <div className="flex flex-wrap gap-2.5">
          <button
            type="button"
            onClick={() => setIsAperturaModalOpen(true)}
            className={`px-4 py-2 rounded-xl flex items-center gap-2 transition-colors font-bold text-sm shadow-sm border ${
              cashWaterfall.hasActiveApertura
                ? 'bg-indigo-50 hover:bg-indigo-100 text-[#00015c] border-indigo-200'
                : 'bg-white hover:bg-slate-50 text-[#00015c] border-slate-200'
            }`}
          >
            <Landmark className="w-4 h-4 text-[#0070c0]" />
            {cashWaterfall.hasActiveApertura
              ? `Apertura ${anio} ✓`
              : `Setup Caja ${Number(anio) < 2027 ? '2027' : anio}`}
          </button>
          <button
            onClick={() => handleOpenModal('Ingreso')}
            className="bg-success hover:bg-emerald-600 text-white px-4 py-2 rounded-xl flex items-center gap-2 transition-colors font-medium shadow-sm"
          >
            <Plus className="w-5 h-5" /> Ingreso
          </button>
          <button
            onClick={() => handleOpenModal('Egreso')}
            className="bg-danger hover:bg-red-600 text-white px-4 py-2 rounded-xl flex items-center gap-2 transition-colors font-medium shadow-sm"
          >
            <Plus className="w-5 h-5" /> Egreso
          </button>
        </div>
      </div>

      {/* Tabs and Filters */}
      <div className="flex flex-col md:flex-row justify-between items-start md:items-end border-b border-slate-200 gap-4 md:gap-0 print:hidden">
        <div className="flex">
          <button
            onClick={() => setActiveTab('salud')}
            className={`px-5 py-3 text-sm font-extrabold border-b-2 transition-colors flex items-center gap-2 ${activeTab === 'salud'
              ? 'border-indigo-600 text-indigo-700 bg-indigo-50/60 rounded-t-xl'
              : 'border-transparent text-slate-600 hover:text-indigo-600 hover:border-slate-300'
              }`}
          >
            <span className="px-2 py-0.5 text-[10px] font-black uppercase tracking-wider bg-gradient-to-r from-purple-600 to-indigo-600 text-white rounded-full">
              Método 5 Pasos
            </span>
            Salud Financiera
          </button>
          <button
            onClick={() => setActiveTab('resumen')}
            className={`px-5 py-3 text-sm font-medium border-b-2 transition-colors ${activeTab === 'resumen' ? 'border-primary text-primary' : 'border-transparent text-slate-500 hover:text-slate-700 hover:border-slate-300'
              }`}
          >
            Resumen
          </button>
          <button
            onClick={() => setActiveTab('flujo')}
            className={`px-5 py-3 text-sm font-medium border-b-2 transition-colors ${activeTab === 'flujo' ? 'border-primary text-primary' : 'border-transparent text-slate-500 hover:text-slate-700 hover:border-slate-300'
              }`}
          >
            Flujo de Dinero
          </button>
          <button
            onClick={() => setActiveTab('resultados')}
            className={`px-5 py-3 text-sm font-medium border-b-2 transition-colors ${activeTab === 'resultados' ? 'border-primary text-primary' : 'border-transparent text-slate-500 hover:text-slate-700 hover:border-slate-300'
              }`}
          >
            Estado de Resultados
          </button>
          <button
            onClick={() => setActiveTab('kpis')}
            className={`px-5 py-3 text-sm font-bold border-b-2 transition-colors ${activeTab === 'kpis' ? 'border-primary text-primary' : 'border-transparent text-slate-500 hover:text-slate-700 hover:border-slate-300'
              }`}
          >
            KPIs Semanales
          </button>
          <button
            onClick={() => setActiveTab('gastos-ia')}
            className={`px-4 py-3 text-sm font-extrabold border-b-2 transition-colors flex items-center gap-2 ${activeTab === 'gastos-ia'
              ? 'border-emerald-600 text-emerald-700 bg-emerald-50/60 rounded-t-xl'
              : 'border-transparent text-slate-600 hover:text-emerald-600 hover:border-slate-300'
              }`}
          >
            <span className="px-2 py-0.5 text-[10px] font-black uppercase tracking-wider bg-gradient-to-r from-emerald-600 to-teal-600 text-white rounded-full flex items-center gap-1 shadow-xs">
              <Sparkles className="w-2.5 h-2.5" /> Buzón WhatsApp
            </span>
            Gastos & Conciliación (A20)
          </button>
        </div>

        {/* Global Filters (solo para pestañas de reportes mensuales; Buzón A20 tiene su propio filtro completo de fechas) */}
        {activeTab !== 'gastos-ia' && (
          <div className="flex gap-3 pb-2 md:pb-3 px-2 md:px-0">
            <select
              value={anio}
              onChange={(e) => setAnio(e.target.value)}
              className="rounded-xl border border-slate-200 px-3 py-1.5 text-sm shadow-sm focus:border-primary focus:ring-2 focus:ring-primary/20 outline-none transition-all font-medium text-slate-700 bg-slate-50"
            >
              {years.map(y => <option key={y} value={y}>{y}</option>)}
            </select>
            <select
              value={mes}
              onChange={(e) => setMes(e.target.value)}
              className="rounded-xl border border-slate-200 px-3 py-1.5 text-sm shadow-sm focus:border-primary focus:ring-2 focus:ring-primary/20 outline-none transition-all font-medium text-slate-700 bg-slate-50"
            >
              <option value="">Todo el año</option>
              <option value="1">Enero</option>
              <option value="2">Febrero</option>
              <option value="3">Marzo</option>
              <option value="4">Abril</option>
              <option value="5">Mayo</option>
              <option value="6">Junio</option>
              <option value="7">Julio</option>
              <option value="8">Agosto</option>
              <option value="9">Septiembre</option>
              <option value="10">Octubre</option>
              <option value="11">Noviembre</option>
              <option value="12">Diciembre</option>
            </select>
          </div>
        )}
      </div>

      {/* Tab Content */}
      {activeTab === 'salud' && (
        <SaludFinanciera5PasosView
          movimientos={filteredMovimientos}
          balanceTotal={effectiveBalanceTotal}
          ingresosMes={filteredIngresos}
          egresosMes={filteredEgresos}
          facturasPendientes={facturasCobrar.length > 0 ? facturasCobrar : facturasPendientes}
          facturasCobrar={facturasCobrar}
          cuentasPorPagar={cuentasPorPagar}
          rawMovimientos={rawMovimientos}
          proyectos={proyectos}
          apertura={activeApertura}
          anio={anio}
          onOpenApertura={() => setIsAperturaModalOpen(true)}
        />
      )}

      {activeTab === 'resumen' && (
        <div className="space-y-6 animate-in fade-in duration-300">
          {!cashWaterfall.hasActiveApertura && Number(anio) >= 2027 && (
            <div className="p-4 rounded-2xl bg-gradient-to-r from-[#00015c]/5 via-sky-50 to-indigo-50 border border-indigo-200 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
              <div className="flex items-start gap-3">
                <span className="p-2 rounded-xl bg-[#00015c] text-white shrink-0">
                  <Landmark className="w-4 h-4" />
                </span>
                <div>
                  <p className="text-sm font-extrabold text-[#00015c]">
                    ¿Arrancamos {anio} con caja real?
                  </p>
                  <p className="text-xs text-slate-600">
                    Registra aquí el saldo inicial real de tu cuenta México Fiscal, caja USA (socio), PayPal y Mercado Pago para que {anio} arranque limpio sin arrastrar desfases de 2026.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsAperturaModalOpen(true)}
                className="px-4 py-2 rounded-xl bg-[#00015c] hover:bg-[#0070c0] text-white text-xs font-bold whitespace-nowrap inline-flex items-center gap-1.5 transition-colors shadow-xs"
              >
                <Settings2 className="w-3.5 h-3.5" />
                Configurar Apertura {anio}
              </button>
            </div>
          )}

          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            <div className="bg-surface p-6 rounded-2xl border border-slate-100 card-shadow">
              <div className="flex items-center justify-between gap-2">
                <p className="text-sm font-medium text-text-muted">
                  {cashWaterfall.hasActiveApertura ? `Balance Real en Caja (${anio})` : 'Balance Total Histórico'}
                </p>
                {cashWaterfall.hasActiveApertura && (
                  <button
                    type="button"
                    onClick={() => setIsAperturaModalOpen(true)}
                    className="text-[11px] font-bold text-[#0070c0] hover:underline"
                  >
                    Editar apertura
                  </button>
                )}
              </div>
              <h3 className="text-3xl font-bold text-text-main mt-2">{formatCurrency(effectiveBalanceTotal)}</h3>
              {cashWaterfall.hasActiveApertura && (
                <div className="mt-3 pt-2.5 border-t border-slate-100 space-y-1.5">
                  <p className="text-[11px] text-slate-500 font-medium">
                    Apertura ({cashWaterfall.fechaCorte}): <strong className="text-slate-700">{formatCurrency(cashWaterfall.aperturaTotalMxn)}</strong> · Flujo {anio}:{' '}
                    <strong className={cashWaterfall.flujoNetoEjercicio >= 0 ? 'text-emerald-700' : 'text-rose-600'}>
                      {cashWaterfall.flujoNetoEjercicio >= 0 ? '+' : ''}
                      {formatCurrency(cashWaterfall.flujoNetoEjercicio)}
                    </strong>
                  </p>
                  <div className="flex flex-wrap gap-1">
                    {(Object.entries(aperturaBreakdown.porTipo) as Array<[TipoCuentaCaja, number]>)
                      .filter(([, v]) => v > 0)
                      .map(([tipo, val]) => (
                        <span
                          key={tipo}
                          className={`px-2 py-0.5 rounded-md border text-[10px] font-bold ${TIPO_CUENTA_META[tipo].badgeClass}`}
                        >
                          {TIPO_CUENTA_META[tipo].shortLabel}: {formatCurrency(val)}
                        </span>
                      ))}
                  </div>
                </div>
              )}
            </div>
            <div className="bg-surface p-6 rounded-2xl border border-slate-100 card-shadow flex gap-4">
              <div className="p-3 bg-success/10 text-success rounded-xl h-fit">
                <ArrowUpRight className="w-6 h-6" />
              </div>
              <div>
                <p className="text-sm font-medium text-text-muted">Ingresos (Período)</p>
                <h3 className="text-2xl font-bold text-text-main mt-1">{formatCurrency(filteredIngresos)}</h3>
              </div>
            </div>
            <div className="bg-surface p-6 rounded-2xl border border-slate-100 card-shadow flex gap-4">
              <div className="p-3 bg-danger/10 text-danger rounded-xl h-fit">
                <ArrowDownRight className="w-6 h-6" />
              </div>
              <div>
                <p className="text-sm font-medium text-text-muted">Egresos (Período)</p>
                <h3 className="text-2xl font-bold text-text-main mt-1">{formatCurrency(filteredEgresos)}</h3>
              </div>
            </div>
          </div>

          <div className="bg-surface rounded-2xl border border-slate-100 card-shadow overflow-visible">
            <div className="p-4 border-b border-slate-100 flex flex-col lg:flex-row justify-between items-start lg:items-center gap-3 bg-slate-50/50 rounded-t-2xl">
              <div className="flex items-center gap-3">
                <h3 className="font-bold text-text-main">Movimientos del Período</h3>
                <span className="text-xs font-semibold px-2.5 py-0.5 rounded-full bg-slate-200/70 text-slate-600">
                  {resumenMovimientos.length} {resumenMovimientos.length === 1 ? 'registro' : 'registros'}
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-2 w-full lg:w-auto">
                <div className="inline-flex rounded-xl bg-white border border-slate-200 p-0.5 shadow-2xs">
                  {(['Todos', 'Ingreso', 'Egreso'] as const).map((t) => (
                    <button
                      key={t}
                      type="button"
                      onClick={() => setResumenTipoFilter(t)}
                      className={`px-3 py-1 rounded-lg text-xs font-bold transition-colors ${resumenTipoFilter === t
                        ? t === 'Ingreso'
                          ? 'bg-emerald-600 text-white'
                          : t === 'Egreso'
                            ? 'bg-rose-600 text-white'
                            : 'bg-slate-800 text-white'
                        : 'text-slate-600 hover:bg-slate-100'
                        }`}
                    >
                      {t === 'Todos' ? 'Todos' : t === 'Ingreso' ? 'Ingresos' : 'Egresos'}
                    </button>
                  ))}
                </div>
                <div className="relative flex-1 sm:flex-initial">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={resumenSearch}
                    onChange={(e) => setResumenSearch(e.target.value)}
                    placeholder="Buscar descripción, categoría..."
                    className="w-full sm:w-56 pl-8 pr-3 py-1.5 text-xs bg-white border border-slate-200 rounded-xl focus:border-primary focus:ring-2 focus:ring-primary/20 outline-none"
                  />
                </div>
                <button
                  type="button"
                  onClick={handleExportResumenExcel}
                  disabled={resumenMovimientos.length === 0}
                  className="bg-emerald-600 hover:bg-emerald-700 disabled:opacity-40 text-white px-3 py-1.5 rounded-xl flex items-center gap-1.5 text-xs font-bold transition-colors shadow-xs"
                >
                  <Download className="w-3.5 h-3.5" /> Exportar Excel
                </button>
              </div>
            </div>
            <div className="overflow-x-visible">
              <table className="w-full text-left border-collapse min-w-[800px]">
                <thead>
                  <tr className="text-xs text-text-muted border-b border-slate-100 uppercase tracking-wider">
                    <th className="py-3 px-6 font-semibold">Fecha</th>
                    <th className="py-3 px-6 font-semibold">Descripción</th>
                    <th className="py-3 px-6 font-semibold">Proyecto / Servicio</th>
                    <th className="py-3 px-6 font-semibold">Categoría</th>
                    <th className="py-3 px-6 font-semibold text-right">Monto</th>
                    <th className="py-3 px-6 font-semibold text-center w-20">Acciones</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-50">
                  {resumenMovimientos.map((mov) => (
                    <tr key={mov.id} className="hover:bg-slate-50/80 transition-colors group">
                      <td className="py-4 px-6 text-sm text-text-muted">{mov.fecha}</td>
                      <td className="py-4 px-6">
                        <p className="text-sm font-semibold text-text-main">{mov.descripcion}</p>
                      </td>
                      <td className="py-4 px-6">
                        {mov.proyecto_nombre && (
                          <div className="text-sm font-medium text-slate-800 mb-0.5">{mov.proyecto_nombre}</div>
                        )}
                        {mov.servicio_cliente_nombre && (
                          <div className="inline-flex items-center px-2 py-0.5 rounded-md bg-teal-50 text-teal-800 border border-teal-200 text-xs font-semibold mb-0.5">
                            {mov.servicio_cliente_nombre}
                          </div>
                        )}
                        {(mov.producto_servicio_nombre || mov.linea_producto_nombre) && (
                          <div className="text-xs text-slate-500">
                            {mov.linea_producto_nombre} {mov.producto_servicio_nombre ? `> ${mov.producto_servicio_nombre}` : ''}
                          </div>
                        )}
                        {!mov.proyecto_nombre && !mov.servicio_cliente_nombre && !mov.producto_servicio_nombre && !mov.linea_producto_nombre && (
                          <span className="text-xs text-slate-400">N/A</span>
                        )}
                      </td>
                      <td className="py-4 px-6">
                        <span className="text-xs font-medium px-2 py-1 bg-slate-100 text-text-muted rounded-lg">
                          {mov.categoria || 'N/A'}
                        </span>
                      </td>
                      <td className="py-4 px-6 text-right">
                        <span className={`text-sm font-bold ${mov.tipo === 'Ingreso' ? 'text-success' : 'text-text-main'}`}>
                          {mov.tipo === 'Ingreso' ? '+' : '-'}{formatCurrency(mov.monto)}
                        </span>
                      </td>
                      <td className="py-4 px-6 text-center relative">
                        <button
                          onClick={() => setActiveMenuId(activeMenuId === mov.id ? null : mov.id)}
                          className="p-1 text-slate-400 hover:text-slate-600 rounded-lg hover:bg-slate-100 transition-colors"
                        >
                          <MoreHorizontal className="w-5 h-5" />
                        </button>

                        {/* Dropdown Menu */}
                        {activeMenuId === mov.id && (
                          <div className="absolute right-8 top-10 w-40 bg-white rounded-xl shadow-xl border border-slate-100 z-10 py-1 overflow-hidden animate-in fade-in slide-in-from-top-2">
                            {/* Backdrop para cerrar el menú si se hace click fuera (simplificado) */}
                            <div className="fixed inset-0 z-[-1]" onClick={() => setActiveMenuId(null)} />

                            <button
                              onClick={() => handleDetail(mov)}
                              className="w-full text-left px-4 py-2 text-sm text-slate-700 hover:bg-slate-50 flex items-center gap-2"
                            >
                              <Eye className="w-4 h-4 text-slate-400" /> Detalle
                            </button>
                            <button
                              onClick={() => handleEdit(mov)}
                              className="w-full text-left px-4 py-2 text-sm text-slate-700 hover:bg-slate-50 flex items-center gap-2"
                            >
                              <Edit className="w-4 h-4 text-slate-400" /> Editar
                            </button>
                            <div className="h-px bg-slate-100 my-1" />
                            <button
                              onClick={() => handleDelete(mov.id)}
                              className="w-full text-left px-4 py-2 text-sm text-danger hover:bg-danger/5 flex items-center gap-2"
                            >
                              <Trash2 className="w-4 h-4 text-danger/70" /> Eliminar
                            </button>
                          </div>
                        )}
                      </td>
                    </tr>
                  ))}
                  {resumenMovimientos.length === 0 && (
                    <tr>
                      <td colSpan={6} className="py-8 text-center text-text-muted">
                        {filteredMovimientos.length === 0
                          ? 'No hay movimientos registrados para este período.'
                          : 'Ningún movimiento coincide con el filtro o búsqueda actual.'}
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {activeTab === 'flujo' && (
        <FlujoCajaView
          movimientos={rawMovimientos}
          anio={anio}
          mes={mes}
          apertura={activeApertura}
          onOpenApertura={() => setIsAperturaModalOpen(true)}
        />
      )}

      {activeTab === 'resultados' && (
        <EstadoResultadosView movimientos={rawMovimientos} anio={anio} mes={mes} />
      )}

      {activeTab === 'kpis' && (
        <KpiSemanalesView
          rawMovimientos={rawMovimientos}
          facturasPendientes={facturasPendientes}
          oportunidadesMes={oportunidadesMes}
        />
      )}

      {activeTab === 'gastos-ia' && (
        <AgenteGastosWhatsAppView
          initialStore={gastosStore}
          cuentasPorPagar={cuentasPorPagar}
          proveedores={proveedores}
          facturasCobrar={facturasCobrar}
          proyectos={proyectos}
        />
      )}

      <MovimientoModal
        isOpen={isModalOpen}
        onClose={() => setIsModalOpen(false)}
        initialType={modalType || undefined}
        initialData={editingData || undefined}
        lineasProducto={lineasProducto}
        proyectos={proyectos}
      />

      <DetalleMovimientoModal
        isOpen={isDetalleOpen}
        onClose={() => setIsDetalleOpen(false)}
        data={detalleData}
      />

      <AperturaCajaModal
        isOpen={isAperturaModalOpen}
        onClose={() => setIsAperturaModalOpen(false)}
        defaultAnio={Number(anio) < 2027 && !aperturaStore.ejercicios['2027']?.activa ? 2027 : Number(anio)}
        store={aperturaStore}
        onSaved={(nextStore, savedAnio) => {
          setAperturaStore(nextStore);
          setAnio(String(savedAnio));
          if (savedAnio > new Date().getFullYear()) {
            setMes('1');
          }
        }}
      />
    </div>
  );
}

