'use server'

import { prisma } from "@/lib/prisma"
import { revalidatePath } from "next/cache"

export async function createCliente(formData: FormData) {
  try {
    const nombre = formData.get('nombre') as string
    const empresa = formData.get('empresa') as string
    const email = formData.get('email') as string
    const telefono = formData.get('telefono') as string
    const rfc_taxid = ((formData.get('rfc_taxid') as string) || '').trim().toUpperCase() || null
    const razon_social = (formData.get('razon_social') as string) || null
    const regimen_fiscal = (formData.get('regimen_fiscal') as string) || null
    const direccion = (formData.get('direccion') as string) || null
    const colonia = (formData.get('colonia') as string) || null
    const ciudad = (formData.get('ciudad') as string) || null
    const codigo_postal = (formData.get('codigo_postal') as string) || null
    const url_csf = (formData.get('url_csf') as string) || null
    const estatus_sat = (formData.get('estatus_sat') as string) || null

    if (!nombre) {
      return { success: false, error: 'El nombre es obligatorio' }
    }

    const fuente = (formData.get('fuente') as string) || 'Manual'

    const cliente = await prisma.cliente.create({
      data: {
        nombre,
        empresa,
        email,
        telefono,
        rfc_taxid,
        razon_social,
        regimen_fiscal,
        direccion,
        colonia,
        ciudad,
        codigo_postal,
        ...(url_csf ? { url_csf, fecha_csf: new Date() } : {}),
        ...(estatus_sat ? { estatus_sat } : {}),
        fuente,
        estatus: 'LEAD',
      }
    })

    revalidatePath('/crm/clientes')
    revalidatePath('/crm/facturacion')
    return { success: true, data: cliente }
  } catch (error) {
    console.error("Error creating cliente:", error)
    return { success: false, error: 'Ocurrió un error al crear el cliente' }
  }
}

export async function createOportunidad(formData: FormData) {
  try {
    const titulo = formData.get('titulo') as string
    const valor_estimado = parseFloat(formData.get('valor_estimado') as string)
    const cliente_id = formData.get('cliente_id') as string
    const monedaRaw = ((formData.get('moneda') as string) || 'MXN').toUpperCase()
    const moneda = monedaRaw === 'USD' ? 'USD' : 'MXN'
    const etapaRaw = (formData.get('etapa') as string) || 'PROSPECTO'
    const validEtapas = ['PROSPECTO', 'CONTACTADO', 'NEGOCIACION', 'GANADO', 'PERDIDO']
    const etapa = validEtapas.includes(etapaRaw) ? (etapaRaw as any) : 'PROSPECTO'

    if (!titulo || !cliente_id) {
      return { success: false, error: 'El título y el cliente son obligatorios' }
    }

    const oportunidad = await prisma.oportunidad.create({
      data: {
        titulo,
        valor_estimado: isNaN(valor_estimado) ? 0 : valor_estimado,
        moneda,
        cliente_id,
        etapa,
      }
    })

    revalidatePath('/crm/oportunidades')
    revalidatePath(`/crm/clientes/${cliente_id}`)
    return { success: true, data: oportunidad }
  } catch (error) {
    console.error("Error creating oportunidad:", error)
    return { success: false, error: 'Ocurrió un error al crear la oportunidad' }
  }
}

export async function updateOportunidadEtapa(id: string, etapa: any) {
  try {
    const oportunidad = await prisma.oportunidad.update({
      where: { id },
      data: { etapa }
    })
    revalidatePath('/crm/oportunidades')
    revalidatePath('/crm/cotizaciones')
    return { success: true, data: oportunidad }
  } catch (error) {
    console.error("Error updating oportunidad etapa:", error)
    return { success: false, error: 'Ocurrió un error al actualizar la etapa' }
  }
}

export async function updateOportunidad(id: string, formData: FormData) {
  try {
    const titulo = formData.get('titulo') as string
    const valor_estimado = parseFloat(formData.get('valor_estimado') as string)
    const cliente_id = formData.get('cliente_id') as string
    const monedaRaw = ((formData.get('moneda') as string) || 'MXN').toUpperCase()
    const moneda = monedaRaw === 'USD' ? 'USD' : 'MXN'
    const etapaRaw = formData.get('etapa') as string | null
    const validEtapas = ['PROSPECTO', 'CONTACTADO', 'NEGOCIACION', 'GANADO', 'PERDIDO']

    if (!titulo || !cliente_id) {
      return { success: false, error: 'El título y el cliente son obligatorios' }
    }

    const oportunidad = await prisma.oportunidad.update({
      where: { id },
      data: {
        titulo,
        valor_estimado: isNaN(valor_estimado) ? 0 : valor_estimado,
        moneda,
        cliente_id,
        ...(etapaRaw && validEtapas.includes(etapaRaw) ? { etapa: etapaRaw as any } : {}),
      }
    })

    revalidatePath('/crm/oportunidades')
    revalidatePath('/crm/cotizaciones')
    revalidatePath(`/crm/clientes/${cliente_id}`)
    return { success: true, data: oportunidad }
  } catch (error) {
    console.error("Error updating oportunidad:", error)
    return { success: false, error: 'Ocurrió un error al actualizar la oportunidad' }
  }
}

export async function deleteOportunidad(id: string) {
  try {
    await prisma.oportunidad.delete({
      where: { id }
    })
    revalidatePath('/crm/oportunidades')
    return { success: true }
  } catch (error) {
    console.error("Error deleting oportunidad:", error)
    return { success: false, error: 'Ocurrió un error al eliminar la oportunidad' }
  }
}

