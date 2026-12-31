'use client';

import React, { useState } from 'react';
import {
  X,
  Download,
  FolderArchive,
  ShieldCheck,
  Receipt,
  Send,
  Loader2,
  CheckCircle2,
  Clock,
  AlertTriangle,
  Copy,
  Check,
  Ban,
  RefreshCw,
  Plus,
  FileText,
  ChevronDown,
} from 'lucide-react';
import {
  cancelarFacturaCFDI,
  consultarEstatusCancelacionCFDI,
  cancelarComplementoPagoREP,
  reenviarFacturaCFDI,
  reenviarComplementoPagoREP,
  type SatCancelMotive,
} from '@/app/(dashboard)/crm/facturacion/actions';

const SAT_MOTIVOS_CANCELACION: Array<{
  clave: SatCancelMotive;
  titulo: string;
  descripcion: string;
}> = [
  {
    clave: '02',
    titulo: '02 — Comprobante emitido con errores sin relación',
    descripcion: 'El más común: hubo error en datos/concepto/monto o el cliente solicitó cancelar sin sustituir con UUID.',
  },
  {
    clave: '01',
    titulo: '01 — Comprobante emitido con errores con relación',
    descripcion: 'Sustituye esta factura por una nueva ya timbrada (requiere el UUID de la factura sustituta).',
  },
  {
    clave: '03',
    titulo: '03 — No se llevó a cabo la operación',
    descripcion: 'El servicio o proyecto fue cancelado y finalmente no se realizó ni cobró.',
  },
  {
    clave: '04',
    titulo: '04 — Operación nominativa relacionada en factura global',
    descripcion: 'Solo cuando la operación se incluyó en una factura global al público en general.',
  },
];

function fmtMoney(amount: number, moneda = 'MXN') {
  return `$${Number(amount || 0).toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })} ${moneda}`;
}

