'use client';

import React, { useState, useMemo } from 'react';
import {
  ShieldAlert,
  Sparkles,
  GraduationCap,
  FolderGit2,
  Copy,
  Check,
  ExternalLink,
  Layers,
  CheckCircle2,
  HelpCircle,
  TrendingUp,
  SearchCheck,
  LifeBuoy,
  Edit3,
  X,
} from 'lucide-react';
import { JiraIssueSnapshot } from '@/types/jiraLexLatin';
import {
  calculateStrategicBreakdown,
  generateEmailBulletsForEdith,
  type TicketClassificationOverrideMap,
} from '@/lib/lexLatinClassification';

interface Props {
  issues: JiraIssueSnapshot[];
  periodLabel: string;
  overrides?: TicketClassificationOverrideMap;
}

export default function StrategicBreakdownView({ issues, periodLabel, overrides }: Props) {
  const [copied, setCopied] = useState(false);
  const [activeTab, setActiveTab] = useState<'ACUERDOS' | 'CAMPUS' | 'PROYECTOS'>('ACUERDOS');
  const [showExplanationModal, setShowExplanationModal] = useState(false);

  const summary = useMemo(
    () => calculateStrategicBreakdown(issues, overrides),
    [issues, overrides],
  );

  const manualOverrideCount = useMemo(
    () => summary.classifiedIssues.filter((i) => i.isManualOverride).length,
    [summary],
  );

  const handleCopyBullets = () => {
    const text = generateEmailBulletsForEdith(summary, periodLabel);
    navigator.clipboard.writeText(text);
    setCopied(true);
    setTimeout(() => setCopied(false), 2500);
  };

  const { byAgreement, byArea, efficiency, campusIssues, projectIssues } = summary;
  const complexHoursPct =
    summary.totalHours > 0
      ? Math.round((efficiency.complexTicketsHours / summary.totalHours) * 100)
      : 0;

  return (
    <section className="rounded-3xl border border-slate-200 bg-white p-6 md:p-8 shadow-sm space-y-6">
      {/* Encabezado Principal */}
      <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4 border-b border-slate-100 pb-5">
        <div>
          <div className="flex items-center gap-2 mb-2 flex-wrap">
            <span className="px-3 py-1 bg-[#eef4fb] text-[#00015c] border border-[#0070c0]/25 text-xs font-black rounded-full uppercase tracking-wider flex items-center gap-1.5">
              <Sparkles className="w-3.5 h-3.5 text-[#0070c0]" /> Clasificación Ejecutiva de Acuerdos
            </span>
            <span className="px-2.5 py-0.5 bg-slate-100 text-slate-700 text-xs font-bold rounded-full">
              Solicitado por Edith Santos
            </span>
            {manualOverrideCount > 0 && (
              <span className="px-2.5 py-0.5 bg-[#00015c]/10 text-[#00015c] text-xs font-bold rounded-full flex items-center gap-1">
                <Edit3 className="w-3 h-3 text-[#0070c0]" />
                {manualOverrideCount} clasificado{manualOverrideCount === 1 ? '' : 's'} manualmente
              </span>
            )}
          </div>
          <h3 className="text-2xl font-black text-[#0a0b2e] tracking-tight">
            Desglose Estratégico y Alcance — {periodLabel}
          </h3>
          <p className="text-slate-500 text-sm mt-1 max-w-2xl">
            Distinción formal entre fallas de mantenimiento, mejoras evolutivas, investigación técnica, solicitudes de Campus, soporte y proyectos fuera de alcance.
          </p>
        </div>

        <div className="flex flex-wrap gap-2 w-full md:w-auto">
          <button
            type="button"
            onClick={() => setShowExplanationModal(true)}
            className="px-4 py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs font-bold transition-colors flex items-center gap-1.5"
            title="Ver diferencia entre Casos Productivos y Casos Complejos"
          >
            <HelpCircle className="w-4 h-4 text-slate-500" /> Glosario Productivos vs Complejos
          </button>
          <button
            type="button"
            onClick={handleCopyBullets}
            className="flex-1 md:flex-none px-5 py-2.5 bg-gradient-to-r from-[#00015c] to-[#0070c0] hover:opacity-95 text-white font-bold rounded-xl text-xs transition-all shadow-md shadow-[#00015c]/15 flex items-center justify-center gap-2"
          >
            {copied ? <Check className="w-4 h-4 text-emerald-300" /> : <Copy className="w-4 h-4" />}
            {copied ? 'Copiado al Portapapeles' : 'Copiar Puntos para Correo'}
          </button>
        </div>
      </div>

      {/* Tarjeta de Claridad Operativa */}
      <div className="bg-gradient-to-r from-[#00015c] via-[#0b0f6e] to-[#0070c0] text-white rounded-2xl p-5 grid grid-cols-1 md:grid-cols-4 gap-4">
        <div>
          <span className="text-[11px] font-bold uppercase tracking-wider text-blue-200/80 block">Total Bruto Jira</span>
          <span className="text-3xl font-black text-white">{efficiency.totalRawTickets}</span>
          <span className="text-xs text-blue-100/80 block mt-0.5">Tickets registrados en el periodo</span>
        </div>
        <div className="border-t md:border-t-0 md:border-l border-white/15 pt-3 md:pt-0 md:pl-4">
          <span className="text-[11px] font-bold uppercase tracking-wider text-rose-200 block">Hilos Duplicados</span>
          <span className="text-3xl font-black text-rose-300">-{efficiency.duplicatesCount}</span>
          <span className="text-xs text-blue-100/80 block mt-0.5">Respuestas &ldquo;Re:...&rdquo; consolidadas</span>
        </div>
        <div className="border-t md:border-t-0 md:border-l border-white/15 pt-3 md:pt-0 md:pl-4">
          <span className="text-[11px] font-bold uppercase tracking-wider text-emerald-200 block">Casos Netos Atendidos</span>
          <span className="text-3xl font-black text-emerald-300">{efficiency.netProductiveTickets}</span>
          <span className="text-xs text-blue-100/80 block mt-0.5">Requerimientos reales del mes</span>
        </div>
        <div className="border-t md:border-t-0 md:border-l border-white/15 pt-3 md:pt-0 md:pl-4">
          <span className="text-[11px] font-bold uppercase tracking-wider text-amber-200 block">Casos Complejos (+6h)</span>
          <span className="text-3xl font-black text-amber-300">{efficiency.complexTicketsCount}</span>
          <span className="text-xs text-amber-100/90 block mt-0.5">
            {efficiency.complexTicketsHours} h ({complexHoursPct}% del esfuerzo técnico)
          </span>
        </div>
      </div>

      {/* Categorías de Clasificación de Tickets */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
        {/* 1. Fallas / Mantenimiento Correctivo */}
        <div className="rounded-2xl border border-rose-200 bg-rose-50/50 p-5 space-y-3 relative overflow-hidden">
          <div className="flex justify-between items-start">
            <span className="p-2.5 bg-rose-100 text-rose-700 rounded-xl">
              <ShieldAlert className="w-5 h-5" />
            </span>
            <span className="text-[10px] font-extrabold px-2 py-0.5 bg-rose-200 text-rose-800 rounded-full uppercase">
              Mantenimiento
            </span>
          </div>
          <div>
            <h4 className="text-xs font-bold text-rose-900 uppercase tracking-wider">Fallas / Correctivo</h4>
            <div className="flex items-baseline gap-2 mt-1">
              <span className="text-3xl font-black text-rose-950">{byAgreement.fallasCount}</span>
              <span className="text-xs font-semibold text-rose-700">({byAgreement.fallasHours} h)</span>
            </div>
            <p className="text-xs text-rose-800/80 mt-1 leading-relaxed">
              Bugs en Drupal, incidencias de producción y parches de seguridad. Requieren fecha compromiso.
            </p>
          </div>
        </div>

        {/* 2. Mejoras / Evolución */}
        <div className="rounded-2xl border border-[#0070c0]/25 bg-[#eef4fb]/70 p-5 space-y-3 relative overflow-hidden">
          <div className="flex justify-between items-start">
            <span className="p-2.5 bg-[#0070c0]/15 text-[#0070c0] rounded-xl">
              <TrendingUp className="w-5 h-5" />
            </span>
            <span className="text-[10px] font-extrabold px-2 py-0.5 bg-[#0070c0]/15 text-[#00015c] rounded-full uppercase">
              Evolución
            </span>
          </div>
          <div>
            <h4 className="text-xs font-bold text-[#00015c] uppercase tracking-wider">Mejoras / Evolución</h4>
            <div className="flex items-baseline gap-2 mt-1">
              <span className="text-3xl font-black text-[#0a0b2e]">{byAgreement.mejorasCount}</span>
              <span className="text-xs font-semibold text-[#0070c0]">({byAgreement.mejorasHours} h)</span>
            </div>
            <p className="text-xs text-slate-700 mt-1 leading-relaxed">
              Optimización de vistas, búsquedas, taxonomías y flujos evolutivos de la plataforma.
            </p>
          </div>
        </div>

        {/* 3. Investigación / Análisis */}
        <div className="rounded-2xl border border-indigo-200 bg-indigo-50/50 p-5 space-y-3 relative overflow-hidden">
          <div className="flex justify-between items-start">
            <span className="p-2.5 bg-indigo-100 text-indigo-700 rounded-xl">
              <SearchCheck className="w-5 h-5" />
            </span>
            <span className="text-[10px] font-extrabold px-2 py-0.5 bg-indigo-200 text-indigo-800 rounded-full uppercase">
              Diagnóstico
            </span>
          </div>
          <div>
            <h4 className="text-xs font-bold text-indigo-900 uppercase tracking-wider">Investigación / Análisis</h4>
            <div className="flex items-baseline gap-2 mt-1">
              <span className="text-3xl font-black text-indigo-950">{byAgreement.investigacionCount}</span>
              <span className="text-xs font-semibold text-indigo-700">({byAgreement.investigacionHours} h)</span>
            </div>
            <p className="text-xs text-indigo-800/80 mt-1 leading-relaxed">
              Auditorías, análisis de causa raíz, viabilidad técnica y diagnósticos previos a desarrollo.
            </p>
          </div>
        </div>

        {/* 4. Campus LexLatin & Marketing */}
        <div className="rounded-2xl border border-emerald-200 bg-emerald-50/50 p-5 space-y-3 relative overflow-hidden">
          <div className="flex justify-between items-start">
            <span className="p-2.5 bg-emerald-100 text-emerald-700 rounded-xl">
              <GraduationCap className="w-5 h-5" />
            </span>
            <span className="text-[10px] font-extrabold px-2 py-0.5 bg-emerald-200 text-emerald-800 rounded-full uppercase">
              Campus &amp; Ventas
            </span>
          </div>
          <div>
            <h4 className="text-xs font-bold text-emerald-900 uppercase tracking-wider">Campus &amp; Marketing</h4>
            <div className="flex items-baseline gap-2 mt-1">
              <span className="text-3xl font-black text-emerald-950">{byAgreement.campusCount}</span>
              <span className="text-xs font-semibold text-emerald-700">({byAgreement.campusHours} h)</span>
            </div>
            <p className="text-xs text-emerald-800/80 mt-1 leading-relaxed">
              Landing pages del Programa Ejecutivo, páginas de agradecimiento, etiquetas y campañas.
            </p>
          </div>
        </div>

        {/* 5. Nuevos Proyectos (Fuera de Alcance) */}
        <div className="rounded-2xl border border-purple-200 bg-purple-50/50 p-5 space-y-3 relative overflow-hidden">
          <div className="flex justify-between items-start">
            <span className="p-2.5 bg-purple-100 text-purple-700 rounded-xl">
              <FolderGit2 className="w-5 h-5" />
            </span>
            <span className="text-[10px] font-extrabold px-2 py-0.5 bg-purple-200 text-purple-800 rounded-full uppercase">
              Cotizable
            </span>
          </div>
          <div>
            <h4 className="text-xs font-bold text-purple-900 uppercase tracking-wider">Nuevos Proyectos</h4>
            <div className="flex items-baseline gap-2 mt-1">
              <span className="text-3xl font-black text-purple-950">{byAgreement.proyectosCount}</span>
              <span className="text-xs font-semibold text-purple-700">({byAgreement.proyectosHours} h)</span>
            </div>
            <p className="text-xs text-purple-800/80 mt-1 leading-relaxed">
              Iniciativas fuera de alcance original (Ágora, AyudanteX, PerfilPlus, DataStudio) para cotización.
            </p>
          </div>
        </div>

        {/* 6. Soporte / Consulta */}
        <div className="rounded-2xl border border-sky-200 bg-sky-50/50 p-5 space-y-3 relative overflow-hidden">
          <div className="flex justify-between items-start">
            <span className="p-2.5 bg-sky-100 text-sky-700 rounded-xl">
              <LifeBuoy className="w-5 h-5" />
            </span>
            <span className="text-[10px] font-extrabold px-2 py-0.5 bg-sky-200 text-sky-900 rounded-full uppercase">
              Atención
            </span>
          </div>
          <div>
            <h4 className="text-xs font-bold text-sky-900 uppercase tracking-wider">Soporte / Consulta</h4>
            <div className="flex items-baseline gap-2 mt-1">
              <span className="text-3xl font-black text-sky-950">{byAgreement.soporteCount}</span>
              <span className="text-xs font-semibold text-sky-700">({byAgreement.soporteHours} h)</span>
            </div>
            <p className="text-xs text-sky-800/80 mt-1 leading-relaxed">
              Dudas operativas, gestión de accesos, permisos, capacitación y acompañamiento al equipo.
            </p>
          </div>
        </div>
      </div>

      {/* Tabs para Inspección Detallada */}
      <div className="space-y-4 pt-2">
        <div className="flex border-b border-slate-200 gap-2 overflow-x-auto">
          <button
            type="button"
            onClick={() => setActiveTab('ACUERDOS')}
            className={`px-4 py-2.5 text-xs font-bold border-b-2 transition-colors flex items-center gap-1.5 whitespace-nowrap ${
              activeTab === 'ACUERDOS'
                ? 'border-[#0070c0] text-[#00015c] bg-[#eef4fb]/60 rounded-t-xl'
                : 'border-transparent text-slate-500 hover:text-slate-800'
            }`}
          >
            <Layers className="w-3.5 h-3.5" /> Distribución por Áreas
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('CAMPUS')}
            className={`px-4 py-2.5 text-xs font-bold border-b-2 transition-colors flex items-center gap-1.5 whitespace-nowrap ${
              activeTab === 'CAMPUS'
                ? 'border-emerald-600 text-emerald-700 bg-emerald-50/40 rounded-t-xl'
                : 'border-transparent text-slate-500 hover:text-slate-800'
            }`}
          >
            <GraduationCap className="w-3.5 h-3.5" /> Solicitudes de Campus ({campusIssues.length})
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('PROYECTOS')}
            className={`px-4 py-2.5 text-xs font-bold border-b-2 transition-colors flex items-center gap-1.5 whitespace-nowrap ${
              activeTab === 'PROYECTOS'
                ? 'border-purple-600 text-purple-700 bg-purple-50/40 rounded-t-xl'
                : 'border-transparent text-slate-500 hover:text-slate-800'
            }`}
          >
            <FolderGit2 className="w-3.5 h-3.5" /> Proyectos Fuera de Alcance ({projectIssues.length})
          </button>
        </div>

        {/* Tab 1: Distribución por Áreas */}
        {activeTab === 'ACUERDOS' && (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="p-4 bg-slate-50 rounded-2xl border border-slate-200 space-y-3">
              <h4 className="text-xs font-bold text-slate-700 uppercase tracking-wider">
                Volumen de Requerimientos por Área
              </h4>
              <div className="space-y-2.5 text-xs">
                <div>
                  <div className="flex justify-between font-semibold mb-1">
                    <span>Operación Editorial &amp; Redacción (Drupal)</span>
                    <span className="font-mono text-slate-700">{byArea.editorialCount} tickets ({byArea.editorialHours} h)</span>
                  </div>
                  <div className="w-full bg-slate-200 rounded-full h-2">
                    <div className="bg-rose-500 h-2 rounded-full" style={{ width: `${Math.min(100, (byArea.editorialCount / (efficiency.netProductiveTickets || 1)) * 100)}%` }} />
                  </div>
                </div>

                <div>
                  <div className="flex justify-between font-semibold mb-1">
                    <span>Ágora, PerfilPlus &amp; Plataformas Comerciales</span>
                    <span className="font-mono text-slate-700">{byArea.agoraCount} tickets ({byArea.agoraHours} h)</span>
                  </div>
                  <div className="w-full bg-slate-200 rounded-full h-2">
                    <div className="bg-purple-500 h-2 rounded-full" style={{ width: `${Math.min(100, (byArea.agoraCount / (efficiency.netProductiveTickets || 1)) * 100)}%` }} />
                  </div>
                </div>

                <div>
                  <div className="flex justify-between font-semibold mb-1">
                    <span>Campus LexLatin &amp; Marketing Digital</span>
                    <span className="font-mono text-slate-700">{byArea.campusCount} tickets ({byArea.campusHours} h)</span>
                  </div>
                  <div className="w-full bg-slate-200 rounded-full h-2">
                    <div className="bg-emerald-500 h-2 rounded-full" style={{ width: `${Math.min(100, (byArea.campusCount / (efficiency.netProductiveTickets || 1)) * 100)}%` }} />
                  </div>
                </div>

                <div>
                  <div className="flex justify-between font-semibold mb-1">
                    <span>Infraestructura &amp; Soporte Técnico General</span>
                    <span className="font-mono text-slate-700">{byArea.infraCount} tickets ({byArea.infraHours} h)</span>
                  </div>
                  <div className="w-full bg-slate-200 rounded-full h-2">
                    <div className="bg-[#0070c0] h-2 rounded-full" style={{ width: `${Math.min(100, (byArea.infraCount / (efficiency.netProductiveTickets || 1)) * 100)}%` }} />
                  </div>
                </div>
              </div>
            </div>

            <div className="p-4 bg-slate-50 rounded-2xl border border-slate-200 flex flex-col justify-between">
              <div>
                <h4 className="text-xs font-bold text-slate-700 uppercase tracking-wider mb-2">
                  Lectura Ejecutiva para Edith
                </h4>
                <p className="text-xs text-slate-600 leading-relaxed">
                  El <strong>{complexHoursPct}%</strong> del tiempo técnico del mes se concentró en <strong>{efficiency.complexTicketsCount} casos complejos (+6 h)</strong> de alta intensidad, mientras que el resto corresponde a mantenimiento ágil, evolución editorial y campañas de Campus.
                </p>
                <div className="mt-3 bg-white p-3 rounded-xl border border-slate-200 text-xs text-slate-700 space-y-1">
                  <p className="font-bold flex items-center gap-1.5 text-[#00015c]">
                    <CheckCircle2 className="w-4 h-4 text-emerald-600" /> Valor Entregado a LexLatin:
                  </p>
                  <p className="text-[11px] text-slate-600">
                    • Continuidad y estabilidad editorial en Drupal sin pérdida de notas.<br />
                    • Campañas de Campus con landings y seguimiento analítico operativo.<br />
                    • Separación transparente entre mantenimiento correctivo, mejoras y nuevos proyectos.
                  </p>
                </div>
              </div>

              <div className="mt-4 pt-3 border-t border-slate-200 flex justify-between items-center text-xs">
                <span className="text-slate-500 font-medium">Requerimientos netos del periodo:</span>
                <span className="font-bold text-[#00015c] bg-[#eef4fb] px-2.5 py-0.5 rounded-md">
                  {efficiency.netProductiveTickets} casos · {summary.totalHours} h
                </span>
              </div>
            </div>
          </div>
        )}

        {/* Tab 2: Lista Específica de Campus */}
        {activeTab === 'CAMPUS' && (
          <div className="overflow-x-auto rounded-2xl border border-slate-200">
            <table className="w-full text-left border-collapse text-xs">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-500 uppercase font-semibold text-[10px]">
                <tr>
                  <th className="py-3 px-4">Clave</th>
                  <th className="py-3 px-4">Iniciativa de Campus</th>
                  <th className="py-3 px-4">Solicitante</th>
                  <th className="py-3 px-4">Estado</th>
                  <th className="py-3 px-4 text-right">Horas</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {campusIssues.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-8 text-center text-slate-500">
                      Sin solicitudes de Campus clasificadas en este periodo.
                    </td>
                  </tr>
                ) : (
                  campusIssues.map((issue) => (
                    <tr key={issue.key} className="hover:bg-slate-50 transition-colors">
                      <td className="py-3 px-4 font-mono font-bold text-[#0070c0] whitespace-nowrap">
                        <a href={issue.url} target="_blank" rel="noopener noreferrer" className="hover:underline flex items-center gap-1">
                          {issue.key} <ExternalLink className="w-3 h-3 text-slate-400" />
                        </a>
                      </td>
                      <td className="py-3 px-4 font-medium text-slate-800">
                        {issue.summary}
                      </td>
                      <td className="py-3 px-4 text-slate-500 whitespace-nowrap">
                        {issue.reporter || 'Campus'}
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap">
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200">
                          {issue.status}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-right font-mono font-bold text-slate-700">
                        {issue.timeWorkedHours > 0 ? `${issue.timeWorkedHours} h` : '—'}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        )}

        {/* Tab 3: Lista de Nuevos Proyectos */}
        {activeTab === 'PROYECTOS' && (
          <div className="overflow-x-auto rounded-2xl border border-slate-200">
            <table className="w-full text-left border-collapse text-xs">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-500 uppercase font-semibold text-[10px]">
                <tr>
                  <th className="py-3 px-4">Clave</th>
                  <th className="py-3 px-4">Iniciativa Fuera de Alcance</th>
                  <th className="py-3 px-4">Estatus Comercial</th>
                  <th className="py-3 px-4">Acción Requerida</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {projectIssues.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="py-8 text-center text-slate-500">
                      Sin iniciativas clasificadas como Nuevo Proyecto en este periodo.
                    </td>
                  </tr>
                ) : (
                  projectIssues.map((issue) => (
                    <tr key={issue.key} className="hover:bg-slate-50 transition-colors">
                      <td className="py-3 px-4 font-mono font-bold text-purple-600 whitespace-nowrap">
                        <a href={issue.url} target="_blank" rel="noopener noreferrer" className="hover:underline flex items-center gap-1">
                          {issue.key} <ExternalLink className="w-3 h-3 text-slate-400" />
                        </a>
                      </td>
                      <td className="py-3 px-4 font-medium text-slate-800">
                        {issue.summary}
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap">
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-purple-50 text-purple-700 border border-purple-200">
                          {issue.status}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-slate-500 text-[11px]">
                        Cotización y Aprobación de Edith / Fernando
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Modal Explicativo: Casos Productivos vs Casos Complejos */}
      {showExplanationModal && (
        <div className="fixed inset-0 z-50 bg-[#00015c]/55 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl max-w-lg w-full p-6 shadow-2xl border border-slate-100 space-y-4">
            <div className="flex justify-between items-center border-b border-slate-100 pb-3">
              <h4 className="text-base font-black text-[#0a0b2e]">
                Diferencia Operativa: Productivos vs. Complejos
              </h4>
              <button
                type="button"
                onClick={() => setShowExplanationModal(false)}
                className="text-slate-400 hover:text-slate-600 p-1 rounded-lg hover:bg-slate-100"
                aria-label="Cerrar glosario"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-3 text-xs text-slate-600 leading-relaxed">
              <div className="bg-slate-50 p-3.5 rounded-2xl border border-slate-200">
                <span className="font-bold text-[#0a0b2e] block mb-1">
                  1. Casos Productivos ({efficiency.netProductiveTickets} casos):
                </span>
                Son los tickets de Jira que tuvieron impacto real sobre la plataforma y fueron atendidos durante el mes. Excluye réplicas automáticas de correos duplicados ({efficiency.duplicatesCount}).
              </div>

              <div className="bg-[#eef4fb] p-3.5 rounded-2xl border border-[#0070c0]/20">
                <span className="font-bold text-[#00015c] block mb-1">
                  2. Casos Complejos (+6h, {efficiency.complexTicketsCount} casos):
                </span>
                No son opuestos a productivos; son una <strong>subdivisión de alta intensidad</strong>. Involucran cambios a nivel de código en Drupal, parches de seguridad o depuración de base de datos. Absorbieron {efficiency.complexTicketsHours} de las {summary.totalHours} horas del mes ({complexHoursPct}%).
              </div>
            </div>

            <button
              type="button"
              onClick={() => setShowExplanationModal(false)}
              className="w-full py-2.5 bg-[#00015c] hover:bg-[#0b0f6e] text-white font-bold rounded-xl text-xs transition-colors"
            >
              Entendido
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
