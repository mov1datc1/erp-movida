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
} from 'lucide-react';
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

  // Filtros
  const [activeTab, setActiveTab] = useState<'TODOS' | 'PENDIENTES' | 'CONCILIADOS' | 'EGRESOS' | 'INGRESOS'>('TODOS');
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

  const handleReactivar = async (comp: ComprobanteGastoView) => {
    const res = await reactivarComprobanteAction(comp.id);
    if (res.success) {
      setStore((prev) => ({
        ...prev,
        comprobantes: prev.comprobantes.map((c) =>
          c.id === comp.id ? { ...c, estado: 'PENDIENTE' } : c
        ),
      }));
    }
  };

  // Cálculos estadísticos
  const totalComprobantes = store.comprobantes.length;
  const pendientes = store.comprobantes.filter((c) => c.estado === 'PENDIENTE');
  const conciliados = store.comprobantes.filter((c) => c.estado === 'CONCILIADO');
  const descartados = store.comprobantes.filter((c) => c.estado === 'DESCARTADO');

  const montoPendienteUSD = pendientes
    .filter((c) => c.moneda === 'USD')
    .reduce((sum, c) => sum + c.monto, 0);
  const montoConciliadoUSD = conciliados
    .filter((c) => c.moneda === 'USD')
    .reduce((sum, c) => sum + c.monto, 0);

  // Filtrado de la lista
  const comprobantesFiltrados = store.comprobantes.filter((c) => {
    if (activeTab === 'PENDIENTES' && c.estado !== 'PENDIENTE') return false;
    if (activeTab === 'CONCILIADOS' && c.estado !== 'CONCILIADO') return false;
    if (activeTab === 'EGRESOS' && c.tipo !== 'EGRESO') return false;
    if (activeTab === 'INGRESOS' && c.tipo !== 'INGRESO') return false;

    if (searchTerm.trim()) {
      const q = searchTerm.toLowerCase();
      const matchFolio = c.folio.toLowerCase().includes(q);
      const matchDest = c.destinatario.toLowerCase().includes(q);
      const matchPagador = c.pagador.toLowerCase().includes(q);
      const matchRef = c.referencia.toLowerCase().includes(q);
      const matchNota = c.nota_whatsapp?.toLowerCase().includes(q);
      const matchProv = c.proveedor_nombre?.toLowerCase().includes(q);
      const matchProj = c.proyecto_nombre?.toLowerCase().includes(q);
      return matchFolio || matchDest || matchPagador || matchRef || matchNota || matchProv || matchProj;
    }
    return true;
  });

  return (
    <div className="space-y-6 animate-in fade-in duration-300">
      {/* Encabezado del Agente */}
      <div className="bg-gradient-to-r from-slate-900 via-indigo-950 to-slate-900 p-6 md:p-8 rounded-3xl text-white shadow-xl relative overflow-hidden">
        <div className="absolute right-0 top-0 bottom-0 w-1/3 bg-gradient-to-l from-emerald-500/10 to-transparent pointer-events-none" />
        <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-6 relative z-10">
          <div>
            <div className="flex items-center gap-2 mb-3 flex-wrap">
              <span className="px-3 py-1 bg-emerald-500/20 text-emerald-300 border border-emerald-500/30 text-xs font-bold rounded-full flex items-center gap-1.5 uppercase tracking-wider">
                <Sparkles className="w-3.5 h-3.5" /> Agente A20 · Finanzas & WhatsApp
              </span>
              <span className="px-2.5 py-0.5 bg-indigo-500/20 text-indigo-200 border border-indigo-400/30 text-xs rounded-full flex items-center gap-1">
                <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" /> Multimodal Vision
              </span>
              <a
                href="https://wa.me/523321648232"
                target="_blank"
                rel="noopener noreferrer"
                className="px-2.5 py-0.5 bg-emerald-400/20 hover:bg-emerald-400/30 text-emerald-300 border border-emerald-400/30 text-xs font-mono font-bold rounded-full flex items-center gap-1 transition-colors"
                title="Abrir chat en WhatsApp con el Agente"
              >
                <MessageSquare className="w-3 h-3 text-emerald-400" /> +52 33 2164 8232
              </a>
            </div>
            <h2 className="text-2xl md:text-3xl font-extrabold tracking-tight">
              Buzón Inteligente de Gastos, Pagos y Conciliación
            </h2>
            <p className="text-slate-300 text-sm md:text-base mt-2 max-w-2xl leading-relaxed">
              Recibe capturas de WhatsApp (Zelle, SPEI, BofA, Binance/USDT) compartidas por Ricardo y Jonathan. Extrae
              monto, beneficiario, cuenta, concepto y folio para conciliar en 1 clic contra Cuentas por Pagar.
            </p>
          </div>

          <div className="flex flex-wrap gap-2.5">
            <button
              type="button"
              onClick={handleSyncImap}
              disabled={isSyncingImap}
              className="px-4 py-2.5 bg-[#0070c0] hover:bg-[#005a9c] disabled:opacity-60 text-white rounded-xl text-sm font-bold transition-all shadow-lg shadow-blue-500/20 flex items-center gap-2 cursor-pointer"
              title="Lee Aspel PDF/XML, suscripciones (OpenAI/Claude/Hosting), Mercado Pago y código Gmail desde agente.soporte@movidatci.com"
            >
              <Mail className={`w-4 h-4 ${isSyncingImap ? 'animate-bounce' : ''}`} />
              {isSyncingImap ? 'Leyendo Correo IMAP...' : 'Sincronizar Correo IMAP'}
            </button>
            <div className="flex items-center bg-white/10 border border-white/15 rounded-xl overflow-hidden backdrop-blur-sm">
              <input
                type="month"
                value={contadorMes}
                onChange={(e) => setContadorMes(e.target.value)}
                className="bg-transparent text-white text-xs font-semibold px-2.5 py-2 outline-none"
                title="Mes del Paquete Contador"
              />
              <a
                href={`/api/contable/paquete-contador?mes=${contadorMes}`}
                className="px-3 py-2.5 bg-white/15 hover:bg-white/25 text-white text-xs font-bold flex items-center gap-1.5 transition-colors border-l border-white/15"
                title="Descargar Excel consolidado para el Contador (Emitidas, Nacionales CFDI e Internacionales)"
              >
                <Download className="w-3.5 h-3.5 text-[#58b7ff]" />
                Paquete Contador
              </a>
            </div>
            <button
              onClick={() => setShowWebhookGuide(!showWebhookGuide)}
              className="px-4 py-2.5 bg-white/10 hover:bg-white/20 text-white rounded-xl text-sm font-semibold transition-all border border-white/15 flex items-center gap-2 backdrop-blur-sm"
            >
              <Info className="w-4 h-4 text-emerald-400" />
              {showWebhookGuide ? 'Ocultar Webhook' : 'Ver Webhook'}
            </button>
            <button
              onClick={() => fileInputRef.current?.click()}
              className="px-5 py-2.5 bg-gradient-to-r from-emerald-500 to-teal-500 hover:from-emerald-600 hover:to-teal-600 text-white font-bold rounded-xl text-sm transition-all shadow-lg shadow-emerald-500/20 flex items-center gap-2"
            >
              <Upload className="w-4 h-4" />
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

      {/* Tarjetas de Métricas */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white p-5 rounded-2xl border border-slate-100 shadow-sm flex items-center justify-between">
          <div>
            <p className="text-xs font-bold text-slate-500 uppercase tracking-wider">Total en Buzón</p>
            <h3 className="text-2xl font-black text-slate-900 mt-1">{totalComprobantes}</h3>
            <p className="text-xs text-slate-400 mt-0.5">Comprobantes procesados</p>
          </div>
          <div className="p-3 bg-indigo-50 text-indigo-600 rounded-xl">
            <MessageSquare className="w-6 h-6" />
          </div>
        </div>

        <div className="bg-white p-5 rounded-2xl border border-slate-100 shadow-sm flex items-center justify-between">
          <div>
            <p className="text-xs font-bold text-amber-600 uppercase tracking-wider">Por Conciliar</p>
            <h3 className="text-2xl font-black text-amber-700 mt-1">{pendientes.length}</h3>
            <p className="text-xs font-medium text-amber-600/80 mt-0.5">
              ${montoPendienteUSD.toLocaleString('en-US', { minimumFractionDigits: 2 })} USD
            </p>
          </div>
          <div className="p-3 bg-amber-50 text-amber-600 rounded-xl">
            <Clock className="w-6 h-6" />
          </div>
        </div>

        <div className="bg-white p-5 rounded-2xl border border-slate-100 shadow-sm flex items-center justify-between">
          <div>
            <p className="text-xs font-bold text-emerald-600 uppercase tracking-wider">Conciliados</p>
            <h3 className="text-2xl font-black text-emerald-700 mt-1">{conciliados.length}</h3>
            <p className="text-xs font-medium text-emerald-600/80 mt-0.5">
              ${montoConciliadoUSD.toLocaleString('en-US', { minimumFractionDigits: 2 })} USD
            </p>
          </div>
          <div className="p-3 bg-emerald-50 text-emerald-600 rounded-xl">
            <CheckCircle2 className="w-6 h-6" />
          </div>
        </div>

        <div className="bg-white p-5 rounded-2xl border border-slate-100 shadow-sm flex items-center justify-between">
          <div>
            <p className="text-xs font-bold text-slate-400 uppercase tracking-wider">Descartados</p>
            <h3 className="text-2xl font-black text-slate-600 mt-1">{descartados.length}</h3>
            <p className="text-xs text-slate-400 mt-0.5">Duplicados o cancelados</p>
          </div>
          <div className="p-3 bg-slate-50 text-slate-400 rounded-xl">
            <XCircle className="w-6 h-6" />
          </div>
        </div>
      </div>

      {/* Zona de Pegado / Subida Interactiva */}
      <div className="bg-white rounded-3xl border-2 border-dashed border-indigo-200/80 hover:border-indigo-400 transition-colors p-6 shadow-sm">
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
            className="flex flex-col items-center justify-center py-6 text-center cursor-pointer group"
          >
            <div className="w-14 h-14 bg-indigo-50 text-indigo-600 rounded-2xl flex items-center justify-center mb-3 group-hover:scale-105 transition-transform">
              <Upload className="w-7 h-7" />
            </div>
            <p className="text-sm font-bold text-slate-800">
              Haz clic para seleccionar o presiona <kbd className="px-2 py-0.5 bg-slate-100 border rounded text-xs font-mono text-slate-700">Cmd+V</kbd> para pegar captura del chat
            </p>
            <p className="text-xs text-slate-400 mt-1">
              Soporta capturas de Zelle, transferencias SPEI, Binance, cheques o facturas (PNG, JPG, WebP)
            </p>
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

      {/* Barra de Filtros y Búsqueda */}
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 bg-white p-4 rounded-2xl border border-slate-100 shadow-sm">
        <div className="flex flex-wrap gap-1.5">
          <button
            onClick={() => setActiveTab('TODOS')}
            className={`px-3.5 py-1.5 rounded-xl text-xs font-bold transition-colors ${
              activeTab === 'TODOS'
                ? 'bg-slate-900 text-white'
                : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
            }`}
          >
            Todos ({totalComprobantes})
          </button>
          <button
            onClick={() => setActiveTab('PENDIENTES')}
            className={`px-3.5 py-1.5 rounded-xl text-xs font-bold transition-colors flex items-center gap-1.5 ${
              activeTab === 'PENDIENTES'
                ? 'bg-amber-500 text-white'
                : 'bg-amber-50 text-amber-700 hover:bg-amber-100'
            }`}
          >
            <Clock className="w-3.5 h-3.5" /> Pendientes ({pendientes.length})
          </button>
          <button
            onClick={() => setActiveTab('CONCILIADOS')}
            className={`px-3.5 py-1.5 rounded-xl text-xs font-bold transition-colors flex items-center gap-1.5 ${
              activeTab === 'CONCILIADOS'
                ? 'bg-emerald-600 text-white'
                : 'bg-emerald-50 text-emerald-700 hover:bg-emerald-100'
            }`}
          >
            <CheckCircle2 className="w-3.5 h-3.5" /> Conciliados ({conciliados.length})
          </button>
          <button
            onClick={() => setActiveTab('EGRESOS')}
            className={`px-3.5 py-1.5 rounded-xl text-xs font-bold transition-colors ${
              activeTab === 'EGRESOS'
                ? 'bg-rose-600 text-white'
                : 'bg-rose-50 text-rose-700 hover:bg-rose-100'
            }`}
          >
            Egresos
          </button>
          <button
            onClick={() => setActiveTab('INGRESOS')}
            className={`px-3.5 py-1.5 rounded-xl text-xs font-bold transition-colors ${
              activeTab === 'INGRESOS'
                ? 'bg-blue-600 text-white'
                : 'bg-blue-50 text-blue-700 hover:bg-blue-100'
            }`}
          >
            Ingresos
          </button>
        </div>

        <div className="relative w-full sm:w-72">
          <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder="Buscar por nombre, nota, banco..."
            className="w-full pl-9 pr-3 py-1.5 bg-slate-50 border border-slate-200 rounded-xl text-xs outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500"
          />
        </div>
      </div>

      {/* Grid de Tarjetas de Comprobantes Extraídos */}
      {comprobantesFiltrados.length === 0 ? (
        <div className="bg-white rounded-3xl p-12 text-center border border-slate-100 shadow-sm">
          <MessageSquare className="w-12 h-12 text-slate-300 mx-auto mb-3" />
          <h4 className="text-base font-bold text-slate-700">No hay comprobantes en esta vista</h4>
          <p className="text-xs text-slate-400 mt-1 max-w-md mx-auto">
            Sube o pega una captura con el botón superior, o envía una imagen al número técnico de WhatsApp para que el agente la procese automáticamente.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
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
                      <button
                        onClick={() => handleReactivar(comp)}
                        className="text-[11px] text-indigo-600 hover:underline font-semibold"
                      >
                        Reabrir
                      </button>
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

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

