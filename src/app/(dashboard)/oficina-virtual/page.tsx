import React from 'react';
import Link from 'next/link';
import { ShieldAlert, ArrowLeft } from 'lucide-react';
import { createClient } from '@/utils/supabase/server';
import { prisma } from '@/lib/prisma';
import { hasPermission, isSuperAdmin } from '@/lib/rbac';
import { getMovidaHQSnapshot } from '@/lib/hq/hqService';
import MovidaHQClient from './MovidaHQClient';

export const dynamic = 'force-dynamic';

export default async function OficinaVirtualPage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  let profile = null;
  if (user) {
    profile = await prisma.profile.findUnique({
      where: { auth_id: user.id },
      include: { app_role: true },
    });
  }

  const canView = hasPermission(profile, 'oficina-virtual', 'ver');
  if (!user || !canView) {
    return (
      <div className="flex-1 flex items-center justify-center p-8 bg-[#eef4fb] min-h-screen">
        <div className="max-w-md w-full bg-white rounded-2xl border border-slate-200 shadow-lg p-8 text-center">
          <div className="w-14 h-14 rounded-2xl bg-[#00015c]/10 text-[#00015c] flex items-center justify-center mx-auto mb-4">
            <ShieldAlert className="w-7 h-7" />
          </div>
          <h1 className="text-xl font-extrabold text-[#00015c] mb-2">
            Acceso restringido a Movida HQ
          </h1>
          <p className="text-sm text-slate-600 mb-6">
            La Oficina Virtual de Agentes Autónomos está reservada para administradores y roles designados en{' '}
            <strong>Configuración → Roles y Permisos</strong>.
          </p>
          <Link
            href="/"
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#00015c] hover:bg-[#0070c0] text-white text-sm font-semibold transition-colors"
          >
            <ArrowLeft className="w-4 h-4" />
            Volver al inicio
          </Link>
        </div>
      </div>
    );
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

  const permissions = {
    canView: true,
    canCreate: hasPermission(profile, 'oficina-virtual', 'crear'),
    canEdit: hasPermission(profile, 'oficina-virtual', 'editar'),
    isSuperAdmin: isSuperAdmin(profile),
  };

  const snapshot = await getMovidaHQSnapshot({
    currentUser: { nombre, email, initials },
    permissions,
  });

  return <MovidaHQClient initialSnapshot={snapshot} />;
}
