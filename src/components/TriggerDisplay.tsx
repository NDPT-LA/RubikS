import React, { useState } from 'react';
import { Check, Copy } from 'lucide-react';
import { analyzeTriggers } from '../cube/triggers';
import type { TriggerKind } from '../cube/triggers';

interface TriggerDisplayProps {
  alg: string;
  compact?: boolean;
  showLabels?: boolean;
  copyable?: boolean;
  className?: string;
}

const KIND_STYLES: Record<TriggerKind, string> = {
  sexy: 'bg-cyan-500/15 text-cyan-200 border-cyan-500/35',
  sledge: 'bg-amber-500/15 text-amber-200 border-amber-500/35',
  sune: 'bg-emerald-500/15 text-emerald-200 border-emerald-500/35',
  insert: 'bg-indigo-500/15 text-indigo-200 border-indigo-500/35',
  wide: 'bg-fuchsia-500/15 text-fuchsia-200 border-fuchsia-500/35',
  slice: 'bg-sky-500/15 text-sky-200 border-sky-500/35',
  rotation: 'bg-rose-500/20 text-rose-200 border-rose-500/45',
  plain: 'bg-slate-800/80 text-slate-200 border-slate-700/70',
};

export const TriggerDisplay: React.FC<TriggerDisplayProps> = ({
  alg,
  compact = false,
  showLabels = false,
  copyable = false,
  className = '',
}) => {
  const [copied, setCopied] = useState(false);
  const chunks = analyzeTriggers(alg);

  if (!alg || alg === '(Đã sẵn)') {
    return <span className="text-slate-400 italic text-xs">(Không cần nước đi)</span>;
  }

  const handleCopy = () => {
    navigator.clipboard?.writeText(alg);
    setCopied(true);
    setTimeout(() => setCopied(false), 1400);
  };

  return (
    <div className={`flex flex-wrap items-center gap-1.5 ${className}`}>
      {chunks.map((c, idx) => (
        <span
          key={idx}
          title={c.label ? `${c.label}: ${c.tip ?? ''}` : c.text}
          className={`inline-flex items-center gap-1 rounded-md border font-mono font-semibold transition-colors ${
            compact ? 'px-1.5 py-0.5 text-xs' : 'px-2 py-0.5 text-sm'
          } ${KIND_STYLES[c.kind]}`}
        >
          <span>{c.text}</span>
          {showLabels && c.label && (
            <span className="text-[10px] font-sans font-medium opacity-75 border-l border-current/25 pl-1">
              {c.label}
            </span>
          )}
        </span>
      ))}
      {copyable && (
        <button
          type="button"
          onClick={handleCopy}
          title="Copy công thức"
          className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-xs text-slate-400 hover:text-slate-100 hover:bg-slate-800 border border-slate-800 transition-colors cursor-pointer"
        >
          {copied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
        </button>
      )}
    </div>
  );
};
