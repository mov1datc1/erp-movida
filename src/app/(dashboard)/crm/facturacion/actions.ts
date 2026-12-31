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

export async function createPrefactura(data: { cliente_id: string, monto_total: number, cotizacion_id?: string, fecha_vencimiento?: string, descripcion?: string, notas?: string, linea_producto_id?: string, categoria?: string, proyecto_id?: string, servicio_cliente_id?: string, items?: FacturaItemInput[] }) {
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
        proyecto_id: data.servicio_cliente_id ? null : (data.proyecto_id || null),
        servicio_cliente_id: data.servicio_cliente_id || null,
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
    revalidatePath('/servicios');
    if (data.cotizacion_id) {
      revalidatePath(`/crm/cotizaciones/${data.cotizacion_id}`);
    }

    return { success: true, factura };
  } catch (error) {
    console.error('Error creating prefactura:', error);
    return { success: false, error: 'Ocurrió un error al crear la cuenta por cobrar / prefactura' };
  }
}

export async function updatePrefactura(id: string, data: { cliente_id: string, monto_total: number, fecha_vencimiento?: string, descripcion?: string, notas?: string, linea_producto_id?: string, categoria?: string, detalle_horas?: string, numero_orden?: string, mes_servicio?: string, tipo_servicio?: string, plataformas?: string, proyecto_id?: string, servicio_cliente_id?: string, items?: FacturaItemInput[] }) {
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
          proyecto_id: data.servicio_cliente_id ? null : (data.proyecto_id || null),
          servicio_cliente_id: data.servicio_cliente_id || null,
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
    revalidatePath('/servicios');
    return { success: true };
  } catch (error) {
    console.error('Error updating prefactura:', error);
    return { success: false, error: 'Error al actualizar la prefactura' };
  }
}

