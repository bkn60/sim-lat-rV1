import express from 'express';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = Number(process.env.PORT) || 3000;
const HOST = '0.0.0.0';

const COMPRESSIBLE_CT_RE = /^(text\/|application\/javascript|application\/json|image\/svg\+xml)/i;

app.use((req, res, next) => {
  if (req.method !== 'GET' && req.method !== 'HEAD') return next();
  if (req.headers.range) return next();
  const accept = String(req.headers['accept-encoding'] || '');
  if (!/\bgzip\b/i.test(accept)) return next();

  const chunks = [];
  const origWrite = res.write.bind(res);
  const origEnd = res.end.bind(res);
  let decided = false;
  let shouldGzip = false;

  const ensureDecision = () => {
    if (decided) return;
    decided = true;
    const enc = res.getHeader('Content-Encoding');
    const ct = String(res.getHeader('Content-Type') || '');
    const cl = Number(res.getHeader('Content-Length') || 0);
    shouldGzip = !enc && COMPRESSIBLE_CT_RE.test(ct) && (cl === 0 || cl >= 1024);
  };

  res.write = (chunk, encoding, cb) => {
    ensureDecision();
    if (!shouldGzip) return origWrite(chunk, encoding, cb);
    if (chunk !== undefined && chunk !== null) {
      chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk, typeof encoding === 'string' ? encoding : 'utf8'));
    }
    if (typeof encoding === 'function') encoding();
    else if (typeof cb === 'function') cb();
    return true;
  };

  res.end = (chunk, encoding, cb) => {
    ensureDecision();
    if (!shouldGzip) return origEnd(chunk, encoding, cb);
    if (chunk !== undefined && chunk !== null && typeof chunk !== 'function') {
      chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk, typeof encoding === 'string' ? encoding : 'utf8'));
    }
    const doneCb = typeof chunk === 'function' ? chunk : typeof encoding === 'function' ? encoding : cb;
    const raw = chunks.length === 1 ? chunks[0] : Buffer.concat(chunks);
    if (raw.length < 1024) {
      return origEnd(raw, doneCb);
    }
    zlib.gzip(raw, { level: 6 }, (err, gz) => {
      if (err) return origEnd(raw, doneCb);
      res.removeHeader('Content-Length');
      res.setHeader('Content-Encoding', 'gzip');
      res.setHeader('Vary', 'Accept-Encoding');
      if (req.method === 'HEAD') {
        res.setHeader('Content-Length', String(gz.length));
        return origEnd(undefined, doneCb);
      }
      return origEnd(gz, doneCb);
    });
  };

  next();
});

const staticOpts = {
  maxAge: 0,
  etag: true,
  lastModified: true,
  setHeaders: (res) => {
    res.setHeader('Cache-Control', 'no-cache');
  },
};
app.use('/css', express.static(path.join(__dirname, 'css'), staticOpts));
app.use('/js', express.static(path.join(__dirname, 'js'), staticOpts));
app.use('/assets', express.static(path.join(__dirname, 'assets'), staticOpts));

app.get('/', (_req, res) => {
  res.setHeader('Cache-Control', 'no-cache');
  res.sendFile(path.join(__dirname, 'index.html'));
});

app.get('/index.html', (_req, res) => {
  res.setHeader('Cache-Control', 'no-cache');
  res.sendFile(path.join(__dirname, 'index.html'));
});

app.listen(PORT, HOST, () => {
  console.log(`Server listening on http://${HOST}:${PORT}`);
});
