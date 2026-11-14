import { Route, Routes } from 'react-router-dom';
import { ItemsPage } from './items/ItemsPage.tsx';

/** The page module web renders under `/sales/*` (loaded as `sales_ui/sales`). */
export const Sales = () => (
  <Routes>
    <Route index element={<ItemsPage />} />
  </Routes>
);
