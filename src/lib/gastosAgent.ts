import { prisma } from '@/lib/prisma';
import { getOpenAIClient } from '@/lib/openaiClient';
import {
  ComprobanteGastoView,
  ExtraccionComprobante,
  GastosBuzonStore,
} from '@/types/gastosAgent';
import {
  detectRecurringPayableCandidate,
  type DuracionRecurrenciaCxp,
  type FrecuenciaRecurrenciaCxp,
} from '@/lib/fiscal/recurringPayablesUtils';
import { createNextCyclePayableFromTemplate } from '@/lib/fiscal/recurringPayables';
import { mapFormaPagoTextToSat } from '@/lib/fiscal/satCatalogos';

const INTEGRACION_PROVEEDOR = 'GASTOS_WHATSAPP_BUZON';

/**
 * Normaliza horas extraídas de comprobantes de WhatsApp/Correo (ej. "12:08:20", "12:08 p.m.",
 * "4:39 p.m.", "09:15 a.m.", "16:39") a formato 24h "HH:MM" requerido por SAT REP 2.0.
 */
function normalizeHoraTo24h(rawHora?: string | null): string {
  const txt = (rawHora || '').trim().toLowerCase();
  if (txt) {
    const ampmMatch = txt.match(/(\d{1,2}):(\d{2})(?::\d{2})?\s*(a\.?\s*m\.?|p\.?\s*m\.?)/i);
    if (ampmMatch) {
      let hh = parseInt(ampmMatch[1], 10);
      const mm = parseInt(ampmMatch[2], 10);
      const isPm = ampmMatch[3].replace(/\s|\./g, '').toLowerCase() === 'pm';
      if (Number.isFinite(hh) && Number.isFinite(mm) && hh >= 1 && hh <= 12 && mm >= 0 && mm <= 59) {
        if (isPm && hh < 12) hh += 12;
        if (!isPm && hh === 12) hh = 0;
        return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
      }
    }
    const h24Match = txt.match(/(\d{1,2}):(\d{2})(?::\d{2})?/);
    if (h24Match) {
      const hh = parseInt(h24Match[1], 10);
      const mm = parseInt(h24Match[2], 10);
      if (Number.isFinite(hh) && Number.isFinite(mm) && hh >= 0 && hh <= 23 && mm >= 0 && mm <= 59) {
        return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
      }
    }
  }
  return new Intl.DateTimeFormat('en-GB', {
    timeZone: 'America/Mexico_City',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(new Date());
}

// Comprobantes semilla del chat real de WhatsApp "Gastos & Fi Movida"
const SEED_COMPROBANTES: ComprobanteGastoView[] = [
  {
    id: 'gst-202610-zel1500',
    folio: 'GST-202610-001',
    tipo: 'EGRESO',
    monto: 1500.0,
    moneda: 'USD',
    monto_usd: 1500.0,
    fecha: '2026-10-30',
    hora: '12:35 p.m.',
    destinatario: 'Jonathan Palacios',
    titular_enrolado: 'JONATHAN PALACIOS PINANGO',
    pagador: 'Ricardo Zerpa',
    medio_pago: 'Zelle',
    banco: 'Wells Fargo',
    referencia: 'WFCT22TF7DS8',
    nota_whatsapp: 'Pago Joel..',
    remitente_chat: 'Ricardo Zerpa Cdmx',
    chat_origen: 'Gastos & Fi Movida',
    resumen_ejecutivo: 'Transferencia Zelle de $1,500.00 USD enviada a Jonathan Palacios Pinango. Ref: WFCT22TF7DS8. Nota: Pago Joel..',
    estado: 'PENDIENTE',
    confianza: 0.98,
    proveedor_nombre: 'Jonathan Palacios / Joel',
    proyecto_nombre: 'Movida Interno / Desarrollo',
    creadoEn: '2026-10-30T12:35:00.000Z',
  },
  {
    id: 'gst-202610-zel2000',
    folio: 'GST-202610-002',
    tipo: 'EGRESO',
    monto: 2000.0,
    moneda: 'USD',
    monto_usd: 2000.0,
    fecha: '2026-10-30',
    hora: '12:35 p.m.',
    destinatario: 'Delbert Cedeno',
    titular_enrolado: 'DELBERT CEDENO ROMERO',
    pagador: 'Ricardo Zerpa Cdmx',
    medio_pago: 'Zelle',
    banco: 'Zelle',
    referencia: 'ZEL-DELBERT-2000',
    nota_whatsapp: 'Pago a Dep...',
    remitente_chat: 'Ricardo Zerpa Cdmx',
    chat_origen: 'Gastos & Fi Movida',
    resumen_ejecutivo: 'Transferencia Zelle de $2,000.00 USD enviada a Delbert Cedeno Romero por Ricardo Zerpa. Nota: Pago a Deproinf.',
    estado: 'PENDIENTE',
    confianza: 0.96,
    proveedor_nombre: 'Delbert Cedeño',
    proyecto_nombre: 'Deproinf Movida Project',
    creadoEn: '2026-10-30T12:35:00.000Z',
  },
];

/**
 * Obtiene el almacén de comprobantes y configuración del buzón
 */
export async function getGastosStore(): Promise<GastosBuzonStore> {
  const row = await prisma.integracion.findUnique({
    where: { proveedor: INTEGRACION_PROVEEDOR },
  });

  if (!row?.config || typeof row.config !== 'object' || Array.isArray(row.config)) {
    // Inicializar con comprobantes semilla si no existe
    const initialStore: GastosBuzonStore = {
      comprobantes: SEED_COMPROBANTES,
      webhookConfig: {
        verifyToken: 'movida_wh_token_2026',
        numeroTecnico: '+52 33 2164 8232',
        phoneNumberId: '1569795459548952',
        wabaId: '2100935273942617',
        activo: true,
      },
    };

    try {
      await prisma.integracion.upsert({
        where: { proveedor: INTEGRACION_PROVEEDOR },
        create: {
          proveedor: INTEGRACION_PROVEEDOR,
          config: initialStore as any,
          activa: true,
        },
        update: {},
      });
    } catch {
      // Si ocurre colisión en concurrencia
    }

    return initialStore;
  }

  const store = row.config as unknown as GastosBuzonStore;
  if (!store.comprobantes || !Array.isArray(store.comprobantes)) {
    store.comprobantes = SEED_COMPROBANTES;
  }
  if (!store.webhookConfig) {
    store.webhookConfig = {
      verifyToken: 'movida_wh_token_2026',
      numeroTecnico: '+52 33 2164 8232',
      phoneNumberId: '1569795459548952',
      wabaId: '2100935273942617',
      activo: true,
    };
  } else {
    if (!store.webhookConfig.numeroTecnico) store.webhookConfig.numeroTecnico = '+52 33 2164 8232';
    if (!store.webhookConfig.phoneNumberId) store.webhookConfig.phoneNumberId = '1569795459548952';
    if (!store.webhookConfig.wabaId) store.webhookConfig.wabaId = '2100935273942617';
  }
  return store;
}

/**
 * Persiste el almacén completo
 */
export async function saveGastosStore(store: GastosBuzonStore): Promise<void> {
  await prisma.integracion.upsert({
    where: { proveedor: INTEGRACION_PROVEEDOR },
    create: {
      proveedor: INTEGRACION_PROVEEDOR,
      config: store as any,
      activa: true,
    },
    update: {
      config: store as any,
      activa: true,
    },
  });
}

function getTodayMexicoDate(): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Mexico_City',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date());
  const y = parts.find(p => p.type === 'year')?.value;
  const m = parts.find(p => p.type === 'month')?.value;
  const d = parts.find(p => p.type === 'day')?.value;
  return y && m && d ? `${y}-${m}-${d}` : new Date().toISOString().split('T')[0];
}

/**
 * Prompt de visión multimodal para extraer datos de comprobantes financieros
 */
function buildSystemPromptVision(): string {
  const today = getTodayMexicoDate();
  return `Eres el Agente Experto de Finanzas, Gastos y Conciliación Bancaria de Movida TCI (A20).
Tu tarea es examinar imágenes o documentos PDF de comprobantes bancarios, capturas de pantalla de chats de WhatsApp (como transferencias Zelle, SPEI, BBVA, Wells Fargo, Bank of America, Binance/USDT, cheques o depósitos), o fotos de facturas y notas de gasto.
La fecha de hoy (Ciudad de México) es ${today}.

INSTRUCCIONES CLAVE:
1. Si en la imagen se observa un chat de WhatsApp con uno o más comprobantes de pago consecutivos (por ejemplo, Zelle de $1,500 y Zelle de $2,000 en la misma conversación), extrae un elemento individual para CADA comprobante detectado.
2. Si el archivo NO contiene ningún movimiento financiero o comprobante reconocible, responde {"comprobantes": []}.
3. Extrae con precisión milimétrica los siguientes campos:
   - "tipo": "EGRESO" si es dinero enviado/gastado, o "INGRESO" si es cobro/pago recibido.
   - "monto": número limpio flotante (ej: 1500, 2000.50).
   - "moneda": "USD", "MXN", "EUR", "USDT", etc. (si dice pesos o es SPEI/BBVA/Banorte/Santander MX sin indicar USD, usa "MXN"; si es Zelle/Wells Fargo/BofA, usa "USD").
   - "fecha": formato YYYY-MM-DD. Si dice "hoy" o no tiene año explícito, usa la fecha de hoy (${today}) o el año actual.
   - "hora": hora legible (ej. "12:35 p.m.").
   - "destinatario": a quién se le pagó (ej. "Jonathan Palacios").
   - "titular_enrolado": nombre formal o enrolamiento (ej. "JONATHAN PALACIOS PINANGO").
   - "pagador_o_remitente": quien ejecutó o mandó el pago (ej. "Ricardo Zerpa", "Movida TCI").
   - "medio_pago": "Zelle", "SPEI", "Transferencia ACH", "Tarjeta", "Binance Pay", "Efectivo", etc.
   - "banco": banco emisor o plataforma (Wells Fargo, BofA, Banorte, BBVA, Santander, etc.).
   - "referencia": folio de confirmación (ej. "WFCT22TF7DS8"). Si no se ve claramente, genera una referencia representativa con el medio y fecha.
   - "nota_whatsapp": texto o mensaje que acompaña la captura en el chat (ej. "Pago Joel..", "Pago a Dep...").
   - "resumen_ejecutivo": una frase ejecutiva en español sintetizando el movimiento.
   - "proveedor_sugerido": nombre sugerido para vincular en el catálogo de proveedores.
   - "proyecto_sugerido": deduce el proyecto por la nota y el destinatario (ej. "Deproinf", "LexLatin", "Movida Interno").
   - "categoria_sugerida": ej. "Desarrollo y Programación", "Infraestructura Cloud", "Operativo", "Nómina".
   - "confianza": de 0.0 a 1.0 según la claridad visual del comprobante.

DEBES RESPONDER EXCLUSIVAMENTE UN OBJETO JSON VÁLIDO CON ESTA ESTRUCTURA:
{
  "comprobantes": [
    {
      "tipo": "EGRESO",
      "monto": 1500,
      "moneda": "USD",
      "fecha": "${today}",
      "hora": "12:35 p.m.",
      "destinatario": "Jonathan Palacios",
      "titular_enrolado": "JONATHAN PALACIOS PINANGO",
      "pagador_o_remitente": "Ricardo Zerpa",
      "medio_pago": "Zelle",
      "banco": "Wells Fargo",
      "referencia": "WFCT22TF7DS8",
      "nota_whatsapp": "Pago Joel..",
      "resumen_ejecutivo": "Transferencia Zelle de $1,500 USD a Jonathan Palacios. Ref: WFCT22TF7DS8",
      "proveedor_sugerido": "Jonathan Palacios",
      "proyecto_sugerido": "Movida Interno",
      "categoria_sugerida": "Desarrollo",
      "confianza": 0.95
    }
  ]
}`;
}

/**
 * Analiza una imagen en base64 con OpenAI GPT-4o-mini Vision
 */
export async function analizarComprobanteConVision(params: {
  imageBase64: string;
  mimeType?: string;
  notaContexto?: string;
  remitente?: string;
  chatNombre?: string;
}): Promise<ExtraccionComprobante[]> {
  const { client } = await getOpenAIClient();

  const mime = params.mimeType || 'image/jpeg';
  const dataUrl = params.imageBase64.startsWith('data:')
    ? params.imageBase64
    : `data:${mime};base64,${params.imageBase64}`;

  let userPrompt = 'Por favor analiza este comprobante o captura de WhatsApp y extrae los datos estructurados en JSON.';
  if (params.notaContexto || params.remitente || params.chatNombre) {
    userPrompt += `\nContexto adicional del mensaje:\n`;
    if (params.chatNombre) userPrompt += `- Chat de origen: ${params.chatNombre}\n`;
    if (params.remitente) userPrompt += `- Remitente del mensaje: ${params.remitente}\n`;
    if (params.notaContexto) userPrompt += `- Texto/nota del mensaje: "${params.notaContexto}"\n`;
  }

  const response = await client.chat.completions.create({
    model: 'gpt-4o-mini',
    response_format: { type: 'json_object' },
    temperature: 0.1,
    messages: [
      { role: 'system', content: buildSystemPromptVision() },
      {
        role: 'user',
        content: [
          { type: 'text', text: userPrompt },
          {
            type: 'image_url',
            image_url: {
              url: dataUrl,
              detail: 'high',
            },
          },
        ],
      },
    ],
  });

  const rawJson = response.choices[0]?.message?.content || '{}';
  try {
    const parsed = JSON.parse(rawJson);
    const items: ExtraccionComprobante[] = parsed.comprobantes || (parsed.tipo ? [parsed] : []);
    return items.filter(i => Number(i.monto) > 0);
  } catch (err) {
    console.error('Error parseando JSON de Vision:', err, rawJson);
    throw new Error('No se pudo estructurar el comprobante desde la respuesta visual.');
  }
}

/**
 * Analiza un documento PDF (comprobante/factura) en base64 con GPT-4o-mini
 */
export async function analizarDocumentoComprobante(params: {
  fileBase64: string;
  mimeType: string;
  filename?: string;
  notaContexto?: string;
  remitente?: string;
  chatNombre?: string;
}): Promise<ExtraccionComprobante[]> {
  if (params.mimeType.startsWith('image/')) {
    return analizarComprobanteConVision({
      imageBase64: params.fileBase64,
      mimeType: params.mimeType,
      notaContexto: params.notaContexto,
      remitente: params.remitente,
      chatNombre: params.chatNombre,
    });
  }

  const { client } = await getOpenAIClient();
  const dataUrl = params.fileBase64.startsWith('data:')
    ? params.fileBase64
    : `data:${params.mimeType};base64,${params.fileBase64}`;

  let userPrompt = 'Analiza este documento PDF (comprobante de transferencia, recibo o factura) y extrae los movimientos financieros en JSON.';
  if (params.notaContexto || params.remitente || params.filename) {
    userPrompt += `\nContexto adicional:\n`;
    if (params.filename) userPrompt += `- Archivo: ${params.filename}\n`;
    if (params.remitente) userPrompt += `- Remitente: ${params.remitente}\n`;
    if (params.notaContexto) userPrompt += `- Nota: "${params.notaContexto}"\n`;
  }

  const response = await client.chat.completions.create({
    model: 'gpt-4o-mini',
    response_format: { type: 'json_object' },
    temperature: 0.1,
    messages: [
      { role: 'system', content: buildSystemPromptVision() },
      {
        role: 'user',
        content: [
          { type: 'text', text: userPrompt },
          {
            type: 'file',
            file: {
              filename: params.filename || 'comprobante.pdf',
              file_data: dataUrl,
            },
          } as unknown as { type: 'text'; text: string },
        ],
      },
    ],
  });

  const rawJson = response.choices[0]?.message?.content || '{}';
  try {
    const parsed = JSON.parse(rawJson);
    const items: ExtraccionComprobante[] = parsed.comprobantes || (parsed.tipo ? [parsed] : []);
    return items.filter(i => Number(i.monto) > 0);
  } catch (err) {
    console.error('Error parseando JSON de PDF:', err, rawJson);
    throw new Error('No se pudo estructurar el comprobante desde el PDF.');
  }
}

/**
 * Analiza un mensaje de texto de WhatsApp para detectar reportes de gastos o ingresos
 */
export async function analizarTextoComprobante(params: {
  texto: string;
  remitente?: string;
  chatNombre?: string;
}): Promise<ExtraccionComprobante[]> {
  const clean = params.texto.trim();
  if (clean.length < 4 || !/\d/.test(clean)) {
    return [];
  }

  const { client } = await getOpenAIClient();
  const today = getTodayMexicoDate();

  const response = await client.chat.completions.create({
    model: 'gpt-4o-mini',
    response_format: { type: 'json_object' },
    temperature: 0.1,
    messages: [
      {
        role: 'system',
        content: `${buildSystemPromptVision()}

REGLA ADICIONAL PARA MENSAJES DE TEXTO:
- Solo devuelve elementos en "comprobantes" si el mensaje reporta claramente un pago, gasto, transferencia, depósito o ingreso con un monto numérico concreto.
- Si es un saludo, duda, comentario suelto o no tiene un monto financiero real, responde {"comprobantes": []}.
- Si no especifica fecha, usa "${today}".
- Guarda el mensaje original en "nota_whatsapp".`,
      },
      {
        role: 'user',
        content: `Remitente: ${params.remitente || 'Usuario WhatsApp'}\nChat: ${params.chatNombre || 'WhatsApp Buzón Movida'}\nMensaje: "${clean}"`,
      },
    ],
  });

  const rawJson = response.choices[0]?.message?.content || '{}';
  try {
    const parsed = JSON.parse(rawJson);
    const items: ExtraccionComprobante[] = parsed.comprobantes || [];
    return items.filter(i => Number(i.monto) > 0);
  } catch (err) {
    console.error('Error parseando JSON de texto WhatsApp:', err, rawJson);
    return [];
  }
}

/**
 * Registra uno o varios comprobantes procesados en el almacén
 */
export async function registrarComprobantesExtraidos(params: {
  extracciones: ExtraccionComprobante[];
  imagenUrl?: string;
  chatNombre?: string;
  remitente?: string;
  waMessageId?: string;
}): Promise<ComprobanteGastoView[]> {
  // Asegurar que la fila exista antes de bloquearla en transacción
  await getGastosStore();

  return await prisma.$transaction(async (tx) => {
    // Bloqueo a nivel de fila (FOR UPDATE) para evitar pérdidas si llegan múltiples fotos simultáneas por WhatsApp
    const rows = await tx.$queryRaw<Array<{ id: string; config: unknown }>>`
      SELECT id, config FROM "Integracion" WHERE proveedor = ${INTEGRACION_PROVEEDOR} FOR UPDATE
    `;

    const rawConfig = rows[0]?.config;
    const store: GastosBuzonStore =
      rawConfig && typeof rawConfig === 'object' && !Array.isArray(rawConfig)
        ? (rawConfig as unknown as GastosBuzonStore)
        : { comprobantes: [] };

    if (!Array.isArray(store.comprobantes)) {
      store.comprobantes = [];
    }

    // Idempotencia: evitar duplicados si Meta reintenta el mismo webhook
    if (params.waMessageId && store.comprobantes.some((c) => c.waMessageId === params.waMessageId)) {
      return [];
    }

    const anioMes = getTodayMexicoDate().slice(0, 7).replace('-', '');
    const nuevos: ComprobanteGastoView[] = [];

    for (let i = 0; i < params.extracciones.length; i++) {
      const ext = params.extracciones[i];
      const indexSeq = store.comprobantes.length + i + 1;
      const seqStr = String(indexSeq).padStart(3, '0');
      const folio = `GST-${anioMes}-${seqStr}`;
      const id = `gst-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`;

      const item: ComprobanteGastoView = {
        id,
        folio,
        tipo: ext.tipo || 'EGRESO',
        monto: Number(ext.monto) || 0,
        moneda: ext.moneda || 'USD',
        monto_usd: ext.moneda === 'USD' ? Number(ext.monto) : undefined,
        fecha: ext.fecha || getTodayMexicoDate(),
        hora: ext.hora || undefined,
        destinatario: ext.destinatario || 'Desconocido',
        titular_enrolado: ext.titular_enrolado,
        pagador: ext.pagador_o_remitente || params.remitente || 'Movida TCI',
        medio_pago: ext.medio_pago || 'Transferencia',
        banco: ext.banco,
        referencia: ext.referencia || `${ext.medio_pago || 'PAGO'}-${folio}`,
        nota_whatsapp: ext.nota_whatsapp,
        remitente_chat: params.remitente,
        chat_origen: params.chatNombre || 'WhatsApp Buzón',
        imagen_url: params.imagenUrl,
        resumen_ejecutivo:
          ext.resumen_ejecutivo ||
          `${ext.tipo === 'EGRESO' ? 'Pago' : 'Cobro'} de $${ext.monto} ${ext.moneda} a ${ext.destinatario}`,
        estado: 'PENDIENTE',
        confianza: ext.confianza || 0.9,
        waMessageId: params.waMessageId,
        proveedor_nombre: ext.proveedor_sugerido,
        proyecto_nombre: ext.proyecto_sugerido,
        creadoEn: new Date().toISOString(),
      };

      const recSuggestion = detectRecurringPayableCandidate(item, store.comprobantes);
      if (recSuggestion?.sugerir) {
        item.sugerir_cxp_recurrente = true;
        item.motivo_recurrencia = recSuggestion.motivo;
        item.frecuencia_sugerida = recSuggestion.frecuencia;
        item.dia_sugerido = recSuggestion.diaMes;
      }

      nuevos.push(item);
    }

    // Insertar al inicio de la lista de forma atómica bajo lock
    store.comprobantes = [...nuevos, ...store.comprobantes];
    await tx.integracion.update({
      where: { proveedor: INTEGRACION_PROVEEDOR },
      data: {
        config: store as any,
        activa: true,
      },
    });

    return nuevos;
  }, { timeout: 15000 });
}

/**
 * Concilia un comprobante contra una CuentaPorPagar existente o crea un MovimientoFinanciero en Prisma
 */
export async function conciliarComprobante(params: {
  comprobanteId: string;
  cuentaPorPagarId?: string;
  facturaId?: string;
  tipo?: 'EGRESO' | 'INGRESO';
  crearMovimientoFinanciero?: boolean;
  categoria?: string;
  usuario?: string;
  proyectoId?: string;
  fechaReportada?: string;
  tipoCambio?: number;
  comisionPasarela?: number;
  comisionModo?: 'DESCONTAR' | 'SUMAR';
  fuentePago?: string;
  crearCxpNueva?: {
    proveedorNombre: string;
    proveedorId?: string;
    empresaProveedor?: string;
    aliasPago?: string;
    esConsultor?: boolean;
    esMontoVariable?: boolean;
    esAbonoParcial?: boolean;
    montoTotalCxpUsd?: number | null;
    montoTotalCxpMxn?: number | null;
    horasTrabajadas?: number | null;
    tarifaHora?: number | null;
    periodoMes?: string | null;
    descripcion?: string;
    categoria?: string;
    esRecurrente: boolean;
    frecuencia?: FrecuenciaRecurrenciaCxp;
    diaMes?: number;
    duracion?: DuracionRecurrenciaCxp;
    fechaFin?: string | null;
    generarProximoCicloAhora?: boolean;
  };
  activarRecurrenciaEnCxp?: {
    frecuencia: FrecuenciaRecurrenciaCxp;
    diaMes: number;
    duracion: DuracionRecurrenciaCxp;
    fechaFin?: string | null;
    esMontoVariable?: boolean;
    generarProximoCicloAhora?: boolean;
  };
}): Promise<{
  success: boolean;
  message: string;
  comprobante: ComprobanteGastoView;
  requiereComplemento?: boolean;
  facturaId?: string;
  facturaFolio?: string;
}> {
  const store = await getGastosStore();
  const index = store.comprobantes.findIndex(c => c.id === params.comprobanteId);
  if (index === -1) {
    throw new Error('Comprobante no encontrado en el buzón.');
  }

  const comp = store.comprobantes[index];
  // Permitir corregir INGRESO / EGRESO manualmente antes de conciliar
  if (params.tipo === 'INGRESO' || params.tipo === 'EGRESO') {
    comp.tipo = params.tipo;
  } else if (params.facturaId) {
    comp.tipo = 'INGRESO';
  }

  const fechaStr = params.fechaReportada?.trim() || comp.fecha || getTodayMexicoDate();
  const horaPagoNorm = normalizeHoraTo24h(comp.hora);
  const fechaDate = new Date(`${fechaStr}T${horaPagoNorm}:00-06:00`);
  const isForeignCurrency = (comp.moneda || 'MXN').toUpperCase() !== 'MXN';
  const parsedRate = Number(params.tipoCambio);

  let facturaTarget: Awaited<
    ReturnType<
      typeof prisma.factura.findUnique<{
        where: { id: string };
        include: { cliente: true; pagos_parciales: { orderBy: { createdAt: 'asc' } } };
      }>
    >
  > = null;
  if (params.facturaId) {
    facturaTarget = await prisma.factura.findUnique({
      where: { id: params.facturaId },
      include: { cliente: true, pagos_parciales: { orderBy: { createdAt: 'asc' } } },
    });
    if (!facturaTarget) throw new Error('La factura (Cuenta por Cobrar) seleccionada no existe.');
  }

  let cxpTarget: Awaited<ReturnType<typeof prisma.cuentaPorPagar.findUnique<{ where: { id: string }; include: { proveedor: true } }>>> = null;
  if (!facturaTarget && params.cuentaPorPagarId) {
    cxpTarget = await prisma.cuentaPorPagar.findUnique({
      where: { id: params.cuentaPorPagarId },
      include: { proveedor: true },
    });
    if (!cxpTarget) throw new Error('La cuenta por pagar seleccionada no existe.');
  }

  const targetCxpIsUsd = Boolean(
    cxpTarget && (cxpTarget.moneda || 'MXN').toUpperCase() === 'USD' && Number(cxpTarget.monto_usd || 0) > 0
  );
  const requiresFxRate = isForeignCurrency || Boolean(facturaTarget?.es_usa) || targetCxpIsUsd;
  const rate = requiresFxRate ? parsedRate : 1;

  if (requiresFxRate && (!Number.isFinite(rate) || rate <= 0)) {
    throw new Error(
      `Indica un tipo de cambio válido (MXN por ${isForeignCurrency ? comp.moneda : 'USD'}) antes de conciliar.`
    );
  }

  // Calcular monto en MXN (para libro contable global en pesos) y referencia USD
  let montoMxn = comp.monto;
  let montoUsdRef: number | null = null;
  if (isForeignCurrency) {
    montoMxn = Number((comp.monto * rate).toFixed(2));
    montoUsdRef = comp.monto;
  } else if (facturaTarget?.es_usa || targetCxpIsUsd) {
    // Pago llegó en MXN para una factura USA o CXP en USD: MXN es comp.monto, USD ref = comp.monto / rate
    montoMxn = comp.monto;
    montoUsdRef = Number((comp.monto / rate).toFixed(2));
  }

  const fxTag =
    montoUsdRef !== null
      ? ` [Ref: $${montoUsdRef.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${isForeignCurrency ? comp.moneda : 'USD'} @ TC ${rate}]`
      : '';

  let cuentaPorPagarIdFinal: string | undefined = params.cuentaPorPagarId;
  let cuentaPorPagarFolio: string | undefined;
  let cxpRecurrenteCreada = false;
  let cxpCustomMessage: string | undefined;
  let nextCycleFolio: string | undefined;
  let nextCycleDueIso: string | undefined;
  let facturaFolio: string | undefined;
  let requiereComplemento = false;
  let repParcialidadLabel: string | undefined;
  let proveedorId: string | undefined;
  let proveedorNombre: string | undefined;
  let movimientoId: string | undefined;
  const esFiscal = comp.origen_fiscal === 'NACIONAL_CFDI';

  // 1. Conciliar contra Factura / Cuenta por Cobrar (CXC — USA USD, CFDI con sello, MX sin sello o Prefactura)
  if (facturaTarget) {
    const factura = facturaTarget;
    facturaFolio = factura.folio;
    proveedorNombre = factura.cliente?.empresa || factura.cliente?.nombre;

    const fuentePago = params.fuentePago?.trim() || comp.medio_pago || 'Transferencia';
    const comisionRaw = Number(params.comisionPasarela || 0);
    const comisionVal = Number.isFinite(comisionRaw) && comisionRaw > 0 ? Number(comisionRaw.toFixed(2)) : 0;

    // Monto del comprobante en la moneda de la factura
    const montoComprobanteFac = factura.es_usa
      ? (isForeignCurrency ? comp.monto : montoUsdRef ?? comp.monto)
      : montoMxn;
    const saldoPendienteFac = Math.max(0, Number((factura.monto_total - (factura.monto_pagado || 0)).toFixed(2)));

    // Modo comisión:
    // - 'DESCONTAR': el comprobante trae el BRUTO pagado por el cliente (ej. $12,000) -> Factura $12,000, Comisión -$623.84, Neto caja $11,376.16
    // - 'SUMAR': el comprobante trae el NETO depositado por la pasarela (ej. $11,376.16) -> Factura $12,000, Comisión -$623.84, Neto caja $11,376.16
    const comisionModo: 'DESCONTAR' | 'SUMAR' =
      params.comisionModo === 'DESCONTAR' || params.comisionModo === 'SUMAR'
        ? params.comisionModo
        : montoComprobanteFac >= saldoPendienteFac - 0.5
          ? 'DESCONTAR'
          : 'SUMAR';

    if (comisionModo === 'DESCONTAR' && comisionVal > montoComprobanteFac) {
      throw new Error('La comisión retenida no puede ser mayor al monto del comprobante.');
    }

    const montoAplicadoFactura =
      comisionModo === 'DESCONTAR'
        ? Number(montoComprobanteFac.toFixed(2))
        : Number((montoComprobanteFac + comisionVal).toFixed(2));
    const montoNetoFactura =
      comisionModo === 'DESCONTAR'
        ? Math.max(0, Number((montoComprobanteFac - comisionVal).toFixed(2)))
        : Number(montoComprobanteFac.toFixed(2));

    const comisionMxn = factura.es_usa ? Number((comisionVal * rate).toFixed(2)) : comisionVal;
    const montoBrutoMxn =
      comisionModo === 'DESCONTAR'
        ? Number(montoMxn.toFixed(2))
        : Number((montoMxn + comisionMxn).toFixed(2));
    const montoNetoMxn = Math.max(0, Number((montoBrutoMxn - comisionMxn).toFixed(2)));

    const nuevoMontoPagado = Number(((factura.monto_pagado || 0) + montoAplicadoFactura).toFixed(2));
    const nuevoEstatus = nuevoMontoPagado >= factura.monto_total - 0.5 ? 'PAGADA' : 'PAGADA_PARCIALMENTE';

    // Precarga exacta SAT REP 2.0 (Parcialidad #, Saldo Anterior, Saldo Insoluto, Hora 24h, Forma SAT, Núm. Operación limpio)
    const numParcialidad = (factura.pagos_parciales?.length || 0) + 1;
    const saldoAnterior = Math.max(0, Number((factura.monto_total - (factura.monto_pagado || 0)).toFixed(2)));
    const saldoInsoluto = Math.max(0, Number((saldoAnterior - montoAplicadoFactura).toFixed(2)));
    const formaPagoSat = mapFormaPagoTextToSat(fuentePago);
    const referenciaOperacionLimpia = (comp.referencia || '').trim() || comp.folio;
    requiereComplemento = factura.metodo_pago === 'PPD' && Boolean(factura.uuid_sat);
    if (requiereComplemento) {
      repParcialidadLabel = `Parcialidad #${numParcialidad} · ${horaPagoNorm} hrs · Ref ${referenciaOperacionLimpia}`;
    }

    const pagoParcial = await prisma.pagoParcial.create({
      data: {
        factura_id: factura.id,
        monto: montoAplicadoFactura,
        monto_neto: montoNetoFactura,
        comision: comisionVal,
        fuente_pago: fuentePago,
        fecha: fechaDate,
        hora_pago: horaPagoNorm,
        forma_pago_sat: formaPagoSat,
        num_parcialidad: numParcialidad,
        saldo_anterior: saldoAnterior,
        saldo_insoluto: saldoInsoluto,
        metodo_pago: fuentePago,
        referencia: referenciaOperacionLimpia,
        requiere_complemento: factura.metodo_pago === 'PPD',
      },
    });

    await prisma.factura.update({
      where: { id: factura.id },
      data: {
        monto_pagado: nuevoMontoPagado,
        estatus: nuevoEstatus,
        ...(factura.es_usa ? { monto_mxn_estimado: montoBrutoMxn } : {}),
      },
    });

    if (params.crearMovimientoFinanciero !== false) {
      const mov = await prisma.movimientoFinanciero.create({
        data: {
          fecha: fechaDate,
          descripcion:
            comisionMxn > 0
              ? `[Cobro ${comp.folio}] ${factura.cliente?.empresa || factura.cliente?.nombre} · Factura ${facturaFolio} (${fuentePago} · Neto $${montoNetoMxn.toFixed(2)} + Com. $${comisionMxn.toFixed(2)})${fxTag}`
              : `[Cobro ${comp.folio}] ${factura.cliente?.empresa || factura.cliente?.nombre} · Factura ${facturaFolio} (${fuentePago})${fxTag}`,
          monto: montoBrutoMxn,
          monto_usd:
            montoUsdRef !== null
              ? Number(
                  (comisionModo === 'SUMAR' && factura.es_usa ? montoUsdRef + comisionVal : montoUsdRef).toFixed(2)
                )
              : null,
          tipo_flujo: 'OPERATIVO',
          sentido: 'INGRESO',
          origen: `${fuentePago}${comp.banco ? ` - ${comp.banco}` : ''}`,
          categoria_ingreso:
            params.categoria && params.categoria !== 'Honorarios y Desarrollo'
              ? params.categoria
              : factura.categoria || 'Ventas y Servicios',
          linea_producto_id: factura.linea_producto_id || null,
          proyecto_id: params.proyectoId || factura.proyecto_id || null,
          servicio_cliente_id: factura.servicio_cliente_id || null,
          es_fiscal: factura.requiere_cfdi || Boolean(factura.uuid_sat),
        },
      });
      movimientoId = mov.id;

      // Registrar egreso separado de comisión de pasarela (ej. PayPal) para que el neto en caja sea exacto
      if (comisionMxn > 0) {
        await prisma.movimientoFinanciero.create({
          data: {
            fecha: fechaDate,
            descripcion: `[Comisión ${fuentePago}] Retención de pasarela s/ Factura ${facturaFolio} (${factura.cliente?.empresa || factura.cliente?.nombre})`,
            monto: comisionMxn,
            monto_usd: factura.es_usa ? comisionVal : null,
            tipo_flujo: 'OPERATIVO',
            sentido: 'EGRESO',
            origen: fuentePago,
            categoria_egreso: 'Comisiones Bancarias y Pasarelas',
            linea_producto_id: factura.linea_producto_id || null,
            proyecto_id: params.proyectoId || factura.proyecto_id || null,
            servicio_cliente_id: factura.servicio_cliente_id || null,
            es_fiscal: false,
          },
        });
      }

      await prisma.pagoParcial.update({
        where: { id: pagoParcial.id },
        data: { movimiento_id: mov.id },
      });
    }

    await prisma.actividadCRM
      .create({
        data: {
          cliente_id: factura.cliente_id,
          tipo: 'SISTEMA',
          titulo: `Pago recibido vía ${fuentePago} (${comp.folio}) — Factura ${facturaFolio}`,
          descripcion: `Neto en caja: $${montoNetoMxn.toLocaleString('en-US', { minimumFractionDigits: 2 })} MXN${comisionMxn > 0 ? ` + Comisión ${fuentePago}: $${comisionMxn.toFixed(2)} MXN (Total aplicado factura: $${montoBrutoMxn.toLocaleString('en-US', { minimumFractionDigits: 2 })} MXN)` : ''}${fxTag}. Estatus factura: ${nuevoEstatus}.`,
        },
      })
      .catch(() => null);
  }
  // 2. Conciliar contra Cuenta por Pagar existente (soporta abonos parciales exactos en USD y MXN)
  else if (cxpTarget) {
    const cxp = cxpTarget;

    cuentaPorPagarFolio = cxp.folio;
    proveedorId = cxp.proveedor_id;
    proveedorNombre = cxp.proveedor?.nombre;

    const isUsdCxp = targetCxpIsUsd;
    const abonoUsd = isUsdCxp
      ? Number((isForeignCurrency ? comp.monto : montoUsdRef ?? comp.monto / rate).toFixed(2))
      : montoUsdRef;

    const nuevoMontoPagadoMxn = Number(((cxp.monto_pagado || 0) + montoMxn).toFixed(2));
    const nuevoMontoPagadoUsd = isUsdCxp
      ? Number(((cxp.monto_pagado_usd || 0) + (abonoUsd || 0)).toFixed(2))
      : cxp.monto_pagado_usd || 0;

    let nuevoMontoTotalMxn = cxp.monto_total;
    let nuevoEstatus: 'PAGADA' | 'PAGADA_PARCIALMENTE' = 'PAGADA_PARCIALMENTE';

    if (isUsdCxp && cxp.monto_usd) {
      const saldoUsdRestante = Math.max(0, Number((cxp.monto_usd - nuevoMontoPagadoUsd).toFixed(2)));
      nuevoMontoTotalMxn = Number((nuevoMontoPagadoMxn + saldoUsdRestante * rate).toFixed(2));
      nuevoEstatus = nuevoMontoPagadoUsd >= cxp.monto_usd - 0.05 ? 'PAGADA' : 'PAGADA_PARCIALMENTE';
      cxpCustomMessage =
        nuevoEstatus === 'PAGADA'
          ? `Abono de $${(abonoUsd || 0).toLocaleString('en-US', { minimumFractionDigits: 2 })} USD ($${montoMxn.toLocaleString('en-US', { minimumFractionDigits: 2 })} MXN) aplicado a ${cxp.folio} (${cxp.proveedor?.nombre}) — ¡LIQUIDADA 100%!`
          : `Abono de $${(abonoUsd || 0).toLocaleString('en-US', { minimumFractionDigits: 2 })} USD ($${montoMxn.toLocaleString('en-US', { minimumFractionDigits: 2 })} MXN) aplicado a ${cxp.folio} (${cxp.proveedor?.nombre}) · Saldo pendiente: $${saldoUsdRestante.toLocaleString('en-US', { minimumFractionDigits: 2 })} USD.`;
    } else {
      const saldoMxnRestante = Math.max(0, Number((cxp.monto_total - nuevoMontoPagadoMxn).toFixed(2)));
      nuevoEstatus = nuevoMontoPagadoMxn >= cxp.monto_total - 0.5 ? 'PAGADA' : 'PAGADA_PARCIALMENTE';
      cxpCustomMessage =
        nuevoEstatus === 'PAGADA'
          ? `Pago de $${montoMxn.toLocaleString('en-US', { minimumFractionDigits: 2 })} MXN aplicado a ${cxp.folio} (${cxp.proveedor?.nombre}) — ¡LIQUIDADA 100%!`
          : `Abono de $${montoMxn.toLocaleString('en-US', { minimumFractionDigits: 2 })} MXN aplicado a ${cxp.folio} (${cxp.proveedor?.nombre}) · Saldo pendiente: $${saldoMxnRestante.toLocaleString('en-US', { minimumFractionDigits: 2 })} MXN.`;
    }

    // Crear PagoParcial con moneda, monto_usd y tipo_cambio exacto del abono
    const pagoParcial = await prisma.pagoParcial.create({
      data: {
        cuenta_por_pagar_id: cxp.id,
        monto: montoMxn,
        monto_neto: isUsdCxp ? abonoUsd : montoMxn,
        moneda: isUsdCxp ? 'USD' : 'MXN',
        monto_usd: abonoUsd,
        tipo_cambio: isUsdCxp || isForeignCurrency ? rate : null,
        fuente_pago: comp.medio_pago || 'Transferencia',
        fecha: fechaDate,
        metodo_pago: comp.medio_pago || 'Transferencia',
        referencia: `${comp.referencia || comp.folio}${fxTag}`,
      },
    });

    // Aprender automáticamente el beneficiario Zelle/ACH en alias_pago del proveedor para futuros auto-matches
    const aliasCandidate = (comp.destinatario || '').trim();
    if (aliasCandidate.length >= 4 && cxp.proveedor) {
      const currentAliases = (cxp.proveedor.alias_pago || '').trim();
      const lowerAll = `${cxp.proveedor.nombre} ${cxp.proveedor.empresa || ''} ${currentAliases}`.toLowerCase();
      if (!lowerAll.includes(aliasCandidate.toLowerCase())) {
        const nextAliases = currentAliases ? `${currentAliases}, ${aliasCandidate}` : aliasCandidate;
        await prisma.proveedor
          .update({
            where: { id: cxp.proveedor_id },
            data: { alias_pago: nextAliases },
          })
          .catch(() => null);
      }
    }

    // Actualizar saldo de la Cuenta por Pagar (y activar recurrencia si el usuario lo solicitó al conciliar)
    const recCfg = params.activarRecurrenciaEnCxp;
    const ciclosMapExist: Record<string, number | null> = {
      INFINITA: null,
      '3_MESES': 3,
      '6_MESES': 6,
      '12_MESES': 12,
      HASTA_FECHA: null,
    };
    const recDia = recCfg ? Math.min(31, Math.max(1, Number(recCfg.diaMes) || Number(fechaStr.slice(8, 10)) || 15)) : null;

    await prisma.cuentaPorPagar.update({
      where: { id: cxp.id },
      data: {
        monto_pagado: nuevoMontoPagadoMxn,
        monto_pagado_usd: nuevoMontoPagadoUsd,
        ...(isUsdCxp ? { monto_total: nuevoMontoTotalMxn, tipo_cambio_ref: rate } : {}),
        estatus: nuevoEstatus,
        ...(recCfg
          ? {
              es_recurrente: true,
              recurrencia_activa: true,
              recurrencia_frecuencia: recCfg.frecuencia || 'MENSUAL',
              recurrencia_dia_mes: recDia,
              recurrencia_duracion: recCfg.duracion || 'INFINITA',
              recurrencia_total_ciclos: ciclosMapExist[recCfg.duracion || 'INFINITA'] ?? null,
              ...(recCfg.esMontoVariable !== undefined ? { es_monto_variable: recCfg.esMontoVariable } : {}),
              recurrencia_fecha_fin:
                recCfg.duracion === 'HASTA_FECHA' && recCfg.fechaFin
                  ? new Date(`${recCfg.fechaFin}T23:59:59-06:00`)
                  : null,
              recurrencia_ultima_generacion: fechaDate,
            }
          : {}),
      },
    });

    if (recCfg) {
      cxpRecurrenteCreada = true;
      if (recCfg.generarProximoCicloAhora !== false) {
        const nextRes = await createNextCyclePayableFromTemplate({
          templateId: cxp.id,
          baseDateIso: fechaStr,
          triggeredBy: `Conciliación ${comp.folio} (${params.usuario || 'ERP'})`,
        });
        if (nextRes.created && nextRes.cuenta) {
          nextCycleFolio = nextRes.cuenta.folio;
          nextCycleDueIso = nextRes.cuenta.fecha_vencimiento
            ? nextRes.cuenta.fecha_vencimiento.toISOString().slice(0, 10)
            : undefined;
        }
      }
    }

    // Crear MovimientoFinanciero reflejado (en MXN, conservando monto_usd de referencia)
    if (params.crearMovimientoFinanciero !== false) {
      const mov = await prisma.movimientoFinanciero.create({
        data: {
          fecha: fechaDate,
          descripcion: `[Abono ${comp.folio}] ${cxp.proveedor?.nombre || comp.destinatario} · ${comp.medio_pago}${fxTag} (CXP: ${cxp.folio})`,
          monto: montoMxn,
          monto_usd: abonoUsd,
          tipo_flujo: 'OPERATIVO',
          sentido: comp.tipo === 'INGRESO' ? 'INGRESO' : 'EGRESO',
          origen: `${comp.medio_pago} - ${comp.banco || 'Bancos'}`,
          categoria_egreso: comp.tipo === 'EGRESO' ? (params.categoria || cxp.categoria || 'Honorarios y Desarrollo') : null,
          categoria_ingreso: comp.tipo === 'INGRESO' ? (params.categoria || 'Ingresos Operativos') : null,
          proyecto_id: params.proyectoId || cxp.proyecto_id || null,
          es_fiscal: esFiscal,
        },
      });
      movimientoId = mov.id;

      await prisma.pagoParcial.update({
        where: { id: pagoParcial.id },
        data: { movimiento_id: mov.id },
      });
    }
  } else if (params.crearCxpNueva) {
    // 2.5 Crear una NUEVA Cuenta por Pagar (suscripción fija O consultor mensual variable con primer abono parcial!)
    const cfg = params.crearCxpNueva;
    const provClean = (cfg.proveedorNombre || comp.proveedor_nombre || comp.destinatario || 'Proveedor').trim();

    let proveedor = cfg.proveedorId
      ? await prisma.proveedor.findUnique({ where: { id: cfg.proveedorId } })
      : null;

    if (!proveedor) {
      proveedor = await prisma.proveedor.findFirst({
        where: {
          OR: [
            { nombre: { equals: provClean, mode: 'insensitive' } },
            { empresa: { equals: provClean, mode: 'insensitive' } },
          ],
        },
      });
    }

    const aliasAuto = [cfg.aliasPago, comp.destinatario]
      .filter((v): v is string => Boolean(v && v.trim()))
      .filter((v, idx, arr) => arr.findIndex((x) => x.toLowerCase() === v.toLowerCase()) === idx)
      .join(', ');

    if (!proveedor) {
      proveedor = await prisma.proveedor.create({
        data: {
          nombre: provClean,
          empresa: cfg.empresaProveedor?.trim() || provClean,
          rfc: comp.rfc_emisor || undefined,
          es_consultor: Boolean(cfg.esConsultor || cfg.esMontoVariable),
          alias_pago: aliasAuto || null,
          tarifa_hora_default: cfg.tarifaHora ?? null,
          moneda_default: isForeignCurrency ? (comp.moneda || 'USD').toUpperCase() : 'MXN',
          medio_pago_default: [comp.medio_pago, comp.banco].filter(Boolean).join(' · ') || 'Transferencia',
          notas: cfg.esMontoVariable
            ? `Consultor mensual variable creado desde Buzón Financiero (${comp.folio}).`
            : cfg.esRecurrente
              ? `Proveedor creado automáticamente desde Buzón Financiero (${comp.folio}) como suscripción/pago recurrente.`
              : `Proveedor creado desde Buzón Financiero (${comp.folio}).`,
        },
      });
    } else if (cfg.esConsultor || cfg.esMontoVariable || cfg.aliasPago || cfg.empresaProveedor) {
      const existingAlias = (proveedor.alias_pago || '').trim();
      let mergedAlias = existingAlias;
      for (const token of aliasAuto.split(',').map((s) => s.trim()).filter(Boolean)) {
        if (!mergedAlias.toLowerCase().includes(token.toLowerCase())) {
          mergedAlias = mergedAlias ? `${mergedAlias}, ${token}` : token;
        }
      }
      await prisma.proveedor
        .update({
          where: { id: proveedor.id },
          data: {
            ...(cfg.esConsultor || cfg.esMontoVariable ? { es_consultor: true } : {}),
            ...(cfg.empresaProveedor?.trim() ? { empresa: cfg.empresaProveedor.trim() } : {}),
            ...(mergedAlias ? { alias_pago: mergedAlias } : {}),
            ...(cfg.tarifaHora ? { tarifa_hora_default: cfg.tarifaHora } : {}),
            ...(isForeignCurrency ? { moneda_default: (comp.moneda || 'USD').toUpperCase() } : {}),
          },
        })
        .catch(() => null);
    }

    proveedorId = proveedor.id;
    proveedorNombre = proveedor.nombre;

    const ciclosMap: Record<string, number | null> = {
      INFINITA: null,
      '3_MESES': 3,
      '6_MESES': 6,
      '12_MESES': 12,
      HASTA_FECHA: null,
    };
    const freq = cfg.frecuencia || 'MENSUAL';
    const dur = cfg.duracion || 'INFINITA';
    const diaMes = Math.min(31, Math.max(1, Number(cfg.diaMes) || Number(fechaStr.slice(8, 10)) || 15));
    const totalCiclos = ciclosMap[dur] ?? null;
    const cxpFolio = `CXP-${Math.floor(1000 + Math.random() * 9000)}`;
    const categoriaFinal =
      cfg.categoria || params.categoria || (cfg.esMontoVariable ? 'Honorarios y Desarrollo' : 'Suscripciones SaaS e IA');
    const descFinal = (cfg.descripcion || comp.resumen_ejecutivo || `Pago a ${provClean}`).trim();
    const monedaCxp = isForeignCurrency ? (comp.moneda || 'USD').toUpperCase() : 'MXN';
    const periodoMes = cfg.periodoMes?.trim() || fechaStr.slice(0, 7);

    // Determinar si es pago completo (100%) o primer abono parcial de una deuda mensual mayor (ej. $1,000 de $5,000 USD)
    let cxpMontoUsdTotal: number | null = montoUsdRef;
    let cxpMontoPagadoUsd = isForeignCurrency ? comp.monto : 0;
    let cxpMontoTotalMxn = montoMxn;
    let cxpEstatus: 'PAGADA' | 'PAGADA_PARCIALMENTE' = 'PAGADA';

    if (cfg.esAbonoParcial) {
      if (isForeignCurrency) {
        const totalUsdDeclarado = Number(cfg.montoTotalCxpUsd || 0);
        if (totalUsdDeclarado > comp.monto + 0.05) {
          cxpMontoUsdTotal = Number(totalUsdDeclarado.toFixed(2));
          cxpMontoPagadoUsd = Number(comp.monto.toFixed(2));
          cxpMontoTotalMxn = Number((totalUsdDeclarado * rate).toFixed(2));
          cxpEstatus = 'PAGADA_PARCIALMENTE';
          const saldoPendUsd = Number((totalUsdDeclarado - comp.monto).toFixed(2));
          cxpCustomMessage = `CXP mensual ${cxpFolio} abierta para ${proveedor.nombre} por $${totalUsdDeclarado.toLocaleString('en-US', { minimumFractionDigits: 2 })} USD · Abono #1 de $${comp.monto.toLocaleString('en-US', { minimumFractionDigits: 2 })} USD aplicado · Saldo pendiente: $${saldoPendUsd.toLocaleString('en-US', { minimumFractionDigits: 2 })} USD.`;
        }
      } else {
        const totalMxnDeclarado = Number(cfg.montoTotalCxpMxn || 0);
        if (totalMxnDeclarado > montoMxn + 0.5) {
          cxpMontoTotalMxn = Number(totalMxnDeclarado.toFixed(2));
          cxpEstatus = 'PAGADA_PARCIALMENTE';
          const saldoPendMxn = Number((totalMxnDeclarado - montoMxn).toFixed(2));
          cxpCustomMessage = `CXP mensual ${cxpFolio} abierta para ${proveedor.nombre} por $${totalMxnDeclarado.toLocaleString('en-US', { minimumFractionDigits: 2 })} MXN · Abono #1 aplicado · Saldo pendiente: $${saldoPendMxn.toLocaleString('en-US', { minimumFractionDigits: 2 })} MXN.`;
        }
      }
    }

    const nuevaCxp = await prisma.cuentaPorPagar.create({
      data: {
        folio: cxpFolio,
        fecha_emision: fechaDate,
        fecha_vencimiento: fechaDate,
        monto_total: cxpMontoTotalMxn,
        monto_pagado: montoMxn,
        descripcion: descFinal,
        categoria: categoriaFinal,
        estatus: cxpEstatus,
        proveedor_id: proveedor.id,
        proyecto_id: params.proyectoId || null,
        moneda: monedaCxp,
        monto_usd: cxpMontoUsdTotal,
        monto_pagado_usd: cxpMontoPagadoUsd,
        tipo_cambio_ref: isForeignCurrency ? rate : null,
        medio_pago_habitual: [comp.medio_pago, comp.banco].filter(Boolean).join(' · ') || 'Transferencia',
        es_monto_variable: Boolean(cfg.esMontoVariable),
        horas_trabajadas: cfg.horasTrabajadas ?? null,
        tarifa_hora: cfg.tarifaHora ?? null,
        periodo_mes: periodoMes,
        es_recurrente: Boolean(cfg.esRecurrente),
        recurrencia_activa: Boolean(cfg.esRecurrente),
        recurrencia_frecuencia: cfg.esRecurrente ? freq : null,
        recurrencia_dia_mes: cfg.esRecurrente ? diaMes : null,
        recurrencia_duracion: cfg.esRecurrente ? dur : null,
        recurrencia_total_ciclos: cfg.esRecurrente ? totalCiclos : null,
        recurrencia_fecha_fin:
          cfg.esRecurrente && dur === 'HASTA_FECHA' && cfg.fechaFin
            ? new Date(`${cfg.fechaFin}T23:59:59-06:00`)
            : null,
        recurrencia_ultima_generacion: cfg.esRecurrente ? fechaDate : null,
      },
    });

    cuentaPorPagarIdFinal = nuevaCxp.id;
    cuentaPorPagarFolio = nuevaCxp.folio;
    cxpRecurrenteCreada = Boolean(cfg.esRecurrente);

    const pagoParcial = await prisma.pagoParcial.create({
      data: {
        cuenta_por_pagar_id: nuevaCxp.id,
        monto: montoMxn,
        monto_neto: isForeignCurrency ? comp.monto : montoMxn,
        moneda: monedaCxp,
        monto_usd: montoUsdRef,
        tipo_cambio: isForeignCurrency ? rate : null,
        fuente_pago: comp.medio_pago || 'Transferencia',
        fecha: fechaDate,
        metodo_pago: comp.medio_pago || 'Transferencia',
        referencia: `${comp.referencia || comp.folio}${fxTag}`,
      },
    });

    if (params.crearMovimientoFinanciero !== false) {
      const mov = await prisma.movimientoFinanciero.create({
        data: {
          fecha: fechaDate,
          descripcion: `[Pago ${comp.folio}] ${descFinal}${fxTag} (CXP: ${nuevaCxp.folio}${cfg.esMontoVariable ? ' · Consultor Variable' : cfg.esRecurrente ? ' · Recurrente' : ''})`,
          monto: montoMxn,
          monto_usd: montoUsdRef,
          tipo_flujo: 'OPERATIVO',
          sentido: 'EGRESO',
          origen: `${comp.medio_pago}${comp.banco ? ` - ${comp.banco}` : ''}`,
          categoria_egreso: categoriaFinal,
          proyecto_id: params.proyectoId || null,
          es_fiscal: esFiscal,
        },
      });
      movimientoId = mov.id;

      await prisma.pagoParcial.update({
        where: { id: pagoParcial.id },
        data: { movimiento_id: mov.id },
      });
    }

    // Si el usuario dejó activada la programación del próximo ciclo, crear de una vez la CXP PENDIENTE del próximo mes
    if (cfg.esRecurrente && cfg.generarProximoCicloAhora !== false) {
      const nextRes = await createNextCyclePayableFromTemplate({
        templateId: nuevaCxp.id,
        baseDateIso: fechaStr,
        triggeredBy: `Conciliación ${comp.folio} (${params.usuario || 'ERP'})`,
      });
      if (nextRes.created && nextRes.cuenta) {
        nextCycleFolio = nextRes.cuenta.folio;
        nextCycleDueIso = nextRes.cuenta.fecha_vencimiento
          ? nextRes.cuenta.fecha_vencimiento.toISOString().slice(0, 10)
          : undefined;
      }
    }
  } else {
    // 3. Conciliar como Movimiento Financiero directo (en MXN + referencia en USD)
    const mov = await prisma.movimientoFinanciero.create({
      data: {
        fecha: fechaDate,
        descripcion: `[Buzón ${comp.folio}] ${comp.resumen_ejecutivo}${fxTag}`,
        monto: montoMxn,
        monto_usd: montoUsdRef,
        tipo_flujo: 'OPERATIVO',
        sentido: comp.tipo === 'INGRESO' ? 'INGRESO' : 'EGRESO',
        origen: `${comp.medio_pago} - ${comp.banco || 'WhatsApp Buzón'}`,
        categoria_egreso: comp.tipo === 'EGRESO' ? (params.categoria || 'Gastos Operativos') : null,
        categoria_ingreso: comp.tipo === 'INGRESO' ? (params.categoria || 'Ingresos Operativos') : null,
        proyecto_id: params.proyectoId || null,
        es_fiscal: esFiscal,
      },
    });
    movimientoId = mov.id;
  }

  // Actualizar estado, fecha confirmada y conversión en el comprobante
  comp.fecha = fechaStr;
  comp.monto_mxn = montoMxn;
  if (montoUsdRef !== null) {
    comp.monto_usd = montoUsdRef;
    comp.tipo_cambio = rate;
  }
  comp.estado = 'CONCILIADO';
  comp.conciliadoEn = new Date().toISOString();
  comp.conciliadoPor = params.usuario || 'Jonathan Palacios';
  comp.cuenta_por_pagar_id = cuentaPorPagarIdFinal;
  comp.cuenta_por_pagar_folio = cuentaPorPagarFolio;
  comp.cxp_recurrente_creada = cxpRecurrenteCreada || undefined;
  comp.factura_id = params.facturaId;
  comp.factura_folio = facturaFolio;
  comp.proveedor_id = proveedorId;
  comp.proveedor_nombre = proveedorNombre || comp.proveedor_nombre;
  comp.movimiento_financiero_id = movimientoId;

  store.comprobantes[index] = comp;
  await saveGastosStore(store);

  return {
    success: true,
    message: facturaFolio
      ? requiereComplemento
        ? `Cobro ${comp.folio} aplicado a Factura PPD ${facturaFolio} ($${montoMxn.toLocaleString('en-US', { minimumFractionDigits: 2 })} MXN · ${repParcialidadLabel}). Listo para timbrar su Complemento de Pago (REP 2.0) en Facturación.`
        : `Cobro ${comp.folio} aplicado a Factura ${facturaFolio} ($${montoMxn.toLocaleString('en-US', { minimumFractionDigits: 2 })} MXN${fxTag}).`
      : cxpCustomMessage
        ? cxpCustomMessage
        : cxpRecurrenteCreada
          ? `Comprobante ${comp.folio} registrado como CXP Recurrente (${cuentaPorPagarFolio} pagada${nextCycleFolio ? ` · próximo cobro ${nextCycleFolio} programado para ${nextCycleDueIso}` : ''}).`
          : montoUsdRef !== null
            ? `Comprobante ${comp.folio} conciliado: $${montoMxn.toLocaleString('en-US', { minimumFractionDigits: 2 })} MXN${fxTag}.`
            : `Comprobante ${comp.folio} conciliado exitosamente por $${montoMxn.toLocaleString('en-US', { minimumFractionDigits: 2 })} MXN.`,
    comprobante: comp,
    requiereComplemento,
    facturaId: params.facturaId,
    facturaFolio,
  };
}

/**
 * Descarta un comprobante por ser duplicado, inválido o no procedente
 */
export async function descartarComprobante(comprobanteId: string, motivo?: string): Promise<ComprobanteGastoView> {
  const store = await getGastosStore();
  const index = store.comprobantes.findIndex(c => c.id === comprobanteId);
  if (index === -1) throw new Error('Comprobante no encontrado.');

  store.comprobantes[index].estado = 'DESCARTADO';
  if (motivo) {
    store.comprobantes[index].resumen_ejecutivo += ` [Descartado: ${motivo}]`;
  }
  await saveGastosStore(store);
  return store.comprobantes[index];
}

/**
 * Reactiva un comprobante a estado PENDIENTE
 */
export async function reactivarComprobante(comprobanteId: string): Promise<ComprobanteGastoView> {
  const store = await getGastosStore();
  const index = store.comprobantes.findIndex(c => c.id === comprobanteId);
  if (index === -1) throw new Error('Comprobante no encontrado.');

  store.comprobantes[index].estado = 'PENDIENTE';
  store.comprobantes[index].conciliadoEn = undefined;
  store.comprobantes[index].conciliadoPor = undefined;
  await saveGastosStore(store);
  return store.comprobantes[index];
}
