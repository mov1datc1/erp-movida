'use client';

import React, { useState, useEffect, useTransition, useRef } from 'react';
import { useRouter } from 'next/navigation';
import {
  Sparkles,
  Upload,
  MessageSquare,
  CheckCircle2,
  Clock,
  XCircle,
  CreditCard,
  Copy,
  Check,
  Search,
  RefreshCw,
  ExternalLink,
  Info,
  DollarSign,
  ArrowDownRight,
  ArrowUpRight,
  Send,
  Building,
  Tag,
  SlidersHorizontal,
  ChevronRight,
  FileCheck,
  Mail,
  Download,
  FileText,
  Globe,
  Receipt,
  Repeat,
  Users,
  FileSpreadsheet,
  LayoutList,
  LayoutGrid,
  Calendar,
  RotateCcw,
  Pencil,
  Trash2,
} from 'lucide-react';
import * as XLSX from 'xlsx';
import { ComprobanteGastoView, GastosBuzonStore } from '@/types/gastosAgent';
import {
  analizarYRegistrarComprobanteAction,
  conciliarComprobanteAction,
  descartarComprobanteAction,
  reactivarComprobanteAction,
  syncImapFinanceAction,
} from '../gastosActions';
import type { ImapFinanceSyncResult } from '@/lib/fiscal/imapFinanceSync';
import {
  computeNextCycleDueDate,
  detectRecurringPayableCandidate,
  type DuracionRecurrenciaCxp,
  type FrecuenciaRecurrenciaCxp,
} from '@/lib/fiscal/recurringPayablesUtils';

interface ProveedorOption {
  id: string;
  nombre: string;
  empresa?: string | null;
  es_consultor?: boolean;
  alias_pago?: string | null;
  tarifa_hora_default?: number | null;
  moneda_default?: string | null;
  medio_pago_default?: string | null;
}

interface CuentaPorPagarOption {
  id: string;
  folio: string;
  monto_total: number;
  monto_pagado: number;
  moneda?: string | null;
  monto_usd?: number | null;
  monto_pagado_usd?: number | null;
  tipo_cambio_ref?: number | null;
  es_monto_variable?: boolean;
  horas_trabajadas?: number | null;
  tarifa_hora?: number | null;
  periodo_mes?: string | null;
  proveedor?: {
    id?: string;
    nombre: string;
    empresa?: string | null;
    es_consultor?: boolean;
    alias_pago?: string | null;
  };
  descripcion?: string | null;
}

interface FacturaCobrarOption {
  id: string;
  folio: string;
  folio_fiscal?: string | null;
  monto_total: number;
  monto_pagado: number;
  es_usa?: boolean;
  es_mx?: boolean;
  requiere_cfdi?: boolean;
  estatus_cfdi?: string | null;
  uuid_sat?: string | null;
  numero_usa?: number | null;
  cliente?: {
    nombre: string;
    empresa?: string | null;
  };
}

type FacturaCategoria = 'USA' | 'CFDI' | 'SIN_SELLO' | 'PREFACTURA';

function getFacturaCategoria(fac: FacturaCobrarOption): FacturaCategoria {
  if (fac.es_usa) return 'USA';
  if (fac.requiere_cfdi || fac.uuid_sat || fac.estatus_cfdi === 'FACTURADO') return 'CFDI';
  if (fac.es_mx) return 'SIN_SELLO';
  return 'PREFACTURA';
}

function getFacturaBadgeLabel(cat: FacturaCategoria): string {
  switch (cat) {
    case 'USA':
      return 'USA · USD';
    case 'CFDI':
      return 'CFDI Con Sello';
    case 'SIN_SELLO':
      return 'Sin Sello MX';
    case 'PREFACTURA':
      return 'Prefactura';
  }
}

function getFacturaDisplayFolio(fac: FacturaCobrarOption): string {
  // Evitar mostrar UUIDs largos de 36 caracteres en lugar del folio legible (USA-1603, MX-20261205, PRE-6317)
  if (fac.folio && !/^[0-9a-f]{8}-[0-9a-f]{4}-/i.test(fac.folio)) {
    return fac.folio;
  }
  if (fac.folio_fiscal && fac.folio_fiscal.length <= 20) {
    return fac.folio_fiscal;
  }
  return fac.folio || fac.folio_fiscal || 'FAC';
}

interface ProyectoOption {
  id: string;
  nombre: string;
  codigo?: string | null;
}

interface Props {
  initialStore: GastosBuzonStore;
  cuentasPorPagar: CuentaPorPagarOption[];
  proveedores?: ProveedorOption[];
  facturasCobrar?: FacturaCobrarOption[];
  proyectos: ProyectoOption[];
}

