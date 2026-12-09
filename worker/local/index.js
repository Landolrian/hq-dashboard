// The hostname is an internal routing marker, never supplied by the browser.
export default {
  fetch(request, env) {
    const url = new URL(request.url);
    url.hostname = 'local-relay.internal';
    url.port = '';
    return env.MAILBOX.get(env.MAILBOX.idFromName('main')).fetch(new Request(url, request));
  },
};
