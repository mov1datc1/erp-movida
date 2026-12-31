import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { buildZipBuffer, type ZipEntryInput } from '@/lib/fiscal/zipBuilder';

export const dynamic = 'force-dynamic';

type DownloadTipo = 'xml' | 'pdf' | 'acuse_pdf' | 'acuse_xml' | 'expediente_zip';

function sanitizeFileSegment(raw?: string | null, maxLen = 28): string {
  return (raw || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, maxLen);
}

async function streamToBuffer(stream: any): Promise<Buffer | null> {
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
}

async function fetchStoredBuffer(url?: string | null): Promise<Buffer | null> {
  if (!url || !/^https?:\/\//i.test(url)) return null;
  // Evitar descargar páginas HTML de verification_url como si fueran XML/PDF binarios
  if (/facturapi\.io\/verify|verificacfdi\.facturaelectronica/i.test(url)) return null;
  try {
    const res = await fetch(url, { cache: 'no-store' });
    if (!res.ok) return null;
    const arr = await res.arrayBuffer();
    if (arr.byteLength === 0) return null;
    return Buffer.from(arr);
  } catch (err) {
    console.warn('[api/fiscal/descargar] Error leyendo archivo desde Storage:', err);
    return null;
  }
}

async function fetchFromFacturapi(
  facturapiId: string,
  tipo: 'xml' | 'pdf' | 'acuse_xml' | 'acuse_pdf'
): Promise<Buffer | null> {
  try {
    const { getFacturapiClient } = await import('@/lib/facturapi');
    const facturapi = await getFacturapiClient();
    const stream =
      tipo === 'xml'
        ? await facturapi.invoices.downloadXml(facturapiId)
        : tipo === 'pdf'
          ? await facturapi.invoices.downloadPdf(facturapiId)
          : tipo === 'acuse_xml'
            ? await facturapi.invoices.downloadCancellationReceiptXml(facturapiId)
            : await facturapi.invoices.downloadCancellationReceiptPdf(facturapiId);
    return await streamToBuffer(stream);
  } catch (err) {
    console.warn(`[api/fiscal/descargar] Fallback Facturapi (${tipo}) falló:`, err);
    return null;
  }
}

async function resolveBinary(
  storedUrl: string | null | undefined,
  facturapiId: string | null | undefined,
  tipo: 'xml' | 'pdf' | 'acuse_xml' | 'acuse_pdf'
): Promise<Buffer | null> {
  let buf = await fetchStoredBuffer(storedUrl);
  if (!buf && facturapiId) {
    buf = await fetchFromFacturapi(facturapiId, tipo);
  }
  return buf && buf.byteLength > 0 ? buf : null;
}

export async function GET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const facturaId = searchParams.get('facturaId');
    const pagoId = searchParams.get('pagoId');
    const tipoRaw = (searchParams.get('tipo') || 'xml').toLowerCase() as DownloadTipo;

    // 1. Descarga de Expediente Fiscal Completo en .ZIP (Factura PDF/XML + todos los REPs + Acuses SAT)
    if (tipoRaw === 'expediente_zip' && facturaId) {
      const factura = await prisma.factura.findUnique({
        where: { id: facturaId },
        include: {
          cliente: { select: { nombre: true, empresa: true, rfc_taxid: true } },
          pagos_parciales: { orderBy: { createdAt: 'asc' } },
        },
      });
      if (!factura) {
        return NextResponse.json({ error: 'Factura no encontrada.' }, { status: 404 });
      }

      const clientSlug = sanitizeFileSegment(factura.cliente?.empresa || factura.cliente?.nombre || 'Cliente');
      const folioSeg = sanitizeFileSegment(factura.folio_fiscal || factura.folio || 'CFDI', 20);
      const uuidSeg = sanitizeFileSegment((factura.uuid_sat || '').slice(0, 8), 8);

      const entries: ZipEntryInput[] = [];

      // Factura principal PDF + XML
      const [facPdf, facXml] = await Promise.all([
        resolveBinary(factura.url_pdf, factura.facturapi_id, 'pdf'),
        resolveBinary(factura.url_xml, factura.facturapi_id, 'xml'),
      ]);
      if (facPdf) entries.push({ name: `01_Factura_CFDI_${folioSeg}_${uuidSeg}.pdf`, content: facPdf });
      if (facXml) entries.push({ name: `01_Factura_CFDI_${folioSeg}_${uuidSeg}.xml`, content: facXml });

      // Todos los Complementos de Pago (REP 2.0) timbrados
      const stampedPagos = (factura.pagos_parciales || []).filter(
        (p) => Boolean(p.uuid_complemento || p.complemento_id)
      );
      for (let i = 0; i < stampedPagos.length; i++) {
        const p = stampedPagos[i];
        const pNum = p.num_parcialidad || i + 1;
        const repTag = p.complemento_cancelado ? `REP_P${pNum}_CANCELADO` : `REP_P${pNum}`;
        const repUuid = sanitizeFileSegment((p.uuid_complemento || '').slice(0, 8), 8);
        const [repPdf, repXml] = await Promise.all([
          resolveBinary(p.url_pdf_complemento, p.complemento_id, 'pdf'),
          resolveBinary(p.url_xml_complemento, p.complemento_id, 'xml'),
        ]);
        if (repPdf) entries.push({ name: `02_${repTag}_${folioSeg}_${repUuid}.pdf`, content: repPdf });
        if (repXml) entries.push({ name: `02_${repTag}_${folioSeg}_${repUuid}.xml`, content: repXml });

        if (p.complemento_cancelado) {
          const [acRepPdf, acRepXml] = await Promise.all([
            resolveBinary(p.url_acuse_rep_pdf, p.complemento_id, 'acuse_pdf'),
            resolveBinary(p.url_acuse_rep_xml, p.complemento_id, 'acuse_xml'),
          ]);
          if (acRepPdf) entries.push({ name: `03_Acuse_Cancelacion_REP_P${pNum}_${repUuid}.pdf`, content: acRepPdf });
          if (acRepXml) entries.push({ name: `03_Acuse_Cancelacion_REP_P${pNum}_${repUuid}.xml`, content: acRepXml });
        }
      }

      // Acuse de Cancelación SAT de la factura principal (si fue cancelada)
      if (factura.estatus_cfdi === 'CANCELADO' || factura.cancelacion_estatus === 'accepted') {
        const [acPdf, acXml] = await Promise.all([
          resolveBinary(factura.url_acuse_cancelacion_pdf, factura.facturapi_id, 'acuse_pdf'),
          resolveBinary(factura.url_acuse_cancelacion_xml, factura.facturapi_id, 'acuse_xml'),
        ]);
        if (acPdf) entries.push({ name: `03_Acuse_Cancelacion_SAT_${folioSeg}.pdf`, content: acPdf });
        if (acXml) entries.push({ name: `03_Acuse_Cancelacion_SAT_${folioSeg}.xml`, content: acXml });
      }

      if (entries.length === 0) {
        return NextResponse.json(
          { error: 'No se encontraron archivos PDF/XML fiscales disponibles para empaquetar.' },
          { status: 404 }
        );
      }

      const zipBuf = buildZipBuffer(entries);
      const zipName = `Expediente_Fiscal_${folioSeg}_${clientSlug || 'Cliente'}.zip`;
      return new NextResponse(new Uint8Array(zipBuf), {
        status: 200,
        headers: {
          'Content-Type': 'application/zip',
          'Content-Disposition': `attachment; filename="${zipName}"`,
          'Content-Length': String(zipBuf.byteLength),
          'Cache-Control': 'no-store, max-age=0',
          'X-Content-Type-Options': 'nosniff',
        },
      });
    }

    // 2. Descarga individual (PDF, XML, Acuse PDF o Acuse XML)
    const tipo: 'xml' | 'pdf' | 'acuse_xml' | 'acuse_pdf' =
      tipoRaw === 'pdf' || tipoRaw === 'acuse_pdf' || tipoRaw === 'acuse_xml' ? tipoRaw : 'xml';
    const fileExt = tipo === 'pdf' || tipo === 'acuse_pdf' ? 'pdf' : 'xml';

    let storedUrl: string | null = null;
    let facturapiId: string | null = null;
    let fileName = `CFDI.${fileExt}`;

    if (pagoId) {
      const pago = await prisma.pagoParcial.findUnique({
        where: { id: pagoId },
        include: {
          factura: {
            include: { cliente: { select: { nombre: true, empresa: true, rfc_taxid: true } } },
          },
        },
      });
      if (!pago) {
        return NextResponse.json({ error: 'Complemento de pago no encontrado.' }, { status: 404 });
      }
      storedUrl =
        tipo === 'xml'
          ? pago.url_xml_complemento
          : tipo === 'pdf'
            ? pago.url_pdf_complemento
            : tipo === 'acuse_xml'
              ? pago.url_acuse_rep_xml
              : pago.url_acuse_rep_pdf;
      facturapiId = pago.complemento_id;
      const clientSlug = sanitizeFileSegment(
        pago.factura?.cliente?.empresa || pago.factura?.cliente?.nombre || 'Cliente'
      );
      const folioSeg = sanitizeFileSegment(pago.folio_complemento || `P${pago.num_parcialidad || 1}`, 16);
      const uuidSeg = sanitizeFileSegment((pago.uuid_complemento || '').slice(0, 8), 8);
      const prefix = tipo.startsWith('acuse_') ? 'ACUSE_REP' : 'REP';
      fileName = [prefix, folioSeg, clientSlug, uuidSeg].filter(Boolean).join('_') + `.${fileExt}`;
    } else if (facturaId) {
      const factura = await prisma.factura.findUnique({
        where: { id: facturaId },
        include: { cliente: { select: { nombre: true, empresa: true, rfc_taxid: true } } },
      });
      if (!factura) {
        return NextResponse.json({ error: 'Factura no encontrada.' }, { status: 404 });
      }
      storedUrl =
        tipo === 'xml'
          ? factura.url_xml
          : tipo === 'pdf'
            ? factura.url_pdf
            : tipo === 'acuse_xml'
              ? factura.url_acuse_cancelacion_xml
              : factura.url_acuse_cancelacion_pdf;
      facturapiId = factura.facturapi_id;
      const clientSlug = sanitizeFileSegment(factura.cliente?.empresa || factura.cliente?.nombre || 'Cliente');
      const folioSeg = sanitizeFileSegment(factura.folio_fiscal || factura.folio || 'CFDI', 20);
      const uuidSeg = sanitizeFileSegment((factura.uuid_sat || '').slice(0, 8), 8);
      const prefix = tipo.startsWith('acuse_') ? 'ACUSE_CANCELACION' : 'CFDI';
      fileName = [prefix, folioSeg, clientSlug, uuidSeg].filter(Boolean).join('_') + `.${fileExt}`;
    } else {
      return NextResponse.json({ error: 'Falta parámetro facturaId o pagoId.' }, { status: 400 });
    }

    const buffer = await resolveBinary(storedUrl, facturapiId, tipo);
    if (!buffer) {
      return NextResponse.json(
        { error: `No se encontró el archivo ${tipo.toUpperCase()} disponible para descargar.` },
        { status: 404 }
      );
    }

    const contentType = fileExt === 'xml' ? 'application/xml; charset=utf-8' : 'application/pdf';

    return new NextResponse(new Uint8Array(buffer), {
      status: 200,
      headers: {
        'Content-Type': contentType,
        'Content-Disposition': `attachment; filename="${fileName}"`,
        'Content-Length': String(buffer.byteLength),
        'Cache-Control': 'no-store, max-age=0',
        'X-Content-Type-Options': 'nosniff',
      },
    });
  } catch (error: any) {
    console.error('[api/fiscal/descargar] Error:', error);
    return NextResponse.json(
      { error: error?.message || 'Error al descargar el documento fiscal.' },
      { status: 500 }
    );
  }
}
