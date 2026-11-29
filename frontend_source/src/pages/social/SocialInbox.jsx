import React from 'react';
import InboxPage from './inbox/InboxPage';

export default function SocialInbox({ onOpenMediaGenerator = null } = {}) {
  return <InboxPage onOpenMediaGenerator={onOpenMediaGenerator} />;
}
EOF'