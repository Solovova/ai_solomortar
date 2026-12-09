import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { buildZipBytes, crc32 } from './zipBuilder';

test('buildZipBytes creates a valid ZIP archive verified by Python zipfile', () => {
  const helloBytes = new TextEncoder().encode('123456789');
  assert.equal(crc32(helloBytes), 0xcbf43926);

  const zipBytes = buildZipBytes([
    { path: 'python_simulator/main.py', content: 'print("Грім-120")\n' },
    { path: 'python_simulator/requirements.txt', content: 'panda3d>=1.10.14\n' },
  ]);

  const tmpZip = path.join(os.tmpdir(), `grom120-test-${Date.now()}.zip`);
  fs.writeFileSync(tmpZip, zipBytes);
  try {
    const out = execFileSync(
      'python3',
      [
        '-c',
        `import zipfile, sys; z=zipfile.ZipFile(sys.argv[1]); assert z.testzip() is None; print(",".join(z.namelist())); print(z.read("python_simulator/main.py").decode("utf-8").strip())`,
        tmpZip,
      ],
      { encoding: 'utf8' }
    );
    assert.ok(out.includes('python_simulator/main.py,python_simulator/requirements.txt'));
    assert.ok(out.includes('print("Грім-120")'));
  } finally {
    fs.unlinkSync(tmpZip);
  }
});
