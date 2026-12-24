import { hiddenPostMessage } from './hide-post-message';

if (hiddenPostMessage !== undefined) {
  const scope: { postMessage?: unknown } = globalThis;
  scope.postMessage = hiddenPostMessage;
}
