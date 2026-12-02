/**
 * An HTML page that needs its scripts (a report or a dashboard built in the browser), shown in isolation.
 *
 * The page runs in an `<iframe sandbox="allow-scripts">`: it gets an origin of its own, so it cannot reach the
 * application around the viewer, its cookies or its storage, and it cannot open windows, submit forms or
 * navigate the top page. A Content Security Policy closes the network: only inline scripts and styles and
 * `data:` / `blob:` resources are allowed.
 *
 * The file is put into a frame inside a frame. The outer document is ours and carries the same policy with
 * `frame-src 'none'`: a page may always navigate its own frame, and it is the document around that frame whose
 * policy decides where the frame may go. So a script in the file cannot send the frame to another address.
 */
import { decodeHtml } from '../core/encoding';
import { el, type RenderContext, type RendererHandle } from './types';

const POLICY = [
  "default-src 'none'",
  "script-src 'unsafe-inline' 'unsafe-eval' blob:",
  "style-src 'unsafe-inline'",
  'img-src data: blob:',
  'font-src data:',
  'media-src data: blob:',
  'worker-src blob:',
  "frame-src 'none'",
  "form-action 'none'",
  "base-uri 'none'",
].join('; ');

const META = `<meta http-equiv="Content-Security-Policy" content="${POLICY}">`;
const NO_SELECT = '<style>*{-webkit-user-select:none!important;user-select:none!important;-webkit-touch-callout:none!important}</style>';

/**
 * A sandboxed page has no storage and no cookies: reading them throws, and many pages built with scripts read
 * their settings from storage before they draw anything. They get an empty store that lives as long as the page.
 */
const STORAGE_SHIM =
  '<script>(function(){["localStorage","sessionStorage"].forEach(function(name){try{void window[name]}catch(e){var data=new Map();' +
  'var store={getItem:function(k){k=String(k);return data.has(k)?data.get(k):null},setItem:function(k,v){data.set(String(k),String(v))},' +
  'removeItem:function(k){data.delete(String(k))},clear:function(){data.clear()},key:function(i){return Array.from(data.keys())[i]||null}};' +
  'Object.defineProperty(store,"length",{get:function(){return data.size}});' +
  'try{Object.defineProperty(window,name,{configurable:true,get:function(){return store}})}catch(e){}}});' +
  'try{void document.cookie}catch(e){try{Object.defineProperty(document,"cookie",{configurable:true,get:function(){return""},set:function(){}})}catch(e){}}})()</' +
  'script>';

const escapeAttribute = (text: string) => text.replace(/&/g, '&amp;').replace(/"/g, '&quot;');

/** The file with the policy put in front of its content. A doctype stays first, so the rendering mode is kept. */
export function withPolicy(html: string, allowCopy: boolean): string {
  const doctype = /^\s*(?:<!--[\s\S]*?-->\s*)*<!doctype[^>]*>/i.exec(html);
  const at = doctype ? doctype[0].length : 0;
  return html.slice(0, at) + META + STORAGE_SHIM + (allowCopy ? '' : NO_SELECT) + html.slice(at);
}

/** Our own document around the file: nothing but a frame that fills it. */
export function sandboxDocument(html: string, allowCopy: boolean): string {
  return (
    `<!DOCTYPE html>${META}<style>html,body{margin:0;height:100%;overflow:hidden;background:#fff}iframe{display:block;width:100%;height:100%;border:0}</style>` +
    `<iframe sandbox="allow-scripts" referrerpolicy="no-referrer" srcdoc="${escapeAttribute(withPolicy(html, allowCopy))}"></iframe>`
  );
}

async function mountFrame(ctx: RenderContext): Promise<HTMLIFrameElement> {
  const html = decodeHtml(new Uint8Array(await ctx.blob!.arrayBuffer()), ctx.options.fallbackEncoding);
  const frame = el('iframe', 'fv-html-frame');
  frame.setAttribute('sandbox', 'allow-scripts');
  frame.setAttribute('referrerpolicy', 'no-referrer');
  frame.title = ctx.name;
  frame.srcdoc = sandboxDocument(html, ctx.options.allowCopy === true);
  if (!ctx.signal.aborted) {
    ctx.host.appendChild(frame);
    ctx.setNotice(ctx.labels.htmlSandboxed);
  }
  return frame;
}

/** `htmlMode: 'sandbox'`: every HTML file is shown as a page, with its scripts, in isolation. */
export async function createHtmlSandboxRenderer(ctx: RenderContext): Promise<RendererHandle> {
  const frame = await mountFrame(ctx);
  return { noPrint: true, destroy: () => frame.remove() };
}

/**
 * A page that is empty without its scripts. Scripts are not run on their own: the reader is told why the page is
 * blank and, unless the application chose `htmlMode: 'static'`, can ask for it to be shown in isolation.
 */
export function createScriptedPrompt(ctx: RenderContext): RendererHandle {
  const box = el('div', 'fv-html-prompt');
  box.appendChild(el('div', undefined, ctx.labels.htmlScripted));
  let frame: HTMLIFrameElement | null = null;
  if (ctx.options.htmlMode !== 'static') {
    const button = el('button', 'fv-btn fv-password-btn', ctx.labels.htmlRun);
    button.type = 'button';
    button.addEventListener('click', () => {
      button.disabled = true;
      void mountFrame(ctx).then(
        (mounted) => {
          frame = mounted;
          if (ctx.signal.aborted) frame.remove();
          else box.remove();
        },
        () => {
          button.disabled = false;
        },
      );
    });
    box.appendChild(button);
  }
  ctx.host.appendChild(box);
  return {
    noPrint: true,
    destroy() {
      box.remove();
      frame?.remove();
    },
  };
}
