import { startPapa } from './fake-papa.ts';

// vite.config.ts's `globalSetup`: one fake Papa for every API test file, as core is faked.

let stop: (() => Promise<void>) | undefined;

export const setup = async () => {
  stop = (await startPapa()).close;
};

export const teardown = async () => {
  await stop?.();
};
