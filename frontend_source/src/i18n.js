import i18n from "i18next";
import { initReactI18next } from "react-i18next";
import translationEN from "./locales/en.json";
import translationHE from "./locales/he.json";
import translationAR from "./locales/ar.json";

const getTranslation = (imported) => {
  if (imported && typeof imported === 'object' && 'default' in imported) {
    return imported.default;
  }
  return imported;
};

const resources = {
  en: {
    translation: getTranslation(translationEN),
  },
  he: {
    translation: getTranslation(translationHE),
  },
  ar: {
    translation: getTranslation(translationAR),
  },
};

const savedLanguage = typeof window !== 'undefined' ? localStorage.getItem('i18nextLng') : null;
let defaultLanguage = 'he';
if (savedLanguage) {
  const code = savedLanguage.split('-')[0].toLowerCase();
  if (['he', 'en', 'ar'].includes(code)) {
    defaultLanguage = code;
  }
}

i18n
  .use(initReactI18next)
  .init({
    resources,
    lng: defaultLanguage, 
    fallbackLng: "he",
    interpolation: {
      escapeValue: false, 
    },
  });

export default i18n;