import React from 'react';
import { prisma } from '@/lib/prisma';
import { notFound } from 'next/navigation';
import { CotizacionDetalleClient } from './CotizacionDetalleClient';

export const dynamic = 'force-dynamic';

export default async function CotizacionPage({
  params,
}: {
  params: Promise<{ id: string }> | { id: string };
}) {
  const { id } = await params;

  const [cotizacion, clientes, oportunidades, catalog, proyectos] = await Promise.all([
    prisma.cotizacion.findUnique({
      where: { id },
      include: {
        cliente: true,
        oportunidad: true,
        proyecto: {
          select: {
            id: true,
            codigo: true,
            nombre: true,
            estado: true,
            fecha_inicio: true,
            fecha_fin: true,
          },
        },
        facturas: {
          orderBy: { fecha_vencimiento: 'asc' },
          select: {
            id: true,
            folio: true,
            descripcion: true,
            monto_total: true,
            monto_pagado: true,
            estatus: true,
            fecha_emision: true,
            fecha_vencimiento: true,
            requiere_cfdi: true,
            estatus_cfdi: true,
            es_usa: true,
            es_mx: true,
            uuid_sat: true,
          },
        },
        items: {
          include: {
            producto: {
              include: {
                linea_producto: true,
              },
            },
          },
          orderBy: [{ orden: 'asc' }, { createdAt: 'asc' }],
        },
      },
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
      include: {
        productos: { orderBy: { nombre: 'asc' } },
      },
      where: { activa: true },
      orderBy: { nombre: 'asc' },
    }),
    prisma.proyecto.findMany({
      select: { id: true, codigo: true, nombre: true, cliente_id: true },
      orderBy: { createdAt: 'desc' },
    }),
  ]);

  if (!cotizacion) {
    notFound();
  }

  return (
    <div className="space-y-6 animate-in fade-in slide-in-from-bottom-4 duration-500 pb-10 print:pb-0 print:space-y-0">
      <CotizacionDetalleClient
        cotizacion={JSON.parse(JSON.stringify(cotizacion))}
        clientes={JSON.parse(JSON.stringify(clientes))}
        oportunidades={JSON.parse(JSON.stringify(oportunidades))}
        catalog={JSON.parse(JSON.stringify(catalog))}
        proyectos={JSON.parse(JSON.stringify(proyectos))}
      />
    </div>
  );
}
