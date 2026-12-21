import type { ComprobanteGastoView } from '@/types/gastosAgent';

export type FrecuenciaRecurrenciaCxp = 'MENSUAL' | 'QUINCENAL' | 'TRIMESTRAL' | 'ANUAL';
export type DuracionRecurrenciaCxp = 'INFINITA' | '3_MESES' | '6_MESES' | '12_MESES' | 'HASTA_FECHA';

export interface RecurringPayableSuggestion {
  sugerir: boolean;
  motivo: string;
  frecuencia: FrecuenciaRecurrenciaCxp;
  diaMes: number;
  categoriaSugerida: string;
  proveedorSugerido: string;
}

const RECURRING_VENDOR_PATTERNS: Array<{
  pattern: RegExp;
  label: string;
  categoria: string;
  frecuencia?: FrecuenciaRecurrenciaCxp;
}> = [
  { pattern: /\b(openai|chatgpt|chatgpt\s*plus|chatgpt\s*pro)\b/i, label: 'OpenAI / ChatGPT', categoria: 'Suscripciones SaaS e IA' },
  { pattern: /\b(anthropic|claude|claude\.ai)\b/i, label: 'Anthropic / Claude', categoria: 'Suscripciones SaaS e IA' },
  { pattern: /\b(cursor|windsurf|github\s*copilot|elevenlabs|midjourney|perplexity|gemini|make\.com|zapier|n8n)\b/i, label: 'Herramienta IA / Automatización', categoria: 'Suscripciones SaaS e IA' },
  { pattern: /\b(vercel|supabase|render\.com|railway|heroku|netlify|neon\.tech|planetscale)\b/i, label: 'Infraestructura Cloud / PaaS', categoria: 'Infraestructura Cloud' },
  { pattern: /\b(ovh|ovhcloud|hetzner|digitalocean|aws|amazon\s*web\s*services|google\s*cloud|azure|linode|vultr|hostinger|godaddy|namecheap|cloudflare|hosting|vps|servidor|dominio)\b/i, label: 'Hosting / Servidores / Dominios', categoria: 'Infraestructura Cloud' },
  { pattern: /\b(google\s*workspace|g\s*suite|microsoft\s*365|office\s*365|adobe|figma|canva|notion|slack|zoom|atlassian|jira|linear|github|resend|mailgun|sendgrid|twilio|facturapi|aspel|contpaqi|alegra|hubspot|salesforce|shopify|mailchimp)\b/i, label: 'Software / Suscripción SaaS', categoria: 'Suscripciones SaaS e IA' },
  { pattern: /\b(meta\s*ads|facebook\s*ads|google\s*ads|tiktok\s*ads|linkedin\s*ads)\b/i, label: 'Pauta / Publicidad Digital', categoria: 'Marketing y Ventas' },
  { pattern: /\b(telmex|totalplay|izzi|telcel|at&t|att|movistar|starlink|cfe|agua|internet|telefon[ií]a)\b/i, label: 'Servicio Fijo / Telecom', categoria: 'Renta y Servicios Oficina' },
  { pattern: /\b(renta|alquiler|oficina|coworking|wework|regus|mantenimiento\s*oficina)\b/i, label: 'Renta / Oficina', categoria: 'Renta y Servicios Oficina' },
  { pattern: /\b(contador|contabilidad|contable|despacho|iguala|n[oó]mina|mensualidad|suscripci[oó]n|subscription|renewal|renovaci[oó]n|plan\s*mensual|billing|invoice)\b/i, label: 'Suscripción / Servicio Recurrente', categoria: 'Suscripciones SaaS e IA' },
];

function extractDayFromIso(fechaIso?: string | null): number {
  if (fechaIso && /^\d{4}-\d{2}-\d{2}/.test(fechaIso)) {
    const d = Number(fechaIso.slice(8, 10));
    if (d >= 1 && d <= 31) return d;
  }
  return new Date().getDate();
}

