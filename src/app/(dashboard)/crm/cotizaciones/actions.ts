'use server';

import { prisma } from '@/lib/prisma';
import { revalidatePath } from 'next/cache';
import { suggestSatKeyForDescription } from '@/lib/fiscal/satCatalogos';
import {
  addDaysIso,
  buildPaymentPlanPreset,
  computeQuoteTotals,
  deriveTipoFiscal,
  parseEsquemaPagos,
  recalculatePaymentPlanAmounts,
  round2,
  type CotizacionItemPayload,
  type DestinoCXCCotizacion,
  type EsquemaPagoItem,
  type MonedaCotizacion,
} from '@/lib/crm/cotizacionUtils';

function normalizeCotizacionItems(items: CotizacionItemPayload[]) {
  if (!Array.isArray(items)) return [];
  return items
    .filter((it) => it && (it.descripcion?.trim() || Number(it.precio_unitario) > 0))
    .map((it, idx) => {
      const cantidad = Math.max(0.01, Number(it.cantidad) || 1);
      const precio_unitario = Math.max(0, Number(it.precio_unitario) || 0);
      const monto_total = round2(cantidad * precio_unitario);
      const descripcion = it.descripcion?.trim() || 'Servicio / Concepto';
      const sug = suggestSatKeyForDescription(descripcion);
      return {
        producto_id: it.producto_id || null,
        linea_producto_id: it.linea_producto_id || null,
        descripcion,
        detalle: it.detalle?.trim() || null,
        cantidad,
        precio_unitario,
        monto_total,
        orden: idx,
        clave_prod_serv: it.clave_prod_serv?.trim() || sug.clave_prod_serv,
        clave_unidad: it.clave_unidad?.trim() || sug.clave_unidad || 'E48',
        objeto_imp: it.objeto_imp?.trim() || sug.objeto_imp || '02',
      };
    });
}

async function generateUniqueCotizacionFolio(preferred?: string): Promise<string> {
  const clean = preferred?.trim().toUpperCase();
  if (clean) {
    const exists = await prisma.cotizacion.findUnique({ where: { folio: clean }, select: { id: true } });
    if (!exists) return clean;
  }
  for (let i = 0; i < 15; i++) {
    const candidate = `COT-${Math.floor(1000 + Math.random() * 9000)}`;
    const exists = await prisma.cotizacion.findUnique({ where: { folio: candidate }, select: { id: true } });
    if (!exists) return candidate;
  }
  return `COT-${Date.now().toString().slice(-6)}`;
}

async function getNextProyectoCodigoTx(tx: any): Promise<string> {
  const proyectos = await tx.proyecto.findMany({
    where: { codigo: { startsWith: 'PROJ-M' } },
    select: { codigo: true },
  });
  let maxNum = 500;
  for (const p of proyectos) {
    if (!p.codigo) continue;
    const parsed = parseInt(p.codigo.replace('PROJ-M', ''), 10);
    if (!isNaN(parsed) && parsed > maxNum) maxNum = parsed;
  }
  return `PROJ-M${maxNum + 1}`;
}

function revalidatePipelinePaths(clienteId?: string | null, cotizacionId?: string | null, proyectoId?: string | null) {
  revalidatePath('/crm/cotizaciones');
  if (cotizacionId) revalidatePath(`/crm/cotizaciones/${cotizacionId}`);
  revalidatePath('/crm/oportunidades');
  revalidatePath('/proyectos');
  if (proyectoId) revalidatePath(`/proyectos/${proyectoId}`);
  revalidatePath('/crm/facturacion');
  revalidatePath('/contable');
  revalidatePath('/oficina-virtual');
  if (clienteId) revalidatePath(`/crm/clientes/${clienteId}`);
}

export type GuardarCotizacionInput = {
  folio?: string;
  titulo: string;
  cliente_id: string;
  oportunidad_id?: string | null;
  crear_oportunidad_auto?: boolean;
  moneda: MonedaCotizacion;
  incluye_iva: boolean;
  requiere_factura_sat: boolean;
  vigencia_dias?: number;
  fecha_vencimiento?: string | null;
  notas?: string | null;
  estatus?: 'BORRADOR' | 'ENVIADA';
  items: CotizacionItemPayload[];
  esquema_pagos?: EsquemaPagoItem[];
};

