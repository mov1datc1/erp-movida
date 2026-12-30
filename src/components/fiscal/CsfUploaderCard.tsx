'use client';

import React, { useRef, useState } from 'react';
import {
  Upload,
  FileCheck2,
  Loader2,
  AlertTriangle,
  ExternalLink,
  ShieldCheck,
  Sparkles,
  CheckCircle2,
} from 'lucide-react';
import { SAT_REGIMENES_FISCALES } from '@/lib/fiscal/satCatalogos';

export interface CsfResultPayload {
  rfc: string;
  razon_social: string;
  razon_social_original?: string;
  regimen_capital?: string | null;
  tipo_persona: 'MORAL' | 'FISICA';
  codigo_postal: string;
  regimen_fiscal: string;
  regimenes_detectados: Array<{ clave: string; descripcion: string; fecha_inicio?: string | null }>;
  direccion: string;
  colonia: string;
  ciudad: string;
  estatus_sat: string;
  correo_constancia?: string | null;
  url_csf?: string | null;
  verificado_sat_qr?: boolean;
  cp_pdf_original?: string | null;
  aviso_sat_qr?: string | null;
}

interface CsfUploaderCardProps {
  mode?: 'full' | 'compact';
  clienteId?: string;
  saveToClient?: boolean;
  existingUrlCsf?: string | null;
  existingFechaCsf?: string | Date | null;
  existingEstatusSat?: string | null;
  existingRegimenFiscal?: string | null;
  onExtracted?: (data: CsfResultPayload) => void;
  onRegimenPick?: (regimenClave: string) => void;
}

