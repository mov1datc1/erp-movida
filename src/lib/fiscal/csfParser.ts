import 'server-only';

import { getOpenAIClient } from '@/lib/openaiClient';
import {
  SAT_REGIMENES_FISCALES,
  mapRegimenTextToSatCode,
  normalizeLegalNameForSAT,
} from '@/lib/fiscal/satCatalogos';

export interface CsfRegimenDetectado {
  clave: string;
  descripcion: string;
  fecha_inicio?: string | null;
}

export interface CsfExtractedData {
  rfc: string;
  razon_social: string;
  razon_social_original: string;
  regimen_capital: string | null;
  tipo_persona: 'MORAL' | 'FISICA';
  codigo_postal: string;
  regimen_fiscal: string;
  regimenes_detectados: CsfRegimenDetectado[];
  direccion: string;
  colonia: string;
  ciudad: string;
  estatus_sat: string;
  id_cif: string | null;
  correo_constancia: string | null;
  verificado_sat_qr?: boolean;
  cp_pdf_original?: string | null;
  aviso_sat_qr?: string | null;
}

interface SatQrLiveData {
  razon_social: string | null;
  codigo_postal: string | null;
  estatus_sat: string | null;
  direccion: string | null;
  colonia: string | null;
  ciudad: string | null;
  regimenes: string[];
}

