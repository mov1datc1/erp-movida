'use server';

import { prisma } from '@/lib/prisma';
import { revalidatePath } from 'next/cache';

// ---------------------------
// PROVEEDORES / CONSULTORES
// ---------------------------
export async function createProveedor(data: {
  nombre: string;
  empresa?: string;
  es_consultor?: boolean;
  alias_pago?: string;
  tarifa_hora_default?: number | null;
  moneda_default?: string;
  medio_pago_default?: string;
}) {
  try {
    const p = await prisma.proveedor.create({
      data: {
        nombre: data.nombre.trim(),
        empresa: data.empresa?.trim() || null,
        es_consultor: Boolean(data.es_consultor),
        alias_pago: data.alias_pago?.trim() || null,
        tarifa_hora_default: data.tarifa_hora_default ?? null,
        moneda_default: data.moneda_default || (data.es_consultor ? 'USD' : 'MXN'),
        medio_pago_default: data.medio_pago_default?.trim() || (data.es_consultor ? 'Zelle / ACH' : null),
      },
    });
    revalidatePath('/cuentas-por-pagar');
    revalidatePath('/contable');
    return { success: true, data: p };
  } catch (error) {
    console.error('Error creating proveedor:', error);
    return { success: false, error: 'Error al crear el proveedor' };
  }
}

