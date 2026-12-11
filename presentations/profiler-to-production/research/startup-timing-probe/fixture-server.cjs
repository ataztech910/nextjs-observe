const http = require('node:http');
const fixtures = {
  '/configuration': { delayMs: 300, body: { currency: 'EUR', title: 'Recent orders' } },
  '/orders': { delayMs: 400, body: { orders: [{ id: 101, amount: 12 }, { id: 102, amount: 8 }] } },
};
http.createServer((request, response) => {
  const fixture = fixtures[request.url];
  if (!fixture) { response.writeHead(404); response.end(); return; }
  console.log(JSON.stringify({ path: request.url, event: 'received', at: new Date().toISOString(), delayMs: fixture.delayMs }));
  setTimeout(() => {
    response.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' });
    response.end(JSON.stringify(fixture.body));
    console.log(JSON.stringify({ path: request.url, event: 'responded', at: new Date().toISOString() }));
  }, fixture.delayMs);
}).listen(18763, '127.0.0.1', () => console.log('Fixture server listening on 127.0.0.1:18763'));
