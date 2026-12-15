import { describe, it, expect } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import QrScanner from '../QrScanner';

describe('QrScanner', () => {
  it('shows the tap-the-map fallback when the camera is not available', async () => {
    render(<QrScanner onResult={() => {}} onClose={() => {}} getUserMedia={() => Promise.reject(new Error('NotAllowedError'))} />);
    await waitFor(() => expect(screen.getByTestId('qr-error')).toHaveTextContent('אפשר לבחור את השולחן במפה'));
  });
  it('asks only for the rear camera video, no audio', async () => {
    let asked = null;
    render(<QrScanner onResult={() => {}} onClose={() => {}} getUserMedia={(c) => { asked = c; return Promise.reject(new Error('x')); }} />);
    await waitFor(() => expect(asked).toEqual({ video: { facingMode: 'environment' }, audio: false }));
  });
});
