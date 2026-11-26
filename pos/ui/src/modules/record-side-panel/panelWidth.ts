import { useState } from 'react';
import { z } from 'zod';

export const SIDE_PANEL_WIDTH = { min: 320, max: 600, default: 400 };

export const clampWidth = (width: number, min: number, max: number) =>
  Math.min(Math.max(width, min), max);

const StoredWidth = z.coerce.number().positive();

const readWidth = (storageKey: string) => {
  try {
    const stored = StoredWidth.safeParse(localStorage.getItem(storageKey));

    return stored.success ? stored.data : SIDE_PANEL_WIDTH.default;
  } catch {
    return SIDE_PANEL_WIDTH.default;
  }
};

const writeWidth = (storageKey: string, width: number) => {
  try {
    localStorage.setItem(storageKey, String(width));
  } catch {
    // Without storage the width lasts until the page reloads.
  }
};

/** A side panel's width on this device, kept under `storageKey`. */
export const usePanelWidth = (storageKey: string) => {
  const [width, setWidth] = useState(() => readWidth(storageKey));

  const saveWidth = (next: number) => {
    setWidth(next);
    writeWidth(storageKey, next);
  };

  return [width, saveWidth] as const;
};
