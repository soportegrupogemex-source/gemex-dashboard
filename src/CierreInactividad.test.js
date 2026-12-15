import React from 'react';
import { render, act } from '@testing-library/react';

const mockSignOut = jest.fn();
jest.mock('./supabase', () => ({ supabase: { auth: { signOut: (...a) => mockSignOut(...a) } } }));

import CierreInactividad, { LIMITE_INACTIVIDAD_MS } from './CierreInactividad';

const HORA = LIMITE_INACTIVIDAD_MS;

beforeEach(() => {
  jest.useFakeTimers();
  jest.setSystemTime(new Date('2026-12-15T12:00:00Z'));
  localStorage.clear(); sessionStorage.clear(); mockSignOut.mockClear();
});
afterEach(() => { jest.useRealTimers(); });

test('inicio de sesión nuevo (sin registro): no cierra y empieza a contar', () => {
  render(<CierreInactividad />);
  expect(mockSignOut).not.toHaveBeenCalled();
  expect(Number(localStorage.getItem('gemex_ultima_actividad'))).toBe(Date.now());
});

test('59 minutos sin actividad: no cierra', () => {
  render(<CierreInactividad />);
  act(() => { jest.advanceTimersByTime(59 * 60 * 1000); });
  expect(mockSignOut).not.toHaveBeenCalled();
});

test('1 hora y medio minuto sin actividad: cierra y deja el aviso', () => {
  render(<CierreInactividad />);
  act(() => { jest.advanceTimersByTime(HORA + 31 * 1000); });
  expect(mockSignOut).toHaveBeenCalledTimes(1);
  expect(sessionStorage.getItem('gemex_cerrada_por_inactividad')).toBe('1');
  expect(localStorage.getItem('gemex_ultima_actividad')).toBeNull();
});

test('con actividad cada 30 min nunca cierra', () => {
  render(<CierreInactividad />);
  for (let i = 0; i < 6; i++) {
    act(() => { jest.advanceTimersByTime(30 * 60 * 1000); });
    act(() => { window.dispatchEvent(new Event('mousedown')); });
  }
  expect(mockSignOut).not.toHaveBeenCalled();
});

test('abrir con un registro de hace más de 1 hora (pestaña cerrada y vuelta a abrir): cierra', () => {
  localStorage.setItem('gemex_ultima_actividad', String(Date.now() - HORA - 5000));
  render(<CierreInactividad />);
  expect(mockSignOut).toHaveBeenCalledTimes(1);
});

test('abrir con un registro de hace 10 minutos: no cierra', () => {
  localStorage.setItem('gemex_ultima_actividad', String(Date.now() - 10 * 60 * 1000));
  render(<CierreInactividad />);
  expect(mockSignOut).not.toHaveBeenCalled();
});

test('actividad en otra pestaña (mismo localStorage) cuenta como actividad', () => {
  render(<CierreInactividad />);
  act(() => { jest.advanceTimersByTime(50 * 60 * 1000); });
  localStorage.setItem('gemex_ultima_actividad', String(Date.now())); // otra pestaña
  act(() => { jest.advanceTimersByTime(50 * 60 * 1000); });
  expect(mockSignOut).not.toHaveBeenCalled();
});

test('un clic después de más de 1 hora dormida no revive la sesión: cierra', () => {
  render(<CierreInactividad />);
  // la pestaña "durmió": el reloj avanza sin que corran los temporizadores
  jest.setSystemTime(new Date(Date.now() + HORA + 60 * 1000));
  act(() => { window.dispatchEvent(new Event('mousedown')); });
  expect(mockSignOut).toHaveBeenCalledTimes(1);
});
