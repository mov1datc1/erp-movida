import 'server-only';

import { prisma } from '@/lib/prisma';
import { getOpenAIClient } from '@/lib/openaiClient';

export type MarketingChannel = 'LINKEDIN' | 'META_ADS' | 'REEL_GUION' | 'BLOG' | 'PACK_SEMANAL';

function getMexicoDateStr(date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Mexico_City',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(date);
}

async function getMovidaCatalogContext(): Promise<string> {
  const lineas = await prisma.lineaProducto.findMany({
    where: { activa: true },
    include: { productos: { take: 6 } },
    take: 10,
  });

  if (lineas.length === 0) {
    return 'Movida TCI: Agencia de Tecnología, Desarrollo de Software a la Medida, Automatización Empresarial con Agentes IA, ERPs/CRMs, Ecommerce y Transformación Digital en México y LATAM.';
  }

  return lineas
    .map((l) => {
      const prods = l.productos.map((p) => p.nombre).join(', ');
      return `• ${l.nombre}${l.descripcion ? `: ${l.descripcion}` : ''}${prods ? ` (Servicios: ${prods})` : ''}`;
    })
    .join('\n');
}

export interface LeadsScanResult {
  leadsActivos: number;
  leadsSinSeguimiento: number;
  oportunidadesEstancadas: number;
  aprobacionesCreadas: number;
  resumen: string;
}

