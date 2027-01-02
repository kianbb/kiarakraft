'use client';

import { useEffect, useRef, useState, type RefObject } from 'react';
import { useTranslations } from 'next-intl';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from '@/components/ui/dialog';

// Search and language changes use router.push directly, without a link.
const navigation = 'site:before-navigation';

export function requestNavigation(go: () => void) {
  const event = new CustomEvent(navigation, { cancelable: true, detail: go });
  if (window.dispatchEvent(event)) go();
}

export function useUnsavedChanges(dirty: boolean, saved?: RefObject<boolean>) {
  const t = useTranslations('seller');
  const [destination, setDestination] = useState<(() => void) | null>(null);
  const trigger = useRef<HTMLElement | null>(null);
  const leaving = useRef(false);

  useEffect(() => {
    if (!dirty) return;
    leaving.current = false;
    function warn(event: BeforeUnloadEvent) {
      if (leaving.current || saved?.current) return;
      event.preventDefault();
      event.returnValue = true;
    }
    function ask(
      event: Event,
      go: () => void,
      source = document.activeElement
    ) {
      if (leaving.current || saved?.current) return;
      event.preventDefault();
      event.stopPropagation();
      trigger.current = source instanceof HTMLElement ? source : null;
      setDestination(() => go);
    }
    function follow(event: MouseEvent) {
      if (
        event.defaultPrevented ||
        event.button !== 0 ||
        event.metaKey ||
        event.ctrlKey ||
        event.shiftKey ||
        event.altKey ||
        !(event.target instanceof Element)
      )
        return;
      const link = event.target.closest<HTMLAnchorElement>('a[href]');
      if (
        !link ||
        link.hasAttribute('download') ||
        (link.target && link.target.toLowerCase() !== '_self') ||
        link.origin !== location.origin ||
        (link.pathname === location.pathname && link.search === location.search)
      )
        return;
      // Replay the original link so Next links and ordinary anchors each
      // keep their own navigation and menu behaviour.
      ask(event, () => link.click(), link);
    }
    function push(event: Event) {
      ask(event, (event as CustomEvent<() => void>).detail);
    }
    window.addEventListener('beforeunload', warn);
    document.addEventListener('click', follow, true);
    window.addEventListener(navigation, push);
    return () => {
      window.removeEventListener('beforeunload', warn);
      document.removeEventListener('click', follow, true);
      window.removeEventListener(navigation, push);
    };
  }, [dirty, saved]);

  return (
    <Dialog
      open={!!destination}
      onOpenChange={open => {
        if (!open) setDestination(null);
      }}
    >
      <DialogContent
        showCloseButton={false}
        className="max-h-[90dvh] max-w-md grid-cols-1 overflow-y-auto text-start wrap-anywhere"
        onCloseAutoFocus={event => {
          event.preventDefault();
          if (!leaving.current) trigger.current?.focus();
        }}
      >
        <DialogTitle className="text-intro">{t('leaveQuestion')}</DialogTitle>
        <DialogDescription>{t('unsaved')}</DialogDescription>
        <div className="flex flex-wrap gap-3">
          <Button type="button" onClick={() => setDestination(null)}>
            {t('stay')}
          </Button>
          <Button
            type="button"
            variant="outline"
            onClick={() => {
              if (leaving.current || !destination) return;
              leaving.current = true;
              setDestination(null);
              destination();
            }}
          >
            {t('leave')}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
