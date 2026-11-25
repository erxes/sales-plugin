import { useAtomValue } from 'jotai';
import { useEffect, useState } from 'react';
import { configAtom } from '@/store/config.store';
import { ClearSessionButton } from './components/clearSessionButton';
import { Login } from './components/login';
import { Logo } from './components/logo';

const WEEKDAYS = ['Ням', 'Даваа', 'Мягмар', 'Лхагва', 'Пүрэв', 'Баасан', 'Бямба'];

const two = (value: number) => String(value).padStart(2, '0');

/** Browsers without Mongolian locale data would say "Wednesday": the till writes it itself. */
const dayOf = (date: Date) =>
  `${WEEKDAYS[date.getDay()] ?? ''} гараг, ${date.getMonth() + 1}-р сарын ${date.getDate()}`;

/** The till's clock: a shift starts here, so the time is what the cashier checks. */
const Clock = () => {
  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 15_000);

    return () => clearInterval(timer);
  }, []);

  return (
    <div>
      <p className="text-6xl font-black leading-none tracking-tight tabular-nums">
        {`${two(now.getHours())}:${two(now.getMinutes())}`}
      </p>
      <p className="mt-2 text-base opacity-80">{dayOf(now)}</p>
    </div>
  );
};

/** Sign-in: the POS, date and time on the left (hidden on narrow screens), the form on the right. */
export const LoginPage = () => {
  const config = useAtomValue(configAtom);

  return (
    <div className="flex h-screen bg-surface">
      <aside className="hidden w-[42%] max-w-xl flex-col justify-between bg-primary p-10 text-primary-foreground lg:flex">
        <div className="w-fit rounded-xl bg-white px-4 py-2">
          <Logo />
        </div>
        <Clock />
        <div>
          <p className="text-sm opacity-80">Касс</p>
          <p className="text-2xl font-bold">{config?.pos.name ?? 'POS'}</p>
        </div>
      </aside>
      <main className="relative flex flex-auto items-center justify-center p-6">
        <ClearSessionButton />
        <div className="w-full max-w-sm">
          <div className="mb-6 flex justify-center lg:hidden">
            <Logo />
          </div>
          <h1 className="text-2xl font-bold">Ээлж эхлүүлэх</h1>
          <p className="mb-6 mt-1 text-sm text-muted-foreground">
            erxes-ийн POS тохиргоонд олгосон касс нууц үгээрээ нэвтэрнэ үү.
          </p>
          <Login />
        </div>
      </main>
    </div>
  );
};
