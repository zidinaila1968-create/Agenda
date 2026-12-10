// @vitest-environment jsdom
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { App } from './main';
import { buildLeave, credits, emptyData, holidayName } from './domain';
import { STORAGE_KEY } from './storage';

beforeEach(()=>{localStorage.clear();vi.useFakeTimers();vi.setSystemTime(new Date('2026-11-30T12:00:00Z'));});
afterEach(()=>{cleanup();vi.restoreAllMocks();vi.useRealTimers();localStorage.clear();});

describe('interface utilisateur',()=>{
 it('ouvre un écran de récupération sans écraser les données invalides',()=>{
  localStorage.setItem(STORAGE_KEY,'{endommagé');
  render(<App/>);
  expect(screen.getByText('Protégeons vos données')).toBeTruthy();
  expect(screen.getByText(/n’ont pas été remplacées/)).toBeTruthy();
  expect(localStorage.getItem(STORAGE_KEY)).toBe('{endommagé');
 });
 it('signale les allocations incohérentes et permet de conserver la copie brute',()=>{
  const data=emptyData();data.leaves=[{id:'l',start:'2026-01-01',end:'2026-01-01',days:1,comp:1,annual:0,allocations:[{creditId:'opening:absent',kind:'comp',amount:1,label:'Ancien'}]}];
  const raw=JSON.stringify(data);localStorage.setItem(STORAGE_KEY,raw);render(<App/>);
  expect(screen.getByRole('alert').textContent).toMatch(/allocations/);
  expect(screen.getByRole('button',{name:'Exporter les données à préserver'})).toBeTruthy();
  expect(localStorage.getItem(STORAGE_KEY)).toBe(raw);
 });
 it('permet de marquer un mois complet non travaillé et de le restaurer',()=>{
  const data=emptyData();data.startDate='2026-01-01';
  localStorage.setItem(STORAGE_KEY,JSON.stringify(data));
  render(<App/>);
  fireEvent.click(screen.getByRole('button',{name:'Congés annuels'}));
  fireEvent.click(screen.getByRole('button',{name:'Mois travaillés'}));
  const february=screen.getByRole('button',{name:/Février/});
  expect(february.getAttribute('aria-pressed')).toBe('true');
  fireEvent.click(february);
  expect(JSON.parse(localStorage.getItem(STORAGE_KEY)!).excludedMonths).toEqual(['2026-02']);
  expect(february.getAttribute('aria-pressed')).toBe('false');
  fireEvent.click(february);
  expect(JSON.parse(localStorage.getItem(STORAGE_KEY)!).excludedMonths).toEqual([]);
 });
 it('désactive la saisie mensuelle pour une année au solde manuel',()=>{
  const data=emptyData();data.startDate='2026-01-01';data.annual=[{year:2026,days:10,extended:false}];
  localStorage.setItem(STORAGE_KEY,JSON.stringify(data));render(<App/>);
  fireEvent.click(screen.getByRole('button',{name:'Congés annuels'}));
  fireEvent.click(screen.getByRole('button',{name:'Mois travaillés'}));
  expect(screen.getByText(/Cette année possède un droit saisi manuellement/)).toBeTruthy();
  expect((screen.getByRole('button',{name:/Février/}) as HTMLButtonElement).disabled).toBe(true);
 });
 it('modifie un congé et libère les journées rendues après confirmation',()=>{
  const data=emptyData();data.work=[{id:'s1',date:'2026-01-04',type:'sunday',hours:12},{id:'s2',date:'2026-01-11',type:'sunday',hours:12}];
  const original=buildLeave(data,'2026-12-01',3,3,0,'2026-11-30');data.leaves=[original];
  localStorage.setItem(STORAGE_KEY,JSON.stringify(data));vi.spyOn(window,'confirm').mockReturnValue(true);
  render(<App/>);fireEvent.click(screen.getByRole('button',{name:'Historique'}));
  fireEvent.click(screen.getByRole('button',{name:'Modifier le congé'}));
  fireEvent.change(screen.getByLabelText('Nombre de jours'),{target:{value:'2'}});
  fireEvent.change(screen.getByLabelText(/Repos compensatoire ·/),{target:{value:'2'}});
  fireEvent.click(screen.getByRole('button',{name:/Confirmer le congé/}));
  const saved=JSON.parse(localStorage.getItem(STORAGE_KEY)!);
  expect(saved.leaves[0].id).toBe(original.id);expect(saved.leaves[0].days).toBe(2);
  expect(saved.leaves[0].allocations).toHaveLength(1);expect(saved.leaves[0].allocations[0].amount).toBe(2);
 });

 it('prolonge un droit calculé sans figer les mois à venir',()=>{
  const data=emptyData();data.startDate='2026-01-01';localStorage.setItem(STORAGE_KEY,JSON.stringify(data));
  vi.spyOn(window,'confirm').mockReturnValue(true);render(<App/>);
  fireEvent.click(screen.getByRole('button',{name:'Congés annuels'}));
  fireEvent.click(screen.getByRole('button',{name:'Prolonger'}));
  const saved=JSON.parse(localStorage.getItem(STORAGE_KEY)!);
  expect(saved.annual).toEqual([]);expect(saved.annualExtensions).toEqual([2026]);
  expect(credits(saved,'2026-12-31').find(c=>c.id==='annual:2026')).toMatchObject({earned:30,expiry:'2028-12-31',extended:true});
 });
 it('protège un congé lié contre la suppression de mois nécessaires',()=>{
  const data=emptyData();data.startDate='2026-01-01';
  data.leaves=[buildLeave(data,'2026-12-01',27,0,27,'2026-11-30')];
  localStorage.setItem(STORAGE_KEY,JSON.stringify(data));render(<App/>);
  fireEvent.click(screen.getByRole('button',{name:'Congés annuels'}));
  fireEvent.click(screen.getByRole('button',{name:'Mois travaillés'}));
  fireEvent.click(screen.getByRole('button',{name:/Février/}));
  expect(screen.getByText(/Cette modification affecte un congé/)).toBeTruthy();
  expect(JSON.parse(localStorage.getItem(STORAGE_KEY)!).excludedMonths).toEqual([]);
 });

 it('permet de masquer et rétablir une fête indicative pour une seule année',()=>{
  const data=emptyData();localStorage.setItem(STORAGE_KEY,JSON.stringify(data));
  vi.spyOn(window,'confirm').mockReturnValue(true);render(<App/>);
  fireEvent.click(screen.getByRole('button',{name:'Jours fériés'}));
  fireEvent.click(screen.getByRole('button',{name:'Masquer Fête du Travail'}));
  let saved=JSON.parse(localStorage.getItem(STORAGE_KEY)!);
  expect(saved.suppressedHolidays).toEqual(['2026-05-01']);
  expect(holidayName(saved,'2026-05-01')).toBeUndefined();expect(holidayName(saved,'2027-05-01')).toBe('Fête du Travail');
  fireEvent.click(screen.getByRole('button',{name:'Rétablir Fête du Travail'}));
  saved=JSON.parse(localStorage.getItem(STORAGE_KEY)!);expect(holidayName(saved,'2026-05-01')).toBe('Fête du Travail');
 });
 it('protège une fête liée à une journée travaillée',()=>{
  const data=emptyData();data.work=[{id:'w',date:'2026-05-01',type:'holiday',hours:12,name:'Fête du Travail'}];
  localStorage.setItem(STORAGE_KEY,JSON.stringify(data));render(<App/>);
  fireEvent.click(screen.getByRole('button',{name:'Jours fériés'}));
  fireEvent.click(screen.getByRole('button',{name:'Masquer Fête du Travail'}));
  expect(screen.getByText(/Une journée travaillée est liée/)).toBeTruthy();
  expect(JSON.parse(localStorage.getItem(STORAGE_KEY)!).suppressedHolidays).toEqual([]);
 });
 it('modifie une fête personnelle et l’affiche dans le calendrier de son année',()=>{
  const data=emptyData();data.holidays=[{id:'h',date:'2026-04-01',name:'Fête locale'}];
  localStorage.setItem(STORAGE_KEY,JSON.stringify(data));render(<App/>);
  fireEvent.click(screen.getByRole('button',{name:'Jours fériés'}));
  fireEvent.click(screen.getByRole('button',{name:'Modifier Fête locale'}));
  fireEvent.change(screen.getByLabelText('Nom de la fête'),{target:{value:'Fête corrigée'}});
  fireEvent.click(screen.getByRole('button',{name:'Enregistrer la fête'}));
  expect(JSON.parse(localStorage.getItem(STORAGE_KEY)!).holidays[0].name).toBe('Fête corrigée');
  expect(screen.getByText('Fête corrigée')).toBeTruthy();
 });
 it('affiche le rapport et les shifts dans l’historique',()=>{
  const data=emptyData();data.shifts=[{month:'2026-02',count:5}];
  localStorage.setItem(STORAGE_KEY,JSON.stringify(data));render(<App/>);
  fireEvent.click(screen.getByRole('button',{name:'Historique'}));expect(screen.getByText(/Shifts · Février 2026/)).toBeTruthy();
  fireEvent.click(screen.getByRole('button',{name:'Rapports'}));
  expect(screen.getByText('Rapport 2026')).toBeTruthy();expect(screen.getByText(/5 shifts · 1 j compensatoire/)).toBeTruthy();
 });

 it('choisit le régime de congé annuel et refuse un régime qui priverait un congé posé',()=>{
  const data=emptyData();data.startDate='2025-01-01';
  localStorage.setItem(STORAGE_KEY,JSON.stringify(data));
  render(<App/>);
  fireEvent.click(screen.getByRole('button',{name:'Paramètres'}));
  const select=screen.getByLabelText('Régime de congé annuel') as HTMLSelectElement;
  expect(select.value).toBe('2.5');
  fireEvent.change(select,{target:{value:'1'}});
  expect(JSON.parse(localStorage.getItem(STORAGE_KEY)!).annualRate).toBe(1);
  const used=emptyData();used.startDate='2025-01-01';used.leaves=[buildLeave(used,'2026-12-01',20,0,20,'2026-11-30')];
  cleanup();localStorage.setItem(STORAGE_KEY,JSON.stringify(used));render(<App/>);
  fireEvent.click(screen.getByRole('button',{name:'Paramètres'}));
  fireEvent.change(screen.getByLabelText('Régime de congé annuel'),{target:{value:'1'}});
  expect(screen.getAllByText(/réduirait un solde annuel déjà utilisé/).length).toBeGreaterThan(0);
  expect(JSON.parse(localStorage.getItem(STORAGE_KEY)!).annualRate).toBeUndefined();
 });

 it('ne remplace pas une modification provenant d’une autre fenêtre',()=>{
  const data=emptyData();localStorage.setItem(STORAGE_KEY,JSON.stringify(data));render(<App/>);
  fireEvent.click(screen.getByRole('button',{name:'Paramètres'}));
  fireEvent.click(screen.getByRole('button',{name:'Modifier la date'}));
  fireEvent.change(screen.getByLabelText('Date de début d’activité'),{target:{value:'2024-01-01'}});
  const other=emptyData();other.startDate='2025-01-01';localStorage.setItem(STORAGE_KEY,JSON.stringify(other));
  fireEvent.click(screen.getByRole('button',{name:'Enregistrer'}));
  expect(screen.getAllByText(/Les données ont changé dans une autre fenêtre/).length).toBeGreaterThan(0);
  expect(JSON.parse(localStorage.getItem(STORAGE_KEY)!).startDate).toBe('2025-01-01');
  expect((screen.getByLabelText('Date de début d’activité') as HTMLInputElement).value).toBe('2024-01-01');
 });

 it('corrige et supprime un solde initial non lié',()=>{
  const data=emptyData();data.openings=[{id:'a',date:'2024-01-01',days:3,note:'Ancien'}];localStorage.setItem(STORAGE_KEY,JSON.stringify(data));
  vi.spyOn(window,'confirm').mockReturnValue(true);render(<App/>);
  fireEvent.click(screen.getByRole('button',{name:'Historique'}));fireEvent.click(screen.getByRole('button',{name:/Modifier le solde initial du/}));
  fireEvent.change(screen.getByLabelText('Nombre de jours'),{target:{value:'4'}});fireEvent.click(screen.getByRole('button',{name:'Enregistrer le solde'}));
  expect(JSON.parse(localStorage.getItem(STORAGE_KEY)!).openings[0].days).toBe(4);
  fireEvent.click(screen.getByRole('button',{name:/Supprimer le solde initial du/}));
  expect(JSON.parse(localStorage.getItem(STORAGE_KEY)!).openings).toEqual([]);
 });
 it('refuse de modifier ou supprimer un solde initial lié à un congé',()=>{
  const data=emptyData();data.openings=[{id:'a',date:'2024-01-01',days:3,note:'Ancien'}];
  data.leaves=[buildLeave(data,'2026-12-01',1,1,0,'2026-11-30')];localStorage.setItem(STORAGE_KEY,JSON.stringify(data));
  render(<App/>);fireEvent.click(screen.getByRole('button',{name:'Historique'}));
  fireEvent.click(screen.getByRole('button',{name:/Modifier le solde initial du/}));expect(screen.getByText(/Ce solde est lié à un congé/)).toBeTruthy();
  fireEvent.click(screen.getByRole('button',{name:/Supprimer le solde initial du/}));expect(JSON.parse(localStorage.getItem(STORAGE_KEY)!).openings).toHaveLength(1);
 });
 it('désactive un mois de shifts non utilisé après confirmation',()=>{
  const data=emptyData();data.shifts=[{month:'2026-02',count:5}];localStorage.setItem(STORAGE_KEY,JSON.stringify(data));
  vi.spyOn(window,'confirm').mockReturnValue(true);render(<App/>);fireEvent.click(screen.getByRole('button',{name:'Historique'}));
  fireEvent.click(screen.getByRole('button',{name:/Désactiver les shifts de février 2026/}));
  expect(JSON.parse(localStorage.getItem(STORAGE_KEY)!).shifts).toEqual([]);
 });
 it('actualise le solde expiré lorsque la date change sans rechargement',()=>{
  vi.setSystemTime(new Date('2026-12-31T22:59:30Z'));
  const data=emptyData();data.annual=[{year:2025,days:10,extended:false}];localStorage.setItem(STORAGE_KEY,JSON.stringify(data));
  const {container}=render(<App/>);expect(container.querySelector('.annual-card .big-number')?.textContent).toContain('10');
  act(()=>{vi.advanceTimersByTime(60000);});expect(container.querySelector('.annual-card .big-number')?.textContent).toContain('0');
 });

});
