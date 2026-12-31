import React from 'react';
import { prisma } from '@/lib/prisma';
import ServiciosClient from './ServiciosClient';

export const dynamic = 'force-dynamic';

export default async function ServiciosPage() {
  const [servicios, clientes, productos, proyectos] = await Promise.all([
    prisma.servicioCliente.findMany({
      include: {
        cliente: {
          select: { id: true, nombre: true, empresa: true, email: true },
        },
        producto_servicio: {
          select: {
            id: true,
            nombre: true,
            precio_base: true,
            linea_producto: { select: { nombre: true } },
          },
        },
        facturas: {
          orderBy: { fecha_emision: 'desc' },
          select: {
            id: true,
            folio: true,
            folio_fiscal: true,
            descripcion: true,
            monto_total: true,
            monto_pagado: true,
            monto_mxn_estimado: true,
            es_usa: true,
            estatus: true,
            estatus_cfdi: true,
            fecha_emision: true,
            fecha_vencimiento: true,
          },
        },
      },
      orderBy: [{ createdAt: 'desc' }],
    }),
    prisma.cliente.findMany({
      select: { id: true, nombre: true, empresa: true },
      orderBy: { nombre: 'asc' },
    }),
    prisma.productoServicio.findMany({
      include: { linea_producto: { select: { id: true, nombre: true } } },
      orderBy: { nombre: 'asc' },
    }),
    prisma.proyecto.findMany({
      where: { cliente_id: { not: null } },
      include: {
        cliente: { select: { id: true, nombre: true, empresa: true } },
        _count: {
          select: {
            facturas: true,
            movimientos: true,
            sprints: true,
            tareas: true,
            hitos: true,
            cotizaciones: true,
            oportunidades: true,
            cuentas_por_pagar: true,
          },
        },
      },
      orderBy: { createdAt: 'desc' },
    }),
  ]);

  return (
    <div className="animate-in fade-in slide-in-from-bottom-4 duration-500">
      <ServiciosClient
        servicios={JSON.parse(JSON.stringify(servicios))}
        clientes={JSON.parse(JSON.stringify(clientes))}
        productos={JSON.parse(JSON.stringify(productos))}
        proyectos={JSON.parse(JSON.stringify(proyectos))}
      />
    </div>
  );
}
