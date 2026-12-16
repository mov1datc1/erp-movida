import { NextResponse } from 'next/server';
import { runAllActiveHQAgents } from '@/lib/hq/hqService';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

/**
 * Orquestador programado diario de Movida HQ (09:00 AM Ciudad de México / 15:00 UTC).
 * Ejecuta en paralelo los escaneos reales de Agente PM, Agente Cobranza y Agente Comercial.
 */
export async function GET(request: Request) {
  try {
    const authHeader = request.headers.get('authorization');
    if (process.env.CRON_SECRET && authHeader !== `Bearer ${process.env.CRON_SECRET}`) {
      return new NextResponse('Unauthorized', { status: 401 });
    }

    const result = await runAllActiveHQAgents({
      triggeredBy: 'CRON Diario (09:00 CDMX)',
      allowAutoSend: true,
    });

    return NextResponse.json({
      success: true,
      executedAt: new Date().toISOString(),
      ...result,
    });
  } catch (error: any) {
    console.error('[CRON MOVIDA HQ] Error ejecutando orquestador:', error);
    return NextResponse.json(
      { success: false, error: error?.message || 'Internal Server Error' },
      { status: 500 }
    );
  }
}
