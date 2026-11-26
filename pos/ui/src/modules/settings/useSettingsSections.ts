import {
  CreditCardIcon,
  type LucideIcon,
  PaletteIcon,
  PrinterIcon,
  RefreshCwIcon,
  UserIcon,
} from 'lucide-react';
import { useSearchParams } from 'react-router';
import { useConfig } from '@/hooks/useConfig';

export type SettingsSectionKey = 'profile' | 'appearance' | 'printing' | 'terminal' | 'sync';

interface SettingsSectionItem {
  value: SettingsSectionKey;
  label: string;
  icon: LucideIcon;
  /** Sections of a group sit together in the navigation. */
  group: 'pos' | 'data';
}

const PROFILE: SettingsSectionItem = {
  value: 'profile',
  group: 'pos',
  label: 'Профайл',
  icon: UserIcon,
};

const SECTIONS: SettingsSectionItem[] = [
  PROFILE,
  { value: 'appearance', group: 'pos', label: 'Харагдах байдал', icon: PaletteIcon },
  { value: 'printing', group: 'pos', label: 'Хэвлэлт', icon: PrinterIcon },
  { value: 'terminal', group: 'data', label: 'Картын терминал', icon: CreditCardIcon },
  { value: 'sync', group: 'data', label: 'Синк ба өгөгдөл', icon: RefreshCwIcon },
];

/**
 * The settings sections this POS has, and the one open, kept in the URL (`?section=`) so a reload
 * or a shared link opens it again. Printing shows when the POS prints kitchen tickets without a
 * kitchen screen, the terminal when it takes Golomt's cards.
 */
export const useSettingsSections = () => {
  const { config } = useConfig();
  const [params, setParams] = useSearchParams();
  const { isActive, isPrint } = config.pos.kitchenScreen;
  const hasPrinting = isPrint && !isActive;
  const hasTerminal = config.pos.paymentTypes.some((one) => one.type === 'golomtCard');

  const sections = SECTIONS.filter(
    (item) =>
      (item.value !== 'printing' || hasPrinting) && (item.value !== 'terminal' || hasTerminal),
  );

  const active = sections.find((item) => item.value === params.get('section')) ?? PROFILE;

  const setSection = (value: SettingsSectionKey) =>
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        next.set('section', value);

        return next;
      },
      { replace: true },
    );

  return { sections, active, setSection };
};
