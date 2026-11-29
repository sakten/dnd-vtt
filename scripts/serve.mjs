import { spawn, spawnSync } from 'node:child_process';
import { createWriteStream, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * Фоновый запуск `npm start` вне shell-сессии: `npm run start:bg` / `start:status` /
 * `start:stop` / `start:restart`. Нужен, чтобы долгоживущий сервер не умирал вместе
 * с фоновой командой агента/терминала. Логи — во временной папке ОС.
 */
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const BASE_URL = process.env.VTT_URL ?? 'http://localhost:3001';
const PORT = new URL(BASE_URL).port || '3001';
const RUN_DIR = join(tmpdir(), 'dnd-vtt-serve');
const LOG_FILE = join(RUN_DIR, 'server.log');
const ERR_FILE = join(RUN_DIR, 'server.err.log');
const WAIT_MS = 20_000;
const IS_WIN = process.platform === 'win32';

function powershell(command) {
  const res = spawnSync(
    'powershell.exe',
    ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', command],
    { encoding: 'utf8' }
  );
  if (res.error) throw res.error;
  return res;
}

function quote(value) {
  return `'${value.replace(/'/g, "''")}'`;
}

/** PID процесса, слушающего порт (Windows — Get-NetTCPConnection, иначе lsof). */
function listenerPids() {
  const out = IS_WIN
    ? powershell(
        `Get-NetTCPConnection -LocalPort ${PORT} -State Listen -ErrorAction SilentlyContinue | ` +
          'Select-Object -ExpandProperty OwningProcess -Unique'
      ).stdout
    : spawnSync('sh', ['-c', `lsof -ti tcp:${PORT} 2>/dev/null || true`], { encoding: 'utf8' }).stdout;
  return [...new Set((out ?? '').split(/\s+/).filter(Boolean).map(Number).filter((pid) => pid > 0))];
}

async function healthy() {
  try {
    const res = await fetch(`${BASE_URL}/api/health`, { signal: AbortSignal.timeout(2500) });
    return res.ok;
  } catch {
    return false;
  }
}

async function waitHealthy() {
  const deadline = Date.now() + WAIT_MS;
  while (Date.now() < deadline) {
    if (await healthy()) return true;
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  return false;
}

function startDetached() {
  mkdirSync(RUN_DIR, { recursive: true });
  if (IS_WIN) {
    // Редирект делает cmd: Start-Process с -RedirectStandardOutput ждёт дочерний
    // процесс до конца, поэтому запускаем `cmd /c npm start >> log 2>&1`.
    const commandLine = `npm start >> "${LOG_FILE}" 2>&1`;
    const command =
      `$p = Start-Process -FilePath 'cmd.exe' -ArgumentList '/d','/s','/c',${quote(commandLine)} ` +
      `-WorkingDirectory ${quote(ROOT)} -WindowStyle Hidden -PassThru; $p.Id`;
    const res = powershell(command);
    if (res.status !== 0) throw new Error(res.stderr.trim() || 'Start-Process failed');
    const pid = Number((res.stdout ?? '').trim().split(/\s+/).pop());
    if (!pid) throw new Error('Start-Process did not return a pid');
    return pid;
  }
  const out = createWriteStream(LOG_FILE, { flags: 'a' });
  const err = createWriteStream(ERR_FILE, { flags: 'a' });
  const child = spawn('npm', ['start'], { cwd: ROOT, detached: true, stdio: ['ignore', out, err] });
  child.unref();
  return child.pid ?? 0;
}

async function start() {
  if (await healthy()) {
    console.log(`already running: ${BASE_URL}`);
    return;
  }
  if (listenerPids().length) {
    throw new Error(`port ${PORT} is busy, but ${BASE_URL}/api/health does not answer`);
  }
  const pid = startDetached();
  console.log(`starting npm start (pid ${pid}); logs: ${LOG_FILE}`);
  if (!(await waitHealthy())) {
    throw new Error(`server did not become healthy in ${WAIT_MS / 1000}s; see ${LOG_FILE}`);
  }
  console.log(`ok: ${BASE_URL}/api/health`);
}

async function stop() {
  const pids = listenerPids();
  if (!pids.length) {
    console.log('not running');
    return;
  }
  for (const pid of pids) {
    try {
      process.kill(pid);
    } catch {
      // Процесс уже завершился.
    }
  }
  const deadline = Date.now() + 5000;
  while (Date.now() < deadline && listenerPids().length) {
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  console.log(`stopped: ${pids.join(', ')}`);
}

async function status() {
  const ok = await healthy();
  console.log(ok ? `running: ${BASE_URL}` : 'not running');
  process.exitCode = ok ? 0 : 1;
}

const action = process.argv[2] ?? 'status';
try {
  if (action === 'start') await start();
  else if (action === 'stop') await stop();
  else if (action === 'restart') {
    await stop();
    await start();
  } else if (action === 'status') await status();
  else {
    console.error(`unknown action: ${action} (start|stop|restart|status)`);
    process.exitCode = 2;
  }
} catch (err) {
  console.error(err instanceof Error ? err.message : String(err));
  process.exitCode = 1;
}
