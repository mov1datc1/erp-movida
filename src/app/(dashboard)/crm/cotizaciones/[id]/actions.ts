'use server';

import { prisma } from '@/lib/prisma';
import { revalidatePath } from 'next/cache';
import { suggestSatKeyForDescription } from '@/lib/fiscal/satCatalogos';
import {
  computeQuoteTotals,
  parseEsquemaPagos,
  recalculatePaymentPlanAmounts,
  round2,
} from '@/lib/crm/cotizacionUtils';
import { actualizarEstatusCotizacion } from '../actions';

export async function addCotizacionItem(
  cotizacion_id: string,
  data: {
    producto_id?: string;
    linea_producto_id?: string;
    descripcion: string;
    detalle?: string;
    cantidad: number;
    precio_unitario: number;
    clave_prod_serv?: string;
    clave_unidad?: string;
    objeto_imp?: string;
  }
) {
  try {
    const qty = Math.max(0.01, Number(data.cantidad) || 1);
    const price = Math.max(0, Number(data.precio_unitario) || 0);
    const monto_total = round2(qty * price);
    const sug = suggestSatKeyForDescription(data.descripcion);

    let dbProd: any = null;
    if (data.producto_id) {
      dbProd = await prisma.productoServicio.findUnique({
        where: { id: data.producto_id },
        select: {
          linea_producto_id: true,
          clave_prod_serv: true,
          clave_unidad: true,
          objeto_imp: true,
        },
      });
    }

    const item = await prisma.cotizacionItem.create({
      data: {
        cotizacion_id,
        producto_id: data.producto_id || null,
        linea_producto_id: data.linea_producto_id || dbProd?.linea_producto_id || null,
        descripcion: data.descripcion.trim(),
        detalle: data.detalle?.trim() || null,
        cantidad: qty,
        precio_unitario: price,
        monto_total,
        clave_prod_serv: data.clave_prod_serv || dbProd?.clave_prod_serv || sug.clave_prod_serv,
        clave_unidad: data.clave_unidad || dbProd?.clave_unidad || sug.clave_unidad || 'E48',
        objeto_imp: data.objeto_imp || dbProd?.objeto_imp || sug.objeto_imp || '02',
      },
    });

    await recalculateCotizacionTotals(cotizacion_id);

    revalidatePath(`/crm/cotizaciones/${cotizacion_id}`);
    revalidatePath('/crm/cotizaciones');
    revalidatePath('/crm/oportunidades');
    return { success: true, item };
  } catch (error) {
    console.error('Error adding cotizacion item:', error);
    return { success: false, error: 'Error al agregar el ítem a la cotización' };
  }
}

export async function deleteCotizacionItem(id: string, cotizacion_id: string) {
  try {
    await prisma.cotizacionItem.delete({
      where: { id },
    });

    await recalculateCotizacionTotals(cotizacion_id);

    revalidatePath(`/crm/cotizaciones/${cotizacion_id}`);
    revalidatePath('/crm/cotizaciones');
    revalidatePath('/crm/oportunidades');
    return { success: true };
  } catch (error) {
    console.error('Error deleting cotizacion item:', error);
    return { success: false, error: 'Error al eliminar el ítem' };
  }
}

export async function updateCotizacionStatus(
  id: string,
  estatus: 'BORRADOR' | 'ENVIADA' | 'ACEPTADA' | 'RECHAZADA'
) {
  return actualizarEstatusCotizacion(id, estatus);
}

async function recalculateCotizacionTotals(cotizacion_id: string) {
  const cot = await prisma.cotizacion.findUnique({
    where: { id: cotizacion_id },
    include: { items: true },
  });
  if (!cot) return;

  const { subtotal, iva, total } = computeQuoteTotals(cot.items, cot.incluye_iva);
  const currentPlan = parseEsquemaPagos(cot.esquema_pagos);
  const updatedPlan =
    currentPlan.length > 0 ? recalculatePaymentPlanAmounts(currentPlan, total, subtotal) : undefined;

  await prisma.cotizacion.update({
    where: { id: cotizacion_id },
    data: {
      subtotal,
      iva,
      monto: total,
      ...(updatedPlan ? { esquema_pagos: updatedPlan as any } : {}),
    },
  });

  if (cot.oportunidad_id) {
    await prisma.oportunidad
      .update({
        where: { id: cot.oportunidad_id },
        data: { valor_estimado: total, moneda: cot.moneda },
      })
      .catch(() => null);
  }
}
