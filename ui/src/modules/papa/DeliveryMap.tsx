import { IconMinus, IconPlus } from '@tabler/icons-react';
import { Button, PanelSection } from 'erxes-ui';
import type { MouseEvent } from 'react';
import { useTranslation } from 'react-i18next';
import type { PapaDelivery } from '~/lib/types.ts';

export type Point = { latitude: number; longitude: number };

type Pixel = { x: number; y: number };

const TILE = 256;

// The drawn canvas (h-128 w-192); the panel shows its middle.
const WIDTH = 768;
const HEIGHT = 512;

// The most the points may spread, in pixels, to stay in view.
const SPREAD_X = 300;
const SPREAD_Y = 180;
const MIN_ZOOM = 10;
const MAX_ZOOM = 18;

/** Ulaanbaatar's centre, shown before there is a pin. */
export const CITY: Point = { latitude: 47.918, longitude: 106.917 };

const pointOf = (latitude: number | null, longitude: number | null): Point | null =>
  latitude === null || longitude === null ? null : { latitude, longitude };

/** Web Mercator pixel of a point at `zoom`. */
const pixelOf = ({ latitude, longitude }: Point, zoom: number): Pixel => {
  const size = TILE * 2 ** zoom;
  const lat = (latitude * Math.PI) / 180;

  return {
    x: ((longitude + 180) / 360) * size,
    y: ((1 - Math.log(Math.tan(lat) + 1 / Math.cos(lat)) / Math.PI) / 2) * size,
  };
};

/** The point at a Web Mercator pixel. */
const pointAt = ({ x, y }: Pixel, zoom: number): Point => {
  const size = TILE * 2 ** zoom;

  return {
    latitude: (Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / size))) * 180) / Math.PI,
    longitude: (x / size) * 360 - 180,
  };
};

/** The closest zoom that keeps every point in view. */
const zoomFor = (points: Point[]): number => {
  const fits = (zoom: number) => {
    const pixels = points.map((point) => pixelOf(point, zoom));
    const xs = pixels.map((pixel) => pixel.x);
    const ys = pixels.map((pixel) => pixel.y);

    return (
      Math.max(...xs) - Math.min(...xs) <= SPREAD_X && Math.max(...ys) - Math.min(...ys) <= SPREAD_Y
    );
  };

  return [16, 15, 14, 13, 12, 11].find(fits) ?? MIN_ZOOM;
};

const range = (from: number, to: number) =>
  Array.from({ length: to - from + 1 }, (_, index) => from + index);

/** The tiles under the canvas, placed from its top left corner. */
const tilesFor = (origin: Pixel, zoom: number) =>
  range(Math.floor(origin.y / TILE), Math.floor((origin.y + HEIGHT) / TILE)).flatMap((row) =>
    range(Math.floor(origin.x / TILE), Math.floor((origin.x + WIDTH) / TILE)).map((column) => ({
      key: `${String(column)}/${String(row)}`,
      src: `https://tile.openstreetmap.org/${String(zoom)}/${String(column)}/${String(row)}.png`,
      left: column * TILE - origin.x,
      top: row * TILE - origin.y,
    })),
  );

/** The canvas's top left corner for the points' middle. */
const originFor = (points: Point[], zoom: number): Pixel => {
  const pixels = points.map((point) => pixelOf(point, zoom));
  const xs = pixels.map((pixel) => pixel.x);
  const ys = pixels.map((pixel) => pixel.y);

  return {
    x: (Math.min(...xs) + Math.max(...xs)) / 2 - WIDTH / 2,
    y: (Math.min(...ys) + Math.max(...ys)) / 2 - HEIGHT / 2,
  };
};

const Pin = ({ at, className }: { at: Pixel; className: string }) => (
  <span
    className={`pointer-events-none absolute top-(--pin-y) left-(--pin-x) size-4 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-background shadow ${className}`}
    style={{ '--pin-x': `${String(at.x)}px`, '--pin-y': `${String(at.y)}px` }}
  />
);

