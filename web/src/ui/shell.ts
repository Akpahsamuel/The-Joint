import { copy } from '../copy/strings';
import { store } from '../state/store';

/** Minimal U1 shell: brand, honesty line, spectator entry. Screens land in U2+. */
export function mountShell(root: HTMLElement): void {
  root.innerHTML = `
    <main class="shell">
      <h1 class="brand">${escapeHtml(copy.brand)}</h1>
      <p class="lede">${escapeHtml(copy.tagline)}</p>
      <p class="honesty">${escapeHtml(copy.honesty)}</p>
      <p class="honesty">${escapeHtml(copy.hostedWarning)}</p>
      <div class="row">
        <button type="button" id="btn-spectator" class="secondary">${escapeHtml(copy.spectator)}</button>
      </div>
      <p class="status" id="status" aria-live="polite"></p>
      <div class="portrait-hint">Rotate your phone for the town stage.</div>
      <div class="stage-frame" role="img" aria-label="Town stage placeholder">2D town stage arrives in U3</div>
    </main>
  `;

  const status = root.querySelector('#status') as HTMLElement;
  const btn = root.querySelector('#btn-spectator') as HTMLButtonElement;
  btn.addEventListener('click', () => {
    store.setSpectator(true);
    store.setStatus('Spectator mode: reads only. No account, no signing.');
  });

  const paint = () => {
    status.textContent = store.get().status;
  };
  store.subscribe(paint);
  paint();
}

function escapeHtml(s: string): string {
  return s
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}
