/**
 * Catálogos oficiales SAT México — Anexo 20 CFDI 4.0
 * Incluye claves de Productos/Servicios verificadas para Movida TCI
 * (Desarrollo a la medida, Soporte/Mantenimiento, Publicidad Digital, Redes Sociales,
 * Hosting/Cloud, Consultoría TI, Diseño Web y Staffing), matriz de compatibilidad
 * Régimen Fiscal ↔ Uso de CFDI, reglas PUE/PPD y validador estricto pre-timbrado.
 */

export interface SatClaveProdServ {
  clave: string;
  descripcion: string;
  categoria:
    | 'Desarrollo y Software'
    | 'Soporte y Mantenimiento TI'
    | 'Publicidad Digital y Redes'
    | 'Hosting, Cloud y Dominios'
    | 'Consultoría TI y Staffing'
    | 'Diseño, Capacitación y Otros';
  usoMovida: string;
  unidadSugerida?: string;
}

export const SAT_CLAVES_PROD_SERV: SatClaveProdServ[] = [
  // Desarrollo y Software
  {
    clave: '81111500',
    descripcion: 'Ingeniería de software o hardware',
    categoria: 'Desarrollo y Software',
    usoMovida: 'Desarrollo a la medida, WMS, ERP, sistemas empresariales',
    unidadSugerida: 'E48',
  },
  {
    clave: '81111508',
    descripcion: 'Servicios de implementación de aplicaciones',
    categoria: 'Desarrollo y Software',
    usoMovida: 'Implementación de ERP, CRM, WMS, integraciones API',
    unidadSugerida: 'E48',
  },
  {
    clave: '81111509',
    descripcion: 'Servicios de desarrollo de aplicaciones para clientes de internet / intranet',
    categoria: 'Desarrollo y Software',
    usoMovida: 'Desarrollo web a la medida, portales, apps web y móviles',
    unidadSugerida: 'E48',
  },
  {
    clave: '81111510',
    descripcion: 'Servicios de programación de software',
    categoria: 'Desarrollo y Software',
    usoMovida: 'Programación de módulos, scripts, automatizaciones e IA',
    unidadSugerida: 'E48',
  },
  {
    clave: '81112103',
    descripcion: 'Servicios de diseño de sitios web',
    categoria: 'Desarrollo y Software',
    usoMovida: 'Diseño web, landing pages, ecommerce, UX/UI',
    unidadSugerida: 'E48',
  },
  {
    clave: '43232400',
    descripcion: 'Software de desarrollo',
    categoria: 'Desarrollo y Software',
    usoMovida: 'Licenciamiento de software o plataformas SaaS propias',
    unidadSugerida: 'E48',
  },

  // Soporte y Mantenimiento TI
  {
    clave: '81112200',
    descripcion: 'Mantenimiento y soporte de software',
    categoria: 'Soporte y Mantenimiento TI',
    usoMovida: 'Soporte técnico, pólizas mensuales, mantenimiento evolutivo/correctivo',
    unidadSugerida: 'E48',
  },
  {
    clave: '81112201',
    descripcion: 'Mantenimiento de software',
    categoria: 'Soporte y Mantenimiento TI',
    usoMovida: 'Actualizaciones, parches y mantenimiento continuo de aplicaciones',
    unidadSugerida: 'E48',
  },
  {
    clave: '81111812',
    descripcion: 'Mantenimiento o soporte de hardware y sistemas de cómputo',
    categoria: 'Soporte y Mantenimiento TI',
    usoMovida: 'Formateo de equipos, instalación Windows/ofimática, soporte presencial',
    unidadSugerida: 'E48',
  },
  {
    clave: '81111805',
    descripcion: 'Servicios de administración de sistemas',
    categoria: 'Soporte y Mantenimiento TI',
    usoMovida: 'Administración de plataformas, Jira, usuarios, monitoreo TI',
    unidadSugerida: 'E48',
  },

  // Publicidad Digital y Redes Sociales
  {
    clave: '82101603',
    descripcion: 'Publicidad en internet',
    categoria: 'Publicidad Digital y Redes',
    usoMovida: 'Campañas Google Ads, Meta Ads (Facebook/Instagram), pauta digital',
    unidadSugerida: 'E48',
  },
  {
    clave: '82101800',
    descripcion: 'Servicios de agencias de publicidad',
    categoria: 'Publicidad Digital y Redes',
    usoMovida: 'Gestión de redes sociales, community manager, igualas de marketing digital',
    unidadSugerida: 'E48',
  },
  {
    clave: '82101801',
    descripcion: 'Servicios de planeación de campañas publicitarias',
    categoria: 'Publicidad Digital y Redes',
    usoMovida: 'Estrategia digital, embudos, SEO/SEM y planeación de pauta',
    unidadSugerida: 'E48',
  },
  {
    clave: '80141600',
    descripcion: 'Actividades de ventas y promoción de negocios',
    categoria: 'Publicidad Digital y Redes',
    usoMovida: 'Generación de leads, automatización comercial y CRM marketing',
    unidadSugerida: 'E48',
  },
  {
    clave: '80141627',
    descripcion: 'Servicios de publicidad y relaciones públicas',
    categoria: 'Publicidad Digital y Redes',
    usoMovida: 'Publicidad integral, relaciones públicas y branding',
    unidadSugerida: 'E48',
  },

  // Hosting, Cloud y Dominios
  {
    clave: '81112101',
    descripcion: 'Servicios de proveedores de servicios de internet (Hosting / Servidores)',
    categoria: 'Hosting, Cloud y Dominios',
    usoMovida: 'Hosting web, servidores VPS/Cloud, respaldos (backups), DevOps',
    unidadSugerida: 'E48',
  },
  {
    clave: '81112102',
    descripcion: 'Servicios de registro de nombres de dominio',
    categoria: 'Hosting, Cloud y Dominios',
    usoMovida: 'Compra/renovación de dominios y certificados SSL',
    unidadSugerida: 'E48',
  },
  {
    clave: '81112002',
    descripcion: 'Servicios de procesamiento de datos',
    categoria: 'Hosting, Cloud y Dominios',
    usoMovida: 'Procesamiento cloud, bases de datos, ETL y analítica',
    unidadSugerida: 'E48',
  },

  // Consultoría TI y Staffing
  {
    clave: '80101507',
    descripcion: 'Servicios de asesoramiento sobre tecnologías de la información',
    categoria: 'Consultoría TI y Staffing',
    usoMovida: 'Consultoría TI, Salesforce, BI, bases de datos, arquitectura, staffing Dev',
    unidadSugerida: 'HUR',
  },
  {
    clave: '81111800',
    descripcion: 'Servicios de sistemas y administración de componentes de sistemas',
    categoria: 'Consultoría TI y Staffing',
    usoMovida: 'Administración de infraestructura, nube y seguridad TI',
    unidadSugerida: 'E48',
  },
  {
    clave: '80101500',
    descripcion: 'Servicios de consultoría de negocios y administración corporativa',
    categoria: 'Consultoría TI y Staffing',
    usoMovida: 'Consultoría de procesos, transformación digital y project management',
    unidadSugerida: 'E48',
  },

  // Diseño, Capacitación y Otros
  {
    clave: '82141502',
    descripcion: 'Servicios de diseño gráfico',
    categoria: 'Diseño, Capacitación y Otros',
    usoMovida: 'Identidad visual, piezas gráficas para redes, banners y material corporativo',
    unidadSugerida: 'E48',
  },
  {
    clave: '86101700',
    descripcion: 'Servicios de formación profesional (Capacitación técnica)',
    categoria: 'Diseño, Capacitación y Otros',
    usoMovida: 'Capacitación en uso de ERP/WMS, talleres técnicos y onboarding',
    unidadSugerida: 'E48',
  },
  {
    clave: '81111503',
    descripcion: 'Diseño de sistemas de cómputo',
    categoria: 'Diseño, Capacitación y Otros',
    usoMovida: 'Arquitectura de software, prototipos y levantamiento técnico',
    unidadSugerida: 'E48',
  },
];

