export type Session = {
  handle: string;
  address: string;
  /** In-memory private key while logged in; wiped on logout. */
  privateKey: Uint8Array | null;
};

export type AppState = {
  session: Session | null;
  spectator: boolean;
  status: string;
  townSnapshot: unknown | null;
};

type Listener = () => void;

export class Store {
  private state: AppState = {
    session: null,
    spectator: false,
    status: '',
    townSnapshot: null,
  };
  private listeners = new Set<Listener>();

  get(): AppState {
    return this.state;
  }

  subscribe(fn: Listener): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  private emit(): void {
    for (const fn of this.listeners) fn();
  }

  setStatus(status: string): void {
    this.state = { ...this.state, status };
    this.emit();
  }

  setTownSnapshot(townSnapshot: unknown): void {
    this.state = { ...this.state, townSnapshot };
    this.emit();
  }

  setSession(session: Session | null): void {
    if (this.state.session?.privateKey && this.state.session.privateKey !== session?.privateKey) {
      this.state.session.privateKey.fill(0);
    }
    this.state = { ...this.state, session, spectator: session ? false : this.state.spectator };
    this.emit();
  }

  setSpectator(spectator: boolean): void {
    this.state = { ...this.state, spectator, session: spectator ? null : this.state.session };
    this.emit();
  }

  logout(): void {
    if (this.state.session?.privateKey) this.state.session.privateKey.fill(0);
    this.state = { ...this.state, session: null, status: '' };
    this.emit();
  }
}

export const store = new Store();
