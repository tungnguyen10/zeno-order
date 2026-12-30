// CI only: the app's Neon driver speaks Postgres over a WebSocket. This bridges
// ws://127.0.0.1:$CI_PG_WS_PORT/v2 to a plain Postgres on 127.0.0.1:$CI_PG_PORT (the job's service container),
// so integration/API/browser suites run next to the database instead of across the Pacific to Neon.
// Started in the background by .github/workflows/ci.yml; preload.mjs points the driver here.
import net from 'node:net'
import { WebSocketServer } from 'ws'

const wsPort = Number(process.env.CI_PG_WS_PORT ?? 54330)
const pgPort = Number(process.env.CI_PG_PORT ?? 5432)
const server = new WebSocketServer({ host: '127.0.0.1', port: wsPort })

server.on('connection', (ws) => {
  const socket = net.connect(pgPort, '127.0.0.1')
  socket.setNoDelay(true)
  let closed = false
  const close = () => {
    if (closed) return
    closed = true
    ws.close()
    socket.destroy()
  }
  ws.on('message', data => socket.write(data))
  socket.on('data', data => ws.readyState === ws.OPEN && ws.send(data))
  ws.on('close', close)
  ws.on('error', close)
  socket.on('close', close)
  socket.on('error', close)
})
server.on('listening', () => console.log(`ci pg bridge ws://127.0.0.1:${wsPort} -> postgres 127.0.0.1:${pgPort}`))
