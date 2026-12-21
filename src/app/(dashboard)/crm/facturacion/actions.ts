'use server';

import { prisma } from "@/lib/prisma";
import { revalidatePath } from "next/cache";
import { MetodoPagoCFDI } from "@prisma/client";
import {
  getSatUnitName,
  normalizeLegalNameForSAT,
  suggestSatKeyForDescription,
  validateCfdi40Payload,
} from "@/lib/fiscal/satCatalogos";

export type FacturaItemInput = {
  id?: string | null;
  producto_id?: string | null;
  linea_producto_id?: string | null;
  descripcion: string;
  detalle?: string | null;
  cantidad: number;
  precio_unitario: number;
  monto_total?: number;
  clave_prod_serv?: string | null;
  clave_unidad?: string | null;
  objeto_imp?: string | null;
};

function normalizeFacturaItems(items?: FacturaItemInput[]) {
  if (!Array.isArray(items)) return [];
  return items
    .filter((item) => item && (item.descripcion?.trim() || Number(item.precio_unitario) > 0))
    .map((item, index) => {
      const cantidad = Math.max(0.01, Number(item.cantidad) || 1);
      const precio_unitario = Math.max(0, Number(item.precio_unitario) || 0);
      const monto_total = Number((cantidad * precio_unitario).toFixed(2));
      const descripcion = item.descripcion?.trim() || 'Concepto';
      const suggested = suggestSatKeyForDescription(descripcion);
      return {
        producto_id: item.producto_id || null,
        linea_producto_id: item.linea_producto_id || null,
        descripcion,
        detalle: item.detalle?.trim() || null,
        cantidad,
        precio_unitario,
        monto_total,
        orden: index,
        clave_prod_serv: item.clave_prod_serv?.trim() || suggested.clave_prod_serv,
        clave_unidad: item.clave_unidad?.trim() || suggested.clave_unidad || 'E48',
        objeto_imp: item.objeto_imp?.trim() || suggested.objeto_imp || '02',
      };
    });
}

function buildItemsSummary(items: ReturnType<typeof normalizeFacturaItems>, fallback?: string) {
  if (items.length === 0) return fallback?.trim() || undefined;
  if (items.length === 1) {
    const first = items[0];
    return first.cantidad !== 1 ? `${first.cantidad}x ${first.descripcion}` : first.descripcion;
  }
  const extra = items.length - 1;
  return `${items[0].descripcion} (+${extra} ${extra === 1 ? 'concepto más' : 'conceptos más'})`;
}

export async function createPrefactura(data: { cliente_id: string, monto_total: number, cotizacion_id?: string, fecha_vencimiento?: string, descripcion?: string, notas?: string, linea_producto_id?: string, categoria?: string, proyecto_id?: string, items?: FacturaItemInput[] }) {
  try {
    const folio = `PRE-${Math.floor(1000 + Math.random() * 9000)}`;
    const fechaVen = data.fecha_vencimiento ? new Date(`${data.fecha_vencimiento}T12:00:00Z`) : new Date(Date.now() + 15 * 24 * 60 * 60 * 1000);
    const normalizedItems = normalizeFacturaItems(data.items);
    const computedTotal = normalizedItems.length > 0
      ? Number(normalizedItems.reduce((sum, i) => sum + i.monto_total, 0).toFixed(2))
      : data.monto_total;
    const montoFinal = computedTotal > 0 ? computedTotal : data.monto_total;
    const descripcionFinal = normalizedItems.length > 0
      ? buildItemsSummary(normalizedItems, data.descripcion)
      : (data.descripcion?.trim() || undefined);
    const lineaFinal = data.linea_producto_id || normalizedItems.find((i) => i.linea_producto_id)?.linea_producto_id || null;

    const factura = await prisma.factura.create({
      data: {
        folio,
        cliente_id: data.cliente_id,
        cotizacion_id: data.cotizacion_id,
        monto_total: montoFinal,
        descripcion: descripcionFinal,
        notas: data.notas?.trim() || null,
        estatus: 'PENDIENTE',
        fecha_emision: new Date(),
        fecha_vencimiento: fechaVen,
        linea_producto_id: lineaFinal,
        categoria: data.categoria,
        proyecto_id: data.proyecto_id || null,
        ...(normalizedItems.length > 0 && {
          items: {
            create: normalizedItems,
          },
        }),
      },
      include: { items: { orderBy: { orden: 'asc' } } },
    });

    revalidatePath('/crm/facturacion');
    revalidatePath('/contable');
    if (data.cotizacion_id) {
      revalidatePath(`/crm/cotizaciones/${data.cotizacion_id}`);
    }

    return { success: true, factura };
  } catch (error) {
    console.error('Error creating prefactura:', error);
    return { success: false, error: 'Ocurrió un error al crear la cuenta por cobrar / prefactura' };
  }
}