export function ExpedienteFiscalModal({
  factura,
  onClose,
  onOpenRepModal,
  onOpenPagoModal,
  onNotify,
}: {
  factura: any;
  onClose: () => void;
  onOpenRepModal: (factura: any, pago: any, indexInList: number) => void;
  onOpenPagoModal: (factura: any) => void;
  onNotify: (msg: string, type: 'success' | 'error') => void;
}) {
  const [copiedUuid, setCopiedUuid] = useState<string | null>(null);
  const [resendingInvoice, setResendingInvoice] = useState(false);
  const [resendingRepId, setResendingRepId] = useState<string | null>(null);
  const [checkingSat, setCheckingSat] = useState(false);

  // Cancelación de Factura Principal
  const [showCancelSection, setShowCancelSection] = useState(false);
  const [cancelMotive, setCancelMotive] = useState<SatCancelMotive>('02');
  const [cancelSubstitution, setCancelSubstitution] = useState('');
  const [cancelingInvoice, setCancelingInvoice] = useState(false);
  const [cancelError, setCancelError] = useState<string | null>(null);

  // Cancelación de un REP específico
  const [repToCancel, setRepToCancel] = useState<any | null>(null);
  const [repCancelMotive, setRepCancelMotive] = useState<SatCancelMotive>('02');
  const [repCancelSub, setRepCancelSub] = useState('');
  const [cancelingRep, setCancelingRep] = useState(false);

  if (!factura) return null;

  const moneda = factura.es_usa ? 'USD' : 'MXN';
  const pagos: any[] = Array.isArray(factura.pagos_parciales) ? factura.pagos_parciales : [];
  const activeStampedReps = pagos.filter((p) => Boolean(p.uuid_complemento) && !p.complemento_cancelado);
  const allStampedReps = pagos.filter((p) => Boolean(p.uuid_complemento));
  const pendingReps = factura.metodo_pago === 'PPD'
    ? pagos.filter((p) => !p.uuid_complemento || p.complemento_cancelado)
    : [];
  const isCanceled = factura.estatus_cfdi === 'CANCELADO' || factura.cancelacion_estatus === 'accepted';
  const isPendingCancel =
    !isCanceled && (factura.cancelacion_estatus === 'pending' || factura.cancelacion_estatus === 'verifying');
  const saldoPendiente = Math.max(0, Number((factura.monto_total - (factura.monto_pagado || 0)).toFixed(2)));
  const totalFilesCount =
    2 + allStampedReps.length * 2 + (isCanceled ? 2 : 0);

  const handleCopy = (val: string, key: string) => {
    navigator.clipboard.writeText(val);
    setCopiedUuid(key);
    setTimeout(() => setCopiedUuid(null), 1800);
  };

  const handleResendFactura = async () => {
    setResendingInvoice(true);
    const res = await reenviarFacturaCFDI(factura.id);
    setResendingInvoice(false);
    if (res.success) {
      onNotify(`CFDI 4.0 reenviado por correo a ${res.email}`, 'success');
    } else {
      onNotify(res.error || 'No se pudo reenviar la factura', 'error');
    }
  };

  const handleCheckSatStatus = async () => {
    setCheckingSat(true);
    const res = await consultarEstatusCancelacionCFDI(factura.id);
    setCheckingSat(false);
    if (res.success) {
      onNotify(res.message || 'Estatus actualizado desde el SAT.', 'success');
    } else {
      onNotify(res.error || 'No se pudo consultar el SAT.', 'error');
    }
  };

  const handleCancelInvoice = async (e: React.FormEvent) => {
    e.preventDefault();
    setCancelError(null);
    if (!confirm(`¿Confirmas solicitar la CANCELACIÓN OFICIAL ante el SAT de la factura ${factura.folio_fiscal || factura.folio} con motivo ${cancelMotive}? Esta operación es irreversible si el SAT la acepta.`)) {
      return;
    }
    setCancelingInvoice(true);
    const res = await cancelarFacturaCFDI(factura.id, {
      motive: cancelMotive,
      substitution: cancelMotive === '01' ? cancelSubstitution : undefined,
    });
    setCancelingInvoice(false);
    if (res.success) {
      setShowCancelSection(false);
      onNotify(res.message || 'Solicitud de cancelación procesada ante el SAT.', 'success');
    } else {
      setCancelError(res.error || 'El SAT rechazó la solicitud de cancelación.');
      onNotify(res.error || 'Error al cancelar ante el SAT.', 'error');
    }
  };

  const handleCancelRep = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!repToCancel) return;
    if (!confirm(`¿Confirmas cancelar ante el SAT el Complemento de Pago (Parcialidad #${repToCancel.num_parcialidad || 1})?`)) {
      return;
    }
    setCancelingRep(true);
    const res = await cancelarComplementoPagoREP(repToCancel.id, {
      motive: repCancelMotive,
      substitution: repCancelMotive === '01' ? repCancelSub : undefined,
    });
    setCancelingRep(false);
    if (res.success) {
      setRepToCancel(null);
      setRepCancelSub('');
      onNotify(res.message || 'Complemento de Pago cancelado ante el SAT.', 'success');
    } else {
      onNotify(res.error || 'Error al cancelar el Complemento de Pago.', 'error');
    }
  };

  return (
    <div
      className="fixed inset-0 bg-slate-900/65 backdrop-blur-sm z-[75] flex items-center justify-center p-3 sm:p-5 animate-in fade-in print:hidden"
      onClick={onClose}
    >
      <div
        className="bg-slate-50 rounded-2xl shadow-2xl w-full max-w-3xl max-h-[92vh] flex flex-col overflow-hidden border border-slate-200 animate-in zoom-in-95 duration-200"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header Corporativo Movida */}
        <div className="px-6 py-4 bg-gradient-to-r from-[#00015c] to-[#0070c0] text-white flex flex-wrap items-start justify-between gap-3 shrink-0">
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <ShieldCheck className="w-5 h-5 text-[#58b7ff]" />
              <h2 className="text-lg font-extrabold">Expediente Fiscal SAT (CFDI 4.0)</h2>
              {isCanceled ? (
                <span className="px-2.5 py-0.5 rounded-full bg-rose-500 text-white text-[10px] font-black uppercase">
                  Cancelada SAT
                </span>
              ) : isPendingCancel ? (
                <span className="px-2.5 py-0.5 rounded-full bg-amber-400 text-amber-950 text-[10px] font-black uppercase">
                  Cancelación Pendiente Buzón
                </span>
              ) : (
                <span className="px-2.5 py-0.5 rounded-full bg-emerald-400 text-emerald-950 text-[10px] font-black uppercase">
                  Vigente SAT · {factura.metodo_pago || 'PUE'}
                </span>
              )}
            </div>
            <p className="text-xs text-blue-100 mt-1">
              Folio Fiscal <strong>#{factura.folio_fiscal || factura.folio}</strong> ({factura.folio}) ·{' '}
              <strong>{factura.cliente?.razon_social || factura.cliente?.empresa || factura.cliente?.nombre}</strong>
              {factura.cliente?.rfc_taxid ? ` · RFC ${factura.cliente.rfc_taxid}` : ''}
            </p>
            {factura.uuid_sat && (
              <div className="mt-1 flex items-center gap-1.5 text-[11px] font-mono text-blue-200">
                <span>UUID: {factura.uuid_sat}</span>
                <button
                  type="button"
                  onClick={() => handleCopy(factura.uuid_sat, 'main-uuid')}
                  className="p-0.5 hover:text-white cursor-pointer"
                  title="Copiar UUID SAT"
                >
                  {copiedUuid === 'main-uuid' ? <Check className="w-3.5 h-3.5 text-emerald-300" /> : <Copy className="w-3.5 h-3.5" />}
                </button>
              </div>
            )}
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <a
              href={`/api/fiscal/descargar?facturaId=${factura.id}&tipo=expediente_zip`}
              download
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white hover:bg-blue-50 text-[#00015c] text-xs font-extrabold shadow-sm transition-colors whitespace-nowrap"
              title="Descargar PDF + XML de la factura, todos los REPs y acuses en un solo archivo .ZIP"
            >
              <FolderArchive className="w-4 h-4 text-[#0070c0]" />
              Todo en .ZIP ({totalFilesCount})
            </a>
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-lg hover:bg-white/15 transition-colors cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Contenido Scrolleable */}
        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {/* 1. Factura Principal (CFDI 4.0) */}
          <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-3 shadow-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-xs font-extrabold uppercase tracking-wider text-[#00015c] flex items-center gap-1.5">
                  <FileText className="w-4 h-4 text-[#0070c0]" />
                  1. Factura Principal (CFDI 4.0 Tipo I)
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Total: <strong className="text-slate-900 font-mono">{fmtMoney(factura.monto_total, moneda)}</strong> · Método:{' '}
                  <strong>{factura.metodo_pago || 'PUE'}</strong> · Forma: <strong>{factura.forma_pago || '03'}</strong> · Uso:{' '}
                  <strong>{factura.uso_cfdi || 'G03'}</strong>
                </p>
              </div>
              <div className="flex items-center gap-1.5 flex-wrap">
                <a
                  href={`/api/fiscal/descargar?facturaId=${factura.id}&tipo=pdf`}
                  download
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 text-xs font-bold transition-colors"
                >
                  <Download className="w-3.5 h-3.5" /> PDF
                </a>
                <a
                  href={`/api/fiscal/descargar?facturaId=${factura.id}&tipo=xml`}
                  download
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-800 border border-slate-200 text-xs font-bold transition-colors"
                >
                  <Download className="w-3.5 h-3.5" /> XML
                </a>
                <button
                  type="button"
                  disabled={resendingInvoice}
                  onClick={handleResendFactura}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-white hover:bg-blue-50 text-[#00015c] border border-slate-200 text-xs font-semibold transition-colors cursor-pointer disabled:opacity-50"
                >
                  {resendingInvoice ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5 text-[#0070c0]" />}
                  Reenviar
                </button>
              </div>
            </div>

            {/* Banner Cancelación Pendiente en Buzón Tributario */}
            {isPendingCancel && (
              <div className="rounded-xl bg-amber-50 border border-amber-300 p-3 flex flex-wrap items-center justify-between gap-2">
                <div className="text-xs text-amber-950">
                  <strong className="flex items-center gap-1">
                    <Clock className="w-3.5 h-3.5 text-amber-600" />
                    Cancelación en proceso ante el SAT (Motivo {factura.cancelacion_motivo || '02'})
                  </strong>
                  <p className="text-[11px] text-amber-800 mt-0.5">
                    Esperando aceptación del cliente en su Buzón Tributario (72 hrs hábiles). Si no responde, el SAT la cancela automáticamente.
                  </p>
                </div>
                <button
                  type="button"
                  disabled={checkingSat}
                  onClick={handleCheckSatStatus}
                  className="px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                >
                  {checkingSat ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RefreshCw className="w-3.5 h-3.5" />}
                  Consultar Estatus SAT
                </button>
              </div>
            )}

            {/* Banner Factura Cancelada + Descarga de Acuses SAT */}
            {isCanceled && (
              <div className="rounded-xl bg-rose-50 border border-rose-200 p-3 flex flex-wrap items-center justify-between gap-2">
                <div className="text-xs text-rose-950">
                  <strong className="flex items-center gap-1">
                    <Ban className="w-3.5 h-3.5 text-rose-600" />
                    Factura Cancelada Oficialmente ante el SAT
                  </strong>
                  <p className="text-[11px] text-rose-800 mt-0.5">
                    Motivo SAT: <strong>{factura.cancelacion_motivo || '—'}</strong>
                    {factura.fecha_cancelacion
                      ? ` · Fecha: ${new Date(factura.fecha_cancelacion).toLocaleDateString('es-MX')}`
                      : ''}
                    {factura.cancelacion_sustitucion_uuid
                      ? ` · Sustituida por UUID: ${factura.cancelacion_sustitucion_uuid}`
                      : ''}
                  </p>
                </div>
                <div className="flex items-center gap-1.5">
                  <a
                    href={`/api/fiscal/descargar?facturaId=${factura.id}&tipo=acuse_pdf`}
                    download
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold"
                  >
                    <Download className="w-3.5 h-3.5" /> Acuse PDF
                  </a>
                  <a
                    href={`/api/fiscal/descargar?facturaId=${factura.id}&tipo=acuse_xml`}
                    download
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white hover:bg-rose-100 text-rose-800 border border-rose-300 text-xs font-bold"
                  >
                    <Download className="w-3.5 h-3.5" /> Acuse XML
                  </a>
                </div>
              </div>
            )}
          </div>

          {/* 2. Complementos de Pago (REP 2.0) — 1 o N parcialidades */}
          {(factura.metodo_pago === 'PPD' || pagos.length > 0) && (
            <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-3 shadow-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-xs font-extrabold uppercase tracking-wider text-[#00015c] flex items-center gap-1.5">
                    <Receipt className="w-4 h-4 text-[#0070c0]" />
                    2. Complementos de Pago (REP 2.0) · {activeStampedReps.length} timbrado(s)
                    {pendingReps.length > 0 && (
                      <span className="px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 text-[10px] font-bold">
                        {pendingReps.length} pendiente(s)
                      </span>
                    )}
                  </h3>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Abonado: <strong className="text-emerald-700 font-mono">{fmtMoney(factura.monto_pagado || 0, moneda)}</strong> · Saldo pendiente:{' '}
                    <strong className="text-slate-900 font-mono">{fmtMoney(saldoPendiente, moneda)}</strong>
                  </p>
                </div>

                {!isCanceled && saldoPendiente > 0.05 && (
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onOpenPagoModal(factura);
                    }}
                    className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" /> Registrar Abono
                  </button>
                )}
              </div>

              {pagos.length === 0 ? (
                <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50 p-4 text-xs text-slate-500 text-center">
                  Esta factura <strong>PPD</strong> todavía no recibe abonos. Cuando el cliente pague (en 1 pago o en varias parcialidades), registra el abono o concílialo desde WhatsApp/Contable y aquí aparecerán todos sus <strong>Complementos de Pago (PDF + XML)</strong> ordenados por parcialidad.
                </div>
              ) : (
                <div className="space-y-2.5">
                  {pagos.map((pago, idx) => {
                    const isRepCanceled = Boolean(pago.complemento_cancelado);
                    const hasActiveRep = Boolean(pago.uuid_complemento) && !isRepCanceled;
                    const canStampRep = factura.metodo_pago === 'PPD' && !isCanceled && !hasActiveRep;

                    return (
                      <div
                        key={pago.id}
                        className={`rounded-xl border p-3 space-y-2 ${
                          hasActiveRep
                            ? 'bg-emerald-50/40 border-emerald-200'
                            : isRepCanceled
                              ? 'bg-rose-50/40 border-rose-200'
                              : 'bg-amber-50/50 border-amber-200'
                        }`}
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="px-2 py-0.5 rounded bg-[#00015c]/10 text-[#00015c] font-mono text-[11px] font-bold">
                              Parcialidad #{pago.num_parcialidad || idx + 1}
                            </span>
                            <span className="text-sm font-black text-slate-900 font-mono">
                              {fmtMoney(pago.monto, moneda)}
                            </span>
                            <span className="text-[11px] text-slate-500">
                              {new Date(pago.fecha).toLocaleDateString('es-MX')} {pago.hora_pago ? `· ${pago.hora_pago} hrs` : ''}
                            </span>
                            {isRepCanceled && (
                              <span className="px-2 py-0.5 rounded-full bg-rose-100 text-rose-700 text-[10px] font-bold">
                                REP Cancelado SAT
                              </span>
                            )}
                          </div>

                          <div className="flex items-center gap-1.5 flex-wrap">
                            {canStampRep && (
                              <button
                                type="button"
                                onClick={() => {
                                  onClose();
                                  onOpenRepModal(factura, pago, idx);
                                }}
                                className="px-3 py-1.5 rounded-lg bg-[#00015c] hover:bg-[#0070c0] text-white text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
                              >
                                <ShieldCheck className="w-3.5 h-3.5" />
                                {isRepCanceled ? 'Timbrar Nuevo REP' : 'Timbrar REP 2.0'}
                              </button>
                            )}

                            {hasActiveRep && (
                              <>
                                <a
                                  href={`/api/fiscal/descargar?pagoId=${pago.id}&tipo=pdf`}
                                  download
                                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-rose-100 hover:bg-rose-200 text-rose-800 text-xs font-bold"
                                >
                                  <Download className="w-3 h-3" /> PDF REP
                                </a>
                                <a
                                  href={`/api/fiscal/descargar?pagoId=${pago.id}&tipo=xml`}
                                  download
                                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-200 hover:bg-slate-300 text-slate-800 text-xs font-bold"
                                >
                                  <Download className="w-3 h-3" /> XML REP
                                </a>
                                <button
                                  type="button"
                                  disabled={resendingRepId === pago.id}
                                  onClick={async () => {
                                    setResendingRepId(pago.id);
                                    const res = await reenviarComplementoPagoREP(pago.id);
                                    setResendingRepId(null);
                                    onNotify(
                                      res.success ? `REP reenviado a ${res.email}` : res.error || 'Error reenviando REP',
                                      res.success ? 'success' : 'error'
                                    );
                                  }}
                                  className="inline-flex items-center gap-1 px-2 py-1.5 rounded-lg bg-white border border-slate-200 hover:border-[#0070c0] text-slate-700 text-xs font-semibold cursor-pointer"
                                  title="Reenviar REP por correo al cliente"
                                >
                                  {resendingRepId === pago.id ? (
                                    <Loader2 className="w-3 h-3 animate-spin" />
                                  ) : (
                                    <Send className="w-3 h-3 text-[#0070c0]" />
                                  )}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setRepToCancel(pago);
                                    setRepCancelMotive('02');
                                    setRepCancelSub('');
                                  }}
                                  className="inline-flex items-center gap-1 px-2 py-1.5 rounded-lg bg-white border border-rose-200 hover:bg-rose-50 text-rose-700 text-[11px] font-bold cursor-pointer"
                                  title="Cancelar este Complemento de Pago ante el SAT"
                                >
                                  <Ban className="w-3 h-3" /> Cancelar
                                </button>
                              </>
                            )}

                            {isRepCanceled && (
                              <>
                                <a
                                  href={`/api/fiscal/descargar?pagoId=${pago.id}&tipo=acuse_pdf`}
                                  download
                                  className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-rose-100 text-rose-800 text-[11px] font-bold"
                                >
                                  <Download className="w-3 h-3" /> Acuse PDF
                                </a>
                                <a
                                  href={`/api/fiscal/descargar?pagoId=${pago.id}&tipo=acuse_xml`}
                                  download
                                  className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-white border border-rose-200 text-rose-800 text-[11px] font-bold"
                                >
                                  <Download className="w-3 h-3" /> Acuse XML
                                </a>
                              </>
                            )}
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-slate-600">
                          {pago.saldo_anterior != null && (
                            <span>Saldo Ant.: <strong className="font-mono">{fmtMoney(pago.saldo_anterior, moneda)}</strong></span>
                          )}
                          {pago.saldo_insoluto != null && (
                            <span>Saldo Insoluto: <strong className="font-mono text-slate-900">{fmtMoney(pago.saldo_insoluto, moneda)}</strong></span>
                          )}
                          {pago.referencia && (
                            <span>Op.: <strong className="font-mono">{pago.referencia}</strong></span>
                          )}
                          {pago.uuid_complemento && (
                            <span className="font-mono text-[10px] text-emerald-800 flex items-center gap-1">
                              <CheckCircle2 className="w-3 h-3 text-emerald-600" />
                              UUID REP: {pago.uuid_complemento}
                            </span>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

              {/* Sub-formulario inline para cancelar un REP específico */}
              {repToCancel && (
                <form
                  onSubmit={handleCancelRep}
                  className="rounded-xl border-2 border-rose-300 bg-rose-50/80 p-3.5 space-y-2.5 animate-in fade-in"
                >
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-extrabold text-rose-900 flex items-center gap-1.5">
                      <Ban className="w-4 h-4 text-rose-600" />
                      Cancelar Complemento de Pago (Parcialidad #{repToCancel.num_parcialidad || 1}) ante el SAT
                    </span>
                    <button
                      type="button"
                      onClick={() => setRepToCancel(null)}
                      className="text-rose-600 hover:text-rose-800 cursor-pointer"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                  <select
                    value={repCancelMotive}
                    onChange={(e) => setRepCancelMotive(e.target.value as SatCancelMotive)}
                    className="w-full px-3 py-2 rounded-lg border border-rose-200 bg-white text-xs font-semibold text-slate-800"
                  >
                    {SAT_MOTIVOS_CANCELACION.map((m) => (
                      <option key={m.clave} value={m.clave}>
                        {m.titulo}
                      </option>
                    ))}
                  </select>
                  {repCancelMotive === '01' && (
                    <input
                      type="text"
                      required
                      value={repCancelSub}
                      onChange={(e) => setRepCancelSub(e.target.value.toUpperCase())}
                      placeholder="UUID del nuevo REP sustituto (36 caracteres)"
                      className="w-full px-3 py-2 rounded-lg border border-rose-200 bg-white text-xs font-mono"
                    />
                  )}
                  <div className="flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setRepToCancel(null)}
                      className="px-3 py-1.5 rounded-lg bg-white border border-slate-200 text-xs font-semibold text-slate-700 cursor-pointer"
                    >
                      Volver
                    </button>
                    <button
                      type="submit"
                      disabled={cancelingRep}
                      className="px-3.5 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                    >
                      {cancelingRep ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Ban className="w-3.5 h-3.5" />}
                      Confirmar Cancelación REP
                    </button>
                  </div>
                </form>
              )}
            </div>
          )}

          {/* 3. Cancelación Oficial ante el SAT (CFDI 4.0) */}
          {!isCanceled && !isPendingCancel && (
            <div className="bg-white rounded-2xl border border-rose-200/80 overflow-hidden shadow-xs">
              <button
                type="button"
                onClick={() => setShowCancelSection((prev) => !prev)}
                className="w-full px-4 py-3 bg-rose-50/60 hover:bg-rose-50 text-xs font-extrabold text-rose-900 flex items-center justify-between cursor-pointer transition-colors"
              >
                <span className="flex items-center gap-2">
                  <Ban className="w-4 h-4 text-rose-600" />
                  3. Cancelar Factura Oficialmente ante el SAT (CFDI 4.0)
                </span>
                <ChevronDown className={`w-4 h-4 transition-transform ${showCancelSection ? 'rotate-180' : ''}`} />
              </button>

              {showCancelSection && (
                <form onSubmit={handleCancelInvoice} className="p-4 space-y-3 border-t border-rose-100">
                  {activeStampedReps.length > 0 && (
                    <div className="rounded-xl bg-amber-50 border border-amber-300 p-3 text-xs text-amber-950 flex items-start gap-2">
                      <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                      <span>
                        <strong>Regla del SAT:</strong> Esta factura tiene <strong>{activeStampedReps.length} Complemento(s) de Pago vigente(s)</strong>. Primero cancela los REPs en la Sección 2 de arriba y después podrás cancelar esta factura PPD.
                      </span>
                    </div>
                  )}

                  <div className="space-y-1.5">
                    <label className="block text-xs font-bold text-slate-700">Motivo oficial de cancelación SAT *</label>
                    <select
                      value={cancelMotive}
                      onChange={(e) => {
                        setCancelMotive(e.target.value as SatCancelMotive);
                        setCancelError(null);
                      }}
                      className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs font-semibold text-slate-800 outline-none focus:border-rose-500"
                    >
                      {SAT_MOTIVOS_CANCELACION.map((m) => (
                        <option key={m.clave} value={m.clave}>
                          {m.titulo}
                        </option>
                      ))}
                    </select>
                    <p className="text-[11px] text-slate-500">
                      {SAT_MOTIVOS_CANCELACION.find((m) => m.clave === cancelMotive)?.descripcion}
                    </p>
                  </div>

                  {cancelMotive === '01' && (
                    <div>
                      <label className="block text-xs font-bold text-slate-700 mb-1">
                        UUID de la Nueva Factura Sustituta *
                      </label>
                      <input
                        type="text"
                        required
                        value={cancelSubstitution}
                        onChange={(e) => setCancelSubstitution(e.target.value.toUpperCase())}
                        placeholder="Ej: 58C17340-A1A4-460E-980F-941685D83915"
                        className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs font-mono outline-none focus:border-rose-500"
                      />
                    </div>
                  )}

                  <div className="rounded-xl bg-slate-50 border border-slate-200 p-2.5 text-[11px] text-slate-600 leading-relaxed">
                    <strong>¿Cómo funciona ante el SAT?</strong> Si la factura tiene menos de 24 hrs o es menor a $1,000 MXN, se cancela de inmediato y se genera el <strong>Acuse SAT (PDF/XML)</strong>. Si supera esos límites, el SAT envía aviso al <strong>Buzón Tributario</strong> del cliente (72 hrs hábiles para aceptar/rechazar).
                  </div>

                  {cancelError && (
                    <div className="rounded-xl bg-rose-50 border border-rose-300 p-2.5 text-xs font-semibold text-rose-800">
                      {cancelError}
                    </div>
                  )}

                  <div className="flex justify-end gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => setShowCancelSection(false)}
                      className="px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold cursor-pointer"
                    >
                      Cancelar acción
                    </button>
                    <button
                      type="submit"
                      disabled={cancelingInvoice || activeStampedReps.length > 0}
                      className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold inline-flex items-center gap-1.5 shadow-sm cursor-pointer disabled:opacity-50"
                    >
                      {cancelingInvoice ? (
                        <>
                          <Loader2 className="w-3.5 h-3.5 animate-spin" /> Cancelando ante el SAT...
                        </>
                      ) : (
                        <>
                          <Ban className="w-3.5 h-3.5" /> Solicitar Cancelación ante el SAT
                        </>
                      )}
                    </button>
                  </div>
                </form>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