export const SAT_CLAVES_UNIDAD = [
  { clave: 'E48', nombre: 'Unidad de servicio', abrev: 'Servicio', detalle: 'Recomendada para proyectos, igualas y servicios digitales' },
  { clave: 'E51', nombre: 'Trabajo', abrev: 'Trabajo', detalle: 'Trabajos, desarrollos, intervenciones o entregables cerrados' },
  { clave: 'ACT', nombre: 'Actividad', abrev: 'Actividad', detalle: 'Entregables, campañas o actividades específicas' },
  { clave: 'HUR', nombre: 'Hora', abrev: 'Hora', detalle: 'Consultoría, soporte o desarrollo cobrado por hora' },
  { clave: 'DAY', nombre: 'Día', abrev: 'Día', detalle: 'Jornadas de consultoría o soporte' },
  { clave: 'MON', nombre: 'Mes', abrev: 'Mes', detalle: 'Mensualidades / suscripciones' },
  { clave: 'H87', nombre: 'Pieza', abrev: 'Pieza', detalle: 'Equipos físicos, licencias unitarias o hardware' },
  { clave: 'XUN', nombre: 'Unidad', abrev: 'Unidad', detalle: 'Cantidad unitaria genérica' },
  { clave: 'C62', nombre: 'Uno', abrev: 'Cantidad', detalle: 'Cantidad / unidad sin medida física específica' },
] as const;

