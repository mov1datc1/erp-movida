'use server';

import { prisma } from "@/lib/prisma";
import { revalidatePath } from "next/cache";

// ---------------------------
// PROVEEDORES
// ---------------------------
export async function createProveedor(data: { nombre: string, empresa?: string }) {
  try {
    const p = await prisma.proveedor.create({ data });
    revalidatePath('/cuentas-por-pagar');
    return { success: true, data: p };
  } catch (error) {
    console.error('Error creating proveedor:', error);
    return { success: false, error: 'Error al crear el proveedor' };
  }
}

// ---------------------------
// CUENTAS POR PAGAR
// ---------------------------
export async function createCuentaPorPagar(data: {
  proveedor_id: string;
  monto_total: number;
  fecha_vencimiento?: string;
  descripcion?: string;
  categoria?: string;
  proyecto_id?: string;
  moneda?: string;
  monto_usd?: number | null;
  medio_pago_habitual?: string;
  es_recurrente?: boolean;
  recurrencia_frecuencia?: 'MENSUAL' | 'QUINCENAL' | 'TRIMESTRAL' | 'ANUAL';
  recurrencia_dia_mes?: number;
  recurrencia_duracion?: 'INFINITA' | '3_MESES' | '6_MESES' | '12_MESES' | 'HASTA_FECHA';
  recurrencia_fecha_fin?: string | null;
}) {
  try {
    const folio = `CXP-${Math.floor(1000 + Math.random() * 9000)}`;
    const fechaVen = data.fecha_vencimiento ? new Date(`${data.fecha_vencimiento}T12:00:00Z`) : new Date(Date.now() + 15 * 24 * 60 * 60 * 1000);
    const ciclosMap: Record<string, number | null> = {
      INFINITA: null,
      '3_MESES': 3,
      '6_MESES': 6,
      '12_MESES': 12,
      HASTA_FECHA: null,
    };
    const isRec = Boolean(data.es_recurrente);
    const dur = data.recurrencia_duracion || 'INFINITA';
    
    await prisma.cuentaPorPagar.create({
      data: {
        folio,
        proveedor_id: data.proveedor_id,
        monto_total: data.monto_total,
        descripcion: data.descripcion,
        categoria: data.categoria,
        estatus: 'PENDIENTE',
        fecha_emision: new Date(),
        fecha_vencimiento: fechaVen,
        proyecto_id: data.proyecto_id || null,
        moneda: data.moneda || 'MXN',
        monto_usd: data.monto_usd ?? null,
        medio_pago_habitual: data.medio_pago_habitual || null,
        es_recurrente: isRec,
        recurrencia_activa: isRec,
        recurrencia_frecuencia: isRec ? (data.recurrencia_frecuencia || 'MENSUAL') : null,
        recurrencia_dia_mes: isRec ? Math.min(31, Math.max(1, Number(data.recurrencia_dia_mes) || fechaVen.getUTCDate() || 15)) : null,
        recurrencia_duracion: isRec ? dur : null,
        recurrencia_total_ciclos: isRec ? (ciclosMap[dur] ?? null) : null,
        recurrencia_fecha_fin:
          isRec && dur === 'HASTA_FECHA' && data.recurrencia_fecha_fin
            ? new Date(`${data.recurrencia_fecha_fin}T23:59:59-06:00`)
            : null,
        recurrencia_ultima_generacion: isRec ? fechaVen : null,
      }
    });

    revalidatePath('/cuentas-por-pagar');
    revalidatePath('/contable');
    revalidatePath('/oficina-virtual');
    return { success: true };
  } catch (error) {
    console.error('Error creating CXP:', error);
    return { success: false, error: 'Error al crear la cuenta por pagar' };
  }
}

export async function updateCuentaPorPagar(id: string, data: {
  proveedor_id: string;
  monto_total: number;
  fecha_vencimiento?: string;
  descripcion?: string;
  categoria?: string;
  proyecto_id?: string;
  moneda?: string;
  monto_usd?: number | null;
  medio_pago_habitual?: string;
}) {
  try {
    const fechaVen = data.fecha_vencimiento ? new Date(`${data.fecha_vencimiento}T12:00:00Z`) : null;
    
    await prisma.cuentaPorPagar.update({
      where: { id },
      data: {
        proveedor_id: data.proveedor_id,
        monto_total: data.monto_total,
        descripcion: data.descripcion,
        categoria: data.categoria,
        proyecto_id: data.proyecto_id || null,
        ...(data.moneda !== undefined && { moneda: data.moneda }),
        ...(data.monto_usd !== undefined && { monto_usd: data.monto_usd }),
        ...(data.medio_pago_habitual !== undefined && { medio_pago_habitual: data.medio_pago_habitual || null }),
        ...(fechaVen && { fecha_vencimiento: fechaVen })
      }
    });

    revalidatePath('/cuentas-por-pagar');
    revalidatePath('/contable');
    return { success: true };
  } catch (error) {
    console.error('Error updating CXP:', error);
    return { success: false, error: 'Error al actualizar la cuenta por pagar' };
  }
}

export async function eliminarCuentaPorPagar(id: string) {
  try {
    const cxp = await prisma.cuentaPorPagar.findUnique({ where: { id } });
    if (cxp && cxp.monto_pagado > 0) {
      return { success: false, error: 'No se puede eliminar una cuenta por pagar que ya tiene pagos registrados.' };
    }
    await prisma.cuentaPorPagar.delete({ where: { id } });
    revalidatePath('/cuentas-por-pagar');
    revalidatePath('/contable');
    return { success: true };
  } catch (error) {
    console.error('Error deleting CXP:', error);
    return { success: false, error: 'Error al eliminar la cuenta por pagar' };
  }
}

