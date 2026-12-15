import type { DisposableStore } from '../lifecycle';

export interface FeatureContext {
  root: HTMLElement;
  options: Record<string, unknown>;
  disposables: DisposableStore;
}

export interface ThemeFeature {
  id: string;
  mount(context: FeatureContext): void;
}