export async function crearCotizacionCompleta(input: GuardarCotizacionInput) {
  try {
    if (!input.cliente_id) {
      return { success: false, error: 'Selecciona un cliente para la cotización.' };
    }
    const normalizedItems = normalizeCotizacionItems(input.items);
    if (normalizedItems.length === 0) {
      return { success: false, error: 'Agrega al menos un producto o servicio del catálogo.' };
    }

    // Enrich SAT keys and linea_producto_id directly from DB ProductoServicio when producto_id is provided
    const prodIds = normalizedItems.map((i) => i.producto_id).filter(Boolean) as string[];
    const dbProds =
      prodIds.length > 0
        ? await prisma.productoServicio.findMany({
            where: { id: { in: prodIds } },
            select: {
              id: true,
              linea_producto_id: true,
              clave_prod_serv: true,
              clave_unidad: true,
              objeto_imp: true,
            },
          })
        : [];
    const prodMap = new Map(dbProds.map((p) => [p.id, p]));

    const enrichedItems = normalizedItems.map((it) => {
      const dbP = it.producto_id ? prodMap.get(it.producto_id) : null;
      return {
        ...it,
        linea_producto_id: it.linea_producto_id || dbP?.linea_producto_id || null,
        clave_prod_serv: it.clave_prod_serv || dbP?.clave_prod_serv || '81111500',
        clave_unidad: it.clave_unidad || dbP?.clave_unidad || 'E48',
        objeto_imp: it.objeto_imp || dbP?.objeto_imp || '02',
      };
    });

    const moneda: MonedaCotizacion = input.moneda === 'USD' ? 'USD' : 'MXN';
    const requiereFacturaSat = moneda === 'USD' ? false : Boolean(input.requiere_factura_sat);
    const incluyeIva = moneda === 'USD' ? false : Boolean(input.incluye_iva);

    const { subtotal, iva, total } = computeQuoteTotals(enrichedItems, incluyeIva);
    const folio = await generateUniqueCotizacionFolio(input.folio);
    const vigenciaDias = Math.max(1, Number(input.vigencia_dias) || 15);
    const fechaVenc = input.fecha_vencimiento
      ? new Date(`${input.fecha_vencimiento}T12:00:00Z`)
      : new Date(Date.now() + vigenciaDias * 24 * 60 * 60 * 1000);

    const rawPlan =
      Array.isArray(input.esquema_pagos) && input.esquema_pagos.length > 0
        ? recalculatePaymentPlanAmounts(input.esquema_pagos, total, subtotal)
        : buildPaymentPlanPreset('CONTADO', total, subtotal);

    const estatusInicial = input.estatus === 'ENVIADA' ? 'ENVIADA' : 'BORRADOR';
    const tituloFinal =
      input.titulo?.trim() ||
      (enrichedItems.length === 1 ? enrichedItems[0].descripcion : `Propuesta ${folio}`);

    const result = await prisma.$transaction(async (tx) => {
      let oportunidadId = input.oportunidad_id || null;

      // Si el usuario indicó crear oportunidad automática (o nació desde cotización sin oportunidad)
      if (!oportunidadId && input.crear_oportunidad_auto) {
        const nuevaOp = await tx.oportunidad.create({
          data: {
            titulo: tituloFinal,
            valor_estimado: total,
            moneda,
            etapa: estatusInicial === 'ENVIADA' ? 'NEGOCIACION' : 'PROSPECTO',
            cliente_id: input.cliente_id,
          },
        });
        oportunidadId = nuevaOp.id;
      } else if (oportunidadId) {
        const existingOp = await tx.oportunidad.findUnique({ where: { id: oportunidadId } });
        if (existingOp) {
          const nextEtapa =
            estatusInicial === 'ENVIADA' &&
            (existingOp.etapa === 'PROSPECTO' || existingOp.etapa === 'CONTACTADO')
              ? 'NEGOCIACION'
              : existingOp.etapa;
          await tx.oportunidad.update({
            where: { id: oportunidadId },
            data: {
              valor_estimado: total,
              moneda,
              etapa: nextEtapa,
            },
          });
        }
      }

      const cotizacion = await tx.cotizacion.create({
        data: {
          folio,
          titulo: tituloFinal,
          cliente_id: input.cliente_id,
          oportunidad_id: oportunidadId,
          moneda,
          incluye_iva: incluyeIva,
          requiere_factura_sat: requiereFacturaSat,
          subtotal,
          iva,
          monto: total,
          estatus: estatusInicial,
          vigencia_dias: vigenciaDias,
          fecha_vencimiento: fechaVenc,
          notas: input.notas?.trim() || null,
          esquema_pagos: rawPlan as any,
          items: {
            create: enrichedItems,
          },
        },
        include: {
          cliente: true,
          oportunidad: true,
          items: { orderBy: { orden: 'asc' } },
        },
      });

      await tx.actividadCRM.create({
        data: {
          cliente_id: input.cliente_id,
          tipo: 'SISTEMA',
          titulo: `Cotización ${folio} creada (${moneda})`,
          descripcion: `${tituloFinal} · Total: $${total.toLocaleString('en-US', { minimumFractionDigits: 2 })} ${moneda} (${rawPlan.length} ${rawPlan.length === 1 ? 'pago' : 'parcialidades'})`,
          metadata: {
            cotizacion_id: cotizacion.id,
            oportunidad_id: oportunidadId,
            folio,
            moneda,
            total,
          },
        },
      });

      return cotizacion;
    });

    revalidatePipelinePaths(input.cliente_id, result.id, result.proyecto_id);
    return { success: true, data: result };
  } catch (error: any) {
    console.error('Error en crearCotizacionCompleta:', error);
    if (error?.code === 'P2002') {
      return { success: false, error: 'Ya existe una cotización con ese folio.' };
    }
    return { success: false, error: error?.message || 'Error al crear la cotización.' };
  }
}

