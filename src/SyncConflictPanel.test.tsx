// @vitest-environment jsdom
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { emptyData } from './domain';
import { createSnapshot } from './sync';
import { SyncConflictPanel } from './SyncConflictPanel';

const id=(n:number)=>`00000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
function props(){const local=emptyData();local.startDate='2024-01-01';const remote=emptyData();remote.startDate='2025-01-01';return {local,revision:'r1',heads:[createSnapshot(remote,[],id(2),'2026-01-01T00:00:00.000Z')],asOf:'2026-01-01',onExportLocal:vi.fn(),onExportRemote:vi.fn(),onResolve:vi.fn(),onCancel:vi.fn()};}
afterEach(cleanup);
describe('aperçu du conflit (composant non activé)',()=>{
 it('exige un choix et une confirmation, sans décider pour l’utilisateur',()=>{
  const p=props();render(<SyncConflictPanel {...p}/>);
  const submit=screen.getByRole('button',{name:'Utiliser la version choisie'}) as HTMLButtonElement;
  expect(submit.disabled).toBe(true);expect(screen.getByText(/Cette action ne fusionne pas/)).toBeTruthy();
  fireEvent.click(screen.getByRole('radio',{name:'Copie Drive 1'}));expect(submit.disabled).toBe(true);
  fireEvent.click(screen.getByRole('checkbox'));expect(submit.disabled).toBe(false);
  fireEvent.click(submit);expect(p.onResolve).toHaveBeenCalledWith(id(2),'r1',p.heads);
 });
 it('permet d’exporter les deux versions et ne résout rien lors de l’annulation',()=>{
  const p=props();render(<SyncConflictPanel {...p}/>);
  const buttons=screen.getAllByRole('button',{name:'Exporter cette copie JSON'});
  fireEvent.click(buttons[0]);fireEvent.click(buttons[1]);fireEvent.click(screen.getByRole('button',{name:'Annuler'}));
  expect(p.onExportLocal).toHaveBeenCalledOnce();expect(p.onExportRemote).toHaveBeenCalledWith(p.heads[0]);
  expect(p.onCancel).toHaveBeenCalledOnce();expect(p.onResolve).not.toHaveBeenCalled();
 });
 it('réinitialise le choix si la révision locale ou les têtes changent',()=>{
  const p=props(),view=render(<SyncConflictPanel {...p}/>);
  fireEvent.click(screen.getByRole('radio',{name:'Copie de cet appareil'}));fireEvent.click(screen.getByRole('checkbox'));
  view.rerender(<SyncConflictPanel {...p} revision="r2"/>);
  expect((screen.getByRole('button',{name:'Utiliser la version choisie'}) as HTMLButtonElement).disabled).toBe(true);
  expect((screen.getByRole('radio',{name:'Copie de cet appareil'}) as HTMLInputElement).checked).toBe(false);
 });
 it('exige une nouvelle décision si une copie affichée change sans changer son identifiant',()=>{
  const p=props(),view=render(<SyncConflictPanel {...p}/>);
  fireEvent.click(screen.getByRole('radio',{name:'Copie Drive 1'}));fireEvent.click(screen.getByRole('checkbox'));
  const changed=structuredClone(p.heads);changed[0].data.startDate='2023-01-01';view.rerender(<SyncConflictPanel {...p} heads={changed}/>);
  expect((screen.getByRole('button',{name:'Utiliser la version choisie'}) as HTMLButtonElement).disabled).toBe(true);
  expect((screen.getByRole('radio',{name:'Copie Drive 1'}) as HTMLInputElement).checked).toBe(false);
 });
 it('transmet une copie indépendante des versions examinées',()=>{
  const p=props();render(<SyncConflictPanel {...p}/>);
  fireEvent.click(screen.getByRole('radio',{name:'Copie Drive 1'}));fireEvent.click(screen.getByRole('checkbox'));
  fireEvent.click(screen.getByRole('button',{name:'Utiliser la version choisie'}));
  const reviewed=p.onResolve.mock.calls[0][2];expect(reviewed).toEqual(p.heads);expect(reviewed).not.toBe(p.heads);
  p.heads[0].data.startDate='2023-01-01';expect(reviewed[0].data.startDate).toBe('2025-01-01');
 });

});
