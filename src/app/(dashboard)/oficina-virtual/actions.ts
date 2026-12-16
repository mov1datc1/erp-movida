'use server';

import { revalidatePath } from 'next/cache';
import { createClient } from '@/utils/supabase/server';
import { prisma } from '@/lib/prisma';
import { hasPermission, isSuperAdmin } from '@/lib/rbac';
import {
  assignCustomTaskToAgent,
  getMovidaHQSnapshot,
  resolveHQApproval,
  runAllActiveHQAgents,
  runSingleAgentScan,
  toggleAgentConfigFlags,
  triggerMarketingGeneration,
} from '@/lib/hq/hqService';
import type { HQAgentKey, HQPermissions, HQSnapshot } from '@/lib/hq/types';
import type { MarketingChannel } from '@/lib/hq/comercialMarketingAgent';

async function getAuthorizedContext(requiredAction: 'ver' | 'crear' | 'editar') {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    throw new Error('Debes iniciar sesión para acceder a Movida HQ.');
  }

  const profile = await prisma.profile.findUnique({
    where: { auth_id: user.id },
    include: { app_role: true },
  });

  if (!hasPermission(profile, 'oficina-virtual', requiredAction)) {
    throw new Error('No tienes permisos suficientes en el módulo Movida HQ para realizar esta acción.');
  }

  const nombre = profile?.nombre || user.email?.split('@')[0] || 'Socio';
  const email = user.email || 'admin@movidatci.com';
  const initials =
    nombre
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((s) => s[0].toUpperCase())
      .join('') || 'MV';

  const permissions: HQPermissions = {
    canView: hasPermission(profile, 'oficina-virtual', 'ver'),
    canCreate: hasPermission(profile, 'oficina-virtual', 'crear'),
    canEdit: hasPermission(profile, 'oficina-virtual', 'editar'),
    isSuperAdmin: isSuperAdmin(profile),
  };

  return {
    currentUser: { nombre, email, initials },
    permissions,
  };
}

export async function refreshHQAction(): Promise<{
  success: boolean;
  snapshot?: HQSnapshot;
  error?: string;
}> {
  try {
    const ctx = await getAuthorizedContext('ver');
    const snapshot = await getMovidaHQSnapshot(ctx);
    return { success: true, snapshot };
  } catch (err: any) {
    return { success: false, error: err?.message || 'Error actualizando Movida HQ.' };
  }
}

export async function runAgentScanAction(agentKey: HQAgentKey): Promise<{
  success: boolean;
  message?: string;
  snapshot?: HQSnapshot;
  error?: string;
}> {
  try {
    const ctx = await getAuthorizedContext('crear');
    const res = await runSingleAgentScan({
      agentKey,
      triggeredBy: ctx.currentUser.nombre,
    });
    revalidatePath('/oficina-virtual');
    const snapshot = await getMovidaHQSnapshot(ctx);
    return { success: res.success, message: res.message, snapshot };
  } catch (err: any) {
    return { success: false, error: err?.message || 'Error ejecutando escaneo del agente.' };
  }
}

export async function runAllAgentsScanAction(): Promise<{
  success: boolean;
  message?: string;
  snapshot?: HQSnapshot;
  error?: string;
}> {
  try {
    const ctx = await getAuthorizedContext('crear');
    const res = await runAllActiveHQAgents({ triggeredBy: ctx.currentUser.nombre });
    revalidatePath('/oficina-virtual');
    const snapshot = await getMovidaHQSnapshot(ctx);
    return { success: true, message: res.summary, snapshot };
  } catch (err: any) {
    return { success: false, error: err?.message || 'Error ejecutando orquestación completa.' };
  }
}

export async function assignTaskToAgentAction(
  agentKey: HQAgentKey,
  instruction: string
): Promise<{
  success: boolean;
  message?: string;
  snapshot?: HQSnapshot;
  error?: string;
}> {
  try {
    const ctx = await getAuthorizedContext('crear');
    const res = await assignCustomTaskToAgent({
      agentKey,
      instruction,
      userName: ctx.currentUser.nombre,
    });
    revalidatePath('/oficina-virtual');
    const snapshot = await getMovidaHQSnapshot(ctx);
    return { success: res.success, message: res.message, snapshot };
  } catch (err: any) {
    return { success: false, error: err?.message || 'Error asignando tarea al agente.' };
  }
}

export async function generateMarketingPackAction(params: {
  channel: MarketingChannel;
  topic?: string;
}): Promise<{
  success: boolean;
  message?: string;
  snapshot?: HQSnapshot;
  error?: string;
}> {
  try {
    const ctx = await getAuthorizedContext('crear');
    const res = await triggerMarketingGeneration({
      channel: params.channel,
      topic: params.topic,
      userName: ctx.currentUser.nombre,
    });
    revalidatePath('/oficina-virtual');
    const snapshot = await getMovidaHQSnapshot(ctx);
    return { success: res.success, message: res.message, snapshot };
  } catch (err: any) {
    return { success: false, error: err?.message || 'Error generando contenido marketing.' };
  }
}

export async function resolveApprovalAction(params: {
  approvalId: string;
  decision: 'APROBAR' | 'RECHAZAR';
  editedSubject?: string;
  editedContent?: string;
  editedRecipient?: string;
}): Promise<{
  success: boolean;
  message?: string;
  snapshot?: HQSnapshot;
  error?: string;
}> {
  try {
    const ctx = await getAuthorizedContext('editar');
    const res = await resolveHQApproval({
      approvalId: params.approvalId,
      decision: params.decision,
      approverName: ctx.currentUser.nombre,
      editedSubject: params.editedSubject,
      editedContent: params.editedContent,
      editedRecipient: params.editedRecipient,
    });
    revalidatePath('/oficina-virtual');
    revalidatePath('/crm/clientes');
    revalidatePath('/crm/facturacion');
    const snapshot = await getMovidaHQSnapshot(ctx);
    return { success: res.success, message: res.message, snapshot };
  } catch (err: any) {
    return { success: false, error: err?.message || 'Error procesando aprobación.' };
  }
}

export async function toggleAgentFlagsAction(params: {
  agentKey: HQAgentKey;
  pausado?: boolean;
  requiereAprobacion?: boolean;
}): Promise<{
  success: boolean;
  message?: string;
  snapshot?: HQSnapshot;
  error?: string;
}> {
  try {
    const ctx = await getAuthorizedContext('editar');
    const res = await toggleAgentConfigFlags({
      agentKey: params.agentKey,
      pausado: params.pausado,
      requiereAprobacion: params.requiereAprobacion,
      userName: ctx.currentUser.nombre,
    });
    revalidatePath('/oficina-virtual');
    const snapshot = await getMovidaHQSnapshot(ctx);
    return { success: res.success, message: res.message, snapshot };
  } catch (err: any) {
    return { success: false, error: err?.message || 'Error actualizando configuración del agente.' };
  }
}
