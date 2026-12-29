import { ethers } from 'ethers';

const API_BASE =
  import.meta.env.VITE_API_BASE || 'http://127.0.0.1:4000';

export function getToken() {
  return localStorage.getItem('chainclaim_token') || '';
}

export function clearLogin() {
  localStorage.removeItem('chainclaim_token');
  localStorage.removeItem('chainclaim_address');
}

export async function loginWithWallet() {
  if (!window.ethereum) {
    throw new Error('MetaMask is not detected');
  }

  const [address] = await window.ethereum.request({
    method: 'eth_requestAccounts',
  });

  if (!address) throw new Error('No wallet account selected');

  const challengeResponse = await fetch(`${API_BASE}/api/auth/challenge`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ address }),
  });
  const challenge = await challengeResponse.json();

  if (!challengeResponse.ok) {
    throw new Error(challenge.error || 'Could not start wallet login');
  }

  const provider = new ethers.BrowserProvider(window.ethereum);
  const signer = await provider.getSigner();
  const signature = await signer.signMessage(challenge.nonce);

  const verifyResponse = await fetch(`${API_BASE}/api/auth/verify`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      address,
      nonce: challenge.nonce,
      signature,
    }),
  });
  const result = await verifyResponse.json();

  if (!verifyResponse.ok) {
    throw new Error(result.error || 'Wallet verification failed');
  }

  localStorage.setItem('chainclaim_token', result.token);
  localStorage.setItem('chainclaim_address', result.address);

  return result.address;
}

export async function privateFetch(path, options = {}) {
  const token = getToken();
  if (!token) throw new Error('Login required');

  const headers = new Headers(options.headers || {});
  headers.set('Authorization', `Bearer ${token}`);
  if (
    typeof options.body === 'string' &&
    !headers.has('Content-Type')
  ) {
    headers.set('Content-Type', 'application/json');
  }

  const response = await fetch(`${API_BASE}${path}`, {
    ...options,
    headers,
  });

  if (response.status === 401) {
    clearLogin();
    window.dispatchEvent(new Event('chainclaim-session-expired'));
  }
  return response;
}

export async function auditOnce(action, claimId, evidenceId = '') {
  const key = `chainclaim-audit:${action}:${claimId}:${evidenceId}`;

  if (sessionStorage.getItem(key)) return;

  const eventKey = crypto.randomUUID();
  sessionStorage.setItem(key, eventKey);

  try {
    const response = await privateFetch('/api/audit/events', {
      method: 'POST',
      body: JSON.stringify({
        action,
        claimId,
        evidenceId: evidenceId || undefined,
        eventKey,
      }),
    });

    if (!response.ok) {
      const body = await response.json().catch(() => ({}));
      throw new Error(body.error || 'Could not record audit event');
    }
  } catch (error) {
    sessionStorage.removeItem(key);
    throw error;
  }
}

export function privateUpload(path, formData, requestId, onProgress) {
  const token = getToken();
  if (!token) return Promise.reject(new Error('Login required'));

  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    const apiBase = import.meta.env.VITE_API_BASE || 'http://127.0.0.1:4000';

    xhr.open('POST', `${apiBase}${path}`);
    xhr.setRequestHeader('Authorization', `Bearer ${token}`);
    xhr.setRequestHeader('Idempotency-Key', requestId);

    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable) {
        onProgress?.(Math.round((event.loaded / event.total) * 100));
      }
    };

    xhr.onload = () => {
      let body;
      try {
        body = JSON.parse(xhr.responseText || '{}');
      } catch {
        body = {};
      }

      if (xhr.status === 401) clearLogin();

      resolve({
        ok: xhr.status >= 200 && xhr.status < 300,
        status: xhr.status,
        body,
      });
    };

    xhr.onerror = () => reject(new Error('Network error. Retry the same upload.'));
    xhr.ontimeout = () => reject(new Error('Upload timed out. Retry the same upload.'));
    xhr.timeout = 120000;
    xhr.send(formData);
  });
}