import { Contact } from '~/components/Contact.tsx';
import { Member } from '~/components/Member.tsx';
import type { OwnerType } from '~/lib/types.ts';

/** Whose account: a customer or company opens in core's panel, a team member shows their card. */
export const Owner = ({ type, id }: { type: OwnerType; id: string }) =>
  type === 'user' ? <Member id={id} /> : <Contact type={type} id={id} />;