export const SAT_OBJETO_IMP = [
  { clave: '02', descripcion: 'Sí objeto de impuesto (aplica IVA 16%)' },
  { clave: '01', descripcion: 'No objeto de impuesto (sin desglose de IVA)' },
  { clave: '03', descripcion: 'Sí objeto del impuesto y no obligado al desglose' },
  { clave: '04', descripcion: 'Sí objeto del impuesto y no causa impuesto' },
] as const;

export const SAT_EXPORTACION = [
  { clave: '01', descripcion: '01 - No aplica (Operación nacional MX)' },
  { clave: '02', descripcion: '02 - Definitiva con clave A1' },
  { clave: '04', descripcion: '04 - Definitiva con clave distinta a A1 (Servicios al extranjero)' },
] as const;

export interface SatRegimenFiscal {
  clave: string;
  descripcion: string;
  tipo: 'MORAL' | 'FISICA' | 'AMBOS';
}

export const SAT_REGIMENES_FISCALES: SatRegimenFiscal[] = [
  { clave: '601', descripcion: 'General de Ley Personas Morales', tipo: 'MORAL' },
  { clave: '603', descripcion: 'Personas Morales con Fines no Lucrativos', tipo: 'MORAL' },
  { clave: '605', descripcion: 'Sueldos y Salarios e Ingresos Asimilados a Salarios', tipo: 'FISICA' },
  { clave: '606', descripcion: 'Arrendamiento', tipo: 'FISICA' },
  { clave: '607', descripcion: 'Régimen de Enajenación o Adquisición de Bienes', tipo: 'FISICA' },
  { clave: '608', descripcion: 'Demás ingresos', tipo: 'FISICA' },
  { clave: '610', descripcion: 'Residentes en el Extranjero sin Establecimiento Permanente en México', tipo: 'AMBOS' },
  { clave: '611', descripcion: 'Ingresos por Dividendos (socios y accionistas)', tipo: 'FISICA' },
  { clave: '612', descripcion: 'Personas Físicas con Actividades Empresariales y Profesionales', tipo: 'FISICA' },
  { clave: '614', descripcion: 'Ingresos por intereses', tipo: 'FISICA' },
  { clave: '616', descripcion: 'Sin obligaciones fiscales (Público en General)', tipo: 'FISICA' },
  { clave: '620', descripcion: 'Sociedades Cooperativas de Producción', tipo: 'MORAL' },
  { clave: '621', descripcion: 'Incorporación Fiscal (RIF)', tipo: 'FISICA' },
  { clave: '622', descripcion: 'Actividades Agrícolas, Ganaderas, Silvícolas y Pesqueras', tipo: 'AMBOS' },
  { clave: '623', descripcion: 'Opcional para Grupos de Sociedades', tipo: 'MORAL' },
  { clave: '624', descripcion: 'Coordinados', tipo: 'MORAL' },
  { clave: '625', descripcion: 'Actividades Empresariales a través de Plataformas Tecnológicas', tipo: 'FISICA' },
  { clave: '626', descripcion: 'Régimen Simplificado de Confianza (RESICO)', tipo: 'AMBOS' },
];

