import { execFileSync } from 'node:child_process';

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function runningServerPids() {
  let output = '';
  try {
    output = execFileSync('ps', ['-eo', 'pid=,args='], { encoding: 'utf8' });
  } catch {
    return [];
  }

  return output
    .split('\n')
    .map((line) => line.trim().match(/^(\d+)\s+(.+)$/))
    .filter(Boolean)
    .filter((match) => /(?:^|\s)(?:\S*\/)?node(?:\s+--[\w-]+)*\s+(?:\S*\/)?server\/server\.mjs(?:\s|$)/.test(match[2]))
    .map((match) => Number(match[1]))
    .filter((pid) => Number.isInteger(pid) && pid > 1 && pid !== process.pid);
}

const stalePids = runningServerPids();

for (const pid of stalePids) {
  try {
    process.kill(pid, 'SIGTERM');
  } catch {
    // The process may already have exited.
  }
}

if (stalePids.length > 0) {
  await sleep(400);
}

for (const pid of stalePids) {
  try {
    process.kill(pid, 0);
    process.kill(pid, 'SIGKILL');
  } catch {
    // The process has stopped successfully.
  }
}
