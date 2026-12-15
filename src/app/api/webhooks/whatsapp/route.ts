import { NextRequest, NextResponse } from 'next/server';
import {
  analizarComprobanteConVision,
  analizarDocumentoComprobante,
  analizarTextoComprobante,
  getGastosStore,
  registrarComprobantesExtraidos,
} from '@/lib/gastosAgent';
import type { ComprobanteGastoView } from '@/types/gastosAgent';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

const GRAPH_API_VERSION = 'v22.0';
const ERP_CONTABLE_URL = `${process.env.NEXT_PUBLIC_APP_URL || 'https://erp-movida.vercel.app'}/contable`;

async function downloadMetaMedia(mediaId: string, token: string): Promise<{ base64: string; mimeType: string } | null> {
  const mediaRes = await fetch(`https://graph.facebook.com/${GRAPH_API_VERSION}/${mediaId}`, {
    headers: { Authorization: `Bearer ${token}` },
  });

  if (!mediaRes.ok) {
    const errBody = await mediaRes.text();
    console.error('[WHATSAPP WEBHOOK] Error consultando metadata de media:', mediaRes.status, errBody);
    return null;
  }

  const mediaData = await mediaRes.json();
  if (!mediaData?.url) return null;

  const fileRes = await fetch(mediaData.url, {
    headers: { Authorization: `Bearer ${token}` },
  });

  if (!fileRes.ok) {
    console.error('[WHATSAPP WEBHOOK] Error descargando archivo desde Meta:', fileRes.status);
    return null;
  }

  const arrayBuf = await fileRes.arrayBuffer();
  const base64 = Buffer.from(arrayBuf).toString('base64');
  const mimeType = mediaData.mime_type || fileRes.headers.get('content-type') || 'image/jpeg';
  return { base64, mimeType };
}

function normalizeRecipientForMeta(waId: string): string {
  const digits = waId.replace(/[^0-9]/g, '');
  // México: Meta entrega webhooks con prefijo 521 + 10 dígitos, pero la lista de envío usa 52 + 10 dígitos
  if (digits.startsWith('521') && digits.length === 13) {
    return `52${digits.slice(3)}`;
  }
  return digits;
}

async function sendWhatsAppReply(params: {
  phoneNumberId?: string;
  token?: string;
  to?: string;
  body: string;
}): Promise<void> {
  if (!params.phoneNumberId || !params.token || !params.to) return;

  const primaryTo = normalizeRecipientForMeta(params.to);
  const candidates = primaryTo !== params.to ? [primaryTo, params.to] : [primaryTo];

  for (const target of candidates) {
    try {
      const res = await fetch(`https://graph.facebook.com/${GRAPH_API_VERSION}/${params.phoneNumberId}/messages`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${params.token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          messaging_product: 'whatsapp',
          recipient_type: 'individual',
          to: target,
          type: 'text',
          text: { body: params.body },
        }),
      });

      if (res.ok) return;

      const errText = await res.text();
      console.warn('[WHATSAPP WEBHOOK] Intento de respuesta falló para', target, res.status, errText);
    } catch (err) {
      console.warn('[WHATSAPP WEBHOOK] Error enviando respuesta por WhatsApp:', err);
    }
  }
}

function formatConfirmationMessage(registrados: ComprobanteGastoView[]): string {
  const header =
    registrados.length === 1
      ? 'Registrado en Movida ERP (1 comprobante):'
      : `Registrados en Movida ERP (${registrados.length} comprobantes):`;

  const lines = registrados.map((c) => {
    const montoFmt = new Intl.NumberFormat('en-US', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }).format(c.monto);
    const parts = [
      `• *${c.folio}* | ${c.tipo}`,
      `  Monto: *$${montoFmt} ${c.moneda}*`,
      `  Fecha: ${c.fecha}`,
      `  ${c.tipo === 'INGRESO' ? 'Origen' : 'Destinatario'}: ${c.destinatario}`,
      `  Medio: ${c.medio_pago}${c.banco ? ` (${c.banco})` : ''}${c.referencia ? ` · Ref: ${c.referencia}` : ''}`,
    ];
    if (c.nota_whatsapp) parts.push(`  Nota: ${c.nota_whatsapp}`);
    return parts.join('\n');
  });

  return `${header}\n\n${lines.join('\n\n')}\n\nRevísalo y concílialo en:\n${ERP_CONTABLE_URL}`;
}

/**
 * Verificación del Webhook de Meta / WhatsApp Business API
 */
