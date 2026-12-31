'use client';

import React, { useMemo, useState } from 'react';
import * as XLSX from 'xlsx';
import { MovimientoFinanciero, LineaProducto } from '@prisma/client';
import { Download, FileSpreadsheet } from 'lucide-react';

type MovimientoConLinea = MovimientoFinanciero & { linea_producto?: LineaProducto | null };

interface EstadoResultadosViewProps {
  movimientos: MovimientoConLinea[];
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

function normCat(raw?: string | null): string {
  return (raw || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

function classifyIngreso(m: MovimientoConLinea): 'OPERATIVO' | 'OTROS' {
  const c = normCat(m.categoria_ingreso);
  if (
    c.includes('otros ingresos') ||
    c.includes('rendimiento') ||
    c.includes('interes') ||
    c.includes('prestamo') ||
    c.includes('aportacion') ||
    c.includes('reembolso') ||
    c.includes('devolucion')
  ) {
    return 'OTROS';
  }
  if (m.tipo_flujo === 'FINANCIAMIENTO' || m.tipo_flujo === 'INVERSION') {
    return 'OTROS';
  }
  return 'OPERATIVO';
}

function classifyEgreso(m: MovimientoConLinea): 'COGS' | 'OPEX' | 'IMPUESTOS' | 'CAPEX' | 'OTROS' {
  const c = normCat(m.categoria_egreso);
  if (c.includes('impuesto') || c === 'sat' || c.includes('isr') || c.includes('iva')) {
    return 'IMPUESTOS';
  }
  if (c.includes('capex') || c.includes('inversion') || c.includes('activo fijo') || m.tipo_flujo === 'INVERSION') {
    return 'CAPEX';
  }
  if (
    c.includes('costo de venta') ||
    c.includes('compras') ||
    c.includes('subcontratacion') ||
    c.includes('honorarios') ||
    c.includes('desarrollo') ||
    c.includes('consultor') ||
    c.includes('freelance')
  ) {
    return 'COGS';
  }
  if (
    c.includes('nomina') ||
    c.includes('sueldo') ||
    c.includes('servicio') ||
    c.includes('software') ||
    c.includes('suscripcion') ||
    c.includes('saas') ||
    c.includes('cloud') ||
    c.includes('infraestructura') ||
    c.includes('hosting') ||
    c.includes('marketing') ||
    c.includes('pauta') ||
    c.includes('publicidad') ||
    c.includes('operacion') ||
    c.includes('gastos operativos') ||
    c.includes('comisiones bancarias') ||
    c.includes('pasarela') ||
    c.includes('comision') ||
    c.includes('renta') ||
    c.includes('oficina') ||
    c.includes('administracion')
  ) {
    return 'OPEX';
  }
  return 'OTROS';
}

function groupByCat(list: MovimientoConLinea[], field: 'categoria_ingreso' | 'categoria_egreso') {
  const map: Record<string, number> = {};
  for (const m of list) {
    const label = m[field] || 'Sin categoría';
    map[label] = (map[label] || 0) + m.monto;
  }
  return Object.entries(map)
    .map(([categoria, total]) => ({ categoria, total: Number(total.toFixed(2)) }))
    .sort((a, b) => b.total - a.total);
}

export function EstadoResultadosView({ movimientos, anio, mes }: EstadoResultadosViewProps) {
  const [vistaFiscal, setVistaFiscal] = useState(false);

  const data = useMemo(() => {
    const targetYear = parseInt(anio, 10);
    const targetMonth = mes ? parseInt(mes, 10) : null;

    const filtrados = movimientos.filter((m) => {
      const { year, month } = getMxYearMonth(m.fecha);
      const yearMatch = year === targetYear;
      const monthMatch = targetMonth === null || month === targetMonth;
      const fiscalMatch = vistaFiscal ? m.es_fiscal === true : true;
      return yearMatch && monthMatch && fiscalMatch;
    });

    const ingresos = filtrados.filter((m) => m.sentido === 'INGRESO');
    const egresos = filtrados.filter((m) => m.sentido === 'EGRESO');

    const ingresosOperativos = ingresos.filter((m) => classifyIngreso(m) === 'OPERATIVO');
    const otrosIngresos = ingresos.filter((m) => classifyIngreso(m) === 'OTROS');

    const costoDirecto = egresos.filter((m) => classifyEgreso(m) === 'COGS');
    const gastosOperativos = egresos.filter((m) => classifyEgreso(m) === 'OPEX');
    const impuestos = egresos.filter((m) => classifyEgreso(m) === 'IMPUESTOS');
    const capex = egresos.filter((m) => classifyEgreso(m) === 'CAPEX');
    const otrosEgresos = egresos.filter((m) => classifyEgreso(m) === 'OTROS');

    const totalIngresosOperativos = Number(ingresosOperativos.reduce((acc, m) => acc + m.monto, 0).toFixed(2));
    const totalOtrosIngresos = Number(otrosIngresos.reduce((acc, m) => acc + m.monto, 0).toFixed(2));
    const totalCostoDirecto = Number(costoDirecto.reduce((acc, m) => acc + m.monto, 0).toFixed(2));
    const totalGastosOperativos = Number(gastosOperativos.reduce((acc, m) => acc + m.monto, 0).toFixed(2));
    const totalImpuestos = Number(impuestos.reduce((acc, m) => acc + m.monto, 0).toFixed(2));
    const totalCapex = Number(capex.reduce((acc, m) => acc + m.monto, 0).toFixed(2));
    const totalOtrosEgresos = Number(otrosEgresos.reduce((acc, m) => acc + m.monto, 0).toFixed(2));

    const utilidadBruta = Number((totalIngresosOperativos - totalCostoDirecto).toFixed(2));
    const ebitda = Number((utilidadBruta - totalGastosOperativos).toFixed(2));
    const utilidadAntesImpuestos = Number((ebitda + totalOtrosIngresos - totalOtrosEgresos).toFixed(2));
    const utilidadNeta = Number((utilidadAntesImpuestos - totalImpuestos).toFixed(2));

    const totalIngresos = totalIngresosOperativos + totalOtrosIngresos;
    const margenNeto = totalIngresos > 0 ? (utilidadNeta / totalIngresos) * 100 : 0;
    const margenOperativo = totalIngresosOperativos > 0 ? (ebitda / totalIngresosOperativos) * 100 : 0;

    // Margen por Línea de Negocio (si no tiene linea_producto, agrupa por categoría para no ocultarlo)
    const margenPorLinea = ingresosOperativos.reduce((acc, m) => {
      const linea = m.linea_producto?.nombre || m.categoria_ingreso || 'Servicios Generales';
      if (!acc[linea]) acc[linea] = { ingresos: 0, cogs: 0 };
      acc[linea].ingresos += m.monto;
      return acc;
    }, {} as Record<string, { ingresos: number; cogs: number }>);

    costoDirecto.forEach((m) => {
      const linea = m.linea_producto?.nombre || m.categoria_egreso || 'Costo Directo General';
      if (!margenPorLinea[linea]) margenPorLinea[linea] = { ingresos: 0, cogs: 0 };
      margenPorLinea[linea].cogs += m.monto;
    });

    const margenesLineaArray = Object.entries(margenPorLinea)
      .map(([nombre, { ingresos: ing, cogs }]) => ({
        nombre,
        ingresos: ing,
        cogs,
        margenBruto: ing - cogs,
        porcentaje: ing > 0 ? ((ing - cogs) / ing) * 100 : 0,
      }))
      .sort((a, b) => b.ingresos - a.ingresos);

    return {
      totalIngresosOperativos,
      totalCostoDirecto,
      utilidadBruta,
      totalGastosOperativos,
      ebitda,
      totalOtrosIngresos,
      totalOtrosEgresos,
      utilidadAntesImpuestos,
      totalImpuestos,
      totalCapex,
      utilidadNeta,
      margenNeto,
      margenOperativo,
      margenesLineaArray,
      breakdowns: {
        ingresosOperativos: groupByCat(ingresosOperativos, 'categoria_ingreso'),
        costoDirecto: groupByCat(costoDirecto, 'categoria_egreso'),
        gastosOperativos: groupByCat(gastosOperativos, 'categoria_egreso'),
        otrosIngresos: groupByCat(otrosIngresos, 'categoria_ingreso'),
        otrosEgresos: groupByCat(otrosEgresos, 'categoria_egreso'),
      },
    };
  }, [movimientos, anio, mes, vistaFiscal]);

  const formatCurrency = (amount: number) =>
    new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'MXN' }).format(amount);

  const handleExportExcel = () => {
    const wb = XLSX.utils.book_new();
    const periodoTxt = mes ? `${anio}-${mes.padStart(2, '0')}` : anio;
    const rows: any[][] = [
      ['MOVIDA TCI — ESTADO DE RESULTADOS (P&L)', vistaFiscal ? 'Vista Fiscal (SAT)' : 'Vista Global (Dueño)', `Período: ${periodoTxt}`],
      [],
      ['Concepto', 'Monto MXN'],
      ['Ingresos Operativos', data.totalIngresosOperativos],
      ...data.breakdowns.ingresosOperativos.map((b) => [`   · ${b.categoria}`, b.total]),
      ['(-) Costo Directo (COGS)', -data.totalCostoDirecto],
      ...data.breakdowns.costoDirecto.map((b) => [`   · ${b.categoria}`, -b.total]),
      ['= Utilidad Bruta', data.utilidadBruta],
      ['(-) Gastos Operativos (OPEX)', -data.totalGastosOperativos],
      ...data.breakdowns.gastosOperativos.map((b) => [`   · ${b.categoria}`, -b.total]),
      ['= EBITDA (Utilidad Operativa)', data.ebitda],
      ['(+) Otros Ingresos', data.totalOtrosIngresos],
      ['(-) Otros Egresos', -data.totalOtrosEgresos],
      ['= Utilidad Antes de Impuestos', data.utilidadAntesImpuestos],
      ['(-) Impuestos del Período', -data.totalImpuestos],
      ['= UTILIDAD NETA', data.utilidadNeta],
      ['Margen Operativo (EBITDA)', `${data.margenOperativo.toFixed(2)}%`],
      ['Margen Neto', `${data.margenNeto.toFixed(2)}%`],
      ['Flujo de Inversión (CAPEX)', data.totalCapex],
    ];
    const ws = XLSX.utils.aoa_to_sheet(rows);
    ws['!cols'] = [{ wch: 42 }, { wch: 18 }, { wch: 20 }];
    XLSX.utils.book_append_sheet(wb, ws, 'Estado de Resultados');
    XLSX.writeFile(wb, `Estado_Resultados_Movida_${periodoTxt}.xlsx`);
  };

  return (
    <div className="space-y-6 animate-in fade-in duration-500">
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 print:hidden">
        {/* Toggle Vista Fiscal vs Global */}
        <div className="flex items-center gap-3 bg-white p-2 rounded-xl border border-slate-200 shadow-sm">
          <button
            onClick={() => setVistaFiscal(false)}
            className={`px-4 py-1.5 rounded-lg text-sm font-medium transition-colors cursor-pointer ${
              !vistaFiscal ? 'bg-primary text-white shadow-sm' : 'text-slate-500 hover:bg-slate-50'
            }`}
          >
            Vista Global (Dueño)
          </button>
          <button
            onClick={() => setVistaFiscal(true)}
            className={`px-4 py-1.5 rounded-lg text-sm font-medium transition-colors cursor-pointer ${
              vistaFiscal ? 'bg-slate-800 text-white shadow-sm' : 'text-slate-500 hover:bg-slate-50'
            }`}
          >
            Vista Fiscal (SAT)
          </button>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={handleExportExcel}
            className="px-3.5 py-2 bg-white border border-slate-200 hover:border-emerald-300 text-slate-700 hover:text-emerald-800 rounded-xl text-sm font-semibold hover:bg-emerald-50 transition-colors shadow-sm flex items-center gap-2 cursor-pointer"
          >
            <FileSpreadsheet className="w-4 h-4 text-emerald-600" /> Excel (.xlsx)
          </button>
          <button
            type="button"
            onClick={() => window.print()}
            className="px-4 py-2 bg-white border border-slate-200 text-slate-700 rounded-xl text-sm font-medium hover:bg-slate-50 transition-colors shadow-sm flex items-center gap-2 cursor-pointer"
          >
            <Download className="w-4 h-4" /> Descargar PDF (P&L)
          </button>
        </div>
      </div>

      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
        <div className="bg-white p-6 rounded-2xl shadow-sm border border-slate-100">
          <p className="text-slate-500 font-medium text-sm">Ingresos Operativos</p>
          <h3 className="text-2xl font-bold text-slate-800 mt-1">{formatCurrency(data.totalIngresosOperativos)}</h3>
        </div>
        <div className="bg-white p-6 rounded-2xl shadow-sm border border-slate-100">
          <p className="text-slate-500 font-medium text-sm">EBITDA</p>
          <h3 className={`text-2xl font-bold mt-1 ${data.ebitda >= 0 ? 'text-slate-800' : 'text-rose-700'}`}>
            {formatCurrency(data.ebitda)}
          </h3>
        </div>
        <div
          className={`p-6 rounded-2xl shadow-sm border ${
            data.utilidadNeta >= 0 ? 'bg-success/5 border-success/20' : 'bg-danger/5 border-danger/20'
          }`}
        >
          <p className={`font-medium text-sm ${data.utilidadNeta >= 0 ? 'text-success' : 'text-danger'}`}>Utilidad Neta</p>
          <h3 className={`text-2xl font-bold mt-1 ${data.utilidadNeta >= 0 ? 'text-emerald-700' : 'text-red-700'}`}>
            {formatCurrency(data.utilidadNeta)}
          </h3>
        </div>
        <div className="bg-slate-800 p-6 rounded-2xl shadow-sm border border-slate-700">
          <p className="text-slate-300 font-medium text-sm">Margen Neto</p>
          <h3 className={`text-2xl font-bold mt-1 ${data.margenNeto >= 0 ? 'text-white' : 'text-red-400'}`}>
            {data.margenNeto.toFixed(2)}%
          </h3>
          <p className="text-xs text-slate-400 mt-1">Margen Op: {data.margenOperativo.toFixed(2)}%</p>
        </div>
      </div>

      <div className="bg-white rounded-2xl border border-slate-100 shadow-sm overflow-hidden print:shadow-none print:border-none">
        <div className="p-5 border-b border-slate-50 bg-slate-50/50 print:bg-white print:border-b-2 print:border-slate-800">
          <h3 className="font-bold text-slate-800 text-xl">Estado de Resultados Consolidado</h3>
          <p className="text-xs text-slate-500 mt-0.5">
            Incluye automáticamente facturas cobradas, conciliaciones del Buzón WhatsApp, pagos a consultores, suscripciones SaaS y comisiones de pasarela.
          </p>
        </div>
        <div className="p-2">
          {[
            { label: 'Ingresos Operativos', value: data.totalIngresosOperativos, variant: 'header', details: data.breakdowns.ingresosOperativos },
            { label: 'Costo Directo (Honorarios / Desarrollo / COGS)', value: data.totalCostoDirecto, variant: 'negative', details: data.breakdowns.costoDirecto },
            { label: 'Utilidad Bruta', value: data.utilidadBruta, variant: 'subtotal' },
            { label: 'Gastos Operativos (Nómina, SaaS, Cloud, Comisiones)', value: data.totalGastosOperativos, variant: 'negative', details: data.breakdowns.gastosOperativos },
            { label: 'EBITDA (Utilidad Operativa)', value: data.ebitda, variant: 'subtotal' },
            { label: 'Otros Ingresos', value: data.totalOtrosIngresos, variant: 'positive', details: data.breakdowns.otrosIngresos },
            { label: 'Otros Egresos', value: data.totalOtrosEgresos, variant: 'negative', details: data.breakdowns.otrosEgresos },
            { label: 'Utilidad Antes de Impuestos', value: data.utilidadAntesImpuestos, variant: 'subtotal' },
            { label: 'Impuestos del Período', value: data.totalImpuestos, variant: 'negative' },
            { label: 'Utilidad Neta', value: data.utilidadNeta, variant: 'final' },
            { label: 'Flujo de Inversión (CAPEX)', value: data.totalCapex, variant: 'negative' },
          ].map((row, idx) => (
            <div key={idx} className="mx-2 my-1">
              <div
                className={`flex justify-between items-center p-4 rounded-xl transition-colors ${
                  row.variant === 'header'
                    ? 'bg-slate-100 font-semibold text-slate-700'
                    : row.variant === 'subtotal'
                      ? 'bg-slate-50 font-bold text-slate-800'
                      : row.variant === 'final'
                        ? 'bg-primary/10 font-bold text-primary text-lg'
                        : 'text-slate-600 hover:bg-slate-50'
                }`}
              >
                <span className="flex items-center gap-2">
                  {row.variant === 'negative' && <span className="text-danger font-bold">-</span>}
                  {row.variant === 'positive' && <span className="text-success font-bold">+</span>}
                  {row.variant === 'final' && <span className="text-primary font-bold">=</span>}
                  {row.label}
                </span>
                <span className={`font-mono ${row.variant === 'final' ? 'text-primary' : ''}`}>
                  {formatCurrency(row.value)}
                </span>
              </div>
              {row.details && row.details.length > 0 && (
                <div className="pl-8 pr-4 pb-2 pt-1 space-y-1">
                  {row.details.map((d) => (
                    <div key={d.categoria} className="flex justify-between text-xs text-slate-500">
                      <span>· {d.categoria}</span>
                      <span className="font-mono font-semibold text-slate-600">{formatCurrency(d.total)}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          ))}
        </div>
      </div>

      {/* Margen por Línea de Negocio */}
      {data.margenesLineaArray.length > 0 && (
        <div className="bg-white rounded-2xl border border-slate-100 shadow-sm overflow-hidden print:shadow-none print:border-none">
          <div className="p-5 border-b border-slate-50 bg-slate-50/50">
            <h3 className="font-bold text-slate-800 text-lg">Márgenes por Unidad / Categoría de Negocio</h3>
          </div>
          <div className="p-4 grid gap-4 md:grid-cols-2 lg:grid-cols-3">
            {data.margenesLineaArray.map((linea, idx) => (
              <div key={idx} className="p-4 rounded-xl border border-slate-100 bg-slate-50 flex flex-col gap-2">
                <p className="font-bold text-slate-700">{linea.nombre}</p>
                <div className="flex justify-between text-sm">
                  <span className="text-slate-500">Ingresos:</span>
                  <span className="font-medium text-slate-700 font-mono">{formatCurrency(linea.ingresos)}</span>
                </div>
                <div className="flex justify-between text-sm">
                  <span className="text-slate-500">Costo Directo:</span>
                  <span className="font-medium text-danger font-mono">{formatCurrency(linea.cogs)}</span>
                </div>
                <div className="pt-2 mt-2 border-t border-slate-200 flex justify-between items-center">
                  <span className="font-semibold text-slate-700">Margen:</span>
                  <span className={`font-bold font-mono ${linea.margenBruto >= 0 ? 'text-success' : 'text-danger'}`}>
                    {formatCurrency(linea.margenBruto)} ({linea.porcentaje.toFixed(1)}%)
                  </span>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
