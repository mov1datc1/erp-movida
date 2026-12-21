'use client';

import React, { useState } from 'react';
import { Plus, X, Building2, User, Phone, Mail, FileText, Loader2, MapPin } from 'lucide-react';
import { createCliente } from '@/app/actions/crm';
import { CsfUploaderCard, type CsfResultPayload } from '@/components/fiscal/CsfUploaderCard';
import { SAT_REGIMENES_FISCALES } from '@/lib/fiscal/satCatalogos';

export default function NuevoClienteBoton() {
  const [isOpen, setIsOpen] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fields, setFields] = useState({
    nombre: '',
    empresa: '',
    email: '',
    telefono: '',
    rfc_taxid: '',
    razon_social: '',
    regimen_fiscal: '',
    direccion: '',
    colonia: '',
    ciudad: '',
    codigo_postal: '',
    url_csf: '',
    estatus_sat: '',
  });

  const resetFields = () =>
    setFields({
      nombre: '',
      empresa: '',
      email: '',
      telefono: '',
      rfc_taxid: '',
      razon_social: '',
      regimen_fiscal: '',
      direccion: '',
      colonia: '',
      ciudad: '',
      codigo_postal: '',
      url_csf: '',
      estatus_sat: '',
    });

  const handleCsfExtracted = (csf: CsfResultPayload) => {
    setFields((prev) => ({
      ...prev,
      nombre: prev.nombre || csf.razon_social,
      empresa: prev.empresa || (csf.tipo_persona === 'MORAL' ? csf.razon_social : prev.empresa),
      email: prev.email || csf.correo_constancia || '',
      rfc_taxid: csf.rfc,
      razon_social: csf.razon_social,
      regimen_fiscal: csf.regimen_fiscal,
      direccion: csf.direccion || prev.direccion,
      colonia: csf.colonia || prev.colonia,
      ciudad: csf.ciudad || prev.ciudad,
      codigo_postal: csf.codigo_postal || prev.codigo_postal,
      url_csf: csf.url_csf || prev.url_csf,
      estatus_sat: csf.estatus_sat || prev.estatus_sat,
    }));
  };

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setIsLoading(true);
    setError(null);

    const formData = new FormData(e.currentTarget);
    const result = await createCliente(formData);

    if (result.success) {
      resetFields();
      setIsOpen(false);
    } else {
      setError(result.error || 'Error desconocido');
    }
    setIsLoading(false);
  };

  return (
    <>
      <button
        onClick={() => {
          resetFields();
          setIsOpen(true);
        }}
        className="bg-primary hover:bg-primary-light text-white px-4 py-2 rounded-xl flex items-center gap-2 font-semibold transition-colors shadow-lg shadow-primary/20"
      >
        <Plus className="w-5 h-5" />
        Nuevo Cliente
      </button>

      {isOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/40 backdrop-blur-sm animate-in fade-in duration-200">
          <div
            className="bg-white rounded-2xl shadow-2xl w-full max-w-xl max-h-[90vh] flex flex-col overflow-hidden animate-in zoom-in-95 duration-200"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="p-5 border-b border-slate-100 flex justify-between items-center bg-slate-50/50 shrink-0">
              <h2 className="text-xl font-bold text-text-main flex items-center gap-2">
                <User className="w-5 h-5 text-primary" />
                Registrar Nuevo Cliente
              </h2>
              <button
                onClick={() => setIsOpen(false)}
                className="text-slate-400 hover:text-slate-600 hover:bg-slate-100 p-1.5 rounded-lg transition-colors"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSubmit} className="p-6 space-y-4 overflow-y-auto">
              {error && (
                <div className="p-3 bg-red-50 text-red-600 rounded-lg text-sm font-medium border border-red-100">
                  {error}
                </div>
              )}

              {/* Carga automática de Constancia de Situación Fiscal (PDF/Imagen) */}
              <CsfUploaderCard
                mode="compact"
                onExtracted={handleCsfExtracted}
                onRegimenPick={(reg) => setFields((prev) => ({ ...prev, regimen_fiscal: reg }))}
              />

              <input type="hidden" name="url_csf" value={fields.url_csf} />
              <input type="hidden" name="estatus_sat" value={fields.estatus_sat} />

              <div className="space-y-4">
                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1">Nombre Completo *</label>
                  <div className="relative">
                    <User className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      name="nombre"
                      required
                      autoFocus
                      value={fields.nombre}
                      onChange={(e) => setFields({ ...fields, nombre: e.target.value })}
                      placeholder="Ej. Juan Pérez"
                      className="w-full pl-10 pr-4 py-2 border border-slate-200 rounded-lg focus:ring-2 focus:ring-primary/20 focus:border-primary outline-none transition-all"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1">Empresa</label>
                  <div className="relative">
                    <Building2 className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      name="empresa"
                      value={fields.empresa}
                      onChange={(e) => setFields({ ...fields, empresa: e.target.value })}
                      placeholder="Ej. Movida TCI"
                      className="w-full pl-10 pr-4 py-2 border border-slate-200 rounded-lg focus:ring-2 focus:ring-primary/20 focus:border-primary outline-none transition-all"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <label className="block text-sm font-medium text-slate-700 mb-1">Email</label>
                    <div className="relative">
                      <Mail className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                      <input
                        type="email"
                        name="email"
                        value={fields.email}
                        onChange={(e) => setFields({ ...fields, email: e.target.value })}
                        placeholder="correo@empresa.com"
                        className="w-full pl-10 pr-4 py-2 border border-slate-200 rounded-lg focus:ring-2 focus:ring-primary/20 focus:border-primary outline-none transition-all"
                      />
                    </div>
                  </div>
                  <div>
                    <label className="block text-sm font-medium text-slate-700 mb-1">Teléfono</label>
                    <div className="relative">
                      <Phone className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                      <input
                        type="tel"
                        name="telefono"
                        value={fields.telefono}
                        onChange={(e) => setFields({ ...fields, telefono: e.target.value })}
                        placeholder="Ej. 555 123 4567"
                        className="w-full pl-10 pr-4 py-2 border border-slate-200 rounded-lg focus:ring-2 focus:ring-primary/20 focus:border-primary outline-none transition-all"
                      />
                    </div>
                  </div>
                </div>

                {/* Section: Datos Fiscales / Dirección */}
                <div className="pt-4 mt-2 border-t border-slate-100">
                  <h3 className="text-sm font-bold text-slate-800 mb-3">Datos Fiscales SAT (CFDI 4.0) y Dirección</h3>

                  <div className="space-y-3.5">
                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <label className="block text-sm font-medium text-slate-700 mb-1">RFC / Tax ID</label>
                        <div className="relative">
                          <FileText className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                          <input
                            type="text"
                            name="rfc_taxid"
                            value={fields.rfc_taxid}
                            onChange={(e) => setFields({ ...fields, rfc_taxid: e.target.value.toUpperCase() })}
                            placeholder="ABC123456T1B"
                            className="w-full pl-10 pr-3 py-2 border border-slate-200 rounded-lg focus:ring-2 focus:ring-primary/20 focus:border-primary outline-none transition-all font-mono uppercase text-sm"
                          />
                        </div>
                      </div>
                      <div>
                        <label className="block text-sm font-medium text-slate-700 mb-1">Código Postal (CSF)</label>
                        <input
                          type="text"
                          name="codigo_postal"
                          maxLength={5}
                          value={fields.codigo_postal}
                          onChange={(e) => setFields({ ...fields, codigo_postal: e.target.value.replace(/\D/g, '').slice(0, 5) })}
                          placeholder="Ej. 03810"
                          className="w-full px-3 py-2 border border-slate-200 rounded-lg focus:ring-2 focus:ring-primary/20 focus:border-primary outline-none transition-all font-mono text-sm"
                        />
                      </div>
                    </div>

                    <div>
                      <label className="block text-sm font-medium text-slate-700 mb-1">Razón Social (sin S.A. de C.V.)</label>
                      <div className="relative">
                        <Building2 className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                        <input
                          type="text"
                          name="razon_social"
                          value={fields.razon_social}
                          onChange={(e) => setFields({ ...fields, razon_social: e.target.value })}
                          placeholder="Nombre legal tal como aparece en la CSF"
                          className="w-full pl-10 pr-4 py-2 border border-slate-200 rounded-lg focus:ring-2 focus:ring-primary/20 focus:border-primary outline-none transition-all"
                        />
                      </div>
                    </div>

                    <div>
                      <label className="block text-sm font-medium text-slate-700 mb-1">Régimen Fiscal (SAT)</label>
                      <select
                        name="regimen_fiscal"
                        value={fields.regimen_fiscal}
                        onChange={(e) => setFields({ ...fields, regimen_fiscal: e.target.value })}
                        className="w-full px-3 py-2 border border-slate-200 rounded-lg focus:ring-2 focus:ring-primary/20 focus:border-primary outline-none transition-all bg-white text-sm"
                      >
                        <option value="">-- Seleccionar Régimen Fiscal --</option>
                        {SAT_REGIMENES_FISCALES.map((r) => (
                          <option key={r.clave} value={r.clave}>
                            {r.clave} - {r.descripcion}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label className="block text-sm font-medium text-slate-700 mb-1">Dirección (Calle y Número)</label>
                      <div className="relative">
                        <MapPin className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                        <input
                          type="text"
                          name="direccion"
                          value={fields.direccion}
                          onChange={(e) => setFields({ ...fields, direccion: e.target.value })}
                          placeholder="Ej. Av. Reforma 222"
                          className="w-full pl-10 pr-4 py-2 border border-slate-200 rounded-lg focus:ring-2 focus:ring-primary/20 focus:border-primary outline-none transition-all"
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-4">
                      <div>
                        <label className="block text-sm font-medium text-slate-700 mb-1">Colonia</label>
                        <input
                          type="text"
                          name="colonia"
                          value={fields.colonia}
                          onChange={(e) => setFields({ ...fields, colonia: e.target.value })}
                          placeholder="Colonia o Barrio"
                          className="w-full px-4 py-2 border border-slate-200 rounded-lg focus:ring-2 focus:ring-primary/20 focus:border-primary outline-none transition-all"
                        />
                      </div>
                      <div>
                        <label className="block text-sm font-medium text-slate-700 mb-1">Ciudad / Entidad</label>
                        <input
                          type="text"
                          name="ciudad"
                          value={fields.ciudad}
                          onChange={(e) => setFields({ ...fields, ciudad: e.target.value })}
                          placeholder="Ciudad / Estado"
                          className="w-full px-4 py-2 border border-slate-200 rounded-lg focus:ring-2 focus:ring-primary/20 focus:border-primary outline-none transition-all"
                        />
                      </div>
                    </div>
                  </div>
                </div>
              </div>

              <div className="pt-4 flex justify-end gap-3 border-t border-slate-100 mt-4">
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
                  disabled={isLoading}
                  className="bg-primary hover:bg-primary-light text-white px-6 py-2 rounded-lg font-medium transition-colors shadow-lg shadow-primary/20 flex items-center gap-2 disabled:opacity-70"
                >
                  {isLoading ? <Loader2 className="w-5 h-5 animate-spin" /> : 'Guardar Cliente'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </>
  );
}
