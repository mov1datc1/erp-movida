export interface ParsedCfdiConcepto {
  claveProdServ: string;
  cantidad: number;
  claveUnidad: string;
  unidad?: string;
  descripcion: string;
  valorUnitario: number;
  importe: number;
  objetoImp?: string;
}

export interface ParsedCfdiXml {
  version: string;
  serie?: string;
  folio?: string;
  fecha: string; // YYYY-MM-DD
  fechaCompleta: string;
  subtotal: number;
  descuento: number;
  iva: number;
  retenciones: number;
  total: number;
  moneda: string;
  tipoCambio: number;
  tipoDeComprobante: string; // I, E, P, T, N
  metodoPago?: string; // PUE | PPD
  formaPago?: string; // 01, 03, 99, etc.
  lugarExpedicion?: string;
  emisor: {
    rfc: string;
    nombre: string;
    regimenFiscal?: string;
  };
  receptor: {
    rfc: string;
    nombre: string;
    domicilioFiscal?: string;
    regimenFiscal?: string;
    usoCFDI?: string;
  };
  uuid?: string;
  fechaTimbrado?: string;
  conceptos: ParsedCfdiConcepto[];
}

function decodeXmlEntities(str: string): string {
  return str
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)));
}

function extractAttrs(tagContent: string): Record<string, string> {
  const attrs: Record<string, string> = {};
  const regex = /([A-Za-z0-9_:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
  let m: RegExpExecArray | null;
  while ((m = regex.exec(tagContent)) !== null) {
    const key = m[1];
    const val = decodeXmlEntities(m[2] ?? m[3] ?? '');
    attrs[key] = val;
    attrs[key.toLowerCase()] = val;
  }
  return attrs;
}

function findTagAttrs(xml: string, localTagName: string): Record<string, string> | null {
  const re = new RegExp(`<(?:[A-Za-z0-9_-]+:)?${localTagName}\\b([^>]*?)/?>`, 'i');
  const match = xml.match(re);
  if (!match) return null;
  return extractAttrs(match[1]);
}

function findAllTagAttrs(xml: string, localTagName: string): Array<Record<string, string>> {
  const re = new RegExp(`<(?:[A-Za-z0-9_-]+:)?${localTagName}\\b([^>]*?)/?>`, 'gi');
  const results: Array<Record<string, string>> = [];
  let m: RegExpExecArray | null;
  while ((m = re.exec(xml)) !== null) {
    results.push(extractAttrs(m[1]));
  }
  return results;
}

/**
 * Parsea determinísticamente un XML CFDI 3.3 / 4.0 del SAT (emitido por Aspel, Facturapi o cualquier PAC).
 */
export function parseCfdiXml(rawXml: string): ParsedCfdiXml | null {
  if (!rawXml || !/<(?:[A-Za-z0-9_-]+:)?Comprobante\b/i.test(rawXml)) {
    return null;
  }

  const comp = findTagAttrs(rawXml, 'Comprobante');
  const emisor = findTagAttrs(rawXml, 'Emisor');
  const receptor = findTagAttrs(rawXml, 'Receptor');
  if (!comp || !emisor || !receptor) return null;

  const tfd = findTagAttrs(rawXml, 'TimbreFiscalDigital');

  // Extraer Impuestos globales (último bloque cfdi:Impuestos a nivel comprobante)
  const impuestosMatches = [
    ...rawXml.matchAll(/<(?:[A-Za-z0-9_-]+:)?Impuestos\b([^>]*?)(?:\/>|>([\s\S]*?)<\/(?:[A-Za-z0-9_-]+:)?Impuestos>)/gi),
  ];
  let iva = 0;
  let retenciones = 0;
  if (impuestosMatches.length > 0) {
    const lastBlock = impuestosMatches[impuestosMatches.length - 1];
    const impAttrs = extractAttrs(lastBlock[1] || '');
    const inner = lastBlock[2] || '';
    const totalTrasladados = Number(impAttrs.totalimpuestostrasladados || 0);
    const totalRetenidos = Number(impAttrs.totalimpuestosretenidos || 0);
    if (totalTrasladados > 0) {
      iva = totalTrasladados;
    } else if (inner) {
      for (const tr of findAllTagAttrs(inner, 'Traslado')) {
        if (tr.impuesto === '002' || !tr.impuesto) {
          iva += Number(tr.importe || 0);
        }
      }
    }
    retenciones = totalRetenidos;
  }

  const conceptosRaw = findAllTagAttrs(rawXml, 'Concepto');
  const conceptos: ParsedCfdiConcepto[] = conceptosRaw.map((c) => ({
    claveProdServ: c.claveprodserv || '81111500',
    cantidad: Number(c.cantidad || 1) || 1,
    claveUnidad: c.claveunidad || 'E48',
    unidad: c.unidad || undefined,
    descripcion: c.descripcion || 'Servicios profesionales',
    valorUnitario: Number(c.valorunitario || 0),
    importe: Number(c.importe || 0),
    objetoImp: c.objetoimp || undefined,
  }));

  const fechaCompleta = comp.fecha || new Date().toISOString();
  const fecha = fechaCompleta.slice(0, 10);

  return {
    version: comp.version || '4.0',
    serie: comp.serie || undefined,
    folio: comp.folio || undefined,
    fecha,
    fechaCompleta,
    subtotal: Number(comp.subtotal || 0),
    descuento: Number(comp.descuento || 0),
    iva: Number(iva.toFixed(2)),
    retenciones: Number(retenciones.toFixed(2)),
    total: Number(comp.total || 0),
    moneda: (comp.moneda || 'MXN').toUpperCase(),
    tipoCambio: Number(comp.tipocambio || 1) || 1,
    tipoDeComprobante: (comp.tipodecomprobante || 'I').toUpperCase(),
    metodoPago: comp.metodopago || undefined,
    formaPago: comp.formapago || undefined,
    lugarExpedicion: comp.lugarexpedicion || undefined,
    emisor: {
      rfc: (emisor.rfc || '').toUpperCase().trim(),
      nombre: (emisor.nombre || '').trim(),
      regimenFiscal: emisor.regimenfiscal || undefined,
    },
    receptor: {
      rfc: (receptor.rfc || '').toUpperCase().trim(),
      nombre: (receptor.nombre || '').trim(),
      domicilioFiscal: receptor.domiciliofiscalreceptor || undefined,
      regimenFiscal: receptor.regimenfiscalreceptor || undefined,
      usoCFDI: receptor.usocfdi || undefined,
    },
    uuid: tfd?.uuid?.toUpperCase().trim() || undefined,
    fechaTimbrado: tfd?.fechatimbrado || undefined,
    conceptos,
  };
}

/**
 * Determina si un CFDI fue emitido por Movida TCI / DESTILOMX (Factura CXC) o recibido de un proveedor nacional (Gasto/CXP).
 */
export function isMovidaIssuer(cfdi: ParsedCfdiXml): boolean {
  const configuredRfcs = (process.env.MOVIDA_RFC || 'DES170116QX1')
    .split(',')
    .map((r) => r.toUpperCase().trim())
    .filter(Boolean);
  if (configuredRfcs.includes(cfdi.emisor.rfc)) return true;
  if (/MOVIDA|DESTILOMX|DESTILO\s*MX/i.test(cfdi.emisor.nombre)) return true;
  return false;
}