export interface SatUsoCfdi {
  clave: string;
  descripcion: string;
  /** Regímenes fiscales válidos según matriz oficial c_UsoCFDI del SAT (Anexo 20 v4.0) */
  regimenesCompatibles: string[];
}

const REGIMENES_G_I = ['601', '603', '606', '612', '620', '621', '622', '623', '624', '625', '626'];
const TODOS_REGIMENES = SAT_REGIMENES_FISCALES.map((r) => r.clave);

export const SAT_USOS_CFDI: SatUsoCfdi[] = [
  { clave: 'G03', descripcion: 'Gastos en general', regimenesCompatibles: REGIMENES_G_I },
  { clave: 'G01', descripcion: 'Adquisición de mercancías', regimenesCompatibles: REGIMENES_G_I },
  { clave: 'G02', descripcion: 'Devoluciones, descuentos o bonificaciones', regimenesCompatibles: [...REGIMENES_G_I, '616'] },
  { clave: 'I04', descripcion: 'Equipo de cómputo y accesorios', regimenesCompatibles: REGIMENES_G_I },
  { clave: 'I02', descripcion: 'Mobiliario y equipo de oficina por inversiones', regimenesCompatibles: REGIMENES_G_I },
  { clave: 'I06', descripcion: 'Comunicaciones telefónicas', regimenesCompatibles: REGIMENES_G_I },
  { clave: 'I08', descripcion: 'Otra maquinaria y equipo', regimenesCompatibles: REGIMENES_G_I },
  { clave: 'S01', descripcion: 'Sin efectos fiscales (Público general / extranjero / sin deducción)', regimenesCompatibles: TODOS_REGIMENES },
];

export const SAT_FORMAS_PAGO = [
  { clave: '03', descripcion: 'Transferencia electrónica de fondos (SPEI)' },
  { clave: '99', descripcion: 'Por definir (Obligatorio cuando Método = PPD)' },
  { clave: '04', descripcion: 'Tarjeta de crédito' },
  { clave: '28', descripcion: 'Tarjeta de débito' },
  { clave: '31', descripcion: 'Intermediario pagos (PayPal / Stripe / Mercado Pago)' },
  { clave: '01', descripcion: 'Efectivo' },
  { clave: '02', descripcion: 'Cheque nominativo' },
  { clave: '17', descripcion: 'Compensación' },
  { clave: '30', descripcion: 'Aplicación de anticipos' },
] as const;

export const SAT_METODOS_PAGO = [
  { clave: 'PUE', descripcion: 'PUE - Pago en una sola exhibición (pagado o se paga este mes)' },
  { clave: 'PPD', descripcion: 'PPD - Pago en parcialidades o diferido (requiere Complemento REP)' },
] as const;

/**
 * Normaliza la Razón Social conforme a la regla estricta del SAT CFDI 4.0:
 * MAYÚSCULAS, sin régimen societario al final (S.A. de C.V., S. de R.L. de C.V., S.C., etc.)
 * y sin espacios duplicados.
 */
