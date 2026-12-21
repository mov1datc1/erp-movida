import Facturapi from 'facturapi';
import { prisma } from '@/lib/prisma';

export type FacturapiMode = 'test' | 'live';

export interface FacturapiConfigStored {
  live_key?: string;
  test_key?: string;
  mode?: FacturapiMode;
}

export interface FacturapiStatus {
  activa: boolean;
  mode: FacturapiMode;
  hasLiveKey: boolean;
  hasTestKey: boolean;
}

export async function getFacturapiStatus(): Promise<FacturapiStatus> {
  const integracion = await prisma.integracion.findUnique({
    where: { proveedor: 'FACTURAPI' },
  });
  const config = (integracion?.config || {}) as FacturapiConfigStored;
  const hasLiveKey = Boolean(config.live_key?.trim());
  const hasTestKey = Boolean(config.test_key?.trim());

  // Modo explícito configurado por el usuario; si no está definido, prioriza test_key si falta live_key
  let mode: FacturapiMode = config.mode === 'live' ? 'live' : config.mode === 'test' ? 'test' : hasLiveKey ? 'live' : 'test';
  if (mode === 'live' && !hasLiveKey && hasTestKey) {
    mode = 'test';
  }

  return {
    activa: Boolean(integracion?.activa),
    mode,
    hasLiveKey,
    hasTestKey,
  };
}

export async function getFacturapiClient() {
  const integracion = await prisma.integracion.findUnique({
    where: { proveedor: 'FACTURAPI' },
  });

  if (!integracion) {
    throw new Error('Facturapi aún no está configurado. Ve a Configuración → Integraciones → Facturapi (CFDI).');
  }

  if (!integracion.activa) {
    throw new Error('La integración de Facturapi está deshabilitada. Actívala en Configuración → Integraciones.');
  }

  const config = (integracion.config || {}) as FacturapiConfigStored;
  const mode: FacturapiMode =
    config.mode === 'live'
      ? 'live'
      : config.mode === 'test'
        ? 'test'
        : config.live_key?.trim()
          ? 'live'
          : 'test';

  const apiKey = (mode === 'live' ? config.live_key : config.test_key)?.trim();

  if (!apiKey) {
    throw new Error(
      `No hay llave de Facturapi configurada para el modo ${mode === 'live' ? 'Producción (sk_live_...)' : 'Sandbox / Pruebas (sk_test_...)'}.`
    );
  }

  return new Facturapi(apiKey);
}

export async function testFacturapiKey(apiKey: string): Promise<{
  ok: boolean;
  mode: FacturapiMode;
  message: string;
}> {
  const clean = apiKey.trim();
  if (!clean) {
    throw new Error('Ingresa una Secret Key de Facturapi para probar.');
  }
  const detectedMode: FacturapiMode = clean.startsWith('sk_live_') ? 'live' : 'test';
  const client = new Facturapi(clean);
  // Verificación ligera de autenticación contra Facturapi (listado con limit 1)
  await client.customers.list({ limit: 1 });
  return {
    ok: true,
    mode: detectedMode,
    message:
      detectedMode === 'test'
        ? 'Conexión exitosa con Facturapi en MODO SANDBOX (Pruebas sin validez fiscal).'
        : 'Conexión exitosa con Facturapi en MODO PRODUCCIÓN (SAT Real).',
  };
}
