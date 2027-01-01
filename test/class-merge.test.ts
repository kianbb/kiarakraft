import assert from 'node:assert/strict';
import { cn } from '../lib/utils';

assert.equal(
  cn('text-caption', 'text-secondary-foreground'),
  'text-caption text-secondary-foreground',
  'a font size and a text colour are kept together'
);
assert.equal(cn('text-reading', 'text-sm'), 'text-sm');
assert.equal(cn('min-h-control', 'min-h-11'), 'min-h-11');
assert.equal(cn('rounded-control', 'rounded-full'), 'rounded-full');

console.log('Class merge tests passed');
