import { createElement, lazy } from 'react';
import type { ComponentType } from 'react';

export function lazyPreloadable<P extends object>(load: () => Promise<{ default: ComponentType<P> }>) {
  let Loaded: ComponentType<P> | null = null;
  let pending: Promise<void> | null = null;
  const loadAndCache = () => load().then(m => {
    Loaded = m.default;
    return m;
  });
  let Lazy = lazy(loadAndCache);
  const preload = () => (pending ??= loadAndCache().then(() => undefined, err => {
    pending = null;
    Lazy = lazy(loadAndCache);
    throw err;
  }));
  const retry = () => {
    Loaded = null;
    pending = null;
    Lazy = lazy(loadAndCache);
  };
  return Object.assign(
    function PreloadableModal(props: P) {
      return Loaded ? createElement(Loaded, props) : createElement(Lazy, props);
    },
    { preload, retry },
  );
}

export const LazyAdventureModal = lazyPreloadable(() => import('./AdventureModal'));
export const LazyCaravanModal = lazyPreloadable(() => import('./CaravanModal'));
export const LazyCaravanWritingPractice = lazyPreloadable(() => import('./CaravanWritingPractice'));
export const LazyCaravanSpeakingPractice = lazyPreloadable(() => import('./CaravanSpeakingPractice'));
export const LazyOpenWritingTaskPanel = lazyPreloadable(() => import('./OpenWritingTaskPanel'));
