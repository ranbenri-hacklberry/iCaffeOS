import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import TranslationFields from './TranslationFields';

describe('TranslationFields', () => {
  it('uses ltr for English and rtl for Arabic, and reports changes', () => {
    const onEn = vi.fn();
    const onAr = vi.fn();
    render(<TranslationFields english="Smash" arabic="" onEnglish={onEn} onArabic={onAr} idPrefix="item-name" />);
    const en = screen.getByTestId('item-name-en');
    const ar = screen.getByTestId('item-name-ar');
    expect(en).toHaveAttribute('dir', 'ltr');
    expect(en).toHaveAttribute('lang', 'en');
    expect(ar).toHaveAttribute('dir', 'rtl');
    expect(ar).toHaveAttribute('lang', 'ar');
    expect(en).toHaveValue('Smash');
    fireEvent.change(ar, { target: { value: 'سماش' } });
    expect(onAr).toHaveBeenCalledWith('سماش');
  });
});
