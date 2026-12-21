'use server';

import { prisma } from '@/lib/prisma';
import { revalidatePath } from 'next/cache';
import { mapFormaPagoTextToSat } from '@/lib/fiscal/satCatalogos';

export async function registrarPagoParcialCxC(
  facturaId: string,
  data: {
    monto: number;
    monto_mxn?: number;
    metodo_pago?: string;
    fuente_pago?: string;
    forma_pago_sat?: string;
    hora_pago?: string;
    comision?: number;
    liquidarConComision?: boolean;
    referencia?: string;
    fecha?: Date;
  }
) {
  try {
    const factura = await prisma.factura.findUnique({
      where: { id: facturaId },
      include: {
        cliente: true,
        pagos_parciales: { orderBy: { createdAt: 'asc' } },
      },
    });

    if (!factura) {
      return { success: false, error: 'Factura no encontrada' };
    }

    const saldoPendiente = Math.max(0, Number((factura.monto_total - (factura.monto_pagado || 0)).toFixed(2)));
    const comisionVal =
      data.liquidarConComision && Number(data.comision) > 0 ? Number(Number(data.comision).toFixed(2)) : 0;
    const fuenteLabel = data.fuente_pago || data.metodo_pago || 'Transferencia';

    // Si hay comisión de pasarela (ej. PayPal), la factura se abona por el bruto (neto recibido + comisión)
    const montoAplicadoFactura = Number((data.monto + comisionVal).toFixed(2));
    const nuevoMontoPagado = Number(((factura.monto_pagado || 0) + montoAplicadoFactura).toFixed(2));
    const nuevoEstatus =
      nuevoMontoPagado >= factura.monto_total - 0.5 || (data.liquidarConComision && montoAplicadoFactura >= saldoPendiente - 0.5)
        ? 'PAGADA'
        : 'PAGADA_PARCIALMENTE';

    const fechaPago = data.fecha || new Date();
    const tasaImplicita =
      factura.es_usa && data.monto_mxn && data.monto > 0 ? data.monto_mxn / data.monto : 1;
    const montoNetoMxn = data.monto_mxn !== undefined && data.monto_mxn > 0 ? data.monto_mxn : data.monto;
    const comisionMxn = Number((comisionVal * tasaImplicita).toFixed(2));
    const montoBrutoMxn = Number((montoNetoMxn + comisionMxn).toFixed(2));

    // 1. Crear el movimiento financiero de INGRESO (Bruto de la factura para cuadrar contabilidad)
    const movimiento = await prisma.movimientoFinanciero.create({
      data: {
        fecha: fechaPago,
        descripcion:
          comisionMxn > 0
            ? `Cobro Factura ${factura.folio} - ${factura.cliente.nombre} (${fuenteLabel} · Neto $${montoNetoMxn.toLocaleString('en-US', { minimumFractionDigits: 2 })} + Com. $${comisionMxn.toLocaleString('en-US', { minimumFractionDigits: 2 })})`
            : `Pago de Factura/CxC: ${factura.folio} - ${factura.cliente.nombre} (${fuenteLabel})`,
        monto: montoBrutoMxn,
        monto_usd: factura.es_usa ? montoAplicadoFactura : null,
        tipo_flujo: 'OPERATIVO',
        sentido: 'INGRESO',
        origen: fuenteLabel,
        categoria_ingreso: factura.categoria || 'Ventas y Servicios',
        linea_producto_id: factura.linea_producto_id,
        proyecto_id: factura.proyecto_id,
        es_fiscal: factura.requiere_cfdi || Boolean(factura.uuid_sat),
      },
    });

    // 1.5 Si hubo retención/comisión (PayPal, Stripe, etc.), registrar EGRESO automático de comisión para que la caja cuadre exacto al neto
    if (comisionMxn > 0) {
      await prisma.movimientoFinanciero.create({
        data: {
          fecha: fechaPago,
          descripcion: `[Comisión ${fuenteLabel}] Retención de pasarela s/ Factura ${factura.folio} (${factura.cliente.nombre})`,
          monto: comisionMxn,
          monto_usd: factura.es_usa ? comisionVal : null,
          tipo_flujo: 'OPERATIVO',
          sentido: 'EGRESO',
          origen: fuenteLabel,
          categoria_egreso: 'Comisiones Bancarias y Pasarelas',
          linea_producto_id: factura.linea_producto_id,
          proyecto_id: factura.proyecto_id,
          es_fiscal: false,
        },
      });
    }

    // 2. Calcular parcialidad y saldos SAT REP 2.0 + crear registro de pago parcial
    const numParcialidad = (factura.pagos_parciales?.length || 0) + 1;
    const saldoAnterior = Number(saldoPendiente.toFixed(2));
    const saldoInsoluto = Math.max(0, Number((saldoAnterior - montoAplicadoFactura).toFixed(2)));
    const horaPagoNorm =
      data.hora_pago && /^\d{2}:\d{2}/.test(data.hora_pago.trim())
        ? data.hora_pago.trim().slice(0, 5)
        : new Intl.DateTimeFormat('en-GB', {
            timeZone: 'America/Mexico_City',
            hour: '2-digit',
            minute: '2-digit',
            hour12: false,
          }).format(new Date());
    const formaPagoSat =
      data.forma_pago_sat && data.forma_pago_sat !== '99'
        ? data.forma_pago_sat
        : mapFormaPagoTextToSat(fuenteLabel);

    const pagoCreado = await prisma.pagoParcial.create({
      data: {
        monto: montoAplicadoFactura,
        monto_neto: data.monto,
        comision: comisionVal,
        fuente_pago: fuenteLabel,
        fecha: fechaPago,
        hora_pago: horaPagoNorm,
        forma_pago_sat: formaPagoSat,
        num_parcialidad: numParcialidad,
        saldo_anterior: saldoAnterior,
        saldo_insoluto: saldoInsoluto,
        metodo_pago: fuenteLabel,
        referencia: data.referencia || (comisionVal > 0 ? `${fuenteLabel} (Comisión $${comisionVal.toFixed(2)})` : undefined),
        factura_id: factura.id,
        movimiento_id: movimiento.id,
        requiere_complemento: factura.metodo_pago === 'PPD',
      },
    });

    // 3. Actualizar la factura
    await prisma.factura.update({
      where: { id: factura.id },
      data: {
        monto_pagado: nuevoMontoPagado,
        estatus: nuevoEstatus as any,
      },
    });

    revalidatePath('/crm/facturacion');
    revalidatePath('/contable');
    revalidatePath('/oficina-virtual');
    return {
      success: true,
      pago: pagoCreado,
      requiereComplemento: factura.metodo_pago === 'PPD' && Boolean(factura.uuid_sat),
    };
  } catch (error: any) {
    console.error('Error al registrar pago CxC:', error);
    return { success: false, error: error.message || 'Error al procesar el pago' };
  }
}

