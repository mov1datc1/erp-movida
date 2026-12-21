import { NextRequest, NextResponse } from 'next/server';
import { SAT_CLAVES_PROD_SERV } from '@/lib/fiscal/satCatalogos';

export const dynamic = 'force-dynamic';

/**
 * Busca claves oficiales SAT (c_ClaveProdServ).
 * Combina resultados locales curados para Movida TCI + búsqueda en vivo del catálogo oficial
 * del SAT vía Facturapi si la integración está activa.
 */
export async function GET(req: NextRequest) {
  const q = (req.nextUrl.searchParams.get('q') || '').trim();
  const qLower = q.toLowerCase();

  const localMatches = SAT_CLAVES_PROD_SERV.filter(
    (item) =>
      !qLower ||
      item.clave.includes(qLower) ||
      item.descripcion.toLowerCase().includes(qLower) ||
      item.usoMovida.toLowerCase().includes(qLower) ||
      item.categoria.toLowerCase().includes(qLower)
  ).map((item) => ({
    clave: item.clave,
    descripcion: item.descripcion,
    categoria: item.categoria,
    usoMovida: item.usoMovida,
    source: 'movida' as const,
  }));

  if (q.length < 3) {
    return NextResponse.json({ results: localMatches, remoteEnabled: false });
  }

  let remoteMatches: Array<{
    clave: string;
    descripcion: string;
    categoria: string;
    usoMovida: string;
    source: 'sat_facturapi';
  }> = [];
  let remoteEnabled = false;

  try {
    const { getFacturapiClient } = await import('@/lib/facturapi');
    const facturapi = await getFacturapiClient();
    const res = await facturapi.catalogs.searchProducts({ q, limit: 15 });
    remoteEnabled = true;
    const rows = Array.isArray(res?.data) ? res.data : [];
    const seen = new Set(localMatches.map((m) => m.clave));
    for (const row of rows) {
      const clave = String(row.key || row.id || '').trim();
      const descripcion = String(row.description || '').trim();
      if (/^\d{8}$/.test(clave) && !seen.has(clave)) {
        seen.add(clave);
        remoteMatches.push({
          clave,
          descripcion,
          categoria: 'Catálogo Oficial SAT (Facturapi)',
          usoMovida: 'Resultado en vivo del catálogo oficial c_ClaveProdServ',
          source: 'sat_facturapi',
        });
      }
    }
  } catch {
    // Si Facturapi aún no tiene API key o falla la red, devolvemos solo el catálogo local sin error
  }

  return NextResponse.json({
    results: [...localMatches, ...remoteMatches],
    remoteEnabled,
  });
}
