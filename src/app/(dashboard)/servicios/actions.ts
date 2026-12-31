'use server';

import { prisma } from '@/lib/prisma';
import { revalidatePath } from 'next/cache';
import { ModalidadServicio, ServicioClienteStatus } from '@prisma/client';

export type ServicioClienteInput = {
  cliente_id: string;
  nombre: string;
  descripcion?: string | null;
  tipo?: string | null;
  modalidad?: ModalidadServicio;
  estado?: ServicioClienteStatus;
  moneda?: string;
  monto_estimado?: number | null;
  fecha_inicio?: string | null;
  fecha_fin?: string | null;
  notas?: string | null;
  producto_servicio_id?: string | null;
};

async function generateNextServiceCode(): Promise<string> {
  const existing = await prisma.servicioCliente.findMany({
    where: { codigo: { startsWith: 'SRV-M' } },
    select: { codigo: true },
  });
  let maxNum = 100;
  for (const row of existing) {
    const match = row.codigo?.match(/^SRV-M(\d+)$/i);
    if (match) {
      const n = parseInt(match[1], 10);
      if (n > maxNum) maxNum = n;
    }
  }
  return `SRV-M${maxNum + 1}`;
}

export async function createServicioCliente(data: ServicioClienteInput) {
  try {
    if (!data.cliente_id?.trim()) {
      return { success: false, error: 'Debes seleccionar un cliente para asociar el servicio.' };
    }
    if (!data.nombre?.trim()) {
      return { success: false, error: 'El nombre del servicio es obligatorio.' };
    }

    const codigo = await generateNextServiceCode();
    const servicio = await prisma.servicioCliente.create({
      data: {
        codigo,
        cliente_id: data.cliente_id.trim(),
        nombre: data.nombre.trim(),
        descripcion: data.descripcion?.trim() || null,
        tipo: data.tipo?.trim() || 'Soporte Técnico',
        modalidad: data.modalidad || 'PUNTUAL',
        estado: data.estado || 'ACTIVO',
        moneda: data.moneda === 'USD' ? 'USD' : 'MXN',
        monto_estimado:
          data.monto_estimado !== null && data.monto_estimado !== undefined && !isNaN(Number(data.monto_estimado))
            ? Number(data.monto_estimado)
            : null,
        fecha_inicio: data.fecha_inicio ? new Date(`${data.fecha_inicio}T12:00:00Z`) : new Date(),
        fecha_fin: data.fecha_fin ? new Date(`${data.fecha_fin}T12:00:00Z`) : null,
        notas: data.notas?.trim() || null,
        producto_servicio_id: data.producto_servicio_id?.trim() || null,
      },
      include: {
        cliente: { select: { id: true, nombre: true, empresa: true } },
        producto_servicio: { select: { id: true, nombre: true, precio_base: true } },
      },
    });

    revalidatePath('/servicios');
    revalidatePath('/crm/facturacion');
    revalidatePath(`/crm/clientes/${data.cliente_id}`);
    revalidatePath('/contable');

    return { success: true, servicio };
  } catch (error: any) {
    console.error('Error creating ServicioCliente:', error);
    return { success: false, error: error?.message || 'Error al crear el servicio' };
  }
}

export async function updateServicioCliente(id: string, data: ServicioClienteInput) {
  try {
    if (!data.cliente_id?.trim()) {
      return { success: false, error: 'El cliente es obligatorio.' };
    }
    if (!data.nombre?.trim()) {
      return { success: false, error: 'El nombre del servicio es obligatorio.' };
    }

    const servicio = await prisma.servicioCliente.update({
      where: { id },
      data: {
        cliente_id: data.cliente_id.trim(),
        nombre: data.nombre.trim(),
        descripcion: data.descripcion?.trim() || null,
        tipo: data.tipo?.trim() || null,
        modalidad: data.modalidad || 'PUNTUAL',
        estado: data.estado || 'ACTIVO',
        moneda: data.moneda === 'USD' ? 'USD' : 'MXN',
        monto_estimado:
          data.monto_estimado !== null && data.monto_estimado !== undefined && !isNaN(Number(data.monto_estimado))
            ? Number(data.monto_estimado)
            : null,
        fecha_inicio: data.fecha_inicio ? new Date(`${data.fecha_inicio}T12:00:00Z`) : null,
        fecha_fin: data.fecha_fin ? new Date(`${data.fecha_fin}T12:00:00Z`) : null,
        notas: data.notas?.trim() || null,
        producto_servicio_id: data.producto_servicio_id?.trim() || null,
      },
      include: {
        cliente: { select: { id: true, nombre: true, empresa: true } },
      },
    });

    revalidatePath('/servicios');
    revalidatePath('/crm/facturacion');
    revalidatePath(`/crm/clientes/${data.cliente_id}`);
    revalidatePath('/contable');

    return { success: true, servicio };
  } catch (error: any) {
    console.error('Error updating ServicioCliente:', error);
    return { success: false, error: error?.message || 'Error al actualizar el servicio' };
  }
}

