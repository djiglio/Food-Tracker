const FIREBASE_AUTH_HOST = 'foodtracker-db.firebaseapp.com';

export async function onRequest(context) {
  const { request } = context;
  const url = new URL(request.url);

  if (!url.pathname.startsWith('/__/auth') && !url.pathname.startsWith('/__/firebase')) {
    return context.next();
  }

  const targetUrl = `https://${FIREBASE_AUTH_HOST}${url.pathname}${url.search}`;
  const modifiedHeaders = new Headers(request.headers);
  modifiedHeaders.set('Host', FIREBASE_AUTH_HOST);
  modifiedHeaders.set('X-Forwarded-Host', url.host);

  const proxyRequest = new Request(targetUrl, {
    method: request.method,
    headers: modifiedHeaders,
    body: request.method === 'GET' || request.method === 'HEAD' ? null : request.body,
    redirect: 'manual',
  });

  try {
    const response = await fetch(proxyRequest);
    const location = response.headers.get('Location');

    if (location) {
      const responseHeaders = new Headers(response.headers);
      try {
        const redirectUrl = new URL(location, targetUrl);
        if (redirectUrl.host === FIREBASE_AUTH_HOST) {
          redirectUrl.host = url.host;
          redirectUrl.protocol = url.protocol;
          responseHeaders.set('Location', redirectUrl.toString());
        }
      } catch {
        // Keep original Location if it cannot be parsed as a URL
      }

      return new Response(response.body, {
        status: response.status,
        statusText: response.statusText,
        headers: responseHeaders,
      });
    }

    return response;
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown error';
    return new Response(`Firebase Auth proxy error: ${message}`, { status: 502 });
  }
}
