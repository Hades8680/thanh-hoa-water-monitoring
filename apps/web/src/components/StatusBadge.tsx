import {
  AlertOctagon,
  AlertTriangle,
  CheckCircle2,
  Clock,
  HelpCircle,
  WifiOff,
  Wrench,
} from 'lucide-react';
import clsx from 'clsx';

export type BadgeTone = 'GREEN' | 'YELLOW' | 'RED' | 'NO_DATA' | 'INFO' | 'NEUTRAL';

const TONE_STYLES: Record<BadgeTone, string> = {
  GREEN: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  YELLOW: 'bg-amber-50 text-amber-800 border-amber-200',
  RED: 'bg-rose-50 text-rose-800 border-rose-200',
  NO_DATA: 'bg-slate-100 text-slate-600 border-slate-300',
  INFO: 'bg-sky-50 text-sky-800 border-sky-200',
  NEUTRAL: 'bg-slate-100 text-slate-700 border-slate-200',
};

export function StatusBadge({
  tone,
  label,
  icon = 'auto',
  size = 'sm',
}: {
  tone: BadgeTone;
  label: string;
  icon?: 'auto' | 'wifi-off' | 'wrench' | 'clock' | 'none';
  size?: 'xs' | 'sm';
}) {
  const iconCls = size === 'xs' ? 'w-3 h-3 shrink-0' : 'w-3.5 h-3.5 shrink-0';

  const renderIcon = () => {
    if (icon === 'none') return null;
    if (icon === 'wifi-off') return <WifiOff className={iconCls} />;
    if (icon === 'wrench') return <Wrench className={iconCls} />;
    if (icon === 'clock') return <Clock className={iconCls} />;
    switch (tone) {
      case 'GREEN':
        return <CheckCircle2 className={iconCls} />;
      case 'YELLOW':
        return <AlertTriangle className={iconCls} />;
      case 'RED':
        return <AlertOctagon className={iconCls} />;
      case 'NO_DATA':
        return <HelpCircle className={iconCls} />;
      default:
        return <Clock className={iconCls} />;
    }
  };

  return (
    <span
      className={clsx(
        'inline-flex items-center gap-1 rounded-full border font-medium whitespace-nowrap',
        size === 'xs' ? 'px-2 py-0.5 text-[11px]' : 'px-2.5 py-0.5 text-xs',
        TONE_STYLES[tone],
      )}
    >
      {renderIcon()}
      <span>{label}</span>
    </span>
  );
}

export function QualityTrafficBadge({ status }: { status: string }) {
  switch (status) {
    case 'GREEN':
      return <StatusBadge tone="GREEN" label="Đạt chuẩn" />;
    case 'YELLOW':
      return <StatusBadge tone="YELLOW" label="Cảnh báo" />;
    case 'RED':
      return <StatusBadge tone="RED" label="Vượt ngưỡng / Đỏ" />;
    default:
      return <StatusBadge tone="NO_DATA" label="Không đủ dữ liệu" />;
  }
}

export function StationConnBadge({ status }: { status: string }) {
  switch (status) {
    case 'ONLINE':
      return <StatusBadge tone="GREEN" label="Trực tuyến" />;
    case 'SIGNAL_LOSS':
      return <StatusBadge tone="YELLOW" label="Mất tín hiệu >30p" icon="wifi-off" />;
    case 'MAINTENANCE':
      return <StatusBadge tone="INFO" label="Đang bảo trì" icon="wrench" />;
    default:
      return <StatusBadge tone="NO_DATA" label="Không đủ dữ liệu" />;
  }
}
