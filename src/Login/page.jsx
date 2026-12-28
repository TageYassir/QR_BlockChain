import React, { useState } from 'react';
import { loginWithWallet } from '../auth';

export default function LoginPage({ onNavigate, onLogin, nextPage = 'welcome' }) {
  const [address, setAddress] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  async function connect(event) {
    event.preventDefault();
    setError('');
    setLoading(true);

    try {
      const verifiedAddress = await loginWithWallet();
      setAddress(verifiedAddress);
      onLogin(verifiedAddress);
      onNavigate(nextPage);
    } catch (err) {
      setError(err.message || 'Wallet login failed');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="mx-auto mt-10 w-full max-w-md rounded-2xl bg-white p-8 shadow-lg">
      <h2 className="mb-6 text-center text-2xl font-bold">Sign in with wallet</h2>

      {error && <p className="mb-4 text-sm text-red-600">{error}</p>}

      <form onSubmit={connect} className="space-y-4">
        <input
          value={address}
          readOnly
          placeholder="Wallet not verified"
          className="w-full rounded border px-4 py-2"
        />
        <button
          type="submit"
          disabled={loading}
          className="w-full rounded bg-indigo-600 px-4 py-3 font-semibold text-white disabled:opacity-50"
        >
          {loading ? 'Sign the login message in MetaMask' : 'Connect and verify'}
        </button>
      </form>
    </div>
  );
}