export async function eliminarFactura(id: string) {
  try {
    const factura = await prisma.factura.findUnique({ where: { id } });
    if (!factura) {
      return { success: false, error: 'Factura no encontrada.' };
    }
    // Bloqueo fiscal obligatorio: un CFDI timbrado ante el SAT NO puede borrarse de la base de datos
    if (factura.uuid_sat || factura.facturapi_id || factura.estatus_cfdi === 'FACTURADO' || factura.estatus_cfdi === 'CANCELADO') {
      return {
        success: false,
        error:
          'Esta factura ya fue timbrada ante el SAT (CFDI 4.0) y NO puede eliminarse. Abre su "Expediente Fiscal" y usa "Cancelar ante el SAT" para solicitar su cancelación oficial y descargar el Acuse.',
      };
    }
    if (factura.monto_pagado && factura.monto_pagado > 0) {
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
    revalidatePath('/servicios');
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

    // 4. Descargar PDF y XML reales y archivarlos en Supabase Storage (con sufijo UUID para evitar colisión Sandbox vs Live)
    const monthStr = new Date().toISOString().slice(0, 7);
    const uuidShort = (invoice.uuid || invoice.id || '').replace(/[^a-zA-Z0-9]/g, '').slice(0, 8);
    const baseFile = `CFDI_${invoice.folio_number || invoice.id}_${uuidShort}`;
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
    revalidatePath('/servicios');
    revalidatePath('/oficina-virtual');
    return { success: true, factura: updatedFactura };
  } catch (error: any) {
    console.error('Error timbrando CFDI:', error);
    const errMsg = error?.response?.data?.message || error?.message || 'Error desconocido al timbrar';
    await prisma.agentActivityLog
      .create({
        data: {
          agent_key: 'factura',
          tipo: 'error',
          titulo: `Rechazo al timbrar CFDI 4.0 · Factura ${facturaId.slice(0, 8)}`,
          detalle: errMsg,
          referencia_tipo: 'FACTURA',
          referencia_id: facturaId,
          ejecutado_por: 'Facturapi CFDI 4.0',
        },
      })
      .catch(() => null);
    return { success: false, error: errMsg };
  }
}

export async function crearFacturaUSA(data: { cliente_id: string, monto_total: number, monto_mxn_estimado?: number, descripcion?: string, notas?: string, linea_producto_id?: string, categoria?: string, detalle_horas?: string, numero_orden?: string, proyecto_id?: string, servicio_cliente_id?: string, items?: FacturaItemInput[] }) {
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
        proyecto_id: data.servicio_cliente_id ? null : (data.proyecto_id || null),
        servicio_cliente_id: data.servicio_cliente_id || null,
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

export async function crearFacturaMX(data: { cliente_id: string, monto_total: number, descripcion?: string, notas?: string, linea_producto_id?: string, categoria?: string, mes_servicio?: string, tipo_servicio?: string, plataformas?: string, proyecto_id?: string, servicio_cliente_id?: string, items?: FacturaItemInput[] }) {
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
        proyecto_id: data.servicio_cliente_id ? null : (data.proyecto_id || null),
        servicio_cliente_id: data.servicio_cliente_id || null,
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
    revalidatePath('/servicios');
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
    revalidatePath('/servicios');
    revalidatePath('/oficina-virtual');
    return { success: true, ...res };
  } catch (error: any) {
    console.error('Error generando facturas recurrentes:', error);
    return { success: false, error: error?.message || 'Error al generar facturas recurrentes' };
  }
}

export async function generarFacturaRecurrenteIndividualAction(facturaId: string): Promise<{
  success: boolean;
  folio?: string;
  facturaId?: string;
  message?: string;
  error?: string;
}> {
  try {
    const { generateSingleRecurringInvoice } = await import('@/lib/fiscal/recurringInvoices');
    const res = await generateSingleRecurringInvoice(facturaId, {
      triggeredBy: 'Facturación ERP (Ciclo individual)',
    });
    if (res.success) {
      revalidatePath('/crm/facturacion');
      revalidatePath('/contable');
      revalidatePath('/oficina-virtual');
    }
    return res;
  } catch (error: any) {
    console.error('Error generando factura recurrente individual:', error);
    return { success: false, error: error?.message || 'Error al generar la factura de este mes' };
  }
}

// =========================================================================
// COMPLEMENTO DE PAGO (REP 2.0 / CFDI TIPO 'P') PARA FACTURAS PPD
// =========================================================================

export type TimbradoREPInput = {
  fecha_pago: string;        // YYYY-MM-DD
  hora_pago: string;         // HH:mm
  forma_pago_sat: string;    // '03', '31', '04', '28', '01', '02', etc. (NO '99')
  monto_pagado?: number;     // Importe del abono
  num_parcialidad: number;   // 1, 2, 3...
  saldo_anterior: number;    // ImpSaldoAnt antes del abono
  num_operacion?: string;    // Referencia / clave de rastreo SPEI
  tipo_cambio?: number | null; // Si USD
  rfc_emisor_cta_ord?: string;
  nom_banco_ord_ext?: string;
  cta_ordenante?: string;
  rfc_emisor_cta_ben?: string;
  cta_beneficiario?: string;
  objeto_imp_dr?: string;    // '02' (default IVA 16%) | '01' (No objeto)
  enviar_al_cliente?: boolean;
  email_cliente?: string;
};

export async function timbrarComplementoPagoREP(pagoId: string, repData: TimbradoREPInput) {
  try {
    const pago = await prisma.pagoParcial.findUnique({
      where: { id: pagoId },
      include: {
        factura: {
          include: {
            cliente: true,
            pagos_parciales: { orderBy: { createdAt: 'asc' } },
          },
        },
      },
    });

    if (!pago || !pago.factura) {
      return { success: false, error: 'Pago o factura asociada no encontrada.' };
    }

    const factura = pago.factura;
    if ((pago.uuid_complemento || pago.complemento_id) && !pago.complemento_cancelado) {
      return { success: false, error: 'Este abono ya tiene un Complemento de Pago (REP 2.0) timbrado vigente.' };
    }
    if (factura.metodo_pago !== 'PPD') {
      return { success: false, error: 'Solo las facturas timbradas con Método de Pago PPD llevan Complemento de Pago (REP).' };
    }
    if (!factura.uuid_sat) {
      return { success: false, error: 'La factura PPD original debe estar timbrada ante el SAT (tener UUID) antes de emitir un REP.' };
    }

    const cliente = factura.cliente;
    const rfcFinal = (cliente.rfc_taxid || '').trim().toUpperCase();
    const cpFinal = (cliente.codigo_postal || '').trim();
    const regimenFinal = (cliente.regimen_fiscal || '').trim();
    const legalNameSAT = normalizeLegalNameForSAT(cliente.razon_social || cliente.empresa || cliente.nombre);

    if (!rfcFinal || !/^\d{5}$/.test(cpFinal) || !regimenFinal || !legalNameSAT) {
      return {
        success: false,
        error: 'El cliente debe tener RFC, Razón Social, Régimen Fiscal y Código Postal (5 dígitos) completos para timbrar el REP.',
      };
    }

    if (!repData.forma_pago_sat || repData.forma_pago_sat === '99') {
      return {
        success: false,
        error: 'En un Complemento de Pago (REP) la Forma de Pago NO puede ser "99 - Por definir". Elige la forma real (03 SPEI, 31 Intermediario, 04/28 Tarjeta, etc.).',
      };
    }

    if (!/^\d{4}-\d{2}-\d{2}$/.test(repData.fecha_pago || '')) {
      return { success: false, error: 'Indica una Fecha de Pago válida (YYYY-MM-DD).' };
    }
    const horaClean = /^\d{2}:\d{2}/.test(repData.hora_pago || '') ? repData.hora_pago.trim().slice(0, 5) : '12:00';
    const fechaIso = `${repData.fecha_pago}T${horaClean}:00-06:00`;

    const montoPagado = Number((repData.monto_pagado ?? pago.monto).toFixed(2));
    const saldoAnterior = Number((repData.saldo_anterior ?? pago.saldo_anterior ?? factura.monto_total).toFixed(2));
    const numParcialidad = Math.max(1, Math.floor(Number(repData.num_parcialidad) || 1));

    if (montoPagado <= 0) {
      return { success: false, error: 'El monto del abono debe ser mayor a 0.' };
    }
    if (saldoAnterior + 0.05 < montoPagado) {
      return {
        success: false,
        error: `El saldo anterior ($${saldoAnterior.toFixed(2)}) no puede ser menor al importe pagado ($${montoPagado.toFixed(2)}).`,
      };
    }

    const saldoInsoluto = Math.max(0, Number((saldoAnterior - montoPagado).toFixed(2)));
    const moneda = factura.es_usa ? 'USD' : 'MXN';
    if (moneda === 'USD' && (!repData.tipo_cambio || repData.tipo_cambio <= 0)) {
      return { success: false, error: 'Para un REP en USD debes indicar el Tipo de Cambio (DOF) del día del pago.' };
    }

    const objetoImpDr = repData.objeto_imp_dr === '01' ? '01' : '02';
    const baseIva = Number((montoPagado / 1.16).toFixed(6));

    // Validaciones SAT para datos bancarios opcionales (evitar rechazo por cuentas enmascaradas o incompletas)
    const ctaOrdClean = (repData.cta_ordenante || '').trim();
    const ctaBenClean = (repData.cta_beneficiario || '').trim();
    const rfcOrdClean = (repData.rfc_emisor_cta_ord || '').trim().toUpperCase();
    const rfcBenClean = (repData.rfc_emisor_cta_ben || '').trim().toUpperCase();
    const bancoExtClean = (repData.nom_banco_ord_ext || '').trim();

    if (ctaOrdClean.includes('*') || ctaBenClean.includes('*')) {
      return {
        success: false,
        error:
          'El SAT prohíbe cuentas bancarias enmascaradas con asteriscos (ej. 65**2406). Ingresa los 10 a 18 dígitos completos o deja los campos bancarios vacíos.',
      };
    }
    if (ctaBenClean && !rfcBenClean) {
      return {
        success: false,
        error:
          'Si llenas la Cuenta Beneficiario, el SAT exige también el RFC del Banco Beneficiario (o deja ambos en blanco).',
      };
    }
    if (ctaOrdClean && !rfcOrdClean) {
      return {
        success: false,
        error:
          'Si llenas la Cuenta Ordenante, el SAT exige también el RFC del Banco Ordenante (o deja ambos en blanco).',
      };
    }

    const { getFacturapiClient } = await import('@/lib/facturapi');
    const { uploadFiscalDocument } = await import('@/lib/fiscal/storageHelper');
    const facturapi = await getFacturapiClient();

    const emailFinal = (repData.email_cliente ?? cliente.email ?? '').trim() || undefined;
    const customer = await facturapi.customers.create({
      legal_name: legalNameSAT,
      tax_id: rfcFinal,
      tax_system: regimenFinal,
      address: { zip: cpFinal },
      email: emailFinal,
    });

    const relatedDoc: Record<string, any> = {
      uuid: factura.uuid_sat,
      amount: montoPagado,
      installment: numParcialidad,
      last_balance: saldoAnterior,
      currency: moneda,
      ...(moneda === 'USD' && repData.tipo_cambio ? { exchange: Number(repData.tipo_cambio) } : {}),
      folio_number: factura.folio_fiscal || factura.folio,
      taxability: objetoImpDr,
      taxes:
        objetoImpDr === '02'
          ? [{ base: baseIva, type: 'IVA', rate: 0.16, factor: 'Tasa', withholding: false }]
          : [],
    };

    const paymentNode: Record<string, any> = {
      date: fechaIso,
      payment_form: repData.forma_pago_sat,
      currency: moneda,
      ...(moneda === 'USD' && repData.tipo_cambio ? { exchange: Number(repData.tipo_cambio) } : {}),
      ...(repData.num_operacion?.trim() ? { numOperacion: repData.num_operacion.trim() } : {}),
      ...(rfcOrdClean ? { rfcEmisorCtaOrd: rfcOrdClean } : {}),
      ...(bancoExtClean ? { nomBancoOrdExt: bancoExtClean } : {}),
      ...(ctaOrdClean ? { ctaOrdenante: ctaOrdClean } : {}),
      ...(rfcBenClean ? { rfcEmisorCtaBen: rfcBenClean } : {}),
      ...(ctaBenClean ? { ctaBeneficiario: ctaBenClean } : {}),
      related_documents: [relatedDoc],
    };

    // Timbrar CFDI Tipo 'P' (REP 2.0) en Facturapi
    const repInvoice = await facturapi.invoices.create({
      type: 'P',
      customer: customer.id,
      complements: [
        {
          type: 'pago',
          data: [paymentNode],
        },
      ],
    });

    // Descargar y archivar PDF y XML del REP en Supabase Storage
    const monthStr = repData.fecha_pago.slice(0, 7);
    const safeFolio = (factura.folio_fiscal || factura.folio).replace(/[^a-zA-Z0-9_-]/g, '');
    const repUuidShort = (repInvoice.uuid || repInvoice.id || '').replace(/[^a-zA-Z0-9]/g, '').slice(0, 8);
    const baseFile = `REP_${safeFolio}_P${numParcialidad}_${repInvoice.folio_number || repInvoice.id.slice(-6)}_${repUuidShort}`;
    let urlPdf: string | null = repInvoice.verification_url || null;
    let urlXml: string | null = repInvoice.verification_url || null;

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
        facturapi.invoices.downloadPdf(repInvoice.id),
        facturapi.invoices.downloadXml(repInvoice.id),
      ]);
      const [pdfBuf, xmlBuf] = await Promise.all([
        streamToBuffer(pdfStream),
        streamToBuffer(xmlStream),
      ]);
      const [storedPdf, storedXml] = await Promise.all([
        pdfBuf
          ? uploadFiscalDocument({
              folder: 'complementos',
              monthStr,
              fileName: `${baseFile}.pdf`,
              content: pdfBuf,
              contentType: 'application/pdf',
            })
          : Promise.resolve(null),
        xmlBuf
          ? uploadFiscalDocument({
              folder: 'complementos',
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
      console.warn('[Facturapi REP] No se pudieron archivar binarios PDF/XML, usando verification_url:', dlErr);
    }

    // Enviar PDF y XML al cliente por correo si se solicitó
    if (repData.enviar_al_cliente !== false && emailFinal) {
      try {
        await facturapi.invoices.sendByEmail(repInvoice.id, { email: emailFinal });
      } catch (mailErr) {
        console.warn('[Facturapi REP] Timbrado OK pero falló sendByEmail:', mailErr);
      }
    }

    const updatedPago = await prisma.pagoParcial.update({
      where: { id: pagoId },
      data: {
        fecha: new Date(`${repData.fecha_pago}T${horaClean}:00-06:00`),
        hora_pago: horaClean,
        forma_pago_sat: repData.forma_pago_sat,
        num_parcialidad: numParcialidad,
        saldo_anterior: saldoAnterior,
        saldo_insoluto: saldoInsoluto,
        referencia: repData.num_operacion?.trim() || pago.referencia,
        requiere_complemento: true,
        complemento_id: repInvoice.id,
        uuid_complemento: repInvoice.uuid,
        folio_complemento: repInvoice.folio_number?.toString() || repInvoice.id,
        fecha_timbrado_complemento: new Date(),
        url_pdf_complemento: urlPdf,
        url_xml_complemento: urlXml,
        complemento_cancelado: false,
        complemento_cancelacion_estatus: null,
      },
    });

    await prisma.agentActivityLog
      .create({
        data: {
          agent_key: 'factura',
          tipo: 'ok',
          titulo: `Complemento de Pago (REP 2.0) timbrado · Parcialidad #${numParcialidad} (${factura.folio})`,
          detalle: `UUID REP: ${repInvoice.uuid} · Abono: $${montoPagado.toFixed(2)} ${moneda} · Saldo insoluto: $${saldoInsoluto.toFixed(2)}`,
          referencia_tipo: 'FACTURA',
          referencia_id: factura.id,
          ejecutado_por: 'Facturapi REP 2.0',
        },
      })
      .catch(() => null);

    revalidatePath('/crm/facturacion');
    revalidatePath('/contable');
    revalidatePath('/servicios');
    revalidatePath('/oficina-virtual');
    return { success: true, pago: updatedPago };
  } catch (error: any) {
    console.error('Error timbrando Complemento de Pago REP 2.0:', error);
    const errMsg =
      error?.response?.data?.message ||
      error?.message ||
      'Error desconocido al timbrar el Complemento de Pago';
    await prisma.agentActivityLog
      .create({
        data: {
          agent_key: 'factura',
          tipo: 'error',
          titulo: `Rechazo al timbrar REP 2.0 · Pago ${pagoId.slice(0, 8)}`,
          detalle: errMsg,
          referencia_tipo: 'PAGO_PARCIAL',
          referencia_id: pagoId,
          ejecutado_por: 'Facturapi REP 2.0',
        },
      })
      .catch(() => null);
    return { success: false, error: errMsg };
  }
}

export async function reenviarComplementoPagoREP(pagoId: string, emailOverride?: string) {
  try {
    const pago = await prisma.pagoParcial.findUnique({
      where: { id: pagoId },
      include: { factura: { include: { cliente: true } } },
    });
    if (!pago?.complemento_id) {
      return { success: false, error: 'Este abono no tiene un Complemento de Pago timbrado en Facturapi.' };
    }
    const email = (emailOverride || pago.factura?.cliente?.email || '').trim();
    if (!email) {
      return { success: false, error: 'El cliente no tiene correo electrónico configurado.' };
    }
    const { getFacturapiClient } = await import('@/lib/facturapi');
    const facturapi = await getFacturapiClient();
    await facturapi.invoices.sendByEmail(pago.complemento_id, { email });
    return { success: true, email };
  } catch (error: any) {
    console.error('Error reenviando REP:', error);
    return { success: false, error: error?.message || 'No se pudo reenviar el Complemento de Pago' };
  }
}

export async function reenviarFacturaCFDI(facturaId: string, emailOverride?: string) {
  try {
    const factura = await prisma.factura.findUnique({
      where: { id: facturaId },
      include: { cliente: true },
    });
    if (!factura?.facturapi_id) {
      return { success: false, error: 'Esta factura no tiene un CFDI timbrado en Facturapi.' };
    }
    const email = (emailOverride || factura.cliente?.email || '').trim();
    if (!email) {
      return { success: false, error: 'El cliente no tiene correo electrónico configurado.' };
    }
    const { getFacturapiClient } = await import('@/lib/facturapi');
    const facturapi = await getFacturapiClient();
    await facturapi.invoices.sendByEmail(factura.facturapi_id, { email });
    return { success: true, email };
  } catch (error: any) {
    console.error('Error reenviando CFDI:', error);
    return { success: false, error: error?.message || 'No se pudo reenviar el CFDI por correo' };
  }
}

async function archiveCancellationReceipts(params: {
  facturapi: any;
  facturapiId: string;
  filePrefix: string;
}): Promise<{ pdfUrl: string | null; xmlUrl: string | null }> {
  const { uploadFiscalDocument } = await import('@/lib/fiscal/storageHelper');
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

  let pdfUrl: string | null = null;
  let xmlUrl: string | null = null;
  const monthStr = new Date().toISOString().slice(0, 7);

  try {
    const [pdfStream, xmlStream] = await Promise.all([
      params.facturapi.invoices.downloadCancellationReceiptPdf(params.facturapiId).catch(() => null),
      params.facturapi.invoices.downloadCancellationReceiptXml(params.facturapiId).catch(() => null),
    ]);
    const [pdfBuf, xmlBuf] = await Promise.all([streamToBuffer(pdfStream), streamToBuffer(xmlStream)]);
    const [storedPdf, storedXml] = await Promise.all([
      pdfBuf
        ? uploadFiscalDocument({
            folder: 'acuses',
            monthStr,
            fileName: `${params.filePrefix}.pdf`,
            content: pdfBuf,
            contentType: 'application/pdf',
          })
        : Promise.resolve(null),
      xmlBuf
        ? uploadFiscalDocument({
            folder: 'acuses',
            monthStr,
            fileName: `${params.filePrefix}.xml`,
            content: xmlBuf,
            contentType: 'application/xml',
          })
        : Promise.resolve(null),
    ]);
    pdfUrl = storedPdf;
    xmlUrl = storedXml;
  } catch (err) {
    console.warn('[Facturapi Cancel] No se pudieron archivar acuses en Storage (se usará fallback directo):', err);
  }
  return { pdfUrl, xmlUrl };
}

export type SatCancelMotive = '01' | '02' | '03' | '04';

/**
 * Solicita la cancelación oficial de una factura CFDI 4.0 ante el SAT vía Facturapi.
 * Valida reglas SAT (motivo 01 con UUID sustituto, bloqueo si existen REPs vigentes)
 * y archiva automáticamente los Acuses de Cancelación (PDF y XML) cuando el SAT la acepta.
 */
export async function cancelarFacturaCFDI(
  facturaId: string,
  options: { motive: SatCancelMotive; substitution?: string }
): Promise<{
  success: boolean;
  cancellationStatus?: string;
  message?: string;
  error?: string;
}> {
  try {
    const factura = await prisma.factura.findUnique({
      where: { id: facturaId },
      include: {
        cliente: true,
        pagos_parciales: true,
      },
    });
    if (!factura) {
      return { success: false, error: 'Factura no encontrada.' };
    }
    if (!factura.facturapi_id || !factura.uuid_sat) {
      return { success: false, error: 'Esta factura no está timbrada en Facturapi.' };
    }
    if (factura.estatus_cfdi === 'CANCELADO') {
      return { success: false, error: 'Esta factura ya se encuentra cancelada ante el SAT.' };
    }

    // Regla SAT: No se puede cancelar una factura PPD si tiene Complementos de Pago (REP) vigentes
    const activeReps = (factura.pagos_parciales || []).filter(
      (p) => Boolean(p.uuid_complemento) && !p.complemento_cancelado
    );
    if (activeReps.length > 0) {
      return {
        success: false,
        error: `Esta factura tiene ${activeReps.length} Complemento(s) de Pago (REP 2.0) vigente(s). Por regla del SAT, primero debes cancelar los Complementos de Pago arriba en este Expediente y después cancelar la factura principal.`,
      };
    }

    const motive = options.motive;
    if (!['01', '02', '03', '04'].includes(motive)) {
      return { success: false, error: 'Selecciona un motivo oficial SAT válido (01, 02, 03 o 04).' };
    }

    const substitutionClean = (options.substitution || '').trim().toUpperCase();
    if (motive === '01') {
      const uuidRe = /^[0-9A-F]{8}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{12}$/i;
      if (!uuidRe.test(substitutionClean)) {
        return {
          success: false,
          error:
            'El motivo "01 - Errores con relación" exige el UUID (36 caracteres) de la nueva factura que sustituye a esta. Timbra primero la factura nueva o elige el motivo "02 - Errores sin relación".',
        };
      }
    }

    const { getFacturapiClient } = await import('@/lib/facturapi');
    const facturapi = await getFacturapiClient();

    const cancelPayload: any = {
      motive,
      ...(motive === '01' ? { substitution: substitutionClean } : {}),
    };

    const canceled = await facturapi.invoices.cancel(factura.facturapi_id, cancelPayload);
    const cancelStatus = String(canceled?.cancellation_status || (canceled?.status === 'canceled' ? 'accepted' : 'pending')).toLowerCase();
    const isAccepted = cancelStatus === 'accepted' || canceled?.status === 'canceled';

    let acusePdf: string | null = null;
    let acuseXml: string | null = null;
    if (isAccepted) {
      const safeFolio = (factura.folio_fiscal || factura.folio).replace(/[^a-zA-Z0-9_-]/g, '');
      const uuidShort = factura.uuid_sat.replace(/[^a-zA-Z0-9]/g, '').slice(0, 8);
      const archived = await archiveCancellationReceipts({
        facturapi,
        facturapiId: factura.facturapi_id,
        filePrefix: `ACUSE_CFDI_${safeFolio}_${uuidShort}`,
      });
      acusePdf = archived.pdfUrl;
      acuseXml = archived.xmlUrl;
    }

    await prisma.factura.update({
      where: { id: facturaId },
      data: {
        cancelacion_estatus: cancelStatus,
        cancelacion_motivo: motive,
        cancelacion_sustitucion_uuid: motive === '01' ? substitutionClean : null,
        ...(isAccepted
          ? {
              estatus_cfdi: 'CANCELADO',
              estatus: 'CANCELADA',
              fecha_cancelacion: new Date(),
              ...(acusePdf ? { url_acuse_cancelacion_pdf: acusePdf } : {}),
              ...(acuseXml ? { url_acuse_cancelacion_xml: acuseXml } : {}),
            }
          : {}),
      },
    });

    await prisma.agentActivityLog
      .create({
        data: {
          agent_key: 'factura',
          tipo: isAccepted ? 'ok' : 'warn',
          titulo: isAccepted
            ? `CFDI 4.0 cancelado ante el SAT · ${factura.folio_fiscal || factura.folio}`
            : `Cancelación solicitada al Buzón Tributario · ${factura.folio_fiscal || factura.folio}`,
          detalle: `UUID: ${factura.uuid_sat} · Motivo SAT ${motive} · Estatus: ${cancelStatus}${motive === '01' ? ` · Sustitución: ${substitutionClean}` : ''}`,
          referencia_tipo: 'FACTURA',
          referencia_id: factura.id,
          ejecutado_por: 'Facturapi Cancelación SAT',
        },
      })
      .catch(() => null);

    revalidatePath('/crm/facturacion');
    revalidatePath('/contable');
    revalidatePath('/servicios');
    revalidatePath('/oficina-virtual');

    return {
      success: true,
      cancellationStatus: cancelStatus,
      message: isAccepted
        ? `Factura ${factura.folio_fiscal || factura.folio} cancelada oficialmente ante el SAT. Ya puedes descargar su Acuse de Cancelación (PDF y XML).`
        : `Solicitud de cancelación enviada al SAT (estatus: ${cancelStatus}). El cliente tiene 72 horas hábiles para aceptar o rechazar en su Buzón Tributario; usa "Consultar Estatus SAT" para actualizar.`,
    };
  } catch (error: any) {
    console.error('Error cancelando CFDI:', error);
    const errMsg = error?.response?.data?.message || error?.message || 'Error desconocido al cancelar ante el SAT';
    await prisma.agentActivityLog
      .create({
        data: {
          agent_key: 'factura',
          tipo: 'error',
          titulo: `Error al cancelar CFDI · ${facturaId.slice(0, 8)}`,
          detalle: errMsg,
          referencia_tipo: 'FACTURA',
          referencia_id: facturaId,
          ejecutado_por: 'Facturapi Cancelación SAT',
        },
      })
      .catch(() => null);
    return { success: false, error: errMsg };
  }
}

/**
 * Consulta directamente al SAT (vía Facturapi updateStatus) si una solicitud de cancelación
 * pendiente en Buzón Tributario ya fue aceptada, rechazada o venció por afirmativa ficta.
 */
export async function consultarEstatusCancelacionCFDI(facturaId: string): Promise<{
  success: boolean;
  cancellationStatus?: string;
  message?: string;
  error?: string;
}> {
  try {
    const factura = await prisma.factura.findUnique({ where: { id: facturaId } });
    if (!factura?.facturapi_id) {
      return { success: false, error: 'Factura sin ID de Facturapi.' };
    }
    const { getFacturapiClient } = await import('@/lib/facturapi');
    const facturapi = await getFacturapiClient();
    const updated = await facturapi.invoices.updateStatus(factura.facturapi_id);
    const cancelStatus = String(
      updated?.cancellation_status || (updated?.status === 'canceled' ? 'accepted' : 'pending')
    ).toLowerCase();
    const isAccepted = cancelStatus === 'accepted' || updated?.status === 'canceled';

    let acusePdf: string | null = factura.url_acuse_cancelacion_pdf;
    let acuseXml: string | null = factura.url_acuse_cancelacion_xml;
    if (isAccepted && (!acusePdf || !acuseXml)) {
      const safeFolio = (factura.folio_fiscal || factura.folio).replace(/[^a-zA-Z0-9_-]/g, '');
      const uuidShort = (factura.uuid_sat || factura.facturapi_id).replace(/[^a-zA-Z0-9]/g, '').slice(0, 8);
      const archived = await archiveCancellationReceipts({
        facturapi,
        facturapiId: factura.facturapi_id,
        filePrefix: `ACUSE_CFDI_${safeFolio}_${uuidShort}`,
      });
      acusePdf = archived.pdfUrl || acusePdf;
      acuseXml = archived.xmlUrl || acuseXml;
    }

    await prisma.factura.update({
      where: { id: facturaId },
      data: {
        cancelacion_estatus: cancelStatus,
        ...(isAccepted
          ? {
              estatus_cfdi: 'CANCELADO',
              estatus: 'CANCELADA',
              fecha_cancelacion: factura.fecha_cancelacion || new Date(),
              ...(acusePdf ? { url_acuse_cancelacion_pdf: acusePdf } : {}),
              ...(acuseXml ? { url_acuse_cancelacion_xml: acuseXml } : {}),
            }
          : {}),
      },
    });

    revalidatePath('/crm/facturacion');
    revalidatePath('/contable');
    revalidatePath('/servicios');

    const statusMsgMap: Record<string, string> = {
      accepted: '¡Confirmado por el SAT! La factura quedó CANCELADA y su Acuse (PDF/XML) ya está disponible.',
      pending: 'Sigue pendiente de respuesta en el Buzón Tributario del cliente (plazo SAT: 72 hrs hábiles).',
      verifying: 'El SAT todavía está procesando la solicitud de cancelación. Intenta nuevamente en unos minutos.',
      rejected: 'El cliente RECHAZÓ la solicitud de cancelación en su Buzón Tributario. La factura sigue VIGENTE.',
      expired: 'La solicitud venció o fue actualizada en el SAT.',
      none: 'La factura sigue VIGENTE ante el SAT sin cancelación activa.',
    };

    return {
      success: true,
      cancellationStatus: cancelStatus,
      message: statusMsgMap[cancelStatus] || `Estatus actual en el SAT: ${cancelStatus}`,
    };
  } catch (error: any) {
    console.error('Error consultando estatus cancelación SAT:', error);
    return {
      success: false,
      error: error?.response?.data?.message || error?.message || 'No se pudo consultar el estatus en el SAT',
    };
  }
}

/**
 * Cancela un Complemento de Pago (REP 2.0) específico ante el SAT vía Facturapi.
 * Permite corregir un REP con error o liberar una factura PPD para poder cancelarla.
 */
export async function cancelarComplementoPagoREP(
  pagoId: string,
  options: { motive: SatCancelMotive; substitution?: string }
): Promise<{
  success: boolean;
  cancellationStatus?: string;
  message?: string;
  error?: string;
}> {
  try {
    const pago = await prisma.pagoParcial.findUnique({
      where: { id: pagoId },
      include: { factura: true },
    });
    if (!pago?.complemento_id || !pago.uuid_complemento) {
      return { success: false, error: 'Este abono no tiene un Complemento de Pago (REP 2.0) timbrado.' };
    }
    if (pago.complemento_cancelado) {
      return { success: false, error: 'Este Complemento de Pago ya se encuentra cancelado ante el SAT.' };
    }

    const motive = options.motive;
    const substitutionClean = (options.substitution || '').trim().toUpperCase();
    if (motive === '01' && !/^[0-9A-F]{8}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{12}$/i.test(substitutionClean)) {
      return {
        success: false,
        error: 'El motivo 01 requiere el UUID del nuevo Complemento de Pago sustituto (o usa motivo 02).',
      };
    }

    const { getFacturapiClient } = await import('@/lib/facturapi');
    const facturapi = await getFacturapiClient();
    const canceled = await facturapi.invoices.cancel(pago.complemento_id, {
      motive,
      ...(motive === '01' ? { substitution: substitutionClean } : {}),
    } as any);

    const cancelStatus = String(
      canceled?.cancellation_status || (canceled?.status === 'canceled' ? 'accepted' : 'pending')
    ).toLowerCase();
    const isAccepted = cancelStatus === 'accepted' || canceled?.status === 'canceled';

    let acusePdf: string | null = null;
    let acuseXml: string | null = null;
    if (isAccepted) {
      const uuidShort = pago.uuid_complemento.replace(/[^a-zA-Z0-9]/g, '').slice(0, 8);
      const archived = await archiveCancellationReceipts({
        facturapi,
        facturapiId: pago.complemento_id,
        filePrefix: `ACUSE_REP_P${pago.num_parcialidad || 1}_${uuidShort}`,
      });
      acusePdf = archived.pdfUrl;
      acuseXml = archived.xmlUrl;
    }

    await prisma.pagoParcial.update({
      where: { id: pagoId },
      data: {
        complemento_cancelado: isAccepted,
        complemento_cancelacion_estatus: cancelStatus,
        ...(acusePdf ? { url_acuse_rep_pdf: acusePdf } : {}),
        ...(acuseXml ? { url_acuse_rep_xml: acuseXml } : {}),
      },
    });

    await prisma.agentActivityLog
      .create({
        data: {
          agent_key: 'factura',
          tipo: isAccepted ? 'ok' : 'warn',
          titulo: `REP 2.0 Parcialidad #${pago.num_parcialidad || 1} ${isAccepted ? 'cancelado' : 'en proceso de cancelación'}`,
          detalle: `UUID REP: ${pago.uuid_complemento} · Motivo ${motive} · Estatus SAT: ${cancelStatus}`,
          referencia_tipo: 'FACTURA',
          referencia_id: pago.factura_id || pagoId,
          ejecutado_por: 'Facturapi Cancelación REP',
        },
      })
      .catch(() => null);

    revalidatePath('/crm/facturacion');
    revalidatePath('/contable');
    revalidatePath('/servicios');

    return {
      success: true,
      cancellationStatus: cancelStatus,
      message: isAccepted
        ? `Complemento de Pago #${pago.num_parcialidad || 1} cancelado ante el SAT. Ya puedes descargar su Acuse o timbrar un nuevo REP corregido.`
        : `Solicitud de cancelación del REP enviada al SAT (${cancelStatus}).`,
    };
  } catch (error: any) {
    console.error('Error cancelando REP 2.0:', error);
    return {
      success: false,
      error: error?.response?.data?.message || error?.message || 'Error al cancelar el Complemento de Pago',
    };
  }
}

/**
 * Revierte una factura timbrada en MODO SANDBOX (livemode === false) de vuelta a EN_BORRADOR.
 * Bloqueado estrictamente para facturas reales timbradas en Producción ante el SAT.
 */
export async function revertirPruebaSandboxCFDI(facturaId: string) {
  try {
    const { getFacturapiClient, getFacturapiStatus } = await import('@/lib/facturapi');
    const status = await getFacturapiStatus();
    if (!status.activa || status.mode !== 'test') {
      return {
        success: false,
        error: 'Esta acción solo está permitida cuando Facturapi está en modo Sandbox (Pruebas).',
      };
    }

    const factura = await prisma.factura.findUnique({
      where: { id: facturaId },
      include: { items: true },
    });
    if (!factura) {
      return { success: false, error: 'Factura no encontrada.' };
    }

    if (factura.facturapi_id) {
      try {
        const facturapi = await getFacturapiClient();
        const remote = await facturapi.invoices.retrieve(factura.facturapi_id);
        if (remote?.livemode === true) {
          return {
            success: false,
            error: 'BLOQUEADO: Esta factura fue timbrada en PRODUCCIÓN ante el SAT y no puede revertirse como prueba.',
          };
        }
      } catch {
        // Si la factura pertenece solo a Sandbox y no existe en otra cuenta, seguimos en modo test
      }
    }

    // Restaurar monto base a suma de conceptos si la prueba sumó IVA al monto_total
    const baseItemsTotal =
      factura.items && factura.items.length > 0
        ? Number(factura.items.reduce((s, it) => s + (it.monto_total || 0), 0).toFixed(2))
        : factura.monto_total;

    await prisma.$transaction([
      prisma.pagoParcial.updateMany({
        where: { factura_id: facturaId },
        data: {
          complemento_id: null,
          uuid_complemento: null,
          folio_complemento: null,
          fecha_timbrado_complemento: null,
          url_pdf_complemento: null,
          url_xml_complemento: null,
        },
      }),
      prisma.factura.update({
        where: { id: facturaId },
        data: {
          estatus_cfdi: 'EN_BORRADOR',
          monto_total: baseItemsTotal > 0 ? baseItemsTotal : factura.monto_total,
          folio_fiscal: null,
          uuid_sat: null,
          facturapi_id: null,
          url_pdf: null,
          url_xml: null,
          fecha_facturado: null,
        },
      }),
    ]);

    revalidatePath('/crm/facturacion');
    revalidatePath('/contable');
    revalidatePath('/servicios');
    return { success: true };
  } catch (error: any) {
    console.error('Error revirtiendo prueba Sandbox:', error);
    return { success: false, error: error?.message || 'No se pudo revertir la prueba Sandbox' };
  }
}
