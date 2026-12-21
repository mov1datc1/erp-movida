import 'server-only';

import { ImapFlow } from 'imapflow';
import { simpleParser, type ParsedMail } from 'mailparser';
import { MetodoPagoCFDI } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { decryptSecret } from '@/lib/secretEncryption';
import { getOpenAIClient } from '@/lib/openaiClient';
import { getGastosStore, saveGastosStore } from '@/lib/gastosAgent';
import { isMovidaIssuer, parseCfdiXml, type ParsedCfdiXml } from '@/lib/fiscal/cfdiParser';
import { uploadFiscalDocument } from '@/lib/fiscal/storageHelper';
import { detectRecurringPayableCandidate } from '@/lib/fiscal/recurringPayablesUtils';
import type { ComprobanteGastoView, GmailForwardingVerification } from '@/types/gastosAgent';

export interface ImapFinanceSyncResult {
  success: boolean;
  scannedMessages: number;
  emitidasProcesadas: number;
  gastosNacionalesCreados: number;
  gastosInternacionalesCreados: number;
  mergedMercadoPago: number;
  gmailVerification?: GmailForwardingVerification | null;
  emitidasResumen: Array<{
    folio: string;
    cliente: string;
    rfcReceptor: string;
    total: number;
    moneda: string;
    uuid?: string;
    claveProdServ?: string;
    claveUnidad?: string;
    metodoPago?: string;
    formaPago?: string;
    usoCFDI?: string;
    urlPdf?: string;
    urlXml?: string;
    accion: 'ACTUALIZADA' | 'CREADA' | 'YA_EXISTIA';
  }>;
  message: string;
  error?: string;
}

const KNOWN_SAAS_REGEX =
  /(openai|chatgpt|anthropic|claude|vercel|supabase|ovh|siteground|stripe|mercado\s*pago|mercadopago|google\s*workspace|google\s*cloud|aws|amazon\s*web|digitalocean|hostinger|github|resend|facturapi|godaddy|namecheap|cloudflare|figma|canva|notion|slack|zoom|loom|make\.com|zapier|cursor|midjourney|elevenlabs)/i;

const FINANCE_SUBJECT_REGEX =
  /(factura|cfdi|comprobante|recibo|receipt|invoice|pagaste|cargo\s+a\s+tu\s+tarjeta|payment\s+confirmation|billing|suscripci|renovaci|estado\s+de\s+cuenta)/i;

function extractEmailsFromAddressObject(addrObj: any): string[] {
  if (!addrObj) return [];
  const list = Array.isArray(addrObj) ? addrObj : [addrObj];
  const emails: string[] = [];
  for (const item of list) {
    if (Array.isArray(item?.value)) {
      for (const v of item.value) {
        if (v?.address) emails.push(String(v.address).toLowerCase().trim());
      }
    }
  }
  return emails;
}

