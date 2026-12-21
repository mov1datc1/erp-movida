import React from 'react';
import { prisma } from '@/lib/prisma';
import { CotizacionesClient } from './CotizacionesClient';

export const dynamic = 'force-dynamic';

export default async function CotizacionesPage({
  searchParams,
}: {
  searchParams?: Promise<{ nueva?: string; oportunidadId?: string; clienteId?: string }>;
}) {
  const sp = searchParams ? await searchParams : {};

  let cotizaciones: any[] = [];
  let clientes: any[] = [];
  let oportunidades: any[] = [];
  let catalog: any[] = [];
  let proyectos: any[] = [];
  let errorMsg: string | null = null;

  try {
    [cotizaciones, clientes, oportunidades, catalog, proyectos] = await Promise.all([
      prisma.cotizacion.findMany({
        include: {
          cliente: { select: { id: true, nombre: true, empresa: true, email: true } },
          oportunidad: { select: { id: true, titulo: true, etapa: true, valor_estimado: true } },
          proyecto: { select: { id: true, codigo: true, nombre: true, estado: true } },
          items: {
            orderBy: { orden: 'asc' },
            include: {
              producto: {
                select: {
                  id: true,
                  nombre: true,
                  linea_producto_id: true,
                  clave_prod_serv: true,
                  clave_unidad: true,
                  objeto_imp: true,
                },
              },
            },
          },
          facturas: {
            select: {
              id: true,
              folio: true,
              monto_total: true,
              monto_pagado: true,
              estatus: true,
              es_usa: true,
              es_mx: true,
              requiere_cfdi: true,
            },
          },
        },
        orderBy: { createdAt: 'desc' },
      }),
      prisma.cliente.findMany({
        select: { id: true, nombre: true, empresa: true },
        orderBy: { nombre: 'asc' },
      }),
      prisma.oportunidad.findMany({
        select: { id: true, titulo: true, cliente_id: true, etapa: true, valor_estimado: true, moneda: true },
        orderBy: { updatedAt: 'desc' },
      }),
      prisma.lineaProducto.findMany({
        where: { activa: true },
        include: {
          productos: {
            orderBy: { nombre: 'asc' },
          },
        },
        orderBy: { nombre: 'asc' },
      }),
      prisma.proyecto.findMany({
        select: { id: true, codigo: true, nombre: true, cliente_id: true },
        orderBy: { createdAt: 'desc' },
      }),
    ]);
  } catch (e: any) {
    console.error('Failed to fetch cotizaciones data:', e);
    errorMsg = e.message;
  }

  return (
    <div className="space-y-6 animate-in fade-in slide-in-from-bottom-4 duration-500">
      {errorMsg && (
        <div className="p-4 bg-red-100 text-red-700 rounded-lg border border-red-200">
          <p className="font-bold">Error de Base de Datos:</p>
          <pre className="text-xs whitespace-pre-wrap mt-2">{errorMsg}</pre>
        </div>
      )}

      <CotizacionesClient
        cotizaciones={JSON.parse(JSON.stringify(cotizaciones))}
        clientes={JSON.parse(JSON.stringify(clientes))}
        oportunidades={JSON.parse(JSON.stringify(oportunidades))}
        catalog={JSON.parse(JSON.stringify(catalog))}
        proyectos={JSON.parse(JSON.stringify(proyectos))}
        initialOpenNew={sp?.nueva === '1'}
        initialOportunidadId={sp?.oportunidadId}
        initialClienteId={sp?.clienteId}
      />
    </div>
  );
}
