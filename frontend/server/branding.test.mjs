import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const publicFile = name => readFile(new URL(`../public/${name}`, import.meta.url));

test('social and application branding use Replay images with the advertised sizes', async () => {
  const html = await publicFile('index.html').then(buffer => buffer.toString());
  const manifest = JSON.parse(await publicFile('manifest.json'));
  assert.equal(manifest.name, 'The Replay');
  assert.equal(manifest.short_name, 'The Replay');
  assert.match(html, /https:\/\/thereplay\.app\/thereplay-social\.png/g);
  for (const [file, width, height] of [
    ['logo192.png', 192, 192], ['logo512.png', 512, 512], ['thereplay-social.png', 1200, 630],
  ]) {
    const image = await publicFile(file);
    assert.equal(image.readUInt32BE(16), width);
    assert.equal(image.readUInt32BE(20), height);
  }
  for (const icon of manifest.icons) {
    const image = await publicFile(icon.src);
    assert.equal(image.readUInt32BE(0), 0x89504e47);
    assert.equal(icon.sizes, `${image.readUInt32BE(16)}x${image.readUInt32BE(20)}`);
  }
});

test('Bing verification tag is present once in the initial document head', async () => {
  const html = await publicFile('index.html').then(buffer => buffer.toString());
  const head = html.match(/<head>([\s\S]*?)<\/head>/i)?.[1];
  assert.ok(head);
  assert.equal((html.match(/name="msvalidate\.01"/g) || []).length, 1);
  assert.match(head, /<meta name="msvalidate\.01" content="9D105FF0806587974B5FA538F27DBB1F"\s*\/>/);
});
