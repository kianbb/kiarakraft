import 'server-only';
import { isStagingDeployment } from '../deployment-policy';
import { latinDigits } from '../digits';

function validCard(card: string) {
  if (!/^\d{16}$/.test(card) || /^0+$/.test(card)) return false;
  let sum = 0;
  for (let i = 0; i < card.length; i++) {
    const digit = Number(card[i]) * (i % 2 === 0 ? 2 : 1);
    sum += digit > 9 ? digit - 9 : digit;
  }
  return sum % 10 === 0;
}

function validIban(iban: string) {
  if (!/^IR\d{24}$/.test(iban)) return false;
  const check = iban.slice(2, 4);
  if (Number(check) < 2 || Number(check) > 98) return false;
  // Move the prefix to the end and expand I=18 and R=27.
  return BigInt(iban.slice(4) + '1827' + check) % BigInt(97) === BigInt(1);
}

export function transferAccount() {
  if (isStagingDeployment()) return null;
  const holder = process.env.TRANSFER_ACCOUNT_HOLDER?.trim();
  const bank = process.env.TRANSFER_BANK?.trim();
  const rawCard = process.env.TRANSFER_CARD_NUMBER?.trim();
  const rawIban = process.env.TRANSFER_IBAN?.trim();
  const card = latinDigits(rawCard ?? '').replace(/[ -]/g, '');
  const iban = latinDigits(rawIban ?? '')
    .replace(/[ -]/g, '')
    .toUpperCase();
  if (!holder && !bank && !rawCard && !rawIban) return null;
  if (
    !holder ||
    (!card && !iban) ||
    (rawCard && !validCard(card)) ||
    (rawIban && !validIban(iban))
  ) {
    console.warn('Invalid or incomplete transfer account settings');
    return null;
  }
  return { holder, bank, card, iban };
}
