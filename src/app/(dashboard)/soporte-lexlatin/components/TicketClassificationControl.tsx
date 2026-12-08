'use client';

import { AlertTriangle, CalendarClock, CheckCircle2, Edit3, Loader2, RotateCcw } from 'lucide-react';
import type { JiraIssueSnapshot } from '@/types/jiraLexLatin';
import {
  AREA_TYPE_OPTIONS,
  classifyIssue,
  isDateExpectedForType,
  STRATEGIC_TYPE_OPTIONS,
  STRATEGIC_TYPE_SHORT_LABELS,
  type LexLatinAreaType,
  type StrategicAgreementType,
  type TicketClassificationOverride,
} from '@/lib/lexLatinClassification';

export const TYPE_BADGE_STYLES: Record<
  StrategicAgreementType,
  { pill: string; select: string; dot: string }
> = {
  FALLA: {
    pill: 'bg-rose-50 text-rose-800 border-rose-200',
    select: 'bg-rose-50 text-rose-900 border-rose-200 hover:border-rose-300 focus:border-rose-500',
    dot: 'bg-rose-500',
  },
  MEJORA: {
    pill: 'bg-[#eef4fb] text-[#00015c] border-[#0070c0]/25',
    select: 'bg-[#eef4fb] text-[#00015c] border-[#0070c0]/30 hover:border-[#0070c0] focus:border-[#0070c0]',
    dot: 'bg-[#0070c0]',
  },
  INVESTIGACION: {
    pill: 'bg-indigo-50 text-indigo-800 border-indigo-200',
    select: 'bg-indigo-50 text-indigo-900 border-indigo-200 hover:border-indigo-300 focus:border-indigo-500',
    dot: 'bg-indigo-500',
  },
  NUEVO_PROYECTO: {
    pill: 'bg-purple-50 text-purple-800 border-purple-200',
    select: 'bg-purple-50 text-purple-900 border-purple-200 hover:border-purple-300 focus:border-purple-500',
    dot: 'bg-purple-500',
  },
  CAMPUS_MARKETING: {
    pill: 'bg-emerald-50 text-emerald-800 border-emerald-200',
    select: 'bg-emerald-50 text-emerald-900 border-emerald-200 hover:border-emerald-300 focus:border-emerald-500',
    dot: 'bg-emerald-500',
  },
  SOPORTE_CONSULTA: {
    pill: 'bg-sky-50 text-sky-900 border-sky-200',
    select: 'bg-sky-50 text-sky-900 border-sky-200 hover:border-sky-300 focus:border-sky-500',
    dot: 'bg-sky-500',
  },
};

