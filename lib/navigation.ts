// Search and language changes use router.push directly, without a link.
export const beforeNavigation = 'site:before-navigation';

export function requestNavigation(go: () => void) {
  const event = new CustomEvent(beforeNavigation, {
    cancelable: true,
    detail: go,
  });
  if (window.dispatchEvent(event)) go();
}