export async function GET(request: NextRequest) {
  const { searchParams } = new URL(request.url);

  const mode = searchParams.get('hub.mode');
  const token = searchParams.get('hub.verify_token');
  const challenge = searchParams.get('hub.challenge');

  let storedVerifyToken: string | undefined;
  try {
    const store = await getGastosStore();
    storedVerifyToken = store.webhookConfig?.verifyToken?.trim();
  } catch {
    // Fallback to env/default if DB unavailable during cold verification
  }

  const validTokens = new Set(
    [storedVerifyToken, process.env.WHATSAPP_VERIFY_TOKEN, 'movida_wh_token_2026'].filter(Boolean)
  );

  if (mode === 'subscribe' && token && validTokens.has(token)) {
    console.log('[WHATSAPP WEBHOOK] Verificación exitosa por Meta.');
    return new NextResponse(challenge || 'OK', {
      status: 200,
      headers: { 'Content-Type': 'text/plain' },
    });
  }

  console.warn('[WHATSAPP WEBHOOK] Intento de verificación no autorizado:', { mode, token });
  return NextResponse.json({ error: 'Token de verificación inválido' }, { status: 403 });
}

/**
 * Recepción de eventos y mensajes entrantes de WhatsApp
 */
export async function POST(request: NextRequest) {
  try {
    const body = await request.json();

    if (!body?.entry || !Array.isArray(body.entry)) {
      return NextResponse.json({ status: 'ignored' }, { status: 200 });
    }

    const store = await getGastosStore();
    if (store.webhookConfig?.activo === false) {
      console.log('[WHATSAPP WEBHOOK] Buzón desactivado en Configuración. Evento ignorado.');
      return NextResponse.json({ status: 'disabled' }, { status: 200 });
    }

    // Prioriza el token guardado en /configuracion y hace fallback a variables de entorno
    const token =
      store.webhookConfig?.accessToken?.trim() ||
      process.env.WHATSAPP_API_TOKEN ||
      process.env.WHATSAPP_ACCESS_TOKEN;

    for (const entry of body.entry) {
      const changes = entry.changes || [];
      for (const change of changes) {
        const val = change.value;
        if (!val || !val.messages || !Array.isArray(val.messages)) continue;

        const phoneNumberId =
          val.metadata?.phone_number_id ||
          store.webhookConfig?.phoneNumberId?.trim() ||
          process.env.WHATSAPP_PHONE_NUMBER_ID;

        const contact = val.contacts?.[0];
        const remitenteNombre = contact?.profile?.name || 'Usuario WhatsApp';
        const remitenteNumero = contact?.wa_id;

        for (const msg of val.messages) {
          const waMessageId: string | undefined = msg.id;

          // Evitar reprocesar si Meta reenvía el mismo mensaje
          if (waMessageId && store.comprobantes.some((c) => c.waMessageId === waMessageId)) {
            console.log('[WHATSAPP WEBHOOK] Mensaje ya procesado previamente, omitiendo:', waMessageId);
            continue;
          }

          // 1. Mensaje de imagen (comprobante o captura)
          if (msg.type === 'image' && msg.image?.id) {
            const caption = msg.image?.caption || '';
            console.log(`[WHATSAPP WEBHOOK] Imagen recibida de ${remitenteNombre} (${remitenteNumero}):`, msg.image.id);

            if (!token) {
              console.warn('[WHATSAPP WEBHOOK] Access Token no configurado (ni en /configuracion ni en Vercel).');
              continue;
            }

            try {
              const media = await downloadMetaMedia(msg.image.id, token);
              if (!media) {
                await sendWhatsAppReply({
                  phoneNumberId,
                  token,
                  to: remitenteNumero,
                  body: 'No pude descargar la imagen desde Meta. Verifica que el Access Token siga vigente en Configuración → Integraciones.',
                });
                continue;
              }

              const extracciones = await analizarComprobanteConVision({
                imageBase64: media.base64,
                mimeType: msg.image.mime_type || media.mimeType,
                notaContexto: caption,
                remitente: `${remitenteNombre} (${remitenteNumero})`,
                chatNombre: 'WhatsApp Cloud API Buzón',
              });

              if (extracciones.length > 0) {
                const registrados = await registrarComprobantesExtraidos({
                  extracciones,
                  imagenUrl: `data:${msg.image.mime_type || media.mimeType};base64,${media.base64}`,
                  remitente: remitenteNombre,
                  chatNombre: 'WhatsApp Buzón Movida',
                  waMessageId,
                });

                if (registrados.length > 0) {
                  await sendWhatsAppReply({
                    phoneNumberId,
                    token,
                    to: remitenteNumero,
                    body: formatConfirmationMessage(registrados),
                  });
                }
              } else {
                await sendWhatsAppReply({
                  phoneNumberId,
                  token,
                  to: remitenteNumero,
                  body: 'Recibí tu imagen pero no detecté un comprobante de pago legible. Si es un gasto o ingreso, reenvíala más clara o escribe el monto y concepto en texto.',
                });
              }
            } catch (mediaErr) {
              console.error('[WHATSAPP WEBHOOK] Error procesando imagen recibida:', mediaErr);
            }
          }

          // 2. Mensaje de documento (PDF o imagen adjunta como archivo)
          else if (msg.type === 'document' && msg.document?.id) {
            const caption = msg.document?.caption || '';
            const filename = msg.document?.filename || 'comprobante.pdf';
            const docMime = msg.document?.mime_type || 'application/pdf';
            console.log(`[WHATSAPP WEBHOOK] Documento recibido (${docMime}) de ${remitenteNombre}:`, filename);

            if (!token) {
              console.warn('[WHATSAPP WEBHOOK] Access Token no configurado para descargar documento.');
              continue;
            }

            if (docMime !== 'application/pdf' && !docMime.startsWith('image/')) {
              await sendWhatsAppReply({
                phoneNumberId,
                token,
                to: remitenteNumero,
                body: `Recibí "${filename}", pero por ahora solo proceso imágenes (JPG/PNG) o recibos en PDF.`,
              });
              continue;
            }

            try {
              const media = await downloadMetaMedia(msg.document.id, token);
              if (!media) continue;

              const extracciones = await analizarDocumentoComprobante({
                fileBase64: media.base64,
                mimeType: docMime,
                filename,
                notaContexto: caption,
                remitente: `${remitenteNombre} (${remitenteNumero})`,
                chatNombre: 'WhatsApp Cloud API Buzón',
              });

              if (extracciones.length > 0) {
                const registrados = await registrarComprobantesExtraidos({
                  extracciones,
                  imagenUrl: docMime.startsWith('image/') ? `data:${docMime};base64,${media.base64}` : undefined,
                  remitente: remitenteNombre,
                  chatNombre: 'WhatsApp Buzón Movida',
                  waMessageId,
                });

                if (registrados.length > 0) {
                  await sendWhatsAppReply({
                    phoneNumberId,
                    token,
                    to: remitenteNumero,
                    body: formatConfirmationMessage(registrados),
                  });
                }
              } else {
                await sendWhatsAppReply({
                  phoneNumberId,
                  token,
                  to: remitenteNumero,
                  body: `Recibí el archivo "${filename}", pero no logré identificar un monto o comprobante financiero. Puedes escribir los datos en texto para registrarlo.`,
                });
              }
            } catch (docErr) {
              console.error('[WHATSAPP WEBHOOK] Error procesando documento recibido:', docErr);
            }
          }

          // 3. Mensaje de texto (reporte manual de gasto/ingreso o consulta de ayuda)
          else if (msg.type === 'text' && msg.text?.body) {
            const textBody = String(msg.text.body).trim();
            const lower = textBody.toLowerCase();

            if (['hola', 'ayuda', 'help', 'menu', 'menú', '?'].includes(lower)) {
              await sendWhatsAppReply({
                phoneNumberId,
                token,
                to: remitenteNumero,
                body:
                  'Hola, soy el Agente de Finanzas de Movida ERP.\n\n' +
                  'Puedes enviarme:\n' +
                  '1. Foto o captura de un comprobante (Zelle, SPEI, banco, factura)\n' +
                  '2. Recibo en PDF\n' +
                  '3. Mensaje de texto con el movimiento (ej: "Pagué $1,500 USD a Joel por Zelle hoy")\n\n' +
                  'Lo clasificaré automáticamente en el buzón contable y te confirmaré el folio aquí mismo.',
              });
              continue;
            }

            try {
              const extracciones = await analizarTextoComprobante({
                texto: textBody,
                remitente: `${remitenteNombre} (${remitenteNumero})`,
                chatNombre: 'WhatsApp Buzón Movida',
              });

              if (extracciones.length > 0) {
                const registrados = await registrarComprobantesExtraidos({
                  extracciones,
                  remitente: remitenteNombre,
                  chatNombre: 'WhatsApp Buzón Movida',
                  waMessageId,
                });

                if (registrados.length > 0) {
                  await sendWhatsAppReply({
                    phoneNumberId,
                    token,
                    to: remitenteNumero,
                    body: formatConfirmationMessage(registrados),
                  });
                }
              }
            } catch (textErr) {
              console.error('[WHATSAPP WEBHOOK] Error procesando texto recibido:', textErr);
            }
          }
        }
      }
    }

    return NextResponse.json({ status: 'success' }, { status: 200 });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Unknown error';
    console.error('[WHATSAPP WEBHOOK] Error en webhook handler:', error);
    return NextResponse.json({ status: 'error_handled', error: message }, { status: 200 });
  }
}
