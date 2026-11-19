import { nameOf, useMembers } from '~/lib/people.ts';
import { Contact } from '~/components/Contact.tsx';
import type { OwnerType } from '~/lib/types.ts';

const Member = ({ id }: { id: string }) => {
  const members = useMembers([id]);

  return <span className="truncate px-1 text-xs">{nameOf(members.get(id))}</span>;
};

/** Whose account: a customer or company opens in core's panel; a team member reads as a name. */
export const Owner = ({ type, id }: { type: OwnerType; id: string }) =>
  type === 'user' ? <Member id={id} /> : <Contact type={type} id={id} />;
