'use client';

import React, { useState, useMemo, useRef, useEffect } from 'react';
import { Plus, Search, FileText, CheckCircle, Clock, AlertTriangle, Loader2, DollarSign, Download, Calendar, Filter, FileSpreadsheet, Printer, CheckSquare, Star, Trash2, ChevronDown, Check, Globe, FolderKanban, Wrench, Package, StickyNote, X, Repeat, ShieldCheck, Mail, AlertCircle, CheckCircle2, Info, Send, Receipt, FlaskConical, RotateCcw, Eye, Building2, FolderArchive, Ban } from "lucide-react";
import * as XLSX from 'xlsx';
import {
  EstadoCuentaPreviewModal,
  StatementDocumentBody,
  buildStatementData,
  exportStatementToExcel,
  type StatementPeriod,
  type StatementStatusFilter,
} from '@/components/fiscal/EstadoCuentaCliente';
import { ExpedienteFiscalModal } from '@/components/fiscal/ExpedienteFiscalModal';
import { createPrefactura, updatePrefactura, markFacturaAsPagada, saveFavoritoCXC, deleteFavoritoCXC, solicitarFacturacionCFDI, timbrarFacturaCFDI, timbrarComplementoPagoREP, reenviarComplementoPagoREP, revertirPruebaSandboxCFDI, crearFacturaUSA, crearFacturaMX, eliminarFactura, configurarRecurrenciaFactura, ejecutarFacturasRecurrentesAction, generarFacturaRecurrenteIndividualAction, type TimbradoItemOverride } from './actions';
import { registrarPagoParcialCxC } from '@/app/actions/pagos';
import { createServicioCliente } from '@/app/(dashboard)/servicios/actions';
import QRCode from 'react-qr-code';
import { SatClaveSelector } from '@/components/fiscal/SatClaveSelector';
import { CsfUploaderCard, type CsfResultPayload } from '@/components/fiscal/CsfUploaderCard';
import {
  SAT_CLAVES_UNIDAD,
  SAT_EXPORTACION,
  SAT_FORMAS_PAGO,
  SAT_METODOS_PAGO,
  SAT_OBJETO_IMP,
  SAT_REGIMENES_FISCALES,
  getCompatibleUsosForRegimen,
  hasCorporateSuffixWarning,
  isUsoCompatibleWithRegimen,
  mapFormaPagoTextToSat,
  normalizeLegalNameForSAT,
  suggestSatKeyForDescription,
  validateCfdi40Payload,
} from '@/lib/fiscal/satCatalogos';

type EditableFacturaItem = {
  id?: string;
  localId: string;
  producto_id: string;
  linea_producto_id: string;
  descripcion: string;
  detalle: string;
  cantidad: string;
  precio_unitario: string;
  clave_prod_serv: string;
  clave_unidad: string;
  objeto_imp: string;
};

const createEmptyItem = (): EditableFacturaItem => ({
  localId: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
  producto_id: '',
  linea_producto_id: '',
  descripcion: '',
  detalle: '',
  cantidad: '1',
  precio_unitario: '',
  clave_prod_serv: '81111500',
  clave_unidad: 'E48',
  objeto_imp: '02',
});

const computeItemsTotal = (items: EditableFacturaItem[]): number =>
  Number(
    items
      .reduce((sum, item) => {
        const qty = parseFloat(item.cantidad) || 0;
        const price = parseFloat(item.precio_unitario) || 0;
        return sum + qty * price;
      }, 0)
      .toFixed(2)
  );