function normalizeVendorToken(text?: string | null): string {
  return (text || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Analiza un comprobante de EGRESO (de WhatsApp o correo IMAP) para detectar
 * si corresponde a una suscripción, herramienta SaaS, hosting, renta o pago repetitivo
 * que conviene registrar como Cuenta por Pagar Recurrente.
 */
export function detectRecurringPayableCandidate(
  comp: Pick<
    ComprobanteGastoView,
    | 'id'
    | 'tipo'
    | 'fecha'
    | 'destinatario'
    | 'proveedor_nombre'
    | 'resumen_ejecutivo'
    | 'nota_whatsapp'
    | 'medio_pago'
    | 'banco'
    | 'origen_fiscal'
    | 'moneda'
  >,
  allComprobantes: Array<Pick<ComprobanteGastoView, 'id' | 'tipo' | 'fecha' | 'destinatario' | 'proveedor_nombre' | 'estado'>> = []
): RecurringPayableSuggestion | null {
  if (comp.tipo !== 'EGRESO') return null;

  const haystack = [
    comp.proveedor_nombre,
    comp.destinatario,
    comp.resumen_ejecutivo,
    comp.nota_whatsapp,
    comp.banco,
  ]
    .filter(Boolean)
    .join(' ');

  const diaMes = extractDayFromIso(comp.fecha);
  let frecuencia: FrecuenciaRecurrenciaCxp = 'MENSUAL';
  if (/\b(anual|yearly|annual|12\s*meses)\b/i.test(haystack)) {
    frecuencia = 'ANUAL';
  } else if (/\b(trimestral|quarterly)\b/i.test(haystack)) {
    frecuencia = 'TRIMESTRAL';
  } else if (/\b(quincenal|quincena|biweekly)\b/i.test(haystack)) {
    frecuencia = 'QUINCENAL';
  }

  const proveedorSugerido = (comp.proveedor_nombre || comp.destinatario || 'Proveedor').trim();

  // 1. Coincidencia directa con catálogo de suscripciones / herramientas / servicios fijos
  for (const rule of RECURRING_VENDOR_PATTERNS) {
    if (rule.pattern.test(haystack)) {
      return {
        sugerir: true,
        motivo: `${rule.label} detectada · sugerido como CXP recurrente`,
        frecuencia: rule.frecuencia || frecuencia,
        diaMes,
        categoriaSugerida: rule.categoria,
        proveedorSugerido,
      };
    }
  }

  // 2. Patrón histórico en el buzón (>= 2 egresos al mismo proveedor/destinatario)
  const targetNorm = normalizeVendorToken(comp.proveedor_nombre || comp.destinatario);
  if (targetNorm.length >= 4 && allComprobantes.length > 0) {
    const firstWord = targetNorm.split(' ').find((w) => w.length >= 4) || targetNorm;
    const sameVendorCount = allComprobantes.filter((other) => {
      if (other.tipo !== 'EGRESO' || other.estado === 'DESCARTADO') return false;
      const otherNorm = normalizeVendorToken(other.proveedor_nombre || other.destinatario);
      return otherNorm && (otherNorm === targetNorm || (firstWord.length >= 4 && otherNorm.includes(firstWord)));
    }).length;

    if (sameVendorCount >= 2) {
      return {
        sugerir: true,
        motivo: `Pago repetitivo detectado (${sameVendorCount} registros a ${proveedorSugerido})`,
        frecuencia,
        diaMes,
        categoriaSugerida:
          comp.origen_fiscal === 'INTERNACIONAL' || comp.moneda === 'USD'
            ? 'Suscripciones SaaS e IA'
            : 'Honorarios y Desarrollo',
        proveedorSugerido,
      };
    }
  }

  return null;
}

/**
 * Calcula la fecha del próximo ciclo/vencimiento a partir de una fecha base (YYYY-MM-DD),
 * frecuencia y día del mes objetivo, ajustando meses de 28/29/30 días sin desbordar.
 */
export function computeNextCycleDueDate(
  baseDateIso: string,
  frecuencia: FrecuenciaRecurrenciaCxp,
  diaMes: number
): string {
  const safeBase = /^\d{4}-\d{2}-\d{2}/.test(baseDateIso)
    ? baseDateIso.slice(0, 10)
    : new Date().toISOString().slice(0, 10);
  const [y, m, d] = safeBase.split('-').map(Number);
  const targetDay = Math.min(31, Math.max(1, Math.floor(diaMes || d || 15)));

  if (frecuencia === 'QUINCENAL') {
    if (d < 15) {
      return `${y}-${String(m).padStart(2, '0')}-15`;
    }
    const lastDay = new Date(y, m, 0).getDate();
    if (d < lastDay - 2) {
      return `${y}-${String(m).padStart(2, '0')}-${String(Math.min(30, lastDay)).padStart(2, '0')}`;
    }
    const nextMonth = m === 12 ? 1 : m + 1;
    const nextYear = m === 12 ? y + 1 : y;
    return `${nextYear}-${String(nextMonth).padStart(2, '0')}-15`;
  }

  const monthsToAdd = frecuencia === 'ANUAL' ? 12 : frecuencia === 'TRIMESTRAL' ? 3 : 1;
  const totalMonths = y * 12 + (m - 1) + monthsToAdd;
  const nextYear = Math.floor(totalMonths / 12);
  const nextMonth = (totalMonths % 12) + 1;
  const lastDayNextMonth = new Date(nextYear, nextMonth, 0).getDate();
  const clampedDay = Math.min(targetDay, lastDayNextMonth);

  return `${nextYear}-${String(nextMonth).padStart(2, '0')}-${String(clampedDay).padStart(2, '0')}`;
}
