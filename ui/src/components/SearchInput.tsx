import { IconSearch } from '@tabler/icons-react';
import { InputGroup } from 'erxes-ui';
import { useState } from 'react';
import { useDebounced } from '../lib/useDebounced.ts';

/** A search box that reports what was typed once typing pauses. */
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
    <InputGroup className="h-8 w-48">
      <InputGroup.Addon>
        <IconSearch className="size-4" />
      </InputGroup.Addon>
      <InputGroup.Input
        type="search"
        aria-label={label}
        placeholder={label}
        value={text}
        onChange={(event) => {
          setText(event.target.value);
          save(event.target.value);
        }}
      />
    </InputGroup>
  );
};