export function CsfUploaderCard({
  mode = 'compact',
  clienteId,
  saveToClient = false,
  existingUrlCsf,
  existingFechaCsf,
  existingEstatusSat,
  existingRegimenFiscal,
  onExtracted,
  onRegimenPick,
}: CsfUploaderCardProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [lastResult, setLastResult] = useState<CsfResultPayload | null>(null);
  const [urlCsf, setUrlCsf] = useState<string | null>(existingUrlCsf || null);

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploading(true);
    setError(null);

    try {
      const fd = new FormData();
      fd.append('file', file);
      if (clienteId) fd.append('clienteId', clienteId);
      if (saveToClient) fd.append('saveToClient', 'true');

      const res = await fetch('/api/fiscal/csf', { method: 'POST', body: fd });
      const json = await res.json();

      if (!res.ok || !json.success) {
        throw new Error(json.error || 'No se pudo leer la Constancia de Situación Fiscal');
      }

      const payload: CsfResultPayload = {
        ...json.data,
        url_csf: json.url_csf || null,
      };
      setLastResult(payload);
      if (json.url_csf) setUrlCsf(json.url_csf);
      onExtracted?.(payload);
    } catch (err: any) {
      setError(err?.message || 'Error al procesar el archivo CSF');
    } finally {
      setUploading(false);
      if (inputRef.current) inputRef.current.value = '';
    }
  };

  const regimenLabel = (() => {
    const code = lastResult?.regimen_fiscal || existingRegimenFiscal;
    if (!code) return null;
    const found = SAT_REGIMENES_FISCALES.find((r) => r.clave === code);
    return found ? `${found.clave} — ${found.descripcion}` : code;
  })();

  const estatusSat = lastResult?.estatus_sat || existingEstatusSat;
  const isSuspended = Boolean(estatusSat && estatusSat !== 'ACTIVO' && estatusSat !== 'REACTIVADO');

  if (mode === 'compact') {
    return (
      <div className="rounded-xl border border-[#0070c0]/25 bg-gradient-to-r from-[#00015c]/[0.03] to-[#0070c0]/[0.06] p-3 space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <div className="w-7 h-7 rounded-lg bg-[#00015c] text-white flex items-center justify-center shrink-0">
              <Sparkles className="w-3.5 h-3.5 text-[#58b7ff]" />
            </div>
            <div className="min-w-0">
              <div className="text-xs font-bold text-[#00015c] flex items-center gap-1.5">
                Constancia de Situación Fiscal (CSF)
                {urlCsf && (
                  <span className="inline-flex items-center gap-0.5 text-[10px] font-bold px-1.5 py-0.5 rounded-full bg-emerald-100 text-emerald-700">
                    <CheckCircle2 className="w-2.5 h-2.5" /> Cargada
                  </span>
                )}
              </div>
              <p className="text-[11px] text-slate-600 leading-tight">
                Sube el PDF o foto del SAT para autocompletar RFC, Razón Social, C.P. y Régimen Fiscal.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {urlCsf && (
              <a
                href={urlCsf}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white border border-slate-200 hover:border-[#0070c0] text-[11px] font-semibold text-slate-700 transition-colors"
              >
                <ExternalLink className="w-3 h-3 text-[#0070c0]" /> Ver CSF
              </a>
            )}
            <button
              type="button"
              disabled={uploading}
              onClick={() => inputRef.current?.click()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#00015c] hover:bg-[#0070c0] text-white text-[11px] font-bold transition-colors cursor-pointer disabled:opacity-60"
            >
              {uploading ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" /> Leyendo CSF...
                </>
              ) : (
                <>
                  <Upload className="w-3.5 h-3.5" /> {urlCsf ? 'Actualizar CSF' : 'Cargar CSF (PDF)'}
                </>
              )}
            </button>
            <input
              ref={inputRef}
              type="file"
              accept="application/pdf,image/jpeg,image/png,image/webp"
              onChange={handleFileChange}
              className="hidden"
            />
          </div>
        </div>

        {error && (
          <div className="text-[11px] text-red-700 bg-red-50 border border-red-200 rounded-lg px-2.5 py-1.5 flex items-center gap-1.5">
            <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
            {error}
          </div>
        )}

        {lastResult && (
          <div className="text-[11px] bg-white border border-emerald-200 rounded-lg px-2.5 py-2 space-y-1.5">
            <div className="flex flex-wrap items-center justify-between gap-2 text-emerald-800 font-semibold">
              <span className="flex items-center gap-1 flex-wrap">
                <FileCheck2 className="w-3.5 h-3.5 text-emerald-600" />
                CSF leída: <span className="font-mono">{lastResult.rfc}</span> · C.P. {lastResult.codigo_postal}
                {lastResult.verificado_sat_qr && (
                  <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-blue-50 text-[#00015c] border border-blue-200 text-[10px] font-bold">
                    <ShieldCheck className="w-2.5 h-2.5 text-[#0070c0]" /> Verificado SAT QR en vivo
                  </span>
                )}
              </span>
              <span
                className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${
                  isSuspended ? 'bg-red-100 text-red-700' : 'bg-emerald-100 text-emerald-700'
                }`}
              >
                Padrón SAT: {lastResult.estatus_sat}
              </span>
            </div>
            {lastResult.aviso_sat_qr && (
              <div className="text-[10px] font-semibold text-amber-900 bg-amber-50 border border-amber-200 rounded-md px-2 py-1">
                ⚡ {lastResult.aviso_sat_qr}
              </div>
            )}
            {lastResult.regimenes_detectados.length > 1 && (
              <div className="flex flex-wrap items-center gap-1.5 pt-1 border-t border-slate-100">
                <span className="text-[10px] font-bold text-slate-500">Varios regímenes detectados — elige el principal:</span>
                {lastResult.regimenes_detectados.map((r) => (
                  <button
                    key={r.clave}
                    type="button"
                    onClick={() => {
                      setLastResult((prev) => (prev ? { ...prev, regimen_fiscal: r.clave } : prev));
                      onRegimenPick?.(r.clave);
                    }}
                    className={`px-2 py-0.5 rounded-full text-[10px] font-bold border cursor-pointer transition-colors ${
                      lastResult.regimen_fiscal === r.clave
                        ? 'bg-[#00015c] text-white border-[#00015c]'
                        : 'bg-slate-50 text-slate-600 border-slate-200 hover:border-[#0070c0]'
                    }`}
                  >
                    {r.clave} · {r.descripcion.slice(0, 28)}
                  </button>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    );
  }

  // Modo 'full' (Expediente fiscal permanente en ficha de cliente /crm/clientes/[id])
  return (
    <div className="rounded-xl border border-[#0070c0]/25 bg-gradient-to-br from-[#00015c]/[0.02] to-[#0070c0]/[0.05] p-3.5 space-y-3">
      <div className="flex items-start justify-between gap-2">
        <div>
          <h4 className="text-xs font-extrabold uppercase tracking-wider text-[#00015c] flex items-center gap-1.5">
            <ShieldCheck className="w-4 h-4 text-[#0070c0]" />
            Constancia Fiscal (CSF)
          </h4>
          {existingFechaCsf || lastResult ? (
            <p className="text-[11px] text-slate-500 mt-0.5">
              Actualizada:{' '}
              {new Date(lastResult ? Date.now() : (existingFechaCsf as string)).toLocaleDateString('es-MX', {
                day: '2-digit',
                month: 'short',
                year: 'numeric',
              })}
            </p>
          ) : (
            <p className="text-[11px] text-slate-500 mt-0.5">
              Sube el PDF una sola vez y queda guardado para facturar CFDI 4.0.
            </p>
          )}
        </div>
        {estatusSat && (
          <span
            className={`px-2 py-0.5 rounded-full text-[10px] font-bold shrink-0 ${
              isSuspended ? 'bg-red-100 text-red-700' : 'bg-emerald-100 text-emerald-700'
            }`}
          >
            {estatusSat}
          </span>
        )}
      </div>

      {regimenLabel && (
        <div className="text-[11px] bg-white rounded-lg border border-slate-200 px-2.5 py-1.5 text-slate-700">
          <span className="text-[10px] uppercase font-bold text-slate-400 block">Régimen Fiscal SAT</span>
          <span className="font-semibold">{regimenLabel}</span>
        </div>
      )}

      {error && (
        <div className="text-[11px] text-red-700 bg-red-50 border border-red-200 rounded-lg px-2.5 py-1.5 flex items-center gap-1.5">
          <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
          {error}
        </div>
      )}

      {lastResult?.aviso_sat_qr && (
        <div className="text-[11px] font-semibold text-amber-900 bg-amber-50 border border-amber-200 rounded-lg px-2.5 py-1.5">
          ⚡ {lastResult.aviso_sat_qr}
        </div>
      )}

      {isSuspended && (
        <div className="text-[11px] text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-2.5 py-1.5 flex items-center gap-1.5">
          <AlertTriangle className="w-3.5 h-3.5 shrink-0 text-amber-600" />
          Atención: esta CSF indica estatus <strong>{estatusSat}</strong> en el padrón SAT.
        </div>
      )}

      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          disabled={uploading}
          onClick={() => inputRef.current?.click()}
          className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-[#00015c] hover:bg-[#0070c0] text-white text-xs font-bold transition-colors cursor-pointer disabled:opacity-60"
        >
          {uploading ? (
            <>
              <Loader2 className="w-3.5 h-3.5 animate-spin" /> Extrayendo datos...
            </>
          ) : (
            <>
              <Upload className="w-3.5 h-3.5" /> {urlCsf ? 'Reemplazar CSF' : 'Subir CSF (PDF)'}
            </>
          )}
        </button>

        {urlCsf && (
          <a
            href={urlCsf}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1 px-3 py-2 rounded-xl bg-white border border-slate-200 hover:border-[#0070c0] text-xs font-semibold text-slate-700 transition-colors"
          >
            <ExternalLink className="w-3.5 h-3.5 text-[#0070c0]" /> PDF
          </a>
        )}
      </div>

      <input
        ref={inputRef}
        type="file"
        accept="application/pdf,image/jpeg,image/png,image/webp"
        onChange={handleFileChange}
        className="hidden"
      />
    </div>
  );
}
