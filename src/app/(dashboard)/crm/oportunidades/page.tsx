import React from 'react';
import Link from 'next/link';
import { FileText } from 'lucide-react';
import { prisma } from '@/lib/prisma';
import NuevaOportunidadBoton from './NuevaOportunidadBoton';
import KanbanBoard from './KanbanBoard';

export const dynamic = 'force-dynamic';

export default async function OportunidadesPage() {
  let oportunidades: any[] = [];
  let clientes: any[] = [];
  let catalog: any[] = [];
  let proyectos: any[] = [];

  try {
    [oportunidades, clientes, catalog, proyectos] = await Promise.all([
      prisma.oportunidad.findMany({
        include: {
          cliente: { select: { id: true, nombre: true, empresa: true } },
          proyecto: { select: { id: true, codigo: true, nombre: true, estado: true } },
          cotizaciones: {
            orderBy: { createdAt: 'desc' },
            include: {
              cliente: { select: { id: true, nombre: true, empresa: true } },
              oportunidad: { select: { id: true, titulo: true, etapa: true } },
              proyecto: { select: { id: true, codigo: true, nombre: true } },
              facturas: { select: { id: true, folio: true, monto_total: true, monto_pagado: true, estatus: true } },
            },
          },
        },
        orderBy: { updatedAt: 'desc' },
      }),
      prisma.cliente.findMany({
        select: { id: true, nombre: true, empresa: true },
        orderBy: { nombre: 'asc' },
      }),
      prisma.lineaProducto.findMany({
        where: { activa: true },
        include: { productos: { orderBy: { nombre: 'asc' } } },
        orderBy: { nombre: 'asc' },
      }),
      prisma.proyecto.findMany({
        select: { id: true, codigo: true, nombre: true, cliente_id: true },
        orderBy: { createdAt: 'desc' },
      }),
    ]);
  } catch (e) {
    console.error('Failed to fetch opportunities data:', e);
  }

  return (
    <div className="space-y-6 animate-in fade-in slide-in-from-bottom-4 duration-500 h-full flex flex-col">
      <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4">
        <div>
          <h1 className="text-3xl font-bold text-primary tracking-tight">Pipeline de Ventas</h1>
          <p className="text-text-muted mt-1">
            Gestiona oportunidades por cliente, genera cotizaciones y convierte cierres ganados en Proyectos + CXC.
          </p>
        </div>
        <div className="flex items-center gap-2.5">
          <Link
            href="/crm/cotizaciones"
            className="px-4 py-2 bg-white border border-slate-200 text-slate-700 hover:border-primary/40 hover:text-primary rounded-xl font-semibold text-sm transition-colors flex items-center gap-2 shadow-sm"
          >
            <FileText className="w-4 h-4" />
            Cotizaciones
          </Link>
          <NuevaOportunidadBoton clientes={JSON.parse(JSON.stringify(clientes))} />
        </div>
      </div>

      <KanbanBoard
        initialOportunidades={JSON.parse(JSON.stringify(oportunidades))}
        clientes={JSON.parse(JSON.stringify(clientes))}
        catalog={JSON.parse(JSON.stringify(catalog))}
        proyectos={JSON.parse(JSON.stringify(proyectos))}
      />
    </div>
  );
}
