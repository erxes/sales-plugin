import { PluginManifest } from '@erxes/core-contract';
import { describe, expect, it } from 'vite-plus/test';
import { manifest } from '#/manifest.ts';

describe('the manifest', () => {
  it('gives Mongolian for every word core shows from it', () => {
    // As core takes it: anything core would drop or refuse fails here.
    const taken = PluginManifest.parse(manifest);
    const mn = taken.translations?.mn ?? {};

    const words = [
      taken.title,
      ...(taken.timelines ?? []).map((timeline) => timeline.label),
      ...(taken.activityTypes ?? []).map((type) => type.label),
    ];

    expect(words.filter((word) => !mn[word])).toEqual([]);
  });
});
