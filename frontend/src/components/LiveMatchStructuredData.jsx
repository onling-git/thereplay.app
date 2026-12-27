import { useEffect } from 'react';
import MatchPageMetadata from './MatchPageMetadata';

export default function LiveMatchStructuredData({ graph, matchUrl, matchId, clear = false }) {
  useEffect(() => {
    const existing = document.getElementById('live-match-structured-data');
    const existingCanonical = document.querySelector('link[data-live-match-canonical]');
    const existingOg = document.querySelector('meta[data-live-match-og]');
    if (!graph && !clear && existing?.getAttribute('data-match-id') === String(matchId)) {
      return () => {
        existing.remove();
        existingCanonical?.remove();
        existingOg?.remove();
      };
    }
    if (existing) existing.remove();
    existingCanonical?.remove();
    existingOg?.remove();
    if (!graph || !matchUrl) return;

    const script = document.createElement('script');
    script.id = 'live-match-structured-data';
    script.type = 'application/ld+json';
    script.setAttribute('data-match-id', String(matchId));
    script.textContent = JSON.stringify(graph).replace(/</g, '\\u003c');
    document.head.appendChild(script);

    return () => {
      script.remove();
    };
  }, [graph, matchUrl, matchId, clear]);

  return <MatchPageMetadata url={matchUrl} />;
}
