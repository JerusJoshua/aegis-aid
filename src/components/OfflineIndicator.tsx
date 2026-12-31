import { WifiOff } from 'lucide-react';
import { useOnlineStatus } from '../hooks/useOnlineStatus';

interface OfflineIndicatorProps {
  message?: string;
}

export function OfflineIndicator({
  message = 'Offline Mode — First-aid guides, CPR coach, Medical ID QR, bystander cards, and timeline remain active on this device.',
}: OfflineIndicatorProps) {
  const isOnline = useOnlineStatus();

  if (isOnline) return null;

  return (
    <div
      role="status"
      className="border-b border-amber-200 bg-amber-50 px-4 py-2 text-xs text-amber-950"
    >
      <div className="mx-auto flex max-w-7xl items-center justify-center gap-2 text-center">
        <WifiOff className="h-3.5 w-3.5 shrink-0 text-amber-700" />
        <span className="font-medium">{message}</span>
      </div>
    </div>
  );
}