export function normalizeLegalNameForSAT(raw: string | null | undefined): string {
  if (!raw) return '';
  let clean = raw.trim().toUpperCase().replace(/\s+/g, ' ');
  // Quitar sufijos societarios comunes al final (con o sin puntos / comas)
  const suffixPatterns = [
    /,?\s+S\.?\s*A\.?\s*P\.?\s*I\.?\s*DE\s+C\.?\s*V\.?$/i,
    /,?\s+S\.?\s*DE\s+R\.?\s*L\.?\s*DE\s+C\.?\s*V\.?$/i,
    /,?\s+S\.?\s*A\.?\s*DE\s+C\.?\s*V\.?$/i,
    /,?\s+S\.?\s*A\.?\s*S\.?\s*DE\s+C\.?\s*V\.?$/i,
    /,?\s+S\.?\s*C\.?\s*DE\s+R\.?\s*L\.?$/i,
    /,?\s+S\.?\s*A\.?\s*B\.?\s*DE\s+C\.?\s*V\.?$/i,
    /,?\s+S\.?\s*A\.?\s*S\.?$/i,
    /,?\s+S\.?\s*A\.?$/i,
    /,?\s+S\.?\s*C\.?$/i,
    /,?\s+A\.?\s*C\.?$/i,
  ];
  for (const rx of suffixPatterns) {
    clean = clean.replace(rx, '');
  }
  return clean.trim();
}

export function hasCorporateSuffixWarning(raw: string | null | undefined): boolean {
  if (!raw) return false;
  return normalizeLegalNameForSAT(raw) !== raw.trim().toUpperCase().replace(/\s+/g, ' ');
}

/**
 * Sugiere la clave SAT oficial más precisa según el nombre/descripción del servicio de Movida TCI.
 */
export function suggestSatKeyForDescription(text: string | null | undefined): {
  clave_prod_serv: string;
  clave_unidad: string;
  objeto_imp: string;
} {
  const s = (text || '').toLowerCase();
  if (/google\s*ads|meta\s*ads|facebook\s*ads|instagram\s*ads|tiktok\s*ads|pauta|campa[ñn]a\s*(de\s*)?ads|publicidad\s*en\s*internet/.test(s)) {
    return { clave_prod_serv: '82101603', clave_unidad: 'E48', objeto_imp: '02' };
  }
  if (/redes\s*sociales|community|social\s*media|marketing\s*digital|agencia\s*de\s*publicidad|contenido\s*redes/.test(s)) {
    return { clave_prod_serv: '82101800', clave_unidad: 'E48', objeto_imp: '02' };
  }
  if (/publicidad|relaciones\s*p[úu]blicas/.test(s)) {
    return { clave_prod_serv: '80141627', clave_unidad: 'E48', objeto_imp: '02' };
  }
  if (/hosting|backup|respaldo|servidor|vps|cloud|devops|dominio|ssl/.test(s)) {
    return { clave_prod_serv: '81112101', clave_unidad: 'E48', objeto_imp: '02' };
  }
  if (/landing|dise[ñn]o\s*(de\s*)?(sitio|p[áa]gina)?\s*web|servicio\s*web|sitio\s*web/.test(s)) {
    return { clave_prod_serv: '81112103', clave_unidad: 'E48', objeto_imp: '02' };
  }
  if (/desarrollo\s*web|app\s*web|portal|ecommerce|tienda\s*en\s*l[íi]nea|aplicaci[óo]n\s*web/.test(s)) {
    return { clave_prod_serv: '81111509', clave_unidad: 'E48', objeto_imp: '02' };
  }
  if (/wms|erp|crm|desarrollo\s*(a\s*la\s*medida|de\s*software)|software|sistema|api|agente\s*ia|automatizaci[óo]n/.test(s)) {
    return { clave_prod_serv: '81111500', clave_unidad: 'E48', objeto_imp: '02' };
  }
  if (/formateo|windows|ofim[áa]tica|hardware|equipo\s*de\s*c[óo]mputo/.test(s)) {
    return { clave_prod_serv: '81111812', clave_unidad: 'E48', objeto_imp: '02' };
  }
  if (/soporte|mantenimiento|p[óo]liza|mesa\s*de\s*ayuda|bug|incidencia|jira|lexlatin/.test(s)) {
    return { clave_prod_serv: '81112200', clave_unidad: 'E48', objeto_imp: '02' };
  }
  if (/consultor|consilting|salesforce|experto\s*(bd|bi|dev)|asesor[íi]a|staffing|horas\s*dev/.test(s)) {
    const isHourly = /experto\s*(bd|bi|dev)|hora|staffing/.test(s);
    return { clave_prod_serv: '80101507', clave_unidad: isHourly ? 'HUR' : 'E48', objeto_imp: '02' };
  }
  if (/dise[ñn]o\s*gr[áa]fico|logo|branding|identidad/.test(s)) {
    return { clave_prod_serv: '82141502', clave_unidad: 'E48', objeto_imp: '02' };
  }
  if (/capacitaci[óo]n|curso|taller|entrenamiento/.test(s)) {
    return { clave_prod_serv: '86101700', clave_unidad: 'E48', objeto_imp: '02' };
  }
  return { clave_prod_serv: '81111500', clave_unidad: 'E48', objeto_imp: '02' };
}

