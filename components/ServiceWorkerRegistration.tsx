'use client';

import { useEffect } from 'react';

export default function ServiceWorkerRegistration() {
  useEffect(() => {
    const handleUpdateFound = (registration: ServiceWorkerRegistration) => {
      const newWorker = registration.installing;

      if (newWorker) {
        newWorker.addEventListener('statechange', () => {
          if (
            newWorker.state === 'installed' &&
            navigator.serviceWorker.controller
          ) {
            showUpdateAvailable(registration);
          }
        });
      }
    };

    const showUpdateAvailable = (registration: ServiceWorkerRegistration) => {
      if (
        window.confirm(
          'A new version of the app is available. Reload to update?'
        )
      ) {
        // Tell the waiting SW to skip waiting
        if (registration.waiting) {
          registration.waiting.postMessage({ type: 'SKIP_WAITING' });
        }

        window.location.reload();
      }
    };

    const registerServiceWorker = async () => {
      try {
        // Check if there's an existing registration
        const existingRegistration =
          await navigator.serviceWorker.getRegistration();

        if (existingRegistration) {
          // Check for updates
          existingRegistration.update();

          // Listen for updates
          existingRegistration.addEventListener('updatefound', () =>
            handleUpdateFound(existingRegistration)
          );

          // Check if there's a waiting SW
          if (existingRegistration.waiting) {
            showUpdateAvailable(existingRegistration);
          }

          return;
        }

        // Register new service worker
        const registration = await navigator.serviceWorker.register('/sw.js', {
          scope: '/',
        });

        // Handle updates
        registration.addEventListener('updatefound', () =>
          handleUpdateFound(registration)
        );

        // Handle controlling
        navigator.serviceWorker.addEventListener('controllerchange', () => {
          window.location.reload();
        });
      } catch {
        console.warn('[SW] Service Worker registration failed');
      }
    };

    if ('serviceWorker' in navigator && process.env.NODE_ENV === 'production') {
      registerServiceWorker();
    }
  }, []);

  return null; // This component doesn't render anything
}
