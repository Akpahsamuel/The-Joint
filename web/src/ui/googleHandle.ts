import { copy } from '../copy/strings';
import { escapeHtml } from './dom';
import type { AccountClient } from '../account/types';
import { handleError, normalizeHandle } from '../keys/handle';
import { completeGoogleSignup } from '../account/session';

export function renderGoogleHandle(
  root: HTMLElement,
  client: AccountClient,
  pendingSession: string,
  onDone: () => void,
): void {
  root.innerHTML = `
    <main class="room landing">
      <div class="scene" aria-hidden="true"></div>
      <section class="door"><div class="board">
      <h1 class="brand">${escapeHtml(copy.brand)}</h1>
      <h2>${escapeHtml(copy.chooseHandle)}</h2>
      <p class="honesty">${escapeHtml(copy.honesty)}</p>
      <form id="form" class="form">
        <label>${escapeHtml(copy.createHandle)}
          <input name="handle" autocomplete="username" required maxlength="24" />
        </label>
        <p class="hint" id="handle-status">${escapeHtml(copy.handleHint)}</p>
        <button type="submit">${escapeHtml(copy.continue)}</button>
      </form>
      <p class="status" id="status" aria-live="polite"></p>
</div></section>
    </main>`;

  const handleInput = root.querySelector('input[name="handle"]') as HTMLInputElement;
  const handleStatus = root.querySelector('#handle-status') as HTMLElement;
  let timer: ReturnType<typeof setTimeout> | null = null;
  handleInput.addEventListener('input', () => {
    const err = handleError(handleInput.value);
    if (err) {
      handleStatus.textContent = err;
      return;
    }
    if (timer) clearTimeout(timer);
    timer = setTimeout(async () => {
      const ok = await client.handleAvailable(normalizeHandle(handleInput.value));
      handleStatus.textContent = ok ? copy.available : copy.taken;
    }, 250);
  });

  root.querySelector('#form')!.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const fd = new FormData(ev.target as HTMLFormElement);
    const status = root.querySelector('#status') as HTMLElement;
    status.textContent = copy.loading;
    try {
      await completeGoogleSignup(client, {
        session: pendingSession,
        handle: String(fd.get('handle') ?? ''),
      });
      onDone();
    } catch (err) {
      status.textContent = err instanceof Error ? err.message : 'Something went wrong';
    }
  });
}
