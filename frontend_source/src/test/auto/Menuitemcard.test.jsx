
import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import { describe, it, expect, vi } from 'vitest';
import { MemoryRouter } from 'react-router-dom';
import Component from '@/pages/menu-ordering-interface/components/MenuItemCard';

// @vitest-environment jsdom

const localStorageMock = (function() {
  let store = {};
  return {
    getItem: function(key) { return store[key] || null; },
    setItem: function(key, value) { store[key] = value.toString(); },
    removeItem: function(key) { delete store[key]; },
    clear: function() { store = {}; }
  };
})();

Object.defineProperty(window, 'localStorage', { value: localStorageMock });

vi.mock('@/context/ThemeContext', () => ({
    useTheme: () => ({ isDarkMode: false, toggleTheme: vi.fn() })
}));

vi.mock('@/hooks/useCachedImage', () => ({
    useCachedImage: () => ({ displayUrl: '/api/placeholder/400/300' })
}));

// Mock Hooks
vi.mock('@/context/AuthContext', () => ({
    useAuth: () => ({
        currentUser: { id: 1, name: 'Test User', access_level: 'Manager', is_admin: true, business_id: 'test-business' },
        deviceMode: 'manager',
        isLoading: false
    })
}));

vi.mock('@/context/MusicContext', () => ({
    useMusic: () => ({
        currentSong: null,
        isPlaying: false,
        playSong: vi.fn(),
        togglePlay: vi.fn(),
        handleNext: vi.fn(),
        handlePrevious: vi.fn()
    }),
    MusicProvider: ({ children }) => <div>{children}</div>
}));

vi.mock('@/hooks/useAlbums', () => ({
    useAlbums: () => ({
        albums: [],
        artists: [],
        playlists: [],
        isLoading: false,
        fetchAlbumSongs: vi.fn(),
        fetchPlaylistSongs: vi.fn()
    })
}));

vi.mock('@/context/ConnectionContext', () => ({
    useConnection: () => ({
        isConnected: true,
        isReconnecting: false
    }),
    ConnectionProvider: ({ children }) => <div>{children}</div>
}));

vi.mock('@/lib/supabase', () => ({
    supabase: {
        from: () => ({
            select: () => ({ eq: () => ({ single: () => ({ data: {}, error: null }) }) }),
            upsert: () => ({ error: null })
        }),
        auth: {
            getSession: () => ({ data: { session: null } }),
            onAuthStateChange: () => ({ data: { subscription: { unsubscribe: vi.fn() } } })
        }
    }
}));

vi.mock('@/lib/spotifyService', () => ({
    default: {
        isSpotifyLoggedIn: () => false,
        loginWithSpotify: vi.fn(),
        logout: vi.fn(),
        getAlbumTracks: () => ({ items: [] })
    }
}));

// Mock other common imports that might crash
vi.mock('lucide-react', () => {
    return new Proxy({}, {
        get: (target, prop) => {
            // Return a simple component for any accessed icon
            return (props) => <span data-testid={`icon-${String(prop)}`} {...props}>Icon:{String(prop)}</span>;
        }
    });
});

describe('Menuitemcard Auto-Generated Tests', () => {
    it('renders without crashing', () => {
        render(
            <MemoryRouter>
                <Component />
            </MemoryRouter>
        );
        // Verify basic render
        expect(document.body).toBeTruthy();
    });

    it('contains interactive elements', () => {
        const { container } = render(
            <MemoryRouter>
                <Component />
            </MemoryRouter>
        );
        
        // Find all buttons
        const buttons = container.querySelectorAll('button');
        if (buttons.length > 0) {
            console.log(`Found ${buttons.length} buttons in Menuitemcard:`);
            buttons.forEach((btn, i) => {
                expect(btn).toBeInTheDocument();
                console.log(`  Button ${i+1}: "${btn.textContent}" (Class: ${btn.className})`);
            });
        }
    });

    it('wraps long dish names on two lines instead of a single-line truncate', () => {
        const names = {
            he: 'שוקו פרלינים בלגי עם קצפת וניל ביתית ועוגיות',
            en: 'Belgian Praline Hot Chocolate with House Vanilla Whipped Cream',
            ar: 'شوكولاتة ساخنة بالبرالين البلجيكي مع كريمة الفانيليا المنزلية'
        };

        for (const [lang, name] of Object.entries(names)) {
            const { container, unmount } = render(
                <MemoryRouter>
                    <Component item={{ name, price: '₪22', image: '/api/placeholder/400/300' }} />
                </MemoryRouter>
            );
            const heading = container.querySelector('h3');
            expect(heading, `${lang} heading`).toBeTruthy();
            expect(heading.textContent).toBe(name);
            expect(heading.className).toContain('dish-name');
            expect(heading.className).not.toContain('truncate');
            expect(heading.className).not.toMatch(/text-xl/);
            unmount();
        }
    });
});
