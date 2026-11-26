import { useConfig } from '@/hooks/useConfig';

/** A till user's name in the logs, from the POS's users. */
export const useUserLabel = () => {
  const { config } = useConfig();

  return (userId: string) => {
    const user = config.users.find((one) => one.id === userId);

    return user?.fullName?.trim() || user?.email || userId || 'Тодорхойгүй хэрэглэгч';
  };
};
