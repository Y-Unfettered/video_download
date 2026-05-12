export function buildCatCatchInjectionScript(): string {
  return `
    (() => {
      if (window.__CATCATCH_DESKTOP_CAPTURE_INSTALLED__) {
        return;
      }
      window.__CATCATCH_DESKTOP_CAPTURE_INSTALLED__ = true;

      const seen = new Set();
      const toAbsoluteUrl = (value) => {
        if (!value || typeof value !== 'string') return null;
        if (value.startsWith('blob:') || value.startsWith('data:')) return value;
        try {
          return new URL(value, location.href).toString();
        } catch {
          return null;
        }
      };

      const detectExtension = (url) => {
        if (!url || typeof url !== 'string') return '';
        if (url.startsWith('blob:')) return '';
        try {
          const parsed = new URL(url, location.href);
          const pathname = parsed.pathname.toLowerCase();
          const lastDot = pathname.lastIndexOf('.');
          if (lastDot > -1) return pathname.slice(lastDot + 1);
          const mimeType = parsed.searchParams.get('mime_type');
          if (mimeType === 'video_mp4') return 'mp4';
          if (mimeType === 'audio_mp4') return 'm4a';
        } catch {}
        return '';
      };

      const detectMime = (url, ext, hintedMime) => {
        if (hintedMime) return hintedMime.toLowerCase();
        if (url && url.includes('mime_type=video_mp4')) return 'video/mp4';
        if (url && url.includes('mime_type=audio_mp4')) return 'audio/mp4';
        if (ext === 'm3u8') return 'application/x-mpegurl';
        if (ext === 'mpd') return 'application/dash+xml';
        if (ext === 'mp4') return 'video/mp4';
        if (ext === 'm4a') return 'audio/mp4';
        if (ext === 'mp3') return 'audio/mp3';
        return '';
      };

      const emitResource = (payload) => {
        if (!payload || !payload.url) return;
        const key = [payload.url, payload.ext || '', payload.mime || ''].join('|');
        if (seen.has(key)) return;
        seen.add(key);
        window.postMessage({
          source: 'catcatch-desktop',
          type: 'resource',
          payload: {
            ...payload,
            referer: location.href,
            title: document.title
          }
        }, '*');
      };

      const submitUrl = (value, ext, mime) => {
        const absoluteUrl = toAbsoluteUrl(value);
        if (!absoluteUrl) return;
        const finalExt = ext || detectExtension(absoluteUrl);
        const finalMime = detectMime(absoluteUrl, finalExt, mime);
        emitResource({ url: absoluteUrl, ext: finalExt, mime: finalMime });
      };

      const submitM3U8Text = (text) => {
        if (!text || typeof text !== 'string') return;
        if (!text.includes('#EXTM3U')) return;
        const blobUrl = URL.createObjectURL(new Blob([text], { type: 'application/x-mpegurl' }));
        emitResource({ url: blobUrl, ext: 'm3u8', mime: 'application/x-mpegurl' });
      };

      const scanValue = (value, depth = 0) => {
        if (depth > 6 || value == null) return;
        if (typeof value === 'string') {
          if (value.startsWith('#EXTM3U') || value.includes('#EXTINF:')) {
            submitM3U8Text(value);
            return;
          }
          const absoluteUrl = toAbsoluteUrl(value);
          const ext = detectExtension(absoluteUrl || '');
          if (absoluteUrl && (ext || absoluteUrl.includes('mime_type=video_mp4') || absoluteUrl.includes('mime_type=audio_mp4'))) {
            submitUrl(absoluteUrl, ext);
          }
          return;
        }
        if (Array.isArray(value)) {
          value.slice(0, 100).forEach((item) => scanValue(item, depth + 1));
          return;
        }
        if (typeof value === 'object') {
          Object.values(value).slice(0, 100).forEach((item) => scanValue(item, depth + 1));
        }
      };

      const originalJsonParse = JSON.parse;
      JSON.parse = function(...args) {
        const result = originalJsonParse.apply(this, args);
        try {
          scanValue(result);
        } catch {}
        return result;
      };

      const originalFetch = window.fetch.bind(window);
      window.fetch = async (...args) => {
        const response = await originalFetch(...args);
        try {
          const requestUrl = typeof args[0] === 'string' ? args[0] : args[0]?.url;
          const responseUrl = response.url || requestUrl;
          const mime = response.headers.get('content-type')?.split(';')[0]?.trim().toLowerCase() || '';
          if (responseUrl) {
            submitUrl(responseUrl, '', mime);
          }
          const clone = response.clone();
          clone.text().then((text) => {
            if (mime.includes('json')) {
              try {
                scanValue(originalJsonParse(text));
              } catch {}
            }
            if (text.includes('#EXTM3U') || text.includes('#EXTINF:')) {
              submitM3U8Text(text);
            }
          }).catch(() => undefined);
        } catch {}
        return response;
      };

      const originalXhrOpen = XMLHttpRequest.prototype.open;
      XMLHttpRequest.prototype.open = function(...args) {
        this.addEventListener('readystatechange', () => {
          if (this.readyState !== 4 || this.status < 200 || this.status >= 300) {
            return;
          }
          try {
            const mime = this.getResponseHeader('content-type')?.split(';')[0]?.trim().toLowerCase() || '';
            if (this.responseURL) {
              submitUrl(this.responseURL, '', mime);
            }
            if (typeof this.response === 'string') {
              if (this.response.includes('#EXTM3U') || this.response.includes('#EXTINF:')) {
                submitM3U8Text(this.response);
              }
              if (mime.includes('json')) {
                try {
                  scanValue(originalJsonParse(this.response));
                } catch {}
              } else {
                scanValue(this.response);
              }
            } else {
              scanValue(this.response);
            }
          } catch {}
        });
        return originalXhrOpen.apply(this, args);
      };

      const scanInlineScripts = () => {
        const pattern = /["']((?:(?:https?:)?\\\\/\\\\/)?[^"'\\\\s]*?\\\\.(?:m3u8|mp4|m4a|mp3|mpd)(?:\\\\?[^"'\\\\s]*)?)["']/gi;
        document.querySelectorAll('script:not([src])').forEach((script) => {
          const text = script.textContent || '';
          let match;
          while ((match = pattern.exec(text)) !== null) {
            submitUrl(match[1]);
          }
        });
      };

      const scanMediaElements = () => {
        document.querySelectorAll('video, audio, source').forEach((node) => {
          const currentSrc = node.currentSrc || node.src || node.getAttribute('src');
          if (currentSrc) {
            submitUrl(currentSrc);
          }
        });
      };

      if (window.MediaSource && window.MediaSource.prototype?.addSourceBuffer) {
        const originalAddSourceBuffer = window.MediaSource.prototype.addSourceBuffer;
        window.MediaSource.prototype.addSourceBuffer = new Proxy(originalAddSourceBuffer, {
          apply(target, thisArg, args) {
            const sourceBuffer = Reflect.apply(target, thisArg, args);
            const mime = typeof args[0] === 'string' ? args[0] : '';
            const postCurrentVideo = () => {
              const video = document.querySelector('video');
              if (!video) return;
              const src = video.currentSrc || video.src;
              if (src) {
                submitUrl(src, '', mime);
              }
            };

            const originalAppendBuffer = sourceBuffer.appendBuffer?.bind(sourceBuffer);
            if (originalAppendBuffer) {
              sourceBuffer.appendBuffer = function(...appendArgs) {
                postCurrentVideo();
                return originalAppendBuffer(...appendArgs);
              };
            }

            return sourceBuffer;
          }
        });
      }

      document.addEventListener('DOMContentLoaded', () => {
        scanInlineScripts();
        scanMediaElements();
      });

      setInterval(scanMediaElements, 2000);
      scanMediaElements();
      scanInlineScripts();
    })();
  `
}