export default function AgenteGastosWhatsAppView({
  initialStore,
  cuentasPorPagar,
  proveedores = [],
  facturasCobrar = [],
  proyectos,
}: Props) {
  const router = useRouter();
  const [store, setStore] = useState<GastosBuzonStore>(initialStore);
  const [isPending, startTransition] = useTransition();

  // Filtros (estatus + tipo + fecha + buscador + modo tabla/tarjetas)
  const [statusFilter, setStatusFilter] = useState<'PENDIENTES' | 'CONCILIADOS' | 'TODOS' | 'DESCARTADOS'>(() =>
    initialStore.comprobantes.some((c) => c.estado === 'PENDIENTE') ? 'PENDIENTES' : 'TODOS'
  );
  const [tipoFilter, setTipoFilter] = useState<'TODOS' | 'EGRESO' | 'INGRESO'>('TODOS');
  const [dateFilter, setDateFilter] = useState<'all' | 'this_month' | 'last_month' | '3m' | '6m' | 'this_year' | 'custom'>('all');
  const [customFrom, setCustomFrom] = useState<string>('');
  const [customTo, setCustomTo] = useState<string>('');
  const [viewMode, setViewMode] = useState<'table' | 'cards'>('table');
  const [searchTerm, setSearchTerm] = useState('');

  // Dropzone y subida manual / pegado de portapapeles
  const [pastedImage, setPastedImage] = useState<string | null>(null);
  const [pastedMime, setPastedMime] = useState<string>('image/jpeg');
  const [notaContexto, setNotaContexto] = useState('');
  const [remitenteManual, setRemitenteManual] = useState('Ricardo Zerpa');
  const [chatNombre, setChatNombre] = useState('Gastos & Fi Movida');
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [statusMessage, setStatusMessage] = useState<{
    type: 'success' | 'error';
    text: string;
    actionHref?: string;
    actionLabel?: string;
  } | null>(null);

  // Modal de Conciliación
  const [selectedComprobante, setSelectedComprobante] = useState<ComprobanteGastoView | null>(null);
  const [tipoEditado, setTipoEditado] = useState<'EGRESO' | 'INGRESO'>('EGRESO');
  const [conciliarModo, setConciliarModo] = useState<'CXC' | 'CXP' | 'NUEVA_CXP' | 'MOVIMIENTO'>('CXP');
  const [facturaTipoFiltro, setFacturaTipoFiltro] = useState<'TODAS' | FacturaCategoria>('TODAS');
  const [selectedCxpId, setSelectedCxpId] = useState<string>('');
  const [selectedFacturaId, setSelectedFacturaId] = useState<string>('');
  const [selectedCategoria, setSelectedCategoria] = useState<string>('Honorarios y Desarrollo');
  const [selectedProyectoId, setSelectedProyectoId] = useState<string>('');
  const [fechaReportada, setFechaReportada] = useState<string>('');
  const [tipoCambio, setTipoCambio] = useState<string>('20.00');
  const [liquidarConComision, setLiquidarConComision] = useState<boolean>(false);
  const [comisionPasarela, setComisionPasarela] = useState<string>('0');
  const [comisionModo, setComisionModo] = useState<'DESCONTAR' | 'SUMAR'>('DESCONTAR');
  const [fuentePagoCxc, setFuentePagoCxc] = useState<string>('PayPal');
  const [isReconciling, setIsReconciling] = useState(false);

  // Configuración para crear Nueva CXP / Consultor Variable / Suscripción desde el buzón
  const [nuevaCxpProveedorId, setNuevaCxpProveedorId] = useState<string>('');
  const [nuevaCxpProveedor, setNuevaCxpProveedor] = useState<string>('');
  const [nuevaCxpEmpresa, setNuevaCxpEmpresa] = useState<string>('');
  const [nuevaCxpAliasPago, setNuevaCxpAliasPago] = useState<string>('');
  const [nuevaCxpDesc, setNuevaCxpDesc] = useState<string>('');
  const [nuevaCxpEsVariable, setNuevaCxpEsVariable] = useState<boolean>(false);
  const [nuevaCxpEsAbonoParcial, setNuevaCxpEsAbonoParcial] = useState<boolean>(false);
  const [nuevaCxpTotalMes, setNuevaCxpTotalMes] = useState<string>('');
  const [nuevaCxpHoras, setNuevaCxpHoras] = useState<string>('');
  const [nuevaCxpTarifa, setNuevaCxpTarifa] = useState<string>('');
  const [nuevaCxpPeriodoMes, setNuevaCxpPeriodoMes] = useState<string>(() => new Date().toISOString().slice(0, 7));
  const [nuevaCxpRecurrente, setNuevaCxpRecurrente] = useState<boolean>(true);
  const [nuevaCxpFrecuencia, setNuevaCxpFrecuencia] = useState<FrecuenciaRecurrenciaCxp>('MENSUAL');
  const [nuevaCxpDiaMes, setNuevaCxpDiaMes] = useState<number>(15);
  const [nuevaCxpDuracion, setNuevaCxpDuracion] = useState<DuracionRecurrenciaCxp>('INFINITA');
  const [nuevaCxpFechaFin, setNuevaCxpFechaFin] = useState<string>('');
  const [nuevaCxpProgramarProximo, setNuevaCxpProgramarProximo] = useState<boolean>(true);
  const [nuevaCxpSugerenciaMotivo, setNuevaCxpSugerenciaMotivo] = useState<string | null>(null);

  // Sincronización IMAP + Paquete Contador
  const [isSyncingImap, setIsSyncingImap] = useState(false);
  const [lastImapSync, setLastImapSync] = useState<ImapFinanceSyncResult | null>(null);
  const [contadorMes, setContadorMes] = useState<string>(() => new Date().toISOString().slice(0, 7));

  // Copiado al portapapeles
  const [copiedRef, setCopiedRef] = useState<string | null>(null);
  const [showWebhookGuide, setShowWebhookGuide] = useState(false);

  const fileInputRef = useRef<HTMLInputElement>(null);

  // Escuchar pegado global de imágenes con Ctrl+V / Cmd+V
  useEffect(() => {
    const handlePaste = (e: ClipboardEvent) => {
      const items = e.clipboardData?.items;
      if (!items) return;

      for (let i = 0; i < items.length; i++) {
        if (items[i].type.indexOf('image') !== -1) {
          const file = items[i].getAsFile();
          if (file) {
            const reader = new FileReader();
            reader.onload = (loadEvt) => {
              const base64 = loadEvt.target?.result as string;
              setPastedImage(base64);
              setPastedMime(file.type || 'image/jpeg');
              setStatusMessage({
                type: 'success',
                text: 'Imagen pegada desde el portapapeles. Agrega una nota opcional y presiona "Analizar con IA".',
              });
            };
            reader.readAsDataURL(file);
          }
          break;
        }
      }
    };

    window.addEventListener('paste', handlePaste);
    return () => window.removeEventListener('paste', handlePaste);
  }, []);

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = (loadEvt) => {
      const base64 = loadEvt.target?.result as string;
      setPastedImage(base64);
      setPastedMime(file.type || 'image/jpeg');
      setStatusMessage({
        type: 'success',
        text: 'Archivo cargado. Presiona "Analizar con IA" para procesar el comprobante.',
      });
    };
    reader.readAsDataURL(file);
  };

  const ejecutarAnalisisVision = async () => {
    if (!pastedImage) return;

    setIsAnalyzing(true);
    setStatusMessage(null);

    try {
      const result = await analizarYRegistrarComprobanteAction({
        imageBase64: pastedImage,
        mimeType: pastedMime,
        notaContexto: notaContexto.trim() || undefined,
        remitente: remitenteManual.trim() || undefined,
        chatNombre: chatNombre.trim() || undefined,
      });

      if (!result.success || !result.comprobantes) {
        setStatusMessage({
          type: 'error',
          text: result.error || 'No se pudo procesar la imagen.',
        });
      } else {
        setStore((prev) => ({
          ...prev,
          comprobantes: [...(result.comprobantes || []), ...prev.comprobantes],
        }));
        setPastedImage(null);
        setNotaContexto('');
        setStatusMessage({
          type: 'success',
          text: `¡Éxito! Se detectaron y registraron ${result.comprobantes.length} comprobante(s) en el buzón.`,
        });
      }
    } catch (err: any) {
      setStatusMessage({
        type: 'error',
        text: err.message || 'Error inesperado durante el análisis.',
      });
    } finally {
      setIsAnalyzing(false);
    }
  };

  const handleCopy = (text: string, id: string) => {
    navigator.clipboard.writeText(text);
    setCopiedRef(id);
    setTimeout(() => setCopiedRef(null), 2000);
  };

  const handleSyncImap = async () => {
    setIsSyncingImap(true);
    setStatusMessage(null);
    try {
      const res = await syncImapFinanceAction();
      if (res.store) setStore(res.store);
      if (res.syncResult) setLastImapSync(res.syncResult);
      if (res.success) {
        setStatusMessage({
          type: 'success',
          text: res.syncResult?.message || 'Buzón IMAP sincronizado correctamente.',
        });
      } else {
        setStatusMessage({
          type: 'error',
          text: res.error || res.syncResult?.message || 'Error al sincronizar el correo IMAP.',
        });
      }
    } catch (err: any) {
      setStatusMessage({ type: 'error', text: err?.message || 'Error inesperado en IMAP.' });
    } finally {
      setIsSyncingImap(false);
    }
  };

  const handleOpenConciliarModal = (comp: ComprobanteGastoView) => {
    setSelectedComprobante(comp);
    setTipoEditado(comp.tipo === 'INGRESO' ? 'INGRESO' : 'EGRESO');
    setFacturaTipoFiltro('TODAS');
    setFechaReportada(comp.fecha || new Date().toISOString().split('T')[0]);
    try {
      const savedRate = window.localStorage.getItem('movida_fx_rate_usd');
      setTipoCambio(comp.tipo_cambio ? String(comp.tipo_cambio) : savedRate || '20.00');
    } catch {
      setTipoCambio(comp.tipo_cambio ? String(comp.tipo_cambio) : '20.00');
    }

    // Buscar factura CXC coincidente priorizando (1) cliente + monto exacto, (2) monto exacto, (3) cliente
    const searchStr = `${comp.pagador} ${comp.destinatario} ${comp.nota_whatsapp || ''} ${comp.proyecto_nombre || ''}`.toLowerCase();
    const scoreFactura = (fac: FacturaCobrarOption) => {
      const pendiente = Math.max(0, fac.monto_total - fac.monto_pagado);
      const coincideMontoExacto =
        Math.abs(pendiente - comp.monto) < 5 ||
        (Boolean(comp.subtotal) && Math.abs(pendiente - Number(comp.subtotal)) < 5);
      const coincideMontoConComision = pendiente > comp.monto && pendiente - comp.monto <= pendiente * 0.15;
      const clientTokens = `${fac.cliente?.empresa || ''} ${fac.cliente?.nombre || ''}`
        .toLowerCase()
        .split(/\s+/)
        .filter((w) => w.length >= 4);
      const coincideCliente = clientTokens.some((tok) => searchStr.includes(tok));
      if (coincideCliente && coincideMontoExacto) return 4;
      if (coincideCliente && coincideMontoConComision) return 3;
      if (coincideMontoExacto) return 2;
      if (coincideCliente) return 1;
      return 0;
    };
    const rankedFacturas = [...facturasCobrar]
      .map((fac) => ({ fac, score: scoreFactura(fac) }))
      .filter((x) => x.score > 0)
      .sort((a, b) => b.score - a.score);
    const matchingFac = rankedFacturas[0]?.fac;
    setSelectedFacturaId(matchingFac?.id || facturasCobrar[0]?.id || '');
    const initialFac = matchingFac || facturasCobrar[0];
    const detectedSource = /paypal/i.test(`${comp.medio_pago} ${comp.banco || ''} ${comp.nota_whatsapp || ''} ${comp.resumen_ejecutivo || ''}`)
      ? 'PayPal'
      : /stripe/i.test(`${comp.medio_pago} ${comp.banco || ''}`)
        ? 'Stripe'
        : /mercado\s*pago/i.test(`${comp.medio_pago} ${comp.banco || ''}`)
          ? 'Mercado Pago'
          : /zelle/i.test(`${comp.medio_pago} ${comp.banco || ''}`)
            ? 'Zelle'
            : 'Transferencia SPEI';
    setFuentePagoCxc(detectedSource);
    if (initialFac && !initialFac.es_usa && comp.moneda === 'MXN') {
      const saldo = Math.max(0, initialFac.monto_total - initialFac.monto_pagado);
      const diff = Number((saldo - comp.monto).toFixed(2));
      const looksLikeNetDeposit = diff > 0.5 && diff <= saldo * 0.2;
      setComisionModo(looksLikeNetDeposit ? 'SUMAR' : 'DESCONTAR');
      setLiquidarConComision(looksLikeNetDeposit && detectedSource === 'PayPal');
      setComisionPasarela(looksLikeNetDeposit ? String(diff) : '0');
    } else {
      setComisionModo('DESCONTAR');
      setLiquidarConComision(false);
      setComisionPasarela('0');
    }

    const recSuggestion = detectRecurringPayableCandidate(comp, store.comprobantes);
    const defaultDay =
      comp.dia_sugerido ||
      recSuggestion?.diaMes ||
      (comp.fecha && /^\d{4}-\d{2}-\d{2}/.test(comp.fecha) ? Number(comp.fecha.slice(8, 10)) : new Date().getDate());

    const compSearchText = [comp.proveedor_nombre, comp.destinatario, comp.nota_whatsapp, comp.resumen_ejecutivo]
      .filter(Boolean)
      .join(' ')
      .toLowerCase();

    const looksLikeConsultantTransfer =
      (comp.moneda || 'MXN').toUpperCase() === 'USD' &&
      /(zelle|ach|wire)/i.test(`${comp.medio_pago || ''} ${comp.banco || ''}`);

    // Intentar encontrar un proveedor/consultor existente por nombre, empresa o alias_pago
    const matchedProv = proveedores.find((p) => {
      const tokens = [p.nombre, p.empresa, ...(p.alias_pago || '').split(',')]
        .map((s) => (s || '').trim().toLowerCase())
        .filter((s) => s.length >= 4);
      return tokens.some((tok) => compSearchText.includes(tok));
    });

    setNuevaCxpProveedorId(matchedProv?.id || '');
    setNuevaCxpProveedor(matchedProv?.nombre || comp.proveedor_nombre || recSuggestion?.proveedorSugerido || comp.destinatario || '');
    setNuevaCxpEmpresa(matchedProv?.empresa || (comp.destinatario && matchedProv && comp.destinatario.toLowerCase() !== matchedProv.nombre.toLowerCase() ? comp.destinatario : ''));
    setNuevaCxpAliasPago(comp.destinatario || '');
    setNuevaCxpDesc(
      looksLikeConsultantTransfer
        ? `Honorarios ${matchedProv?.nombre || comp.proveedor_nombre || comp.destinatario} · ${(comp.fecha || new Date().toISOString().slice(0, 10)).slice(0, 7)}`
        : comp.resumen_ejecutivo || `Pago a ${comp.destinatario}`
    );
    setNuevaCxpEsVariable(Boolean(matchedProv?.es_consultor || looksLikeConsultantTransfer));
    setNuevaCxpEsAbonoParcial(false);
    setNuevaCxpTotalMes(String(comp.monto || ''));
    setNuevaCxpHoras('');
    setNuevaCxpTarifa(matchedProv?.tarifa_hora_default ? String(matchedProv.tarifa_hora_default) : '');
    setNuevaCxpPeriodoMes((comp.fecha || new Date().toISOString().slice(0, 10)).slice(0, 7));
    setNuevaCxpRecurrente(true);
    setNuevaCxpFrecuencia(comp.frecuencia_sugerida || recSuggestion?.frecuencia || 'MENSUAL');
    setNuevaCxpDiaMes(defaultDay);
    setNuevaCxpDuracion('INFINITA');
    setNuevaCxpFechaFin('');
    setNuevaCxpProgramarProximo(!looksLikeConsultantTransfer);
    setNuevaCxpSugerenciaMotivo(comp.motivo_recurrencia || recSuggestion?.motivo || null);
    if (looksLikeConsultantTransfer) {
      setSelectedCategoria('Honorarios y Desarrollo');
    } else if (recSuggestion?.categoriaSugerida) {
      setSelectedCategoria(recSuggestion.categoriaSugerida);
    }

    if (comp.tipo === 'INGRESO' && facturasCobrar.length > 0) {
      setSelectedCxpId(cuentasPorPagar[0]?.id || '');
      setConciliarModo('CXC');
    } else {
      // Auto-match inteligente por alias_pago, nombre/empresa de consultor/proveedor, o saldo USD/MXN exacto
      const matchingCxp = cuentasPorPagar.find((cxp) => {
        const isUsdCxp = (cxp.moneda || 'MXN').toUpperCase() === 'USD' && Number(cxp.monto_usd || 0) > 0;
        const pendienteUsd = isUsdCxp ? Math.max(0, Number(cxp.monto_usd || 0) - Number(cxp.monto_pagado_usd || 0)) : 0;
        const pendienteMxn = Math.max(0, cxp.monto_total - cxp.monto_pagado);

        const coincideMonto = isUsdCxp
          ? (comp.moneda || '').toUpperCase() === 'USD' && Math.abs(pendienteUsd - comp.monto) < 1
          : Math.abs(pendienteMxn - comp.monto) < 1;

        const cxpTokens = [
          cxp.proveedor?.nombre,
          cxp.proveedor?.empresa,
          ...(cxp.proveedor?.alias_pago || '').split(','),
        ]
          .map((s) => (s || '').trim().toLowerCase())
          .filter((s) => s.length >= 4);

        const coincideProv = cxpTokens.some((tok) => {
          const firstWord = tok.split(/\s+/).find((w) => w.length >= 4) || tok;
          return compSearchText.includes(tok) || (firstWord.length >= 4 && compSearchText.includes(firstWord));
        });

        return coincideProv || coincideMonto;
      });

      if (matchingCxp) {
        setSelectedCxpId(matchingCxp.id);
        setConciliarModo('CXP');
        setNuevaCxpRecurrente(false);
        setNuevaCxpEsVariable(Boolean(matchingCxp.es_monto_variable || matchingCxp.proveedor?.es_consultor));
      } else if (comp.sugerir_cxp_recurrente || recSuggestion?.sugerir || looksLikeConsultantTransfer) {
        // Proponer proactivamente registrarla como Nueva CXP (Suscripción o Consultor Mensual Variable)
        setSelectedCxpId(cuentasPorPagar[0]?.id || '');
        setConciliarModo('NUEVA_CXP');
        setNuevaCxpRecurrente(true);
      } else {
        setSelectedCxpId(cuentasPorPagar[0]?.id || '');
        setConciliarModo(cuentasPorPagar.length > 0 ? 'CXP' : 'NUEVA_CXP');
        setNuevaCxpRecurrente(false);
      }
    }

    if (comp.proyecto_nombre) {
      const matchProj = proyectos.find((p) =>
        comp.proyecto_nombre?.toLowerCase().includes(p.nombre.toLowerCase())
      );
      if (matchProj) setSelectedProyectoId(matchProj.id);
    }
  };

  const handleConfirmConciliacion = async () => {
    if (!selectedComprobante) return;

    const selectedFac = facturasCobrar.find((f) => f.id === selectedFacturaId);
    const selectedCxpObj = cuentasPorPagar.find((c) => c.id === selectedCxpId);
    const isUsdSelectedCxp =
      conciliarModo === 'CXP' &&
      Boolean(selectedCxpObj && (selectedCxpObj.moneda || 'MXN').toUpperCase() === 'USD' && Number(selectedCxpObj.monto_usd || 0) > 0);
    const isForeign = (selectedComprobante.moneda || 'MXN').toUpperCase() !== 'MXN';
    const needsFx = isForeign || (conciliarModo === 'CXC' && Boolean(selectedFac?.es_usa)) || isUsdSelectedCxp;
    const parsedRate = parseFloat(tipoCambio);
    if (needsFx && (!Number.isFinite(parsedRate) || parsedRate <= 0)) {
      setStatusMessage({
        type: 'error',
        text: `Ingresa una tasa de cambio válida (MXN / ${isForeign ? selectedComprobante.moneda : 'USD'}) antes de conciliar.`,
      });
      return;
    }

    if (needsFx) {
      try {
        window.localStorage.setItem('movida_fx_rate_usd', String(parsedRate));
      } catch {
        // ignore
      }
    }

    setIsReconciling(true);
    try {
      const totalMesNum = parseFloat(nuevaCxpTotalMes) || 0;
      const horasNum = nuevaCxpHoras ? parseFloat(nuevaCxpHoras) : null;
      const tarifaNum = nuevaCxpTarifa ? parseFloat(nuevaCxpTarifa) : null;

      const res = await conciliarComprobanteAction({
        comprobanteId: selectedComprobante.id,
        tipo: conciliarModo === 'CXC' ? 'INGRESO' : conciliarModo === 'CXP' || conciliarModo === 'NUEVA_CXP' ? 'EGRESO' : tipoEditado,
        cuentaPorPagarId: conciliarModo === 'CXP' ? selectedCxpId : undefined,
        facturaId: conciliarModo === 'CXC' ? selectedFacturaId : undefined,
        crearMovimientoFinanciero: true,
        categoria: selectedCategoria,
        proyectoId: selectedProyectoId || undefined,
        usuario: 'Jonathan Palacios',
        fechaReportada: fechaReportada || selectedComprobante.fecha,
        tipoCambio: needsFx ? parsedRate : undefined,
        comisionPasarela:
          conciliarModo === 'CXC' && liquidarConComision ? parseFloat(comisionPasarela) || 0 : undefined,
        comisionModo: conciliarModo === 'CXC' && liquidarConComision ? comisionModo : undefined,
        fuentePago: conciliarModo === 'CXC' ? fuentePagoCxc : undefined,
        crearCxpNueva:
          conciliarModo === 'NUEVA_CXP'
            ? {
                proveedorId: nuevaCxpProveedorId || undefined,
                proveedorNombre: nuevaCxpProveedor.trim() || selectedComprobante.destinatario,
                empresaProveedor: nuevaCxpEmpresa.trim() || undefined,
                aliasPago: nuevaCxpAliasPago.trim() || selectedComprobante.destinatario,
                esConsultor: nuevaCxpEsVariable,
                esMontoVariable: nuevaCxpEsVariable,
                esAbonoParcial: nuevaCxpEsAbonoParcial,
                montoTotalCxpUsd: nuevaCxpEsAbonoParcial && isForeign && totalMesNum > 0 ? totalMesNum : null,
                montoTotalCxpMxn: nuevaCxpEsAbonoParcial && !isForeign && totalMesNum > 0 ? totalMesNum : null,
                horasTrabajadas: horasNum,
                tarifaHora: tarifaNum,
                periodoMes: nuevaCxpPeriodoMes || null,
                descripcion: nuevaCxpDesc.trim() || selectedComprobante.resumen_ejecutivo,
                categoria: selectedCategoria,
                esRecurrente: nuevaCxpRecurrente,
                frecuencia: nuevaCxpFrecuencia,
                diaMes: nuevaCxpDiaMes,
                duracion: nuevaCxpDuracion,
                fechaFin: nuevaCxpDuracion === 'HASTA_FECHA' ? nuevaCxpFechaFin || null : null,
                generarProximoCicloAhora: nuevaCxpRecurrente ? nuevaCxpProgramarProximo : false,
              }
            : undefined,
        activarRecurrenciaEnCxp:
          conciliarModo === 'CXP' && nuevaCxpRecurrente
            ? {
                frecuencia: nuevaCxpFrecuencia,
                diaMes: nuevaCxpDiaMes,
                duracion: nuevaCxpDuracion,
                fechaFin: nuevaCxpDuracion === 'HASTA_FECHA' ? nuevaCxpFechaFin || null : null,
                esMontoVariable: nuevaCxpEsVariable,
                generarProximoCicloAhora: nuevaCxpProgramarProximo,
              }
            : undefined,
      });

      if (res.success) {
        setStore((prev) => ({
          ...prev,
          comprobantes: prev.comprobantes.map((c) =>
            c.id === selectedComprobante.id
              ? (res.comprobante || {
                  ...c,
                  fecha: fechaReportada || c.fecha,
                  tipo_cambio: isForeign ? parsedRate : undefined,
                  monto_mxn: isForeign ? Number((c.monto * parsedRate).toFixed(2)) : c.monto,
                  estado: 'CONCILIADO',
                  conciliadoEn: new Date().toISOString(),
                  conciliadoPor: 'Jonathan Palacios',
                  cuenta_por_pagar_id: conciliarModo === 'CXP' ? selectedCxpId : undefined,
                })
              : c
          ),
        }));
        setSelectedComprobante(null);
        setStatusMessage({
          type: 'success',
          text: res.message || 'Comprobante conciliado y registrado en el ERP exitosamente.',
          ...(res.requiereComplemento
            ? {
                actionHref: '/crm/facturacion',
                actionLabel: 'Ir a Timbrar REP 2.0 →',
              }
            : {}),
        });
        // Refrescar inmediatamente saldos de CXP abiertas para poder aplicar abonos consecutivos (Zelle #1, #2, #3...) sin recargar!
        router.refresh();
      } else {
        alert(res.error || 'Error al conciliar');
      }
    } finally {
      setIsReconciling(false);
    }
  };

  const handleDescartar = async (comp: ComprobanteGastoView) => {
    if (!confirm(`¿Deseas descartar el comprobante ${comp.folio}?`)) return;

    const res = await descartarComprobanteAction(comp.id, 'Descartado manualmente');
    if (res.success) {
      setStore((prev) => ({
        ...prev,
        comprobantes: prev.comprobantes.map((c) =>
          c.id === comp.id ? { ...c, estado: 'DESCARTADO' } : c
        ),
      }));
    }
  };

  const handleReactivar = async (comp: ComprobanteGastoView, openForEdit = false) => {
    const res = await reactivarComprobanteAction(comp.id);
    if (res.success) {
      const updatedComp: ComprobanteGastoView = {
        ...comp,
        estado: 'PENDIENTE',
        conciliadoEn: undefined,
        conciliadoPor: undefined,
      };
      setStore((prev) => ({
        ...prev,
        comprobantes: prev.comprobantes.map((c) => (c.id === comp.id ? updatedComp : c)),
      }));
      if (openForEdit) {
        handleOpenConciliarModal(updatedComp);
      } else {
        setStatusMessage({
          type: 'success',
          text: `Comprobante ${comp.folio} reabierto a estado Pendiente para su revisión o nueva conciliación.`,
        });
      }
    }
  };

  // Filtrado por fecha primero (para que tanto los KPIs como los contadores reflejen el periodo elegido)
  const matchesDateRange = (fechaStr?: string) => {
    if (dateFilter === 'all') return true;
    if (!fechaStr) return false;
    const raw = fechaStr.slice(0, 10);
    const dt = new Date(`${raw}T12:00:00`);
    if (Number.isNaN(dt.getTime())) return true;
    const now = new Date();

    if (dateFilter === 'this_month') {
      return dt.getFullYear() === now.getFullYear() && dt.getMonth() === now.getMonth();
    }
    if (dateFilter === 'last_month') {
      const prev = new Date(now.getFullYear(), now.getMonth() - 1, 1);
      return dt.getFullYear() === prev.getFullYear() && dt.getMonth() === prev.getMonth();
    }
    if (dateFilter === '3m') {
      const cutoff = new Date(now);
      cutoff.setMonth(cutoff.getMonth() - 3);
      cutoff.setHours(0, 0, 0, 0);
      return dt >= cutoff;
    }
    if (dateFilter === '6m') {
      const cutoff = new Date(now);
      cutoff.setMonth(cutoff.getMonth() - 6);
      cutoff.setHours(0, 0, 0, 0);
      return dt >= cutoff;
    }
    if (dateFilter === 'this_year') {
      return dt.getFullYear() === now.getFullYear();
    }
    if (dateFilter === 'custom') {
      if (customFrom && raw < customFrom) return false;
      if (customTo && raw > customTo) return false;
      return true;
    }
    return true;
  };

  const comprobantesPorFecha = store.comprobantes.filter((c) => matchesDateRange(c.fecha));

  // Cálculos estadísticos (respetando el periodo seleccionado)
  const totalComprobantes = comprobantesPorFecha.length;
  const pendientes = comprobantesPorFecha.filter((c) => c.estado === 'PENDIENTE');
  const conciliados = comprobantesPorFecha.filter((c) => c.estado === 'CONCILIADO');
  const descartados = comprobantesPorFecha.filter((c) => c.estado === 'DESCARTADO');

  const montoPendienteUSD = pendientes
    .filter((c) => c.moneda === 'USD')
    .reduce((sum, c) => sum + c.monto, 0);
  const montoPendienteMXN = pendientes
    .filter((c) => c.moneda === 'MXN')
    .reduce((sum, c) => sum + c.monto, 0);
  const montoConciliadoUSD = conciliados
    .filter((c) => c.moneda === 'USD')
    .reduce((sum, c) => sum + c.monto, 0);
  const montoConciliadoMXN = conciliados
    .filter((c) => c.moneda === 'MXN')
    .reduce((sum, c) => sum + c.monto, 0);

  // Filtrado completo de la tabla / vista
  const comprobantesFiltrados = comprobantesPorFecha.filter((c) => {
    if (statusFilter === 'PENDIENTES' && c.estado !== 'PENDIENTE') return false;
    if (statusFilter === 'CONCILIADOS' && c.estado !== 'CONCILIADO') return false;
    if (statusFilter === 'DESCARTADOS' && c.estado !== 'DESCARTADO') return false;
    if (tipoFilter !== 'TODOS' && c.tipo !== tipoFilter) return false;

    if (searchTerm.trim()) {
      const q = searchTerm.toLowerCase();
      return (
        c.folio.toLowerCase().includes(q) ||
        c.destinatario.toLowerCase().includes(q) ||
        c.pagador.toLowerCase().includes(q) ||
        c.referencia.toLowerCase().includes(q) ||
        (c.medio_pago || '').toLowerCase().includes(q) ||
        (c.banco || '').toLowerCase().includes(q) ||
        (c.nota_whatsapp || '').toLowerCase().includes(q) ||
        (c.proveedor_nombre || '').toLowerCase().includes(q) ||
        (c.proyecto_nombre || '').toLowerCase().includes(q) ||
        (c.factura_folio || '').toLowerCase().includes(q) ||
        (c.cuenta_por_pagar_folio || '').toLowerCase().includes(q)
      );
    }
    return true;
  });

  // Exportar la tabla filtrada actual a Excel (.xlsx) real
  const handleExportExcel = () => {
    const rows = comprobantesFiltrados.map((c) => ({
      Folio: c.folio,
      Fecha: c.fecha,
      Hora: c.hora || '',
      Tipo: c.tipo,
      Estatus: c.estado,
      Medio_Pago: c.medio_pago,
      Banco: c.banco || '',
      Pagador_Origen: c.pagador,
      Beneficiario: c.destinatario,
      Monto_Original: Number(c.monto || 0),
      Moneda: c.moneda,
      Tipo_Cambio: c.tipo_cambio || '',
      Monto_MXN: c.monto_mxn != null ? Number(c.monto_mxn) : c.moneda === 'MXN' ? Number(c.monto || 0) : '',
      Referencia: c.referencia,
      Nota_WhatsApp: c.nota_whatsapp || '',
      Vinculado_ERP: c.factura_folio
        ? `Factura CXC ${c.factura_folio}`
        : c.cuenta_por_pagar_folio
          ? `Cuenta por Pagar ${c.cuenta_por_pagar_folio}`
          : c.estado === 'CONCILIADO'
            ? 'Flujo Directo'
            : 'Sin conciliar',
      Proyecto: c.proyecto_nombre || '',
      Proveedor_Sugerido: c.proveedor_nombre || '',
      Conciliado_Por: c.conciliadoPor || '',
    }));

    const wb = XLSX.utils.book_new();
    const ws = XLSX.utils.json_to_sheet(rows);
    ws['!cols'] = [
      { wch: 16 }, { wch: 12 }, { wch: 10 }, { wch: 10 }, { wch: 13 },
      { wch: 15 }, { wch: 16 }, { wch: 22 }, { wch: 24 }, { wch: 14 },
      { wch: 8 }, { wch: 12 }, { wch: 14 }, { wch: 24 }, { wch: 36 },
      { wch: 24 }, { wch: 20 }, { wch: 20 }, { wch: 18 },
    ];
    XLSX.utils.book_append_sheet(wb, ws, 'Conciliaciones');

    const summarySheet = XLSX.utils.aoa_to_sheet([
      ['MOVIDA TCI — REPORTE DE CONCILIACIONES (BUZÓN A20)'],
      ['Fecha de descarga:', new Date().toLocaleDateString('es-MX'), '', 'Filtro Estatus:', statusFilter],
      ['Filtro Tipo:', tipoFilter, '', 'Filtro Fecha:', dateFilter],
      [],
      ['Métrica', 'Cantidad', 'Monto MXN', 'Monto USD'],
      ['Total en Periodo', totalComprobantes, montoPendienteMXN + montoConciliadoMXN, montoPendienteUSD + montoConciliadoUSD],
      ['Pendientes por Conciliar', pendientes.length, montoPendienteMXN, montoPendienteUSD],
      ['Conciliados', conciliados.length, montoConciliadoMXN, montoConciliadoUSD],
      ['Descartados', descartados.length, 0, 0],
    ]);
    summarySheet['!cols'] = [{ wch: 26 }, { wch: 14 }, { wch: 18 }, { wch: 18 }];
    XLSX.utils.book_append_sheet(wb, summarySheet, 'Resumen');

    const stamp = new Date().toISOString().slice(0, 10);
    XLSX.writeFile(wb, `Conciliaciones_Movida_${statusFilter.toLowerCase()}_${stamp}.xlsx`);
  };

  return (
    <div className="space-y-4 animate-in fade-in duration-300">
      {/* Encabezado Compacto del Agente (colores corporativos Movida) */}
      <div className="bg-gradient-to-r from-[#00015c] via-[#0a1a7a] to-[#004e92] p-5 rounded-2xl text-white shadow-lg relative overflow-hidden">
        <div className="absolute right-0 top-0 bottom-0 w-1/3 bg-gradient-to-l from-emerald-500/10 to-transparent pointer-events-none" />
        <div className="flex flex-col xl:flex-row justify-between items-start xl:items-center gap-4 relative z-10">
          <div className="space-y-1.5">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="px-2.5 py-0.5 bg-emerald-500/20 text-emerald-300 border border-emerald-500/30 text-[11px] font-bold rounded-full flex items-center gap-1 uppercase tracking-wider">
                <Sparkles className="w-3 h-3" /> Agente A20 · Finanzas & WhatsApp
              </span>
              <a
                href="https://wa.me/523321648232"
                target="_blank"
                rel="noopener noreferrer"
                className="px-2.5 py-0.5 bg-white/10 hover:bg-white/20 text-emerald-300 border border-white/15 text-[11px] font-mono font-bold rounded-full flex items-center gap-1 transition-colors"
                title="Abrir chat en WhatsApp con el Agente"
              >
                <MessageSquare className="w-3 h-3 text-emerald-400" /> +52 33 2164 8232
              </a>
            </div>
            <h2 className="text-xl font-extrabold tracking-tight">
              Buzón Inteligente de Gastos, Pagos y Conciliación
            </h2>
            <p className="text-blue-100/80 text-xs max-w-2xl">
              Capturas de WhatsApp (Zelle, SPEI, PayPal, Tarjeta) y facturas recibidas por correo listas para conciliar contra CXC o CXP.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleSyncImap}
              disabled={isSyncingImap}
              className="h-9 px-3.5 bg-[#0070c0] hover:bg-[#005a9c] disabled:opacity-60 text-white rounded-xl text-xs font-bold transition-all shadow-sm flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
              title="Lee Aspel PDF/XML, suscripciones (OpenAI/Claude/Hosting), Mercado Pago y código Gmail desde agente.soporte@movidatci.com"
            >
              <Mail className={`w-3.5 h-3.5 ${isSyncingImap ? 'animate-bounce' : ''}`} />
              {isSyncingImap ? 'Sincronizando...' : 'Sincronizar Correo IMAP'}
            </button>
            <div className="h-9 flex items-center bg-white/10 border border-white/15 rounded-xl overflow-hidden backdrop-blur-sm">
              <input
                type="month"
                value={contadorMes}
                onChange={(e) => setContadorMes(e.target.value)}
                className="bg-transparent text-white text-xs font-semibold px-2 py-1 outline-none"
                title="Mes del Paquete Contador"
              />
              <a
                href={`/api/contable/paquete-contador?mes=${contadorMes}`}
                className="h-full px-3 bg-white/15 hover:bg-white/25 text-white text-xs font-bold flex items-center gap-1.5 transition-colors border-l border-white/15 whitespace-nowrap"
                title="Descargar Excel consolidado para el Contador (Emitidas, Nacionales CFDI e Internacionales)"
              >
                <Download className="w-3.5 h-3.5 text-[#58b7ff]" />
                Paquete Contador
              </a>
            </div>
            <button
              onClick={() => setShowWebhookGuide(!showWebhookGuide)}
              className="h-9 px-3 bg-white/10 hover:bg-white/20 text-white rounded-xl text-xs font-semibold transition-all border border-white/15 flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
            >
              <Info className="w-3.5 h-3.5 text-emerald-400" />
              {showWebhookGuide ? 'Ocultar Webhook' : 'Webhook'}
            </button>
            <button
              onClick={() => fileInputRef.current?.click()}
              className="h-9 px-3.5 bg-emerald-500 hover:bg-emerald-600 text-white font-bold rounded-xl text-xs transition-all shadow-sm flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
            >
              <Upload className="w-3.5 h-3.5" />
              Subir / Pegar Captura
            </button>
          </div>
        </div>

        {/* Banner Código / Enlace de Confirmación Gmail detectado vía IMAP */}
        {(lastImapSync?.gmailVerification || store.gmailVerification) && (() => {
          const gv = lastImapSync?.gmailVerification || store.gmailVerification!;
          return (
            <div className="mt-5 p-4 rounded-2xl bg-sky-500/15 border border-sky-300/40 text-sky-50 flex flex-col md:flex-row items-start md:items-center justify-between gap-3">
              <div className="space-y-1">
                <p className="text-xs font-extrabold uppercase tracking-wider text-sky-300 flex items-center gap-1.5">
                  <Mail className="w-3.5 h-3.5" /> Confirmación de Reenvío Gmail detectada ({gv.fromEmail})
                </p>
                {gv.code && (
                  <p className="text-sm font-semibold">
                    Código de confirmación:{' '}
                    <span className="font-mono font-black text-lg text-white bg-black/30 px-2.5 py-0.5 rounded-lg select-all">
                      {gv.code}
                    </span>
                  </p>
                )}
              </div>
              <div className="flex flex-wrap gap-2">
                {gv.code && (
                  <button
                    type="button"
                    onClick={() => handleCopy(gv.code!, 'gmail-code')}
                    className="px-3 py-1.5 rounded-xl bg-white/15 hover:bg-white/25 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                  >
                    {copiedRef === 'gmail-code' ? <Check className="w-3.5 h-3.5 text-emerald-300" /> : <Copy className="w-3.5 h-3.5" />}
                    {copiedRef === 'gmail-code' ? 'Código copiado' : 'Copiar código'}
                  </button>
                )}
                {gv.link && (
                  <a
                    href={gv.link}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="px-3.5 py-1.5 rounded-xl bg-emerald-500 hover:bg-emerald-600 text-white text-xs font-bold flex items-center gap-1.5"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                    Confirmar enlace Gmail
                  </a>
                )}
              </div>
            </div>
          );
        })()}

        {/* Resumen de Facturas Emitidas Aspel CFDI 4.0 procesadas */}
        {lastImapSync && lastImapSync.emitidasResumen.length > 0 && (
          <div className="mt-4 p-4 rounded-2xl bg-emerald-500/15 border border-emerald-400/35 text-emerald-50 space-y-2">
            <p className="text-xs font-extrabold uppercase tracking-wider text-emerald-300 flex items-center gap-1.5">
              <FileText className="w-3.5 h-3.5" /> Facturas CFDI Emitidas leídas del Correo ({lastImapSync.emitidasResumen.length})
            </p>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
              {lastImapSync.emitidasResumen.map((em, i) => (
                <div key={`${em.folio}-${i}`} className="bg-black/25 rounded-xl p-3 text-xs space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold text-white">{em.folio} · {em.cliente}</span>
                    <span className="px-2 py-0.5 rounded-full bg-emerald-400/20 text-emerald-200 text-[10px] font-bold">
                      {em.accion}
                    </span>
                  </div>
                  <p className="text-emerald-100/90">
                    Total: <strong>${em.total.toLocaleString('en-US', { minimumFractionDigits: 2 })} {em.moneda}</strong> · RFC: <span className="font-mono">{em.rfcReceptor}</span>
                  </p>
                  <p className="text-[11px] text-emerald-200/80 font-mono">
                    SAT: {em.claveProdServ || '—'} · Unidad: {em.claveUnidad || '—'} · {em.metodoPago || '—'}/{em.formaPago || '—'} · Uso: {em.usoCFDI || '—'}
                  </p>
                  <div className="flex gap-2 pt-1">
                    {em.urlPdf && (
                      <a href={em.urlPdf} target="_blank" rel="noopener noreferrer" className="text-[11px] text-sky-300 hover:underline font-bold">
                        Ver PDF ↗
                      </a>
                    )}
                    {em.urlXml && (
                      <a href={em.urlXml} target="_blank" rel="noopener noreferrer" className="text-[11px] text-sky-300 hover:underline font-bold">
                        Ver XML ↗
                      </a>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Panel Desplegable: Guía de Conexión Webhook de WhatsApp */}
        {showWebhookGuide && (
          <div className="mt-6 pt-6 border-t border-white/15 grid grid-cols-1 md:grid-cols-3 gap-4 text-xs text-slate-300">
            <div className="bg-white/5 p-4 rounded-2xl border border-white/10">
              <p className="font-bold text-white mb-1.5 flex items-center gap-2">
                <MessageSquare className="w-4 h-4 text-emerald-400" /> Número Técnico Oficial
              </p>
              <div className="bg-black/40 px-3 py-2 rounded-lg font-mono text-emerald-300 select-all flex justify-between items-center">
                <span>+52 33 2164 8232</span>
                <button
                  onClick={() => handleCopy('+523321648232', 'numero-whatsapp')}
                  className="p-1 hover:text-white"
                  title="Copiar número"
                >
                  {copiedRef === 'numero-whatsapp' ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                </button>
              </div>
              <a
                href="https://wa.me/523321648232"
                target="_blank"
                rel="noopener noreferrer"
                className="mt-2.5 inline-flex items-center gap-1.5 text-emerald-400 hover:text-emerald-300 font-semibold text-xs"
              >
                <ExternalLink className="w-3.5 h-3.5" /> Abrir conversación en WhatsApp
              </a>
            </div>

            <div className="bg-white/5 p-4 rounded-2xl border border-white/10">
              <p className="font-bold text-white mb-1.5 flex items-center gap-2">
                <Send className="w-4 h-4 text-emerald-400" /> Endpoint de Webhook (Meta)
              </p>
              <div className="bg-black/40 px-3 py-2 rounded-lg font-mono text-emerald-300 select-all flex justify-between items-center break-all">
                <span className="truncate">https://erp-movida.vercel.app/api/webhooks/whatsapp</span>
                <button
                  onClick={() => handleCopy('https://erp-movida.vercel.app/api/webhooks/whatsapp', 'webhook-url')}
                  className="p-1 hover:text-white shrink-0 ml-1"
                >
                  {copiedRef === 'webhook-url' ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                </button>
              </div>
              <p className="mt-2 text-slate-400">
                Verify Token: <code className="text-white font-mono bg-white/10 px-1 py-0.5 rounded">movida_wh_token_2026</code>
              </p>
            </div>

            <div className="bg-white/5 p-4 rounded-2xl border border-white/10 flex flex-col justify-center">
              <p className="font-bold text-white mb-1">⚡ Pegado Directo (Desktop / Web)</p>
              <p className="text-slate-300 leading-relaxed">
                Copia cualquier captura con <kbd className="px-1.5 py-0.5 bg-white/15 rounded text-white font-mono">Cmd+C</kbd> en WhatsApp y presiona <kbd className="px-1.5 py-0.5 bg-white/15 rounded text-white font-mono">Cmd+V</kbd> aquí para extracción instantánea con IA.
              </p>
            </div>
          </div>
        )}
      </div>

      {/* Tarjetas de Métricas (clickeables para filtrar al instante, muestran MXN y USD) */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <button
          type="button"
          onClick={() => setStatusFilter('TODOS')}
          className={`text-left bg-white p-4 rounded-2xl border shadow-sm flex items-center justify-between transition-all cursor-pointer ${
            statusFilter === 'TODOS' ? 'border-[#00015c] ring-2 ring-[#00015c]/10' : 'border-slate-100 hover:border-slate-300'
          }`}
        >
          <div>
            <p className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">Total en Periodo</p>
            <h3 className="text-2xl font-black text-slate-900 mt-0.5">{totalComprobantes}</h3>
            <p className="text-[11px] text-slate-400 mt-0.5">Comprobantes registrados</p>
          </div>
          <div className="p-2.5 bg-indigo-50 text-indigo-600 rounded-xl">
            <MessageSquare className="w-5 h-5" />
          </div>
        </button>

        <button
          type="button"
          onClick={() => setStatusFilter('PENDIENTES')}
          className={`text-left bg-white p-4 rounded-2xl border shadow-sm flex items-center justify-between transition-all cursor-pointer ${
            statusFilter === 'PENDIENTES' ? 'border-amber-500 ring-2 ring-amber-500/15' : 'border-slate-100 hover:border-amber-300'
          }`}
        >
          <div>
            <p className="text-[11px] font-bold text-amber-600 uppercase tracking-wider">Por Conciliar</p>
            <h3 className="text-2xl font-black text-amber-700 mt-0.5">{pendientes.length}</h3>
            <p className="text-[11px] font-medium text-amber-700/80 mt-0.5">
              {montoPendienteMXN > 0 ? `$${montoPendienteMXN.toLocaleString('en-US', { minimumFractionDigits: 0 })} MXN` : ''}
              {montoPendienteMXN > 0 && montoPendienteUSD > 0 ? ' · ' : ''}
              {montoPendienteUSD > 0 ? `$${montoPendienteUSD.toLocaleString('en-US', { minimumFractionDigits: 0 })} USD` : ''}
              {montoPendienteMXN === 0 && montoPendienteUSD === 0 ? 'Al día ✓' : ''}
            </p>
          </div>
          <div className="p-2.5 bg-amber-50 text-amber-600 rounded-xl">
            <Clock className="w-5 h-5" />
          </div>
        </button>

        <button
          type="button"
          onClick={() => setStatusFilter('CONCILIADOS')}
          className={`text-left bg-white p-4 rounded-2xl border shadow-sm flex items-center justify-between transition-all cursor-pointer ${
            statusFilter === 'CONCILIADOS' ? 'border-emerald-500 ring-2 ring-emerald-500/15' : 'border-slate-100 hover:border-emerald-300'
          }`}
        >
          <div>
            <p className="text-[11px] font-bold text-emerald-600 uppercase tracking-wider">Conciliados</p>
            <h3 className="text-2xl font-black text-emerald-700 mt-0.5">{conciliados.length}</h3>
            <p className="text-[11px] font-medium text-emerald-700/80 mt-0.5">
              {montoConciliadoMXN > 0 ? `$${montoConciliadoMXN.toLocaleString('en-US', { minimumFractionDigits: 0 })} MXN` : ''}
              {montoConciliadoMXN > 0 && montoConciliadoUSD > 0 ? ' · ' : ''}
              {montoConciliadoUSD > 0 ? `$${montoConciliadoUSD.toLocaleString('en-US', { minimumFractionDigits: 0 })} USD` : ''}
              {montoConciliadoMXN === 0 && montoConciliadoUSD === 0 ? 'Sin registros' : ''}
            </p>
          </div>
          <div className="p-2.5 bg-emerald-50 text-emerald-600 rounded-xl">
            <CheckCircle2 className="w-5 h-5" />
          </div>
        </button>

        <button
          type="button"
          onClick={() => setStatusFilter('DESCARTADOS')}
          className={`text-left bg-white p-4 rounded-2xl border shadow-sm flex items-center justify-between transition-all cursor-pointer ${
            statusFilter === 'DESCARTADOS' ? 'border-slate-500 ring-2 ring-slate-500/10' : 'border-slate-100 hover:border-slate-300'
          }`}
        >
          <div>
            <p className="text-[11px] font-bold text-slate-400 uppercase tracking-wider">Descartados</p>
            <h3 className="text-2xl font-black text-slate-600 mt-0.5">{descartados.length}</h3>
            <p className="text-[11px] text-slate-400 mt-0.5">Duplicados o cancelados</p>
          </div>
          <div className="p-2.5 bg-slate-50 text-slate-400 rounded-xl">
            <XCircle className="w-5 h-5" />
          </div>
        </button>
      </div>

      {/* Zona Compacta de Pegado / Subida Interactiva */}
      <div className="bg-white rounded-2xl border border-dashed border-indigo-200 hover:border-indigo-400 transition-colors px-4 py-3 shadow-sm">
        <input
          ref={fileInputRef}
          type="file"
          accept="image/*"
          className="hidden"
          onChange={handleFileChange}
        />

        {!pastedImage ? (
          <div
            onClick={() => fileInputRef.current?.click()}
            className="flex flex-wrap items-center justify-between gap-3 py-1 cursor-pointer group"
          >
            <div className="flex items-center gap-3">
              <div className="w-9 h-9 bg-indigo-50 text-indigo-600 rounded-xl flex items-center justify-center shrink-0 group-hover:scale-105 transition-transform">
                <Upload className="w-4 h-4" />
              </div>
              <div>
                <p className="text-xs font-bold text-slate-800">
                  Haz clic o presiona <kbd className="px-1.5 py-0.5 bg-slate-100 border rounded text-[11px] font-mono text-slate-700">Cmd+V</kbd> para pegar captura del chat
                </p>
                <p className="text-[11px] text-slate-400">
                  Zelle, SPEI, PayPal, Binance, tarjetas o recibos (PNG, JPG, WebP)
                </p>
              </div>
            </div>
            <span className="text-xs font-bold text-[#0070c0] group-hover:underline">Seleccionar archivo →</span>
          </div>
        ) : (
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <span className="text-sm font-bold text-indigo-900 flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-emerald-500" /> Captura lista para análisis con OpenAI GPT-4o-mini Vision
              </span>
              <button
                onClick={() => setPastedImage(null)}
                className="text-xs text-red-500 hover:text-red-700 font-medium"
              >
                Eliminar imagen
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div className="md:col-span-1 max-h-52 overflow-hidden rounded-2xl border border-slate-200 bg-slate-50 flex items-center justify-center">
                {/* Vista previa de la captura */}
                <img
                  src={pastedImage}
                  alt="Captura de comprobante"
                  className="max-h-52 w-auto object-contain rounded-xl"
                />
              </div>

              <div className="md:col-span-2 space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-slate-600 mb-1">Remitente en WhatsApp</label>
                    <input
                      type="text"
                      value={remitenteManual}
                      onChange={(e) => setRemitenteManual(e.target.value)}
                      placeholder="Ej. Ricardo Zerpa"
                      className="w-full px-3 py-2 border border-slate-200 rounded-xl text-xs font-medium focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-600 mb-1">Nombre del Chat</label>
                    <input
                      type="text"
                      value={chatNombre}
                      onChange={(e) => setChatNombre(e.target.value)}
                      placeholder="Ej. Gastos & Fi Movida"
                      className="w-full px-3 py-2 border border-slate-200 rounded-xl text-xs font-medium focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 outline-none"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">
                    Nota o Mensaje del Chat (opcional, ayuda al modelo a contextualizar)
                  </label>
                  <input
                    type="text"
                    value={notaContexto}
                    onChange={(e) => setNotaContexto(e.target.value)}
                    placeholder="Ej. Pago Joel.. o Pago a Deproinf..."
                    className="w-full px-3 py-2 border border-slate-200 rounded-xl text-xs font-medium focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 outline-none"
                  />
                </div>

                <div className="flex gap-2 pt-1">
                  <button
                    onClick={ejecutarAnalisisVision}
                    disabled={isAnalyzing}
                    className="flex-1 py-2.5 bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-700 hover:to-teal-700 disabled:opacity-60 text-white font-bold rounded-xl text-xs flex items-center justify-center gap-2 shadow-sm transition-all"
                  >
                    {isAnalyzing ? (
                      <>
                        <RefreshCw className="w-4 h-4 animate-spin" /> Extrayendo datos con IA Multimodal...
                      </>
                    ) : (
                      <>
                        <Sparkles className="w-4 h-4" /> Procesar Comprobante con IA
                      </>
                    )}
                  </button>
                  <button
                    onClick={() => setPastedImage(null)}
                    disabled={isAnalyzing}
                    className="px-4 py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-600 font-semibold rounded-xl text-xs"
                  >
                    Cancelar
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}

        {statusMessage && (
          <div
            className={`mt-4 p-3.5 rounded-2xl text-xs font-medium flex items-center gap-2 ${
              statusMessage.type === 'success'
                ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                : 'bg-rose-50 text-rose-800 border border-rose-200'
            }`}
          >
            {statusMessage.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            ) : (
              <XCircle className="w-4 h-4 text-rose-600 shrink-0" />
            )}
            <span className="flex-1">{statusMessage.text}</span>
            {statusMessage.actionHref && statusMessage.actionLabel && (
              <a
                href={statusMessage.actionHref}
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-[#00015c] hover:bg-[#0070c0] text-white text-xs font-bold shrink-0 transition-colors"
              >
                {statusMessage.actionLabel}
              </a>
            )}
          </div>
        )}
      </div>

      {/* Barra de Filtros, Fecha, Buscador, Excel y Selector de Vista */}
      <div className="bg-white rounded-2xl border border-slate-200/80 shadow-sm overflow-hidden">
        <div className="p-3.5 border-b border-slate-100 space-y-3">
          {/* Fila 1: Estatus + Tipo + Acciones de exportación y vista */}
          <div className="flex flex-wrap items-center justify-between gap-2.5">
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => setStatusFilter('PENDIENTES')}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-colors flex items-center gap-1.5 cursor-pointer ${
                  statusFilter === 'PENDIENTES'
                    ? 'bg-amber-500 text-white shadow-sm'
                    : 'bg-amber-50 text-amber-800 hover:bg-amber-100'
                }`}
              >
                <Clock className="w-3.5 h-3.5" /> Pendientes ({pendientes.length})
              </button>
              <button
                type="button"
                onClick={() => setStatusFilter('CONCILIADOS')}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-colors flex items-center gap-1.5 cursor-pointer ${
                  statusFilter === 'CONCILIADOS'
                    ? 'bg-emerald-600 text-white shadow-sm'
                    : 'bg-emerald-50 text-emerald-700 hover:bg-emerald-100'
                }`}
              >
                <CheckCircle2 className="w-3.5 h-3.5" /> Conciliados ({conciliados.length})
              </button>
              <button
                type="button"
                onClick={() => setStatusFilter('TODOS')}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-colors cursor-pointer ${
                  statusFilter === 'TODOS'
                    ? 'bg-[#00015c] text-white shadow-sm'
                    : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                }`}
              >
                Todos ({totalComprobantes})
              </button>
              {descartados.length > 0 && (
                <button
                  type="button"
                  onClick={() => setStatusFilter('DESCARTADOS')}
                  className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-colors cursor-pointer ${
                    statusFilter === 'DESCARTADOS'
                      ? 'bg-slate-700 text-white shadow-sm'
                      : 'bg-slate-100 text-slate-500 hover:bg-slate-200'
                  }`}
                >
                  Descartados ({descartados.length})
                </button>
              )}

              <span className="h-5 w-px bg-slate-200 mx-1 hidden sm:inline-block" />

              {/* Tipo combinable (Todos / Ingresos / Egresos) */}
              <div className="inline-flex bg-slate-100 p-0.5 rounded-xl">
                {(
                  [
                    { id: 'TODOS', label: 'Todos' },
                    { id: 'INGRESO', label: 'Ingresos' },
                    { id: 'EGRESO', label: 'Egresos' },
                  ] as const
                ).map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setTipoFilter(t.id)}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition-all cursor-pointer ${
                      tipoFilter === t.id
                        ? t.id === 'INGRESO'
                          ? 'bg-blue-600 text-white shadow-sm'
                          : t.id === 'EGRESO'
                            ? 'bg-rose-600 text-white shadow-sm'
                            : 'bg-white text-slate-900 shadow-sm'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {t.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={handleExportExcel}
                disabled={comprobantesFiltrados.length === 0}
                className="h-8 px-3 rounded-lg bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200 text-xs font-bold inline-flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-50 whitespace-nowrap"
                title="Descargar los registros filtrados actuales en Excel (.xlsx)"
              >
                <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-600" />
                Excel ({comprobantesFiltrados.length})
              </button>

              <div className="inline-flex bg-slate-100 p-0.5 rounded-lg border border-slate-200">
                <button
                  type="button"
                  onClick={() => setViewMode('table')}
                  className={`p-1.5 rounded-md transition-colors cursor-pointer ${
                    viewMode === 'table' ? 'bg-white text-[#00015c] shadow-sm' : 'text-slate-500 hover:text-slate-800'
                  }`}
                  title="Vista Tabla (recomendada)"
                >
                  <LayoutList className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => setViewMode('cards')}
                  className={`p-1.5 rounded-md transition-colors cursor-pointer ${
                    viewMode === 'cards' ? 'bg-white text-[#00015c] shadow-sm' : 'text-slate-500 hover:text-slate-800'
                  }`}
                  title="Vista Tarjetas"
                >
                  <LayoutGrid className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          </div>

          {/* Fila 2: Buscador + Filtro de Fecha real */}
          <div className="flex flex-wrap items-center gap-2.5">
            <div className="relative flex-1 min-w-[220px]">
              <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="Buscar por folio, beneficiario, pagador, nota, banco, referencia o factura..."
                className="w-full h-9 pl-9 pr-3 bg-slate-50 border border-slate-200 rounded-xl text-xs outline-none focus:bg-white focus:ring-2 focus:ring-[#0070c0]/20 focus:border-[#0070c0]"
              />
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="relative flex items-center">
                <Calendar className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 pointer-events-none" />
                <select
                  value={dateFilter}
                  onChange={(e) => setDateFilter(e.target.value as any)}
                  className={`h-9 pl-8 pr-3 rounded-xl border text-xs font-semibold outline-none cursor-pointer transition-colors ${
                    dateFilter !== 'all'
                      ? 'border-[#0070c0] bg-blue-50/70 text-[#00015c]'
                      : 'border-slate-200 bg-slate-50 text-slate-700'
                  }`}
                >
                  <option value="all">Fecha: Todo el tiempo</option>
                  <option value="this_month">Este mes</option>
                  <option value="last_month">Mes pasado</option>
                  <option value="3m">Últimos 3 meses</option>
                  <option value="6m">Últimos 6 meses</option>
                  <option value="this_year">Este año</option>
                  <option value="custom">Rango personalizado...</option>
                </select>
              </div>

              {dateFilter === 'custom' && (
                <div className="flex items-center gap-1.5">
                  <input
                    type="date"
                    value={customFrom}
                    onChange={(e) => setCustomFrom(e.target.value)}
                    className="h-9 px-2.5 rounded-xl border border-slate-200 bg-white text-xs font-semibold text-slate-700 outline-none focus:border-[#0070c0]"
                    title="Desde"
                  />
                  <span className="text-xs text-slate-400">a</span>
                  <input
                    type="date"
                    value={customTo}
                    onChange={(e) => setCustomTo(e.target.value)}
                    className="h-9 px-2.5 rounded-xl border border-slate-200 bg-white text-xs font-semibold text-slate-700 outline-none focus:border-[#0070c0]"
                    title="Hasta"
                  />
                </div>
              )}

              {(dateFilter !== 'all' || tipoFilter !== 'TODOS' || searchTerm.trim()) && (
                <button
                  type="button"
                  onClick={() => {
                    setDateFilter('all');
                    setCustomFrom('');
                    setCustomTo('');
                    setTipoFilter('TODOS');
                    setSearchTerm('');
                  }}
                  className="h-9 px-2.5 rounded-xl text-[11px] font-bold text-slate-500 hover:text-slate-800 hover:bg-slate-100 transition-colors cursor-pointer"
                >
                  Limpiar filtros
                </button>
              )}
            </div>
          </div>
        </div>

        {/* Vista Principal: TABLA EJECUTIVA (o Tarjetas opcionales) */}
        {comprobantesFiltrados.length === 0 ? (
          <div className="p-12 text-center">
            <MessageSquare className="w-11 h-11 text-slate-300 mx-auto mb-3" />
            <h4 className="text-sm font-bold text-slate-700">No hay comprobantes con estos filtros</h4>
            <p className="text-xs text-slate-400 mt-1 max-w-md mx-auto">
              {statusFilter === 'PENDIENTES' && pendientes.length === 0
                ? '¡Todo conciliado al día! Cambia a la pestaña "Conciliados" o "Todos" para consultar el histórico.'
                : 'Prueba cambiando el filtro de fecha, estatus o el texto del buscador.'}
            </p>
          </div>
        ) : viewMode === 'table' ? (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-slate-50 text-slate-500 border-b border-slate-200 text-[11px] uppercase tracking-wider">
                  <th className="py-3 px-4 font-bold">Folio / Fecha</th>
                  <th className="py-3 px-3 font-bold">Tipo / Medio</th>
                  <th className="py-3 px-3 font-bold">Origen → Beneficiario / Nota</th>
                  <th className="py-3 px-3 font-bold">Referencia</th>
                  <th className="py-3 px-3 font-bold text-right">Monto</th>
                  <th className="py-3 px-3 font-bold">Estatus / Vínculo ERP</th>
                  <th className="py-3 px-4 font-bold text-right">Acciones</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {comprobantesFiltrados.map((comp) => {
                  const esEgreso = comp.tipo === 'EGRESO';
                  const esConciliado = comp.estado === 'CONCILIADO';
                  const esDescartado = comp.estado === 'DESCARTADO';
                  const recSug = !esConciliado && !esDescartado && esEgreso
                    ? detectRecurringPayableCandidate(comp, store.comprobantes)
                    : null;
                  const showRecBadge = Boolean(!esConciliado && !esDescartado && esEgreso && (comp.sugerir_cxp_recurrente || recSug?.sugerir));

                  return (
                    <tr
                      key={comp.id}
                      className={`transition-colors align-top ${
                        esDescartado
                          ? 'bg-slate-50/60 opacity-60'
                          : esConciliado
                            ? 'hover:bg-emerald-50/30'
                            : 'hover:bg-blue-50/30'
                      }`}
                    >
                      {/* Folio / Fecha */}
                      <td className="py-3 px-4 whitespace-nowrap">
                        <div className="font-mono font-bold text-[#00015c] text-[11px]">{comp.folio}</div>
                        <div className="text-[11px] text-slate-500 mt-0.5">
                          {comp.fecha}
                          {comp.hora && comp.hora !== '00:00' ? ` · ${comp.hora}` : ''}
                        </div>
                        {(comp.url_pdf || comp.url_xml || comp.origen_fiscal === 'NACIONAL_CFDI') && (
                          <div className="flex items-center gap-1 mt-1">
                            {comp.origen_fiscal === 'NACIONAL_CFDI' && (
                              <span className="px-1.5 py-0.5 bg-blue-50 text-blue-700 border border-blue-200 text-[9px] font-bold rounded">
                                CFDI
                              </span>
                            )}
                            {comp.url_pdf && (
                              <a
                                href={comp.url_pdf}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="px-1.5 py-0.5 bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 text-[9px] font-bold rounded"
                              >
                                PDF
                              </a>
                            )}
                            {comp.url_xml && (
                              <a
                                href={comp.url_xml}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="px-1.5 py-0.5 bg-sky-50 hover:bg-sky-100 text-sky-700 border border-sky-200 text-[9px] font-bold rounded"
                              >
                                XML
                              </a>
                            )}
                          </div>
                        )}
                      </td>

                      {/* Tipo / Medio */}
                      <td className="py-3 px-3 whitespace-nowrap">
                        <span
                          className={`inline-flex items-center gap-0.5 text-[10px] font-extrabold px-2 py-0.5 rounded-full uppercase ${
                            esEgreso ? 'bg-rose-100 text-rose-700' : 'bg-blue-100 text-blue-700'
                          }`}
                        >
                          {esEgreso ? <ArrowDownRight className="w-3 h-3" /> : <ArrowUpRight className="w-3 h-3" />}
                          {comp.tipo}
                        </span>
                        <div className="text-[11px] font-semibold text-slate-700 mt-1">{comp.medio_pago}</div>
                        {comp.banco && comp.banco !== comp.medio_pago && (
                          <div className="text-[10px] text-slate-400">{comp.banco}</div>
                        )}
                      </td>

                      {/* Origen -> Beneficiario / Nota */}
                      <td className="py-3 px-3 max-w-[300px]">
                        <div className="font-bold text-slate-900 leading-snug">{comp.destinatario}</div>
                        <div className="text-[11px] text-slate-500">
                          De: <span className="font-semibold text-slate-700">{comp.pagador}</span>
                        </div>
                        {comp.nota_whatsapp && (
                          <p
                            className="text-[11px] text-indigo-800 bg-indigo-50/70 border border-indigo-100 rounded-md px-2 py-0.5 mt-1 line-clamp-2 italic"
                            title={comp.nota_whatsapp}
                          >
                            &ldquo;{comp.nota_whatsapp}&rdquo;
                          </p>
                        )}
                        <div className="flex flex-wrap items-center gap-1 mt-1">
                          {comp.proyecto_nombre && (
                            <span className="px-1.5 py-0.5 bg-slate-100 text-slate-600 text-[10px] font-semibold rounded">
                              {comp.proyecto_nombre}
                            </span>
                          )}
                          {comp.proveedor_nombre && (
                            <span className="px-1.5 py-0.5 bg-slate-100 text-slate-600 text-[10px] font-medium rounded">
                              Sug: {comp.proveedor_nombre}
                            </span>
                          )}
                          {showRecBadge && (
                            <button
                              type="button"
                              onClick={() => {
                                handleOpenConciliarModal(comp);
                                setConciliarModo('NUEVA_CXP');
                                setTipoEditado('EGRESO');
                                setNuevaCxpRecurrente(true);
                              }}
                              className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-[#00015c]/10 hover:bg-[#00015c] text-[#00015c] hover:text-white text-[10px] font-bold transition-colors cursor-pointer"
                              title="Programar como Cuenta por Pagar Recurrente"
                            >
                              <Repeat className="w-2.5 h-2.5" /> Programar CXP
                            </button>
                          )}
                        </div>
                      </td>

                      {/* Referencia */}
                      <td className="py-3 px-3 whitespace-nowrap">
                        <div className="flex items-center gap-1 max-w-[165px]">
                          <span
                            className="font-mono text-[11px] font-semibold text-slate-700 truncate"
                            title={comp.referencia}
                          >
                            {comp.referencia}
                          </span>
                          <button
                            type="button"
                            onClick={() => handleCopy(comp.referencia, comp.id)}
                            className="p-1 text-slate-400 hover:text-[#0070c0] rounded shrink-0 cursor-pointer"
                            title="Copiar referencia"
                          >
                            {copiedRef === comp.id ? (
                              <Check className="w-3 h-3 text-emerald-600" />
                            ) : (
                              <Copy className="w-3 h-3" />
                            )}
                          </button>
                        </div>
                      </td>

                      {/* Monto */}
                      <td className="py-3 px-3 text-right whitespace-nowrap">
                        <div className="font-mono font-black text-slate-900 text-sm">
                          ${comp.monto.toLocaleString('en-US', { minimumFractionDigits: 2 })}
                          <span className="text-[10px] font-bold text-slate-500 ml-1">{comp.moneda}</span>
                        </div>
                        {comp.monto_mxn && comp.tipo_cambio && (
                          <div className="text-[10px] font-mono text-emerald-700 font-semibold mt-0.5">
                            ${comp.monto_mxn.toLocaleString('en-US', { minimumFractionDigits: 2 })} MXN (TC {comp.tipo_cambio})
                          </div>
                        )}
                      </td>

                      {/* Estatus / Vínculo ERP */}
                      <td className="py-3 px-3">
                        {esConciliado ? (
                          <div className="space-y-1">
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 text-[10px] font-extrabold">
                              <CheckCircle2 className="w-3 h-3 text-emerald-600" /> Conciliado
                            </span>
                            <div className="text-[11px] font-semibold text-slate-700 leading-tight">
                              {comp.factura_folio
                                ? `CXC ${comp.factura_folio}`
                                : comp.cuenta_por_pagar_folio
                                  ? `CXP ${comp.cuenta_por_pagar_folio}`
                                  : 'Flujo Directo'}
                            </div>
                            <div className="text-[10px] text-slate-400">
                              Rep: {comp.fecha}
                              {comp.cuenta_por_pagar_folio && (
                                <>
                                  {' · '}
                                  <a href="/cuentas-por-pagar" className="text-[#0070c0] hover:underline font-semibold">
                                    Ver CXP ↗
                                  </a>
                                </>
                              )}
                            </div>
                          </div>
                        ) : esDescartado ? (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-slate-200 text-slate-700 text-[10px] font-bold">
                            Descartado
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 text-[10px] font-bold">
                            <Clock className="w-3 h-3 text-amber-600" /> Pendiente
                          </span>
                        )}
                      </td>

                      {/* Acciones */}
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center justify-end gap-1.5">
                          {!esConciliado && !esDescartado && (
                            <>
                              <button
                                type="button"
                                onClick={() => handleOpenConciliarModal(comp)}
                                className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-bold inline-flex items-center gap-1 shadow-xs transition-colors cursor-pointer"
                              >
                                <CheckCircle2 className="w-3 h-3" /> Conciliar
                              </button>
                              <button
                                type="button"
                                onClick={() => handleDescartar(comp)}
                                className="p-1.5 rounded-lg bg-slate-100 hover:bg-rose-50 text-slate-500 hover:text-rose-600 transition-colors cursor-pointer"
                                title="Descartar comprobante"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </>
                          )}

                          {esConciliado && (
                            <>
                              <button
                                type="button"
                                onClick={() => handleReactivar(comp, true)}
                                className="px-2.5 py-1.5 rounded-lg bg-blue-50 hover:bg-blue-100 text-[#00015c] border border-blue-200 text-[11px] font-bold inline-flex items-center gap-1 transition-colors cursor-pointer"
                                title="Reabrir y abrir el modal para editar o reasignar"
                              >
                                <Pencil className="w-3 h-3 text-[#0070c0]" /> Editar
                              </button>
                              <button
                                type="button"
                                onClick={() => handleReactivar(comp, false)}
                                className="px-2 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-[11px] font-semibold inline-flex items-center gap-1 transition-colors cursor-pointer"
                                title="Regresar a Pendiente"
                              >
                                <RotateCcw className="w-3 h-3" /> Reabrir
                              </button>
                            </>
                          )}

                          {esDescartado && (
                            <button
                              type="button"
                              onClick={() => handleReactivar(comp, false)}
                              className="px-2.5 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-[11px] font-bold inline-flex items-center gap-1 transition-colors cursor-pointer"
                            >
                              <RotateCcw className="w-3 h-3" /> Reactivar
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="p-4 grid grid-cols-1 md:grid-cols-2 gap-4">
          {comprobantesFiltrados.map((comp) => {
            const esEgreso = comp.tipo === 'EGRESO';
            const esConciliado = comp.estado === 'CONCILIADO';
            const esDescartado = comp.estado === 'DESCARTADO';

            return (
              <div
                key={comp.id}
                className={`bg-white rounded-3xl p-5 border transition-all shadow-sm hover:shadow-md relative overflow-hidden flex flex-col justify-between ${
                  esConciliado
                    ? 'border-emerald-200/90 bg-emerald-50/10'
                    : esDescartado
                    ? 'border-slate-200 opacity-60'
                    : 'border-slate-200/90 hover:border-indigo-300'
                }`}
              >
                {/* Header de la tarjeta */}
                <div>
                  <div className="flex items-center justify-between gap-2 mb-3">
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-[11px] font-black px-2 py-0.5 bg-slate-100 text-slate-700 rounded-md">
                        {comp.folio}
                      </span>
                      <span
                        className={`text-[10px] font-bold px-2 py-0.5 rounded-full uppercase tracking-wider flex items-center gap-1 ${
                          esEgreso
                            ? 'bg-rose-100 text-rose-700'
                            : 'bg-blue-100 text-blue-700'
                        }`}
                      >
                        {esEgreso ? <ArrowDownRight className="w-3 h-3" /> : <ArrowUpRight className="w-3 h-3" />}
                        {comp.tipo}
                      </span>
                      <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-slate-100 text-slate-600">
                        {comp.medio_pago}
                      </span>
                    </div>

                    <div>
                      {esConciliado && (
                        <span className="px-2.5 py-0.5 bg-emerald-100 text-emerald-800 text-[10px] font-black rounded-full flex items-center gap-1">
                          <CheckCircle2 className="w-3 h-3 text-emerald-600" /> Conciliado
                        </span>
                      )}
                      {!esConciliado && !esDescartado && (
                        <span className="px-2.5 py-0.5 bg-amber-100 text-amber-800 text-[10px] font-bold rounded-full flex items-center gap-1">
                          <Clock className="w-3 h-3 text-amber-600" /> Pendiente
                        </span>
                      )}
                      {esDescartado && (
                        <span className="px-2.5 py-0.5 bg-slate-200 text-slate-700 text-[10px] font-bold rounded-full">
                          Descartado
                        </span>
                      )}
                    </div>
                  </div>

                  {/* Monto principal y Beneficiario */}
                  <div className="flex items-baseline justify-between border-b border-slate-100 pb-3 mb-3">
                    <div>
                      <div className="text-2xl font-black text-slate-900 tracking-tight flex items-baseline gap-1">
                        <span>${comp.monto.toLocaleString('en-US', { minimumFractionDigits: 2 })}</span>
                        <span className="text-xs font-bold text-slate-500">{comp.moneda}</span>
                      </div>
                      <p className="text-xs text-slate-400 mt-0.5">
                        {comp.fecha} {comp.hora ? `· ${comp.hora}` : ''}
                      </p>
                    </div>

                    <div className="text-right">
                      <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Hacia / Beneficiario</p>
                      <p className="text-sm font-extrabold text-slate-800">{comp.destinatario}</p>
                      {comp.titular_enrolado && (
                        <p className="text-[10px] text-slate-500 font-mono">
                          {comp.titular_enrolado}
                        </p>
                      )}
                    </div>
                  </div>

                  {/* Datos extraídos por la IA */}
                  <div className="space-y-2 text-xs text-slate-600 mb-4">
                    <div className="grid grid-cols-2 gap-2 bg-slate-50 p-2.5 rounded-xl border border-slate-100">
                      <div>
                        <span className="text-[10px] font-semibold text-slate-400 block">Pagador / Origen</span>
                        <span className="font-bold text-slate-700 truncate block">{comp.pagador}</span>
                      </div>
                      <div>
                        <span className="text-[10px] font-semibold text-slate-400 block">Referencia / Confirmación</span>
                        <div className="flex items-center gap-1">
                          <span className="font-mono font-semibold text-slate-800 text-[11px] truncate">
                            {comp.referencia}
                          </span>
                          <button
                            onClick={() => handleCopy(comp.referencia, comp.id)}
                            className="text-slate-400 hover:text-slate-600"
                            title="Copiar referencia"
                          >
                            {copiedRef === comp.id ? (
                              <Check className="w-3 h-3 text-emerald-600" />
                            ) : (
                              <Copy className="w-3 h-3" />
                            )}
                          </button>
                        </div>
                      </div>
                    </div>

                    {/* Nota de WhatsApp */}
                    {comp.nota_whatsapp && (
                      <div className="flex items-start gap-2 bg-indigo-50/60 text-indigo-900 p-2.5 rounded-xl border border-indigo-100/80">
                        <MessageSquare className="w-4 h-4 text-indigo-500 shrink-0 mt-0.5" />
                        <div className="text-[11px]">
                          <span className="font-bold block text-indigo-950">Nota de WhatsApp:</span>
                          <span className="italic">"{comp.nota_whatsapp}"</span>
                          {comp.remitente_chat && (
                            <span className="text-indigo-400 text-[10px] ml-1">— {comp.remitente_chat}</span>
                          )}
                        </div>
                      </div>
                    )}

                    {/* Inferencia de Proyecto / Proveedor + Etiqueta Fiscal para Contador */}
                    <div className="flex flex-wrap gap-1.5 pt-1 items-center">
                      {comp.origen_fiscal === 'NACIONAL_CFDI' && (
                        <span className="px-2 py-0.5 bg-blue-100 text-blue-800 text-[10px] font-bold rounded-md flex items-center gap-1">
                          <FileText className="w-3 h-3" /> CFDI Nacional MX
                        </span>
                      )}
                      {comp.origen_fiscal === 'INTERNACIONAL' && (
                        <span className="px-2 py-0.5 bg-purple-100 text-purple-800 text-[10px] font-bold rounded-md flex items-center gap-1">
                          <Globe className="w-3 h-3" /> Internacional / SaaS
                        </span>
                      )}
                      {comp.url_pdf && (
                        <a
                          href={comp.url_pdf}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="px-2 py-0.5 bg-rose-50 hover:bg-rose-100 text-rose-700 text-[10px] font-bold rounded-md border border-rose-200"
                        >
                          PDF ↗
                        </a>
                      )}
                      {comp.url_xml && (
                        <a
                          href={comp.url_xml}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="px-2 py-0.5 bg-sky-50 hover:bg-sky-100 text-sky-700 text-[10px] font-bold rounded-md border border-sky-200"
                        >
                          XML ↗
                        </a>
                      )}
                      {comp.proyecto_nombre && (
                        <span className="px-2 py-0.5 bg-slate-100 text-slate-700 text-[10px] font-semibold rounded-md flex items-center gap-1">
                          <Building className="w-3 h-3 text-slate-400" /> {comp.proyecto_nombre}
                        </span>
                      )}
                      {comp.proveedor_nombre && (
                        <span className="px-2 py-0.5 bg-slate-100 text-slate-700 text-[10px] font-semibold rounded-md flex items-center gap-1">
                          <Tag className="w-3 h-3 text-slate-400" /> Sugerido: {comp.proveedor_nombre}
                        </span>
                      )}
                      <span className="px-2 py-0.5 bg-emerald-50 text-emerald-700 text-[10px] font-semibold rounded-md ml-auto">
                        Confianza IA: {Math.round(comp.confianza * 100)}%
                      </span>
                    </div>

                    {/* Sugerencia proactiva del Agente para convertir en CXP Recurrente */}
                    {!esConciliado && !esDescartado && esEgreso && (() => {
                      const recSug = detectRecurringPayableCandidate(comp, store.comprobantes);
                      const motivo = comp.motivo_recurrencia || recSug?.motivo;
                      const dia = comp.dia_sugerido || recSug?.diaMes;
                      const freq = comp.frecuencia_sugerida || recSug?.frecuencia || 'MENSUAL';
                      if (!comp.sugerir_cxp_recurrente && !recSug?.sugerir) return null;
                      return (
                        <div className="mt-2 flex items-center justify-between gap-2 bg-gradient-to-r from-[#00015c]/[0.05] to-[#0070c0]/[0.08] border border-[#0070c0]/25 rounded-xl px-2.5 py-2">
                          <div className="flex items-center gap-1.5 min-w-0">
                            <Repeat className="w-3.5 h-3.5 text-[#0070c0] shrink-0" />
                            <div className="min-w-0">
                              <span className="text-[10px] font-extrabold text-[#00015c] block leading-tight">
                                Agente propone: CXP Recurrente (Día {dia} · {freq})
                              </span>
                              <span className="text-[10px] text-slate-600 truncate block">{motivo}</span>
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() => {
                              handleOpenConciliarModal(comp);
                              setConciliarModo('NUEVA_CXP');
                              setTipoEditado('EGRESO');
                              setNuevaCxpRecurrente(true);
                            }}
                            className="px-2.5 py-1 rounded-lg bg-[#00015c] hover:bg-[#0070c0] text-white text-[10px] font-bold shrink-0 cursor-pointer transition-colors"
                          >
                            Programar
                          </button>
                        </div>
                      );
                    })()}

                    {/* Información de conciliación previa si ya ocurrió */}
                    {esConciliado && (
                      <div className="bg-emerald-50/80 border border-emerald-200 p-2 rounded-xl text-[11px] text-emerald-900 mt-2">
                        <div className="flex items-center justify-between gap-2 flex-wrap">
                          <p className="font-bold flex items-center gap-1">
                            <FileCheck className="w-3.5 h-3.5 text-emerald-600" />
                            {comp.factura_folio
                              ? `Cobro aplicado a Factura CXC ${comp.factura_folio}`
                              : comp.cuenta_por_pagar_folio
                                ? `${comp.cxp_recurrente_creada ? 'CXP Recurrente creada' : 'Conciliado con Cuenta por Pagar'} ${comp.cuenta_por_pagar_folio}`
                                : 'Registrado en Movimientos Financieros'}
                          </p>
                          {comp.cuenta_por_pagar_folio && (
                            <a
                              href="/cuentas-por-pagar"
                              className="text-[10px] font-bold text-[#0070c0] hover:underline flex items-center gap-0.5"
                            >
                              Ver en CXP ↗
                            </a>
                          )}
                        </div>
                        {comp.monto_mxn && comp.tipo_cambio && (
                          <p className="text-[11px] font-bold text-emerald-800 mt-0.5">
                            Asentado: ${comp.monto_mxn.toLocaleString('en-US', { minimumFractionDigits: 2 })} MXN (TC {comp.tipo_cambio} · Ref ${comp.monto.toLocaleString('en-US', { minimumFractionDigits: 2 })} {comp.moneda})
                          </p>
                        )}
                        <p className="text-[10px] text-emerald-700 mt-0.5">
                          Fecha reportada: {comp.fecha} · Autorizado por {comp.conciliadoPor || 'Jonathan Palacios'}
                        </p>
                      </div>
                    )}
                  </div>
                </div>

                {/* Botones de Acción */}
                <div className="border-t border-slate-100 pt-3 flex items-center justify-between gap-2">
                  {!esConciliado && !esDescartado && (
                    <>
                      <button
                        onClick={() => handleOpenConciliarModal(comp)}
                        className="flex-1 py-2 bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-700 hover:to-teal-700 text-white font-bold rounded-xl text-xs flex items-center justify-center gap-1.5 shadow-sm transition-all"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" /> Conciliar en 1 Clic
                      </button>
                      <button
                        onClick={() => handleDescartar(comp)}
                        className="px-3 py-2 bg-slate-100 hover:bg-slate-200 text-slate-600 font-semibold rounded-xl text-xs transition-colors"
                        title="Descartar comprobante"
                      >
                        Descartar
                      </button>
                    </>
                  )}

                  {esDescartado && (
                    <button
                      onClick={() => handleReactivar(comp)}
                      className="w-full py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold rounded-xl text-xs transition-colors"
                    >
                      Reactivar Comprobante
                    </button>
                  )}

                  {esConciliado && (
                    <div className="w-full flex justify-between items-center text-xs text-slate-400">
                      <span>✓ Registro completado en ERP</span>
                      <div className="flex items-center gap-2">
                        <button
                          onClick={() => handleReactivar(comp, true)}
                          className="text-[11px] text-[#0070c0] hover:underline font-bold cursor-pointer"
                        >
                          Editar
                        </button>
                        <button
                          onClick={() => handleReactivar(comp, false)}
                          className="text-[11px] text-indigo-600 hover:underline font-semibold cursor-pointer"
                        >
                          Reabrir
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
      </div>

      {/* Modal de Conciliación en 1 Clic */}
      {selectedComprobante && (() => {
        const selectedFac = facturasCobrar.find((f) => f.id === selectedFacturaId);
        const selectedCxpObj = cuentasPorPagar.find((c) => c.id === selectedCxpId);
        const isUsdSelectedCxp =
          conciliarModo === 'CXP' &&
          Boolean(selectedCxpObj && (selectedCxpObj.moneda || 'MXN').toUpperCase() === 'USD' && Number(selectedCxpObj.monto_usd || 0) > 0);
        const isForeign = (selectedComprobante.moneda || 'MXN').toUpperCase() !== 'MXN';
        const isUsaFactura = conciliarModo === 'CXC' && Boolean(selectedFac?.es_usa);
        const needsFx = isForeign || isUsaFactura || isUsdSelectedCxp;
        const parsedRate = parseFloat(tipoCambio);
        const validRate = Number.isFinite(parsedRate) && parsedRate > 0;
        const previewMxn = isForeign && validRate
          ? Number((selectedComprobante.monto * parsedRate).toFixed(2))
          : selectedComprobante.monto;
        const previewUsdRef = isForeign
          ? selectedComprobante.monto
          : (isUsaFactura || isUsdSelectedCxp) && validRate
            ? Number((selectedComprobante.monto / parsedRate).toFixed(2))
            : null;

        const filteredFacturas = facturasCobrar.filter(
          (f) => facturaTipoFiltro === 'TODAS' || getFacturaCategoria(f) === facturaTipoFiltro
        );
        const facturasUsa = filteredFacturas.filter((f) => getFacturaCategoria(f) === 'USA');
        const facturasCfdi = filteredFacturas.filter((f) => getFacturaCategoria(f) === 'CFDI');
        const facturasSinSello = filteredFacturas.filter((f) => getFacturaCategoria(f) === 'SIN_SELLO');
        const facturasPrefac = filteredFacturas.filter((f) => getFacturaCategoria(f) === 'PREFACTURA');

        const renderFacturaOption = (fac: FacturaCobrarOption) => {
          const pendiente = Math.max(0, fac.monto_total - fac.monto_pagado);
          const cat = getFacturaCategoria(fac);
          return (
            <option key={fac.id} value={fac.id}>
              [{getFacturaBadgeLabel(cat)}] {getFacturaDisplayFolio(fac)} · {fac.cliente?.empresa || fac.cliente?.nombre || 'Cliente'} — Saldo: $
              {pendiente.toLocaleString('en-US', { minimumFractionDigits: 2 })} {fac.es_usa ? 'USD' : 'MXN'}
            </option>
          );
        };

        return (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl max-w-xl w-full max-h-[92vh] overflow-y-auto p-6 shadow-2xl border border-slate-100 space-y-4 animate-in fade-in zoom-in-95 duration-200">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div>
                <span className="text-xs font-mono font-bold px-2 py-0.5 bg-slate-100 rounded text-slate-600">
                  {selectedComprobante.folio}
                </span>
                <h3 className="text-lg font-black text-slate-900 mt-1">Conciliación Financiera en ERP</h3>
              </div>
              <button
                onClick={() => setSelectedComprobante(null)}
                className="p-1 rounded-full text-slate-400 hover:text-slate-600 hover:bg-slate-100"
              >
                <XCircle className="w-5 h-5" />
              </button>
            </div>

            {/* Resumen del movimiento */}
            <div className="bg-slate-50 p-4 rounded-2xl border border-slate-100 space-y-1.5">
              <div className="flex justify-between items-center">
                <span className="text-xs text-slate-500 font-medium">Monto original comprobante:</span>
                <span className="text-lg font-black text-slate-900">
                  ${selectedComprobante.monto.toLocaleString('en-US', { minimumFractionDigits: 2 })}{' '}
                  {selectedComprobante.moneda}
                </span>
              </div>
              <div className="flex justify-between items-center text-xs">
                <span className="text-slate-500">Destinatario / Emisor:</span>
                <span className="font-bold text-slate-800">{selectedComprobante.destinatario}</span>
              </div>
              <div className="flex justify-between items-center text-xs">
                <span className="text-slate-500">Medio / Referencia:</span>
                <span className="font-mono text-slate-700 truncate max-w-[280px]">
                  {selectedComprobante.medio_pago} · {selectedComprobante.referencia}
                </span>
              </div>
              {selectedComprobante.nota_whatsapp && (
                <div className="text-xs text-indigo-700 bg-indigo-50 p-2 rounded-xl mt-2 font-medium">
                  "{selectedComprobante.nota_whatsapp}"
                </div>
              )}
            </div>

            {/* Selector editable: INGRESO vs EGRESO */}
            <div>
              <label className="block text-[11px] font-bold text-slate-700 uppercase tracking-wider mb-1.5">
                Tipo de movimiento (editable)
              </label>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setTipoEditado('INGRESO');
                    if (facturasCobrar.length > 0) setConciliarModo('CXC');
                  }}
                  className={`py-2.5 px-3 rounded-xl border text-xs font-extrabold flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                    tipoEditado === 'INGRESO'
                      ? 'border-emerald-600 bg-emerald-50 text-emerald-900 ring-2 ring-emerald-500/20'
                      : 'border-slate-200 text-slate-500 hover:bg-slate-50'
                  }`}
                >
                  <ArrowUpRight className="w-4 h-4 text-emerald-600" />
                  INGRESO (Cobro de cliente)
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setTipoEditado('EGRESO');
                    if (conciliarModo === 'CXC') {
                      setConciliarModo(cuentasPorPagar.length > 0 ? 'CXP' : 'MOVIMIENTO');
                    }
                  }}
                  className={`py-2.5 px-3 rounded-xl border text-xs font-extrabold flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                    tipoEditado === 'EGRESO'
                      ? 'border-rose-500 bg-rose-50 text-rose-900 ring-2 ring-rose-500/20'
                      : 'border-slate-200 text-slate-500 hover:bg-slate-50'
                  }`}
                >
                  <ArrowDownRight className="w-4 h-4 text-rose-600" />
                  EGRESO (Gasto / Pago)
                </button>
              </div>
            </div>

            {/* Corroborar Fecha y Tipo de Cambio (USD -> MXN) */}
            <div className="bg-blue-50/60 border border-blue-200/80 rounded-2xl p-4 space-y-3">
              <div className={`grid gap-3 ${needsFx ? 'grid-cols-1 sm:grid-cols-2' : 'grid-cols-1'}`}>
                <div>
                  <label className="block text-[11px] font-bold text-[#00015c] uppercase tracking-wider mb-1">
                    Fecha a reportar *
                  </label>
                  <input
                    type="date"
                    required
                    value={fechaReportada}
                    onChange={(e) => setFechaReportada(e.target.value)}
                    className="w-full px-3 py-2 bg-white border border-blue-200 rounded-xl text-xs font-semibold text-slate-800 focus:ring-2 focus:ring-[#0070c0]/25 focus:border-[#0070c0] outline-none"
                  />
                </div>

                {needsFx && (
                  <div>
                    <label className="block text-[11px] font-bold text-[#00015c] uppercase tracking-wider mb-1">
                      Tipo de cambio (MXN / {isForeign ? selectedComprobante.moneda : 'USD'}) *
                    </label>
                    <input
                      type="number"
                      required
                      step="0.0001"
                      min="0.01"
                      value={tipoCambio}
                      onChange={(e) => setTipoCambio(e.target.value)}
                      placeholder="Ej. 20.15"
                      className="w-full px-3 py-2 bg-white border border-blue-200 rounded-xl text-xs font-bold font-mono text-slate-900 focus:ring-2 focus:ring-[#0070c0]/25 focus:border-[#0070c0] outline-none"
                    />
                  </div>
                )}
              </div>

              {needsFx && (
                <div className="flex items-center justify-between pt-2.5 border-t border-blue-200/70">
                  <div className="text-[11px] text-slate-600">
                    <span className="block font-semibold text-[#00015c]">Se suma en cuenta global (MXN)</span>
                    <span className="text-[10px] text-slate-500">
                      Referencia en dólares:{' '}
                      {previewUsdRef !== null
                        ? `$${previewUsdRef.toLocaleString('en-US', { minimumFractionDigits: 2 })} ${isForeign ? selectedComprobante.moneda : 'USD'}`
                        : '—'}
                    </span>
                  </div>
                  <div className="text-right">
                    <span className="text-base font-black text-[#0070c0]">
                      {validRate
                        ? `$${previewMxn.toLocaleString('en-US', { minimumFractionDigits: 2 })} MXN`
                        : 'Ingresa tasa'}
                    </span>
                  </div>
                </div>
              )}
            </div>

            {/* Selector de Modo */}
            <div>
              <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-2">
                ¿Cómo deseas asentar este movimiento?
              </label>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setConciliarModo('CXC');
                    setTipoEditado('INGRESO');
                  }}
                  className={`p-2.5 rounded-2xl border text-xs font-bold transition-all text-left flex flex-col justify-between cursor-pointer ${
                    conciliarModo === 'CXC'
                      ? 'border-[#0070c0] bg-blue-50/80 text-[#00015c] ring-2 ring-[#0070c0]/20'
                      : 'border-slate-200 text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  <span className="font-extrabold flex items-center gap-1">
                    <Receipt className="w-3.5 h-3.5 text-[#0070c0] shrink-0" /> Factura CXC
                  </span>
                  <span className="text-[10px] text-slate-500 font-normal mt-1 leading-snug">
                    Abona una Cuenta por Cobrar.
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setConciliarModo('CXP');
                    setTipoEditado('EGRESO');
                  }}
                  className={`p-2.5 rounded-2xl border text-xs font-bold transition-all text-left flex flex-col justify-between cursor-pointer ${
                    conciliarModo === 'CXP'
                      ? 'border-emerald-600 bg-emerald-50/70 text-emerald-950 ring-2 ring-emerald-500/20'
                      : 'border-slate-200 text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  <span className="font-extrabold flex items-center gap-1">
                    <FileCheck className="w-3.5 h-3.5 text-emerald-600 shrink-0" /> CXP Existente
                  </span>
                  <span className="text-[10px] text-slate-500 font-normal mt-1 leading-snug">
                    Paga una CXP ya abierta.
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setConciliarModo('NUEVA_CXP');
                    setTipoEditado('EGRESO');
                  }}
                  className={`p-2.5 rounded-2xl border text-xs font-bold transition-all text-left flex flex-col justify-between cursor-pointer ${
                    conciliarModo === 'NUEVA_CXP'
                      ? 'border-[#00015c] bg-[#00015c]/[0.06] text-[#00015c] ring-2 ring-[#0070c0]/25'
                      : 'border-slate-200 text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  <span className="font-extrabold flex items-center gap-1">
                    <Repeat className="w-3.5 h-3.5 text-[#0070c0] shrink-0" /> Nueva CXP / Rec.
                  </span>
                  <span className="text-[10px] text-slate-500 font-normal mt-1 leading-snug">
                    Crea CXP pagada y suscripción fija.
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => setConciliarModo('MOVIMIENTO')}
                  className={`p-2.5 rounded-2xl border text-xs font-bold transition-all text-left flex flex-col justify-between cursor-pointer ${
                    conciliarModo === 'MOVIMIENTO'
                      ? 'border-indigo-600 bg-indigo-50/70 text-indigo-950 ring-2 ring-indigo-500/20'
                      : 'border-slate-200 text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  <span className="font-extrabold flex items-center gap-1">
                    <CreditCard className="w-3.5 h-3.5 text-indigo-600 shrink-0" /> Directo
                  </span>
                  <span className="text-[10px] text-slate-500 font-normal mt-1 leading-snug">
                    Solo flujo contable puntual.
                  </span>
                </button>
              </div>
            </div>

            {/* Opciones según el modo */}
            {conciliarModo === 'CXC' ? (
              <div className="space-y-2.5">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <label className="block text-xs font-semibold text-slate-700">
                    Selecciona la Factura a marcar pagada ({filteredFacturas.length} de {facturasCobrar.length})
                  </label>
                  <div className="flex flex-wrap gap-1">
                    {(
                      [
                        ['TODAS', 'Todas'],
                        ['USA', 'USA · USD'],
                        ['CFDI', 'CFDI Sello'],
                        ['SIN_SELLO', 'Sin Sello MX'],
                        ['PREFACTURA', 'Prefactura'],
                      ] as const
                    ).map(([k, lbl]) => (
                      <button
                        key={k}
                        type="button"
                        onClick={() => {
                          setFacturaTipoFiltro(k);
                          const nextList = facturasCobrar.filter((f) => k === 'TODAS' || getFacturaCategoria(f) === k);
                          if (nextList.length > 0 && !nextList.some((f) => f.id === selectedFacturaId)) {
                            setSelectedFacturaId(nextList[0].id);
                          }
                        }}
                        className={`px-2 py-0.5 rounded-full text-[10px] font-bold border transition-colors cursor-pointer ${
                          facturaTipoFiltro === k
                            ? 'bg-[#00015c] text-white border-[#00015c]'
                            : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
                        }`}
                      >
                        {lbl}
                      </button>
                    ))}
                  </div>
                </div>

                {filteredFacturas.length === 0 ? (
                  <p className="text-xs text-amber-600 bg-amber-50 p-3 rounded-xl">
                    No hay facturas abiertas en esta categoría. Cambia el filtro o regístralo como Directo.
                  </p>
                ) : (
                  <select
                    value={selectedFacturaId}
                    onChange={(e) => setSelectedFacturaId(e.target.value)}
                    className="w-full px-3 py-2.5 border border-slate-200 rounded-xl text-xs font-medium focus:ring-2 focus:ring-blue-500/20 focus:border-[#0070c0] outline-none bg-white"
                  >
                    {facturasUsa.length > 0 && (
                      <optgroup label={`Facturas USA en Dólares (${facturasUsa.length})`}>
                        {facturasUsa.map(renderFacturaOption)}
                      </optgroup>
                    )}
                    {facturasCfdi.length > 0 && (
                      <optgroup label={`Facturas Con Sello Fiscal CFDI (${facturasCfdi.length})`}>
                        {facturasCfdi.map(renderFacturaOption)}
                      </optgroup>
                    )}
                    {facturasSinSello.length > 0 && (
                      <optgroup label={`Sin Sello Fiscal / PayPal / Transferencia (${facturasSinSello.length})`}>
                        {facturasSinSello.map(renderFacturaOption)}
                      </optgroup>
                    )}
                    {facturasPrefac.length > 0 && (
                      <optgroup label={`Prefacturas (${facturasPrefac.length})`}>
                        {facturasPrefac.map(renderFacturaOption)}
                      </optgroup>
                    )}
                  </select>
                )}

                {selectedFac && (() => {
                  const saldoFac = Math.max(0, Number((selectedFac.monto_total - selectedFac.monto_pagado).toFixed(2)));
                  const montoCompFac = selectedFac.es_usa
                    ? (isForeign ? selectedComprobante.monto : previewUsdRef ?? selectedComprobante.monto)
                    : previewMxn;
                  const diffSugerida = Number(Math.max(0, saldoFac - montoCompFac).toFixed(2));
                  const comVal = liquidarConComision ? Math.max(0, parseFloat(comisionPasarela) || 0) : 0;
                  const monedaFac = selectedFac.es_usa ? 'USD' : 'MXN';
                  const ingresoFacturaPreview =
                    comisionModo === 'DESCONTAR' ? montoCompFac : montoCompFac + comVal;
                  const netoCajaPreview =
                    comisionModo === 'DESCONTAR' ? Math.max(0, montoCompFac - comVal) : montoCompFac;
                  const comisionExcedeBruto = comisionModo === 'DESCONTAR' && comVal > montoCompFac;
                  return (
                    <div className="space-y-2.5">
                      <div className="flex items-center justify-between text-[11px] bg-slate-50 border border-slate-200/80 rounded-xl px-3 py-2">
                        <span className="font-bold text-[#00015c]">
                          Tipo: {getFacturaBadgeLabel(getFacturaCategoria(selectedFac))} · {getFacturaDisplayFolio(selectedFac)}
                        </span>
                        <span className="text-slate-600 font-semibold">
                          Saldo: ${saldoFac.toLocaleString('en-US', { minimumFractionDigits: 2 })} {monedaFac}
                        </span>
                      </div>

                      {/* Fuente de pago + Retención / Comisión de Pasarela (PayPal, Stripe, Banco) */}
                      <div className="bg-amber-50/70 border border-amber-200 rounded-2xl p-3.5 space-y-2.5">
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 items-end">
                          <div>
                            <label className="block text-[10px] font-bold uppercase text-amber-900 mb-1">
                              Fuente / Pasarela de cobro
                            </label>
                            <select
                              value={fuentePagoCxc}
                              onChange={(e) => setFuentePagoCxc(e.target.value)}
                              className="w-full px-2.5 py-2 bg-white border border-amber-200 rounded-xl text-xs font-semibold text-slate-800 outline-none"
                            >
                              <option value="PayPal">PayPal</option>
                              <option value="Transferencia SPEI">Transferencia SPEI / Banco</option>
                              <option value="Stripe">Stripe</option>
                              <option value="Mercado Pago">Mercado Pago</option>
                              <option value="Zelle">Zelle</option>
                              <option value="Wise / Wire">Wise / Wire Transfer</option>
                            </select>
                          </div>

                          <label className="flex items-center gap-2 bg-white border border-amber-200 rounded-xl px-3 py-2 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={liquidarConComision}
                              onChange={(e) => {
                                const checked = e.target.checked;
                                setLiquidarConComision(checked);
                                if (checked) {
                                  if (diffSugerida > 0.5) {
                                    setComisionModo('SUMAR');
                                    if (!comisionPasarela || parseFloat(comisionPasarela) <= 0) {
                                      setComisionPasarela(String(diffSugerida));
                                    }
                                  } else {
                                    setComisionModo('DESCONTAR');
                                  }
                                }
                              }}
                              className="rounded accent-amber-600 w-4 h-4"
                            />
                            <span className="text-[11px] font-bold text-amber-950 leading-tight">
                              Hubo retención / comisión (ej. PayPal)
                            </span>
                          </label>
                        </div>

                        {liquidarConComision && (
                          <div className="space-y-2.5 pt-2 border-t border-amber-200/70">
                            {/* Selector claro: Descontar (comprobante es Bruto) vs Sumar (comprobante es Neto) */}
                            <div className="grid grid-cols-2 gap-1.5 bg-amber-100/70 p-1 rounded-xl">
                              <button
                                type="button"
                                onClick={() => setComisionModo('DESCONTAR')}
                                className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold transition-all cursor-pointer ${
                                  comisionModo === 'DESCONTAR'
                                    ? 'bg-[#00015c] text-white shadow-sm'
                                    : 'text-amber-950 hover:bg-white/60'
                                }`}
                              >
                                − Descontar (comprobante es Bruto)
                              </button>
                              <button
                                type="button"
                                onClick={() => setComisionModo('SUMAR')}
                                className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold transition-all cursor-pointer ${
                                  comisionModo === 'SUMAR'
                                    ? 'bg-[#00015c] text-white shadow-sm'
                                    : 'text-amber-950 hover:bg-white/60'
                                }`}
                              >
                                + Sumar (comprobante es Neto)
                              </button>
                            </div>

                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 items-center">
                              <div>
                                <label className="block text-[10px] font-bold uppercase text-amber-900 mb-1">
                                  Comisión retenida ({monedaFac})
                                </label>
                                <div className="flex gap-1.5">
                                  <input
                                    type="number"
                                    step="0.01"
                                    min="0"
                                    value={comisionPasarela}
                                    onChange={(e) => setComisionPasarela(e.target.value)}
                                    className="w-full px-2.5 py-1.5 bg-white border border-amber-300 rounded-lg text-xs font-bold font-mono text-slate-900"
                                  />
                                  {comisionModo === 'SUMAR' && diffSugerida > 0 && (
                                    <button
                                      type="button"
                                      onClick={() => setComisionPasarela(String(diffSugerida))}
                                      className="px-2 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-[10px] font-bold whitespace-nowrap cursor-pointer"
                                      title="Usar diferencia exacta para liquidar factura al 100%"
                                    >
                                      Exacta (${diffSugerida})
                                    </button>
                                  )}
                                </div>
                              </div>
                              <div className="text-[11px] text-amber-950 bg-white/80 rounded-xl p-2 border border-amber-200/60 space-y-0.5">
                                <div>
                                  Ingreso factura: <strong>${ingresoFacturaPreview.toLocaleString('en-US', { minimumFractionDigits: 2 })} {monedaFac}</strong>
                                </div>
                                <div>
                                  Gasto comisión ({fuentePagoCxc}): <strong className="text-rose-700">-${comVal.toLocaleString('en-US', { minimumFractionDigits: 2 })}</strong>
                                </div>
                                <div className={comisionExcedeBruto ? 'text-rose-700 font-bold' : 'text-emerald-700 font-bold'}>
                                  {comisionExcedeBruto
                                    ? 'La comisión supera el monto del comprobante'
                                    : `Neto en caja: $${netoCajaPreview.toLocaleString('en-US', { minimumFractionDigits: 2 })} ${monedaFac}${ingresoFacturaPreview >= saldoFac - 0.5 ? ' · LIQUIDADA 100%' : ''}`}
                                </div>
                              </div>
                            </div>
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })()}
              </div>
            ) : conciliarModo === 'CXP' ? (
              <div className="space-y-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Selecciona la Cuenta por Pagar a abonar ({cuentasPorPagar.length} abiertas)
                  </label>
                  {cuentasPorPagar.length === 0 ? (
                    <p className="text-xs text-amber-600 bg-amber-50 p-3 rounded-xl">
                      No hay Cuentas por Pagar pendientes abiertas. Usa &quot;Nueva CXP / Rec.&quot; para abrir la cuenta del consultor o suscripción aquí mismo.
                    </p>
                  ) : (
                    <select
                      value={selectedCxpId}
                      onChange={(e) => setSelectedCxpId(e.target.value)}
                      className="w-full px-3 py-2.5 border border-slate-200 rounded-xl text-xs font-medium focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 outline-none bg-white"
                    >
                      {cuentasPorPagar.map((cxp) => {
                        const isUsd = (cxp.moneda || 'MXN').toUpperCase() === 'USD' && Number(cxp.monto_usd || 0) > 0;
                        if (isUsd) {
                          const totalUsd = Number(cxp.monto_usd || 0);
                          const pagUsd = Number(cxp.monto_pagado_usd || 0);
                          const restaUsd = Math.max(0, Number((totalUsd - pagUsd).toFixed(2)));
                          return (
                            <option key={cxp.id} value={cxp.id}>
                              [USD{cxp.es_monto_variable ? ' · Variable' : ''}] {cxp.folio} · {cxp.proveedor?.nombre || 'Consultor'}
                              {cxp.periodo_mes ? ` (${cxp.periodo_mes})` : ''} — Resta: $
                              {restaUsd.toLocaleString('en-US', { minimumFractionDigits: 2 })} USD (Abonado: $
                              {pagUsd.toLocaleString('en-US')} / ${totalUsd.toLocaleString('en-US')} USD)
                            </option>
                          );
                        }
                        const pendiente = Math.max(0, cxp.monto_total - cxp.monto_pagado);
                        return (
                          <option key={cxp.id} value={cxp.id}>
                            [MXN] {cxp.folio} · {cxp.proveedor?.nombre || 'Proveedor'} — Pendiente: $
                            {pendiente.toLocaleString('en-US', { minimumFractionDigits: 2 })} MXN (Total: $
                            {cxp.monto_total.toLocaleString('en-US')})
                          </option>
                        );
                      })}
                    </select>
                  )}
                </div>

                {/* Simulador en vivo de Abono Parcial (USD o MXN) */}
                {selectedCxpObj && (() => {
                  const isUsd = (selectedCxpObj.moneda || 'MXN').toUpperCase() === 'USD' && Number(selectedCxpObj.monto_usd || 0) > 0;
                  const monedaLbl = isUsd ? 'USD' : 'MXN';
                  const totalDoc = isUsd ? Number(selectedCxpObj.monto_usd || 0) : selectedCxpObj.monto_total;
                  const pagadoAntes = isUsd ? Number(selectedCxpObj.monto_pagado_usd || 0) : selectedCxpObj.monto_pagado || 0;
                  const saldoAntes = Math.max(0, Number((totalDoc - pagadoAntes).toFixed(2)));
                  const abonoEnMoneda = isUsd
                    ? Number((isForeign ? selectedComprobante.monto : previewUsdRef ?? 0).toFixed(2))
                    : previewMxn;
                  const pagadoDespues = Number((pagadoAntes + abonoEnMoneda).toFixed(2));
                  const saldoDespues = Math.max(0, Number((totalDoc - pagadoDespues).toFixed(2)));
                  const pctDespues = totalDoc > 0 ? Math.min(100, Math.round((pagadoDespues / totalDoc) * 100)) : 0;
                  const quedaraLiquidada = saldoDespues <= (isUsd ? 0.05 : 0.5);

                  return (
                    <div className="rounded-2xl border border-emerald-200 bg-emerald-50/60 p-3.5 space-y-2 text-xs">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-extrabold text-emerald-950 flex items-center gap-1.5">
                          <Users className="w-3.5 h-3.5 text-emerald-600" />
                          Simulador de Abono · {selectedCxpObj.folio}
                        </span>
                        <span className={`px-2 py-0.5 rounded-full text-[10px] font-extrabold ${
                          quedaraLiquidada ? 'bg-emerald-600 text-white' : 'bg-blue-100 text-blue-800'
                        }`}>
                          {quedaraLiquidada ? 'LIQUIDADA 100%' : `PAGO PARCIAL (${pctDespues}%)`}
                        </span>
                      </div>
                      <div className="grid grid-cols-3 gap-2 text-center bg-white rounded-xl p-2 border border-emerald-200/70">
                        <div>
                          <span className="block text-[10px] text-slate-500">Saldo Actual</span>
                          <span className="font-bold text-slate-800">
                            ${saldoAntes.toLocaleString('en-US', { minimumFractionDigits: 2 })} {monedaLbl}
                          </span>
                        </div>
                        <div>
                          <span className="block text-[10px] text-emerald-600 font-semibold">Este Abono</span>
                          <span className="font-extrabold text-emerald-700">
                            -${abonoEnMoneda.toLocaleString('en-US', { minimumFractionDigits: 2 })} {monedaLbl}
                          </span>
                        </div>
                        <div>
                          <span className="block text-[10px] text-amber-700 font-semibold">Saldo Restante</span>
                          <span className="font-extrabold text-amber-700">
                            ${saldoDespues.toLocaleString('en-US', { minimumFractionDigits: 2 })} {monedaLbl}
                          </span>
                        </div>
                      </div>
                      <div className="w-full h-1.5 bg-emerald-200/70 rounded-full overflow-hidden">
                        <div className="h-full bg-emerald-600 rounded-full transition-all" style={{ width: `${pctDespues}%` }} />
                      </div>
                      {selectedCxpObj.horas_trabajadas && (
                        <p className="text-[10px] text-emerald-800">
                          Horas registradas: <strong>{selectedCxpObj.horas_trabajadas} hrs</strong>
                          {selectedCxpObj.tarifa_hora ? ` × $${selectedCxpObj.tarifa_hora}/${monedaLbl}` : ''}
                          {selectedCxpObj.periodo_mes ? ` · Mes ${selectedCxpObj.periodo_mes}` : ''}
                        </p>
                      )}
                    </div>
                  );
                })()}

                {/* Permitir activar recurrencia directamente sobre esta CXP existente al conciliar */}
                {cuentasPorPagar.length > 0 && (
                  <div className="bg-blue-50/50 rounded-xl border border-[#0070c0]/25 p-3 space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <div>
                        <div className="text-xs font-extrabold text-[#00015c] flex items-center gap-1.5">
                          <Repeat className="w-3.5 h-3.5 text-[#0070c0]" />
                          Dejar esta CXP como Recurrente (y programar próximo mes)
                        </div>
                        <p className="text-[10px] text-slate-600">
                          Al liquidarse o cada mes, autogenera el siguiente periodo en Cuentas por Pagar.
                        </p>
                      </div>
                      <label className="relative inline-flex items-center cursor-pointer shrink-0">
                        <input
                          type="checkbox"
                          checked={nuevaCxpRecurrente}
                          onChange={(e) => setNuevaCxpRecurrente(e.target.checked)}
                          className="sr-only peer"
                        />
                        <div className="w-10 h-5 bg-slate-300 rounded-full peer peer-checked:bg-[#0070c0] after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:rounded-full after:h-4 after:w-4 after:transition-all peer-checked:after:translate-x-5" />
                      </label>
                    </div>

                    {nuevaCxpRecurrente && (
                      <>
                        <div className="grid grid-cols-3 gap-2">
                          <div>
                            <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">Frecuencia</label>
                            <select
                              value={nuevaCxpFrecuencia}
                              onChange={(e) => setNuevaCxpFrecuencia(e.target.value as FrecuenciaRecurrenciaCxp)}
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
                              value={nuevaCxpDiaMes}
                              onChange={(e) => setNuevaCxpDiaMes(Math.min(31, Math.max(1, Number(e.target.value) || 1)))}
                              className="w-full px-2 py-1.5 text-xs font-mono font-bold border border-slate-200 rounded-lg bg-white"
                            />
                          </div>
                          <div>
                            <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">Duración</label>
                            <select
                              value={nuevaCxpDuracion}
                              onChange={(e) => setNuevaCxpDuracion(e.target.value as DuracionRecurrenciaCxp)}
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

                        <label className="flex items-center gap-2 text-[11px] font-semibold text-emerald-900 bg-emerald-50/70 border border-emerald-200 rounded-lg px-2.5 py-1.5 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={nuevaCxpEsVariable}
                            onChange={(e) => setNuevaCxpEsVariable(e.target.checked)}
                            className="w-3.5 h-3.5 rounded accent-emerald-600"
                          />
                          <span>Monto variable por horas (Consultor: próximo mes se abre con horas por confirmar)</span>
                        </label>

                        <label className="flex items-center gap-2 text-[11px] font-semibold text-[#00015c] bg-white border border-blue-200 rounded-lg px-2.5 py-1.5 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={nuevaCxpProgramarProximo}
                            onChange={(e) => setNuevaCxpProgramarProximo(e.target.checked)}
                            className="w-3.5 h-3.5 rounded accent-[#0070c0]"
                          />
                          <span>
                            Crear ya el próximo vencimiento en CXP:{' '}
                            <strong className="font-mono">
                              {computeNextCycleDueDate(
                                fechaReportada || selectedComprobante.fecha,
                                nuevaCxpFrecuencia,
                                nuevaCxpDiaMes
                              )}
                            </strong>
                          </span>
                        </label>
                      </>
                    )}
                  </div>
                )}
              </div>
            ) : conciliarModo === 'NUEVA_CXP' ? (
              <div className="space-y-3 rounded-2xl border border-[#0070c0]/25 bg-gradient-to-br from-[#00015c]/[0.02] to-[#0070c0]/[0.05] p-3.5">
                {nuevaCxpSugerenciaMotivo && (
                  <div className="flex items-center gap-2 bg-white border border-[#0070c0]/25 rounded-xl px-3 py-2 text-[11px] text-[#00015c]">
                    <Sparkles className="w-3.5 h-3.5 text-[#0070c0] shrink-0" />
                    <span>
                      <strong>Propuesta del Agente:</strong> {nuevaCxpSugerenciaMotivo}
                    </span>
                  </div>
                )}

                {/* Selector rápido de Consultor / Proveedor ya registrado */}
                {proveedores.length > 0 && (
                  <div>
                    <label className="block text-[11px] font-bold text-slate-700 mb-1">
                      Asignar a Consultor o Proveedor existente (opcional)
                    </label>
                    <select
                      value={nuevaCxpProveedorId}
                      onChange={(e) => {
                        const pid = e.target.value;
                        setNuevaCxpProveedorId(pid);
                        const found = proveedores.find((p) => p.id === pid);
                        if (found) {
                          setNuevaCxpProveedor(found.nombre);
                          if (found.empresa) setNuevaCxpEmpresa(found.empresa);
                          if (found.es_consultor) {
                            setNuevaCxpEsVariable(true);
                            setSelectedCategoria('Honorarios y Desarrollo');
                            if (found.tarifa_hora_default) setNuevaCxpTarifa(String(found.tarifa_hora_default));
                            setNuevaCxpDesc(`Honorarios ${found.nombre} · ${nuevaCxpPeriodoMes}`);
                          }
                        }
                      }}
                      className="w-full px-3 py-2 border border-slate-200 rounded-xl text-xs font-semibold bg-white outline-none focus:border-[#0070c0]"
                    >
                      <option value="">— Crear nuevo o usar nombre de abajo —</option>
                      {proveedores.filter((p) => p.es_consultor).length > 0 && (
                        <optgroup label="Consultores Mensuales (USD / Horas)">
                          {proveedores.filter((p) => p.es_consultor).map((p) => (
                            <option key={p.id} value={p.id}>
                              ★ {p.nombre}{p.empresa ? ` (${p.empresa})` : ''}{p.alias_pago ? ` · Alias: ${p.alias_pago}` : ''}
                            </option>
                          ))}
                        </optgroup>
                      )}
                      <optgroup label="Otros Proveedores">
                        {proveedores.filter((p) => !p.es_consultor).map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.nombre}{p.empresa ? ` (${p.empresa})` : ''}
                          </option>
                        ))}
                      </optgroup>
                    </select>
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div>
                    <label className="block text-[11px] font-bold text-slate-700 mb-1">
                      Consultor / Proveedor *
                    </label>
                    <input
                      type="text"
                      value={nuevaCxpProveedor}
                      onChange={(e) => {
                        setNuevaCxpProveedor(e.target.value);
                        setNuevaCxpProveedorId('');
                      }}
                      placeholder="Ej. Joel Calzadilla, Adonis, OpenAI..."
                      className="w-full px-3 py-2 border border-slate-200 rounded-xl text-xs font-semibold bg-white outline-none focus:border-[#0070c0]"
                    />
                    <p className="text-[10px] text-slate-500 mt-0.5">
                      Alias auto-guardado: <strong className="font-mono">{nuevaCxpAliasPago || selectedComprobante.destinatario}</strong>
                    </p>
                  </div>

                  <div>
                    <label className="block text-[11px] font-bold text-slate-700 mb-1">
                      Categoría de Egreso
                    </label>
                    <select
                      value={selectedCategoria}
                      onChange={(e) => setSelectedCategoria(e.target.value)}
                      className="w-full px-3 py-2 border border-slate-200 rounded-xl text-xs font-semibold bg-white outline-none focus:border-[#0070c0]"
                    >
                      <option value="Honorarios y Desarrollo">Honorarios y Desarrollo (Consultores)</option>
                      <option value="Suscripciones SaaS e IA">Suscripciones SaaS e IA (ChatGPT, Claude...)</option>
                      <option value="Infraestructura Cloud">Infraestructura y Hosting Cloud (OVH, Vercel...)</option>
                      <option value="Marketing y Ventas">Marketing y Publicidad (Meta/Google Ads)</option>
                      <option value="Renta y Servicios Oficina">Renta, Internet y Servicios Oficina</option>
                      <option value="Gastos Operativos">Gastos Operativos Generales</option>
                    </select>
                  </div>
                </div>

                {/* Bloque Especial: Abono Parcial de Consultor Variable (ej. $1,000 de $5,000 USD) */}
                <div className="bg-emerald-50/70 rounded-xl border border-emerald-200 p-3 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <div className="text-xs font-extrabold text-emerald-950 flex items-center gap-1.5">
                        <Users className="w-3.5 h-3.5 text-emerald-600" />
                        Es abono parcial de Consultor (el total del mes es mayor)
                      </div>
                      <p className="text-[10px] text-emerald-800">
                        Ej: envías ${selectedComprobante.monto.toLocaleString('en-US')} {selectedComprobante.moneda} a cuenta de un total mensual mayor (ej. $5,000 USD) y el resto queda abierto para los siguientes Zelle/ACH.
                      </p>
                    </div>
                    <label className="relative inline-flex items-center cursor-pointer shrink-0">
                      <input
                        type="checkbox"
                        checked={nuevaCxpEsAbonoParcial}
                        onChange={(e) => {
                          const checked = e.target.checked;
                          setNuevaCxpEsAbonoParcial(checked);
                          if (checked) {
                            setNuevaCxpEsVariable(true);
                            setSelectedCategoria('Honorarios y Desarrollo');
                            setNuevaCxpProgramarProximo(false);
                          }
                        }}
                        className="sr-only peer"
                      />
                      <div className="w-10 h-5 bg-slate-300 rounded-full peer peer-checked:bg-emerald-600 after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:rounded-full after:h-4 after:w-4 after:transition-all peer-checked:after:translate-x-5" />
                    </label>
                  </div>

                  {nuevaCxpEsAbonoParcial && (() => {
                    const totVal = parseFloat(nuevaCxpTotalMes) || 0;
                    const restaVal = Math.max(0, Number((totVal - selectedComprobante.monto).toFixed(2)));
                    return (
                      <div className="space-y-2 pt-2 border-t border-emerald-200/80">
                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                          <div>
                            <label className="block text-[10px] font-bold uppercase text-emerald-900 mb-1">Horas (opc.)</label>
                            <input
                              type="number"
                              step="0.5"
                              min="0"
                              value={nuevaCxpHoras}
                              onChange={(e) => {
                                const h = e.target.value;
                                setNuevaCxpHoras(h);
                                const hN = parseFloat(h);
                                const tN = parseFloat(nuevaCxpTarifa);
                                if (!isNaN(hN) && !isNaN(tN) && hN > 0 && tN > 0) {
                                  setNuevaCxpTotalMes((hN * tN).toFixed(2));
                                }
                              }}
                              placeholder="125"
                              className="w-full px-2 py-1.5 text-xs font-bold bg-white border border-emerald-200 rounded-lg"
                            />
                          </div>
                          <div>
                            <label className="block text-[10px] font-bold uppercase text-emerald-900 mb-1">Tarifa/Hr</label>
                            <input
                              type="number"
                              step="0.01"
                              min="0"
                              value={nuevaCxpTarifa}
                              onChange={(e) => {
                                const t = e.target.value;
                                setNuevaCxpTarifa(t);
                                const hN = parseFloat(nuevaCxpHoras);
                                const tN = parseFloat(t);
                                if (!isNaN(hN) && !isNaN(tN) && hN > 0 && tN > 0) {
                                  setNuevaCxpTotalMes((hN * tN).toFixed(2));
                                }
                              }}
                              placeholder="40"
                              className="w-full px-2 py-1.5 text-xs font-bold bg-white border border-emerald-200 rounded-lg"
                            />
                          </div>
                          <div>
                            <label className="block text-[10px] font-bold uppercase text-emerald-900 mb-1">
                              Total Mes ({selectedComprobante.moneda}) *
                            </label>
                            <input
                              type="number"
                              step="0.01"
                              min={selectedComprobante.monto}
                              value={nuevaCxpTotalMes}
                              onChange={(e) => setNuevaCxpTotalMes(e.target.value)}
                              placeholder="5000"
                              className="w-full px-2 py-1.5 text-xs font-extrabold bg-white border border-emerald-400 rounded-lg text-emerald-950"
                            />
                          </div>
                          <div>
                            <label className="block text-[10px] font-bold uppercase text-emerald-900 mb-1">Mes</label>
                            <input
                              type="month"
                              value={nuevaCxpPeriodoMes}
                              onChange={(e) => setNuevaCxpPeriodoMes(e.target.value)}
                              className="w-full px-2 py-1.5 text-[11px] font-semibold bg-white border border-emerald-200 rounded-lg"
                            />
                          </div>
                        </div>

                        {totVal > selectedComprobante.monto && (
                          <div className="bg-white rounded-lg px-3 py-2 border border-emerald-200 text-[11px] text-emerald-900 flex items-center justify-between">
                            <span>
                              Abono #1: <strong>${selectedComprobante.monto.toLocaleString('en-US', { minimumFractionDigits: 2 })} {selectedComprobante.moneda}</strong>
                            </span>
                            <span className="font-extrabold text-amber-700">
                              Queda pendiente: ${restaVal.toLocaleString('en-US', { minimumFractionDigits: 2 })} {selectedComprobante.moneda}
                            </span>
                          </div>
                        )}
                      </div>
                    );
                  })()}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div>
                    <label className="block text-[11px] font-bold text-slate-700 mb-1">
                      Concepto / Descripción CXP
                    </label>
                    <input
                      type="text"
                      value={nuevaCxpDesc}
                      onChange={(e) => setNuevaCxpDesc(e.target.value)}
                      placeholder="Ej. Honorarios Joel Calzadilla · Diciembre 2026"
                      className="w-full px-3 py-2 border border-slate-200 rounded-xl text-xs bg-white outline-none focus:border-[#0070c0]"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-slate-700 mb-1">
                      Empresa / Cuenta Receptora (opcional)
                    </label>
                    <input
                      type="text"
                      value={nuevaCxpEmpresa}
                      onChange={(e) => setNuevaCxpEmpresa(e.target.value)}
                      placeholder="Ej. Mendi Global Corp, Deproinf..."
                      className="w-full px-3 py-2 border border-slate-200 rounded-xl text-xs bg-white outline-none focus:border-[#0070c0]"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-slate-700 mb-1">
                    Proyecto Asociado (opcional)
                  </label>
                  <select
                    value={selectedProyectoId}
                    onChange={(e) => setSelectedProyectoId(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-200 rounded-xl text-xs bg-white outline-none focus:border-[#0070c0]"
                  >
                    <option value="">Movida General</option>
                    {proyectos.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.nombre} {p.codigo ? `(${p.codigo})` : ''}
                      </option>
                    ))}
                  </select>
                </div>

                {/* Switch Cuenta por Pagar Recurrente */}
                <div className="bg-white rounded-xl border border-slate-200 p-3 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <div className="text-xs font-extrabold text-[#00015c] flex items-center gap-1.5">
                        <Repeat className="w-3.5 h-3.5 text-[#0070c0]" />
                        Registrar como Cuenta por Pagar Recurrente
                      </div>
                      <p className="text-[10px] text-slate-500">
                        Se autogenerará en Cuentas por Pagar cada mes (fijo o variable por horas).
                      </p>
                    </div>
                    <label className="relative inline-flex items-center cursor-pointer shrink-0">
                      <input
                        type="checkbox"
                        checked={nuevaCxpRecurrente}
                        onChange={(e) => setNuevaCxpRecurrente(e.target.checked)}
                        className="sr-only peer"
                      />
                      <div className="w-10 h-5 bg-slate-300 rounded-full peer peer-checked:bg-[#0070c0] after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:rounded-full after:h-4 after:w-4 after:transition-all peer-checked:after:translate-x-5" />
                    </label>
                  </div>

                  {nuevaCxpRecurrente && (
                    <>
                      <div className="grid grid-cols-3 gap-2">
                        <div>
                          <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">Frecuencia</label>
                          <select
                            value={nuevaCxpFrecuencia}
                            onChange={(e) => setNuevaCxpFrecuencia(e.target.value as FrecuenciaRecurrenciaCxp)}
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
                            value={nuevaCxpDiaMes}
                            onChange={(e) => setNuevaCxpDiaMes(Math.min(31, Math.max(1, Number(e.target.value) || 1)))}
                            className="w-full px-2 py-1.5 text-xs font-mono font-bold border border-slate-200 rounded-lg bg-white"
                          />
                        </div>
                        <div>
                          <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">Duración</label>
                          <select
                            value={nuevaCxpDuracion}
                            onChange={(e) => setNuevaCxpDuracion(e.target.value as DuracionRecurrenciaCxp)}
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

                      <label className="flex items-center gap-2 text-[11px] font-semibold text-emerald-900 bg-emerald-50/70 border border-emerald-200 rounded-lg px-2.5 py-1.5 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={nuevaCxpEsVariable}
                          onChange={(e) => setNuevaCxpEsVariable(e.target.checked)}
                          className="w-3.5 h-3.5 rounded accent-emerald-600"
                        />
                        <span>Monto Variable por Horas (Consultor: cada mes te pide confirmar horas)</span>
                      </label>

                      {nuevaCxpDuracion === 'HASTA_FECHA' && (
                        <div>
                          <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">Fecha límite</label>
                          <input
                            type="date"
                            value={nuevaCxpFechaFin}
                            onChange={(e) => setNuevaCxpFechaFin(e.target.value)}
                            className="w-full px-2.5 py-1.5 text-xs border border-slate-200 rounded-lg bg-white"
                          />
                        </div>
                      )}

                      <label className="flex items-center gap-2 text-[11px] font-semibold text-[#00015c] bg-blue-50/70 border border-blue-200/80 rounded-lg px-2.5 py-2 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={nuevaCxpProgramarProximo}
                          onChange={(e) => setNuevaCxpProgramarProximo(e.target.checked)}
                          className="w-3.5 h-3.5 rounded accent-[#0070c0]"
                        />
                        <span>
                          Programar ya el próximo vencimiento en CXP:{' '}
                          <strong className="font-mono">
                            {computeNextCycleDueDate(
                              fechaReportada || selectedComprobante.fecha,
                              nuevaCxpFrecuencia,
                              nuevaCxpDiaMes
                            )}
                          </strong>
                        </span>
                      </label>
                    </>
                  )}
                </div>
              </div>
            ) : (
              <div className="space-y-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Categoría de Flujo
                  </label>
                  <select
                    value={selectedCategoria}
                    onChange={(e) => setSelectedCategoria(e.target.value)}
                    className="w-full px-3 py-2.5 border border-slate-200 rounded-xl text-xs font-medium focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 outline-none bg-white"
                  >
                    <option value="Honorarios y Desarrollo">Honorarios y Desarrollo de Software</option>
                    <option value="Infraestructura Cloud">Infraestructura y Hosting Cloud</option>
                    <option value="Marketing y Ventas">Marketing y Publicidad</option>
                    <option value="Gastos Operativos">Gastos Operativos Generales</option>
                    <option value="Viáticos">Viáticos y Traslados</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Proyecto Asociado (opcional)
                  </label>
                  <select
                    value={selectedProyectoId}
                    onChange={(e) => setSelectedProyectoId(e.target.value)}
                    className="w-full px-3 py-2.5 border border-slate-200 rounded-xl text-xs font-medium focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 outline-none bg-white"
                  >
                    <option value="">Ninguno / Movida General</option>
                    {proyectos.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.nombre} {p.codigo ? `(${p.codigo})` : ''}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            )}

            {/* Acciones */}
            <div className="flex gap-2 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={handleConfirmConciliacion}
                disabled={
                  isReconciling ||
                  !fechaReportada ||
                  (needsFx && !validRate) ||
                  (conciliarModo === 'CXP' && !selectedCxpId) ||
                  (conciliarModo === 'NUEVA_CXP' && !nuevaCxpProveedor.trim()) ||
                  (conciliarModo === 'CXC' && !selectedFacturaId)
                }
                className="flex-1 py-3 bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-700 hover:to-teal-700 disabled:opacity-60 text-white font-bold rounded-xl text-xs flex items-center justify-center gap-2 shadow-lg shadow-emerald-500/20 transition-all"
              >
                {isReconciling ? (
                  <>
                    <RefreshCw className="w-4 h-4 animate-spin" /> Registrando en ERP...
                  </>
                ) : (
                  <>
                    <CheckCircle2 className="w-4 h-4" /> Confirmar Conciliación
                  </>
                )}
              </button>
              <button
                type="button"
                onClick={() => setSelectedComprobante(null)}
                disabled={isReconciling}
                className="px-5 py-3 bg-slate-100 hover:bg-slate-200 text-slate-600 font-semibold rounded-xl text-xs"
              >
                Cancelar
              </button>
            </div>
          </div>
        </div>
        );
      })()}
    </div>
  );
}

