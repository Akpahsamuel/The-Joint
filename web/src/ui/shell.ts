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
import { try3d } from './no3d';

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
    root.innerHTML = `
      <main class="room landing">
        <div class="scene" id="stage" role="img" aria-label="The town, read only"></div>
        <section class="door"><div class="board">
          <h1 class="brand">${escapeHtml(copy.brand)}</h1>
          <p class="lede">You are walking the town as a visitor. Walk with W A S D or a click. Nothing is signed in this view.</p>
          <section class="visitor-season" aria-live="polite">
            <h2 class="panel-title">${escapeHtml(copy.seasonVisitor)}</h2>
            <div id="visitor-boards"><p class="hint">${escapeHtml(copy.loading)}</p></div>
          </section>
          <p class="honesty">${escapeHtml(copy.honesty)}</p>
          <div class="row stack"><button type="button" id="btn-back">${escapeHtml(copy.back)}</button></div>
        </div></section>
      </main>`;
    let stage: { dispose(): void } | null = null;
    const stageEl = root.querySelector('#stage') as HTMLElement;
    void import('../city/world').then(async ({ CityStage }) => {
      if (!root.contains(stageEl)) return;
      const st = try3d(stageEl, () => new CityStage(stageEl, { walk: true }));
      if (!st) return;
      stage = st;
      stageEl.focus();
      try {
        const { TownReads } = await import('../chain/reads');
        const { createProvider } = await import('../chain/provider');
        const { config } = await import('../config');
        const reads = new TownReads(await createProvider(config.rpcUrl), config.townPkg);
        const town = await reads.town();
        st.setTown(town);
        const list = await reads.businesses(40);
        st.setBusinesses(list.map((b) => ({ owner: b.owner, name: b.name, role: b.role })));
        const [season, top, topFarms] = await Promise.all([reads.season(), reads.top(), reads.topFarms()]);
        const boards = root.querySelector('#visitor-boards');
        if (boards) {
          const { leaderboardsHtml } = await import('./panels');
          boards.innerHTML = leaderboardsHtml({ town, season, top, topFarms, names: Object.fromEntries(list.map((b) => [b.owner, b.name])) }, '');
        }
      } catch {
        /* unlit street when the town cannot be read */
        const boards = root.querySelector('#visitor-boards');
        if (boards) boards.innerHTML = `<p class="hint">${escapeHtml(copy.offlineChain)}</p>`;
      }
    });
    root.querySelector('#btn-back')!.addEventListener('click', () => {
      stage?.dispose();
      showLanding();
    });
  };

  const path = window.location.pathname;
  const params = new URLSearchParams(window.location.search);

  const authFail = params.get('auth');
  let authMessage = '';
  if (authFail) {
    history.replaceState({}, '', '/');
    const why: Record<string, string> = {
      error: 'Google sign-in was cancelled or refused. Try again.',
      state: 'Google sign-in expired or was opened twice. Try again.',
      exchange: 'Google sign-in could not be completed with Google. Try again.',
      token: 'Google sign-in could not be verified. Try again.',
    };
    authMessage = why[authFail] ?? 'Google sign-in failed. Try again.';
  }

  if (path.endsWith('/auth/callback') || params.has('code')) {
    const code = params.get('code') ?? '';
    root.innerHTML = `<main class="room landing"><div class="scene" aria-hidden="true"></div><section class="door"><div class="board"><h1 class="brand">${escapeHtml(copy.brand)}</h1><p class="lede">${escapeHtml(copy.loading)}</p></div></section></main>`;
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
    else {
      showLanding();
      const line = root.querySelector('#status');
      if (authMessage && line) line.textContent = authMessage;
    }
  })();
}
