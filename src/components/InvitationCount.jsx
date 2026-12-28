import React, { useEffect, useState } from 'react';
import { privateFetch } from '../auth';

async function readApiJson(response) {
  const contentType = response.headers.get('content-type') || '';

  if (!contentType.includes('application/json')) {
    throw new Error(
      `Backend returned a non-JSON response (HTTP ${response.status}). Check that the route exists and restart the backend.`
    );
  }

  return response.json();
}

export default function InvitationCount({ onNavigate, className = '' }) {
  const [count, setCount] = useState(0);

  async function refresh() {
    try {
      const response = await privateFetch('/api/invitations/count');
      const body = await readApiJson(response);
      if (response.ok && body.ok) setCount(body.count || 0);
    } catch (error) {
      console.error('Invitation count refresh failed:', error);
    }
  }

  useEffect(() => {
    refresh();
    const timer = setInterval(refresh, 30000);
    window.addEventListener('invitations-updated', refresh);
    return () => {
      clearInterval(timer);
      window.removeEventListener('invitations-updated', refresh);
    };
  }, []);

  return (
    <button
      type="button"
      onClick={() => onNavigate('invitations')}
      className={className}
    >
      Invitations {count > 0 && <span>({count})</span>}
    </button>
  );
}
