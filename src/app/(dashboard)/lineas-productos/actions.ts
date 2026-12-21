'use server';

import { prisma } from "@/lib/prisma";
import { revalidatePath } from "next/cache";

export async function getLineasProductos() {
  try {
    const lineas = await prisma.lineaProducto.findMany({
      include: {
        productos: true
      },
      orderBy: {
        createdAt: 'desc'
      }
    });
    return { success: true, lineas };
  } catch (error) {
    console.error('Error fetching lineas productos:', error);
    return { success: false, error: 'Error al cargar el catálogo' };
  }
}

export async function createLineaProducto(data: { nombre: string, descripcion?: string }) {
  try {
    const linea = await prisma.lineaProducto.create({
      data: {
        nombre: data.nombre,
        descripcion: data.descripcion
      }
    });
    revalidatePath('/lineas-productos');
    return { success: true, linea };
  } catch (error) {
    console.error('Error creating linea producto:', error);
    return { success: false, error: 'Error al crear la línea de producto' };
  }
}

export async function updateLineaProducto(id: string, data: { nombre: string, descripcion?: string, activa?: boolean }) {
  try {
    const linea = await prisma.lineaProducto.update({
      where: { id },
      data
    });
    revalidatePath('/lineas-productos');
    return { success: true, linea };
  } catch (error) {
    console.error('Error updating linea producto:', error);
    return { success: false, error: 'Error al actualizar la línea de producto' };
  }
}

export async function deleteLineaProducto(id: string) {
  try {
    await prisma.lineaProducto.delete({
      where: { id }
    });
    revalidatePath('/lineas-productos');
    return { success: true };
  } catch (error) {
    console.error('Error deleting linea producto:', error);
    return { success: false, error: 'Error al eliminar la línea de producto' };
  }
}

export async function createProductoServicio(data: {
  nombre: string;
  descripcion?: string;
  precio_base?: number;
  linea_producto_id: string;
  clave_prod_serv?: string;
  clave_unidad?: string;
  objeto_imp?: string;
}) {
  try {
    const producto = await prisma.productoServicio.create({
      data: {
        nombre: data.nombre,
        descripcion: data.descripcion,
        precio_base: data.precio_base,
        linea_producto_id: data.linea_producto_id,
        clave_prod_serv: data.clave_prod_serv?.trim() || '81111500',
        clave_unidad: data.clave_unidad?.trim() || 'E48',
        objeto_imp: data.objeto_imp?.trim() || '02',
      }
    });
    revalidatePath('/lineas-productos');
    revalidatePath('/crm/facturacion');
    return { success: true, producto };
  } catch (error) {
    console.error('Error creating producto servicio:', error);
    return { success: false, error: 'Error al crear el producto/servicio' };
  }
}

export async function updateProductoServicio(id: string, data: {
  nombre: string;
  descripcion?: string;
  precio_base?: number;
  clave_prod_serv?: string;
  clave_unidad?: string;
  objeto_imp?: string;
}) {
  try {
    const producto = await prisma.productoServicio.update({
      where: { id },
      data: {
        nombre: data.nombre,
        descripcion: data.descripcion,
        precio_base: data.precio_base,
        ...(data.clave_prod_serv !== undefined && { clave_prod_serv: data.clave_prod_serv.trim() || '81111500' }),
        ...(data.clave_unidad !== undefined && { clave_unidad: data.clave_unidad.trim() || 'E48' }),
        ...(data.objeto_imp !== undefined && { objeto_imp: data.objeto_imp.trim() || '02' }),
      }
    });
    revalidatePath('/lineas-productos');
    revalidatePath('/crm/facturacion');
    return { success: true, producto };
  } catch (error) {
    console.error('Error updating producto servicio:', error);
    return { success: false, error: 'Error al actualizar el producto/servicio' };
  }
}

export async function deleteProductoServicio(id: string) {
  try {
    await prisma.productoServicio.delete({
      where: { id }
    });
    revalidatePath('/lineas-productos');
    return { success: true };
  } catch (error) {
    console.error('Error deleting producto servicio:', error);
    return { success: false, error: 'Error al eliminar el producto/servicio' };
  }
}
