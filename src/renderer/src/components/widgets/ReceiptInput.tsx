import React, { useRef, useState } from 'react';
import { receiptsIn } from '../../../../shared/widgets/invoice';
import { isComposingKey } from '../../utils/imeKeys';
import { AppTextInput } from '../AppTextInput';

interface ReceiptInputProps {
  label: string;
  length: 3 | 8;
  inputRef?: React.Ref<HTMLInputElement>;
  onReceipts: (receipts: string[], bad: string[]) => void;
  onShort: (missing: number) => void;
}

const digitsIn = (raw: string): string => raw.normalize('NFKC').replace(/\D/g, '');
const isDigits = (raw: string): boolean => raw.normalize('NFKC').trim() === digitsIn(raw);

export function ReceiptInput({ label, length, inputRef, onReceipts, onShort }: ReceiptInputProps): React.ReactElement {
  const [value, setValue] = useState('');
  const composing = useRef(false);

  const take = (raw: string): void => {
    const digits = digitsIn(raw);
    if (digits.length < length) {
      setValue(digits);
      return;
    }
    setValue('');
    if (digits.length === length && isDigits(raw)) {
      onReceipts([digits], []);
      return;
    }
    const { receipts, bad } = receiptsIn(raw);
    onReceipts(receipts, bad);
  };

  return (
    <AppTextInput
      ref={inputRef}
      label={label}
      value={value}
      inputMode="numeric"
      autoComplete="off"
      spellCheck={false}
      onChange={(event) => {
        const raw = event.currentTarget.value;
        if (composing.current) setValue(raw);
        else take(raw);
      }}
      onCompositionStart={() => { composing.current = true; }}
      onCompositionEnd={(event) => {
        composing.current = false;
        take(event.currentTarget.value);
      }}
      onPaste={(event) => {
        const raw = event.clipboardData.getData('text');
        const { receipts, bad } = receiptsIn(raw);
        if (receipts.length < 2 && receipts[0]?.length !== 8 && (bad.length === 0 || isDigits(raw))) return;
        event.preventDefault();
        if (receipts.length > 0) setValue('');
        onReceipts(receipts, bad);
      }}
      onKeyDown={(event) => {
        if (event.key !== 'Enter' || isComposingKey(event.nativeEvent)) return;
        event.preventDefault();
        if (value) onShort(length - value.length);
      }}
    />
  );
}
