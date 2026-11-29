import { cleanup, fireEvent, render } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { I18nProvider } from '../../i18n/I18nProvider';
import { MoviePanel } from './MoviePanel';

afterEach(() => { cleanup(); vi.restoreAllMocks(); });

const size = (scrollHeight: number, clientHeight: number) => {
  vi.spyOn(HTMLElement.prototype, 'scrollHeight', 'get').mockImplementation(function (this: HTMLElement) { return this.classList.contains('movie-panel-body') ? scrollHeight : 0; });
  vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockImplementation(function (this: HTMLElement) { return this.classList.contains('movie-panel-body') ? clientHeight : 0; });
};
const q = (sel: string) => document.querySelector(sel) as HTMLElement | null;

it('says when settings are hidden below the fold, scrolls down on click, and goes away at the bottom', () => {
  size(900, 400);
  const scrollBy = vi.fn();
  Object.defineProperty(HTMLElement.prototype, 'scrollBy', { configurable: true, value: scrollBy });
  render(<I18nProvider><MoviePanel kind="media" title="anna.png" onClose={() => undefined}><p>settings</p></MoviePanel></I18nProvider>);
  expect(q('[data-movie-panel-more]')?.textContent).toBe('▾ More settings below');
  fireEvent.click(q('[data-movie-panel-more]')!);
  expect(scrollBy).toHaveBeenCalledWith({ top: 320, behavior: 'smooth' });
  const body = q('.movie-panel-body')!;
  body.scrollTop = 500;
  fireEvent.scroll(body);
  expect(q('[data-movie-panel-more]')).toBeNull();
});

it('shows no hint when everything fits', () => {
  size(300, 400);
  render(<I18nProvider><MoviePanel kind="scene" title="Scene 1" onClose={() => undefined}><p>settings</p></MoviePanel></I18nProvider>);
  expect(q('[data-movie-panel-more]')).toBeNull();
});
