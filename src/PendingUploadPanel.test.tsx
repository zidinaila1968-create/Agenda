// @vitest-environment jsdom
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { emptyData } from './domain';
import { createSnapshot } from './sync';
import { PendingUploadPanel } from './PendingUploadPanel';
const id=(n:number)=>`00000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
function props(){
 const local=emptyData(),pendingData=emptyData(),remote=emptyData();local.startDate='2024-01-01';pendingData.startDate='2023-01-01';remote.startDate='2025-01-01';
 return {local,revision:'r2',pending:{snapshot:createSnapshot(pendingData,[],id(1)),revision:'r1',baseId:null,fileId:'file-id'},heads:[createSnapshot(remote,[],id(2))],asOf:'2026-01-01',onExportLocal:vi.fn(),onExportPending:vi.fn(),onExportRemote:vi.fn(),onPreserve:vi.fn(),onCancel:vi.fn()};
}
afterEach(cleanup);
describe('aperçu d’un envoi en attente (non activé)',()=>{
 it('exige une confirmation et ne prétend pas résoudre le conflit',()=>{
  const p=props();render(<PendingUploadPanel {...p}/>);
  const button=screen.getByRole('button',{name:'Préserver l’envoi interrompu'}) as HTMLButtonElement;
  expect(button.disabled).toBe(true);expect(screen.getByText(/ne résout pas le conflit/)).toBeTruthy();
  fireEvent.click(screen.getByRole('checkbox'));expect(button.disabled).toBe(false);fireEvent.click(button);expect(p.onPreserve).toHaveBeenCalledWith(p.pending);
 });
 it('permet d’exporter chaque copie et ne fait rien à l’annulation',()=>{
  const p=props();render(<PendingUploadPanel {...p}/>);
  fireEvent.click(screen.getByRole('button',{name:'Exporter la copie actuelle JSON'}));
  fireEvent.click(screen.getByRole('button',{name:'Exporter la copie en attente JSON'}));
  fireEvent.click(screen.getByRole('button',{name:'Exporter la copie Drive 1 JSON'}));
  fireEvent.click(screen.getByRole('button',{name:'Annuler'}));
  expect(p.onExportLocal).toHaveBeenCalledOnce();expect(p.onExportPending).toHaveBeenCalledWith(p.pending.snapshot);expect(p.onExportRemote).toHaveBeenCalledWith(p.heads[0]);expect(p.onCancel).toHaveBeenCalledOnce();expect(p.onPreserve).not.toHaveBeenCalled();
 });
 it('révoque immédiatement l’accord quand les copies ou la révision changent',()=>{
  const p=props(),view=render(<PendingUploadPanel {...p}/>);fireEvent.click(screen.getByRole('checkbox'));
  view.rerender(<PendingUploadPanel {...p} revision="r3"/>);
  expect((screen.getByRole('checkbox') as HTMLInputElement).checked).toBe(false);
  expect((screen.getByRole('button',{name:'Préserver l’envoi interrompu'}) as HTMLButtonElement).disabled).toBe(true);
 });
 it('interdit la reprise d’un ancien journal sans identifiant de fichier',()=>{
  const p=props();render(<PendingUploadPanel {...p} pending={{...p.pending,fileId:undefined}}/>);
  expect(screen.getByRole('status').textContent).toMatch(/ne peut pas être réessayé/);
  expect((screen.getByRole('button',{name:'Préserver l’envoi interrompu'}) as HTMLButtonElement).disabled).toBe(true);
  expect(screen.queryByRole('checkbox')).toBeNull();
 });
 it('désactive les actions pendant une opération',()=>{
  const p=props();render(<PendingUploadPanel {...p} busy/>);
  expect((screen.getByRole('button',{name:'Exporter la copie actuelle JSON'}) as HTMLButtonElement).disabled).toBe(true);
  expect((screen.getByRole('button',{name:'Annuler'}) as HTMLButtonElement).disabled).toBe(true);
 });
});
