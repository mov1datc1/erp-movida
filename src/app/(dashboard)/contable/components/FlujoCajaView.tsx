'use client';

import React, { useMemo } from 'react';
import * as XLSX from 'xlsx';
import { ArrowUpRight, ArrowDownRight, TrendingUp, FileSpreadsheet } from 'lucide-react';
import { MovimientoFinanciero } from '@prisma/client';

interface FlujoCajaViewProps {
  movimientos: MovimientoFinanciero[];
  anio: string;
  mes: string;
}

function getMxYearMonth(dateInput: Date | string): { year: number; month: number } {
  const iso = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Mexico_City',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date(dateInput));
  const [y, m] = iso.split('-').map(Number);
  return { year: y, month: m };
}

export function FlujoCajaView({ movimientos, anio, mes }: FlujoCajaViewProps) {
  const data = useMemo(() => {
    const targetYear = parseInt(anio, 10);
    const targetMonth = mes ? parseInt(mes, 10) : null;

    const filtrados = movimientos.filter((m) => {
      const { year, month } = getMxYearMonth(m.fecha);
      return year === targetYear && (targetMonth === null || month === targetMonth);
    });

    const prevYear = targetMonth === null ? targetYear - 1 : targetMonth === 1 ? targetYear - 1 : targetYear;
    const prevMonth = targetMonth === null ? null : targetMonth === 1 ? 12 : targetMonth - 1;

    const filtradosAnterior = movimientos.filter((m) => {
      const { year, month } = getMxYearMonth(m.fecha);
      return year === prevYear && (prevMonth === null || month === prevMonth);
    });

    const ingresos = filtrados.filter((m) => m.sentido === 'INGRESO');
    const egresos = filtrados.filter((m) => m.sentido === 'EGRESO');

    const totalIngresos = Number(ingresos.reduce((acc, m) => acc + m.monto, 0).toFixed(2));
    const totalEgresos = Number(egresos.reduce((acc, m) => acc + m.monto, 0).toFixed(2));
    const balance = Number((totalIngresos - totalEgresos).toFixed(2));

    const balanceAnterior = Number(
      filtradosAnterior
        .reduce((acc, m) => (m.sentido === 'INGRESO' ? acc + m.monto : acc - m.monto), 0)
        .toFixed(2)
    );

    const diferencia = Number((balance - balanceAnterior).toFixed(2));

    const breakdownIngresos = ingresos.reduce((acc, m) => {
      const cat = m.categoria_ingreso || 'Ventas y Servicios';
      acc[cat] = (acc[cat] || 0) + m.monto;
      return acc;
    }, {} as Record<string, number>);

    const breakdownEgresos = egresos.reduce((acc, m) => {
      const cat = m.categoria_egreso || 'Gastos Operativos';
      acc[cat] = (acc[cat] || 0) + m.monto;
      return acc;
    }, {} as Record<string, number>);

    return {
      countIngresos: ingresos.length,
      countEgresos: egresos.length,
      totalIngresos,
      totalEgresos,
      balance,
      balanceAnterior,
      diferencia,
      breakdownIngresos: Object.entries(breakdownIngresos)
        .map(([categoria, total]) => ({ categoria, total }))
        .sort((a, b) => b.total - a.total),
      breakdownEgresos: Object.entries(breakdownEgresos)
        .map(([categoria, total]) => ({ categoria, total }))
        .sort((a, b) => b.total - a.total),
    };
  }, [movimientos, anio, mes]);

  const formatCurrency = (amount: number) =>
    new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'MXN' }).format(amount);

  const handleExportExcel = () => {
    const wb = XLSX.utils.book_new();
    const periodoTxt = mes ? `${anio}-${mes.padStart(2, '0')}` : anio;
    const rows: any[][] = [
      ['MOVIDA TCI — FLUJO DE DINERO', `Período: ${periodoTxt}`],
      [],
      ['Métrica', 'Monto MXN'],
      ['Ingresos del Período', data.totalIngresos],
      ['Egresos del Período', data.totalEgresos],
      ['Balance Neto del Período', data.balance],
      ['Balance Período Anterior', data.balanceAnterior],
      ['Variación', data.diferencia],
      [],
      ['DESGLOSE DE INGRESOS', 'Monto MXN'],
      ...data.breakdownIngresos.map((i) => [i.categoria, Number(i.total.toFixed(2))]),
      [],
      ['DESGLOSE DE EGRESOS', 'Monto MXN'],
      ...data.breakdownEgresos.map((e) => [e.categoria, Number(e.total.toFixed(2))]),
    ];
    const ws = XLSX.utils.aoa_to_sheet(rows);
    ws['!cols'] = [{ wch: 36 }, { wch: 18 }];
    XLSX.utils.book_append_sheet(wb, ws, 'Flujo de Dinero');
    XLSX.writeFile(wb, `Flujo_Dinero_Movida_${periodoTxt}.xlsx`);
  };

  return (
    <div className="space-y-6 animate-in fade-in duration-500">
      <div className="flex justify-end print:hidden">
        <button
          type="button"
          onClick={handleExportExcel}
          className="px-3.5 py-2 bg-white hover:bg-emerald-50 border border-slate-200 hover:border-emerald-300 text-slate-700 hover:text-emerald-800 rounded-xl text-xs font-bold transition-colors shadow-sm inline-flex items-center gap-1.5 cursor-pointer"
        >
          <FileSpreadsheet className="w-4 h-4 text-emerald-600" />
          Exportar Flujo (.xlsx)
        </button>
      </div>

      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
        <div className="bg-gradient-to-br from-emerald-500 via-emerald-400 to-emerald-600 p-6 rounded-2xl shadow-lg border border-emerald-300/40">
          <div className="flex justify-between items-start">
            <div>
              <p className="text-emerald-100 font-medium text-sm">Ingresos del período</p>
              <h3 className="text-2xl font-bold text-white mt-1">{formatCurrency(data.totalIngresos)}</h3>
            </div>
            <div className="p-2 bg-white/20 rounded-lg">
              <ArrowUpRight className="w-5 h-5 text-white" />
            </div>
          </div>
          <p className="text-emerald-50/90 text-xs mt-4">{data.countIngresos} entradas registradas (incluye conciliaciones)</p>
        </div>

        <div className="bg-gradient-to-br from-rose-500 via-rose-400 to-rose-600 p-6 rounded-2xl shadow-lg border border-rose-300/40">
          <div className="flex justify-between items-start">
            <div>
              <p className="text-rose-100 font-medium text-sm">Egresos del período</p>
              <h3 className="text-2xl font-bold text-white mt-1">{formatCurrency(data.totalEgresos)}</h3>
            </div>
            <div className="p-2 bg-white/20 rounded-lg">
              <ArrowDownRight className="w-5 h-5 text-white" />
            </div>
          </div>
          <p className="text-rose-50/90 text-xs mt-4">{data.countEgresos} salidas (honorarios, SaaS, comisiones y gastos)</p>
        </div>

        <div className="bg-gradient-to-br from-sky-500 via-sky-400 to-blue-600 p-6 rounded-2xl shadow-lg border border-sky-300/40">
          <div className="flex justify-between items-start">
            <div>
              <p className="text-sky-100 font-medium text-sm">Balance del período</p>
              <h3 className="text-2xl font-bold text-white mt-1">{formatCurrency(data.balance)}</h3>
            </div>
            <div className="p-2 bg-white/20 rounded-lg">
              <TrendingUp className="w-5 h-5 text-white" />
            </div>
          </div>
          <p className="text-sky-50/90 text-xs mt-4">Ingresos − Egresos (flujo neto real)</p>
        </div>

        <div className="bg-gradient-to-br from-indigo-500 via-indigo-400 to-violet-600 p-6 rounded-2xl shadow-lg border border-indigo-300/40">
          <div className="flex justify-between items-start">
            <div>
              <p className="text-indigo-100 font-medium text-sm">Variación anterior</p>
              <h3 className="text-2xl font-bold text-white mt-1">
                {data.diferencia > 0 ? '+' : ''}
                {formatCurrency(data.diferencia)}
              </h3>
            </div>
          </div>
          <p className="text-indigo-50/90 text-xs mt-4">Balance anterior: {formatCurrency(data.balanceAnterior)}</p>
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <div className="bg-white rounded-2xl border border-slate-100 shadow-sm overflow-hidden">
          <div className="p-5 border-b border-slate-50 bg-slate-50/50 flex justify-between items-center">
            <h3 className="font-bold text-slate-800">Detalle de Ingresos</h3>
            <span className="text-xs font-bold text-emerald-700 font-mono">{formatCurrency(data.totalIngresos)}</span>
          </div>
          <div className="p-5">
            {data.breakdownIngresos.length === 0 ? (
              <p className="text-sm text-slate-400 text-center py-4">Sin ingresos registrados en este período</p>
            ) : (
              <div className="space-y-3.5">
                {data.breakdownIngresos.map((item) => {
                  const pct = data.totalIngresos > 0 ? Math.round((item.total / data.totalIngresos) * 100) : 0;
                  return (
                    <div key={item.categoria} className="space-y-1">
                      <div className="flex justify-between items-center text-sm">
                        <span className="font-medium text-slate-700">{item.categoria}</span>
                        <span className="font-bold text-slate-900 font-mono">
                          {formatCurrency(item.total)}{' '}
                          <span className="text-[11px] font-semibold text-slate-400">({pct}%)</span>
                        </span>
                      </div>
                      <div className="h-1.5 bg-slate-100 rounded-full overflow-hidden">
                        <div className="h-full bg-emerald-500 rounded-full" style={{ width: `${pct}%` }} />
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        <div className="bg-white rounded-2xl border border-slate-100 shadow-sm overflow-hidden">
          <div className="p-5 border-b border-slate-50 bg-slate-50/50 flex justify-between items-center">
            <h3 className="font-bold text-slate-800">Detalle de Egresos</h3>
            <span className="text-xs font-bold text-rose-700 font-mono">{formatCurrency(data.totalEgresos)}</span>
          </div>
          <div className="p-5">
            {data.breakdownEgresos.length === 0 ? (
              <p className="text-sm text-slate-400 text-center py-4">Sin egresos registrados en este período</p>
            ) : (
              <div className="space-y-3.5">
                {data.breakdownEgresos.map((item) => {
                  const pct = data.totalEgresos > 0 ? Math.round((item.total / data.totalEgresos) * 100) : 0;
                  return (
                    <div key={item.categoria} className="space-y-1">
                      <div className="flex justify-between items-center text-sm">
                        <span className="font-medium text-slate-700">{item.categoria}</span>
                        <span className="font-bold text-slate-900 font-mono">
                          {formatCurrency(item.total)}{' '}
                          <span className="text-[11px] font-semibold text-slate-400">({pct}%)</span>
                        </span>
                      </div>
                      <div className="h-1.5 bg-slate-100 rounded-full overflow-hidden">
                        <div className="h-full bg-rose-500 rounded-full" style={{ width: `${pct}%` }} />
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