export async function updatePrefactura(id: string, data: { cliente_id: string, monto_total: number, fecha_vencimiento?: string, descripcion?: string, notas?: string, linea_producto_id?: string, categoria?: string, detalle_horas?: string, numero_orden?: string, mes_servicio?: string, tipo_servicio?: string, plataformas?: string, proyecto_id?: string, items?: FacturaItemInput[] }) {
  try {
    const existing = await prisma.factura.findUnique({ where: { id } });
    if (!existing) {
      return { success: false, error: 'Prefactura no encontrada' };
    }

    const isLockedFinancially = existing.estatus === 'PAGADA' || existing.estatus === 'CANCELADA';
    const fechaVen = data.fecha_vencimiento ? new Date(`${data.fecha_vencimiento}T12:00:00Z`) : null;
    const hasItemsPayload = Array.isArray(data.items);
    const normalizedItems = hasItemsPayload ? normalizeFacturaItems(data.items) : [];

    const computedTotal = normalizedItems.length > 0
      ? Number(normalizedItems.reduce((sum, i) => sum + i.monto_total, 0).toFixed(2))
      : data.monto_total;
    const montoFinal = isLockedFinancially
      ? existing.monto_total
      : (computedTotal > 0 ? computedTotal : data.monto_total);

    if (!isLockedFinancially && (existing.monto_pagado || 0) > 0 && montoFinal < existing.monto_pagado) {
      return {
        success: false,
        error: `El monto total ($${montoFinal.toFixed(2)}) no puede ser menor al monto ya pagado ($${existing.monto_pagado.toFixed(2)}).`,
      };
    }

    const descripcionFinal = normalizedItems.length > 0
      ? buildItemsSummary(normalizedItems, data.descripcion)
      : (data.descripcion?.trim() || null);
    const lineaFinal = data.linea_producto_id || normalizedItems.find((i) => i.linea_producto_id)?.linea_producto_id || existing.linea_producto_id || null;

    await prisma.$transaction(async (tx) => {
      if (hasItemsPayload && !isLockedFinancially) {
        await tx.facturaItem.deleteMany({ where: { factura_id: id } });
      }

      await tx.factura.update({
        where: { id },
        data: {
          ...(!isLockedFinancially && {
            cliente_id: data.cliente_id,
            monto_total: montoFinal,
            categoria: data.categoria,
            linea_producto_id: lineaFinal,
          }),
          descripcion: descripcionFinal,
          notas: data.notas !== undefined ? (data.notas.trim() || null) : existing.notas,
          detalle_horas: data.detalle_horas,
          numero_orden: data.numero_orden,
          mes_servicio: data.mes_servicio,
          tipo_servicio: data.tipo_servicio,
          plataformas: data.plataformas,
          proyecto_id: data.proyecto_id || null,
          ...(fechaVen && !isLockedFinancially && { fecha_vencimiento: fechaVen }),
          ...(hasItemsPayload && !isLockedFinancially && normalizedItems.length > 0 && {
            items: {
              create: normalizedItems,
            },
          }),
        }
      });
    });

    revalidatePath('/crm/facturacion');
    revalidatePath('/contable');
    return { success: true };
  } catch (error) {
    console.error('Error updating prefactura:', error);
    return { success: false, error: 'Error al actualizar la prefactura' };
  }
}

