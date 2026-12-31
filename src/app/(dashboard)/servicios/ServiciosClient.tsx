'use client';

import React, { useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  Wrench,
  Plus,
  Search,
  Building2,
  Repeat,
  Zap,
  Clock,
  Receipt,
  CheckCircle2,
  AlertCircle,
  Edit2,
  Trash2,
  ArrowRightLeft,
  X,
  Loader2,
  ChevronDown,
  ChevronUp,
  ExternalLink,
  FolderKanban,
  DollarSign,
} from 'lucide-react';
import {
  createServicioCliente,
  updateServicioCliente,
  updateServicioEstado,
  deleteServicioCliente,
  convertirProyectoAServicio,
} from './actions';

const TIPOS_SERVICIO = [
  'Soporte Técnico / Reparación',
  'Publicidad / Ads (Google & Meta)',
  'Redes Sociales / Contenido',
  'Hosting, Dominio y Backup',
  'Mantenimiento de Software',
  'Staffing / Consultoría Mensual',
  'Capacitación / Asesoría',
  'Otro Servicio',
];

const MODALIDAD_META: Record<
  string,
  { label: string; color: string; icon: React.ComponentType<{ className?: string }> }
> = {
  RECURRENTE: {
    label: 'Recurrente',
    color: 'bg-sky-50 text-sky-700 border-sky-200',
    icon: Repeat,
  },
  PUNTUAL: {
    label: 'Puntual / Independiente',
    color: 'bg-amber-50 text-amber-700 border-amber-200',
    icon: Zap,
  },
  BOLSA_HORAS: {
    label: 'Bolsa de Horas / Póliza',
    color: 'bg-violet-50 text-violet-700 border-violet-200',
    icon: Clock,
  },
};