export async function updateProveedor(
  id: string,
  data: {
    nombre?: string;
    empresa?: string | null;
    es_consultor?: boolean;
    alias_pago?: string | null;
    tarifa_hora_default?: number | null;
    moneda_default?: string;
    medio_pago_default?: string | null;
  }
) {
  try {
    const p = await prisma.proveedor.update({
      where: { id },
      data: {
        ...(data.nombre !== undefined && { nombre: data.nombre.trim() }),
        ...(data.empresa !== undefined && { empresa: data.empresa?.trim() || null }),
        ...(data.es_consultor !== undefined && { es_consultor: data.es_consultor }),
        ...(data.alias_pago !== undefined && { alias_pago: data.alias_pago?.trim() || null }),
        ...(data.tarifa_hora_default !== undefined && { tarifa_hora_default: data.tarifa_hora_default }),
        ...(data.moneda_default !== undefined && { moneda_default: data.moneda_default }),
        ...(data.medio_pago_default !== undefined && { medio_pago_default: data.medio_pago_default?.trim() || null }),
      },
    });
    revalidatePath('/cuentas-por-pagar');
    revalidatePath('/contable');
    return { success: true, data: p };
  } catch (error) {
    console.error('Error updating proveedor:', error);
    return { success: false, error: 'Error al actualizar el proveedor/consultor' };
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
  tipo_cambio_ref?: number | null;
  medio_pago_habitual?: string;
  es_monto_variable?: boolean;
  horas_trabajadas?: number | null;
  tarifa_hora?: number | null;
  periodo_mes?: string | null;
  es_recurrente?: boolean;
  recurrencia_frecuencia?: 'MENSUAL' | 'QUINCENAL' | 'TRIMESTRAL' | 'ANUAL';
  recurrencia_dia_mes?: number;
  recurrencia_duracion?: 'INFINITA' | '3_MESES' | '6_MESES' | '12_MESES' | 'HASTA_FECHA';
  recurrencia_fecha_fin?: string | null;
}) {
  try {
    const folio = `CXP-${Math.floor(1000 + Math.random() * 9000)}`;
    const fechaVen = data.fecha_vencimiento
      ? new Date(`${data.fecha_vencimiento}T12:00:00Z`)
      : new Date(Date.now() + 15 * 24 * 60 * 60 * 1000);
    const ciclosMap: Record<string, number | null> = {
      INFINITA: null,
      '3_MESES': 3,
      '6_MESES': 6,
      '12_MESES': 12,
      HASTA_FECHA: null,
    };
    const isRec = Boolean(data.es_recurrente);
    const dur = data.recurrencia_duracion || 'INFINITA';
    const moneda = (data.moneda || 'MXN').toUpperCase() === 'USD' ? 'USD' : 'MXN';
    const fxRef = moneda === 'USD' ? (data.tipo_cambio_ref && data.tipo_cambio_ref > 0 ? data.tipo_cambio_ref : 20) : null;

    // Si es en USD, monto_usd es el importe en dólares y monto_total es el equivalente MXN para KPIs globales
    const montoUsdFinal =
      moneda === 'USD'
        ? Number((data.monto_usd && data.monto_usd > 0 ? data.monto_usd : data.monto_total).toFixed(2))
        : data.monto_usd ?? null;
    const montoTotalMxnFinal =
      moneda === 'USD' && montoUsdFinal && fxRef
        ? Number((montoUsdFinal * fxRef).toFixed(2))
        : Number((data.monto_total || 0).toFixed(2));

    const periodoMes =
      data.periodo_mes?.trim() ||
      (data.es_monto_variable ? fechaVen.toISOString().slice(0, 7) : null);

    await prisma.cuentaPorPagar.create({
      data: {
        folio,
        proveedor_id: data.proveedor_id,
        monto_total: montoTotalMxnFinal,
        descripcion: data.descripcion,
        categoria: data.categoria || (data.es_monto_variable ? 'Honorarios y Desarrollo' : 'Gastos Operativos'),
        estatus: 'PENDIENTE',
        fecha_emision: new Date(),
        fecha_vencimiento: fechaVen,
        proyecto_id: data.proyecto_id || null,
        moneda,
        monto_usd: montoUsdFinal,
        monto_pagado_usd: 0,
        tipo_cambio_ref: fxRef,
        medio_pago_habitual: data.medio_pago_habitual || null,
        es_monto_variable: Boolean(data.es_monto_variable),
        horas_trabajadas: data.horas_trabajadas ?? null,
        tarifa_hora: data.tarifa_hora ?? null,
        periodo_mes: periodoMes,
        es_recurrente: isRec,
        recurrencia_activa: isRec,
        recurrencia_frecuencia: isRec ? data.recurrencia_frecuencia || 'MENSUAL' : null,
        recurrencia_dia_mes: isRec
          ? Math.min(31, Math.max(1, Number(data.recurrencia_dia_mes) || fechaVen.getUTCDate() || 15))
          : null,
        recurrencia_duracion: isRec ? dur : null,
        recurrencia_total_ciclos: isRec ? ciclosMap[dur] ?? null : null,
        recurrencia_fecha_fin:
          isRec && dur === 'HASTA_FECHA' && data.recurrencia_fecha_fin
            ? new Date(`${data.recurrencia_fecha_fin}T23:59:59-06:00`)
            : null,
        recurrencia_ultima_generacion: isRec ? fechaVen : null,
      },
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

export async function updateCuentaPorPagar(
  id: string,
  data: {
    proveedor_id: string;
    monto_total: number;
    fecha_vencimiento?: string;
    descripcion?: string;
    categoria?: string;
    proyecto_id?: string;
    moneda?: string;
    monto_usd?: number | null;
    tipo_cambio_ref?: number | null;
    medio_pago_habitual?: string;
    es_monto_variable?: boolean;
    horas_trabajadas?: number | null;
    tarifa_hora?: number | null;
    periodo_mes?: string | null;
  }
) {
  try {
    const existing = await prisma.cuentaPorPagar.findUnique({ where: { id } });
    if (!existing) {
      return { success: false, error: 'Cuenta por pagar no encontrada' };
    }

    const fechaVen = data.fecha_vencimiento ? new Date(`${data.fecha_vencimiento}T12:00:00Z`) : null;
    const moneda = (data.moneda || existing.moneda || 'MXN').toUpperCase() === 'USD' ? 'USD' : 'MXN';
    const fxRef =
      moneda === 'USD'
        ? data.tipo_cambio_ref && data.tipo_cambio_ref > 0
          ? data.tipo_cambio_ref
          : existing.tipo_cambio_ref || 20
        : null;

    let montoUsdFinal = data.monto_usd !== undefined ? data.monto_usd : existing.monto_usd;
    let montoTotalMxnFinal = Number(data.monto_total || 0);
    let nextStatus = existing.estatus;

    if (moneda === 'USD') {
      const targetUsd = Number((montoUsdFinal && montoUsdFinal > 0 ? montoUsdFinal : data.monto_total).toFixed(2));
      const pagadoUsd = existing.monto_pagado_usd || 0;
      if (targetUsd + 0.05 < pagadoUsd) {
        return {
          success: false,
          error: `El total en USD ($${targetUsd.toFixed(2)}) no puede ser menor a lo ya abonado ($${pagadoUsd.toFixed(2)} USD).`,
        };
      }
      montoUsdFinal = targetUsd;
      const saldoUsd = Math.max(0, Number((targetUsd - pagadoUsd).toFixed(2)));
      montoTotalMxnFinal = Number(((existing.monto_pagado || 0) + saldoUsd * (fxRef || 20)).toFixed(2));
      if (existing.estatus !== 'CANCELADA') {
        nextStatus =
          pagadoUsd >= targetUsd - 0.05 && targetUsd > 0
            ? 'PAGADA'
            : pagadoUsd > 0
              ? 'PAGADA_PARCIALMENTE'
              : 'PENDIENTE';
      }
    } else {
      const pagadoMxn = existing.monto_pagado || 0;
      if (montoTotalMxnFinal + 0.5 < pagadoMxn) {
        return {
          success: false,
          error: `El total ($${montoTotalMxnFinal.toFixed(2)} MXN) no puede ser menor a lo ya pagado ($${pagadoMxn.toFixed(2)} MXN).`,
        };
      }
      if (existing.estatus !== 'CANCELADA') {
        nextStatus =
          pagadoMxn >= montoTotalMxnFinal - 0.5 && montoTotalMxnFinal > 0
            ? 'PAGADA'
            : pagadoMxn > 0
              ? 'PAGADA_PARCIALMENTE'
              : 'PENDIENTE';
      }
    }

    await prisma.cuentaPorPagar.update({
      where: { id },
      data: {
        proveedor_id: data.proveedor_id,
        monto_total: montoTotalMxnFinal,
        descripcion: data.descripcion,
        categoria: data.categoria,
        proyecto_id: data.proyecto_id || null,
        moneda,
        monto_usd: montoUsdFinal,
        tipo_cambio_ref: fxRef,
        estatus: nextStatus as any,
        ...(data.medio_pago_habitual !== undefined && { medio_pago_habitual: data.medio_pago_habitual || null }),
        ...(data.es_monto_variable !== undefined && { es_monto_variable: data.es_monto_variable }),
        ...(data.horas_trabajadas !== undefined && { horas_trabajadas: data.horas_trabajadas }),
        ...(data.tarifa_hora !== undefined && { tarifa_hora: data.tarifa_hora }),
        ...(data.periodo_mes !== undefined && { periodo_mes: data.periodo_mes || null }),
        ...(fechaVen && { fecha_vencimiento: fechaVen }),
      },
    });

    revalidatePath('/cuentas-por-pagar');
    revalidatePath('/contable');
    return { success: true };
  } catch (error) {
    console.error('Error updating CXP:', error);
    return { success: false, error: 'Error al actualizar la cuenta por pagar' };
  }
}

/**
 * Ajuste rápido de horas y total del mes para consultores variables (funciona incluso si ya se enviaron abonos parciales!)
 */
export async function ajustarHorasConsultorCxp(
  id: string,
  payload: {
    horas_trabajadas?: number | null;
    tarifa_hora?: number | null;
    monto_total_moneda: number; // En USD si cuenta.moneda === 'USD', o en MXN si cuenta.moneda === 'MXN'
    tipo_cambio_ref?: number | null;
    periodo_mes?: string | null;
  }
) {
  try {
    const existing = await prisma.cuentaPorPagar.findUnique({ where: { id } });
    if (!existing) return { success: false, error: 'Cuenta por pagar no encontrada' };

    const isUsd = (existing.moneda || 'MXN').toUpperCase() === 'USD';
    const fxRef = isUsd ? (payload.tipo_cambio_ref && payload.tipo_cambio_ref > 0 ? payload.tipo_cambio_ref : existing.tipo_cambio_ref || 20) : null;
    const totalMoneda = Number(Number(payload.monto_total_moneda || 0).toFixed(2));

    if (totalMoneda <= 0) {
      return { success: false, error: 'El total ajustado del mes debe ser mayor a 0.' };
    }

    let montoTotalMxn = totalMoneda;
    let montoUsd: number | null = existing.monto_usd;
    let nextStatus = existing.estatus;

    if (isUsd) {
      const pagadoUsd = existing.monto_pagado_usd || 0;
      if (totalMoneda + 0.05 < pagadoUsd) {
        return {
          success: false,
          error: `El nuevo total ($${totalMoneda.toFixed(2)} USD) no puede ser menor a los abonos ya conciliados ($${pagadoUsd.toFixed(2)} USD).`,
        };
      }
      montoUsd = totalMoneda;
      const saldoUsd = Math.max(0, Number((totalMoneda - pagadoUsd).toFixed(2)));
      montoTotalMxn = Number(((existing.monto_pagado || 0) + saldoUsd * (fxRef || 20)).toFixed(2));
      nextStatus = pagadoUsd >= totalMoneda - 0.05 ? 'PAGADA' : pagadoUsd > 0 ? 'PAGADA_PARCIALMENTE' : 'PENDIENTE';
    } else {
      const pagadoMxn = existing.monto_pagado || 0;
      if (totalMoneda + 0.5 < pagadoMxn) {
        return {
          success: false,
          error: `El nuevo total ($${totalMoneda.toFixed(2)} MXN) no puede ser menor a lo ya pagado ($${pagadoMxn.toFixed(2)} MXN).`,
        };
      }
      nextStatus = pagadoMxn >= totalMoneda - 0.5 ? 'PAGADA' : pagadoMxn > 0 ? 'PAGADA_PARCIALMENTE' : 'PENDIENTE';
    }

    const cleanDesc = (existing.descripcion || '')
      .replace(/\s*\(Horas por confirmar\)/gi, '')
      .trim();

    await prisma.cuentaPorPagar.update({
      where: { id },
      data: {
        es_monto_variable: true,
        horas_trabajadas: payload.horas_trabajadas ?? null,
        tarifa_hora: payload.tarifa_hora ?? null,
        monto_usd: montoUsd,
        monto_total: montoTotalMxn,
        ...(fxRef ? { tipo_cambio_ref: fxRef } : {}),
        ...(payload.periodo_mes ? { periodo_mes: payload.periodo_mes } : {}),
        descripcion: cleanDesc || existing.descripcion,
        estatus: nextStatus as any,
      },
    });

    revalidatePath('/cuentas-por-pagar');
    revalidatePath('/contable');
    return { success: true };
  } catch (error: any) {
    console.error('Error en ajustarHorasConsultorCxp:', error);
    return { success: false, error: error?.message || 'Error al ajustar horas y total.' };
  }
}

export async function eliminarCuentaPorPagar(id: string) {
  try {
    const cxp = await prisma.cuentaPorPagar.findUnique({ where: { id } });
    if (cxp && ((cxp.monto_pagado || 0) > 0 || (cxp.monto_pagado_usd || 0) > 0)) {
      return {
        success: false,
        error: 'No se puede eliminar una cuenta por pagar que ya tiene abonos o pagos registrados.',
      };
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
    es_monto_variable?: boolean;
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
        ...(config.es_monto_variable !== undefined ? { es_monto_variable: config.es_monto_variable } : {}),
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
      include: { proveedor: true },
    });

    if (!cxp) throw new Error('Cuenta por pagar no encontrada');

    const isUsd = (cxp.moneda || 'MXN').toUpperCase() === 'USD' && Number(cxp.monto_usd || 0) > 0;

    await prisma.cuentaPorPagar.update({
      where: { id },
      data: {
        estatus: 'PAGADA',
        monto_pagado: cxp.monto_total,
        ...(isUsd ? { monto_pagado_usd: cxp.monto_usd || 0 } : {}),
      },
    });

    if (registerInFinance) {
      await prisma.movimientoFinanciero.create({
        data: {
          fecha: new Date(),
          descripcion: `Pago de Cuenta ${cxp.folio} - ${cxp.proveedor.nombre}`,
          monto: cxp.monto_total,
          monto_usd: isUsd ? cxp.monto_usd : null,
          tipo_flujo: 'OPERATIVO',
          sentido: 'EGRESO',
          origen: cxp.medio_pago_habitual || 'Transferencia / Banco',
          categoria_egreso: cxp.categoria || 'Otros',
          proyecto_id: cxp.proyecto_id || null,
        },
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
export async function saveFavoritoCXP(data: { titulo: string; monto: number; descripcion?: string; proveedor_id: string }) {
  try {
    await prisma.transaccionFrecuente.create({
      data: {
        tipo: 'CXP',
        titulo: data.titulo,
        monto: data.monto,
        descripcion: data.descripcion,
        proveedor_id: data.proveedor_id,
      },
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
