/** A saved country code as a name in the page language; other text as saved. */
export function displayCountry(country: string, locale: string) {
  if (!/^[A-Z]{2}$/.test(country)) return country;
  return (
    new Intl.DisplayNames([locale], { type: 'region' }).of(country) ?? country
  );
}