export function getSatProdServLabel(clave: string | null | undefined): string {
  if (!clave) return 'Sin clave SAT';
  const match = SAT_CLAVES_PROD_SERV.find((c) => c.clave === clave);
  return match ? `${match.clave} — ${match.descripcion}` : `${clave} (Clave SAT personalizada)`;
}

export function getSatUnitName(clave: string | null | undefined): string {
  const match = SAT_CLAVES_UNIDAD.find((u) => u.clave === clave);
  return match ? match.nombre : 'Unidad de servicio';
}

export function getSatUnitShortLabel(clave: string | null | undefined): string {
  const match = SAT_CLAVES_UNIDAD.find((u) => u.clave === clave);
  return match ? `${match.clave} · ${match.abrev}` : clave || 'E48 · Servicio';
}

/**
 * Mapea un método/fuente de pago del ERP (PayPal, Transferencia, Stripe, Tarjeta, etc.)
 * a la clave oficial c_FormaPago del SAT (nunca devuelve '99' para pagos reales).
 */
export function mapFormaPagoTextToSat(texto: string | null | undefined): string {
  const s = (texto || '').toLowerCase();
  if (/^\d{2}$/.test(s.trim()) && s.trim() !== '99') return s.trim();
  if (/paypal|stripe|mercado\s*pago|intermediario|conekta|openpay|clip/.test(s)) return '31';
  if (/d[ée]bito/.test(s)) return '28';
  if (/cr[ée]dito|tarjeta/.test(s)) return '04';
  if (/efectivo|cash/.test(s)) return '01';
  if (/cheque/.test(s)) return '02';
  if (/compensaci[óo]n/.test(s)) return '17';
  if (/anticipo/.test(s)) return '30';
  return '03'; // Transferencia electrónica de fondos (SPEI / Banco / Zelle)
}

/**
 * Mapea el texto de Régimen Fiscal que aparece en una Constancia de Situación Fiscal (CSF)
 * al código oficial SAT de 3 dígitos (601, 612, 626, etc.).
 */
export function mapRegimenTextToSatCode(texto: string | null | undefined): string | null {
  if (!texto) return null;
  const trimmed = texto.trim();
  const codeMatch = trimmed.match(/\b(60[135678]|61[012456]|62[0123456])\b/);
  if (codeMatch) return codeMatch[1];

  const norm = trimmed
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');

  if (norm.includes('simplificado de confianza') || norm.includes('resico')) return '626';
  if (norm.includes('general de ley personas morales')) return '601';
  if (norm.includes('fines no lucrativos')) return '603';
  if (norm.includes('sueldos y salarios') || norm.includes('asimilados a salarios')) return '605';
  if (norm.includes('arrendamiento')) return '606';
  if (norm.includes('enajenacion o adquisicion de bienes')) return '607';
  if (norm.includes('demas ingresos')) return '608';
  if (norm.includes('residentes en el extranjero')) return '610';
  if (norm.includes('dividendos')) return '611';
  if (norm.includes('actividades empresariales y profesionales')) return '612';
  if (norm.includes('intereses')) return '614';
  if (norm.includes('premios')) return '615';
  if (norm.includes('sin obligaciones fiscales')) return '616';
  if (norm.includes('cooperativas de produccion')) return '620';
  if (norm.includes('incorporacion fiscal')) return '621';
  if (norm.includes('agricolas') || norm.includes('ganaderas') || norm.includes('silvicolas')) return '622';
  if (norm.includes('grupos de sociedades')) return '623';
  if (norm.includes('coordinados')) return '624';
  if (norm.includes('plataformas tecnologicas')) return '625';
  return null;
}

