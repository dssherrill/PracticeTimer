import { useAppColors } from '../theme';
import type { SessionStatus } from '../types';

/** Label and color describing the live session status. */
export function useStatusDisplay(status: SessionStatus): { label: string; color: string } {
  const colors = useAppColors();
  switch (status) {
    case 'waiting':
      return { label: 'LISTENING…', color: colors.textSecondary };
    case 'playing':
      return { label: 'PLAYING', color: colors.playing };
    case 'resting':
      return { label: 'RESTING', color: colors.resting };
    default:
      return { label: 'READY', color: colors.textSecondary };
  }
}