export async function eliminarFactura(id: string) {
  try {
    // Verificar si tiene pagos
    const factura = await prisma.factura.findUnique({ where: { id } });
    if (factura && factura.monto_pagado && factura.monto_pagado > 0) {
      return { success: false, error: 'No se puede eliminar una factura que ya tiene pagos registrados.' };
    }
    await prisma.factura.delete({ where: { id } });
    revalidatePath('/crm/facturacion');
    return { success: true };
  } catch (error) {
    return { success: false, error: 'Error al eliminar la factura' };
  }
}

export async function markFacturaAsPagada(id: string, registerInFinance: boolean) {
  try {
    const factura = await prisma.factura.findUnique({
      where: { id },
      include: { cliente: true }
    });

    if (!factura) throw new Error('Factura no encontrada');

    await prisma.factura.update({
      where: { id },
      data: { estatus: 'PAGADA' }
    });

    if (registerInFinance) {
      // Create associated finance movement
      await prisma.movimientoFinanciero.create({
        data: {
          fecha: new Date(),
          descripcion: `Pago de Factura ${factura.folio} - ${factura.cliente.nombre}`,
          monto: factura.monto_total,
          tipo_flujo: 'OPERATIVO',
          sentido: 'INGRESO',
          origen: 'Transferencia / Banco',
          categoria_ingreso: factura.categoria || 'Ventas y Servicios',
          linea_producto_id: factura.linea_producto_id || null
        }
      });
    }

    revalidatePath('/crm/facturacion');
    revalidatePath('/contable');
    return { success: true };
  } catch (error) {
    console.error('Error marking factura pagada:', error);
    return { success: false, error: 'Error al actualizar el estado a pagada' };
  }
}

// ---------------------------
// FAVORITOS (CXC)
// ---------------------------
export async function saveFavoritoCXC(data: { titulo: string, monto: number, descripcion?: string, cliente_id: string }) {
  try {
    await prisma.transaccionFrecuente.create({
      data: {
        tipo: 'CXC',
        titulo: data.titulo,
        monto: data.monto,
        descripcion: data.descripcion,
        cliente_id: data.cliente_id
      }
    });
    revalidatePath('/crm/facturacion');
    return { success: true };
  } catch (error) {
    console.error('Error saving favorito:', error);
    return { success: false, error: 'Error al guardar favorito' };
  }
}

export async function deleteFavoritoCXC(id: string) {
  try {
    await prisma.transaccionFrecuente.delete({ where: { id } });
    revalidatePath('/crm/facturacion');
    return { success: true };
  } catch (error) {
    console.error('Error deleting favorito:', error);
    return { success: false, error: 'Error al eliminar favorito' };
  }
}

export async function solicitarFacturacionCFDI(facturaId: string) {
  try {
    const factura = await prisma.factura.update({
      where: { id: facturaId },
      data: {
        requiere_cfdi: true,
        estatus_cfdi: 'EN_BORRADOR'
      }
    });

    revalidatePath('/crm/facturacion');
    return { success: true, factura };
  } catch (error) {
    console.error('Error solicitando CFDI:', error);
    return { success: false, error: 'Ocurrió un error al mover la prefactura a CFDI' };
  }
}

export type TimbradoItemOverride = {
  id?: string | null;
  orden?: number;
  descripcion: string;
  detalle?: string | null;
  cantidad: number;
  precio_unitario: number;
  clave_prod_serv: string;
  clave_unidad: string;
  objeto_imp: string;
};