function detectGmailVerification(parsed: ParsedMail): GmailForwardingVerification | null {
  const from = (parsed.from?.text || '').toLowerCase();
  const subject = parsed.subject || '';
  const body = parsed.text || '';
  if (
    !from.includes('forwarding-noreply@google.com') &&
    !/confirmaci[oó]n\s+de\s+reenv[ií]o|forwarding\s+confirmation/i.test(subject + ' ' + body)
  ) {
    return null;
  }

  const codeMatch =
    body.match(/(?:c[oó]digo\s+de\s+confirmaci[oó]n|confirmation\s+code)[:\s#]*([0-9]{6,12})/i) ||
    subject.match(/\(#?([0-9]{6,12})\)/) ||
    body.match(/\b([0-9]{8,10})\b/);

  const linkMatch = body.match(/https:\/\/mail-settings\.google\.com\/mail\/vf-[^\s<>")]+/i);
  const sourceEmailMatch = body.match(/([a-zA-Z0-9._%+-]+@gmail\.com)/i);

  if (!codeMatch && !linkMatch) return null;

  return {
    code: codeMatch ? codeMatch[1] : undefined,
    link: linkMatch ? linkMatch[0] : undefined,
    fromEmail: sourceEmailMatch ? sourceEmailMatch[1] : 'agenciamovidatci@gmail.com',
    receivedAt: (parsed.date || new Date()).toISOString(),
  };
}

async function extractInternationalReceiptWithAI(params: {
  from: string;
  subject: string;
  text: string;
  dateIso: string;
  attachmentNames: string[];
}): Promise<{
  isFinancial: boolean;
  esMercadoPago: boolean;
  tipo: 'EGRESO' | 'INGRESO';
  proveedor: string;
  monto: number;
  moneda: string;
  fecha: string;
  referencia: string;
  categoria: string;
  medioPago: string;
  resumen: string;
} | null> {
  try {
    const { client } = await getOpenAIClient();
    const res = await client.chat.completions.create({
      model: 'gpt-4o-mini',
      temperature: 0.1,
      response_format: { type: 'json_object' },
      max_tokens: 450,
      messages: [
        {
          role: 'system',
          content: `Eres el analista financiero de Movida TCI. Analizas correos reenviados de recibos de suscripciones SaaS (OpenAI, Claude/Anthropic, Vercel, Supabase, OVH, Hosting, etc.), alertas de cobro de Tarjeta Mercado Pago o recibos de proveedores.
Devuelve JSON estricto:
{
  "isFinancial": true/false,
  "esMercadoPago": true si es una alerta de cobro de Mercado Pago en pesos MXN,
  "tipo": "EGRESO" o "INGRESO",
  "proveedor": "Nombre limpio del comercio o proveedor (ej. OpenAI, Anthropic Claude, Vercel, OVH)",
  "monto": número decimal positivo (> 0),
  "moneda": "USD" o "MXN" o "EUR",
  "fecha": "YYYY-MM-DD",
  "referencia": "Número de factura, recibo u operación",
  "categoria": "Software & IA" | "Hosting & Infraestructura" | "Servicios Profesionales" | "Marketing & Ads" | "Otros Gastos",
  "medioPago": "Tarjeta Mercado Pago" | "Tarjeta Corporativa" | "Transferencia",
  "resumen": "Resumen ejecutivo breve de 1 línea"
}
Si el correo NO contiene un pago, cobro o factura con monto numérico real (por ejemplo, es una newsletter, alerta de login, o correo de soporte Jira), devuelve {"isFinancial": false}.`,
        },
        {
          role: 'user',
          content: `Remitente: ${params.from}\nAsunto: ${params.subject}\nFecha correo: ${params.dateIso}\nAdjuntos: ${params.attachmentNames.join(', ') || 'Ninguno'}\nTexto:\n${params.text.slice(0, 4000)}`,
        },
      ],
    });
    const parsed = JSON.parse(res.choices[0]?.message?.content || '{}');
    if (!parsed.isFinancial || !(Number(parsed.monto) > 0)) return null;
    return {
      isFinancial: true,
      esMercadoPago: Boolean(parsed.esMercadoPago),
      tipo: parsed.tipo === 'INGRESO' ? 'INGRESO' : 'EGRESO',
      proveedor: String(parsed.proveedor || 'Proveedor').trim(),
      monto: Number(parsed.monto),
      moneda: String(parsed.moneda || 'USD').toUpperCase(),
      fecha: typeof parsed.fecha === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(parsed.fecha)
        ? parsed.fecha
        : params.dateIso.slice(0, 10),
      referencia: String(parsed.referencia || `MAIL-${Date.now().toString().slice(-6)}`).trim(),
      categoria: String(parsed.categoria || 'Software & IA'),
      medioPago: String(parsed.medioPago || (parsed.esMercadoPago ? 'Tarjeta Mercado Pago' : 'Tarjeta Corporativa')),
      resumen: String(parsed.resumen || `Pago a ${parsed.proveedor}`).trim(),
    };
  } catch (err) {
    console.error('[ImapFinanceSync] Error extrayendo recibo internacional:', err);
    return null;
  }
}

async function processIssuedCfdi(params: {
  cfdi: ParsedCfdiXml;
  xmlBuffer: Buffer;
  xmlFilename: string;
  pdfBuffer?: Buffer;
  pdfFilename?: string;
  toEmails: string[];
  agentEmail: string;
}): Promise<ImapFinanceSyncResult['emitidasResumen'][number]> {
  const { cfdi, xmlBuffer, xmlFilename, pdfBuffer, pdfFilename, toEmails, agentEmail } = params;
  const monthStr = cfdi.fecha.slice(0, 7);
  const baseName = `${cfdi.serie || ''}${cfdi.folio || cfdi.uuid?.slice(0, 8) || Date.now()}`;

  const [urlXml, urlPdf] = await Promise.all([
    uploadFiscalDocument({
      folder: 'emitidas',
      monthStr,
      fileName: xmlFilename || `${baseName}.xml`,
      content: xmlBuffer,
      contentType: 'application/xml',
    }),
    pdfBuffer
      ? uploadFiscalDocument({
          folder: 'emitidas',
          monthStr,
          fileName: pdfFilename || `${baseName}.pdf`,
          content: pdfBuffer,
          contentType: 'application/pdf',
        })
      : Promise.resolve(null),
  ]);

  // 1. Buscar o crear Cliente por RFC o nombre
  let cliente = cfdi.receptor.rfc
    ? await prisma.cliente.findFirst({
        where: { rfc_taxid: { equals: cfdi.receptor.rfc, mode: 'insensitive' } },
      })
    : null;

  if (!cliente && cfdi.receptor.nombre) {
    const firstWord = cfdi.receptor.nombre.split(/\s+/).find((w) => w.length >= 4);
    if (firstWord) {
      cliente = await prisma.cliente.findFirst({
        where: {
          OR: [
            { razon_social: { contains: firstWord, mode: 'insensitive' } },
            { empresa: { contains: firstWord, mode: 'insensitive' } },
            { nombre: { contains: firstWord, mode: 'insensitive' } },
          ],
        },
      });
    }
  }

  if (cliente) {
    // Enriquecer datos fiscales faltantes del cliente
    await prisma.cliente.update({
      where: { id: cliente.id },
      data: {
        rfc_taxid: cliente.rfc_taxid || cfdi.receptor.rfc || undefined,
        razon_social: cliente.razon_social || cfdi.receptor.nombre || undefined,
        regimen_fiscal: cliente.regimen_fiscal || cfdi.receptor.regimenFiscal || undefined,
        codigo_postal: cliente.codigo_postal || cfdi.receptor.domicilioFiscal || undefined,
      },
    });
  } else {
    cliente = await prisma.cliente.create({
      data: {
        nombre: cfdi.receptor.nombre || cfdi.receptor.rfc || 'Cliente CFDI',
        empresa: cfdi.receptor.nombre || undefined,
        razon_social: cfdi.receptor.nombre || undefined,
        rfc_taxid: cfdi.receptor.rfc || undefined,
        regimen_fiscal: cfdi.receptor.regimenFiscal || undefined,
        codigo_postal: cfdi.receptor.domicilioFiscal || undefined,
        estatus: 'ACTIVO',
        fuente: 'Aspel CFDI IMAP',
      },
    });
  }

  // 2. Verificar si ya existe la Factura por uuid_sat
  const folioFiscal = `${cfdi.serie || ''}${cfdi.folio || ''}`.trim() || cfdi.uuid?.slice(0, 12) || `CFDI-${Date.now().toString().slice(-5)}`;
  const existingByUuid = cfdi.uuid
    ? await prisma.factura.findFirst({ where: { uuid_sat: cfdi.uuid } })
    : null;

  const firstConcept = cfdi.conceptos[0];
  const metodoPagoEnum =
    cfdi.metodoPago === 'PUE' || cfdi.metodoPago === 'PPD'
      ? (cfdi.metodoPago as MetodoPagoCFDI)
      : undefined;

  if (existingByUuid) {
    // Actualizar URLs si faltaban
    if ((!existingByUuid.url_pdf && urlPdf) || (!existingByUuid.url_xml && urlXml)) {
      await prisma.factura.update({
        where: { id: existingByUuid.id },
        data: {
          url_pdf: existingByUuid.url_pdf || urlPdf || undefined,
          url_xml: existingByUuid.url_xml || urlXml || undefined,
        },
      });
    }
    return {
      folio: existingByUuid.folio_fiscal || existingByUuid.folio,
      cliente: cliente.empresa || cliente.nombre,
      rfcReceptor: cfdi.receptor.rfc,
      total: cfdi.total,
      moneda: cfdi.moneda,
      uuid: cfdi.uuid,
      claveProdServ: firstConcept?.claveProdServ,
      claveUnidad: firstConcept?.claveUnidad,
      metodoPago: cfdi.metodoPago,
      formaPago: cfdi.formaPago,
      usoCFDI: cfdi.receptor.usoCFDI,
      urlPdf: existingByUuid.url_pdf || urlPdf || undefined,
      urlXml: existingByUuid.url_xml || urlXml || undefined,
      accion: 'YA_EXISTIA',
    };
  }

  // 3. Buscar factura pendiente/borrador del mismo cliente con monto cercano (sin UUID todavía)
  const monthStart = new Date(`${monthStr}-01T00:00:00-06:00`);
  const candidates = await prisma.factura.findMany({
    where: {
      cliente_id: cliente.id,
      uuid_sat: null,
      estatus: { in: ['PENDIENTE', 'PAGADA_PARCIALMENTE', 'VENCIDA'] },
      fecha_emision: { gte: new Date(monthStart.getTime() - 15 * 24 * 60 * 60 * 1000) },
    },
    orderBy: { createdAt: 'desc' },
    take: 5,
  });

  const matchingFactura = candidates.find(
    (c) => Math.abs(c.monto_total - cfdi.total) <= 5 || Math.abs(c.monto_total - cfdi.subtotal) <= 5
  );

  let targetFacturaId: string;
  let accion: 'ACTUALIZADA' | 'CREADA' = 'CREADA';

  if (matchingFactura) {
    await prisma.factura.update({
      where: { id: matchingFactura.id },
      data: {
        monto_total: cfdi.total,
        requiere_cfdi: true,
        estatus_cfdi: 'FACTURADO',
        uuid_sat: cfdi.uuid,
        folio_fiscal: folioFiscal,
        url_pdf: urlPdf || matchingFactura.url_pdf,
        url_xml: urlXml || matchingFactura.url_xml,
        fecha_facturado: new Date(`${cfdi.fecha}T12:00:00-06:00`),
        forma_pago: cfdi.formaPago,
        metodo_pago: metodoPagoEnum,
        uso_cfdi: cfdi.receptor.usoCFDI,
      },
    });
    targetFacturaId = matchingFactura.id;
    accion = 'ACTUALIZADA';
  } else {
    // Crear nueva Cuenta por Cobrar (Factura) en el ERP
    const fechaEmision = new Date(`${cfdi.fecha}T12:00:00-06:00`);
    const fechaVencimiento = new Date(fechaEmision.getTime() + 15 * 24 * 60 * 60 * 1000);
    const uniqueFolio = `CFDI-${folioFiscal}`;
    const folioTaken = await prisma.factura.findUnique({ where: { folio: uniqueFolio } });
    const finalFolio = folioTaken ? `${uniqueFolio}-${Date.now().toString().slice(-4)}` : uniqueFolio;

    const created = await prisma.factura.create({
      data: {
        folio: finalFolio,
        folio_fiscal: folioFiscal,
        fecha_emision: fechaEmision,
        fecha_vencimiento: fechaVencimiento,
        monto_total: cfdi.total,
        descripcion: cfdi.conceptos.map((c) => c.descripcion).join(' | ').slice(0, 450),
        notas: `Importada automáticamente vía IMAP (Aspel CFDI ${cfdi.version}). Subtotal: $${cfdi.subtotal.toFixed(2)} + IVA: $${cfdi.iva.toFixed(2)} · ClaveSAT: ${firstConcept?.claveProdServ || 'N/A'} (${firstConcept?.claveUnidad || 'E48'})`,
        estatus: 'PENDIENTE',
        requiere_cfdi: true,
        estatus_cfdi: 'FACTURADO',
        es_mx: cfdi.moneda === 'MXN',
        es_usa: cfdi.moneda === 'USD',
        uuid_sat: cfdi.uuid,
        url_pdf: urlPdf,
        url_xml: urlXml,
        fecha_facturado: fechaEmision,
        forma_pago: cfdi.formaPago,
        metodo_pago: metodoPagoEnum,
        uso_cfdi: cfdi.receptor.usoCFDI,
        cliente_id: cliente.id,
        items: {
          create: cfdi.conceptos.map((c, idx) => ({
            descripcion: c.descripcion,
            detalle: `SAT ${c.claveProdServ} · Unidad ${c.claveUnidad}`,
            cantidad: c.cantidad,
            precio_unitario: c.valorUnitario,
            monto_total: c.importe,
            orden: idx,
          })),
        },
      },
    });
    targetFacturaId = created.id;
    accion = 'CREADA';
  }

  // 4. Modo Dual Inteligente: si el cliente NO estaba en To: del correo original, crear propuesta de envío en Sala de Socios
  const clientEmail = cliente.email?.toLowerCase().trim();
  const alreadySentToClient = Boolean(
    clientEmail && toEmails.some((e) => e === clientEmail && e !== agentEmail.toLowerCase())
  );

  if (clientEmail && !alreadySentToClient) {
    const dedupKey = `fac:send:${cfdi.uuid || targetFacturaId}`;
    const existsAppr = await prisma.agentApproval.findUnique({ where: { dedup_key: dedupKey } });
    if (!existsAppr) {
      const linksBlock = [
        urlPdf ? `PDF: ${urlPdf}` : null,
        urlXml ? `XML: ${urlXml}` : null,
      ]
        .filter(Boolean)
        .join('\n');

      await prisma.agentApproval.create({
        data: {
          agent_key: 'factura',
          tipo_accion: 'ENVIAR_CORREO_COBRANZA',
          titulo: `Enviar factura CFDI ${folioFiscal} a ${cliente.empresa || cliente.nombre}`,
          descripcion: `UUID: ${cfdi.uuid || 'N/A'} · PDF y XML archivados en ERP.`,
          monto_label: `$${cfdi.total.toLocaleString('en-US', { minimumFractionDigits: 2 })} ${cfdi.moneda}`,
          destinatario: clientEmail,
          asunto: `Factura CFDI ${folioFiscal} — Movida TCI`,
          contenido: [
            `Estimado equipo de ${cliente.empresa || cliente.nombre},`,
            '',
            `Adjuntamos/compartimos su factura fiscal CFDI ${folioFiscal} por un total de $${cfdi.total.toLocaleString('en-US', { minimumFractionDigits: 2 })} ${cfdi.moneda} (Subtotal $${cfdi.subtotal.toFixed(2)} + IVA $${cfdi.iva.toFixed(2)}).`,
            '',
            linksBlock ? `Descarga directa de comprobantes:\n${linksBlock}\n` : '',
            'Agradeceremos nos confirmen de recibido y, una vez realizado el pago, compartirnos su comprobante.',
            '',
            'Saludos cordiales,',
            'Facturación y Administración · Movida TCI',
          ]
            .filter((x) => x !== '')
            .join('\n'),
          payload: {
            facturaId: targetFacturaId,
            clienteId: cliente.id,
            folio: folioFiscal,
            uuid: cfdi.uuid,
            urlPdf,
            urlXml,
          },
          estado: 'PENDIENTE',
          dedup_key: dedupKey,
        },
      });
    }
  }

  await prisma.agentActivityLog.create({
    data: {
      agent_key: 'factura',
      tipo: 'ok',
      titulo: `CFDI ${folioFiscal} (${cliente.empresa || cliente.nombre}) ${accion === 'CREADA' ? 'cargada como CXC' : 'vinculada a CXC existente'}`,
      detalle: `Total $${cfdi.total.toLocaleString('en-US', { minimumFractionDigits: 2 })} ${cfdi.moneda} · UUID ${cfdi.uuid || 'N/A'} · ClaveSAT ${firstConcept?.claveProdServ || 'N/A'} (${firstConcept?.claveUnidad || 'E48'}) · ${cfdi.metodoPago || ''}/${cfdi.formaPago || ''}`,
      referencia_tipo: 'FACTURA',
      referencia_id: targetFacturaId,
      ejecutado_por: 'IMAP Financiero',
    },
  });

  return {
    folio: folioFiscal,
    cliente: cliente.empresa || cliente.nombre,
    rfcReceptor: cfdi.receptor.rfc,
    total: cfdi.total,
    moneda: cfdi.moneda,
    uuid: cfdi.uuid,
    claveProdServ: firstConcept?.claveProdServ,
    claveUnidad: firstConcept?.claveUnidad,
    metodoPago: cfdi.metodoPago,
    formaPago: cfdi.formaPago,
    usoCFDI: cfdi.receptor.usoCFDI,
    urlPdf: urlPdf || undefined,
    urlXml: urlXml || undefined,
    accion,
  };
}

/**
 * Sincroniza el buzón IMAP de agentes (`agente.soporte@movidatci.com`):
 * 1. Detecta códigos/enlaces de confirmación de reenvío de Gmail.
 * 2. Procesa facturas CFDI 4.0 emitidas por Movida (Aspel PDF+XML) -> CXC.
 * 3. Procesa facturas CFDI de proveedores nacionales MX -> Gasto Nacional con XML/PDF.
 * 4. Procesa recibos internacionales / suscripciones (OpenAI, Claude, Hosting) y cruza cargos MXN de Mercado Pago.
 */
export async function syncFinancialImapInbox(params?: {
  limit?: number;
  triggeredBy?: string;
}): Promise<ImapFinanceSyncResult> {
  const limit = params?.limit || 25;
  const triggeredBy = params?.triggeredBy || 'Usuario ERP';

  try {
    const emailIntegration = await prisma.integracion.findUnique({
      where: { proveedor: 'EMAIL_ACCOUNTS' },
    });
    const accounts = Array.isArray((emailIntegration?.config as any)?.accounts)
      ? ((emailIntegration?.config as any).accounts as Array<Record<string, any>>)
      : [];
    const agentAccount =
      accounts.find((a) => a.activa === true && a.proposito === 'AGENTES') ||
      accounts.find((a) => a.activa === true);

    if (!agentAccount || typeof agentAccount.passwordEncrypted !== 'string') {
      return {
        success: false,
        scannedMessages: 0,
        emitidasProcesadas: 0,
        gastosNacionalesCreados: 0,
        gastosInternacionalesCreados: 0,
        mergedMercadoPago: 0,
        emitidasResumen: [],
        message: 'No hay cuenta IMAP activa configurada en Configuración → Correo.',
        error: 'No hay cuenta IMAP activa.',
      };
    }

    const pass = decryptSecret(agentAccount.passwordEncrypted);
    const agentEmail = String(agentAccount.usuario || agentAccount.email || 'agente.soporte@movidatci.com');

    const client = new ImapFlow({
      host: String(agentAccount.imapHost || 'gvam1133.siteground.biz'),
      port: Number(agentAccount.imapPort || 993),
      secure: agentAccount.imapSeguro !== false,
      auth: { user: agentEmail, pass },
      logger: false,
    });

    await client.connect();
    const lock = await client.getMailboxLock('INBOX');

    const store = await getGastosStore();
    let storeDirty = false;
    let scannedMessages = 0;
    let emitidasProcesadas = 0;
    let gastosNacionalesCreados = 0;
    let gastosInternacionalesCreados = 0;
    let mergedMercadoPago = 0;
    let gmailVerification: GmailForwardingVerification | null = store.gmailVerification || null;
    const emitidasResumen: ImapFinanceSyncResult['emitidasResumen'] = [];

    try {
      const total = client.mailbox && typeof client.mailbox === 'object' ? client.mailbox.exists : 0;
      if (total > 0) {
        const startSeq = Math.max(1, total - limit + 1);
        for await (const msg of client.fetch(`${startSeq}:*`, { source: true, uid: true })) {
          scannedMessages++;
          if (!msg.source) continue;
          const parsed = await simpleParser(msg.source);
          const uidKey = `imap:${msg.uid}`;
          const fromText = parsed.from?.text || '';
          const subject = parsed.subject || '';
          const toEmails = extractEmailsFromAddressObject(parsed.to);

          // 1. Verificar si es correo de confirmación de reenvío de Gmail
          const gmailVerif = detectGmailVerification(parsed);
          if (gmailVerif) {
            gmailVerification = gmailVerif;
            store.gmailVerification = gmailVerif;
            storeDirty = true;
            continue;
          }

          // Saltar hilos internos de soporte LexLatin ([LEX-...])
          if (/\[LEX-|\[SOL-|Reporte\s+Ejecutivo\s+LexLatin/i.test(subject)) {
            continue;
          }

          const attachments = parsed.attachments || [];
          const xmlAttachments = attachments.filter(
            (a) =>
              (a.filename || '').toLowerCase().endsWith('.xml') ||
              (a.contentType || '').toLowerCase().includes('xml')
          );
          const pdfAttachments = attachments.filter(
            (a) =>
              (a.filename || '').toLowerCase().endsWith('.pdf') ||
              (a.contentType || '').toLowerCase().includes('pdf')
          );

          // 2. Correos con adjuntos XML CFDI 4.0 (Aspel Emitida o Proveedor Nacional MX)
          if (xmlAttachments.length > 0) {
            for (let i = 0; i < xmlAttachments.length; i++) {
              const xmlAtt = xmlAttachments[i];
              const xmlText = xmlAtt.content.toString('utf8');
              const cfdi = parseCfdiXml(xmlText);
              if (!cfdi) continue;

              // Emparejar con PDF del mismo nombre base o primer PDF adjunto
              const xmlBase = (xmlAtt.filename || '').replace(/\.xml$/i, '').toLowerCase();
              const matchedPdf =
                pdfAttachments.find(
                  (p) => (p.filename || '').replace(/\.pdf$/i, '').toLowerCase() === xmlBase
                ) || pdfAttachments[i] || pdfAttachments[0];

              if (isMovidaIssuer(cfdi)) {
                const resEmitida = await processIssuedCfdi({
                  cfdi,
                  xmlBuffer: xmlAtt.content,
                  xmlFilename: xmlAtt.filename || `cfdi-${cfdi.folio || msg.uid}.xml`,
                  pdfBuffer: matchedPdf?.content,
                  pdfFilename: matchedPdf?.filename || undefined,
                  toEmails,
                  agentEmail,
                });
                emitidasResumen.push(resEmitida);
                if (resEmitida.accion !== 'YA_EXISTIA') emitidasProcesadas++;
              } else {
                // Proveedor Nacional MX (CFDI recibido) -> Gasto en Buzón Contable
                const dedupUid = cfdi.uuid ? `uuid:${cfdi.uuid}` : `${uidKey}:${i}`;
                if (
                  store.comprobantes.some(
                    (c) => c.email_uid === dedupUid || (cfdi.uuid && c.uuid_sat === cfdi.uuid)
                  )
                ) {
                  continue;
                }

                const monthStr = cfdi.fecha.slice(0, 7);
                const [urlXml, urlPdf] = await Promise.all([
                  uploadFiscalDocument({
                    folder: 'nacionales',
                    monthStr,
                    fileName: xmlAtt.filename || `${cfdi.uuid || msg.uid}.xml`,
                    content: xmlAtt.content,
                    contentType: 'application/xml',
                  }),
                  matchedPdf
                    ? uploadFiscalDocument({
                        folder: 'nacionales',
                        monthStr,
                        fileName: matchedPdf.filename || `${cfdi.uuid || msg.uid}.pdf`,
                        content: matchedPdf.content,
                        contentType: 'application/pdf',
                      })
                    : Promise.resolve(null),
                ]);

                const seq = String(store.comprobantes.length + 1).padStart(3, '0');
                const folio = `CFDI-${monthStr.replace('-', '')}-${seq}`;
                const item: ComprobanteGastoView = {
                  id: `imap-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
                  folio,
                  tipo: 'EGRESO',
                  monto: cfdi.total,
                  moneda: cfdi.moneda,
                  monto_mxn: cfdi.moneda === 'MXN' ? cfdi.total : undefined,
                  monto_usd: cfdi.moneda === 'USD' ? cfdi.total : undefined,
                  fecha: cfdi.fecha,
                  destinatario: cfdi.emisor.nombre || cfdi.emisor.rfc,
                  pagador: cfdi.receptor.nombre || 'Movida TCI',
                  medio_pago: cfdi.formaPago === '03' ? 'Transferencia SPEI' : cfdi.formaPago === '04' ? 'Tarjeta Crédito' : cfdi.formaPago === '28' ? 'Tarjeta Débito' : 'CFDI MX',
                  banco: 'Proveedor Nacional MX',
                  referencia: cfdi.uuid || `${cfdi.serie || ''}${cfdi.folio || folio}`,
                  nota_whatsapp: `CFDI ${cfdi.version} recibido por correo · RFC ${cfdi.emisor.rfc} · Subtotal $${cfdi.subtotal.toFixed(2)} + IVA $${cfdi.iva.toFixed(2)}`,
                  remitente_chat: fromText,
                  chat_origen: 'Correo IMAP (CFDI Nacional)',
                  resumen_ejecutivo: `Factura Nacional CFDI de ${cfdi.emisor.nombre} (${cfdi.emisor.rfc}): ${cfdi.conceptos.map((c) => c.descripcion).join(', ').slice(0, 140)}`,
                  estado: 'PENDIENTE',
                  confianza: 1.0,
                  proveedor_nombre: cfdi.emisor.nombre,
                  origen_fiscal: 'NACIONAL_CFDI',
                  rfc_emisor: cfdi.emisor.rfc,
                  rfc_receptor: cfdi.receptor.rfc,
                  uuid_sat: cfdi.uuid,
                  subtotal: cfdi.subtotal,
                  iva: cfdi.iva,
                  url_pdf: urlPdf || undefined,
                  url_xml: urlXml || undefined,
                  email_uid: dedupUid,
                  creadoEn: new Date().toISOString(),
                };

                const recSug = detectRecurringPayableCandidate(item, store.comprobantes);
                if (recSug?.sugerir) {
                  item.sugerir_cxp_recurrente = true;
                  item.motivo_recurrencia = recSug.motivo;
                  item.frecuencia_sugerida = recSug.frecuencia;
                  item.dia_sugerido = recSug.diaMes;
                }

                store.comprobantes.unshift(item);
                storeDirty = true;
                gastosNacionalesCreados++;
              }
            }
            continue;
          }

          // 3. Correos sin XML -> Suscripciones Internacionales (OpenAI, Claude, Hosting) o Alertas Mercado Pago
          const looksFinancial =
            KNOWN_SAAS_REGEX.test(fromText + ' ' + subject) ||
            FINANCE_SUBJECT_REGEX.test(subject);

          if (!looksFinancial) continue;
          if (store.comprobantes.some((c) => c.email_uid === uidKey)) continue;

          const extracted = await extractInternationalReceiptWithAI({
            from: fromText,
            subject,
            text: parsed.text || '',
            dateIso: (parsed.date || new Date()).toISOString(),
            attachmentNames: attachments.map((a) => a.filename || 'adjunto'),
          });

          if (!extracted) continue;

          // Fusión automática Mercado Pago (MXN) <-> Recibo SaaS (USD) en ventana de 48h
          if (extracted.esMercadoPago && extracted.moneda === 'MXN') {
            const vendorToken = extracted.proveedor.toLowerCase().split(/\s+/)[0];
            const candidate = store.comprobantes.find((c) => {
              if (c.moneda !== 'USD' || c.estado !== 'PENDIENTE') return false;
              const diffDays = Math.abs(
                new Date(c.fecha).getTime() - new Date(extracted.fecha).getTime()
              ) / (24 * 60 * 60 * 1000);
              return (
                diffDays <= 2 &&
                vendorToken.length >= 3 &&
                (c.destinatario.toLowerCase().includes(vendorToken) ||
                  (c.proveedor_nombre || '').toLowerCase().includes(vendorToken))
              );
            });

            if (candidate && candidate.monto > 0) {
              const realRate = Number((extracted.monto / candidate.monto).toFixed(4));
              candidate.monto_mxn = extracted.monto;
              candidate.tipo_cambio = realRate;
              candidate.medio_pago = 'Tarjeta Mercado Pago';
              candidate.banco = 'Mercado Pago MX';
              candidate.nota_whatsapp = `${candidate.nota_whatsapp ? candidate.nota_whatsapp + ' | ' : ''}Cruzado auto con Mercado Pago: $${extracted.monto.toFixed(2)} MXN (TC real ${realRate})`;
              storeDirty = true;
              mergedMercadoPago++;
              continue;
            }
          }

          const firstPdf = pdfAttachments[0];
          const urlPdf = firstPdf
            ? await uploadFiscalDocument({
                folder: 'internacionales',
                monthStr: extracted.fecha.slice(0, 7),
                fileName: firstPdf.filename || `${extracted.proveedor}-${msg.uid}.pdf`,
                content: firstPdf.content,
                contentType: 'application/pdf',
              })
            : null;

          const seq = String(store.comprobantes.length + 1).padStart(3, '0');
          const folio = `SUB-${extracted.fecha.slice(0, 7).replace('-', '')}-${seq}`;
          const item: ComprobanteGastoView = {
            id: `imap-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            folio,
            tipo: extracted.tipo,
            monto: extracted.monto,
            moneda: extracted.moneda,
            monto_usd: extracted.moneda === 'USD' ? extracted.monto : undefined,
            monto_mxn: extracted.moneda === 'MXN' ? extracted.monto : undefined,
            fecha: extracted.fecha,
            destinatario: extracted.proveedor,
            pagador: 'Movida TCI (Tarjeta Mercado Pago)',
            medio_pago: extracted.medioPago,
            banco: extracted.esMercadoPago ? 'Mercado Pago MX' : 'Suscripción / Proveedor',
            referencia: extracted.referencia,
            nota_whatsapp: `Correo: ${subject.slice(0, 120)}`,
            remitente_chat: fromText,
            chat_origen: 'Correo IMAP (Suscripción / Proveedor)',
            resumen_ejecutivo: extracted.resumen,
            estado: 'PENDIENTE',
            confianza: 0.92,
            proveedor_nombre: extracted.proveedor,
            origen_fiscal: extracted.moneda === 'USD' || KNOWN_SAAS_REGEX.test(extracted.proveedor) ? 'INTERNACIONAL' : 'SIN_COMPROBANTE',
            url_pdf: urlPdf || undefined,
            email_uid: uidKey,
            creadoEn: new Date().toISOString(),
          };

          const recSug = detectRecurringPayableCandidate(item, store.comprobantes);
          if (recSug?.sugerir) {
            item.sugerir_cxp_recurrente = true;
            item.motivo_recurrencia = recSug.motivo;
            item.frecuencia_sugerida = recSug.frecuencia;
            item.dia_sugerido = recSug.diaMes;
          }

          store.comprobantes.unshift(item);
          storeDirty = true;
          gastosInternacionalesCreados++;
        }
      }
    } finally {
      lock.release();
      await client.logout();
    }

    if (storeDirty) {
      await saveGastosStore(store);
    }

    const summary = `Buzón IMAP revisado (${scannedMessages} correos): ${emitidasProcesadas} factura(s) emitida(s) Aspel, ${gastosNacionalesCreados} CFDI nacional(es), ${gastosInternacionalesCreados} suscripción/internacional(es)${mergedMercadoPago > 0 ? `, ${mergedMercadoPago} cruce(s) Mercado Pago` : ''}.`;

    await prisma.agentActivityLog.create({
      data: {
        agent_key: 'contable',
        tipo: 'ok',
        titulo: summary,
        detalle: gmailVerification?.code
          ? `Código de verificación Gmail detectado: ${gmailVerification.code}`
          : undefined,
        ejecutado_por: triggeredBy,
      },
    });

    return {
      success: true,
      scannedMessages,
      emitidasProcesadas,
      gastosNacionalesCreados,
      gastosInternacionalesCreados,
      mergedMercadoPago,
      gmailVerification,
      emitidasResumen,
      message: summary,
    };
  } catch (error: any) {
    console.error('[ImapFinanceSync] Error general:', error);
    return {
      success: false,
      scannedMessages: 0,
      emitidasProcesadas: 0,
      gastosNacionalesCreados: 0,
      gastosInternacionalesCreados: 0,
      mergedMercadoPago: 0,
      emitidasResumen: [],
      message: `Error sincronizando buzón IMAP: ${error?.message || 'desconocido'}`,
      error: error?.message || 'Error IMAP',
    };
  }
}