type MapPin = { point: Point; className: string };

type TileMapProps = {
  pins: MapPin[];
  /** What the map centres on; the pins when left out. */
  around?: Point[];
  zoom: number;
  onZoom?: (zoom: number) => void;
  /** Clicking the map picks the point there. */
  onPick?: (point: Point) => void;
  pickLabel?: string;
};

/** OpenStreetMap's tiles around the pins; pickable and zoomable when asked. */
export const TileMap = ({ pins, around, zoom, onZoom, onPick, pickLabel }: TileMapProps) => {
  const origin = originFor(around ?? pins.map((pin) => pin.point), zoom);

  const onCanvas = (point: Point) => {
    const pixel = pixelOf(point, zoom);

    return { x: pixel.x - origin.x, y: pixel.y - origin.y };
  };

  const pick = (event: MouseEvent<HTMLButtonElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    onPick?.(
      pointAt(
        { x: origin.x + event.clientX - box.left, y: origin.y + event.clientY - box.top },
        zoom,
      ),
    );
  };

  const tiles = tilesFor(origin, zoom).map((tile) => (
    <img
      key={tile.key}
      src={tile.src}
      alt=""
      className="pointer-events-none absolute top-(--tile-y) left-(--tile-x) size-64 max-w-none"
      style={{ '--tile-x': `${String(tile.left)}px`, '--tile-y': `${String(tile.top)}px` }}
    />
  ));

  const canvas = 'absolute top-1/2 left-1/2 h-128 w-192 -translate-x-1/2 -translate-y-1/2';

  return (
    <div className="relative h-64 w-full overflow-hidden rounded-md border">
      {onPick ? (
        <button
          type="button"
          aria-label={pickLabel}
          className={`${canvas} cursor-crosshair`}
          onClick={pick}
        >
          {tiles}
          {pins.map((pin) => (
            <Pin key={pin.className} at={onCanvas(pin.point)} className={pin.className} />
          ))}
        </button>
      ) : (
        <div className={canvas}>
          {tiles}
          {pins.map((pin) => (
            <Pin key={pin.className} at={onCanvas(pin.point)} className={pin.className} />
          ))}
        </div>
      )}
      {onZoom && (
        <div className="absolute top-2 right-2 flex flex-col gap-1">
          <Button
            type="button"
            size="icon"
            variant="outline"
            disabled={zoom >= MAX_ZOOM}
            onClick={() => onZoom(zoom + 1)}
          >
            <IconPlus />
          </Button>
          <Button
            type="button"
            size="icon"
            variant="outline"
            disabled={zoom <= MIN_ZOOM}
            onClick={() => onZoom(zoom - 1)}
          >
            <IconMinus />
          </Button>
        </div>
      )}
      <span className="absolute right-0 bottom-0 bg-background/80 px-1 text-xs">
        © OpenStreetMap contributors
      </span>
    </div>
  );
};

/** Where the driver is now, with the drop-off in view; the drop-off alone before a driver. */
export const DeliveryMap = ({ delivery }: { delivery: PapaDelivery }) => {
  const { t } = useTranslation('sales');
  const driver = pointOf(delivery.driverLatitude, delivery.driverLongitude);
  const target = pointOf(delivery.toLatitude, delivery.toLongitude);

  const pins = [
    ...(target ? [{ point: target, className: 'bg-foreground' }] : []),
    ...(driver ? [{ point: driver, className: 'bg-primary' }] : []),
  ];

  if (pins.length === 0) return null;

  return (
    <PanelSection
      title={
        driver
          ? t('papa-driver-map', 'Driver on the map')
          : t('papa-drop-off-map', 'Drop-off on the map')
      }
    >
      <TileMap pins={pins} zoom={zoomFor(pins.map((pin) => pin.point))} />
    </PanelSection>
  );
};
