import { PluginRecordType } from '@erxes/core-contract';
import { createInstance } from 'i18next';
import { initReactI18next } from 'react-i18next';
import { describe, expect, it } from 'vite-plus/test';

// Web's i18next, which `./config` adds its words to when it loads.
const i18n = createInstance();

await i18n.use(initReactI18next).init({ lng: 'en', resources: {} });

const { CONFIG } = await import('~/config.tsx');

/** The words core shows from `./config`: the app's name, record types, their tabs, relation tabs. */
const coreWords = () => [
  'Sales',
  ...(CONFIG.recordTypes ?? []).flatMap((type) => [
    type.title,
    ...(type.tabs ?? []).map((tab) => tab.label),
  ]),
  ...(CONFIG.relationTabs ?? []).map((tab) => tab.title),
];

describe('./config', () => {
  it('gives Mongolian for every word core shows from it', () => {
    const missing = coreWords().filter(
      (word) => !i18n.exists(word, { lng: 'mn', ns: 'sales', fallbackLng: false }),
    );

    expect(missing).toEqual([]);
  });

  it("gives deals Data Extensions fields under core's `sales.deal`, read from the deal", () => {
    const deal = CONFIG.recordTypes?.find((type) => type.contentType === 'sales:deal');

    expect(PluginRecordType.parse(deal?.dataFields?.type)).toBe('sales.deal');
    expect(deal?.dataFields?.values('d1').queryKey).toEqual(
      expect.arrayContaining([['sales', 'deals', 'properties']]),
    );
  });
});
