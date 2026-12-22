'use client';

import React, { useState, useMemo } from 'react';
import { Plus, Search, FileText, CheckCircle, Clock, AlertTriangle, Loader2, DollarSign, Download, Calendar, Filter, FileSpreadsheet, Printer, CheckSquare, Star, Trash2, ChevronDown, Check, FolderKanban, Repeat, X, Users, SlidersHorizontal, Globe, Receipt } from "lucide-react";
import { createCuentaPorPagar, updateCuentaPorPagar, ajustarHorasConsultorCxp, eliminarCuentaPorPagar, markCuentaAsPagada, saveFavoritoCXP, deleteFavoritoCXP, createProveedor, configurarRecurrenciaCxp, ejecutarCxpRecurrentesAction } from './actions';
import { registrarPagoParcialCxP } from '@/app/actions/pagos';

export function CuentasPorPagarClient({ cuentas, proveedores, favoritos, proyectos = [] }: { cuentas: any[], proveedores: any[], favoritos: any[], proyectos?: any[] }) {
  const [activeTab, setActiveTab] = useState<'por_pagar' | 'consultores' | 'recurrentes' | 'historial'>('por_pagar');
  const [searchTerm, setSearchTerm] = useState('');
  const [dateFilter, setDateFilter] = useState('all');
  const [isFilterMenuOpen, setIsFilterMenuOpen] = useState(false);
  const [printMode, setPrintMode] = useState<'none' | 'invoice' | 'table'>('none');
  
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [showFavoritos, setShowFavoritos] = useState(false);
  const [favSearchTerm, setFavSearchTerm] = useState('');
  
  const currentMonthStr = new Date().toISOString().slice(0, 7);

  const [formData, setFormData] = useState({ 
    proveedor_id: '', 
    monto_total: '',
    fecha_vencimiento: '',
    descripcion: '',
    categoria: '',
    proyecto_id: '',
    moneda: 'MXN',
    monto_usd: '',
    tipo_cambio_ref: '20.00',
    medio_pago_habitual: '',
    es_monto_variable: false,
    horas_trabajadas: '',
    tarifa_hora: '',
    periodo_mes: currentMonthStr,
    es_recurrente: false,
    recurrencia_frecuencia: 'MENSUAL' as 'MENSUAL' | 'QUINCENAL' | 'TRIMESTRAL' | 'ANUAL',
    recurrencia_dia_mes: 30,
    recurrencia_duracion: 'INFINITA' as 'INFINITA' | '3_MESES' | '6_MESES' | '12_MESES' | 'HASTA_FECHA',
    recurrencia_fecha_fin: '',
  });

  // Modal Ajuste Rápido de Horas / Total del Mes (Consultores Variables)
  const [horasModalCuenta, setHorasModalCuenta] = useState<any>(null);
  const [horasForm, setHorasForm] = useState({
    horas_trabajadas: '',
    tarifa_hora: '',
    monto_total_moneda: '',
    tipo_cambio_ref: '20.00',
    periodo_mes: currentMonthStr,
  });

  const openHorasModal = (c: any, e: React.MouseEvent) => {
    e.stopPropagation();
    const isUsd = (c.moneda || 'MXN').toUpperCase() === 'USD';
    setHorasModalCuenta(c);
    setHorasForm({
      horas_trabajadas: c.horas_trabajadas ? String(c.horas_trabajadas) : '',
      tarifa_hora: c.tarifa_hora ? String(c.tarifa_hora) : (c.proveedor?.tarifa_hora_default ? String(c.proveedor.tarifa_hora_default) : ''),
      monto_total_moneda: isUsd && c.monto_usd ? String(c.monto_usd) : String(c.monto_total || ''),
      tipo_cambio_ref: c.tipo_cambio_ref ? String(c.tipo_cambio_ref) : '20.00',
      periodo_mes: c.periodo_mes || currentMonthStr,
    });
  };

  // Modal Configurar Recurrencia CXP
  const [recurrenciaCuenta, setRecurrenciaCuenta] = useState<any>(null);
  const [recurrenciaForm, setRecurrenciaForm] = useState({
    activa: true,
    frecuencia: 'MENSUAL' as 'MENSUAL' | 'QUINCENAL' | 'TRIMESTRAL' | 'ANUAL',
    dia_mes: 15,
    duracion: 'INFINITA' as 'INFINITA' | '3_MESES' | '6_MESES' | '12_MESES' | 'HASTA_FECHA',
    fecha_fin: '',
    es_monto_variable: false,
    programar_proximo_ahora: false,
  });
  const [isRunningRecurrencia, setIsRunningRecurrencia] = useState(false);

  const openRecurrenciaModal = (c: any, e: React.MouseEvent) => {
    e.stopPropagation();
    const refDate = c.fecha_vencimiento || c.fecha_emision;
    const defaultDay = c.recurrencia_dia_mes || (refDate ? new Date(refDate).getDate() : 15);
    setRecurrenciaCuenta(c);
    setRecurrenciaForm({
      activa: Boolean(c.recurrencia_activa) || true,
      frecuencia: (c.recurrencia_frecuencia || 'MENSUAL') as any,
      dia_mes: defaultDay,
      duracion: (c.recurrencia_duracion || 'INFINITA') as any,
      fecha_fin: c.recurrencia_fecha_fin ? new Date(c.recurrencia_fecha_fin).toISOString().slice(0, 10) : '',
      es_monto_variable: Boolean(c.es_monto_variable),
      programar_proximo_ahora: false,
    });
  };
  
  // For printing
  const [printData, setPrintData] = useState<any>(null);

  // For partial payments (MXN & USD with FX rate)
  const [isPagoModalOpen, setIsPagoModalOpen] = useState(false);
  const [pagoFormData, setPagoFormData] = useState({
    monto: '',
    tipo_cambio: '20.00',
    fecha: new Date().toISOString().split('T')[0],
    metodo_pago: 'Zelle',
    referencia: ''
  });

  // New Proveedor / Consultor modal
  const [isProveedorModalOpen, setIsProveedorModalOpen] = useState(false);
  const [newProveedorName, setNewProveedorName] = useState('');
  const [newProveedorEmpresa, setNewProveedorEmpresa] = useState('');
  const [newProveedorEsConsultor, setNewProveedorEsConsultor] = useState(false);
  const [newProveedorAlias, setNewProveedorAlias] = useState('');
  const [newProveedorMoneda, setNewProveedorMoneda] = useState<'MXN' | 'USD'>('USD');
  const [newProveedorTarifa, setNewProveedorTarifa] = useState('');
  const [newProveedorMedio, setNewProveedorMedio] = useState('Zelle / ACH');

  // Dropdown States
  const [showProvDropdown, setShowProvDropdown] = useState(false);
  const [searchProv, setSearchProv] = useState('');
  
  const [showCatDropdown, setShowCatDropdown] = useState(false);
  const [searchCat, setSearchCat] = useState('');

  // Notification / Popup States
  const [notification, setNotification] = useState<{show: boolean, message: string, type: 'success'|'error'}>({show: false, message: '', type: 'success'});
  const [favPromptOpen, setFavPromptOpen] = useState(false);
  const [favTitleInput, setFavTitleInput] = useState('');

  const showNotification = (message: string, type: 'success'|'error' = 'success') => {
    setNotification({show: true, message, type});
    setTimeout(() => setNotification({show: false, message: '', type: 'success'}), 3000);
  };

  const formatCurrency = (amount: number) => {
    return new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(amount);
  };

  const statusMap: Record<string, { label: string, color: string, icon: any }> = {
    'PENDIENTE': { label: 'Por Pagar', color: 'bg-orange-100 text-orange-600', icon: Clock },
    'PAGADA_PARCIALMENTE': { label: 'Pago Parcial', color: 'bg-blue-100 text-blue-600', icon: Clock },
    'PAGADA': { label: 'Pagada', color: 'bg-success/20 text-success', icon: CheckCircle },
    'VENCIDA': { label: 'Vencida', color: 'bg-danger/20 text-danger', icon: AlertTriangle },
    'CANCELADA': { label: 'Cancelada', color: 'bg-slate-200 text-slate-600', icon: FileText }
  };

  const startOfToday = new Date();
  startOfToday.setHours(0, 0, 0, 0);

  const totalPorPagar = cuentas
    .filter(c => c.estatus === 'PENDIENTE' || c.estatus === 'PAGADA_PARCIALMENTE' || c.estatus === 'VENCIDA')
    .reduce((a, b) => a + Math.max(0, b.monto_total - (b.monto_pagado || 0)), 0);

  const totalVencido = cuentas
    .filter(c => {
      if (c.estatus === 'PAGADA' || c.estatus === 'CANCELADA') return false;
      return c.estatus === 'VENCIDA' || (c.fecha_vencimiento && new Date(c.fecha_vencimiento) < startOfToday);
    })
    .reduce((a, b) => a + Math.max(0, b.monto_total - (b.monto_pagado || 0)), 0);

  const recurrentesActivas = useMemo(
    () => cuentas.filter((c) => c.es_recurrente && c.recurrencia_activa),
    [cuentas]
  );

  const consultoresCuentas = useMemo(
    () => cuentas.filter((c) => c.es_monto_variable || c.proveedor?.es_consultor),
    [cuentas]
  );

  const saldoConsultoresUsd = useMemo(() => {
    return consultoresCuentas
      .filter((c) => (c.moneda || 'MXN').toUpperCase() === 'USD' && c.estatus !== 'PAGADA' && c.estatus !== 'CANCELADA')
      .reduce((acc, c) => acc + Math.max(0, Number(c.monto_usd || 0) - Number(c.monto_pagado_usd || 0)), 0);
  }, [consultoresCuentas]);

  const gastoFijoMensualEstimado = useMemo(() => {
    return recurrentesActivas.reduce((acc, c) => {
      const freq = (c.recurrencia_frecuencia || 'MENSUAL').toUpperCase();
      const monthly =
        freq === 'QUINCENAL'
          ? c.monto_total * 2
          : freq === 'TRIMESTRAL'
            ? c.monto_total / 3
            : freq === 'ANUAL'
              ? c.monto_total / 12
              : c.monto_total;
      return acc + monthly;
    }, 0);
  }, [recurrentesActivas]);

  const filteredCuentas = useMemo(() => {
    return cuentas.filter(c => {
      // Search
      const matchesSearch = c.folio.toLowerCase().includes(searchTerm.toLowerCase()) || 
                            c.proveedor.nombre.toLowerCase().includes(searchTerm.toLowerCase()) ||
                            (c.proveedor.empresa && c.proveedor.empresa.toLowerCase().includes(searchTerm.toLowerCase())) ||
                            (c.descripcion && c.descripcion.toLowerCase().includes(searchTerm.toLowerCase()));
      if (!matchesSearch) return false;

      // Tab Filter
      if (activeTab === 'por_pagar') {
        if (c.estatus !== 'PENDIENTE' && c.estatus !== 'VENCIDA' && c.estatus !== 'PAGADA_PARCIALMENTE') return false;
      } else if (activeTab === 'consultores') {
        if (!c.es_monto_variable && !c.proveedor?.es_consultor) return false;
      } else if (activeTab === 'recurrentes') {
        if (!c.es_recurrente) return false;
      } else {
        if (c.estatus === 'PENDIENTE' || c.estatus === 'VENCIDA' || c.estatus === 'PAGADA_PARCIALMENTE') return false;
      }

      // Date Filter
      if (dateFilter !== 'all') {
        const date = new Date(c.fecha_emision);
        const now = new Date();
        const diffDays = Math.floor((now.getTime() - date.getTime()) / (1000 * 60 * 60 * 24));
        
        switch(dateFilter) {
          case '7d': if (diffDays > 7) return false; break;
          case '15d': if (diffDays > 15) return false; break;
          case 'this_month': 
            if (date.getMonth() !== now.getMonth() || date.getFullYear() !== now.getFullYear()) return false;
            break;
          case 'last_month':
            const lastMonth = new Date(now.getFullYear(), now.getMonth() - 1, 1);
            if (date.getMonth() !== lastMonth.getMonth() || date.getFullYear() !== lastMonth.getFullYear()) return false;
            break;
          case '3m': if (diffDays > 90) return false; break;
          case '6m': if (diffDays > 180) return false; break;
        }
      }

      return true;
    });
  }, [cuentas, searchTerm, activeTab, dateFilter]);

  const emptyCxpForm = {
    proveedor_id: '',
    monto_total: '',
    fecha_vencimiento: '',
    descripcion: '',
    categoria: '',
    proyecto_id: '',
    moneda: 'MXN',
    monto_usd: '',
    tipo_cambio_ref: '20.00',
    medio_pago_habitual: '',
    es_monto_variable: false,
    horas_trabajadas: '',
    tarifa_hora: '',
    periodo_mes: currentMonthStr,
    es_recurrente: false,
    recurrencia_frecuencia: 'MENSUAL' as 'MENSUAL' | 'QUINCENAL' | 'TRIMESTRAL' | 'ANUAL',
    recurrencia_dia_mes: 30,
    recurrencia_duracion: 'INFINITA' as 'INFINITA' | '3_MESES' | '6_MESES' | '12_MESES' | 'HASTA_FECHA',
    recurrencia_fecha_fin: '',
  };

  const openNewModal = (asConsultor = false) => {
    setEditingId(null);
    setPrintData(null);
    setFormData(
      asConsultor
        ? {
            ...emptyCxpForm,
            moneda: 'USD',
            categoria: 'Honorarios y Desarrollo',
            medio_pago_habitual: 'Zelle / Transferencia ACH',
            es_monto_variable: true,
            es_recurrente: true,
            recurrencia_dia_mes: 30,
            descripcion: `Honorarios consultor · ${currentMonthStr}`,
          }
        : emptyCxpForm
    );
    setShowFavoritos(false);
    setFavSearchTerm('');
    setIsModalOpen(true);
  };

  const openEditModal = (cuenta: any) => {
    const isUsd = (cuenta.moneda || 'MXN').toUpperCase() === 'USD';
    setEditingId(cuenta.id);
    setFormData({
      proveedor_id: cuenta.proveedor_id,
      monto_total: isUsd && cuenta.monto_usd ? String(cuenta.monto_usd) : cuenta.monto_total.toString(),
      fecha_vencimiento: cuenta.fecha_vencimiento ? new Date(cuenta.fecha_vencimiento).toISOString().split('T')[0] : '',
      descripcion: cuenta.descripcion || '',
      categoria: cuenta.categoria || '',
      proyecto_id: cuenta.proyecto_id || '',
      moneda: cuenta.moneda || 'MXN',
      monto_usd: cuenta.monto_usd ? String(cuenta.monto_usd) : '',
      tipo_cambio_ref: cuenta.tipo_cambio_ref ? String(cuenta.tipo_cambio_ref) : '20.00',
      medio_pago_habitual: cuenta.medio_pago_habitual || '',
      es_monto_variable: Boolean(cuenta.es_monto_variable),
      horas_trabajadas: cuenta.horas_trabajadas ? String(cuenta.horas_trabajadas) : '',
      tarifa_hora: cuenta.tarifa_hora ? String(cuenta.tarifa_hora) : '',
      periodo_mes: cuenta.periodo_mes || currentMonthStr,
      es_recurrente: Boolean(cuenta.es_recurrente && cuenta.recurrencia_activa),
      recurrencia_frecuencia: (cuenta.recurrencia_frecuencia || 'MENSUAL') as any,
      recurrencia_dia_mes: cuenta.recurrencia_dia_mes || 30,
      recurrencia_duracion: (cuenta.recurrencia_duracion || 'INFINITA') as any,
      recurrencia_fecha_fin: cuenta.recurrencia_fecha_fin ? new Date(cuenta.recurrencia_fecha_fin).toISOString().slice(0, 10) : '',
    });
    setPrintData(cuenta);
    setShowFavoritos(false);
    setFavSearchTerm('');
    setIsModalOpen(true);
  };

  const handlePrintInvoice = () => {
    setPrintMode('invoice');
    setTimeout(() => {
      window.print();
      setPrintMode('none');
    }, 100);
  };

  const handlePrintTable = () => {
    setPrintMode('table');
    setTimeout(() => {
      window.print();
      setPrintMode('none');
    }, 100);
  };

  const handleExportCSV = () => {
    let csv = 'Folio,Proveedor,Empresa,Monto,Estatus,Emisión,Vencimiento\n';
    filteredCuentas.forEach(c => {
      csv += `${c.folio},"${c.proveedor.nombre}","${c.proveedor.empresa || ''}",${c.monto_total},${c.estatus},${new Date(c.fecha_emision).toLocaleDateString()},${c.fecha_vencimiento ? new Date(c.fecha_vencimiento).toLocaleDateString() : ''}\n`;
    });
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', `Cuentas_por_Pagar_${new Date().getTime()}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const handleSaveFavorito = async () => {
    if (!formData.monto_total || !formData.proveedor_id || !formData.descripcion) {
      showNotification("Para guardar un favorito necesitas ingresar el Proveedor, Monto y Descripción.", 'error');
      return;
    }
    setFavTitleInput('');
    setFavPromptOpen(true);
  };

  const confirmSaveFavorito = async () => {
    if (!favTitleInput.trim()) return;
    setFavPromptOpen(false);
    
    setIsLoading(true);
    const res = await saveFavoritoCXP({
      titulo: favTitleInput,
      monto: parseFloat(formData.monto_total),
      descripcion: formData.descripcion,
      proveedor_id: formData.proveedor_id
    });
    setIsLoading(false);
    if (res.success) {
      showNotification("¡Favorito guardado correctamente!", 'success');
    } else {
      showNotification(res.error || 'Error al guardar favorito', 'error');
    }
  };

  const handleCreateProveedor = async (e: any) => {
    e.preventDefault();
    setIsLoading(true);
    const res = await createProveedor({
      nombre: newProveedorName,
      empresa: newProveedorEmpresa || undefined,
      es_consultor: newProveedorEsConsultor,
      alias_pago: newProveedorAlias || undefined,
      moneda_default: newProveedorEsConsultor ? newProveedorMoneda : 'MXN',
      tarifa_hora_default: newProveedorTarifa ? parseFloat(newProveedorTarifa) : null,
      medio_pago_default: newProveedorEsConsultor ? newProveedorMedio : undefined,
    });
    setIsLoading(false);
    if (res.success) {
      setIsProveedorModalOpen(false);
      setNewProveedorName('');
      setNewProveedorEmpresa('');
      setNewProveedorAlias('');
      setNewProveedorTarifa('');
      if (res.data) {
        setFormData({
          ...formData,
          proveedor_id: res.data.id,
          ...(res.data.es_consultor
            ? {
                moneda: res.data.moneda_default || 'USD',
                es_monto_variable: true,
                tarifa_hora: res.data.tarifa_hora_default ? String(res.data.tarifa_hora_default) : formData.tarifa_hora,
                medio_pago_habitual: res.data.medio_pago_default || 'Zelle / ACH',
                categoria: formData.categoria || 'Honorarios y Desarrollo',
              }
            : {}),
        });
      }
    } else {
      alert(res.error);
    }
  };

  return (
    <div className={`space-y-6 ${printMode === 'invoice' ? 'print:invoice-mode' : printMode === 'table' ? 'print:table-mode' : ''}`}>
      <style dangerouslySetInnerHTML={{__html: `
        @media print {
          .print\\:invoice-mode .print-table-wrapper { display: none !important; }
          .print\\:invoice-mode .print-cards { display: none !important; }
          
          .print\\:table-mode .print-invoice-wrapper { display: none !important; }
          .print\\:table-mode .print-cards { display: none !important; }
          .print\\:table-mode .print-header { display: none !important; }
        }
      `}} />

      <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4 print-header">
        <div>
          <h1 className="text-3xl font-bold text-primary tracking-tight">Cuentas por Pagar</h1>
          <p className="text-text-muted mt-1">Control de pagos a proveedores y obligaciones.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5 print:hidden">
          <button
            type="button"
            onClick={() => openNewModal(true)}
            className="bg-emerald-600 hover:bg-emerald-700 text-white px-4 py-2 rounded-xl flex items-center gap-2 font-semibold text-sm transition-colors shadow-lg shadow-emerald-600/20"
            title="Crear cuenta mensual variable por horas en USD para un consultor (ej. Joel, Adonis)"
          >
            <Users className="w-4 h-4" />
            + Consultor Variable (USD)
          </button>
          <button 
            onClick={() => openNewModal(false)}
            className="bg-primary hover:bg-primary-light text-white px-4 py-2 rounded-xl flex items-center gap-2 font-semibold text-sm transition-colors shadow-lg shadow-primary/20"
          >
            <Plus className="w-4 h-4" />
            Nuevo Egreso por Pagar
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-6 print-cards">
        <div className="bg-gradient-to-br from-[#00015c] to-[#0070c0] rounded-3xl p-6 text-white shadow-lg relative overflow-hidden group">
          <div className="relative z-10">
            <div className="p-2 bg-white/20 w-fit rounded-xl backdrop-blur-sm mb-4">
              <Clock className="w-6 h-6 text-white" />
            </div>
            <p className="text-blue-100 font-medium text-sm">Total Cuentas por Pagar</p>
            <h3 className="text-3xl font-bold mt-1 tracking-tight">{formatCurrency(totalPorPagar)}</h3>
            <p className="text-xs font-medium text-blue-100 mt-2">Saldo pendiente por cubrir a proveedores</p>
          </div>
          <div className="absolute -bottom-10 -right-10 w-40 h-40 bg-white/10 rounded-full blur-2xl group-hover:scale-150 transition-transform duration-700"></div>
        </div>

        <div className="bg-surface rounded-3xl p-6 border border-slate-100 card-shadow">
          <div className="p-2 bg-red-50 text-red-500 w-fit rounded-xl mb-4">
            <AlertTriangle className="w-6 h-6" />
          </div>
          <p className="text-slate-500 font-medium text-sm">Total Vencido</p>
          <h3 className="text-3xl font-bold text-danger mt-1 tracking-tight">{formatCurrency(totalVencido)}</h3>
          <p className="text-xs font-medium text-slate-400 mt-2">Compromisos con fecha de vencimiento superada</p>
        </div>

        <div className="bg-surface rounded-3xl p-6 border border-slate-100 card-shadow">
          <div className="p-2 bg-blue-50 text-[#0070c0] w-fit rounded-xl mb-4">
            <Repeat className="w-6 h-6" />
          </div>
          <p className="text-slate-500 font-medium text-sm">Suscripciones / Consultores ({recurrentesActivas.length})</p>
          <h3 className="text-3xl font-bold text-[#00015c] mt-1 tracking-tight">{formatCurrency(gastoFijoMensualEstimado)}</h3>
          <p className="text-xs font-medium text-slate-400 mt-2">
            {saldoConsultoresUsd > 0
              ? `Consultores USD pendientes: $${saldoConsultoresUsd.toLocaleString('en-US', { minimumFractionDigits: 2 })} USD`
              : 'Gasto mensual proyectado (fijo + variable)'}
          </p>
        </div>
      </div>

      <div className="bg-surface rounded-3xl border border-slate-100 card-shadow overflow-hidden print-table-wrapper">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between border-b border-slate-100 bg-slate-50/50">
          <div className="flex px-6 pt-2 gap-2 overflow-x-auto">
            <button
              onClick={() => setActiveTab('por_pagar')}
              className={`px-5 py-3 text-sm font-bold border-b-2 transition-colors whitespace-nowrap ${
                activeTab === 'por_pagar' ? 'border-primary text-primary' : 'border-transparent text-slate-500 hover:text-slate-700 hover:border-slate-300'
              }`}
            >
              Cuentas por Pagar
            </button>
            <button
              onClick={() => setActiveTab('consultores')}
              className={`px-5 py-3 text-sm font-bold border-b-2 transition-colors whitespace-nowrap flex items-center gap-1.5 ${
                activeTab === 'consultores' ? 'border-emerald-600 text-emerald-700' : 'border-transparent text-slate-500 hover:text-slate-700 hover:border-slate-300'
              }`}
            >
              <Users className="w-4 h-4" />
              Consultores / Variables ({consultoresCuentas.length})
            </button>
            <button
              onClick={() => setActiveTab('recurrentes')}
              className={`px-5 py-3 text-sm font-bold border-b-2 transition-colors whitespace-nowrap flex items-center gap-1.5 ${
                activeTab === 'recurrentes' ? 'border-[#0070c0] text-[#00015c]' : 'border-transparent text-slate-500 hover:text-slate-700 hover:border-slate-300'
              }`}
            >
              <Repeat className="w-4 h-4" />
              Recurrentes ({recurrentesActivas.length})
            </button>
            <button
              onClick={() => setActiveTab('historial')}
              className={`px-6 py-3 text-sm font-medium border-b-2 transition-colors whitespace-nowrap ${
                activeTab === 'historial' ? 'border-primary text-primary' : 'border-transparent text-slate-500 hover:text-slate-700 hover:border-slate-300'
              }`}
            >
              Historial Pagadas
            </button>
          </div>
          
          <div className="flex items-center gap-2.5 px-6 py-3 lg:py-0 flex-wrap">
            <button
              type="button"
              disabled={isRunningRecurrencia}
              onClick={async () => {
                setIsRunningRecurrencia(true);
                const res: any = await ejecutarCxpRecurrentesAction();
                setIsRunningRecurrencia(false);
                if (res.success) {
                  showNotification(res.message || 'CXP recurrentes revisadas.', 'success');
                } else {
                  showNotification(res.error || 'Error al revisar recurrentes', 'error');
                }
              }}
              className="text-[#00015c] hover:bg-blue-50 bg-blue-50/70 border border-blue-200 px-3 py-1.5 rounded-lg text-xs font-bold transition-colors shadow-sm flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
              title="Revisar y generar las Cuentas por Pagar recurrentes próximas a vencer"
            >
              {isRunningRecurrencia ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Repeat className="w-3.5 h-3.5 text-[#0070c0]" />}
              Generar Recurrentes ({recurrentesActivas.length})
            </button>
            <button onClick={handleExportCSV} className="text-slate-600 hover:text-success bg-white border border-slate-200 px-3 py-1.5 rounded-lg text-sm font-medium transition-colors shadow-sm flex items-center gap-1.5">
              <FileSpreadsheet className="w-4 h-4" /> Excel
            </button>
            <button onClick={handlePrintTable} className="text-slate-600 hover:text-danger bg-white border border-slate-200 px-3 py-1.5 rounded-lg text-sm font-medium transition-colors shadow-sm flex items-center gap-1.5">
              <Printer className="w-4 h-4" /> PDF
            </button>
          </div>
        </div>

        <div className="p-4 border-b border-slate-100 flex flex-wrap gap-4 items-center">
          <div className="relative flex-1 min-w-[250px] max-w-md">
            <Search className="w-5 h-5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input 
              type="text" 
              placeholder="Buscar por folio o proveedor..." 
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="w-full pl-10 pr-4 py-2 bg-white border border-slate-200 rounded-lg text-sm focus:ring-2 focus:ring-primary focus:border-primary outline-none transition-all"
            />
          </div>

          <div className="relative">
            <button 
              onClick={() => setIsFilterMenuOpen(!isFilterMenuOpen)}
              className={`flex items-center gap-2 px-4 py-2 bg-white border rounded-lg text-sm font-medium transition-colors shadow-sm ${dateFilter !== 'all' ? 'border-primary text-primary bg-primary/5' : 'border-slate-200 text-slate-600 hover:bg-slate-50'}`}
            >
              <Filter className="w-4 h-4" />
              Filtro de Fecha
            </button>
            
            {isFilterMenuOpen && (
              <>
                <div className="fixed inset-0 z-40" onClick={() => setIsFilterMenuOpen(false)}></div>
                <div className="absolute right-0 mt-2 w-48 bg-white border border-slate-100 rounded-xl shadow-xl z-50 overflow-hidden animate-in fade-in zoom-in-95">
                  <div className="py-1">
                    {[
                      { id: 'all', label: 'Todo el tiempo' },
                      { id: '7d', label: 'Últimos 7 días' },
                      { id: '15d', label: 'Últimos 15 días' },
                      { id: 'this_month', label: 'Este mes' },
                      { id: 'last_month', label: 'Mes pasado' },
                      { id: '3m', label: 'Últimos 3 meses' },
                      { id: '6m', label: 'Últimos 6 meses' },
                    ].map(opt => (
                      <button
                        key={opt.id}
                        onClick={() => { setDateFilter(opt.id); setIsFilterMenuOpen(false); }}
                        className={`w-full text-left px-4 py-2.5 text-sm transition-colors ${dateFilter === opt.id ? 'bg-primary/10 text-primary font-bold' : 'text-slate-600 hover:bg-slate-50'}`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>
              </>
            )}
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-slate-50 text-slate-500 text-sm border-b border-slate-100">
                <th className="px-6 py-4 font-semibold">Folio</th>
                <th className="px-6 py-4 font-semibold">Proveedor</th>
                <th className="px-6 py-4 font-semibold">Categoría</th>
                <th className="px-6 py-4 font-semibold">Monto</th>
                <th className="px-6 py-4 font-semibold">Estatus</th>
                <th className="px-6 py-4 font-semibold">Emisión</th>
                <th className="px-6 py-4 font-semibold">Vencimiento</th>
                <th className="px-6 py-4 font-semibold text-right">Acciones</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-sm">
              {filteredCuentas.length > 0 ? (
                filteredCuentas.map((cuenta) => {
                  const isVencida = (cuenta.estatus === 'PENDIENTE' || cuenta.estatus === 'PAGADA_PARCIALMENTE') && cuenta.fecha_vencimiento && new Date(cuenta.fecha_vencimiento) < new Date(new Date().setHours(0,0,0,0));
                  const daysUntilDue = cuenta.fecha_vencimiento
                    ? Math.ceil((new Date(cuenta.fecha_vencimiento).getTime() - startOfToday.getTime()) / (1000 * 60 * 60 * 24))
                    : null;
                  const isPorVencer = !isVencida && (cuenta.estatus === 'PENDIENTE' || cuenta.estatus === 'PAGADA_PARCIALMENTE') && daysUntilDue !== null && daysUntilDue >= 0 && daysUntilDue <= 7;
                  const currentStatus = isVencida ? 'VENCIDA' : cuenta.estatus;
                  const StatusIcon = statusMap[currentStatus]?.icon || FileText;
                  
                  return (
                    <tr 
                      key={cuenta.id} 
                      onClick={() => openEditModal(cuenta)}
                      className={`transition-colors group cursor-pointer ${isVencida ? 'bg-red-50/40 hover:bg-red-50/80 border-b border-red-100' : 'hover:bg-slate-50/50'}`}
                    >
                      <td className={`px-6 py-4 font-mono font-medium ${isVencida ? 'text-red-600' : 'text-primary'}`}>
                        <div>{cuenta.folio}</div>
                        {cuenta.es_recurrente && cuenta.recurrencia_activa && (
                          <span className="mt-1 inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-indigo-50 text-indigo-700 border border-indigo-200 text-[10px] font-sans font-bold">
                            <Repeat className="w-2.5 h-2.5" />
                            Día {cuenta.recurrencia_dia_mes || 15} · {cuenta.recurrencia_frecuencia || 'MENSUAL'}
                            {cuenta.es_monto_variable ? ' · Variable' : ''}
                            {cuenta.recurrencia_total_ciclos ? ` (${cuenta.recurrencia_ciclos_generados || 0}/${cuenta.recurrencia_total_ciclos})` : ' · ∞'}
                          </span>
                        )}
                        {cuenta.es_monto_variable && !cuenta.recurrencia_activa && (
                          <span className="mt-1 inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 text-[10px] font-sans font-bold">
                            <Users className="w-2.5 h-2.5" />
                            Variable{cuenta.periodo_mes ? ` · ${cuenta.periodo_mes}` : ''}
                          </span>
                        )}
                        {cuenta.es_recurrente && !cuenta.recurrencia_activa && (
                          <span className="mt-1 inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-slate-100 text-slate-500 text-[10px] font-sans font-semibold">
                            Recurrencia pausada
                          </span>
                        )}
                      </td>
                      <td className="px-6 py-4">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <p className={`font-bold ${isVencida ? 'text-red-900' : 'text-text-main'}`}>{cuenta.proveedor.nombre}</p>
                          {cuenta.proveedor.empresa && cuenta.proveedor.empresa !== cuenta.proveedor.nombre && (
                            <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-slate-100 text-slate-600">
                              {cuenta.proveedor.empresa}
                            </span>
                          )}
                        </div>
                        {cuenta.descripcion && <p className="text-xs text-text-muted mt-0.5 truncate max-w-[240px]">{cuenta.descripcion}</p>}
                        <div className="flex flex-wrap items-center gap-1.5 mt-0.5">
                          {cuenta.horas_trabajadas ? (
                            <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-700 border border-emerald-200">
                              {cuenta.horas_trabajadas} hrs{cuenta.tarifa_hora ? ` × $${cuenta.tarifa_hora}/hr` : ''}
                            </span>
                          ) : cuenta.es_monto_variable ? (
                            <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-amber-50 text-amber-800 border border-amber-200">
                              Horas por confirmar
                            </span>
                          ) : null}
                          {cuenta.medio_pago_habitual && (
                            <span className="text-[10px] text-slate-400">{cuenta.medio_pago_habitual}</span>
                          )}
                          {Array.isArray(cuenta.pagos_parciales) && cuenta.pagos_parciales.length > 0 && (
                            <span className="text-[10px] font-semibold text-blue-700 bg-blue-50 px-1.5 py-0.5 rounded">
                              {cuenta.pagos_parciales.length} abono{cuenta.pagos_parciales.length > 1 ? 's' : ''}
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="px-6 py-4 text-slate-600 font-medium">
                        {cuenta.categoria || '-'}
                      </td>
                      <td className={`px-6 py-4 font-bold ${isVencida ? 'text-red-700' : 'text-text-main'}`}>
                        {(cuenta.moneda || 'MXN').toUpperCase() === 'USD' && Number(cuenta.monto_usd || 0) > 0 ? (() => {
                          const totalUsd = Number(cuenta.monto_usd);
                          const pagUsd = Number(cuenta.monto_pagado_usd || 0);
                          const saldoUsd = Math.max(0, Number((totalUsd - pagUsd).toFixed(2)));
                          const pct = totalUsd > 0 ? Math.min(100, Math.round((pagUsd / totalUsd) * 100)) : 0;
                          return (
                            <div className="space-y-1 min-w-[140px]">
                              <div className="flex items-center gap-1.5">
                                <span>${totalUsd.toLocaleString('en-US', { minimumFractionDigits: 2 })} USD</span>
                              </div>
                              <p className="text-[10px] font-normal text-slate-400">
                                ≈ {formatCurrency(cuenta.monto_total)} MXN
                              </p>
                              {pagUsd > 0 && (
                                <div className="space-y-0.5">
                                  <div className="w-full h-1.5 bg-slate-200 rounded-full overflow-hidden">
                                    <div className="h-full bg-emerald-500 rounded-full" style={{ width: `${pct}%` }} />
                                  </div>
                                  <p className="text-[11px] font-semibold text-emerald-700">
                                    Abonado: ${pagUsd.toLocaleString('en-US', { minimumFractionDigits: 2 })} ({pct}%)
                                  </p>
                                  {saldoUsd > 0.05 && (
                                    <p className="text-[11px] font-bold text-amber-700">
                                      Resta: ${saldoUsd.toLocaleString('en-US', { minimumFractionDigits: 2 })} USD
                                    </p>
                                  )}
                                </div>
                              )}
                            </div>
                          );
                        })() : (
                          <>
                            {formatCurrency(cuenta.monto_total)}
                            {cuenta.monto_usd && (
                              <p className="text-[10px] font-mono font-semibold text-purple-700 mt-0.5">
                                Ref: ${Number(cuenta.monto_usd).toLocaleString('en-US', { minimumFractionDigits: 2 })} USD
                              </p>
                            )}
                            {(cuenta.monto_pagado || 0) > 0 && (
                              <p className="text-xs font-medium text-emerald-600 mt-0.5">
                                Abonado: {formatCurrency(cuenta.monto_pagado)}
                              </p>
                            )}
                          </>
                        )}
                      </td>
                      <td className="px-6 py-4">
                        <span className={`px-2.5 py-1 rounded-full text-xs font-semibold flex items-center gap-1.5 w-fit ${statusMap[currentStatus]?.color}`}>
                          <StatusIcon className="w-3.5 h-3.5" />
                          {statusMap[currentStatus]?.label}
                        </span>
                      </td>
                      <td className="px-6 py-4 text-text-muted">
                        {new Date(cuenta.fecha_emision).toLocaleDateString()}
                      </td>
                      <td className={`px-6 py-4 font-medium ${isVencida ? 'text-red-600' : isPorVencer ? 'text-amber-700' : 'text-text-muted'}`}>
                        <div>{cuenta.fecha_vencimiento ? new Date(cuenta.fecha_vencimiento).toLocaleDateString() : '-'}</div>
                        {isPorVencer && (
                          <span className="inline-block mt-0.5 px-1.5 py-0.5 rounded-md bg-amber-50 text-amber-800 border border-amber-200 text-[10px] font-bold">
                            {daysUntilDue === 0 ? 'Vence hoy' : `En ${daysUntilDue} día${daysUntilDue === 1 ? '' : 's'}`}
                          </span>
                        )}
                      </td>
                      <td className="px-6 py-4 text-right">
                        <div className="flex items-center justify-end gap-1.5">
                          {(cuenta.es_monto_variable || cuenta.proveedor?.es_consultor) && cuenta.estatus !== 'CANCELADA' && (
                            <button
                              type="button"
                              onClick={(e) => openHorasModal(cuenta, e)}
                              title="Ajustar horas trabajadas y total del mes"
                              className="p-2 rounded-lg text-emerald-700 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 transition-colors cursor-pointer"
                            >
                              <SlidersHorizontal className="w-4 h-4" />
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={(e) => openRecurrenciaModal(cuenta, e)}
                            title={cuenta.recurrencia_activa ? 'Editar o desactivar recurrencia' : 'Hacer cuenta recurrente'}
                            className={`p-2 rounded-lg transition-colors cursor-pointer ${
                              cuenta.recurrencia_activa
                                ? 'bg-indigo-100 text-indigo-700 hover:bg-indigo-200'
                                : 'text-slate-400 hover:text-[#0070c0] hover:bg-blue-50'
                            }`}
                          >
                            <Repeat className="w-4 h-4" />
                          </button>
                          {(cuenta.monto_pagado || 0) === 0 && (
                            <button
                              type="button"
                              onClick={async (e) => {
                                e.stopPropagation();
                                if (!confirm(`¿Eliminar la cuenta por pagar ${cuenta.folio}?`)) return;
                                const res = await eliminarCuentaPorPagar(cuenta.id);
                                if (!res.success) showNotification(res.error || 'No se pudo eliminar', 'error');
                                else showNotification('Cuenta por pagar eliminada', 'success');
                              }}
                              title="Eliminar cuenta"
                              className="p-2 text-slate-400 hover:text-red-600 hover:bg-red-50 rounded-lg transition-colors cursor-pointer"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  )
                })
              ) : (
                <tr>
                  <td colSpan={8} className="px-6 py-12 text-center text-slate-500">
                    <FileText className="w-12 h-12 mx-auto text-slate-300 mb-3" />
                    <p className="text-lg font-medium text-text-main">No hay registros</p>
                    <p className="text-sm">No se encontraron cuentas por pagar en esta vista.</p>
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {isModalOpen && (
        <div className="fixed inset-0 bg-slate-900/40 backdrop-blur-sm z-50 flex items-center justify-center animate-in fade-in print:hidden">
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-3xl p-0 animate-in zoom-in-95 duration-200 overflow-visible flex relative">
            
            {/* Inline Notification Overlay */}
            {notification.show && (
              <div className={`absolute top-4 left-1/2 -translate-x-1/2 z-50 px-4 py-2 rounded-lg shadow-lg text-sm font-semibold animate-in slide-in-from-top-2 ${
                notification.type === 'success' ? 'bg-emerald-500 text-white' : 'bg-red-500 text-white'
              }`}>
                {notification.message}
              </div>
            )}

            {/* Inline Prompt for Favorito */}
            {favPromptOpen && (
              <div className="absolute inset-0 bg-white/90 backdrop-blur-sm flex flex-col items-center justify-center p-6 z-40 text-center rounded-2xl animate-in fade-in">
                <div className="bg-white border border-slate-200 p-6 rounded-2xl shadow-xl max-w-sm w-full">
                  <Star className="w-10 h-10 text-amber-500 fill-amber-500 mx-auto mb-3" />
                  <h3 className="text-lg font-bold text-slate-800 mb-2">Guardar como Favorito</h3>
                  <p className="text-sm text-slate-500 mb-4">Dale un título a este pago frecuente (Ej: Renta de Oficina):</p>
                  <input 
                    type="text"
                    value={favTitleInput}
                    onChange={(e) => setFavTitleInput(e.target.value)}
                    placeholder="Título del favorito..."
                    className="w-full px-4 py-2 border border-slate-200 rounded-lg text-sm focus:border-primary focus:ring-1 focus:ring-primary outline-none mb-4"
                    autoFocus
                  />
                  <div className="flex gap-2 w-full">
                    <button onClick={() => setFavPromptOpen(false)} className="flex-1 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg font-semibold transition-colors text-sm">Cancelar</button>
                    <button onClick={confirmSaveFavorito} className="flex-1 py-2 bg-primary hover:bg-primary-light text-white rounded-lg font-semibold transition-colors text-sm">Guardar</button>
                  </div>
                </div>
              </div>
            )}

            {/* Favoritos Sidebar (Only on new) */}
            {(!editingId || showFavoritos) && (
              <div className="w-64 bg-slate-50 border-r border-slate-100 flex flex-col h-[600px] overflow-hidden hidden sm:flex">
                <div className="p-4 border-b border-slate-200 bg-slate-100 flex flex-col gap-3">
                  <div className="flex items-center gap-2">
                    <Star className="w-5 h-5 text-amber-500 fill-amber-500" />
                    <span className="font-bold text-slate-800 text-sm">Frecuentes / Favoritos</span>
                  </div>
                  <div className="relative">
                    <Search className="w-4 h-4 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                    <input 
                      type="text" 
                      placeholder="Buscar favorito..." 
                      value={favSearchTerm}
                      onChange={(e) => setFavSearchTerm(e.target.value)}
                      className="w-full pl-8 pr-3 py-1.5 bg-white border border-slate-200 rounded-lg text-xs focus:ring-1 focus:ring-primary focus:border-primary outline-none transition-all"
                    />
                  </div>
                </div>
                <div className="p-2 overflow-y-auto flex-1 space-y-2">
                  {favoritos.filter(f => f.titulo.toLowerCase().includes(favSearchTerm.toLowerCase()) || f.proveedor?.nombre?.toLowerCase().includes(favSearchTerm.toLowerCase())).length === 0 ? (
                    <div className="text-center p-4 text-sm text-slate-400">No se encontraron favoritos.</div>
                  ) : (
                    favoritos.filter(f => f.titulo.toLowerCase().includes(favSearchTerm.toLowerCase()) || f.proveedor?.nombre?.toLowerCase().includes(favSearchTerm.toLowerCase())).map(fav => (
                      <div key={fav.id} className="bg-white p-3 rounded-xl border border-slate-200 hover:border-primary/50 cursor-pointer group shadow-sm transition-all"
                        onClick={() => {
                          setFormData({
                            ...emptyCxpForm,
                            proveedor_id: fav.proveedor_id || '',
                            monto_total: fav.monto.toString(),
                            descripcion: fav.descripcion || '',
                            fecha_vencimiento: formData.fecha_vencimiento,
                          });
                        }}
                      >
                        <div className="flex justify-between items-start">
                          <h4 className="font-bold text-slate-800 text-sm leading-tight">{fav.titulo}</h4>
                          <button 
                            onClick={async (e) => {
                              e.stopPropagation();
                              if(window.confirm("¿Eliminar favorito?")) {
                                await deleteFavoritoCXP(fav.id);
                              }
                            }}
                            className="opacity-0 group-hover:opacity-100 text-slate-400 hover:text-danger transition-opacity"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                        <p className="text-xs text-slate-500 mt-1">{fav.proveedor?.nombre}</p>
                        <p className="font-bold text-primary mt-1">{formatCurrency(fav.monto)}</p>
                      </div>
                    ))
                  )}
                </div>
              </div>
            )}

            <div className="flex-1 p-6 flex flex-col h-[600px] overflow-y-auto">
              <div className="flex justify-between items-start mb-6">
                <h2 className="text-xl font-bold text-slate-800 flex items-center gap-2">
                  <FileText className="w-5 h-5 text-primary" />
                  {editingId ? 'Detalles de Cuenta por Pagar' : 'Registrar Pago Pendiente'}
                </h2>
                <div className="flex items-center gap-2 flex-wrap">
                  {editingId && printData && (
                    <button
                      type="button"
                      onClick={(e) => openRecurrenciaModal(printData, e)}
                      className={`flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold rounded-lg transition-colors cursor-pointer ${
                        printData.recurrencia_activa
                          ? 'bg-indigo-100 text-indigo-800 hover:bg-indigo-200 border border-indigo-200'
                          : 'bg-blue-50 text-[#00015c] hover:bg-blue-100 border border-blue-200'
                      }`}
                    >
                      <Repeat className="w-3.5 h-3.5 text-[#0070c0]" />
                      {printData.recurrencia_activa
                        ? `Recurrente · Día ${printData.recurrencia_dia_mes || 15}`
                        : 'Hacer Recurrente'}
                    </button>
                  )}
                  {editingId && (printData?.estatus === 'PENDIENTE' || printData?.estatus === 'VENCIDA' || printData?.estatus === 'PAGADA_PARCIALMENTE') && (
                    <button 
                      type="button"
                      onClick={() => {
                        const isUsd = (printData.moneda || 'MXN').toUpperCase() === 'USD' && Number(printData.monto_usd || 0) > 0;
                        const saldo = isUsd
                          ? Math.max(0, Number((Number(printData.monto_usd) - Number(printData.monto_pagado_usd || 0)).toFixed(2)))
                          : Math.max(0, Number((printData.monto_total - (printData.monto_pagado || 0)).toFixed(2)));
                        setPagoFormData({
                          monto: saldo.toString(),
                          tipo_cambio: printData.tipo_cambio_ref ? String(printData.tipo_cambio_ref) : '20.00',
                          fecha: new Date().toISOString().split('T')[0],
                          metodo_pago: printData.medio_pago_habitual || (isUsd ? 'Zelle' : 'Transferencia'),
                          referencia: ''
                        });
                        setIsPagoModalOpen(true);
                      }}
                      className="flex items-center gap-2 px-3 py-1.5 text-sm font-semibold text-emerald-700 bg-emerald-100 hover:bg-emerald-200 rounded-lg transition-colors"
                    >
                      <DollarSign className="w-4 h-4" /> Registrar Abono / Pago
                    </button>
                  )}
                  {editingId && (
                    <button 
                      type="button"
                      onClick={handlePrintInvoice}
                      className="p-2 text-slate-500 hover:text-primary hover:bg-primary/10 rounded-xl transition-colors"
                      title="Descargar PDF"
                    >
                      <Download className="w-5 h-5" />
                    </button>
                  )}
                  {!editingId && (
                    <button 
                      type="button"
                      onClick={handleSaveFavorito}
                      className="p-2 text-amber-500 hover:bg-amber-50 rounded-xl transition-colors"
                      title="Guardar como Favorito (Requiere llenar proveedor, monto y descripción)"
                    >
                      <Star className="w-5 h-5" />
                    </button>
                  )}
                </div>
              </div>
              
              <form onSubmit={async (e) => {
                e.preventDefault();
                setIsLoading(true);
                
                const isUsd = formData.moneda === 'USD';
                const parsedAmount = parseFloat(formData.monto_total) || 0;
                const parsedFx = parseFloat(formData.tipo_cambio_ref) || 20;
                const parsedHoras = formData.horas_trabajadas ? parseFloat(formData.horas_trabajadas) : null;
                const parsedTarifa = formData.tarifa_hora ? parseFloat(formData.tarifa_hora) : null;

                let res;
                if (editingId) {
                  res = await updateCuentaPorPagar(editingId, {
                    proveedor_id: formData.proveedor_id,
                    monto_total: parsedAmount,
                    fecha_vencimiento: formData.fecha_vencimiento,
                    descripcion: formData.descripcion,
                    categoria: formData.categoria,
                    proyecto_id: formData.proyecto_id || undefined,
                    moneda: formData.moneda,
                    monto_usd: isUsd ? parsedAmount : (formData.monto_usd ? parseFloat(formData.monto_usd) : null),
                    tipo_cambio_ref: isUsd ? parsedFx : null,
                    medio_pago_habitual: formData.medio_pago_habitual || undefined,
                    es_monto_variable: formData.es_monto_variable,
                    horas_trabajadas: parsedHoras,
                    tarifa_hora: parsedTarifa,
                    periodo_mes: formData.periodo_mes || null,
                  });
                } else {
                  res = await createCuentaPorPagar({
                    proveedor_id: formData.proveedor_id,
                    monto_total: parsedAmount,
                    fecha_vencimiento: formData.fecha_vencimiento,
                    descripcion: formData.descripcion,
                    categoria: formData.categoria,
                    proyecto_id: formData.proyecto_id || undefined,
                    moneda: formData.moneda,
                    monto_usd: isUsd ? parsedAmount : (formData.monto_usd ? parseFloat(formData.monto_usd) : null),
                    tipo_cambio_ref: isUsd ? parsedFx : null,
                    medio_pago_habitual: formData.medio_pago_habitual || undefined,
                    es_monto_variable: formData.es_monto_variable,
                    horas_trabajadas: parsedHoras,
                    tarifa_hora: parsedTarifa,
                    periodo_mes: formData.periodo_mes || null,
                    es_recurrente: formData.es_recurrente,
                    recurrencia_frecuencia: formData.recurrencia_frecuencia,
                    recurrencia_dia_mes: formData.recurrencia_dia_mes,
                    recurrencia_duracion: formData.recurrencia_duracion,
                    recurrencia_fecha_fin: formData.recurrencia_fecha_fin || null,
                  });
                }
                
                setIsLoading(false);
                if (res.success) {
                  setIsModalOpen(false);
                  setFormData(emptyCxpForm);
                  setEditingId(null);
                  showNotification(editingId ? 'Cuenta por pagar actualizada.' : 'Cuenta por pagar registrada.', 'success');
                } else {
                  showNotification(res.error || 'Error al guardar', 'error');
                }
              }} className="space-y-4 flex-1">
                
                <div>
                  <div className="flex justify-between mb-1">
                    <label className="block text-sm font-medium text-slate-700">Proveedor *</label>
                    <button type="button" onClick={() => setIsProveedorModalOpen(true)} className="text-xs text-primary hover:underline font-semibold">
                      + Crear Nuevo
                    </button>
                  </div>
                  
                  {/* Custom Searchable Dropdown for Proveedor */}
                  <div className="relative">
                    <div 
                      className={`w-full px-4 py-2.5 border rounded-xl flex justify-between items-center bg-white cursor-pointer transition-all ${showProvDropdown ? 'border-primary ring-2 ring-primary/20' : 'border-slate-200 hover:border-primary/50'}`}
                      onClick={() => {
                        setShowProvDropdown(!showProvDropdown);
                        if (showCatDropdown) setShowCatDropdown(false);
                      }}
                    >
                      <span className={formData.proveedor_id ? "text-slate-800 font-medium" : "text-slate-400"}>
                        {formData.proveedor_id 
                          ? proveedores.find(p => p.id === formData.proveedor_id)?.nombre || 'Seleccionar Proveedor'
                          : '-- Seleccionar Proveedor --'}
                      </span>
                      <ChevronDown className="w-4 h-4 text-slate-400" />
                    </div>

                    {showProvDropdown && (
                      <>
                        <div className="fixed inset-0 z-10" onClick={() => setShowProvDropdown(false)}></div>
                        <div className="absolute z-20 w-full mt-1 bg-white border border-slate-200 rounded-xl shadow-xl overflow-hidden">
                          <div className="p-2 border-b border-slate-100 bg-slate-50">
                            <div className="relative">
                              <Search className="w-4 h-4 absolute left-3 top-2.5 text-slate-400" />
                              <input 
                                type="text" 
                                placeholder="Buscar proveedor..."
                                className="w-full pl-9 pr-3 py-1.5 text-sm bg-white border border-slate-200 rounded-lg outline-none focus:border-primary"
                                value={searchProv}
                                onChange={e => setSearchProv(e.target.value)}
                                autoFocus
                              />
                            </div>
                          </div>
                          <div className="max-h-48 overflow-y-auto p-1.5">
                            {proveedores.filter(p => p.nombre.toLowerCase().includes(searchProv.toLowerCase()) || (p.empresa && p.empresa.toLowerCase().includes(searchProv.toLowerCase())) || (p.alias_pago && p.alias_pago.toLowerCase().includes(searchProv.toLowerCase()))).map(p => (
                              <div 
                                key={p.id} 
                                className="px-3 py-2 text-sm hover:bg-primary/5 hover:text-primary cursor-pointer rounded-lg font-medium text-slate-700 flex items-center justify-between gap-2"
                                onClick={() => { 
                                  setFormData({
                                    ...formData,
                                    proveedor_id: p.id,
                                    ...(p.es_consultor && !editingId
                                      ? {
                                          moneda: p.moneda_default || 'USD',
                                          es_monto_variable: true,
                                          tarifa_hora: p.tarifa_hora_default ? String(p.tarifa_hora_default) : formData.tarifa_hora,
                                          medio_pago_habitual: p.medio_pago_default || 'Zelle / ACH',
                                          categoria: formData.categoria || 'Honorarios y Desarrollo',
                                          descripcion: formData.descripcion || `Honorarios ${p.nombre} · ${formData.periodo_mes || currentMonthStr}`,
                                        }
                                      : {}),
                                  }); 
                                  setShowProvDropdown(false); 
                                  setSearchProv(''); 
                                }}
                              >
                                <span>
                                  {p.nombre} {p.empresa && <span className="text-slate-400 font-normal ml-1">({p.empresa})</span>}
                                </span>
                                {p.es_consultor && (
                                  <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-700 border border-emerald-200 shrink-0">
                                    Consultor {p.moneda_default || 'USD'}
                                  </span>
                                )}
                              </div>
                            ))}
                            {proveedores.filter(p => p.nombre.toLowerCase().includes(searchProv.toLowerCase()) || (p.empresa && p.empresa.toLowerCase().includes(searchProv.toLowerCase()))).length === 0 && (
                              <div className="px-3 py-3 text-sm text-center text-slate-500">No se encontró proveedor</div>
                            )}
                          </div>
                        </div>
                      </>
                    )}
                  </div>
                </div>
                
                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1">Concepto / Descripción *</label>
                  <input 
                    type="text"
                    required
                    value={formData.descripcion}
                    onChange={e => setFormData({...formData, descripcion: e.target.value})}
                    placeholder="Ej: Renta de oficina del mes, Compra de insumos..."
                    className="w-full rounded-xl border border-slate-200 px-4 py-2.5 outline-none focus:border-primary focus:ring-2 focus:ring-primary/20 transition-all text-slate-800 bg-white"
                  />
                </div>
                
                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1">Categoría de Gasto *</label>
                  
                  {/* Custom Searchable Dropdown for Categoria */}
                  <div className="relative">
                    <div 
                      className={`w-full px-4 py-2.5 border rounded-xl flex justify-between items-center bg-white cursor-pointer transition-all ${showCatDropdown ? 'border-primary ring-2 ring-primary/20' : 'border-slate-200 hover:border-primary/50'}`}
                      onClick={() => {
                        setShowCatDropdown(!showCatDropdown);
                        if (showProvDropdown) setShowProvDropdown(false);
                      }}
                    >
                      <span className={formData.categoria ? "text-slate-800 font-medium" : "text-slate-400"}>
                        {formData.categoria || '-- Seleccionar Categoría --'}
                      </span>
                      <ChevronDown className="w-4 h-4 text-slate-400" />
                    </div>

                    {showCatDropdown && (
                      <>
                        <div className="fixed inset-0 z-10" onClick={() => setShowCatDropdown(false)}></div>
                        <div className="absolute z-20 w-full mt-1 bg-white border border-slate-200 rounded-xl shadow-xl overflow-hidden">
                          <div className="p-2 border-b border-slate-100 bg-slate-50">
                            <div className="relative">
                              <Search className="w-4 h-4 absolute left-3 top-2.5 text-slate-400" />
                              <input 
                                type="text" 
                                placeholder="Buscar categoría..."
                                className="w-full pl-9 pr-3 py-1.5 text-sm bg-white border border-slate-200 rounded-lg outline-none focus:border-primary"
                                value={searchCat}
                                onChange={e => setSearchCat(e.target.value)}
                                autoFocus
                              />
                            </div>
                          </div>
                          <div className="max-h-48 overflow-y-auto p-1.5">
                            {['Suscripciones SaaS e IA', 'Infraestructura Cloud', 'Honorarios y Desarrollo', 'Nomina', 'Renta y Servicios Oficina', 'Servicios', 'Software', 'Impuestos', 'Operaciones', 'Marketing', 'Otros'].filter(c => c.toLowerCase().includes(searchCat.toLowerCase())).map(cat => (
                              <div 
                                key={cat} 
                                className="px-3 py-2 text-sm hover:bg-primary/5 hover:text-primary cursor-pointer rounded-lg font-medium text-slate-700"
                                onClick={() => { 
                                  setFormData({...formData, categoria: cat}); 
                                  setShowCatDropdown(false); 
                                  setSearchCat(''); 
                                }}
                              >
                                {cat === 'Servicios' ? 'Servicios (Luz, Internet)' : cat === 'Software' ? 'Licencias de Software' : cat === 'Marketing' ? 'Marketing y Ventas' : cat === 'Otros' ? 'Otros Egresos' : cat === 'Nomina' ? 'Nómina' : cat}
                              </div>
                            ))}
                          </div>
                        </div>
                      </>
                    )}
                  </div>
                </div>

                {/* Proyecto Selector (optional) */}
                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1">
                    <span className="flex items-center gap-1.5"><FolderKanban className="w-3.5 h-3.5 text-primary" /> Proyecto Asociado</span>
                  </label>
                  <select
                    value={formData.proyecto_id}
                    onChange={e => setFormData({...formData, proyecto_id: e.target.value})}
                    className="w-full rounded-xl border border-slate-200 px-4 py-2.5 outline-none focus:border-primary focus:ring-2 focus:ring-primary/20 transition-all font-medium text-slate-800 bg-white"
                  >
                    <option value="">-- Sin proyecto --</option>
                    {proyectos.map((p: any) => (
                      <option key={p.id} value={p.id}>{p.codigo ? `${p.codigo} — ` : ''}{p.nombre}</option>
                    ))}
                  </select>
                </div>
                
                {/* Moneda, Medio de Pago y Modalidad Variable (Consultor por Horas) */}
                <div className="rounded-xl border border-emerald-200/80 bg-emerald-50/40 p-3.5 space-y-3">
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div>
                      <label className="block text-[11px] font-bold text-slate-700 mb-1">Moneda *</label>
                      <div className="grid grid-cols-2 gap-1.5">
                        {(['MXN', 'USD'] as const).map((cur) => (
                          <button
                            key={cur}
                            type="button"
                            onClick={() => setFormData({ ...formData, moneda: cur })}
                            className={`py-1.5 rounded-lg text-xs font-extrabold border transition-colors ${
                              formData.moneda === cur
                                ? cur === 'USD'
                                  ? 'bg-emerald-600 text-white border-emerald-600'
                                  : 'bg-[#00015c] text-white border-[#00015c]'
                                : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                            }`}
                          >
                            {cur}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div>
                      <label className="block text-[11px] font-bold text-slate-700 mb-1">Medio de Pago</label>
                      <select
                        value={formData.medio_pago_habitual}
                        onChange={(e) => setFormData({ ...formData, medio_pago_habitual: e.target.value })}
                        className="w-full px-2.5 py-1.5 text-xs font-semibold border border-slate-200 rounded-lg bg-white outline-none focus:border-primary"
                      >
                        <option value="">Seleccionar...</option>
                        <option value="Zelle">Zelle (USD)</option>
                        <option value="Transferencia ACH">Transferencia ACH (USD)</option>
                        <option value="Zelle / Transferencia ACH">Zelle / ACH (USD)</option>
                        <option value="Transferencia SPEI">Transferencia SPEI (MXN)</option>
                        <option value="Tarjeta Mercado Pago">Tarjeta Mercado Pago</option>
                        <option value="PayPal">PayPal</option>
                        <option value="Wire / Internacional">Wire Internacional</option>
                      </select>
                    </div>

                    <div>
                      <label className="block text-[11px] font-bold text-slate-700 mb-1">Mes de Servicio</label>
                      <input
                        type="month"
                        value={formData.periodo_mes}
                        onChange={(e) => setFormData({ ...formData, periodo_mes: e.target.value })}
                        className="w-full px-2.5 py-1.5 text-xs font-semibold border border-slate-200 rounded-lg bg-white outline-none focus:border-primary"
                      />
                    </div>
                  </div>

                  {/* Switch Consultor / Pago Variable por Horas */}
                  <div className="flex items-center justify-between gap-2 pt-2 border-t border-emerald-200/70">
                    <div>
                      <div className="text-xs font-extrabold text-emerald-900 flex items-center gap-1.5">
                        <Users className="w-3.5 h-3.5 text-emerald-600" />
                        Consultor Mensual Variable (por horas · abonos parciales)
                      </div>
                      <p className="text-[10px] text-slate-600">
                        Ideal para Joel, Adonis, Deproinf: calcula horas × tarifa y abona en varios Zelle/ACH.
                      </p>
                    </div>
                    <label className="relative inline-flex items-center cursor-pointer shrink-0">
                      <input
                        type="checkbox"
                        checked={formData.es_monto_variable}
                        onChange={(e) => setFormData({ ...formData, es_monto_variable: e.target.checked })}
                        className="sr-only peer"
                      />
                      <div className="w-10 h-5 bg-slate-300 rounded-full peer peer-checked:bg-emerald-600 after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:rounded-full after:h-4 after:w-4 after:transition-all peer-checked:after:translate-x-5" />
                    </label>
                  </div>

                  {formData.es_monto_variable && (
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 pt-1">
                      <div>
                        <label className="block text-[10px] font-bold uppercase text-slate-600 mb-1">Horas del mes</label>
                        <input
                          type="number"
                          step="0.5"
                          min="0"
                          value={formData.horas_trabajadas}
                          onChange={(e) => {
                            const h = e.target.value;
                            const hNum = parseFloat(h);
                            const tNum = parseFloat(formData.tarifa_hora);
                            setFormData({
                              ...formData,
                              horas_trabajadas: h,
                              ...(!isNaN(hNum) && !isNaN(tNum) && hNum > 0 && tNum > 0
                                ? { monto_total: (hNum * tNum).toFixed(2) }
                                : {}),
                            });
                          }}
                          placeholder="Ej. 125"
                          className="w-full px-2.5 py-1.5 text-xs font-bold border border-slate-200 rounded-lg bg-white outline-none focus:border-emerald-500"
                        />
                      </div>
                      <div>
                        <label className="block text-[10px] font-bold uppercase text-slate-600 mb-1">
                          Tarifa / hora ({formData.moneda})
                        </label>
                        <input
                          type="number"
                          step="0.01"
                          min="0"
                          value={formData.tarifa_hora}
                          onChange={(e) => {
                            const t = e.target.value;
                            const hNum = parseFloat(formData.horas_trabajadas);
                            const tNum = parseFloat(t);
                            setFormData({
                              ...formData,
                              tarifa_hora: t,
                              ...(!isNaN(hNum) && !isNaN(tNum) && hNum > 0 && tNum > 0
                                ? { monto_total: (hNum * tNum).toFixed(2) }
                                : {}),
                            });
                          }}
                          placeholder="Ej. 40"
                          className="w-full px-2.5 py-1.5 text-xs font-bold border border-slate-200 rounded-lg bg-white outline-none focus:border-emerald-500"
                        />
                      </div>
                      {formData.moneda === 'USD' && (
                        <div>
                          <label className="block text-[10px] font-bold uppercase text-slate-600 mb-1">
                            T.C. Referencia (MXN)
                          </label>
                          <input
                            type="number"
                            step="0.01"
                            min="1"
                            value={formData.tipo_cambio_ref}
                            onChange={(e) => setFormData({ ...formData, tipo_cambio_ref: e.target.value })}
                            className="w-full px-2.5 py-1.5 text-xs font-mono font-bold border border-slate-200 rounded-lg bg-white outline-none focus:border-emerald-500"
                          />
                        </div>
                      )}
                    </div>
                  )}
                </div>

                <div className={`grid gap-4 ${formData.moneda === 'USD' && !formData.es_monto_variable ? 'grid-cols-3' : 'grid-cols-2'}`}>
                  <div>
                    <label className="block text-sm font-medium text-slate-700 mb-1">
                      Monto Total ({formData.moneda}) *
                    </label>
                    <div className="relative">
                      <DollarSign className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                      <input 
                        type="number" 
                        required
                        step="0.01"
                        min="0"
                        value={formData.monto_total}
                        onChange={e => setFormData({...formData, monto_total: e.target.value})}
                        className="w-full pl-9 pr-4 py-2.5 border border-slate-200 rounded-xl focus:ring-2 focus:ring-primary/20 focus:border-primary outline-none transition-all font-bold"
                        placeholder={formData.moneda === 'USD' ? '5000.00' : '0.00'}
                      />
                    </div>
                    {formData.moneda === 'USD' && Number(formData.monto_total) > 0 && (
                      <p className="text-[10px] text-slate-500 mt-1">
                        Equiv. aprox: ${(Number(formData.monto_total) * (parseFloat(formData.tipo_cambio_ref) || 20)).toLocaleString('en-US', { minimumFractionDigits: 2 })} MXN
                      </p>
                    )}
                  </div>
                  {formData.moneda === 'USD' && !formData.es_monto_variable && (
                    <div>
                      <label className="block text-sm font-medium text-slate-700 mb-1">T.C. Ref (MXN)</label>
                      <input
                        type="number"
                        step="0.01"
                        min="1"
                        value={formData.tipo_cambio_ref}
                        onChange={(e) => setFormData({ ...formData, tipo_cambio_ref: e.target.value })}
                        className="w-full px-3 py-2.5 border border-slate-200 rounded-xl font-mono font-bold text-sm"
                      />
                    </div>
                  )}
                  <div>
                    <label className="block text-sm font-medium text-slate-700 mb-1">Vencimiento</label>
                    <div className="relative">
                      <Calendar className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                      <input 
                        type="date" 
                        value={formData.fecha_vencimiento}
                        onChange={e => setFormData({...formData, fecha_vencimiento: e.target.value})}
                        className="w-full pl-9 pr-4 py-2.5 border border-slate-200 rounded-xl focus:ring-2 focus:ring-primary/20 focus:border-primary outline-none transition-all font-medium text-sm"
                      />
                    </div>
                  </div>
                </div>

                {/* Historial de Abonos / Pagos Parciales (cuando se edita una CXP con pagos) */}
                {editingId && printData && Array.isArray(printData.pagos_parciales) && printData.pagos_parciales.length > 0 && (
                  <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-extrabold text-slate-800 flex items-center gap-1.5">
                        <Receipt className="w-3.5 h-3.5 text-emerald-600" />
                        Historial de Abonos Conciliados ({printData.pagos_parciales.length})
                      </span>
                      {(printData.moneda || 'MXN').toUpperCase() === 'USD' && Number(printData.monto_usd || 0) > 0 && (
                        <span className="text-[11px] font-bold text-emerald-700">
                          ${Number(printData.monto_pagado_usd || 0).toLocaleString('en-US', { minimumFractionDigits: 2 })} / ${Number(printData.monto_usd).toLocaleString('en-US', { minimumFractionDigits: 2 })} USD
                        </span>
                      )}
                    </div>
                    <div className="divide-y divide-slate-200/70 max-h-36 overflow-y-auto">
                      {printData.pagos_parciales.map((p: any, i: number) => (
                        <div key={p.id || i} className="py-1.5 flex items-center justify-between gap-2 text-xs">
                          <div>
                            <span className="font-semibold text-slate-800">
                              {new Date(p.fecha).toLocaleDateString('es-MX')} · {p.fuente_pago || p.metodo_pago || 'Transferencia'}
                            </span>
                            {p.referencia && (
                              <span className="block text-[10px] font-mono text-slate-500 truncate max-w-[260px]">
                                {p.referencia}
                              </span>
                            )}
                          </div>
                          <div className="text-right shrink-0">
                            {p.monto_usd ? (
                              <>
                                <span className="font-bold text-emerald-700 block">
                                  ${Number(p.monto_usd).toLocaleString('en-US', { minimumFractionDigits: 2 })} USD
                                </span>
                                <span className="text-[10px] text-slate-500">
                                  ${Number(p.monto).toLocaleString('en-US', { minimumFractionDigits: 2 })} MXN{p.tipo_cambio ? ` @ ${p.tipo_cambio}` : ''}
                                </span>
                              </>
                            ) : (
                              <span className="font-bold text-emerald-700">
                                ${Number(p.monto).toLocaleString('en-US', { minimumFractionDigits: 2 })} MXN
                              </span>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Switch rápido de Recurrencia al crear una nueva CXP */}
                {!editingId && (
                  <div className="rounded-xl border border-[#0070c0]/25 bg-blue-50/40 p-3.5 space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <div>
                        <div className="text-xs font-extrabold text-[#00015c] flex items-center gap-1.5">
                          <Repeat className="w-3.5 h-3.5 text-[#0070c0]" />
                          Es una Suscripción o Pago Recurrente
                        </div>
                        <p className="text-[11px] text-slate-500">Se programará automáticamente 5 días antes de cada vencimiento.</p>
                      </div>
                      <label className="relative inline-flex items-center cursor-pointer shrink-0">
                        <input
                          type="checkbox"
                          checked={formData.es_recurrente}
                          onChange={(e) => setFormData({ ...formData, es_recurrente: e.target.checked })}
                          className="sr-only peer"
                        />
                        <div className="w-10 h-5 bg-slate-300 rounded-full peer peer-checked:bg-[#0070c0] after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:rounded-full after:h-4 after:w-4 after:transition-all peer-checked:after:translate-x-5" />
                      </label>
                    </div>
                    {formData.es_recurrente && (
                      <div className="grid grid-cols-3 gap-2">
                        <div>
                          <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">Frecuencia</label>
                          <select
                            value={formData.recurrencia_frecuencia}
                            onChange={(e) => setFormData({ ...formData, recurrencia_frecuencia: e.target.value as any })}
                            className="w-full px-2 py-1.5 text-xs font-semibold border border-slate-200 rounded-lg bg-white"
                          >
                            <option value="MENSUAL">Mensual</option>
                            <option value="QUINCENAL">Quincenal</option>
                            <option value="TRIMESTRAL">Trimestral</option>
                            <option value="ANUAL">Anual</option>
                          </select>
                        </div>
                        <div>
                          <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">Día cobro</label>
                          <input
                            type="number"
                            min={1}
                            max={31}
                            value={formData.recurrencia_dia_mes}
                            onChange={(e) => setFormData({ ...formData, recurrencia_dia_mes: Math.min(31, Math.max(1, Number(e.target.value) || 15)) })}
                            className="w-full px-2 py-1.5 text-xs font-mono font-bold border border-slate-200 rounded-lg bg-white"
                          />
                        </div>
                        <div>
                          <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">Duración</label>
                          <select
                            value={formData.recurrencia_duracion}
                            onChange={(e) => setFormData({ ...formData, recurrencia_duracion: e.target.value as any })}
                            className="w-full px-2 py-1.5 text-xs font-semibold border border-slate-200 rounded-lg bg-white"
                          >
                            <option value="INFINITA">Infinita</option>
                            <option value="3_MESES">3 ciclos</option>
                            <option value="6_MESES">6 ciclos</option>
                            <option value="12_MESES">12 ciclos</option>
                            <option value="HASTA_FECHA">Hasta fecha</option>
                          </select>
                        </div>
                      </div>
                    )}
                  </div>
                )}

                <div className="flex gap-3 pt-4 mt-auto">
                  <button 
                    type="button" 
                    onClick={() => { setIsModalOpen(false); setEditingId(null); }}
                    className="flex-1 px-4 py-2 text-slate-600 bg-slate-100 hover:bg-slate-200 rounded-xl font-medium transition-colors"
                  >
                    Cancelar
                  </button>
                  <button 
                    type="submit" 
                    disabled={isLoading || !formData.proveedor_id || !formData.monto_total || !formData.descripcion || (printData && (printData.estatus === 'PAGADA' || printData.estatus === 'CANCELADA'))}
                    className="flex-1 px-4 py-2 text-white bg-primary hover:bg-primary-light rounded-xl font-bold transition-colors shadow-lg shadow-primary/30 disabled:opacity-70 flex items-center justify-center gap-2"
                  >
                    {isLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : (editingId ? 'Guardar Cambios' : 'Registrar Cuenta')}
                  </button>
                </div>
              </form>
            </div>
          </div>
        </div>
      )}

      {/* Modal Registrar Pago / Abono (MXN o USD con T.C.) */}
      {isPagoModalOpen && printData && (() => {
        const isUsdPago = (printData.moneda || 'MXN').toUpperCase() === 'USD' && Number(printData.monto_usd || 0) > 0;
        const saldoPend = isUsdPago
          ? Math.max(0, Number((Number(printData.monto_usd) - Number(printData.monto_pagado_usd || 0)).toFixed(2)))
          : Math.max(0, Number((printData.monto_total - (printData.monto_pagado || 0)).toFixed(2)));
        const montoNum = parseFloat(pagoFormData.monto) || 0;
        const fxNum = parseFloat(pagoFormData.tipo_cambio) || 20;
        const previewMxn = isUsdPago ? montoNum * fxNum : montoNum;

        return (
        <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm z-[60] flex items-center justify-center p-4 animate-in fade-in print:hidden">
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-md overflow-hidden animate-in zoom-in-95 duration-200">
            <div className="p-6 border-b border-slate-100 bg-slate-50/50">
              <h2 className="text-xl font-bold text-slate-800 flex items-center gap-2">
                <DollarSign className="w-5 h-5 text-emerald-600" />
                Registrar Abono / Pago ({isUsdPago ? 'USD' : 'MXN'})
              </h2>
              <p className="text-sm text-slate-500 mt-1">
                Saldo pendiente:{' '}
                <strong className="text-slate-800">
                  ${saldoPend.toLocaleString('en-US', { minimumFractionDigits: 2 })} {isUsdPago ? 'USD' : 'MXN'}
                </strong>
              </p>
            </div>
            
            <form onSubmit={async (e) => {
              e.preventDefault();
              setIsLoading(true);
              
              const res = await registrarPagoParcialCxP(editingId!, {
                monto: isUsdPago ? Number((montoNum * fxNum).toFixed(2)) : montoNum,
                monto_usd: isUsdPago ? montoNum : null,
                tipo_cambio: isUsdPago ? fxNum : null,
                moneda: isUsdPago ? 'USD' : 'MXN',
                fecha: new Date(`${pagoFormData.fecha}T12:00:00`),
                metodo_pago: pagoFormData.metodo_pago,
                fuente_pago: pagoFormData.metodo_pago,
                referencia: pagoFormData.referencia
              });
              
              setIsLoading(false);
              if (res.success) {
                setIsPagoModalOpen(false);
                setIsModalOpen(false);
                setEditingId(null);
                showNotification('Abono registrado con éxito. Egreso creado en módulo contable.', 'success');
              } else {
                showNotification(res.error || 'Error al registrar pago', 'error');
              }
            }} className="p-6 space-y-4">
              
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1">
                    Monto a Abonar ({isUsdPago ? 'USD' : 'MXN'}) *
                  </label>
                  <div className="relative">
                    <DollarSign className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input 
                      type="number" 
                      required
                      step="0.01"
                      min="0.01"
                      value={pagoFormData.monto}
                      onChange={e => setPagoFormData({...pagoFormData, monto: e.target.value})}
                      className="w-full pl-9 pr-4 py-2 border border-slate-200 rounded-xl focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500 outline-none transition-all font-bold"
                    />
                  </div>
                </div>
                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1">Fecha *</label>
                  <input 
                    type="date" 
                    required
                    value={pagoFormData.fecha}
                    onChange={e => setPagoFormData({...pagoFormData, fecha: e.target.value})}
                    className="w-full px-4 py-2 border border-slate-200 rounded-xl focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500 outline-none transition-all text-sm font-medium"
                  />
                </div>
              </div>

              {isUsdPago && (
                <div className="p-3 rounded-xl bg-blue-50/70 border border-blue-200 flex items-center justify-between gap-3">
                  <div className="w-36">
                    <label className="block text-[10px] font-bold uppercase text-[#00015c] mb-1">Tipo de Cambio (MXN/USD)</label>
                    <input
                      type="number"
                      required
                      step="0.0001"
                      min="1"
                      value={pagoFormData.tipo_cambio}
                      onChange={e => setPagoFormData({ ...pagoFormData, tipo_cambio: e.target.value })}
                      className="w-full px-2.5 py-1.5 bg-white border border-blue-200 rounded-lg text-xs font-mono font-bold"
                    />
                  </div>
                  <div className="text-right">
                    <span className="block text-[10px] font-semibold text-slate-500">Se registra en flujo MXN:</span>
                    <span className="text-base font-black text-[#0070c0]">
                      ${previewMxn.toLocaleString('en-US', { minimumFractionDigits: 2 })} MXN
                    </span>
                    <span className="block text-[10px] font-semibold text-emerald-700">
                      Resta: ${Math.max(0, saldoPend - montoNum).toLocaleString('en-US', { minimumFractionDigits: 2 })} USD
                    </span>
                  </div>
                </div>
              )}

              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">Método de Pago *</label>
                <select 
                  required
                  value={pagoFormData.metodo_pago}
                  onChange={e => setPagoFormData({...pagoFormData, metodo_pago: e.target.value})}
                  className="w-full px-4 py-2 border border-slate-200 rounded-xl focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500 outline-none transition-all font-medium bg-white"
                >
                  <option value="Zelle">Zelle (USD)</option>
                  <option value="Transferencia ACH">Transferencia ACH (USD)</option>
                  <option value="Wire Transfer">Wire Transfer</option>
                  <option value="Transferencia">Transferencia SPEI</option>
                  <option value="PayPal">PayPal</option>
                  <option value="Tarjeta">Tarjeta</option>
                  <option value="Efectivo">Efectivo</option>
                  <option value="Otro">Otro</option>
                </select>
              </div>

              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">Referencia / Confirmación (Opcional)</label>
                <input 
                  type="text" 
                  value={pagoFormData.referencia}
                  onChange={e => setPagoFormData({...pagoFormData, referencia: e.target.value})}
                  placeholder="Ej. WFCT22TF7DS8 / Folio Zelle o ACH"
                  className="w-full px-4 py-2 border border-slate-200 rounded-xl focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500 outline-none transition-all font-medium text-sm"
                />
              </div>

              <div className="flex gap-3 pt-4 border-t border-slate-100">
                <button 
                  type="button" 
                  onClick={() => setIsPagoModalOpen(false)}
                  className="flex-1 px-4 py-2.5 text-slate-600 bg-slate-100 hover:bg-slate-200 rounded-xl font-medium transition-colors"
                >
                  Cancelar
                </button>
                <button 
                  type="submit" 
                  disabled={isLoading || !pagoFormData.monto}
                  className="flex-1 px-4 py-2.5 text-white bg-emerald-600 hover:bg-emerald-700 rounded-xl font-bold transition-colors shadow-lg shadow-emerald-600/30 disabled:opacity-70 flex items-center justify-center gap-2"
                >
                  {isLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : 'Confirmar Abono'}
                </button>
              </div>
            </form>
          </div>
        </div>
        );
      })()}

      {/* Proveedor / Consultor Modal */}
      {isProveedorModalOpen && (
        <div className="fixed inset-0 bg-slate-900/50 backdrop-blur-sm z-[60] flex items-center justify-center p-4 animate-in fade-in print:hidden">
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-md p-6 animate-in zoom-in-95 duration-200">
            <h2 className="text-xl font-bold text-slate-800 mb-4 flex items-center gap-2">
              <Users className="w-5 h-5 text-primary" />
              Nuevo Proveedor / Consultor
            </h2>
            <form onSubmit={handleCreateProveedor} className="space-y-3.5">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Nombre del Consultor o Proveedor *</label>
                <input 
                  type="text"
                  required
                  value={newProveedorName}
                  onChange={e => setNewProveedorName(e.target.value)}
                  placeholder="Ej. Joel Calzadilla, Adonis, OpenAI..."
                  className="w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm outline-none focus:border-primary focus:ring-2 focus:ring-primary/20"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Empresa / Razón Social (Opcional)</label>
                <input 
                  type="text"
                  value={newProveedorEmpresa}
                  onChange={e => setNewProveedorEmpresa(e.target.value)}
                  placeholder="Ej. Mendi Global Corp, Deproinf..."
                  className="w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm outline-none focus:border-primary focus:ring-2 focus:ring-primary/20"
                />
              </div>

              <label className="flex items-center gap-2.5 p-3 rounded-xl bg-emerald-50/70 border border-emerald-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={newProveedorEsConsultor}
                  onChange={(e) => setNewProveedorEsConsultor(e.target.checked)}
                  className="w-4 h-4 rounded accent-emerald-600"
                />
                <div>
                  <span className="text-xs font-extrabold text-emerald-900 block">Es Consultor Mensual Variable (Horas / USD)</span>
                  <span className="text-[10px] text-emerald-700">Habilita tarifa/hora, alias de pago Zelle/ACH y abonos parciales.</span>
                </div>
              </label>

              {newProveedorEsConsultor && (
                <div className="space-y-3 p-3 rounded-xl bg-slate-50 border border-slate-200">
                  <div>
                    <label className="block text-[11px] font-bold text-slate-700 mb-1">
                      Alias en Zelle / ACH (para auto-detectar en conciliaciones)
                    </label>
                    <input
                      type="text"
                      value={newProveedorAlias}
                      onChange={(e) => setNewProveedorAlias(e.target.value)}
                      placeholder="Ej. Mendi Global Corp, Jonathan Palacios, Joel"
                      className="w-full rounded-lg border border-slate-200 px-3 py-1.5 text-xs bg-white outline-none focus:border-primary"
                    />
                  </div>
                  <div className="grid grid-cols-3 gap-2">
                    <div>
                      <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">Moneda</label>
                      <select
                        value={newProveedorMoneda}
                        onChange={(e) => setNewProveedorMoneda(e.target.value as 'MXN' | 'USD')}
                        className="w-full px-2 py-1.5 text-xs font-bold border border-slate-200 rounded-lg bg-white"
                      >
                        <option value="USD">USD</option>
                        <option value="MXN">MXN</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">Tarifa / Hr</label>
                      <input
                        type="number"
                        step="0.01"
                        min="0"
                        value={newProveedorTarifa}
                        onChange={(e) => setNewProveedorTarifa(e.target.value)}
                        placeholder="40"
                        className="w-full px-2 py-1.5 text-xs font-bold border border-slate-200 rounded-lg bg-white"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">Medio</label>
                      <input
                        type="text"
                        value={newProveedorMedio}
                        onChange={(e) => setNewProveedorMedio(e.target.value)}
                        placeholder="Zelle / ACH"
                        className="w-full px-2 py-1.5 text-xs border border-slate-200 rounded-lg bg-white"
                      />
                    </div>
                  </div>
                </div>
              )}

              <div className="flex gap-3 pt-2">
                <button 
                  type="button" 
                  onClick={() => setIsProveedorModalOpen(false)}
                  className="flex-1 px-4 py-2 text-slate-600 bg-slate-100 hover:bg-slate-200 rounded-xl font-medium transition-colors"
                >
                  Cancelar
                </button>
                <button 
                  type="submit" 
                  disabled={isLoading || !newProveedorName}
                  className="flex-1 px-4 py-2 text-white bg-primary hover:bg-primary-light rounded-xl font-bold transition-colors disabled:opacity-70 flex items-center justify-center gap-2"
                >
                  {isLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : 'Crear'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal Ajuste Rápido de Horas / Total Mensual del Consultor */}
      {horasModalCuenta && (() => {
        const isUsd = (horasModalCuenta.moneda || 'MXN').toUpperCase() === 'USD';
        const yaPagado = isUsd ? Number(horasModalCuenta.monto_pagado_usd || 0) : Number(horasModalCuenta.monto_pagado || 0);
        const totalNum = parseFloat(horasForm.monto_total_moneda) || 0;
        const nuevoSaldo = Math.max(0, Number((totalNum - yaPagado).toFixed(2)));

        return (
          <div
            className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm z-[75] flex items-center justify-center p-4 animate-in fade-in print:hidden"
            onClick={() => setHorasModalCuenta(null)}
          >
            <div
              className="bg-white rounded-2xl shadow-2xl w-full max-w-md overflow-hidden border border-slate-200"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="px-6 py-4 bg-gradient-to-r from-emerald-700 to-teal-600 text-white flex items-center justify-between">
                <div>
                  <h3 className="text-base font-extrabold flex items-center gap-2">
                    <SlidersHorizontal className="w-4 h-4" />
                    Ajustar Horas y Total del Mes
                  </h3>
                  <p className="text-xs text-emerald-100 mt-0.5">
                    {horasModalCuenta.folio} · {horasModalCuenta.proveedor?.nombre} ({isUsd ? 'USD' : 'MXN'})
                  </p>
                </div>
                <button type="button" onClick={() => setHorasModalCuenta(null)} className="p-1.5 rounded-lg hover:bg-white/15">
                  <X className="w-4 h-4" />
                </button>
              </div>

              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  setIsLoading(true);
                  const res = await ajustarHorasConsultorCxp(horasModalCuenta.id, {
                    horas_trabajadas: horasForm.horas_trabajadas ? parseFloat(horasForm.horas_trabajadas) : null,
                    tarifa_hora: horasForm.tarifa_hora ? parseFloat(horasForm.tarifa_hora) : null,
                    monto_total_moneda: parseFloat(horasForm.monto_total_moneda) || 0,
                    tipo_cambio_ref: isUsd ? parseFloat(horasForm.tipo_cambio_ref) || 20 : null,
                    periodo_mes: horasForm.periodo_mes || null,
                  });
                  setIsLoading(false);
                  if (res.success) {
                    setHorasModalCuenta(null);
                    showNotification('Horas y saldo del mes actualizados correctamente.', 'success');
                  } else {
                    showNotification(res.error || 'Error al ajustar horas', 'error');
                  }
                }}
                className="p-6 space-y-4"
              >
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">Horas Trabajadas</label>
                    <input
                      type="number"
                      step="0.5"
                      min="0"
                      value={horasForm.horas_trabajadas}
                      onChange={(e) => {
                        const h = e.target.value;
                        const hN = parseFloat(h);
                        const tN = parseFloat(horasForm.tarifa_hora);
                        setHorasForm({
                          ...horasForm,
                          horas_trabajadas: h,
                          ...(!isNaN(hN) && !isNaN(tN) && hN > 0 && tN > 0
                            ? { monto_total_moneda: (hN * tN).toFixed(2) }
                            : {}),
                        });
                      }}
                      placeholder="Ej. 125"
                      className="w-full px-3 py-2 border border-slate-200 rounded-xl text-sm font-bold"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">Tarifa / Hr ({isUsd ? 'USD' : 'MXN'})</label>
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      value={horasForm.tarifa_hora}
                      onChange={(e) => {
                        const t = e.target.value;
                        const hN = parseFloat(horasForm.horas_trabajadas);
                        const tN = parseFloat(t);
                        setHorasForm({
                          ...horasForm,
                          tarifa_hora: t,
                          ...(!isNaN(hN) && !isNaN(tN) && hN > 0 && tN > 0
                            ? { monto_total_moneda: (hN * tN).toFixed(2) }
                            : {}),
                        });
                      }}
                      placeholder="Ej. 40"
                      className="w-full px-3 py-2 border border-slate-200 rounded-xl text-sm font-bold"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">
                      Total del Mes ({isUsd ? 'USD' : 'MXN'}) *
                    </label>
                    <input
                      type="number"
                      required
                      step="0.01"
                      min={yaPagado || 0.01}
                      value={horasForm.monto_total_moneda}
                      onChange={(e) => setHorasForm({ ...horasForm, monto_total_moneda: e.target.value })}
                      className="w-full px-3 py-2 border border-emerald-300 rounded-xl text-sm font-extrabold text-emerald-900 bg-emerald-50/40"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">Mes</label>
                    <input
                      type="month"
                      value={horasForm.periodo_mes}
                      onChange={(e) => setHorasForm({ ...horasForm, periodo_mes: e.target.value })}
                      className="w-full px-3 py-2 border border-slate-200 rounded-xl text-xs font-semibold"
                    />
                  </div>
                </div>

                <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 text-xs space-y-1">
                  <div className="flex justify-between">
                    <span className="text-slate-500">Abonos ya conciliados:</span>
                    <span className="font-bold text-emerald-700">
                      ${yaPagado.toLocaleString('en-US', { minimumFractionDigits: 2 })} {isUsd ? 'USD' : 'MXN'}
                    </span>
                  </div>
                  <div className="flex justify-between pt-1 border-t border-slate-200">
                    <span className="font-bold text-slate-700">Nuevo saldo pendiente:</span>
                    <span className="font-extrabold text-amber-700">
                      ${nuevoSaldo.toLocaleString('en-US', { minimumFractionDigits: 2 })} {isUsd ? 'USD' : 'MXN'}
                    </span>
                  </div>
                </div>

                <div className="flex gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => setHorasModalCuenta(null)}
                    className="flex-1 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold"
                  >
                    Cancelar
                  </button>
                  <button
                    type="submit"
                    disabled={isLoading || !horasForm.monto_total_moneda}
                    className="flex-1 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold flex items-center justify-center gap-1.5 disabled:opacity-60"
                  >
                    {isLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : 'Guardar Total del Mes'}
                  </button>
                </div>
              </form>
            </div>
          </div>
        );
      })()}

      {/* Modal Configurar Recurrencia CXP */}
      {recurrenciaCuenta && (
        <div
          className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm z-[75] flex items-center justify-center p-4 animate-in fade-in print:hidden"
          onClick={() => setRecurrenciaCuenta(null)}
        >
          <div
            className="bg-white rounded-2xl shadow-2xl w-full max-w-md overflow-hidden border border-slate-200"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-6 py-4 bg-gradient-to-r from-[#00015c] to-[#0070c0] text-white flex items-center justify-between">
              <div>
                <h3 className="text-base font-extrabold flex items-center gap-2">
                  <Repeat className="w-4 h-4 text-[#58b7ff]" />
                  Cuenta por Pagar Recurrente
                </h3>
                <p className="text-xs text-blue-100 mt-0.5">
                  {recurrenciaCuenta.folio} · {recurrenciaCuenta.proveedor?.nombre} · {formatCurrency(recurrenciaCuenta.monto_total)}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setRecurrenciaCuenta(null)}
                className="p-1.5 rounded-lg hover:bg-white/15 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form
              onSubmit={async (e) => {
                e.preventDefault();
                setIsLoading(true);
                const res = await configurarRecurrenciaCxp(recurrenciaCuenta.id, {
                  activa: recurrenciaForm.activa,
                  frecuencia: recurrenciaForm.frecuencia,
                  dia_mes: recurrenciaForm.dia_mes,
                  duracion: recurrenciaForm.duracion,
                  fecha_fin: recurrenciaForm.fecha_fin || null,
                  es_monto_variable: recurrenciaForm.es_monto_variable,
                  programar_proximo_ahora: recurrenciaForm.programar_proximo_ahora,
                });
                setIsLoading(false);
                if (res.success) {
                  setRecurrenciaCuenta(null);
                  showNotification(
                    recurrenciaForm.activa
                      ? `Recurrencia CXP activada: día ${recurrenciaForm.dia_mes} (${recurrenciaForm.frecuencia})${res.nextFolio ? ` · Próxima creada: ${res.nextFolio}` : ''}.`
                      : 'Recurrencia desactivada. Ya no se autogenerará esta suscripción/cuenta.',
                    'success'
                  );
                } else {
                  showNotification(res.error || 'Error al guardar recurrencia', 'error');
                }
              }}
              className="p-6 space-y-4"
            >
              <div className="flex items-center justify-between p-3.5 rounded-xl bg-slate-50 border border-slate-200">
                <div>
                  <div className="text-sm font-bold text-slate-900">Autoprogramar cada ciclo</div>
                  <div className="text-xs text-slate-500">
                    Apágalo en cualquier momento si cancelas esta herramienta o servicio.
                  </div>
                </div>
                <label className="relative inline-flex items-center cursor-pointer shrink-0 ml-3">
                  <input
                    type="checkbox"
                    checked={recurrenciaForm.activa}
                    onChange={(e) => setRecurrenciaForm({ ...recurrenciaForm, activa: e.target.checked })}
                    className="sr-only peer"
                  />
                  <div className="w-11 h-6 bg-slate-300 rounded-full peer peer-checked:bg-[#0070c0] after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:after:translate-x-full" />
                </label>
              </div>

              {recurrenciaForm.activa && (
                <>
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-bold text-slate-700 mb-1">Frecuencia</label>
                      <select
                        value={recurrenciaForm.frecuencia}
                        onChange={(e) => setRecurrenciaForm({ ...recurrenciaForm, frecuencia: e.target.value as any })}
                        className="w-full px-3 py-2 border border-slate-200 rounded-xl text-xs font-semibold bg-white"
                      >
                        <option value="MENSUAL">Mensual</option>
                        <option value="QUINCENAL">Quincenal (15 y 30)</option>
                        <option value="TRIMESTRAL">Trimestral</option>
                        <option value="ANUAL">Anual</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-bold text-slate-700 mb-1">Día del mes (1-31)</label>
                      <input
                        type="number"
                        min={1}
                        max={31}
                        required
                        value={recurrenciaForm.dia_mes}
                        onChange={(e) => setRecurrenciaForm({ ...recurrenciaForm, dia_mes: Number(e.target.value) || 15 })}
                        className="w-full px-3 py-2 border border-slate-200 rounded-xl text-xs font-bold font-mono"
                      />
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5">
                    <span className="text-[11px] font-semibold text-slate-500">Atajos:</span>
                    {[1, 15, 30].map((d) => (
                      <button
                        key={d}
                        type="button"
                        onClick={() => setRecurrenciaForm({ ...recurrenciaForm, dia_mes: d })}
                        className={`px-2.5 py-1 rounded-full text-[11px] font-bold border cursor-pointer transition-colors ${
                          recurrenciaForm.dia_mes === d
                            ? 'bg-[#00015c] text-white border-[#00015c]'
                            : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
                        }`}
                      >
                        Día {d}
                      </button>
                    ))}
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">Duración</label>
                    <select
                      value={recurrenciaForm.duracion}
                      onChange={(e) => setRecurrenciaForm({ ...recurrenciaForm, duracion: e.target.value as any })}
                      className="w-full px-3 py-2 border border-slate-200 rounded-xl text-xs font-semibold bg-white"
                    >
                      <option value="INFINITA">Infinita (hasta que yo la apague)</option>
                      <option value="3_MESES">Por 3 ciclos</option>
                      <option value="6_MESES">Por 6 ciclos</option>
                      <option value="12_MESES">Por 12 ciclos</option>
                      <option value="HASTA_FECHA">Hasta fecha límite</option>
                    </select>
                  </div>

                  {recurrenciaForm.duracion === 'HASTA_FECHA' && (
                    <div>
                      <label className="block text-xs font-bold text-slate-700 mb-1">Fecha límite</label>
                      <input
                        type="date"
                        required
                        value={recurrenciaForm.fecha_fin}
                        onChange={(e) => setRecurrenciaForm({ ...recurrenciaForm, fecha_fin: e.target.value })}
                        className="w-full px-3 py-2 border border-slate-200 rounded-xl text-xs font-semibold"
                      />
                    </div>
                  )}

                  <label className="flex items-center gap-2 text-xs font-semibold text-emerald-900 bg-emerald-50/70 border border-emerald-200 rounded-xl p-3 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={recurrenciaForm.es_monto_variable}
                      onChange={(e) => setRecurrenciaForm({ ...recurrenciaForm, es_monto_variable: e.target.checked })}
                      className="w-4 h-4 rounded accent-emerald-600"
                    />
                    <span>Monto Variable por Horas (Consultor: al generar cada mes deja las horas listas para confirmar)</span>
                  </label>

                  <label className="flex items-center gap-2 text-xs font-semibold text-[#00015c] bg-blue-50/70 border border-blue-200 rounded-xl p-3 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={recurrenciaForm.programar_proximo_ahora}
                      onChange={(e) => setRecurrenciaForm({ ...recurrenciaForm, programar_proximo_ahora: e.target.checked })}
                      className="w-4 h-4 rounded accent-[#0070c0]"
                    />
                    <span>Programar ya mismo el próximo vencimiento como Pendiente</span>
                  </label>
                </>
              )}

              <div className="flex gap-2 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setRecurrenciaCuenta(null)}
                  className="flex-1 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={isLoading}
                  className="flex-1 py-2.5 rounded-xl bg-[#00015c] hover:bg-[#0070c0] text-white text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-60"
                >
                  {isLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : 'Guardar Recurrencia'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Bloque imprimible de factura (oculto en pantalla) */}
      <div className="hidden print:block p-8 print-invoice-wrapper">
        {printData && (
          <div className="space-y-6">
            <div className="border-b-2 border-slate-200 pb-6 mb-6">
              <h1 className="text-4xl font-bold text-slate-900 mb-2">CUENTA POR PAGAR {printData.folio}</h1>
              <div className="flex justify-between items-start mt-8">
                <div>
                  <h3 className="text-sm font-bold text-slate-500 uppercase tracking-wider mb-2">A favor de:</h3>
                  <p className="text-xl font-bold text-slate-800">{printData.proveedor.nombre}</p>
                  {printData.proveedor.empresa && <p className="text-slate-600">{printData.proveedor.empresa}</p>}
                </div>
                <div className="text-right">
                  <div className="mb-2">
                    <span className="text-sm font-bold text-slate-500 uppercase tracking-wider">Fecha de Emisión:</span>
                    <p className="font-medium text-slate-800">{new Date(printData.fecha_emision).toLocaleDateString()}</p>
                  </div>
                  {printData.fecha_vencimiento && (
                    <div>
                      <span className="text-sm font-bold text-slate-500 uppercase tracking-wider">Fecha de Vencimiento:</span>
                      <p className="font-medium text-slate-800">{new Date(printData.fecha_vencimiento).toLocaleDateString()}</p>
                    </div>
                  )}
                </div>
              </div>
            </div>

            <table className="w-full mb-8">
              <thead>
                <tr className="border-b-2 border-slate-200 text-left">
                  <th className="py-3 text-slate-600 font-semibold">Concepto</th>
                  <th className="py-3 text-right text-slate-600 font-semibold">Total</th>
                </tr>
              </thead>
              <tbody>
                <tr className="border-b border-slate-100">
                  <td className="py-4 text-slate-800 font-medium">{printData.descripcion || 'Sin descripción'}</td>
                  <td className="py-4 text-right text-slate-800 font-bold">{formatCurrency(printData.monto_total)}</td>
                </tr>
              </tbody>
            </table>

            <div className="flex justify-end">
              <div className="w-64">
                <div className="flex justify-between py-2 text-lg font-bold">
                  <span>TOTAL:</span>
                  <span className="text-primary">{formatCurrency(printData.monto_total)}</span>
                </div>
              </div>
            </div>
            
            <div className="mt-16 pt-8 border-t border-slate-200 text-center text-sm text-slate-500">
              <p>Estatus de Documento: <strong className="uppercase">{printData.estatus}</strong></p>
              <p className="mt-2">Registro de Cuentas por Pagar Interno.</p>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
