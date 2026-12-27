import { useEffect } from 'react';

export default function MatchPageMetadata({ url }) {
  useEffect(() => {
    if (!url) return;
    document.querySelectorAll('link[rel~="canonical"], meta[property="og:url"]').forEach(node => node.remove());
    const canonical = document.createElement('link');
    canonical.rel = 'canonical';
    canonical.href = url;
    canonical.setAttribute('data-match-canonical', '');
    const openGraph = document.createElement('meta');
    openGraph.setAttribute('property', 'og:url');
    openGraph.content = url;
    document.head.append(canonical, openGraph);
    return () => {
      canonical.remove();
      openGraph.remove();
    };
  }, [url]);
  return null;
}
