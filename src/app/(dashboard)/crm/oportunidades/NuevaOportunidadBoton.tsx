'use client';

import React, { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Plus, X, Briefcase, DollarSign, User, Loader2, FileText } from 'lucide-react';
import { createOportunidad } from '@/app/actions/crm';

interface Cliente {
  id: string;
  nombre: string;
  empresa: string | null;
}

export default function NuevaOportunidadBoton({ clientes }: { clientes: Cliente[] }) {
  const router = useRouter();
  const [isOpen, setIsOpen] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [abrirCotizacionDespues, setAbrirCotizacionDespues] = useState(false);

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setIsLoading(true);
    setError(null);

    const formData = new FormData(e.currentTarget);
    const result = await createOportunidad(formData);

    if (result.success && result.data) {
      setIsOpen(false);
      if (abrirCotizacionDespues) {
        router.push(
          `/crm/cotizaciones?nueva=1&oportunidadId=${result.data.id}&clienteId=${result.data.cliente_id}`
        );
      } else {
        router.refresh();
      }
    } else {
      setError(result.error || 'Error desconocido');
    }
    setIsLoading(false);
  };

  return (
    <>
      <button
        onClick={() => setIsOpen(true)}
        className="bg-primary hover:bg-primary-light text-white px-4 py-2 rounded-xl flex items-center gap-2 font-semibold text-sm transition-colors shadow-lg shadow-primary/20"
      >
        <Plus className="w-4 h-4" />
        Nueva Oportunidad
      </button>

      {isOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/40 backdrop-blur-sm animate-in fade-in duration-200"
          onClick={() => setIsOpen(false)}
        >
          <div
            className="bg-white rounded-2xl shadow-2xl w-full max-w-lg overflow-hidden animate-in zoom-in-95 duration-200"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="p-6 border-b border-slate-100 flex justify-between items-center bg-slate-50/50">
              <h2 className="text-xl font-bold text-text-main flex items-center gap-2">
                <Briefcase className="w-5 h-5 text-primary" />
                Registrar Oportunidad
              </h2>
              <button
                onClick={() => setIsOpen(false)}
                className="text-slate-400 hover:text-slate-600 hover:bg-slate-100 p-1.5 rounded-lg transition-colors"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSubmit} className="p-6 space-y-4">
              {error && (
                <div className="p-3 bg-red-50 text-red-600 rounded-lg text-sm font-medium border border-red-100">
                  {error}
                </div>
              )}

              <div className="space-y-4">
                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1">
                    Título de Oportunidad *
                  </label>
                  <div className="relative">
                    <Briefcase className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      name="titulo"
                      required
                      autoFocus
                      placeholder="Ej. Implementación WMS / Portal Cliente"
                      className="w-full pl-10 pr-4 py-2 border border-slate-200 rounded-lg focus:ring-2 focus:ring-primary/20 focus:border-primary outline-none transition-all"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1">
                    Cliente Asociado *
                  </label>
                  <div className="relative">
                    <User className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <select
                      name="cliente_id"
                      required
                      defaultValue=""
                      className="w-full pl-10 pr-4 py-2 border border-slate-200 rounded-lg focus:ring-2 focus:ring-primary/20 focus:border-primary outline-none transition-all appearance-none bg-white"
                    >
                      <option value="" disabled>
                        Selecciona un cliente...
                      </option>
                      {clientes.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.nombre} {c.empresa ? `(${c.empresa})` : ''}
                        </option>
                      ))}
                    </select>
                  </div>
                  {clientes.length === 0 && (
                    <p className="text-xs text-orange-600 mt-1">
                      Debes registrar al menos un cliente antes de crear oportunidades.
                    </p>
                  )}
                </div>

                <div className="grid grid-cols-12 gap-3">
                  <div className="col-span-5">
                    <label className="block text-sm font-medium text-slate-700 mb-1">
                      Valor Estimado *
                    </label>
                    <div className="relative">
                      <DollarSign className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                      <input
                        type="number"
                        name="valor_estimado"
                        required
                        min="0"
                        step="0.01"
                        defaultValue="0"
                        placeholder="50000"
                        className="w-full pl-9 pr-3 py-2 border border-slate-200 rounded-lg focus:ring-2 focus:ring-primary/20 focus:border-primary outline-none transition-all"
                      />
                    </div>
                  </div>
                  <div className="col-span-3">
                    <label className="block text-sm font-medium text-slate-700 mb-1">Moneda</label>
                    <select
                      name="moneda"
                      defaultValue="MXN"
                      className="w-full px-3 py-2 border border-slate-200 rounded-lg focus:ring-2 focus:ring-primary/20 focus:border-primary outline-none bg-white font-semibold text-sm"
                    >
                      <option value="MXN">MXN</option>
                      <option value="USD">USD</option>
                    </select>
                  </div>
                  <div className="col-span-4">
                    <label className="block text-sm font-medium text-slate-700 mb-1">Etapa</label>
                    <select
                      name="etapa"
                      defaultValue="PROSPECTO"
                      className="w-full px-3 py-2 border border-slate-200 rounded-lg focus:ring-2 focus:ring-primary/20 focus:border-primary outline-none bg-white text-sm"
                    >
                      <option value="PROSPECTO">Prospecto</option>
                      <option value="CONTACTADO">Contactado</option>
                      <option value="NEGOCIACION">Negociación</option>
                    </select>
                  </div>
                </div>

                <label className="flex items-center gap-2.5 p-3 rounded-xl bg-blue-50/70 border border-blue-100 text-xs font-semibold text-[#1e3a8a] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={abrirCotizacionDespues}
                    onChange={(e) => setAbrirCotizacionDespues(e.target.checked)}
                    className="rounded border-blue-300 text-primary focus:ring-primary"
                  />
                  <FileText className="w-4 h-4 shrink-0" />
                  <span>Abrir creador de Cotización del catálogo inmediatamente al guardar</span>
                </label>
              </div>

              <div className="pt-4 flex justify-end gap-3 border-t border-slate-100 mt-6">
                <button
                  type="button"
                  onClick={() => setIsOpen(false)}
                  disabled={isLoading}
                  className="px-4 py-2 text-slate-600 font-medium hover:bg-slate-100 rounded-lg transition-colors"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={isLoading || clientes.length === 0}
                  className="bg-primary hover:bg-primary-light text-white px-6 py-2 rounded-lg font-medium transition-colors shadow-lg shadow-primary/20 flex items-center gap-2 disabled:opacity-70"
                >
                  {isLoading ? <Loader2 className="w-5 h-5 animate-spin" /> : 'Guardar Oportunidad'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </>
  );
}
