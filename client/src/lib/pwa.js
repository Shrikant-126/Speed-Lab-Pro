// Installable app (PWA): service-worker registration and the browser's install prompt.
import { useEffect, useState } from 'react';

let deferred = null; // the browser's beforeinstallprompt event, kept until the user clicks Install
const listeners = new Set();
const emit = () => listeners.forEach((fn) => fn());

export const isStandalone = () =>
  typeof window !== 'undefined' && (window.matchMedia?.('(display-mode: standalone)').matches || window.navigator.standalone === true);
export const isIOS = () => typeof navigator !== 'undefined' && /iphone|ipad|ipod/i.test(navigator.userAgent) && !window.MSStream;

/** Call once at startup. Registers the service worker in production builds only. */
export function setupPwa() {
  if (typeof window === 'undefined') return;
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault(); // show our own Install button instead of the mini-infobar
    deferred = e;
    emit();
  });
  window.addEventListener('appinstalled', () => {
    deferred = null;
    emit();
  });
  if (import.meta.env.PROD && 'serviceWorker' in navigator) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('/sw.js').catch(() => {});
    });
  }
}

/** { canInstall, installed, ios, install } – canInstall is true when the browser offers installation. */
export function useInstallApp() {
  const [, force] = useState(0);
  useEffect(() => {
    const fn = () => force((n) => n + 1);
    listeners.add(fn);
    const mq = window.matchMedia?.('(display-mode: standalone)');
    mq?.addEventListener?.('change', fn);
    return () => {
      listeners.delete(fn);
      mq?.removeEventListener?.('change', fn);
    };
  }, []);
  const install = async () => {
    if (!deferred) return false;
    deferred.prompt();
    const choice = await deferred.userChoice.catch(() => null);
    deferred = null;
    emit();
    return choice?.outcome === 'accepted';
  };
  return { canInstall: !!deferred, installed: isStandalone(), ios: isIOS(), install };
}