export async function configurarRecurrenciaCxp(
  cuentaId: string,
  config: {
    activa: boolean;
    frecuencia: 'MENSUAL' | 'QUINCENAL' | 'TRIMESTRAL' | 'ANUAL';
    dia_mes: number;
    duracion: 'INFINITA' | '3_MESES' | '6_MESES' | '12_MESES' | 'HASTA_FECHA';
    fecha_fin?: string | null;
    programar_proximo_ahora?: boolean;
  }
) {
  try {
    const ciclosMap: Record<string, number | null> = {
      INFINITA: null,
      '3_MESES': 3,
      '6_MESES': 6,
      '12_MESES': 12,
      HASTA_FECHA: null,
    };
    const totalCiclos = ciclosMap[config.duracion] ?? null;

    const updated = await prisma.cuentaPorPagar.update({
      where: { id: cuentaId },
      data: {
        es_recurrente: config.activa,
        recurrencia_activa: config.activa,
        recurrencia_frecuencia: config.activa ? config.frecuencia : null,
        recurrencia_dia_mes: config.activa ? Math.min(31, Math.max(1, Number(config.dia_mes) || 15)) : null,
        recurrencia_duracion: config.activa ? config.duracion : null,
        recurrencia_total_ciclos: config.activa ? totalCiclos : null,
        recurrencia_fecha_fin:
          config.activa && config.duracion === 'HASTA_FECHA' && config.fecha_fin
            ? new Date(`${config.fecha_fin}T23:59:59-06:00`)
            : null,
      },
    });

    let nextFolio: string | undefined;
    if (config.activa && config.programar_proximo_ahora) {
      const { createNextCyclePayableFromTemplate } = await import('@/lib/fiscal/recurringPayables');
      const nextRes = await createNextCyclePayableFromTemplate({
        templateId: cuentaId,
        triggeredBy: 'Cuentas por Pagar ERP',
      });
      if (nextRes.created && nextRes.cuenta) {
        nextFolio = nextRes.cuenta.folio;
      }
    }

    revalidatePath('/cuentas-por-pagar');
    revalidatePath('/contable');
    revalidatePath('/oficina-virtual');
    return { success: true, cuenta: updated, nextFolio };
  } catch (error: any) {
    console.error('Error configurando recurrencia CXP:', error);
    return { success: false, error: error?.message || 'No se pudo guardar la recurrencia' };
  }
}

export async function ejecutarCxpRecurrentesAction() {
  try {
    const { processRecurringPayables } = await import('@/lib/fiscal/recurringPayables');
    const res = await processRecurringPayables({ triggeredBy: 'Cuentas por Pagar ERP', lookaheadDays: 5 });
    revalidatePath('/cuentas-por-pagar');
    revalidatePath('/contable');
    revalidatePath('/oficina-virtual');
    return { success: true, ...res };
  } catch (error: any) {
    console.error('Error generando CXP recurrentes:', error);
    return { success: false, error: error?.message || 'Error al generar cuentas por pagar recurrentes' };
  }
}

export async function markCuentaAsPagada(id: string, registerInFinance: boolean) {
  try {
    const cxp = await prisma.cuentaPorPagar.findUnique({
      where: { id },
      include: { proveedor: true }
    });

    if (!cxp) throw new Error('Cuenta por pagar no encontrada');

    await prisma.cuentaPorPagar.update({
      where: { id },
      data: { estatus: 'PAGADA' }
    });

    if (registerInFinance) {
      await prisma.movimientoFinanciero.create({
        data: {
          fecha: new Date(),
          descripcion: `Pago de Cuenta ${cxp.folio} - ${cxp.proveedor.nombre}`,
          monto: cxp.monto_total,
          tipo_flujo: 'OPERATIVO',
          sentido: 'EGRESO',
          origen: 'Transferencia / Banco',
          categoria_egreso: cxp.categoria || 'Otros',
          proyecto_id: cxp.proyecto_id || null,
        }
      });
    }

    revalidatePath('/cuentas-por-pagar');
    revalidatePath('/contable');
    return { success: true };
  } catch (error) {
    console.error('Error marking CXP pagada:', error);
    return { success: false, error: 'Error al actualizar el estado a pagada' };
  }
}

// ---------------------------
// FAVORITOS (CXP)
// ---------------------------
export async function saveFavoritoCXP(data: { titulo: string, monto: number, descripcion?: string, proveedor_id: string }) {
  try {
    await prisma.transaccionFrecuente.create({
      data: {
        tipo: 'CXP',
        titulo: data.titulo,
        monto: data.monto,
        descripcion: data.descripcion,
        proveedor_id: data.proveedor_id
      }
    });
    revalidatePath('/cuentas-por-pagar');
    return { success: true };
  } catch (error) {
    console.error('Error saving favorito:', error);
    return { success: false, error: 'Error al guardar favorito' };
  }
}

export async function deleteFavoritoCXP(id: string) {
  try {
    await prisma.transaccionFrecuente.delete({ where: { id } });
    revalidatePath('/cuentas-por-pagar');
    return { success: true };
  } catch (error) {
    console.error('Error deleting favorito:', error);
    return { success: false, error: 'Error al eliminar favorito' };
  }
}
