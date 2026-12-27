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
}

export default function PageMetadata({ metadata }) {
  const title = metadata?.title;
  const description = metadata?.description;
  useEffect(() => {
    if (title && description) setPageMetadata({ title, description });
  }, [title, description]);
  return null;
}
