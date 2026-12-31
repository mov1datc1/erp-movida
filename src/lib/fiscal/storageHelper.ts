import 'server-only';

import { createClient } from '@supabase/supabase-js';

const BUCKET_NAME = 'documentos-fiscales';

function getSupabaseAdmin() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !serviceKey) return null;
  return createClient(url, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

let bucketChecked = false;

async function ensureBucketExists(supabase: NonNullable<ReturnType<typeof getSupabaseAdmin>>) {
  if (bucketChecked) return;
  try {
    const { data } = await supabase.storage.getBucket(BUCKET_NAME);
    if (!data) {
      await supabase.storage.createBucket(BUCKET_NAME, {
        public: true,
        fileSizeLimit: 15 * 1024 * 1024,
      });
    }
    bucketChecked = true;
  } catch {
    // Puede fallar si ya existe en concurrencia
    bucketChecked = true;
  }
}

export async function uploadFiscalDocument(params: {
  folder: 'emitidas' | 'nacionales' | 'internacionales' | 'comprobantes' | 'csf' | 'complementos' | 'acuses';
  monthStr?: string; // YYYY-MM
  fileName: string;
  content: Buffer;
  contentType: string;
}): Promise<string | null> {
  const supabase = getSupabaseAdmin();
  if (!supabase) return null;

  try {
    await ensureBucketExists(supabase);
    const month = params.monthStr || new Date().toISOString().slice(0, 7);
    const safeName = params.fileName
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-zA-Z0-9._-]/g, '_');
    const storagePath = `${params.folder}/${month}/${safeName}`;

    const { error } = await supabase.storage.from(BUCKET_NAME).upload(storagePath, params.content, {
      contentType: params.contentType,
      upsert: true,
    });

    if (error) {
      console.error('[FiscalStorage] Error subiendo archivo:', error.message);
      return null;
    }

    const { data } = supabase.storage.from(BUCKET_NAME).getPublicUrl(storagePath);
    return data?.publicUrl || null;
  } catch (err) {
    console.error('[FiscalStorage] Excepción subiendo archivo:', err);
    return null;
  }
}
