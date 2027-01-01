// Normalizing dot segments or stripping a same-origin prefix can expose "//".
export function returnPath(value: string | null, origin: string) {
  if (
    !value ||
    !/^(?:\/(?!\/)|https?:\/\/)/i.test(value) ||
    /[\\\t\r\n]/.test(value)
  )
    return null;
  try {
    const url = new URL(value, origin);
    if (url.origin !== origin || url.username || url.password) return null;
    let path = url.pathname;
    for (let depth = 0; depth < 4; depth++) {
      if (
        path.startsWith('//') ||
        /[\\\t\r\n]/.test(path) ||
        new URL(path, origin).pathname.startsWith('//')
      )
        return null;
      if (!/%[0-9a-f]{2}/i.test(path))
        return url.pathname + url.search + url.hash;
      path = decodeURIComponent(path);
    }
  } catch {
    // Malformed URL or escape sequence.
  }
  return null;
}
