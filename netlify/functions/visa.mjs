import home from '../../api/home.js';
import news, {newsRoute} from '../../api/news.js';
import sitemap from '../../api/sitemap.js';

export const config = {
  path: [
    '/vi', '/vi/',
    '/en/news', '/en/news/', '/en/news/:slug', '/en/news/:slug/',
    '/vi/news', '/vi/news/', '/vi/news/:slug', '/vi/news/:slug/',
    '/sitemap.xml', '/api/home', '/api/news', '/api/sitemap',
  ],
};

export default async function visa(request) {
  const {pathname} = new URL(request.url);
  let handler;
  if (pathname === '/vi' || pathname === '/vi/' || pathname === '/api/home') {
    handler = home;
  } else if (pathname === '/sitemap.xml' || pathname === '/api/sitemap') {
    handler = sitemap;
  } else if (newsRoute.test(pathname) || pathname === '/api/news') {
    handler = news;
  } else {
    return new Response('Not found', {status: 404});
  }

  let response;
  await handler({method: request.method, url: request.url}, {
    writeHead(status, headers) {
      return {
        end(body) {
          response = new Response(body, {status, headers});
        },
      };
    },
  });
  return response;
}
