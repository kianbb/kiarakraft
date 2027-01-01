// Preserve punctuation, spaces and leading zeroes in phone and postal fields.
export function latinDigits(text: string) {
  return text
    .replace(/[۰-۹]/g, digit => String(digit.charCodeAt(0) - 0x06f0))
    .replace(/[٠-٩]/g, digit => String(digit.charCodeAt(0) - 0x0660));
}

// Keep alphanumeric codes in listing names and addresses as supplied.
export function displayDigits(text: string, locale: string) {
  if (locale !== 'fa') return text;
  return text.replace(/(?<![a-z0-9])[0-9]+(?![a-z0-9])/gi, digits =>
    digits.replace(/\d/g, digit => '۰۱۲۳۴۵۶۷۸۹'[Number(digit)])
  );
}
