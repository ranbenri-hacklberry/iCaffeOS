// @vitest-environment node
import http from 'http';
import { describe, it, expect, afterEach } from 'vitest';
import WebSocket from 'ws';
import { RantunesWsServer } from './rantunesWsServer.js';

describe('RantunesWsServer', () => {
    let httpServer;
    let wsServer;

    afterEach(async () => {
        wsServer?.stop();
        if (httpServer) {
            httpServer.closeAllConnections();
            await new Promise((resolve) => httpServer.close(resolve));
        }
    });

    it('shares the port with an HTTP server that is already bound to it', async () => {
        httpServer = http.createServer((req, res) => {
            res.writeHead(200, { 'Content-Type': 'text/plain' });
            res.end('static ok');
        });
        await new Promise((resolve) => httpServer.listen(0, '127.0.0.1', resolve));
        const { port } = httpServer.address();

        wsServer = new RantunesWsServer(port, httpServer);
        await wsServer.start();

        const firstEvent = await new Promise((resolve, reject) => {
            const client = new WebSocket(`ws://127.0.0.1:${port}`);
            client.once('message', (raw) => {
                resolve(JSON.parse(raw.toString()).event);
                client.close();
            });
            client.once('error', reject);
        });
        expect(firstEvent).toBe('STATE_UPDATE');

        const body = await new Promise((resolve, reject) => {
            http.get(`http://127.0.0.1:${port}/cafe-images/x.jpg`, (res) => {
                let data = '';
                res.on('data', (chunk) => { data += chunk; });
                res.on('end', () => resolve(data));
            }).on('error', reject);
        });
        expect(body).toBe('static ok');
    });
});
