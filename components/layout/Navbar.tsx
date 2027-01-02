'use client';

import {
  Suspense,
  useCallback,
  useEffect,
  useRef,
  useState,
  type FormEvent,
} from 'react';
import { flushSync } from 'react-dom';
import { useSession, signOut } from 'next-auth/react';
import { useFormatter, useLocale, useTranslations } from 'next-intl';
import Link from 'next/link';
import Image from 'next/image';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import {
  Search,
  ShoppingCart,
  User,
  Menu,
  X,
  LogOut,
  Settings,
  Package,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { requestNavigation } from '@/lib/navigation';
import LanguageSwitcher from '@/components/LanguageSwitcher';

function SearchQuerySync({
  onExplore,
  sync,
}: {
  onExplore: boolean;
  sync: (location: string, query: string) => void;
}) {
  const params = useSearchParams();
  const location = onExplore ? `?${params.toString()}` : '';
  const query = onExplore ? (params.get('q') ?? '') : '';

  useEffect(() => {
    sync(location, query);
  }, [location, query, sync]);

  if (!onExplore) return null;
  return ['category', 'minPrice', 'maxPrice', 'verified', 'sort'].map(name => {
    const value = params.get(name);
    return value ? (
      <input key={name} type="hidden" name={name} value={value} />
    ) : null;
  });
}

// Mount only for a signed-in user, keyed by ID so an account switch resets the count.
function CartBadge() {
  const pathname = usePathname();
  const format = useFormatter();
  const [cartCount, setCartCount] = useState(0);

  // Cart mutations outside the header notify it through cart:updated.
  useEffect(() => {
    let request: AbortController | undefined;
    const refresh = async () => {
      request?.abort();
      const controller = new AbortController();
      request = controller;
      try {
        const res = await fetch('/api/cart', {
          cache: 'no-store',
          signal: controller.signal,
        });
        if (res.status === 401 && !controller.signal.aborted) setCartCount(0);
        if (!res.ok) return;
        const items = await res.json();
        if (
          !controller.signal.aborted &&
          Array.isArray(items) &&
          items.every(
            item => Number.isSafeInteger(item?.quantity) && item.quantity > 0
          )
        ) {
          setCartCount(items.reduce((sum, item) => sum + item.quantity, 0));
        }
      } catch {
        // Keep the last known count on network errors or invalid responses.
      }
    };

    void refresh();
    window.addEventListener('cart:updated', refresh);
    window.addEventListener('focus', refresh);
    return () => {
      request?.abort();
      window.removeEventListener('cart:updated', refresh);
      window.removeEventListener('focus', refresh);
    };
  }, [pathname]);

  if (!cartCount) return null;
  return (
    <span className="absolute start-0 top-0 inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-gold px-1 text-xs leading-none font-bold text-foreground">
      {format.number(cartCount)}
    </span>
  );
}

export default function Navbar({ shopDetails }: { shopDetails: string }) {
  const { data: session } = useSession();
  const pathname = usePathname();
  const router = useRouter();
  const locale = useLocale();
  const t = useTranslations('navigation');
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const [isUserMenuOpen, setIsUserMenuOpen] = useState(false);
  // A confirmed leave goes through the router without replaying the click.
  const [menuPath, setMenuPath] = useState(pathname);
  if (menuPath !== pathname) {
    setMenuPath(pathname);
    setIsMenuOpen(false);
    setIsUserMenuOpen(false);
  }
  const menuTrigger = useRef<HTMLButtonElement>(null);
  const userMenuTrigger = useRef<HTMLButtonElement>(null);
  const searchInput = useRef<HTMLInputElement>(null);
  const lastSearchLocation = useRef<string | null>(null);
  const submittedQuery = useRef<string | null>(null);
  const syncSearchQuery = useCallback((location: string, query: string) => {
    const field = searchInput.current;
    if (!field || lastSearchLocation.current === location) return;
    const editedSinceSubmit =
      submittedQuery.current === query && field.value !== query;
    submittedQuery.current = null;
    // The visible form is outside Suspense and may already have been edited.
    if (
      !editedSinceSubmit &&
      (lastSearchLocation.current !== null ||
        field.value === field.defaultValue)
    ) {
      if (field.value !== query) field.value = query;
    }
    lastSearchLocation.current = location;
  }, []);

  const home = `/${locale}`;
  const explore = `${home}/explore`;
  const navigation = [
    { name: t('home'), href: home },
    { name: t('explore'), href: explore },
  ];
  const closeMenu = () => setIsMenuOpen(false);
  const closeUserMenu = () => setIsUserMenuOpen(false);

  const submitSearch = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const input = String(new FormData(event.currentTarget).get('q') ?? '');
    const query = input.trim() ? input : '';
    const params = new URLSearchParams(
      pathname === explore ? window.location.search : ''
    );
    params.delete('page');
    if (query) params.set('q', query);
    else params.delete('q');
    requestNavigation(() => {
      if (searchInput.current && searchInput.current.value !== query) {
        searchInput.current.value = query;
      }
      submittedQuery.current = query;
      const search = params.toString();
      router.push(search ? `${explore}?${search}` : explore);
      closeMenu();
      closeUserMenu();
    });
  };

  const authLinks = (
    <>
      <Button asChild variant="ghost" size="sm">
        <Link href={`${home}/auth/login`} prefetch={false} onClick={closeMenu}>
          {t('login')}
        </Link>
      </Button>
      <Button asChild variant="outline" size="sm">
        <Link
          href={`${home}/auth/register`}
          prefetch={false}
          onClick={closeMenu}
        >
          {t('register')}
        </Link>
      </Button>
    </>
  );

  const isOperator = session?.user?.role === 'ADMIN';
  const isSeller = session?.user?.role === 'SELLER';
  const [destination, label] = isOperator
    ? ['admin', 'operatorDashboard']
    : isSeller
      ? ['seller', 'dashboard']
      : ['sell', 'sellOnKiaraKraft'];
  const workspaceLink = (
    <Button asChild className="min-h-[46px] px-5.5">
      <Link
        href={`${home}/${destination}`}
        prefetch={false}
        onClick={closeMenu}
      >
        {t(label)}
      </Link>
    </Button>
  );

  const accountLinkClass =
    'flex min-h-control w-full items-center gap-2 rounded-md px-3 text-start text-sm hover:bg-accent';

  return (
    <nav
      data-site-navbar
      className="sticky top-0 z-50 border-b border-border bg-background"
      aria-label={t('mainNavigation')}
      onKeyDown={event => {
        if (event.key === 'Tab' && isMenuOpen) {
          // Only for the keyboard: closing on a click would move the page
          // under the pointer.
          const nav = event.currentTarget;
          requestAnimationFrame(() => {
            if (nav.contains(document.activeElement)) return;
            flushSync(closeMenu);
            document.activeElement?.scrollIntoView({ block: 'nearest' });
          });
          return;
        }
        if (event.key !== 'Escape') return;
        if (isUserMenuOpen) {
          closeUserMenu();
          userMenuTrigger.current?.focus();
        } else if (isMenuOpen) {
          closeMenu();
          menuTrigger.current?.focus();
        }
      }}
    >
      <div className="mx-auto flex max-w-page flex-wrap items-center gap-x-2 gap-y-2 px-gutter pt-2 pb-3 lg:min-h-header lg:flex-nowrap lg:gap-x-5.5 lg:py-0">
        <Link
          href={home}
          className="inline-flex min-h-control w-fit min-w-0 items-center gap-2.5 text-xl leading-tight font-extrabold text-foreground me-auto lg:me-0 lg:shrink-0 lg:whitespace-nowrap"
        >
          <Image
            src="/kk-logo.webp"
            alt=""
            width={36}
            height={36}
            unoptimized
            loading="eager"
            className="shrink-0 rounded-sm"
          />
          {t('brand')}
        </Link>

        <div className="hidden items-center gap-5 lg:flex">
          {navigation.map(({ name, href }) => (
            <Link
              key={href}
              href={href}
              prefetch={false}
              aria-current={pathname === href ? 'page' : undefined}
              className="inline-flex min-h-control items-center font-medium whitespace-nowrap text-muted-foreground transition-colors hover:text-primary aria-[current=page]:text-primary"
            >
              {name}
            </Link>
          ))}
        </div>

        <form
          className="relative order-last min-w-0 basis-full lg:order-0 lg:flex-1"
          action={explore}
          role="search"
          onSubmit={submitSearch}
        >
          <Button
            variant="ghost"
            size="icon"
            type="submit"
            className="absolute inset-y-0 start-0 h-auto text-muted-foreground hover:text-foreground"
            aria-label={t('search')}
          >
            <Search className="size-5" aria-hidden="true" />
          </Button>
          <Input
            ref={searchInput}
            type="search"
            name="q"
            placeholder={t('search')}
            aria-label={t('search')}
            className="bg-muted ps-control pe-3 text-[0.9375rem] leading-normal"
          />
          <Suspense>
            <SearchQuerySync
              onExplore={pathname === explore}
              sync={syncSearchQuery}
            />
          </Suspense>
        </form>

        <div className="flex shrink-0 items-center gap-1 lg:gap-2">
          <Button asChild variant="ghost" size="icon">
            <Link
              href={`${home}/cart`}
              prefetch={false}
              className="relative"
              onClick={closeMenu}
            >
              <span className="sr-only">{t('cart')}</span>
              <ShoppingCart className="size-6" aria-hidden="true" />
              {session?.user?.id && <CartBadge key={session.user.id} />}
            </Link>
          </Button>

          {session && (
            <div
              className="relative z-20"
              onBlur={event => {
                if (
                  event.relatedTarget &&
                  !event.currentTarget.contains(event.relatedTarget) &&
                  !(
                    event.relatedTarget instanceof Element &&
                    event.relatedTarget.closest('[role="dialog"]')
                  )
                ) {
                  closeUserMenu();
                }
              }}
            >
              <Button
                ref={userMenuTrigger}
                variant="ghost"
                size="icon"
                type="button"
                onClick={() => {
                  closeMenu();
                  setIsUserMenuOpen(!isUserMenuOpen);
                }}
                aria-label={t('userMenu')}
                aria-expanded={isUserMenuOpen}
                aria-controls="site-user-menu"
              >
                <User className="size-5" aria-hidden="true" />
              </Button>

              <div
                id="site-user-menu"
                hidden={!isUserMenuOpen}
                className="absolute end-0 top-full mt-2 w-56 rounded-panel border border-input bg-popover p-1 text-popover-foreground shadow-lift"
              >
                <div className="mb-1 border-b border-border px-3 py-2 [overflow-wrap:anywhere]">
                  <p className="text-sm font-medium">{session.user.name}</p>
                  <bdi className="text-xs text-muted-foreground">
                    {session.user.email}
                  </bdi>
                </div>

                {session.user.role === 'SELLER' && (
                  <Link
                    href={`${home}/seller`}
                    className={accountLinkClass}
                    onClick={closeUserMenu}
                  >
                    <Package className="size-4" aria-hidden="true" />
                    {t('dashboard')}
                  </Link>
                )}
                <Link
                  href={
                    session.user.role === 'ADMIN'
                      ? `${home}/admin`
                      : session.user.role === 'SELLER'
                        ? `${home}/seller/profile`
                        : `${home}/account/orders`
                  }
                  className={accountLinkClass}
                  onClick={closeUserMenu}
                >
                  <Settings className="size-4" aria-hidden="true" />
                  {isSeller ? shopDetails : t('profile')}
                </Link>
                <button
                  type="button"
                  className={accountLinkClass}
                  onClick={() => {
                    closeUserMenu();
                    void signOut();
                  }}
                >
                  <LogOut className="size-4" aria-hidden="true" />
                  {t('logout')}
                </button>
              </div>
            </div>
          )}

          <div className="hidden items-center gap-2 lg:flex">
            {!session && authLinks}
            {workspaceLink}
            <Suspense>
              <LanguageSwitcher />
            </Suspense>
          </div>

          <Button
            ref={menuTrigger}
            variant="ghost"
            size="icon"
            type="button"
            className="lg:hidden"
            onClick={() => {
              closeUserMenu();
              setIsMenuOpen(!isMenuOpen);
            }}
            aria-label={t('toggleMenu')}
            aria-expanded={isMenuOpen}
            aria-controls="site-mobile-menu"
          >
            {isMenuOpen ? (
              <X className="size-6" aria-hidden="true" />
            ) : (
              <Menu className="size-6" aria-hidden="true" />
            )}
          </Button>
        </div>
      </div>

      <div
        id="site-mobile-menu"
        hidden={!isMenuOpen}
        className="max-h-[calc(100dvh-7.5rem)] overflow-y-auto border-t border-border lg:hidden"
      >
        <div className="mx-auto grid max-w-page gap-2 px-gutter py-3">
          {navigation.map(({ name, href }) => (
            <Link
              key={href}
              href={href}
              prefetch={false}
              aria-current={pathname === href ? 'page' : undefined}
              className="flex min-h-control items-center rounded-control px-3 font-medium text-muted-foreground hover:bg-accent hover:text-primary aria-[current=page]:bg-accent aria-[current=page]:text-primary"
              onClick={closeMenu}
            >
              {name}
            </Link>
          ))}
          <div className="flex flex-wrap items-center gap-2">
            {!session && authLinks}
            {workspaceLink}
          </div>
          {isMenuOpen && (
            <Suspense>
              <LanguageSwitcher onChange={closeMenu} />
            </Suspense>
          )}
        </div>
      </div>

      {isUserMenuOpen && (
        <div
          className="fixed inset-0 z-10"
          aria-hidden="true"
          onClick={closeUserMenu}
        />
      )}
    </nav>
  );
}