export async function timbrarFacturaCFDI(facturaId: string, timbradoData: {
  uso_cfdi: string;
  regimen_fiscal: string;
  forma_pago: string;
  metodo_pago: string;
  exportacion?: string;
  tipo_cambio?: number | null;
  iva_incluido?: boolean;
  enviar_al_cliente?: boolean;
  receptor?: {
    rfc_taxid?: string;
    razon_social?: string;
    codigo_postal?: string;
    email?: string;
  };
  items?: TimbradoItemOverride[];
  // Compatibilidad hacia atrás si llega una sola clave global
  clave_producto?: string;
  clave_unidad?: string;
}) {
  try {
    const factura = await prisma.factura.findUnique({
      where: { id: facturaId },
      include: {
        cliente: true,
        items: {
          orderBy: { orden: 'asc' },
          include: {
            producto: {
              select: { clave_prod_serv: true, clave_unidad: true, objeto_imp: true },
            },
          },
        },
      },
    });

    if (!factura) throw new Error("Factura no encontrada");

    // 1. Resolver datos fiscales del receptor (permitiendo corrección rápida desde el modal)
    const rfcFinal = (timbradoData.receptor?.rfc_taxid ?? factura.cliente.rfc_taxid ?? '').trim().toUpperCase();
    const razonRaw = (timbradoData.receptor?.razon_social ?? factura.cliente.razon_social ?? factura.cliente.nombre ?? '').trim();
    const cpFinal = (timbradoData.receptor?.codigo_postal ?? factura.cliente.codigo_postal ?? '').trim();
    const emailFinal = (timbradoData.receptor?.email ?? factura.cliente.email ?? '').trim() || undefined;

    // 2. Resolver conceptos con claves SAT individuales por producto/servicio
    const fallbackProdKey = timbradoData.clave_producto?.trim();
    const fallbackUnitKey = timbradoData.clave_unidad?.trim() || 'E48';

    const resolvedItems: TimbradoItemOverride[] =
      Array.isArray(timbradoData.items) && timbradoData.items.length > 0
        ? timbradoData.items.map((it, idx) => {
            const sug = suggestSatKeyForDescription(it.descripcion);
            return {
              id: it.id || null,
              orden: it.orden ?? idx,
              descripcion: it.descripcion.trim(),
              detalle: it.detalle?.trim() || null,
              cantidad: Math.max(0.01, Number(it.cantidad) || 1),
              precio_unitario: Math.max(0, Number(it.precio_unitario) || 0),
              clave_prod_serv: (it.clave_prod_serv || fallbackProdKey || sug.clave_prod_serv).trim(),
              clave_unidad: (it.clave_unidad || fallbackUnitKey || sug.clave_unidad).trim(),
              objeto_imp: (it.objeto_imp || sug.objeto_imp || '02').trim(),
            };
          })
        : factura.items && factura.items.length > 0
          ? factura.items.map((it, idx) => {
              const sug = suggestSatKeyForDescription(it.descripcion);
              return {
                id: it.id,
                orden: idx,
                descripcion: it.descripcion,
                detalle: it.detalle,
                cantidad: it.cantidad || 1,
                precio_unitario: it.precio_unitario,
                clave_prod_serv: (it.clave_prod_serv || it.producto?.clave_prod_serv || fallbackProdKey || sug.clave_prod_serv).trim(),
                clave_unidad: (it.clave_unidad || it.producto?.clave_unidad || fallbackUnitKey || sug.clave_unidad).trim(),
                objeto_imp: (it.objeto_imp || it.producto?.objeto_imp || sug.objeto_imp || '02').trim(),
              };
            })
          : [
              (() => {
                const desc = factura.descripcion || 'Servicios profesionales';
                const sug = suggestSatKeyForDescription(desc);
                return {
                  orden: 0,
                  descripcion: desc,
                  detalle: null,
                  cantidad: 1,
                  precio_unitario: factura.monto_total,
                  clave_prod_serv: (fallbackProdKey || sug.clave_prod_serv).trim(),
                  clave_unidad: (fallbackUnitKey || sug.clave_unidad).trim(),
                  objeto_imp: sug.objeto_imp || '02',
                };
              })(),
            ];

    // 3. Validación estricta SAT CFDI 4.0 ANTES de llamar a Facturapi
    const moneda = factura.es_usa ? 'USD' : 'MXN';
    const validation = validateCfdi40Payload({
      rfc: rfcFinal,
      razon_social: razonRaw,
      codigo_postal: cpFinal,
      regimen_fiscal: timbradoData.regimen_fiscal,
      uso_cfdi: timbradoData.uso_cfdi,
      metodo_pago: timbradoData.metodo_pago,
      forma_pago: timbradoData.forma_pago,
      moneda,
      tipo_cambio: timbradoData.tipo_cambio,
      items: resolvedItems,
    });

    if (!validation.valid) {
      return {
        success: false,
        error: `Validación SAT CFDI 4.0: ${validation.errors.join(' • ')}`,
      };
    }

    const legalNameSAT = validation.normalizedLegalName || normalizeLegalNameForSAT(razonRaw);

    // 4. Guardar datos fiscales actualizados en Cliente y claves SAT en FacturaItem
    await prisma.cliente.update({
      where: { id: factura.cliente_id },
      data: {
        regimen_fiscal: timbradoData.regimen_fiscal,
        ...(rfcFinal && { rfc_taxid: rfcFinal }),
        ...(legalNameSAT && { razon_social: legalNameSAT }),
        ...(cpFinal && { codigo_postal: cpFinal }),
        ...(emailFinal && { email: emailFinal }),
      },
    });

    for (const it of resolvedItems) {
      if (it.id) {
        await prisma.facturaItem
          .update({
            where: { id: it.id },
            data: {
              clave_prod_serv: it.clave_prod_serv,
              clave_unidad: it.clave_unidad,
              objeto_imp: it.objeto_imp,
            },
          })
          .catch(() => null);
      }
    }

    // 5. Inicializar cliente Facturapi y crear receptor conforme a CSF 4.0
    const { getFacturapiClient } = await import('@/lib/facturapi');
    const { uploadFiscalDocument } = await import('@/lib/fiscal/storageHelper');
    const facturapi = await getFacturapiClient();

    const customer = await facturapi.customers.create({
      legal_name: legalNameSAT,
      tax_id: rfcFinal,
      tax_system: timbradoData.regimen_fiscal,
      address: {
        zip: cpFinal,
      },
      email: emailFinal,
    });

    // 6. Construir conceptos CFDI 4.0 individuales (cada uno con su clave SAT, unidad y objeto de impuesto)
    const taxIncluded = timbradoData.iva_incluido === true;
    const invoiceItems = resolvedItems.map((it) => {
      const desc = it.detalle ? `${it.descripcion} - ${it.detalle}` : it.descripcion;
      const appliesIva = it.objeto_imp === '02';
      return {
        quantity: it.cantidad,
        product: {
          description: desc.slice(0, 990),
          product_key: it.clave_prod_serv,
          unit_key: it.clave_unidad,
          unit_name: getSatUnitName(it.clave_unidad),
          price: it.precio_unitario,
          taxability: it.objeto_imp,
          tax_included: taxIncluded,
          taxes: appliesIva ? [{ type: 'IVA', rate: 0.16 }] : [],
        },
      };
    });

    // 7. Timbrar Factura CFDI 4.0 ante el SAT vía Facturapi
    const invoice = await facturapi.invoices.create({
      customer: customer.id,
      items: invoiceItems as any,
      use: timbradoData.uso_cfdi,
      payment_form: timbradoData.forma_pago,
      payment_method: timbradoData.metodo_pago,
      currency: moneda,
      ...(moneda === 'USD' && timbradoData.tipo_cambio ? { exchange: Number(timbradoData.tipo_cambio) } : {}),
      export: timbradoData.exportacion || (factura.es_usa ? '04' : '01'),
    });

    // 4. Descargar PDF y XML reales y archivarlos en Supabase Storage
    const monthStr = new Date().toISOString().slice(0, 7);
    const baseFile = `CFDI_${invoice.folio_number || invoice.id}`;
    let urlPdf: string | null = invoice.verification_url || null;
    let urlXml: string | null = invoice.verification_url || null;

    const streamToBuffer = async (stream: any): Promise<Buffer | null> => {
      if (!stream) return null;
      if (Buffer.isBuffer(stream)) return stream;
      if (typeof stream[Symbol.asyncIterator] === 'function') {
        const chunks: Buffer[] = [];
        for await (const chunk of stream) {
          chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
        }
        return Buffer.concat(chunks);
      }
      return null;
    };

    try {
      const [pdfStream, xmlStream] = await Promise.all([
        facturapi.invoices.downloadPdf(invoice.id),
        facturapi.invoices.downloadXml(invoice.id),
      ]);
      const [pdfBuf, xmlBuf] = await Promise.all([
        streamToBuffer(pdfStream),
        streamToBuffer(xmlStream),
      ]);
      const [storedPdf, storedXml] = await Promise.all([
        pdfBuf
          ? uploadFiscalDocument({
              folder: 'emitidas',
              monthStr,
              fileName: `${baseFile}.pdf`,
              content: pdfBuf,
              contentType: 'application/pdf',
            })
          : Promise.resolve(null),
        xmlBuf
          ? uploadFiscalDocument({
              folder: 'emitidas',
              monthStr,
              fileName: `${baseFile}.xml`,
              content: xmlBuf,
              contentType: 'application/xml',
            })
          : Promise.resolve(null),
      ]);
      if (storedPdf) urlPdf = storedPdf;
      if (storedXml) urlXml = storedXml;
    } catch (dlErr) {
      console.warn('[Facturapi] No se pudieron almacenar binarios PDF/XML, usando verification_url:', dlErr);
    }

    // 5. Enviar automáticamente al cliente si tiene correo y se solicitó
    if (timbradoData.enviar_al_cliente !== false && emailFinal) {
      try {
        await facturapi.invoices.sendByEmail(invoice.id, { email: emailFinal });
      } catch (mailErr) {
        console.warn('[Facturapi] Timbrada OK pero falló sendByEmail:', mailErr);
      }
    }

    const updatedFactura = await prisma.factura.update({
      where: { id: facturaId },
      data: {
        estatus_cfdi: 'FACTURADO',
        monto_total: typeof invoice.total === 'number' && invoice.total > 0 ? invoice.total : factura.monto_total,
        folio_fiscal: invoice.folio_number?.toString() || invoice.id,
        uuid_sat: invoice.uuid,
        facturapi_id: invoice.id,
        url_pdf: urlPdf,
        url_xml: urlXml,
        fecha_facturado: new Date(),
        forma_pago: timbradoData.forma_pago,
        metodo_pago: timbradoData.metodo_pago as MetodoPagoCFDI,
        uso_cfdi: timbradoData.uso_cfdi
      }
    });

    const satKeysSummary = Array.from(new Set(resolvedItems.map((i) => i.clave_prod_serv))).join(', ');

    await prisma.agentActivityLog
      .create({
        data: {
          agent_key: 'factura',
          tipo: 'ok',
          titulo: `CFDI 4.0 timbrado en Facturapi · ${updatedFactura.folio_fiscal} (${factura.cliente.empresa || factura.cliente.nombre})`,
          detalle: `UUID: ${invoice.uuid} · Total: $${updatedFactura.monto_total.toFixed(2)} ${moneda} · Conceptos: ${resolvedItems.length} · Claves SAT: ${satKeysSummary}`,
          referencia_tipo: 'FACTURA',
          referencia_id: updatedFactura.id,
          ejecutado_por: 'Facturapi CFDI 4.0',
        },
      })
      .catch(() => null);

    revalidatePath('/crm/facturacion');
    revalidatePath('/contable');
    revalidatePath('/oficina-virtual');
    return { success: true, factura: updatedFactura };
  } catch (error: any) {
    console.error('Error timbrando CFDI:', error);
    return { success: false, error: error.message || 'Error desconocido al timbrar' };
  }
}

