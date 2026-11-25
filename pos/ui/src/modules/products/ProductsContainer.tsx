import { InitialCategories, ProductCategories } from './CategoriesSheet';
import { Products } from './Products';
import { Search } from './Search';
import { ToggleRemainder } from './ToggleRemainder';

/** Search, categories and the menu: the left of the till, on the tinted surface. */
export const ProductsContainer = () => (
  <>
    <div className="flex flex-none flex-col gap-3 pb-4 pr-3">
      <div className="flex items-center gap-2">
        <Search />
        <ToggleRemainder />
      </div>
      <div className="flex min-w-0 items-center gap-2">
        <ProductCategories />
        <div className="h-6 w-px flex-none bg-border" aria-hidden />
        <InitialCategories />
      </div>
    </div>
    <div className="relative flex flex-auto overflow-hidden">
      <Products />
    </div>
  </>
);