export function isUsoCompatibleWithRegimen(usoCfdi: string, regimenFiscal: string): boolean {
  const uso = SAT_USOS_CFDI.find((u) => u.clave === usoCfdi);
  if (!uso) return true;
  return uso.regimenesCompatibles.includes(regimenFiscal);
}

export function getCompatibleUsosForRegimen(regimenFiscal: string): SatUsoCfdi[] {
  const matches = SAT_USOS_CFDI.filter((u) => u.regimenesCompatibles.includes(regimenFiscal));
  return matches.length > 0 ? matches : SAT_USOS_CFDI;
}

export interface Cfdi40ValidationInput {
  rfc: string | null | undefined;
  razon_social: string | null | undefined;
  codigo_postal: string | null | undefined;
  regimen_fiscal: string;
  uso_cfdi: string;
  metodo_pago: string;
  forma_pago: string;
  moneda?: string;
  tipo_cambio?: number | null;
  items: Array<{
    descripcion: string;
    cantidad: number;
    precio_unitario: number;
    clave_prod_serv: string;
    clave_unidad: string;
    objeto_imp: string;
  }>;
}

export interface Cfdi40ValidationResult {
  valid: boolean;
  errors: string[];
  warnings: string[];
  normalizedLegalName: string;
}

const RFC_REGEX = /^([A-ZÑ&]{3,4})(\d{2})(0[1-9]|1[0-2])(0[1-9]|[12]\d|3[01])[A-Z\d]{2}[A\d]$/i;