export async function crearFacturaUSA(data: { cliente_id: string, monto_total: number, monto_mxn_estimado?: number, descripcion?: string, notas?: string, linea_producto_id?: string, categoria?: string, detalle_horas?: string, numero_orden?: string, proyecto_id?: string, items?: FacturaItemInput[] }) {
  try {
    // Buscar la última factura USA para obtener el número actual
    const lastUsa = await prisma.factura.findFirst({
      where: { es_usa: true },
      orderBy: { numero_usa: 'desc' }
    });

    const nextNumero = lastUsa && lastUsa.numero_usa ? lastUsa.numero_usa + 15 : 1573;
    
    // Generar un UUID único para el folio fiscal de la exportación
    const folioFiscal = crypto.randomUUID().toUpperCase();
    const folio = `USA-${nextNumero}`;
    const normalizedItems = normalizeFacturaItems(data.items);
    const computedTotal = normalizedItems.length > 0
      ? Number(normalizedItems.reduce((sum, i) => sum + i.monto_total, 0).toFixed(2))
      : data.monto_total;
    const montoFinal = computedTotal > 0 ? computedTotal : data.monto_total;
    const descripcionFinal = normalizedItems.length > 0
      ? buildItemsSummary(normalizedItems, data.descripcion)
      : (data.descripcion?.trim() || undefined);
    const lineaFinal = data.linea_producto_id || normalizedItems.find((i) => i.linea_producto_id)?.linea_producto_id || null;

    const factura = await prisma.factura.create({
      data: {
        folio,
        cliente_id: data.cliente_id,
        monto_total: montoFinal,
        monto_mxn_estimado: data.monto_mxn_estimado,
        descripcion: descripcionFinal,
        notas: data.notas?.trim() || null,
        estatus: 'PENDIENTE',
        fecha_emision: new Date(),
        es_usa: true,
        numero_usa: nextNumero,
        folio_fiscal: folioFiscal,
        linea_producto_id: lineaFinal,
        categoria: data.categoria || 'Ventas Internacionales',
        detalle_horas: data.detalle_horas,
        numero_orden: data.numero_orden,
        proyecto_id: data.proyecto_id || null,
        ...(normalizedItems.length > 0 && {
          items: { create: normalizedItems },
        }),
      }
    });

    revalidatePath('/crm/facturacion');
    return { success: true, factura };
  } catch (error) {
    console.error('Error creating USA Invoice:', error);
    return { success: false, error: 'No se pudo crear la Factura USA' };
  }
}