export async function actualizarCotizacionCompleta(cotizacionId: string, input: Partial<GuardarCotizacionInput>) {
  try {
    const existing = await prisma.cotizacion.findUnique({
      where: { id: cotizacionId },
      include: { items: true },
    });
    if (!existing) {
      return { success: false, error: 'Cotización no encontrada.' };
    }

    const moneda: MonedaCotizacion = (input.moneda || existing.moneda) === 'USD' ? 'USD' : 'MXN';
    const requiereFacturaSat =
      moneda === 'USD'
        ? false
        : input.requiere_factura_sat !== undefined
          ? Boolean(input.requiere_factura_sat)
          : existing.requiere_factura_sat;
    const incluyeIva =
      moneda === 'USD'
        ? false
        : input.incluye_iva !== undefined
          ? Boolean(input.incluye_iva)
          : existing.incluye_iva;

    const hasNewItems = Array.isArray(input.items);
    const normalizedItems = hasNewItems ? normalizeCotizacionItems(input.items!) : [];

    let enrichedItems = normalizedItems;
    if (hasNewItems && normalizedItems.length > 0) {
      const prodIds = normalizedItems.map((i) => i.producto_id).filter(Boolean) as string[];
      const dbProds =
        prodIds.length > 0
          ? await prisma.productoServicio.findMany({
              where: { id: { in: prodIds } },
              select: {
                id: true,
                linea_producto_id: true,
                clave_prod_serv: true,
                clave_unidad: true,
                objeto_imp: true,
              },
            })
          : [];
      const prodMap = new Map(dbProds.map((p) => [p.id, p]));
      enrichedItems = normalizedItems.map((it) => {
        const dbP = it.producto_id ? prodMap.get(it.producto_id) : null;
        return {
          ...it,
          linea_producto_id: it.linea_producto_id || dbP?.linea_producto_id || null,
          clave_prod_serv: it.clave_prod_serv || dbP?.clave_prod_serv || '81111500',
          clave_unidad: it.clave_unidad || dbP?.clave_unidad || 'E48',
          objeto_imp: it.objeto_imp || dbP?.objeto_imp || '02',
        };
      });
    }

    const itemsForCalc = hasNewItems
      ? enrichedItems
      : existing.items.map((i) => ({ cantidad: i.cantidad, precio_unitario: i.precio_unitario }));
    const { subtotal, iva, total } = computeQuoteTotals(itemsForCalc, incluyeIva);

    const currentPlan = parseEsquemaPagos(input.esquema_pagos ?? existing.esquema_pagos);
    const updatedPlan =
      currentPlan.length > 0
        ? recalculatePaymentPlanAmounts(currentPlan, total, subtotal)
        : buildPaymentPlanPreset('CONTADO', total, subtotal);

    const vigenciaDias = input.vigencia_dias !== undefined ? Math.max(1, Number(input.vigencia_dias) || 15) : existing.vigencia_dias;
    const fechaVenc =
      input.fecha_vencimiento !== undefined
        ? input.fecha_vencimiento
          ? new Date(`${input.fecha_vencimiento}T12:00:00Z`)
          : null
        : existing.fecha_vencimiento;

    const updated = await prisma.$transaction(async (tx) => {
      if (hasNewItems) {
        await tx.cotizacionItem.deleteMany({ where: { cotizacion_id: cotizacionId } });
      }

      const targetOpId =
        input.oportunidad_id !== undefined ? input.oportunidad_id || null : existing.oportunidad_id;

      const cot = await tx.cotizacion.update({
        where: { id: cotizacionId },
        data: {
          titulo: input.titulo !== undefined ? input.titulo.trim() || null : existing.titulo,
          cliente_id: input.cliente_id || existing.cliente_id,
          oportunidad_id: targetOpId,
          moneda,
          incluye_iva: incluyeIva,
          requiere_factura_sat: requiereFacturaSat,
          subtotal,
          iva,
          monto: total,
          vigencia_dias: vigenciaDias,
          fecha_vencimiento: fechaVenc,
          notas: input.notas !== undefined ? input.notas?.trim() || null : existing.notas,
          esquema_pagos: updatedPlan as any,
          ...(hasNewItems && enrichedItems.length > 0
            ? { items: { create: enrichedItems } }
            : {}),
        },
        include: {
          cliente: true,
          oportunidad: true,
          proyecto: true,
          items: { orderBy: { orden: 'asc' } },
        },
      });

      if (targetOpId) {
        await tx.oportunidad
          .update({
            where: { id: targetOpId },
            data: {
              valor_estimado: total,
              moneda,
            },
          })
          .catch(() => null);
      }

      return cot;
    });

    revalidatePipelinePaths(updated.cliente_id, updated.id, updated.proyecto_id);
    return { success: true, data: updated };
  } catch (error: any) {
    console.error('Error en actualizarCotizacionCompleta:', error);
    return { success: false, error: error?.message || 'Error al actualizar la cotización.' };
  }
}