export async function registrarPagoParcialCxP(cuentaId: string, data: { monto: number, metodo_pago?: string, referencia?: string, fecha?: Date }) {
  try {
    const cuenta = await prisma.cuentaPorPagar.findUnique({
      where: { id: cuentaId },
      include: { proveedor: true }
    });

    if (!cuenta) {
      return { success: false, error: 'Cuenta por pagar no encontrada' };
    }

    const nuevoMontoPagado = (cuenta.monto_pagado || 0) + data.monto;
    const nuevoEstatus = nuevoMontoPagado >= cuenta.monto_total ? 'PAGADA' : 'PAGADA_PARCIALMENTE';

    // 1. Crear el movimiento financiero (Egreso)
    const movimiento = await prisma.movimientoFinanciero.create({
      data: {
        fecha: data.fecha || new Date(),
        descripcion: `Pago a Proveedor/CxP: ${cuenta.folio} - ${cuenta.proveedor.nombre}`,
        monto: data.monto,
        tipo_flujo: 'OPERATIVO',
        sentido: 'EGRESO',
        origen: 'SISTEMA_CXP',
        categoria_egreso: cuenta.categoria || 'Gastos Operativos'
      }
    });

    // 2. Crear el registro de pago parcial
    await prisma.pagoParcial.create({
      data: {
        monto: data.monto,
        fecha: data.fecha || new Date(),
        metodo_pago: data.metodo_pago,
        referencia: data.referencia,
        cuenta_por_pagar_id: cuenta.id,
        movimiento_id: movimiento.id
      }
    });

    // 3. Actualizar la cuenta por pagar
    await prisma.cuentaPorPagar.update({
      where: { id: cuenta.id },
      data: {
        monto_pagado: nuevoMontoPagado,
        estatus: nuevoEstatus as any
      }
    });

    revalidatePath('/cuentas-por-pagar');
    revalidatePath('/contable');
    return { success: true };
  } catch (error: any) {
    console.error('Error al registrar pago CxP:', error);
    return { success: false, error: error.message || 'Error al procesar el pago' };
  }
}