function numeroALetras(num: number, currency: string = 'USD'): string {
  if (!num || isNaN(num)) return `CERO 00/100 ${currency}`;
  const data = {
    enteros: Math.floor(num),
    centavos: Math.round(num * 100) - (Math.floor(num) * 100),
  };

  function Unidades(num: number) {
    switch (num) {
      case 1: return 'UN';
      case 2: return 'DOS';
      case 3: return 'TRES';
      case 4: return 'CUATRO';
      case 5: return 'CINCO';
      case 6: return 'SEIS';
      case 7: return 'SIETE';
      case 8: return 'OCHO';
      case 9: return 'NUEVE';
      default: return '';
    }
  }

  function Decenas(num: number) {
    const decena = Math.floor(num / 10);
    const unidad = num - (decena * 10);
    switch (decena) {
      case 1:
        switch (unidad) {
          case 0: return 'DIEZ';
          case 1: return 'ONCE';
          case 2: return 'DOCE';
          case 3: return 'TRECE';
          case 4: return 'CATORCE';
          case 5: return 'QUINCE';
          default: return 'DIECI' + Unidades(unidad);
        }
      case 2:
        switch (unidad) {
          case 0: return 'VEINTE';
          default: return 'VEINTI' + Unidades(unidad);
        }
      case 3: return DecenasY('TREINTA', unidad);
      case 4: return DecenasY('CUARENTA', unidad);
      case 5: return DecenasY('CINCUENTA', unidad);
      case 6: return DecenasY('SESENTA', unidad);
      case 7: return DecenasY('SETENTA', unidad);
      case 8: return DecenasY('OCHENTA', unidad);
      case 9: return DecenasY('NOVENTA', unidad);
      case 0: return Unidades(unidad);
      default: return '';
    }
  }

  function DecenasY(strSin: string, numUnidades: number) {
    if (numUnidades > 0) return strSin + ' Y ' + Unidades(numUnidades);
    return strSin;
  }

  function Centenas(num: number) {
    const centenas = Math.floor(num / 100);
    const decenas = num - (centenas * 100);
    switch (centenas) {
      case 1:
        if (decenas > 0) return 'CIENTO ' + Decenas(decenas);
        return 'CIEN';
      case 2: return 'DOSCIENTOS ' + Decenas(decenas);
      case 3: return 'TRESCIENTOS ' + Decenas(decenas);
      case 4: return 'CUATROCIENTOS ' + Decenas(decenas);
      case 5: return 'QUINIENTOS ' + Decenas(decenas);
      case 6: return 'SEISCIENTOS ' + Decenas(decenas);
      case 7: return 'SETECIENTOS ' + Decenas(decenas);
      case 8: return 'OCHOCIENTOS ' + Decenas(decenas);
      case 9: return 'NOVECIENTOS ' + Decenas(decenas);
      default: return Decenas(decenas);
    }
  }

  function Seccion(num: number, divisor: number, strSingular: string, strPlural: string) {
    const cientos = Math.floor(num / divisor);
    const resto = num - (cientos * divisor);
    let letras = '';
    if (cientos > 0) {
      if (cientos > 1) {
        letras = Centenas(cientos) + ' ' + strPlural;
      } else {
        letras = strSingular;
      }
    }
    if (resto > 0) {
      letras += '';
    }
    return letras;
  }

  function Miles(num: number) {
    const divisor = 1000;
    const cientos = Math.floor(num / divisor);
    const resto = num - (cientos * divisor);
    const strMiles = Seccion(num, divisor, 'UN MIL', 'MIL');
    const strCentenas = Centenas(resto);
    if (strMiles === '') return strCentenas;
    return strMiles + ' ' + strCentenas;
  }

  function Millones(num: number) {
    const divisor = 1000000;
    const cientos = Math.floor(num / divisor);
    const resto = num - (cientos * divisor);
    const strMillones = Seccion(num, divisor, 'UN MILLON', 'MILLONES');
    const strMiles = Miles(resto);
    if (strMillones === '') return strMiles;
    return strMillones + ' ' + strMiles;
  }

  if (data.enteros === 0) return `CERO ${data.centavos.toString().padStart(2, '0')}/100 ${currency}`;
  return `${Millones(data.enteros).trim()} ${data.centavos.toString().padStart(2, '0')}/100 ${currency}`;
}
export function FacturacionClient({ facturas, clientes, catalog = [], favoritos = [], proyectos = [], servicios = [], facturapiMode = null }: { facturas: any[], clientes: any[], catalog?: any[], favoritos?: any[], proyectos?: any[], servicios?: any[], facturapiMode?: 'test' | 'live' | null }) {
  const [serviciosList, setServiciosList] = useState<any[]>(servicios);
  useEffect(() => {
    setServiciosList(servicios);
  }, [servicios]);
  const [showQuickServiceForm, setShowQuickServiceForm] = useState(false);
  const [quickServiceName, setQuickServiceName] = useState('');
  const [quickServiceTipo, setQuickServiceTipo] = useState('Soporte Técnico / Reparación');
  const [quickServiceModalidad, setQuickServiceModalidad] = useState<'PUNTUAL' | 'RECURRENTE' | 'BOLSA_HORAS'>('PUNTUAL');
  const [quickServiceSaving, setQuickServiceSaving] = useState(false);
  const [activeTab, setActiveTab] = useState<'por_cobrar' | 'historial' | 'facturacion' | 'usa' | 'mx'>('por_cobrar');
  const [searchTerm, setSearchTerm] = useState('');
  const [dateFilter, setDateFilter] = useState('all');
  const [isFilterMenuOpen, setIsFilterMenuOpen] = useState(false);
  const [printMode, setPrintMode] = useState<'none' | 'invoice' | 'table' | 'statement'>('none');

  // Estado de Cuenta / Corte por Cliente (Historial General + Modal Vista Previa)
  const [isStatementModalOpen, setIsStatementModalOpen] = useState(false);
  const [statementClienteId, setStatementClienteId] = useState<string>('ALL');
  const [statementPeriod, setStatementPeriod] = useState<StatementPeriod>('3m');
  const [statementStatus, setStatementStatus] = useState<StatementStatusFilter>('all');

  // Expediente Fiscal SAT (Factura CFDI + todos los REPs + Cancelación SAT + ZIP)
  const [expedienteFacturaId, setExpedienteFacturaId] = useState<string | null>(null);
  const expedienteFactura = useMemo(
    () => (expedienteFacturaId ? facturas.find((f) => f.id === expedienteFacturaId) || null : null),
    [facturas, expedienteFacturaId]
  );
  
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [showFavoritos, setShowFavoritos] = useState(false);
  const [favSearchTerm, setFavSearchTerm] = useState('');
  
  const [formData, setFormData] = useState({ 
    cliente_id: '', 
    monto_total: '', 
    monto_mxn_estimado: '',
    fecha_vencimiento: '', 
    descripcion: '', 
    notas: '',
    linea_producto_id: '', 
    categoria: '',
    detalle_horas: '',
    numero_orden: '',
    mes_servicio: '',
    tipo_servicio: '',
    plataformas: '',
    proyecto_id: '',
    servicio_cliente_id: ''
  });
  const [items, setItems] = useState<EditableFacturaItem[]>([createEmptyItem()]);

  const catalogProducts = useMemo(() => {
    const flat: Array<{
      id: string;
      nombre: string;
      descripcion?: string | null;
      precio_base?: number | null;
      lineaId: string;
      lineaNombre: string;
      clave_prod_serv?: string | null;
      clave_unidad?: string | null;
      objeto_imp?: string | null;
    }> = [];
    catalog.forEach((linea: any) => {
      (linea.productos || []).forEach((prod: any) => {
        flat.push({
          id: prod.id,
          nombre: prod.nombre,
          descripcion: prod.descripcion,
          precio_base: prod.precio_base,
          lineaId: linea.id,
          lineaNombre: linea.nombre,
          clave_prod_serv: prod.clave_prod_serv,
          clave_unidad: prod.clave_unidad,
          objeto_imp: prod.objeto_imp,
        });
      });
    });
    return flat;
  }, [catalog]);

  const itemsTotal = useMemo(() => computeItemsTotal(items), [items]);
  const validItemsCount = useMemo(
    () => items.filter((i) => i.descripcion.trim() || (parseFloat(i.precio_unitario) || 0) > 0).length,
    [items]
  );

  const syncItemsAndTotal = (nextItems: EditableFacturaItem[]) => {
    setItems(nextItems);
    const nextTotal = computeItemsTotal(nextItems);
    const firstLinea = nextItems.find((i) => i.linea_producto_id)?.linea_producto_id || '';
    const firstDesc = nextItems.find((i) => i.descripcion.trim())?.descripcion.trim() || '';
    setFormData((prev) => ({
      ...prev,
      monto_total: nextTotal > 0 ? nextTotal.toString() : prev.monto_total,
      linea_producto_id: firstLinea || prev.linea_producto_id,
      descripcion: firstDesc || prev.descripcion,
    }));
  };

  const handleItemProductChange = (localId: string, selectedProductId: string) => {
    const prod = catalogProducts.find((p) => p.id === selectedProductId);
    const nextItems = items.map((item) => {
      if (item.localId !== localId) return item;
      if (!prod) {
        return { ...item, producto_id: '', linea_producto_id: '' };
      }
      const suggested = suggestSatKeyForDescription(prod.nombre);
      return {
        ...item,
        producto_id: prod.id,
        linea_producto_id: prod.lineaId,
        descripcion: prod.nombre,
        precio_unitario: prod.precio_base != null && prod.precio_base > 0
          ? prod.precio_base.toString()
          : item.precio_unitario,
        clave_prod_serv: prod.clave_prod_serv || suggested.clave_prod_serv,
        clave_unidad: prod.clave_unidad || suggested.clave_unidad,
        objeto_imp: prod.objeto_imp || suggested.objeto_imp,
      };
    });
    syncItemsAndTotal(nextItems);
  };

  const handleItemFieldChange = (localId: string, field: keyof EditableFacturaItem, value: string) => {
    const nextItems = items.map((item) =>
      item.localId === localId ? { ...item, [field]: value } : item
    );
    setItems(nextItems);
    if (field === 'cantidad' || field === 'precio_unitario') {
      const nextTotal = computeItemsTotal(nextItems);
      setFormData((prev) => ({
        ...prev,
        monto_total: nextTotal > 0 ? nextTotal.toString() : '',
      }));
    } else if (field === 'descripcion') {
      const firstDesc = nextItems.find((i) => i.descripcion.trim())?.descripcion.trim() || '';
      setFormData((prev) => ({ ...prev, descripcion: firstDesc }));
    }
  };

  const handleAddItemRow = () => {
    setItems((prev) => [...prev, createEmptyItem()]);
  };

  const handleRemoveItemRow = (localId: string) => {
    if (items.length <= 1) return;
    const nextItems = items.filter((i) => i.localId !== localId);
    const nextTotal = computeItemsTotal(nextItems);
    setItems(nextItems);
    setFormData((prev) => ({
      ...prev,
      monto_total: nextTotal > 0 ? nextTotal.toString() : '',
    }));
  };
  
  // For printing
  const [printData, setPrintData] = useState<any>(null);
  const activeFactura = useMemo(
    () => (editingId ? facturas.find((f) => f.id === editingId) || printData : printData),
    [facturas, editingId, printData]
  );

  const getCurrentMxTime = () =>
    new Intl.DateTimeFormat('en-GB', {
      timeZone: 'America/Mexico_City',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).format(new Date());

  // For partial payments (with smart PayPal / gateway commission + SAT REP 2.0 timestamp support)
  const [isPagoModalOpen, setIsPagoModalOpen] = useState(false);
  const [pagoFormData, setPagoFormData] = useState({
    monto: '',
    monto_mxn: '',
    fecha: new Date().toISOString().split('T')[0],
    hora_pago: '12:00',
    metodo_pago: 'Transferencia',
    forma_pago_sat: '03',
    referencia: '',
    liquidarConComision: false,
    comision: '0',
  });

  // For Complemento de Pago (REP 2.0 / CFDI Tipo P)
  const [repTargetPago, setRepTargetPago] = useState<any>(null);
  const [repTargetFactura, setRepTargetFactura] = useState<any>(null);
  const [repShowBankFields, setRepShowBankFields] = useState(false);
  const [repResendingId, setRepResendingId] = useState<string | null>(null);
  const [repError, setRepError] = useState<string | null>(null);
  const [repFormData, setRepFormData] = useState({
    fecha_pago: new Date().toISOString().split('T')[0],
    hora_pago: '12:00',
    forma_pago_sat: '03',
    monto_pagado: '',
    num_parcialidad: '1',
    saldo_anterior: '',
    num_operacion: '',
    tipo_cambio: '20.00',
    objeto_imp_dr: '02',
    rfc_emisor_cta_ord: '',
    nom_banco_ord_ext: '',
    cta_ordenante: '',
    rfc_emisor_cta_ben: '',
    cta_beneficiario: '',
    enviar_al_cliente: true,
    email_cliente: '',
  });

  const openRepModal = (factura: any, pago: any, indexInList: number) => {
    const fechaIso = pago.fecha
      ? new Intl.DateTimeFormat('en-CA', {
          timeZone: 'America/Mexico_City',
          year: 'numeric',
          month: '2-digit',
          day: '2-digit',
        }).format(new Date(pago.fecha))
      : new Intl.DateTimeFormat('en-CA', {
          timeZone: 'America/Mexico_City',
          year: 'numeric',
          month: '2-digit',
          day: '2-digit',
        }).format(new Date());
    const pagosPrevios = (factura.pagos_parciales || []).slice(0, indexInList);
    const sumPrev = pagosPrevios.reduce((acc: number, p: any) => acc + (Number(p.monto) || 0), 0);
    const saldoAntCalc =
      pago.saldo_anterior != null && pago.saldo_anterior > 0
        ? Number(pago.saldo_anterior)
        : Math.max(0, Number((factura.monto_total - sumPrev).toFixed(2)));
    const parcialidadCalc = pago.num_parcialidad || indexInList + 1;
    const formaSat =
      pago.forma_pago_sat && pago.forma_pago_sat !== '99'
        ? pago.forma_pago_sat
        : mapFormaPagoTextToSat(pago.fuente_pago || pago.metodo_pago);

    setRepTargetFactura(factura);
    setRepTargetPago(pago);
    setRepError(null);
    setRepShowBankFields(false);
    setRepFormData({
      fecha_pago: fechaIso,
      hora_pago: pago.hora_pago || getCurrentMxTime(),
      forma_pago_sat: formaSat,
      monto_pagado: Number(pago.monto || 0).toFixed(2),
      num_parcialidad: String(parcialidadCalc),
      saldo_anterior: saldoAntCalc.toFixed(2),
      num_operacion: pago.referencia || '',
      tipo_cambio:
        factura.es_usa && factura.monto_mxn_estimado && factura.monto_total > 0
          ? (factura.monto_mxn_estimado / factura.monto_total).toFixed(4)
          : '20.00',
      objeto_imp_dr: '02',
      rfc_emisor_cta_ord: '',
      nom_banco_ord_ext: '',
      cta_ordenante: '',
      rfc_emisor_cta_ben: '',
      cta_beneficiario: '',
      enviar_al_cliente: Boolean(factura.cliente?.email),
      email_cliente: factura.cliente?.email || '',
    });
  };

  // For Recurring Invoices Modal
  const [recurrenciaFactura, setRecurrenciaFactura] = useState<any>(null);
  const [recurrenciaForm, setRecurrenciaForm] = useState({
    activa: true,
    frecuencia: 'MENSUAL' as 'MENSUAL' | 'QUINCENAL' | 'TRIMESTRAL' | 'ANUAL',
    dia_mes: 15,
    duracion: 'INFINITA' as 'INFINITA' | '3_MESES' | '6_MESES' | '12_MESES' | 'HASTA_FECHA',
    fecha_fin: '',
  });
  const [isRunningRecurrencia, setIsRunningRecurrencia] = useState(false);

  const openRecurrenciaModal = (f: any, e: React.MouseEvent) => {
    e.stopPropagation();
    const defaultDay = f.recurrencia_dia_mes || new Date(f.fecha_emision).getDate() || 15;
    setRecurrenciaFactura(f);
    setRecurrenciaForm({
      activa: Boolean(f.recurrencia_activa) || true,
      frecuencia: (f.recurrencia_frecuencia || 'MENSUAL') as any,
      dia_mes: defaultDay,
      duracion: (f.recurrencia_duracion || 'INFINITA') as any,
      fecha_fin: f.recurrencia_fecha_fin ? new Date(f.recurrencia_fecha_fin).toISOString().slice(0, 10) : '',
    });
  };

  const activeRecurringCount = useMemo(
    () => facturas.filter((f: any) => f.es_recurrente && f.recurrencia_activa).length,
    [facturas]
  );

  // For CFDI 4.0 Timbrado (Multi-concepto + Validación estricta SAT)
  const [isTimbradoModalOpen, setIsTimbradoModalOpen] = useState(false);
  const [timbradoError, setTimbradoError] = useState<string | null>(null);
  const [timbradoFormData, setTimbradoFormData] = useState({
    uso_cfdi: 'G03',
    regimen_fiscal: '601',
    forma_pago: '99',
    metodo_pago: 'PPD',
    exportacion: '01',
    tipo_cambio: '20.00',
    iva_incluido: false,
    enviar_al_cliente: true,
    receptor_rfc: '',
    receptor_razon_social: '',
    receptor_cp: '',
    receptor_email: '',
  });
  const [timbradoItems, setTimbradoItems] = useState<TimbradoItemOverride[]>([]);

  const openTimbradoModal = () => {
    if (!printData) return;
    setTimbradoError(null);
    const cli = printData.cliente || {};
    const regimenInicial = cli.regimen_fiscal || '601';
    const rawUso = printData.uso_cfdi && printData.uso_cfdi !== 'P01' && printData.uso_cfdi !== 'CP01'
      ? printData.uso_cfdi
      : 'G03';
    const usoInicial = isUsoCompatibleWithRegimen(rawUso, regimenInicial)
      ? rawUso
      : (getCompatibleUsosForRegimen(regimenInicial)[0]?.clave || 'S01');
    const alreadyPaid = printData.estatus === 'PAGADA';
    const metodoInicial = printData.metodo_pago || (alreadyPaid ? 'PUE' : 'PPD');
    const formaInicial =
      metodoInicial === 'PPD'
        ? '99'
        : printData.forma_pago && printData.forma_pago !== '99'
          ? printData.forma_pago
          : '03';

    setTimbradoFormData({
      uso_cfdi: usoInicial,
      regimen_fiscal: regimenInicial,
      forma_pago: formaInicial,
      metodo_pago: metodoInicial,
      exportacion: printData.es_usa ? '04' : '01',
      tipo_cambio:
        printData.es_usa && printData.monto_mxn_estimado && printData.monto_total > 0
          ? (printData.monto_mxn_estimado / printData.monto_total).toFixed(4)
          : '20.00',
      iva_incluido: false,
      enviar_al_cliente: Boolean(cli.email),
      receptor_rfc: (cli.rfc_taxid || '').toUpperCase(),
      receptor_razon_social: cli.razon_social || cli.empresa || cli.nombre || '',
      receptor_cp: cli.codigo_postal || '',
      receptor_email: cli.email || '',
    });

    // Construir conceptos SAT desde los items actuales del editor (o factura guardada)
    const activeEditorItems = items.filter((i) => i.descripcion.trim() || (parseFloat(i.precio_unitario) || 0) > 0);
    if (activeEditorItems.length > 0) {
      setTimbradoItems(
        activeEditorItems.map((it, idx) => {
          const sug = suggestSatKeyForDescription(it.descripcion);
          return {
            id: it.id || null,
            orden: idx,
            descripcion: it.descripcion.trim() || 'Servicio profesional',
            detalle: it.detalle.trim() || null,
            cantidad: Math.max(0.01, parseFloat(it.cantidad) || 1),
            precio_unitario: Math.max(0, parseFloat(it.precio_unitario) || 0),
            clave_prod_serv: it.clave_prod_serv || sug.clave_prod_serv,
            clave_unidad: it.clave_unidad || sug.clave_unidad,
            objeto_imp: it.objeto_imp || sug.objeto_imp,
          };
        })
      );
    } else if (Array.isArray(printData.items) && printData.items.length > 0) {
      setTimbradoItems(
        printData.items.map((it: any, idx: number) => {
          const sug = suggestSatKeyForDescription(it.descripcion);
          return {
            id: it.id || null,
            orden: idx,
            descripcion: it.descripcion || 'Servicio profesional',
            detalle: it.detalle || null,
            cantidad: Number(it.cantidad) || 1,
            precio_unitario: Number(it.precio_unitario) || 0,
            clave_prod_serv: it.clave_prod_serv || it.producto?.clave_prod_serv || sug.clave_prod_serv,
            clave_unidad: it.clave_unidad || it.producto?.clave_unidad || sug.clave_unidad,
            objeto_imp: it.objeto_imp || it.producto?.objeto_imp || sug.objeto_imp,
          };
        })
      );
    } else {
      const desc = printData.descripcion || 'Servicios profesionales';
      const sug = suggestSatKeyForDescription(desc);
      setTimbradoItems([
        {
          id: null,
          orden: 0,
          descripcion: desc,
          detalle: null,
          cantidad: 1,
          precio_unitario: Number(printData.monto_total) || 0,
          clave_prod_serv: sug.clave_prod_serv,
          clave_unidad: sug.clave_unidad,
          objeto_imp: sug.objeto_imp,
        },
      ]);
    }

    setIsTimbradoModalOpen(true);
  };

  // Dropdown States
  const [showClientDropdown, setShowClientDropdown] = useState(false);
  const [searchClient, setSearchClient] = useState('');
  
  const [showCatDropdown, setShowCatDropdown] = useState(false);
  const [searchCat, setSearchCat] = useState('');

  // Notification / Popup States
  const [notification, setNotification] = useState<{show: boolean, message: string, type: 'success'|'error'}>({show: false, message: '', type: 'success'});
  const notifTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [favPromptOpen, setFavPromptOpen] = useState(false);
  const [favTitleInput, setFavTitleInput] = useState('');

  const showNotification = (message: string, type: 'success'|'error' = 'success') => {
    if (notifTimerRef.current) clearTimeout(notifTimerRef.current);
    setNotification({show: true, message, type});
    notifTimerRef.current = setTimeout(() => {
      setNotification({show: false, message: '', type: 'success'});
    }, type === 'error' ? 8000 : 3500);
  };

  const handleSolicitarCFDI = async (id: string) => {
    setIsLoading(true);
    const res = await solicitarFacturacionCFDI(id);
    setIsLoading(false);
    if(res.success) {
      showNotification('Enviada a Facturación CFDI', 'success');
      setIsModalOpen(false);
      setEditingId(null);
    } else {
      showNotification(res.error || 'Error al procesar CFDI', 'error');
    }
  };

  const formatCurrency = (amount: number) => {
    return new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(amount);
  };

  const statusMap: Record<string, { label: string, color: string, icon: any }> = {
    'PENDIENTE': { label: 'Por Cobrar', color: 'bg-orange-100 text-orange-600', icon: Clock },
    'PAGADA_PARCIALMENTE': { label: 'Pago Parcial', color: 'bg-blue-100 text-blue-600', icon: Clock },
    'PAGADA': { label: 'Pagada', color: 'bg-success/20 text-success', icon: CheckCircle },
    'VENCIDA': { label: 'Vencida', color: 'bg-danger/20 text-danger', icon: AlertTriangle },
    'CANCELADA': { label: 'Cancelada', color: 'bg-slate-200 text-slate-600', icon: FileText }
  };

  const totalPorCobrar = facturas.filter(f => !f.requiere_cfdi && (f.estatus === 'PENDIENTE' || f.estatus === 'PAGADA_PARCIALMENTE')).reduce((a, b) => {
    const pendiente = b.monto_total - (b.monto_pagado || 0);
    if (b.es_usa && b.monto_mxn_estimado) {
      // Si es USA y tiene un estimado MXN, usamos el porcentaje pendiente del monto total en MXN
      return a + (b.monto_mxn_estimado * (pendiente / b.monto_total));
    }
    return a + pendiente;
  }, 0);
  
  const totalVencido = facturas.filter(f => !f.requiere_cfdi && (f.estatus === 'PENDIENTE' || f.estatus === 'PAGADA_PARCIALMENTE') && f.fecha_vencimiento && new Date(f.fecha_vencimiento) < new Date(new Date().setHours(0,0,0,0))).reduce((a, b) => {
    const pendiente = b.monto_total - (b.monto_pagado || 0);
    if (b.es_usa && b.monto_mxn_estimado) {
      return a + (b.monto_mxn_estimado * (pendiente / b.monto_total));
    }
    return a + pendiente;
  }, 0);

  const filteredFacturas = useMemo(() => {
    return facturas.filter(f => {
      // Search
      const q = searchTerm.toLowerCase();
      const matchesSearch = !q ||
                            f.folio.toLowerCase().includes(q) || 
                            f.cliente.nombre.toLowerCase().includes(q) ||
                            (f.cliente.empresa && f.cliente.empresa.toLowerCase().includes(q)) ||
                            (f.proyecto?.nombre && f.proyecto.nombre.toLowerCase().includes(q)) ||
                            (f.proyecto?.codigo && f.proyecto.codigo.toLowerCase().includes(q)) ||
                            (f.servicio_cliente?.nombre && f.servicio_cliente.nombre.toLowerCase().includes(q)) ||
                            (f.servicio_cliente?.codigo && f.servicio_cliente.codigo.toLowerCase().includes(q));
      if (!matchesSearch) return false;

      // Tab Filter
      if (activeTab === 'por_cobrar') {
        if (f.requiere_cfdi || f.es_usa || f.es_mx) return false; // En facturación o USA o MX
        if (f.estatus !== 'PENDIENTE' && f.estatus !== 'VENCIDA' && f.estatus !== 'PAGADA_PARCIALMENTE') return false;
      } else if (activeTab === 'facturacion') {
        if (!f.requiere_cfdi || f.es_usa || f.es_mx) return false; // Solo cfdi
      } else if (activeTab === 'usa') {
        if (!f.es_usa) return false; // Solo USA
      } else if (activeTab === 'mx') {
        if (!f.es_mx) return false; // Solo MX
      } else {
        // Historial General: muestra todos los documentos vigentes (pagadas y pendientes) respetando el corte de cliente/periodo/estatus
        if (f.estatus === 'CANCELADA') return false;
        if (f.requiere_cfdi && f.estatus_cfdi === 'CANCELADO') return false;
        if (statementClienteId !== 'ALL' && f.cliente_id !== statementClienteId) return false;
        if (statementPeriod !== 'all') {
          const d = new Date(f.fecha_emision);
          const cutoff = new Date();
          if (statementPeriod === '3m') cutoff.setMonth(cutoff.getMonth() - 3);
          else if (statementPeriod === '6m') cutoff.setMonth(cutoff.getMonth() - 6);
          else if (statementPeriod === '1y') cutoff.setFullYear(cutoff.getFullYear() - 1);
          cutoff.setHours(0, 0, 0, 0);
          if (d < cutoff) return false;
        }
        const isPaidRow = f.estatus === 'PAGADA' || Number(f.monto_total || 0) - Number(f.monto_pagado || 0) <= 0.05;
        if (statementStatus === 'pagadas' && !isPaidRow) return false;
        if (statementStatus === 'pendientes' && isPaidRow) return false;
      }

      // Date Filter
      if (dateFilter !== 'all') {
        const date = new Date(f.fecha_emision);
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
          case '1y': if (diffDays > 365) return false; break;
        }
      }

      return true;
    });
  }, [facturas, searchTerm, activeTab, dateFilter, statementClienteId, statementPeriod, statementStatus]);

  const statementClientesOptions = useMemo(() => {
    const counts = new Map<string, number>();
    for (const f of facturas) {
      if (f.estatus === 'CANCELADA') continue;
      counts.set(f.cliente_id, (counts.get(f.cliente_id) || 0) + 1);
    }
    return clientes
      .filter((c) => counts.has(c.id))
      .map((c) => ({ ...c, count: counts.get(c.id) || 0 }))
      .sort((a, b) => (a.empresa || a.nombre).localeCompare(b.empresa || b.nombre));
  }, [facturas, clientes]);

  const statementSelectedCliente = useMemo(
    () => (statementClienteId === 'ALL' ? null : clientes.find((c) => c.id === statementClienteId) || null),
    [clientes, statementClienteId]
  );

  const statementClienteLabel = statementSelectedCliente
    ? statementSelectedCliente.razon_social || statementSelectedCliente.empresa || statementSelectedCliente.nombre
    : 'Todos los Clientes (Corte General)';

  const statementData = useMemo(
    () => buildStatementData(facturas, statementClienteId, statementPeriod, statementStatus),
    [facturas, statementClienteId, statementPeriod, statementStatus]
  );

  const emptyFormData = {
    cliente_id: '',
    monto_total: '',
    monto_mxn_estimado: '',
    fecha_vencimiento: '',
    descripcion: '',
    notas: '',
    linea_producto_id: '',
    categoria: '',
    detalle_horas: '',
    numero_orden: '',
    mes_servicio: '',
    tipo_servicio: '',
    plataformas: '',
    proyecto_id: '',
    servicio_cliente_id: ''
  };

  const openNewModal = () => {
    setEditingId(null);
    setPrintData(null);
    setFormData(emptyFormData);
    setItems([createEmptyItem()]);
    setShowFavoritos(false);
    setFavSearchTerm('');
    setShowQuickServiceForm(false);
    setQuickServiceName('');
    setIsModalOpen(true);
  };

  const openEditModal = (factura: any) => {
    setEditingId(factura.id);
    setShowQuickServiceForm(false);
    setQuickServiceName('');
    setFormData({
      cliente_id: factura.cliente_id,
      monto_total: factura.monto_total.toString(),
      monto_mxn_estimado: factura.monto_mxn_estimado ? factura.monto_mxn_estimado.toString() : '',
      fecha_vencimiento: factura.fecha_vencimiento ? new Date(factura.fecha_vencimiento).toISOString().split('T')[0] : '',
      descripcion: factura.descripcion || '',
      notas: factura.notas || '',
      linea_producto_id: factura.linea_producto_id || '',
      categoria: factura.categoria || '',
      detalle_horas: factura.detalle_horas || '',
      numero_orden: factura.numero_orden || '',
      mes_servicio: factura.mes_servicio || '',
      tipo_servicio: factura.tipo_servicio || '',
      plataformas: factura.plataformas || '',
      proyecto_id: factura.proyecto_id || '',
      servicio_cliente_id: factura.servicio_cliente_id || ''
    });
    if (Array.isArray(factura.items) && factura.items.length > 0) {
      setItems(
        factura.items.map((it: any, idx: number) => {
          const sug = suggestSatKeyForDescription(it.descripcion);
          return {
            id: it.id,
            localId: it.id || `item-${idx}-${Date.now()}`,
            producto_id: it.producto_id || '',
            linea_producto_id: it.linea_producto_id || it.producto?.linea_producto_id || '',
            descripcion: it.descripcion || '',
            detalle: it.detalle || '',
            cantidad: String(it.cantidad ?? 1),
            precio_unitario: String(it.precio_unitario ?? 0),
            clave_prod_serv: it.clave_prod_serv || it.producto?.clave_prod_serv || sug.clave_prod_serv,
            clave_unidad: it.clave_unidad || it.producto?.clave_unidad || sug.clave_unidad,
            objeto_imp: it.objeto_imp || it.producto?.objeto_imp || sug.objeto_imp,
          };
        })
      );
    } else {
      const matchedProduct = catalogProducts.find(
        (p) => p.nombre === factura.descripcion && (!factura.linea_producto_id || p.lineaId === factura.linea_producto_id)
      );
      const sug = suggestSatKeyForDescription(factura.descripcion);
      setItems([
        {
          localId: `legacy-${factura.id}`,
          producto_id: matchedProduct?.id || '',
          linea_producto_id: factura.linea_producto_id || matchedProduct?.lineaId || '',
          descripcion: factura.descripcion || '',
          detalle: '',
          cantidad: '1',
          precio_unitario: factura.monto_total ? String(factura.monto_total) : '',
          clave_prod_serv: matchedProduct?.clave_prod_serv || sug.clave_prod_serv,
          clave_unidad: matchedProduct?.clave_unidad || sug.clave_unidad,
          objeto_imp: matchedProduct?.objeto_imp || sug.objeto_imp,
        },
      ]);
    }
    setPrintData(factura);
    setShowFavoritos(false);
    setFavSearchTerm('');
    setIsModalOpen(true);
  };

  const handlePrintInvoice = (targetData?: any) => {
    const doc = targetData || printData;
    if (targetData) {
      setPrintData(targetData);
    }
    setPrintMode('invoice');
    
    // Cambiar el título del documento temporalmente para que al guardar PDF use este nombre
    const originalTitle = document.title;
    if (doc?.es_usa) {
      document.title = `${doc.numero_usa || doc.folio}`;
    } else if (doc) {
      document.title = `${doc.folio}`;
    }

    setTimeout(() => {
      window.print();
      setPrintMode('none');
      document.title = originalTitle;
    }, 150);
  };

  const handlePrintTable = () => {
    if (activeTab === 'historial') {
      const safeClient = statementClienteLabel
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/[^a-zA-Z0-9]+/g, '_')
        .replace(/^_+|_+$/g, '')
        .slice(0, 28);
      handlePrintStatement(`Estado_Cuenta_${safeClient || 'General'}_${statementPeriod}_${new Date().toISOString().slice(0, 10)}`);
      return;
    }
    setPrintMode('table');
    setTimeout(() => {
      window.print();
      setPrintMode('none');
    }, 100);
  };

  const handlePrintStatement = (docTitle: string) => {
    const originalTitle = document.title;
    document.title = docTitle;
    setPrintMode('statement');
    setTimeout(() => {
      window.print();
      setPrintMode('none');
      document.title = originalTitle;
    }, 180);
  };

  const handleExportCSV = () => {
    if (activeTab === 'historial') {
      exportStatementToExcel({
        clienteLabel: statementClienteLabel,
        clienteRfc: statementSelectedCliente?.rfc_taxid,
        period: statementPeriod,
        statusFilter: statementStatus,
        data: statementData,
      });
      return;
    }
    const rows = filteredFacturas.map((f) => {
      const pagado = f.estatus === 'PAGADA' ? Math.max(Number(f.monto_pagado || 0), Number(f.monto_total || 0)) : Number(f.monto_pagado || 0);
      const saldo = f.estatus === 'PAGADA' ? 0 : Math.max(0, Number((f.monto_total - pagado).toFixed(2)));
      return {
        Folio: f.folio,
        Cliente: f.cliente.nombre,
        Empresa: f.cliente.empresa || '',
        Concepto: f.descripcion || '',
        Proyecto_o_Servicio: f.servicio_cliente
          ? `Servicio: ${f.servicio_cliente.codigo ? `${f.servicio_cliente.codigo} - ` : ''}${f.servicio_cliente.nombre}`
          : f.proyecto
            ? `Proyecto: ${f.proyecto.codigo ? `${f.proyecto.codigo} - ` : ''}${f.proyecto.nombre}`
            : '',
        Moneda: f.es_usa ? 'USD' : 'MXN',
        Monto_Total: Number(f.monto_total || 0),
        Pagado: pagado,
        Saldo_Pendiente: saldo,
        Estatus: f.estatus,
        Emision: new Date(f.fecha_emision).toLocaleDateString('es-MX'),
        Vencimiento: f.fecha_vencimiento ? new Date(f.fecha_vencimiento).toLocaleDateString('es-MX') : '',
      };
    });
    const wb = XLSX.utils.book_new();
    const ws = XLSX.utils.json_to_sheet(rows);
    ws['!cols'] = [
      { wch: 16 }, { wch: 24 }, { wch: 24 }, { wch: 36 }, { wch: 8 },
      { wch: 14 }, { wch: 14 }, { wch: 16 }, { wch: 14 }, { wch: 13 }, { wch: 13 },
    ];
    XLSX.utils.book_append_sheet(wb, ws, 'Facturación');
    XLSX.writeFile(wb, `Facturacion_${activeTab}_${new Date().toISOString().slice(0, 10)}.xlsx`);
  };

  const handleSaveFavorito = async () => {
    const effectiveTotal = itemsTotal > 0 ? itemsTotal : parseFloat(formData.monto_total || '0');
    const effectiveDesc = items.find((i) => i.descripcion.trim())?.descripcion.trim() || formData.descripcion.trim();
    if (!effectiveTotal || !formData.cliente_id || !effectiveDesc) {
      showNotification("Para guardar un favorito necesitas ingresar el Cliente, al menos un concepto y el Monto.", 'error');
      return;
    }
    setFavTitleInput('');
    setFavPromptOpen(true);
  };

  const confirmSaveFavorito = async () => {
    if (!favTitleInput.trim()) return;
    setFavPromptOpen(false);
    
    const effectiveTotal = itemsTotal > 0 ? itemsTotal : parseFloat(formData.monto_total || '0');
    const effectiveDesc = items
      .filter((i) => i.descripcion.trim())
      .map((i) => (parseFloat(i.cantidad) > 1 ? `${i.cantidad}x ${i.descripcion.trim()}` : i.descripcion.trim()))
      .join(' + ') || formData.descripcion.trim();

    setIsLoading(true);
    const res = await saveFavoritoCXC({
      titulo: favTitleInput,
      monto: effectiveTotal,
      descripcion: effectiveDesc,
      cliente_id: formData.cliente_id
    });
    setIsLoading(false);
    if (res.success) {
      showNotification("¡Favorito guardado correctamente!", 'success');
    } else {
      showNotification(res.error || 'Error al guardar favorito', 'error');
    }
  };

  const handleEliminarFactura = async (id: string, e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    if (!confirm('¿Estás seguro de que deseas eliminar este documento? Esta acción no se puede deshacer.')) return;
    
    setIsLoading(true);
    const res = await eliminarFactura(id);
    setIsLoading(false);
    
    if (res.success) {
      showNotification('Documento eliminado con éxito', 'success');
      if (editingId === id) {
        setIsModalOpen(false);
        setEditingId(null);
      }
    } else {
      showNotification(res.error || 'Error al eliminar', 'error');
    }
  };

  return (
    <div className={`space-y-6 print:space-y-0 ${printMode === 'invoice' ? 'print-invoice-mode' : printMode === 'table' ? 'print-table-mode' : printMode === 'statement' ? 'print-statement-mode' : ''}`}>
      {/* Global Toast Notification (siempre visible por encima de todos los modales CFDI/REP) */}
      {notification.show && (
        <div
          role="alert"
          className={`fixed top-5 left-1/2 -translate-x-1/2 z-[100] max-w-xl w-[calc(100%-2rem)] px-4 py-3 rounded-xl shadow-2xl border text-sm font-semibold flex items-start gap-2.5 animate-in slide-in-from-top-2 print:hidden ${
            notification.type === 'success'
              ? 'bg-emerald-600 border-emerald-500 text-white'
              : 'bg-red-600 border-red-500 text-white'
          }`}
        >
          {notification.type === 'success' ? (
            <CheckCircle2 className="w-5 h-5 shrink-0 mt-0.5" />
          ) : (
            <AlertCircle className="w-5 h-5 shrink-0 mt-0.5" />
          )}
          <span className="flex-1 leading-snug">{notification.message}</span>
          <button
            type="button"
            onClick={() => setNotification({ show: false, message: '', type: 'success' })}
            className="p-0.5 rounded hover:bg-white/20 transition-colors shrink-0 cursor-pointer"
            aria-label="Cerrar notificación"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}
      <style dangerouslySetInnerHTML={{__html: `
        @media print {
          .print-invoice-mode .print-table-wrapper { display: none !important; }
          .print-invoice-mode .print-cards { display: none !important; }
          .print-invoice-mode .print-statement-wrapper { display: none !important; }
          
          .print-table-mode .print-invoice-wrapper { display: none !important; }
          .print-table-mode .print-statement-wrapper { display: none !important; }
          .print-table-mode .print-cards { display: none !important; }
          .print-table-mode .print-header { display: none !important; }

          .print-statement-mode .print-table-wrapper { display: none !important; }
          .print-statement-mode .print-invoice-wrapper { display: none !important; }
          .print-statement-mode .print-cards { display: none !important; }
          .print-statement-mode .print-header { display: none !important; }
          .print-statement-mode .print-statement-wrapper {
            display: block !important;
            margin: 0 !important;
            padding: 0 !important;
          }
          
          @page { size: letter portrait; margin: 10mm; }
          html, body {
            margin: 0 !important;
            padding: 0 !important;
            height: auto !important;
            min-height: 0 !important;
            background: #ffffff !important;
          }
          .print-invoice-mode .print-invoice-wrapper {
            margin: 0 !important;
            padding: 0 !important;
          }
          * { -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; color-adjust: exact !important; }
        }
      `}} />

      <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4 print-header print:hidden">
        <div>
          <h1 className="text-3xl font-bold text-primary tracking-tight">Facturación</h1>
          <p className="text-text-muted mt-1">Control de prefacturas y pagos de clientes.</p>
        </div>
        <div className="flex gap-2 print:hidden">
          {activeTab === 'usa' && (
            <button 
              onClick={openNewModal}
              className="bg-emerald-600 hover:bg-emerald-700 text-white px-4 py-2 rounded-xl flex items-center gap-2 font-semibold transition-colors shadow-lg shadow-emerald-600/20"
            >
              <Globe className="w-5 h-5" /> Nueva Factura USA
            </button>
          )}
          {activeTab === 'mx' && (
            <button 
              onClick={openNewModal}
              className="bg-blue-600 hover:bg-blue-700 text-white px-4 py-2 rounded-xl flex items-center gap-2 font-semibold transition-colors shadow-lg shadow-blue-600/20"
            >
              <FileText className="w-5 h-5" /> Nueva Solicitud MX
            </button>
          )}
          <button 
            onClick={openNewModal}
            className="bg-primary hover:bg-primary-light text-white px-4 py-2 rounded-xl flex items-center gap-2 font-semibold transition-colors shadow-lg shadow-primary/20"
          >
            <Plus className="w-5 h-5" />
            Nueva Prefactura
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-6 print-cards">
        <div className="bg-gradient-to-br from-orange-500 to-amber-600 rounded-3xl p-6 text-white shadow-lg relative overflow-hidden group">
          <div className="relative z-10">
            <div className="p-2 bg-white/20 w-fit rounded-xl backdrop-blur-sm mb-4">
              <Clock className="w-6 h-6 text-white" />
            </div>
            <p className="text-orange-100 font-medium text-sm">Total Prefacturas</p>
            <h3 className="text-4xl font-bold mt-1 tracking-tight">{formatCurrency(totalPorCobrar)}</h3>
            <p className="text-xs font-medium text-orange-100 mt-2">Dinero pendiente de recaudo</p>
          </div>
          <div className="absolute -bottom-10 -right-10 w-40 h-40 bg-white/10 rounded-full blur-2xl group-hover:scale-150 transition-transform duration-700"></div>
        </div>

        <div className="bg-surface rounded-3xl p-6 border border-slate-100 card-shadow">
          <div className="p-2 bg-red-50 text-red-500 w-fit rounded-xl mb-4">
            <AlertTriangle className="w-6 h-6" />
          </div>
          <p className="text-slate-500 font-medium text-sm">Total Vencido</p>
          <h3 className="text-3xl font-bold text-danger mt-1 tracking-tight">{formatCurrency(totalVencido)}</h3>
          <p className="text-xs font-medium text-slate-400 mt-2">Requiere seguimiento inmediato con el cliente</p>
        </div>
      </div>

      <div className="bg-surface rounded-3xl border border-slate-100 card-shadow overflow-hidden print-table-wrapper">
        {/* Fila 1: Pestañas de navegación a ancho completo (sin recortes ni botones encimados) */}
        <div className="border-b border-slate-100 bg-slate-50/60 print:hidden">
          <div className="flex px-4 sm:px-6 pt-2 gap-1 sm:gap-2 overflow-x-auto hide-scrollbar">
            <button
              onClick={() => setActiveTab('por_cobrar')}
              className={`px-4 sm:px-5 py-3 text-sm font-bold border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                activeTab === 'por_cobrar' ? 'border-primary text-primary' : 'border-transparent text-slate-500 hover:text-slate-700 hover:border-slate-300'
              }`}
            >
              Prefacturas
            </button>
            <button
              onClick={() => setActiveTab('facturacion')}
              className={`px-4 sm:px-5 py-3 text-sm font-bold border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                activeTab === 'facturacion' ? 'border-indigo-600 text-indigo-600' : 'border-transparent text-slate-500 hover:text-slate-700 hover:border-slate-300'
              }`}
            >
              Facturación (CFDI 4.0)
            </button>
            <button
              onClick={() => setActiveTab('usa')}
              className={`px-4 sm:px-5 py-3 text-sm font-bold border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                activeTab === 'usa' ? 'border-emerald-600 text-emerald-600' : 'border-transparent text-slate-500 hover:text-slate-700 hover:border-slate-300'
              }`}
            >
              Facturas USA
            </button>
            <button
              onClick={() => setActiveTab('mx')}
              className={`px-4 sm:px-5 py-3 text-sm font-bold border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                activeTab === 'mx' ? 'border-blue-600 text-blue-600' : 'border-transparent text-slate-500 hover:text-slate-700 hover:border-slate-300'
              }`}
            >
              Facturas MX
            </button>
            <button
              onClick={() => setActiveTab('historial')}
              className={`px-4 sm:px-5 py-3 text-sm font-bold border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                activeTab === 'historial' ? 'border-[#00015c] text-[#00015c]' : 'border-transparent text-slate-500 hover:text-slate-700 hover:border-slate-300'
              }`}
            >
              Historial General & Cortes
            </button>
          </div>
        </div>

        {/* Fila 2: Buscador + Filtro de fecha a la izquierda | Botones de acción en una sola línea a la derecha */}
        <div className="p-4 border-b border-slate-100 flex flex-wrap gap-3 items-center justify-between print:hidden">
          <div className="flex flex-wrap items-center gap-2.5 flex-1 min-w-[260px]">
            <div className="relative flex-1 min-w-[200px] max-w-sm">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input 
                type="text" 
                placeholder="Buscar por folio o cliente..." 
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                className="w-full h-9 pl-9 pr-3 bg-white border border-slate-200 rounded-lg text-sm focus:ring-2 focus:ring-primary focus:border-primary outline-none transition-all"
              />
            </div>

            {activeTab !== 'historial' && (
              <div className="relative shrink-0">
                <button 
                  onClick={() => setIsFilterMenuOpen(!isFilterMenuOpen)}
                  className={`h-9 flex items-center gap-2 px-3.5 bg-white border rounded-lg text-xs font-semibold transition-colors shadow-sm whitespace-nowrap cursor-pointer ${dateFilter !== 'all' ? 'border-primary text-primary bg-primary/5' : 'border-slate-200 text-slate-600 hover:bg-slate-50'}`}
                >
                  <Filter className="w-3.5 h-3.5" />
                  Filtro de Fecha
                </button>
                
                {isFilterMenuOpen && (
                  <>
                    <div className="fixed inset-0 z-40" onClick={() => setIsFilterMenuOpen(false)}></div>
                    <div className="absolute left-0 mt-2 w-48 bg-white border border-slate-100 rounded-xl shadow-xl z-50 overflow-hidden animate-in fade-in zoom-in-95">
                      <div className="py-1">
                        {[
                          { id: 'all', label: 'Todo el tiempo' },
                          { id: '7d', label: 'Últimos 7 días' },
                          { id: '15d', label: 'Últimos 15 días' },
                          { id: 'this_month', label: 'Este mes' },
                          { id: 'last_month', label: 'Mes pasado' },
                          { id: '3m', label: 'Últimos 3 meses' },
                          { id: '6m', label: 'Últimos 6 meses' },
                          { id: '1y', label: 'Último año' },
                        ].map(opt => (
                          <button
                            key={opt.id}
                            onClick={() => { setDateFilter(opt.id); setIsFilterMenuOpen(false); }}
                            className={`w-full text-left px-4 py-2 text-xs transition-colors ${dateFilter === opt.id ? 'bg-primary/10 text-primary font-bold' : 'text-slate-600 hover:bg-slate-50'}`}
                          >
                            {opt.label}
                          </button>
                        ))}
                      </div>
                    </div>
                  </>
                )}
              </div>
            )}
          </div>

          <div className="flex items-center gap-2 shrink-0 flex-nowrap overflow-x-auto hide-scrollbar">
            <button
              type="button"
              onClick={() => setIsStatementModalOpen(true)}
              className="h-9 px-3 rounded-lg bg-[#00015c] hover:bg-[#0070c0] text-white text-xs font-bold transition-colors shadow-sm inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
              title="Generar Estado de Cuenta / Corte de facturas pagadas y pendientes por cliente"
            >
              <Eye className="w-3.5 h-3.5 text-[#58b7ff]" />
              Estado de Cuenta
            </button>
            <button
              type="button"
              disabled={isRunningRecurrencia}
              onClick={async () => {
                setIsRunningRecurrencia(true);
                const res: any = await ejecutarFacturasRecurrentesAction();
                setIsRunningRecurrencia(false);
                if (res.success) {
                  showNotification(res.message || 'Recurrencias revisadas.', 'success');
                } else {
                  showNotification(res.error || 'Error al revisar recurrentes', 'error');
                }
              }}
              className="h-9 text-[#00015c] hover:bg-blue-100/70 bg-blue-50/80 border border-blue-200 px-3 rounded-lg text-xs font-bold transition-colors shadow-sm inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-60"
              title="Revisar y autogenerar las facturas recurrentes que correspondan hoy"
            >
              {isRunningRecurrencia ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Repeat className="w-3.5 h-3.5 text-[#0070c0]" />}
              Recurrentes ({activeRecurringCount})
            </button>
            <button
              type="button"
              onClick={handleExportCSV}
              className="h-9 text-slate-700 hover:text-emerald-700 hover:border-emerald-300 bg-white border border-slate-200 px-3 rounded-lg text-xs font-semibold transition-colors shadow-sm inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-600" /> Excel
            </button>
            <button
              type="button"
              onClick={handlePrintTable}
              className="h-9 text-slate-700 hover:text-rose-700 hover:border-rose-300 bg-white border border-slate-200 px-3 rounded-lg text-xs font-semibold transition-colors shadow-sm inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Printer className="w-3.5 h-3.5 text-rose-600" /> PDF
            </button>
          </div>
        </div>

        {/* Panel de Corte / Estado de Cuenta integrado en Historial General */}
        {activeTab === 'historial' && (
          <div className="p-4 sm:p-5 bg-gradient-to-r from-[#00015c]/[0.03] via-slate-50 to-[#0070c0]/[0.05] border-b border-slate-200 space-y-4 print:hidden">
            <div className="flex flex-wrap items-end justify-between gap-3">
              {/* Selector de Cliente */}
              <div className="flex-1 min-w-[220px] max-w-sm">
                <label className="block text-[10px] font-extrabold uppercase tracking-wider text-[#00015c] mb-1">
                  <span className="inline-flex items-center gap-1">
                    <Building2 className="w-3 h-3 text-[#0070c0]" /> Corte por Cliente
                  </span>
                </label>
                <select
                  value={statementClienteId}
                  onChange={(e) => setStatementClienteId(e.target.value)}
                  className="w-full h-9 px-3 rounded-xl border border-slate-200 bg-white text-xs font-bold text-slate-800 shadow-sm outline-none focus:border-[#0070c0]"
                >
                  <option value="ALL">
                    Todos los clientes ({facturas.filter((f) => f.estatus !== 'CANCELADA').length} facturas)
                  </option>
                  {statementClientesOptions.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.empresa ? `${c.nombre} — ${c.empresa}` : c.nombre} ({c.count})
                    </option>
                  ))}
                </select>
              </div>

              {/* Periodo 3m / 6m / 1 año / Todo */}
              <div>
                <label className="block text-[10px] font-extrabold uppercase tracking-wider text-slate-500 mb-1">
                  Periodo de Corte
                </label>
                <div className="inline-flex bg-white p-0.5 rounded-xl border border-slate-200 shadow-sm">
                  {(
                    [
                      { id: '3m', label: '3 meses' },
                      { id: '6m', label: '6 meses' },
                      { id: '1y', label: '1 año' },
                      { id: 'all', label: 'Todo' },
                    ] as const
                  ).map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => setStatementPeriod(p.id)}
                      className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer whitespace-nowrap ${
                        statementPeriod === p.id
                          ? 'bg-[#00015c] text-white shadow-sm'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      {p.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Filtro de Estatus */}
              <div>
                <label className="block text-[10px] font-extrabold uppercase tracking-wider text-slate-500 mb-1">
                  Estatus
                </label>
                <div className="inline-flex bg-white p-0.5 rounded-xl border border-slate-200 shadow-sm">
                  {(
                    [
                      { id: 'all', label: 'Todo' },
                      { id: 'pendientes', label: 'Pendientes' },
                      { id: 'pagadas', label: 'Pagadas' },
                    ] as const
                  ).map((s) => (
                    <button
                      key={s.id}
                      type="button"
                      onClick={() => setStatementStatus(s.id)}
                      className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer whitespace-nowrap ${
                        statementStatus === s.id
                          ? 'bg-[#0070c0] text-white shadow-sm'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      {s.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Acciones directas de Vista Previa y Descarga */}
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => setIsStatementModalOpen(true)}
                  className="h-9 px-3.5 rounded-xl bg-gradient-to-r from-[#00015c] to-[#0070c0] hover:opacity-95 text-white text-xs font-bold shadow-md inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                >
                  <Eye className="w-3.5 h-3.5 text-[#58b7ff]" />
                  Vista Previa del Corte
                </button>
              </div>
            </div>

            {/* KPIs rápidos del corte seleccionado */}
            {statementData.totalsByCurrency.length > 0 && (
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                {(() => {
                  const t = statementData.primaryTotals;
                  const multiNote = statementData.totalsByCurrency.length > 1 ? ' (MXN · ver USD en vista previa)' : '';
                  return (
                    <>
                      <div className="bg-white rounded-xl border border-slate-200 px-3.5 py-2.5">
                        <div className="text-[10px] font-bold uppercase text-slate-400">Facturado ({t.moneda}){multiNote}</div>
                        <div className="text-base font-black text-[#00015c] font-mono mt-0.5">
                          ${t.facturado.toLocaleString('en-US', { minimumFractionDigits: 2 })}
                        </div>
                        <div className="text-[11px] text-slate-500">{t.count} facturas en corte</div>
                      </div>
                      <div className="bg-emerald-50/70 rounded-xl border border-emerald-200 px-3.5 py-2.5">
                        <div className="text-[10px] font-bold uppercase text-emerald-700">Pagado</div>
                        <div className="text-base font-black text-emerald-700 font-mono mt-0.5">
                          ${t.pagado.toLocaleString('en-US', { minimumFractionDigits: 2 })}
                        </div>
                        <div className="text-[11px] text-emerald-700/80">{t.pagadasCount} liquidadas ({t.porcentajeCobrado}%)</div>
                      </div>
                      <div className="bg-amber-50/80 rounded-xl border border-amber-200 px-3.5 py-2.5">
                        <div className="text-[10px] font-bold uppercase text-amber-800">Saldo Pendiente</div>
                        <div className="text-base font-black text-amber-800 font-mono mt-0.5">
                          ${t.pendiente.toLocaleString('en-US', { minimumFractionDigits: 2 })}
                        </div>
                        <div className="text-[11px] text-amber-800/80">{t.pendientesCount} por cobrar</div>
                      </div>
                      <div className={`rounded-xl border px-3.5 py-2.5 ${t.vencido > 0 ? 'bg-rose-50/80 border-rose-200' : 'bg-white border-slate-200'}`}>
                        <div className={`text-[10px] font-bold uppercase ${t.vencido > 0 ? 'text-rose-700' : 'text-slate-400'}`}>Vencido</div>
                        <div className={`text-base font-black font-mono mt-0.5 ${t.vencido > 0 ? 'text-rose-700' : 'text-emerald-700'}`}>
                          {t.vencido > 0 ? `$${t.vencido.toLocaleString('en-US', { minimumFractionDigits: 2 })}` : 'Al corriente'}
                        </div>
                        <div className={`text-[11px] ${t.vencido > 0 ? 'text-rose-700/80' : 'text-slate-500'}`}>
                          {t.vencidasCount > 0 ? `${t.vencidasCount} vencida(s)` : 'Sin atrasos'}
                        </div>
                      </div>
                    </>
                  );
                })()}
              </div>
            )}
          </div>
        )}

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-slate-50 text-slate-500 text-sm border-b border-slate-100">
                <th className="px-6 py-4 font-semibold">Folio</th>
                <th className="px-6 py-4 font-semibold">Cliente</th>
                <th className="px-6 py-4 font-semibold">Categoría</th>
                <th className="px-6 py-4 font-semibold">Monto</th>
                <th className="px-6 py-4 font-semibold">Estatus</th>
                <th className="px-6 py-4 font-semibold">Emisión</th>
                <th className="px-6 py-4 font-semibold">Vencimiento</th>
                <th className="px-6 py-4 font-semibold text-right">Acciones</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-sm">
              {filteredFacturas.length > 0 ? (
                filteredFacturas.map((f) => {
                  const isVencida = (f.estatus === 'PENDIENTE' || f.estatus === 'PAGADA_PARCIALMENTE') && f.fecha_vencimiento && new Date(f.fecha_vencimiento) < new Date(new Date().setHours(0,0,0,0));
                  const currentStatus = isVencida ? 'VENCIDA' : f.estatus;
                  const StatusIcon = statusMap[currentStatus]?.icon || FileText;
                  
                  return (
                    <tr 
                      key={f.id} 
                      onClick={() => openEditModal(f)}
                      className={`transition-colors group cursor-pointer ${isVencida ? 'bg-red-50/40 hover:bg-red-50/80 border-b border-red-100' : 'hover:bg-slate-50/50'}`}
                    >
                      <td className={`px-6 py-4 font-mono font-medium ${isVencida ? 'text-red-600' : 'text-primary'}`}>
                        <div>{f.folio}</div>
                        {f.es_recurrente && f.recurrencia_activa && (
                          <span className="mt-1 inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-indigo-50 text-indigo-700 border border-indigo-200 text-[10px] font-sans font-bold">
                            <Repeat className="w-2.5 h-2.5" />
                            Día {f.recurrencia_dia_mes || 15} · {f.recurrencia_frecuencia || 'MENSUAL'}
                            {f.recurrencia_total_ciclos ? ` (${f.recurrencia_ciclos_generados || 0}/${f.recurrencia_total_ciclos})` : ' · ∞'}
                          </span>
                        )}
                        {f.requiere_cfdi && f.estatus_cfdi === 'CANCELADO' && (
                          <span className="mt-1 inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-rose-100 text-rose-800 border border-rose-200 text-[10px] font-sans font-bold">
                            <Ban className="w-2.5 h-2.5" /> Cancelada SAT
                          </span>
                        )}
                        {f.requiere_cfdi && f.estatus_cfdi === 'FACTURADO' && (f.cancelacion_estatus === 'pending' || f.cancelacion_estatus === 'verifying') && (
                          <span className="mt-1 inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-100 text-amber-900 border border-amber-300 text-[10px] font-sans font-bold">
                            <Clock className="w-2.5 h-2.5" /> Cancelación pendiente SAT
                          </span>
                        )}
                        {f.metodo_pago === 'PPD' && f.uuid_sat && f.estatus_cfdi !== 'CANCELADO' && (() => {
                          const pagos = Array.isArray(f.pagos_parciales) ? f.pagos_parciales : [];
                          const pendingReps = pagos.filter((p: any) => !p.uuid_complemento || p.complemento_cancelado).length;
                          const stampedReps = pagos.filter((p: any) => Boolean(p.uuid_complemento) && !p.complemento_cancelado).length;
                          if (pendingReps > 0) {
                            return (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setExpedienteFacturaId(f.id);
                                }}
                                className="mt-1 inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-300 text-[10px] font-sans font-bold cursor-pointer"
                              >
                                <Receipt className="w-2.5 h-2.5" />
                                {pendingReps} REP pendiente{pendingReps > 1 ? 's' : ''}
                              </button>
                            );
                          }
                          if (stampedReps > 0) {
                            return (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setExpedienteFacturaId(f.id);
                                }}
                                className="mt-1 inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border border-emerald-200 text-[10px] font-sans font-bold cursor-pointer"
                              >
                                <CheckCircle2 className="w-2.5 h-2.5" />
                                {stampedReps} REP{stampedReps > 1 ? 's' : ''} timbrado{stampedReps > 1 ? 's' : ''}
                              </button>
                            );
                          }
                          return (
                            <span className="mt-1 inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-indigo-50 text-indigo-700 border border-indigo-200 text-[10px] font-sans font-bold">
                              PPD · Esperando abono
                            </span>
                          );
                        })()}
                      </td>
                      <td className="px-6 py-4">
                        <p className={`font-bold ${isVencida ? 'text-red-900' : 'text-text-main'}`}>{f.cliente.nombre}</p>
                        {f.cliente.empresa && <p className={`text-xs mt-0.5 ${isVencida ? 'text-red-700' : 'text-text-muted'}`}>{f.cliente.empresa}</p>}
                        {f.descripcion && (
                          <div className="flex items-center gap-1.5 mt-0.5 flex-wrap">
                            <p className={`text-xs truncate max-w-[220px] ${isVencida ? 'text-red-700' : 'text-text-muted'}`}>{f.descripcion}</p>
                            {Array.isArray(f.items) && f.items.length > 1 && (
                              <span className="px-1.5 py-0.5 text-[10px] font-bold rounded-full bg-indigo-50 text-indigo-700 border border-indigo-200">
                                {f.items.length} ítems
                              </span>
                            )}
                          </div>
                        )}
                        {f.notas && (
                          <p className="text-[11px] text-slate-400 italic truncate max-w-[240px] mt-0.5">
                            Nota: {f.notas}
                          </p>
                        )}
                        {(f.cotizacion || f.proyecto || f.servicio_cliente) && (
                          <div className="flex flex-wrap items-center gap-1.5 mt-1">
                            {f.cotizacion && (
                              <a
                                href={`/crm/cotizaciones/${f.cotizacion.id}`}
                                onClick={(e) => e.stopPropagation()}
                                className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-blue-50 text-[#1e3a8a] border border-blue-200 text-[10px] font-mono font-bold hover:bg-blue-100"
                                title="Ver cotización de origen"
                              >
                                <FileText className="w-2.5 h-2.5" />
                                {f.cotizacion.folio}
                              </a>
                            )}
                            {f.proyecto && (
                              <a
                                href={`/proyectos/${f.proyecto.id}`}
                                onClick={(e) => e.stopPropagation()}
                                className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-indigo-50 text-indigo-700 border border-indigo-200 text-[10px] font-mono font-bold hover:bg-indigo-100"
                                title={`Proyecto: ${f.proyecto.nombre}`}
                              >
                                <FolderKanban className="w-2.5 h-2.5" />
                                {f.proyecto.codigo || f.proyecto.nombre}
                              </a>
                            )}
                            {f.servicio_cliente && (
                              <a
                                href="/servicios"
                                onClick={(e) => e.stopPropagation()}
                                className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-teal-50 text-teal-800 border border-teal-200 text-[10px] font-bold hover:bg-teal-100 max-w-[200px] truncate"
                                title={`Servicio: ${f.servicio_cliente.codigo ? `${f.servicio_cliente.codigo} — ` : ''}${f.servicio_cliente.nombre}`}
                              >
                                <Wrench className="w-2.5 h-2.5 shrink-0" />
                                <span className="truncate">
                                  {f.servicio_cliente.codigo ? `${f.servicio_cliente.codigo} · ` : ''}{f.servicio_cliente.nombre}
                                </span>
                              </a>
                            )}
                          </div>
                        )}
                      </td>
                      <td className="px-6 py-4 text-slate-600 font-medium">
                        {f.categoria || '-'}
                      </td>
                      <td className={`px-6 py-4 font-bold ${isVencida ? 'text-red-700' : 'text-text-main'}`}>
                        {formatCurrency(f.monto_total)}
                        {(f.monto_pagado || 0) > 0 && <p className="text-xs font-medium text-emerald-600 mt-0.5">Pagado: {formatCurrency(f.monto_pagado)}</p>}
                      </td>
                      <td className="px-6 py-4">
                        <span className={`px-2.5 py-1 rounded-full text-xs font-semibold flex items-center gap-1.5 w-fit ${statusMap[currentStatus]?.color}`}>
                          <StatusIcon className="w-3.5 h-3.5" />
                          {statusMap[currentStatus]?.label}
                        </span>
                      </td>
                      <td className="px-6 py-4 text-text-muted">
                        {new Date(f.fecha_emision).toLocaleDateString()}
                      </td>
                      <td className={`px-6 py-4 font-medium ${isVencida ? 'text-red-600' : 'text-text-muted'}`}>
                        {f.fecha_vencimiento ? new Date(f.fecha_vencimiento).toLocaleDateString() : '-'}
                      </td>
                      <td className="px-6 py-4 text-right">
                        <div className="flex justify-end items-center gap-1.5">
                          {f.requiere_cfdi && (f.estatus_cfdi === 'FACTURADO' || f.estatus_cfdi === 'CANCELADO') && (() => {
                            const stampedRepsCount = (Array.isArray(f.pagos_parciales) ? f.pagos_parciales : []).filter(
                              (p: any) => Boolean(p.uuid_complemento)
                            ).length;
                            const totalDocs = 1 + stampedRepsCount + (f.estatus_cfdi === 'CANCELADO' ? 1 : 0);
                            return (
                              <>
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setExpedienteFacturaId(f.id);
                                  }}
                                  className="px-2.5 py-1 rounded-lg bg-[#00015c]/8 hover:bg-[#00015c] text-[#00015c] hover:text-white border border-[#00015c]/20 text-[11px] font-bold flex items-center gap-1 transition-colors whitespace-nowrap cursor-pointer"
                                  title="Abrir Expediente Fiscal (Factura, Complementos REP 2.0, ZIP y Cancelación SAT)"
                                >
                                  <FolderArchive className="w-3 h-3" />
                                  Expediente{totalDocs > 1 ? ` (${totalDocs})` : ''}
                                </button>
                                <a
                                  href={`/api/fiscal/descargar?facturaId=${f.id}&tipo=pdf`}
                                  download
                                  onClick={(e) => e.stopPropagation()}
                                  className="px-2 py-1 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 text-[11px] font-bold flex items-center gap-1 transition-colors"
                                  title="Descargar PDF CFDI 4.0"
                                >
                                  <Download className="w-3 h-3" /> PDF
                                </a>
                                <a
                                  href={`/api/fiscal/descargar?facturaId=${f.id}&tipo=xml`}
                                  download
                                  onClick={(e) => e.stopPropagation()}
                                  className="px-2 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 border border-slate-200 text-[11px] font-bold flex items-center gap-1 transition-colors"
                                  title="Descargar XML CFDI 4.0"
                                >
                                  <Download className="w-3 h-3" /> XML
                                </a>
                              </>
                            );
                          })()}
                          <button
                            onClick={(e) => openRecurrenciaModal(f, e)}
                            className={`p-1.5 rounded-lg transition-colors cursor-pointer ${
                              f.es_recurrente && f.recurrencia_activa
                                ? 'text-indigo-600 bg-indigo-50 hover:bg-indigo-100'
                                : 'text-slate-400 hover:text-indigo-600 hover:bg-indigo-50'
                            }`}
                            title={f.recurrencia_activa ? 'Editar o desactivar recurrencia automática' : 'Configurar como factura recurrente'}
                          >
                            <Repeat className="w-4 h-4" />
                          </button>
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              handlePrintInvoice(f);
                            }}
                            className="p-1.5 text-slate-400 hover:text-primary hover:bg-primary/10 rounded-lg transition-colors"
                            title="Imprimir PDF"
                          >
                            <Printer className="w-4 h-4" />
                          </button>
                          {!(f.uuid_sat || f.facturapi_id || f.estatus_cfdi === 'FACTURADO' || f.estatus_cfdi === 'CANCELADO') && (
                            <button
                              onClick={(e) => handleEliminarFactura(f.id, e)}
                              className="p-1.5 text-slate-400 hover:text-danger hover:bg-danger/10 rounded-lg transition-colors"
                              title="Eliminar"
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
                  <td colSpan={7} className="px-6 py-12 text-center text-slate-500">
                    <FileText className="w-12 h-12 mx-auto text-slate-300 mb-3" />
                    <p className="text-lg font-medium text-text-main">No hay registros</p>
                    <p className="text-sm">No se encontraron facturas en esta vista.</p>
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {isModalOpen && (
        <div className="fixed inset-0 bg-slate-900/40 backdrop-blur-sm z-50 flex items-center justify-center p-4 animate-in fade-in print:hidden">
          <div className={`bg-white rounded-2xl shadow-2xl w-full ${!editingId || showFavoritos ? 'max-w-5xl' : 'max-w-3xl'} p-0 animate-in zoom-in-95 duration-200 overflow-visible flex relative`}>
            
            {/* Inline Prompt for Favorito */}
            {favPromptOpen && (
              <div className="absolute inset-0 bg-white/90 backdrop-blur-sm flex flex-col items-center justify-center p-6 z-40 text-center rounded-2xl animate-in fade-in">
                <div className="bg-white border border-slate-200 p-6 rounded-2xl shadow-xl max-w-sm w-full">
                  <Star className="w-10 h-10 text-amber-500 fill-amber-500 mx-auto mb-3" />
                  <h3 className="text-lg font-bold text-slate-800 mb-2">Guardar como Favorito</h3>
                  <p className="text-sm text-slate-500 mb-4">Dale un título a este cobro frecuente (Ej: Iguala de Marketing X):</p>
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
              <div className="w-64 bg-slate-50 border-r border-slate-100 rounded-l-2xl flex-col h-[85vh] max-h-[760px] overflow-hidden hidden md:flex">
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
                  {favoritos.filter(f => f.titulo.toLowerCase().includes(favSearchTerm.toLowerCase()) || f.cliente?.nombre?.toLowerCase().includes(favSearchTerm.toLowerCase())).length === 0 ? (
                    <div className="text-center p-4 text-sm text-slate-400">No se encontraron favoritos.</div>
                  ) : (
                    favoritos.filter(f => f.titulo.toLowerCase().includes(favSearchTerm.toLowerCase()) || f.cliente?.nombre?.toLowerCase().includes(favSearchTerm.toLowerCase())).map(fav => (
                      <div key={fav.id} className="bg-white p-3 rounded-xl border border-slate-200 hover:border-primary/50 cursor-pointer group shadow-sm transition-all"
                        onClick={() => {
                          setFormData({
                            ...emptyFormData,
                            cliente_id: fav.cliente_id || '',
                            monto_total: fav.monto.toString(),
                            descripcion: fav.descripcion || fav.titulo || '',
                            fecha_vencimiento: formData.fecha_vencimiento,
                          });
                          const sugFav = suggestSatKeyForDescription(fav.descripcion || fav.titulo || '');
                          setItems([
                            {
                              localId: `fav-${fav.id}-${Date.now()}`,
                              producto_id: '',
                              linea_producto_id: '',
                              descripcion: fav.descripcion || fav.titulo || '',
                              detalle: '',
                              cantidad: '1',
                              precio_unitario: fav.monto.toString(),
                              clave_prod_serv: sugFav.clave_prod_serv,
                              clave_unidad: sugFav.clave_unidad,
                              objeto_imp: sugFav.objeto_imp,
                            },
                          ]);
                        }}
                      >
                        <div className="flex justify-between items-start">
                          <h4 className="font-bold text-slate-800 text-sm leading-tight">{fav.titulo}</h4>
                          <button 
                            onClick={async (e) => {
                              e.stopPropagation();
                              if(window.confirm("¿Eliminar favorito?")) {
                                await deleteFavoritoCXC(fav.id);
                              }
                            }}
                            className="opacity-0 group-hover:opacity-100 text-slate-400 hover:text-danger transition-opacity"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                        <p className="text-xs text-slate-500 mt-1">{fav.cliente?.nombre}</p>
                        <p className="font-bold text-primary mt-1">{formatCurrency(fav.monto)}</p>
                      </div>
                    ))
                  )}
                </div>
              </div>
            )}

            <div className="flex-1 p-6 flex flex-col h-[85vh] max-h-[760px] overflow-y-auto">
            <div className="flex justify-between items-start mb-4">
              <h2 className="text-xl font-bold text-slate-800 flex items-center gap-2">
                {activeTab === 'usa' && !editingId ? <Globe className="w-5 h-5 text-emerald-600" /> : <FileText className="w-5 h-5 text-primary" />}
                {editingId ? 'Detalles de Factura' : activeTab === 'usa' ? 'Crear Factura USA (USD)' : 'Crear Prefactura Manual'}
              </h2>
              <div className="flex items-center gap-2">
                {editingId && (activeFactura?.estatus === 'PENDIENTE' || activeFactura?.estatus === 'VENCIDA' || activeFactura?.estatus === 'PAGADA_PARCIALMENTE') && (
                  <button 
                    type="button"
                    onClick={() => {
                      const metodoDef = activeFactura.es_mx ? 'PayPal' : 'Transferencia';
                      setPagoFormData({
                        monto: Math.max(0, Number((activeFactura.monto_total - (activeFactura.monto_pagado || 0)).toFixed(2))).toString(),
                        monto_mxn: activeFactura.es_usa && activeFactura.monto_mxn_estimado ? activeFactura.monto_mxn_estimado.toString() : '',
                        fecha: new Date().toISOString().split('T')[0],
                        hora_pago: getCurrentMxTime(),
                        metodo_pago: metodoDef,
                        forma_pago_sat: mapFormaPagoTextToSat(metodoDef),
                        referencia: '',
                        liquidarConComision: false,
                        comision: '0',
                      });
                      setIsPagoModalOpen(true);
                    }}
                    className="flex items-center gap-2 px-3 py-1.5 text-sm font-semibold text-emerald-700 bg-emerald-100 hover:bg-emerald-200 rounded-lg transition-colors"
                  >
                    <DollarSign className="w-4 h-4" /> Registrar Pago
                  </button>
                )}
                
                {/* CFDI Actions */}
                {editingId && !printData?.requiere_cfdi && (
                  <button 
                    type="button"
                    onClick={async () => {
                      if(confirm("¿Mover esta cuenta a la pestaña de Facturación CFDI?")) {
                         // call action to move to CFDI
                         // We will implement this handler in a bit
                         await handleSolicitarCFDI(editingId);
                      }
                    }}
                    className="flex items-center gap-2 px-3 py-1.5 text-sm font-semibold text-indigo-700 bg-indigo-100 hover:bg-indigo-200 rounded-lg transition-colors"
                  >
                    <FileText className="w-4 h-4" /> Solicitar CFDI
                  </button>
                )}

                {editingId && printData?.requiere_cfdi && printData?.estatus_cfdi === 'EN_BORRADOR' && (
                  <button 
                    type="button"
                    onClick={openTimbradoModal}
                    className="flex items-center gap-2 px-3 py-1.5 text-sm font-bold text-white bg-indigo-600 hover:bg-indigo-700 rounded-lg shadow-md shadow-indigo-600/20 transition-colors"
                  >
                    <FileText className="w-4 h-4" /> Timbrar (SAT)
                  </button>
                )}

                {editingId && activeFactura?.requiere_cfdi && activeFactura?.estatus_cfdi === 'FACTURADO' && (
                  <div className="flex gap-2 flex-wrap">
                    <a 
                      href={`/api/fiscal/descargar?facturaId=${activeFactura.id}&tipo=pdf`}
                      download
                      className="flex items-center gap-2 px-3 py-1.5 text-sm font-semibold text-rose-700 bg-rose-100 hover:bg-rose-200 rounded-lg transition-colors"
                      title="Descargar PDF CFDI 4.0 directamente"
                    >
                      <Download className="w-4 h-4" /> PDF
                    </a>
                    <a 
                      href={`/api/fiscal/descargar?facturaId=${activeFactura.id}&tipo=xml`}
                      download
                      className="flex items-center gap-2 px-3 py-1.5 text-sm font-semibold text-slate-700 bg-slate-200 hover:bg-slate-300 rounded-lg transition-colors"
                      title="Descargar XML CFDI 4.0 directamente"
                    >
                      <Download className="w-4 h-4" /> XML
                    </a>
                    {facturapiMode === 'test' && (
                      <button
                        type="button"
                        disabled={isLoading}
                        onClick={async () => {
                          if (!confirm('¿Revertir esta factura de prueba Sandbox a Borrador para volver a timbrar o dejarla limpia para Producción?')) return;
                          setIsLoading(true);
                          const res = await revertirPruebaSandboxCFDI(editingId);
                          setIsLoading(false);
                          if (res.success) {
                            showNotification('Prueba Sandbox revertida a Borrador CFDI.', 'success');
                            setIsModalOpen(false);
                            setEditingId(null);
                          } else {
                            showNotification(res.error || 'No se pudo revertir', 'error');
                          }
                        }}
                        className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold text-amber-800 bg-amber-100 hover:bg-amber-200 border border-amber-300 rounded-lg transition-colors cursor-pointer"
                        title="Solo disponible en modo Sandbox (Pruebas)"
                      >
                        <RotateCcw className="w-3.5 h-3.5" /> Revertir Sandbox
                      </button>
                    )}
                  </div>
                )}

                {editingId && (
                  <button 
                    type="button"
                    onClick={() => handlePrintInvoice()}
                    className="p-2 text-slate-500 hover:text-primary hover:bg-primary/10 rounded-xl transition-colors"
                    title="Imprimir Recibo Interno"
                  >
                    <Printer className="w-5 h-5" />
                  </button>
                )}
                {!editingId && (
                  <button 
                    type="button"
                    onClick={handleSaveFavorito}
                    className="p-2 text-amber-500 hover:bg-amber-50 rounded-xl transition-colors"
                    title="Guardar como Favorito (Requiere llenar cliente, monto y concepto)"
                  >
                    <Star className="w-5 h-5" />
                  </button>
                )}
              </div>
            </div>
            
            {(() => {
              const isFinanciallyLocked = Boolean(
                editingId && printData && (printData.estatus === 'PAGADA' || printData.estatus === 'CANCELADA')
              );
              const effectiveTotal = itemsTotal > 0 ? itemsTotal : parseFloat(formData.monto_total || '0');

              return (
            <form onSubmit={async (e) => {
              e.preventDefault();
              setIsLoading(true);
              
              const payloadItems = items
                .filter((i) => i.descripcion.trim() || (parseFloat(i.precio_unitario) || 0) > 0)
                .map((i) => {
                  const cantidad = Math.max(0.01, parseFloat(i.cantidad) || 1);
                  const precio_unitario = Math.max(0, parseFloat(i.precio_unitario) || 0);
                  const sug = suggestSatKeyForDescription(i.descripcion);
                  return {
                    producto_id: i.producto_id || null,
                    linea_producto_id: i.linea_producto_id || null,
                    descripcion: i.descripcion.trim() || 'Concepto',
                    detalle: i.detalle.trim() || null,
                    cantidad,
                    precio_unitario,
                    monto_total: Number((cantidad * precio_unitario).toFixed(2)),
                    clave_prod_serv: i.clave_prod_serv || sug.clave_prod_serv,
                    clave_unidad: i.clave_unidad || sug.clave_unidad,
                    objeto_imp: i.objeto_imp || sug.objeto_imp,
                  };
                });

              const finalTotal = payloadItems.length > 0 && itemsTotal > 0
                ? itemsTotal
                : parseFloat(formData.monto_total || '0');
              const firstLineaId = payloadItems.find((i) => i.linea_producto_id)?.linea_producto_id || formData.linea_producto_id || undefined;
              const fallbackDesc = formData.descripcion.trim() || payloadItems[0]?.descripcion || undefined;

              let res;
              if (editingId) {
                res = await updatePrefactura(editingId, {
                  cliente_id: formData.cliente_id,
                  monto_total: finalTotal,
                  fecha_vencimiento: formData.fecha_vencimiento,
                  descripcion: fallbackDesc,
                  notas: formData.notas,
                  linea_producto_id: firstLineaId,
                  categoria: formData.categoria,
                  detalle_horas: formData.detalle_horas,
                  numero_orden: formData.numero_orden,
                  mes_servicio: formData.mes_servicio,
                  tipo_servicio: formData.tipo_servicio,
                  plataformas: formData.plataformas,
                  proyecto_id: formData.servicio_cliente_id ? undefined : (formData.proyecto_id || undefined),
                  servicio_cliente_id: formData.servicio_cliente_id || undefined,
                  items: payloadItems,
                });
              } else {
                if (activeTab === 'usa') {
                  res = await crearFacturaUSA({
                    cliente_id: formData.cliente_id,
                    monto_total: finalTotal,
                    monto_mxn_estimado: formData.monto_mxn_estimado ? parseFloat(formData.monto_mxn_estimado) : undefined,
                    descripcion: fallbackDesc,
                    notas: formData.notas,
                    linea_producto_id: firstLineaId,
                    categoria: formData.categoria || 'Ventas Internacionales',
                    detalle_horas: formData.detalle_horas,
                    numero_orden: formData.numero_orden,
                    proyecto_id: formData.servicio_cliente_id ? undefined : (formData.proyecto_id || undefined),
                    servicio_cliente_id: formData.servicio_cliente_id || undefined,
                    items: payloadItems,
                  });
                } else if (activeTab === 'mx') {
                  res = await crearFacturaMX({
                    cliente_id: formData.cliente_id,
                    monto_total: finalTotal,
                    descripcion: fallbackDesc,
                    notas: formData.notas,
                    linea_producto_id: firstLineaId,
                    categoria: formData.categoria || 'Ventas Nacionales',
                    mes_servicio: formData.mes_servicio,
                    tipo_servicio: formData.tipo_servicio,
                    plataformas: formData.plataformas,
                    proyecto_id: formData.servicio_cliente_id ? undefined : (formData.proyecto_id || undefined),
                    servicio_cliente_id: formData.servicio_cliente_id || undefined,
                    items: payloadItems,
                  });
                } else {
                  res = await createPrefactura({
                    cliente_id: formData.cliente_id,
                    monto_total: finalTotal,
                    fecha_vencimiento: formData.fecha_vencimiento,
                    descripcion: fallbackDesc,
                    notas: formData.notas,
                    linea_producto_id: firstLineaId,
                    categoria: formData.categoria,
                    proyecto_id: formData.servicio_cliente_id ? undefined : (formData.proyecto_id || undefined),
                    servicio_cliente_id: formData.servicio_cliente_id || undefined,
                    items: payloadItems,
                  });
                }
              }
              
              setIsLoading(false);
              if (res.success) {
                setIsModalOpen(false);
                setFormData(emptyFormData);
                setItems([createEmptyItem()]);
                setEditingId(null);
              } else {
                showNotification(res.error || 'Error al guardar', 'error');
              }
            }} className="space-y-4">
              {isFinanciallyLocked && (
                <div className="px-3.5 py-2.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-800 text-xs flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4 shrink-0 text-amber-600" />
                  <span>Este documento está <strong>{printData?.estatus}</strong>: puedes editar la descripción y las notas adicionales, pero el monto y los conceptos ya no se pueden alterar.</span>
                </div>
              )}
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">Cliente *</label>
                
                {/* Custom Searchable Dropdown for Cliente */}
                <div className="relative">
                  <div 
                    className={`w-full px-4 py-2.5 border rounded-xl flex justify-between items-center bg-white cursor-pointer transition-all ${showClientDropdown ? 'border-primary ring-2 ring-primary/20' : 'border-slate-200 hover:border-primary/50'}`}
                    onClick={() => {
                      setShowClientDropdown(!showClientDropdown);
                      if (showCatDropdown) setShowCatDropdown(false);
                    }}
                  >
                    <span className={formData.cliente_id ? "text-slate-800 font-medium" : "text-slate-400"}>
                      {formData.cliente_id 
                        ? clientes.find(c => c.id === formData.cliente_id)?.nombre || 'Seleccionar Cliente'
                        : '-- Seleccionar Cliente --'}
                    </span>
                    <ChevronDown className="w-4 h-4 text-slate-400" />
                  </div>

                  {showClientDropdown && (
                    <>
                      <div className="fixed inset-0 z-10" onClick={() => setShowClientDropdown(false)}></div>
                      <div className="absolute z-20 w-full mt-1 bg-white border border-slate-200 rounded-xl shadow-xl overflow-hidden">
                        <div className="p-2 border-b border-slate-100 bg-slate-50">
                          <div className="relative">
                            <Search className="w-4 h-4 absolute left-3 top-2.5 text-slate-400" />
                            <input 
                              type="text" 
                              placeholder="Buscar cliente..."
                              className="w-full pl-9 pr-3 py-1.5 text-sm bg-white border border-slate-200 rounded-lg outline-none focus:border-primary"
                              value={searchClient}
                              onChange={e => setSearchClient(e.target.value)}
                              autoFocus
                            />
                          </div>
                        </div>
                        <div className="max-h-48 overflow-y-auto p-1.5">
                          {clientes.filter(c => c.nombre.toLowerCase().includes(searchClient.toLowerCase()) || (c.empresa && c.empresa.toLowerCase().includes(searchClient.toLowerCase()))).map(c => (
                            <div 
                              key={c.id} 
                              className="px-3 py-2 text-sm hover:bg-primary/5 hover:text-primary cursor-pointer rounded-lg font-medium text-slate-700"
                              onClick={() => { 
                                setFormData({...formData, cliente_id: c.id}); 
                                setShowClientDropdown(false); 
                                setSearchClient(''); 
                              }}
                            >
                              {c.nombre} {c.empresa && <span className="text-slate-400 font-normal ml-1">({c.empresa})</span>}
                            </div>
                          ))}
                          {clientes.filter(c => c.nombre.toLowerCase().includes(searchClient.toLowerCase()) || (c.empresa && c.empresa.toLowerCase().includes(searchClient.toLowerCase()))).length === 0 && (
                            <div className="px-3 py-3 text-sm text-center text-slate-500">No se encontró cliente</div>
                          )}
                        </div>
                      </div>
                    </>
                  )}
                </div>
              </div>
              
              {/* Sección de Múltiples Productos / Conceptos con Cantidad y Precio */}
              <div className="rounded-2xl border border-slate-200 bg-slate-50/70 p-4 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Package className="w-4 h-4 text-primary" />
                    <label className="text-sm font-bold text-slate-800">
                      Productos / Conceptos ({items.length})
                    </label>
                  </div>
                  {!isFinanciallyLocked && (
                    <button
                      type="button"
                      onClick={handleAddItemRow}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-primary/10 hover:bg-primary/15 text-primary text-xs font-bold transition-colors"
                    >
                      <Plus className="w-3.5 h-3.5" /> Agregar producto
                    </button>
                  )}
                </div>

                <div className="space-y-3">
                  {items.map((item, idx) => {
                    const rowSubtotal = Number(((parseFloat(item.cantidad) || 0) * (parseFloat(item.precio_unitario) || 0)).toFixed(2));
                    return (
                      <div key={item.localId} className="bg-white rounded-xl border border-slate-200/90 p-3.5 space-y-2.5 shadow-sm">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                            Concepto #{idx + 1}
                          </span>
                          {items.length > 1 && !isFinanciallyLocked && (
                            <button
                              type="button"
                              onClick={() => handleRemoveItemRow(item.localId)}
                              className="p-1 text-slate-400 hover:text-red-500 hover:bg-red-50 rounded-lg transition-colors"
                              title="Quitar concepto"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>

                        {/* Selector de Catálogo */}
                        <div>
                          <select
                            disabled={isFinanciallyLocked}
                            value={item.producto_id}
                            onChange={(e) => handleItemProductChange(item.localId, e.target.value)}
                            className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm outline-none focus:border-primary focus:ring-2 focus:ring-primary/20 transition-all font-medium text-slate-700 bg-slate-50/50 disabled:opacity-60"
                          >
                            <option value="">-- Seleccionar del catálogo (o escribir personalizado abajo) --</option>
                            {catalog.map((linea: any) => (
                              <optgroup key={linea.id} label={linea.nombre}>
                                {linea.productos.map((prod: any) => (
                                  <option key={prod.id} value={prod.id}>
                                    {prod.nombre}{prod.clave_prod_serv ? ` [SAT ${prod.clave_prod_serv}]` : ''}{prod.precio_base ? ` — ${formatCurrency(prod.precio_base)}` : ''}
                                  </option>
                                ))}
                              </optgroup>
                            ))}
                          </select>
                        </div>

                        {/* Descripción editable del concepto */}
                        <div>
                          <input
                            type="text"
                            required={idx === 0}
                            disabled={isFinanciallyLocked}
                            value={item.descripcion}
                            onChange={(e) => handleItemFieldChange(item.localId, 'descripcion', e.target.value)}
                            placeholder="Nombre del producto o servicio (editable)..."
                            className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:ring-2 focus:ring-primary/20 focus:border-primary outline-none transition-all font-medium text-slate-800 bg-white disabled:bg-slate-50"
                          />
                        </div>

                        {/* Cantidad, Precio Unitario y Subtotal */}
                        <div className="grid grid-cols-12 gap-2.5 items-end">
                          <div className="col-span-3">
                            <label className="block text-[11px] font-semibold text-slate-500 mb-1">Cantidad *</label>
                            <input
                              type="number"
                              required
                              min="0.01"
                              step="any"
                              disabled={isFinanciallyLocked}
                              value={item.cantidad}
                              onChange={(e) => handleItemFieldChange(item.localId, 'cantidad', e.target.value)}
                              className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:ring-2 focus:ring-primary/20 focus:border-primary outline-none font-semibold text-slate-800 bg-white disabled:bg-slate-50"
                              placeholder="1"
                            />
                          </div>
                          <div className="col-span-5">
                            <label className="block text-[11px] font-semibold text-slate-500 mb-1">Precio Unitario *</label>
                            <div className="relative">
                              <DollarSign className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                              <input
                                type="number"
                                required
                                min="0"
                                step="0.01"
                                disabled={isFinanciallyLocked}
                                value={item.precio_unitario}
                                onChange={(e) => handleItemFieldChange(item.localId, 'precio_unitario', e.target.value)}
                                className="w-full pl-7 pr-3 py-2 text-sm border border-slate-200 rounded-lg focus:ring-2 focus:ring-primary/20 focus:border-primary outline-none font-semibold text-slate-800 bg-white disabled:bg-slate-50"
                                placeholder="0.00"
                              />
                            </div>
                          </div>
                          <div className="col-span-4">
                            <label className="block text-[11px] font-semibold text-slate-500 mb-1 text-right">Subtotal</label>
                            <div className="px-3 py-2 rounded-lg bg-slate-100/80 border border-slate-200/80 text-right text-sm font-bold text-primary">
                              {formatCurrency(rowSubtotal)}
                            </div>
                          </div>
                        </div>

                        {/* Detalle adicional opcional por concepto */}
                        <div>
                          <input
                            type="text"
                            disabled={isFinanciallyLocked}
                            value={item.detalle}
                            onChange={(e) => handleItemFieldChange(item.localId, 'detalle', e.target.value)}
                            placeholder="Detalle adicional de este concepto (opcional, ej: 2 equipos HP, licencias incluidas...)"
                            className="w-full px-3 py-1.5 text-xs border border-dashed border-slate-200 rounded-lg focus:ring-2 focus:ring-primary/20 focus:border-primary outline-none text-slate-600 bg-slate-50/40 placeholder:text-slate-400 disabled:opacity-60"
                          />
                        </div>

                        {/* Clasificación Fiscal SAT (CFDI 4.0) por concepto */}
                        <div className="pt-2 border-t border-slate-100 grid grid-cols-12 gap-2 items-end">
                          <div className="col-span-12 sm:col-span-7">
                            <label className="flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider text-[#00015c]/80 mb-1">
                              <ShieldCheck className="w-3 h-3 text-[#0070c0]" />
                              Clave SAT (c_ClaveProdServ)
                            </label>
                            <SatClaveSelector
                              compact
                              disabled={isFinanciallyLocked}
                              value={item.clave_prod_serv}
                              onChange={(clave, suggestedUnit) => {
                                setItems((prev) =>
                                  prev.map((row) =>
                                    row.localId === item.localId
                                      ? {
                                          ...row,
                                          clave_prod_serv: clave,
                                          ...(suggestedUnit ? { clave_unidad: suggestedUnit } : {}),
                                        }
                                      : row
                                  )
                                );
                              }}
                            />
                          </div>
                          <div className="col-span-6 sm:col-span-2">
                            <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                              Unidad
                            </label>
                            <select
                              disabled={isFinanciallyLocked}
                              value={item.clave_unidad}
                              onChange={(e) => handleItemFieldChange(item.localId, 'clave_unidad', e.target.value)}
                              className="w-full px-2 py-1.5 text-xs font-mono font-semibold border border-slate-200 rounded-xl bg-white text-slate-700 outline-none focus:border-[#0070c0] disabled:bg-slate-50"
                            >
                              {SAT_CLAVES_UNIDAD.map((u) => (
                                <option key={u.clave} value={u.clave}>
                                  {u.clave} · {u.abrev}
                                </option>
                              ))}
                            </select>
                          </div>
                          <div className="col-span-6 sm:col-span-3">
                            <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                              Objeto Imp.
                            </label>
                            <select
                              disabled={isFinanciallyLocked}
                              value={item.objeto_imp}
                              onChange={(e) => handleItemFieldChange(item.localId, 'objeto_imp', e.target.value)}
                              className="w-full px-2 py-1.5 text-xs font-semibold border border-slate-200 rounded-xl bg-white text-slate-700 outline-none focus:border-[#0070c0] disabled:bg-slate-50"
                            >
                              {SAT_OBJETO_IMP.map((o) => (
                                <option key={o.clave} value={o.clave}>
                                  {o.clave} {o.clave === '02' ? 'IVA 16%' : o.clave === '01' ? 'No objeto' : ''}
                                </option>
                              ))}
                            </select>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                  {!isFinanciallyLocked ? (
                    <button
                      type="button"
                      onClick={handleAddItemRow}
                      className="text-xs font-semibold text-primary hover:text-primary-light flex items-center gap-1 transition-colors"
                    >
                      <Plus className="w-3.5 h-3.5" /> Agregar otro producto o servicio
                    </button>
                  ) : <span />}
                  <div className="text-xs text-slate-500">
                    Suma de conceptos: <strong className="text-sm text-slate-900 ml-1">{formatCurrency(itemsTotal)}</strong>
                  </div>
                </div>
              </div>

              {/* Descripción / Nota Adicional Opcional (Editable al crear y después de crear) */}
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1 flex items-center gap-1.5">
                  <StickyNote className="w-4 h-4 text-primary" />
                  Nota / Descripción Adicional <span className="text-xs font-normal text-slate-400">(Opcional — visible en el PDF y editable después)</span>
                </label>
                <textarea
                  rows={2}
                  value={formData.notas}
                  onChange={(e) => setFormData({ ...formData, notas: e.target.value })}
                  placeholder="Agrega contexto extra, alcances, equipos atendidos, observaciones o instrucciones de pago..."
                  className="w-full px-4 py-2.5 text-sm border border-slate-200 rounded-xl focus:ring-2 focus:ring-primary/20 focus:border-primary outline-none transition-all text-slate-800 bg-white resize-y"
                />
                {isFinanciallyLocked && (
                  <div className="mt-2">
                    <label className="block text-xs font-medium text-slate-600 mb-1">Resumen / Descripción principal</label>
                    <input
                      type="text"
                      value={formData.descripcion}
                      onChange={(e) => setFormData({ ...formData, descripcion: e.target.value })}
                      className="w-full px-3.5 py-2 text-sm border border-slate-200 rounded-xl focus:ring-2 focus:ring-primary/20 focus:border-primary outline-none text-slate-800 bg-white"
                      placeholder="Descripción general del documento..."
                    />
                  </div>
                )}
              </div>

              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">Categoría de Ingreso *</label>
                
                {/* Custom Searchable Dropdown for Categoria */}
                <div className="relative">
                  <div 
                    className={`w-full px-4 py-2.5 border rounded-xl flex justify-between items-center bg-white cursor-pointer transition-all ${showCatDropdown ? 'border-primary ring-2 ring-primary/20' : 'border-slate-200 hover:border-primary/50'}`}
                    onClick={() => {
                      setShowCatDropdown(!showCatDropdown);
                      if (showClientDropdown) setShowClientDropdown(false);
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
                          {['Ventas y Servicios', 'Subarrendamiento', 'Venta de Activos', 'Comisiones', 'Reembolsos', 'Otros'].filter(c => c.toLowerCase().includes(searchCat.toLowerCase())).map(cat => (
                            <div 
                              key={cat} 
                              className="px-3 py-2 text-sm hover:bg-primary/5 hover:text-primary cursor-pointer rounded-lg font-medium text-slate-700"
                              onClick={() => { 
                                setFormData({...formData, categoria: cat === 'Otros' ? 'Otros Ingresos' : cat}); 
                                setShowCatDropdown(false); 
                                setSearchCat(''); 
                              }}
                            >
                              {cat === 'Otros' ? 'Otros Ingresos' : cat}
                            </div>
                          ))}
                        </div>
                      </div>
                    </>
                  )}
                </div>
              </div>
              
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1">
                    Monto Total {activeTab === 'usa' || printData?.es_usa ? '(USD)' : ''} *
                  </label>
                  <div className="relative">
                    <DollarSign className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input 
                      type="number" 
                      required
                      step="0.01"
                      min="0"
                      readOnly={itemsTotal > 0 || isFinanciallyLocked}
                      value={itemsTotal > 0 ? itemsTotal.toString() : formData.monto_total}
                      onChange={e => setFormData({...formData, monto_total: e.target.value})}
                      className={`w-full pl-9 pr-4 py-2.5 border border-slate-200 rounded-xl focus:ring-2 focus:ring-primary/20 focus:border-primary outline-none transition-all font-bold ${itemsTotal > 0 || isFinanciallyLocked ? 'bg-slate-50 text-slate-800' : 'bg-white'}`}
                      placeholder="0.00"
                    />
                  </div>
                  {itemsTotal > 0 && (
                    <p className="text-[11px] text-slate-400 mt-1">Calculado automáticamente de {validItemsCount} {validItemsCount === 1 ? 'concepto' : 'conceptos'}.</p>
                  )}
                </div>

                { (activeTab === 'usa' || printData?.es_usa) && (
                  <>
                    <div>
                      <label className="block text-sm font-medium text-slate-700 mb-1">Monto Estimado en MXN *</label>
                      <div className="relative">
                        <DollarSign className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                        <input 
                          type="number" 
                          required
                          step="0.01"
                          min="0"
                          className="w-full rounded-xl border border-slate-200 pl-10 pr-4 py-2.5 outline-none focus:border-primary focus:ring-2 focus:ring-primary/20 transition-all font-mono font-medium bg-white"
                          placeholder="0.00"
                          value={formData.monto_mxn_estimado}
                          onChange={e => setFormData({...formData, monto_mxn_estimado: e.target.value})}
                        />
                      </div>
                    </div>
                    <div>
                      <label className="block text-sm font-medium text-slate-700 mb-1">Detalle de Horas (Ej: 176 H x 70 USD)</label>
                      <input 
                        type="text" 
                        value={formData.detalle_horas}
                        onChange={e => setFormData({...formData, detalle_horas: e.target.value})}
                        className="w-full px-4 py-2.5 border border-slate-200 rounded-xl focus:ring-2 focus:ring-primary/20 focus:border-primary outline-none transition-all font-medium text-sm bg-white"
                        placeholder="176 H x 70 USD = $12,320.00"
                      />
                    </div>
                    <div>
                      <label className="block text-sm font-medium text-slate-700 mb-1">Número de Orden (PO / Order #)</label>
                      <input 
                        type="text" 
                        value={formData.numero_orden}
                        onChange={e => setFormData({...formData, numero_orden: e.target.value})}
                        className="w-full px-4 py-2.5 border border-slate-200 rounded-xl focus:ring-2 focus:ring-primary/20 focus:border-primary outline-none transition-all font-medium text-sm bg-white"
                        placeholder="GA Telesis Order #: 49824"
                      />
                    </div>
                  </>
                )}

                { (activeTab === 'mx' || printData?.es_mx) && (
                  <>
                    <div>
                      <label className="block text-sm font-medium text-slate-700 mb-1">Mes de Servicio</label>
                      <input 
                        type="text" 
                        value={formData.mes_servicio}
                        onChange={e => setFormData({...formData, mes_servicio: e.target.value})}
                        className="w-full px-4 py-2.5 border border-slate-200 rounded-xl focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 outline-none transition-all font-medium text-sm bg-white"
                        placeholder="Ej: JUNIO"
                      />
                    </div>
                    <div>
                      <label className="block text-sm font-medium text-slate-700 mb-1">Tipo de Servicio</label>
                      <input 
                        type="text" 
                        value={formData.tipo_servicio}
                        onChange={e => setFormData({...formData, tipo_servicio: e.target.value})}
                        className="w-full px-4 py-2.5 border border-slate-200 rounded-xl focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 outline-none transition-all font-medium text-sm bg-white"
                        placeholder="Ej: PUBLICIDAD ADS"
                      />
                    </div>
                    <div className="col-span-2">
                      <label className="block text-sm font-medium text-slate-700 mb-1">Plataformas (Opcional)</label>
                      <input 
                        type="text" 
                        value={formData.plataformas}
                        onChange={e => setFormData({...formData, plataformas: e.target.value})}
                        className="w-full px-4 py-2.5 border border-slate-200 rounded-xl focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 outline-none transition-all font-medium text-sm bg-white"
                        placeholder="Ej: GOOGLE ADS Y META ADS"
                      />
                    </div>
                  </>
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

                {/* Proyecto o Servicio Asociado */}
                {(() => {
                  const selectedClienteId = formData.cliente_id;
                  const clienteServicios = selectedClienteId
                    ? serviciosList.filter((s: any) => s.cliente_id === selectedClienteId)
                    : [];
                  const otrosServicios = selectedClienteId
                    ? serviciosList.filter((s: any) => s.cliente_id !== selectedClienteId)
                    : serviciosList;
                  const clienteProyectos = selectedClienteId
                    ? proyectos.filter((p: any) => p.cliente_id === selectedClienteId)
                    : [];
                  const otrosProyectos = selectedClienteId
                    ? proyectos.filter((p: any) => p.cliente_id !== selectedClienteId)
                    : proyectos;

                  const currentAssociationValue = formData.servicio_cliente_id
                    ? `servicio:${formData.servicio_cliente_id}`
                    : formData.proyecto_id
                      ? `proyecto:${formData.proyecto_id}`
                      : '';

                  const handleAssociationChange = (val: string) => {
                    if (!val) {
                      setFormData({ ...formData, proyecto_id: '', servicio_cliente_id: '' });
                    } else if (val.startsWith('servicio:')) {
                      setFormData({ ...formData, servicio_cliente_id: val.slice('servicio:'.length), proyecto_id: '' });
                    } else if (val.startsWith('proyecto:')) {
                      setFormData({ ...formData, proyecto_id: val.slice('proyecto:'.length), servicio_cliente_id: '' });
                    }
                  };

                  const handleQuickCreateService = async () => {
                    if (!selectedClienteId || !quickServiceName.trim()) return;
                    setQuickServiceSaving(true);
                    const res: any = await createServicioCliente({
                      cliente_id: selectedClienteId,
                      nombre: quickServiceName.trim(),
                      tipo: quickServiceTipo,
                      modalidad: quickServiceModalidad,
                      moneda: activeTab === 'usa' ? 'USD' : 'MXN',
                    });
                    setQuickServiceSaving(false);
                    if (res.success && res.servicio) {
                      setServiciosList((prev) => [res.servicio, ...prev]);
                      setFormData((prev) => ({
                        ...prev,
                        servicio_cliente_id: res.servicio.id,
                        proyecto_id: '',
                      }));
                      setQuickServiceName('');
                      setShowQuickServiceForm(false);
                      showNotification(`Servicio "${res.servicio.codigo} — ${res.servicio.nombre}" creado y asociado.`, 'success');
                    } else {
                      showNotification(res.error || 'No se pudo crear el servicio.', 'error');
                    }
                  };

                  return (
                    <div className="space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <label className="block text-sm font-medium text-slate-700">
                          <span className="flex items-center gap-1.5">
                            {formData.servicio_cliente_id ? (
                              <Wrench className="w-3.5 h-3.5 text-teal-600" />
                            ) : (
                              <FolderKanban className="w-3.5 h-3.5 text-primary" />
                            )}
                            Asociar a Proyecto o Servicio
                          </span>
                        </label>
                        {selectedClienteId && (
                          <button
                            type="button"
                            onClick={() => setShowQuickServiceForm((v) => !v)}
                            className="text-xs font-bold text-teal-700 hover:text-teal-900 bg-teal-50 hover:bg-teal-100 border border-teal-200 px-2.5 py-1 rounded-lg inline-flex items-center gap-1 transition-colors"
                          >
                            <Plus className="w-3 h-3" />
                            {showQuickServiceForm ? 'Cerrar' : 'Crear servicio rápido'}
                          </button>
                        )}
                      </div>

                      <select
                        value={currentAssociationValue}
                        onChange={(e) => handleAssociationChange(e.target.value)}
                        className="w-full rounded-xl border border-slate-200 px-4 py-2.5 outline-none focus:border-primary focus:ring-2 focus:ring-primary/20 transition-all font-medium text-slate-800 bg-white text-sm"
                      >
                        <option value="">-- Sin proyecto ni servicio asociado --</option>
                        {clienteServicios.length > 0 && (
                          <optgroup label="Servicios de este cliente">
                            {clienteServicios.map((s: any) => (
                              <option key={s.id} value={`servicio:${s.id}`}>
                                [Servicio] {s.codigo ? `${s.codigo} — ` : ''}{s.nombre} ({s.modalidad === 'RECURRENTE' ? 'Recurrente' : s.modalidad === 'BOLSA_HORAS' ? 'Bolsa Horas' : 'Puntual'})
                              </option>
                            ))}
                          </optgroup>
                        )}
                        {clienteProyectos.length > 0 && (
                          <optgroup label="Proyectos de este cliente">
                            {clienteProyectos.map((p: any) => (
                              <option key={p.id} value={`proyecto:${p.id}`}>
                                [Proyecto] {p.codigo ? `${p.codigo} — ` : ''}{p.nombre}
                              </option>
                            ))}
                          </optgroup>
                        )}
                        {otrosServicios.length > 0 && (
                          <optgroup label={selectedClienteId ? 'Otros servicios (otros clientes)' : 'Servicios registrados'}>
                            {otrosServicios.map((s: any) => (
                              <option key={s.id} value={`servicio:${s.id}`}>
                                [Servicio] {s.codigo ? `${s.codigo} — ` : ''}{s.nombre}{s.cliente?.nombre ? ` (${s.cliente.nombre})` : ''}
                              </option>
                            ))}
                          </optgroup>
                        )}
                        {otrosProyectos.length > 0 && (
                          <optgroup label={selectedClienteId ? 'Otros proyectos (otros clientes)' : 'Proyectos registrados'}>
                            {otrosProyectos.map((p: any) => (
                              <option key={p.id} value={`proyecto:${p.id}`}>
                                [Proyecto] {p.codigo ? `${p.codigo} — ` : ''}{p.nombre}{p.cliente?.nombre ? ` (${p.cliente.nombre})` : ''}
                              </option>
                            ))}
                          </optgroup>
                        )}
                      </select>

                      {showQuickServiceForm && selectedClienteId && (
                        <div className="p-3.5 rounded-xl bg-teal-50/70 border border-teal-200 space-y-2.5 animate-in fade-in duration-150">
                          <div className="flex items-center gap-1.5 text-xs font-extrabold text-teal-900">
                            <Wrench className="w-3.5 h-3.5" />
                            Nuevo Servicio para el cliente seleccionado
                          </div>
                          <input
                            type="text"
                            value={quickServiceName}
                            onChange={(e) => setQuickServiceName(e.target.value)}
                            placeholder="Ej. Reparación de laptop / Soporte TI / Campañas Ads..."
                            className="w-full rounded-lg border border-teal-200 bg-white px-3 py-2 text-xs font-medium text-slate-800 outline-none focus:border-teal-500"
                          />
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                            <select
                              value={quickServiceTipo}
                              onChange={(e) => setQuickServiceTipo(e.target.value)}
                              className="rounded-lg border border-teal-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 outline-none"
                            >
                              <option value="Soporte Técnico / Reparación">Soporte Técnico / Reparación</option>
                              <option value="Publicidad / Ads (Google & Meta)">Publicidad / Ads (Google & Meta)</option>
                              <option value="Redes Sociales / Contenido">Redes Sociales / Contenido</option>
                              <option value="Hosting, Dominio y Backup">Hosting, Dominio y Backup</option>
                              <option value="Mantenimiento de Software">Mantenimiento de Software</option>
                              <option value="Staffing / Consultoría Mensual">Staffing / Consultoría Mensual</option>
                              <option value="Otro Servicio">Otro Servicio</option>
                            </select>
                            <select
                              value={quickServiceModalidad}
                              onChange={(e) => setQuickServiceModalidad(e.target.value as any)}
                              className="rounded-lg border border-teal-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 outline-none"
                            >
                              <option value="PUNTUAL">Puntual / Independiente</option>
                              <option value="RECURRENTE">Recurrente (mensual)</option>
                              <option value="BOLSA_HORAS">Bolsa de Horas</option>
                            </select>
                          </div>
                          <div className="flex justify-end gap-2">
                            <button
                              type="button"
                              onClick={() => setShowQuickServiceForm(false)}
                              className="px-3 py-1.5 rounded-lg text-xs font-semibold text-slate-600 hover:bg-white"
                            >
                              Cancelar
                            </button>
                            <button
                              type="button"
                              disabled={quickServiceSaving || !quickServiceName.trim()}
                              onClick={handleQuickCreateService}
                              className="px-3 py-1.5 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-xs font-bold inline-flex items-center gap-1.5 disabled:opacity-50"
                            >
                              {quickServiceSaving ? <Loader2 className="w-3 h-3 animate-spin" /> : <Check className="w-3 h-3" />}
                              Guardar y Asociar
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })()}

              <div className="flex gap-3 pt-4">
                <button 
                  type="button" 
                  onClick={() => { setIsModalOpen(false); setEditingId(null); }}
                  className="flex-1 px-4 py-2 text-slate-600 bg-slate-100 hover:bg-slate-200 rounded-xl font-medium transition-colors"
                >
                  Cancelar
                </button>
                <button 
                  type="submit" 
                  disabled={isLoading || !formData.cliente_id || (!isFinanciallyLocked && !(effectiveTotal > 0))}
                  className="flex-1 px-4 py-2 text-white bg-primary hover:bg-primary-light rounded-xl font-bold transition-colors shadow-lg shadow-primary/30 disabled:opacity-70 flex items-center justify-center gap-2"
                >
                  {isLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : (editingId ? (isFinanciallyLocked ? 'Guardar Notas / Descripción' : 'Guardar Cambios') : 'Generar')}
                </button>
              </div>
            </form>
              );
            })()}

            {/* Historial de Pagos y Complementos de Pago (REP 2.0) */}
            {editingId && activeFactura && ((Array.isArray(activeFactura.pagos_parciales) && activeFactura.pagos_parciales.length > 0) || (activeFactura.metodo_pago === 'PPD' && activeFactura.uuid_sat)) && (
              <div className="mt-6 pt-5 border-t border-slate-200 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-extrabold text-[#00015c] flex items-center gap-1.5">
                      <Receipt className="w-4 h-4 text-[#0070c0]" />
                      Historial de Abonos y Complementos de Pago (REP 2.0)
                    </h3>
                    <p className="text-xs text-slate-500">
                      Pagado: <strong className="text-emerald-700">{formatCurrency(activeFactura.monto_pagado || 0)}</strong> de{' '}
                      <strong className="text-slate-800">{formatCurrency(activeFactura.monto_total)}</strong>
                      {activeFactura.metodo_pago === 'PPD' && activeFactura.uuid_sat && (
                        <span className="ml-2 px-2 py-0.5 rounded-full bg-indigo-50 text-indigo-700 text-[10px] font-bold">
                          Factura PPD · Requiere REP por cada abono
                        </span>
                      )}
                    </p>
                  </div>
                </div>

                {(!activeFactura.pagos_parciales || activeFactura.pagos_parciales.length === 0) ? (
                  <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50/70 p-3.5 text-xs text-slate-600 flex items-center justify-between gap-3">
                    <span>Esta factura PPD todavía no tiene abonos registrados. Registra un pago (total o parcial) para poder timbrar su Complemento de Pago (REP 2.0).</span>
                  </div>
                ) : (
                  <div className="space-y-2.5">
                    {activeFactura.pagos_parciales.map((pago: any, pIdx: number) => {
                      const canStampRep = activeFactura.metodo_pago === 'PPD' && Boolean(activeFactura.uuid_sat) && !pago.uuid_complemento;
                      const hasStampedRep = Boolean(pago.uuid_complemento);
                      const fechaTxt = new Date(pago.fecha).toLocaleDateString('es-MX', {
                        day: '2-digit',
                        month: 'short',
                        year: 'numeric',
                      });
                      return (
                        <div
                          key={pago.id}
                          className={`rounded-xl border p-3.5 space-y-2 ${
                            hasStampedRep
                              ? 'bg-emerald-50/40 border-emerald-200'
                              : canStampRep
                                ? 'bg-amber-50/50 border-amber-200'
                                : 'bg-slate-50/60 border-slate-200'
                          }`}
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className="px-2 py-0.5 rounded-md bg-[#00015c]/8 text-[#00015c] font-mono text-[11px] font-bold">
                                Parcialidad #{pago.num_parcialidad || pIdx + 1}
                              </span>
                              <span className="text-sm font-extrabold text-slate-900">
                                {formatCurrency(pago.monto)}
                              </span>
                              <span className="text-xs text-slate-500">
                                · {fechaTxt} {pago.hora_pago ? `${pago.hora_pago} hrs` : ''}
                              </span>
                              <span className="text-[11px] px-2 py-0.5 rounded-md bg-white border border-slate-200 font-semibold text-slate-700">
                                {pago.fuente_pago || pago.metodo_pago || 'Transferencia'}
                                {pago.forma_pago_sat ? ` (SAT ${pago.forma_pago_sat})` : ''}
                              </span>
                            </div>

                            <div className="flex items-center gap-1.5 flex-wrap">
                              {canStampRep && (
                                <button
                                  type="button"
                                  onClick={() => openRepModal(activeFactura, pago, pIdx)}
                                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#00015c] hover:bg-[#0070c0] text-white text-xs font-bold shadow-sm transition-colors cursor-pointer"
                                >
                                  <ShieldCheck className="w-3.5 h-3.5" />
                                  Timbrar Complemento (REP)
                                </button>
                              )}

                              {hasStampedRep && (
                                <>
                                  {(pago.url_pdf_complemento || pago.complemento_id) && (
                                    <a
                                      href={`/api/fiscal/descargar?pagoId=${pago.id}&tipo=pdf`}
                                      download
                                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-rose-100 hover:bg-rose-200 text-rose-800 text-xs font-bold transition-colors"
                                    >
                                      <Download className="w-3.5 h-3.5" /> PDF REP
                                    </a>
                                  )}
                                  {(pago.url_xml_complemento || pago.complemento_id) && (
                                    <a
                                      href={`/api/fiscal/descargar?pagoId=${pago.id}&tipo=xml`}
                                      download
                                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-200 hover:bg-slate-300 text-slate-800 text-xs font-bold transition-colors"
                                    >
                                      <Download className="w-3.5 h-3.5" /> XML REP
                                    </a>
                                  )}
                                  <button
                                    type="button"
                                    disabled={repResendingId === pago.id}
                                    onClick={async () => {
                                      setRepResendingId(pago.id);
                                      const res = await reenviarComplementoPagoREP(pago.id);
                                      setRepResendingId(null);
                                      if (res.success) {
                                        showNotification(`REP reenviado por correo a ${res.email}`, 'success');
                                      } else {
                                        showNotification(res.error || 'No se pudo reenviar el REP', 'error');
                                      }
                                    }}
                                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white border border-slate-200 hover:border-[#0070c0] text-slate-700 text-xs font-semibold transition-colors cursor-pointer disabled:opacity-50"
                                  >
                                    {repResendingId === pago.id ? (
                                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                    ) : (
                                      <Send className="w-3.5 h-3.5 text-[#0070c0]" />
                                    )}
                                    Reenviar
                                  </button>
                                </>
                              )}
                            </div>
                          </div>

                          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-slate-600">
                            {pago.saldo_anterior != null && (
                              <span>
                                Saldo Ant.: <strong className="font-mono">{formatCurrency(pago.saldo_anterior)}</strong>
                              </span>
                            )}
                            {pago.saldo_insoluto != null && (
                              <span>
                                Saldo Insoluto: <strong className="font-mono text-slate-900">{formatCurrency(pago.saldo_insoluto)}</strong>
                              </span>
                            )}
                            {pago.referencia && (
                              <span>Ref.: <strong className="font-mono">{pago.referencia}</strong></span>
                            )}
                            {hasStampedRep && (
                              <span className="text-emerald-800 font-semibold flex items-center gap-1">
                                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                                UUID REP: <span className="font-mono">{pago.uuid_complemento}</span>
                              </span>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      </div>
      )}

      {/* Modal Registrar Pago */}
      {isPagoModalOpen && (
        <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm z-[60] flex items-center justify-center animate-in fade-in print:hidden">
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-md overflow-hidden animate-in zoom-in-95 duration-200">
            <div className="p-6 border-b border-slate-100 bg-slate-50/50">
              <h2 className="text-xl font-bold text-slate-800 flex items-center gap-2">
                <DollarSign className="w-5 h-5 text-emerald-600" />
                Registrar Pago
              </h2>
              <p className="text-sm text-slate-500 mt-1">Monto pendiente: <strong className="text-slate-800">{formatCurrency(printData.monto_total - (printData.monto_pagado || 0))}</strong></p>
            </div>
            
            <form onSubmit={async (e) => {
              e.preventDefault();
              setIsLoading(true);
              
              const res = await registrarPagoParcialCxC(editingId!, {
                monto: parseFloat(pagoFormData.monto),
                monto_mxn: printData.es_usa && pagoFormData.monto_mxn ? parseFloat(pagoFormData.monto_mxn) : undefined,
                fecha: new Date(`${pagoFormData.fecha}T${pagoFormData.hora_pago || '12:00'}:00-06:00`),
                hora_pago: pagoFormData.hora_pago || '12:00',
                metodo_pago: pagoFormData.metodo_pago,
                fuente_pago: pagoFormData.metodo_pago,
                forma_pago_sat: pagoFormData.forma_pago_sat,
                comision: pagoFormData.liquidarConComision ? parseFloat(pagoFormData.comision) || 0 : 0,
                liquidarConComision: pagoFormData.liquidarConComision,
                referencia: pagoFormData.referencia
              });
              
              setIsLoading(false);
              if (res.success) {
                setIsPagoModalOpen(false);
                if (res.requiereComplemento && res.pago && activeFactura) {
                  // Abrir directamente el modal REP 2.0 prellenado para este abono de factura PPD
                  const nextIdx = (activeFactura.pagos_parciales?.length || 0);
                  openRepModal(activeFactura, res.pago, nextIdx);
                  showNotification(
                    'Abono registrado en ERP. Completa y timbra ahora el Complemento de Pago (REP 2.0).',
                    'success'
                  );
                } else {
                  setIsModalOpen(false);
                  setEditingId(null);
                  showNotification(
                    pagoFormData.liquidarConComision
                      ? 'Factura liquidada al 100% y comisión de pasarela registrada en Contable.'
                      : 'Pago registrado con éxito. Ingreso creado en módulo contable.',
                    'success'
                  );
                }
              } else {
                showNotification(res.error || 'Error al registrar pago', 'error');
              }
            }} className="p-6 space-y-4">
              
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1">Monto Neto Recibido *</label>
                  <div className="relative">
                    <DollarSign className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input 
                      type="number" 
                      required
                      step="0.01"
                      min="0.01"
                      max={printData.monto_total - (printData.monto_pagado || 0)}
                      value={pagoFormData.monto}
                      onChange={e => {
                        const val = e.target.value;
                        const pend = Math.max(0, Number((printData.monto_total - (printData.monto_pagado || 0)).toFixed(2)));
                        const num = parseFloat(val) || 0;
                        const diff = num > 0 && num < pend ? Number((pend - num).toFixed(2)) : 0;
                        setPagoFormData({
                          ...pagoFormData,
                          monto: val,
                          ...(pagoFormData.liquidarConComision ? { comision: String(diff) } : {}),
                        });
                      }}
                      className="w-full pl-9 pr-4 py-2 border border-slate-200 rounded-xl focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500 outline-none transition-all font-medium"
                    />
                  </div>
                </div>

                {printData.es_usa && (
                  <div>
                    <label className="block text-sm font-medium text-slate-700 mb-1">Monto en Pesos (MXN) *</label>
                    <div className="relative">
                      <DollarSign className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                      <input 
                        type="number" 
                        required
                        step="0.01"
                        min="0.01"
                        value={pagoFormData.monto_mxn}
                        onChange={e => setPagoFormData({...pagoFormData, monto_mxn: e.target.value})}
                        className="w-full pl-9 pr-4 py-2 border border-slate-200 rounded-xl focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500 outline-none transition-all font-medium"
                      />
                    </div>
                  </div>
                )}
                
                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1">Fecha *</label>
                  <input 
                    type="date" 
                    required
                    value={pagoFormData.fecha}
                    onChange={e => setPagoFormData({...pagoFormData, fecha: e.target.value})}
                    className="w-full px-3 py-2 border border-slate-200 rounded-xl focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500 outline-none transition-all text-sm font-medium"
                  />
                </div>

                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1">Hora exacta (SAT)</label>
                  <input 
                    type="time"
                    value={pagoFormData.hora_pago}
                    onChange={e => setPagoFormData({...pagoFormData, hora_pago: e.target.value})}
                    className="w-full px-3 py-2 border border-slate-200 rounded-xl focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500 outline-none transition-all text-sm font-mono font-medium"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1">Fuente / Pasarela *</label>
                  <select 
                    required
                    value={pagoFormData.metodo_pago}
                    onChange={e => {
                      const nextMetodo = e.target.value;
                      setPagoFormData({
                        ...pagoFormData,
                        metodo_pago: nextMetodo,
                        forma_pago_sat: mapFormaPagoTextToSat(nextMetodo),
                      });
                    }}
                    className="w-full px-3 py-2 border border-slate-200 rounded-xl focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500 outline-none transition-all text-sm font-medium bg-white"
                  >
                    <option value="PayPal">PayPal</option>
                    <option value="Transferencia">Transferencia SPEI / Banco</option>
                    <option value="Stripe">Stripe</option>
                    <option value="Mercado Pago">Mercado Pago</option>
                    <option value="Zelle">Zelle</option>
                    <option value="Tarjeta">Tarjeta</option>
                    <option value="Efectivo">Efectivo</option>
                    <option value="Otro">Otro</option>
                  </select>
                </div>

                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1">Forma de Pago SAT</label>
                  <select
                    value={pagoFormData.forma_pago_sat}
                    onChange={e => setPagoFormData({ ...pagoFormData, forma_pago_sat: e.target.value })}
                    className="w-full px-3 py-2 border border-slate-200 rounded-xl focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500 outline-none transition-all text-xs font-medium bg-white"
                  >
                    {SAT_FORMAS_PAGO.filter((fp) => fp.clave !== '99').map((fp) => (
                      <option key={fp.clave} value={fp.clave}>
                        {fp.clave} - {fp.descripcion}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Comisión / Retención de Pasarela (ej. PayPal) */}
              {(() => {
                const pend = Math.max(0, Number((printData.monto_total - (printData.monto_pagado || 0)).toFixed(2)));
                const neto = parseFloat(pagoFormData.monto) || 0;
                const diff = neto > 0 && neto < pend ? Number((pend - neto).toFixed(2)) : 0;
                return (
                  <div className="bg-amber-50/80 border border-amber-200 rounded-xl p-3 space-y-2">
                    <label className="flex items-center gap-2 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={pagoFormData.liquidarConComision}
                        onChange={(e) => {
                          const checked = e.target.checked;
                          setPagoFormData({
                            ...pagoFormData,
                            liquidarConComision: checked,
                            comision: checked && diff > 0 ? String(diff) : pagoFormData.comision,
                          });
                        }}
                        className="w-4 h-4 rounded accent-amber-600"
                      />
                      <span className="text-xs font-bold text-amber-950">
                        Hubo retención / comisión ({pagoFormData.metodo_pago}) — liquidar factura al 100%
                      </span>
                    </label>
                    {pagoFormData.liquidarConComision && (
                      <div className="grid grid-cols-2 gap-2 items-center pt-1">
                        <div>
                          <label className="block text-[10px] font-bold uppercase text-amber-900 mb-0.5">
                            Comisión retenida
                          </label>
                          <input
                            type="number"
                            step="0.01"
                            min="0"
                            value={pagoFormData.comision}
                            onChange={(e) => setPagoFormData({ ...pagoFormData, comision: e.target.value })}
                            className="w-full px-2.5 py-1.5 bg-white border border-amber-300 rounded-lg text-xs font-mono font-bold"
                          />
                        </div>
                        <div className="text-[11px] text-amber-950 leading-snug">
                          Factura abonada: <strong>{formatCurrency(neto + (parseFloat(pagoFormData.comision) || 0))}</strong>
                          <br />
                          <span className="text-emerald-700 font-bold">Neto caja: {formatCurrency(neto)}</span>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })()}

              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">Referencia (Opcional)</label>
                <input 
                  type="text" 
                  value={pagoFormData.referencia}
                  onChange={e => setPagoFormData({...pagoFormData, referencia: e.target.value})}
                  placeholder="# de transacción o comprobante"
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
                  {isLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : 'Confirmar Pago'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal Configurar Recurrencia Automática */}
      {recurrenciaFactura && (
        <div
          className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm z-[75] flex items-center justify-center p-4 animate-in fade-in print:hidden"
          onClick={() => setRecurrenciaFactura(null)}
        >
          <div
            className="bg-white rounded-2xl shadow-2xl w-full max-w-md overflow-hidden border border-slate-200"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-6 py-4 bg-gradient-to-r from-[#00015c] to-[#0070c0] text-white flex items-center justify-between">
              <div>
                <h3 className="text-base font-extrabold flex items-center gap-2">
                  <Repeat className="w-4 h-4 text-[#58b7ff]" />
                  Factura Recurrente Automática
                </h3>
                <p className="text-xs text-blue-100 mt-0.5">
                  {recurrenciaFactura.folio} · {recurrenciaFactura.cliente?.empresa || recurrenciaFactura.cliente?.nombre} · {formatCurrency(recurrenciaFactura.monto_total)}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setRecurrenciaFactura(null)}
                className="p-1.5 rounded-lg hover:bg-white/15 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form
              onSubmit={async (e) => {
                e.preventDefault();
                setIsLoading(true);
                const res = await configurarRecurrenciaFactura(recurrenciaFactura.id, {
                  activa: recurrenciaForm.activa,
                  frecuencia: recurrenciaForm.frecuencia,
                  dia_mes: recurrenciaForm.dia_mes,
                  duracion: recurrenciaForm.duracion,
                  fecha_fin: recurrenciaForm.fecha_fin || null,
                });
                setIsLoading(false);
                if (res.success) {
                  setRecurrenciaFactura(null);
                  showNotification(
                    recurrenciaForm.activa
                      ? `Recurrencia activada: se autogenerará cada día ${recurrenciaForm.dia_mes} (${recurrenciaForm.frecuencia}).`
                      : 'Recurrencia desactivada. Ya no se autogenerará esta factura.',
                    'success'
                  );
                } else {
                  showNotification(res.error || 'Error al guardar recurrencia', 'error');
                }
              }}
              className="p-6 space-y-4"
            >
              {/* Switch ON/OFF */}
              <div className="flex items-center justify-between p-3.5 rounded-xl bg-slate-50 border border-slate-200">
                <div>
                  <div className="text-sm font-bold text-slate-900">Autogenerar periódicamente</div>
                  <div className="text-xs text-slate-500">
                    Desactívalo en cualquier momento cuando el cliente termine su servicio.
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

                  {/* Quick day pills */}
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
                    <label className="block text-xs font-bold text-slate-700 mb-1">Duración de la recurrencia</label>
                    <select
                      value={recurrenciaForm.duracion}
                      onChange={(e) => setRecurrenciaForm({ ...recurrenciaForm, duracion: e.target.value as any })}
                      className="w-full px-3 py-2 border border-slate-200 rounded-xl text-xs font-semibold bg-white"
                    >
                      <option value="INFINITA">Infinita (hasta que yo la apague)</option>
                      <option value="3_MESES">Por 3 ciclos / meses</option>
                      <option value="6_MESES">Por 6 ciclos / meses</option>
                      <option value="12_MESES">Por 12 ciclos / meses</option>
                      <option value="HASTA_FECHA">Hasta una fecha límite específica</option>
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

                  {/* Acción rápida: emitir solo el ciclo de este mes para esta factura */}
                  <div className="rounded-xl border border-blue-200 bg-blue-50/70 p-3 space-y-2">
                    <div className="text-[11px] font-semibold text-[#00015c] leading-snug">
                      ¿Necesitas generar la factura de <strong>este mes ahora</strong> partiendo de esta plantilla (sin disparar las demás recurrentes)?
                    </div>
                    <button
                      type="button"
                      disabled={isRunningRecurrencia || isLoading}
                      onClick={async () => {
                        setIsRunningRecurrencia(true);
                        const res = await generarFacturaRecurrenteIndividualAction(recurrenciaFactura.id);
                        setIsRunningRecurrencia(false);
                        if (res.success) {
                          setRecurrenciaFactura(null);
                          showNotification(res.message || `Factura ${res.folio} generada para este mes.`, 'success');
                        } else {
                          showNotification(res.error || 'No se pudo generar la factura de este mes.', 'error');
                        }
                      }}
                      className="w-full py-2 px-3 rounded-lg bg-white hover:bg-[#00015c] hover:text-white text-[#00015c] border border-[#0070c0]/40 text-xs font-bold transition-colors flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-60"
                    >
                      {isRunningRecurrencia ? (
                        <>
                          <Loader2 className="w-3.5 h-3.5 animate-spin" /> Generando ciclo de este mes...
                        </>
                      ) : (
                        <>
                          <Plus className="w-3.5 h-3.5" /> Generar factura de este mes ahora
                        </>
                      )}
                    </button>
                  </div>
                </>
              )}

              <div className="flex gap-2 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setRecurrenciaFactura(null)}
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

      {/* Modal Timbrado CFDI 4.0 (Cumplimiento SAT México + Claves por Concepto) */}
      {isTimbradoModalOpen && printData && (() => {
        const compatibleUsos = getCompatibleUsosForRegimen(timbradoFormData.regimen_fiscal);
        const monedaCFDI = printData.es_usa ? 'USD' : 'MXN';
        const cfdiValidation = validateCfdi40Payload({
          rfc: timbradoFormData.receptor_rfc,
          razon_social: timbradoFormData.receptor_razon_social,
          codigo_postal: timbradoFormData.receptor_cp,
          regimen_fiscal: timbradoFormData.regimen_fiscal,
          uso_cfdi: timbradoFormData.uso_cfdi,
          metodo_pago: timbradoFormData.metodo_pago,
          forma_pago: timbradoFormData.forma_pago,
          moneda: monedaCFDI,
          tipo_cambio: printData.es_usa ? parseFloat(timbradoFormData.tipo_cambio) || 0 : undefined,
          items: timbradoItems,
        });

        // Cálculo en vivo de Subtotal / IVA 16% / Total
        const previewTotals = timbradoItems.reduce(
          (acc, it) => {
            const lineAmount = (it.cantidad || 1) * (it.precio_unitario || 0);
            const hasIva = it.objeto_imp === '02';
            if (!hasIva) {
              acc.subtotal += lineAmount;
              acc.total += lineAmount;
            } else if (timbradoFormData.iva_incluido) {
              const base = lineAmount / 1.16;
              acc.subtotal += base;
              acc.iva += lineAmount - base;
              acc.total += lineAmount;
            } else {
              const iva = lineAmount * 0.16;
              acc.subtotal += lineAmount;
              acc.iva += iva;
              acc.total += lineAmount + iva;
            }
            return acc;
          },
          { subtotal: 0, iva: 0, total: 0 }
        );

        return (
          <div className="fixed inset-0 bg-slate-900/65 backdrop-blur-sm z-[70] flex items-center justify-center p-4 animate-in fade-in print:hidden">
            <div className="bg-white rounded-2xl shadow-2xl w-full max-w-4xl max-h-[92vh] flex flex-col overflow-hidden border border-slate-200 animate-in zoom-in-95 duration-200">
              {/* Header Movida CFDI 4.0 */}
              <div className="px-6 py-4 bg-gradient-to-r from-[#00015c] to-[#0070c0] text-white flex items-start justify-between gap-4 shrink-0">
                <div>
                  <h2 className="text-lg font-extrabold flex items-center gap-2 flex-wrap">
                    <ShieldCheck className="w-5 h-5 text-[#58b7ff]" />
                    Opciones de Timbrado SAT (CFDI 4.0)
                    {facturapiMode === 'test' && (
                      <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-amber-400 text-amber-950 text-[11px] font-black">
                        <FlaskConical className="w-3.5 h-3.5" /> MODO SANDBOX (PRUEBAS)
                      </span>
                    )}
                    {facturapiMode === 'live' && (
                      <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-emerald-400 text-emerald-950 text-[11px] font-black">
                        PRODUCCIÓN SAT
                      </span>
                    )}
                  </h2>
                  <p className="text-xs text-blue-100 mt-0.5">
                    Folio interno <strong>{printData.folio}</strong> · Emisor: <strong>DESTILOMX (DES170116QX1)</strong> · Moneda: <strong>{monedaCFDI}</strong>
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setIsTimbradoModalOpen(false)}
                  className="p-1.5 rounded-lg hover:bg-white/15 transition-colors cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  setTimbradoError(null);
                  if (!cfdiValidation.valid) {
                    const msg = cfdiValidation.errors[0] || 'Revisa los campos fiscales SAT';
                    setTimbradoError(msg);
                    showNotification(msg, 'error');
                    return;
                  }
                  setIsLoading(true);
                  try {
                    const res = await timbrarFacturaCFDI(editingId!, {
                      uso_cfdi: timbradoFormData.uso_cfdi,
                      regimen_fiscal: timbradoFormData.regimen_fiscal,
                      forma_pago: timbradoFormData.forma_pago,
                      metodo_pago: timbradoFormData.metodo_pago,
                      exportacion: timbradoFormData.exportacion,
                      tipo_cambio: printData.es_usa ? parseFloat(timbradoFormData.tipo_cambio) || null : null,
                      iva_incluido: timbradoFormData.iva_incluido,
                      enviar_al_cliente: timbradoFormData.enviar_al_cliente,
                      receptor: {
                        rfc_taxid: timbradoFormData.receptor_rfc.trim().toUpperCase(),
                        razon_social: timbradoFormData.receptor_razon_social.trim(),
                        codigo_postal: timbradoFormData.receptor_cp.trim(),
                        email: timbradoFormData.receptor_email.trim(),
                      },
                      items: timbradoItems,
                    });

                    if (res.success) {
                      setTimbradoError(null);
                      showNotification('Factura timbrada exitosamente ante el SAT (CFDI 4.0)', 'success');
                      setIsTimbradoModalOpen(false);
                      setIsModalOpen(false);
                      setEditingId(null);
                    } else {
                      const errMsg = res.error || 'Error al timbrar factura ante el SAT';
                      setTimbradoError(errMsg);
                      showNotification(errMsg, 'error');
                    }
                  } catch (err: any) {
                    const errMsg = err?.message || 'Error de conexión al timbrar con Facturapi';
                    setTimbradoError(errMsg);
                    showNotification(errMsg, 'error');
                  } finally {
                    setIsLoading(false);
                  }
                }}
                className="flex-1 overflow-y-auto p-6 space-y-5"
              >
                {/* 1. Datos Fiscales del Receptor (CSF SAT 4.0) */}
                <div className="rounded-2xl border border-slate-200 bg-slate-50/70 p-4 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-xs font-extrabold text-[#00015c] uppercase tracking-wider flex items-center gap-1.5">
                      1. Datos Fiscales del Receptor (Constancia de Situación Fiscal)
                    </h3>
                    <span className="text-[11px] text-slate-500">Se guardan automáticamente en el perfil del cliente</span>
                  </div>

                  {/* Atajo de carga de CSF en PDF/Imagen (guarda permanentemente en el Cliente) */}
                  <CsfUploaderCard
                    mode="compact"
                    clienteId={printData.cliente_id}
                    saveToClient={true}
                    existingUrlCsf={printData.cliente?.url_csf}
                    existingEstatusSat={printData.cliente?.estatus_sat}
                    existingRegimenFiscal={timbradoFormData.regimen_fiscal}
                    onExtracted={(csf: CsfResultPayload) => {
                      setTimbradoError(null);
                      const nextReg = csf.regimen_fiscal || timbradoFormData.regimen_fiscal;
                      const compat = getCompatibleUsosForRegimen(nextReg);
                      const nextUso = isUsoCompatibleWithRegimen(timbradoFormData.uso_cfdi, nextReg)
                        ? timbradoFormData.uso_cfdi
                        : compat[0]?.clave || 'S01';
                      setTimbradoFormData((prev) => ({
                        ...prev,
                        receptor_rfc: csf.rfc,
                        receptor_razon_social: csf.razon_social,
                        receptor_cp: csf.codigo_postal || prev.receptor_cp,
                        receptor_email: prev.receptor_email || csf.correo_constancia || '',
                        regimen_fiscal: nextReg,
                        uso_cfdi: nextUso,
                      }));
                      showNotification(`CSF de ${csf.rfc} cargada y guardada permanentemente en el cliente.`, 'success');
                    }}
                    onRegimenPick={(nextReg) => {
                      const compat = getCompatibleUsosForRegimen(nextReg);
                      const nextUso = isUsoCompatibleWithRegimen(timbradoFormData.uso_cfdi, nextReg)
                        ? timbradoFormData.uso_cfdi
                        : compat[0]?.clave || 'S01';
                      setTimbradoFormData((prev) => ({ ...prev, regimen_fiscal: nextReg, uso_cfdi: nextUso }));
                    }}
                  />

                  <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
                    <div className="md:col-span-3">
                      <label className="block text-xs font-semibold text-slate-700 mb-1">RFC Receptor *</label>
                      <input
                        type="text"
                        required
                        maxLength={13}
                        value={timbradoFormData.receptor_rfc}
                        onChange={(e) => {
                          const rfc = e.target.value.toUpperCase().replace(/[^A-ZÑ&0-9]/g, '');
                          const isGeneric = rfc === 'XAXX010101000' || rfc === 'XEXX010101000';
                          setTimbradoFormData((prev) => ({
                            ...prev,
                            receptor_rfc: rfc,
                            ...(isGeneric ? { regimen_fiscal: '616', uso_cfdi: 'S01' } : {}),
                          }));
                        }}
                        placeholder="Ej: ABC123456T1B"
                        className="w-full px-3 py-2 text-xs font-mono font-bold uppercase border border-slate-200 rounded-xl bg-white focus:border-[#0070c0] focus:ring-2 focus:ring-[#0070c0]/20 outline-none"
                      />
                    </div>

                    <div className="md:col-span-5">
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        Razón Social / Nombre (sin S.A. de C.V.) *
                      </label>
                      <input
                        type="text"
                        required
                        value={timbradoFormData.receptor_razon_social}
                        onChange={(e) =>
                          setTimbradoFormData({ ...timbradoFormData, receptor_razon_social: e.target.value })
                        }
                        placeholder="EXACTO COMO EN LA CSF (MAYÚSCULAS)"
                        className="w-full px-3 py-2 text-xs font-semibold border border-slate-200 rounded-xl bg-white focus:border-[#0070c0] focus:ring-2 focus:ring-[#0070c0]/20 outline-none"
                      />
                      {hasCorporateSuffixWarning(timbradoFormData.receptor_razon_social) && (
                        <p className="text-[11px] text-amber-700 mt-1 flex items-center gap-1">
                          <Info className="w-3 h-3 shrink-0" />
                          SAT 4.0 enviará: <strong className="font-mono">{normalizeLegalNameForSAT(timbradoFormData.receptor_razon_social)}</strong>
                        </p>
                      )}
                    </div>

                    <div className="md:col-span-2">
                      <label className="block text-xs font-semibold text-slate-700 mb-1">C.P. Fiscal *</label>
                      <input
                        type="text"
                        required
                        maxLength={5}
                        value={timbradoFormData.receptor_cp}
                        onChange={(e) =>
                          setTimbradoFormData({
                            ...timbradoFormData,
                            receptor_cp: e.target.value.replace(/\D/g, '').slice(0, 5),
                          })
                        }
                        placeholder="03810"
                        className="w-full px-3 py-2 text-xs font-mono font-bold border border-slate-200 rounded-xl bg-white focus:border-[#0070c0] focus:ring-2 focus:ring-[#0070c0]/20 outline-none"
                      />
                    </div>

                    <div className="md:col-span-2">
                      <label className="block text-xs font-semibold text-slate-700 mb-1">Correo envío</label>
                      <input
                        type="email"
                        value={timbradoFormData.receptor_email}
                        onChange={(e) =>
                          setTimbradoFormData({ ...timbradoFormData, receptor_email: e.target.value })
                        }
                        placeholder="cliente@..."
                        className="w-full px-3 py-2 text-xs border border-slate-200 rounded-xl bg-white focus:border-[#0070c0] focus:ring-2 focus:ring-[#0070c0]/20 outline-none"
                      />
                    </div>
                  </div>
                </div>

                {/* 2. Datos del Comprobante y Reglas de Pago SAT 4.0 */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div className="rounded-2xl border border-slate-200 p-4 space-y-3 bg-white">
                    <h3 className="text-xs font-extrabold text-[#00015c] uppercase tracking-wider border-b border-slate-100 pb-2">
                      2. Datos del Comprobante
                    </h3>

                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">Régimen Fiscal (Receptor) *</label>
                      <select
                        required
                        value={timbradoFormData.regimen_fiscal}
                        onChange={(e) => {
                          const nextReg = e.target.value;
                          const compat = getCompatibleUsosForRegimen(nextReg);
                          const nextUso = isUsoCompatibleWithRegimen(timbradoFormData.uso_cfdi, nextReg)
                            ? timbradoFormData.uso_cfdi
                            : compat[0]?.clave || 'S01';
                          setTimbradoFormData({
                            ...timbradoFormData,
                            regimen_fiscal: nextReg,
                            uso_cfdi: nextUso,
                          });
                        }}
                        className="w-full px-3 py-2 text-xs font-medium border border-slate-200 rounded-xl bg-white focus:ring-2 focus:ring-[#0070c0]/20 focus:border-[#0070c0] outline-none"
                      >
                        {SAT_REGIMENES_FISCALES.map((r) => (
                          <option key={r.clave} value={r.clave}>
                            {r.clave} - {r.descripcion}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        Uso de CFDI * <span className="text-[10px] font-normal text-emerald-700">(filtrado compatible con régimen {timbradoFormData.regimen_fiscal})</span>
                      </label>
                      <select
                        required
                        value={timbradoFormData.uso_cfdi}
                        onChange={(e) => setTimbradoFormData({ ...timbradoFormData, uso_cfdi: e.target.value })}
                        className="w-full px-3 py-2 text-xs font-medium border border-slate-200 rounded-xl bg-white focus:ring-2 focus:ring-[#0070c0]/20 focus:border-[#0070c0] outline-none"
                      >
                        {compatibleUsos.map((u) => (
                          <option key={u.clave} value={u.clave}>
                            {u.clave} - {u.descripcion}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">Exportación (CFDI 4.0)</label>
                      <select
                        value={timbradoFormData.exportacion}
                        onChange={(e) => setTimbradoFormData({ ...timbradoFormData, exportacion: e.target.value })}
                        className="w-full px-3 py-2 text-xs font-medium border border-slate-200 rounded-xl bg-white focus:ring-2 focus:ring-[#0070c0]/20 focus:border-[#0070c0] outline-none"
                      >
                        {SAT_EXPORTACION.map((exp) => (
                          <option key={exp.clave} value={exp.clave}>
                            {exp.descripcion}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  <div className="rounded-2xl border border-slate-200 p-4 space-y-3 bg-white">
                    <h3 className="text-xs font-extrabold text-[#00015c] uppercase tracking-wider border-b border-slate-100 pb-2">
                      3. Método y Forma de Pago
                    </h3>

                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">Método de Pago *</label>
                      <select
                        required
                        value={timbradoFormData.metodo_pago}
                        onChange={(e) => {
                          const nextMethod = e.target.value;
                          const nextForma =
                            nextMethod === 'PPD'
                              ? '99'
                              : timbradoFormData.forma_pago === '99'
                                ? '03'
                                : timbradoFormData.forma_pago;
                          setTimbradoFormData({
                            ...timbradoFormData,
                            metodo_pago: nextMethod,
                            forma_pago: nextForma,
                          });
                        }}
                        className="w-full px-3 py-2 text-xs font-medium border border-slate-200 rounded-xl bg-white focus:ring-2 focus:ring-[#0070c0]/20 focus:border-[#0070c0] outline-none"
                      >
                        {SAT_METODOS_PAGO.map((m) => (
                          <option key={m.clave} value={m.clave}>
                            {m.descripcion}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">Forma de Pago *</label>
                      <select
                        required
                        disabled={timbradoFormData.metodo_pago === 'PPD'}
                        value={timbradoFormData.forma_pago}
                        onChange={(e) => setTimbradoFormData({ ...timbradoFormData, forma_pago: e.target.value })}
                        className="w-full px-3 py-2 text-xs font-medium border border-slate-200 rounded-xl bg-white focus:ring-2 focus:ring-[#0070c0]/20 focus:border-[#0070c0] outline-none disabled:bg-slate-50 disabled:text-slate-600"
                      >
                        {SAT_FORMAS_PAGO.filter((fp) =>
                          timbradoFormData.metodo_pago === 'PPD' ? fp.clave === '99' : fp.clave !== '99'
                        ).map((fp) => (
                          <option key={fp.clave} value={fp.clave}>
                            {fp.clave} - {fp.descripcion}
                          </option>
                        ))}
                      </select>
                      <p className="text-[11px] text-slate-500 mt-1">
                        {timbradoFormData.metodo_pago === 'PPD'
                          ? 'Regla SAT: PPD exige Forma 99 (Por definir) y emitir REP al cobrar.'
                          : 'Regla SAT: PUE requiere forma real (ej. 03 SPEI o 31 PayPal/Stripe).'}
                      </p>
                    </div>

                    {printData.es_usa && (
                      <div>
                        <label className="block text-xs font-semibold text-slate-700 mb-1">Tipo de Cambio DOF (MXN por 1 USD) *</label>
                        <input
                          type="number"
                          step="0.0001"
                          min="1"
                          required
                          value={timbradoFormData.tipo_cambio}
                          onChange={(e) => setTimbradoFormData({ ...timbradoFormData, tipo_cambio: e.target.value })}
                          className="w-full px-3 py-2 text-xs font-mono font-bold border border-slate-200 rounded-xl bg-white focus:border-[#0070c0] outline-none"
                        />
                      </div>
                    )}
                  </div>
                </div>

                {/* 4. Claves SAT por Concepto (Multi-producto) */}
                <div className="rounded-2xl border border-[#0070c0]/25 bg-gradient-to-br from-[#00015c]/[0.02] to-[#0070c0]/[0.04] p-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h3 className="text-xs font-extrabold text-[#00015c] uppercase tracking-wider flex items-center gap-1.5">
                        <Package className="w-4 h-4 text-[#0070c0]" />
                        4. Claves SAT por Concepto ({timbradoItems.length} {timbradoItems.length === 1 ? 'servicio' : 'servicios'})
                      </h3>
                      <p className="text-[11px] text-slate-500 mt-0.5">
                        Cada concepto lleva su propia Clave SAT, Unidad y Objeto de Impuesto al timbrar ante Facturapi.
                      </p>
                    </div>

                    {/* Toggle +16% IVA vs IVA Incluido */}
                    <div className="inline-flex rounded-xl bg-white border border-slate-200 p-0.5 shadow-xs">
                      <button
                        type="button"
                        onClick={() => setTimbradoFormData({ ...timbradoFormData, iva_incluido: false })}
                        className={`px-3 py-1.5 rounded-lg text-[11px] font-bold transition-colors cursor-pointer ${
                          !timbradoFormData.iva_incluido
                            ? 'bg-[#00015c] text-white'
                            : 'text-slate-600 hover:bg-slate-50'
                        }`}
                      >
                        Precio + 16% IVA
                      </button>
                      <button
                        type="button"
                        onClick={() => setTimbradoFormData({ ...timbradoFormData, iva_incluido: true })}
                        className={`px-3 py-1.5 rounded-lg text-[11px] font-bold transition-colors cursor-pointer ${
                          timbradoFormData.iva_incluido
                            ? 'bg-[#00015c] text-white'
                            : 'text-slate-600 hover:bg-slate-50'
                        }`}
                      >
                        IVA ya incluido
                      </button>
                    </div>
                  </div>

                  <div className="space-y-2.5">
                    {timbradoItems.map((it, idx) => {
                      const lineBase = (it.cantidad || 1) * (it.precio_unitario || 0);
                      return (
                        <div
                          key={`${it.id || 'row'}-${idx}`}
                          className="bg-white rounded-xl border border-slate-200 p-3 space-y-2.5 shadow-xs"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="min-w-0">
                              <span className="text-[10px] font-extrabold uppercase tracking-wider text-[#0070c0] mr-2">
                                Concepto #{idx + 1}
                              </span>
                              <span className="text-xs font-bold text-slate-800">{it.descripcion}</span>
                              {it.detalle && (
                                <span className="text-[11px] text-slate-500 ml-1.5">({it.detalle})</span>
                              )}
                            </div>
                            <div className="text-xs font-mono font-bold text-slate-700 shrink-0">
                              {it.cantidad} × {formatCurrency(it.precio_unitario)} ={' '}
                              <span className="text-[#00015c]">{formatCurrency(lineBase)}</span>
                            </div>
                          </div>

                          <div className="grid grid-cols-1 md:grid-cols-12 gap-2.5 items-end">
                            <div className="md:col-span-6">
                              <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                                Clave SAT Producto/Servicio (8 dígitos) *
                              </label>
                              <SatClaveSelector
                                compact
                                value={it.clave_prod_serv}
                                onChange={(clave, suggestedUnit) => {
                                  setTimbradoItems((prev) =>
                                    prev.map((row, rIdx) =>
                                      rIdx === idx
                                        ? {
                                            ...row,
                                            clave_prod_serv: clave,
                                            ...(suggestedUnit ? { clave_unidad: suggestedUnit } : {}),
                                          }
                                        : row
                                    )
                                  );
                                }}
                              />
                            </div>
                            <div className="md:col-span-3">
                              <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                                Unidad SAT *
                              </label>
                              <select
                                value={it.clave_unidad}
                                onChange={(e) =>
                                  setTimbradoItems((prev) =>
                                    prev.map((row, rIdx) =>
                                      rIdx === idx ? { ...row, clave_unidad: e.target.value } : row
                                    )
                                  )
                                }
                                className="w-full px-2.5 py-1.5 text-xs font-semibold border border-slate-200 rounded-xl bg-white outline-none focus:border-[#0070c0]"
                              >
                                {SAT_CLAVES_UNIDAD.map((u) => (
                                  <option key={u.clave} value={u.clave}>
                                    {u.clave} · {u.abrev} ({u.nombre})
                                  </option>
                                ))}
                              </select>
                            </div>
                            <div className="md:col-span-3">
                              <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                                Objeto de Impuesto *
                              </label>
                              <select
                                value={it.objeto_imp}
                                onChange={(e) =>
                                  setTimbradoItems((prev) =>
                                    prev.map((row, rIdx) =>
                                      rIdx === idx ? { ...row, objeto_imp: e.target.value } : row
                                    )
                                  )
                                }
                                className="w-full px-2.5 py-1.5 text-xs font-semibold border border-slate-200 rounded-xl bg-white outline-none focus:border-[#0070c0]"
                              >
                                {SAT_OBJETO_IMP.map((o) => (
                                  <option key={o.clave} value={o.clave}>
                                    {o.clave} — {o.clave === '02' ? 'Sí objeto (IVA 16%)' : o.clave === '01' ? 'No objeto' : o.descripcion}
                                  </option>
                                ))}
                              </select>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  {/* Resumen de Importes a Timbrar */}
                  <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-[#0070c0]/15">
                    <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-700 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={timbradoFormData.enviar_al_cliente}
                        onChange={(e) =>
                          setTimbradoFormData({ ...timbradoFormData, enviar_al_cliente: e.target.checked })
                        }
                        className="w-4 h-4 rounded accent-[#0070c0]"
                      />
                      <Mail className="w-3.5 h-3.5 text-[#0070c0]" />
                      Enviar PDF + XML automáticamente por correo al cliente
                    </label>

                    <div className="flex items-center gap-4 text-xs bg-white px-4 py-2 rounded-xl border border-slate-200 shadow-xs">
                      <div>
                        <span className="text-slate-500">Subtotal:</span>{' '}
                        <strong className="font-mono text-slate-800">{formatCurrency(previewTotals.subtotal)}</strong>
                      </div>
                      <div>
                        <span className="text-slate-500">IVA 16%:</span>{' '}
                        <strong className="font-mono text-slate-800">{formatCurrency(previewTotals.iva)}</strong>
                      </div>
                      <div className="pl-3 border-l border-slate-200">
                        <span className="text-slate-500">Total CFDI:</span>{' '}
                        <strong className="font-mono text-sm text-[#00015c]">
                          {formatCurrency(previewTotals.total)} {monedaCFDI}
                        </strong>
                      </div>
                    </div>
                  </div>
                </div>

                {/* 5. Semáforo de Validación SAT CFDI 4.0 */}
                {!cfdiValidation.valid ? (
                  <div className="rounded-xl border border-red-200 bg-red-50 p-3.5 space-y-1.5">
                    <div className="text-xs font-extrabold text-red-800 flex items-center gap-1.5">
                      <AlertCircle className="w-4 h-4 shrink-0" />
                      Requisitos SAT CFDI 4.0 pendientes ({cfdiValidation.errors.length})
                    </div>
                    <ul className="list-disc pl-5 text-xs text-red-700 space-y-0.5">
                      {cfdiValidation.errors.map((err, i) => (
                        <li key={i}>{err}</li>
                      ))}
                    </ul>
                  </div>
                ) : (
                  <div className="rounded-xl border border-emerald-200 bg-emerald-50/80 p-3 space-y-1">
                    <div className="text-xs font-extrabold text-emerald-800 flex items-center gap-1.5">
                      <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-600" />
                      Cumplimiento SAT CFDI 4.0 verificado — Listo para timbrar ante Facturapi
                    </div>
                    {cfdiValidation.warnings.length > 0 && (
                      <ul className="list-disc pl-5 text-[11px] text-amber-800 space-y-0.5">
                        {cfdiValidation.warnings.map((w, i) => (
                          <li key={i}>{w}</li>
                        ))}
                      </ul>
                    )}
                  </div>
                )}

                {timbradoError && (
                  <div className="rounded-xl border-2 border-red-300 bg-red-50 p-3.5 space-y-1.5 animate-in fade-in">
                    <div className="flex items-start justify-between gap-2">
                      <div className="text-xs font-extrabold text-red-800 flex items-center gap-1.5">
                        <AlertCircle className="w-4 h-4 shrink-0 text-red-600" />
                        Rechazo al timbrar ante el SAT / Facturapi
                      </div>
                      <button
                        type="button"
                        onClick={() => setTimbradoError(null)}
                        className="text-red-500 hover:text-red-700 p-0.5 cursor-pointer"
                        aria-label="Ocultar error"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                    <p className="text-xs font-semibold text-red-900 leading-relaxed">{timbradoError}</p>
                    {/c[oó]digo postal|raz[oó]n social|r[eé]gimen|rfc/i.test(timbradoError) && (
                      <p className="text-[11px] text-red-700 bg-white/80 border border-red-200 rounded-lg px-2.5 py-1.5">
                        <strong>Tip SAT CFDI 4.0:</strong> En Producción el SAT valida exactamente RFC, Razón Social, C.P. y Régimen contra el padrón vigente. Solicita al cliente su <strong>Constancia de Situación Fiscal actualizada</strong> y súbela en la Sección 1 para corregir los datos automáticamente.
                      </p>
                    )}
                  </div>
                )}

                <div className="flex gap-3 pt-2 border-t border-slate-100">
                  <button
                    type="button"
                    onClick={() => setIsTimbradoModalOpen(false)}
                    className="flex-1 px-4 py-2.5 text-slate-600 bg-slate-100 hover:bg-slate-200 rounded-xl font-semibold text-sm transition-colors cursor-pointer"
                  >
                    Cancelar
                  </button>
                  <button
                    type="submit"
                    disabled={isLoading || !cfdiValidation.valid}
                    className="flex-1 px-4 py-2.5 text-white bg-gradient-to-r from-[#00015c] to-[#0070c0] hover:opacity-95 rounded-xl font-bold text-sm transition-all shadow-lg shadow-[#00015c]/25 disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-2 cursor-pointer"
                  >
                    {isLoading ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin" /> Timbrando ante el SAT...
                      </>
                    ) : (
                      <>
                        <ShieldCheck className="w-4 h-4" /> Confirmar y Timbrar CFDI 4.0
                      </>
                    )}
                  </button>
                </div>
              </form>
            </div>
          </div>
        );
      })()}

      {/* Modal Timbrar Complemento de Pago (REP 2.0 / CFDI Tipo P) */}
      {repTargetPago && repTargetFactura && (() => {
        const abonoNum = parseFloat(repFormData.monto_pagado) || 0;
        const saldoAntNum = parseFloat(repFormData.saldo_anterior) || 0;
        const saldoInsNum = Math.max(0, Number((saldoAntNum - abonoNum).toFixed(2)));
        const aplicaIva = repFormData.objeto_imp_dr === '02';
        const baseIvaCalc = aplicaIva ? Number((abonoNum / 1.16).toFixed(2)) : abonoNum;
        const ivaCalc = aplicaIva ? Number((abonoNum - baseIvaCalc).toFixed(2)) : 0;
        const monedaRep = repTargetFactura.es_usa ? 'USD' : 'MXN';

        return (
          <div
            className="fixed inset-0 bg-slate-900/65 backdrop-blur-sm z-[80] flex items-center justify-center p-4 animate-in fade-in print:hidden"
            onClick={() => setRepTargetPago(null)}
          >
            <div
              className="bg-white rounded-2xl shadow-2xl w-full max-w-2xl max-h-[92vh] flex flex-col overflow-hidden border border-slate-200 animate-in zoom-in-95 duration-200"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="px-6 py-4 bg-gradient-to-r from-[#00015c] to-[#0070c0] text-white flex items-start justify-between gap-4 shrink-0">
                <div>
                  <h2 className="text-lg font-extrabold flex items-center gap-2 flex-wrap">
                    <Receipt className="w-5 h-5 text-[#58b7ff]" />
                    Timbrar Complemento de Pago (REP 2.0)
                    {facturapiMode === 'test' && (
                      <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-amber-400 text-amber-950 text-[11px] font-black">
                        <FlaskConical className="w-3.5 h-3.5" /> SANDBOX
                      </span>
                    )}
                  </h2>
                  <p className="text-xs text-blue-100 mt-0.5">
                    Factura PPD <strong>{repTargetFactura.folio_fiscal || repTargetFactura.folio}</strong> ·{' '}
                    <strong>{repTargetFactura.cliente?.empresa || repTargetFactura.cliente?.nombre}</strong>
                  </p>
                  <p className="text-[10px] font-mono text-blue-200 mt-0.5">
                    UUID Factura PPD: {repTargetFactura.uuid_sat}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setRepTargetPago(null)}
                  className="p-1.5 rounded-lg hover:bg-white/15 cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  setRepError(null);
                  setIsLoading(true);
                  try {
                    const res = await timbrarComplementoPagoREP(repTargetPago.id, {
                      fecha_pago: repFormData.fecha_pago,
                      hora_pago: repFormData.hora_pago,
                      forma_pago_sat: repFormData.forma_pago_sat,
                      monto_pagado: abonoNum,
                      num_parcialidad: parseInt(repFormData.num_parcialidad, 10) || 1,
                      saldo_anterior: saldoAntNum,
                      num_operacion: repFormData.num_operacion,
                      tipo_cambio: repTargetFactura.es_usa ? parseFloat(repFormData.tipo_cambio) || null : null,
                      objeto_imp_dr: repFormData.objeto_imp_dr,
                      rfc_emisor_cta_ord: repFormData.rfc_emisor_cta_ord || undefined,
                      nom_banco_ord_ext: repFormData.nom_banco_ord_ext || undefined,
                      cta_ordenante: repFormData.cta_ordenante || undefined,
                      rfc_emisor_cta_ben: repFormData.rfc_emisor_cta_ben || undefined,
                      cta_beneficiario: repFormData.cta_beneficiario || undefined,
                      enviar_al_cliente: repFormData.enviar_al_cliente,
                      email_cliente: repFormData.email_cliente,
                    });
                    if (res.success) {
                      setRepError(null);
                      setRepTargetPago(null);
                      setRepTargetFactura(null);
                      showNotification(
                        `Complemento de Pago (REP 2.0) Parcialidad #${repFormData.num_parcialidad} timbrado y archivado en el historial de la factura.`,
                        'success'
                      );
                    } else {
                      const errMsg = res.error || 'Error al timbrar el Complemento de Pago';
                      setRepError(errMsg);
                      showNotification(errMsg, 'error');
                    }
                  } catch (err: any) {
                    const errMsg = err?.message || 'Error de conexión al timbrar el Complemento de Pago';
                    setRepError(errMsg);
                    showNotification(errMsg, 'error');
                  } finally {
                    setIsLoading(false);
                  }
                }}
                className="flex-1 overflow-y-auto p-6 space-y-5"
              >
                {/* Resumen visual de saldos (SAT DoctoRelacionado) */}
                <div className="grid grid-cols-3 gap-3 bg-slate-50 border border-slate-200 rounded-2xl p-3.5 text-center">
                  <div>
                    <div className="text-[10px] font-bold uppercase text-slate-500">Saldo Anterior</div>
                    <div className="text-base font-mono font-extrabold text-slate-800 mt-0.5">
                      {formatCurrency(saldoAntNum)}
                    </div>
                  </div>
                  <div className="border-x border-slate-200">
                    <div className="text-[10px] font-bold uppercase text-emerald-700">Abono (Parcialidad #{repFormData.num_parcialidad})</div>
                    <div className="text-base font-mono font-extrabold text-emerald-700 mt-0.5">
                      {formatCurrency(abonoNum)} {monedaRep}
                    </div>
                  </div>
                  <div>
                    <div className="text-[10px] font-bold uppercase text-[#00015c]">Saldo Insoluto</div>
                    <div className="text-base font-mono font-extrabold text-[#00015c] mt-0.5">
                      {formatCurrency(saldoInsNum)}
                    </div>
                  </div>
                </div>

                {/* Fecha, Hora y Forma de Pago SAT */}
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">Fecha exacta del pago *</label>
                    <input
                      type="date"
                      required
                      value={repFormData.fecha_pago}
                      onChange={(e) => setRepFormData({ ...repFormData, fecha_pago: e.target.value })}
                      className="w-full px-3 py-2 text-xs font-semibold border border-slate-200 rounded-xl bg-white focus:border-[#0070c0] outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">Hora exacta del pago *</label>
                    <input
                      type="time"
                      required
                      value={repFormData.hora_pago}
                      onChange={(e) => setRepFormData({ ...repFormData, hora_pago: e.target.value })}
                      className="w-full px-3 py-2 text-xs font-mono font-semibold border border-slate-200 rounded-xl bg-white focus:border-[#0070c0] outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">Parcialidad # *</label>
                    <input
                      type="number"
                      min={1}
                      required
                      value={repFormData.num_parcialidad}
                      onChange={(e) => setRepFormData({ ...repFormData, num_parcialidad: e.target.value })}
                      className="w-full px-3 py-2 text-xs font-mono font-bold border border-slate-200 rounded-xl bg-white focus:border-[#0070c0] outline-none"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">Forma de Pago SAT *</label>
                    <select
                      required
                      value={repFormData.forma_pago_sat}
                      onChange={(e) => setRepFormData({ ...repFormData, forma_pago_sat: e.target.value })}
                      className="w-full px-3 py-2 text-xs font-semibold border border-slate-200 rounded-xl bg-white focus:border-[#0070c0] outline-none"
                    >
                      {SAT_FORMAS_PAGO.filter((fp) => fp.clave !== '99').map((fp) => (
                        <option key={fp.clave} value={fp.clave}>
                          {fp.clave} - {fp.descripcion}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">Núm. de Operación / Rastreo SPEI</label>
                    <input
                      type="text"
                      value={repFormData.num_operacion}
                      onChange={(e) => setRepFormData({ ...repFormData, num_operacion: e.target.value })}
                      placeholder="Clave de rastreo, folio banco o referencia"
                      className="w-full px-3 py-2 text-xs font-mono border border-slate-200 rounded-xl bg-white focus:border-[#0070c0] outline-none"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">Saldo Anterior *</label>
                    <input
                      type="number"
                      step="0.01"
                      min="0.01"
                      required
                      value={repFormData.saldo_anterior}
                      onChange={(e) => setRepFormData({ ...repFormData, saldo_anterior: e.target.value })}
                      className="w-full px-3 py-2 text-xs font-mono font-bold border border-slate-200 rounded-xl bg-white focus:border-[#0070c0] outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">Importe Abonado *</label>
                    <input
                      type="number"
                      step="0.01"
                      min="0.01"
                      required
                      value={repFormData.monto_pagado}
                      onChange={(e) => setRepFormData({ ...repFormData, monto_pagado: e.target.value })}
                      className="w-full px-3 py-2 text-xs font-mono font-bold border border-slate-200 rounded-xl bg-white focus:border-[#0070c0] outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">Objeto de Impuesto (REP 2.0)</label>
                    <select
                      value={repFormData.objeto_imp_dr}
                      onChange={(e) => setRepFormData({ ...repFormData, objeto_imp_dr: e.target.value })}
                      className="w-full px-3 py-2 text-xs font-semibold border border-slate-200 rounded-xl bg-white focus:border-[#0070c0] outline-none"
                    >
                      <option value="02">02 - Sí objeto (Desglose IVA 16%)</option>
                      <option value="01">01 - No objeto de impuesto</option>
                    </select>
                  </div>
                </div>

                {aplicaIva && (
                  <div className="rounded-xl bg-blue-50/70 border border-blue-200 px-3.5 py-2 text-xs text-[#00015c] flex flex-wrap items-center justify-between gap-2">
                    <span>Desglose proporcional IVA 16% (obligatorio REP 2.0):</span>
                    <span className="font-mono font-bold">
                      Base: {formatCurrency(baseIvaCalc)} + IVA 16%: {formatCurrency(ivaCalc)} = {formatCurrency(abonoNum)}
                    </span>
                  </div>
                )}

                {repTargetFactura.es_usa && (
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">Tipo de Cambio DOF del día del pago *</label>
                    <input
                      type="number"
                      step="0.0001"
                      min="1"
                      required
                      value={repFormData.tipo_cambio}
                      onChange={(e) => setRepFormData({ ...repFormData, tipo_cambio: e.target.value })}
                      className="w-full sm:w-1/2 px-3 py-2 text-xs font-mono font-bold border border-slate-200 rounded-xl bg-white focus:border-[#0070c0] outline-none"
                    />
                  </div>
                )}

                {/* Datos bancarios opcionales */}
                <div className="border border-slate-200 rounded-xl overflow-hidden">
                  <button
                    type="button"
                    onClick={() => setRepShowBankFields((prev) => !prev)}
                    className="w-full px-3.5 py-2.5 bg-slate-50 hover:bg-slate-100 text-xs font-bold text-slate-700 flex items-center justify-between cursor-pointer"
                  >
                    <span>Datos Bancarios Ordenante / Beneficiario (Opcionales SAT)</span>
                    <ChevronDown className={`w-4 h-4 transition-transform ${repShowBankFields ? 'rotate-180' : ''}`} />
                  </button>
                  {repShowBankFields && (
                    <div className="p-3.5 space-y-3 bg-white border-t border-slate-100">
                      <p className="text-[11px] text-slate-500">
                        Estos datos son <strong>opcionales</strong> ante el SAT. Si la captura del banco viene enmascarada con asteriscos (ej. <span className="font-mono">65**2406</span>), déjalos en blanco para evitar rechazos.
                      </p>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div>
                          <label className="block text-[11px] font-semibold text-slate-600 mb-1">RFC Banco Ordenante</label>
                          <input
                            type="text"
                            value={repFormData.rfc_emisor_cta_ord}
                            onChange={(e) => setRepFormData({ ...repFormData, rfc_emisor_cta_ord: e.target.value.toUpperCase() })}
                            placeholder="Ej: BSM970519DU8 / BBA830831LJ2"
                            className="w-full px-2.5 py-1.5 text-xs font-mono border border-slate-200 rounded-lg outline-none focus:border-[#0070c0]"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] font-semibold text-slate-600 mb-1">Cuenta Ordenante (sin asteriscos)</label>
                          <input
                            type="text"
                            value={repFormData.cta_ordenante}
                            onChange={(e) => setRepFormData({ ...repFormData, cta_ordenante: e.target.value })}
                            placeholder="10 a 18 dígitos completos"
                            className="w-full px-2.5 py-1.5 text-xs font-mono border border-slate-200 rounded-lg outline-none focus:border-[#0070c0]"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] font-semibold text-slate-600 mb-1">RFC Banco Beneficiario (Movida)</label>
                          <input
                            type="text"
                            value={repFormData.rfc_emisor_cta_ben}
                            onChange={(e) => setRepFormData({ ...repFormData, rfc_emisor_cta_ben: e.target.value.toUpperCase() })}
                            placeholder="Ej: BNM840515VB1 / BBA830831LJ2"
                            className="w-full px-2.5 py-1.5 text-xs font-mono border border-slate-200 rounded-lg outline-none focus:border-[#0070c0]"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] font-semibold text-slate-600 mb-1">Cuenta Beneficiario (sin asteriscos)</label>
                          <input
                            type="text"
                            value={repFormData.cta_beneficiario}
                            onChange={(e) => setRepFormData({ ...repFormData, cta_beneficiario: e.target.value })}
                            placeholder="CLABE (18 dígitos) o cuenta completa"
                            className="w-full px-2.5 py-1.5 text-xs font-mono border border-slate-200 rounded-lg outline-none focus:border-[#0070c0]"
                          />
                        </div>
                        <div className="sm:col-span-2">
                          <label className="block text-[11px] font-semibold text-slate-600 mb-1">Nombre Banco Extranjero (solo si RFC ordenante es XEXX010101000)</label>
                          <input
                            type="text"
                            value={repFormData.nom_banco_ord_ext}
                            onChange={(e) => setRepFormData({ ...repFormData, nom_banco_ord_ext: e.target.value })}
                            placeholder="Ej: Bank of America / Wells Fargo"
                            className="w-full px-2.5 py-1.5 text-xs border border-slate-200 rounded-lg outline-none focus:border-[#0070c0]"
                          />
                        </div>
                      </div>
                    </div>
                  )}
                </div>

                {/* Envío por correo */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-center pt-1">
                  <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-700 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={repFormData.enviar_al_cliente}
                      onChange={(e) => setRepFormData({ ...repFormData, enviar_al_cliente: e.target.checked })}
                      className="w-4 h-4 rounded accent-[#0070c0]"
                    />
                    <Mail className="w-3.5 h-3.5 text-[#0070c0]" />
                    Enviar PDF + XML del REP al cliente
                  </label>
                  <input
                    type="email"
                    value={repFormData.email_cliente}
                    onChange={(e) => setRepFormData({ ...repFormData, email_cliente: e.target.value })}
                    placeholder="correo@cliente.com"
                    className="w-full px-3 py-1.5 text-xs border border-slate-200 rounded-xl bg-white focus:border-[#0070c0] outline-none"
                  />
                </div>

                {repError && (
                  <div className="rounded-xl border-2 border-red-300 bg-red-50 p-3.5 space-y-1 animate-in fade-in">
                    <div className="flex items-start justify-between gap-2">
                      <div className="text-xs font-extrabold text-red-800 flex items-center gap-1.5">
                        <AlertCircle className="w-4 h-4 shrink-0 text-red-600" />
                        Rechazo al timbrar Complemento de Pago (REP 2.0)
                      </div>
                      <button
                        type="button"
                        onClick={() => setRepError(null)}
                        className="text-red-500 hover:text-red-700 p-0.5 cursor-pointer"
                        aria-label="Ocultar error"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                    <p className="text-xs font-semibold text-red-900 leading-relaxed">{repError}</p>
                  </div>
                )}

                <div className="flex gap-3 pt-3 border-t border-slate-100">
                  <button
                    type="button"
                    onClick={() => setRepTargetPago(null)}
                    className="flex-1 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-sm font-semibold cursor-pointer"
                  >
                    Más tarde
                  </button>
                  <button
                    type="submit"
                    disabled={isLoading || abonoNum <= 0 || saldoAntNum + 0.05 < abonoNum}
                    className="flex-1 py-2.5 rounded-xl bg-gradient-to-r from-[#00015c] to-[#0070c0] hover:opacity-95 text-white text-sm font-bold flex items-center justify-center gap-2 shadow-lg shadow-[#00015c]/25 cursor-pointer disabled:opacity-50"
                  >
                    {isLoading ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin" /> Timbrando REP 2.0...
                      </>
                    ) : (
                      <>
                        <ShieldCheck className="w-4 h-4" /> Confirmar y Timbrar REP 2.0
                      </>
                    )}
                  </button>
                </div>
              </form>
            </div>
          </div>
        );
      })()}

      {/* Bloque imprimible de factura (oculto en pantalla) */}
      <div className="hidden print:block p-0 print-invoice-wrapper">
        {printData && (
          printData.es_usa ? (
            <div className="usa-invoice text-[12px] leading-tight font-sans text-black">
              {/* Header */}
              <div className="flex justify-between items-start mb-6">
                 <div>
                   <img src="/logo.png" className="h-24 w-auto object-contain mb-4" alt="Movida TCI" onError={(e) => e.currentTarget.style.display = 'none'} />
                   <p><strong className="text-sm">Movida TCI</strong></p>
                   <p>Illinois 27, Ofic 602.</p>
                   <p>Napoles, Benito Juarez</p>
                   <p>Ciudad de México, México.C.P.03810</p>
                   <p>Teléfono: + 52 55 1069 4443</p>
                   <p>RFC: DES170116QX1</p>
                   <p className="text-blue-500 underline mt-1">www.movidatci.mx</p>
                 </div>
                 <div className="border-[3px] border-blue-500 rounded-3xl p-4 w-[40%] text-center">
                   <h2 className="font-bold text-xl mb-3">FACTURA</h2>
                   <p className="font-bold text-[11px]">Folio Fiscal:</p>
                   <p className="mb-2 text-[10px] break-all">{printData.folio_fiscal}</p>
                   <p className="font-bold text-[11px]">Factura Número:</p>
                   <p className="text-lg font-bold mb-2">{printData.numero_usa}</p>
                   <p className="font-bold text-[11px]">Fecha:</p>
                   <p>{new Date(printData.fecha_emision).toLocaleDateString('es-MX', {day:'2-digit',month:'2-digit',year:'numeric'})}</p>
                 </div>
              </div>
              
              {/* Client Details */}
              <div className="border-[3px] border-blue-500 rounded-2xl mb-4 overflow-hidden">
                <table className="w-full text-left bg-[#e2e8f0]">
                  <tbody>
                    <tr className="bg-[#cbd5e1] border-b border-white">
                      <td className="p-1 w-36 font-bold">Nombre o Razón Social:</td>
                      <td className="p-1 font-bold">{printData.cliente.razon_social || printData.cliente.empresa || printData.cliente.nombre}</td>
                      <td className="p-1 text-right pr-4 font-bold">RFC: XEXX010101000</td>
                    </tr>
                    <tr className="border-b border-white">
                      <td className="p-1 font-bold">Cliente:</td>
                      <td className="p-1" colSpan={2}>{printData.cliente.id.substring(0,8).toUpperCase()}</td>
                    </tr>
                    <tr className="bg-[#cbd5e1] border-b border-white">
                      <td className="p-1 font-bold">Dirección:</td>
                      <td className="p-1" colSpan={2}>{printData.cliente.direccion || 'N/A'}</td>
                    </tr>
                    <tr className="border-b border-white">
                      <td className="p-1 font-bold">Colonia:</td>
                      <td className="p-1" colSpan={2}>{printData.cliente.colonia || '-'}</td>
                    </tr>
                    <tr className="bg-[#cbd5e1] border-b border-white">
                      <td className="p-1 font-bold">Ciudad:</td>
                      <td className="p-1" colSpan={2}>{printData.cliente.ciudad || '-'}</td>
                    </tr>
                    <tr>
                      <td className="p-1 font-bold">C.p:</td>
                      <td className="p-1" colSpan={2}>{printData.cliente.codigo_postal || '-'}</td>
                    </tr>
                  </tbody>
                </table>
              </div>
              
              {/* Line Items */}
              <div className="border border-blue-500 rounded mb-4 overflow-hidden">
                <table className="w-full text-left">
                  <thead className="bg-[#3b82f6] text-white font-bold">
                    <tr>
                      <th className="p-1 w-12 text-center border-r border-blue-400">Cant</th>
                      <th className="p-1 border-r border-blue-400">Descripción</th>
                      <th className="p-1 text-right border-r border-blue-400">Valor Unitario</th>
                      <th className="p-1 text-right">Importe USD</th>
                    </tr>
                  </thead>
                  <tbody>
                    {Array.isArray(printData.items) && printData.items.length > 0 ? (
                      printData.items.map((item: any, idx: number) => (
                        <tr key={item.id || idx} className="border-b border-slate-300">
                          <td className="p-1 text-center font-bold border-r border-slate-300">{item.cantidad}</td>
                          <td className="p-1 border-r border-slate-300">
                            <p className="font-medium">{item.descripcion}</p>
                            {item.detalle && <p className="text-[11px] text-slate-600 whitespace-pre-wrap mt-0.5">{item.detalle}</p>}
                          </td>
                          <td className="p-1 text-right font-bold border-r border-slate-300">$ {formatCurrency(item.precio_unitario).replace('$', '')}</td>
                          <td className="p-1 text-right font-bold">$ {formatCurrency(item.monto_total).replace('$', '')}</td>
                        </tr>
                      ))
                    ) : (
                      <tr className="border-b border-slate-300">
                        <td className="p-1 text-center font-bold border-r border-slate-300">1</td>
                        <td className="p-1 border-r border-slate-300">{printData.descripcion}</td>
                        <td className="p-1 text-right font-bold border-r border-slate-300">$ {formatCurrency(printData.monto_total).replace('$', '')}</td>
                        <td className="p-1 text-right font-bold">$ {formatCurrency(printData.monto_total).replace('$', '')}</td>
                      </tr>
                    )}
                    <tr className="border-b border-slate-300">
                      <td className="p-1 border-r border-slate-300"></td>
                      <td className="p-1 text-slate-700 border-r border-slate-300">
                        {printData.detalle_horas && <p className="mb-0.5">Description: {printData.detalle_horas}</p>}
                        {printData.notas && <p className="mb-0.5 whitespace-pre-wrap">{printData.notas}</p>}
                        {printData.numero_orden && <p className="text-center font-bold">{printData.numero_orden}</p>}
                        {!printData.detalle_horas && !printData.numero_orden && !printData.notas && <span className="opacity-0">-</span>}
                      </td>
                      <td className="p-1 border-r border-slate-300"></td>
                      <td className="p-1"></td>
                    </tr>
                    {/* dummy rows */}
                    {[1,2,3,4,5].map(i => (
                       <tr key={i} className="border-b border-slate-300"><td className="p-3 border-r border-slate-300"></td><td className="border-r border-slate-300"></td><td className="border-r border-slate-300"></td><td></td></tr>
                    ))}
                    <tr className="bg-slate-200 border-t border-slate-300"><td className="p-3 border-r border-slate-300"></td><td className="border-r border-slate-300"></td><td className="border-r border-slate-300"></td><td></td></tr>
                  </tbody>
                </table>
              </div>
              
              {/* Totals */}
              <div className="flex justify-between mt-4 items-center">
                <div className="w-1/2">
                  <p className="font-bold text-center mb-1">Monto en Letras</p>
                  <p className="text-center italic text-xs">{numeroALetras(printData.monto_total, 'USD')}</p>
                </div>
                <div className="w-1/3">
                  <table className="w-full text-right font-bold bg-[#e2e8f0]">
                     <tbody>
                       <tr className="border-b border-white"><td className="p-1 text-left w-24">Sub Total:</td><td className="p-1">$ {formatCurrency(printData.monto_total).replace('$', '')}</td></tr>
                       <tr className="border-b border-white"><td className="p-1 text-left">Total IVA:</td><td className="p-1">$ -</td></tr>
                       <tr><td className="p-1 text-left">Total:</td><td className="p-1">$ {formatCurrency(printData.monto_total).replace('$', '')}</td></tr>
                     </tbody>
                  </table>
                </div>
              </div>
              
              {/* Footer */}
              <div className="flex mt-8">
                 <div className="w-1/4">
                   <QRCode value={printData.folio_fiscal || 'N/A'} size={140} />
                 </div>
                 <div className="w-3/4 flex flex-col justify-end text-[11px]">
                   <div className="grid grid-cols-[120px_1fr] gap-x-2 gap-y-1 mb-8">
                     <div className="font-bold">Moneda:</div><div>USD</div>
                     <div className="font-bold">Forma de pago:</div><div>Transferencia electrónica de fondos</div>
                     <div className="font-bold">Método de pago:</div><div>Pago en una sola exhibición</div>
                   </div>
                   <div className="text-center text-blue-500 underline text-xs">
                     <p>facturacion@movidatci.mx</p>
                     <p>www.movidatci.mx</p>
                   </div>
                 </div>
              </div>
              
            </div>
          ) : printData.es_mx ? (
            <div className="mx-invoice text-[12px] leading-tight font-sans text-black relative flex bg-white min-h-[246mm]">
                {/* Left blue decorative sidebar */}
                <div className="absolute left-0 top-0 bottom-0 w-[40px] bg-[#4b7cbb] z-0 overflow-hidden flex flex-col">
                  {/* Decorative geometric shapes */}
                  <div className="h-32 bg-[#3161a0] w-full transform -skew-y-12 origin-top-left mt-10"></div>
                  <div className="h-48 bg-[#6494cd] w-full transform skew-y-12 origin-bottom-right mt-20 opacity-50"></div>
                  <div className="h-64 bg-[#234c85] w-full transform -skew-y-12 origin-top-left mt-auto mb-20 opacity-80"></div>
                </div>
                
                <div className="pl-[60px] pr-8 py-8 w-full z-10 flex flex-col h-full">
                  {/* Header */}
                  <div className="flex justify-between items-start mb-12">
                     <div className="bg-white p-6 text-center w-48 h-64 flex flex-col items-center justify-center shadow-[0_8px_30px_rgb(0,0,0,0.12)] -mt-8">
                       <img src="/logo.png" className="w-full h-auto object-contain" alt="Movida TCI" onError={(e) => e.currentTarget.style.display = 'none'} />
                     </div>
                     <div className="text-right pt-16 pr-4">
                       <h1 className="text-[#004aad] text-5xl font-black leading-[1.1] tracking-wide">SOLICITUD<br/>DE PAGO</h1>
                     </div>
                  </div>
                  
                  {/* Info details */}
                  <div className="flex justify-between mb-8 pr-4">
                     <div className="w-1/2">
                       <p className="text-[#004aad] font-bold text-lg mb-1">CLIENTE:</p>
                       <p className="font-bold text-lg">{printData.cliente.razon_social || printData.cliente.empresa || printData.cliente.nombre}</p>
                       <p className="text-[#004aad] font-bold text-xl mt-4 tracking-wide">Nº: {printData.numero_mx}</p>
                     </div>
                     <div className="w-1/2 text-right text-sm">
                       <p className="text-[#004aad] font-bold text-lg mb-3">DETALLES DE SERVICIO:</p>
                       <p className="mb-1.5"><strong className="text-[#004aad]">FECHA: </strong> 
                         {(() => {
                           const d = new Date(printData.fecha_emision);
                           const months = ['ENERO', 'FEBRERO', 'MARZO', 'ABRIL', 'MAYO', 'JUNIO', 'JULIO', 'AGOSTO', 'SEPTIEMBRE', 'OCTUBRE', 'NOVIEMBRE', 'DICIEMBRE'];
                           return `${d.getDate()}/${months[d.getMonth()]} /${d.getFullYear()}`;
                         })()}
                       </p>
                       {printData.mes_servicio && <p className="mb-1.5"><strong className="text-[#004aad]">MES DE SERVICIO: </strong> {printData.mes_servicio.toUpperCase()}</p>}
                       {printData.tipo_servicio && <p className="mb-1.5"><strong className="text-[#004aad]">TIPO DE SERVICIO: </strong> {printData.tipo_servicio.toUpperCase()}</p>}
                       {printData.plataformas && <p><strong className="text-[#004aad]">PLATAFORMAS: </strong> {printData.plataformas.toUpperCase()}</p>}
                     </div>
                  </div>
                  
                  {/* Table */}
                  <table className="w-full text-center mb-8">
                     <thead className="bg-[#0052b4] text-white">
                        <tr>
                          <th className="py-2.5 px-4 text-left font-bold text-sm tracking-widest">DESCRIPCIÓN</th>
                          <th className="py-2.5 px-4 font-bold text-sm tracking-widest">CANTIDAD</th>
                          <th className="py-2.5 px-4 text-right font-bold text-sm tracking-widest">MONTO</th>
                        </tr>
                     </thead>
                     <tbody className="bg-[#eef2f6]">
                        {Array.isArray(printData.items) && printData.items.length > 0 ? (
                          printData.items.map((item: any, idx: number) => (
                            <tr key={item.id || idx} className="border-b border-white">
                              <td className="py-4 px-4 text-left leading-relaxed max-w-[320px] whitespace-pre-wrap">
                                <p className="font-bold text-[13px]">{item.descripcion}</p>
                                {item.detalle && <p className="text-[12px] text-slate-600 mt-1">{item.detalle}</p>}
                              </td>
                              <td className="py-4 px-4 font-bold text-base">{item.cantidad}</td>
                              <td className="py-4 px-4 text-right font-bold text-base">MXN${formatCurrency(item.monto_total).replace('$', '')}</td>
                            </tr>
                          ))
                        ) : (
                          <tr>
                            <td className="py-5 px-4 text-left font-bold text-[13px] leading-relaxed max-w-[280px] whitespace-pre-wrap">
                              {printData.descripcion}
                            </td>
                            <td className="py-5 px-4 font-bold text-base">1</td>
                            <td className="py-5 px-4 text-right font-bold text-base">MXN${formatCurrency(printData.monto_total).replace('$', '')}</td>
                          </tr>
                        )}
                        {printData.notas && (
                          <tr className="border-t border-white">
                            <td colSpan={3} className="py-3 px-4 text-left text-[12px] text-slate-700 whitespace-pre-wrap">
                              <strong className="text-[#004aad]">Notas adicionales: </strong>{printData.notas}
                            </td>
                          </tr>
                        )}
                        <tr className="h-24"><td colSpan={3}></td></tr>
                     </tbody>
                  </table>
                  
                  <div className="border-t border-slate-200 w-full mb-6"></div>
                  
                  {/* Footer & Totals */}
                  <div className="flex justify-between items-start flex-grow">
                     <div className="w-[55%] pr-8">
                        <p className="font-bold text-base mb-1">CONDICIONES:</p>
                        <p className="text-[13px] text-slate-700">Pago por cada mes una exhibición del 100%</p>
                        
                        <p className="font-bold text-[13px] mt-10 mb-3 uppercase">ESTO ES UN RECORDATORIO DE PAGO, SE DESEA QUE SEA REALIZADO EN LOS PRIMEROS 5 DÍAS HÁBILES DE CADA MES.</p>
                        <p className="text-[13px] text-slate-600 mb-0.5">¿Alguna pregunta?</p>
                        <p className="text-[13px] text-slate-600">Envíanos un correo a:  info@movidatci.com</p>
                     </div>
                     <div className="w-[45%] flex flex-col justify-between h-full">
                        <table className="w-full text-right text-[13px] text-slate-600">
                           <tbody>
                             <tr><td className="py-1.5 pr-8">Subtotal</td><td className="py-1.5 w-28">${formatCurrency(printData.monto_total).replace('$', '')}</td></tr>
                             <tr><td className="py-1.5 pr-8">IVA::</td><td className="py-1.5 w-28">$0</td></tr>
                             <tr><td className="py-4 pr-8 font-bold text-base text-black">TOTAL MXN:</td><td className="py-4 font-bold text-base text-black w-28">${formatCurrency(printData.monto_total).replace('$', '')}</td></tr>
                           </tbody>
                        </table>
                        <div className="text-right mt-auto pb-4">
                           <h2 className="text-[#004aad] text-6xl font-black tracking-tighter" style={{ fontFamily: 'Impact, sans-serif' }}>¡GRACIAS!</h2>
                        </div>
                     </div>
                  </div>
                  
                  {/* Bottom Border & Address */}
                  <div className="mt-8">
                    <div className="border-t-[3px] border-[#004aad] w-full mx-auto pb-3"></div>
                    <p className="text-center text-[13px] font-medium text-slate-700">
                      Illinois 27 Colonia Nápoles  03840 CDMX
                    </p>
                  </div>
                </div>
            </div>
          ) : (
            <div className="bg-white text-slate-900 font-sans flex flex-col min-h-[246mm] border border-slate-200 rounded-xl overflow-hidden">
              {/* Franja superior corporativa Movida */}
              <div className="h-2 w-full bg-gradient-to-r from-[#0f2557] via-[#1e3a8a] to-[#2563eb]" />

              <div className="p-6 flex-1 flex flex-col">
                {/* Encabezado: Logo Movida + Datos Emisor + Tarjeta Folio */}
                <div className="flex justify-between items-start gap-6 pb-5 border-b border-slate-200">
                  <div className="flex items-start gap-4">
                    <img
                      src="/logo.png"
                      className="h-20 w-auto object-contain shrink-0"
                      alt="Movida TCI"
                      onError={(e) => { e.currentTarget.style.display = 'none'; }}
                    />
                    <div className="pt-0.5 border-l border-slate-200 pl-4 text-xs text-slate-600 space-y-0.5">
                      <p className="font-bold text-slate-900 text-sm">Movida TCI</p>
                      <p>RFC: <span className="font-mono font-semibold text-slate-700">DES170116QX1</span></p>
                      <p>Tel: +52 55 1069 4443</p>
                      <p className="text-[#1e3a8a] font-medium">facturacion@movidatci.mx</p>
                      <p className="text-slate-500">www.movidatci.mx</p>
                    </div>
                  </div>

                  <div className="min-w-[240px] bg-slate-50 border border-slate-200 rounded-xl overflow-hidden">
                    <div className="bg-[#1e3a8a] text-white px-4 py-2 flex items-center justify-between gap-3">
                      <span className="text-xs font-extrabold uppercase tracking-[0.16em]">Prefactura</span>
                      <span className="font-mono text-sm font-bold bg-white/15 px-2 py-0.5 rounded-md">{printData.folio}</span>
                    </div>
                    <div className="px-4 py-2.5 space-y-1.5 text-xs">
                      <div className="flex justify-between gap-4">
                        <span className="text-slate-500 font-medium">Fecha de emisión:</span>
                        <span className="font-semibold text-slate-800">
                          {new Date(printData.fecha_emision).toLocaleDateString('es-MX', { day: '2-digit', month: '2-digit', year: 'numeric' })}
                        </span>
                      </div>
                      {printData.fecha_vencimiento && (
                        <div className="flex justify-between gap-4">
                          <span className="text-slate-500 font-medium">Fecha de vencimiento:</span>
                          <span className="font-semibold text-slate-800">
                            {new Date(printData.fecha_vencimiento).toLocaleDateString('es-MX', { day: '2-digit', month: '2-digit', year: 'numeric' })}
                          </span>
                        </div>
                      )}
                      <div className="flex justify-between items-center gap-4 pt-1.5 border-t border-slate-200/80">
                        <span className="text-slate-500 font-medium">Estatus:</span>
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-blue-50 text-[#1e3a8a] border border-blue-200 uppercase">
                          <span className="w-1.5 h-1.5 rounded-full bg-[#2563eb]" />
                          {printData.estatus}
                        </span>
                      </div>
                    </div>
                  </div>
                </div>

                {/* Aviso destacado de validación y aprobación del cliente */}
                <div className="mt-4 rounded-xl bg-[#eff6ff] border border-[#bfdbfe] border-l-4 border-l-[#1e3a8a] px-4 py-3 flex items-start gap-2.5">
                  <div className="mt-0.5 w-4 h-4 rounded-full bg-[#1e3a8a] text-white flex items-center justify-center text-[10px] font-bold shrink-0">i</div>
                  <div>
                    <p className="text-xs font-bold text-[#1e3a8a] leading-snug">
                      Esta es una prefactura en espera de aprobación y validación del cliente.
                    </p>
                    <p className="text-[11px] text-slate-600 mt-0.5">
                      Documento informativo previo a la emisión fiscal definitiva. Favor de confirmar conceptos, importes y datos del receptor.
                    </p>
                  </div>
                </div>

                {/* Bloque Facturado a (Ancho completo) */}
                <div className="mt-4 bg-slate-50/80 border border-slate-200 rounded-xl p-4 flex justify-between items-start gap-4">
                  <div>
                    <p className="text-[11px] font-bold uppercase tracking-wider text-[#1e3a8a] mb-1">Facturado a</p>
                    <p className="text-base font-extrabold text-slate-900">
                      {printData.cliente.razon_social || printData.cliente.nombre}
                    </p>
                    {printData.cliente.empresa && printData.cliente.empresa !== (printData.cliente.razon_social || printData.cliente.nombre) && (
                      <p className="text-xs text-slate-600 font-medium mt-0.5">{printData.cliente.empresa}</p>
                    )}
                    {printData.cliente.razon_social && printData.cliente.nombre && printData.cliente.razon_social !== printData.cliente.nombre && (
                      <p className="text-xs text-slate-500 mt-0.5">Atención: {printData.cliente.nombre}</p>
                    )}
                  </div>
                  <div className="text-right text-xs text-slate-600 space-y-0.5">
                    {printData.cliente.rfc_taxid && (
                      <p>RFC: <strong className="font-mono text-slate-800">{printData.cliente.rfc_taxid}</strong></p>
                    )}
                    {(printData.cliente.direccion || printData.cliente.colonia || printData.cliente.ciudad || printData.cliente.codigo_postal) && (
                      <p className="text-[11px] text-slate-500 max-w-[260px]">
                        {[
                          printData.cliente.direccion,
                          printData.cliente.colonia,
                          printData.cliente.ciudad,
                          printData.cliente.codigo_postal ? `C.P. ${printData.cliente.codigo_postal}` : null,
                        ].filter(Boolean).join(', ')}
                      </p>
                    )}
                    {printData.cliente.email && <p className="text-[11px] text-slate-500">{printData.cliente.email}</p>}
                  </div>
                </div>

                {/* Tabla ejecutiva de conceptos */}
                <div className="mt-5 rounded-xl border border-slate-200 overflow-hidden">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="bg-[#1e3a8a] text-white text-[11px] uppercase tracking-wider">
                        <th className="py-2.5 px-3 font-bold w-10 text-center">#</th>
                        <th className="py-2.5 px-3 font-bold w-16 text-center">Cant.</th>
                        <th className="py-2.5 px-4 font-bold">Concepto / Descripción</th>
                        <th className="py-2.5 px-4 font-bold text-right w-28">Precio Unit.</th>
                        <th className="py-2.5 px-4 font-bold text-right w-32">Importe</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200 text-xs">
                      {Array.isArray(printData.items) && printData.items.length > 0 ? (
                        printData.items.map((item: any, idx: number) => (
                          <tr key={item.id || idx} className={`${idx % 2 === 1 ? 'bg-slate-50/70' : 'bg-white'} align-top`}>
                            <td className="py-3 px-3 text-center text-[11px] font-bold text-slate-400">{idx + 1}</td>
                            <td className="py-3 px-3 text-center font-bold text-slate-800">{item.cantidad}</td>
                            <td className="py-3 px-4">
                              <p className="font-bold text-slate-900 leading-snug">{item.descripcion}</p>
                              {item.detalle && (
                                <p className="text-[11px] text-slate-500 mt-1 whitespace-pre-wrap leading-relaxed">{item.detalle}</p>
                              )}
                            </td>
                            <td className="py-3 px-4 text-right text-slate-700 font-medium">{formatCurrency(item.precio_unitario)}</td>
                            <td className="py-3 px-4 text-right font-extrabold text-slate-900">{formatCurrency(item.monto_total)}</td>
                          </tr>
                        ))
                      ) : (
                        <tr className="bg-white align-top">
                          <td className="py-3.5 px-3 text-center text-[11px] font-bold text-slate-400">1</td>
                          <td className="py-3.5 px-3 text-center font-bold text-slate-800">1</td>
                          <td className="py-3.5 px-4 font-bold text-slate-900">
                            {printData.descripcion || 'Servicios según presupuesto / cotización'}
                          </td>
                          <td className="py-3.5 px-4 text-right text-slate-700 font-medium">{formatCurrency(printData.monto_total)}</td>
                          <td className="py-3.5 px-4 text-right font-extrabold text-slate-900">{formatCurrency(printData.monto_total)}</td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>

                {/* Bloque inferior: Notas + Importe con letra | Totales + Vo.Bo. */}
                <div className="grid grid-cols-12 gap-5 mt-5 items-start">
                  <div className="col-span-7 space-y-3">
                    {printData.notas && (
                      <div className="rounded-xl bg-slate-50 border border-slate-200 p-3.5">
                        <p className="text-[10px] font-bold uppercase tracking-wider text-[#1e3a8a] mb-1">Notas / Detalle Adicional</p>
                        <p className="text-xs text-slate-600 leading-relaxed whitespace-pre-wrap">{printData.notas}</p>
                      </div>
                    )}
                    <div className="rounded-xl border border-dashed border-slate-300 bg-white px-3.5 py-2.5">
                      <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Importe con letra</p>
                      <p className="text-xs font-semibold text-slate-700 mt-0.5 uppercase">
                        {numeroALetras(printData.monto_total, '').trim()}
                      </p>
                    </div>
                  </div>

                  <div className="col-span-5 space-y-4">
                    <div className="rounded-xl border border-slate-200 overflow-hidden bg-slate-50">
                      <div className="px-4 py-2.5 space-y-1.5 text-xs">
                        <div className="flex justify-between text-slate-600">
                          <span>Subtotal</span>
                          <span className="font-semibold text-slate-800">{formatCurrency(printData.monto_total)}</span>
                        </div>
                        <div className="flex justify-between text-slate-500 text-[11px]">
                          <span>Impuestos (al facturar)</span>
                          <span>—</span>
                        </div>
                      </div>
                      <div className="bg-[#1e3a8a] text-white px-4 py-3 flex items-center justify-between">
                        <span className="text-xs font-bold uppercase tracking-wider">Total</span>
                        <span className="text-lg font-black">{formatCurrency(printData.monto_total)}</span>
                      </div>
                    </div>

                    <div className="pt-7 text-center">
                      <div className="border-t border-slate-400 w-4/5 mx-auto pt-1.5">
                        <p className="text-[11px] font-bold text-slate-700">Aprobación y Validación del Cliente</p>
                        <p className="text-[10px] text-slate-400 mt-0.5">Nombre, firma y fecha de Vo.Bo.</p>
                      </div>
                    </div>
                  </div>
                </div>

                {/* Espaciador para alinear pie de página al fondo */}
                <div className="flex-1 min-h-[24px]" />

                {/* Pie de página corporativo con dirección oficial */}
                <footer className="mt-6 pt-3.5 border-t-2 border-[#1e3a8a]/20 flex items-center justify-between gap-4">
                  <div className="text-xs text-slate-700">
                    <p className="font-bold text-[#1e3a8a]">Movida TCI</p>
                    <p className="text-slate-600 mt-0.5">Illinois 27, Colonia Nápoles, Ciudad de México</p>
                  </div>
                  <div className="text-xs text-slate-500 text-right">
                    <p className="font-medium text-slate-700">facturacion@movidatci.mx · +52 55 1069 4443</p>
                    <p className="text-[11px] text-slate-400 mt-0.5">Gracias por su preferencia · www.movidatci.mx</p>
                  </div>
                </footer>
              </div>

              {/* Barra inferior sutil */}
              <div className="h-1.5 w-full bg-gradient-to-r from-slate-200 via-[#1e3a8a] to-slate-200" />
            </div>
          )
        )}
      </div>

      {/* Modal Expediente Fiscal SAT (Factura + REPs + ZIP + Cancelación SAT) */}
      <ExpedienteFiscalModal
        factura={expedienteFactura}
        onClose={() => setExpedienteFacturaId(null)}
        onNotify={(msg, type) => showNotification(msg, type)}
        onOpenRepModal={(fac, pago, idx) => {
          setEditingId(fac.id);
          setPrintData(fac);
          openRepModal(fac, pago, idx);
        }}
        onOpenPagoModal={(fac) => {
          openEditModal(fac);
          const metodoDef = fac.es_mx ? 'PayPal' : 'Transferencia';
          setPagoFormData({
            monto: Math.max(0, Number((fac.monto_total - (fac.monto_pagado || 0)).toFixed(2))).toString(),
            monto_mxn: fac.es_usa && fac.monto_mxn_estimado ? fac.monto_mxn_estimado.toString() : '',
            fecha: new Date().toISOString().split('T')[0],
            hora_pago: getCurrentMxTime(),
            metodo_pago: metodoDef,
            forma_pago_sat: mapFormaPagoTextToSat(metodoDef),
            referencia: '',
            liquidarConComision: false,
            comision: '0',
          });
          setIsPagoModalOpen(true);
        }}
      />

      {/* Modal interactivo de Vista Previa del Estado de Cuenta / Corte por Cliente */}
      <EstadoCuentaPreviewModal
        isOpen={isStatementModalOpen}
        onClose={() => setIsStatementModalOpen(false)}
        facturas={facturas}
        clientes={clientes}
        clienteId={statementClienteId}
        setClienteId={setStatementClienteId}
        period={statementPeriod}
        setPeriod={setStatementPeriod}
        statusFilter={statementStatus}
        setStatusFilter={setStatementStatus}
        onPrintPdf={handlePrintStatement}
      />

      {/* Bloque imprimible corporativo del Estado de Cuenta (solo visible al imprimir/guardar PDF) */}
      <div className="hidden print-statement-wrapper">
        <StatementDocumentBody
          clienteObj={statementSelectedCliente}
          clienteLabel={statementClienteLabel}
          period={statementPeriod}
          statusFilter={statementStatus}
          data={statementData}
        />
      </div>
    </div>
  );
}
