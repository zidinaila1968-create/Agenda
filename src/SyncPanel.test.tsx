// @vitest-environment jsdom
import { IDBFactory } from 'fake-indexeddb';
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { emptyData } from './domain';
import { createSnapshot } from './sync';
import type { SnapshotStore } from './sync-runner';
import type { GoogleSession } from './google-auth';
import { SyncDatabase } from './sync-db';
import { SyncPanel } from './SyncPanel';

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

class FakeStore implements SnapshotStore {
  items: ReturnType<typeof createSnapshot>[] = [];
  fileIds = new Map<string, string>();
  generated = 0;
  failNext = false;
  async list() {
    return structuredClone(this.items);
  }
  async create(s: ReturnType<typeof createSnapshot>) {
    if (this.failNext) {
      this.failNext = false;
      throw new Error('offline');
    }
    this.items.push(structuredClone(s));
  }
  async allocateFileId() {
    return `file-${++this.generated}`;
  }
  async createWithFileId(s: ReturnType<typeof createSnapshot>, fid: string) {
    if (this.items.some((f) => f.id === fid)) throw new Error('409');
    this.items.push(structuredClone(s));
    this.fileIds.set(s.id, fid);
  }
  fileMatches(sid: string, fid: string) {
    return this.fileIds.get(sid) === fid;
  }
  async remove(sid: string) {
    this.items = this.items.filter((f) => f.id !== sid);
  }
}

function session(store: FakeStore): GoogleSession {
  return {
    identity: { sub: 'google-sub', email: 'test@gmail.com' },
    signal: new AbortController().signal,
    drive: () => store,
    disconnect() {},
  } as unknown as GoogleSession;
}

const DB_NAME = 'mes-conges-sync-v1';

beforeEach(() => {
  vi.stubGlobal('navigator', {
    locks: { request: async (_n: string, _o: unknown, cb: (lock: object | null) => Promise<unknown>) => cb({}) },
  });
});
afterEach(() => {
  vi.unstubAllGlobals();
  cleanup();
});

describe('panneau de synchronisation (DOM, réseau simulé)', () => {
  it('copie les données de l’appareil puis synchronise avec Drive simulé', async () => {
    const store = new FakeStore();
    const s = session(store);
    const local = emptyData();
    local.startDate = '2025-01-01';
    const factory = new IDBFactory();
    render(
      <SyncPanel
        localData={local}
        localRaw={JSON.stringify(local)}
        getLocal={() => ({ status: 'ready', data: local, raw: JSON.stringify(local) })}
        session={s}
        onApplyRemote={vi.fn()}
        databaseFactory={factory}
      />,
    );
    const copy = await screen.findByRole('button', { name: /Copier les données/ });
    await waitFor(() => expect((copy as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(copy);
    await screen.findByText(/initialisée/);
    fireEvent.click(await screen.findByRole('button', { name: /Synchroniser/ }));
    await waitFor(() => expect(store.items.length).toBe(1));
    expect(await screen.findByText(/envoyée/)).toBeTruthy();
  });

  it('abandonne un envoi interrompu affiché sans modifier les données', async () => {
    const store = new FakeStore();
    const s = session(store);
    const local = emptyData();
    const factory = new IDBFactory();
    const db = await SyncDatabase.open(DB_NAME, factory);
    await db.initialize(emptyData());
    await db.bind('google-sub');
    await db.beginUpload('google-sub', (await db.read()).revision, createSnapshot(emptyData(), [], id(1)));
    db.close();
    render(
      <SyncPanel
        localData={local}
        localRaw={JSON.stringify(local)}
        getLocal={() => ({ status: 'ready', data: local, raw: JSON.stringify(local) })}
        session={s}
        onApplyRemote={vi.fn()}
        databaseFactory={factory}
      />,
    );
    const abandon = await screen.findByRole('button', { name: /Abandonner l’envoi/ });
    fireEvent.click(abandon);
    await screen.findByText(/annulée/);
    expect(store.items).toHaveLength(0);
  });
});
