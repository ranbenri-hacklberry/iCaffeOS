import fs from 'node:fs';
import path from 'node:path';
import React from 'react';
import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import Composer from './Composer';

describe('Publish Composer', () => {
  it('requires TikTok consent + video, renders previews per network, and opens approval dialog before submit', async () => {
    const onSubmitApprovedPublish = vi.fn(async () => true);

    render(
      <Composer
        businessName="קפה שקד"
        initialMedia={[{ id: 'v1', kind: 'video', url: '/v.mp4' }]}
        onSubmitApprovedPublish={onSubmitApprovedPublish}
      />,
    );

    // Select TikTok target
    fireEvent.click(screen.getByTestId('target-toggle-tiktok'));
    expect(screen.getByTestId('tiktok-options')).toBeInTheDocument();
    expect(screen.getByTestId('network-preview-facebook')).toBeInTheDocument();
    fireEvent.click(screen.getByTestId('target-toggle-instagram'));
    expect(screen.getByTestId('network-preview-instagram')).toBeInTheDocument();
    expect(screen.getByTestId('network-preview-tiktok')).toBeInTheDocument();

    // Missing TikTok consent keeps review button disabled
    fireEvent.change(screen.getByTestId('publish-body-input'), { target: { value: 'קרואסון פיסטוק חדש!' } });
    expect(screen.getByTestId('publish-review-btn')).toBeDisabled();

    // Check TikTok acknowledgements -> review button enables
    fireEvent.click(screen.getByTestId('tiktok-creator-ack'));
    fireEvent.click(screen.getByTestId('tiktok-consent-check'));
    expect(screen.getByTestId('publish-review-btn')).not.toBeDisabled();

    // Open approval dialog -> still has not called submit
    fireEvent.click(screen.getByTestId('publish-review-btn'));
    expect(onSubmitApprovedPublish).not.toHaveBeenCalled();
    expect(screen.getByTestId('publish-approval-dialog')).toBeInTheDocument();

    // Confirm manager approval
    fireEvent.click(screen.getByTestId('publish-approve-confirm-btn'));
    await waitFor(() => expect(onSubmitApprovedPublish).toHaveBeenCalledTimes(1));
  });

  it('src/pages/social/index.jsx uses light iCaffeOS tokens (no dark bg-slate-900 active tabs)', () => {
    const src = fs.readFileSync(path.resolve(process.cwd(), 'src/pages/social/index.jsx'), 'utf8');
    expect(src).not.toContain('bg-slate-900 text-white');
    expect(src).not.toContain('from-pink-500 to-orange-400');
  });

  it('defaults to facebook only so text-only posts enable review immediately, while instagram remains opt-in', () => {
    render(<Composer businessName="קפה שקד" onSubmitApprovedPublish={vi.fn()} />);
    expect(screen.getByTestId('network-preview-facebook')).toBeInTheDocument();
    expect(screen.queryByTestId('network-preview-instagram')).not.toBeInTheDocument();

    fireEvent.change(screen.getByTestId('publish-body-input'), { target: { value: 'בוקר טוב עם אספרסו!' } });
    expect(screen.getByTestId('publish-review-btn')).not.toBeDisabled();

    // Opting into Instagram without media disables publish until media is attached
    fireEvent.click(screen.getByTestId('target-toggle-instagram'));
    expect(screen.getByTestId('network-preview-instagram')).toBeInTheDocument();
    expect(screen.getByTestId('publish-review-btn')).toBeDisabled();
  });
});