function decodeHtmlEntities(raw: string): string {
  return raw
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&nbsp;/gi, ' ')
    .replace(/&#(\d+);/g, (_, dec) => String.fromCharCode(Number(dec)))
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Consulta en tiempo real el Validador QR oficial del SAT usando el idCIF + RFC de la constancia.
 * Esto garantiza obtener el Código Postal, Razón Social, Estatus y Régimen VIGENTES al día de hoy
 * incluso si el cliente envió un PDF de CSF de meses o años anteriores.
 * Nunca lanza error: si el SAT no responde en 4.5s, devuelve null y se usan los datos del PDF.
 */
async function fetchLiveSatQrData(idCif: string, rfc: string): Promise<SatQrLiveData | null> {
  const cleanIdCif = idCif.replace(/\D/g, '');
  const cleanRfc = rfc.toUpperCase().replace(/[^A-ZÑ&0-9]/g, '');
  if (!cleanIdCif || cleanIdCif.length < 6 || cleanRfc.length < 12) return null;

  try {
    const url = `https://siat.sat.gob.mx/app/qr/faces/pages/mobile/validadorqr.jsf?D1=10&D2=1&D3=${encodeURIComponent(`${cleanIdCif}_${cleanRfc}`)}`;
    const res = await fetch(url, {
      method: 'GET',
      cache: 'no-store',
      signal: AbortSignal.timeout(4500),
      headers: {
        'User-Agent': 'Mozilla/5.0 (compatible; MovidaERP/1.0)',
        Accept: 'text/html,application/xhtml+xml',
      },
    });
    if (!res.ok) return null;
    const html = await res.text();
    if (!html || !html.toUpperCase().includes(cleanRfc)) return null;

    const pairs: Array<{ label: string; value: string }> = [];
    const rowRe = /<td[^>]*>\s*<span[^>]*>([^<]+)<\/span>\s*<\/td>\s*<td[^>]*>([^<]*)<\/td>/gi;
    let m: RegExpExecArray | null;
    while ((m = rowRe.exec(html)) !== null) {
      const label = decodeHtmlEntities(m[1]).replace(/:$/, '').trim();
      const value = decodeHtmlEntities(m[2]).trim();
      if (label) pairs.push({ label, value });
    }
    if (pairs.length === 0) return null;

    const norm = (s: string) =>
      s
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase();

    const getVal = (prefix: string) => {
      const target = norm(prefix);
      const found = pairs.find((p) => norm(p.label) === target || norm(p.label).startsWith(target));
      return found?.value || '';
    };

    const cpRaw = getVal('CP').replace(/\D/g, '').slice(0, 5);
    const cp = /^\d{5}$/.test(cpRaw) ? cpRaw : null;

    const moralName = getVal('Denominacion o Razon Social');
    const fisicaParts = [getVal('Nombre'), getVal('Apellido Paterno'), getVal('Apellido Materno')].filter(Boolean);
    const razonRaw = moralName || (fisicaParts.length > 0 ? fisicaParts.join(' ') : '');
    const razonSocial = razonRaw ? normalizeLegalNameForSAT(razonRaw) || razonRaw.toUpperCase() : null;

    const estatusRaw = getVal('Situacion del contribuyente').toUpperCase();
    const estatusSat = estatusRaw || null;

    const tipoVial = getVal('Tipo de vialidad');
    const nomVial = getVal('Nombre de la vialidad');
    const numExt = getVal('Numero exterior');
    const numInt = getVal('Numero interior');
    const dirParts = [
      [tipoVial, nomVial].filter(Boolean).join(' '),
      numExt ? `#${numExt}` : '',
      numInt ? `Int. ${numInt}` : '',
    ].filter(Boolean);
    const direccion = dirParts.length > 0 ? dirParts.join(' ').trim() : null;

    const colonia = getVal('Colonia') || null;
    const municipio = getVal('Municipio o delegacion');
    const entidad = getVal('Entidad Federativa');
    const ciudadParts = [municipio, entidad].filter(Boolean);
    const ciudad =
      ciudadParts.length === 2 && ciudadParts[0].toLowerCase() === ciudadParts[1].toLowerCase()
        ? ciudadParts[0]
        : ciudadParts.length > 0
          ? ciudadParts.join(', ')
          : null;

    const regimenes = pairs
      .filter((p) => norm(p.label) === 'regimen' && p.value)
      .map((p) => p.value);

    return {
      razon_social: razonSocial,
      codigo_postal: cp,
      estatus_sat: estatusSat,
      direccion,
      colonia,
      ciudad,
      regimenes,
    };
  } catch (err) {
    console.warn('[CSF SAT QR] Verificación en vivo omitida (fallback a PDF):', (err as Error)?.message);
    return null;
  }
}

const CSF_SYSTEM_PROMPT = `Eres un experto fiscalista del SAT México especializado en leer Constancias de Situación Fiscal (CSF) oficiales del SAT (CFDI 4.0).
Analiza el PDF o imagen de la Constancia de Situación Fiscal y devuelve ÚNICAMENTE un objeto JSON válido con la siguiente estructura exacta:

{
  "rfc": "string (12 caracteres para Persona Moral o 13 para Persona Física, en MAYÚSCULAS sin espacios ni guiones)",
  "tipo_persona": "MORAL" | "FISICA",
  "razon_social_original": "string (Si es Persona Moral: el valor exacto de 'Denominación/Razón Social' SIN el 'Régimen Capital'. Si es Persona Física: 'Nombre(s) Primer Apellido Segundo Apellido' en MAYÚSCULAS)",
  "regimen_capital": "string | null (ej. 'SOCIEDAD ANONIMA DE CAPITAL VARIABLE', 'S.A. DE C.V.', o null si es Persona Física)",
  "codigo_postal": "string (exactamente 5 dígitos del campo 'Código Postal' en Datos del domicilio registrado)",
  "estatus_sat": "string (valor de 'Estatus en el padrón', ej. 'ACTIVO', 'SUSPENDIDO', 'REACTIVADO', 'CANCELADO')",
  "id_cif": "string | null (valor del campo idCIF si aparece)",
  "correo_constancia": "string | null (correo electrónico si aparece en Datos de Ubicación)",
  "calle": "string (Tipo de Vialidad + Nombre de Vialidad, ej. 'CALLE ILLINOIS' o 'AV REFORMA')",
  "num_exterior": "string | null",
  "num_interior": "string | null",
  "colonia": "string (Nombre de la Colonia)",
  "municipio": "string (Nombre del Municipio o Demarcación Territorial)",
  "entidad": "string (Nombre de la Entidad Federativa, ej. 'CIUDAD DE MEXICO', 'JALISCO')",
  "regimenes": [
    {
      "nombre": "string (nombre exacto del régimen que aparece en la sección 'Regímenes:' sin fecha de fin / vigente)",
      "clave_sat": "string | null (código de 3 dígitos si lo identificas: 601, 603, 605, 606, 612, 616, 621, 625, 626, etc.)",
      "fecha_inicio": "string | null (DD/MM/YYYY)"
    }
  ]
}

REGLAS CRÍTICAS SAT CFDI 4.0:
1. En Persona Moral, el campo "Denominación/Razón Social" viene separado del campo "Régimen Capital" (ej. Denominación: "DESTILOMX", Régimen Capital: "SOCIEDAD ANONIMA DE CAPITAL VARIABLE"). NO pegues el régimen capital a razon_social_original.
2. En Persona Física, concatena Nombre(s) + Primer Apellido + Segundo Apellido en orden natural y MAYÚSCULAS.
3. En "regimenes", incluye SOLO regímenes activos (los que NO tienen Fecha Fin, o si todos tienen, los más recientes). Ordena poniendo primero el régimen principal empresarial/profesional (601, 612, 626, 603, 625, 606, 605).
4. Si el documento NO es una Constancia de Situación Fiscal o no contiene RFC legible, devuelve {"error": "No se detectó una Constancia de Situación Fiscal válida del SAT."}.`;

/**
 * Extrae y normaliza los datos fiscales de una Constancia de Situación Fiscal (PDF o imagen)
 * usando GPT-4o-mini multimodal + normalización determinística SAT CFDI 4.0.
 */
export async function parseCsfDocument(params: {
  fileBase64: string;
  mimeType: string;
  filename?: string;
}): Promise<CsfExtractedData> {
  const { client } = await getOpenAIClient();
  const isImage = params.mimeType.startsWith('image/');
  const dataUrl = params.fileBase64.startsWith('data:')
    ? params.fileBase64
    : `data:${params.mimeType};base64,${params.fileBase64}`;

  const contentPart = isImage
    ? {
        type: 'image_url' as const,
        image_url: { url: dataUrl, detail: 'high' as const },
      }
    : ({
        type: 'file',
        file: {
          filename: params.filename || 'constancia_situacion_fiscal.pdf',
          file_data: dataUrl,
        },
      } as unknown as { type: 'text'; text: string });

  const response = await client.chat.completions.create({
    model: 'gpt-4o-mini',
    response_format: { type: 'json_object' },
    temperature: 0.05,
    messages: [
      { role: 'system', content: CSF_SYSTEM_PROMPT },
      {
        role: 'user',
        content: [
          {
            type: 'text',
            text: `Extrae todos los datos fiscales CFDI 4.0 de esta Constancia de Situación Fiscal (${params.filename || 'CSF.pdf'}).`,
          },
          contentPart,
        ],
      },
    ],
  });

  const rawJson = response.choices[0]?.message?.content || '{}';
  let parsed: any;
  try {
    parsed = JSON.parse(rawJson);
  } catch {
    throw new Error('No se pudo interpretar la respuesta al leer la Constancia de Situación Fiscal.');
  }

  if (parsed.error) {
    throw new Error(parsed.error);
  }

  const rfc = String(parsed.rfc || '')
    .toUpperCase()
    .replace(/[^A-ZÑ&0-9]/g, '')
    .trim();

  if (rfc.length < 12 || rfc.length > 13) {
    throw new Error(
      `No se encontró un RFC válido (12 o 13 caracteres) en el archivo "${params.filename || 'CSF'}". Verifica que sea una Constancia de Situación Fiscal del SAT.`
    );
  }

  const tipoPersona: 'MORAL' | 'FISICA' =
    rfc.length === 12 ? 'MORAL' : parsed.tipo_persona === 'MORAL' ? 'MORAL' : 'FISICA';

  const razonOriginal = String(parsed.razon_social_original || '').trim();
  const razonNormalizada = normalizeLegalNameForSAT(razonOriginal);
  const cpDigits = String(parsed.codigo_postal || '').replace(/\D/g, '').slice(0, 5);

  // Mapear regímenes detectados a claves SAT oficiales de 3 dígitos
  const rawRegimenes = Array.isArray(parsed.regimenes) ? parsed.regimenes : [];
  const seenCodes = new Set<string>();
  const regimenesDetectados: CsfRegimenDetectado[] = [];

  for (const reg of rawRegimenes) {
    const code =
      mapRegimenTextToSatCode(reg?.clave_sat) ||
      mapRegimenTextToSatCode(reg?.nombre);
    if (code && !seenCodes.has(code)) {
      seenCodes.add(code);
      const oficial = SAT_REGIMENES_FISCALES.find((r) => r.clave === code);
      regimenesDetectados.push({
        clave: code,
        descripcion: oficial?.descripcion || String(reg?.nombre || code),
        fecha_inicio: reg?.fecha_inicio || null,
      });
    }
  }

  // Priorizar régimen empresarial si el contribuyente tiene varios (ej. 605 + 612 o 626)
  const priorityOrder = tipoPersona === 'MORAL'
    ? ['601', '626', '603', '620', '622', '623', '624']
    : ['612', '626', '625', '621', '606', '605', '616'];

  regimenesDetectados.sort((a, b) => {
    const ia = priorityOrder.indexOf(a.clave);
    const ib = priorityOrder.indexOf(b.clave);
    return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib);
  });

  const regimenPrincipal =
    regimenesDetectados[0]?.clave || (tipoPersona === 'MORAL' ? '601' : '612');

  // Construir dirección limpia
  const calleParts = [
    String(parsed.calle || '').trim(),
    parsed.num_exterior ? `#${String(parsed.num_exterior).trim()}` : '',
    parsed.num_interior ? `Int. ${String(parsed.num_interior).trim()}` : '',
  ].filter(Boolean);

  const ciudadParts = [
    String(parsed.municipio || '').trim(),
    String(parsed.entidad || '').trim(),
  ].filter(Boolean);

  const ciudadUnica =
    ciudadParts.length === 2 && ciudadParts[0].toLowerCase() === ciudadParts[1].toLowerCase()
      ? ciudadParts[0]
      : ciudadParts.join(', ');

  const idCif = parsed.id_cif ? String(parsed.id_cif).trim() : null;
  let finalRazon = razonNormalizada || razonOriginal.toUpperCase();
  let finalCp = cpDigits;
  let finalDireccion = calleParts.join(' ').trim();
  let finalColonia = String(parsed.colonia || '').trim();
  let finalCiudad = ciudadUnica.trim();
  let finalEstatus = String(parsed.estatus_sat || 'ACTIVO').toUpperCase().trim();
  let finalRegimen = regimenPrincipal;
  let verificadoSatQr = false;
  let cpPdfOriginal: string | null = null;
  let avisoSatQr: string | null = null;

  // Verificación automática en vivo contra el Validador QR oficial del SAT (si la CSF tiene idCIF)
  if (idCif) {
    const liveSat = await fetchLiveSatQrData(idCif, rfc);
    if (liveSat) {
      verificadoSatQr = true;
      const cambios: string[] = [];

      if (liveSat.codigo_postal && liveSat.codigo_postal !== finalCp) {
        cpPdfOriginal = finalCp || null;
        cambios.push(`C.P. actualizado de ${finalCp || 'vacío'} (PDF) → ${liveSat.codigo_postal} (vigente SAT)`);
        finalCp = liveSat.codigo_postal;
      }
      if (liveSat.razon_social && liveSat.razon_social !== finalRazon) {
        cambios.push(`Razón Social ajustada a "${liveSat.razon_social}"`);
        finalRazon = liveSat.razon_social;
      }
      if (liveSat.estatus_sat) {
        if (liveSat.estatus_sat !== finalEstatus) {
          cambios.push(`Estatus SAT: ${liveSat.estatus_sat}`);
        }
        finalEstatus = liveSat.estatus_sat;
      }
      if (liveSat.direccion) finalDireccion = liveSat.direccion;
      if (liveSat.colonia) finalColonia = liveSat.colonia;
      if (liveSat.ciudad) finalCiudad = liveSat.ciudad;

      if (liveSat.regimenes.length > 0) {
        for (const regName of liveSat.regimenes) {
          const code = mapRegimenTextToSatCode(regName);
          if (code && !seenCodes.has(code)) {
            seenCodes.add(code);
            const oficial = SAT_REGIMENES_FISCALES.find((r) => r.clave === code);
            regimenesDetectados.push({
              clave: code,
              descripcion: oficial?.descripcion || regName,
              fecha_inicio: null,
            });
          }
        }
        regimenesDetectados.sort((a, b) => {
          const ia = priorityOrder.indexOf(a.clave);
          const ib = priorityOrder.indexOf(b.clave);
          return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib);
        });
        if (regimenesDetectados[0]?.clave) {
          finalRegimen = regimenesDetectados[0].clave;
        }
      }

      if (cambios.length > 0) {
        avisoSatQr = `Verificado en vivo con SAT QR: ${cambios.join(' · ')}.`;
      }
    }
  }

  return {
    rfc,
    razon_social: finalRazon,
    razon_social_original: razonOriginal,
    regimen_capital: parsed.regimen_capital ? String(parsed.regimen_capital).trim() : null,
    tipo_persona: tipoPersona,
    codigo_postal: finalCp,
    regimen_fiscal: finalRegimen,
    regimenes_detectados: regimenesDetectados,
    direccion: finalDireccion,
    colonia: finalColonia,
    ciudad: finalCiudad,
    estatus_sat: finalEstatus,
    id_cif: idCif,
    correo_constancia: parsed.correo_constancia ? String(parsed.correo_constancia).trim() : null,
    verificado_sat_qr: verificadoSatQr,
    cp_pdf_original: cpPdfOriginal,
    aviso_sat_qr: avisoSatQr,
  };
}
