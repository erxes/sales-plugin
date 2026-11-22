import { ClearSessionButton } from './components/clearSessionButton';
import { Login } from './components/login';
import { Logo } from './components/logo';

export const LoginPage = () => (
  <div className="flex h-screen items-center justify-center bg-neutral-100 md:p-10">
    <div className="relative flex h-full w-full items-center justify-center md:rounded-3xl bg-white shadow-xl">
      <ClearSessionButton />
      <div className="mx-auto w-full max-w-sm">
        <div className="mb-5 flex w-full justify-center rounded-lg border py-3">
          <Logo />
        </div>
        <Login />
      </div>
    </div>
  </div>
);
