import React, { useEffect } from 'react';
import { useSearchParams } from 'react-router-dom';
import SocialPublishing from './index';
import { useAuth } from '@/context/AuthContext';
import { LOCAL_ICAFFE_BUSINESS_ID, PREVIEW_OWNER } from '@/pages/login/HomeDesktopPreview';

function isRealSession(user) {
  if (!user?.id) return false;
  if (user.id === PREVIEW_OWNER.id) return false;
  return true;
}

/** Unguarded layout preview of /social (publish + messages inbox) for screenshots. */
export default function SocialPreview() {
  const { login, currentUser } = useAuth();
  const [params, setParams] = useSearchParams();

  useEffect(() => {
    if (isRealSession(currentUser)) return;
    if (currentUser?.id === PREVIEW_OWNER.id && currentUser?.business_id === LOCAL_ICAFFE_BUSINESS_ID) return;
    login(PREVIEW_OWNER);
  }, [currentUser, login]);

  useEffect(() => {
    if (!params.get('tab')) {
      const next = new URLSearchParams(params);
      next.set('tab', 'messages');
      setParams(next, { replace: true });
    }
  }, [params, setParams]);

  if (!currentUser) {
    return <div data-testid="social-preview-loading" className="min-h-screen bg-[#F8FAFC]" />;
  }

  return <SocialPublishing />;
}
