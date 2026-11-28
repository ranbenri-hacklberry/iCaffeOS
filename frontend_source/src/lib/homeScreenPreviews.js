import posHe from '../assets/home-previews/pos-he.jpg';
import posEn from '../assets/home-previews/pos-en.jpg';
import posAr from '../assets/home-previews/pos-ar.jpg';
import kdsHe from '../assets/home-previews/kds-he.jpg';
import kdsEn from '../assets/home-previews/kds-en.jpg';
import kdsAr from '../assets/home-previews/kds-ar.jpg';
import musicHe from '../assets/home-previews/music-he.jpg';
import musicEn from '../assets/home-previews/music-en.jpg';
import musicAr from '../assets/home-previews/music-ar.jpg';
import cockpitHe from '../assets/home-previews/cockpit-he.jpg';
import cockpitEn from '../assets/home-previews/cockpit-en.jpg';
import cockpitAr from '../assets/home-previews/cockpit-ar.jpg';

const PREVIEWS = {
    pos: { he: posHe, en: posEn, ar: posAr },
    kds: { he: kdsHe, en: kdsEn, ar: kdsAr },
    music: { he: musicHe, en: musicEn, ar: musicAr },
    cockpit: { he: cockpitHe, en: cockpitEn, ar: cockpitAr },
};

export function getHomeScreenPreview(station, lang = 'he') {
    const pack = PREVIEWS[station];
    if (!pack) return null;
    const key = (lang || 'he').split('-')[0].toLowerCase();
    return pack[key] || pack.he;
}
