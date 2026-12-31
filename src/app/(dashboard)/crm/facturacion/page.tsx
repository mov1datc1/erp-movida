import React from "react";
import { prisma } from "@/lib/prisma";
import { FacturacionClient } from "./FacturacionClient";
import { getFacturapiStatus, type FacturapiMode } from "@/lib/facturapi";

export const dynamic = 'force-dynamic';

export default async function FacturacionPage() {
  let facturas: any[] = [];
  let clientes: any[] = [];
  let catalog: any[] = [];
  let favoritos: any[] = [];
  let proyectos: any[] = [];
  let servicios: any[] = [];
  let facturapiMode: FacturapiMode | null = null;
  try {
    const fStatus = await getFacturapiStatus();
    facturapiMode = fStatus.activa ? fStatus.mode : null;
    facturas = await prisma.factura.findMany({
      include: {
        cliente: true,
        proyecto: { select: { id: true, nombre: true, codigo: true } },
        servicio_cliente: { select: { id: true, nombre: true, codigo: true, modalidad: true, tipo: true } },
        cotizacion: { select: { id: true, folio: true, titulo: true } },
        pagos_parciales: {
          orderBy: { fecha: 'asc' },
        },
        items: {
          orderBy: { orden: 'asc' },
          include: {
            producto: {
              select: {
                id: true,
                nombre: true,
                precio_base: true,
                linea_producto_id: true,
                clave_prod_serv: true,
                clave_unidad: true,
                objeto_imp: true,
              }
            }
          }
        }
      },
      orderBy: { createdAt: 'desc' }
    });
    clientes = await prisma.cliente.findMany({
      select: { id: true, nombre: true, empresa: true },
      orderBy: { nombre: 'asc' }
    });
    catalog = await prisma.lineaProducto.findMany({
      include: {
        productos: true
      },
      orderBy: { nombre: 'asc' }
    });
    favoritos = await prisma.transaccionFrecuente.findMany({
      where: { tipo: 'CXC' },
      include: { cliente: true },
      orderBy: { createdAt: 'desc' }
    });
    proyectos = await prisma.proyecto.findMany({
      select: { id: true, nombre: true, codigo: true, cliente_id: true, cliente: { select: { nombre: true, empresa: true } } },
      orderBy: { createdAt: 'desc' }
    });
    servicios = await prisma.servicioCliente.findMany({
      where: { estado: { not: 'CANCELADO' } },
      select: { id: true, nombre: true, codigo: true, tipo: true, modalidad: true, cliente_id: true, cliente: { select: { nombre: true, empresa: true } } },
      orderBy: { createdAt: 'desc' }
    });
  } catch (e) {
    console.error("Failed to fetch facturas", e);
  }

  return (
    <div className="animate-in fade-in slide-in-from-bottom-4 duration-500">
      <FacturacionClient facturas={facturas} clientes={clientes} catalog={catalog} favoritos={favoritos} proyectos={proyectos} servicios={servicios} facturapiMode={facturapiMode} />
    </div>
  );
}