const ESTADO_META: Record<string, { label: string; color: string }> = {
  ACTIVO: { label: 'Activo', color: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
  EN_CURSO: { label: 'En curso', color: 'bg-blue-50 text-blue-700 border-blue-200' },
  PAUSADO: { label: 'Pausado', color: 'bg-amber-50 text-amber-700 border-amber-200' },
  COMPLETADO: { label: 'Completado', color: 'bg-slate-100 text-slate-700 border-slate-200' },
  CANCELADO: { label: 'Cancelado', color: 'bg-rose-50 text-rose-700 border-rose-200' },
};

const EMPTY_FORM = {
  cliente_id: '',
  nombre: '',
  tipo: 'Soporte Técnico / Reparación',
  modalidad: 'PUNTUAL' as 'RECURRENTE' | 'PUNTUAL' | 'BOLSA_HORAS',
  estado: 'ACTIVO' as 'ACTIVO' | 'EN_CURSO' | 'PAUSADO' | 'COMPLETADO' | 'CANCELADO',
  moneda: 'MXN',
  monto_estimado: '',
  fecha_inicio: new Date().toISOString().split('T')[0],
  fecha_fin: '',
  producto_servicio_id: '',
  descripcion: '',
  notas: '',
};

export default function ServiciosClient({
  servicios,
  clientes,
  productos,
  proyectos,
}: {
  servicios: any[];
  clientes: any[];
  productos: any[];
  proyectos: any[];
}) {
  const router = useRouter();
  const [search, setSearch] = useState('');
  const [clienteFilter, setClienteFilter] = useState('ALL');
  const [modalidadFilter, setModalidadFilter] = useState<'ALL' | 'RECURRENTE' | 'PUNTUAL' | 'BOLSA_HORAS'>('ALL');
  const [estadoFilter, setEstadoFilter] = useState('ALL');
  const [expandedId, setExpandedId] = useState<string | null>(null);

  // Modal Crear / Editar Servicio
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState(EMPTY_FORM);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  // Modal Migrar Proyecto → Servicio
  const [isMigrateOpen, setIsMigrateOpen] = useState(false);
  const [migrateProyectoId, setMigrateProyectoId] = useState('');
  const [migrateTipo, setMigrateTipo] = useState('Publicidad / Ads (Google & Meta)');
  const [migrateModalidad, setMigrateModalidad] = useState<'RECURRENTE' | 'PUNTUAL' | 'BOLSA_HORAS'>('RECURRENTE');
  const [migrateDeleteOld, setMigrateDeleteOld] = useState(false);
  const [migrating, setMigrating] = useState(false);

  // Toast
  const [toast, setToast] = useState<{ msg: string; type: 'success' | 'error' } | null>(null);
  const notify = (msg: string, type: 'success' | 'error' = 'success') => {
    setToast({ msg, type });
    setTimeout(() => setToast(null), 5000);
  };

  const formatMoney = (amount: number, currency = 'MXN') =>
    new Intl.NumberFormat('es-MX', {
      style: 'currency',
      currency: currency === 'USD' ? 'USD' : 'MXN',
      minimumFractionDigits: 2,
    }).format(amount || 0);

  const filteredServicios = useMemo(() => {
    const q = search.trim().toLowerCase();
    return servicios.filter((s) => {
      if (clienteFilter !== 'ALL' && s.cliente_id !== clienteFilter) return false;
      if (modalidadFilter !== 'ALL' && s.modalidad !== modalidadFilter) return false;
      if (estadoFilter !== 'ALL' && s.estado !== estadoFilter) return false;
      if (!q) return true;
      return [s.codigo, s.nombre, s.tipo, s.descripcion, s.cliente?.nombre, s.cliente?.empresa]
        .filter(Boolean)
        .some((v) => String(v).toLowerCase().includes(q));
    });
  }, [servicios, search, clienteFilter, modalidadFilter, estadoFilter]);

  const kpis = useMemo(() => {
    const activos = servicios.filter((s) => s.estado === 'ACTIVO' || s.estado === 'EN_CURSO').length;
    const recurrentes = servicios.filter((s) => s.modalidad === 'RECURRENTE').length;
    const puntuales = servicios.filter((s) => s.modalidad === 'PUNTUAL').length;

    let totalFacturadoMxn = 0;
    let totalPendienteMxn = 0;
    let totalFacturas = 0;

    for (const s of servicios) {
      for (const f of s.facturas || []) {
        if (f.estatus === 'CANCELADA' || f.estatus_cfdi === 'CANCELADO') continue;
        totalFacturas += 1;
        const factor = f.es_usa && f.monto_mxn_estimado && f.monto_total > 0 ? f.monto_mxn_estimado / f.monto_total : 1;
        totalFacturadoMxn += (f.monto_total || 0) * factor;
        const pend = Math.max(0, (f.monto_total || 0) - (f.monto_pagado || 0));
        totalPendienteMxn += pend * factor;
      }
    }

    return { activos, recurrentes, puntuales, totalFacturadoMxn, totalPendienteMxn, totalFacturas };
  }, [servicios]);

  const selectedMigrateProyecto = useMemo(
    () => proyectos.find((p) => p.id === migrateProyectoId) || null,
    [proyectos, migrateProyectoId]
  );

  const openCreateModal = () => {
    setEditingId(null);
    setForm(EMPTY_FORM);
    setFormError(null);
    setIsModalOpen(true);
  };

  const openEditModal = (s: any) => {
    setEditingId(s.id);
    setForm({
      cliente_id: s.cliente_id || '',
      nombre: s.nombre || '',
      tipo: s.tipo || 'Soporte Técnico / Reparación',
      modalidad: s.modalidad || 'PUNTUAL',
      estado: s.estado || 'ACTIVO',
      moneda: s.moneda || 'MXN',
      monto_estimado: s.monto_estimado != null ? String(s.monto_estimado) : '',
      fecha_inicio: s.fecha_inicio ? String(s.fecha_inicio).slice(0, 10) : '',
      fecha_fin: s.fecha_fin ? String(s.fecha_fin).slice(0, 10) : '',
      producto_servicio_id: s.producto_servicio_id || '',
      descripcion: s.descripcion || '',
      notas: s.notas || '',
    });
    setFormError(null);
    setIsModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    if (!form.cliente_id) {
      setFormError('Selecciona el cliente al que pertenece este servicio.');
      return;
    }
    if (!form.nombre.trim()) {
      setFormError('Escribe el nombre del servicio.');
      return;
    }
    setSaving(true);
    const payload = {
      cliente_id: form.cliente_id,
      nombre: form.nombre.trim(),
      tipo: form.tipo,
      modalidad: form.modalidad,
      estado: form.estado,
      moneda: form.moneda,
      monto_estimado: form.monto_estimado ? parseFloat(form.monto_estimado) : null,
      fecha_inicio: form.fecha_inicio || null,
      fecha_fin: form.fecha_fin || null,
      producto_servicio_id: form.producto_servicio_id || null,
      descripcion: form.descripcion || null,
      notas: form.notas || null,
    };

    const res = editingId
      ? await updateServicioCliente(editingId, payload)
      : await createServicioCliente(payload);

    setSaving(false);
    if (res.success) {
      setIsModalOpen(false);
      notify(editingId ? 'Servicio actualizado correctamente.' : 'Servicio creado y listo para asociarse en Facturación.');
      router.refresh();
    } else {
      setFormError(res.error || 'Error al guardar el servicio.');
    }
  };

  const handleStatusChange = async (id: string, estado: any) => {
    const res = await updateServicioEstado(id, estado);
    if (res.success) {
      notify('Estatus actualizado.');
      router.refresh();
    } else {
      notify(res.error || 'No se pudo actualizar estatus.', 'error');
    }
  };

  const handleDelete = async (s: any) => {
    if (!window.confirm(`¿Eliminar el servicio "${s.codigo ? `${s.codigo} — ` : ''}${s.nombre}"?`)) return;
    const res = await deleteServicioCliente(s.id);
    if (res.success) {
      notify('Servicio eliminado.');
      router.refresh();
    } else {
      notify(res.error || 'No se pudo eliminar el servicio.', 'error');
    }
  };

  const handleMigrate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!migrateProyectoId) return;
    setMigrating(true);
    const res: any = await convertirProyectoAServicio({
      proyecto_id: migrateProyectoId,
      tipo: migrateTipo,
      modalidad: migrateModalidad,
      eliminar_proyecto_si_vacio: migrateDeleteOld,
    });
    setMigrating(false);
    if (res.success) {
      setIsMigrateOpen(false);
      setMigrateProyectoId('');
      setMigrateDeleteOld(false);
      notify(
        `Convertido a ${res.servicio?.codigo}: ${res.facturasMigradas} factura(s) y ${res.movimientosMigrados} movimiento(s) reasociados automáticamente.`
      );
      router.refresh();
    } else {
      notify(res.error || 'Error al convertir el proyecto.', 'error');
    }
  };

  return (
    <div className="space-y-6 pb-10">
      {/* Toast global */}
      {toast && (
        <div
          className={`fixed top-5 right-5 z-[100] max-w-md px-4 py-3 rounded-xl shadow-xl border text-sm font-semibold flex items-center gap-2.5 animate-in fade-in slide-in-from-top-3 ${
            toast.type === 'error'
              ? 'bg-rose-50 border-rose-200 text-rose-800'
              : 'bg-emerald-50 border-emerald-200 text-emerald-800'
          }`}
        >
          {toast.type === 'error' ? (
            <AlertCircle className="w-4 h-4 shrink-0 text-rose-600" />
          ) : (
            <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-600" />
          )}
          <span>{toast.msg}</span>
        </div>
      )}

      {/* Header */}
      <div className="flex flex-col lg:flex-row justify-between items-start lg:items-center gap-4">
        <div>
          <div className="flex items-center gap-2.5">
            <span className="p-2 rounded-xl bg-gradient-to-br from-[#00015c] to-[#0070c0] text-white shadow-sm">
              <Wrench className="w-5 h-5" />
            </span>
            <h1 className="text-3xl font-bold text-[#00015c] tracking-tight">Servicios por Cliente</h1>
          </div>
          <p className="text-slate-500 mt-1 text-sm">
            Administra servicios recurrentes, pólizas y trabajos puntuales (soporte, reparaciones, Ads, hosting, staffing) siempre asociados a un cliente y listos para facturar.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {proyectos.length > 0 && (
            <button
              type="button"
              onClick={() => setIsMigrateOpen(true)}
              className="px-4 py-2.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 font-semibold text-sm flex items-center gap-2 shadow-2xs transition-colors whitespace-nowrap"
            >
              <ArrowRightLeft className="w-4 h-4 text-[#0070c0]" />
              Migrar Proyecto a Servicio
            </button>
          )}
          <button
            type="button"
            onClick={openCreateModal}
            className="px-4 py-2.5 rounded-xl bg-gradient-to-r from-[#00015c] to-[#0070c0] hover:opacity-95 text-white font-bold text-sm flex items-center gap-2 shadow-md shadow-[#00015c]/20 transition-all whitespace-nowrap"
          >
            <Plus className="w-4 h-4" />
            Nuevo Servicio
          </button>
        </div>
      </div>

      {/* KPIs */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white p-5 rounded-2xl border border-slate-200/80 shadow-xs">
          <p className="text-xs font-bold uppercase tracking-wider text-slate-400">Servicios Activos</p>
          <div className="flex items-baseline justify-between mt-2">
            <span className="text-3xl font-extrabold text-[#00015c]">{kpis.activos}</span>
            <span className="text-xs font-semibold text-slate-500">de {servicios.length} totales</span>
          </div>
        </div>
        <div className="bg-white p-5 rounded-2xl border border-slate-200/80 shadow-xs">
          <p className="text-xs font-bold uppercase tracking-wider text-slate-400">Modalidad</p>
          <div className="flex items-center gap-3 mt-2">
            <span className="px-2.5 py-1 rounded-lg bg-sky-50 text-sky-700 text-xs font-bold border border-sky-200">
              {kpis.recurrentes} Recurrentes
            </span>
            <span className="px-2.5 py-1 rounded-lg bg-amber-50 text-amber-700 text-xs font-bold border border-amber-200">
              {kpis.puntuales} Puntuales
            </span>
          </div>
        </div>
        <div className="bg-white p-5 rounded-2xl border border-slate-200/80 shadow-xs">
          <p className="text-xs font-bold uppercase tracking-wider text-slate-400">Facturado en Servicios</p>
          <div className="flex items-baseline justify-between mt-2">
            <span className="text-2xl font-extrabold text-emerald-700">
              {formatMoney(kpis.totalFacturadoMxn)}
            </span>
            <span className="text-xs font-semibold text-slate-500">{kpis.totalFacturas} facturas</span>
          </div>
        </div>
        <div className="bg-white p-5 rounded-2xl border border-slate-200/80 shadow-xs">
          <p className="text-xs font-bold uppercase tracking-wider text-slate-400">Por Cobrar en Servicios</p>
          <div className="flex items-baseline justify-between mt-2">
            <span className="text-2xl font-extrabold text-amber-600">
              {formatMoney(kpis.totalPendienteMxn)}
            </span>
            <Link
              href="/crm/facturacion"
              className="text-xs font-bold text-[#0070c0] hover:underline flex items-center gap-1"
            >
              Facturación <ExternalLink className="w-3 h-3" />
            </Link>
          </div>
        </div>
      </div>

      {/* Filtros */}
      <div className="bg-white p-4 rounded-2xl border border-slate-200/80 shadow-xs flex flex-col lg:flex-row items-stretch lg:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5 flex-1">
          <div className="relative flex-1 min-w-[220px] max-w-sm">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Buscar por código, servicio, cliente..."
              className="w-full pl-9 pr-3 py-2 text-sm border border-slate-200 rounded-xl focus:border-[#0070c0] focus:ring-2 focus:ring-[#0070c0]/15 outline-none"
            />
          </div>

          <select
            value={clienteFilter}
            onChange={(e) => setClienteFilter(e.target.value)}
            className="px-3 py-2 text-sm border border-slate-200 rounded-xl bg-slate-50 font-medium text-slate-700 outline-none focus:border-[#0070c0]"
          >
            <option value="ALL">Todos los clientes</option>
            {clientes.map((c) => (
              <option key={c.id} value={c.id}>
                {c.nombre}
                {c.empresa ? ` — ${c.empresa}` : ''}
              </option>
            ))}
          </select>

          <select
            value={estadoFilter}
            onChange={(e) => setEstadoFilter(e.target.value)}
            className="px-3 py-2 text-sm border border-slate-200 rounded-xl bg-slate-50 font-medium text-slate-700 outline-none focus:border-[#0070c0]"
          >
            <option value="ALL">Todos los estatus</option>
            {Object.entries(ESTADO_META).map(([k, v]) => (
              <option key={k} value={k}>
                {v.label}
              </option>
            ))}
          </select>
        </div>

        <div className="inline-flex rounded-xl bg-slate-100 p-1 self-start lg:self-auto">
          {(['ALL', 'RECURRENTE', 'PUNTUAL', 'BOLSA_HORAS'] as const).map((mod) => (
            <button
              key={mod}
              type="button"
              onClick={() => setModalidadFilter(mod)}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors whitespace-nowrap ${
                modalidadFilter === mod
                  ? 'bg-[#00015c] text-white shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {mod === 'ALL'
                ? 'Todos'
                : mod === 'RECURRENTE'
                  ? 'Recurrentes'
                  : mod === 'PUNTUAL'
                    ? 'Puntuales'
                    : 'Bolsa Horas'}
            </button>
          ))}
        </div>
      </div>

      {/* Lista de Servicios */}
      {filteredServicios.length === 0 ? (
        <div className="bg-white rounded-2xl border border-dashed border-slate-300 p-12 text-center space-y-3">
          <div className="w-14 h-14 rounded-2xl bg-sky-50 text-[#0070c0] flex items-center justify-center mx-auto">
            <Wrench className="w-7 h-7" />
          </div>
          <h3 className="text-lg font-bold text-slate-800">
            {servicios.length === 0
              ? 'Aún no hay servicios registrados'
              : 'Ningún servicio coincide con tus filtros'}
          </h3>
          <p className="text-sm text-slate-500 max-w-lg mx-auto">
            Crea servicios para clientes como <strong>CAB Comunicaciones</strong> (soporte/reparaciones),{' '}
            <strong>COTE FRANCE</strong>, <strong>Reyes de francés</strong> o <strong>Hazama</strong>, o migra en 1 clic los que ya habías dado de alta como proyectos.
          </p>
          <div className="flex flex-wrap justify-center gap-3 pt-2">
            <button
              type="button"
              onClick={openCreateModal}
              className="px-4 py-2 rounded-xl bg-[#00015c] text-white font-bold text-sm hover:opacity-95 inline-flex items-center gap-2"
            >
              <Plus className="w-4 h-4" /> Crear Primer Servicio
            </button>
            {proyectos.length > 0 && (
              <button
                type="button"
                onClick={() => setIsMigrateOpen(true)}
                className="px-4 py-2 rounded-xl border border-slate-200 bg-white text-slate-700 font-semibold text-sm hover:bg-slate-50 inline-flex items-center gap-2"
              >
                <ArrowRightLeft className="w-4 h-4 text-[#0070c0]" /> Migrar desde Proyectos
              </button>
            )}
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4">
          {filteredServicios.map((s) => {
            const modMeta = MODALIDAD_META[s.modalidad] || MODALIDAD_META.PUNTUAL;
            const ModIcon = modMeta.icon;
            const estMeta = ESTADO_META[s.estado] || ESTADO_META.ACTIVO;
            const activeFacturas = (s.facturas || []).filter(
              (f: any) => f.estatus !== 'CANCELADA' && f.estatus_cfdi !== 'CANCELADO'
            );
            const facturado = activeFacturas.reduce((acc: number, f: any) => acc + (f.monto_total || 0), 0);
            const pagado = activeFacturas.reduce((acc: number, f: any) => acc + (f.monto_pagado || 0), 0);
            const pendiente = Math.max(0, facturado - pagado);
            const isExpanded = expandedId === s.id;

            return (
              <div
                key={s.id}
                className="bg-white rounded-2xl border border-slate-200/85 shadow-xs hover:shadow-md transition-shadow overflow-hidden"
              >
                <div className="p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                  {/* Info principal */}
                  <div className="space-y-1.5 min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      {s.codigo && (
                        <span className="px-2 py-0.5 rounded-md bg-teal-50 text-teal-800 border border-teal-200 font-mono text-xs font-extrabold">
                          {s.codigo}
                        </span>
                      )}
                      <span
                        className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold border ${modMeta.color}`}
                      >
                        <ModIcon className="w-3 h-3" />
                        {modMeta.label}
                      </span>
                      {s.tipo && (
                        <span className="px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-slate-100 text-slate-600">
                          {s.tipo}
                        </span>
                      )}
                      <select
                        value={s.estado}
                        onChange={(e) => handleStatusChange(s.id, e.target.value)}
                        className={`px-2 py-0.5 rounded-full text-[11px] font-bold border cursor-pointer outline-none ${estMeta.color}`}
                      >
                        {Object.entries(ESTADO_META).map(([k, v]) => (
                          <option key={k} value={k}>
                            {v.label}
                          </option>
                        ))}
                      </select>
                    </div>

                    <h3 className="text-lg font-extrabold text-slate-900 leading-snug">{s.nombre}</h3>

                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-500">
                      <Link
                        href={`/crm/clientes/${s.cliente_id}`}
                        className="inline-flex items-center gap-1.5 font-bold text-[#0070c0] hover:underline"
                      >
                        <Building2 className="w-3.5 h-3.5" />
                        {s.cliente?.nombre}
                        {s.cliente?.empresa ? ` · ${s.cliente.empresa}` : ''}
                      </Link>
                      {s.monto_estimado != null && s.monto_estimado > 0 && (
                        <span className="inline-flex items-center gap-1 font-semibold text-slate-700">
                          <DollarSign className="w-3.5 h-3.5 text-emerald-600" />
                          Tarifa ref: {formatMoney(s.monto_estimado, s.moneda)}
                          {s.modalidad === 'RECURRENTE' ? '/mes' : ''}
                        </span>
                      )}
                      {s.producto_servicio && (
                        <span className="text-slate-500">Catálogo: {s.producto_servicio.nombre}</span>
                      )}
                    </div>

                    {s.descripcion && (
                      <p className="text-xs text-slate-500 line-clamp-2 pt-0.5">{s.descripcion}</p>
                    )}
                  </div>

                  {/* Métricas de facturación + Acciones */}
                  <div className="flex flex-wrap sm:flex-nowrap items-center gap-4 lg:gap-6 shrink-0 border-t lg:border-t-0 pt-3 lg:pt-0 border-slate-100">
                    <div className="grid grid-cols-3 gap-4 text-right">
                      <div>
                        <p className="text-[10px] font-bold uppercase text-slate-400">Facturas</p>
                        <p className="text-sm font-extrabold text-slate-800">{activeFacturas.length}</p>
                      </div>
                      <div>
                        <p className="text-[10px] font-bold uppercase text-slate-400">Facturado</p>
                        <p className="text-sm font-extrabold text-emerald-700">
                          {formatMoney(facturado, s.moneda)}
                        </p>
                      </div>
                      <div>
                        <p className="text-[10px] font-bold uppercase text-slate-400">Pendiente</p>
                        <p
                          className={`text-sm font-extrabold ${
                            pendiente > 0 ? 'text-amber-600' : 'text-slate-400'
                          }`}
                        >
                          {formatMoney(pendiente, s.moneda)}
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => setExpandedId(isExpanded ? null : s.id)}
                        className="px-2.5 py-1.5 rounded-xl border border-slate-200 hover:bg-slate-50 text-xs font-bold text-slate-700 inline-flex items-center gap-1"
                        title="Ver facturas asociadas"
                      >
                        <Receipt className="w-3.5 h-3.5 text-[#0070c0]" />
                        Facturas
                        {isExpanded ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                      </button>
                      <button
                        type="button"
                        onClick={() => openEditModal(s)}
                        className="p-2 rounded-xl border border-slate-200 hover:bg-slate-50 text-slate-600"
                        title="Editar servicio"
                      >
                        <Edit2 className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDelete(s)}
                        className="p-2 rounded-xl border border-slate-200 hover:bg-rose-50 text-slate-500 hover:text-rose-600"
                        title="Eliminar servicio"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                </div>

                {/* Facturas expandidas */}
                {isExpanded && (
                  <div className="bg-slate-50/80 border-t border-slate-200/80 px-5 py-4 space-y-2.5">
                    <div className="flex items-center justify-between">
                      <h4 className="text-xs font-extrabold uppercase tracking-wider text-slate-500">
                        Facturas y Prefacturas Asociadas ({(s.facturas || []).length})
                      </h4>
                      <Link
                        href="/crm/facturacion"
                        className="text-xs font-bold text-[#0070c0] hover:underline inline-flex items-center gap-1"
                      >
                        Ir a Facturación <ExternalLink className="w-3 h-3" />
                      </Link>
                    </div>

                    {(s.facturas || []).length === 0 ? (
                      <p className="text-xs text-slate-500 italic py-2">
                        Todavía no hay facturas asociadas a este servicio. Al crear o editar una factura en Facturación podrás elegirlo directamente en el desplegable.
                      </p>
                    ) : (
                      <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
                        <table className="w-full text-left text-xs">
                          <thead className="bg-slate-50 border-b border-slate-200 text-slate-500 uppercase">
                            <tr>
                              <th className="py-2 px-3 font-bold">Folio</th>
                              <th className="py-2 px-3 font-bold">Concepto</th>
                              <th className="py-2 px-3 font-bold">Emisión</th>
                              <th className="py-2 px-3 font-bold">Estatus</th>
                              <th className="py-2 px-3 font-bold text-right">Total</th>
                              <th className="py-2 px-3 font-bold text-right">Pagado</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100">
                            {s.facturas.map((f: any) => (
                              <tr key={f.id} className="hover:bg-slate-50/70">
                                <td className="py-2 px-3 font-mono font-bold text-[#00015c]">
                                  {f.folio_fiscal || f.folio}
                                </td>
                                <td className="py-2 px-3 text-slate-700 max-w-xs truncate">
                                  {f.descripcion || '—'}
                                </td>
                                <td className="py-2 px-3 text-slate-500">
                                  {new Date(f.fecha_emision).toLocaleDateString('es-MX')}
                                </td>
                                <td className="py-2 px-3">
                                  <span
                                    className={`px-2 py-0.5 rounded-full font-bold text-[10px] ${
                                      f.estatus === 'PAGADA'
                                        ? 'bg-emerald-50 text-emerald-700'
                                        : f.estatus === 'CANCELADA'
                                          ? 'bg-slate-100 text-slate-500'
                                          : 'bg-amber-50 text-amber-700'
                                    }`}
                                  >
                                    {f.estatus}
                                  </span>
                                </td>
                                <td className="py-2 px-3 text-right font-bold text-slate-800">
                                  {formatMoney(f.monto_total, f.es_usa ? 'USD' : 'MXN')}
                                </td>
                                <td className="py-2 px-3 text-right font-semibold text-emerald-700">
                                  {formatMoney(f.monto_pagado || 0, f.es_usa ? 'USD' : 'MXN')}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* MODAL CREAR / EDITAR SERVICIO */}
      {isModalOpen && (
        <div className="fixed inset-0 z-[70] bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-2xl max-h-[92vh] overflow-y-auto animate-in fade-in zoom-in-95 duration-200">
            <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200 bg-gradient-to-r from-[#00015c] to-[#0070c0] text-white rounded-t-2xl">
              <div className="flex items-center gap-2.5">
                <Wrench className="w-5 h-5" />
                <h2 className="text-lg font-extrabold">
                  {editingId ? 'Editar Servicio de Cliente' : 'Nuevo Servicio para Cliente'}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setIsModalOpen(false)}
                className="p-1.5 rounded-lg hover:bg-white/15 transition-colors"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSave} className="p-6 space-y-4">
              {formError && (
                <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-semibold flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>{formError}</span>
                </div>
              )}

              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-1">
                  Cliente Asociado *
                </label>
                <select
                  required
                  value={form.cliente_id}
                  onChange={(e) => setForm({ ...form, cliente_id: e.target.value })}
                  className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm font-medium text-slate-800 bg-white focus:border-[#0070c0] focus:ring-2 focus:ring-[#0070c0]/20 outline-none"
                >
                  <option value="">-- Selecciona un cliente --</option>
                  {clientes.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.nombre}
                      {c.empresa ? ` — ${c.empresa}` : ''}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-1">
                  Nombre del Servicio *
                </label>
                <input
                  type="text"
                  required
                  value={form.nombre}
                  onChange={(e) => setForm({ ...form, nombre: e.target.value })}
                  placeholder="Ej. Reparación de Equipos y Soporte TI, Campañas Ads Cote France, Hosting y Backup..."
                  className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm font-medium text-slate-800 focus:border-[#0070c0] focus:ring-2 focus:ring-[#0070c0]/20 outline-none"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-1">
                    Tipo de Servicio
                  </label>
                  <select
                    value={form.tipo}
                    onChange={(e) => setForm({ ...form, tipo: e.target.value })}
                    className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm font-medium text-slate-800 bg-white focus:border-[#0070c0] outline-none"
                  >
                    {TIPOS_SERVICIO.map((t) => (
                      <option key={t} value={t}>
                        {t}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-1">
                    Modalidad
                  </label>
                  <select
                    value={form.modalidad}
                    onChange={(e) => setForm({ ...form, modalidad: e.target.value as any })}
                    className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm font-medium text-slate-800 bg-white focus:border-[#0070c0] outline-none"
                  >
                    <option value="PUNTUAL">Puntual / Independiente (soporte, reparación...)</option>
                    <option value="RECURRENTE">Recurrente (mensual: Ads, Redes, Hosting, Staffing)</option>
                    <option value="BOLSA_HORAS">Bolsa de Horas / Póliza</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <label className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-1">
                    Moneda
                  </label>
                  <select
                    value={form.moneda}
                    onChange={(e) => setForm({ ...form, moneda: e.target.value })}
                    className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm font-medium text-slate-800 bg-white focus:border-[#0070c0] outline-none"
                  >
                    <option value="MXN">MXN (Pesos)</option>
                    <option value="USD">USD (Dólares)</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-1">
                    Tarifa / Monto Ref.
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    value={form.monto_estimado}
                    onChange={(e) => setForm({ ...form, monto_estimado: e.target.value })}
                    placeholder="Opcional"
                    className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm font-medium text-slate-800 focus:border-[#0070c0] outline-none"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-1">
                    Estatus
                  </label>
                  <select
                    value={form.estado}
                    onChange={(e) => setForm({ ...form, estado: e.target.value as any })}
                    className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm font-medium text-slate-800 bg-white focus:border-[#0070c0] outline-none"
                  >
                    {Object.entries(ESTADO_META).map(([k, v]) => (
                      <option key={k} value={k}>
                        {v.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-1">
                    Servicio base del Catálogo (Opcional)
                  </label>
                  <select
                    value={form.producto_servicio_id}
                    onChange={(e) => {
                      const prodId = e.target.value;
                      const prod = productos.find((p) => p.id === prodId);
                      setForm((prev) => ({
                        ...prev,
                        producto_servicio_id: prodId,
                        monto_estimado: !prev.monto_estimado && prod?.precio_base ? String(prod.precio_base) : prev.monto_estimado,
                      }));
                    }}
                    className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm font-medium text-slate-800 bg-white focus:border-[#0070c0] outline-none"
                  >
                    <option value="">-- Ninguno --</option>
                    {productos.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.nombre}
                        {p.linea_producto?.nombre ? ` (${p.linea_producto.nombre})` : ''}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-1">
                    Fecha de Inicio
                  </label>
                  <input
                    type="date"
                    value={form.fecha_inicio}
                    onChange={(e) => setForm({ ...form, fecha_inicio: e.target.value })}
                    className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm font-medium text-slate-800 focus:border-[#0070c0] outline-none"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-1">
                  Descripción / Alcance del Servicio
                </label>
                <textarea
                  rows={2}
                  value={form.descripcion}
                  onChange={(e) => setForm({ ...form, descripcion: e.target.value })}
                  placeholder="Ej. Mantenimiento preventivo, formateo Windows, instalación de licencias y soporte bajo demanda..."
                  className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm text-slate-800 focus:border-[#0070c0] outline-none resize-none"
                />
              </div>

              <div className="flex gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setIsModalOpen(false)}
                  className="flex-1 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold text-sm transition-colors"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="flex-1 py-2.5 rounded-xl bg-gradient-to-r from-[#00015c] to-[#0070c0] hover:opacity-95 text-white font-bold text-sm flex items-center justify-center gap-2 shadow-md disabled:opacity-60"
                >
                  {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : null}
                  {editingId ? 'Guardar Cambios' : 'Crear Servicio'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL MIGRAR PROYECTO → SERVICIO */}
      {isMigrateOpen && (
        <div className="fixed inset-0 z-[75] bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-lg animate-in fade-in zoom-in-95 duration-200">
            <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200 bg-slate-50 rounded-t-2xl">
              <div className="flex items-center gap-2">
                <ArrowRightLeft className="w-5 h-5 text-[#0070c0]" />
                <h2 className="text-base font-extrabold text-[#00015c]">
                  Convertir Proyecto en Servicio de Cliente
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setIsMigrateOpen(false)}
                className="p-1 rounded-lg hover:bg-slate-200 text-slate-500"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleMigrate} className="p-6 space-y-4">
              <p className="text-xs text-slate-600 leading-relaxed">
                ¿Creaste un proyecto temporalmente para poder asociar facturas de un servicio (ej.{' '}
                <strong>Campañas Ads</strong> o <strong>Staffing</strong>)? Elige el proyecto y el sistema creará su{' '}
                <strong>Servicio de Cliente</strong> y reasociará automáticamente todas sus facturas y movimientos contables.
              </p>

              <div>
                <label className="block text-xs font-bold uppercase text-slate-600 mb-1">
                  Proyecto a convertir *
                </label>
                <select
                  required
                  value={migrateProyectoId}
                  onChange={(e) => setMigrateProyectoId(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm font-medium text-slate-800 bg-white focus:border-[#0070c0] outline-none"
                >
                  <option value="">-- Selecciona un proyecto --</option>
                  {proyectos.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.codigo ? `${p.codigo} — ` : ''}
                      {p.nombre} ({p.cliente?.nombre} · {p._count?.facturas || 0} facturas)
                    </option>
                  ))}
                </select>
              </div>

              {selectedMigrateProyecto && (
                <div className="p-3.5 rounded-xl bg-sky-50 border border-sky-200 text-xs text-sky-900 space-y-1">
                  <div className="font-bold flex items-center gap-1.5">
                    <FolderKanban className="w-4 h-4 text-[#0070c0]" />
                    Se migrarán automáticamente:
                  </div>
                  <p>
                    • <strong>{selectedMigrateProyecto._count?.facturas || 0}</strong> factura(s) ·{' '}
                    <strong>{selectedMigrateProyecto._count?.movimientos || 0}</strong> movimiento(s) contables
                  </p>
                  <p>
                    • Cliente: <strong>{selectedMigrateProyecto.cliente?.nombre}</strong>
                    {selectedMigrateProyecto.cliente?.empresa
                      ? ` (${selectedMigrateProyecto.cliente.empresa})`
                      : ''}
                  </p>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold uppercase text-slate-600 mb-1">Tipo</label>
                  <select
                    value={migrateTipo}
                    onChange={(e) => setMigrateTipo(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm bg-white outline-none"
                  >
                    {TIPOS_SERVICIO.map((t) => (
                      <option key={t} value={t}>
                        {t}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-bold uppercase text-slate-600 mb-1">Modalidad</label>
                  <select
                    value={migrateModalidad}
                    onChange={(e) => setMigrateModalidad(e.target.value as any)}
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm bg-white outline-none"
                  >
                    <option value="RECURRENTE">Recurrente</option>
                    <option value="PUNTUAL">Puntual</option>
                    <option value="BOLSA_HORAS">Bolsa de Horas</option>
                  </select>
                </div>
              </div>

              <label className="flex items-start gap-2.5 p-3 rounded-xl bg-slate-50 border border-slate-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={migrateDeleteOld}
                  onChange={(e) => setMigrateDeleteOld(e.target.checked)}
                  className="mt-0.5 rounded border-slate-300"
                />
                <span className="text-xs text-slate-600">
                  Eliminar el registro viejo de <strong>Proyectos</strong> si no tiene sprints, tareas ni cotizaciones asociadas (seguro: si tiene tareas o sprints se conserva intacto).
                </span>
              </label>

              <div className="flex gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setIsMigrateOpen(false)}
                  className="flex-1 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold text-sm"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={migrating || !migrateProyectoId}
                  className="flex-1 py-2.5 rounded-xl bg-[#00015c] hover:bg-[#0070c0] text-white font-bold text-sm flex items-center justify-center gap-2 disabled:opacity-50"
                >
                  {migrating ? <Loader2 className="w-4 h-4 animate-spin" /> : <ArrowRightLeft className="w-4 h-4" />}
                  Convertir a Servicio
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
