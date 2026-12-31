'use server'

import { revalidatePath } from 'next/cache'
import { prisma } from '@/lib/prisma'
import { SentidoMovimiento, TipoFlujo } from '@prisma/client'
import { saveAperturaEjercicio } from '@/lib/fiscal/saldosInicialesServer'
import { calcAperturaBreakdown, type AperturaEjercicio } from '@/lib/fiscal/saldosInicialesUtils'

export async function createMovimiento(data: {
  tipo: 'Ingreso' | 'Egreso',
  monto: number,
  monto_usd?: number,
  fecha: string,
  categoria: string,
  descripcion: string,
  origen: string,
  es_fiscal: boolean,
  linea_producto_id?: string | null,
  producto_servicio_id?: string | null,
  proyecto_id?: string | null
}) {
  try {
    await prisma.movimientoFinanciero.create({
      data: {
        fecha: new Date(data.fecha),
        descripcion: data.descripcion,
        monto: data.monto,
        monto_usd: data.monto_usd || null,
        sentido: data.tipo === 'Ingreso' ? SentidoMovimiento.INGRESO : SentidoMovimiento.EGRESO,
        tipo_flujo: TipoFlujo.OPERATIVO, // Default to operativo for now
        origen: data.origen,
        categoria_ingreso: data.tipo === 'Ingreso' ? data.categoria : null,
        categoria_egreso: data.tipo === 'Egreso' ? data.categoria : null,
        es_fiscal: data.es_fiscal,
        linea_producto_id: data.linea_producto_id || null,
        producto_servicio_id: data.producto_servicio_id || null,
        proyecto_id: data.proyecto_id || null,
      }
    })

    revalidatePath('/contable')
    return { success: true }
  } catch (error) {
    console.error('Error creating movimiento:', error)
    return { success: false, error: 'Failed to create movimiento' }
  }
}

export async function updateMovimiento(
  id: string,
  data: {
    tipo: 'Ingreso' | 'Egreso',
    monto: number,
    monto_usd?: number,
    fecha: string,
    categoria: string,
    descripcion: string,
    origen: string,
    es_fiscal: boolean,
    linea_producto_id?: string | null,
    producto_servicio_id?: string | null,
    proyecto_id?: string | null
  }
) {
  try {
    await prisma.movimientoFinanciero.update({
      where: { id },
      data: {
        fecha: new Date(data.fecha),
        descripcion: data.descripcion,
        monto: data.monto,
        monto_usd: data.monto_usd || null,
        sentido: data.tipo === 'Ingreso' ? SentidoMovimiento.INGRESO : SentidoMovimiento.EGRESO,
        origen: data.origen,
        categoria_ingreso: data.tipo === 'Ingreso' ? data.categoria : null,
        categoria_egreso: data.tipo === 'Egreso' ? data.categoria : null,
        es_fiscal: data.es_fiscal,
        linea_producto_id: data.linea_producto_id || null,
        producto_servicio_id: data.producto_servicio_id || null,
        proyecto_id: data.proyecto_id || null,
      }
    })

    revalidatePath('/contable')
    return { success: true }
  } catch (error) {
    console.error('Error updating movimiento:', error)
    return { success: false, error: 'Failed to update movimiento' }
  }
}

export async function deleteMovimiento(id: string) {
  try {
    await prisma.movimientoFinanciero.delete({
      where: { id }
    })
    revalidatePath('/contable')
    return { success: true }
  } catch (error) {
    console.error('Error deleting movimiento:', error)
    return { success: false, error: 'Failed to delete movimiento' }
  }
}

export async function saveAperturaCajaAction(apertura: AperturaEjercicio) {
  try {
    const anio = Math.floor(Number(apertura.anio));
    if (!anio || anio < 2020 || anio > 2100) {
      return { success: false, error: 'Año fiscal inválido.' };
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(apertura.fecha_corte || '')) {
      return { success: false, error: 'Fecha de corte inválida (usa formato YYYY-MM-DD).' };
    }
    const tcBase = Number(apertura.tipo_cambio_base) > 0 ? Number(apertura.tipo_cambio_base) : 20;

    const cuentasLimpias = (apertura.cuentas || [])
      .filter((c) => c && c.nombre?.trim())
      .map((c, idx) => ({
        id: c.id || `cta-${anio}-${idx}-${Date.now()}`,
        nombre: c.nombre.trim(),
        tipo: c.tipo || 'FISCAL_MX',
        titular: c.titular?.trim() || '',
        moneda: (c.moneda === 'USD' ? 'USD' : 'MXN') as 'MXN' | 'USD',
        saldo_original: Number(Number(c.saldo_original || 0).toFixed(2)),
        tipo_cambio: c.tipo_cambio && Number(c.tipo_cambio) > 0 ? Number(c.tipo_cambio) : null,
        notas: c.notas?.trim() || '',
      }));

    const sanitized: AperturaEjercicio = {
      anio,
      activa: Boolean(apertura.activa),
      fecha_corte: apertura.fecha_corte,
      tipo_cambio_base: tcBase,
      notas: apertura.notas?.trim() || '',
      actualizado_por: apertura.actualizado_por || 'Dirección Movida',
      cuentas: cuentasLimpias,
    };

    const store = await saveAperturaEjercicio(sanitized);
    const breakdown = calcAperturaBreakdown(sanitized);

    await prisma.agentActivityLog
      .create({
        data: {
          agent_key: 'contable',
          tipo: 'ok',
          titulo: `Setup Apertura de Caja ${anio} guardado (${sanitized.activa ? 'Activo' : 'Inactivo'})`,
          detalle: `Corte: ${sanitized.fecha_corte} · Total inicial: $${breakdown.totalMxn.toLocaleString('en-US', { minimumFractionDigits: 2 })} MXN (${cuentasLimpias.length} cuentas · TC base $${tcBase.toFixed(2)})`,
          referencia_tipo: 'APERTURA_CAJA',
          referencia_id: String(anio),
          ejecutado_por: sanitized.actualizado_por || 'ERP Contable',
        },
      })
      .catch(() => null);

    revalidatePath('/contable');
    revalidatePath('/dashboard');
    return { success: true, store };
  } catch (error: any) {
    console.error('Error guardando Apertura de Caja:', error);
    return { success: false, error: error?.message || 'Error al guardar la apertura de caja.' };
  }
}
