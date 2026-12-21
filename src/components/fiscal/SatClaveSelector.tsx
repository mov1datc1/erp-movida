'use client';

import React, { useState, useEffect, useRef } from 'react';
import { Search, ChevronDown, Check, Sparkles, Loader2, ShieldCheck } from 'lucide-react';
import { SAT_CLAVES_PROD_SERV } from '@/lib/fiscal/satCatalogos';

interface SatOption {
  clave: string;
  descripcion: string;
  categoria: string;
  usoMovida?: string;
  source?: 'movida' | 'sat_facturapi';
}

interface SatClaveSelectorProps {
  value: string;
  onChange: (clave: string, suggestedUnit?: string) => void;
  disabled?: boolean;
  compact?: boolean;
  placeholder?: string;
}

export function SatClaveSelector({
  value,
  onChange,
  disabled = false,
  compact = false,
  placeholder = 'Buscar clave SAT (8 dígitos o palabra clave)...',
}: SatClaveSelectorProps) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [remoteResults, setRemoteResults] = useState<SatOption[]>([]);
  const [loadingRemote, setLoadingRemote] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    if (open) {
      document.addEventListener('mousedown', handleClickOutside);
    }
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [open]);

  // Búsqueda remota opcional contra catálogo oficial del SAT vía Facturapi
  useEffect(() => {
    if (!open) return;
    const trimmed = query.trim();
    if (trimmed.length < 3) {
      setRemoteResults([]);
      setLoadingRemote(false);
      return;
    }

    let cancelled = false;
    const timer = setTimeout(async () => {
      setLoadingRemote(true);
      try {
        const res = await fetch(`/api/fiscal/sat-buscar?q=${encodeURIComponent(trimmed)}`);
        if (!res.ok) return;
        const data = await res.json();
        if (!cancelled && Array.isArray(data.results)) {
          setRemoteResults(data.results.filter((r: SatOption) => r.source === 'sat_facturapi'));
        }
      } catch {
        // Fallback silencioso a catálogo local
      } finally {
        if (!cancelled) setLoadingRemote(false);
      }
    }, 320);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [query, open]);

  const currentLocal = SAT_CLAVES_PROD_SERV.find((c) => c.clave === value);
  const qLower = query.trim().toLowerCase();

  const filteredLocal = SAT_CLAVES_PROD_SERV.filter(
    (c) =>
      !qLower ||
      c.clave.includes(qLower) ||
      c.descripcion.toLowerCase().includes(qLower) ||
      c.usoMovida.toLowerCase().includes(qLower) ||
      c.categoria.toLowerCase().includes(qLower)
  );

  // Agrupar locales por categoría
  const grouped = filteredLocal.reduce<Record<string, typeof SAT_CLAVES_PROD_SERV>>((acc, item) => {
    if (!acc[item.categoria]) acc[item.categoria] = [];
    acc[item.categoria].push(item);
    return acc;
  }, {});

  const isExactCustom8Digit =
    /^\d{8}$/.test(query.trim()) &&
    !SAT_CLAVES_PROD_SERV.some((c) => c.clave === query.trim()) &&
    !remoteResults.some((c) => c.clave === query.trim());

  const isValidKey = /^\d{8}$/.test((value || '').trim());

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        disabled={disabled}
        onClick={() => !disabled && setOpen((prev) => !prev)}
        className={`w-full flex items-center justify-between gap-2 text-left border rounded-xl bg-white transition-all disabled:opacity-60 disabled:bg-slate-50 ${
          compact ? 'px-2.5 py-1.5 text-xs' : 'px-3 py-2 text-sm'
        } ${
          open
            ? 'border-[#0070c0] ring-2 ring-[#0070c0]/20'
            : isValidKey
              ? 'border-slate-200 hover:border-[#0070c0]/60'
              : 'border-amber-300 bg-amber-50/40'
        }`}
      >
        <div className="min-w-0 flex-1 flex items-center gap-2">
          <span
            className={`font-mono font-bold shrink-0 px-1.5 py-0.5 rounded ${
              isValidKey
                ? 'bg-[#00015c]/8 text-[#00015c]'
                : 'bg-amber-100 text-amber-800'
            } ${compact ? 'text-[11px]' : 'text-xs'}`}
          >
            {value || '--------'}
          </span>
          <span className="truncate text-slate-700 font-medium">
            {currentLocal
              ? currentLocal.descripcion
              : isValidKey
                ? 'Clave SAT personalizada (8 dígitos)'
                : 'Seleccionar clave SAT...'}
          </span>
        </div>
        <ChevronDown className={`w-4 h-4 text-slate-400 shrink-0 transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>

      {open && (
        <div className="absolute z-50 left-0 right-0 mt-1.5 bg-white border border-slate-200 rounded-2xl shadow-2xl overflow-hidden min-w-[300px]">
          <div className="p-2.5 border-b border-slate-100 bg-slate-50">
            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                autoFocus
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={placeholder}
                className="w-full pl-9 pr-8 py-1.5 text-xs bg-white border border-slate-200 rounded-lg outline-none focus:border-[#0070c0] text-slate-800"
              />
              {loadingRemote && (
                <Loader2 className="w-3.5 h-3.5 text-[#0070c0] animate-spin absolute right-2.5 top-1/2 -translate-y-1/2" />
              )}
            </div>
            <p className="text-[10px] text-slate-500 mt-1 px-0.5 flex items-center gap-1">
              <ShieldCheck className="w-3 h-3 text-[#0070c0]" />
              Escribe &quot;desarrollo&quot;, &quot;soporte&quot;, &quot;ads&quot;, &quot;redes&quot;, &quot;hosting&quot; o pega una clave SAT de 8 dígitos.
            </p>
          </div>

          <div className="max-h-72 overflow-y-auto p-1.5 space-y-2">
            {isExactCustom8Digit && (
              <button
                type="button"
                onClick={() => {
                  onChange(query.trim());
                  setOpen(false);
                  setQuery('');
                }}
                className="w-full text-left px-3 py-2 rounded-xl bg-indigo-50 hover:bg-indigo-100 border border-indigo-200 transition-colors flex items-center justify-between"
              >
                <div>
                  <span className="font-mono font-bold text-xs text-indigo-800">{query.trim()}</span>
                  <span className="text-xs text-indigo-700 ml-2">Usar esta clave SAT de 8 dígitos</span>
                </div>
                <Sparkles className="w-3.5 h-3.5 text-indigo-600" />
              </button>
            )}

            {Object.entries(grouped).map(([categoria, items]) => (
              <div key={categoria}>
                <div className="px-2.5 py-1 text-[10px] font-extrabold uppercase tracking-wider text-slate-400">
                  {categoria}
                </div>
                <div className="space-y-0.5">
                  {items.map((opt) => {
                    const selected = opt.clave === value;
                    return (
                      <button
                        key={opt.clave}
                        type="button"
                        onClick={() => {
                          onChange(opt.clave, opt.unidadSugerida);
                          setOpen(false);
                          setQuery('');
                        }}
                        className={`w-full text-left px-2.5 py-2 rounded-xl transition-colors flex items-start justify-between gap-2 ${
                          selected
                            ? 'bg-[#00015c]/8 text-[#00015c]'
                            : 'hover:bg-slate-50 text-slate-700'
                        }`}
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <span className="font-mono font-bold text-xs text-[#00015c]">{opt.clave}</span>
                            <span className="text-xs font-semibold text-slate-800 truncate">{opt.descripcion}</span>
                          </div>
                          <p className="text-[11px] text-slate-500 mt-0.5 leading-snug">{opt.usoMovida}</p>
                        </div>
                        {selected && <Check className="w-4 h-4 text-[#0070c0] shrink-0 mt-0.5" />}
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}

            {remoteResults.length > 0 && (
              <div>
                <div className="px-2.5 py-1 text-[10px] font-extrabold uppercase tracking-wider text-emerald-600 flex items-center gap-1">
                  <Sparkles className="w-3 h-3" /> Catálogo Oficial SAT (en vivo vía Facturapi)
                </div>
                <div className="space-y-0.5">
                  {remoteResults.map((opt) => (
                    <button
                      key={opt.clave}
                      type="button"
                      onClick={() => {
                        onChange(opt.clave);
                        setOpen(false);
                        setQuery('');
                      }}
                      className="w-full text-left px-2.5 py-2 rounded-xl hover:bg-emerald-50/70 transition-colors flex items-start justify-between gap-2"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="font-mono font-bold text-xs text-emerald-800">{opt.clave}</span>
                          <span className="text-xs font-semibold text-slate-800">{opt.descripcion}</span>
                        </div>
                      </div>
                      {opt.clave === value && <Check className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {filteredLocal.length === 0 && remoteResults.length === 0 && !isExactCustom8Digit && (
              <div className="px-3 py-5 text-center text-xs text-slate-500">
                {loadingRemote
                  ? 'Consultando catálogo oficial del SAT...'
                  : 'Sin coincidencias. Puedes escribir directamente cualquier clave SAT oficial de 8 dígitos.'}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
