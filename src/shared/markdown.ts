import { Renderer, Theme, EventBus, Log } from 'penna-markdown/renderer';

export interface MarkdownView {
  renderer: Renderer;
  setDark(dark: boolean): void;
  destroy(): void;
}

/**
 * Assemble a standalone penna-markdown Renderer.
 * `root` carries the theme classes (penna-theme-* / penna-dark),
 * `mount` is the content layer (gets `penna-render`).
 */
export function createMarkdownView(root: HTMLElement, mount: HTMLElement): MarkdownView {
  mount.classList.add('penna-render');
  const logger = new Log(false);
  const eventBus = new EventBus(false, '[sidebar-ai]', logger);
  const theme = new Theme(eventBus, logger, root);
  const renderer = new Renderer({ mount, theme, eventBus, logger });
  return {
    renderer,
    setDark: (dark: boolean) => theme.setLightDark(dark ? 'dark' : 'light'),
    destroy: () => renderer.destroy(),
  };
}