export async function updateServicioEstado(id: string, estado: ServicioClienteStatus) {
  try {
    const updated = await prisma.servicioCliente.update({
      where: { id },
      data: { estado },
      select: { id: true, cliente_id: true },
    });
    revalidatePath('/servicios');
    revalidatePath('/crm/facturacion');
    revalidatePath(`/crm/clientes/${updated.cliente_id}`);
    return { success: true };
  } catch (error: any) {
    console.error('Error updating servicio estado:', error);
    return { success: false, error: error?.message || 'Error al cambiar estatus' };
  }
}

export async function deleteServicioCliente(id: string) {
  try {
    const servicio = await prisma.servicioCliente.findUnique({
      where: { id },
      include: { _count: { select: { facturas: true } } },
    });
    if (!servicio) {
      return { success: false, error: 'Servicio no encontrado.' };
    }
    if (servicio._count.facturas > 0) {
      return {
        success: false,
        error: `Este servicio tiene ${servicio._count.facturas} factura(s) asociada(s). Reasocia esas facturas o marca el servicio como COMPLETADO / CANCELADO en lugar de eliminarlo.`,
      };
    }

    await prisma.servicioCliente.delete({ where: { id } });

    revalidatePath('/servicios');
    revalidatePath('/crm/facturacion');
    revalidatePath(`/crm/clientes/${servicio.cliente_id}`);
    return { success: true };
  } catch (error: any) {
    console.error('Error deleting ServicioCliente:', error);
    return { success: false, error: error?.message || 'Error al eliminar el servicio' };
  }
}

/**
 * Convierte un Proyecto existente (creado temporalmente para agrupar facturas de un servicio)
 * en un ServicioCliente formal y migra automáticamente sus Facturas y Movimientos Financieros.
 */
export async function convertirProyectoAServicio(params: {
  proyecto_id: string;
  tipo: string;
  modalidad: ModalidadServicio;
  eliminar_proyecto_si_vacio?: boolean;
}) {
  try {
    const proyecto = await prisma.proyecto.findUnique({
      where: { id: params.proyecto_id },
      include: {
        cliente: true,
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
    });

    if (!proyecto) {
      return { success: false, error: 'Proyecto no encontrado.' };
    }
    if (!proyecto.cliente_id) {
      return {
        success: false,
        error: 'Este proyecto no tiene un cliente asignado. Asígnale un cliente primero para poder convertirlo en servicio.',
      };
    }

    const codigo = await generateNextServiceCode();
    const estadoServicio: ServicioClienteStatus =
      proyecto.estado === 'COMPLETADO'
        ? 'COMPLETADO'
        : proyecto.estado === 'PAUSADO'
          ? 'PAUSADO'
          : 'ACTIVO';

    const result = await prisma.$transaction(async (tx) => {
      const nuevoServicio = await tx.servicioCliente.create({
        data: {
          codigo,
          nombre: proyecto.nombre,
          descripcion: proyecto.descripcion || `Migrado desde ${proyecto.codigo || 'Proyecto'}`,
          tipo: params.tipo || 'Servicio Recurrente',
          modalidad: params.modalidad || 'RECURRENTE',
          estado: estadoServicio,
          moneda: 'MXN',
          fecha_inicio: proyecto.fecha_inicio || proyecto.createdAt,
          fecha_fin: proyecto.fecha_fin,
          cliente_id: proyecto.cliente_id!,
        },
      });

      const migratedFacturas = await tx.factura.updateMany({
        where: { proyecto_id: proyecto.id },
        data: {
          servicio_cliente_id: nuevoServicio.id,
          proyecto_id: null,
        },
      });

      const migratedMovs = await tx.movimientoFinanciero.updateMany({
        where: { proyecto_id: proyecto.id },
        data: {
          servicio_cliente_id: nuevoServicio.id,
          proyecto_id: null,
        },
      });

      let proyectoEliminado = false;
      const hasOtherLinks =
        proyecto._count.sprints > 0 ||
        proyecto._count.tareas > 0 ||
        proyecto._count.hitos > 0 ||
        proyecto._count.cotizaciones > 0 ||
        proyecto._count.oportunidades > 0 ||
        proyecto._count.cuentas_por_pagar > 0;

      if (params.eliminar_proyecto_si_vacio && !hasOtherLinks) {
        await tx.proyecto.delete({ where: { id: proyecto.id } });
        proyectoEliminado = true;
      }

      return {
        servicio: nuevoServicio,
        facturasMigradas: migratedFacturas.count,
        movimientosMigrados: migratedMovs.count,
        proyectoEliminado,
      };
    });

    revalidatePath('/servicios');
    revalidatePath('/proyectos');
    revalidatePath('/crm/facturacion');
    revalidatePath('/contable');
    revalidatePath(`/crm/clientes/${proyecto.cliente_id}`);

    return { success: true, ...result };
  } catch (error: any) {
    console.error('Error convirtiendo proyecto a servicio:', error);
    return { success: false, error: error?.message || 'No se pudo convertir el proyecto a servicio.' };
  }
}
