import { useLayoutEffect, useRef } from 'react';
import { useLocation } from 'react-router-dom';
import { HOME_METADATA, staticMetadata } from '../utils/pageMetadata.mjs';
import { setPageMetadata } from './PageMetadata';

export default function RouteMetadataCleanup() {
  const { pathname } = useLocation();
  const previousPath = useRef(pathname);
  useLayoutEffect(() => {
    if (previousPath.current === pathname) {
      const metadata = staticMetadata(pathname);
      if (metadata) setPageMetadata(metadata);
      if (!document.querySelector('meta[property="og:url"]')
        && !/^\/[^/]+\/match\/[^/]+\/(?:live|report)\/?$/.test(pathname)) {
        const og = document.createElement('meta');
        og.setAttribute('property', 'og:url');
        og.content = `https://thereplay.app${pathname.replace(/\/+$/, '') || '/'}`;
        document.head.appendChild(og);
      }
      return;
    }
    previousPath.current = pathname;
    setPageMetadata(staticMetadata(pathname) || { ...HOME_METADATA, keywords: [] });
    if (!/^\/[^/]+\/match\/[^/]+\/(?:live|report)\/?$/.test(pathname)) {
      document.querySelectorAll('meta[property="og:url"]').forEach(node => node.remove());
      const og = document.createElement('meta');
      og.setAttribute('property', 'og:url');
      og.content = `https://thereplay.app${pathname.replace(/\/+$/, '') || '/'}`;
      document.head.appendChild(og);
    }
    document.querySelectorAll(
      'link[data-live-match-canonical], meta[data-live-match-og], '
      + 'link[data-report-match-canonical], meta[data-report-match-og], '
      + 'link[data-news-canonical], script[data-server-live-match]'
    ).forEach(node => node.remove());
  }, [pathname]);
  return null;
}