export async function crearFacturaMX(data: { cliente_id: string, monto_total: number, descripcion?: string, notas?: string, linea_producto_id?: string, categoria?: string, mes_servicio?: string, tipo_servicio?: string, plataformas?: string, proyecto_id?: string, items?: FacturaItemInput[] }) {
  try {
    const currentDate = new Date();
    const currentYear = currentDate.getFullYear();
    const currentMonth = (currentDate.getMonth() + 1).toString().padStart(2, '0');
    const prefix = `${currentYear}${currentMonth}`; // ej: 202607

    // Buscar la última factura MX para obtener el número actual
    const lastMx = await prisma.factura.findFirst({
      where: { es_mx: true },
      orderBy: { numero_mx: 'desc' }
    });

    let nextNumeroStr = `${prefix}05`; // Inicia en 05
    
    if (lastMx && lastMx.numero_mx) {
      const lastNumeroStr = lastMx.numero_mx.toString();
      // Si la última factura es del mismo año y mes
      if (lastNumeroStr.startsWith(prefix)) {
        const lastCounter = parseInt(lastNumeroStr.slice(6));
        const nextCounter = (lastCounter + 5).toString().padStart(2, '0');
        nextNumeroStr = `${prefix}${nextCounter}`;
      }
    }

    const nextNumero = parseInt(nextNumeroStr);
    
    // Generar un UUID único para el folio fiscal de MX
    const folioFiscal = crypto.randomUUID().toUpperCase();
    const folio = `MX-${nextNumero}`;
    const normalizedItems = normalizeFacturaItems(data.items);
    const computedTotal = normalizedItems.length > 0
      ? Number(normalizedItems.reduce((sum, i) => sum + i.monto_total, 0).toFixed(2))
      : data.monto_total;
    const montoFinal = computedTotal > 0 ? computedTotal : data.monto_total;
    const descripcionFinal = normalizedItems.length > 0
      ? buildItemsSummary(normalizedItems, data.descripcion)
      : (data.descripcion?.trim() || undefined);
    const lineaFinal = data.linea_producto_id || normalizedItems.find((i) => i.linea_producto_id)?.linea_producto_id || null;

    const factura = await prisma.factura.create({
      data: {
        folio,
        cliente_id: data.cliente_id,
        monto_total: montoFinal,
        descripcion: descripcionFinal,
        notas: data.notas?.trim() || null,
        estatus: 'PENDIENTE',
        fecha_emision: new Date(),
        es_mx: true,
        numero_mx: nextNumero,
        folio_fiscal: folioFiscal,
        linea_producto_id: lineaFinal,
        categoria: data.categoria || 'Ventas Nacionales',
        mes_servicio: data.mes_servicio,
        tipo_servicio: data.tipo_servicio,
        plataformas: data.plataformas,
        proyecto_id: data.proyecto_id || null,
        ...(normalizedItems.length > 0 && {
          items: { create: normalizedItems },
        }),
      }
    });

    revalidatePath('/crm/facturacion');
    return { success: true, factura };
  } catch (error) {
    console.error('Error creating MX Invoice:', error);
    return { success: false, error: 'No se pudo crear la Factura MX' };
  }
}

