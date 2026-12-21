'use client';

import React, { useState, useRef, useEffect } from 'react';
import { MoreVertical, Edit2, Trash2, Loader2, User, Building2, Mail, Phone, FileText, X, MapPin } from 'lucide-react';
import { deleteCliente, updateCliente, updateClienteEstatus } from '@/app/actions/crm';
import { CsfUploaderCard, type CsfResultPayload } from '@/components/fiscal/CsfUploaderCard';
import { SAT_REGIMENES_FISCALES } from '@/lib/fiscal/satCatalogos';

interface Cliente {
  id: string;
  nombre: string;
  empresa: string | null;
  email: string | null;
  telefono: string | null;
  rfc_taxid: string | null;
  razon_social?: string | null;
  regimen_fiscal?: string | null;
  direccion?: string | null;
  colonia?: string | null;
  ciudad?: string | null;
  codigo_postal?: string | null;
  url_csf?: string | null;
  fecha_csf?: string | Date | null;
  estatus_sat?: string | null;
  estatus: 'LEAD' | 'ACTIVO' | 'INACTIVO';
}

export default function ClienteRowActions({ cliente }: { cliente: Cliente }) {
  const [isOpen, setIsOpen] = useState(false);
  const [isEditOpen, setIsEditOpen] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [isUpdating, setIsUpdating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [openUpwards, setOpenUpwards] = useState(false);
  const [fields, setFields] = useState({
    nombre: cliente.nombre || '',
    empresa: cliente.empresa || '',
    email: cliente.email || '',
    telefono: cliente.telefono || '',
    rfc_taxid: cliente.rfc_taxid || '',
    razon_social: cliente.razon_social || '',
    regimen_fiscal: cliente.regimen_fiscal || '',
    direccion: cliente.direccion || '',
    colonia: cliente.colonia || '',
    ciudad: cliente.ciudad || '',
    codigo_postal: cliente.codigo_postal || '',
    url_csf: cliente.url_csf || '',
    estatus_sat: cliente.estatus_sat || '',
  });

  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (menuRef.current && !menuRef.current.contains(event.target as Node)) {
        setIsOpen(false);
      }
    }
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  const openEdit = () => {
    setFields({
      nombre: cliente.nombre || '',
      empresa: cliente.empresa || '',
      email: cliente.email || '',
      telefono: cliente.telefono || '',
      rfc_taxid: cliente.rfc_taxid || '',
      razon_social: cliente.razon_social || '',
      regimen_fiscal: cliente.regimen_fiscal || '',
      direccion: cliente.direccion || '',
      colonia: cliente.colonia || '',
      ciudad: cliente.ciudad || '',
      codigo_postal: cliente.codigo_postal || '',
      url_csf: cliente.url_csf || '',
      estatus_sat: cliente.estatus_sat || '',
    });
    setError(null);
    setIsOpen(false);
    setIsEditOpen(true);
  };

  const handleCsfExtracted = (csf: CsfResultPayload) => {
    setFields((prev) => ({
      ...prev,
      rfc_taxid: csf.rfc,
      razon_social: csf.razon_social,
      regimen_fiscal: csf.regimen_fiscal,
      codigo_postal: csf.codigo_postal || prev.codigo_postal,
      direccion: csf.direccion || prev.direccion,
      colonia: csf.colonia || prev.colonia,
      ciudad: csf.ciudad || prev.ciudad,
      email: prev.email || csf.correo_constancia || '',
      url_csf: csf.url_csf || prev.url_csf,
      estatus_sat: csf.estatus_sat || prev.estatus_sat,
    }));
  };

  const handleDelete = async () => {
    if (!window.confirm(`¿Estás seguro de eliminar a ${cliente.nombre}? Esta acción no se puede deshacer.`)) {
      return;
    }

    setIsDeleting(true);
    const result = await deleteCliente(cliente.id);
    if (!result.success) {
      alert(result.error);
    }
  };

  const handleUpdate = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setIsUpdating(true);
    setError(null);

    const formData = new FormData(e.currentTarget);
    const result = await updateCliente(cliente.id, formData);

    if (result.success) {
      setIsEditOpen(false);
    } else {
      setError(result.error || 'Error desconocido');
    }
    setIsUpdating(false);
  };

  const handleChangeEstatus = async (newEstatus: 'LEAD' | 'ACTIVO' | 'INACTIVO') => {
    setIsOpen(false);
    setIsUpdating(true);
    const result = await updateClienteEstatus(cliente.id, newEstatus);
    if (!result.success) {
      alert(result.error);
    }
    setIsUpdating(false);
  };

  const handleToggleMenu = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (!isOpen) {
      const rect = e.currentTarget.getBoundingClientRect();
      const spaceBelow = window.innerHeight - rect.bottom;
      setOpenUpwards(spaceBelow < 250);
    }
    setIsOpen(!isOpen);
  };

  return (
    <div className="relative" ref={menuRef}>
      <button
        onClick={handleToggleMenu}
        disabled={isDeleting || isUpdating}
        className="p-2 text-slate-400 hover:text-primary hover:bg-primary/10 rounded-lg transition-colors focus:outline-none focus:ring-2 focus:ring-primary/20 relative z-10"
      >
        {(isDeleting || isUpdating) ? <Loader2 className="w-5 h-5 animate-spin" /> : <MoreVertical className="w-5 h-5" />}
      </button>

      {isOpen && (
        <div className={`absolute right-0 ${openUpwards ? 'bottom-full mb-1 slide-in-from-bottom-2' : 'top-full mt-1 slide-in-from-top-2'} w-52 bg-white rounded-xl shadow-[0_10px_40px_-10px_rgba(0,0,0,0.3)] border border-slate-100 py-1 z-[60] animate-in fade-in duration-200`}>
          <button
            onClick={openEdit}
            className="w-full px-4 py-2 text-left text-sm font-medium text-slate-700 hover:bg-slate-50 hover:text-primary flex items-center gap-2 transition-colors"
          >
            <Edit2 className="w-4 h-4" />
            Editar Cliente / CSF
          </button>

          <div className="h-px bg-slate-100 my-1 mx-2"></div>

          {cliente.estatus !== 'ACTIVO' && (
            <button
              onClick={() => handleChangeEstatus('ACTIVO')}
              className="w-full px-4 py-2 text-left text-sm font-medium text-slate-700 hover:bg-success/10 hover:text-success flex items-center gap-2 transition-colors"
            >
              <div className="w-4 h-4 rounded-full border-2 border-success"></div>
              Marcar como ACTIVO
            </button>
          )}

          {cliente.estatus !== 'LEAD' && (
            <button
              onClick={() => handleChangeEstatus('LEAD')}
              className="w-full px-4 py-2 text-left text-sm font-medium text-slate-700 hover:bg-blue-500/10 hover:text-blue-600 flex items-center gap-2 transition-colors"
            >
              <div className="w-4 h-4 rounded-full border-2 border-blue-500"></div>
              Marcar como LEAD
            </button>
          )}

          {cliente.estatus !== 'INACTIVO' && (
            <button
              onClick={() => handleChangeEstatus('INACTIVO')}
              className="w-full px-4 py-2 text-left text-sm font-medium text-slate-700 hover:bg-slate-100 hover:text-slate-600 flex items-center gap-2 transition-colors"
            >
              <div className="w-4 h-4 rounded-full border-2 border-slate-400"></div>
              Marcar como INACTIVO
            </button>
          )}

          <div className="h-px bg-slate-100 my-1 mx-2"></div>
          <button
            onClick={() => {
              setIsOpen(false);
              handleDelete();
            }}
            className="w-full px-4 py-2 text-left text-sm font-medium text-danger hover:bg-red-50 flex items-center gap-2 transition-colors"
          >
            <Trash2 className="w-4 h-4" />
            Eliminar
          </button>
        </div>
      )}

      {/* Edit Modal */}
      {isEditOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/40 backdrop-blur-sm animate-in fade-in duration-200">
          <div
            className="bg-white rounded-2xl shadow-2xl w-full max-w-xl max-h-[90vh] flex flex-col overflow-hidden animate-in zoom-in-95 duration-200"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="p-5 border-b border-slate-100 flex justify-between items-center bg-slate-50/50 shrink-0">
              <h2 className="text-xl font-bold text-text-main flex items-center gap-2">
                <Edit2 className="w-5 h-5 text-primary" />
                Editar Cliente y Datos Fiscales
              </h2>
              <button
                onClick={() => setIsEditOpen(false)}
                className="text-slate-400 hover:text-slate-600 hover:bg-slate-100 p-1.5 rounded-lg transition-colors"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleUpdate} className="p-6 space-y-4 overflow-y-auto text-left">
              {error && (
                <div className="p-3 bg-red-50 text-red-600 rounded-lg text-sm font-medium border border-red-100">
                  {error}
                </div>
              )}

              {/* Subir / Actualizar Constancia de Situación Fiscal */}
              <CsfUploaderCard
                mode="compact"
                clienteId={cliente.id}
                existingUrlCsf={fields.url_csf}
                existingEstatusSat={fields.estatus_sat}
                existingRegimenFiscal={fields.regimen_fiscal}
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
                      value={fields.nombre}
                      onChange={(e) => setFields({ ...fields, nombre: e.target.value })}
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
                  onClick={() => setIsEditOpen(false)}
                  disabled={isUpdating}
                  className="px-4 py-2 text-slate-600 font-medium hover:bg-slate-100 rounded-lg transition-colors"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={isUpdating}
                  className="bg-primary hover:bg-primary-light text-white px-6 py-2 rounded-lg font-medium transition-colors shadow-lg shadow-primary/20 flex items-center gap-2 disabled:opacity-70"
                >
                  {isUpdating ? <Loader2 className="w-5 h-5 animate-spin" /> : 'Actualizar Cliente'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
