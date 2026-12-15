// @vitest-environment jsdom
import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import { describe, it, expect, beforeEach } from 'vitest';
import { MemoryRouter } from 'react-router-dom';
import { installStorages } from './fixtures';
installStorages();
import DeviceSimulator, { resolveSim, shouldSimulate, SIM_PRESETS } from '../DeviceSimulator';

const setViewport = (w, h) => { window.innerWidth = w; window.innerHeight = h; };
const mount = (search = '') => render(<MemoryRouter initialEntries={[`/waiter${search}`]}><DeviceSimulator><div data-testid="app">app</div></DeviceSimulator></MemoryRouter>);

beforeEach(() => { localStorage.clear(); setViewport(834, 1194); });

describe('sim presets & rules', () => {
  it('has the two requested presets with the stated CSS sizes', () => {
    expect(SIM_PRESETS['agm-p3']).toMatchObject({ w: 534, h: 893, dpr: 1.5 });
    expect(SIM_PRESETS['ipad-mini']).toMatchObject({ w: 744, h: 1133 });
  });
  it('defaults to agm-p3, URL beats the remembered choice', () => {
    expect(resolveSim('', {}).preset).toBe('agm-p3');
    expect(resolveSim('?sim=ipad-mini&rot=1', { preset: 'off' })).toEqual({ preset: 'ipad-mini', landscape: true });
    expect(resolveSim('', { preset: 'ipad-mini', landscape: true })).toEqual({ preset: 'ipad-mini', landscape: true });
    expect(resolveSim('?sim=bogus', {}).preset).toBe('agm-p3');
  });
  it('simulates only on bigger screens, never embedded or on the real target size', () => {
    expect(shouldSimulate({ preset: 'agm-p3', viewportW: 834 })).toBe(true);
    expect(shouldSimulate({ preset: 'agm-p3', viewportW: 534 })).toBe(false);
    expect(shouldSimulate({ preset: 'agm-p3', viewportW: 893 })).toBe(false);
    expect(shouldSimulate({ preset: 'agm-p3', viewportW: 390 })).toBe(false);
    expect(shouldSimulate({ preset: 'off', viewportW: 1200 })).toBe(false);
    expect(shouldSimulate({ preset: 'agm-p3', viewportW: 1200, embedded: true })).toBe(false);
  });
});

describe('DeviceSimulator', () => {
  it('on an 11" iPad viewport renders an iframe at the exact target CSS size, scaled to fit', () => {
    mount();
    const f = screen.getByTestId('sim-frame');
    expect(f).toHaveAttribute('width', '534'); expect(f).toHaveAttribute('height', '893');
    expect(f.getAttribute('src')).toBe('/waiter?simframe=1');
    expect(screen.queryByTestId('app')).toBeNull();
    expect(screen.getByTestId('sim-info')).toHaveTextContent('534×893');
  });
  it('switches preset, rotates, turns off, and remembers', () => {
    const { unmount } = mount();
    fireEvent.click(screen.getByTestId('sim-ipad-mini'));
    expect(screen.getByTestId('sim-frame')).toHaveAttribute('width', '744');
    fireEvent.click(screen.getByTestId('sim-rotate'));
    expect(screen.getByTestId('sim-frame')).toHaveAttribute('width', '1133');
    expect(screen.getByTestId('sim-frame')).toHaveAttribute('height', '744');
    unmount();
    mount();
    expect(screen.getByTestId('sim-root')).toHaveAttribute('data-preset', 'ipad-mini');
    fireEvent.click(screen.getByTestId('sim-off'));
    expect(screen.getByTestId('app')).toBeInTheDocument();
    expect(screen.queryByTestId('sim-frame')).toBeNull();
    expect(screen.getByTestId('sim-on')).toBeInTheDocument();
  });
  it('?sim=off shows the app directly; a phone-size screen is never wrapped', () => {
    mount('?sim=off');
    expect(screen.getByTestId('app')).toBeInTheDocument();
  });
  it('small screens render the app as is', () => {
    setViewport(430, 932);
    mount();
    expect(screen.getByTestId('app')).toBeInTheDocument();
  });
  it('inside the simulator frame (?simframe=1) the app renders directly', () => {
    mount('?simframe=1');
    expect(screen.getByTestId('app')).toBeInTheDocument();
  });
});
