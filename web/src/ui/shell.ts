import { createAccountClient } from '../account/client';
import {
  applyExchangeLogin,
  restoreSession,
} from '../account/session';
import { store } from '../state/store';
import { renderLanding } from './landing';
import { renderGoogleHandle } from './googleHandle';
import { renderReset } from './reset';
import { renderPlay } from './play';
import { copy } from '../copy/strings';
import { escapeHtml } from './dom';

export function mountShell(root: HTMLElement): void {
  const client = createAccountClient();

  const showLanding = () => {
    renderLanding(root, client, {
      onAuthenticated: showPlay,
      onSpectator: showSpectator,
    });
  };

  const showPlay = () => {
    renderPlay(root, client, showLanding);
  };

  const showSpectator = () => {
    store.setSpectator(true);
    store.setStatus('Spectator mode: reads only. No account, no signing.');
    root.innerHTML = `
      <main class="shell">
        <h1 class="brand">${escapeHtml(copy.brand)}</h1>
        <p class="honesty">${escapeHtml(copy.honesty)}</p>
        <p class="status">${escapeHtml(store.get().status)}</p>
        <div class="stage-frame">Town (spectator)</div>
        <button type="button" class="secondary" id="btn-back">${escapeHtml(copy.back)}</button>
      </main>`;
    root.querySelector('#btn-back')!.addEventListener('click', showLanding);
  };

  const path = window.location.pathname;
  const params = new URLSearchParams(window.location.search);

  if (path.endsWith('/auth/callback') || params.has('code')) {
    const code = params.get('code') ?? '';
    root.innerHTML = `<main class="shell"><p class="status">${escapeHtml(copy.loading)}</p></main>`;
    void (async () => {
      try {
        // PROVISIONAL(19c)
        const ex = await client.exchange(code);
        history.replaceState({}, '', '/');
        if (ex.needsSignup) {
          renderGoogleHandle(root, client, ex.session, showPlay);
        } else {
          await applyExchangeLogin(client, ex.handle, ex.address, ex.keyBlob, ex.session);
          showPlay();
        }
      } catch (err) {
        history.replaceState({}, '', '/');
        showLanding();
        store.setStatus(err instanceof Error ? err.message : 'Google sign-in failed');
      }
    })();
    return;
  }

  if (path.endsWith('/reset') || params.has('token')) {
    const token = params.get('token') ?? '';
    renderReset(root, client, token, () => {
      history.replaceState({}, '', '/');
      showLanding();
    });
    return;
  }

  void (async () => {
    const ok = await restoreSession(client);
    if (ok) showPlay();
    else showLanding();
  })();
}
