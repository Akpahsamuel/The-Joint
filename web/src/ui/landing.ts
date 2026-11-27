import { copy } from '../copy/strings';
import { escapeHtml } from './dom';
import type { AccountClient } from '../account/types';
import { passwordStrength } from '../keys/password';
import { handleError, normalizeHandle } from '../keys/handle';
import { loginWithPassword, signupWithPassword } from '../account/session';
import { TownReads } from '../chain/reads';
import { createProvider } from '../chain/provider';
import { config } from '../config';
import type { CityStage } from '../city/world';
import { try3d } from './no3d';

export type LandingHandlers = {
  onAuthenticated: () => void;
  onSpectator: () => void;
};

type Mode = 'home' | 'signup' | 'login' | 'forgot';

export function renderLanding(root: HTMLElement, client: AccountClient, handlers: LandingHandlers): void {
  let mode: Mode = 'home';
  let handleTimer: ReturnType<typeof setTimeout> | null = null;
  let stage: CityStage | null = null;
  let alive = true;
  const leave = () => {
    alive = false;
    stage?.dispose();
    stage = null;
  };
  const h: LandingHandlers = {
    onAuthenticated: () => {
      leave();
      handlers.onAuthenticated();
    },
    onSpectator: () => {
      leave();
      handlers.onSpectator();
    },
  };
  root.innerHTML = `
    <main class="room landing">
      <div class="scene" id="stage" role="img" aria-label="The street at night"></div>
      <section class="door" id="door"></section>
      <div class="portrait-hint">Turn your phone sideways to see the street.</div>
    </main>`;
  const stageEl = root.querySelector('#stage') as HTMLElement;
  void import('../city/world').then(async ({ CityStage }) => {
    if (!alive) return;
    stage = try3d(stageEl, () => new CityStage(stageEl, { walk: false }));
    if (!stage) return;
    try {
      const reads = new TownReads(await createProvider(config.rpcUrl), config.townPkg);
      const town = await reads.town();
      if (alive) stage?.setTown(town);
      const list = await reads.businesses(40);
      if (alive) stage?.setBusinesses(list.map((b) => ({ owner: b.owner, name: b.name, role: b.role })));
    } catch {
      /* the street stays unlit when the town cannot be read */
    }
  });
  const door = root.querySelector('#door') as HTMLElement;

  const paint = () => {
    if (mode === 'home') {
      door.innerHTML = `
        <div class="board home">
          <h1 class="brand">${escapeHtml(copy.brand)}</h1>
          <p class="lede">${escapeHtml(copy.tagline)}</p>
          <p class="honesty">${escapeHtml(copy.honesty)}</p>
          <div class="row stack">
            <button type="button" id="btn-google">${escapeHtml(copy.continueGoogle)}</button>
            <button type="button" id="btn-username" class="secondary">${escapeHtml(copy.playUsername)}</button>
            <button type="button" id="btn-login" class="secondary">${escapeHtml(copy.login)}</button>
            <button type="button" id="btn-spectator" class="secondary">${escapeHtml(copy.spectator)}</button>
          </div>
          <p class="status" id="status" aria-live="polite"></p>
        </div>`;
      door.querySelector('#btn-google')!.addEventListener('click', () => {
        // Full-page redirect; no Google JavaScript.
        // PROVISIONAL(19c)
        window.location.assign(client.googleStartUrl());
      });
      door.querySelector('#btn-username')!.addEventListener('click', () => {
        mode = 'signup';
        paint();
      });
      door.querySelector('#btn-login')!.addEventListener('click', () => {
        mode = 'login';
        paint();
      });
      door.querySelector('#btn-spectator')!.addEventListener('click', h.onSpectator);
      return;
    }

    if (mode === 'forgot') {
      door.innerHTML = `
        <div class="board">
          <h1 class="brand">${escapeHtml(copy.brand)}</h1>
          <h2>${escapeHtml(copy.forgotPassword)}</h2>
          <form id="form" class="form">
            <label>${escapeHtml(copy.email)}
              <input name="email" type="email" autocomplete="email" required />
            </label>
            <div class="row">
              <button type="submit">${escapeHtml(copy.sendReset)}</button>
              <button type="button" class="secondary" id="btn-back">${escapeHtml(copy.back)}</button>
            </div>
          </form>
          <p class="status" id="status" aria-live="polite"></p>
        </div>`;
      door.querySelector('#btn-back')!.addEventListener('click', () => {
        mode = 'login';
        paint();
      });
      door.querySelector('#form')!.addEventListener('submit', async (ev) => {
        ev.preventDefault();
        const fd = new FormData(ev.target as HTMLFormElement);
        const email = String(fd.get('email') ?? '');
        const status = door.querySelector('#status') as HTMLElement;
        status.textContent = copy.loading;
        try {
          // PROVISIONAL(19c)
          await client.resetRequest(email);
          status.textContent = copy.resetSent;
        } catch {
          status.textContent = copy.resetSent;
        }
      });
      return;
    }

    const isSignup = mode === 'signup';
    door.innerHTML = `
      <div class="board">
        <h1 class="brand">${escapeHtml(copy.brand)}</h1>
        <h2>${escapeHtml(isSignup ? copy.playUsername : copy.login)}</h2>
        <p class="honesty">${escapeHtml(copy.honesty)}</p>
        <form id="form" class="form">
          ${
            isSignup
              ? `<label>${escapeHtml(copy.createHandle)}
                   <input name="handle" autocomplete="username" required maxlength="24" />
                 </label>
                 <p class="hint" id="handle-status"></p>
                 <label>${escapeHtml(copy.emailOptional)}
                   <input name="email" type="email" autocomplete="email" />
                 </label>`
              : `<label>@handle or email
                   <input name="id" autocomplete="username" required />
                 </label>`
          }
          <label>${escapeHtml(copy.password)}
            <input name="password" type="password" autocomplete="${isSignup ? 'new-password' : 'current-password'}" required minlength="10" />
          </label>
          ${isSignup ? `<p class="hint" id="pw-strength">${escapeHtml(copy.passwordHint)}</p>` : ''}
          <div class="row">
            <button type="submit">${escapeHtml(isSignup ? copy.signup : copy.login)}</button>
            <button type="button" class="secondary" id="btn-back">${escapeHtml(copy.back)}</button>
          </div>
          ${!isSignup ? `<button type="button" class="linkish" id="btn-forgot">${escapeHtml(copy.forgotPassword)}</button>` : ''}
        </form>
        <p class="status" id="status" aria-live="polite"></p>
      </div>`;

    door.querySelector('#btn-back')!.addEventListener('click', () => {
      mode = 'home';
      paint();
    });
    const forgot = door.querySelector('#btn-forgot');
    if (forgot) {
      forgot.addEventListener('click', () => {
        mode = 'forgot';
        paint();
      });
    }

    if (isSignup) {
      const handleInput = door.querySelector('input[name="handle"]') as HTMLInputElement;
      const handleStatus = door.querySelector('#handle-status') as HTMLElement;
      const pwInput = door.querySelector('input[name="password"]') as HTMLInputElement;
      const pwStrength = door.querySelector('#pw-strength') as HTMLElement;
      handleInput.addEventListener('input', () => {
        const err = handleError(handleInput.value);
        if (err) {
          handleStatus.textContent = err;
          return;
        }
        handleStatus.textContent = 'Checking…';
        if (handleTimer) clearTimeout(handleTimer);
        handleTimer = setTimeout(async () => {
          const name = normalizeHandle(handleInput.value);
          // PROVISIONAL(19c)
          const ok = await client.handleAvailable(name);
          handleStatus.textContent = ok ? copy.available : copy.taken;
        }, 250);
      });
      pwInput.addEventListener('input', () => {
        const s = passwordStrength(pwInput.value);
        pwStrength.textContent = `${copy.strength}: ${s.label}`;
      });
    }

    door.querySelector('#form')!.addEventListener('submit', async (ev) => {
      ev.preventDefault();
      const fd = new FormData(ev.target as HTMLFormElement);
      const status = door.querySelector('#status') as HTMLElement;
      status.textContent = copy.loading;
      try {
        if (isSignup) {
          await signupWithPassword(client, {
            handle: String(fd.get('handle') ?? ''),
            email: String(fd.get('email') ?? '') || undefined,
            password: String(fd.get('password') ?? ''),
          });
        } else {
          const id = String(fd.get('id') ?? '').trim();
          const password = String(fd.get('password') ?? '');
          const isEmail = id.includes('@');
          await loginWithPassword(client, isEmail ? { email: id, password } : { handle: id, password });
        }
        h.onAuthenticated();
      } catch (err) {
        status.textContent = err instanceof Error ? err.message : 'Something went wrong';
      }
    });
  };

  paint();
}
