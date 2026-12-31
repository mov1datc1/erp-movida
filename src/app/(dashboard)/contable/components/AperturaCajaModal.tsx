'use client';

import React, { useEffect, useMemo, useState } from 'react';
import {
  Landmark,
  X,
  Plus,
  Trash2,
  Loader2,
  CheckCircle2,
  AlertCircle,
  Calendar,
  DollarSign,
  Info,
  ShieldCheck,
} from 'lucide-react';
import {
  TIPO_CUENTA_META,
  calcAperturaBreakdown,
  calcCuentaMxn,
  createDefaultApertura,
  type AperturaEjercicio,
  type CuentaApertura,
  type SaldosInicialesStore,
  type TipoCuentaCaja,
} from '@/lib/fiscal/saldosInicialesUtils';
import { saveAperturaCajaAction } from '../actions';

interface AperturaCajaModalProps {
  isOpen: boolean;
  onClose: () => void;
  defaultAnio: number;
  store: SaldosInicialesStore;
  onSaved: (nextStore: SaldosInicialesStore, savedAnio: number) => void;
}

export function AperturaCajaModal({
  isOpen,
  onClose,
  defaultAnio,
  store,
  onSaved,
}: AperturaCajaModalProps) {
  const [selectedAnio, setSelectedAnio] = useState<number>(defaultAnio);
  const [draft, setDraft] = useState<AperturaEjercicio>(() =>
    store.ejercicios[String(defaultAnio)] || createDefaultApertura(defaultAnio)
  );
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    const yr = defaultAnio;
    setSelectedAnio(yr);
    const existing = store.ejercicios[String(yr)];
    setDraft(
      existing
        ? JSON.parse(JSON.stringify(existing))
        : createDefaultApertura(yr)
    );
    setErrorMsg(null);
    setSuccessMsg(null);
  }, [isOpen, defaultAnio, store]);

  const handleChangeAnio = (nextAnio: number) => {
    setSelectedAnio(nextAnio);
    const existing = store.ejercicios[String(nextAnio)];
    setDraft(
      existing
        ? JSON.parse(JSON.stringify(existing))
        : createDefaultApertura(nextAnio)
    );
    setErrorMsg(null);
    setSuccessMsg(null);
  };

  const breakdown = useMemo(() => calcAperturaBreakdown(draft), [draft]);

  if (!isOpen) return null;

  const formatMxn = (n: number) =>
    new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'MXN' }).format(n || 0);

  const formatUsd = (n: number) =>
    new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(n || 0);

  const updateCuenta = (id: string, patch: Partial<CuentaApertura>) => {
    setDraft((prev) => ({
      ...prev,
      cuentas: prev.cuentas.map((c) => (c.id === id ? { ...c, ...patch } : c)),
    }));
  };

  const addCuenta = () => {
    const newCta: CuentaApertura = {
      id: `cta-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      nombre: '',
      tipo: 'NO_FISCAL_MX',
      titular: '',
      moneda: 'MXN',
      saldo_original: 0,
      tipo_cambio: null,
      notas: '',
    };
    setDraft((prev) => ({ ...prev, cuentas: [...prev.cuentas, newCta] }));
  };

  const removeCuenta = (id: string) => {
    setDraft((prev) => ({
      ...prev,
      cuentas: prev.cuentas.filter((c) => c.id !== id),
    }));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSuccessMsg(null);

    const validCuentas = draft.cuentas.filter((c) => c.nombre.trim().length > 0);
    if (validCuentas.length === 0) {
      setErrorMsg('Agrega al menos una cuenta con nombre para guardar el saldo inicial.');
      return;
    }

    setSaving(true);
    const res = await saveAperturaCajaAction({
      ...draft,
      anio: selectedAnio,
      cuentas: validCuentas,
    });
    setSaving(false);

    if (res.success && res.store) {
      setSuccessMsg(`¡Apertura de Caja ${selectedAnio} guardada! Ya refleja tu saldo real en /contable.`);
      onSaved(res.store, selectedAnio);
      setTimeout(() => {
        onClose();
      }, 900);
    } else {
      setErrorMsg(res.error || 'No se pudo guardar la apertura de caja.');
    }
  };

  return (
    <div className="fixed inset-0 z-[80] bg-slate-900/65 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-4xl max-h-[92vh] flex flex-col overflow-hidden animate-in fade-in zoom-in-95 duration-200">
        {/* Header */}
        <div className="px-6 py-4 bg-gradient-to-r from-[#00015c] to-[#0070c0] text-white flex items-center justify-between shrink-0">
          <div className="flex items-center gap-3">
            <span className="p-2 rounded-xl bg-white/15">
              <Landmark className="w-5 h-5" />
            </span>
            <div>
              <h2 className="text-lg font-extrabold tracking-tight">
                Setup de Apertura / Saldos Iniciales de Caja
              </h2>
              <p className="text-xs text-blue-100/90">
                Define el dinero real en bancos, cuenta del socio (USA), cuenta fiscal y PayPal para arrancar el ejercicio limpio.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg hover:bg-white/15 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto p-6 space-y-5">
          {errorMsg && (
            <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-semibold flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{errorMsg}</span>
            </div>
          )}
          {successMsg && (
            <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-bold flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>{successMsg}</span>
            </div>
          )}

          {/* Parámetros del Ejercicio */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 bg-slate-50 p-4 rounded-2xl border border-slate-200/80">
            <div>
              <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                Año Fiscal
              </label>
              <select
                value={selectedAnio}
                onChange={(e) => handleChangeAnio(Number(e.target.value))}
                className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm font-bold text-[#00015c] outline-none focus:border-[#0070c0]"
              >
                {[2027, 2026, 2028].map((y) => (
                  <option key={y} value={y}>
                    Ejercicio {y} {store.ejercicios[String(y)]?.activa ? '✓ Activo' : ''}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                Fecha de Corte Real
              </label>
              <div className="relative">
                <Calendar className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="date"
                  value={draft.fecha_corte}
                  onChange={(e) => setDraft({ ...draft, fecha_corte: e.target.value })}
                  className="w-full rounded-xl border border-slate-200 bg-white pl-8 pr-3 py-2 text-sm font-semibold text-slate-800 outline-none focus:border-[#0070c0]"
                />
              </div>
            </div>

            <div>
              <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                Tipo de Cambio Apertura
              </label>
              <div className="relative">
                <DollarSign className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                <input
                  type="number"
                  step="0.01"
                  min="1"
                  value={draft.tipo_cambio_base}
                  onChange={(e) =>
                    setDraft({ ...draft, tipo_cambio_base: parseFloat(e.target.value) || 20 })
                  }
                  className="w-full rounded-xl border border-slate-200 bg-white pl-7 pr-12 py-2 text-sm font-bold text-slate-800 outline-none focus:border-[#0070c0]"
                />
                <span className="text-[10px] font-bold text-slate-400 absolute right-3 top-1/2 -translate-y-1/2">
                  MXN/USD
                </span>
              </div>
            </div>

            <div className="flex flex-col justify-between">
              <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                Estado del Setup
              </label>
              <label className="flex items-center gap-2.5 px-3 py-2 rounded-xl bg-white border border-slate-200 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={draft.activa}
                  onChange={(e) => setDraft({ ...draft, activa: e.target.checked })}
                  className="w-4 h-4 rounded accent-[#00015c]"
                />
                <span className="text-xs font-bold text-slate-800">
                  {draft.activa ? 'Activo en Tesorería' : 'Desactivado'}
                </span>
              </label>
            </div>
          </div>

          {/* Resumen Consolidado en Vivo */}
          <div className="rounded-2xl bg-gradient-to-br from-[#00015c] via-[#07197a] to-[#0070c0] p-5 text-white shadow-md">
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
              <div>
                <p className="text-[11px] font-bold uppercase tracking-wider text-blue-200">
                  Caja Inicial Consolidada {selectedAnio} (Corte {draft.fecha_corte})
                </p>
                <p className="text-3xl font-black tracking-tight mt-1">
                  {formatMxn(breakdown.totalMxn)} <span className="text-sm font-semibold text-blue-200">MXN</span>
                </p>
                {breakdown.totalUsdOriginal > 0 && (
                  <p className="text-xs text-emerald-200 font-semibold mt-1">
                    Incluye {formatUsd(breakdown.totalUsdOriginal)} USD convertidos a TC ${Number(draft.tipo_cambio_base).toFixed(2)} MXN
                  </p>
                )}
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
                <div className="bg-white/10 rounded-xl px-3 py-2 border border-white/15">
                  <p className="text-[10px] text-blue-200 font-bold uppercase">Fiscal MX</p>
                  <p className="font-extrabold mt-0.5">{formatMxn(breakdown.porTipo.FISCAL_MX)}</p>
                </div>
                <div className="bg-white/10 rounded-xl px-3 py-2 border border-white/15">
                  <p className="text-[10px] text-emerald-200 font-bold uppercase">USA / Socio</p>
                  <p className="font-extrabold mt-0.5">{formatMxn(breakdown.porTipo.BANCO_USA)}</p>
                </div>
                <div className="bg-white/10 rounded-xl px-3 py-2 border border-white/15">
                  <p className="text-[10px] text-sky-200 font-bold uppercase">Pasarelas</p>
                  <p className="font-extrabold mt-0.5">{formatMxn(breakdown.porTipo.PASARELA)}</p>
                </div>
                <div className="bg-white/10 rounded-xl px-3 py-2 border border-white/15">
                  <p className="text-[10px] text-amber-200 font-bold uppercase">No Fiscal / Otros</p>
                  <p className="font-extrabold mt-0.5">
                    {formatMxn(
                      breakdown.porTipo.NO_FISCAL_MX + breakdown.porTipo.EFECTIVO + breakdown.porTipo.CRYPTO
                    )}
                  </p>
                </div>
              </div>
            </div>
          </div>

          {/* Lista de Cuentas Reales */}
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-extrabold text-slate-800">
                Desglose por Cuenta / Caja ({draft.cuentas.length})
              </h3>
              <button
                type="button"
                onClick={addCuenta}
                className="px-3 py-1.5 rounded-xl bg-sky-50 hover:bg-sky-100 text-[#0070c0] border border-sky-200 text-xs font-bold inline-flex items-center gap-1.5 transition-colors"
              >
                <Plus className="w-3.5 h-3.5" />
                Agregar otra cuenta
              </button>
            </div>

            <div className="space-y-2.5">
              {draft.cuentas.map((cta) => {
                const eqMxn = calcCuentaMxn(cta, draft.tipo_cambio_base);
                return (
                  <div
                    key={cta.id}
                    className="p-3.5 rounded-xl border border-slate-200 bg-white hover:border-slate-300 transition-colors space-y-2.5"
                  >
                    <div className="grid grid-cols-1 md:grid-cols-12 gap-2.5 items-center">
                      <div className="md:col-span-4">
                        <label className="block text-[10px] font-bold uppercase text-slate-400 mb-0.5">
                          Nombre de la Cuenta *
                        </label>
                        <input
                          type="text"
                          required
                          value={cta.nombre}
                          onChange={(e) => updateCuenta(cta.id, { nombre: e.target.value })}
                          placeholder="Ej. BBVA Fiscal, Caja Socio USA, PayPal..."
                          className="w-full rounded-lg border border-slate-200 px-3 py-1.5 text-sm font-semibold text-slate-800 outline-none focus:border-[#0070c0]"
                        />
                      </div>

                      <div className="md:col-span-3">
                        <label className="block text-[10px] font-bold uppercase text-slate-400 mb-0.5">
                          Tipo de Cuenta
                        </label>
                        <select
                          value={cta.tipo}
                          onChange={(e) =>
                            updateCuenta(cta.id, { tipo: e.target.value as TipoCuentaCaja })
                          }
                          className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-semibold text-slate-700 bg-slate-50 outline-none focus:border-[#0070c0]"
                        >
                          {(Object.entries(TIPO_CUENTA_META) as Array<[TipoCuentaCaja, { label: string }]>).map(
                            ([k, meta]) => (
                              <option key={k} value={k}>
                                {meta.label}
                              </option>
                            )
                          )}
                        </select>
                      </div>

                      <div className="md:col-span-2">
                        <label className="block text-[10px] font-bold uppercase text-slate-400 mb-0.5">
                          Moneda
                        </label>
                        <select
                          value={cta.moneda}
                          onChange={(e) =>
                            updateCuenta(cta.id, {
                              moneda: e.target.value === 'USD' ? 'USD' : 'MXN',
                            })
                          }
                          className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-bold text-slate-700 bg-slate-50 outline-none focus:border-[#0070c0]"
                        >
                          <option value="MXN">MXN ($)</option>
                          <option value="USD">USD ($)</option>
                        </select>
                      </div>

                      <div className="md:col-span-2">
                        <label className="block text-[10px] font-bold uppercase text-slate-400 mb-0.5">
                          Saldo Real ({cta.moneda})
                        </label>
                        <input
                          type="number"
                          step="0.01"
                          value={cta.saldo_original}
                          onChange={(e) =>
                            updateCuenta(cta.id, {
                              saldo_original: parseFloat(e.target.value) || 0,
                            })
                          }
                          className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5 text-sm font-extrabold text-right text-slate-900 outline-none focus:border-[#0070c0]"
                        />
                      </div>

                      <div className="md:col-span-1 flex justify-end pt-4 md:pt-3">
                        <button
                          type="button"
                          onClick={() => removeCuenta(cta.id)}
                          className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition-colors"
                          title="Eliminar cuenta"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs pt-1 border-t border-slate-100">
                      <div className="flex flex-wrap items-center gap-2 flex-1">
                        <input
                          type="text"
                          value={cta.titular || ''}
                          onChange={(e) => updateCuenta(cta.id, { titular: e.target.value })}
                          placeholder="Responsable / Titular (ej. Socio USA, Jonathan, DESTILOMX)"
                          className="flex-1 min-w-[180px] rounded-md border border-slate-100 bg-slate-50 px-2.5 py-1 text-xs text-slate-600 outline-none focus:border-slate-300"
                        />
                        {cta.moneda === 'USD' && (
                          <div className="flex items-center gap-1.5">
                            <span className="text-[11px] text-slate-500 font-semibold">TC opcional:</span>
                            <input
                              type="number"
                              step="0.01"
                              placeholder={`${draft.tipo_cambio_base}`}
                              value={cta.tipo_cambio ?? ''}
                              onChange={(e) =>
                                updateCuenta(cta.id, {
                                  tipo_cambio: e.target.value ? parseFloat(e.target.value) : null,
                                })
                              }
                              className="w-20 rounded-md border border-slate-200 px-2 py-1 text-xs font-bold text-slate-700 outline-none"
                            />
                          </div>
                        )}
                      </div>
                      <span className="font-mono font-bold text-[#00015c]">
                        Equivalente: {formatMxn(eqMxn)} MXN
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Notas & Regla Contable */}
          <div className="space-y-3">
            <div>
              <label className="block text-xs font-bold uppercase text-slate-500 mb-1">
                Notas del Arqueo / Corte (Opcional)
              </label>
              <input
                type="text"
                value={draft.notas || ''}
                onChange={(e) => setDraft({ ...draft, notas: e.target.value })}
                placeholder="Ej. Validado entre Jonathan y socio al cierre de diciembre 2026..."
                className="w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm text-slate-700 outline-none focus:border-[#0070c0]"
              />
            </div>

            <div className="p-3.5 rounded-xl bg-blue-50/70 border border-blue-200/80 text-xs text-slate-700 flex items-start gap-2.5">
              <Info className="w-4 h-4 text-[#0070c0] shrink-0 mt-0.5" />
              <div className="space-y-0.5">
                <p className="font-bold text-[#00015c]">Principio Contable Limpio (Sin contaminar tu P&amp;L):</p>
                <p>
                  Este saldo inicial fija el punto de partida real de <strong>Caja y Flujo de Dinero</strong> desde{' '}
                  <strong>{draft.fecha_corte}</strong> en adelante (<code>Caja Real = Saldo Inicial + Entradas {selectedAnio} − Salidas {selectedAnio}</code>).{' '}
                  <strong>No altera el Estado de Resultados (P&amp;L)</strong> como si fueran ventas falsas ni borra tu historial de 2026.
                </p>
              </div>
            </div>
          </div>

          {/* Footer Buttons */}
          <div className="flex flex-wrap justify-end gap-3 pt-2 border-t border-slate-100">
            <button
              type="button"
              onClick={onClose}
              className="px-5 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold text-sm transition-colors"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-6 py-2.5 rounded-xl bg-gradient-to-r from-[#00015c] to-[#0070c0] hover:opacity-95 text-white font-bold text-sm flex items-center gap-2 shadow-md disabled:opacity-60"
            >
              {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <ShieldCheck className="w-4 h-4" />}
              Guardar Apertura de Caja {selectedAnio}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
