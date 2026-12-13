import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';

const findManagerByPin = vi.hoisted(() => vi.fn());

vi.mock('@/lib/employees/managerPin', () => ({
    findManagerByPin,
    resolveBusinessId: (currentUser) => currentUser?.business_id || null,
}));
vi.mock('@/context/AuthContext', () => ({
    useAuth: () => ({ currentUser: { id: 'u-1', business_id: 'biz-a' } }),
}));
vi.mock('@/context/ThemeContext', () => ({
    useTheme: () => ({ isDarkMode: false }),
}));
vi.mock('@/lib/supabase', () => ({
    supabase: { channel: vi.fn(), removeChannel: vi.fn(), from: vi.fn() },
}));

import ManagerAuthModal from './ManagerAuthModal';

const enterPinAndSubmit = () => {
    ['1', '2', '3', '4'].forEach((digit) => fireEvent.click(screen.getByRole('button', { name: digit })));
    fireEvent.click(screen.getByRole('button', { name: /אשר/ }));
};

describe('ManagerAuthModal PIN verification', () => {
    beforeEach(() => {
        findManagerByPin.mockReset();
    });

    it('grants access only for a manager PIN in the current business', async () => {
        findManagerByPin.mockResolvedValue({ id: 'manager-1' });
        const onSuccess = vi.fn();

        render(<ManagerAuthModal isOpen onSuccess={onSuccess} onCancel={vi.fn()} />);
        enterPinAndSubmit();

        await waitFor(() => expect(onSuccess).toHaveBeenCalledWith('manager-1'));
        expect(findManagerByPin).toHaveBeenCalledWith('1234', 'biz-a');
    });

    it('rejects a PIN that does not match a manager', async () => {
        findManagerByPin.mockResolvedValue(null);
        const onSuccess = vi.fn();

        render(<ManagerAuthModal isOpen onSuccess={onSuccess} onCancel={vi.fn()} />);
        enterPinAndSubmit();

        await screen.findByText('קוד שגוי, נסה שוב');
        expect(onSuccess).not.toHaveBeenCalled();
    });

    it('fails closed when verification errors (e.g. offline)', async () => {
        const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
        findManagerByPin.mockRejectedValue(new Error('Failed to fetch'));
        const onSuccess = vi.fn();

        render(<ManagerAuthModal isOpen onSuccess={onSuccess} onCancel={vi.fn()} />);
        enterPinAndSubmit();

        await screen.findByText('שגיאה באימות הקוד, נסה שוב');
        expect(onSuccess).not.toHaveBeenCalled();
        consoleError.mockRestore();
    });

    it('can be dismissed by callers that pass onClose', () => {
        const onClose = vi.fn();

        render(<ManagerAuthModal isOpen onSuccess={vi.fn()} onClose={onClose} />);
        fireEvent.click(screen.getByText('אימות מנהל', { selector: 'h2' }).parentElement.nextSibling);

        expect(onClose).toHaveBeenCalled();
    });
});
