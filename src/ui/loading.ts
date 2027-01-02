import { h } from './dom';

export const createLoading = (reference: string, onCancel: () => void): HTMLElement =>
  h(
    'main',
    { className: 'loading' },
    h('h1', {}, `Opening ${reference}`),
    h('p', { attrs: { role: 'status' } }, 'Loading the changes, comments and checks from GitHub…'),
    h('progress', { attrs: { 'aria-label': 'Loading' } }),
    h('button', { type: 'button', className: 'button', onclick: onCancel }, 'Cancel'),
  );
