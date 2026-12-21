import { NextRequest, NextResponse } from 'next/server';
import { revalidatePath } from 'next/cache';
import { createClient } from '@/utils/supabase/server';
import { prisma } from '@/lib/prisma';
import { parseCsfDocument } from '@/lib/fiscal/csfParser';
import { uploadFiscalDocument } from '@/lib/fiscal/storageHelper';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

const ALLOWED_MIME_TYPES = new Set([
  'application/pdf',
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
]);

/**
 * POST /api/fiscal/csf
 * Recibe el PDF (o foto) de una Constancia de Situación Fiscal del SAT, extrae todos los datos
 * CFDI 4.0, archiva el documento en Supabase Storage y opcionalmente los guarda directo en el Cliente.
 */
export async function POST(request: NextRequest) {
  try {
    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) {
      return NextResponse.json({ success: false, error: 'No autorizado' }, { status: 401 });
    }

    const formData = await request.formData();
    const file = formData.get('file') as File | null;
    const clienteId = (formData.get('clienteId') as string | null)?.trim() || null;
    const saveToClient = formData.get('saveToClient') === 'true';

    if (!file) {
      return NextResponse.json(
        { success: false, error: 'Adjunta el archivo PDF o imagen de la Constancia de Situación Fiscal.' },
        { status: 400 }
      );
    }

    if (file.size > 10 * 1024 * 1024) {
      return NextResponse.json(
        { success: false, error: 'El archivo excede el límite de 10 MB.' },
        { status: 400 }
      );
    }

    const mimeType = file.type || (file.name.toLowerCase().endsWith('.pdf') ? 'application/pdf' : 'image/jpeg');
    if (!ALLOWED_MIME_TYPES.has(mimeType)) {
      return NextResponse.json(
        { success: false, error: 'Formato no soportado. Sube un archivo PDF, JPG, PNG o WEBP.' },
        { status: 400 }
      );
    }

    const arrayBuffer = await file.arrayBuffer();
    const buffer = Buffer.from(arrayBuffer);
    const fileBase64 = buffer.toString('base64');

    // 1. Extraer datos fiscales SAT 4.0
    const extracted = await parseCsfDocument({
      fileBase64,
      mimeType,
      filename: file.name,
    });

    // 2. Archivar el archivo original en Supabase Storage
    const ext = mimeType === 'application/pdf' ? 'pdf' : mimeType.split('/')[1] || 'jpg';
    const dateStamp = new Date().toISOString().slice(0, 10).replace(/-/g, '');
    const fileName = `CSF_${extracted.rfc}_${dateStamp}.${ext}`;
    const urlCsf = await uploadFiscalDocument({
      folder: 'csf',
      monthStr: new Date().toISOString().slice(0, 7),
      fileName,
      content: buffer,
      contentType: mimeType,
    });

    // 3. Si hay clienteId y se solicitó guardar, persistir permanentemente en el perfil del cliente
    let savedToClient = false;
    if (clienteId && saveToClient) {
      const existing = await prisma.cliente.findUnique({ where: { id: clienteId } });
      if (existing) {
        await prisma.cliente.update({
          where: { id: clienteId },
          data: {
            rfc_taxid: extracted.rfc,
            razon_social: extracted.razon_social,
            regimen_fiscal: extracted.regimen_fiscal,
            codigo_postal: extracted.codigo_postal || existing.codigo_postal,
            direccion: extracted.direccion || existing.direccion,
            colonia: extracted.colonia || existing.colonia,
            ciudad: extracted.ciudad || existing.ciudad,
            ...(extracted.correo_constancia && !existing.email ? { email: extracted.correo_constancia } : {}),
            ...(urlCsf ? { url_csf: urlCsf } : {}),
            fecha_csf: new Date(),
            estatus_sat: extracted.estatus_sat || 'ACTIVO',
          },
        });
        savedToClient = true;
        revalidatePath('/crm/clientes');
        revalidatePath(`/crm/clientes/${clienteId}`);
        revalidatePath('/crm/facturacion');
      }
    }

    return NextResponse.json({
      success: true,
      data: extracted,
      url_csf: urlCsf,
      savedToClient,
    });
  } catch (error: any) {
    console.error('[CSF Parser] Error procesando constancia:', error);
    return NextResponse.json(
      {
        success: false,
        error: error?.message || 'No se pudo procesar la Constancia de Situación Fiscal.',
      },
      { status: 500 }
    );
  }
}
