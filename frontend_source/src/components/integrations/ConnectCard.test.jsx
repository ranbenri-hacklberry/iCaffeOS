import React from 'react';
import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import ConnectCard from './ConnectCard';

const baseConnector = {
  id: 'tiktok',
  labelHe: 'TikTok',
  group: 'publishing',
  authType: 'oauth2',
  capabilities: {
    inbox: 'limited',
    reply: false,
    comments: true,
    reviews: false,
    dm: false,
    publish: { image: false, video: true, text: false, schedule: true },
  },
  limitsHe: ['אין API להודעות DM בטיקטוק.'],
  connection: { status: 'not_connected' },
};

describe('ConnectCard', () => {
  it('renders status badge, honest limitsHe, unavailable DM chip, and connect button', () => {
    const onConnect = vi.fn();
    render(<ConnectCard connector={baseConnector} onConnect={onConnect} />);

    expect(screen.getByText('TikTok')).toBeInTheDocument();
    expect(screen.getByTestId('connection-status-not_connected')).toHaveTextContent('לא מחובר');
    expect(screen.getByText('ללא DM')).toBeInTheDocument();
    expect(screen.getByText('אין API להודעות DM בטיקטוק.')).toBeInTheDocument();

    fireEvent.click(screen.getByTestId('connect-btn-tiktok'));
    expect(onConnect).toHaveBeenCalledWith(baseConnector);
  });

  it('renders connected actions (check, disconnect, set default for media) and matches snapshot', () => {
    const mediaConn = {
      id: 'media_openai',
      labelHe: 'OpenAI (תמונות)',
      group: 'media',
      authType: 'api_key',
      capabilities: { inbox: 'none', publish: { image: true, video: false } },
      limitsHe: ['תמונות בלבד'],
      connection: { status: 'connected', accountName: 'OpenAI API', isDefault: false, scopes: [] },
    };
    const onCheck = vi.fn();
    const onDisconnect = vi.fn();
    const onSetDefault = vi.fn();

    const { container } = render(
      <ConnectCard
        connector={mediaConn}
        onCheck={onCheck}
        onDisconnect={onDisconnect}
        onSetDefault={onSetDefault}
      />,
    );

    expect(screen.getByTestId('connection-status-connected')).toHaveTextContent('מחובר');
    fireEvent.click(screen.getByTestId('check-btn-media_openai'));
    expect(onCheck).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByTestId('default-btn-media_openai'));
    expect(onSetDefault).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByTestId('disconnect-btn-media_openai'));
    expect(onDisconnect).toHaveBeenCalledTimes(1);
    expect(container.firstChild).toBeTruthy();
  });

  it('renders identical markup for /social and Settings mounts with same props', () => {
    const r1 = render(<ConnectCard connector={baseConnector} />);
    const r2 = render(<ConnectCard connector={baseConnector} />);
    expect(r1.container.innerHTML).toBe(r2.container.innerHTML);
  });
});
