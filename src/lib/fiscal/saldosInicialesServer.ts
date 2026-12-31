import 'server-only';

import { prisma } from '@/lib/prisma';
import type { AperturaEjercicio, SaldosInicialesStore } from './saldosInicialesUtils';

export const SALDOS_INICIALES_PROVIDER = 'SALDOS_INICIALES_CAJA';

export async function getSaldosInicialesStore(): Promise<SaldosInicialesStore> {
  try {
    const row = await prisma.integracion.findUnique({
      where: { proveedor: SALDOS_INICIALES_PROVIDER },
    });
    const cfg = (row?.config || {}) as Partial<SaldosInicialesStore>;
    return {
      ejercicios: cfg.ejercicios && typeof cfg.ejercicios === 'object' ? cfg.ejercicios : {},
    };
  } catch (err) {
    console.error('[saldosIniciales] Error leyendo store:', err);
    return { ejercicios: {} };
  }
}

export async function saveAperturaEjercicio(apertura: AperturaEjercicio): Promise<SaldosInicialesStore> {
  const current = await getSaldosInicialesStore();
  const yearKey = String(apertura.anio);
  const nextStore: SaldosInicialesStore = {
    ejercicios: {
      ...current.ejercicios,
      [yearKey]: {
        ...apertura,
        actualizado_en: new Date().toISOString(),
      },
    },
  };

  await prisma.integracion.upsert({
    where: { proveedor: SALDOS_INICIALES_PROVIDER },
    create: {
      proveedor: SALDOS_INICIALES_PROVIDER,
      activa: true,
      config: JSON.parse(JSON.stringify(nextStore)),
    },
    update: {
      activa: true,
      config: JSON.parse(JSON.stringify(nextStore)),
    },
  });

  return nextStore;
}
