import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';

export const dynamic = 'force-dynamic';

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

async function fetchFromFacturapi(facturapiId: string, tipo: 'xml' | 'pdf'): Promise<Buffer | null> {
  try {
    const { getFacturapiClient } = await import('@/lib/facturapi');
    const facturapi = await getFacturapiClient();
    const stream =
      tipo === 'xml'
        ? await facturapi.invoices.downloadXml(facturapiId)
        : await facturapi.invoices.downloadPdf(facturapiId);
    return await streamToBuffer(stream);
  } catch (err) {
    console.warn('[api/fiscal/descargar] Fallback Facturapi falló:', err);
    return null;
  }
}

export async function GET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const facturaId = searchParams.get('facturaId');
    const pagoId = searchParams.get('pagoId');
    const tipoRaw = (searchParams.get('tipo') || 'xml').toLowerCase();
    const tipo: 'xml' | 'pdf' = tipoRaw === 'pdf' ? 'pdf' : 'xml';

    let storedUrl: string | null = null;
    let facturapiId: string | null = null;
    let fileName = `CFDI.${tipo}`;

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
      storedUrl = tipo === 'xml' ? pago.url_xml_complemento : pago.url_pdf_complemento;
      facturapiId = pago.complemento_id;
      const clientSlug = sanitizeFileSegment(
        pago.factura?.cliente?.empresa || pago.factura?.cliente?.nombre || 'Cliente'
      );
      const folioSeg = sanitizeFileSegment(pago.folio_complemento || `P${pago.num_parcialidad || 1}`, 16);
      const uuidSeg = sanitizeFileSegment((pago.uuid_complemento || '').slice(0, 8), 8);
      fileName = ['REP', folioSeg, clientSlug, uuidSeg].filter(Boolean).join('_') + `.${tipo}`;
    } else if (facturaId) {
      const factura = await prisma.factura.findUnique({
        where: { id: facturaId },
        include: { cliente: { select: { nombre: true, empresa: true, rfc_taxid: true } } },
      });
      if (!factura) {
        return NextResponse.json({ error: 'Factura no encontrada.' }, { status: 404 });
      }
      storedUrl = tipo === 'xml' ? factura.url_xml : factura.url_pdf;
      facturapiId = factura.facturapi_id;
      const clientSlug = sanitizeFileSegment(factura.cliente?.empresa || factura.cliente?.nombre || 'Cliente');
      const folioSeg = sanitizeFileSegment(factura.folio_fiscal || factura.folio || 'CFDI', 20);
      const uuidSeg = sanitizeFileSegment((factura.uuid_sat || '').slice(0, 8), 8);
      fileName = ['CFDI', folioSeg, clientSlug, uuidSeg].filter(Boolean).join('_') + `.${tipo}`;
    } else {
      return NextResponse.json({ error: 'Falta parámetro facturaId o pagoId.' }, { status: 400 });
    }

    let buffer = await fetchStoredBuffer(storedUrl);
    if (!buffer && facturapiId) {
      buffer = await fetchFromFacturapi(facturapiId, tipo);
    }

    if (!buffer || buffer.byteLength === 0) {
      return NextResponse.json(
        { error: `No se encontró el archivo ${tipo.toUpperCase()} disponible para descargar.` },
        { status: 404 }
      );
    }

    const contentType = tipo === 'xml' ? 'application/xml; charset=utf-8' : 'application/pdf';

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
