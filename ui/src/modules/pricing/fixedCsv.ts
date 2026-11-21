/** A fixed price file's row: the product's code and its price as typed, in whole units. */
type CsvRow = { code: string; newPrice: number };

const HEADERS = {
  code: ['productcode', 'product code', 'code'],
  price: ['newprice', 'new price', 'price'],
};

/**
 * The rows of a CSV of product codes and prices. A first row whose price is no number is the
 * header, which may put the columns elsewhere; without it the code is first and the price second.
 */
export const parseFixedCsv = (text: string): CsvRow[] => {
  const lines = text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => line.split(',').map((cell) => cell.trim()));

  const [first = []] = lines;
  const header = Number.isNaN(Number.parseFloat(first[1] ?? ''));
  const names = first.map((cell) => cell.toLowerCase());

  const codeAt = header
    ? Math.max(
        0,
        names.findIndex((name) => HEADERS.code.includes(name)),
      )
    : 0;

  const found = names.findIndex((name) => HEADERS.price.includes(name));
  const priceAt = header && found >= 0 ? found : 1;

  return (header ? lines.slice(1) : lines).flatMap((cells) => {
    const code = cells[codeAt];
    const newPrice = Number.parseFloat(cells[priceAt] ?? '');

    return code && !Number.isNaN(newPrice) && newPrice >= 0 ? [{ code, newPrice }] : [];
  });
};