export function TicketTypeBadge({
  type,
  isManual = false,
  compact = false,
}: {
  type: StrategicAgreementType;
  isManual?: boolean;
  compact?: boolean;
}) {
  const style = TYPE_BADGE_STYLES[type] || TYPE_BADGE_STYLES.MEJORA;
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border font-bold whitespace-nowrap ${style.pill} ${
        compact ? 'px-2 py-0.5 text-[10px]' : 'px-2.5 py-0.5 text-[11px]'
      }`}
      title={isManual ? 'Clasificación definida manualmente' : 'Clasificación automática'}
    >
      <span className={`h-1.5 w-1.5 rounded-full shrink-0 ${style.dot}`} />
      {STRATEGIC_TYPE_SHORT_LABELS[type]}
      {isManual && <Edit3 className="h-2.5 w-2.5 opacity-75 shrink-0" />}
    </span>
  );
}

export function TargetDateCell({
  targetDate,
  strategicType,
  formatDate,
}: {
  targetDate: string | null;
  strategicType: StrategicAgreementType;
  formatDate: (value: string) => string;
}) {
  if (targetDate) {
    return (
      <span className="inline-flex items-center gap-1.5 text-slate-700 font-medium whitespace-nowrap">
        <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600 shrink-0" />
        {formatDate(targetDate)}
      </span>
    );
  }

  if (strategicType === 'FALLA') {
    return (
      <span
        className="inline-flex items-center gap-1 rounded-full border border-orange-200 bg-orange-50 px-2.5 py-0.5 text-xs font-bold text-orange-700 whitespace-nowrap"
        title="Falla sin fecha compromiso definida en Jira"
      >
        <AlertTriangle className="h-3 w-3 shrink-0" />
        Sin fecha
      </span>
    );
  }

  if (isDateExpectedForType(strategicType)) {
    return (
      <span
        className="inline-flex items-center gap-1 rounded-full border border-amber-200 bg-amber-50 px-2.5 py-0.5 text-xs font-semibold text-amber-800 whitespace-nowrap"
        title="Fecha objetivo pendiente de confirmar"
      >
        <CalendarClock className="h-3 w-3 shrink-0" />
        Sin fecha
      </span>
    );
  }

  const shortLabel = STRATEGIC_TYPE_SHORT_LABELS[strategicType];
  return (
    <span
      className="inline-flex items-center gap-1 rounded-full border border-slate-200 bg-slate-50 px-2.5 py-0.5 text-[11px] font-medium text-slate-500 whitespace-nowrap"
      title={`Por su tipo (${shortLabel}), no requiere fecha compromiso fija`}
    >
      Por definir · {shortLabel}
    </span>
  );
}

interface TicketClassificationControlProps {
  issue: JiraIssueSnapshot;
  override?: TicketClassificationOverride | null;
  saving?: boolean;
  showArea?: boolean;
  onSave: (issueKey: string, strategicType: StrategicAgreementType, area?: LexLatinAreaType) => void;
  onReset: (issueKey: string) => void;
}

export default function TicketClassificationControl({
  issue,
  override,
  saving = false,
  showArea = true,
  onSave,
  onReset,
}: TicketClassificationControlProps) {
  const classified = classifyIssue(issue, override);
  const style = TYPE_BADGE_STYLES[classified.strategicType] || TYPE_BADGE_STYLES.MEJORA;

  return (
    <div className="flex flex-col gap-1 min-w-[160px]">
      <div className="flex items-center gap-1">
        <select
          aria-label={`Tipo de ticket para ${issue.key}`}
          value={classified.strategicType}
          disabled={saving}
          onChange={(e) => {
            const nextType = e.target.value as StrategicAgreementType;
            onSave(issue.key, nextType, override?.area || classified.area);
          }}
          className={`w-full max-w-[175px] cursor-pointer rounded-lg border px-2 py-1 text-[11px] font-bold transition-colors focus:outline-none disabled:opacity-60 ${style.select}`}
        >
          {STRATEGIC_TYPE_OPTIONS.map((opt) => (
            <option key={opt.value} value={opt.value} className="bg-white text-slate-900 font-medium">
              {opt.shortLabel}
            </option>
          ))}
        </select>

        {saving ? (
          <Loader2 className="h-3.5 w-3.5 animate-spin text-[#0070c0] shrink-0" />
        ) : classified.isManualOverride ? (
          <button
            type="button"
            onClick={() => onReset(issue.key)}
            className="rounded-md p-1 text-[#0070c0] hover:bg-[#eef4fb] transition-colors shrink-0"
            title="Clasificación manual guardada — clic para volver a detección automática"
          >
            <RotateCcw className="h-3 w-3" />
          </button>
        ) : null}
      </div>

      {showArea && (
        <div className="flex items-center gap-1.5">
          <select
            aria-label={`Área LexLatin para ${issue.key}`}
            value={classified.area}
            disabled={saving}
            onChange={(e) => {
              const nextArea = e.target.value as LexLatinAreaType;
              onSave(issue.key, classified.strategicType, nextArea);
            }}
            className="w-full max-w-[175px] cursor-pointer rounded-md border border-transparent bg-transparent px-1 py-0.5 text-[10px] font-medium text-slate-500 hover:border-slate-200 hover:bg-white focus:border-[#0070c0] focus:bg-white focus:outline-none disabled:opacity-60"
          >
            {AREA_TYPE_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value} className="bg-white text-slate-800">
                {opt.label}
              </option>
            ))}
          </select>
          {classified.isManualOverride && (
            <span
              className="inline-flex items-center gap-0.5 rounded bg-[#00015c]/10 px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wider text-[#00015c] shrink-0"
              title={
                override?.updatedBy
                  ? `Ajustado manualmente por ${override.updatedBy}`
                  : 'Ajustado manualmente para el reporte'
              }
            >
              <Edit3 className="h-2.5 w-2.5" />
              Manual
            </span>
          )}
        </div>
      )}

      {!showArea && classified.isManualOverride && (
        <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-[#0070c0]">
          <Edit3 className="h-2.5 w-2.5" />
          Manual
        </span>
      )}
    </div>
  );
}
