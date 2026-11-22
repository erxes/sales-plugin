import { InitialCategories, ProductCategories } from './CategoriesSheet';
import { Products } from './Products';
import { Search } from './Search';
import { ToggleRemainder } from './ToggleRemainder';

/** Search, categories and the menu: the left of the till. */
export const ProductsContainer = () => (
  <>
    <div className="-mt-1 flex flex-none items-center pb-3 pr-3">
      <Search />
      <div className="flex flex-auto overflow-hidden">
        <ProductCategories />
        <InitialCategories />
        <ToggleRemainder />
      </div>
    </div>
    <div className="flex flex-auto overflow-hidden relative">
      <Products />
    </div>
  </>
);
