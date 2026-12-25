import { useRef } from 'react';
import { ActionIcon, Box, Combobox, PillsInput, Text, UnstyledButton, useCombobox } from '@mantine/core';
import { X } from 'lucide-react';
import { useShallow } from 'zustand/react/shallow';
import { fillTemplate } from '../../../../shared/fillTemplate';
import { formatAddress, parseAddressList } from '../../../../shared/mailAddress';
import { Z_POPOVER } from '../../config/zLayers';
import { useI18nStore } from '../../store/i18nStore';
import { useSendDraftStore, withAddresses } from '../../store/sendDraftStore';
import { isComposingKey } from '../../utils/imeKeys';
import styles from './actionForm.module.css';
import { FLAT_INPUT, saying } from './fields';
import type { FieldProps } from './fields';

const SUGGESTIONS_SHOWN = 6;
const ENDS_ADDRESS = /[\s,;，；、]$/;
const endsAddress = (text: string): boolean => {
  if (!ENDS_ADDRESS.test(text)) return false;
  const { addresses, bad } = parseAddressList(text);
  return addresses.length > 0 && bad.length === 0;
};

function AddressText({ text }: { text: string }) {
  const one = parseAddressList(text).addresses[0];
  if (!one?.name) return <>{text}</>;
  return <>{one.name} <Text component="span" inherit className={styles.addressMail}>{one.address}</Text></>;
}

export function AddressField({ id, field, labelId, inputId, error, hint }: FieldProps<'addresses'>) {
  const t = useI18nStore((s) => s.t);
  const { value, typed, edit, type } = useSendDraftStore(useShallow((s) => ({
    value: s.drafts[id]?.edits[field.key] as string[],
    typed: s.drafts[id]?.typed[field.key] ?? '',
    edit: s.edit,
    type: s.type,
  })));
  const input = useRef<HTMLInputElement>(null);
  const composing = useRef(false);
  const combobox = useCombobox({ onDropdownClose: () => combobox.resetSelectedOption() });

  const wanted = typed.trim().toLowerCase();
  const offered = (field.suggestions ?? [])
    .filter((one) => one.toLowerCase().includes(wanted) && withAddresses(value, [one]).length > value.length)
    .slice(0, SUGGESTIONS_SHOWN);

  const commit = (text: string): void => {
    const { addresses, bad } = parseAddressList(text);
    if (addresses.length > 0) edit(id, field.key, withAddresses(value, addresses.map(formatAddress)));
    type(id, field.key, bad.join(', '), bad.length > 0 ? { key: 'agent.confirm.form.error.address', vars: { address: bad[0] } } : undefined);
    combobox.closeDropdown();
  };
  const remove = (one: string): void => {
    edit(id, field.key, value.filter((other) => other !== one));
    input.current?.focus();
  };
  const correct = (one: string): void => {
    const { addresses, bad } = parseAddressList(typed);
    if (bad.length > 0) return commit(typed);
    edit(id, field.key, withAddresses(value.filter((other) => other !== one), addresses.map(formatAddress)));
    type(id, field.key, one);
    input.current?.focus();
  };

  return (
    <Combobox
      store={combobox}
      zIndex={Z_POPOVER}
      onOptionSubmit={(one) => {
        edit(id, field.key, withAddresses(value, [one]));
        type(id, field.key, '');
        combobox.closeDropdown();
      }}
    >
      <Combobox.DropdownTarget>
        <PillsInput
          id={inputId}
          variant="unstyled"
          styles={{ ...FLAT_INPUT, input: { ...FLAT_INPUT.input, height: 'auto', paddingBlock: 5 } }}
          {...saying({ error, hint })}
        >
          <Box style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 6 }}>
            {value.map((one) => (
              <Box component="span" key={one} className={styles.address} data-bad={parseAddressList(one).bad.length > 0 || undefined}>
                <UnstyledButton
                  className={styles.addressText}
                  aria-label={fillTemplate(t('agent.confirm.form.editAddress'), { address: one })}
                  onClick={() => correct(one)}
                  onKeyDown={(event) => {
                    if (event.key !== 'Delete' && event.key !== 'Backspace') return;
                    event.preventDefault();
                    remove(one);
                  }}
                >
                  <AddressText text={one} />
                </UnstyledButton>
                {}
                <ActionIcon variant="subtle" color="gray" size="sm" tabIndex={-1} aria-label={fillTemplate(t('agent.confirm.form.removeAddress'), { address: one })} onClick={() => remove(one)}>
                  <X size={13} />
                </ActionIcon>
              </Box>
            ))}
            <Combobox.EventsTarget>
              <PillsInput.Field
                ref={input}
                aria-labelledby={labelId}
                aria-required={field.required}
                inputMode="email"
                autoCapitalize="none"
                autoCorrect="off"
                autoComplete="off"
                spellCheck={false}
                className={styles.typing}
                data-idle={(typed === '' && value.length > 0) || undefined}
                style={{ minHeight: 28, fontSize: 'var(--font-size-md)' }}
                value={typed}
                onCompositionStart={() => { composing.current = true; }}
                onCompositionEnd={(event) => {
                  composing.current = false;
                  if (endsAddress(event.currentTarget.value)) commit(event.currentTarget.value);
                }}
                onChange={(event) => {
                  const text = event.currentTarget.value;
                  if (!composing.current && endsAddress(text)) return commit(text);
                  type(id, field.key, text);
                  if (text.trim()) combobox.openDropdown();
                  else combobox.closeDropdown();
                }}
                onPaste={(event) => {
                  const { selectionStart, selectionEnd, value: text } = event.currentTarget;
                  const whole = text.slice(0, selectionStart ?? text.length) + event.clipboardData.getData('text/plain') + text.slice(selectionEnd ?? text.length);
                  if (parseAddressList(whole).addresses.length === 0) return;
                  event.preventDefault();
                  commit(whole);
                }}
                onKeyDown={(event) => {
                  if (isComposingKey(event.nativeEvent)) return;
                  if (event.key === 'Enter' && combobox.getSelectedOptionIndex() < 0) {
                    event.preventDefault();
                    commit(typed);
                  } else if (event.key === 'Backspace' && typed === '' && value.length > 0 && !event.repeat) {
                    event.preventDefault();
                    correct(value[value.length - 1]);
                  }
                }}
                onBlur={() => {
                  combobox.closeDropdown();
                  if (typed.trim()) commit(typed);
                }}
              />
            </Combobox.EventsTarget>
          </Box>
        </PillsInput>
      </Combobox.DropdownTarget>
      <Combobox.Dropdown hidden={offered.length === 0}>
        <Combobox.Options aria-labelledby={labelId}>
          {offered.map((one) => (
            <Combobox.Option key={one} value={one} fz="var(--font-size-md)" style={{ overflowWrap: 'anywhere' }}>
              <AddressText text={one} />
            </Combobox.Option>
          ))}
        </Combobox.Options>
      </Combobox.Dropdown>
    </Combobox>
  );
}
