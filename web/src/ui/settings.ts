import { copy } from '../copy/strings';
import { escapeHtml } from './dom';
import { store } from '../state/store';
import { toHex } from '../keys/bytes';
import type { AccountClient } from '../account/types';
import { logout } from '../account/session';

export function renderSettings(
  root: HTMLElement,
  client: AccountClient,
  onBack: () => void,
  onLoggedOut: () => void,
): void {
  const session = store.get().session;
  if (!session) {
    onLoggedOut();
    return;
  }

  let reveal = false;
  const paint = () => {
    const hex = session.privateKey ? toHex(session.privateKey) : '';
    root.innerHTML = `
      <section class="panel">
        <h2>${escapeHtml(copy.settings)}</h2>
        <p class="honesty">${escapeHtml(copy.honesty)}</p>
        <p><strong>@${escapeHtml(session.handle)}</strong></p>
        <p class="mono" id="addr">${escapeHtml(session.address)}</p>
        <div class="row">
          <button type="button" id="btn-copy">${escapeHtml(copy.copyAddress)}</button>
          <button type="button" class="secondary" id="btn-back">${escapeHtml(copy.back)}</button>
          <button type="button" class="secondary" id="btn-logout">${escapeHtml(copy.logout)}</button>
        </div>
        <details class="export">
          <summary>${escapeHtml(copy.exportAccount)}</summary>
          <p class="honesty">${escapeHtml(copy.exportWarning)}</p>
          <button type="button" id="btn-export">${escapeHtml(reveal ? copy.exportHide : copy.exportShow)}</button>
          ${reveal ? `<pre class="mono secret" id="secret">${escapeHtml(hex)}</pre>` : ''}
        </details>
        <p class="status" id="status" aria-live="polite"></p>
      </section>`;

    root.querySelector('#btn-back')!.addEventListener('click', onBack);
    root.querySelector('#btn-copy')!.addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(session.address);
        (root.querySelector('#status') as HTMLElement).textContent = copy.addressCopied;
      } catch {
        (root.querySelector('#status') as HTMLElement).textContent = session.address;
      }
    });
    root.querySelector('#btn-logout')!.addEventListener('click', async () => {
      await logout(client);
      onLoggedOut();
    });
    root.querySelector('#btn-export')!.addEventListener('click', () => {
      reveal = !reveal;
      paint();
    });
  };
  paint();
}
