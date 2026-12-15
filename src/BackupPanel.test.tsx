// @vitest-environment jsdom
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { emptyData, type Data } from './domain';
import { AutoBackup } from './auto-backup';
import { BACKUP_PREFIX, DriveBackupStore } from './drive-backup';
import { FakeDrive } from './fake-drive.testutil';
import { BackupPanel } from './BackupPanel';
import { STORAGE_KEY } from './storage';

afterEach(() => {
  cleanup();
  localStorage.clear();
});

function phone(local: Data, options: { connectResult?: string | Error } = {}) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(local));
  const drive = new FakeDrive();
  const backup = new AutoBackup({ store: () => new DriveBackupStore(drive), storage: () => localStorage, readRaw: () => localStorage.getItem(STORAGE_KEY), delayMs: 10 });
  let account: string | null = null;
  const google = {
    account: () => account,
    connect: vi.fn(async () => {
      const r = options.connectResult ?? 'moi@gmail.com';
      if (r instanceof Error) throw r;
      account = r;
      return r;
    }),
    disconnect: vi.fn(() => {
      account = null;
    }),
  };
  const onRestore = vi.fn((data: Data) => {
    const raw = JSON.stringify(data);
    localStorage.setItem(STORAGE_KEY, raw);
    return raw;
  });
  const ui = () =>
    render(<BackupPanel google={google} backup={backup} makeStore={() => new DriveBackupStore(drive)} currentData={local} asOf="2026-12-10" onRestore={onRestore} />);
  return { drive, backup, google, onRestore, ui };
}
const backupFile = (drive: FakeDrive, data: Data, createdAt: string) =>
  drive.add(`${BACKUP_PREFIX}${createdAt}`, createdAt, JSON.stringify({ format: 'mes-conges-backup-v1', createdAt, data }));

describe('carte « Sauvegarde Google Drive »', () => {
  it('explique que la fonction est réservée à l’application Android dans un navigateur', () => {
    const backup = new AutoBackup({ store: () => null, storage: () => localStorage, readRaw: () => null });
    render(<BackupPanel google={null} backup={backup} makeStore={() => null} currentData={emptyData()} asOf="2026-12-10" onRestore={() => ''} />);
    expect(screen.getByText(/disponible dans l’application Android/)).toBeTruthy();
  });

  it('premier téléphone : connecte le compte et envoie la première sauvegarde', async () => {
    const local = { ...emptyData(), startDate: '2025-01-01' };
    const { drive, ui } = phone(local);
    ui();
    fireEvent.click(screen.getByRole('button', { name: 'Connecter mon compte Google' }));
    expect(await screen.findByText(/Première sauvegarde envoyée/)).toBeTruthy();
    expect(drive.files).toHaveLength(1);
    expect(screen.getByText('moi@gmail.com')).toBeTruthy();
    expect(screen.getByText(/Dernière sauvegarde/)).toBeTruthy();
  });

  it('nouveau téléphone : propose de restaurer la sauvegarde trouvée, sans rien remplacer avant le choix', async () => {
    const { drive, backup, onRestore, ui } = phone(emptyData());
    const saved = { ...emptyData(), startDate: '2024-03-01', work: [{ id: 'w', date: '2024-03-03', type: 'sunday' as const, hours: 12 as const }] };
    backupFile(drive, saved, '2026-12-01T09:00:00.000Z');
    ui();
    fireEvent.click(screen.getByRole('button', { name: 'Connecter mon compte Google' }));
    expect(await screen.findByText(/Une sauvegarde existe déjà/)).toBeTruthy();
    expect(screen.getByText(/1 journée\(s\) travaillée\(s\)/)).toBeTruthy();
    expect(onRestore).not.toHaveBeenCalled();
    expect(backup.state().enabled).toBe(false);
    fireEvent.click(screen.getByRole('button', { name: 'Restaurer cette sauvegarde' }));
    expect(await screen.findByText(/Sauvegarde restaurée/)).toBeTruthy();
    expect(onRestore.mock.calls[0][0].startDate).toBe('2024-03-01');
    // La copie restaurée n’est pas renvoyée inutilement.
    expect(backup.state()).toMatchObject({ enabled: true, pending: false });
    expect(drive.files).toHaveLength(1);
  });

  it('garder les données du téléphone ajoute une sauvegarde sans effacer l’ancienne', async () => {
    const local = { ...emptyData(), startDate: '2025-06-01' };
    const { drive, onRestore, ui } = phone(local);
    backupFile(drive, { ...emptyData(), startDate: '2020-01-01' }, '2026-11-01T09:00:00.000Z');
    ui();
    fireEvent.click(screen.getByRole('button', { name: 'Connecter mon compte Google' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Garder les données de ce téléphone' }));
    expect(await screen.findByText(/anciennes sauvegardes restent disponibles/)).toBeTruthy();
    expect(onRestore).not.toHaveBeenCalled();
    expect(drive.files).toHaveLength(2);
  });

  it('restaure une version plus ancienne choisie dans la liste, après aperçu', async () => {
    const { drive, backup, onRestore, ui } = phone({ ...emptyData(), startDate: '2025-01-01' });
    backup.enable('moi@gmail.com');
    backup.markSynced(localStorage.getItem(STORAGE_KEY)!);
    backupFile(drive, { ...emptyData(), startDate: '2023-01-01' }, '2026-12-01T09:00:00.000Z');
    backupFile(drive, { ...emptyData(), startDate: '2025-01-01' }, '2026-12-09T09:00:00.000Z');
    ui();
    fireEvent.click(screen.getByRole('button', { name: 'Restaurer une sauvegarde' }));
    const versions = await screen.findAllByRole('button', { name: /2026/ });
    expect(versions).toHaveLength(2);
    fireEvent.click(versions[1]);
    expect(await screen.findByText(/Début d’activité : 01\/01\/2023/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Restaurer cette version' }));
    await waitFor(() => expect(onRestore).toHaveBeenCalled());
    expect(onRestore.mock.calls[0][0].startDate).toBe('2023-01-01');
  });

  it('affiche clairement un refus de Google et ne déconnecte rien', async () => {
    const { ui, backup } = phone(emptyData(), { connectResult: Object.assign(new Error('Google a refusé l’accès.'), {}) });
    ui();
    fireEvent.click(screen.getByRole('button', { name: 'Connecter mon compte Google' }));
    expect((await screen.findByRole('alert')).textContent).toMatch(/refusé/);
    expect(backup.state().enabled).toBe(false);
  });

  it('se déconnecte en laissant les sauvegardes dans Drive', async () => {
    const { drive, backup, google, ui } = phone({ ...emptyData(), startDate: '2025-01-01' });
    backup.enable('moi@gmail.com');
    backupFile(drive, emptyData(), '2026-12-01T09:00:00.000Z');
    ui();
    fireEvent.click(screen.getByRole('button', { name: 'Déconnecter' }));
    expect(google.disconnect).toHaveBeenCalled();
    expect(screen.getByText(/restent dans votre Drive/)).toBeTruthy();
    expect(backup.state().enabled).toBe(false);
    expect(drive.files).toHaveLength(1);
  });
});