export async function actualizarEstatusCotizacion(
  cotizacionId: string,
  estatus: 'BORRADOR' | 'ENVIADA' | 'ACEPTADA' | 'RECHAZADA'
) {
  try {
    const existing = await prisma.cotizacion.findUnique({
      where: { id: cotizacionId },
      include: { oportunidad: true },
    });
    if (!existing) {
      return { success: false, error: 'Cotización no encontrada.' };
    }

    await prisma.$transaction(async (tx) => {
      await tx.cotizacion.update({
        where: { id: cotizacionId },
        data: { estatus },
      });

      if (existing.oportunidad_id && existing.oportunidad) {
        if (
          estatus === 'ENVIADA' &&
          (existing.oportunidad.etapa === 'PROSPECTO' || existing.oportunidad.etapa === 'CONTACTADO')
        ) {
          await tx.oportunidad.update({
            where: { id: existing.oportunidad_id },
            data: { etapa: 'NEGOCIACION' },
          });
        } else if (estatus === 'ACEPTADA' && existing.oportunidad.etapa !== 'GANADO') {
          await tx.oportunidad.update({
            where: { id: existing.oportunidad_id },
            data: {
              etapa: 'GANADO',
              valor_estimado: existing.monto,
              moneda: existing.moneda,
            },
          });
        }
      }
    });

    revalidatePipelinePaths(existing.cliente_id, cotizacionId, existing.proyecto_id);
    return { success: true };
  } catch (error: any) {
    console.error('Error en actualizarEstatusCotizacion:', error);
    return { success: false, error: error?.message || 'Error al actualizar el estatus.' };
  }
}

export async function eliminarCotizacion(cotizacionId: string) {
  try {
    const existing = await prisma.cotizacion.findUnique({
      where: { id: cotizacionId },
      include: {
        facturas: { select: { id: true, monto_pagado: true } },
      },
    });
    if (!existing) {
      return { success: false, error: 'Cotización no encontrada.' };
    }
    const tienePagos = existing.facturas.some((f) => (f.monto_pagado || 0) > 0);
    if (tienePagos) {
      return {
        success: false,
        error: 'No se puede eliminar una cotización que ya tiene Cuentas por Cobrar con pagos registrados.',
      };
    }

    await prisma.cotizacion.delete({ where: { id: cotizacionId } });
    revalidatePipelinePaths(existing.cliente_id, null, existing.proyecto_id);
    return { success: true };
  } catch (error: any) {
    console.error('Error eliminando cotizacion:', error);
    return { success: false, error: error?.message || 'Error al eliminar la cotización.' };
  }
}

export type GanarCotizacionOptions = {
  crear_proyecto?: boolean;
  proyecto_existente_id?: string | null;
  nombre_proyecto?: string;
  fecha_inicio_proyecto?: string | null;
  crear_hitos_proyecto?: boolean;
  generar_cxc?: boolean;
  destino_cxc?: DestinoCXCCotizacion;
};

/**
 * FLUJO CONECTADO END-TO-END:
 * Ganar Cotización →
 *  1) Marca Cotización ACEPTADA y promueve Cliente a ACTIVO
 *  2) Actualiza Oportunidad a GANADO (o la crea si nació directo en Cotizaciones)
 *  3) Crea Proyecto (PROJ-M###) en /proyectos + hitos opcionales del plan de pagos
 *  4) Genera 1 o N Cuentas por Cobrar (Facturas) según el esquema de pagos (ej. Anticipo 20% + 4 pagos),
 *     enrutando automáticamente a Facturación CFDI 4.0 (sin doble IVA), Facturas MX o Facturas USA (USD)
 *  5) Es 100% idempotente: si ya tiene proyecto o algunas cuotas generadas, solo completa lo faltante.
 */
