import { parseAsString, useQueryState } from 'nuqs';

export const useKitchenPanel = () => useQueryState('orderId', parseAsString);