export async function configurarRecurrenciaFactura(
  facturaId: string,
  config: {
    activa: boolean;
    frecuencia: 'MENSUAL' | 'QUINCENAL' | 'TRIMESTRAL' | 'ANUAL';
    dia_mes: number;
    duracion: 'INFINITA' | '3_MESES' | '6_MESES' | '12_MESES' | 'HASTA_FECHA';
    total_ciclos?: number | null;
    fecha_fin?: string | null;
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
    const totalCiclos =
      config.total_ciclos !== undefined ? config.total_ciclos : ciclosMap[config.duracion] ?? null;

    const updated = await prisma.factura.update({
      where: { id: facturaId },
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

    revalidatePath('/crm/facturacion');
    revalidatePath('/contable');
    revalidatePath('/oficina-virtual');
    return { success: true, factura: updated };
  } catch (error: any) {
    console.error('Error configurando recurrencia:', error);
    return { success: false, error: error?.message || 'No se pudo guardar la recurrencia' };
  }
}

export async function ejecutarFacturasRecurrentesAction() {
  try {
    const { processRecurringInvoices } = await import('@/lib/fiscal/recurringInvoices');
    const res = await processRecurringInvoices({ triggeredBy: 'Facturación ERP' });
    revalidatePath('/crm/facturacion');
    revalidatePath('/contable');
    revalidatePath('/oficina-virtual');
    return { success: true, ...res };
  } catch (error: any) {
    console.error('Error generando facturas recurrentes:', error);
    return { success: false, error: error?.message || 'Error al generar facturas recurrentes' };
  }
}
