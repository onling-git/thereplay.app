import { useEffect } from 'react';

export function setPageMetadata(metadata) {
  if (!metadata) return;
  document.title = metadata.title;
  for (const [attribute, name, value] of [
    ['name', 'description', metadata.description],
    ['property', 'og:title', metadata.title],
    ['property', 'og:description', metadata.description],
    ['name', 'twitter:title', metadata.title],
    ['name', 'twitter:description', metadata.description],
  ]) {
    const nodes = document.head.querySelectorAll(`meta[${attribute}="${name}"]`);
    const node = nodes[0] || document.createElement('meta');
    node.setAttribute(attribute, name);
    node.content = value;
    if (!node.isConnected) document.head.appendChild(node);
    nodes.forEach((duplicate, index) => { if (index) duplicate.remove(); });
  }
  const keywordTags = document.head.querySelectorAll('meta[name="keywords"]');
  keywordTags.forEach(node => node.remove());
  if (metadata.keywords?.length) {
    const node = document.createElement('meta');
    node.name = 'keywords';
    node.content = metadata.keywords.join(', ');
    document.head.appendChild(node);
  }
}

export default function PageMetadata({ metadata }) {
  const title = metadata?.title;
  const description = metadata?.description;
  const keywords = JSON.stringify(metadata?.keywords || []);
  useEffect(() => {
    if (title && description) setPageMetadata({ title, description, keywords: JSON.parse(keywords) });
  }, [title, description, keywords]);
  return null;
}
