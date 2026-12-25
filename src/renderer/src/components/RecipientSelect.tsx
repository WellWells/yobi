import React, { useState } from 'react';
import { MultiSelectDropdown } from './MultiSelectDropdown';
import type { AccessibleNameProps } from './a11y';
import { useI18nStore } from '../store/i18nStore';
import { matchingRecipients, wholeTemplate, withTypedRecipient, type RecipientOptions } from '../utils/recipientChoices';

type RecipientSelectProps = {
  options: RecipientOptions;
  value: string[];
  onChange: (value: string[]) => void;
  takesTyped: boolean;
  placeholder: string;
  nothingFoundMessage: string;
  error?: string;
} & AccessibleNameProps;

export const RecipientSelect: React.FC<RecipientSelectProps> = ({ options, value, onChange, takesTyped, error, ...rest }) => {
  const t = useI18nStore((s) => s.t);
  const [search, setSearch] = useState('');

  const handleSearch = (text: string): void => {
    const template = takesTyped ? wholeTemplate(text) : null;
    setSearch(template ? '' : text);
    if (template && !value.includes(template)) onChange([...value, template]);
  };

  return (
    <MultiSelectDropdown
      {...rest}
      options={takesTyped ? withTypedRecipient(options, search, t) : options}
      data-takes-typed={takesTyped ? '' : undefined}
      value={value}
      onChange={onChange}
      searchable
      searchValue={search}
      onSearchChange={handleSearch}
      filter={matchingRecipients}
      error={error || undefined}
      size="sm"
    />
  );
};
