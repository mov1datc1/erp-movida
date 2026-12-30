'use server';

import { revalidatePath } from 'next/cache';
import {
  getGastosStore,
  analizarComprobanteConVision,
  registrarComprobantesExtraidos,
  conciliarComprobante,
  descartarComprobante,
  reactivarComprobante,
} from '@/lib/gastosAgent';
import { ComprobanteGastoView, GastosBuzonStore } from '@/types/gastosAgent';
import { syncFinancialImapInbox, type ImapFinanceSyncResult } from '@/lib/fiscal/imapFinanceSync';

export async function cargarBuzonGastosAction(): Promise<GastosBuzonStore> {
  return await getGastosStore();
}

export async function analizarYRegistrarComprobanteAction(params: {
  imageBase64: string;
  mimeType?: string;
  notaContexto?: string;
  remitente?: string;
  chatNombre?: string;
}): Promise<{ success: boolean; comprobantes?: ComprobanteGastoView[]; error?: string }> {
  try {
    if (!params.imageBase64) {
      return { success: false, error: 'No se proporcionó imagen para analizar.' };
    }

    const extracciones = await analizarComprobanteConVision({
      imageBase64: params.imageBase64,
      mimeType: params.mimeType,
      notaContexto: params.notaContexto,
      remitente: params.remitente,
      chatNombre: params.chatNombre,
    });

    if (!extracciones || extracciones.length === 0) {
      return { success: false, error: 'El agente de visión no detectó ningún comprobante financiero válido en la imagen.' };
    }

    const registrados = await registrarComprobantesExtraidos({
      extracciones,
      imagenUrl: params.imageBase64.startsWith('data:') ? params.imageBase64 : `data:${params.mimeType || 'image/jpeg'};base64,${params.imageBase64}`,
      chatNombre: params.chatNombre || 'WhatsApp Buzón',
      remitente: params.remitente || 'Ricardo Zerpa / Chat Movida',
    });

    revalidatePath('/contable');
    return { success: true, comprobantes: registrados };
  } catch (error: any) {
    console.error('Error en analizarYRegistrarComprobanteAction:', error);
    return { success: false, error: error.message || 'Error analizando comprobante con IA.' };
  }
}

export async function conciliarComprobanteAction(params: {
  comprobanteId: string;
  cuentaPorPagarId?: string;
  facturaId?: string;
  tipo?: 'EGRESO' | 'INGRESO';
  crearMovimientoFinanciero?: boolean;
  categoria?: string;
  usuario?: string;
  proyectoId?: string;
  fechaReportada?: string;
  tipoCambio?: number;
  comisionPasarela?: number;
  comisionModo?: 'DESCONTAR' | 'SUMAR';
  fuentePago?: string;
  crearCxpNueva?: {
    proveedorNombre: string;
    proveedorId?: string;
    empresaProveedor?: string;
    aliasPago?: string;
    esConsultor?: boolean;
    esMontoVariable?: boolean;
    esAbonoParcial?: boolean;
    montoTotalCxpUsd?: number | null;
    montoTotalCxpMxn?: number | null;
    horasTrabajadas?: number | null;
    tarifaHora?: number | null;
    periodoMes?: string | null;
    descripcion?: string;
    categoria?: string;
    esRecurrente: boolean;
    frecuencia?: 'MENSUAL' | 'QUINCENAL' | 'TRIMESTRAL' | 'ANUAL';
    diaMes?: number;
    duracion?: 'INFINITA' | '3_MESES' | '6_MESES' | '12_MESES' | 'HASTA_FECHA';
    fechaFin?: string | null;
    generarProximoCicloAhora?: boolean;
  };
  activarRecurrenciaEnCxp?: {
    frecuencia: 'MENSUAL' | 'QUINCENAL' | 'TRIMESTRAL' | 'ANUAL';
    diaMes: number;
    duracion: 'INFINITA' | '3_MESES' | '6_MESES' | '12_MESES' | 'HASTA_FECHA';
    fechaFin?: string | null;
    esMontoVariable?: boolean;
    generarProximoCicloAhora?: boolean;
  };
}): Promise<{
  success: boolean;
  message?: string;
  comprobante?: ComprobanteGastoView;
  requiereComplemento?: boolean;
  facturaId?: string;
  facturaFolio?: string;
  error?: string;
}> {
  try {
    const res = await conciliarComprobante(params);
    revalidatePath('/contable');
    revalidatePath('/crm/facturacion');
    revalidatePath('/cuentas-por-pagar');
    revalidatePath('/oficina-virtual');
    return {
      success: true,
      message: res.message,
      comprobante: res.comprobante,
      requiereComplemento: res.requiereComplemento,
      facturaId: res.facturaId,
      facturaFolio: res.facturaFolio,
    };
  } catch (error: any) {
    console.error('Error en conciliarComprobanteAction:', error);
    return { success: false, error: error.message || 'Error conciliando comprobante.' };
  }
}

export async function syncImapFinanceAction(): Promise<{
  success: boolean;
  syncResult?: ImapFinanceSyncResult;
  store?: GastosBuzonStore;
  error?: string;
}> {
  try {
    const syncResult = await syncFinancialImapInbox({ triggeredBy: 'Buzón Contable ERP' });
    const store = await getGastosStore();
    revalidatePath('/contable');
    revalidatePath('/crm/facturacion');
    revalidatePath('/oficina-virtual');
    return { success: syncResult.success, syncResult, store, error: syncResult.error };
  } catch (error: any) {
    console.error('Error en syncImapFinanceAction:', error);
    return { success: false, error: error.message || 'Error sincronizando correos IMAP.' };
  }
}

export async function descartarComprobanteAction(
  comprobanteId: string,
  motivo?: string
): Promise<{ success: boolean; error?: string }> {
  try {
    await descartarComprobante(comprobanteId, motivo);
    revalidatePath('/contable');
    return { success: true };
  } catch (error: any) {
    console.error('Error en descartarComprobanteAction:', error);
    return { success: false, error: error.message || 'Error descartando comprobante.' };
  }
}

export async function reactivarComprobanteAction(
  comprobanteId: string
): Promise<{ success: boolean; error?: string }> {
  try {
    await reactivarComprobante(comprobanteId);
    revalidatePath('/contable');
    return { success: true };
  } catch (error: any) {
    console.error('Error en reactivarComprobanteAction:', error);
    return { success: false, error: error.message || 'Error reactivando comprobante.' };
  }
}