export async function runComercialLeadsScan(params?: {
  triggeredBy?: string;
}): Promise<LeadsScanResult> {
  const triggeredBy = params?.triggeredBy || 'Agente Comercial';
  const now = new Date();
  const h24Ago = new Date(now.getTime() - 24 * 60 * 60 * 1000);
  const d5Ago = new Date(now.getTime() - 5 * 24 * 60 * 60 * 1000);
  const weekBucket = Math.floor(now.getTime() / (7 * 24 * 60 * 60 * 1000));

  const [leads, oportunidadesAbiertas, catalogContext] = await Promise.all([
    prisma.cliente.findMany({
      where: { estatus: 'LEAD' },
      include: {
        actividades_crm: { orderBy: { fecha: 'desc' }, take: 2 },
        oportunidades: { take: 3 },
      },
      orderBy: { createdAt: 'desc' },
      take: 30,
    }),
    prisma.oportunidad.findMany({
      where: { etapa: { in: ['PROSPECTO', 'CONTACTADO', 'NEGOCIACION'] } },
      include: { cliente: { select: { id: true, nombre: true, empresa: true, email: true } } },
      orderBy: { updatedAt: 'asc' },
      take: 25,
    }),
    getMovidaCatalogContext(),
  ]);

  const leadsSinSeguimiento = leads.filter((l) => {
    const lastAct = l.actividades_crm[0]?.fecha;
    if (!lastAct) return true;
    return lastAct < h24Ago;
  });

  const oportunidadesEstancadas = oportunidadesAbiertas.filter((o) => o.updatedAt < d5Ago);

  let aprobacionesCreadas = 0;

  // Preparar seguimiento hasta para los 4 leads prioritarios con correo
  for (const lead of leadsSinSeguimiento.slice(0, 4)) {
    const email = lead.email?.trim();
    if (!email || !email.includes('@')) continue;

    const dedupKey = `crm:lead:${lead.id}:w${weekBucket}`;
    const exists = await prisma.agentApproval.findUnique({ where: { dedup_key: dedupKey } });
    if (exists) continue;

    const isFirstContact = lead.actividades_crm.length === 0;
    const empresaLabel = lead.empresa || lead.nombre;
    const subject = isFirstContact
      ? `Hola ${lead.nombre} — Gracias por contactar a Movida TCI`
      : `Seguimiento de tu proyecto con Movida TCI`;

    const fallbackBody = [
      `Hola ${lead.nombre},`,
      '',
      isFirstContact
        ? `Muchas gracias por tu interés en Movida TCI${lead.fuente ? ` (vía ${lead.fuente})` : ''}. Nos encantaría conocer un poco más sobre los objetivos de ${empresaLabel} para proponerte la solución tecnológica o de automatización con IA más adecuada.`
        : `Espero que estés muy bien. Te escribo para retomar nuestra conversación sobre cómo podemos apoyar a ${empresaLabel} con tecnología, software a medida y automatización de procesos.`,
      '',
      '¿Tienes disponibilidad esta semana para una breve llamada de 15 minutos y revisar tu caso sin compromiso?',
      '',
      'Un saludo cordial,',
      'Equipo Comercial · Movida TCI (movidatci.com)',
    ].join('\n');

    let bodyText = fallbackBody;
    try {
      const { client } = await getOpenAIClient();
      const ai = await client.chat.completions.create({
        model: 'gpt-4o-mini',
        temperature: 0.4,
        max_tokens: 380,
        messages: [
          {
            role: 'system',
            content:
              'Eres el Agente Comercial B2B de Movida TCI (empresa mexicana de desarrollo de software, ERP/CRM y agentes de IA). Redacta correos breves, consultivos, humanos y persuasivos en español (México) para convertir leads en llamadas de diagnóstico. Devuelve solo el cuerpo del correo en texto plano.',
          },
          {
            role: 'user',
            content: `Lead: ${lead.nombre}\nEmpresa: ${empresaLabel}\nFuente: ${lead.fuente || 'CRM'}\nNotas: ${lead.notas || 'Sin notas adicionales'}\nTipo de contacto: ${isFirstContact ? 'Primer contacto' : 'Seguimiento lead frío'}\nCatálogo Movida TCI:\n${catalogContext}`,
          },
        ],
      });
      const out = ai.choices[0]?.message?.content?.trim();
      if (out && out.length > 40) bodyText = out;
    } catch {
      // usar fallback
    }

    await prisma.agentApproval.create({
      data: {
        agent_key: 'crm',
        tipo_accion: 'ENVIAR_CORREO_LEAD',
        titulo: `${isFirstContact ? 'Primer contacto lead' : 'Seguimiento lead'}: ${empresaLabel}`,
        descripcion: `Fuente: ${lead.fuente || 'Directo'} · ${lead.actividades_crm.length} actividad(es) previa(s).`,
        monto_label: isFirstContact ? 'Lead Nuevo' : 'Lead Frío',
        destinatario: email,
        asunto: subject,
        contenido: bodyText,
        payload: {
          clienteId: lead.id,
          clienteNombre: empresaLabel,
          fuente: lead.fuente || 'CRM',
        },
        estado: 'PENDIENTE',
        dedup_key: dedupKey,
      },
    });
    aprobacionesCreadas++;
  }

  const resumen = `Escaneo Comercial: ${leads.length} lead(s) activos, ${leadsSinSeguimiento.length} sin seguimiento reciente y ${oportunidadesEstancadas.length} oportunidad(es) estancadas.`;

  await Promise.all([
    prisma.agentConfig.upsert({
      where: { agent_key: 'crm' },
      create: {
        agent_key: 'crm',
        nombre: 'Agente Comercial & Marketing',
        rol: 'CRM, leads y generación de contenido',
        ultima_ejecucion: now,
      },
      update: { ultima_ejecucion: now },
    }),
    prisma.agentActivityLog.create({
      data: {
        agent_key: 'crm',
        tipo: aprobacionesCreadas > 0 ? 'warn' : 'ok',
        titulo: resumen,
        detalle:
          aprobacionesCreadas > 0
            ? `Se redactaron ${aprobacionesCreadas} correo(s) comerciales listos para aprobar en Sala de Socios.`
            : 'Todos los leads con correo ya tienen seguimiento reciente o propuesta pendiente.',
        referencia_tipo: 'CLIENTE',
        ejecutado_por: triggeredBy,
      },
    }),
  ]);

  return {
    leadsActivos: leads.length,
    leadsSinSeguimiento: leadsSinSeguimiento.length,
    oportunidadesEstancadas: oportunidadesEstancadas.length,
    aprobacionesCreadas,
    resumen,
  };
}

