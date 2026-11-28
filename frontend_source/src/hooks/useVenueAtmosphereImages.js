/**
 * Read-only atmosphere images for the home launcher:
 * menu item photos, then logo / settings cover. No writes.
 */
import { useState, useEffect } from 'react';
import { supabase } from '@/lib/supabase';

const SETTINGS_IMAGE_KEYS = [
    'cover_url', 'cover_image', 'banner_url', 'hero_image',
    'storefront_image', 'cover', 'banner', 'photo_url',
];

const isUsableImage = (url) => {
    if (!url || typeof url !== 'string') return false;
    const u = url.trim();
    if (u.length < 4) return false;
    if (/placeholder/i.test(u)) return false;
    return /^(https?:|\/|data:image)/i.test(u);
};

const pickSettingsImages = (settings) => {
    if (!settings || typeof settings !== 'object') return [];
    return SETTINGS_IMAGE_KEYS
        .map((k) => settings[k])
        .filter(isUsableImage);
};

export const useVenueAtmosphereImages = (businessId) => {
    const [images, setImages] = useState([]);

    useEffect(() => {
        let cancelled = false;
        const load = async () => {
            if (!businessId) {
                if (!cancelled) setImages([]);
                return;
            }
            const collected = [];
            try {
                const { data: biz, error: bizErr } = await supabase
                    .from('businesses')
                    .select('logo_url, settings')
                    .eq('id', businessId)
                    .single();
                if (!bizErr && biz) {
                    collected.push(...pickSettingsImages(biz.settings));
                    if (isUsableImage(biz.logo_url)) collected.push(biz.logo_url);
                }
            } catch {
                // Graceful fallback to gradients in the UI
            }
            try {
                const { data: items, error: itemsErr } = await supabase
                    .from('menu_items')
                    .select('image_url')
                    .eq('business_id', businessId)
                    .not('is_deleted', 'eq', true)
                    .not('image_url', 'is', null)
                    .limit(16);
                if (!itemsErr && Array.isArray(items)) {
                    for (const row of items) {
                        if (isUsableImage(row.image_url)) collected.push(row.image_url);
                    }
                }
            } catch {
                // ignore
            }
            const unique = [];
            const seen = new Set();
            for (const url of collected) {
                if (seen.has(url)) continue;
                seen.add(url);
                unique.push(url);
            }
            if (!cancelled) setImages(unique);
        };
        load();
        return () => { cancelled = true; };
    }, [businessId]);

    return images;
};

export default useVenueAtmosphereImages;
