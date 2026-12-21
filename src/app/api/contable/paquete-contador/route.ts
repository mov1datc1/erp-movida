import { NextRequest, NextResponse } from 'next/server';
import * as XLSX from 'xlsx';
import { createClient } from '@/utils/supabase/server';
import { prisma } from '@/lib/prisma';
import { hasPermission } from '@/lib/rbac';
import { getGastosStore } from '@/lib/gastosAgent';

export const dynamic = 'force-dynamic';

/**
 * Genera el Paquete Consolidado Mensual para el Contador (.xlsx) separado en:
 * 1) Resumen Mensual
 * 2) Facturas Emitidas (Ingresos / CXC con UUID, PDF y XML)
 * 3) Gastos Nacionales (Proveedores MX con CFDI, RFC, UUID, Subtotal e IVA)
 * 4) Proveedores Internacionales y Suscripciones (OpenAI, Claude, Hosting, Mercado Pago USD→MXN)
 * 5) Libro Completo de Movimientos Contables del Mes
 */
export async function GET(request: NextRequest) {
  try {
    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) {
      return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
    }

    const profile = await prisma.profile.findUnique({
      where: { auth_id: user.id },
      include: { app_role: true },
    });

    const allowed =
      hasPermission(profile, 'contable', 'ver') ||
      hasPermission(profile, 'facturacion', 'ver') ||
      hasPermission(profile, 'oficina-virtual', 'ver');
    if (!allowed) {
      return NextResponse.json({ error: 'Sin permiso para exportar reporte contable' }, { status: 403 });
    }

    const { searchParams } = new URL(request.url);
    const defaultMes = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'America/Mexico_City',
      year: 'numeric',
      month: '2-digit',
    }).format(new Date());
    const mes = /^\d{4}-\d{2}$/.test(searchParams.get('mes') || '')
      ? searchParams.get('mes')!
      : defaultMes;

    const [yearNum, monthNum] = mes.split('-').map(Number);
    const startDate = new Date(Date.UTC(yearNum, monthNum - 1, 1, 0, 0, 0));
    const endDate = new Date(Date.UTC(yearNum, monthNum, 1, 0, 0, 0));

    const [facturasMes, movimientosMes, gastosStore, pagosRepMes] = await Promise.all([
      prisma.factura.findMany({
        where: {
          fecha_emision: { gte: startDate, lt: endDate },
        },
        include: {
          cliente: { select: { nombre: true, empresa: true, rfc_taxid: true } },
          proyecto: { select: { nombre: true, codigo: true } },
        },
        orderBy: { fecha_emision: 'asc' },
      }),
      prisma.movimientoFinanciero.findMany({
        where: {
          fecha: { gte: startDate, lt: endDate },
        },
        include: {
          proyecto: { select: { nombre: true } },
          linea_producto: { select: { nombre: true } },
        },
        orderBy: { fecha: 'asc' },
      }),
      getGastosStore(),
      prisma.pagoParcial.findMany({
        where: {
          fecha: { gte: startDate, lt: endDate },
          requiere_complemento: true,
          factura_id: { not: null },
        },
        include: {
          factura: {
            include: {
              cliente: { select: { nombre: true, empresa: true, rfc_taxid: true } },
            },
          },
        },
        orderBy: { fecha: 'asc' },
      }),
    ]);

    const comprobantesMes = (gastosStore.comprobantes || []).filter(
      (c) => c.estado !== 'DESCARTADO' && (c.fecha || '').startsWith(mes)
    );

    const nacionales = comprobantesMes.filter(
      (c) => c.tipo === 'EGRESO' && c.origen_fiscal === 'NACIONAL_CFDI'
    );
    const internacionales = comprobantesMes.filter(
      (c) =>
        c.tipo === 'EGRESO' &&
        (c.origen_fiscal === 'INTERNACIONAL' ||
          (!c.origen_fiscal && (c.moneda !== 'MXN' || /openai|claude|vercel|supabase|ovh|hosting|zelle|stripe|mercado/i.test(c.destinatario + ' ' + c.medio_pago))))
    );
    const otrosEgresos = comprobantesMes.filter(
      (c) =>
        c.tipo === 'EGRESO' &&
        !nacionales.some((n) => n.id === c.id) &&
        !internacionales.some((i) => i.id === c.id)
    );

    // 1. Hoja Facturas Emitidas
    const rowsEmitidas = facturasMes.map((f) => ({
      Folio_Interno: f.folio,
      Folio_Fiscal: f.folio_fiscal || '',
      Fecha: f.fecha_emision.toISOString().slice(0, 10),
      Cliente: f.cliente.empresa || f.cliente.nombre,
      RFC_Cliente: f.cliente.rfc_taxid || '',
      Proyecto: f.proyecto?.nombre || '',
      Moneda: f.es_usa ? 'USD' : 'MXN',
      Monto_Total: f.monto_total,
      Monto_Pagado: f.monto_pagado,
      Saldo_Pendiente: Math.max(0, Number((f.monto_total - f.monto_pagado).toFixed(2))),
      Estatus: f.estatus,
      Estatus_CFDI: f.estatus_cfdi || (f.es_usa ? 'EXPORTACION_USA' : 'PREFACTURA'),
      Metodo_Pago: f.metodo_pago || '',
      Forma_Pago: f.forma_pago || '',
      Uso_CFDI: f.uso_cfdi || '',
      UUID_SAT: f.uuid_sat || '',
      Link_PDF: f.url_pdf || '',
      Link_XML: f.url_xml || '',
    }));

    // 2. Hoja Gastos Nacionales (CFDI MX)
    const rowsNacionales = nacionales.map((c) => ({
      Folio_Buzon: c.folio,
      Fecha: c.fecha,
      Proveedor: c.destinatario,
      RFC_Emisor: c.rfc_emisor || '',
      UUID_SAT: c.uuid_sat || '',
      Subtotal: c.subtotal ?? '',
      IVA: c.iva ?? '',
      Total: c.monto,
      Moneda: c.moneda,
      Total_MXN: c.monto_mxn ?? c.monto,
      Medio_Pago: c.medio_pago,
      Estado_ERP: c.estado,
      Resumen: c.resumen_ejecutivo,
      Link_PDF: c.url_pdf || '',
      Link_XML: c.url_xml || '',
    }));

    // 3. Hoja Proveedores Internacionales y Suscripciones
    const rowsInternacionales = [...internacionales, ...otrosEgresos].map((c) => ({
      Folio_Buzon: c.folio,
      Fecha: c.fecha,
      Tipo_Fiscal: c.origen_fiscal === 'INTERNACIONAL' || c.moneda !== 'MXN' ? 'PROVEEDOR_INTERNACIONAL' : 'GASTO_SIN_CFDI',
      Proveedor_Comercio: c.destinatario,
      Medio_Pago: c.medio_pago,
      Banco_Tarjeta: c.banco || '',
      Monto_Original: c.monto,
      Moneda_Original: c.moneda,
      Tipo_Cambio: c.tipo_cambio ?? (c.moneda === 'MXN' ? 1 : ''),
      Total_MXN: c.monto_mxn ?? (c.moneda === 'MXN' ? c.monto : ''),
      Referencia: c.referencia,
      Estado_ERP: c.estado,
      Nota: c.nota_whatsapp || '',
      Link_Recibo_PDF: c.url_pdf || '',
    }));

    // 4. Hoja Movimientos Contables del Mes
    const rowsMovimientos = movimientosMes.map((m) => ({
      Fecha: m.fecha.toISOString().slice(0, 10),
      Sentido: m.sentido,
      Descripcion: m.descripcion,
      Monto_MXN: m.monto,
      Referencia_USD: m.monto_usd ?? '',
      Categoria: m.sentido === 'INGRESO' ? m.categoria_ingreso || '' : m.categoria_egreso || '',
      Origen: m.origen,
      Fiscal: m.es_fiscal ? 'SI' : 'NO',
      Proyecto: m.proyecto?.nombre || '',
      Linea: m.linea_producto?.nombre || '',
    }));

    // 5. Hoja Resumen Ejecutivo Contador
    const totalEmitidoMxn = facturasMes.filter((f) => !f.es_usa).reduce((a, b) => a + b.monto_total, 0);
    const totalEmitidoUsd = facturasMes.filter((f) => f.es_usa).reduce((a, b) => a + b.monto_total, 0);
    const totalNacionalMxn = nacionales.reduce((a, b) => a + (b.monto_mxn ?? b.monto), 0);
    const totalNacionalIva = nacionales.reduce((a, b) => a + (b.iva || 0), 0);
    const totalInternacionalUsd = internacionales
      .filter((c) => c.moneda === 'USD')
      .reduce((a, b) => a + b.monto, 0);
    const totalInternacionalMxn = internacionales.reduce(
      (a, b) => a + (b.monto_mxn ?? (b.moneda === 'MXN' ? b.monto : 0)),
      0
    );
    const totalIngresosLibro = movimientosMes
      .filter((m) => m.sentido === 'INGRESO')
      .reduce((a, b) => a + b.monto, 0);
    const totalEgresosLibro = movimientosMes
      .filter((m) => m.sentido === 'EGRESO')
      .reduce((a, b) => a + b.monto, 0);

    const rowsResumen = [
      { Concepto: 'Periodo del Paquete Contable', Valor: mes, Notas: 'Generado automáticamente por Movida ERP' },
      { Concepto: 'Facturas Emitidas MXN (Cantidad / Total)', Valor: `${facturasMes.filter((f) => !f.es_usa).length} / $${totalEmitidoMxn.toFixed(2)} MXN`, Notas: 'Incluye CFDI emitidos en Aspel / Facturapi' },
      { Concepto: 'Facturas Emitidas USA (Cantidad / Total)', Valor: `${facturasMes.filter((f) => f.es_usa).length} / $${totalEmitidoUsd.toFixed(2)} USD`, Notas: 'Exportación / clientes extranjeros' },
      { Concepto: 'Gastos Nacionales CFDI MX (Cantidad / Total / IVA)', Valor: `${nacionales.length} / $${totalNacionalMxn.toFixed(2)} MXN (IVA $${totalNacionalIva.toFixed(2)})`, Notas: 'Con XML + PDF descargable' },
      { Concepto: 'Proveedores Internacionales y Suscripciones', Valor: `${internacionales.length} docs / $${totalInternacionalUsd.toFixed(2)} USD ($${totalInternacionalMxn.toFixed(2)} MXN asentado)`, Notas: 'OpenAI, Claude, Hosting, Zelle, Tarjeta Mercado Pago' },
      { Concepto: 'Libro Contable — Total Ingresos MXN', Valor: Number(totalIngresosLibro.toFixed(2)), Notas: `${movimientosMes.filter((m) => m.sentido === 'INGRESO').length} movimientos` },
      { Concepto: 'Libro Contable — Total Egresos MXN', Valor: Number(totalEgresosLibro.toFixed(2)), Notas: `${movimientosMes.filter((m) => m.sentido === 'EGRESO').length} movimientos` },
      { Concepto: 'Balance Neto del Mes (MXN)', Valor: Number((totalIngresosLibro - totalEgresosLibro).toFixed(2)), Notas: 'Ingresos - Egresos' },
    ];

    const rowsReps = pagosRepMes.map((p) => ({
      Fecha_Pago: p.fecha.toISOString().slice(0, 10),
      Hora_Pago: p.hora_pago || '12:00',
      Cliente: p.factura?.cliente?.empresa || p.factura?.cliente?.nombre || '',
      RFC_Cliente: p.factura?.cliente?.rfc_taxid || '',
      Factura_PPD_Folio: p.factura?.folio_fiscal || p.factura?.folio || '',
      UUID_Factura_PPD: p.factura?.uuid_sat || '',
      Parcialidad: p.num_parcialidad ?? 1,
      Saldo_Anterior: p.saldo_anterior ?? '',
      Importe_Abono: p.monto,
      Saldo_Insoluto: p.saldo_insoluto ?? '',
      Forma_Pago_SAT: p.forma_pago_sat || '',
      Referencia: p.referencia || '',
      Estatus_REP: p.uuid_complemento ? 'TIMBRADO' : 'PENDIENTE_TIMBRAR',
      UUID_REP: p.uuid_complemento || '',
      Link_PDF_REP: p.url_pdf_complemento || '',
      Link_XML_REP: p.url_xml_complemento || '',
    }));

    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(rowsResumen), 'Resumen_Contador');
    XLSX.utils.book_append_sheet(
      wb,
      XLSX.utils.json_to_sheet(rowsEmitidas.length ? rowsEmitidas : [{ Info: 'Sin facturas emitidas en este mes' }]),
      'Emitidas_CXC'
    );
    XLSX.utils.book_append_sheet(
      wb,
      XLSX.utils.json_to_sheet(rowsReps.length ? rowsReps : [{ Info: 'Sin complementos de pago (REP 2.0) en este mes' }]),
      'Complementos_REP'
    );
    XLSX.utils.book_append_sheet(
      wb,
      XLSX.utils.json_to_sheet(rowsNacionales.length ? rowsNacionales : [{ Info: 'Sin CFDI nacionales registrados en este mes' }]),
      'Nacionales_CFDI_MX'
    );
    XLSX.utils.book_append_sheet(
      wb,
      XLSX.utils.json_to_sheet(rowsInternacionales.length ? rowsInternacionales : [{ Info: 'Sin gastos internacionales/suscripciones en este mes' }]),
      'Internacionales_SaaS'
    );
    XLSX.utils.book_append_sheet(
      wb,
      XLSX.utils.json_to_sheet(rowsMovimientos.length ? rowsMovimientos : [{ Info: 'Sin movimientos contables en este mes' }]),
      'Libro_Movimientos'
    );

    const buf = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }) as Buffer;

    return new NextResponse(new Uint8Array(buf), {
      status: 200,
      headers: {
        'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'Content-Disposition': `attachment; filename="Paquete_Contador_Movida_${mes}.xlsx"`,
        'Cache-Control': 'no-store',
      },
    });
  } catch (error: any) {
    console.error('[PaqueteContador] Error generando Excel:', error);
    return NextResponse.json({ error: error?.message || 'Error generando paquete contable' }, { status: 500 });
  }
}
