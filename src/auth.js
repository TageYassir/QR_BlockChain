import { ethers } from 'ethers';

const API_BASE =
  import.meta.env.VITE_API_BASE || 'http://127.0.0.1:4000';

export async function loginWithWallet() {
  if (!window.ethereum) {
    throw new Error('MetaMask is not detected');
  }

  const accounts = await window.ethereum.request({
    method: 'eth_requestAccounts',
  });

  const address = accounts?.[0];
  if (!address) {
    throw new Error('No wallet account selected');
  }

  const challengeResponse = await fetch(`${API_BASE}/api/auth/challenge`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ address }),
  });

  const challenge = await challengeResponse.json();
  if (!challengeResponse.ok) {
    throw new Error(challenge.error || 'Could not create login challenge');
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

export function getToken() {
  return localStorage.getItem('chainclaim_token') || '';
}

export function clearLogin() {
  localStorage.removeItem('chainclaim_token');
  localStorage.removeItem('chainclaim_address');
}

export async function privateFetch(path, options = {}) {
  const token = getToken();
  if (!token) throw new Error('Login required');

  const headers = new Headers(options.headers || {});
  headers.set('Authorization', `Bearer ${token}`);

  const response = await fetch(`${API_BASE}${path}`, {
    ...options,
    headers,
  });

  if (response.status === 401) {
    clearLogin();
  }

  return response;
}