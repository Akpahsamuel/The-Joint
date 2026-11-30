import { copy } from '../copy/strings';
import { escapeHtml } from './dom';
import type { AccountClient } from '../account/types';
import { passwordError, passwordStrength } from '../keys/password';

export function renderReset(
  root: HTMLElement,
  client: AccountClient,
  token: string,
  onDone: () => void,
): void {
  root.innerHTML = `
    <main class="room landing">
      <div class="scene" aria-hidden="true"></div>
      <section class="door"><div class="board">
      <h1 class="brand">${escapeHtml(copy.brand)}</h1>
      <h2>${escapeHtml(copy.resetPassword)}</h2>
      <form id="form" class="form">
        <label>${escapeHtml(copy.newPassword)}
          <input name="password" type="password" autocomplete="new-password" required minlength="10" />
        </label>
        <p class="hint" id="pw-strength">${escapeHtml(copy.passwordHint)}</p>
        <button type="submit">${escapeHtml(copy.resetPassword)}</button>
      </form>
      <p class="status" id="status" aria-live="polite"></p>
</div></section>
    </main>`;

  const pw = root.querySelector('input[name="password"]') as HTMLInputElement;
  const strength = root.querySelector('#pw-strength') as HTMLElement;
  pw.addEventListener('input', () => {
    strength.textContent = `${copy.strength}: ${passwordStrength(pw.value).label}`;
  });

  root.querySelector('#form')!.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const password = pw.value;
    const status = root.querySelector('#status') as HTMLElement;
    const err = passwordError(password);
    if (err) {
      status.textContent = err;
      return;
    }
    status.textContent = copy.loading;
    try {
      // PROVISIONAL(19c)
      await client.resetPassword(token, password);
      status.textContent = 'Password updated. You can log in.';
      onDone();
    } catch (e) {
      status.textContent = e instanceof Error ? e.message : 'Reset failed';
    }
  });
}
