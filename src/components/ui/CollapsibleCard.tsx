import React, { useState } from 'react';
import { ChevronDown, ChevronUp } from 'lucide-react';
import { Card, CardContent } from './Card';
import { cn } from '@/core/utils';

interface CollapsibleCardProps {
  title: string;
  subtitle?: string;
  icon: React.ReactNode;
  defaultOpen?: boolean;
  open?: boolean;
  onToggle?: () => void;
  badge?: React.ReactNode;
  children: React.ReactNode;
}

export const CollapsibleCard: React.FC<CollapsibleCardProps> = ({
  title,
  subtitle,
  icon,
  defaultOpen = false,
  open: controlledOpen,
  onToggle,
  badge,
  children,
}) => {
  const [internalOpen, setInternalOpen] = useState(defaultOpen);
  const isOpen = controlledOpen !== undefined ? controlledOpen : internalOpen;

  const handleToggle = () => {
    if (onToggle) {
      onToggle();
    } else {
      setInternalOpen((v) => !v);
    }
  };

  return (
    <Card>
      <CardContent className="p-0">
        <button
          type="button"
          onClick={handleToggle}
          className="w-full px-4 py-3.5 flex items-center justify-between gap-3 text-left hover:bg-white/[0.02] transition-colors active:scale-[0.99]"
        >
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 bg-[#18181c] border border-white/[0.06] text-zinc-300 rounded-xl flex items-center justify-center shrink-0">
              {icon}
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <span className="text-sm font-medium text-zinc-100 truncate">{title}</span>
                {badge}
              </div>
              {subtitle && (
                <div className="text-xs text-zinc-500 truncate mt-0.5">{subtitle}</div>
              )}
            </div>
          </div>
          <span className="text-zinc-500 shrink-0">
            {isOpen ? <ChevronUp size={16} strokeWidth={1.75} /> : <ChevronDown size={16} strokeWidth={1.75} />}
          </span>
        </button>

        {isOpen && (
          <div className={cn('px-4 pb-4 pt-3 border-t border-white/[0.05]')}>
            {children}
          </div>
        )}
      </CardContent>
    </Card>
  );
};

export default CollapsibleCard;
