import { IconSearch } from '@tabler/icons-react';
import { Input } from 'erxes-ui';
import { useState } from 'react';
import { useDebounced } from '../lib/useDebounced.ts';

/** A search box that reports what was typed after a short pause. */
export const SearchInput = ({
  value,
  label,
  onChange,
}: {
  value: string;
  /** Names the box and shows as its placeholder. */
  label: string;
  onChange: (value: string) => void;
}) => {
  const [text, setText] = useState(value);
  const save = useDebounced(onChange, 300);

  return (
    <span className="relative">
      <IconSearch className="absolute top-2 left-2 size-4 text-muted-foreground" />
      <Input
        type="search"
        aria-label={label}
        placeholder={label}
        className="h-8 w-48 pl-8"
        value={text}
        onChange={(event) => {
          setText(event.target.value);
          save(event.target.value);
        }}
      />
    </span>
  );
};