export function validateCfdi40Payload(input: Cfdi40ValidationInput): Cfdi40ValidationResult {
  const errors: string[] = [];
  const warnings: string[] = [];

  const rfc = (input.rfc || '').trim().toUpperCase();
  const cp = (input.codigo_postal || '').trim();
  const normalizedLegalName = normalizeLegalNameForSAT(input.razon_social);

  // 1. RFC Receptor
  if (!rfc) {
    errors.push('Falta el RFC del receptor.');
  } else if (!RFC_REGEX.test(rfc)) {
    errors.push(`El RFC "${rfc}" no tiene un formato válido del SAT (12 caracteres Moral o 13 Física).`);
  }

  // 2. Razón Social (CFDI 4.0)
  if (!normalizedLegalName) {
    errors.push('Falta la Razón Social / Nombre fiscal del receptor.');
  } else if (hasCorporateSuffixWarning(input.razon_social)) {
    warnings.push(
      `En CFDI 4.0 el nombre fiscal va sin régimen societario: se enviará como "${normalizedLegalName}".`
    );
  }

  // 3. Código Postal (DomicilioFiscalReceptor)
  if (!cp) {
    errors.push('Falta el Código Postal fiscal del receptor (5 dígitos de la Constancia de Situación Fiscal).');
  } else if (!/^\d{5}$/.test(cp)) {
    errors.push(`El Código Postal "${cp}" debe tener exactamente 5 dígitos numéricos.`);
  }

  // 4. Reglas especiales RFC genérico / extranjero
  if (rfc === 'XAXX010101000' || rfc === 'XEXX010101000') {
    if (input.regimen_fiscal !== '616') {
      errors.push(`Para RFC genérico/extranjero (${rfc}), el Régimen Fiscal obligatorio es "616 - Sin obligaciones fiscales".`);
    }
    if (input.uso_cfdi !== 'S01') {
      errors.push(`Para RFC genérico/extranjero (${rfc}), el Uso de CFDI obligatorio es "S01 - Sin efectos fiscales".`);
    }
  }

  // 5. Compatibilidad Régimen Fiscal ↔ Uso CFDI
  if (!input.regimen_fiscal) {
    errors.push('Selecciona el Régimen Fiscal del receptor.');
  }
  if (!input.uso_cfdi) {
    errors.push('Selecciona el Uso de CFDI.');
  } else if (input.uso_cfdi === 'P01') {
    errors.push('El Uso de CFDI "P01 - Por definir" fue eliminado en CFDI 4.0. Usa "G03" o "S01".');
  } else if (input.uso_cfdi === 'CP01') {
    errors.push('"CP01 - Pagos" aplica únicamente a Complementos de Pago (REP), no a facturas de ingreso.');
  } else if (input.regimen_fiscal && !isUsoCompatibleWithRegimen(input.uso_cfdi, input.regimen_fiscal)) {
    errors.push(
      `El Uso de CFDI "${input.uso_cfdi}" no es compatible con el Régimen Fiscal "${input.regimen_fiscal}" según el catálogo SAT CFDI 4.0.`
    );
  }

  // 6. Reglas Método de Pago ↔ Forma de Pago
  if (input.metodo_pago === 'PPD' && input.forma_pago !== '99') {
    errors.push('Con Método de Pago PPD (diferido/parcialidades), la Forma de Pago DEBE ser "99 - Por definir".');
  }
  if (input.metodo_pago === 'PUE' && input.forma_pago === '99') {
    errors.push('Con Método de Pago PUE (una sola exhibición), la Forma de Pago NO puede ser "99 - Por definir". Selecciona 03 (Transferencia), 04/28 (Tarjeta), 31 (Intermediario), etc.');
  }
  if (input.metodo_pago === 'PPD') {
    warnings.push('Recuerda: al recibir el pago de un CFDI PPD deberás emitir su Complemento de Pago (REP).');
  }

  // 7. Moneda USD requiere Tipo de Cambio
  if (input.moneda === 'USD' && (!input.tipo_cambio || input.tipo_cambio <= 0)) {
    errors.push('Para timbrar un CFDI en USD debes indicar el Tipo de Cambio (DOF) en MXN.');
  }

  // 8. Validación concepto por concepto
  if (!input.items || input.items.length === 0) {
    errors.push('La factura debe contener al menos un concepto para timbrar.');
  } else {
    input.items.forEach((item, idx) => {
      const label = `Concepto #${idx + 1} (${item.descripcion?.slice(0, 32) || 'Sin nombre'})`;
      if (!item.descripcion?.trim()) {
        errors.push(`${label}: falta la descripción.`);
      }
      if (!item.cantidad || item.cantidad <= 0) {
        errors.push(`${label}: la cantidad debe ser mayor a 0.`);
      }
      if (item.precio_unitario == null || item.precio_unitario <= 0) {
        errors.push(`${label}: el precio unitario debe ser mayor a 0.`);
      }
      const key = (item.clave_prod_serv || '').trim();
      if (!/^\d{8}$/.test(key)) {
        errors.push(`${label}: la Clave SAT "${key || 'vacía'}" debe tener exactamente 8 dígitos numéricos (c_ClaveProdServ).`);
      }
      if (!item.clave_unidad?.trim()) {
        errors.push(`${label}: falta la Clave de Unidad SAT (ej. E48 o HUR).`);
      }
      if (!['01', '02', '03', '04'].includes(item.objeto_imp)) {
        errors.push(`${label}: Objeto de Impuesto inválido (debe ser 01, 02, 03 o 04).`);
      }
    });
  }

  return {
    valid: errors.length === 0,
    errors,
    warnings,
    normalizedLegalName,
  };
}
