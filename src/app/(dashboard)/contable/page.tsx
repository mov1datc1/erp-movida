import { prisma } from "@/lib/prisma";
import ContableClient from "./ContableClient";
import { format } from "date-fns";
import { es } from "date-fns/locale";
import { getGastosStore } from "@/lib/gastosAgent";
import { getSaldosInicialesStore } from "@/lib/fiscal/saldosInicialesServer";

export const dynamic = 'force-dynamic';

export default async function ContablePage() {
  const dbMovimientos = await prisma.movimientoFinanciero.findMany({
    include: {
      linea_producto: true,
      producto_servicio: true,
      proyecto: true,
      servicio_cliente: { select: { id: true, codigo: true, nombre: true } }
    },
    orderBy: { fecha: 'desc' }
  });

  const facturasCobrar = await prisma.factura.findMany({
    where: {
      estatus: { in: ['PENDIENTE', 'PAGADA_PARCIALMENTE', 'VENCIDA'] },
      NOT: { estatus_cfdi: 'CANCELADO' },
    },
    include: {
      cliente: { select: { id: true, nombre: true, empresa: true } },
      pagos_parciales: true
    },
    orderBy: { fecha_vencimiento: 'asc' }
  });

  const cuentasPorPagar = await prisma.cuentaPorPagar.findMany({
    where: {
      estatus: { in: ['PENDIENTE', 'PAGADA_PARCIALMENTE', 'VENCIDA'] }
    },
    include: {
      proveedor: {
        select: {
          id: true,
          nombre: true,
          empresa: true,
          es_consultor: true,
          alias_pago: true,
          tarifa_hora_default: true,
          moneda_default: true,
          medio_pago_default: true,
        }
      },
      pagos_parciales: { orderBy: { fecha: 'desc' } }
    },
    orderBy: [{ updatedAt: 'desc' }, { fecha_vencimiento: 'asc' }]
  });

  const proveedoresList = await prisma.proveedor.findMany({
    select: {
      id: true,
      nombre: true,
      empresa: true,
      es_consultor: true,
      alias_pago: true,
      tarifa_hora_default: true,
      moneda_default: true,
      medio_pago_default: true,
    },
    orderBy: [{ es_consultor: 'desc' }, { nombre: 'asc' }],
  });

  // Calculate first day of the current month
  const primerDiaMes = new Date();
  primerDiaMes.setDate(1);
  primerDiaMes.setHours(0, 0, 0, 0);

  const oportunidadesMes = await prisma.oportunidad.findMany({
    where: {
      updatedAt: { gte: primerDiaMes }
    }
  });

  const toMxDateStr = (d: Date) =>
    new Intl.DateTimeFormat('en-CA', {
      timeZone: 'America/Mexico_City',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(d);

  const nowMxPrefix = toMxDateStr(new Date()).slice(0, 7); // YYYY-MM actual en CDMX

  const movimientos = dbMovimientos.map(m => {
    const rawFechaMx = toMxDateStr(m.fecha);
    const displayDate = new Date(`${rawFechaMx}T12:00:00`);
    return {
      id: m.id,
      fecha: format(displayDate, "dd MMM yyyy", { locale: es }),
      rawFecha: rawFechaMx,
      descripcion: m.descripcion,
      monto: m.monto,
      monto_usd: m.monto_usd,
      origen: m.origen,
      tipo: (m.sentido === 'INGRESO' ? 'Ingreso' : 'Egreso') as 'Ingreso' | 'Egreso',
      categoria: (m.sentido === 'INGRESO' ? m.categoria_ingreso : m.categoria_egreso) || '',
      es_fiscal: m.es_fiscal,
      linea_producto_id: m.linea_producto_id,
      producto_servicio_id: m.producto_servicio_id,
      proyecto_id: m.proyecto_id,
      proyecto_nombre: m.proyecto?.nombre,
      servicio_cliente_id: m.servicio_cliente_id,
      servicio_cliente_nombre: m.servicio_cliente
        ? `${m.servicio_cliente.codigo ? `${m.servicio_cliente.codigo} — ` : ''}${m.servicio_cliente.nombre}`
        : null,
      producto_servicio_nombre: m.producto_servicio?.nombre,
      linea_producto_nombre: m.linea_producto?.nombre
    };
  });

  const ingresosMes = dbMovimientos
    .filter(m => m.sentido === 'INGRESO' && toMxDateStr(m.fecha).startsWith(nowMxPrefix))
    .reduce((acc, curr) => acc + curr.monto, 0);

  const egresosMes = dbMovimientos
    .filter(m => m.sentido === 'EGRESO' && toMxDateStr(m.fecha).startsWith(nowMxPrefix))
    .reduce((acc, curr) => acc + curr.monto, 0);

  const balanceTotal = dbMovimientos.reduce((acc, curr) => {
    return curr.sentido === 'INGRESO' ? acc + curr.monto : acc - curr.monto;
  }, 0);

  const lineasProducto = await prisma.lineaProducto.findMany({
    where: { activa: true },
    include: { productos: true }
  });

  const proyectos = await prisma.proyecto.findMany({
    where: { estado: 'ACTIVO' },
    select: { id: true, nombre: true, codigo: true }
  });

  const [gastosStore, saldosInicialesStore] = await Promise.all([
    getGastosStore(),
    getSaldosInicialesStore(),
  ]);

  return (
    <ContableClient
      movimientos={movimientos}
      ingresosMes={ingresosMes}
      egresosMes={egresosMes}
      balanceTotal={balanceTotal}
      rawMovimientos={dbMovimientos}
      facturasPendientes={facturasCobrar}
      facturasCobrar={facturasCobrar}
      cuentasPorPagar={cuentasPorPagar}
      proveedores={proveedoresList}
      oportunidadesMes={oportunidadesMes}
      lineasProducto={lineasProducto}
      proyectos={proyectos}
      gastosStore={gastosStore}
      saldosInicialesStore={saldosInicialesStore}
    />
  );
}