export async function ganarCotizacionYActivarFlujo(
  cotizacionId: string,
  options: GanarCotizacionOptions = {}
) {
  try {
    const cot = await prisma.cotizacion.findUnique({
      where: { id: cotizacionId },
      include: {
        cliente: true,
        oportunidad: true,
        proyecto: true,
        facturas: { select: { id: true, folio: true } },
        items: {
          orderBy: { orden: 'asc' },
          include: {
            producto: {
              select: {
                id: true,
                nombre: true,
                linea_producto_id: true,
                clave_prod_serv: true,
                clave_unidad: true,
                objeto_imp: true,
              },
            },
          },
        },
      },
    });

    if (!cot) {
      return { success: false as const, error: 'Cotización no encontrada.' };
    }
    if (!cot.cliente_id || !cot.cliente) {
      return { success: false as const, error: 'La cotización debe tener un cliente asignado.' };
    }

    const crearProyecto = options.crear_proyecto !== false;
    const crearHitos = options.crear_hitos_proyecto !== false;
    const generarCxc = options.generar_cxc !== false;

    const moneda = (cot.moneda || 'MXN').toUpperCase() === 'USD' ? 'USD' : 'MXN';
    const subtotalQuote = cot.subtotal > 0 ? cot.subtotal : cot.monto;
    const totalQuote = cot.monto > 0 ? cot.monto : subtotalQuote;

    const defaultDestino: DestinoCXCCotizacion = deriveTipoFiscal(moneda, cot.requiere_factura_sat);
    const destinoCxc: DestinoCXCCotizacion = options.destino_cxc || defaultDestino;

    // Normalizar esquema de pagos (si no existe, 100% pago único)
    const parsedPlan = parseEsquemaPagos(cot.esquema_pagos);
    const plan: EsquemaPagoItem[] =
      parsedPlan.length > 0
        ? recalculatePaymentPlanAmounts(parsedPlan, totalQuote, subtotalQuote)
        : buildPaymentPlanPreset('CONTADO', totalQuote, subtotalQuote);

    const existingFacturaIds = new Set(cot.facturas.map((f) => f.id));

    const startDate = options.fecha_inicio_proyecto
      ? new Date(`${options.fecha_inicio_proyecto}T12:00:00Z`)
      : new Date();

    const nombreProyectoFinal =
      options.nombre_proyecto?.trim() ||
      cot.titulo?.trim() ||
      cot.oportunidad?.titulo?.trim() ||
      `${cot.cliente.empresa || cot.cliente.nombre} · ${cot.folio}`;

    const itemsResumenTexto = cot.items
      .map((i) => `${i.cantidad}x ${i.descripcion}`)
      .join(' · ');

    const primaryItem = cot.items[0] || null;
    const primaryLineaId =
      primaryItem?.linea_producto_id || primaryItem?.producto?.linea_producto_id || null;
    const primarySatKey =
      primaryItem?.clave_prod_serv ||
      primaryItem?.producto?.clave_prod_serv ||
      suggestSatKeyForDescription(nombreProyectoFinal).clave_prod_serv;
    const primaryUnitKey =
      primaryItem?.clave_unidad || primaryItem?.producto?.clave_unidad || 'E48';
    const primaryObjImp =
      primaryItem?.objeto_imp || primaryItem?.producto?.objeto_imp || (destinoCxc === 'CFDI_SAT' && cot.incluye_iva ? '02' : '01');

    const txResult = await prisma.$transaction(async (tx) => {
      // 1. Promover Cliente LEAD → ACTIVO
      if (cot.cliente!.estatus === 'LEAD') {
        await tx.cliente.update({
          where: { id: cot.cliente_id! },
          data: { estatus: 'ACTIVO' },
        });
      }

      // 2. Resolver o crear Proyecto
      let proyectoId = cot.proyecto_id || options.proyecto_existente_id || null;
      let proyectoCreado: { id: string; codigo: string | null; nombre: string } | null = cot.proyecto
        ? { id: cot.proyecto.id, codigo: cot.proyecto.codigo, nombre: cot.proyecto.nombre }
        : null;

      if (!proyectoId && crearProyecto) {
        const codigo = await getNextProyectoCodigoTx(tx);
        const lastPlanDays = Math.max(30, ...plan.map((p) => Number(p.dias_credito) || 0));
        const fechaFinEstimada = new Date(startDate.getTime() + lastPlanDays * 24 * 60 * 60 * 1000);

        const nuevoProyecto = await tx.proyecto.create({
          data: {
            nombre: nombreProyectoFinal,
            codigo,
            descripcion: `Proyecto originado desde Cotización ${cot.folio} (${moneda}).\nServicios: ${itemsResumenTexto || nombreProyectoFinal}${cot.notas ? `\n\nAlcance / Notas:\n${cot.notas}` : ''}`,
            cliente_id: cot.cliente_id,
            estado: 'ACTIVO',
            fecha_inicio: startDate,
            fecha_fin: fechaFinEstimada,
          },
          select: { id: true, codigo: true, nombre: true },
        });

        proyectoId = nuevoProyecto.id;
        proyectoCreado = nuevoProyecto;

        if (crearHitos && plan.length > 0) {
          for (const paso of plan) {
            const fechaHito = paso.fecha_estimada
              ? new Date(`${paso.fecha_estimada}T12:00:00Z`)
              : new Date(startDate.getTime() + (Number(paso.dias_credito) || 0) * 24 * 60 * 60 * 1000);
            await tx.hitoProyecto.create({
              data: {
                proyecto_id: nuevoProyecto.id,
                titulo: `${paso.concepto} (${paso.porcentaje}%)`,
                descripcion: `Hito vinculado a Cotización ${cot.folio} · Monto: $${paso.monto.toLocaleString('en-US', { minimumFractionDigits: 2 })} ${moneda}`,
                fecha_limite: fechaHito,
                estatus: 'PENDIENTE',
              },
            });
          }
        }
      } else if (proyectoId && !proyectoCreado) {
        const linked = await tx.proyecto.findUnique({
          where: { id: proyectoId },
          select: { id: true, codigo: true, nombre: true },
        });
        if (linked) proyectoCreado = linked;
      }

      // 3. Actualizar o crear Oportunidad en GANADO
      let oportunidadId = cot.oportunidad_id;
      if (oportunidadId) {
        await tx.oportunidad.update({
          where: { id: oportunidadId },
          data: {
            etapa: 'GANADO',
            valor_estimado: totalQuote,
            moneda,
            ...(proyectoId ? { proyecto_id: proyectoId } : {}),
          },
        });
      } else {
        const nuevaOp = await tx.oportunidad.create({
          data: {
            titulo: nombreProyectoFinal,
            valor_estimado: totalQuote,
            moneda,
            etapa: 'GANADO',
            cliente_id: cot.cliente_id!,
            ...(proyectoId ? { proyecto_id: proyectoId } : {}),
          },
        });
        oportunidadId = nuevaOp.id;
      }

      // 4. Generar Cuentas por Cobrar según esquema_pagos (idempotente)
      const generatedFacturas: Array<{ id: string; folio: string; concepto: string; monto: number }> = [];
      const updatedPlan: EsquemaPagoItem[] = [];

      // Pre-calcular consecutivos para USA y MX si aplica
      let nextUsaNumber = 1573;
      if (generarCxc && destinoCxc === 'USA_USD') {
        const lastUsa = await tx.factura.findFirst({
          where: { es_usa: true },
          orderBy: { numero_usa: 'desc' },
          select: { numero_usa: true },
        });
        nextUsaNumber = lastUsa?.numero_usa ? lastUsa.numero_usa + 15 : 1573;
      }

      let nextMxPrefix = '';
      let nextMxCounter = 5;
      if (generarCxc && destinoCxc === 'MX_SIN_SELLO') {
        const now = new Date();
        nextMxPrefix = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, '0')}`;
        const lastMx = await tx.factura.findFirst({
          where: { es_mx: true },
          orderBy: { numero_mx: 'desc' },
          select: { numero_mx: true },
        });
        if (lastMx?.numero_mx && lastMx.numero_mx.toString().startsWith(nextMxPrefix)) {
          nextMxCounter = parseInt(lastMx.numero_mx.toString().slice(6), 10) + 5;
        }
      }

      const isSinglePayment = plan.length === 1;

      for (let i = 0; i < plan.length; i++) {
        const paso = plan[i];

        // Si este paso ya tiene factura viva en BD, conservarlo sin duplicar
        if (paso.factura_id && existingFacturaIds.has(paso.factura_id)) {
          updatedPlan.push(paso);
          continue;
        }

        if (!generarCxc) {
          updatedPlan.push(paso);
          continue;
        }

        const fechaVen = paso.fecha_estimada
          ? new Date(`${paso.fecha_estimada}T12:00:00Z`)
          : new Date(startDate.getTime() + (Number(paso.dias_credito) || i * 30) * 24 * 60 * 60 * 1000);

        const pasoTotal = round2(paso.monto);
        const pasoSubtotal = round2(
          paso.subtotal !== undefined && paso.subtotal > 0
            ? paso.subtotal
            : cot.incluye_iva
              ? pasoTotal / 1.16
              : pasoTotal
        );

        // Regla crítica anti-doble-IVA:
        // En CFDI 4.0 (Facturapi), FacturaItem.precio_unitario es el monto NETO antes de IVA porque Facturapi suma +16% IVA al timbrar.
        // En MX sin sello, USA USD y Prefactura, el importe de la factura es el monto acordado del paso.
        const useNetBaseForCfdi = destinoCxc === 'CFDI_SAT' && cot.incluye_iva;
        const facturaMontoBase = useNetBaseForCfdi ? pasoSubtotal : pasoTotal;

        // Construir items de la factura
        const facturaItems =
          isSinglePayment && cot.items.length > 0
            ? cot.items.map((it, idx) => {
                // En pago único, clonar todos los ítems exactos del catálogo con sus claves SAT
                const factor = !useNetBaseForCfdi && cot.incluye_iva && subtotalQuote > 0 ? totalQuote / subtotalQuote : 1;
                const unitPrice = round2(it.precio_unitario * factor);
                const lineTotal = round2(it.cantidad * unitPrice);
                const sug = suggestSatKeyForDescription(it.descripcion);
                return {
                  producto_id: it.producto_id || null,
                  linea_producto_id: it.linea_producto_id || it.producto?.linea_producto_id || null,
                  descripcion: it.descripcion,
                  detalle: it.detalle || null,
                  cantidad: it.cantidad,
                  precio_unitario: unitPrice,
                  monto_total: lineTotal,
                  orden: idx,
                  clave_prod_serv: it.clave_prod_serv || it.producto?.clave_prod_serv || sug.clave_prod_serv,
                  clave_unidad: it.clave_unidad || it.producto?.clave_unidad || sug.clave_unidad || 'E48',
                  objeto_imp: it.objeto_imp || it.producto?.objeto_imp || (destinoCxc === 'CFDI_SAT' && cot.incluye_iva ? '02' : '01'),
                };
              })
            : [
                {
                  producto_id: primaryItem?.producto_id || null,
                  linea_producto_id: primaryLineaId,
                  descripcion: `${paso.concepto} — ${nombreProyectoFinal}`.slice(0, 220),
                  detalle: `Cotización ${cot.folio} (${paso.porcentaje}% del proyecto)${itemsResumenTexto ? ` · Servicios: ${itemsResumenTexto}` : ''}`,
                  cantidad: 1,
                  precio_unitario: facturaMontoBase,
                  monto_total: facturaMontoBase,
                  orden: 0,
                  clave_prod_serv: primarySatKey,
                  clave_unidad: primaryUnitKey,
                  objeto_imp: primaryObjImp,
                },
              ];

        const sumItems = round2(facturaItems.reduce((s, it) => s + it.monto_total, 0));
        const montoFacturaFinal = sumItems > 0 ? sumItems : facturaMontoBase;

        const notaFiscal = useNetBaseForCfdi
          ? `Base neta antes de IVA: $${pasoSubtotal.toLocaleString('en-US', { minimumFractionDigits: 2 })} MXN + IVA 16% ($${round2(pasoTotal - pasoSubtotal).toLocaleString('en-US', { minimumFractionDigits: 2 })}) = $${pasoTotal.toLocaleString('en-US', { minimumFractionDigits: 2 })} MXN al timbrar CFDI 4.0.`
          : `Monto acordado: $${pasoTotal.toLocaleString('en-US', { minimumFractionDigits: 2 })} ${moneda}.`;

        const notasFactura = `Generada automáticamente desde Cotización ${cot.folio} · ${paso.concepto} (${paso.porcentaje}%). ${notaFiscal}`;
        const descripcionFactura = isSinglePayment
          ? `${nombreProyectoFinal} (${cot.folio})`
          : `${paso.concepto} · ${nombreProyectoFinal} (${cot.folio})`;

        let folioFactura = '';
        let extraData: Record<string, any> = {};

        if (destinoCxc === 'USA_USD') {
          const numUsa = nextUsaNumber;
          nextUsaNumber += 15;
          folioFactura = `USA-${numUsa}`;
          extraData = {
            es_usa: true,
            numero_usa: numUsa,
            folio_fiscal: crypto.randomUUID().toUpperCase(),
            categoria: 'Ventas Internacionales',
            requiere_cfdi: false,
          };
        } else if (destinoCxc === 'MX_SIN_SELLO') {
          const counterStr = String(nextMxCounter).padStart(2, '0');
          const numMx = parseInt(`${nextMxPrefix}${counterStr}`, 10);
          nextMxCounter += 5;
          folioFactura = `MX-${numMx}`;
          extraData = {
            es_mx: true,
            numero_mx: numMx,
            folio_fiscal: crypto.randomUUID().toUpperCase(),
            categoria: 'Ventas Nacionales',
            requiere_cfdi: false,
          };
        } else if (destinoCxc === 'CFDI_SAT') {
          const suffix = plan.length > 1 ? `-${i + 1}` : '';
          let candidate = `PRE-${cot.folio.replace(/^COT-/i, '')}${suffix}`;
          const existsFolio = await tx.factura.findUnique({ where: { folio: candidate }, select: { id: true } });
          if (existsFolio) {
            candidate = `PRE-${Math.floor(1000 + Math.random() * 9000)}${suffix}`;
          }
          folioFactura = candidate;
          extraData = {
            requiere_cfdi: true,
            estatus_cfdi: 'EN_BORRADOR',
            categoria: 'Ventas y Servicios',
          };
        } else {
          // PREFACTURA estándar
          const suffix = plan.length > 1 ? `-${i + 1}` : '';
          let candidate = `PRE-${cot.folio.replace(/^COT-/i, '')}${suffix}`;
          const existsFolio = await tx.factura.findUnique({ where: { folio: candidate }, select: { id: true } });
          if (existsFolio) {
            candidate = `PRE-${Math.floor(1000 + Math.random() * 9000)}${suffix}`;
          }
          folioFactura = candidate;
          extraData = {
            requiere_cfdi: false,
            categoria: 'Ventas y Servicios',
          };
        }

        const nuevaFactura = await tx.factura.create({
          data: {
            folio: folioFactura,
            cliente_id: cot.cliente_id!,
            cotizacion_id: cot.id,
            proyecto_id: proyectoId,
            linea_producto_id: primaryLineaId,
            monto_total: montoFacturaFinal,
            descripcion: descripcionFactura,
            notas: notasFactura,
            estatus: 'PENDIENTE',
            fecha_emision: new Date(),
            fecha_vencimiento: fechaVen,
            ...extraData,
            items: {
              create: facturaItems,
            },
          },
          select: { id: true, folio: true, monto_total: true },
        });

        generatedFacturas.push({
          id: nuevaFactura.id,
          folio: nuevaFactura.folio,
          concepto: paso.concepto,
          monto: nuevaFactura.monto_total,
        });

        updatedPlan.push({
          ...paso,
          fecha_estimada: paso.fecha_estimada || addDaysIso(startDate, Number(paso.dias_credito) || i * 30),
          factura_id: nuevaFactura.id,
          factura_folio: nuevaFactura.folio,
        });
      }

      // 5. Actualizar Cotización como ACEPTADA y guardar links + esquema_pagos con factura_id
      await tx.cotizacion.update({
        where: { id: cot.id },
        data: {
          estatus: 'ACEPTADA',
          oportunidad_id: oportunidadId,
          proyecto_id: proyectoId,
          esquema_pagos: updatedPlan as any,
        },
      });

      // 6. Registrar trazabilidad en ActividadCRM y AgentActivityLog
      const resumenActividad = [
        `Cotización ${cot.folio} aceptada ($${totalQuote.toLocaleString('en-US', { minimumFractionDigits: 2 })} ${moneda})`,
        proyectoCreado ? `Proyecto ${proyectoCreado.codigo || ''} "${proyectoCreado.nombre}" activado` : null,
        generatedFacturas.length > 0
          ? `${generatedFacturas.length} Cuenta(s) por Cobrar generadas (${generatedFacturas.map((f) => f.folio).join(', ')})`
          : null,
      ]
        .filter(Boolean)
        .join(' · ');

      await tx.actividadCRM.create({
        data: {
          cliente_id: cot.cliente_id!,
          tipo: 'SISTEMA',
          titulo: `Cierre Ganado · ${cot.folio}`,
          descripcion: resumenActividad,
          metadata: {
            cotizacion_id: cot.id,
            oportunidad_id: oportunidadId,
            proyecto_id: proyectoId,
            facturas_generadas: generatedFacturas,
          },
        },
      });

      await tx.agentActivityLog
        .create({
          data: {
            agent_key: 'crm',
            tipo: 'ok',
            titulo: `Cierre Ganado ${cot.folio} · ${cot.cliente!.empresa || cot.cliente!.nombre}`,
            detalle: resumenActividad,
            referencia_tipo: 'COTIZACION',
            referencia_id: cot.id,
            ejecutado_por: 'Pipeline Comercial ERP',
          },
        })
        .catch(() => null);

      return {
        oportunidadId,
        proyecto: proyectoCreado,
        facturasGeneradas: generatedFacturas,
      };
    });

    revalidatePipelinePaths(cot.cliente_id, cot.id, txResult.proyecto?.id);
    return {
      success: true as const,
      ...txResult,
    };
  } catch (error: any) {
    console.error('Error en ganarCotizacionYActivarFlujo:', error);
    return {
      success: false as const,
      error: error?.message || 'Ocurrió un error al activar el proyecto y las cuentas por cobrar.',
    };
  }
}

/**
 * Permite abrir un Proyecto directamente desde una Oportunidad ganada (cuando aún no tiene cotización)
 */
export async function activarProyectoDesdeOportunidad(
  oportunidadId: string,
  options: { nombre_proyecto?: string; fecha_inicio?: string | null } = {}
) {
  try {
    const op = await prisma.oportunidad.findUnique({
      where: { id: oportunidadId },
      include: { cliente: true, proyecto: true },
    });
    if (!op) {
      return { success: false as const, error: 'Oportunidad no encontrada.' };
    }
    if (op.proyecto) {
      return { success: true as const, proyecto: op.proyecto, alreadyExisted: true };
    }

    const startDate = options.fecha_inicio ? new Date(`${options.fecha_inicio}T12:00:00Z`) : new Date();
    const nombreProyecto = options.nombre_proyecto?.trim() || op.titulo;

    const proyecto = await prisma.$transaction(async (tx) => {
      const codigo = await getNextProyectoCodigoTx(tx);
      const created = await tx.proyecto.create({
        data: {
          nombre: nombreProyecto,
          codigo,
          descripcion: `Proyecto originado desde Oportunidad CRM "${op.titulo}" ($${op.valor_estimado.toLocaleString('en-US')} ${op.moneda || 'MXN'}).`,
          cliente_id: op.cliente_id,
          estado: 'ACTIVO',
          fecha_inicio: startDate,
        },
      });

      await tx.oportunidad.update({
        where: { id: op.id },
        data: {
          etapa: 'GANADO',
          proyecto_id: created.id,
        },
      });

      if (op.cliente.estatus === 'LEAD') {
        await tx.cliente.update({
          where: { id: op.cliente_id },
          data: { estatus: 'ACTIVO' },
        });
      }

      await tx.actividadCRM.create({
        data: {
          cliente_id: op.cliente_id,
          tipo: 'SISTEMA',
          titulo: `Proyecto ${codigo} creado desde oportunidad ganada`,
          descripcion: `Oportunidad "${op.titulo}" marcada como GANADA y convertida en proyecto ${codigo}.`,
          metadata: { oportunidad_id: op.id, proyecto_id: created.id },
        },
      });

      return created;
    });

    revalidatePipelinePaths(op.cliente_id, null, proyecto.id);
    return { success: true as const, proyecto, alreadyExisted: false };
  } catch (error: any) {
    console.error('Error en activarProyectoDesdeOportunidad:', error);
    return { success: false as const, error: error?.message || 'No se pudo crear el proyecto.' };
  }
}
