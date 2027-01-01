'use client';

import { useState, type KeyboardEvent } from 'react';
import { useFormatter, useTranslations } from 'next-intl';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Minus, Plus } from 'lucide-react';
import { parseQuantity } from '@/lib/quantity';

interface QuantitySelectorProps {
  value: number;
  onChange: (value: number) => void;
  max?: number;
  min?: number;
  disabled?: boolean;
  inputId?: string;
  productName?: string;
}

export function QuantitySelector({
  value,
  onChange,
  max = 99,
  min = 1,
  disabled = false,
  inputId,
  productName,
}: QuantitySelectorProps) {
  const t = useTranslations('product');
  const suffix = productName ? ' — ' + productName : '';
  const format = useFormatter();
  const [draft, setDraft] = useState<string | null>(null);
  const localizedValue = format.number(value, { useGrouping: false });

  const step = (offset: number) => {
    setDraft(null);
    const nextValue = offset < 0 ? Math.min(value - 1, max) : value + 1;
    if (nextValue >= min && nextValue <= max) onChange(nextValue);
  };

  const handleInputChange = (input: string) => {
    const nextValue = parseQuantity(input, min, max);
    setDraft(nextValue === null ? input : null);
    if (nextValue !== null && nextValue !== value) onChange(nextValue);
  };

  const handleInputKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
      event.preventDefault();
      step(event.key === 'ArrowUp' ? 1 : -1);
    }
    if (event.key === 'Enter' || event.key === 'Escape') setDraft(null);
  };

  return (
    <div className="inline-flex max-w-full items-stretch rounded-control border border-input">
      <Button
        type="button"
        variant="ghost"
        size="icon"
        onClick={() => step(-1)}
        disabled={disabled || value <= min}
        className="min-h-[44px] min-w-[44px] rounded-e-none focus-visible:z-10"
        aria-label={t('decreaseQuantity') + suffix}
      >
        <Minus className="size-4" aria-hidden="true" />
      </Button>

      <Input
        id={inputId}
        type="text"
        inputMode="numeric"
        dir="ltr"
        value={draft ?? localizedValue}
        onChange={event => handleInputChange(event.target.value)}
        onBlur={() => setDraft(null)}
        onKeyDown={handleInputKeyDown}
        disabled={disabled}
        className="min-w-0 w-16 rounded-none border-y-0 px-1 py-0 text-center focus-visible:z-10"
        aria-label={inputId ? undefined : t('quantity') + suffix}
        aria-invalid={draft ? true : undefined}
        role="spinbutton"
        aria-valuemin={min}
        aria-valuemax={max}
        aria-valuenow={value}
        aria-valuetext={localizedValue}
      />

      <Button
        type="button"
        variant="ghost"
        size="icon"
        onClick={() => step(1)}
        disabled={disabled || value >= max}
        className="min-h-[44px] min-w-[44px] rounded-s-none focus-visible:z-10"
        aria-label={t('increaseQuantity') + suffix}
      >
        <Plus className="size-4" aria-hidden="true" />
      </Button>
    </div>
  );
}
