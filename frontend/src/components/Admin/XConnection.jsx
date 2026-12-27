import React, { useEffect, useState } from 'react';
import { authorizeXConnection, getXConnectionStatus } from '../../api/adminApi';

export default function XConnection() {
  const [status, setStatus] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let active = true;
    getXConnectionStatus().then(result => {
      if (active) setStatus(result);
    }).catch(() => {
      if (active) setError('Could not load X connection status.');
    });
    return () => { active = false; };
  }, []);

  async function connect() {
    setBusy(true);
    setError('');
    try {
      const { url } = await authorizeXConnection();
      const target = new URL(url);
      if (target.origin !== 'https://x.com' || target.pathname !== '/i/oauth2/authorize') {
        throw new Error('Invalid authorization URL');
      }
      window.location.assign(target.href);
    } catch (err) {
      setError('Could not start X authorization. Check the server configuration.');
      setBusy(false);
    }
  }

  return (
    <section>
      <h2>X publishing connection</h2>
      <p>Connecting an account does not enable automatic posting.</p>
      {status && <p>{status.connected ? `Connected: @${status.username}` : 'No account connected.'}</p>}
      {status?.needs_reconnection && <p role="alert">Token refresh needs attention. Reconnect this account.</p>}
      {error && <p role="alert">{error}</p>}
      <button type="button" disabled={busy || !status} onClick={connect}>
        {busy ? 'Connecting...' : status?.connected ? 'Reconnect X account' : 'Connect X account'}
      </button>
    </section>
  );
}
