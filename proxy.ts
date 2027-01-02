import createMiddleware from 'next-intl/middleware';
import { NextRequest, NextResponse } from 'next/server';
import { auth } from '@/lib/auth-proxy';
import { isDesignPreviewEnabled } from '@/lib/deployment-policy';

const intlMiddleware = createMiddleware({
  locales: ['fa', 'en'],
  defaultLocale: 'fa', // Persian remains the default
  localePrefix: 'always',
  localeDetection: false,
});

export default async function proxy(req: NextRequest) {
  // Apply auth check only to protected routes
  const pathname = req.nextUrl.pathname;
  const normalizedPath = pathname.replace(/\/+/g, '/').replace(/\.\./g, '');
  const pathSegments = normalizedPath.split('/').filter(Boolean);

  const isProtectedPath =
    pathSegments.length >= 2 &&
    (pathSegments[0].toLowerCase() === 'fa' ||
      pathSegments[0].toLowerCase() === 'en') &&
    (pathSegments[1].toLowerCase() === 'seller' ||
      pathSegments[1].toLowerCase() === 'admin');

  // If the URL contains an explicit locale prefix
  const isLocalePrefixed =
    pathname === '/fa' ||
    pathname === '/en' ||
    pathname.startsWith('/fa/') ||
    pathname.startsWith('/en/');

  if (
    isLocalePrefixed &&
    pathSegments[1] === 'dev' &&
    !isDesignPreviewEnabled()
  ) {
    return new NextResponse(null, { status: 404 });
  }

  // Serve the same public, self-contained shell for direct visits and offline
  // navigations. The visible URL determines the language and retry destination.
  if (/^\/(?:fa\/|en\/)?offline\/?$/.test(pathname)) {
    return NextResponse.rewrite(new URL('/offline.html', req.url));
  }

  // The global 404 has no route params. Derive its language from the URL only.
  const headers = new Headers(req.headers);
  headers.set('x-kk-locale', pathSegments[0] === 'en' ? 'en' : 'fa');

  if (isLocalePrefixed && isProtectedPath) {
    // Never pass an unrecognized seller path through to a protected handler.
    // Rewrite it out of that tree entirely, even if a new route is added.
    if (
      pathSegments[1] === 'seller' &&
      !/^\/(fa|en)\/seller(?:\/(?:onboarding|orders|profile|settings|products(?:\/(?:new|[^/]+\/edit))?))?\/?$/.test(
        pathname
      )
    ) {
      return NextResponse.rewrite(new URL('/_missing/seller-page', req.url), {
        request: { headers },
      });
    }

    // Check authentication for protected paths
    const session = await auth();

    if (!session?.user) {
      // Redirect to login with callback
      const locale = pathSegments[0];
      const loginUrl = new URL(`/${locale}/auth/login`, req.url);
      // Relative path: req.url's host can differ from the browser's
      // (for example localhost versus 127.0.0.1), which made the login
      // page discard the callback as cross-origin.
      loginUrl.searchParams.set(
        'callbackUrl',
        `${req.nextUrl.pathname}${req.nextUrl.search}`
      );
      return NextResponse.redirect(loginUrl);
    }

    // Check role-based access
    const isSellerPath = pathSegments[1].toLowerCase() === 'seller';
    const isAdminPath = pathSegments[1].toLowerCase() === 'admin';

    if (isSellerPath && session.user.role !== 'SELLER') {
      // Browser navigation to the seller's daily pages has a way home.
      // Keep the JSON denial for other clients and protected routes.
      if (
        /^\/(fa|en)\/seller(?:\/(products|orders))?\/?$/.test(pathname) &&
        (req.headers.get('accept')?.includes('text/html') ||
          req.headers.get('rsc') === '1')
      ) {
        return NextResponse.redirect(new URL(`/${pathSegments[0]}`, req.url));
      }
      return NextResponse.json({ error: 'Unauthorized' }, { status: 403 });
    }

    if (isAdminPath && session.user.role !== 'ADMIN') {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 403 });
    }
  }

  // Apply intl middleware for locale handling
  if (!isLocalePrefixed) {
    return intlMiddleware(req);
  }

  return NextResponse.next({ request: { headers } });
}

export const config = {
  // Localized page paths can contain dots. Leave root assets and APIs alone.
  matcher: ['/((?!_next|.*\\..*|api).*)', '/en/:path*', '/fa/:path*'],
};