export interface GenerateContentResult {
  piezasCreadas: number;
  titulos: string[];
  message: string;
}

export async function generateMarketingContent(params: {
  topic?: string;
  channel?: MarketingChannel;
  triggeredBy?: string;
}): Promise<GenerateContentResult> {
  const triggeredBy = params.triggeredBy || 'Agente Comercial';
  const channel: MarketingChannel = params.channel || 'PACK_SEMANAL';
  const topic =
    params.topic?.trim() ||
    'Cómo las empresas en México automatizan cobranza, finanzas por WhatsApp y seguimiento de proyectos con Agentes IA de Movida TCI';
  const todayStr = getMexicoDateStr();
  const catalogContext = await getMovidaCatalogContext();

  const targets: Array<{ channel: Exclude<MarketingChannel, 'PACK_SEMANAL'>; label: string; formatHint: string }> =
    channel === 'PACK_SEMANAL'
      ? [
          {
            channel: 'LINKEDIN',
            label: 'LinkedIn · Post Ejecutivo',
            formatHint:
              'Post B2B para LinkedIn (180–260 palabras): gancho potente en las 2 primeras líneas, historia/caso real sin revelar datos confidenciales, 3 aprendizajes con bullets claros, cierre con pregunta de conversación + 4 hashtags.',
          },
          {
            channel: 'META_ADS',
            label: 'Meta Ads · Click-to-WhatsApp',
            formatHint:
              'Anuncio de Facebook/Instagram orientado a mensajes por WhatsApp: Texto principal (máx. 120 palabras con dolor claro + solución + prueba), Título corto (<40 caracteres), Descripción breve, CTA ("Enviar mensaje por WhatsApp") e idea visual para diseño.',
          },
          {
            channel: 'REEL_GUION',
            label: 'Reel / TikTok · Guión 45s',
            formatHint:
              'Guión de video vertical de 45 segundos para fundador: [0-5s Hook visual y frase], [5-30s Demo/Problema → Solución con Agentes IA], [30-45s Resultado + CTA]. Incluye texto en pantalla sugerido.',
          },
        ]
      : [
          {
            channel,
            label:
              channel === 'LINKEDIN'
                ? 'LinkedIn · Post Ejecutivo'
                : channel === 'META_ADS'
                  ? 'Meta Ads · Click-to-WhatsApp'
                  : channel === 'REEL_GUION'
                    ? 'Reel / Short · Guión 45s'
                    : 'Blog / Newsletter B2B',
            formatHint:
              channel === 'BLOG'
                ? 'Artículo estructurado para blog/newsletter B2B (400–550 palabras) con título SEO, introducción, 3 secciones prácticas y llamado a diagnóstico gratuito con Movida TCI.'
                : channel === 'META_ADS'
                  ? 'Anuncio de Meta Ads Click-to-WhatsApp con Texto Principal, Título corto, CTA y sugerencia creativa.'
                  : channel === 'REEL_GUION'
                    ? 'Guión de video vertical de 45 segundos con marcas de tiempo, guión hablado y texto en pantalla.'
                    : 'Post B2B de alto alcance para LinkedIn con gancho inicial, 3 puntos de valor, CTA y 4 hashtags.',
          },
        ];

  const titulos: string[] = [];

  for (const target of targets) {
    let generatedTitle = `${target.label}: ${topic.slice(0, 48)}`;
    let generatedCopy = `Borrador ${target.label}\n\nTema: ${topic}\n\nEn Movida TCI ayudamos a empresas en crecimiento a automatizar sus operaciones críticas (finanzas por WhatsApp, cobranza inteligente y seguimiento de proyectos) con agentes de IA conectados a su ERP.\n\nEscríbenos para agendar un diagnóstico de 15 minutos.\n\n#MovidaTCI #Automatizacion #AgentesIA #TransformacionDigital`;

    try {
      const { client } = await getOpenAIClient();
      const res = await client.chat.completions.create({
        model: 'gpt-4o-mini',
        temperature: 0.65,
        response_format: { type: 'json_object' },
        max_tokens: 900,
        messages: [
          {
            role: 'system',
            content: `Eres el Director de Marketing B2B y Estratega de Contenido de Movida TCI (movidatci.com, Ciudad de México).
Catálogo real de Movida TCI:
${catalogContext}

Responde exclusivamente en JSON con esta estructura:
{
  "titulo": "Título corto descriptivo de la pieza (máx 75 caracteres)",
  "contenido": "Texto completo listo para copiar, editar y publicar en español de México",
  "cta": "Llamado a la acción recomendado"
}`,
          },
          {
            role: 'user',
            content: `Canal: ${target.label}\nTema / Enfoque: ${topic}\nInstrucciones de formato: ${target.formatHint}`,
          },
        ],
      });

      const parsed = JSON.parse(res.choices[0]?.message?.content || '{}');
      if (typeof parsed.titulo === 'string' && parsed.titulo.trim()) {
        generatedTitle = parsed.titulo.trim();
      }
      if (typeof parsed.contenido === 'string' && parsed.contenido.trim()) {
        generatedCopy = parsed.contenido.trim();
      }
    } catch {
      // usar fallback
    }

    await prisma.agentApproval.create({
      data: {
        agent_key: 'crm',
        tipo_accion: 'APROBAR_CONTENIDO_MARKETING',
        titulo: generatedTitle,
        descripcion: `${target.label} · Generado el ${todayStr} para revisión y publicación.`,
        monto_label: target.channel,
        destinatario: target.label,
        asunto: generatedTitle,
        contenido: generatedCopy,
        payload: {
          channel: target.channel,
          topic,
          generatedAt: new Date().toISOString(),
        },
        estado: 'PENDIENTE',
      },
    });
    titulos.push(generatedTitle);
  }

  await Promise.all([
    prisma.agentConfig.upsert({
      where: { agent_key: 'crm' },
      create: {
        agent_key: 'crm',
        nombre: 'Agente Comercial & Marketing',
        rol: 'CRM, leads y generación de contenido',
        ultima_ejecucion: new Date(),
      },
      update: { ultima_ejecucion: new Date() },
    }),
    prisma.agentActivityLog.create({
      data: {
        agent_key: 'crm',
        tipo: 'ok',
        titulo: `Generó ${titulos.length} pieza(s) de contenido marketing (${channel})`,
        detalle: titulos.join(' · '),
        referencia_tipo: 'CONTENIDO',
        ejecutado_por: triggeredBy,
      },
    }),
  ]);

  return {
    piezasCreadas: titulos.length,
    titulos,
    message: `Se generaron ${titulos.length} borrador(es) de contenido marketing en Sala de Socios para tu aprobación.`,
  };
}

export async function runComercialCustomTask(instruction: string, userName: string): Promise<{ message: string }> {
  const lower = instruction.toLowerCase();
  const isContentRequest =
    /(post|contenido|linkedin|reel|video|tiktok|blog|art[ií]culo|copy|anuncio|meta ads|campa[ñn]a|marketing|calendario)/i.test(
      lower
    );

  if (isContentRequest) {
    let channel: MarketingChannel = 'PACK_SEMANAL';
    if (lower.includes('linkedin')) channel = 'LINKEDIN';
    else if (lower.includes('meta') || lower.includes('anuncio') || lower.includes('ads')) channel = 'META_ADS';
    else if (lower.includes('reel') || lower.includes('video') || lower.includes('tiktok')) channel = 'REEL_GUION';
    else if (lower.includes('blog') || lower.includes('artículo') || lower.includes('articulo')) channel = 'BLOG';

    const res = await generateMarketingContent({
      topic: instruction,
      channel,
      triggeredBy: userName,
    });
    return { message: res.message };
  }

  const res = await runComercialLeadsScan({ triggeredBy: userName });
  return {
    message: `${res.resumen} Se prepararon ${res.aprobacionesCreadas} seguimiento(s) en Sala de Socios.`,
  };
}