export async function createCotizacion(formData: FormData) {
  try {
    const folio = formData.get('folio') as string
    const monto = parseFloat(formData.get('monto') as string)
    const cliente_id = formData.get('cliente_id') as string

    if (!folio || !cliente_id) {
      return { success: false, error: 'El folio y el cliente son obligatorios' }
    }

    const cotizacion = await prisma.cotizacion.create({
      data: {
        folio,
        monto: isNaN(monto) ? 0 : monto,
        cliente_id,
        estatus: 'BORRADOR',
      }
    })

    revalidatePath('/crm/cotizaciones')
    return { success: true, data: cotizacion }
  } catch (error: any) {
    console.error("Error creating cotizacion:", error)
    if (error.code === 'P2002') {
      return { success: false, error: 'Ya existe una cotización con ese folio' }
    }
    return { success: false, error: 'Ocurrió un error al crear la cotización' }
  }
}

export async function deleteCliente(id: string) {
  try {
    await prisma.cliente.delete({
      where: { id }
    })
    revalidatePath('/crm/clientes')
    return { success: true }
  } catch (error) {
    console.error("Error deleting cliente:", error)
    return { success: false, error: 'Ocurrió un error al eliminar el cliente' }
  }
}

export async function updateCliente(id: string, formData: FormData) {
  try {
    const nombre = formData.get('nombre') as string
    const empresa = formData.get('empresa') as string
    const email = formData.get('email') as string
    const telefono = formData.get('telefono') as string
    const rfc_taxid = ((formData.get('rfc_taxid') as string) || '').trim().toUpperCase() || null
    const razon_social = (formData.get('razon_social') as string) || null
    const regimen_fiscal = (formData.get('regimen_fiscal') as string) || null
    const direccion = (formData.get('direccion') as string) || null
    const colonia = (formData.get('colonia') as string) || null
    const ciudad = (formData.get('ciudad') as string) || null
    const codigo_postal = (formData.get('codigo_postal') as string) || null
    const url_csf = (formData.get('url_csf') as string) || null
    const estatus_sat = (formData.get('estatus_sat') as string) || null

    if (!nombre) {
      return { success: false, error: 'El nombre es obligatorio' }
    }

    const fuente = formData.get('fuente') as string

    const cliente = await prisma.cliente.update({
      where: { id },
      data: {
        nombre,
        empresa,
        email,
        telefono,
        rfc_taxid,
        razon_social,
        ...(regimen_fiscal !== null ? { regimen_fiscal } : {}),
        direccion,
        colonia,
        ciudad,
        codigo_postal,
        ...(url_csf ? { url_csf, fecha_csf: new Date() } : {}),
        ...(estatus_sat ? { estatus_sat } : {}),
        ...(fuente ? { fuente } : {}),
      }
    })

    revalidatePath('/crm/clientes')
    revalidatePath(`/crm/clientes/${id}`)
    revalidatePath('/crm/facturacion')
    return { success: true, data: cliente }
  } catch (error) {
    console.error("Error updating cliente:", error)
    return { success: false, error: 'Ocurrió un error al actualizar el cliente' }
  }
}

export async function updateClienteEstatus(id: string, estatus: 'LEAD' | 'ACTIVO' | 'INACTIVO') {
  try {
    const cliente = await prisma.cliente.update({
      where: { id },
      data: { estatus }
    })
    revalidatePath('/crm/clientes')
    return { success: true, data: cliente }
  } catch (error) {
    console.error("Error updating cliente estatus:", error)
    return { success: false, error: 'Ocurrió un error al cambiar el estatus' }
  }
}

export async function getClienteCompleto(id: string) {
  try {
    const cliente = await prisma.cliente.findUnique({
      where: { id },
      include: {
        actividades_crm: {
          orderBy: { fecha: 'desc' },
          include: {
            usuario: { select: { nombre: true, email: true } }
          }
        },
        oportunidades: {
          orderBy: { createdAt: 'desc' },
          include: {
            proyecto: { select: { id: true, codigo: true, nombre: true } },
            cotizaciones: { select: { id: true, folio: true, monto: true, moneda: true, estatus: true } },
          },
        },
        cotizaciones: {
          orderBy: { createdAt: 'desc' },
          include: {
            oportunidad: { select: { id: true, titulo: true, etapa: true } },
            proyecto: { select: { id: true, codigo: true, nombre: true } },
          },
        },
        proyectos: {
          orderBy: { createdAt: 'desc' },
          select: { id: true, codigo: true, nombre: true, estado: true },
        },
        servicios: {
          orderBy: { createdAt: 'desc' },
          select: { id: true, codigo: true, nombre: true, tipo: true, modalidad: true, estado: true },
        },
        facturas: {
          orderBy: { fecha_emision: 'desc' }
        },
      }
    });
    return { success: true, data: cliente };
  } catch (error: any) {
    console.error("Error fetching cliente completo:", error);
    return { success: false, error: 'Ocurrió un error al cargar el perfil del cliente: ' + (error.message || String(error)) };
  }
}

export async function crearActividadCRM(
  cliente_id: string, 
  tipo: 'NOTA' | 'CORREO' | 'LLAMADA' | 'REUNION' | 'SISTEMA', 
  titulo: string, 
  descripcion: string, 
  metadata: any = null,
  usuario_id?: string
) {
  try {
    const actividad = await prisma.actividadCRM.create({
      data: {
        cliente_id,
        tipo,
        titulo,
        descripcion,
        metadata: metadata ? JSON.parse(JSON.stringify(metadata)) : null,
        usuario_id
      }
    });

    revalidatePath(`/crm/clientes/${cliente_id}`);
    return { success: true, data: actividad };
  } catch (error) {
    console.error("Error creating actividad crm:", error);
    return { success: false, error: 'Ocurrió un error al registrar la actividad' };
  }
}
