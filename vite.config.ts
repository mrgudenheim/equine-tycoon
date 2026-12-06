import fs from 'node:fs';
import path from 'node:path';
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';

function trailerSavePlugin(): Plugin {
  return {
    name: 'equine-tycoon-trailer-save',
    configureServer(server) {
      server.middlewares.use('/__save_trailer', (req, res) => {
        if (req.method !== 'POST') {
          res.statusCode = 405;
          res.end('Method Not Allowed');
          return;
        }
        const url = new URL(req.url ?? '', 'http://127.0.0.1');
        const ext = url.searchParams.get('ext') === 'mp4' ? 'mp4' : 'webm';
        const chunks: Buffer[] = [];
        req.on('data', (chunk: Buffer) => chunks.push(chunk));
        req.on('end', () => {
          const buf = Buffer.concat(chunks);
          const outPath = path.resolve(process.cwd(), `equine-tycoon-trailer.${ext}`);
          fs.writeFileSync(outPath, buf);
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify({ ok: true, path: outPath, bytes: buf.length }));
        });
      });
    },
  };
}

export default defineConfig({
  base: './',
  plugins: [react(), trailerSavePlugin()],
  build: {
    rollupOptions: {
      input: {
        main: path.resolve(__dirname, 'index.html'),
        trailer: path.resolve(__dirname, 'trailer.html'),
        manual: path.resolve(__dirname, 'manual.html'),
      },
    },
  },
  server: {
    port: 5173,
  },
});
