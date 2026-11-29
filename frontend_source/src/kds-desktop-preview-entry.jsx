import React from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Route, Routes } from 'react-router-dom';
import './styles/tailwind.css';
import './styles/index.css';
import './styles/i18n-ltr.css';
import KdsDesktopPreview from './pages/kds/KdsDesktopPreview';
import { applyDocumentLang } from './lib/i18n/tr';

applyDocumentLang();

createRoot(document.getElementById('root')).render(
  <BrowserRouter>
    <Routes>
      <Route path="/" element={<KdsDesktopPreview />} />
      <Route path="*" element={<KdsDesktopPreview />} />
    </Routes>
  </BrowserRouter>,
);
